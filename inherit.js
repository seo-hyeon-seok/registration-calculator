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

// 법무통 자동채움 스크립트가 읽는 값. 앞 10칸은 이전등기 "법무통용 복사"와 같은 순서
// [취득세, 교육세, 농특세, 인지대, 증지대, 보수료, 부가세, 이름, 적용세율, 채권부담액, '상속', 부동산종류, 상속개시일]
function bubtongValues(r, items, info) {
    const stamp = items.filter(i => i.key === 'stamp').reduce((sum, i) => sum + i.amount, 0);
    const fees = items.filter(i => i.key !== 'stamp').reduce((sum, i) => sum + i.amount, 0);
    return [
        r.tax, r.edu, r.rural, 0, stamp, fees, calcOther(items).vat,
        info.clientName, '', info.bondCost > 0 ? info.bondCost : '',
        '상속', info.type, info.deathDate
    ];
}

// ===== 화면 =====

function fmt(n) {
    return Number(n).toLocaleString('ko-KR');
}

// 견적서(영수증) 새 창 HTML. 이전등기 견적서와 같은 모양
function receiptHtml(r, p, v) {
    const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const row = (label, amount) => `<tr><td class="label">${label}</td><td class="right">${fmt(amount)}원</td></tr>`;
    const subtotal = (label, amount) => `<tr class="subtotal"><td>${label}</td><td class="right">${fmt(amount)}원</td></tr>`;
    const today = new Date().toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' });
    const bondBlock = p.type === 'farm'
        ? '<tr><td class="label">국민주택채권</td><td class="right">별도 확인</td></tr>'
        : row('채권매입액', r.bond.amount) + subtotal(`실부담액 (할인매도) ${p.bondDiscount}%`, v.bondCost);

    return `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="UTF-8">
<title>상속등기 비용 견적서</title>
<script src="https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js"><\/script>
<style>
  * { margin:0; padding:0; box-sizing:border-box; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
  body { font-family:'Pretendard', -apple-system, sans-serif; color:#2c2416; background:#fff; padding:15mm 0 8mm; font-size:13px; line-height:1.5; }
  .page { max-width:130mm; margin:0 auto; }
  h1 { text-align:center; font-size:23px; font-weight:900; letter-spacing:2px; color:#3d3229; padding-bottom:3mm; border-bottom:2px solid #3d3229; margin-bottom:3mm; }
  .date { text-align:center; font-size:12px; color:#8b7355; margin-bottom:3mm; }
  table { width:100%; border-collapse:collapse; margin-bottom:3mm; }
  .info-table td { padding:3px 6px; border:1px solid #d0c4b0; }
  .info-table td.label { background:#f5f0e8; color:#6b5d4d; font-weight:600; width:18%; text-align:center; }
  .section-title { background:#3d3229; color:#fff; padding:7px 8px; font-weight:600; border-radius:3px 3px 0 0; }
  .detail-table { border:1px solid #e0d6c8; border-top:none; }
  .detail-table td { padding:4px 8px; border-bottom:1px solid #e0d6c8; }
  .detail-table tr.subtotal td { background:#faf7f2; font-weight:600; }
  .detail-table td.right { text-align:right; }
  .detail-table td.label { color:#6b5d4d; }
  .total-bar { background:#3d3229; color:#fff; border-radius:4px; padding:6px 10px; display:flex; justify-content:space-between; align-items:center; margin-bottom:2mm; }
  .total-bar .amount { color:#f5c842; font-size:17px; font-weight:700; }
  .summary { display:flex; font-size:12px; color:#6b5d4d; border:1px solid #e0d6c8; border-radius:3px; margin-bottom:3mm; }
  .summary div { flex:1; padding:3px 6px; text-align:center; border-right:1px solid #e0d6c8; }
  .summary div:last-child { border-right:none; }
  .summary .val { font-weight:600; color:#3d3229; font-size:13px; }
  .disclaimer { margin-top:3mm; padding:3px 6px; background:#f5f0e8; border-left:3px solid #8b7355; font-size:11px; color:#8b7355; }
  .toolbar { position:fixed; top:0; left:0; right:0; background:#3d3229; padding:10px 20px; display:flex; gap:10px; justify-content:flex-end; }
  .toolbar button { padding:8px 18px; border:none; border-radius:6px; font-size:13px; cursor:pointer; font-family:inherit; font-weight:600; }
  .btn-image { background:#a08060; color:#fff; }
  .btn-pdf { background:#f5c842; color:#3d3229; }
  .btn-close { background:transparent; color:#f5f0e8; border:1px solid rgba(255,255,255,0.4) !important; }
  @media print { .toolbar { display:none; } @page { margin:0; } }
</style>
</head>
<body>
<div class="toolbar">
  <button class="btn-image" onclick="saveImage()">이미지 저장</button>
  <button class="btn-pdf" onclick="window.print()">PDF 저장 / 인쇄</button>
  <button class="btn-close" onclick="window.close()">✕ 닫기</button>
</div>
<div style="height:50px;"></div>
<div class="page" id="receipt-page">
  <h1>상속등기 비용 견적서</h1>
  <div class="date">${today}</div>
  <table class="info-table">
    <tr>
      <td class="label">고객명</td><td>${esc(v.clientName || '-')}</td>
      <td class="label">사건명</td><td>소유권이전(상속)</td>
    </tr>
    <tr>
      <td class="label">공시지가</td><td><strong>${fmt(p.price)}원</strong></td>
      <td class="label">상속개시일</td><td>${esc(v.deathDate || '-')}</td>
    </tr>
    <tr><td class="label">주소</td><td colspan="3">${esc(v.address || '-')}</td></tr>
  </table>

  <div class="section-title">취득세 관련</div>
  <table class="detail-table">
    ${row(`취득세 (${+(r.taxRate * 100).toFixed(2)}%)`, r.tax)}
    ${row('지방교육세', r.edu)}
    ${r.rural > 0 ? row('농어촌특별세', r.rural) : ''}
    ${subtotal('소계', v.taxTotal)}
  </table>

  <div class="section-title">국민주택채권</div>
  <table class="detail-table">${bondBlock}</table>

  <div class="section-title">보수료 및 기타비용</div>
  <table class="detail-table">
    ${v.items.filter(i => i.amount > 0).map(i => row(esc(i.name), i.amount)).join('')}
    ${row('부가가치세', v.other.vat)}
    ${subtotal('소계', v.other.total)}
  </table>

  <div class="total-bar"><span>총 등기비용</span><span class="amount">${fmt(v.grandTotal)}원</span></div>
  <div class="summary">
    <div>취득세 관련<br><span class="val">${fmt(v.taxTotal)}원</span></div>
    <div>채권 실부담금<br><span class="val">${fmt(v.bondCost)}원</span></div>
    <div>보수료 및 기타<br><span class="val">${fmt(v.other.total)}원</span></div>
  </div>
  <div class="disclaimer">※ 본 견적서는 예상 금액이며 국민주택채권은 등기 당일 시세로 변동 됩니다.</div>
</div>
<script>
function saveImage() {
  var btn = document.querySelector('.btn-image');
  btn.textContent = '저장 중...';
  btn.disabled = true;
  html2canvas(document.getElementById('receipt-page'), { scale: 2, backgroundColor: '#ffffff' }).then(function (canvas) {
    var out = document.createElement('canvas');
    out.width = canvas.width + 80;
    out.height = canvas.height + 80;
    var ctx = out.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(canvas, 40, 40);
    var a = document.createElement('a');
    a.download = '상속등기비용견적서.png';
    a.href = out.toDataURL('image/png');
    a.click();
    btn.textContent = '이미지 저장';
    btn.disabled = false;
  });
}
<\/script>
</body>
</html>`;
}

