// 상속등기 비용 계산 로직(사무실 상속 사건카드 기준, 금액 수정·항목 추가 가능)과 화면 제어 (상속인 다수 지분 균등분할 지원, 아파트·주택·상가·농지·농지외)

// ===== 사무실 상속 사건카드에서 확인한 값 (2026-12-17) =====

// 기본보수(부가세 별도) 누진 구간. 공시지가 기준, 부동산 종류와 무관
// 사건카드 원본 수식은 20억 초과 조건이 200억으로 잘못 적혀 있어 여기서는 20억으로 바로잡음
const FEE_TIERS = [
    { from: 10000000, upTo: 50000000, rate: 0.0011 },
    { from: 50000000, upTo: 100000000, rate: 0.0010 },
    { from: 100000000, upTo: 300000000, rate: 0.0009 },
    { from: 300000000, upTo: 500000000, rate: 0.0008 },
    { from: 500000000, upTo: 1000000000, rate: 0.0007 },
    { from: 1000000000, upTo: 2000000000, rate: 0.0005 },
    { from: 2000000000, upTo: Infinity, rate: 0.0004 }
];
const BASE_FEE = 100000;   // 1천만 이하 고정
const STAMP_FEE = 18000;   // 증지대 (필지당, 사용자 지정 2026-12-16)

// 기타 비용 항목. vat: 부가세 과세 대상(보수액). 금액은 화면에서 수정 가능
const OTHER_ITEMS = [
    { key: 'stamp',  name: '증지대',            amount: STAMP_FEE, vat: false },
    { key: 'claim',  name: '채권 매입매도신청', amount: 0,         vat: false },
    { key: 'report', name: '취득세 신고납부',   amount: 30000,     vat: false },
    { key: 'cause',  name: '원인증서 작성',     amount: 100000,    vat: false },
    { key: 'cert',   name: '제증명료',          amount: 20000,     vat: false },
    { key: 'fee',    name: '기본보수',          amount: 0,         vat: true },
    { key: 'extra',  name: '가산보수',          amount: 0,         vat: true },
    { key: 'travel', name: '교통비·일당',       amount: 50000,     vat: true }
];

// 국민주택채권 무상취득 매입률 (천분율 → 소수). metro=특별·광역시, other=기타
const BOND_FREE_TABLE = [
    { min: 0, max: 10000000, metro: 0, other: 0 },
    { min: 10000000, max: 50000000, metro: 0.018, other: 0.014 },
    { min: 50000000, max: 150000000, metro: 0.028, other: 0.025 },
    { min: 150000000, max: Infinity, metro: 0.042, other: 0.039 }
];

// ===== 계산 =====

// 기본보수(부가세 별도)
function calcLegalFee(price) {
    let fee = BASE_FEE;
    for (const tier of FEE_TIERS) {
        if (price > tier.from) fee += (Math.min(price, tier.upTo) - tier.from) * tier.rate;
    }
    return Math.round(fee);
}

// 기타 비용 합계. 부가세는 보수액(vat: true) 합계의 10%, 10원 단위 절사
function calcOther(items) {
    const vatBase = items.filter(i => i.vat).reduce((sum, i) => sum + i.amount, 0);
    const vat = Math.floor(vatBase / 100) * 10;
    return { vat, total: items.reduce((sum, i) => sum + i.amount, 0) + vat };
}

// 국민주택채권 매입액 (1만원 미만 절사) 과 부담액 (1원 단위 절사)
function calcBond(price, isMetro, discountRatePercent) {
    const row = BOND_FREE_TABLE.find(r => price >= r.min && price < r.max);
    const rate = isMetro ? row.metro : row.other;
    const amount = Math.floor((price * rate) / 10000) * 10000;
    const cost = Math.floor(amount * (discountRatePercent / 100));
    return { rate, amount, cost };
}

// 상속인 다수(지분 균등분할): 1인분 가격으로 각자 채권을 계산해 절사한 뒤 합산
// (법무월드 상속-공동주택 실측 확인: 2억/2인 분할 시 1억씩 누진표 적용 -> 8,400,000원이 아닌 5,600,000원)
function calcBondShared(price, heirs, isMetro, discountRatePercent) {
    const perHeir = calcBond(price / heirs, isMetro, discountRatePercent);
    return { rate: perHeir.rate, amount: perHeir.amount * heirs, cost: perHeir.cost * heirs };
}

