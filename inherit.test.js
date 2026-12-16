// inherit.js 계산 결과를 사무실 상속 견적 엑셀(법무월드 기준) 역산값과 대조하는 테스트
const assert = require('assert');
const { calcInherit, calcLegalFee } = require('./inherit.js');

// [공시지가, 법정 수수료] 법무월드 기준 (기본보수 5천만 이하 210,000, 이후 구간 요율은 법무통과 동일)
const fees = [[0,210000],[5e6,210000],[1e7,210000],[3e7,210000],[5e7,210000],[6e7,220000],[7.5e7,235000],[8e7,240000],
[1e8,260000],[1.2e8,278000],[1.5e8,305000],[2e8,350000],[2.5e8,395000],[3e8,440000],[4e8,520000],[4.5e8,560000],
[5e8,600000],[5.5e8,635000],[6e8,670000],[7e8,740000],[8e8,810000],[9e8,880000],[1e9,950000],[1.2e9,1050000],
[1.5e9,1200000],[2e9,1450000],[3e9,1850000],[5e9,2650000]];
for (const [price, fee] of fees) assert.strictEqual(calcLegalFee(price), fee, `수수료 ${price}`);

const base = { over85: false, noHouse: false, isMetro: true, bondDiscount: 0 };
// 법무월드 2억 / 1주택 이상 / 85 이하: 취득세 5,600,000, 교육세 320,000, 보수 350,000, 부가세 65,000
// 증지대는 법무월드 표시값(17,000) 대신 사용자 지정 18,000 적용. 제반실비 300,000 + 제증명료 10,000 고정 포함
let r = calcInherit({ ...base, price: 2e8 });
assert.deepStrictEqual([r.tax, r.edu, r.rural, r.stamp, r.fee, r.vat], [5600000, 320000, 0, 18000, 350000, 65000]);
// 85 초과 → 농특세 400,000
r = calcInherit({ ...base, price: 2e8, over85: true });
assert.strictEqual(r.rural, 400000);
assert.strictEqual(r.total, 7063000);
// 무주택 → 취득세 1,600,000
r = calcInherit({ ...base, price: 2e8, noHouse: true });
assert.strictEqual(r.tax, 1600000);
assert.strictEqual(r.total, 2663000);
// 무주택 + 85 초과
r = calcInherit({ ...base, price: 2e8, noHouse: true, over85: true });
assert.strictEqual(r.total, 3063000);
// 3억 / 1주택 이상: 취득세 8,400,000
r = calcInherit({ ...base, price: 3e8 });
assert.strictEqual(r.tax, 8400000);
assert.strictEqual(r.total, 9722000);
// 6천만: 취득세 1,680,000
r = calcInherit({ ...base, price: 6e7 });
assert.strictEqual(r.tax, 1680000);
assert.strictEqual(r.total, 2376000);
// 채권 (무상취득 표, 법무월드와 동일 구조): 2억 광역시 4.2% = 8,400,000, 할인율 13.65% → 1,146,600
r = calcInherit({ ...base, price: 2e8, bondDiscount: 13.65 });
assert.strictEqual(r.bond.amount, 8400000);
assert.strictEqual(r.bond.cost, 1146600);
// 부동산 종류별 (증지대는 사용자 지정 18,000/필지로 치환)
r = calcInherit({ ...base, type: 'commercial', price: 5e8 });
assert.deepStrictEqual([r.tax, r.edu, r.rural, r.total], [14000000, 800000, 1000000, 16818000]);
r = calcInherit({ ...base, type: 'commercial', price: 3e7 });
assert.strictEqual(r.total, 1537000);
r = calcInherit({ ...base, type: 'land', price: 2e8, parcels: 3 });
assert.strictEqual(r.stamp, 54000);
assert.strictEqual(r.total, 7099000);
r = calcInherit({ ...base, type: 'house', price: 2e8, parcels: 3 });
assert.strictEqual(r.total, 6699000);
// 농지 (법무월드 엑셀 기준 취득세 2.3% / 교육세 0.06% / 농특세 0.2%, 85㎡ 구분 없이 항상 적용)
r = calcInherit({ ...base, type: 'farm', price: 2e8 });
assert.deepStrictEqual([r.tax, r.edu, r.rural, r.total], [4600000, 120000, 400000, 5863000]);
r = calcInherit({ ...base, type: 'farm', price: 2e8, parcels: 3 });
assert.strictEqual(r.total, 5899000);
r = calcInherit({ ...base, type: 'farm', price: 5e8 });
assert.strictEqual(r.total, 13818000);

// 상속인 다수 (법무월드 상속-공동주택 실측, 2026-12-16, 2억/서울/할인율 13.16641%)
// 1명: 채권 매입 8,400,000 / 부담액 1,105,978. 세금·증지대·보수는 상속인 수와 무관(법무월드에서 2명으로 바꿔도 불변 확인).
r = calcInherit({ ...base, price: 2e8, bondDiscount: 13.16641 });
assert.deepStrictEqual([r.tax, r.edu, r.rural, r.stamp, r.fee, r.bond.amount, r.bond.cost], [5600000, 320000, 0, 18000, 350000, 8400000, 1105978]);
// 2명 균등분할: 1인당 1억(5천만~1.5억 구간 2.8%)씩 누진표 적용 -> 매입 5,600,000 / 부담액 737,318 (세금·증지대·보수는 1명과 동일)
r = calcInherit({ ...base, price: 2e8, bondDiscount: 13.16641, heirs: 2 });
assert.deepStrictEqual([r.tax, r.edu, r.rural, r.stamp, r.fee], [5600000, 320000, 0, 18000, 350000]);
assert.deepStrictEqual([r.bond.amount, r.bond.cost], [5600000, 737318]);

console.log('모든 테스트 통과');