function initPage() {
    const priceInput = document.getElementById('price');
    const bondRateInput = document.getElementById('bondRate');
    const calcBtn = document.getElementById('calcBtn');
    const resultBox = document.getElementById('result');
    const otherRows = document.getElementById('otherRows');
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
        // 공시가격 자동 조회는 아파트·주택만 지원 (상가·농지·농지외 토지는 건물/토지 분리 입력이 필요해 범위 밖)
        const isApt = typeOf() === 'apt' || typeOf() === 'house';
        document.getElementById('aptLookup').classList.toggle('hidden', !isApt || !window.VWORLD_KEY);
    }
    document.querySelectorAll('input[name=type]').forEach(el => el.addEventListener('change', updateVisibility));
    updateVisibility();

    // 금액 입력에 천 단위 콤마
    priceInput.addEventListener('input', () => {
        const digits = priceInput.value.replace(/[^\d]/g, '');
        priceInput.value = digits ? fmt(digits) : '';
    });

    // 오늘의 채권할인율 자동 입력 (기존 bond_rate.json 재사용). URL 파라미터 자동채움이 계산 전에 기다린다
    const bondRateReady = fetch('bond_rate.json')
        .then(res => res.json())
        .then(d => {
            bondRateInput.value = d.rate;
            bondRateInput.placeholder = `${d.date} 기준`;
        })
        .catch(() => { /* 직접 입력 가능하므로 무시 */ });

    // ===== 아파트·주택 공시가격 조회 (브이월드 공동주택가격, calculator.js와 동일한 JSONP 방식) =====
    const VWORLD_DOMAIN = 'seo-hyeon-seok.github.io';
    const addressInput = document.getElementById('address');
    const aptLookupBtn = document.getElementById('aptLookupBtn');
    const aptLookupMsg = document.getElementById('aptLookupMsg');

    function vworldJsonp(url) {
        return new Promise((resolve, reject) => {
            const cb = 'vwCb' + Date.now() + Math.floor(Math.random() * 1000000);
            const script = document.createElement('script');
            const cleanup = () => { clearTimeout(timer); delete window[cb]; script.remove(); };
            const timer = setTimeout(() => { cleanup(); reject(new Error('응답 시간이 초과되었습니다.')); }, 15000);
            window[cb] = data => { cleanup(); resolve(data); };
            script.onerror = () => { cleanup(); reject(new Error('조회 서비스에 연결하지 못했습니다.')); };
            script.src = url + '&callback=' + cb;
            document.head.appendChild(script);
        });
    }

    // 지번주소 → PNU(필지고유번호). 도로명주소면 지번주소로 한 번 바꿔서 다시 찾는다
    async function findPnu(address, key) {
        const search = async (query, category) => {
            const data = await vworldJsonp('https://api.vworld.kr/req/search?service=search&request=search&version=2.0&crs=EPSG:4326&size=1&page=1&type=address&format=json'
                + '&category=' + category + '&query=' + encodeURIComponent(query) + '&key=' + key);
            const res = data.response;
            return res && res.status === 'OK' ? res.result.items[0] : null;
        };
        const parcel = await search(address, 'parcel');
        if (parcel) return parcel.id;
        const road = await search(address, 'road');
        if (road && /^\d{19}$/.test(road.id)) return road.id;
        if (road && road.address && road.address.parcel) {
            const again = await search(road.address.parcel, 'parcel');
            if (again) return again.id;
        }
        return null;
    }

    // 공시가격은 4월 말에 공시되므로 올해 → 전년 순서로 찾는다
    async function fetchAptPrices(pnu, dong, ho, key) {
        const thisYear = new Date().getFullYear();
        const dongNames = dong ? [dong, dong + '동'] : [''];
        for (const year of [thisYear, thisYear - 1]) {
            for (const dongName of dongNames) {
                const url = 'https://api.vworld.kr/ned/data/getApartHousingPriceAttr?format=json&numOfRows=100&pageNo=1'
                    + '&key=' + key + '&domain=' + VWORLD_DOMAIN + '&pnu=' + pnu + '&stdrYear=' + year
                    + (dongName ? '&dongNm=' + encodeURIComponent(dongName) : '') + '&hoNm=' + encodeURIComponent(ho);
                const data = await vworldJsonp(url);
                const res = data.apartHousingPrices;
                if (res && Array.isArray(res.field) && res.field.length) return res.field;
                if (res && res.resultCode === 'INCORRECT_KEY') throw new Error('인증키 정보가 올바르지 않습니다.');
            }
        }
        return [];
    }

    function showAptMsg(text, type) {
        aptLookupMsg.textContent = text;
        aptLookupMsg.classList.toggle('error', type === 'error');
        aptLookupMsg.classList.toggle('ok', type === 'ok');
    }

    // 공시가격을 조회해 공시지가 칸을 채운다. 성공하면 true (addressOverride: URL 파라미터 자동채움이 주소를 따로 넘길 때)
    async function runAptLookup(addressOverride) {
        const key = window.VWORLD_KEY;
        if (!key) { showAptMsg('조회 인증키가 설정되지 않았습니다. (vworld-config.js)', 'error'); return false; }

        const address = (addressOverride || addressInput.value.replace(/\s*\(.*\)\s*$/, '')).trim();
        const dong = document.getElementById('aptDong').value.trim().replace(/동$/, '');
        const ho = document.getElementById('aptHo').value.trim().replace(/호$/, '');
        if (!address) { showAptMsg('부동산 주소를 먼저 입력해 주세요.', 'error'); return false; }
        if (!ho) { showAptMsg('호수를 입력해 주세요.', 'error'); return false; }

        aptLookupBtn.disabled = true;
        showAptMsg('공시가격을 조회하는 중입니다...');
        try {
            const pnu = await findPnu(address, key);
            if (!pnu) { showAptMsg('주소를 찾지 못했습니다.', 'error'); return false; }

            const rows = await fetchAptPrices(pnu, dong, ho, key);
            if (!rows.length) { showAptMsg('해당 동·호의 공시가격을 찾지 못했습니다. 동·호를 확인해 주세요.', 'error'); return false; }

            const units = new Map(rows.map(r => [r.dongNm + '|' + r.hoNm, r]));
            if (units.size > 1) { showAptMsg('같은 호가 여러 동에 있습니다. 동도 입력해 주세요.', 'error'); return false; }

            const unit = units.values().next().value;
            priceInput.value = fmt(Number(unit.pblntfPc));
            showAptMsg(unit.aphusNm + ' ' + (unit.dongNm ? unit.dongNm.replace(/동$/, '') + '동 ' : '') + unit.hoNm + '호 · 전용 ' + unit.prvuseAr + '㎡ · '
                + unit.stdrYear + '년 공시가격을 조회했습니다.', 'ok');
            return true;
        } catch (e) {
            showAptMsg('조회에 실패했습니다. ' + e.message, 'error');
            return false;
        } finally {
            aptLookupBtn.disabled = false;
        }
    }

    aptLookupBtn.addEventListener('click', () => runAptLookup());

    // URL 쿼리파라미터 자동채움 (법무통_견적자동화 calc.py 연동용). address 파라미터가 있을 때만 동작
    async function applyUrlParams() {
        const params = new URLSearchParams(window.location.search);
        if (!params.has('address')) return;

        const type = params.get('type');
        if (type && TYPE_RULES[type]) {
            const typeRadio = document.querySelector(`input[name=type][value="${type}"]`);
            if (typeRadio) { typeRadio.checked = true; updateVisibility(); }
        }

        const clientNameInput = document.getElementById('clientName');
        if (clientNameInput && params.get('clientName')) clientNameInput.value = params.get('clientName');

        if (params.get('deathDate')) document.getElementById('deathDate').value = params.get('deathDate');
        if (params.get('parcels')) document.getElementById('parcels').value = params.get('parcels');
        if (params.get('heirs')) document.getElementById('heirs').value = params.get('heirs');
        if (params.has('over85')) {
            const radio = document.querySelector(`input[name=area][value="${params.get('over85') === '1' ? 'over' : 'under'}"]`);
            if (radio) radio.checked = true;
        }
        if (params.has('noHouse')) {
            const radio = document.querySelector(`input[name=house][value="${params.get('noHouse') === '1' ? 'none' : 'one'}"]`);
            if (radio) radio.checked = true;
        }
        const region = params.get('region');
        if (region) {
            const radio = document.querySelector(`input[name=region][value="${region}"]`);
            if (radio) radio.checked = true;
        }

        addressInput.value = params.get('address');
        addressInput.dispatchEvent(new Event('input'));

        // 주소 끝의 "2314동 803호"를 동·호 칸으로 옮기고, 괄호와 동·호를 뗀 기본주소를 조회에 쓴다
        let lookupAddress = '';
        const unitMatch = addressInput.value.match(/(\S+?)\s*동\s+(\d+)\s*호\s*$/) || addressInput.value.match(/\s()(\d+)\s*호\s*$/);
        const isApt = (type || typeOf()) === 'apt' || (type || typeOf()) === 'house';
        if (isApt && unitMatch) {
            document.getElementById('aptDong').value = unitMatch[1];
            document.getElementById('aptHo').value = unitMatch[2];
            lookupAddress = addressInput.value.replace(unitMatch[0], '').replace(/\s*\([^)]*\)/g, '').trim();
        }

        // 공시가격을 조회해 공시지가 칸을 채운 뒤 계산한다 (조회 실패해도 계산은 진행, price 파라미터가 직접 오면 그 값을 그대로 씀)
        if (params.get('price')) {
            priceInput.value = fmt(params.get('price'));
        } else if (isApt && lookupAddress) {
            await runAptLookup(lookupAddress);
        }

        await bondRateReady;   // 오늘 채권할인율이 들어오기 전에 계산하면 기본값(빈 칸)으로 계산된다
        calcBtn.click();
    }

    applyUrlParams();

    const toNumber = text => Number(String(text).replace(/[^\d]/g, '')) || 0;

    // 화면의 기타 비용 줄(기본 항목 + 추가 항목)을 읽음
    function readItems() {
        return [...otherRows.querySelectorAll('.other-row')].map(row => {
            const nameInput = row.querySelector('.item-name');
            const vatCheck = row.querySelector('.item-vat');
            return {
                key: row.dataset.key || '',
                name: nameInput ? nameInput.value.replace(/\s+/g, ' ').trim() || '추가 항목' : row.dataset.name,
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
        r.items.forEach(item => addRow(`<span>${item.name}</span>${amountHtml(item.amount)}`, { key: item.key, name: item.name, vat: item.vat }));
        added.forEach(row => otherRows.appendChild(row));

        // 총 등기비용 (채권은 농지일 때만 별도 정산이라 제외)
        document.getElementById('summaryTax').textContent = `${fmt(r.tax + r.edu + r.rural)}원`;
        document.getElementById('summaryBond').textContent = `${fmt(p.type === 'farm' ? 0 : r.bond.cost)}원`;
        recalc();

        resultBox.classList.remove('hidden');
    });

    // 화면에 보이는 값(수정·추가 반영)을 모음
    function snapshot() {
        const items = readItems();
        const other = calcOther(items);
        const taxTotal = lastR.tax + lastR.edu + lastR.rural;
        const bondCost = lastP.type === 'farm' ? 0 : lastR.bond.cost;
        return {
            items, other, taxTotal, bondCost,
            grandTotal: taxTotal + bondCost + other.total,
            clientName: document.getElementById('clientName').value.replace(/\s+/g, ' ').trim(),
            address: document.getElementById('address').value.trim(),
            deathDate: document.getElementById('deathDate').value,
            type: lastP.type
        };
    }

    const pct = v => `${+(v * 100).toFixed(2)}%`;

    function copyText(button, label, text) {
        navigator.clipboard.writeText(text).then(() => {
            button.textContent = '복사 완료!';
            button.classList.add('copied');
            setTimeout(() => {
                button.textContent = label;
                button.classList.remove('copied');
            }, 2000);
        });
    }

    const copyAllBtn = document.getElementById('copyAllBtn');
    copyAllBtn.addEventListener('click', () => {
        if (!lastR) return;
        const v = snapshot();
        const lines = [
            '[상속등기 비용 견적]',
            '',
            `취득세(${pct(lastR.taxRate)}): ${fmt(lastR.tax)}원`,
            `지방교육세: ${fmt(lastR.edu)}원`,
            `농어촌특별세: ${fmt(lastR.rural)}원`,
            `소계: ${fmt(v.taxTotal)}원`,
            '',
            lastP.type === 'farm' ? '국민주택채권: 별도 확인' : `국민주택채권 매입액: ${fmt(lastR.bond.amount)}원\n채권 할인부담금: ${fmt(v.bondCost)}원`,
            '',
            ...v.items.filter(i => i.amount > 0).map(i => `${i.name}: ${fmt(i.amount)}원`),
            `부가가치세: ${fmt(v.other.vat)}원`,
            '',
            `총 등기비용: ${fmt(v.grandTotal)}원`
        ];
        copyText(copyAllBtn, '전체 결과 복사', lines.join('\n'));
    });

    const bubtongBtn = document.getElementById('copyForBubtongBtn');
    bubtongBtn.addEventListener('click', () => {
        if (!lastR) return;
        const v = snapshot();
        copyText(bubtongBtn, '법무통용 복사', bubtongValues(lastR, v.items, v).join('\t'));
    });

    // 영수증 출력 (새 창 인쇄)
    document.getElementById('printReceiptBtn').addEventListener('click', () => {
        if (!lastR) return;
        const win = window.open('', '_blank');
        if (!win) {
            alert('팝업이 차단되었습니다. 팝업을 허용해 주세요.');
            return;
        }
        win.document.write(receiptHtml(lastR, lastP, snapshot()));
        win.document.close();
        win.focus();
    });
}

if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', initPage);
}
if (typeof module !== 'undefined') {
    module.exports = { calcLegalFee, calcBond, calcOther, calcInherit, bubtongValues, receiptHtml };
}