// 부동산 종류별 규칙 (법무월드 상속 엑셀 역산)
// hasArea: 85㎡ 구분, hasNoHouse: 무주택 특례, hasParcels: 필지 수 입력, taxRate/eduRate/ruralAlways: 고정 요율
const TYPE_RULES = {
    apt:        { name: '아파트',        hasArea: true,  hasNoHouse: true,  hasParcels: false },
    house:      { name: '주택',          hasArea: true,  hasNoHouse: true,  hasParcels: true },
    commercial: { name: '상가·오피스텔', hasArea: false, hasNoHouse: false, hasParcels: false, ruralAlways: true },
    land:       { name: '농지외 토지',   hasArea: false, hasNoHouse: false, hasParcels: true,  ruralAlways: true },
    farm:       { name: '농지',          hasArea: false, hasNoHouse: false, hasParcels: true,  taxRate: 0.023, eduRate: 0.0006, ruralRate: 0.002 }
};

// 요율 곱셈 부동소수점 오차를 피하려고 반올림 후 10원 미만 절사
function floorTen(price, rate) {
    return Math.floor(Math.round(price * rate * 1e6) / 1e6 / 10) * 10;
}

/**
 * 상속등기 비용 계산
 * @param {{type:string, price:number, parcels:number, heirs:number, over85:boolean, noHouse:boolean, isMetro:boolean, bondDiscount:number}} p
 */
function calcInherit(p) {
    const rule = TYPE_RULES[p.type || 'apt'];
    const parcels = rule.hasParcels ? (p.parcels || 1) : 1;
    const heirs = p.heirs || 1;

    // 취득세: 무주택 특례 0.8%, 그 외 2.8% (농지는 법무통 표시대로 0)
    const taxRate = rule.taxRate !== undefined ? rule.taxRate : (rule.hasNoHouse && p.noHouse ? 0.008 : 0.028);
    const eduRate = rule.eduRate !== undefined ? rule.eduRate : 0.0016;
    // 농특세: 상가·농지외는 항상 0.2%, 주택류는 85㎡ 초과만
    const ruralRate = rule.ruralRate !== undefined ? rule.ruralRate : ((rule.ruralAlways || p.over85) ? 0.002 : 0);

    const tax = floorTen(p.price, taxRate);
    const edu = floorTen(p.price, eduRate);
    const rural = floorTen(p.price, ruralRate);

    const items = OTHER_ITEMS.map(item => ({ ...item }));
    items.find(i => i.key === 'stamp').amount = STAMP_FEE * parcels;
    items.find(i => i.key === 'fee').amount = calcLegalFee(p.price);
    const other = calcOther(items);
    const bond = calcBondShared(p.price, heirs, p.isMetro, p.bondDiscount);

    return {
        tax, edu, rural, taxRate, eduRate, ruralRate, parcels, heirs, items,
        vat: other.vat,
        otherTotal: other.total,
        total: tax + edu + rural + other.total,   // 채권은 잔금일 별도 정산이라 제외
        bond
    };
}

// ===== 화면 =====

function fmt(n) {
    return Number(n).toLocaleString('ko-KR');
}

