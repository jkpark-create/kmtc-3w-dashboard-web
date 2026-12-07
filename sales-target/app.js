// ═════════════════════════════════════════════════════════════════
// Sales Target & Progress drill-down
//   - index.json   : target/performance/gap per (origin, salesman) from Summary_All
//   - manifest.json: catalog of {origin, salesman, yyyymm} -> file mapping
//   - data/*.json  : per-chunk shipper aggregates + BKG_NO list (lazy load)
// ═════════════════════════════════════════════════════════════════

// Whitelist of countries / ports allowed in filters. Anything outside this list
// is excluded from the Country/Port dropdowns (and from the resulting query scope).
const WHITELIST_ORIGINS = [
  { country: 'CN', label: { ko: '중국 / China', en: 'China' }, ports: ['CN_SHA','CN_NKG','CN_NBO','CN_TAO','CN_XGG','CN_DLC','CN_LYG','CN_SHK_DCB','CN_XMN','CN_NNS'] },
  { country: 'HK', label: { ko: '홍콩 / Hong Kong', en: 'Hong Kong' }, ports: ['HK'] },
  { country: 'TW', label: { ko: '대만 / Taiwan', en: 'Taiwan' }, ports: ['TW'] },
  { country: 'JP', label: { ko: '일본 / Japan', en: 'Japan' }, ports: ['JP'] },
  { country: 'TH', label: { ko: '태국 / Thailand', en: 'Thailand' }, ports: ['TH'] },
  { country: 'VN', label: { ko: '베트남 / Vietnam', en: 'Vietnam' }, ports: ['VN_SGN_CMP','VN_HPH'] },
  { country: 'PH', label: { ko: '필리핀 / Philippines', en: 'Philippines' }, ports: ['PH'] },
  { country: 'MY', label: { ko: '말레이시아 / Malaysia', en: 'Malaysia' }, ports: ['PKG+PKW','PEN','PGU'] },
  { country: 'SG', label: { ko: '싱가포르 / Singapore', en: 'Singapore' }, ports: ['SG'] },
  { country: 'ID', label: { ko: '인도네시아 / Indonesia', en: 'Indonesia' }, ports: ['JKT','SUB','ID-IDO'] },
  { country: 'IN', label: { ko: '인도 / India', en: 'India' }, ports: ['IN'] },
  { country: 'AE', label: { ko: 'UAE', en: 'UAE' }, ports: ['AE'] },
];
const COUNTRY_OF_PORT = (() => {
  const m = new Map();
  WHITELIST_ORIGINS.forEach(c => c.ports.forEach(p => m.set(p, c.country)));
  return m;
})();
const ALL_WHITELIST_PORTS = WHITELIST_ORIGINS.flatMap(c => c.ports);
const ORIGIN_START_QUARTER = { JP: 'q2' };
const QUARTER_RANK = { q1: 1, q2: 2, q3: 3, q4: 4 };

const STATE = {
  index: null,
  manifest: null,
  base2025: null,     // {tab: {salesman: {num:[...], bsa:[...]}}} for filter-linked '25/Target columns
  chunkCache: new Map(),
  view: 'summary',
  expandedKey: null,  // "<origin>||<salesman>" for drill view
  expandedShipperKey: null,
  filters: {
    quarter: 'q1',
    countries: [],     // [] = no country filter (all whitelist countries)
    origins: [],       // [] = no port filter (all whitelist ports, narrowed by countries)
    destCountries: [], // [] = no dest country filter
    destPorts: [],     // [] = no dest port filter
    sales: [],         // [] = all salespeople in current origin scope
    month: 'ALL',
    grade: 'ALL',
    profit: 'ALL',
    wos: 'W3',
  },
  summaryReturnFilters: null,
  pivot: {
    row: 'origin', row2: '-', col: '-', metric: 'fst',
    normalize: 'value',   // 'value' | 'row' | 'col' | 'grand'
    heatmap: false,        // tint cells by intensity
    topN: 0,               // 0 = all
    sort: { col: null, dir: 'desc' },
  },
  kpiCardRequest: 0,
  summaryRequest: 0,
  filterOptionRequest: 0,
  filterOptionTimer: null,
  initialUrlParams: null,
  lang: 'ko',
  multiSelect: {}, // id -> { values: Set, options: [...], onChange, refresh, render }
};

// Effective origin scope: ports the user wants to see, intersected with whitelist.
function effectiveOrigins() {
  const { countries, origins } = STATE.filters;
  let allowed = ALL_WHITELIST_PORTS.filter(p => originAvailableInQuarter(p));
  if (countries.length) {
    const c = new Set(countries);
    allowed = allowed.filter(p => c.has(COUNTRY_OF_PORT.get(p)));
  }
  if (origins.length) {
    const o = new Set(origins);
    allowed = allowed.filter(p => o.has(p));
  }
  return new Set(allowed);
}

function originAvailableInQuarter(origin, quarter = STATE.filters.quarter) {
  const first = ORIGIN_START_QUARTER[origin];
  return !first || (QUARTER_RANK[quarter] || 0) >= QUARTER_RANK[first];
}

const I18N = {
  ko: {
    title: 'Sales Target & Progress',
    backDash: '← -3W Booking Dashboard',
    obtMonitor: 'OBT Monitor',
    workbook: 'Target Workbook ↗',
    guide: '📖 가이드',
    fQuarter: '분기', fCountry: '선적국가', fOrigin: '선적포트',
    fDestCountry: '도착국가', fDestPort: '도착포트',
    fSales: '영업사원', fMonth: '월(상세)',
    fGrade: '등급', fProfit: '고수익', fWos: 'WOS',
    btnReset: '필터 초기화',
    dataLoading: '데이터 로딩 중...',
    dataInfo: date => '데이터 기준일 ' + date,
    dataDetails: '데이터 상세',
    all: '전체', msAll: '전체', msNone: '해제', msSearch: '검색...',
    msPlaceholder: '전체', msSelected: (n) => `${n}개 선택`,
    msNoOptions: '선택 가능한 항목이 없습니다',
    msPickedAll: (n) => `전체 ${n}개`,
    salesHint: '전체 (선적지 선택 시 좁힘)',
    salesHintNarrowed: (n) => `${n}명 (선적지 기준)`,
    monthAll: '전체 (분기 합산)',
    profitHi: '고수익만', profitNotHi: '고수익 제외',
    q2Label: '2Q 2026',
    q3Label: '3Q 2026',
    cardScope: '대상 영업사원', originCount: '선적지', routeCount: '구간수', salesCount: '영업사원', custCount: '화주 (A/C)',
    bkLabel: '3W Before Booking Rate (vs BSA)',
    lfLabel: '3W Before Actual Lifting Rate',
    hpLabel: '3W Before High-Profit Rate',
    kT: 'Target', kP: 'Perform',
    vSummary: '① Target 요약 (선적지 × 영업사원)',
    vDrill: '② 영업사원 → 화주 → BKG 상세',
    vPivot: '③ 조합 Pivot',
    legendOk: '달성', legendWarn: '-2%p 이내', legendNeg: '미달',
    panelTitleSummary: '선적지 × 영업사원 — Target vs Performance',
    cluePivot: '셀 클릭 → 해당 조건에 맞는 BKG_NO 리스트 보기',
    clueDrill: '행 클릭 → 해당 영업사원의 화주·BKG 상세 (② 탭으로 이동)',
    clueShipper: '화주 행 클릭 → 해당 화주의 BKG_NO 리스트 펼침',
    pickOriginSales: '상단 필터에서 <b>선적지</b>와 <b>영업사원</b>을 각각 하나씩 선택하거나, ① 탭의 행을 클릭하세요.',
    noChunks: '선택한 분기에 해당하는 월 데이터가 없습니다.',
    noMatches: '필터 조건에 맞는 데이터가 없습니다.',
    noShipper: '필터 조건에 맞는 화주가 없습니다. (등급/고수익 필터를 확인하세요)',
    loadingDetail: '상세 데이터 로딩 중...',
    detailUnavailable: '선택한 조건의 상세 데이터를 불러오지 못했습니다. 다시 불러온 뒤 확인해 주세요.',
    panelAllBkg: '조건에 맞는 전체 BKG_NO 보기',
    btnCsv: 'CSV 내보내기', btnClose: '닫기',
    pivotScope: '스코프', pivotRowLabel: '행', pivotRow2Label: '하위행', pivotColLabel: '열', pivotMetric: '값', pivotNone: '(없음)',
    pivotNorm: '표시', pivotNormVal: '실값', pivotNormRow: '행%', pivotNormCol: '열%', pivotNormGrand: '전체%',
    pivotHeatmap: '히트맵', pivotTopN: 'Top N', pivotTopNAll: '전체',
    pivotSortAsc: '오름차순 정렬됨', pivotSortDesc: '내림차순 정렬됨',
    pivotHeavy: (n) => `현재 필터 범위가 ${n}개 chunk 입니다. 응답이 느릴 수 있습니다. 선적지·영업사원·분기 필터로 범위를 좁히는 것을 권장합니다.`,
    pivotCellDetail: 'Pivot 셀 상세',
    columns: {
      origin: '선적지', sales: '영업사원', share25: "'25 비중", w3_2025: "'25 3W<br>/BSA",
      bk3w: '3W Booking (vs BSA)', lf3w: 'Actual Lifting Rate', hp3w: 'High-Profit Rate',
      ac: 'No. of A/C (Q1)', acTotal: 'Total', ac3w: '3W', acPct: '%',
      target: 'Target', perform: 'Perform', progress: 'Progress', gap: '+/-', achievement: '달성률',
      shipper: '화주', grade: '등급', bkgUnique: '고유 BKG_NO', bkgCnt: 'BKG 건', bsa: '목표(배분BSA)', fillRate: '달성률',
      w3bkgCnt: 'WOS-3 BKG건', w3share: '3주전 부킹 비중',
      fstTeu: '부킹시 TEU', lstTeu: 'LST TEU', w3fst: 'WOS-3 부킹시', w3lst: 'WOS-3 LST',
      lstRate: '실선적률(W3)', hiShare: '고수익 비중(W3)', cm1: 'CM1',
      bkgNo: 'BKG / B/L', month: '월', polPod: 'POL→POD', vslVoy: 'VSL/VOY',
      booking: 'Booking', wos: 'WOS', hi: '고수익', status: '상태', cm1PerTeu: 'CM1/TEU',
      totalLabel: '합계',
    },
    dimNames: { origin: '선적지', salesman: '영업사원', shipper: '화주', grade: '등급', pod_country: 'POD 국가', pod: 'POD 항구', yyyymm: '월', hi: '고수익', wos: 'WOS 단계' },
    metricNames: { fst: 'FST TEU', lst: 'LST TEU', w3_fst: 'WOS-3 FST TEU', w3_lst: 'WOS-3 LST TEU', bkg_count: 'BKG 건수', bkg_unique: '고유 BKG_NO', shipper_unique: '화주 수', cm1: 'CM1', cm1_per_teu: 'CM1/TEU', lst_rate_w3: '실선적률 W3 %', hi_share_w3: '고수익 비중 W3 %', cancel_rate: '캔슬률 %' },
  },
  en: {
    title: 'Sales Target & Progress',
    backDash: '← -3W Booking Dashboard',
    obtMonitor: 'OBT Monitor',
    workbook: 'Target Workbook ↗',
    guide: '📖 Guide',
    fQuarter: 'Quarter', fCountry: 'Origin country', fOrigin: 'Origin port',
    fDestCountry: 'Dest country', fDestPort: 'Dest port',
    fSales: 'Salesperson', fMonth: 'Month',
    fGrade: 'Grade', fProfit: 'Hi-Profit', fWos: 'WOS',
    btnReset: 'Reset filters',
    dataLoading: 'Loading data...',
    dataInfo: date => 'Data as of ' + date,
    dataDetails: 'Data details',
    all: 'All', msAll: 'Select all', msNone: 'Clear', msSearch: 'Search...',
    msPlaceholder: 'All', msSelected: (n) => `${n} selected`,
    msNoOptions: 'No options',
    msPickedAll: (n) => `All ${n}`,
    salesHint: 'All (narrowed when origin selected)',
    salesHintNarrowed: (n) => `${n} (within origin)`,
    monthAll: 'All (quarter sum)',
    profitHi: 'High-profit only', profitNotHi: 'Exclude high-profit',
    q2Label: '2Q 2026',
    q3Label: '3Q 2026',
    cardScope: 'Scope', originCount: 'Origins', routeCount: 'Routes', salesCount: 'Salespeople', custCount: 'Shippers (A/C)',
    bkLabel: '3W Before Booking Rate (vs BSA)',
    lfLabel: '3W Before Actual Lifting Rate',
    hpLabel: '3W Before High-Profit Rate',
    kT: 'Target', kP: 'Perform',
    vSummary: '① Target Summary (Origin × Salesperson)',
    vDrill: '② Salesperson → Shipper → BKG detail',
    vPivot: '③ Composable Pivot',
    legendOk: 'On target', legendWarn: 'within -2%p', legendNeg: 'Behind',
    panelTitleSummary: 'Origin × Salesperson — Target vs Performance',
    cluePivot: 'Click a cell → BKG_NO list matching that combination',
    clueDrill: 'Row click → drill to that salesperson (jumps to view ②)',
    clueShipper: 'Click a shipper row → expand BKG_NO list',
    pickOriginSales: 'Select an <b>Origin</b> and a <b>Salesperson</b> above, or click a row in view ①.',
    noChunks: 'No monthly data for the selected quarter.',
    noMatches: 'No data matches the filters.',
    noShipper: 'No shippers match the filters. (Check Grade / High-profit.)',
    loadingDetail: 'Loading detail...',
    detailUnavailable: 'The detail data for the selected filters could not be loaded. Reload and try again.',
    panelAllBkg: 'All matching BKG_NO',
    btnCsv: 'Export CSV', btnClose: 'Close',
    pivotScope: 'Scope', pivotRowLabel: 'Row', pivotRow2Label: 'Sub-row', pivotColLabel: 'Col', pivotMetric: 'Value', pivotNone: '(none)',
    pivotNorm: 'Show', pivotNormVal: 'Raw', pivotNormRow: 'Row%', pivotNormCol: 'Col%', pivotNormGrand: 'Total%',
    pivotHeatmap: 'Heatmap', pivotTopN: 'Top N', pivotTopNAll: 'All',
    pivotSortAsc: 'sorted asc', pivotSortDesc: 'sorted desc',
    pivotHeavy: (n) => `Current scope is ${n} chunks; response may be slow. Narrow by Origin / Salesperson / Quarter.`,
    pivotCellDetail: 'Pivot cell detail',
    columns: {
      origin: 'Origin', sales: 'Salesperson', share25: "'25 share", w3_2025: "'25 W3<br>/BSA",
      bk3w: '3W Booking (vs BSA)', lf3w: 'Actual Lifting Rate', hp3w: 'High-Profit Rate',
      ac: 'No. of A/C (Q1)', acTotal: 'Total', ac3w: '3W', acPct: '%',
      target: 'Target', perform: 'Perform', progress: 'Progress', gap: '+/-', achievement: 'Achv.%',
      shipper: 'Shipper', grade: 'Grade', bkgUnique: 'Unique BKG_NO', bkgCnt: 'BKG count', bsa: 'Target BSA', fillRate: 'Achv.%',
      w3bkgCnt: 'WOS-3 BKG', w3share: 'WOS-3 share',
      fstTeu: 'Booked TEU', lstTeu: 'LST TEU', w3fst: 'WOS-3 Booked', w3lst: 'WOS-3 LST',
      lstRate: 'LFT% (W3)', hiShare: 'Hi-Profit% (W3)', cm1: 'CM1',
      bkgNo: 'BKG / B/L', month: 'Month', polPod: 'POL→POD', vslVoy: 'VSL/VOY',
      booking: 'Booking', wos: 'WOS', hi: 'Hi', status: 'Status', cm1PerTeu: 'CM1/TEU',
      totalLabel: 'Total',
    },
    dimNames: { origin: 'Origin', salesman: 'Salesperson', shipper: 'Shipper', grade: 'Grade', pod_country: 'POD Country', pod: 'POD Port', yyyymm: 'Month', hi: 'Hi-profit', wos: 'WOS' },
    metricNames: { fst: 'FST TEU', lst: 'LST TEU', w3_fst: 'WOS-3 FST', w3_lst: 'WOS-3 LST', bkg_count: 'BKG count', bkg_unique: 'Unique BKG_NO', shipper_unique: 'Shipper count', cm1: 'CM1', cm1_per_teu: 'CM1/TEU', lst_rate_w3: 'LFT% W3', hi_share_w3: 'Hi-profit% W3', cancel_rate: 'Cancel%' },
  },
};
function tr(key) {
  const dict = I18N[STATE.lang] || I18N.ko;
  return (dict && dict[key] !== undefined) ? dict[key] : key;
}
function trCol(key) {
  return I18N[STATE.lang].columns[key] || I18N.ko.columns[key] || key;
}
function toggleLang() {
  STATE.lang = STATE.lang === 'ko' ? 'en' : 'ko';
  try { localStorage.setItem('sales_target_lang', STATE.lang); } catch {}
  applyLang();
  render();
}
function applyLang() {
  const dict = I18N[STATE.lang];
  const langBtn = document.getElementById('langBtn');
  if (langBtn) langBtn.textContent = STATE.lang === 'ko' ? 'EN' : 'KO';
  document.querySelectorAll('[data-i18n]').forEach(el => {
    const key = el.dataset.i18n;
    const val = dict[key];
    if (typeof val === 'string') el.textContent = val;
  });
  document.querySelectorAll('[data-i18n-attr]').forEach(el => {
    const spec = el.dataset.i18nAttr;  // e.g. "text:all"
    const [attr, key] = spec.split(':');
    if (attr === 'text' && dict[key]) el.textContent = dict[key];
  });
  // Refresh multi-selects (re-render to use new locale-aware labels)
  Object.values(STATE.multiSelect).forEach(ms => { try { ms.render(); } catch {} });
  // Refresh dynamic salesperson + month options once manifest is loaded
  if (STATE.manifest) {
    refreshPortOptions();
    refreshDestPortOptions();
    refreshSalesOptions();
    refreshMonthOptions();
    scheduleFilterOptionRefresh(0);
  }
  const monthSel = document.getElementById('fMonth');
  if (monthSel && monthSel.options[0]) monthSel.options[0].textContent = dict.monthAll;
  const qSel = document.getElementById('fQuarter');
  if (qSel) {
    const q2Opt = qSel.querySelector('option[value="q2"]');
    const q3Opt = qSel.querySelector('option[value="q3"]');
    if (q2Opt && dict.q2Label) q2Opt.textContent = dict.q2Label;
    if (q3Opt && dict.q3Label) q3Opt.textContent = dict.q3Label;
  }
  updatePerformanceLabels(STATE.filters.quarter);
  updateDataInfo();
}

const QUARTER_MONTHS = {
  q1: ['202601', '202602', '202603'],
  q2: ['202604', '202605', '202606'],
  q3: ['202607', '202608', '202609'],
  q4: ['202610', '202611', '202612'],
};

function performKeyForQuarter(q) {
  return q === 'q1' ? 'perform' : 'progress';
}

function performanceLabelForQuarter(q) {
  const cols = I18N[STATE.lang].columns;
  return q === 'q1' ? cols.perform : cols.progress;
}

function updatePerformanceLabels(q) {
  document.querySelectorAll('[data-quarter-performance-label]').forEach(el => {
    el.textContent = performanceLabelForQuarter(q);
  });
}

// Default 분기/월 = the quarter & month of the current 해당주차, mirroring the main
// -3W dashboard (month of [이번주 일요일 + 3주], capped at the latest available data
// month) so both screens land on the same period. Returns null when the resulting
// month falls outside the known quarters (keeps the static default). URL params
// (e.g. the main dashboard's ?quarter=/?month=) still override this in applyInitialParams.
function defaultPeriodFromData() {
  const months = (STATE.manifest && STATE.manifest.months) || [];
  if (!months.length) return null;
  const now = new Date();
  const sun = new Date(now); sun.setDate(now.getDate() - now.getDay()); // 이번주 일요일
  const target = new Date(sun); target.setDate(sun.getDate() + 21);      // +3주
  const cand = `${target.getFullYear()}${String(target.getMonth() + 1).padStart(2, '0')}`;
  const month = months.includes(cand) ? cand : months[months.length - 1];
  for (const q of Object.keys(QUARTER_MONTHS)) {
    if (QUARTER_MONTHS[q].includes(month)) return { quarter: q, month };
  }
  return null;
}

// ─── Helpers ──────────────────────────────────────────────────────
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));
const gv = (id) => document.getElementById(id)?.value;
const setText = (id, t) => { const el = document.getElementById(id); if (el) el.textContent = t; };

function displayOrigin(origin) {
  const value = String(origin || '');
  return value === 'ID-IDO' ? 'IDO' : value;
}

function fmtPct(frac, digits = 0) {
  if (frac === null || frac === undefined || Number.isNaN(frac)) return '-';
  return (frac * 100).toFixed(digits) + '%';
}
function fmtPctSigned(frac, digits = 0) {
  if (frac === null || frac === undefined || Number.isNaN(frac)) return '-';
  const pct = frac * 100;
  const sign = pct > 0 ? '+' : '';
  return sign + pct.toFixed(digits) + '%';
}
function fmtBookingDate(s) {
  if (s === null || s === undefined) return '';
  const str = String(s).trim();
  if (!str) return '';
  // Tableau exports Booking_date as "YYYY년 M월 D일". Normalise to ISO when EN
  // (2026-02-13) and to a zero-padded Korean form when KO (2026년 02월 13일).
  const m = str.match(/(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일/);
  if (!m) {
    // ISO-ish input — pass-through; if EN keep as-is, if KO try to localise
    const iso = str.match(/(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})/);
    if (!iso) return str;
    const [_, y, mo, d] = iso;
    if (STATE.lang === 'en') return `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`;
    return `${y}년 ${mo.padStart(2, '0')}월 ${d.padStart(2, '0')}일`;
  }
  const y = m[1], mo = m[2].padStart(2, '0'), d = m[3].padStart(2, '0');
  if (STATE.lang === 'en') return `${y}-${mo}-${d}`;
  return `${y}년 ${mo}월 ${d}일`;
}

