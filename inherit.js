// 법무월드 상속등기 비용 계산 로직과 화면 제어 (상속인 다수 지분 균등분할 지원, 아파트·주택·상가·농지·농지외)

// ===== 사무실 상속 견적 엑셀(법무월드 기준, 실제 견적서 작성에 사용)에서 역산한 값 =====

// 법정 수수료(보수, 부가세 별도) 누진 구간. 공시지가 기준, 부동산 종류와 무관
const FEE_TIERS = [
    { upTo: 50000000, rate: 0 },        // 5천만 이하 210,000 고정
    { upTo: 100000000, rate: 0.0010 },
    { upTo: 300000000, rate: 0.0009 },
    { upTo: 500000000, rate: 0.0008 },
    { upTo: 1000000000, rate: 0.0007 },
    { upTo: 2000000000, rate: 0.0005 },
    { upTo: 20000000000, rate: 0.0004 },
    { upTo: Infinity, rate: 0.0001 }
];
const BASE_FEE = 210000;
const STAMP_FEE = 18000;   // 증지대 (필지당, 이폼 1건). 법무통 계산기 표시값은 15,000이나 사용자 지정으로 18,000 적용 (2026-12-16)
const EXTRA_VAT_BASE = 300000;   // 채권매입매도신청 40,000 + 세금신고납부대행 50,000 + 원인증서작성 50,000 + 교통비 및 일당 160,000 (법무월드 고정 실비, 부가세 과세표준에 포함)
const EXTRA_NO_VAT = 10000;      // 제증명료 (법무월드 고정, 부가세 없음)

// 국민주택채권 무상취득 매입률 (천분율 → 소수). metro=특별·광역시, other=기타
const BOND_FREE_TABLE = [
    { min: 0, max: 10000000, metro: 0, other: 0 },
    { min: 10000000, max: 50000000, metro: 0.018, other: 0.014 },
    { min: 50000000, max: 150000000, metro: 0.028, other: 0.025 },
    { min: 150000000, max: Infinity, metro: 0.042, other: 0.039 }
];

// ===== 계산 =====

// 법정 수수료(부가세 별도)
function calcLegalFee(price) {
    let fee = BASE_FEE;
    let lower = 50000000;
    for (const tier of FEE_TIERS) {
        if (price <= lower) break;
        fee += (Math.min(price, tier.upTo) - lower) * tier.rate;
        lower = tier.upTo;
        if (price <= tier.upTo) break;
    }
    return Math.round(fee);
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

    const stamp = STAMP_FEE * parcels;
    const fee = calcLegalFee(p.price);
    const vat = Math.floor((fee + EXTRA_VAT_BASE) / 100) * 10;   // 부가세 과세표준 = 법정수수료 + 제반실비, 10원 단위 절사
    const bond = calcBondShared(p.price, heirs, p.isMetro, p.bondDiscount);

    return {
        tax, edu, rural, stamp, fee, vat, taxRate, eduRate, ruralRate, parcels, heirs,
        total: tax + edu + rural + stamp + fee + EXTRA_VAT_BASE + EXTRA_NO_VAT + vat,   // 채권은 잔금일 별도 정산이라 제외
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
    const feeInput = document.getElementById('feeInput');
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

    // 법정 수수료를 직접 수정하면 부가가치세·기타비용·총액을 다시 계산
    function recalcOther() {
        if (!lastR || !lastP) return;
        const fee = Number(feeInput.value.replace(/[^\d]/g, '')) || 0;
        const vat = Math.floor((fee + EXTRA_VAT_BASE) / 100) * 10;
        const otherTotal = lastR.stamp + fee + EXTRA_VAT_BASE + EXTRA_NO_VAT + vat;
        const bondCost = lastP.type === 'farm' ? 0 : lastR.bond.cost;
        document.getElementById('vatAmount').textContent = `${fmt(vat)}원`;
        document.getElementById('otherTotal').textContent = `${fmt(otherTotal)}원`;
        document.getElementById('summaryOther').textContent = `${fmt(otherTotal)}원`;
        document.getElementById('grandTotal').textContent = `${fmt(lastR.tax + lastR.edu + lastR.rural + bondCost + otherTotal)}원`;
    }
    feeInput.addEventListener('input', () => {
        const digits = feeInput.value.replace(/[^\d]/g, '');
        feeInput.value = digits ? fmt(digits) : '';
        recalcOther();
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

        // 기타 비용
        document.getElementById('stampAmount').textContent = `${fmt(r.stamp)}원`;
        document.getElementById('extraFeeAmount').textContent = `${fmt(EXTRA_VAT_BASE)}원`;
        document.getElementById('certFeeAmount').textContent = `${fmt(EXTRA_NO_VAT)}원`;
        feeInput.value = fmt(r.fee);
        document.getElementById('vatAmount').textContent = `${fmt(r.vat)}원`;
        const otherTotal = r.stamp + r.fee + EXTRA_VAT_BASE + EXTRA_NO_VAT + r.vat;
        document.getElementById('otherTotal').textContent = `${fmt(otherTotal)}원`;

        // 총 등기비용 (채권은 농지일 때만 별도 정산이라 제외)
        const bondCost = p.type === 'farm' ? 0 : r.bond.cost;
        document.getElementById('summaryTax').textContent = `${fmt(r.tax + r.edu + r.rural)}원`;
        document.getElementById('summaryBond').textContent = `${fmt(bondCost)}원`;
        document.getElementById('summaryOther').textContent = `${fmt(otherTotal)}원`;
        document.getElementById('grandTotal').textContent = `${fmt(r.tax + r.edu + r.rural + bondCost + otherTotal)}원`;

        resultBox.classList.remove('hidden');
    });

    // 견적서에 붙여넣기 쉬운 탭 구분 텍스트로 복사 (법정 수수료는 수정한 값 기준)
    copyBtn.addEventListener('click', () => {
        if (!lastR || !lastP) return;
        const fee = Number(feeInput.value.replace(/[^\d]/g, '')) || lastR.fee;
        const vat = Math.floor((fee + EXTRA_VAT_BASE) / 100) * 10;
        const pct = v => `${+(v * 100).toFixed(2)}%`;
        const rows = [
            ['취득세', lastR.tax, `${pct(lastR.taxRate)} (과세표준 ${fmt(lastP.price)}원)`],
            ['지방교육세', lastR.edu, pct(lastR.eduRate)]
        ];
        if (lastR.rural > 0) rows.push(['농어촌특별세', lastR.rural, pct(lastR.ruralRate)]);
        rows.push(['증지대', lastR.stamp, lastR.parcels > 1 ? `18,000원 x ${lastR.parcels}필지` : '']);
        rows.push(['제반 실비', EXTRA_VAT_BASE, '채권매입매도신청·세금신고대행·원인증서작성·교통비 및 일당']);
        rows.push(['법정 수수료', fee, '']);
        rows.push(['부가가치세', vat, '(법정 수수료 + 제반 실비)의 10%, 10원 단위 절사']);
        rows.push(['제증명료', EXTRA_NO_VAT, '']);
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
    module.exports = { calcLegalFee, calcBond, calcInherit };
}