function initPage() {
    const priceInput = document.getElementById('price');
    const bondRateInput = document.getElementById('bondRate');
    const calcBtn = document.getElementById('calcBtn');
    const resultBox = document.getElementById('result');
    const otherRows = document.getElementById('otherRows');
    const copyBtn = document.getElementById('copyBtn');
    let lastR = null;
    let lastP = null;

    // 부동산 종류에 맞춰 입력칸 표시
    const typeOf = () => document.querySelector('input[name=type]:checked').value;
    function updateVisibility() {
        const rule = TYPE_RULES[typeOf()];
        document.getElementById('areaGroup').classList.toggle('hidden', !rule.hasArea);
        document.getElementById('houseGroup').classList.toggle('hidden', !rule.hasNoHouse);
        document.getElementById('parcelGroup').classList.toggle('hidden', !rule.hasParcels);
        document.getElementById('farmNote').classList.toggle('hidden', typeOf() !== 'farm');
    }
    document.querySelectorAll('input[name=type]').forEach(el => el.addEventListener('change', updateVisibility));
    updateVisibility();

    // 금액 입력에 천 단위 콤마
    priceInput.addEventListener('input', () => {
        const digits = priceInput.value.replace(/[^\d]/g, '');
        priceInput.value = digits ? fmt(digits) : '';
    });

    // 오늘의 채권할인율 자동 입력 (기존 bond_rate.json 재사용)
    fetch('bond_rate.json')
        .then(res => res.json())
        .then(d => {
            bondRateInput.value = d.rate;
            bondRateInput.placeholder = `${d.date} 기준`;
        })
        .catch(() => { /* 직접 입력 가능하므로 무시 */ });

    const toNumber = text => Number(String(text).replace(/[^\d]/g, '')) || 0;

    // 화면의 기타 비용 줄(기본 항목 + 추가 항목)을 읽음
    function readItems() {
        return [...otherRows.querySelectorAll('.other-row')].map(row => {
            const nameInput = row.querySelector('.item-name');
            const vatCheck = row.querySelector('.item-vat');
            return {
                name: nameInput ? nameInput.value.trim() || '추가 항목' : row.dataset.name,
                amount: toNumber(row.querySelector('.fee-input').value),
                vat: vatCheck ? vatCheck.checked : row.dataset.vat === 'true'
            };
        });
    }

    // 금액이 바뀌면 부가가치세·기타비용·총액을 다시 계산
    function recalc() {
        if (!lastR || !lastP) return;
        const other = calcOther(readItems());
        const taxTotal = lastR.tax + lastR.edu + lastR.rural;
        const bondCost = lastP.type === 'farm' ? 0 : lastR.bond.cost;
        document.getElementById('vatAmount').textContent = `${fmt(other.vat)}원`;
        document.getElementById('otherTotal').textContent = `${fmt(other.total)}원`;
        document.getElementById('summaryOther').textContent = `${fmt(other.total)}원`;
        document.getElementById('grandTotal').textContent = `${fmt(taxTotal + bondCost + other.total)}원`;
    }

    const amountHtml = amount =>
        `<span class="editable-fee-wrap"><input type="text" class="fee-input" inputmode="numeric" value="${fmt(amount)}">원</span>`;

    function addRow(html, data) {
        const row = document.createElement('div');
        row.className = 'result-row other-row';
        row.innerHTML = html;
        Object.assign(row.dataset, data || {});
        otherRows.appendChild(row);
        return row;
    }

    // 직접 추가하는 항목 (이름·금액·부가세 여부)
    document.getElementById('addItemBtn').addEventListener('click', () => {
        const row = addRow(
            `<span class="item-left">
             <input type="text" class="item-name" placeholder="항목명" aria-label="항목명">
             <label class="item-vat-label"><input type="checkbox" class="item-vat">부가세</label>
             <button type="button" class="item-remove" aria-label="항목 삭제" title="삭제">×</button></span>${amountHtml(0)}`);
        row.querySelector('.item-name').focus();
    });

    otherRows.addEventListener('input', e => {
        if (e.target.classList.contains('fee-input')) {
            const digits = e.target.value.replace(/[^\d]/g, '');
            e.target.value = digits ? fmt(digits) : '';
        }
        recalc();
    });
    otherRows.addEventListener('click', e => {
        if (!e.target.classList.contains('item-remove')) return;
        e.target.closest('.other-row').remove();
        recalc();
    });

    calcBtn.addEventListener('click', () => {
        const price = Number(priceInput.value.replace(/[^\d]/g, ''));
        if (!price) {
            alert('공시지가를 입력하세요');
            priceInput.focus();
            return;
        }
        const p = {
            type: typeOf(),
            parcels: Number(document.getElementById('parcels').value),
            heirs: Number(document.getElementById('heirs').value),
            price,
            over85: document.querySelector('input[name=area]:checked').value === 'over',
            noHouse: document.querySelector('input[name=house]:checked').value === 'none',
            isMetro: document.querySelector('input[name=region]:checked').value === 'metro',
            bondDiscount: Number(bondRateInput.value) || 0
        };
        const r = calcInherit(p);
        lastR = r;
        lastP = p;

        // 취득세 관련
        document.getElementById('taxAmount').textContent = `${fmt(r.tax)}원`;
        document.getElementById('eduAmount').textContent = `${fmt(r.edu)}원`;
        document.getElementById('ruralAmount').textContent = `${fmt(r.rural)}원`;
        document.getElementById('ruralRow').classList.toggle('hidden', r.rural <= 0);
        document.getElementById('acquisitionTotal').textContent = `${fmt(r.tax + r.edu + r.rural)}원`;

        // 국민주택채권
        const heirNote = p.heirs > 1 ? `상속인 ${p.heirs}명 균등분할, 1인당 ${fmt(p.price / p.heirs)}원 기준 누진표 적용` : '';
        const bondNoteEl = document.getElementById('bondNote');
        if (p.type === 'farm') {
            document.getElementById('bondAmount').textContent = '별도 확인';
            document.getElementById('bondRatePct').textContent = '-';
            document.getElementById('bondCost').textContent = '별도 확인';
            document.getElementById('bondTotal').textContent = '별도 확인';
            bondNoteEl.textContent = '농지는 채권 매입 여부를 별도로 확인하세요';
        } else {
            document.getElementById('bondAmount').textContent = `${fmt(r.bond.amount)}원`;
            document.getElementById('bondRatePct').textContent = `${(r.bond.rate * 100).toFixed(1)}%`;
            document.getElementById('bondCost').textContent = `${fmt(r.bond.cost)}원`;
            document.getElementById('bondTotal').textContent = `${fmt(r.bond.cost)}원`;
            bondNoteEl.textContent = r.bond.amount > 0 ? heirNote : '채권 매입 대상 아님 (1천만 원 미만)';
        }
        bondNoteEl.classList.toggle('hidden', !bondNoteEl.textContent);

        // 기타 비용 (직접 추가한 항목은 다시 계산해도 유지)
        const added = [...otherRows.querySelectorAll('.other-row')].filter(row => row.querySelector('.item-name'));
        otherRows.innerHTML = '';
        r.items.forEach(item => addRow(`<span>${item.name}</span>${amountHtml(item.amount)}`, { name: item.name, vat: item.vat }));
        added.forEach(row => otherRows.appendChild(row));

        // 총 등기비용 (채권은 농지일 때만 별도 정산이라 제외)
        document.getElementById('summaryTax').textContent = `${fmt(r.tax + r.edu + r.rural)}원`;
        document.getElementById('summaryBond').textContent = `${fmt(p.type === 'farm' ? 0 : r.bond.cost)}원`;
        recalc();

        resultBox.classList.remove('hidden');
    });

    // 견적서에 붙여넣기 쉬운 탭 구분 텍스트로 복사 (수정·추가한 금액 기준, 0원 줄 제외)
    copyBtn.addEventListener('click', () => {
        if (!lastR || !lastP) return;
        const pct = v => `${+(v * 100).toFixed(2)}%`;
        const items = readItems();
        const rows = [
            ['취득세', lastR.tax, `${pct(lastR.taxRate)} (과세표준 ${fmt(lastP.price)}원)`],
            ['지방교육세', lastR.edu, pct(lastR.eduRate)]
        ];
        if (lastR.rural > 0) rows.push(['농어촌특별세', lastR.rural, pct(lastR.ruralRate)]);
        items.filter(i => i.amount > 0).forEach(i => rows.push([i.name, i.amount, '']));
        rows.push(['부가가치세', calcOther(items).vat, '보수액의 10%']);
        const text = rows.map(([name, amount, note]) => `${name}\t${amount}\t${note}`).join('\n');
        navigator.clipboard.writeText(text).then(() => {
            copyBtn.textContent = '복사 완료!';
            copyBtn.classList.add('copied');
            setTimeout(() => {
                copyBtn.textContent = '견적서 줄 복사';
                copyBtn.classList.remove('copied');
            }, 2000);
        });
    });
}

if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', initPage);
}
if (typeof module !== 'undefined') {
    module.exports = { calcLegalFee, calcBond, calcOther, calcInherit };
}