function finiteMetric(value) {
  if (value === null || value === undefined || typeof value === 'boolean' || (typeof value === 'string' && !value.trim())) return null;
  const n = Number(typeof value === 'string' ? value.replace(/,/g, '') : value);
  return Number.isFinite(n) ? n : null;
}
function sumMetric(left, right) {
  const a = finiteMetric(left), b = finiteMetric(right);
  return a === null || b === null ? null : a + b;
}
function cm1QualityNotice(bookings) {
  const unknown = bookings.filter(b => detailCm1(b) === null).length;
  if (!unknown) return '';
  const text = STATE.lang === 'en'
    ? `CM1 unconfirmed: ${unknown} rows. Affected totals and averages are shown as '-'; known row values remain available. Missing amounts are not zero.`
    : `CM1 미확인 ${unknown}건: 영향을 받는 합계·평균은 '-'로 표시하며 확인된 행의 값은 유지합니다. 결측 금액은 0이 아닙니다.`;
  return `<div role="status" class="error-banner">${escapeHtml(text)}</div>`;
}
function fmtNum(n, digits = 0) {
  const value = finiteMetric(n);
  return value === null ? '-' : value.toLocaleString('ko-KR', { maximumFractionDigits: digits, minimumFractionDigits: digits });
}
function gapClass(gap) {
  if (gap === null || gap === undefined || Number.isNaN(gap)) return '';
  if (gap >= 0) return 'pos';
  if (gap >= -0.02) return 'warn';
  return 'neg';
}
function safeRatio(num, den) {
  const numerator = finiteMetric(num), denominator = finiteMetric(den);
  return numerator === null || denominator === null || denominator === 0 ? null : numerator / denominator;
}
function achievementRate(kpi, performKey) {
  const rawTarget = kpi?.target;
  const rawPerform = kpi?.[performKey];
  if (rawTarget === null || rawTarget === undefined || rawPerform === null || rawPerform === undefined) return null;
  const target = Number(rawTarget);
  const perform = Number(rawPerform);
  if (!Number.isFinite(target) || target === 0 || !Number.isFinite(perform)) return null;
  return perform / target;
}
function normalLstTeu(b) {
  if (Object.prototype.hasOwnProperty.call(b, 'norm_lst_teu')) return Number(b.norm_lst_teu) || 0;
  const status = String(b.lst_status || '').trim();
  return status === 'Normal' ? (b.lst_teu || 0) : 0;
}
function wosNormalLstTeu(b) {
  if (Object.prototype.hasOwnProperty.call(b, 'wos_norm_lst_teu')) return Number(b.wos_norm_lst_teu) || 0;
  return normalLstTeu(b);
}
function isBookingMetricRow(b) {
  return String(b.performance_metric_kind || '').trim() !== 'bl';
}
function nativeShipmentId(b) {
  const valid = value => value && String(value).trim() !== '-' ? String(value).trim() : '';
  return valid(b.bkg_no) || valid(b.bl_no) || '';
}
function shipmentLineageTitle(b) {
  return b.bl_no ? 'B/L ' + b.bl_no + (b.related_booking_no ? '; related Booking ' + b.related_booking_no : '') : 'Booking ' + (b.bkg_no || '');
}
function normalCm1(b) {
  if (Object.prototype.hasOwnProperty.call(b, 'norm_cm1')) return finiteMetric(b.norm_cm1);
  return normalLstTeu(b) ? finiteMetric(b.cm1) : 0;
}
// Detail views are fixed to the original WOS-3 booking cohort. Since July,
// canonical B/L rows carry physical actuals separately from booking rows.
function detailLstTeu(b) {
  return STATE.filters.wos === 'W3' ? wosNormalLstTeu(b) : normalLstTeu(b);
}
function detailCm1(b) {
  if (STATE.filters.wos === 'W3' && Object.prototype.hasOwnProperty.call(b, 'wos_norm_cm1')) return finiteMetric(b.wos_norm_cm1);
  return normalCm1(b);
}
function routeHighFlag(b) {
  if (Object.prototype.hasOwnProperty.call(b, 'is_route_hi')) return !!b.is_route_hi;
  return !!b.is_hi;
}
function escapeHtml(text) {
  return String(text ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function safeToken(text) {
  return String(text || '').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '') || 'UNKNOWN';
}
function gradeBadge(grade) {
  if (!grade) return '';
  const first = grade.charAt(0).toUpperCase();
  if (['A', 'B', 'C', 'D'].includes(first)) {
    return `<span class="grade-${first}">${escapeHtml(grade)}</span>`;
  }
  return escapeHtml(grade);
}

// ─── Loaders ──────────────────────────────────────────────────────
const DRIVE_CONFIG = window.DASHBOARD_DRIVE_CONFIG || {};
const DRIVE_FOLDER_LISTS = new Map();
const DRIVE_MAX_PARALLEL_DOWNLOADS = 6;
const DRIVE_FETCH_ATTEMPTS = 4;
let driveActiveDownloads = 0;
const driveDownloadWaiters = [];

function driveToken() {
  return localStorage.getItem('gtoken') || sessionStorage.getItem('gtoken') || '';
}

function localPreview() {
  return ['localhost', '127.0.0.1'].includes(location.hostname);
}

function driveAuthError(status) {
  try {
    localStorage.removeItem('gtoken');
    sessionStorage.removeItem('gtoken');
    sessionStorage.setItem('obtReturnPath', location.pathname + location.search);
  } catch (_) {}
  const error = new Error(
    STATE.lang === 'en'
      ? 'Your Google Drive session has expired. Please sign in again.'
      : 'Google Drive 로그인 세션이 만료되었습니다. 다시 로그인해 주세요.'
  );
  error.code = 'DRIVE_AUTH';
  error.status = status;
  if (!localPreview()) location.replace('../');
  return error;
}

function wait(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function withDriveDownloadSlot(task) {
  if (driveActiveDownloads >= DRIVE_MAX_PARALLEL_DOWNLOADS) {
    await new Promise(resolve => driveDownloadWaiters.push(resolve));
  }
  driveActiveDownloads += 1;
  try {
    return await task();
  } finally {
    driveActiveDownloads -= 1;
    const next = driveDownloadWaiters.shift();
    if (next) next();
  }
}

async function fetchDriveWithRetry(url, options, label) {
  let lastError = null;
  for (let attempt = 0; attempt < DRIVE_FETCH_ATTEMPTS; attempt += 1) {
    try {
      const response = await fetch(url, options);
      if ([401, 403].includes(response.status)) throw driveAuthError(response.status);
      if (response.ok) return response;
      const retryable = response.status === 408 || response.status === 429 || response.status >= 500;
      const error = new Error(`${label}: HTTP ${response.status}`);
      if (!retryable) throw error;
      lastError = error;
    } catch (error) {
      if (error && error.code === 'DRIVE_AUTH') throw error;
      lastError = error;
    }
    if (attempt + 1 < DRIVE_FETCH_ATTEMPTS) {
      await wait(250 * (2 ** attempt) + Math.floor(Math.random() * 100));
    }
  }
  throw lastError || new Error(`${label}: request failed`);
}

async function listDriveFolderFiles(folderId) {
  if (DRIVE_FOLDER_LISTS.has(folderId)) return DRIVE_FOLDER_LISTS.get(folderId);
  const pending = (async () => {
    const token = driveToken();
    if (!token) throw new Error('Google Drive token is missing');
    const byName = new Map();
    let pageToken = '';
    do {
      const params = new URLSearchParams({
        q: `'${folderId}' in parents and trashed=false`,
        fields: 'nextPageToken,files(id,name,size,modifiedTime)',
        pageSize: '1000'
      });
      if (pageToken) params.set('pageToken', pageToken);
      const response = await fetchDriveWithRetry(
        `https://www.googleapis.com/drive/v3/files?${params}`,
        {
          cache: 'no-cache',
          headers: {Authorization: 'Bearer ' + token}
        },
        'Google Drive list'
      );
      const payload = await response.json();
      (payload.files || []).forEach(file => byName.set(file.name, file));
      pageToken = payload.nextPageToken || '';
    } while (pageToken);
    return byName;
  })();
  DRIVE_FOLDER_LISTS.set(folderId, pending);
  pending.catch(() => {
    if (DRIVE_FOLDER_LISTS.get(folderId) === pending) DRIVE_FOLDER_LISTS.delete(folderId);
  });
  return pending;
}

async function loadDriveJson(folderId, fileName) {
  const token = driveToken();
  const files = await listDriveFolderFiles(folderId);
  const file = files.get(fileName);
  if (!file) { const error = new Error(`Google Drive file not found: ${fileName}`); error.code = 'FILE_NOT_FOUND'; throw error; }
  const response = await withDriveDownloadSlot(() =>
    fetchDriveWithRetry(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}?alt=media&t=${Date.now()}`,
      {
        cache: 'no-cache',
        headers: {Authorization: 'Bearer ' + token}
      },
      `Google Drive ${fileName}`
    )
  );
  return response.json();
}

// latest-dual-control-reader-v1
// Shared reader primitive. Gate must be the verified existing protected Drive
// control object, not a public Pages asset. Caller supplies authenticated reader.
function requireReadyPublication(gate) {
  const p=gate?.publication;
  if (p?.protocol !== 'latest-global-gate-v1' || p.state !== 'ready' || typeof p.runId !== 'string' || !p.runId || !p.components || !['main','obt','sales'].every(k => /^[0-9a-f]{64}$/.test(p.components[k]?.sha256 || '')) || p.integrated?.controlFileId !== '1EF5MH1jQziPzZC2FNj_J7z0_03TsMP0f' || typeof p.integrated.generation !== 'string' || !p.integrated.generation) {
    const error=new Error('Dashboard publication is updating or unverified; retry after it completes');
    error.code='PUBLICATION_NOT_READY';throw error;
  }
  // Bind the complete control document, including every physical object/hash.
  // Stable JSON byte order is retained by JSON.parse for unchanged Drive bytes.
  return JSON.stringify(gate);
}
function requireReadyIntegrated(control, gate) {
  if (control?.protocol !== 'stable-id-latest-v1' || control.state !== 'ready' || control.generation !== gate.publication.integrated.generation) {
    const error=new Error('Integrated publication is updating or mismatched');
    error.code='PUBLICATION_NOT_READY';throw error;
  }
  return JSON.stringify(control);
}
async function withinReadyPublication(readGate, task, readIntegrated) {
  if (typeof readIntegrated !== 'function') throw new Error('Integrated control reader required');
  const before=await readGate(),identity=requireReadyPublication(before);
  const integratedBefore=await readIntegrated(before.publication.integrated.controlFileId);
  const integratedIdentity=requireReadyIntegrated(integratedBefore,before);
  const value=await task(before);
  const after=await readGate();
  const afterIdentity=requireReadyPublication(after);
  const integratedAfter=await readIntegrated(after.publication.integrated.controlFileId);
  if (identity!==afterIdentity || integratedIdentity!==requireReadyIntegrated(integratedAfter,after)) {
    const error=new Error('Dashboard generation changed while loading; refresh');
    error.code='PUBLICATION_GENERATION_CHANGED';throw error;
  }
  return value;
}

// latest-sha256-slot-reader-v1: protected Drive objects only, no business data in Pages.
let LATEST_RELEASE_V3 = null;
const LATEST_SLOT_CACHE_V3 = new Map();
function verifyLatestV3(release) {
  requireReadyPublication(release);
  if (release?._format !== 'sales-target-release-v3' || !/^[0-9A-Za-z-]+$/.test(release.release_id || '') || !/^\d{8}$/.test(release.data_date || '')) throw new Error('Invalid latest Sales Target generation');
  const caps = release.required_capabilities;
  if (!Array.isArray(caps) || !caps.includes('sha256-latest-v1') || new Set(caps).size !== caps.length || caps.some(c => !['sha256-latest-v1','nullable-cm1-v1'].includes(c))) throw new Error('Unsupported latest capability');
  if (!['index','manifest','base2025'].every(k => release.files?.[k] === `${k}.json`)) throw new Error('Invalid latest document slots');
  if (!release.objects || typeof release.objects !== 'object' || Array.isArray(release.objects)) throw new Error('Missing latest object map');
  const ids = new Map();
  for (const [logical, item] of Object.entries(release.objects)) {
    const isChunk = /^data\/[^/\\]+\.json$/.test(logical) && !logical.includes('..');
    if (!isChunk && !['index.json','manifest.json','base2025.json'].includes(logical)) throw new Error('Invalid latest logical path');
    const folder = isChunk ? DRIVE_CONFIG.salesDataFolderId : DRIVE_CONFIG.salesFolderId;
    if (!item || !/^[A-Za-z0-9_-]+$/.test(item.id || '') || item.folderId !== folder || !/^[^/\\]+\.json$/.test(item.name || '') || item.name.includes('..') || /^\d{8}-[0-9a-f]{16}-/.test(item.name) || /\.v\d{8}-[0-9a-f]{16}\.json$/.test(item.name) || !/^[0-9a-f]{64}$/.test(item.sha256 || '') || !Number.isSafeInteger(item.size) || item.size < 1 || item.size > 32*1024*1024) throw new Error('Invalid latest physical slot');
    if (!isChunk && item.name !== logical) throw new Error('Latest metadata slot differs');
    if (isChunk && (item.member !== logical || !/^[A-Z_]+__[A-Za-z0-9._-]+__\d{6}\.json$/.test(item.name))) throw new Error('Invalid latest bundle slot');
    const physical = JSON.stringify([item.name,item.folderId,item.sha256,item.size]);
    if (ids.has(item.id) && (!isChunk || ids.get(item.id) !== physical)) throw new Error('Conflicting latest slot aliases');
    ids.set(item.id,physical);
  }
  if (!['index.json','manifest.json','base2025.json'].every(n => release.objects[n])) throw new Error('Incomplete latest document map');
  LATEST_RELEASE_V3 = release;
  return release.files;
}
async function sha256Hex(bytes) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)), b => b.toString(16).padStart(2,'0')).join('');
}
async function verifyLatestBytes(bytes, descriptor) {
  if (bytes.byteLength !== descriptor.size || await sha256Hex(bytes) !== descriptor.sha256) {
    const error = new Error('Sales Target generation changed or failed integrity verification; reload after the update completes');
    error.code = 'LATEST_GENERATION_MISMATCH'; throw error;
  }
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
}
function withLatestV3Publication(task) {
  const token = driveToken();
  if (!token) throw new Error('Protected latest data requires Google Drive authentication');
  const expectedIdentity = requireReadyPublication(LATEST_RELEASE_V3);
  return withinReadyPublication(async () => {
    const current = await loadJson('sales-target-release.json');
    if (requireReadyPublication(current) !== expectedIdentity) throw new Error('Latest generation changed; reload');
    return current;
  }, task, async controlFileId => {
    const response = await fetchDriveWithRetry(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(controlFileId)}?alt=media&t=${Date.now()}`,
      {cache:'no-store',headers:{Authorization:'Bearer '+token}},'Integrated publication control');
    return response.json();
  });
}

