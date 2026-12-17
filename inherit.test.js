// inherit.js 계산 결과를 사무실 상속 사건카드 수식과 대조하는 테스트
const assert = require('assert');
const { calcInherit, calcLegalFee, calcOther, bubtongValues } = require('./inherit.js');

// [공시지가, 기본보수] 사건카드 H30 수식 (20억 초과는 0.04%로 바로잡은 값)
const fees = [[0,100000],[1e7,100000],[3e7,122000],[5e7,144000],[1e8,194000],[1.89e8,274100],[2e8,284000],[3e8,374000],
[5e8,534000],[1e9,884000],[2e9,1384000],[3e9,1784000]];
for (const [price, fee] of fees) assert.strictEqual(calcLegalFee(price), fee, `기본보수 ${price}`);

const base = { over85: false, noHouse: false, isMetro: true, bondDiscount: 0 };
// 2억 아파트: 취득세 5,600,000 + 교육세 320,000 + 기타 535,400 (보수 284,000 + 일당 50,000 의 부가세 33,400 포함)
let r = calcInherit({ ...base, price: 2e8 });
assert.deepStrictEqual([r.tax, r.edu, r.rural, r.vat, r.otherTotal, r.total], [5600000, 320000, 0, 33400, 535400, 6455400]);
assert.strictEqual(calcInherit({ ...base, price: 2e8, over85: true }).total, 6855400);
assert.strictEqual(calcInherit({ ...base, price: 2e8, noHouse: true }).total, 2455400);
assert.strictEqual(calcInherit({ ...base, price: 3e8 }).total, 9514400);
// 필지 수만큼 증지대 가산
assert.strictEqual(calcInherit({ ...base, type: 'land', price: 2e8, parcels: 3 }).items[0].amount, 54000);
// 농지 세율
r = calcInherit({ ...base, type: 'farm', price: 2e8 });
assert.deepStrictEqual([r.tax, r.edu, r.rural], [4600000, 120000, 400000]);
// 부가세는 vat 항목에만, 10원 단위 절사
assert.deepStrictEqual(calcOther([{ amount: 274150, vat: true }, { amount: 100000, vat: false }]), { vat: 27410, total: 401560 });
// 채권: 상속인 2명이면 1인분씩 계산해 합산
assert.strictEqual(calcInherit({ ...base, price: 2e8, bondDiscount: 13.16641 }).bond.cost, 1105978);
assert.strictEqual(calcInherit({ ...base, price: 2e8, bondDiscount: 13.16641, heirs: 2 }).bond.cost, 737318);
// 법무통용 복사: 합계(채권 제외)가 화면의 취득세 + 기타 비용과 같아야 함
r = calcInherit({ ...base, price: 2e8 });
const values = bubtongValues(r, r.items, { clientName: '홍길동', bondCost: 0, type: 'apt', deathDate: '' });
assert.deepStrictEqual(values.slice(0, 7), [5600000, 320000, 0, 0, 18000, 484000, 33400]);
assert.strictEqual(values.slice(0, 7).reduce((a, b) => a + b, 0), r.total);
assert.strictEqual(values[10], '상속');
console.log('모든 테스트 통과');
