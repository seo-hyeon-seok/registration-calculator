// 법무통 상속등기 비용 계산 로직과 화면 제어 (주택, 취득자 1명)

// ===== 법무통 수수료계산기(상속등기)에서 확인한 값 =====

// 법정 수수료(보수, 부가세 별도) 누진 구간. 공시지가 기준, 부동산 종류와 무관
const FEE_TIERS = [
    { upTo: 50000000, rate: 0 },        // 5천만 이하 250,000 고정
    { upTo: 100000000, rate: 0.0010 },
    { upTo: 300000000, rate: 0.0009 },
    { upTo: 500000000, rate: 0.0008 },
    { upTo: 1000000000, rate: 0.0007 },
    { upTo: 2000000000, rate: 0.0005 },
    { upTo: Infinity, rate: 0.0004 }
];
const BASE_FEE = 250000;
const STAMP_FEE = 15000;   // 증지대 (이폼 1건)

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

/**
 * 상속등기 비용 계산
 * @param {{price:number, over85:boolean, noHouse:boolean, isMetro:boolean, bondDiscount:number}} p
 */
function calcInherit(p) {
    const taxRate = p.noHouse ? 0.008 : 0.028;       // 무주택(1가구1주택 특례) 0.8%, 그 외 2.8%
    const eduRate = 0.0016;
    const ruralRate = p.over85 ? 0.002 : 0;           // 농특세는 85㎡ 초과만

    // 곱셈 부동소수점 오차를 피하려고 천분율 정수로 계산 후 10원 미만 절사
    const tax = Math.floor(Math.round(p.price * taxRate * 1e6) / 1e6 / 10) * 10;
    const edu = Math.floor(Math.round(p.price * eduRate * 1e6) / 1e6 / 10) * 10;
    const rural = Math.floor(Math.round(p.price * ruralRate * 1e6) / 1e6 / 10) * 10;

    const fee = calcLegalFee(p.price);
    const vat = Math.round(fee * 0.1);
    const bond = calcBond(p.price, p.isMetro, p.bondDiscount);

    return {
        tax, edu, rural,
        stamp: STAMP_FEE,
        fee, vat,
        total: tax + edu + rural + STAMP_FEE + fee + vat,   // 채권은 잔금일 별도 정산이라 제외
        bond
    };
}

// ===== 화면 =====

function fmt(n) {
    return Number(n).toLocaleString('ko-KR');
}

// 법무통 견적서 줄(항목명/금액/비고)로 변환
function buildRows(r, p) {
    const taxPct = p.noHouse ? '0.8%' : '2.8%';
    const rows = [
        ['취득세', r.tax, `${taxPct} (과세표준 ${fmt(p.price)}원)`],
        ['지방교육세', r.edu, '0.16%'],
    ];
    if (r.rural > 0) rows.push(['농어촌특별세', r.rural, '0.2% (85㎡ 초과)']);
    rows.push(['증지대', r.stamp, '']);
    rows.push(['법정 수수료', r.fee, '']);
    rows.push(['부가가치세', r.vat, '법정 수수료의 10%']);
    return rows;
}

function initPage() {
    const priceInput = document.getElementById('price');
    const bondRateInput = document.getElementById('bondRate');
    const calcBtn = document.getElementById('calcBtn');
    const resultBox = document.getElementById('result');
    const copyBtn = document.getElementById('copyBtn');
    let lastRows = [];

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

    calcBtn.addEventListener('click', () => {
        const price = Number(priceInput.value.replace(/[^\d]/g, ''));
        if (!price) {
            priceInput.focus();
            return;
        }
        const p = {
            price,
            over85: document.querySelector('input[name=area]:checked').value === 'over',
            noHouse: document.querySelector('input[name=house]:checked').value === 'none',
            isMetro: document.querySelector('input[name=region]:checked').value === 'metro',
            bondDiscount: Number(bondRateInput.value) || 0
        };
        const r = calcInherit(p);
        lastRows = buildRows(r, p);

        document.getElementById('rows').innerHTML = lastRows
            .map(([name, amount, note]) =>
                `<tr><td>${name}</td><td class="num">${fmt(amount)}원</td><td>${note}</td></tr>`)
            .join('');
        document.getElementById('total').textContent = `${fmt(r.total)}원`;
        document.getElementById('bondInfo').textContent = r.bond.amount > 0
            ? `채권 매입액 ${fmt(r.bond.amount)}원 (매입률 ${(r.bond.rate * 100).toFixed(1)}%) → 할인율 ${p.bondDiscount}% 적용 부담액 ${fmt(r.bond.cost)}원`
            : '채권 매입 대상 아님 (1천만 원 미만)';
        resultBox.classList.remove('hidden');
    });

    // 견적서에 붙여넣기 쉬운 탭 구분 텍스트로 복사
    copyBtn.addEventListener('click', () => {
        const text = lastRows.map(([name, amount, note]) => `${name}\t${amount}\t${note}`).join('\n');
        navigator.clipboard.writeText(text).then(() => {
            copyBtn.textContent = '복사됨';
            setTimeout(() => { copyBtn.textContent = '견적서 줄 복사'; }, 1500);
        });
    });
}

if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', initPage);
}
if (typeof module !== 'undefined') {
    module.exports = { calcLegalFee, calcBond, calcInherit };
}
