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
// 법무통 2억 / 1주택 이상 / 85 이하: 취득세 5,600,000(사이트는 -10원 오차), 교육 320,000, 증지 15,000, 보수 390,000, 부가세 39,000
let r = calcInherit({ ...base, price: 2e8 });
assert.deepStrictEqual([r.tax, r.edu, r.rural, r.stamp, r.fee, r.vat], [5600000, 320000, 0, 15000, 390000, 39000]);
// 85 초과 → 농특세 400,000, 총 6,764,000 (사이트 6,763,990)
r = calcInherit({ ...base, price: 2e8, over85: true });
assert.strictEqual(r.rural, 400000);
assert.strictEqual(r.total, 6764000);
// 무주택 → 취득세 1,600,000, 총 2,364,000
r = calcInherit({ ...base, price: 2e8, noHouse: true });
assert.strictEqual(r.tax, 1600000);
assert.strictEqual(r.total, 2364000);
// 무주택 + 85 초과 → 총 2,764,000
r = calcInherit({ ...base, price: 2e8, noHouse: true, over85: true });
assert.strictEqual(r.total, 2764000);
// 3억 / 1주택 이상: 취득세 8,400,000, 총 9,423,000
r = calcInherit({ ...base, price: 3e8 });
assert.strictEqual(r.tax, 8400000);
assert.strictEqual(r.total, 9423000);
// 6천만 총합: 1,679,990 → 사이트 오차분 +10 = 1,680,000
r = calcInherit({ ...base, price: 6e7 });
assert.strictEqual(r.tax, 1680000);
assert.strictEqual(r.total, 2076990 + 10);
// 채권 (무상취득 표): 2억 광역시 4.2% = 8,400,000, 할인율 13.65% → 1,146,600
r = calcInherit({ ...base, price: 2e8, bondDiscount: 13.65 });
assert.strictEqual(r.bond.amount, 8400000);
assert.strictEqual(r.bond.cost, 1146600);
console.log('모든 테스트 통과');
