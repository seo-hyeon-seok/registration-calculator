// inherit.js 계산 결과를 법무통 수수료계산기 실측값과 대조하는 테스트
const assert = require('assert');
const { calcInherit, calcLegalFee } = require('./inherit.js');

// [공시지가, 법정 수수료] 법무통 실측 (2026-12-15)
const fees = [[0,250000],[5e6,250000],[1e7,250000],[3e7,250000],[5e7,250000],[6e7,260000],[7.5e7,275000],[8e7,280000],
[1e8,300000],[1.2e8,318000],[1.5e8,345000],[2e8,390000],[2.5e8,435000],[3e8,480000],[4e8,560000],[4.5e8,600000],
[5e8,640000],[5.5e8,675000],[6e8,710000],[7e8,780000],[8e8,850000],[9e8,920000],[1e9,990000],[1.2e9,1090000],
[1.5e9,1240000],[2e9,1490000],[3e9,1890000],[5e9,2690000]];
for (const [price, fee] of fees) assert.strictEqual(calcLegalFee(price), fee, `수수료 ${price}`);

const base = { over85: false, noHouse: false, isMetro: true, bondDiscount: 0 };
// 법무통 2억 / 1주택 이상 / 85 이하: 취득세 5,600,000(사이트는 -10원 오차), 교육 320,000, 보수 390,000, 부가세 39,000
// 증지대는 법무통 표시값(15,000) 대신 사용자 지정 18,000 적용 (2026-12-16)
let r = calcInherit({ ...base, price: 2e8 });
assert.deepStrictEqual([r.tax, r.edu, r.rural, r.stamp, r.fee, r.vat], [5600000, 320000, 0, 18000, 390000, 39000]);
// 85 초과 → 농특세 400,000, 총 6,767,000 (사이트 6,763,990 + 증지대 차액 3,000)
r = calcInherit({ ...base, price: 2e8, over85: true });
assert.strictEqual(r.rural, 400000);
assert.strictEqual(r.total, 6767000);
// 무주택 → 취득세 1,600,000, 총 2,367,000
r = calcInherit({ ...base, price: 2e8, noHouse: true });
assert.strictEqual(r.tax, 1600000);
assert.strictEqual(r.total, 2367000);
// 무주택 + 85 초과 → 총 2,767,000
r = calcInherit({ ...base, price: 2e8, noHouse: true, over85: true });
assert.strictEqual(r.total, 2767000);
// 3억 / 1주택 이상: 취득세 8,400,000, 총 9,426,000
r = calcInherit({ ...base, price: 3e8 });
assert.strictEqual(r.tax, 8400000);
assert.strictEqual(r.total, 9426000);
// 6천만: 취득세 1,680,000, 총 2,080,000
r = calcInherit({ ...base, price: 6e7 });
assert.strictEqual(r.tax, 1680000);
assert.strictEqual(r.total, 2080000);
// 채권 (무상취득 표): 2억 광역시 4.2% = 8,400,000, 할인율 13.65% → 1,146,600
r = calcInherit({ ...base, price: 2e8, bondDiscount: 13.65 });
assert.strictEqual(r.bond.amount, 8400000);
assert.strictEqual(r.bond.cost, 1146600);
// 부동산 종류별 (법무통 실측, 증지대는 사용자 지정 18,000/필지로 치환)
r = calcInherit({ ...base, type: 'commercial', price: 5e8 });   // 사이트 16,518,990 + 증지대 차액 3,000
assert.deepStrictEqual([r.tax, r.edu, r.rural, r.total], [14000000, 800000, 1000000, 16522000]);
r = calcInherit({ ...base, type: 'commercial', price: 3e7 });   // 사이트 1,237,990 + 증지대 차액 3,000
assert.strictEqual(r.total, 1241000);
r = calcInherit({ ...base, type: 'land', price: 2e8, parcels: 3 });   // 사이트 6,793,990 + 증지대 차액 9,000(3필지)
assert.strictEqual(r.stamp, 54000);
assert.strictEqual(r.total, 6803000);
r = calcInherit({ ...base, type: 'house', price: 2e8, parcels: 3 });   // 사이트 6,393,990 + 증지대 차액 9,000(3필지)
assert.strictEqual(r.total, 6403000);
r = calcInherit({ ...base, type: 'farm', price: 2e8 });   // 사이트 804,000 + 증지대 차액 3,000
assert.deepStrictEqual([r.tax, r.edu, r.rural, r.total], [0, 360000, 0, 807000]);
r = calcInherit({ ...base, type: 'farm', price: 2e8, parcels: 3 });   // 사이트 834,000 + 증지대 차액 9,000(3필지)
assert.strictEqual(r.total, 843000);
r = calcInherit({ ...base, type: 'farm', price: 5e8 });   // 사이트 1,619,000 + 증지대 차액 3,000
assert.strictEqual(r.total, 1622000);

// 상속인 다수 (법무월드 상속-공동주택 실측, 2026-12-16, 2억/서울/할인율 13.16641%)
// 1명: 채권 매입 8,400,000 / 부담액 1,105,978. 세금·증지대·보수는 상속인 수와 무관(법무월드에서 2명으로 바꿔도 불변 확인).
r = calcInherit({ ...base, price: 2e8, bondDiscount: 13.16641 });
assert.deepStrictEqual([r.tax, r.edu, r.rural, r.stamp, r.fee, r.bond.amount, r.bond.cost], [5600000, 320000, 0, 18000, 390000, 8400000, 1105978]);
// 2명 균등분할: 1인당 1억(5천만~1.5억 구간 2.8%)씩 누진표 적용 -> 매입 5,600,000 / 부담액 737,318 (세금·증지대·보수는 1명과 동일)
r = calcInherit({ ...base, price: 2e8, bondDiscount: 13.16641, heirs: 2 });
assert.deepStrictEqual([r.tax, r.edu, r.rural, r.stamp, r.fee], [5600000, 320000, 0, 18000, 390000]);
assert.deepStrictEqual([r.bond.amount, r.bond.cost], [5600000, 737318]);

console.log('모든 테스트 통과');