async function readLatestV3Object(logical) {
  const descriptor = LATEST_RELEASE_V3?.objects[logical];
  if (!descriptor) throw new Error('Unbound latest object; no legacy fallback');
  const token = driveToken();
  const cacheKey = descriptor.id + ':' + descriptor.sha256;
  if (!LATEST_SLOT_CACHE_V3.has(cacheKey)) {
    const pending = (async () => {
      const response = await withDriveDownloadSlot(() => fetchDriveWithRetry(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(descriptor.id)}?alt=media&t=${Date.now()}`,
        {cache:'no-store',headers:{Authorization:'Bearer '+token}},'Latest verified Sales Target object'));
      return verifyLatestBytes(await response.arrayBuffer(),descriptor);
    })();
    LATEST_SLOT_CACHE_V3.set(cacheKey,pending);
    pending.catch(() => LATEST_SLOT_CACHE_V3.delete(cacheKey));
  }
  const value = await LATEST_SLOT_CACHE_V3.get(cacheKey);
  if (!descriptor.member) return value;
  if (value?._format !== 'sales-target-slot-bundle-v1' || value.release_id !== LATEST_RELEASE_V3.release_id || value.data_date !== LATEST_RELEASE_V3.data_date || !value.objects || Object.keys(value.objects).length > 2 || !Object.prototype.hasOwnProperty.call(value.objects,descriptor.member)) throw new Error('Latest bundle generation/member differs');
  return value.objects[descriptor.member];
}

function loadLatestV3Json(logical) {
  return withLatestV3Publication(() => readLatestV3Object(logical));
}

function verifyLatestManifestBindings(manifest) {
  if (!LATEST_RELEASE_V3) return;
  const logical = [...(manifest.chunks || []),...(manifest.capacity_reserve_chunks || [])].map(c => c.file);
  if (new Set(logical).size !== logical.length || logical.some(p => !LATEST_RELEASE_V3.objects[p])) throw new Error('Latest chunk coverage differs');
  const actual = Object.keys(LATEST_RELEASE_V3.objects).filter(p => p.startsWith('data/'));
  if (actual.length !== logical.length) throw new Error('Latest extra chunk bindings');
}

async function loadJson(url) {
  const latestLogical = String(url || "").replace(/^\.\//, "");
  if (LATEST_RELEASE_V3 && latestLogical !== "sales-target-release.json") return loadLatestV3Json(latestLogical);
  const token = driveToken();
  if (token && DRIVE_CONFIG.salesFolderId && DRIVE_CONFIG.salesDataFolderId) {
    const clean = String(url || '').replace(/^\.\//, '');
    if (clean.startsWith('data/')) {
      return loadDriveJson(DRIVE_CONFIG.salesDataFolderId, clean.slice('data/'.length));
    }
    if (['index.json', 'manifest.json', 'base2025.json', 'sales-target-release.json'].includes(clean) || /^(index|manifest|base2025)\.v[0-9A-Za-z-]+\.json$/.test(clean)) {
      return loadDriveJson(DRIVE_CONFIG.salesFolderId, clean);
    }
  } else if (!localPreview()) {
    throw new Error('Google Drive data configuration or token is missing');
  }
  const resp = await fetch(url, { cache: 'no-cache' });
  if (!resp.ok) { const error = new Error(`Failed to load ${url}: HTTP ${resp.status}`); if (resp.status === 404) error.code = 'FILE_NOT_FOUND'; throw error; }
  return resp.json();
}

function verifiedReleaseFiles(release) {
  if (release?._format === "sales-target-release-v3") return verifyLatestV3(release);
  if (release === null) return null;
  if (!['sales-target-release-v1', 'sales-target-release-v2'].includes(release?._format) || !/^[0-9A-Za-z-]+$/.test(release.release_id || '') || !/^\d{8}$/.test(release.data_date || '') || !['index', 'manifest', 'base2025'].every(key => release.files?.[key] === `${key}.v${release.release_id}.json`)) {
    throw new Error('Invalid Sales Target release metadata');
  }
  if (release._format === 'sales-target-release-v2' && (!Array.isArray(release.required_capabilities) || release.required_capabilities.length !== 1 || release.required_capabilities[0] !== 'nullable-cm1-v1')) {
    throw new Error('Unsupported Sales Target data capability; refresh the dashboard');
  }
  return release.files;
}

function verifyCm1QualityMetadata(release, index, manifest) {
  if (release?._format !== 'sales-target-release-v2' && !(release?._format === 'sales-target-release-v3' && release.required_capabilities.includes('nullable-cm1-v1'))) return;
  const a = index.cm1_quality, b = manifest.cm1_quality;
  if (!a || !b || a.source_date !== release.data_date || b.source_date !== release.data_date || a.status !== 'partial' || JSON.stringify(a) !== JSON.stringify(b) || !Number.isInteger(a.unknown_rows) || a.unknown_rows <= 0) {
    throw new Error('Incomplete CM1 quality provenance; no unverified aggregate will be shown');
  }
}

async function init() {
  try {
    try { STATE.lang = localStorage.getItem('sales_target_lang') || 'ko'; } catch {}
    applyLang();
    const release = await loadJson('sales-target-release.json').catch(err => {
      if (err.code !== 'FILE_NOT_FOUND') throw err;
      return null;
    });
    const immutable = verifiedReleaseFiles(release);
    const [index, manifest, base2025] = LATEST_RELEASE_V3
      ? await withLatestV3Publication(() => Promise.all(['index.json', 'manifest.json', 'base2025.json'].map(readLatestV3Object)))
      : await Promise.all([
      loadJson(immutable?.index || 'index.json'),
      loadJson(immutable?.manifest || 'manifest.json'),
      loadJson(immutable?.base2025 || 'base2025.json').catch(err => { if (immutable) throw err; return null; }),
    ]);
    if (immutable && (index.data_date !== release.data_date || manifest.data_date !== release.data_date || base2025?.data_date !== release.data_date || index.release_id !== release.release_id || manifest.release_id !== release.release_id || base2025.release_id !== release.release_id)) {
      throw new Error('Sales Target release metadata differs; refresh to load the complete published version');
    }
    verifyCm1QualityMetadata(release, index, manifest);
    verifyLatestManifestBindings(manifest);
    STATE.index = index;
    STATE.manifest = manifest;
    STATE.base2025 = base2025 && base2025.base ? base2025.base : null;
    STATE.initialUrlParams = readUrlParams();
    // Land on the current 해당주차's quarter+month by default (overridden by URL params).
    const defPeriod = defaultPeriodFromData();
    if (defPeriod) { STATE.filters.quarter = defPeriod.quarter; STATE.filters.month = defPeriod.month; }
    setupFilters();
    setupListeners();
    applyInitialParams();
    applyLang();
    render();
    updateDataInfo();
    const link = document.getElementById('workbookLink');
    if (link) link.href = index.workbook_url || '#';
  } catch (err) {
    console.error(err);
    if (err.code === 'DRIVE_AUTH') {
      showError(err.message);
      return;
    }
    if (localPreview()) {
      showError(`초기 로딩 실패: ${err.message}. 먼저 \`py -3 scripts/build_sales_target_drill_data.py\` 를 실행해 index.json / manifest.json 을 생성해 주세요.`);
      return;
    }
    showError(
      STATE.lang === 'en'
        ? `Failed to load data: ${err.message}. Refresh the page; if the issue continues, check the Google Drive data sync.`
        : `데이터 로딩 실패: ${err.message}. 새로고침 후에도 계속되면 Google Drive 데이터 동기화 상태를 확인해 주세요.`
    );
  }
}

function formatDataDate(s) {
  if (!s || s.length < 8) return s || '-';
  return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
}

function updateDataInfo() {
  const el = document.getElementById('dataInfo');
  const details = document.getElementById('dataDetails');
  if (!el || !details) return;
  if (!STATE.index || !STATE.manifest) {
    el.textContent = tr('dataLoading');
    return;
  }
  const en = STATE.lang === 'en';
  el.textContent = tr('dataInfo')(formatDataDate(STATE.index.data_date));
  const chunks = (STATE.manifest.chunk_count || 0).toLocaleString();
  const bkgRows = (STATE.manifest.bkg_rows || 0).toLocaleString();
  const lines = [en ? chunks + ' chunks · ' + bkgRows + ' bookings' : chunks + '개 chunk · 예약 ' + bkgRows + '건'];
  const sources = window.KMTCGlobalGate?.publishedSourceDates?.(LATEST_RELEASE_V3?.publication);
  const labels = { booking: 'Booking', preparedBooking: en ? 'Prepared BKG' : 'Booking 집계',
    bl: 'B/L', bsa: 'BSA', schedule: en ? 'Schedule' : '스케줄' };
  for (const [key, label] of Object.entries(labels)) {
    if (/^\d{8}$/.test(sources?.[key] || '')) lines.push(label + ' ' + formatDataDate(sources[key]));
  }
  const quality = STATE.index.cm1_quality;
  if (quality) {
    const status = quality.status === 'partial' ? (en ? 'unconfirmed' : '미확인') : quality.status;
    lines.push((en ? 'CM1 quality · ' : 'CM1 결측 검증 · ') + status + ' · ' + (quality.unknown_rows ?? '–') + (en ? ' rows' : '건'));
  }
  if (STATE.index.generated_at) lines.push((en ? 'Data built · ' : '데이터 생성 · ') + STATE.index.generated_at);
  if (quality?.verified_at) lines.push((en ? 'CM1 checked · ' : 'CM1 검증 · ') + quality.verified_at);
  document.getElementById('dataDetailsList').replaceChildren(...lines.map(line => {
    const item = document.createElement('li');
    item.textContent = line;
    return item;
  }));
  details.hidden = false;
}

function showError(msg) {
  const area = document.getElementById('errorArea');
  if (area) area.innerHTML = `<div class="error-banner">${escapeHtml(msg)}</div>`;
  setText('initLoading', '');
}

function cloneFilters(filters = STATE.filters) {
  return {
    quarter: filters.quarter || 'q1',
    countries: [...(filters.countries || [])],
    origins: [...(filters.origins || [])],
    destCountries: [...(filters.destCountries || [])],
    destPorts: [...(filters.destPorts || [])],
    sales: [...(filters.sales || [])],
    month: filters.month || 'ALL',
    grade: filters.grade || 'ALL',
    profit: filters.profit || 'ALL',
    wos: filters.wos || 'W3',
  };
}

function syncFilterControlsFromState() {
  document.getElementById('fQuarter').value = STATE.filters.quarter;
  refreshMonthOptions();
  document.getElementById('fMonth').value = STATE.filters.month;
  document.getElementById('fGrade').value = STATE.filters.grade;
  document.getElementById('fProfit').value = STATE.filters.profit;
  if (STATE.multiSelect.msCountry) STATE.multiSelect.msCountry.setSelected(STATE.filters.countries);
  refreshPortOptions();
  if (STATE.multiSelect.msPort) STATE.multiSelect.msPort.setSelected(STATE.filters.origins);
  if (STATE.multiSelect.msDestCountry) STATE.multiSelect.msDestCountry.setSelected(STATE.filters.destCountries);
  refreshDestPortOptions();
  if (STATE.multiSelect.msDestPort) STATE.multiSelect.msDestPort.setSelected(STATE.filters.destPorts);
  refreshSalesOptions();
  if (STATE.multiSelect.msSales) STATE.multiSelect.msSales.setSelected(STATE.filters.sales);
}

function restoreSummaryReturnFilters() {
  if (!STATE.summaryReturnFilters) return false;
  STATE.filters = cloneFilters(STATE.summaryReturnFilters);
  STATE.summaryReturnFilters = null;
  STATE.expandedKey = null;
  STATE.expandedShipperKey = null;
  syncFilterControlsFromState();
  return true;
}

function readUrlParams() {
  const p = new URLSearchParams(location.search);
  const out = {};
  // Include legacy single-value keys, multi-select keys, and the destination filters.
  for (const k of ['origin', 'origins', 'country', 'countries', 'dest_country', 'dest_countries', 'dest_port', 'dest_ports', 'sales', 'quarter', 'month', 'grade', 'profit', 'view']) {
    const v = p.get(k);
    if (v) out[k] = v;
  }
  return out;
}

function applyInitialParams() {
  const params = STATE.initialUrlParams || {};
  if (Object.hasOwn(QUARTER_MONTHS, params.quarter)) STATE.filters.quarter = params.quarter;
  if (/^2026(0[1-9]|1[0-2])$/.test(params.month || '')) {
    STATE.filters.quarter = 'q' + Math.ceil(Number(params.month.slice(4)) / 3);
    STATE.filters.month = params.month;
  } else if (params.month === 'ALL' || (params.quarter && !params.month)) {
    STATE.filters.month = 'ALL';
  } else if (params.month && params.month !== 'ALL') {
    showError('2026 기간만 지원 / Only 2026 periods are supported');
    STATE.filters.month = 'ALL';
  }
  if (params.grade) {
    // Old links may pass A/B/C/D individually; collapse to AB/CD.
    const g = params.grade.toUpperCase();
    if (g === 'A' || g === 'B') STATE.filters.grade = 'AB';
    else if (g === 'C' || g === 'D') STATE.filters.grade = 'CD';
    else if (['ALL','AB','CD'].includes(g)) STATE.filters.grade = g;
  }
  if (params.profit) STATE.filters.profit = params.profit;
  // WOS filter removed — this screen is fixed to WOS-3 (STATE.filters.wos stays 'W3').
  // Support both new (?origins=A,B&country=CN) and legacy (?origin=CN_SHA) param shapes.
  const originList = (params.origins || params.origin || '').split(',').map(s => s.trim()).filter(Boolean);
  if (originList.length) {
    STATE.filters.origins = originList.filter(p => ALL_WHITELIST_PORTS.includes(p));
  }
  const countryList = (params.country || params.countries || '').split(',').map(s => s.trim()).filter(Boolean);
  if (countryList.length) {
    STATE.filters.countries = countryList;
  } else if (STATE.filters.origins.length) {
    // Auto-derive countries from the selected ports so the country dropdown reflects context.
    STATE.filters.countries = [...new Set(STATE.filters.origins.map(p => COUNTRY_OF_PORT.get(p)).filter(Boolean))];
  }
  const salesList = (params.sales || '').split(',').map(s => s.trim()).filter(Boolean);
  if (salesList.length) STATE.filters.sales = salesList;
  const destCountryList = (params.dest_country || params.dest_countries || '').split(',').map(s => s.trim()).filter(Boolean);
  if (destCountryList.length) STATE.filters.destCountries = destCountryList;
  const destPortList = (params.dest_port || params.dest_ports || '').split(',').map(s => s.trim()).filter(Boolean);
  if (destPortList.length) STATE.filters.destPorts = destPortList;
  if (params.view && ['summary', 'drill', 'pivot'].includes(params.view)) STATE.view = params.view;
  document.getElementById('fQuarter').value = STATE.filters.quarter;
  refreshMonthOptions();
  document.getElementById('fMonth').value = STATE.filters.month;
  document.getElementById('fGrade').value = STATE.filters.grade;
  document.getElementById('fProfit').value = STATE.filters.profit;
  // Sync multi-selects (they were already built but selections may have updated).
  if (STATE.multiSelect.msCountry) STATE.multiSelect.msCountry.setSelected(STATE.filters.countries);
  refreshPortOptions();
  if (STATE.multiSelect.msPort) STATE.multiSelect.msPort.setSelected(STATE.filters.origins);
  if (STATE.multiSelect.msDestCountry) STATE.multiSelect.msDestCountry.setSelected(STATE.filters.destCountries);
  refreshDestPortOptions();
  if (STATE.multiSelect.msDestPort) STATE.multiSelect.msDestPort.setSelected(STATE.filters.destPorts);
  refreshSalesOptions();
  if (STATE.multiSelect.msSales) STATE.multiSelect.msSales.setSelected(STATE.filters.sales);
  $$('.view-tabs .vtab').forEach(el => el.classList.toggle('active', el.dataset.view === STATE.view));
}

// ─── Multi-select widget ─────────────────────────────────────────
function buildMultiSelect(id, opts) {
  // opts: { options:[{value,label,group?,groupLabel?}], selected:[], onChange:(values)=>void }
  const root = document.getElementById(id);
  if (!root) return null;
  const state = {
    selected: new Set(opts.selected || []),
    options: opts.options || [],
    onChange: opts.onChange || (() => {}),
    name: root.dataset.msname || id,
  };
  STATE.multiSelect[id] = state;

  const render = () => {
    const dict = I18N[STATE.lang];
    const total = state.options.length;
    const selCount = state.selected.size;
    let label;
    if (selCount === 0) label = dict.msPickedAll(total);
    else if (selCount === 1) {
      const v = [...state.selected][0];
      const opt = state.options.find(o => o.value === v);
      label = opt ? opt.label : v;
    } else label = dict.msSelected(selCount);
    root.classList.toggle('dirty', selCount > 0);
    root.innerHTML = '';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ms-toggle';
    btn.title = label;
    btn.innerHTML = `<span style="overflow:hidden;text-overflow:ellipsis">${escapeHtml(label)}</span><span class="ms-caret">▾</span>`;
    btn.addEventListener('click', e => { e.stopPropagation(); toggleOpen(); });
    root.appendChild(btn);

    const panel = document.createElement('div');
    panel.className = 'ms-panel';
    panel.addEventListener('click', e => e.stopPropagation());
    panel.innerHTML = `
      <div class="ms-actions">
        <button type="button" data-action="all">${escapeHtml(dict.msAll)}</button>
        <button type="button" data-action="none">${escapeHtml(dict.msNone)}</button>
      </div>
      <div class="ms-search-wrap"><input class="ms-search" placeholder="${escapeHtml(dict.msSearch)}"></div>
      <div class="ms-options"></div>
    `;
    const optsEl = panel.querySelector('.ms-options');
    const renderOpts = (filter) => {
      const q = (filter || '').trim().toLowerCase();
      optsEl.innerHTML = '';
      let lastGroup = null;
      const visible = state.options.filter(o => !q || o.label.toLowerCase().includes(q) || o.value.toLowerCase().includes(q));
      if (!visible.length) {
        optsEl.innerHTML = `<div class="ms-empty">${escapeHtml(dict.msNoOptions)}</div>`;
        return;
      }
      visible.forEach(o => {
        if (o.group && o.group !== lastGroup) {
          lastGroup = o.group;
          const g = document.createElement('div');
          g.className = 'ms-group-head';
          g.textContent = o.groupLabel || o.group;
          optsEl.appendChild(g);
        }
        const row = document.createElement('label');
        row.className = 'ms-opt' + (o.group ? ' ms-opt-sub' : '');
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.value = o.value;
        cb.checked = state.selected.has(o.value);
        cb.addEventListener('change', () => {
          if (cb.checked) state.selected.add(o.value); else state.selected.delete(o.value);
          state.onChange([...state.selected]);
          render();
          // Keep panel open after pick — user can multi-select
          state._keepOpen = true;
          requestAnimationFrame(() => { state._keepOpen = false; });
        });
        row.appendChild(cb);
        row.appendChild(document.createTextNode(' ' + o.label));
        optsEl.appendChild(row);
      });
    };
    renderOpts('');
    panel.querySelector('[data-action="all"]').addEventListener('click', () => {
      state.options.forEach(o => state.selected.add(o.value));
      state.onChange([...state.selected]); render();
    });
    panel.querySelector('[data-action="none"]').addEventListener('click', () => {
      state.selected.clear();
      state.onChange([...state.selected]); render();
    });
    const search = panel.querySelector('.ms-search');
    search.addEventListener('input', () => renderOpts(search.value));
    root.appendChild(panel);
  };

  const toggleOpen = () => {
    const willOpen = !root.classList.contains('open');
    document.querySelectorAll('.ms.open').forEach(el => el.classList.remove('open'));
    if (willOpen) root.classList.add('open');
  };
  state.render = render;
  state.setOptions = (newOptions) => {
    state.options = newOptions;
    // Prune selected values that no longer exist
    const valid = new Set(newOptions.map(o => o.value));
    state.selected = new Set([...state.selected].filter(v => valid.has(v)));
    render();
  };
  state.replaceOptions = (newOptions, vals) => {
    state.options = newOptions;
    const valid = new Set(newOptions.map(o => o.value));
    state.selected = new Set((vals || []).filter(v => valid.has(v)));
    render();
  };
  state.setSelected = (vals) => {
    state.selected = new Set(vals || []);
    render();
  };
  state.getSelected = () => [...state.selected];
  render();
  return state;
}

document.addEventListener('click', () => {
  document.querySelectorAll('.ms.open').forEach(el => {
    const st = STATE.multiSelect[el.id];
    if (st && st._keepOpen) return;
    el.classList.remove('open');
  });
});

function fillSelect(id, list, currentValue, allLabel) {
  const sel = document.getElementById(id);
  if (!sel) return;
  sel.innerHTML = '';
  sel.appendChild(makeOption('ALL', allLabel || '전체'));
  list.forEach(v => sel.appendChild(makeOption(v, v)));
  sel.value = list.includes(currentValue) ? currentValue : 'ALL';
}

function makeOption(value, label) {
  const o = document.createElement('option');
  o.value = value;
  o.textContent = label;
  return o;
}

// ─── Filter setup ────────────────────────────────────────────────
function setupFilters() {
  // Country options: only whitelist countries that have any data in manifest.
  const countryOpts = countryOptionsForCurrentQuarter();
  buildMultiSelect('msCountry', {
    options: countryOpts,
    selected: STATE.filters.countries,
    onChange: vals => {
      STATE.filters.countries = vals;
      refreshPortOptions();
      refreshSalesOptions();
      render();
      scheduleFilterOptionRefresh();
    },
  });
  refreshPortOptions();
  refreshSalesOptions();
  refreshMonthOptions();
  setupDestFilters();
  scheduleFilterOptionRefresh(0);
}

function countryOptionsForCurrentQuarter() {
  const manifestOrigins = new Set(STATE.manifest.origins || []);
  return WHITELIST_ORIGINS
    .filter(c => c.ports.some(p => manifestOrigins.has(p) && originAvailableInQuarter(p)))
    .map(c => ({ value: c.country, label: `${c.country} — ${c.label[STATE.lang] || c.label.ko}` }));
}

function refreshCountryOptions() {
  const existing = STATE.multiSelect.msCountry;
  if (!existing) return;
  const options = countryOptionsForCurrentQuarter();
  const valid = new Set(options.map(o => o.value));
  const preserved = (STATE.filters.countries || []).filter(value => valid.has(value));
  existing.setOptions(options);
  existing.setSelected(preserved);
  STATE.filters.countries = preserved;
}

function setupDestFilters() {
  const dests = STATE.manifest.dest_countries || [];
  const countryOpts = dests.map(c => ({ value: c, label: c }));
  buildMultiSelect('msDestCountry', {
    options: countryOpts,
    selected: STATE.filters.destCountries,
    onChange: vals => {
      STATE.filters.destCountries = vals;
      refreshDestPortOptions();
      render();
      scheduleFilterOptionRefresh();
    },
  });
  refreshDestPortOptions();
}

function refreshDestPortOptions() {
  const byCountry = STATE.manifest.dest_ports_by_country || {};
  let activeCountries = STATE.filters.destCountries;
  if (!activeCountries.length) activeCountries = Object.keys(byCountry);
  const portOpts = [];
  activeCountries.sort().forEach(c => {
    (byCountry[c] || []).forEach(p => {
      portOpts.push({ value: `${c}/${p}`, label: p, group: c, groupLabel: c });
    });
  });
  const existing = STATE.multiSelect.msDestPort;
  if (existing) {
    const desired = STATE.filters.destPorts || [];
    const validSet = new Set(portOpts.map(o => o.value));
    const preserved = desired.filter(v => validSet.has(v));
    existing.setOptions(portOpts);
    existing.setSelected(preserved);
    STATE.filters.destPorts = preserved;
  } else {
    buildMultiSelect('msDestPort', {
      options: portOpts,
      selected: STATE.filters.destPorts,
      onChange: vals => {
        STATE.filters.destPorts = vals;
        render();
        scheduleFilterOptionRefresh();
      },
    });
  }
}

function refreshPortOptions() {
  const manifestOrigins = new Set(STATE.manifest.origins || []);
  const countries = STATE.filters.countries.length
    ? new Set(STATE.filters.countries)
    : new Set(WHITELIST_ORIGINS.map(c => c.country));
  const portOpts = [];
  WHITELIST_ORIGINS.forEach(c => {
    if (!countries.has(c.country)) return;
    c.ports.forEach(p => {
      if (!manifestOrigins.has(p) || !originAvailableInQuarter(p)) return;
      portOpts.push({ value: p, label: displayOrigin(p), group: c.country, groupLabel: c.label[STATE.lang] || c.label.ko });
    });
  });
  const existing = STATE.multiSelect.msPort;
  if (existing) {
    const desired = STATE.filters.origins || [];
    const validSet = new Set(portOpts.map(o => o.value));
    const preserved = desired.filter(v => validSet.has(v));
    existing.setOptions(portOpts);
    existing.setSelected(preserved);
    STATE.filters.origins = preserved;
  } else {
    buildMultiSelect('msPort', {
      options: portOpts,
      selected: STATE.filters.origins,
      onChange: vals => {
        STATE.filters.origins = vals;
        refreshSalesOptions();
        render();
        scheduleFilterOptionRefresh();
      },
    });
  }
}

function refreshSalesOptions() {
  const opts = salesOptionsForCurrentFacet();
  const existing = STATE.multiSelect.msSales;
  if (existing) {
    // Preserve currently desired selection (STATE.filters.sales) across an options refresh.
    const desired = STATE.filters.sales || [];
    const validSet = new Set(opts.map(o => o.value));
    const preserved = desired.filter(v => validSet.has(v));
    existing.setOptions(opts);
    existing.setSelected(preserved);
    STATE.filters.sales = preserved;
  } else {
    buildMultiSelect('msSales', {
      options: opts,
      selected: STATE.filters.sales,
      onChange: vals => { STATE.filters.sales = vals; render(); scheduleFilterOptionRefresh(); },
    });
  }
}

function refreshMonthOptions() {
  const months = STATE.manifest.months || [];
  const q = STATE.filters.quarter;
  const inQuarter = months.filter(m => (QUARTER_MONTHS[q] || []).includes(m));
  fillSelect('fMonth', inQuarter, STATE.filters.month, I18N[STATE.lang].monthAll);
}

function scheduleFilterOptionRefresh(delay = 120) {
  if (!STATE.manifest) return;
  if (STATE.filterOptionTimer) clearTimeout(STATE.filterOptionTimer);
  const requestId = ++STATE.filterOptionRequest;
  STATE.filterOptionTimer = setTimeout(() => {
    STATE.filterOptionTimer = null;
    refreshFilterOptionsFromBookings(requestId);
  }, delay);
}

async function refreshFilterOptionsFromBookings(requestId) {
  if (!STATE.manifest) return;
  const months = monthsForFilter();
  const metas = filterFacetChunkMetas(months);
  const beforeKey = filterSelectionKey();
  try {
    const chunks = await loadChunkBatch(metas);
    if (chunks.some(chunk => !chunk)) return;
    const loaded = chunks.map((chunk, i) => ({ chunk, meta: metas[i] }));
    if (requestId !== STATE.filterOptionRequest) return;

    const bookings = [];
    loaded.filter(Boolean).forEach(({ meta, chunk }) => {
      (chunk.bookings || []).forEach(b => {
        bookings.push({
          ...b,
          __origin: meta.origin,
          __salesman: meta.salesman,
          __yyyymm: meta.yyyymm,
        });
      });
    });

    const changed = applyFacetOptions(buildFacetOptionSets(bookings));
    if (requestId !== STATE.filterOptionRequest) return;
    if (changed || beforeKey !== filterSelectionKey()) {
      render();
      scheduleFilterOptionRefresh(0);
    }
  } catch (err) {
    console.warn('filter option refresh failed', err);
  }
}

function filterFacetChunkMetas(months) {
  const monthSet = new Set(months || []);
  const originSet = effectiveOrigins();
  return (STATE.manifest.chunks || []).filter(c =>
    monthSet.has(c.yyyymm) && originSet.has(c.origin)
  );
}

function filterSelectionKey() {
  const f = STATE.filters;
  return [
    f.quarter,
    f.month,
    (f.countries || []).join('\u0001'),
    (f.origins || []).join('\u0001'),
    (f.sales || []).join('\u0001'),
    (f.destCountries || []).join('\u0001'),
    (f.destPorts || []).join('\u0001'),
    f.grade,
    f.profit,
    f.wos,
  ].join('\u0002');
}

function buildFacetOptionSets(bookings) {
  const sets = {
    countries: new Set(),
    origins: new Set(),
    sales: new Set(),
    destCountries: new Set(),
    destPorts: new Set(),
  };

  bookings.forEach(b => {
    if (bookingMatchesFacetFilters(b, 'country')) {
      const country = originCountryOfBooking(b);
      if (country) sets.countries.add(country);
    }
    if (bookingMatchesFacetFilters(b, 'origin')) {
      const origin = originOfBooking(b);
      if (origin) sets.origins.add(origin);
    }
    if (bookingMatchesFacetFilters(b, 'sales')) {
      if (b.__salesman) sets.sales.add(b.__salesman);
    }
    if (bookingMatchesFacetFilters(b, 'destCountry')) {
      if (b.pod_country) sets.destCountries.add(b.pod_country);
    }
    if (bookingMatchesFacetFilters(b, 'destPort')) {
      const port = destPortValue(b);
      if (port) sets.destPorts.add(port);
    }
  });

  return sets;
}

function bookingMatchesFacetFilters(b, facet) {
  const f = STATE.filters;
  const origin = originOfBooking(b);
  const originCountry = originCountryOfBooking(b);
  if (!origin || !originCountry) return false;

  if (facet !== 'country' && (f.countries || []).length && !f.countries.includes(originCountry)) return false;
  if (facet !== 'origin' && (f.origins || []).length && !f.origins.includes(origin)) return false;
  if (facet !== 'sales' && (f.sales || []).length && !f.sales.includes(b.__salesman)) return false;

  if (f.wos === 'W3' && !b.is_w3) return false;
  if (f.profit === 'HI' && !routeHighFlag(b)) return false;
  if (f.profit === 'NOTHI' && routeHighFlag(b)) return false;
  if (f.grade !== 'ALL') {
    const g = (b.grade || '').charAt(0).toUpperCase();
    if (f.grade === 'AB' && !(g === 'A' || g === 'B')) return false;
    if (f.grade === 'CD' && !(g === 'C' || g === 'D')) return false;
  }

  if (facet !== 'destCountry' && (f.destCountries || []).length && !f.destCountries.includes(b.pod_country)) return false;
  if (facet !== 'destPort' && (f.destPorts || []).length && !f.destPorts.includes(destPortValue(b))) return false;
  return true;
}

function originOfBooking(b) {
  const origin = String(b.__origin || '').trim();
  return ALL_WHITELIST_PORTS.includes(origin) ? origin : '';
}

function originCountryOfBooking(b) {
  const origin = originOfBooking(b);
  return origin ? COUNTRY_OF_PORT.get(origin) : '';
}

function destPortValue(b) {
  const country = String(b.pod_country || '').trim();
  const port = String(b.pod || '').trim();
  return country && port ? `${country}/${port}` : '';
}

function applyFacetOptions(sets) {
  let changed = false;
  // NOTE: 선적국가(country)/선적포트(origin) options are intentionally NOT narrowed
  // from the booking pool. That pool is already restricted to the currently-selected
  // origins (filterFacetChunkMetas → effectiveOrigins), so deriving country/port
  // options from it would collapse them to just the current selection and make the
  // 선적국가/선적포트 filters single-select. These two come from the manifest instead
  // (full data-bearing set), maintained by refreshPortOptions on country change, so
  // the user can keep adding origins. Dest/sales facets DO narrow by selected origins
  // (the desired 선택지→하위 direction) and stay booking-derived.
  changed = setFacetOptions('msSales', 'sales', salesOptionsForCurrentFacet(sets.sales)) || changed;
  changed = setFacetOptions('msDestCountry', 'destCountries', destCountryOptionsFromSet(sets.destCountries)) || changed;
  changed = setFacetOptions('msDestPort', 'destPorts', destPortOptionsFromSet(sets.destPorts)) || changed;
  return changed;
}

function setFacetOptions(id, filterKey, options) {
  const ms = STATE.multiSelect[id];
  if (!ms) return false;
  const prev = (STATE.filters[filterKey] || []).join('\u0001');
  const valid = new Set(options.map(o => o.value));
  const next = (STATE.filters[filterKey] || []).filter(v => valid.has(v));
  if (ms.replaceOptions) ms.replaceOptions(options, next);
  else {
    ms.setOptions(options);
    ms.setSelected(next);
  }
  STATE.filters[filterKey] = next;
  return prev !== next.join('\u0001');
}

function countryOptionsFromSet(set) {
  return WHITELIST_ORIGINS
    .filter(c => set.has(c.country))
    .map(c => ({ value: c.country, label: `${c.country} - ${c.label[STATE.lang] || c.label.ko}` }));
}

function originOptionsFromSet(set) {
  const opts = [];
  WHITELIST_ORIGINS.forEach(c => {
    c.ports.forEach(p => {
      if (set.has(p)) opts.push({ value: p, label: displayOrigin(p), group: c.country, groupLabel: c.label[STATE.lang] || c.label.ko });
    });
  });
  return opts;
}

function summaryRowAvailableForPeriod(row) {
  if (row.row_type === 'SALES' && row.goal_roster_quarters && !row.goal_roster_quarters.includes(STATE.filters.quarter)) return false;
  if (row.row_type === 'PERFORMANCE_ONLY' && Array.isArray(STATE.manifest?.chunks)) {
    const months = monthsForFilter();
    return STATE.manifest.chunks.some(chunk => chunk.origin === row.tab && chunk.salesman === row.name && months.includes(chunk.yyyymm) && chunk.rows > 0);
  }
  return true;
}

function targetSalesSetForCurrentScope(ignoreSales = true) {
  const scope = effectiveOrigins();
  const salesSel = STATE.filters.sales || [];
  const salesSet = (!ignoreSales && salesSel.length) ? new Set(salesSel) : null;
  const set = new Set();
  (STATE.index?.rows || []).forEach(r => {
    if (!['SALES', 'PERFORMANCE_ONLY'].includes(r.row_type)) return;
    if (!summaryRowAvailableForPeriod(r)) return;
    if (!scope.has(r.tab)) return;
    if (salesSet && !salesSet.has(r.name)) return;
    set.add(r.name);
  });
  return set;
}

function salesOptionsForCurrentFacet(matchingSalesSet) {
  const targetSet = targetSalesSetForCurrentScope(true);
  let names = [...targetSet];
  if (matchingSalesSet && detailCardFiltersActive()) {
    const scope = effectiveOrigins();
    const goalNames = new Set((STATE.index?.rows || []).filter(row => row.row_type === 'SALES' && scope.has(row.tab) && summaryRowAvailableForPeriod(row)).map(row => row.name));
    names = names.filter(n => matchingSalesSet.has(n) || goalNames.has(n));
  }
  return names.sort().map(n => ({ value: n, label: n }));
}

function destCountryOptionsFromSet(set) {
  const known = STATE.manifest.dest_countries || [];
  const used = new Set();
  const opts = known.filter(c => set.has(c)).map(c => {
    used.add(c);
    return { value: c, label: c };
  });
  [...set].sort().forEach(c => {
    if (!used.has(c)) opts.push({ value: c, label: c });
  });
  return opts;
}

function destPortOptionsFromSet(set) {
  const byCountry = STATE.manifest.dest_ports_by_country || {};
  const countryOrder = STATE.manifest.dest_countries || Object.keys(byCountry).sort();
  const used = new Set();
  const opts = [];
  countryOrder.forEach(c => {
    (byCountry[c] || []).forEach(p => {
      const value = `${c}/${p}`;
      if (!set.has(value)) return;
      used.add(value);
      opts.push({ value, label: p, group: c, groupLabel: c });
    });
  });
  [...set].sort().forEach(value => {
    if (used.has(value)) return;
    const [country, port] = value.split('/');
    opts.push({ value, label: port || value, group: country, groupLabel: country });
  });
  return opts;
}

function setupListeners() {
  document.getElementById('fQuarter').addEventListener('change', e => {
    STATE.filters.quarter = e.target.value;
    STATE.filters.month = 'ALL';
    refreshCountryOptions();
    refreshPortOptions();
    refreshSalesOptions();
    refreshMonthOptions();
    render();
    scheduleFilterOptionRefresh();
  });
  ['fMonth', 'fGrade', 'fProfit'].forEach(id => {
    document.getElementById(id).addEventListener('change', e => {
      const key = { fMonth: 'month', fGrade: 'grade', fProfit: 'profit' }[id];
      STATE.filters[key] = e.target.value;
      render();
      scheduleFilterOptionRefresh();
    });
  });
  document.getElementById('btnReset').addEventListener('click', () => {
    // Reset returns to the same 해당주차 default (current quarter+month), not Q1/전체.
    const def = defaultPeriodFromData() || { quarter: 'q1', month: 'ALL' };
    STATE.filters = { quarter: def.quarter, countries: [], origins: [], destCountries: [], destPorts: [], sales: [], month: def.month, grade: 'ALL', profit: 'ALL', wos: 'W3' };
    STATE.expandedKey = null;
    STATE.expandedShipperKey = null;
    document.getElementById('fQuarter').value = def.quarter;
    document.getElementById('fMonth').value = def.month;
    document.getElementById('fGrade').value = 'ALL';
    document.getElementById('fProfit').value = 'ALL';
    if (STATE.multiSelect.msCountry) STATE.multiSelect.msCountry.setSelected([]);
    refreshPortOptions();
    if (STATE.multiSelect.msPort) STATE.multiSelect.msPort.setSelected([]);
    if (STATE.multiSelect.msDestCountry) STATE.multiSelect.msDestCountry.setSelected([]);
    refreshDestPortOptions();
    if (STATE.multiSelect.msDestPort) STATE.multiSelect.msDestPort.setSelected([]);
    refreshSalesOptions();
    if (STATE.multiSelect.msSales) STATE.multiSelect.msSales.setSelected([]);
    refreshMonthOptions();
    render();
    scheduleFilterOptionRefresh(0);
  });
  $$('.view-tabs .vtab').forEach(el => el.addEventListener('click', () => {
    const nextView = el.dataset.view;
    const restored = nextView === 'summary' && restoreSummaryReturnFilters();
    STATE.view = nextView;
    $$('.view-tabs .vtab').forEach(x => x.classList.toggle('active', x === el));
    render();
    if (restored) scheduleFilterOptionRefresh(0);
  }));
}

// ─── Filtered summary rows from index.json ───────────────────────
// Group rows by their origin tab (in tab-first-appearance order), TOTAL before
// its SALES rows. Supplemental sales rows (e.g. activity_fallback backfill) are
// appended to the end of index.json rather than inside their tab block, so a flat
// filter would render them detached at the very bottom of the table. Regrouping
// here keeps them under the correct 선적지 group without needing a data rebuild.
function groupRowsByTab(rows) {
  const byTab = new Map();
  const order = [];
  rows.forEach(r => {
    if (!byTab.has(r.tab)) { byTab.set(r.tab, []); order.push(r.tab); }
    byTab.get(r.tab).push(r);
  });
  const out = [];
  order.forEach(tab => {
    // Stable sort: TOTAL first, SALES keep their original relative order.
    const group = byTab.get(tab).slice().sort(
      (a, b) => (a.row_type === 'TOTAL' ? 0 : 1) - (b.row_type === 'TOTAL' ? 0 : 1)
    );
    out.push(...group);
  });
  return out;
}

function filteredSummaryRows() {
  const scope = effectiveOrigins();
  const salesSel = STATE.filters.sales;
  const salesSet = salesSel.length ? new Set(salesSel) : null;
  const rows = STATE.index?.rows || [];
  return groupRowsByTab(rows.filter(r => {
    if (!summaryRowAvailableForPeriod(r)) return false;
    if (!scope.has(r.tab)) return false;
    if (r.row_type === 'TOTAL') return !salesSet;
    if (salesSet && !salesSet.has(r.name)) return false;
    return true;
  }));
}

const APPROVED_TARGET_BLANKS = new Set(['no_historical_performance', 'zero_baseline_denominator', 'no_historical_month_weight', 'no_assigned_goal_basis', 'not_current_office']);

function targetStateLabel(cell) {
  const labels = {
    no_historical_performance: '전년 실적 없음 / No prior-year performance',
    zero_baseline_denominator: '전년 기준 분모 0 / Prior-year denominator is zero',
    no_historical_month_weight: '전년 해당 월 기준 실적 없음 / No prior-year activity in this month',
    no_assigned_goal_basis: '배정 업체의 전년 목표 기준 없음 / No assigned prior-year target basis',
    not_current_office: '현재 공식 소속 아님 / Not the current official office',
    source_missing: '원천 기준 누락 / Missing source basis',
  };
  const states = Object.keys(cell?.blank_states || {});
  if (!states.length && cell?.basis_state) states.push(cell.basis_state);
  return states.filter(state => labels[state]).map(state => labels[state]).join('; ');
}

function kpiOfRow(r, quarter, kpiKey) {
  const cell = r.kpi?.[kpiKey]?.[quarter] || { target: null, perform: null, progress: null, gap: null };
  if (cell.target_source === 'explicit') return cell;
  const months = STATE.filters.month === 'ALL' ? QUARTER_MONTHS[quarter] || [] : [STATE.filters.month];
  const measures = months.map(month => r.month_targets?.[month]?.[kpiKey]);
  if (!measures.some(Boolean)) return cell;
  // A partial month history must never silently become a full-quarter target.
  if (!measures.every(Boolean)) return { ...cell, target: null, gap: null, basis_state: 'source_missing' };
  let numerator = 0, denominator = 0;
  for (const measure of measures) {
    const num = finiteOptionalNumber(measure.numerator);
    const den = finiteOptionalNumber(measure.denominator);
    if (num === null || den === null) {
      if (APPROVED_TARGET_BLANKS.has(measure.basis_state)) continue;
      return { ...cell, target: null, gap: null, basis_state: 'source_missing' };
    }
    if (den < 0) return { ...cell, target: null, gap: null };
    numerator += num; denominator += den;
  }
  const target = denominator > 0 ? numerator / denominator : null;
  const actual = cell[performKeyForQuarter(quarter)];
  const blankStates = {};
  for (const measure of measures) for (const [state, count] of Object.entries(measure.blank_states || {})) blankStates[state] = (blankStates[state] || 0) + count;
  return { ...cell, target, gap: target !== null && actual != null ? actual - target : null,
    blank_states: blankStates, basis_state: denominator > 0 ? 'known' : Object.keys(blankStates)[0] || cell.basis_state };

}

// Aggregate KPI across multiple rows (for filter scope summary cards).
// The sheet's Team Total row is a true ratio-of-sums (∑w3 / ∑BSA, etc.) and is
// always the correct number when the user is looking at a whole origin. Averaging
// the individual salesperson rows gives a *different* value because
// mean(x_i/y_i) ≠ Σx_i / Σy_i.
//
// Rule:
//   - If any TOTAL row is in the filtered set, aggregate only over the TOTALs
//     (single origin → exact match with the table's Team Total).
//   - Otherwise (sales-specific selection drops the TOTALs) aggregate the SALES rows.
//   - Weights: each row's DENOMINATOR TEU for the quarter (booking → allocated BSA,
//     lifting/high-profit → WOS-3 FST) from row.quarter_metrics, which makes the
//     blend an exact ratio-of-sums and keeps it consistent with the -3W dashboard.
//     A ratio row with a structurally tiny denominator (e.g. ID-IDO: outport BSA
//     is registered at the mother port, so its own rate can exceed 300%) then
//     contributes proportionally to its size instead of exploding the average.
//   - Fallback (older index.json without quarter_metrics): account-count weights.
function kpiDenominatorWeight(row, quarter, kpiKey) {
  const m = row.quarter_metrics?.[quarter];
  if (!m) return null;
  const w = kpiKey === 'booking' ? m.bsa : m.w3f;
  return (typeof w === 'number' && isFinite(w) && w > 0) ? w : null;
}

function targetDenominatorWeight(row, quarter, kpiKey) {
  const months = STATE.filters.month === 'ALL' ? QUARTER_MONTHS[quarter] || [] : [STATE.filters.month];
  const measures = months.map(month => row.month_targets?.[month]?.[kpiKey]);
  if (!measures.some(Boolean)) {
    const metric = row.quarter_metrics?.[quarter];
    if (kpiKey !== 'booking' && metric && Object.prototype.hasOwnProperty.call(metric, 'goal_w3f')) {
      return Math.max(0, finiteOptionalNumber(metric.goal_w3f) || 0);
    }
    return kpiDenominatorWeight(row, quarter, kpiKey);
  }
  if (!measures.every(Boolean)) return 0;
  return measures.reduce((sum, measure) => sum + (finiteOptionalNumber(measure.denominator) || 0), 0);
}

function aggregateKpi(rows, quarter, kpiKey) {
  const performKey = performKeyForQuarter(quarter);
  const totals = rows.filter(r => r.row_type === 'TOTAL');
  const pool = totals.length ? totals : rows.filter(r => ['SALES', 'PERFORMANCE_ONLY'].includes(r.row_type));
  const useTeu = pool.some(r => kpiDenominatorWeight(r, quarter, kpiKey) !== null);
  let tw = 0, pw = 0, gw = 0, targetW = 0, performW = 0, gapW = 0;
  pool.forEach(r => {
    const k = kpiOfRow(r, quarter, kpiKey);
    const weight = useTeu
      ? (kpiDenominatorWeight(r, quarter, kpiKey) || 0)
      : Math.max(1, r.accounts?.total || 1);
    const targetWeight = targetDenominatorWeight(r, quarter, kpiKey) ?? weight;
    if (k.target !== null && k.target !== undefined && targetWeight > 0) { tw += k.target * targetWeight; targetW += targetWeight; }
    if (!weight) return;
    if (k[performKey] !== null && k[performKey] !== undefined) { pw += k[performKey] * weight; performW += weight; }
    if (k.gap !== null && k.gap !== undefined) { gw += k.gap * weight; gapW += weight; }
  });
  return {
    target: targetW ? tw / targetW : null,
    perform: performW ? pw / performW : null,
    gap: targetW && performW ? (pw / performW) - (tw / targetW) : null,
  };
}

function summaryCardValues(rows, q) {
  const sales = rows.filter(r => ['SALES', 'PERFORMANCE_ONLY'].includes(r.row_type));
  const origins = new Set(sales.map(r => r.tab));
  return {
    originCount: origins.size ? origins.size : 0,
    salesCount: sales.length,
    custCount: sales.reduce((s, r) => s + (r.accounts?.total || 0), 0),
    booking: aggregateKpi(rows, q, 'booking'),
    lifting: aggregateKpi(rows, q, 'lifting'),
    highProfit: aggregateKpi(rows, q, 'high_profit'),
  };
}

// When a specific salesperson is selected, the scope card shows 구간수 (distinct
// origin→DLY routes) instead of 선적지 (origin count), which is more informative
// at the per-salesperson level.
function scopeUsesRouteCount() {
  return STATE.filters.sales.length > 0;
}

function updateScopeCardLabel(useRoute = scopeUsesRouteCount()) {
  const el = document.getElementById('cOriginLabel');
  if (!el) return;
  const key = useRoute ? 'routeCount' : 'originCount';
  el.setAttribute('data-i18n', key);
  el.textContent = tr(key);
}

function applyKpiCardValues(values) {
  const useRoute = scopeUsesRouteCount();
  updateScopeCardLabel(useRoute);
  setText('cOrigin', (useRoute ? values.routeCount : values.originCount) ?? '-');
  setText('cSales', values.salesCount ?? '-');
  setText('cCust', typeof values.custCount === 'number' ? values.custCount.toLocaleString() : '-');

  const bk = values.booking || {};
  const lf = values.lifting || {};
  const hp = values.highProfit || {};
  setText('cBkT', fmtPct(bk.target));
  setText('cBkP', fmtPct(bk.perform));
  setText('cBkG', fmtPctSigned(bk.gap));
  setText('cLfT', fmtPct(lf.target));
  setText('cLfP', fmtPct(lf.perform));
  setText('cLfG', fmtPctSigned(lf.gap));
  setText('cHpT', fmtPct(hp.target));
  setText('cHpP', fmtPct(hp.perform));
  setText('cHpG', fmtPctSigned(hp.gap));
  updateKpiGapClasses({ bk: bk.gap, lf: lf.gap, hp: hp.gap });
}

function updateKpiGapClasses(gaps) {
  for (const [id, val] of [['cBkG', gaps.bk], ['cLfG', gaps.lf], ['cHpG', gaps.hp]]) {
    const el = document.getElementById(id);
    if (!el) continue;
    el.classList.remove('pos', 'neg');
    if (val === null || val === undefined || Number.isNaN(val)) continue;
    el.classList.add(val >= 0 ? 'pos' : 'neg');
  }
}

function dimensionalFiltersActive() {
  const f = STATE.filters;
  return f.grade !== 'ALL' || f.profit !== 'ALL' || f.destCountries.length > 0 || f.destPorts.length > 0;
}

function detailCardFiltersActive() {
  return STATE.filters.month !== 'ALL' || dimensionalFiltersActive();
}

function publishedPeriodRows(rows, quarter) {
  const month = STATE.filters.month;
  return rows.map(row => {
    const kpi = {};
    for (const [key, field] of [['booking', 'b'], ['lifting', 'l'], ['high_profit', 'h']]) {
      const goal = kpiOfRow(row, quarter, key);
      const actual = month === 'ALL' ? goal[performKeyForQuarter(quarter)] : row.month_progress?.[month]?.[field];
      kpi[key] = { [quarter]: { ...goal, ...metricWithTarget(goal.target, actual ?? null) } };
    }
    return { ...row, month_targets: null, kpi, accounts: {} };
  });
}

function setKpiCardLoadingTargets(summary) {
  updateScopeCardLabel();
  setText('cOrigin', '...');
  setText('cSales', '...');
  setText('cCust', '...');
  setText('cBkT', fmtPct(summary.booking.target));
  setText('cLfT', fmtPct(summary.lifting.target));
  setText('cHpT', fmtPct(summary.highProfit.target));
  ['cBkP','cBkG','cLfP','cLfG','cHpP','cHpG'].forEach(id => setText(id, '...'));
  updateKpiGapClasses({ bk: null, lf: null, hp: null });
}

function scopedChunkListForMonths(months) {
  const scope = effectiveOrigins();
  const salesSel = STATE.filters.sales;
  const salesSet = salesSel.length ? new Set(salesSel) : null;
  const chunks = [...(STATE.manifest.chunks || []), ...(!salesSet ? (STATE.manifest.capacity_reserve_chunks || []) : [])];
  return chunks.filter(c => {
    if (!scope.has(c.origin)) return false;
    if (salesSet && !salesSet.has(c.salesman)) return false;
    return months.includes(c.yyyymm);
  });
}

let scopedDetailRead;

function loadScopedDetailData() {
  const chunks = scopedChunkListForMonths(monthsForFilter());
  const key = chunks.map(c => c.file).join('\u0001');
  if (scopedDetailRead?.key === key) return scopedDetailRead.promise;
  const promise = readScopedDetailData(chunks);
  scopedDetailRead = { key, promise };
  promise.catch(() => {
    if (scopedDetailRead?.promise === promise) scopedDetailRead = null;
  });
  return promise;
}

function loadChunkBatch(chunks) {
  if (!chunks.length) return Promise.resolve([]);
  if (LATEST_RELEASE_V3) {
    return withLatestV3Publication(() => Promise.all(chunks.map(c => readLatestV3Object(c.file))));
  }
  return Promise.all(chunks.map(c => loadChunk(c.origin, c.salesman, c.yyyymm)));
}

async function readScopedDetailData(chunks) {
  const loaded = await loadChunkBatch(chunks);
  if (loaded.some(chunk => !chunk)) throw new Error(tr('detailUnavailable'));
  const bookings = [];
  const bsaAllocations = [];
  loaded.forEach(chunk => {
    (chunk.bookings || []).forEach(b => bookings.push({ ...b, __origin: chunk.origin, __salesman: chunk.salesman, __yyyymm: chunk.yyyymm }));
    (chunk.bsa_allocations || []).forEach(a => bsaAllocations.push({ ...a, __origin: chunk.origin, __salesman: chunk.salesman, __yyyymm: chunk.yyyymm }));
  });
  return { bookings, bsaAllocations };
}

async function loadScopedCardBookings() {
  const detail = await loadScopedDetailData();
  return detail.bookings;
}

function targetRowsForFilteredBookings(rows, bookings) {
  const pairs = new Set(bookings.map(b => `${b.__origin}\u0001${b.__salesman}`));
  const filtered = rows.filter(r => ['SALES', 'PERFORMANCE_ONLY'].includes(r.row_type) && pairs.has(`${r.tab}\u0001${r.name}`));
  return filtered.length ? filtered : rows;
}

function targetRowMaps(rows) {
  const sales = new Map();
  const totals = new Map();
  rows.forEach(r => {
    if (['SALES', 'PERFORMANCE_ONLY'].includes(r.row_type)) sales.set(`${r.tab}\u0001${r.name}`, r);
    else if (r.row_type === 'TOTAL') totals.set(r.tab, r);
  });
  return { sales, totals };
}

function targetRowForBooking(maps, b) {
  return maps.sales.get(`${b.__origin}\u0001${b.__salesman}`) || maps.totals.get(b.__origin) || null;
}

function targetRowForBsaAllocation(maps, a) {
  return maps.sales.get(`${a.__origin}\u0001${a.__salesman}`) || maps.totals.get(a.__origin) || null;
}

function weightedTargetFromBookings(rows, bookings, quarter, kpiKey, weightFn) {
  const maps = targetRowMaps(rows);
  let tw = 0;
  let w = 0;
  bookings.forEach(b => {
    if (b.target_eligible === false) return;
    const weight = Math.max(0, Number(weightFn(b)) || 0);
    if (!weight) return;
    const row = targetRowForBooking(maps, b);
    const target = finiteTargetOfRow(row, quarter, kpiKey);
    if (!Number.isFinite(target)) return;
    tw += target * weight;
    w += weight;
  });
  if (w > 0) return tw / w;
  return aggregateKpi(targetRowsForFilteredBookings(rows, bookings), quarter, kpiKey).target;
}

function applyBsaAllocationFilters(allocations) {
  const { destCountries, destPorts } = STATE.filters;
  const destCountrySet = destCountries.length ? new Set(destCountries) : null;
  const destPortSet = destPorts.length ? new Set(destPorts) : null;
  return (allocations || []).filter(a => {
    if (destCountrySet && !destCountrySet.has(a.pod_country)) return false;
    if (destPortSet && !destPortSet.has(`${a.pod_country}/${a.pod}`)) return false;
    return true;
  });
}

function sumAllocatedBsa(allocations) {
  return (allocations || []).reduce((s, a) => s + (Number(a.allocated_bsa) || 0), 0);
}

function weightedTargetFromBsaAllocations(rows, allocations, quarter, kpiKey) {
  const maps = targetRowMaps(rows);
  let tw = 0;
  let w = 0;
  (allocations || []).forEach(a => {
    if (a.goal_eligible === false) return;
    const weight = Math.max(0, Number(a.allocated_bsa) || 0);
    if (!weight) return;
    const row = targetRowForBsaAllocation(maps, a);
    const target = finiteTargetOfRow(row, quarter, kpiKey);
    if (!Number.isFinite(target)) return;
    tw += target * weight;
    w += weight;
  });
  if (w > 0) return tw / w;
  return aggregateKpi(rows, quarter, kpiKey).target;
}

function finiteTargetOfRow(row, quarter, kpiKey) {
  return finiteOptionalNumber(kpiOfRow(row || {}, quarter, kpiKey).target);
}

function finiteOptionalNumber(value) {
  if (value == null || typeof value === 'boolean' || (typeof value === 'string' && !value.trim())) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function routeBookingFiltersActive() {
  const f = STATE.filters;
  return f.destCountries.length > 0 || f.destPorts.length > 0;
}

function bookingTargetDeltaOfRow(row, quarter) {
  const target = finiteTargetOfRow(row, quarter, 'booking');
  const base = finiteOptionalNumber(row?.booking_base_2025);
  if (!Number.isFinite(target) || !Number.isFinite(base)) return null;
  return target - base;
}

function bsaBookingReferenceGroups(rows, allocations, quarter) {
  const maps = targetRowMaps(rows);
  const groups = new Map();
  (allocations || []).forEach(a => {
    if (a.goal_eligible === false) return;
    const weight = Math.max(0, Number(a.allocated_bsa) || 0);
    if (!weight) return;
    const row = targetRowForBsaAllocation(maps, a);
    const target = finiteTargetOfRow(row, quarter, 'booking');
    if (!Number.isFinite(target)) return;
    const origin = a.__origin || row?.tab;
    if (!origin) return;
    const group = groups.get(origin) || { tw: 0, w: 0 };
    group.tw += target * weight;
    group.w += weight;
    groups.set(origin, group);
  });
  return { maps, groups };
}

function bookingReferenceFromBsaAllocations(rows, allocations, quarter) {
  const { groups } = bsaBookingReferenceGroups(rows, allocations, quarter);
  let tw = 0;
  let w = 0;
  groups.forEach(group => {
    if (!group.w) return;
    tw += group.tw;
    w += group.w;
  });
  return w > 0 ? tw / w : null;
}

function routeAdjustedBookingTargetFromBsaAllocations(rows, allocations, quarter) {
  if (!routeBookingFiltersActive()) {
    return weightedTargetFromBsaAllocations(rows, allocations, quarter, 'booking');
  }
  const { maps, groups } = bsaBookingReferenceGroups(rows, allocations, quarter);
  let tw = 0;
  let w = 0;
  groups.forEach((group, origin) => {
    if (!group.w) return;
    const delta = bookingTargetDeltaOfRow(maps.totals.get(origin), quarter);
    if (!Number.isFinite(delta)) return;
    tw += ((group.tw / group.w) + delta) * group.w;
    w += group.w;
  });
  if (w > 0) return tw / w;
  return weightedTargetFromBsaAllocations(rows, allocations, quarter, 'booking');
}

function metricWithTarget(target, perform) {
  return { target, perform, progress: perform, gap: (target == null || perform == null) ? null : perform - target };
}

function detailedCardValues(allBookings, allBsaAllocations, summaryRows, q) {
  const countBookings = applyBookingFilters(allBookings);
  const kpiBookings = applyBookingFiltersForKpiCards(allBookings);
  const bsaAllocations = applyBsaAllocationFilters(allBsaAllocations);
  const allocatedBsa = sumAllocatedBsa(bsaAllocations);

  const bookingPairs = new Set(countBookings.map(b => `${b.__origin}\u0001${b.__salesman}`));
  const matchedSalesRows = summaryRows.filter(r =>
    ['SALES', 'PERFORMANCE_ONLY'].includes(r.row_type) && bookingPairs.has(`${r.tab}\u0001${r.name}`)
  );
  const origins = new Set(matchedSalesRows.map(r => r.tab).filter(Boolean));
  const routes = new Set(countBookings.map(routeKeyOf));
  const shippers = new Set(countBookings.map(b => b.shipper_no || b.shipper_name).filter(Boolean));
  const totalFst = kpiBookings.reduce((s, b) => s + (b.fst_teu || 0), 0);
  const w3Fst = kpiBookings.reduce((s, b) => s + (b.is_w3 ? (b.fst_teu || 0) : 0), 0);
  const w3Lst = kpiBookings.reduce((s, b) => s + (b.is_w3 ? wosNormalLstTeu(b) : 0), 0);
  const w3HiFst = kpiBookings.reduce((s, b) => s + (b.is_w3 && routeHighFlag(b) ? (b.fst_teu || 0) : 0), 0);

  // Card targets = volume-weighted blend of each matched salesperson's target.
  // When base2025.json is loaded, use the same per-row recomputed (base + Δ)
  // targets as the table so the cards stay consistent under dimensional filters.
  let targetBk;
  let targetLf;
  let targetHp;
  if (STATE.base2025) {
    const preds = dimFilterPredicates();
    const teamNlstByTab = new Map();
    const w3ByPair = new Map();
    kpiBookings.forEach(b => {
      if (!b.is_w3) return;
      const k = pairKey(b.__origin, b.__salesman);
      w3ByPair.set(k, (w3ByPair.get(k) || 0) + (b.fst_teu || 0));
    });
    const bsaByPair = new Map();
    bsaAllocations.forEach(a => {
      const k = pairKey(a.__origin, a.__salesman);
      bsaByPair.set(k, (bsaByPair.get(k) || 0) + (Number(a.allocated_bsa) || 0));
    });
    let bkTw = 0, bkW = 0, lfTw = 0, lfW = 0, hpTw = 0, hpW = 0;
    matchedSalesRows.forEach(r => {
      const rc = recompute2025ForRow(r, q, preds, teamNlstByTab);
      const t = rc ? rc.targets : {
        booking: finiteTargetOfRow(r, q, 'booking'),
        lifting: finiteTargetOfRow(r, q, 'lifting'),
        high_profit: finiteTargetOfRow(r, q, 'high_profit'),
      };
      const key = pairKey(r.tab, r.name);
      const wBsa = bsaByPair.get(key) || 0;
      const wW3 = w3ByPair.get(key) || 0;
      if (Number.isFinite(t.booking) && wBsa > 0) { bkTw += t.booking * wBsa; bkW += wBsa; }
      if (Number.isFinite(t.lifting) && wW3 > 0) { lfTw += t.lifting * wW3; lfW += wW3; }
      if (Number.isFinite(t.high_profit) && wW3 > 0) { hpTw += t.high_profit * wW3; hpW += wW3; }
    });
    targetBk = bkW > 0 ? bkTw / bkW : routeAdjustedBookingTargetFromBsaAllocations(summaryRows, bsaAllocations, q);
    targetLf = lfW > 0 ? lfTw / lfW : weightedTargetFromBookings(summaryRows, kpiBookings, q, 'lifting', b => b.is_w3 ? (b.fst_teu || 0) : 0);
    targetHp = hpW > 0 ? hpTw / hpW : weightedTargetFromBookings(summaryRows, kpiBookings, q, 'high_profit', b => b.is_w3 ? (b.fst_teu || 0) : 0);
  } else {
    targetBk = routeAdjustedBookingTargetFromBsaAllocations(summaryRows, bsaAllocations, q);
    targetLf = weightedTargetFromBookings(summaryRows, kpiBookings, q, 'lifting', b => b.is_w3 ? (b.fst_teu || 0) : 0);
    targetHp = weightedTargetFromBookings(summaryRows, kpiBookings, q, 'high_profit', b => b.is_w3 ? (b.fst_teu || 0) : 0);
  }

  return {
    originCount: origins.size,
    routeCount: routes.size,
    salesCount: matchedSalesRows.length,
    custCount: shippers.size,
    booking: metricWithTarget(targetBk, safeRatio(w3Fst, allocatedBsa)),
    lifting: metricWithTarget(targetLf, safeRatio(w3Lst, w3Fst)),
    highProfit: metricWithTarget(targetHp, safeRatio(w3HiFst, w3Fst)),
  };
}

function renderKpiCards() {
  const requestId = ++STATE.kpiCardRequest;
  const rows = filteredSummaryRows();
  const q = STATE.filters.quarter;
  updatePerformanceLabels(q);
  const summary = summaryCardValues(rows, q);
  const detailActive = detailCardFiltersActive();
  const usePublishedTargets = !dimensionalFiltersActive();
  // Always load the scoped bookings: the static index.json counts sum
  // accounts.total per salesperson, which double-counts shippers that work
  // with multiple sales owners. Live booking dedup gives the true unique
  // 선적지 / 영업사원 / 화주(A/C) inside the current filter scope.
  setKpiCardLoadingTargets(summary);
  loadScopedDetailData()
    .then(({ bookings, bsaAllocations }) => {
      if (requestId !== STATE.kpiCardRequest) return;
      if (detailActive) {
        const values = detailedCardValues(bookings, bsaAllocations, rows, q);
        if (usePublishedTargets) {
          for (const key of ['booking', 'lifting', 'highProfit']) {
            values[key] = metricWithTarget(summary[key].target, values[key].perform);
          }
        }
        applyKpiCardValues(values);
      } else {
        // Keep the TOTAL-row-based KPI averages (more accurate than recomputing
        // from chunks when the scope is whole origins), but overlay deduped shipper count.
        const live = computeLiveCardCounts(bookings);
        const liveCounts = bookings.length ? { custCount: live.custCount, routeCount: live.routeCount } : { routeCount: 0 };
        applyKpiCardValues({ ...summary, ...liveCounts });
      }
    })
    .catch(() => {
      if (requestId !== STATE.kpiCardRequest) return;
      if (detailActive) {
        const unavailable = { target: null, perform: null, gap: null };
        applyKpiCardValues({ originCount: null, salesCount: null, custCount: null,
          booking: usePublishedTargets ? metricWithTarget(summary.booking.target, null) : unavailable,
          lifting: usePublishedTargets ? metricWithTarget(summary.lifting.target, null) : unavailable,
          highProfit: usePublishedTargets ? metricWithTarget(summary.highProfit.target, null) : unavailable });
      } else {
        applyKpiCardValues({ ...summary, custCount: null, routeCount: null });
      }
    });
}

// Distinct 구간 (route) = origin → DLY destination, matching the BSA 도착구간 basis.
function routeKeyOf(b) {
  return pairKey(b.__origin, pairKey(b.dly_country, b.dly_plc));
}

function computeLiveCardCounts(allBookings) {
  const filtered = applyBookingFilters(allBookings);
  const origins = new Set(filtered.map(b => b.__origin).filter(Boolean));
  const routes = new Set(filtered.map(routeKeyOf));
  const sales = new Set(filtered.map(b => b.__salesman).filter(Boolean));
  const shippers = new Set(filtered.map(b => b.shipper_no || b.shipper_name).filter(Boolean));
  return { originCount: origins.size, routeCount: routes.size, salesCount: sales.size, custCount: shippers.size };
}

// ─── View renderers ──────────────────────────────────────────────
function render() {
  updatePerformanceLabels(STATE.filters.quarter);
  renderKpiCards();
  const panel = document.getElementById('viewPanel');
  if (STATE.view === 'summary') panel.innerHTML = renderSummaryView();
  else if (STATE.view === 'drill') panel.innerHTML = renderDrillView();
  else panel.innerHTML = renderPivotView();
  attachRowHandlers();
}

// View 1: Target Summary — origin × salesperson, Target/Perform/Gap across 3 KPIs
function renderSummaryView() {
  const requestId = ++STATE.summaryRequest;
  const q = STATE.filters.quarter;
  const rows = filteredSummaryRows();
  if (!rows.length) {
    return `<div class="empty">${tr('noMatches')}</div>`;
  }
  if (detailCardFiltersActive()) {
    renderDetailedSummaryView(rows, q, requestId);
    if (dimensionalFiltersActive()) return '<div class="loading">' + tr('loadingDetail') + '</div>';
    return renderSummaryTable(publishedPeriodRows(rows, q), q);
  }
  return renderSummaryTable(rows, q);
}

function scopedSummaryTargetRows() {
  const scope = effectiveOrigins();
  const salesSel = STATE.filters.sales;
  const salesSet = salesSel.length ? new Set(salesSel) : null;
  return (STATE.index?.rows || []).filter(r => {
    if (!scope.has(r.tab)) return false;
    if (['SALES', 'PERFORMANCE_ONLY'].includes(r.row_type) && salesSet && !salesSet.has(r.name)) return false;
    return ['SALES', 'PERFORMANCE_ONLY'].includes(r.row_type) || r.row_type === 'TOTAL';
  });
}

function summaryRowMatchesBooking(row, b) {
  if (row.row_type === 'TOTAL') return b.__origin === row.tab;
  return b.__origin === row.tab && b.__salesman === row.name;
}

function summaryRowMatchesBsaAllocation(row, a) {
  if (row.row_type === 'TOTAL') return a.__origin === row.tab;
  return a.__origin === row.tab && a.__salesman === row.name;
}

function uniqueShipperCount(bookings, w3Only = false) {
  const set = new Set();
  bookings.forEach(b => {
    if (w3Only && !b.is_w3) return;
    const key = b.shipper_no || b.shipper_name;
    if (key) set.add(key);
  });
  return set.size;
}

// ─── Filter-linked 2025 base / Target recompute (base2025.json) ──────
// '25 비중 / '25 3W/BSA and the three Target columns are derived from 2025
// actuals (target = base_2025 + input_pp). When a DIMENSIONAL filter
// (도착지/등급/고수익) is active we re-slice the 2025 raw and rebuild the bases,
// then add the same per-row Δ (= sheet target − unfiltered base) to get the
// filtered target. 분기/월/WOS do not slice 2025 (annual WOS-3 base is kept).
const ALL_DIM_PREDS = { gradeOk: () => true, hiOk: () => true, dlyOk: () => true };

function pairKey(origin, salesman) {
  return `${origin}${salesman}`;
}

function dimFilterPredicates() {
  const f = STATE.filters;
  const destCountrySet = f.destCountries.length ? new Set(f.destCountries) : null;
  const destPortSet = f.destPorts.length ? new Set(f.destPorts) : null;
  const grade = f.grade;
  const profit = f.profit;
  return {
    gradeOk(g) {
      if (grade === 'ALL') return true;
      const c = String(g || '').charAt(0).toUpperCase();
      if (grade === 'AB') return c === 'A' || c === 'B';
      if (grade === 'CD') return c === 'C' || c === 'D';
      if (['A', 'B', 'C', 'D'].includes(grade)) return c === grade;
      return true;
    },
    hiOk(hi) {
      if (profit === 'HI') return !!hi;
      if (profit === 'NOTHI') return !hi;
      return true;
    },
    dlyOk(dlyc, dly) {
      if (destCountrySet && !destCountrySet.has(dlyc)) return false;
      if (destPortSet && !destPortSet.has(`${dlyc}/${dly}`)) return false;
      return true;
    },
  };
}

// Sum the 2025 cells of one (tab, salesman) under the given predicates. Grade /
// route-hi slice the numerators only; BSA (route capacity) slices on DLY dest.
function sliced2025Measures(tab, salesman, preds) {
  const out = { nlst: 0, w3f: 0, w3l: 0, w3h: 0, bsa: 0 };
  const slot = STATE.base2025?.[tab]?.[salesman];
  if (!slot) return out;
  (slot.num || []).forEach(c => {
    if (!preds.gradeOk(c.g) || !preds.hiOk(c.hi) || !preds.dlyOk(c.dlyc, c.dly)) return;
    out.nlst += c.nlst || 0;
    out.w3f += c.w3f || 0;
    out.w3l += c.w3l || 0;
    out.w3h += c.w3h || 0;
  });
  (slot.bsa || []).forEach(c => {
    if (!preds.dlyOk(c.dlyc, c.dly)) return;
    out.bsa += c.bsa || 0;
  });
  return out;
}

function aggregate2025MeasuresForTab(tab, preds) {
  const out = { nlst: 0, w3f: 0, w3l: 0, w3h: 0, bsa: 0 };
  const origin = STATE.base2025?.[tab];
  if (!origin) return out;
  for (const salesman in origin) {
    const m = sliced2025Measures(tab, salesman, preds);
    out.nlst += m.nlst; out.w3f += m.w3f; out.w3l += m.w3l; out.w3h += m.w3h; out.bsa += m.bsa;
  }
  return out;
}

function team2025Nlst(tab, preds) {
  const origin = STATE.base2025?.[tab];
  if (!origin) return 0;
  let s = 0;
  for (const salesman in origin) s += sliced2025Measures(tab, salesman, preds).nlst;
  return s;
}

// Returns {share_2025, booking_base_2025, lifting_base_2025, hp_base_2025,
// w3_2025_teu, targets:{booking,lifting,high_profit}} or null when the origin
// has no 2025 cells (caller then keeps the static sheet values).
function recompute2025ForRow(row, q, preds, teamNlstByTab) {
  const tab = row.tab;
  if (!STATE.base2025 || !STATE.base2025[tab]) return null;
  const isTotal = row.row_type === 'TOTAL';
  const m = isTotal ? aggregate2025MeasuresForTab(tab, preds) : sliced2025Measures(tab, row.name, preds);
  const um = isTotal ? aggregate2025MeasuresForTab(tab, ALL_DIM_PREDS) : sliced2025Measures(tab, row.name, ALL_DIM_PREDS);
  let teamNlst = teamNlstByTab.get(tab);
  if (teamNlst === undefined) { teamNlst = team2025Nlst(tab, preds); teamNlstByTab.set(tab, teamNlst); }

  const bases = {
    booking_base_2025: safeRatio(m.w3f, m.bsa),
    lifting_base_2025: safeRatio(m.w3l, m.w3f),
    hp_base_2025: safeRatio(m.w3h, m.w3f),
  };
  const unfBase = {
    booking: safeRatio(um.w3f, um.bsa),
    lifting: safeRatio(um.w3l, um.w3f),
    high_profit: safeRatio(um.w3h, um.w3f),
  };
  const filtBase = { booking: bases.booking_base_2025, lifting: bases.lifting_base_2025, high_profit: bases.hp_base_2025 };
  const targets = {};
  ['booking', 'lifting', 'high_profit'].forEach(kpi => {
    const sheetTarget = finiteTargetOfRow(row, q, kpi);
    if (!row.month_targets && Number.isFinite(sheetTarget) && Number.isFinite(filtBase[kpi]) && Number.isFinite(unfBase[kpi])) {
      targets[kpi] = filtBase[kpi] + (sheetTarget - unfBase[kpi]);
    } else {
      targets[kpi] = Number.isFinite(sheetTarget) ? sheetTarget : null;
    }
  });
  return {
    share_2025: isTotal ? 1.0 : safeRatio(m.nlst, teamNlst),
    booking_base_2025: bases.booking_base_2025,
    lifting_base_2025: bases.lifting_base_2025,
    hp_base_2025: bases.hp_base_2025,
    w3_2025_teu: m.w3f,
    targets,
  };
}

function detailedSummaryRows(displayRows, targetRows, allBookings, allBsaAllocations, q) {
  const countBookings = applyBookingFilters(allBookings);
  const kpiBookings = applyBookingFiltersForKpiCards(allBookings);
  const bsaAllocations = applyBsaAllocationFilters(allBsaAllocations);
  const preds = STATE.base2025 ? dimFilterPredicates() : null;
  const teamNlstByTab = new Map();
  return displayRows.map(row => {
    const rowCountBookings = countBookings.filter(b => summaryRowMatchesBooking(row, b));
    const rowKpiBookings = kpiBookings.filter(b => summaryRowMatchesBooking(row, b));
    const rowBsaAllocations = bsaAllocations.filter(a => summaryRowMatchesBsaAllocation(row, a));
    const f=STATE.filters;
    const onlyPeriodScope=!(f.destCountries || []).length && !(f.destPorts || []).length && (!f.grade || f.grade === 'ALL') && (!f.profit || f.profit === 'ALL');
    const hasVerifiedGoalHistory=onlyPeriodScope && row.month_targets && monthsForFilter().every(month => row.month_targets[month]);
    if (!rowCountBookings.length && !rowKpiBookings.length && !rowBsaAllocations.length && !hasVerifiedGoalHistory) return null;

    const w3Fst = rowKpiBookings.reduce((s, b) => s + (b.is_w3 ? (b.fst_teu || 0) : 0), 0);
    const w3Lst = rowKpiBookings.reduce((s, b) => s + (b.is_w3 ? wosNormalLstTeu(b) : 0), 0);
    const w3HiFst = rowKpiBookings.reduce((s, b) => s + (b.is_w3 && routeHighFlag(b) ? (b.fst_teu || 0) : 0), 0);
    const allocatedBsa = sumAllocatedBsa(rowBsaAllocations);
    const acTotal = uniqueShipperCount(rowCountBookings, false);
    const acW3 = uniqueShipperCount(rowCountBookings, true);

    // 2025 columns + Targets: recompute from base2025.json when available.
    const rc = preds ? recompute2025ForRow(row, q, preds, teamNlstByTab) : null;
    let share_2025 = row.share_2025;
    let booking_base_2025 = row.booking_base_2025;
    let w3_2025_teu = row.w3_2025_teu;
    let bookingTarget;
    let liftingTarget;
    let hpTarget;
    if (rc) {
      share_2025 = rc.share_2025;
      booking_base_2025 = rc.booking_base_2025;
      w3_2025_teu = rc.w3_2025_teu;
      bookingTarget = rc.targets.booking;
      liftingTarget = rc.targets.lifting;
      hpTarget = rc.targets.high_profit;
    } else {
      // Legacy fallback (base2025.json missing or origin has no 2025 cells).
      const routeBookingReference = row.row_type === 'TOTAL' && routeBookingFiltersActive()
        ? bookingReferenceFromBsaAllocations(targetRows, rowBsaAllocations, q)
        : null;
      booking_base_2025 = Number.isFinite(routeBookingReference) ? routeBookingReference : row.booking_base_2025;
      bookingTarget = row.row_type === 'TOTAL' && routeBookingFiltersActive()
        ? routeAdjustedBookingTargetFromBsaAllocations(targetRows, rowBsaAllocations, q)
        : (finiteTargetOfRow(row, q, 'booking') ??
          weightedTargetFromBsaAllocations(targetRows, rowBsaAllocations, q, 'booking'));
      liftingTarget = weightedTargetFromBookings(targetRows, rowKpiBookings, q, 'lifting', b => b.is_w3 ? (b.fst_teu || 0) : 0);
      hpTarget = weightedTargetFromBookings(targetRows, rowKpiBookings, q, 'high_profit', b => b.is_w3 ? (b.fst_teu || 0) : 0);
    }

    return {
      ...row,
      share_2025,
      booking_base_2025,
      w3_2025_teu,
      kpi: {
        booking: { [q]: metricWithTarget(bookingTarget, safeRatio(w3Fst, allocatedBsa)) },
        lifting: { [q]: metricWithTarget(liftingTarget, safeRatio(w3Lst, w3Fst)) },
        high_profit: { [q]: metricWithTarget(hpTarget, safeRatio(w3HiFst, w3Fst)) },
      },
      accounts: { total: acTotal, w3: acW3, pct: safeRatio(acW3, acTotal) },
    };
  }).filter(Boolean);
}

function renderDetailedSummaryView(rows, q, requestId) {
  const targetRows = scopedSummaryTargetRows();
  loadScopedDetailData()
    .then(({ bookings, bsaAllocations }) => {
      if (requestId !== STATE.summaryRequest || STATE.view !== 'summary') return;
      const panel = document.getElementById('viewPanel');
      const detailedRows = detailedSummaryRows(rows, targetRows, bookings, bsaAllocations, q);
      panel.innerHTML = detailedRows.length ? renderSummaryTable(detailedRows, q) : `<div class="empty">${tr('noMatches')}</div>`;
      attachRowHandlers();
    })
    .catch(() => {
      if (requestId !== STATE.summaryRequest || STATE.view !== 'summary') return;
      const panel = document.getElementById('viewPanel');
      if (dimensionalFiltersActive()) panel.innerHTML = '<div class="error-banner" role="alert">' + tr('detailUnavailable') + '</div>';
    });
}

function renderSummaryTable(rows, q) {
  const cols = I18N[STATE.lang].columns;
  const performLabel = performanceLabelForQuarter(q);
  if (!rows.length) {
    return `<div class="empty">${tr('noMatches')}</div>`;
  }
  let h = `<div class="panel-header">
    <div class="panel-title">${tr('panelTitleSummary')} (${q.toUpperCase()})</div>
    <div class="panel-actions"><span class="legend">
      <span><span class="swatch" style="background:#e6f4ea"></span>${tr('legendOk')}</span>
      <span><span class="swatch" style="background:#fef7e0"></span>${tr('legendWarn')}</span>
      <span><span class="swatch" style="background:#fce8e6"></span>${tr('legendNeg')}</span>
    </span></div>
  </div>`;
  h += `<table class="dt"><thead><tr>
    <th rowspan="2">${cols.origin}</th>
    <th rowspan="2">${cols.sales}</th>
    <th rowspan="2" class="narrow-col">${cols.share25}</th>
    <th rowspan="2" class="narrow-col">${cols.w3_2025}</th>
    <th colspan="4">${cols.bk3w}</th>
    <th colspan="4">${cols.lf3w}</th>
    <th colspan="4">${cols.hp3w}</th>
    <th colspan="3">${cols.ac}</th>
  </tr><tr>
    <th>${cols.target}</th><th>${performLabel}</th><th>${cols.achievement}</th><th>${cols.gap}</th>
    <th>${cols.target}</th><th>${performLabel}</th><th>${cols.achievement}</th><th>${cols.gap}</th>
    <th>${cols.target}</th><th>${performLabel}</th><th>${cols.achievement}</th><th>${cols.gap}</th>
    <th>${cols.acTotal}</th><th>${cols.ac3w}</th><th>${cols.acPct}</th>
  </tr></thead><tbody>`;

  rows.forEach(r => {
    const bk = kpiOfRow(r, q, 'booking');
    const lf = kpiOfRow(r, q, 'lifting');
    const hp = kpiOfRow(r, q, 'high_profit');
    const performKey = performKeyForQuarter(q);
    const totalCls = r.row_type === 'TOTAL' ? ' row-total' : '';
    const clickAttr = ['SALES', 'PERFORMANCE_ONLY'].includes(r.row_type)
      ? ` data-action="drill" data-origin="${escapeHtml(r.tab)}" data-sales="${escapeHtml(r.name)}" class="row-clickable${totalCls}"`
      : ` class="${totalCls}"`;
    h += `<tr${clickAttr}>
      <td class="txt">${escapeHtml(displayOrigin(r.tab))}</td>
      <td class="txt">${escapeHtml(r.name)}</td>
      <td class="narrow-col">${fmtPct(r.share_2025)}</td>
      <td class="narrow-col" title="${r.w3_2025_teu ? `2025 WOS-3 BKG: ${fmtNum(r.w3_2025_teu)} TEU` : ''}">${fmtPct(r.booking_base_2025)}</td>
      <td title="${escapeHtml(targetStateLabel(bk))}">${fmtPct(bk.target)}</td><td>${fmtPct(bk[performKey])}</td><td class="pct">${fmtPct(achievementRate(bk, performKey))}</td><td class="pct ${gapClass(bk.gap)}">${fmtPctSigned(bk.gap)}</td>
      <td title="${escapeHtml(targetStateLabel(lf))}">${fmtPct(lf.target)}</td><td>${fmtPct(lf[performKey])}</td><td class="pct">${fmtPct(achievementRate(lf, performKey))}</td><td class="pct ${gapClass(lf.gap)}">${fmtPctSigned(lf.gap)}</td>
      <td title="${escapeHtml(targetStateLabel(hp))}">${fmtPct(hp.target)}</td><td>${fmtPct(hp[performKey])}</td><td class="pct">${fmtPct(achievementRate(hp, performKey))}</td><td class="pct ${gapClass(hp.gap)}">${fmtPctSigned(hp.gap)}</td>
      <td>${fmtNum(r.accounts?.total)}</td>
      <td>${fmtNum(r.accounts?.w3)}</td>
      <td>${fmtPct(r.accounts?.pct)}</td>
    </tr>`;
  });
  h += '</tbody></table>';
  h += `<p style="margin-top:10px;font-size:11px;color:#80868b">${tr('clueDrill')}</p>`;
  return h;
}

// View 2: Drill — uses ALL selected origin/salesman pairs; loads chunks for the quarter/month, shows shipper table; click shipper -> BKG_NO list
function renderDrillView() {
  const scope = effectiveOrigins();
  const salesSel = STATE.filters.sales;
  if (!salesSel.length) {
    return `<div class="empty">${tr('pickOriginSales')}</div>`;
  }
  const months = monthsForFilter();
  if (!months.length) return `<div class="empty">${tr('noChunks')}</div>`;

  // Build the (origin, sales, month) targets from the selection x scope
  const pairs = [];
  Object.entries(STATE.manifest.salespeople_by_origin || {}).forEach(([origin, names]) => {
    if (!scope.has(origin)) return;
    names.forEach(name => {
      if (salesSel.includes(name)) pairs.push([origin, name]);
    });
  });
  if (!pairs.length) {
    return `<div class="empty">${tr('noMatches')}</div>`;
  }
  const containerId = `drill-${safeToken(pairs.map(p => p.join('|')).join(','))}-${safeToken(STATE.filters.quarter)}`;
  queueMicrotask(() => loadDrillDataMulti(pairs, months, containerId));
  const originLabels = [...new Set(pairs.map(p => displayOrigin(p[0])))].join(', ');
  const salesLabels = [...new Set(pairs.map(p => p[1]))].join(', ');
  return `<div class="crumbs">
      <span class="crumb active">${escapeHtml(originLabels)}</span>
      <span class="sep">›</span>
      <span class="crumb active">${escapeHtml(salesLabels)}</span>
      <span class="sep">›</span>
      <span class="crumb">${escapeHtml(monthLabel(months))}</span>
    </div>
    <div id="${containerId}"><div class="loading">${tr('loadingDetail')}</div></div>`;
}

function monthsForFilter() {
  const all = STATE.manifest.months || [];
  if (STATE.filters.month !== 'ALL') return all.filter(m => m === STATE.filters.month);
  return all.filter(m => (QUARTER_MONTHS[STATE.filters.quarter] || []).includes(m));
}
function monthLabel(months) {
  if (!months.length) return '-';
  if (months.length === 1) return formatMonth(months[0]);
  return `${formatMonth(months[0])} ~ ${formatMonth(months[months.length - 1])}`;
}
function formatMonth(yyyymm) {
  if (!yyyymm || yyyymm.length !== 6) return yyyymm;
  return `${yyyymm.slice(0, 4)}-${yyyymm.slice(4, 6)}`;
}

async function loadChunk(origin, sales, yyyymm) {
  const key = `${origin}||${sales}||${yyyymm}`;
  if (STATE.chunkCache.has(key)) return STATE.chunkCache.get(key);
  const chunks = [...(STATE.manifest.chunks || []), ...(STATE.manifest.capacity_reserve_chunks || [])];
  const meta = chunks.find(c => c.origin === origin && c.salesman === sales && c.yyyymm === yyyymm);
  if (!meta) return null;
  const pending = loadJson(meta.file)
    .then(data => {
      STATE.chunkCache.set(key, data);
      return data;
    })
    .catch(err => {
      console.error('chunk load failed', meta.file, err);
      if (LATEST_RELEASE_V3) { STATE.chunkCache.delete(key); showError(err.message); throw err; }
      STATE.chunkCache.delete(key);
      return null;
    });
  STATE.chunkCache.set(key, pending);
  return pending;
}

async function loadDrillDataMulti(pairs, months, containerId) {
  const tasks = [];
  pairs.forEach(([origin, sales]) => {
    months.forEach(m => tasks.push(loadChunk(origin, sales, m)));
  });
  const chunks = await Promise.all(tasks);
  const valid = chunks.filter(Boolean);
  const elContainer = document.getElementById(containerId);
  if (!elContainer) return;
  if (!valid.length) {
    elContainer.innerHTML = `<div class="empty">${tr('noMatches')}</div>`;
    return;
  }
  valid.forEach(chunk => {
    (chunk.bookings || []).forEach(b => {
      b.__origin = chunk.origin;
      b.__salesman = chunk.salesman;
      b.__yyyymm = chunk.yyyymm;
    });
    (chunk.bsa_allocations || []).forEach(a => {
      a.__origin = chunk.origin;
      a.__salesman = chunk.salesman;
      a.__yyyymm = chunk.yyyymm;
    });
  });
  const merged = mergeChunks(valid);
  // The shipper table shows each shipper's FULL booking activity: 부킹시/LST TEU are
  // all-lead-time totals, while the WOS-3 columns isolate the W3 subset. So the WOS
  // filter must NOT shrink it (ignoreWos); other dimensional filters still apply. The
  // BSA basis (Normal LST, all lead times) matches the workbook allocate_bsa_by_booking.
  const shipperBookings = applyBookingFiltersForKpiCards(merged.bookings);
  // The booking-level "전체 매칭 BKG" panel / CSV stay WOS-aware (respect every filter).
  const filtered = applyBookingFilters(merged.bookings);
  const allBsa = [];
  valid.forEach(c => (c.bsa_allocations || []).forEach(a => allBsa.push(a)));
  const scopedBsa = applyBsaAllocationFilters(allBsa);
  const shipperBsa = allocateShipperBsa(shipperBookings, scopedBsa);
  const shippers = aggregateShippers(shipperBookings, shipperBsa, scopedBsa);
  STATE.drillBookings = filtered;
  const scopeLabel = pairs.map(p => `${p[0]}/${p[1]}`).join(',');
  const scopeKey = safeToken(scopeLabel);
  elContainer.innerHTML =
    renderShipperTable(scopeLabel, '', shippers, shipperBookings) +
    renderAllMatchingBkgPanel(filtered, scopeKey);
  attachShipperHandlers(scopeLabel, '', shipperBookings);
  attachAllBkgPanelHandlers(filtered, scopeKey);
}

function mergeChunks(chunks) {
  const bookings = [];
  chunks.forEach(c => bookings.push(...(c.bookings || [])));
  return { bookings };
}

function applyBookingFilters(bookings) {
  return applyBookingFiltersCore(bookings, false);
}

function applyBookingFiltersForKpiCards(bookings) {
  return applyBookingFiltersCore(bookings, true);
}

function applyBookingFiltersCore(bookings, ignoreWos) {
  const { grade, profit, wos, destCountries, destPorts } = STATE.filters;
  const destCountrySet = destCountries.length ? new Set(destCountries) : null;
  const destPortSet = destPorts.length ? new Set(destPorts) : null;
  return bookings.filter(b => {
    if (!ignoreWos && wos === 'W3' && !b.is_w3) return false;
    if (profit === 'HI' && !routeHighFlag(b)) return false;
    if (profit === 'NOTHI' && routeHighFlag(b)) return false;
    if (grade !== 'ALL') {
      const g = (b.grade || '').charAt(0).toUpperCase();
      if (grade === 'AB' && !(g === 'A' || g === 'B')) return false;
      if (grade === 'CD' && !(g === 'C' || g === 'D')) return false;
      if (['A', 'B', 'C', 'D'].includes(grade) && g !== grade) return false;
    }
    if (destCountrySet && !destCountrySet.has(b.pod_country)) return false;
    if (destPortSet && !destPortSet.has(`${b.pod_country}/${b.pod}`)) return false;
    return true;
  });
}

// Split each (salesperson, 구간=DLY route) allocated 2026 BSA among that
// salesperson's shippers IN PROPORTION TO EACH SHIPPER'S 2025 Normal LST share
// (base2025 `shpr` cells). 목표_i = 구간BSA × 화주2025nlst ÷ 영업사원·구간 2025nlst합.
// Summing one salesperson's route shippers reproduces build_allocated_bsa's
// basis_lst, so the per-shipper 목표 sum back to the route's allocated_bsa. Because
// the basis is 2025 (not the current 2026 LST), 달성률 = 2026 LST ÷ 목표 now varies
// per shipper (grew vs 2025 → >100%, shrank → <100%) instead of collapsing to the
// route average. Falls back to the current-period Normal LST split only when
// base2025 is absent/stale so a route's BSA is never silently dropped.
function allocateShipperBsa(bookings, bsaAllocations) {
  const performanceOnly = new Set(bookings.filter(b => b.target_eligible === false).map(b => b.shipper_no || b.shipper_name));
  const SEP = '\u0001';
  const routeBsa = new Map();          // origin|salesman|dlyc|dly -> allocated 2026 BSA
  (bsaAllocations || []).forEach(a => {
    if (a.goal_eligible === false) return;
    const rk = `${a.__origin}${SEP}${a.__salesman}${SEP}${a.pod_country}${SEP}${a.pod}`;
    routeBsa.set(rk, (routeBsa.get(rk) || 0) + (Number(a.allocated_bsa) || 0));
  });
  const shipperBsa = new Map();
  const direct=(bsaAllocations || []).filter(a => a.shipper_no && a.goal_eligible !== false);
  if (direct.length && direct.length === (bsaAllocations || []).filter(a => a.goal_eligible !== false).length) {
    direct.forEach(a => shipperBsa.set(a.shipper_no,(shipperBsa.get(a.shipper_no) || 0)+(a.allocated_bsa || 0)));
    return shipperBsa;
  }

  const base = STATE.base2025;
  const fallbackRoutes = new Set();    // routes with no 2025 basis → legacy split below
  routeBsa.forEach((bsa, rk) => {
    if (!bsa) return;
    const p1 = rk.indexOf(SEP);
    const p2 = rk.indexOf(SEP, p1 + 1);
    const p3 = rk.indexOf(SEP, p2 + 1);
    const origin = rk.slice(0, p1);
    const salesman = rk.slice(p1 + 1, p2);
    const dlyc = rk.slice(p2 + 1, p3);
    const dly = rk.slice(p3 + 1);
    const cells = (base && base[origin] && base[origin][salesman] && base[origin][salesman].shpr) || [];
    let total = 0;
    const matched = [];
    cells.forEach(c => {
      if (!performanceOnly.has(c.sk) && c.dlyc === dlyc && c.dly === dly && c.nlst > 0) { total += c.nlst; matched.push(c); }
    });
    if (total > 0) {
      matched.forEach(c => {
        shipperBsa.set(c.sk, (shipperBsa.get(c.sk) || 0) + bsa * c.nlst / total);
      });
    } else {
      fallbackRoutes.add(rk);
    }
  });
  // Legacy fallback: only for routes that carry BSA but have no 2025 shipper basis
  // (e.g. base2025 missing, or a brand-new route). Distribute by current Normal LST
  // so the BSA isn't lost — this is the only place the old circular behaviour can
  // still occur, and only where no 2025 footprint exists.
  if (fallbackRoutes.size) {
    const routeBasis = new Map();
    const shipperRouteBasis = new Map();
    bookings.forEach(b => {
      if (b.target_eligible === false) return;
      const basis = normalLstTeu(b);
      if (!basis) return;
      const rk = `${b.__origin}${SEP}${b.__salesman}${SEP}${b.dly_country}${SEP}${b.dly_plc}`;
      if (!fallbackRoutes.has(rk)) return;
      routeBasis.set(rk, (routeBasis.get(rk) || 0) + basis);
      const shipperKey = b.shipper_no || b.shipper_name || '(unknown)';
      const srk = `${rk}${SEP}${shipperKey}`;
      shipperRouteBasis.set(srk, (shipperRouteBasis.get(srk) || 0) + basis);
    });
    shipperRouteBasis.forEach((basis, srk) => {
      const cut = srk.lastIndexOf(SEP);
      const rk = srk.slice(0, cut);
      const shipperKey = srk.slice(cut + 1);
      const total = routeBasis.get(rk) || 0;
      const bsa = routeBsa.get(rk) || 0;
      if (total > 0 && bsa > 0) {
        shipperBsa.set(shipperKey, (shipperBsa.get(shipperKey) || 0) + bsa * basis / total);
      }
    });
  }
  return shipperBsa;
}
function aggregateShippers(bookings, shipperBsa, scopeAllocations) {
  const map = new Map();
  bookings.forEach(b => {
    const key = b.shipper_no || b.shipper_name || '(unknown)';
    if (!map.has(key)) {
      map.set(key, {
        shipper_no: b.shipper_no,
        shipper_name: b.shipper_name,
        target_eligible: b.target_eligible !== false,
        grade: b.grade,
        bkg_count: 0,
        fst_teu: 0,
        lst_teu: 0,
        cm1: 0,
        w3_fst: 0,
        w3_lst: 0,
        hi_w3_fst: 0,
        cancel_teu: 0,
        bkg_nos: new Set(),
        w3_bkg_nos: new Set(),
      });
    }
    const s = map.get(key);
    if (b.target_eligible === false) s.target_eligible = false;
    if (isBookingMetricRow(b)) s.bkg_count++;
    if (isBookingMetricRow(b) && b.bkg_no) s.bkg_nos.add(b.bkg_no);
    s.fst_teu += b.fst_teu || 0;
    s.lst_teu += detailLstTeu(b);
    s.cm1 = sumMetric(s.cm1, detailCm1(b));
    if (b.is_w3) {
      if (isBookingMetricRow(b) && b.bkg_no) s.w3_bkg_nos.add(b.bkg_no);
      s.w3_fst += b.fst_teu || 0;
      s.w3_lst += wosNormalLstTeu(b);
      if (routeHighFlag(b)) s.hi_w3_fst += b.fst_teu || 0;
    }
    if (b.is_cancel) s.cancel_teu += b.fst_teu || 0;
    if (!s.grade && b.grade) s.grade = b.grade;
  });
  const rows = Array.from(map.values())
    .map(s => {
      const key = s.shipper_no || s.shipper_name || '(unknown)';
      const bsa = s.target_eligible === false ? null : ((shipperBsa && shipperBsa.get(key)) || 0);
      return {
        ...s,
        bkg_count_unique: s.bkg_nos.size,
        w3_bkg_count_unique: s.w3_bkg_nos.size,
        bsa,
        fill_rate: safeRatio(s.lst_teu, bsa),
        w3_share: safeRatio(s.w3_fst, s.fst_teu),
        lst_rate_w3: safeRatio(s.w3_lst, s.w3_fst),
        hi_share_w3: safeRatio(s.hi_w3_fst, s.w3_fst),
        cm1_per_teu: safeRatio(s.cm1, s.lst_teu),
      };
    });
  appendChurnedShippers(rows, shipperBsa, scopeAllocations);
  return rows.sort((a, b) => b.fst_teu - a.fst_teu);
}

// 이탈화주: 2025 실적으로 BSA(목표)를 배분받았으나 현재 스코프에 2026 부킹이 없는
// 화주를 0-활동 행으로 추가한다 (목표는 그대로, BKG/부킹시/실선=0, 달성률=0%). 이로써
// 이탈 화주가 표에 드러나고, 합계 목표 = 구간 allocated_bsa 로 정확히 일치한다.
// 단 등급·고수익 필터가 걸리면 BSA는 등급/수익 무관이라 합=BSA 불변식이 깨지므로
// 기본 뷰(필터 없음)에서만 추가한다.
function appendChurnedShippers(rows, shipperBsa, scopeAllocations) {
  if (!shipperBsa || !shipperBsa.size) return;
  const f = STATE.filters || {};
  if ((f.grade && f.grade !== 'ALL') || (f.profit && f.profit !== 'ALL')) return;
  const present = new Set(rows.map(r => r.shipper_no || r.shipper_name || '(unknown)'));
  const meta = churnedShipperMeta(scopeAllocations);
  shipperBsa.forEach((bsa, sk) => {
    if (!(bsa > 0) || present.has(sk)) return;
    const m = meta.get(sk) || [];
    rows.push({
      shipper_no: sk, shipper_name: m[0] || '', grade: m[1] || '',
      bkg_count: 0, bkg_count_unique: 0, w3_bkg_count_unique: 0,
      fst_teu: 0, lst_teu: 0, cm1: 0, w3_fst: 0, w3_lst: 0, hi_w3_fst: 0,
      cancel_teu: 0, bsa,
      fill_rate: safeRatio(0, bsa),   // 0% — 목표는 있으나 실선 0
      w3_share: null, lst_rate_w3: null, hi_share_w3: null, cm1_per_teu: null,
      churned: true,
    });
  });
}

// sk -> [name, grade] gathered from the scope's (origin, salesman) base2025 smeta.
function churnedShipperMeta(scopeAllocations) {
  const map = new Map();
  const seen = new Set();
  (scopeAllocations || []).forEach(a => {
    const pk = `${a.__origin}${a.__salesman}`;
    if (seen.has(pk)) return;
    seen.add(pk);
    const sm = STATE.base2025 && STATE.base2025[a.__origin] && STATE.base2025[a.__origin][a.__salesman] && STATE.base2025[a.__origin][a.__salesman].smeta;
    if (sm) for (const sk in sm) { if (!map.has(sk)) map.set(sk, sm[sk]); }
  });
  return map;
}

function renderShipperTable(origin, sales, shippers, bookings) {
  const cols = I18N[STATE.lang].columns;
  if (!shippers.length) {
    return `<div class="empty">${tr('noShipper')}</div>`;
  }
  const totals = {
    bkgU: shippers.reduce((s, r) => s + r.bkg_count_unique, 0),
    w3bkgU: shippers.reduce((s, r) => s + (r.w3_bkg_count_unique || 0), 0),
    bsa: shippers.reduce((s, r) => s + (r.bsa || 0), 0),
    fst: shippers.reduce((s, r) => s + r.fst_teu, 0),
    lst: shippers.reduce((s, r) => s + r.lst_teu, 0),
    w3fst: shippers.reduce((s, r) => s + r.w3_fst, 0),
    w3lst: shippers.reduce((s, r) => s + r.w3_lst, 0),
    w3hi: shippers.reduce((s, r) => s + r.hi_w3_fst, 0),
    cm1: shippers.reduce((s, r) => sumMetric(s, r.cm1), 0),
  };
  const lstRate = safeRatio(totals.w3lst, totals.w3fst);
  const hiShare = safeRatio(totals.w3hi, totals.w3fst);
  const fillRate = safeRatio(totals.lst, totals.bsa);
  const w3Share = safeRatio(totals.w3fst, totals.fst);
  const cm1PerTeu = safeRatio(totals.cm1, totals.lst);

  // The breadcrumbs above already display origin + salesperson scope, so the
  // panel title only needs the month range to avoid the long comma-separated repeat.
  let h = cm1QualityNotice(bookings) + `<div class="panel-header">
    <div class="panel-title">${cols.shipper} (${escapeHtml(monthLabel(monthsForFilter()))})</div>
    <div class="panel-actions">${cols.shipper} ${shippers.length} · ${cols.bkgCnt} ${fmtNum(totals.bkgU)}</div>
  </div>
  <table class="dt"><thead><tr>
    <th>${cols.shipper}</th><th>${cols.grade}</th><th class="grp-sep">${cols.bsa}</th><th>${cols.bkgCnt}</th><th>${cols.fstTeu}</th><th>${cols.lstTeu}</th><th>${cols.fillRate}</th><th class="grp-sep">${cols.w3bkgCnt}</th><th>${cols.w3fst}</th><th>${cols.w3share}</th><th>${cols.w3lst}</th><th>${cols.lstRate}</th><th>${cols.hiShare}</th><th>${cols.cm1}</th><th>${cols.cm1PerTeu}</th>
  </tr></thead><tbody>`;
  const churnTag = STATE.lang === 'ko' ? '이탈' : 'lost';
  shippers.forEach((s, i) => {
    // Churned 화주 (allocated BSA, no 2026 booking): show as a non-expandable muted
    // row so the target is visible and 합계 목표 = 구간 BSA, but it can't be drilled.
    const rowAttr = s.churned
      ? `class="row-churned"`
      : `class="row-clickable" data-action="shipper-toggle" data-shipper-key="${escapeHtml(s.shipper_no || s.shipper_name)}" data-idx="${i}"`;
    const nameTag = s.churned ? ` <span class="churn-tag">${churnTag}</span>` : '';
    h += `<tr ${rowAttr}>
      <td class="txt">${escapeHtml(s.shipper_name || s.shipper_no || '-')} <span style="color:#80868b;font-size:10px">${escapeHtml(s.shipper_no || '')}</span>${nameTag}</td>
      <td>${gradeBadge(s.grade)}</td>
      <td class="grp-sep">${fmtNum(s.bsa)}</td>
      <td>${fmtNum(s.bkg_count_unique)}</td>
      <td>${fmtNum(s.fst_teu)}</td>
      <td>${fmtNum(s.lst_teu)}</td>
      <td class="pct">${fmtPct(s.fill_rate)}</td>
      <td class="grp-sep">${fmtNum(s.w3_bkg_count_unique)}</td>
      <td>${fmtNum(s.w3_fst)}</td>
      <td class="pct">${fmtPct(s.w3_share)}</td>
      <td>${fmtNum(s.w3_lst)}</td>
      <td class="pct">${fmtPct(s.lst_rate_w3)}</td>
      <td class="pct">${fmtPct(s.hi_share_w3)}</td>
      <td>${fmtNum(s.cm1)}</td>
      <td>${fmtNum(s.cm1_per_teu, 0)}</td>
    </tr>`;
  });
  h += `<tr class="row-total">
      <td class="txt">${I18N[STATE.lang].columns.totalLabel}</td><td></td>
      <td class="grp-sep">${fmtNum(totals.bsa)}</td>
      <td>${fmtNum(totals.bkgU)}</td>
      <td>${fmtNum(totals.fst)}</td>
      <td>${fmtNum(totals.lst)}</td>
      <td class="pct">${fmtPct(fillRate)}</td>
      <td class="grp-sep">${fmtNum(totals.w3bkgU)}</td>
      <td>${fmtNum(totals.w3fst)}</td>
      <td class="pct">${fmtPct(w3Share)}</td>
      <td>${fmtNum(totals.w3lst)}</td>
      <td class="pct">${fmtPct(lstRate)}</td>
      <td class="pct">${fmtPct(hiShare)}</td>
      <td>${fmtNum(totals.cm1)}</td>
      <td>${fmtNum(cm1PerTeu, 0)}</td>
    </tr></tbody></table>
    <p style="margin-top:10px;font-size:11px;color:#80868b">${tr('clueShipper')}</p>`;
  return h;
}

function attachShipperHandlers(origin, sales, bookings) {
  document.querySelectorAll('[data-action="shipper-toggle"]').forEach(row => {
    row.addEventListener('click', () => {
      const key = row.dataset.shipperKey;
      const idx = Number(row.dataset.idx);
      const existing = document.querySelector(`tr.detail-row[data-key="${CSS.escape(key)}"]`);
      if (existing) { existing.remove(); return; }
      // Close other open details
      document.querySelectorAll('tr.detail-row').forEach(r => r.remove());
      const detail = document.createElement('tr');
      detail.className = 'detail-row';
      detail.dataset.key = key;
      const cell = document.createElement('td');
      cell.colSpan = 15;
      cell.innerHTML = renderBkgDetail(key, bookings);
      detail.appendChild(cell);
      row.parentNode.insertBefore(detail, row.nextSibling);
    });
  });
}

// ─── "전체 매칭 BKG 보기" panel — flat list across all shippers in current scope ─
function renderAllMatchingBkgPanel(bookings, scopeKey) {
  const total = bookings.length;
  const filterDesc = describeActiveFilters();
  return `<div class="all-bkg-panel" data-scope="${escapeHtml(scopeKey)}" style="margin-top:14px;border:1px solid #dadce0;border-radius:8px;background:#fff">
    <div class="all-bkg-head" style="padding:10px 14px;display:flex;justify-content:space-between;align-items:center;background:#f8fafd;border-radius:8px 8px 0 0;cursor:pointer" data-action="toggle-all-bkg">
      <div>
        <span style="font-weight:600;color:#202124">${tr('panelAllBkg')}</span>
        <span style="margin-left:10px;font-size:12px;color:#5f6368">${fmtNum(total)} · ${escapeHtml(filterDesc)}</span>
      </div>
      <div style="display:flex;align-items:center;gap:8px">
        <button class="reset" data-action="export-all-bkg" type="button" style="padding:4px 10px">${tr('btnCsv')}</button>
        <span class="chev" style="font-size:14px;color:#5f6368">▾</span>
      </div>
    </div>
    <div class="all-bkg-body" style="display:none;padding:10px 14px"></div>
  </div>`;
}

function describeActiveFilters() {
  const parts = [];
  const f = STATE.filters;
  const lang = STATE.lang;
  parts.push(`${tr('fQuarter')} ${f.quarter.toUpperCase()}`);
  if (f.month !== 'ALL') parts.push(`${tr('fMonth')} ${formatMonth(f.month)}`);
  if (f.countries.length) parts.push(`${tr('fCountry')} ${f.countries.join(',')}`);
  if (f.origins.length) parts.push(`${tr('fOrigin')} ${f.origins.map(displayOrigin).join(',')}`);
  if (f.destCountries.length) parts.push(`${tr('fDestCountry')} ${f.destCountries.join(',')}`);
  if (f.destPorts.length) parts.push(`${tr('fDestPort')} ${f.destPorts.join(',')}`);
  if (f.sales.length) parts.push(`${tr('fSales')} ${f.sales.join(',')}`);
  if (f.grade !== 'ALL') parts.push(`${tr('fGrade')} ${f.grade}`);
  if (f.profit !== 'ALL') parts.push(f.profit === 'HI' ? tr('profitHi') : tr('profitNotHi'));
  parts.push('WOS-3');
  return parts.join(' · ');
}

function buildFlatBkgTable(bookings) {
  const cols = I18N[STATE.lang].columns;
  if (!bookings.length) return `<div class="empty">${tr('noMatches')}</div>`;
  const sorted = bookings.slice().sort((a, b) => (b.fst_teu || 0) - (a.fst_teu || 0));
  const cap = 1000;
  const limited = sorted.slice(0, cap);
  let h = '';
  if (sorted.length > cap) {
    h += `<div style="font-size:11px;color:#b06000;margin-bottom:8px">${STATE.lang === 'en' ? `Showing top ${fmtNum(cap)} of ${fmtNum(sorted.length)} rows. Use CSV export for the full set.` : `대용량(${fmtNum(sorted.length)}건)이라 상위 ${fmtNum(cap)}건만 표시합니다. 전체는 CSV 내보내기를 사용하세요.`}</div>`;
  }
  h += `<table class="dt"><thead><tr>
    <th>${cols.bkgNo}</th><th>${cols.origin}</th><th>${cols.sales}</th><th>${cols.month}</th>
    <th>${cols.shipper}</th><th>${cols.grade}</th><th>${cols.polPod}</th><th>${cols.vslVoy}</th>
    <th>${cols.booking}</th><th>${cols.fstTeu}</th><th>${cols.lstTeu}</th><th>${cols.cm1}</th><th>${cols.cm1PerTeu}</th>
    <th>${cols.wos}</th><th>${cols.hi}</th><th>${cols.status}</th>
  </tr></thead><tbody>`;
  limited.forEach(b => {
    const route = `${escapeHtml(b.pol || '')}→${escapeHtml(b.pod || '')}${b.dly_plc && b.dly_plc !== b.pod ? '/' + escapeHtml(b.dly_plc) : ''}`;
    const vsl = `${escapeHtml(b.vsl || b.lst_vsl || '')}/${escapeHtml(b.voy || b.lst_voy || '')}`;
    const statusClass = (b.is_cancel ? 'lst-status-캔슬' : (b.is_lifted ? 'lst-status-실선적' : ''));
    h += `<tr>
      <td><span class="bkg-no" title="${escapeHtml(shipmentLineageTitle(b))}">${escapeHtml(nativeShipmentId(b))}</span></td>
      <td class="txt">${escapeHtml(displayOrigin(b.__origin))}</td>
      <td class="txt">${escapeHtml(b.__salesman || '')}</td>
      <td>${escapeHtml(b.__yyyymm ? formatMonth(b.__yyyymm) : '')}</td>
      <td class="txt">${escapeHtml(b.shipper_name || b.shipper_no || '-')} <span style="color:#80868b;font-size:10px">${escapeHtml(b.shipper_no || '')}</span></td>
      <td>${gradeBadge(b.grade)}</td>
      <td class="txt">${route}</td>
      <td class="txt">${vsl}</td>
      <td>${escapeHtml(fmtBookingDate(b.booking_date))}</td>
      <td>${fmtNum(b.fst_teu)}</td>
      <td>${fmtNum(detailLstTeu(b))}</td>
      <td>${fmtNum(detailCm1(b))}</td>
      <td>${fmtNum(safeRatio(detailCm1(b), detailLstTeu(b)), 0)}</td>
      <td>${escapeHtml(b.lead_time_bkg_sche || '')}</td>
      <td>${routeHighFlag(b) ? '<span class="hi-tag">HI</span>' : ''}</td>
      <td class="${statusClass}">${escapeHtml(b.lst_status || '')}</td>
    </tr>`;
  });
  h += '</tbody></table>';
  return h;
}

function attachAllBkgPanelHandlers(bookings, scopeKey) {
  const panel = document.querySelector(`.all-bkg-panel[data-scope="${CSS.escape(scopeKey)}"]`);
  if (!panel) return;
  const body = panel.querySelector('.all-bkg-body');
  const chev = panel.querySelector('.chev');
  panel.querySelector('[data-action="toggle-all-bkg"]').addEventListener('click', (e) => {
    if (e.target && e.target.dataset && e.target.dataset.action === 'export-all-bkg') return;
    if (body.style.display === 'none') {
      if (!body.dataset.rendered) {
        body.innerHTML = buildFlatBkgTable(bookings);
        body.dataset.rendered = '1';
      }
      body.style.display = 'block';
      chev.textContent = '▴';
    } else {
      body.style.display = 'none';
      chev.textContent = '▾';
    }
  });
  panel.querySelector('[data-action="export-all-bkg"]').addEventListener('click', (e) => {
    e.stopPropagation();
    exportBkgListAsCsv(bookings, `bkg_${scopeKey}_${STATE.filters.quarter}_${new Date().toISOString().slice(0,10)}.csv`);
  });
}

function exportBkgListAsCsv(bookings, filename) {
  const headers = [
    'BKG_NO','BL_NO','RELATED_BKG_NO','PERFORMANCE_METRIC_KIND','SOURCE_SALESMAN','WOS_NORM_LST_TEU','origin','salesman','yyyymm','shipper_no','shipper_name','grade',
    'pol','pod','dly_plc','vsl','voy','lst_vsl','lst_voy','lst_route',
    'booking_date','booking_schedule','cancel_date','week_start','lead_time_bkg_sche',
    'fst_teu','lst_teu','norm_lst_teu','cm1','norm_cm1','cm1_per_teu','is_w3','is_hi','is_route_hi','is_lifted','is_cancel','lst_status',
    'WOS_NORM_CM1','VIEW_LST_TEU','VIEW_CM1','VIEW_CM1_PER_TEU'
  ];
  const lines = [headers.join(',')];
  bookings.forEach(b => {
    const row = [
      b.bkg_no, b.bl_no || '', b.related_booking_no || '', b.performance_metric_kind || '', b.source_salesman || '', wosNormalLstTeu(b), b.__origin, b.__salesman, b.__yyyymm, b.shipper_no, b.shipper_name, b.grade,
      b.pol, b.pod, b.dly_plc, b.vsl, b.voy, b.lst_vsl, b.lst_voy, b.lst_route,
      b.booking_date, b.booking_schedule, b.cancel_date, b.week_start_date, b.lead_time_bkg_sche,
      b.fst_teu, b.lst_teu, normalLstTeu(b), b.cm1, normalCm1(b), b.cm1_per_teu,
      b.is_w3, b.is_hi, routeHighFlag(b), b.is_lifted, b.is_cancel, b.lst_status,
      b.wos_norm_cm1 ?? '', detailLstTeu(b), detailCm1(b), safeRatio(detailCm1(b), detailLstTeu(b))
    ].map(v => csvEscape(v));
    lines.push(row.join(','));
  });
  const blob = new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function csvEscape(v) {
  if (v === null || v === undefined) return '';
  const s = String(v);
  if (/[",\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
  return s;
}

function renderBkgDetail(shipperKey, allBookings) {
  const cols = I18N[STATE.lang].columns;
  const bks = allBookings.filter(b => (b.shipper_no || b.shipper_name) === shipperKey);
  if (!bks.length) return `<div class="detail-box"><div class="empty">${tr('noMatches')}</div></div>`;
  bks.sort((a, b) => (b.week_start_date || '').localeCompare(a.week_start_date || ''));
  let h = `<div class="detail-box"><h4>${cols.bkgNo} (${bks.length})</h4>
    <table class="dt"><thead><tr>
      <th>${cols.bkgNo}</th><th>${cols.polPod}</th><th>${cols.vslVoy}</th><th>${cols.booking}</th><th>${cols.fstTeu}</th><th>${cols.lstTeu}</th><th>${cols.cm1}</th><th>${cols.cm1PerTeu}</th><th>${cols.wos}</th><th>${cols.grade}</th><th>${cols.hi}</th><th>${cols.status}</th>
    </tr></thead><tbody>`;
  bks.forEach(b => {
    const route = `${escapeHtml(b.pol || '')}→${escapeHtml(b.pod || '')}${b.dly_plc && b.dly_plc !== b.pod ? '/' + escapeHtml(b.dly_plc) : ''}`;
    const vsl = `${escapeHtml(b.vsl || b.lst_vsl || '')}/${escapeHtml(b.voy || b.lst_voy || '')}`;
    const statusClass = (b.is_cancel ? 'lst-status-캔슬' : (b.is_lifted ? 'lst-status-실선적' : ''));
    h += `<tr>
      <td><span class="bkg-no" title="${escapeHtml(shipmentLineageTitle(b))}">${escapeHtml(nativeShipmentId(b))}</span></td>
      <td class="txt">${route}</td>
      <td class="txt">${vsl}</td>
      <td>${escapeHtml(fmtBookingDate(b.booking_date))}</td>
      <td>${fmtNum(b.fst_teu)}</td>
      <td>${fmtNum(detailLstTeu(b))}</td>
      <td>${fmtNum(detailCm1(b))}</td>
      <td>${fmtNum(safeRatio(detailCm1(b), detailLstTeu(b)), 0)}</td>
      <td>${escapeHtml(b.lead_time_bkg_sche || '')}</td>
      <td>${gradeBadge(b.grade)}</td>
      <td>${routeHighFlag(b) ? '<span class="hi-tag">HI</span>' : ''}</td>
      <td class="${statusClass}">${escapeHtml(b.lst_status || '')}</td>
    </tr>`;
  });
  h += '</tbody></table></div>';
  return h;
}

// View 3: Pivot — user-selected row / column dimensions over BKG-level booking data
function renderPivotView() {
  const months = monthsForFilter();
  const scope = effectiveOrigins();
  const salesSel = STATE.filters.sales;
  const salesSet = salesSel.length ? new Set(salesSel) : null;
  const chunkEstimate = (STATE.manifest.chunks || []).filter(c => {
    if (!scope.has(c.origin)) return false;
    if (salesSet && !salesSet.has(c.salesman)) return false;
    return months.includes(c.yyyymm);
  }).length;
  const containerId = 'pivot-body';
  const dim = I18N[STATE.lang].dimNames;
  const met = I18N[STATE.lang].metricNames;
  const dimOptions = [
    ['origin', dim.origin], ['salesman', dim.salesman], ['shipper', dim.shipper],
    ['grade', dim.grade], ['pod_country', dim.pod_country], ['pod', dim.pod],
    ['yyyymm', dim.yyyymm], ['hi', dim.hi], ['wos', dim.wos],
  ];
  const colDimOptions = [['-', tr('pivotNone')], ...dimOptions];
  const metricOptions = [
    ['fst', met.fst], ['lst', met.lst], ['w3_fst', met.w3_fst], ['w3_lst', met.w3_lst],
    ['bkg_count', met.bkg_count], ['bkg_unique', met.bkg_unique], ['shipper_unique', met.shipper_unique],
    ['cm1', met.cm1], ['cm1_per_teu', met.cm1_per_teu],
    ['lst_rate_w3', met.lst_rate_w3], ['hi_share_w3', met.hi_share_w3], ['cancel_rate', met.cancel_rate],
  ];
  const renderOpts = (arr) => arr.map(([v, l]) => `<option value="${escapeHtml(v)}">${escapeHtml(l)}</option>`).join('');

  let h = `<div class="pivot-config">
    <span>${tr('pivotRowLabel')}:</span>
    <select id="pivotRow">${renderOpts(dimOptions)}</select>
    <span style="margin-left:4px">${tr('pivotRow2Label')}:</span>
    <select id="pivotRow2"><option value="-">${escapeHtml(tr('pivotNone'))}</option>${renderOpts(dimOptions)}</select>
    <span style="margin-left:8px">${tr('pivotColLabel')}:</span>
    <select id="pivotCol">${renderOpts(colDimOptions)}</select>
    <span style="margin-left:8px">${tr('pivotMetric')}:</span>
    <select id="pivotMetric">${renderOpts(metricOptions)}</select>
    <span style="margin-left:8px">${tr('pivotNorm')}:</span>
    <select id="pivotNorm">
      <option value="value">${escapeHtml(tr('pivotNormVal'))}</option>
      <option value="row">${escapeHtml(tr('pivotNormRow'))}</option>
      <option value="col">${escapeHtml(tr('pivotNormCol'))}</option>
      <option value="grand">${escapeHtml(tr('pivotNormGrand'))}</option>
    </select>
    <span style="margin-left:8px">${tr('pivotTopN')}:</span>
    <select id="pivotTopN">
      <option value="0">${escapeHtml(tr('pivotTopNAll'))}</option>
      <option value="10">10</option>
      <option value="20">20</option>
      <option value="50">50</option>
      <option value="100">100</option>
    </select>
    <label style="margin-left:8px;cursor:pointer;display:inline-flex;align-items:center;gap:4px">
      <input type="checkbox" id="pivotHeatmap"> ${escapeHtml(tr('pivotHeatmap'))}
    </label>
    <span style="margin-left:auto;color:#80868b">${tr('pivotScope')}: ${chunkEstimate} chunks</span>
  </div>`;
  if (chunkEstimate > 200) {
    h += `<div class="error-banner">${I18N[STATE.lang].pivotHeavy(chunkEstimate)}</div>`;
  }
  h += `<div id="${containerId}"><div class="loading">${tr('loadingDetail')}</div></div>`;
  queueMicrotask(() => {
    document.getElementById('pivotRow').value = STATE.pivot.row;
    document.getElementById('pivotRow2').value = STATE.pivot.row2;
    document.getElementById('pivotCol').value = STATE.pivot.col;
    document.getElementById('pivotMetric').value = STATE.pivot.metric;
    document.getElementById('pivotNorm').value = STATE.pivot.normalize;
    document.getElementById('pivotTopN').value = String(STATE.pivot.topN);
    document.getElementById('pivotHeatmap').checked = !!STATE.pivot.heatmap;
    const wireChange = (id, key, isCheckbox, parser) => {
      document.getElementById(id).addEventListener('change', e => {
        const raw = isCheckbox ? e.target.checked : e.target.value;
        STATE.pivot[key] = parser ? parser(raw) : raw;
        STATE.pivot.sort = { col: null, dir: 'desc' };  // reset sort on config change
        rebuildPivot(containerId);
      });
    };
    wireChange('pivotRow', 'row');
    wireChange('pivotRow2', 'row2');
    wireChange('pivotCol', 'col');
    wireChange('pivotMetric', 'metric');
    wireChange('pivotNorm', 'normalize');
    wireChange('pivotTopN', 'topN', false, v => Number(v) || 0);
    wireChange('pivotHeatmap', 'heatmap', true);
    rebuildPivot(containerId);
  });
  return h;
}

async function rebuildPivot(containerId) {
  const months = monthsForFilter();
  const scope = effectiveOrigins();
  const salesSel = STATE.filters.sales;
  const salesSet = salesSel.length ? new Set(salesSel) : null;
  const chunkList = (STATE.manifest.chunks || []).filter(c => {
    if (!scope.has(c.origin)) return false;
    if (salesSet && !salesSet.has(c.salesman)) return false;
    return months.includes(c.yyyymm);
  });
  const el = document.getElementById(containerId);
  if (!chunkList.length) { el.innerHTML = `<div class="empty">선택된 범위의 chunk가 없습니다.</div>`; return; }
  el.innerHTML = `<div class="loading">Pivot ${chunkList.length}개 chunk 집계 중...</div>`;
  const loaded = await loadChunkBatch(chunkList);
  const valid = loaded.filter(Boolean);
  // gather bookings with origin/salesman context attached
  const bookings = [];
  valid.forEach((chunk, i) => {
    (chunk.bookings || []).forEach(b => bookings.push({ ...b, __origin: chunk.origin, __salesman: chunk.salesman, __yyyymm: chunk.yyyymm }));
  });
  const filtered = applyBookingFilters(bookings);
  el.innerHTML = renderPivotTable(filtered);
}

function pivotKeyOf(b, dim) {
  switch (dim) {
    case 'origin': return displayOrigin(b.__origin);
    case 'salesman': return b.__salesman;
    case 'yyyymm': return b.__yyyymm;
    case 'shipper': return b.shipper_name || b.shipper_no || '-';
    case 'grade': return (b.grade || '-').charAt(0).toUpperCase() || '-';
    case 'pod_country': return b.pod_country || '-';
    case 'pod': return b.pod || '-';
    case 'hi': return routeHighFlag(b) ? '고수익' : '일반';
    case 'wos': return b.lead_time_bkg_sche || '(미분류)';
    default: return '-';
  }
}

function pivotAggregate(rows, metric) {
  const init = { fst: 0, lst: 0, w3_fst: 0, w3_lst: 0, w3_hi_fst: 0, cancel: 0, bkg_count: 0, bkg_no_set: new Set(), shipper_set: new Set(), cm1: 0 };
  rows.forEach(b => {
    init.fst += b.fst_teu || 0;
    init.lst += detailLstTeu(b);
    if (b.is_w3) {
      init.w3_fst += b.fst_teu || 0;
      init.w3_lst += wosNormalLstTeu(b);
      if (routeHighFlag(b)) init.w3_hi_fst += b.fst_teu || 0;
    }
    if (b.is_cancel) init.cancel += b.fst_teu || 0;
    if (isBookingMetricRow(b)) init.bkg_count++;
    if (isBookingMetricRow(b) && b.bkg_no) init.bkg_no_set.add(b.bkg_no);
    if (b.shipper_no || b.shipper_name) init.shipper_set.add(b.shipper_no || b.shipper_name);
    init.cm1 = sumMetric(init.cm1, detailCm1(b));
  });
  switch (metric) {
    case 'fst': return init.fst;
    case 'lst': return init.lst;
    case 'w3_fst': return init.w3_fst;
    case 'w3_lst': return init.w3_lst;
    case 'bkg_count': return init.bkg_count;
    case 'bkg_unique': return init.bkg_no_set.size;
    case 'shipper_unique': return init.shipper_set.size;
    case 'cm1': return init.cm1;
    case 'cm1_per_teu': return safeRatio(init.cm1, init.lst);
    case 'lst_rate_w3': return init.w3_fst ? init.w3_lst / init.w3_fst : 0;
    case 'hi_share_w3': return init.w3_fst ? init.w3_hi_fst / init.w3_fst : 0;
    case 'cancel_rate': return init.fst ? init.cancel / init.fst : 0;
    default: return 0;
  }
}

// Metrics returned as fractions (0..1) get displayed as % values.
const RATIO_METRICS = new Set(['lst_rate_w3', 'hi_share_w3', 'cancel_rate']);

function pivotFormat(value, metric) {
  if (RATIO_METRICS.has(metric)) return fmtPct(value, 0);
  return fmtNum(value, 0);
}

function renderPivotTable(bookings) {
  const { row, row2, col, metric, normalize, heatmap, topN, sort } = STATE.pivot;
  if (!bookings.length) return `<div class="empty">${tr('noMatches')}</div>`;

  const useRow2 = row2 && row2 !== '-' && row2 !== row;
  const colDim = col;
  const colKeyOf = (b) => colDim === '-' ? '__total__' : pivotKeyOf(b, colDim);

  const groups = new Map();
  const colKeysSet = new Set();
  bookings.forEach(b => {
    const rk = pivotKeyOf(b, row);
    const ck = colKeyOf(b);
    colKeysSet.add(ck);
    if (!groups.has(rk)) groups.set(rk, { rk, sub: new Map(), flat: new Map(), allBks: [] });
    const g = groups.get(rk);
    g.allBks.push(b);
    if (!g.flat.has(ck)) g.flat.set(ck, []);
    g.flat.get(ck).push(b);
    if (useRow2) {
      const r2 = pivotKeyOf(b, row2);
      if (!g.sub.has(r2)) g.sub.set(r2, new Map());
      const inner = g.sub.get(r2);
      if (!inner.has(ck)) inner.set(ck, []);
      inner.get(ck).push(b);
    }
  });
  const colOrder = colDim === '-' ? ['__total__'] : [...colKeysSet].sort();

  const rowEntries = [...groups.entries()];
  const rowAggBy = (entry, ck) => {
    if (ck === '__row_total__' || !ck) return pivotAggregate(entry[1].allBks, metric);
    return pivotAggregate(entry[1].flat.get(ck) || [], metric);
  };
  if (sort && sort.col != null) {
    const dir = sort.dir === 'asc' ? 1 : -1;
    rowEntries.sort((a, b) => dir * (rowAggBy(a, sort.col) - rowAggBy(b, sort.col)));
  } else {
    rowEntries.sort((a, b) => rowAggBy(b, '__row_total__') - rowAggBy(a, '__row_total__'));
  }
  const limited = topN && topN > 0 ? rowEntries.slice(0, topN) : rowEntries;

  STATE.pivotCube = new Map(rowEntries.map(([rk, g]) => [rk, g.flat]));
  STATE.pivotSubCube = useRow2 ? new Map(rowEntries.map(([rk, g]) => [rk, g.sub])) : null;
  STATE.pivotColOrder = colOrder;

  const colTotalsBks = {};
  colOrder.forEach(ck => { colTotalsBks[ck] = []; });
  rowEntries.forEach(([, g]) => {
    colOrder.forEach(ck => { colTotalsBks[ck] = colTotalsBks[ck].concat(g.flat.get(ck) || []); });
  });
  const grandBks = [].concat(...Object.values(colTotalsBks));
  const grandValue = pivotAggregate(grandBks, metric);

  let heatMax = 0;
  if (heatmap && !RATIO_METRICS.has(metric)) {
    limited.forEach(([, g]) => {
      colOrder.forEach(ck => {
        const v = pivotAggregate(g.flat.get(ck) || [], metric);
        if (v > heatMax) heatMax = v;
      });
    });
  }
  const heatStyle = (val) => {
    if (finiteMetric(val) === null || !heatmap || heatMax <= 0 || RATIO_METRICS.has(metric)) return '';
    const intensity = Math.max(0, Math.min(1, val / heatMax));
    if (intensity < 0.02) return '';
    const alpha = 0.08 + intensity * 0.55;
    return `background:rgba(26,115,232,${alpha.toFixed(3)});`;
  };
  const formatCell = (val, rowBks, colBks) => {
    if (val === null || val === undefined || !Number.isFinite(val)) return '—';
    if (normalize === 'value' || RATIO_METRICS.has(metric)) return pivotFormat(val, metric);
    let denom = 0;
    if (normalize === 'row') denom = pivotAggregate(rowBks || [], metric);
    else if (normalize === 'col') denom = pivotAggregate(colBks || [], metric);
    else if (normalize === 'grand') denom = grandValue;
    if (finiteMetric(denom) === null || denom === 0) return '-';
    return ((val / denom) * 100).toFixed(0) + '%';
  };

  const totalLabel = I18N[STATE.lang].columns.totalLabel;
  const sortArrow = (ck) => {
    if (!sort || sort.col !== ck) return '';
    return sort.dir === 'asc' ? ' ▲' : ' ▼';
  };
  const normNote = normalize !== 'value' && !RATIO_METRICS.has(metric)
    ? ` · ${tr('pivotNorm')} ${tr('pivotNorm' + normalize[0].toUpperCase() + normalize.slice(1))}` : '';

  let h = cm1QualityNotice(bookings) + `<div style="font-size:11px;color:#80868b;margin-bottom:6px">${tr('cluePivot')} · ${tr('pivotMetric')}: <b>${escapeHtml(I18N[STATE.lang].metricNames[metric] || metric)}</b>${normNote}${heatmap ? ' · 🔥' : ''}${sort && sort.col ? ` · ${sort.dir === 'asc' ? tr('pivotSortAsc') : tr('pivotSortDesc')}` : ''}</div>`;
  h += `<table class="dt"><thead><tr>`;
  h += `<th>${escapeHtml(rowLabel(row))}${useRow2 ? ' › ' + escapeHtml(rowLabel(row2)) : ''}</th>`;
  colOrder.forEach(ck => {
    h += `<th style="cursor:pointer" data-action="pivot-sort" data-ck="${escapeHtml(ck)}">${ck === '__total__' ? totalLabel : escapeHtml(ck)}${sortArrow(ck)}</th>`;
  });
  if (colDim !== '-') h += `<th style="cursor:pointer" data-action="pivot-sort" data-ck="__row_total__">${totalLabel}${sortArrow('__row_total__')}</th>`;
  h += '</tr></thead><tbody>';

  limited.forEach(([rk, g]) => {
    h += `<tr><td class="txt">${escapeHtml(rk)}</td>`;
    const rowAllBks = g.allBks;
    colOrder.forEach(ck => {
      const bks = g.flat.get(ck) || [];
      const val = pivotAggregate(bks, metric);
      const clickable = bks.length ? ` class="pivot-cell row-clickable"` : '';
      const dataAttrs = bks.length ? ` data-rk="${escapeHtml(rk)}" data-ck="${escapeHtml(ck)}"` : '';
      const style = heatStyle(val);
      h += `<td${clickable}${dataAttrs}${style ? ` style="${style}"` : ''}>${formatCell(val, rowAllBks, colTotalsBks[ck])}</td>`;
    });
    if (colDim !== '-') {
      const val = pivotAggregate(rowAllBks, metric);
      h += `<td class="pct pivot-cell row-clickable" data-rk="${escapeHtml(rk)}" data-ck="__row_total__"${heatStyle(val) ? ` style="${heatStyle(val)}"` : ''}>${formatCell(val, rowAllBks, grandBks)}</td>`;
    }
    h += '</tr>';
    if (useRow2 && g.sub.size) {
      const subEntries = [...g.sub.entries()].sort((a, b) =>
        pivotAggregate([].concat(...b[1].values()), metric) - pivotAggregate([].concat(...a[1].values()), metric)
      );
      subEntries.forEach(([r2k, inner]) => {
        const subAllBks = [].concat(...inner.values());
        h += `<tr><td class="txt" style="padding-left:24px;font-weight:400;color:#5f6368">↳ ${escapeHtml(r2k)}</td>`;
        colOrder.forEach(ck => {
          const bks = inner.get(ck) || [];
          const val = pivotAggregate(bks, metric);
          const clickable = bks.length ? ` class="pivot-cell row-clickable"` : '';
          const dataAttrs = bks.length ? ` data-rk="${escapeHtml(rk)}" data-ck="${escapeHtml(ck)}" data-r2="${escapeHtml(r2k)}"` : '';
          const style = heatStyle(val);
          h += `<td${clickable}${dataAttrs} style="${style}color:#5f6368;font-size:11px">${formatCell(val, subAllBks, colTotalsBks[ck])}</td>`;
        });
        if (colDim !== '-') {
          const val = pivotAggregate(subAllBks, metric);
          h += `<td class="pct pivot-cell row-clickable" data-rk="${escapeHtml(rk)}" data-ck="__row_total__" data-r2="${escapeHtml(r2k)}" style="${heatStyle(val)}color:#5f6368;font-size:11px">${formatCell(val, subAllBks, grandBks)}</td>`;
        }
        h += '</tr>';
      });
    }
  });

  h += `<tr class="row-total"><td class="txt">${totalLabel}</td>`;
  colOrder.forEach(ck => {
    const list = colTotalsBks[ck] || [];
    const val = pivotAggregate(list, metric);
    h += `<td class="pivot-cell row-clickable" data-rk="__col_total__" data-ck="${escapeHtml(ck)}">${formatCell(val, grandBks, list)}</td>`;
  });
  if (colDim !== '-') {
    h += `<td class="pivot-cell row-clickable" data-rk="__grand__" data-ck="__grand__">${formatCell(grandValue, grandBks, grandBks)}</td>`;
  }
  h += '</tr></tbody></table>';

  if (topN && rowEntries.length > topN) {
    h += `<p style="margin-top:6px;font-size:11px;color:#80868b">Top ${topN} / ${rowEntries.length} rows.</p>`;
  }
  h += `<div id="pivotBkgPanel" style="margin-top:14px"></div>`;
  queueMicrotask(() => attachPivotCellHandlers(bookings, colTotalsBks));
  return h;
}

function attachPivotCellHandlers(bookings, colTotals) {
  document.querySelectorAll('.pivot-cell').forEach(cell => {
    cell.style.cursor = 'pointer';
    cell.addEventListener('click', () => {
      const rk = cell.dataset.rk;
      const ck = cell.dataset.ck;
      const r2 = cell.dataset.r2;
      let subset = [];
      if (rk === '__grand__' && ck === '__grand__') {
        subset = bookings;
      } else if (rk === '__col_total__') {
        subset = colTotals[ck] || [];
      } else if (r2 && STATE.pivotSubCube) {
        const inner = STATE.pivotSubCube.get(rk)?.get(r2);
        if (inner) {
          if (ck === '__row_total__') for (const list of inner.values()) subset = subset.concat(list);
          else subset = inner.get(ck) || [];
        }
      } else if (ck === '__row_total__') {
        const innerMap = STATE.pivotCube.get(rk);
        if (innerMap) for (const list of innerMap.values()) subset = subset.concat(list);
      } else {
        subset = (STATE.pivotCube.get(rk)?.get(ck)) || [];
      }
      const panel = document.getElementById('pivotBkgPanel');
      const totalLbl = I18N[STATE.lang].columns.totalLabel;
      const label = `${tr('pivotRowLabel')} ${rk === '__col_total__' ? totalLbl : rk}${r2 ? ' › ' + r2 : ''} · ${tr('pivotColLabel')} ${ck === '__row_total__' || ck === '__total__' ? totalLbl : ck}`;
      panel.innerHTML = renderPivotCellDetail(subset, label);
      panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
      const exp = panel.querySelector('[data-action="export-pivot-cell"]');
      if (exp) exp.addEventListener('click', () => exportBkgListAsCsv(subset, `pivot_${safeToken(rk)}_${safeToken(r2 || ck)}_${new Date().toISOString().slice(0,10)}.csv`));
      const close = panel.querySelector('[data-action="close-pivot-cell"]');
      if (close) close.addEventListener('click', () => { panel.innerHTML = ''; });
    });
  });

  // Column header sort
  document.querySelectorAll('th[data-action="pivot-sort"]').forEach(th => {
    th.addEventListener('click', () => {
      const ck = th.dataset.ck;
      const s = STATE.pivot.sort || { col: null, dir: 'desc' };
      if (s.col === ck) {
        if (s.dir === 'desc') STATE.pivot.sort = { col: ck, dir: 'asc' };
        else STATE.pivot.sort = { col: null, dir: 'desc' };  // back to default
      } else {
        STATE.pivot.sort = { col: ck, dir: 'desc' };
      }
      rebuildPivot('pivot-body');
    });
  });
}

function renderPivotCellDetail(subset, label) {
  return `<div style="border:1px solid #dadce0;border-radius:8px;background:#fff;padding:0;overflow:hidden">
    <div style="padding:10px 14px;background:#f8fafd;display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #dadce0">
      <div><b>${tr('pivotCellDetail')}</b> <span style="color:#5f6368;font-size:12px;margin-left:8px">${escapeHtml(label)} · ${fmtNum(subset.length)}</span></div>
      <div style="display:flex;gap:6px">
        <button class="reset" data-action="export-pivot-cell" type="button">${tr('btnCsv')}</button>
        <button class="reset" data-action="close-pivot-cell" type="button">${tr('btnClose')}</button>
      </div>
    </div>
    <div style="padding:10px 14px">${buildFlatBkgTable(subset)}</div>
  </div>`;
}

function rowLabel(dim) {
  return I18N[STATE.lang].dimNames[dim] || dim;
}

function attachRowHandlers() {
  document.querySelectorAll('[data-action="drill"]').forEach(row => {
    row.addEventListener('click', () => {
      const origin = row.dataset.origin;
      const sales = row.dataset.sales;
      const country = COUNTRY_OF_PORT.get(origin);
      STATE.summaryReturnFilters = cloneFilters();
      STATE.filters.countries = country ? [country] : [];
      STATE.filters.origins = [origin];
      if (STATE.multiSelect.msCountry) STATE.multiSelect.msCountry.setSelected(STATE.filters.countries);
      refreshPortOptions();
      if (STATE.multiSelect.msPort) STATE.multiSelect.msPort.setSelected(STATE.filters.origins);
      // refreshSalesOptions resets STATE.filters.sales from the multi-select state, so re-apply afterwards.
      refreshSalesOptions();
      STATE.filters.sales = [sales];
      if (STATE.multiSelect.msSales) STATE.multiSelect.msSales.setSelected(STATE.filters.sales);
      STATE.view = 'drill';
      $$('.view-tabs .vtab').forEach(el => el.classList.toggle('active', el.dataset.view === 'drill'));
      render();
      scheduleFilterOptionRefresh();
    });
  });
}

document.addEventListener('DOMContentLoaded', init);
