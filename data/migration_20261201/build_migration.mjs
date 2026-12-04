import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { execFileSync } from 'child_process';

const WORKSPACE = 'e:\\QKSHOP\\QuanLyKho';
const DATA_DIR = path.join(WORKSPACE, 'data');
const OUT_DIR = path.join(DATA_DIR, 'migration_20261201');
const XLSX_PATH = path.join(DATA_DIR, 'QKShop_DuLieu_KeThua_20261201.xlsx');
const DOCX_PATH = path.join(DATA_DIR, 'QKShop_SoTay_Agent_XuLyDuLieu_20261201.docx');
const SNAPSHOT_ID = 'QKSHOP-20261201';
const SNAPSHOT_ASOF = '2026-12-01';
const SNAPSHOT_CAPTURED_AT = '2026-12-01 09:28:00';
const ACTOR = 'MIGRATION_AGENT_20261201';

// ==================== HELPERS ====================
function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex').toUpperCase();
}

function sha256Text(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex').toUpperCase();
}

function decodeXml(s) {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&amp;/g, '&');
}

function colIdx(ref) {
  const letters = ref.match(/^[A-Z]+/)[0];
  let n = 0;
  for (const ch of letters) n = n * 26 + ch.charCodeAt(0) - 64;
  return n - 1;
}

function parseXlsx(xlsxPath) {
  const tmpDir = path.join(OUT_DIR, '_tmp_xlsx');
  fs.rmSync(tmpDir, { recursive: true, force: true });
  execFileSync('powershell', [
    '-NoProfile',
    '-Command',
    `Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::ExtractToDirectory('${xlsxPath.replace(/'/g, "''")}', '${tmpDir.replace(/'/g, "''")}')`
  ]);

  const xlDir = path.join(tmpDir, 'xl');
  const readXml = (p) => fs.readFileSync(p, 'utf8').replace(/<(\/?)x:/g, '<$1');

  const ssXml = readXml(path.join(xlDir, 'sharedStrings.xml'));
  const shared = [...ssXml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) =>
    [...m[1].matchAll(/<t(?: [^>]*)?>([\s\S]*?)<\/t>/g)].map((x) => decodeXml(x[1])).join('')
  );

  const wb = readXml(path.join(xlDir, 'workbook.xml'));
  const rels = readXml(path.join(xlDir, '_rels', 'workbook.xml.rels'));
  const relMap = {};
  for (const m of rels.matchAll(/<Relationship ([^>]+?)\/>/g)) {
    const id = (m[1].match(/Id="([^"]+)"/) || [])[1];
    const target = (m[1].match(/Target="([^"]+)"/) || [])[1];
    if (id && target) relMap[id] = target;
  }

  const sheets = {};
  for (const m of wb.matchAll(/<sheet [^>]*name="([^"]+)"[^>]*r:id="([^"]+)"/g)) {
    const name = decodeXml(m[1]);
    const target = relMap[m[2]].replace(/^\/?xl\//, '');
    const xml = readXml(path.join(xlDir, target));
    const rows = [];
    for (const r of xml.matchAll(/<row [^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const cells = [];
      if (r[1]) {
        for (const c of r[1].matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
          const attrs = c[1];
          const inner = c[2] || '';
          const ref = attrs.match(/r="([A-Z]+\d+)"/)[1];
          const t = (attrs.match(/t="([^"]+)"/) || [])[1];
          let v = '';
          if (t === 's') {
            v = shared[Number(inner.match(/<v>([\s\S]*?)<\/v>/)[1])] ?? '';
          } else if (t === 'inlineStr') {
            v = [...inner.matchAll(/<t(?: [^>]*)?>([\s\S]*?)<\/t>/g)].map((x) => decodeXml(x[1])).join('');
          } else {
            const mv = inner.match(/<v>([\s\S]*?)<\/v>/);
            v = mv ? decodeXml(mv[1]) : '';
          }
          cells[colIdx(ref)] = v;
        }
      }
      rows.push(Array.from(cells, (x) => (x ?? '').trim()));
    }
    const headers = rows[0] || [];
    const objs = rows.slice(1).filter((r) => r.some((c) => c !== '')).map((r) => {
      const o = {};
      headers.forEach((h, idx) => {
        o[h] = r[idx] ?? '';
      });
      return o;
    });
    sheets[name] = objs;
  }

  fs.rmSync(tmpDir, { recursive: true, force: true });
  return sheets;
}

function excelSerialToDate(val) {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  if (Number.isNaN(n)) throw new Error(`Invalid Excel date serial: ${val}`);
  const ms = Math.round((n - 25569) * 86400000);
  const d = new Date(ms);
  return d.toISOString().slice(0, 10);
}

function excelSerialToDateTime(val) {
  const d = excelSerialToDate(val);
  return d ? `${d} 00:00:00` : null;
}

function trunc(s, max) {
  if (s === null || s === undefined) return null;
  const str = String(s);
  return str.length > max ? str.slice(0, max) : str;
}

function sqlVal(v) {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NULL';
  if (typeof v === 'boolean') return v ? '1' : '0';
  const escaped = String(v)
    .replace(/\\/g, '\\\\')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
    .replace(/'/g, "\\'");
  return `'${escaped}'`;
}

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

// ==================== LOAD & VALIDATE INPUTS ====================
const xlsxHash = sha256File(XLSX_PATH);
const docxHash = sha256File(DOCX_PATH);
const sheets = parseXlsx(XLSX_PATH);

const overviewRows = sheets['TỔNG QUAN'];
const confirmedRows = sheets['ĐÃ XÁC NHẬN'];
const stockRows = sheets['TỒN HIỆN TẠI'];
const whereRows = sheets['MÁY ĐANG Ở ĐÂU'];
const groupRows = sheets['NHÓM TỒN'];
const cycleRows = sheets['LỊCH SỬ TỪNG MÁY'];
const saleRows = sheets['LỊCH SỬ BÁN'];
const variantRows = sheets['CHUẨN HÓA BIẾN THỂ'];
const cleanRows = sheets['LÀM SẠCH CÓ BẰNG CHỨNG'];
const todoRows = sheets['CẦN LÀM RÕ'];
const saleOnlyRows = sheets['SALE CHƯA CÓ HỒ SƠ KHO'];
const ruleRows = sheets['NGUỒN & QUY TẮC'];

// Invariant checks from Handbook §08
assert(stockRows.length === 97, `TỒN HIỆN TẠI expected 97, got ${stockRows.length}`);
assert(new Set(stockRows.map((r) => r['Serial'].trim().toUpperCase())).size === 97, 'TỒN HIỆN TẠI serials not unique');
assert(stockRows.filter((r) => r['Trạng thái'] === 'READY').length === 92, 'READY expected 92');
assert(stockRows.filter((r) => r['Trạng thái'] === 'NEEDS_INSPECTION').length === 5, 'NEEDS_INSPECTION expected 5');
assert(!stockRows.some((r) => r['Serial'] === '6CQYXD3'), '6CQYXD3 must not be in stock');
assert(stockRows.some((r) => r['Serial'] === '5CG1401QY7' && r['Trạng thái'] === 'NEEDS_INSPECTION'), '5CG1401QY7 must be NEEDS_INSPECTION');
assert(!stockRows.some((r) => r['Serial'] === '5CG3234880'), '5CG3234880 must not be in stock');

assert(whereRows.length === 563, `MÁY ĐANG Ở ĐÂU expected 563, got ${whereRows.length}`);
assert(new Set(whereRows.map((r) => r['Serial'].trim().toUpperCase())).size === 563, 'MÁY ĐANG Ở ĐÂU serials not unique');
assert(cycleRows.length === 604, `LỊCH SỬ TỪNG MÁY expected 604, got ${cycleRows.length}`);
const activeCycleRows = cycleRows.filter((r) => r['Tab nguồn'] === 'ACTIVE_INVENTORY');
const closedCycleRows = cycleRows.filter((r) => r['Tab nguồn'] === 'CLOSED_CYCLES');
assert(activeCycleRows.length === 97, `ACTIVE_INVENTORY expected 97, got ${activeCycleRows.length}`);
assert(closedCycleRows.length === 507, `CLOSED_CYCLES expected 507, got ${closedCycleRows.length}`);
assert(saleRows.length === 891, `LỊCH SỬ BÁN expected 891, got ${saleRows.length}`);
const dsSaleRows = saleRows.filter((r) => r['Tab nguồn'] === 'DATABASE_BÁN HÀNG');
const webSaleRows = saleRows.filter((r) => r['Tab nguồn'] === 'GIAO DỊCH BÁN');
assert(dsSaleRows.length === 793, `DATABASE_BÁN HÀNG expected 793, got ${dsSaleRows.length}`);
assert(webSaleRows.length === 98, `GIAO DỊCH BÁN expected 98, got ${webSaleRows.length}`);
assert(variantRows.length === 293, `CHUẨN HÓA BIẾN THỂ expected 293, got ${variantRows.length}`);
assert(cleanRows.length === 425, `LÀM SẠCH CÓ BẰNG CHỨNG expected 425, got ${cleanRows.length}`);
assert(todoRows.length === 40, `CẦN LÀM RÕ expected 40, got ${todoRows.length}`);
assert(saleOnlyRows.length === 8, `SALE CHƯA CÓ HỒ SƠ KHO expected 8, got ${saleOnlyRows.length}`);

const decisionLog = [];
const pendingIssues = [];
const idMapping = {
  snapshotId: SNAPSHOT_ID,
  asofDate: SNAPSHOT_ASOF,
  brands: [],
  modelLines: [],
  platforms: [],
  variants: [],
  configs: [],
  serialAliases: [
    { sourceSerial: 'C0MJGY3', targetSerial: 'JXV79Y3', cycleId: 'C0MJGY3::1', basis: 'Nhật ký chỉnh sửa serial nguồn (Tab 06/07)' },
    { sourceSerial: 'PF41Q2R8', targetSerial: 'PC2HH808', cycleId: 'PF41Q2R8::1', basis: 'Nhật ký chỉnh sửa serial nguồn (Tab 06/07)' }
  ],
  businessOrderLinks: [
    {
      businessOrderId: 'TXN-20261106-0153',
      type: 'SALE_WITH_WEB_REF',
      representativeTransactionId: 'TXN-20261106-0153',
      warehouseRefTransactionId: 'TXN-WEB-20261106-091500-BB3567',
      serial: '6CQYXD3',
      cycleId: '6CQYXD3::1',
      confirmedBy: 'Chủ shop (01/12/2026)'
    },
    {
      businessOrderId: 'TXN-20261110-0164',
      type: 'EXCHANGE',
      representativeTransactionId: 'TXN-20261110-0164',
      oldSerial: '5CG1401QY7',
      oldSoldCycleId: '5CG1401QY7::1',
      oldReturnCycleId: '5CG1401QY7::2',
      sourceIntakeType: 'CUSTOMER_BUYBACK',
      inheritanceIntakeType: 'CUSTOMER_EXCHANGE_RETURN',
      replacementSerial: '5CG3234880',
      replacementCycleId: '5CG3234880::1',
      replacementWarehouseTxnId: 'TXN-WEB-20261110-164300-99B2F5',
      exchangeDate: null,
      confirmedBy: 'Chủ shop (01/12/2026)'
    }
  ],
  webToDataSaleLinks: []
};

function addDecision(scope, entityId, field, oldValue, newValue, basis, confirmedBy = ACTOR) {
  decisionLog.push({
    scope,
    entityId,
    field,
    oldValue: oldValue ?? '',
    newValue: newValue ?? '',
    basis,
    confirmedBy,
    recordedAt: SNAPSHOT_CAPTURED_AT
  });
}

// ==================== 1. CATALOG HIERARCHY ====================
function normalizeBrandAndTitle(rawName) {
  let s = rawName.trim().replace(/\s+/g, ' ');
  // Remove leading "Laptop " if present
  if (/^Laptop\s+/i.test(s)) {
    s = s.replace(/^Laptop\s+/i, '').trim();
  }
  const firstWord = s.split(/\s+/)[0].toLowerCase();
  let brandName;
  if (firstWord === 'dell') brandName = 'Dell';
  else if (firstWord === 'hp') brandName = 'HP';
  else if (firstWord === 'lenovo') brandName = 'Lenovo';
  else if (firstWord === 'asus' || firstWord === 'aus') brandName = 'ASUS';
  else if (firstWord === 'acer') brandName = 'Acer';
  else if (firstWord === 'apple' || firstWord === 'macbook') brandName = 'Apple';
  else if (firstWord === 'microsoft') brandName = 'Microsoft';
  else if (firstWord === 'msi') brandName = 'MSI';
  else if (firstWord === 'gigabyte') brandName = 'Gigabyte';
  else if (firstWord === 'colorful') brandName = 'Colorful';
  else brandName = 'Khác';

  // Clean duplicated brand/series tokens in display name
  let clean = s;
  clean = clean.replace(/^AUS\s+(?:Asus\s+)?/i, 'ASUS ');
  clean = clean.replace(/^ASUS\s+ASUS\s+/i, 'ASUS ');
  clean = clean.replace(/^HP\s+HP\s+/i, 'HP ');
  clean = clean.replace(/^Acer\s+Acer\s+/i, 'Acer ');
  clean = clean.replace(/^Microsoft\s+Microsoft\s+/i, 'Microsoft ');
  clean = clean.replace(/^Colorful\s+Colorful\s+/i, 'Colorful ');
  clean = clean.replace(/^DELL\s+/i, 'Dell ');
  clean = clean.replace(/^ACER\s+/i, 'Acer ');
  clean = clean.replace(/^MacBook\s+MacBook\s+/i, 'Apple MacBook ');
  if (/^MacBook\b/i.test(clean)) clean = 'Apple ' + clean;
  clean = clean.replace(/\bAir\s+Air\b/gi, 'Air');
  clean = clean.replace(/\bIdeapad\s+Ideadpad\b/gi, 'IdeaPad');
  clean = clean.replace(/\bIdeapad\b/gi, 'IdeaPad');
  clean = clean.replace(/\bVivobok\b/gi, 'Vivobook');
  clean = clean.replace(/\bVivoBook\b/g, 'Vivobook');
  clean = clean.replace(/\bMacbook\b/g, 'MacBook');
  clean = clean.replace(/\bElitebook\b/g, 'EliteBook');
  clean = clean.replace(/\bThinkbook\b/g, 'ThinkBook');
  clean = clean.replace(/\bZbook\b/g, 'ZBook');
  clean = clean.replace(/\s+/g, ' ').trim();

  return { brandName, cleanDisplay: clean };
}

function extractModelLineAndSegment(brandName, cleanDisplay) {
  const lower = cleanDisplay.toLowerCase();
  let line = '';
  let segment = 'OFFICE';

  if (brandName === 'Apple') {
    segment = 'MACBOOK';
    if (lower.includes('macbook air')) line = 'MacBook Air';
    else if (lower.includes('macbook pro')) line = 'MacBook Pro';
    else if (lower.includes('neo')) line = 'MacBook Neo';
    else line = 'MacBook';
  } else if (brandName === 'Dell') {
    if (lower.includes('latitude')) { line = 'Latitude'; segment = 'OFFICE'; }
    else if (lower.includes('inspiron')) { line = 'Inspiron'; segment = 'OFFICE'; }
    else if (lower.includes('vostro')) { line = 'Vostro'; segment = 'OFFICE'; }
    else if (lower.includes('xps')) { line = 'XPS'; segment = 'OFFICE'; }
    else if (lower.includes('precision')) { line = 'Precision'; segment = 'WORKSTATION'; }
    else if (lower.includes('g15')) { line = 'G15 Gaming'; segment = 'GAMING'; }
    else if (/\bdc\b|dc14250|dc15250/i.test(lower)) { line = 'Dell DC'; segment = 'OFFICE'; }
    else { line = 'Dell Khác'; segment = 'OFFICE'; }
  } else if (brandName === 'HP') {
    if (lower.includes('elitebook') || lower.includes('elite chromebook')) { line = 'EliteBook'; segment = 'OFFICE'; }
    else if (lower.includes('probook')) { line = 'ProBook'; segment = 'OFFICE'; }
    else if (lower.includes('zbook')) { line = 'ZBook'; segment = 'WORKSTATION'; }
    else if (lower.includes('pavilion')) { line = 'Pavilion'; segment = 'OFFICE'; }
    else if (lower.includes('envy')) { line = 'Envy'; segment = 'OFFICE'; }
    else if (lower.includes('victus')) { line = 'Victus'; segment = 'GAMING'; }
    else if (lower.includes('omen')) { line = 'Omen'; segment = 'GAMING'; }
    else if (/^hp\s+(14s?|15s?)\b/i.test(lower)) { line = 'HP 14/15'; segment = 'OFFICE'; }
    else { line = 'HP Khác'; segment = 'OFFICE'; }
  } else if (brandName === 'Lenovo') {
    if (lower.includes('thinkpad')) {
      if (/\bp14s\b|\bp15\b|\bp16\b|\bp1\b/i.test(lower)) { line = 'ThinkPad P-Series'; segment = 'WORKSTATION'; }
      else { line = 'ThinkPad'; segment = 'OFFICE'; }
    }
    else if (lower.includes('thinkbook')) { line = 'ThinkBook'; segment = 'OFFICE'; }
    else if (lower.includes('ideapad gaming')) { line = 'IdeaPad Gaming'; segment = 'GAMING'; }
    else if (lower.includes('ideapad')) { line = 'IdeaPad'; segment = 'OFFICE'; }
    else if (lower.includes('xiaoxin')) { line = 'XiaoXin'; segment = 'OFFICE'; }
    else if (lower.includes('yoga')) { line = 'Yoga'; segment = 'OFFICE'; }
    else if (lower.includes('legion')) { line = 'Legion'; segment = 'GAMING'; }
    else if (lower.includes('loq')) { line = 'LOQ'; segment = 'GAMING'; }
    else if (lower.includes('lecoo')) { line = 'Lecoo'; segment = 'OFFICE'; }
    else { line = 'Lenovo Khác'; segment = 'OFFICE'; }
  } else if (brandName === 'ASUS') {
    if (lower.includes('tuf')) { line = 'TUF Gaming'; segment = 'GAMING'; }
    else if (lower.includes('rog')) { line = 'ROG'; segment = 'GAMING'; }
    else if (lower.includes('gaming v16')) { line = 'Gaming V16'; segment = 'GAMING'; }
    else if (lower.includes('zenbook')) { line = 'Zenbook'; segment = 'OFFICE'; }
    else if (lower.includes('vivobook')) { line = 'Vivobook'; segment = 'OFFICE'; }
    else if (lower.includes('expertbook')) { line = 'ExpertBook'; segment = 'OFFICE'; }
    else { line = 'ASUS Khác'; segment = 'OFFICE'; }
  } else if (brandName === 'Acer') {
    if (lower.includes('nitro')) { line = 'Nitro'; segment = 'GAMING'; }
    else if (lower.includes('predator')) { line = 'Predator'; segment = 'GAMING'; }
    else if (lower.includes('aspire 7')) { line = 'Aspire Gaming'; segment = 'GAMING'; }
    else if (lower.includes('aspire')) { line = 'Aspire'; segment = 'OFFICE'; }
    else if (lower.includes('swift')) { line = 'Swift'; segment = 'OFFICE'; }
    else { line = 'Acer Khác'; segment = 'OFFICE'; }
  } else if (brandName === 'Microsoft') {
    line = 'Surface';
    segment = 'OFFICE';
  } else if (brandName === 'MSI') {
    if (lower.includes('modern')) { line = 'Modern'; segment = 'OFFICE'; }
    else if (lower.includes('prestige')) { line = 'Prestige'; segment = 'OFFICE'; }
    else if (lower.includes('thin') || lower.includes('gf63')) { line = 'Thin GF'; segment = 'GAMING'; }
    else if (lower.includes('katana')) { line = 'Katana'; segment = 'GAMING'; }
    else if (lower.includes('bravo')) { line = 'Bravo'; segment = 'GAMING'; }
    else { line = 'MSI Khác'; segment = 'GAMING'; }
  } else if (brandName === 'Gigabyte') {
    line = 'Gigabyte Gaming';
    segment = 'GAMING';
  } else if (brandName === 'Colorful') {
    line = 'Colorful P15';
    segment = 'GAMING';
  } else {
    line = 'Chưa phân loại';
    segment = 'UNCLASSIFIED';
  }
  return { modelLineName: line, segmentCode: segment };
}

const brandMap = new Map();
const modelLineMap = new Map();
const platformMap = new Map();
const usedPlatformKeys = new Set();

for (const v of variantRows) {
  const dmCode = v['Mã dòng'].trim();
  if (platformMap.has(dmCode)) continue;

  const rawDmTitle = v['Tên biến thể nguồn'].split(' · ')[0].trim();
  const { brandName, cleanDisplay } = normalizeBrandAndTitle(rawDmTitle);
  if (rawDmTitle !== cleanDisplay) {
    addDecision('CATALOG_PLATFORM', `PF-${dmCode}`, 'display_name', rawDmTitle, cleanDisplay, 'Chuẩn hóa lặp tiền tố hãng / lỗi chính tả tên dòng nguồn (Tab 08)');
  }

  const brandKey = brandName.toUpperCase().replace(/\s+/g, '');
  const brandId = `BRD-${brandKey}`;
  if (!brandMap.has(brandId)) {
    brandMap.set(brandId, { brandId, brandKey, brandName });
  }

  const { modelLineName, segmentCode } = extractModelLineAndSegment(brandName, cleanDisplay);
  const mlKey = trunc(`${brandKey}-${modelLineName}`.toUpperCase().replace(/\s+/g, ''), 200);
  const mlId = `ML-${sha256Text(mlKey).slice(0, 16)}`;
  if (!modelLineMap.has(mlKey)) {
    modelLineMap.set(mlKey, { modelLineId: mlId, modelLineKey: mlKey, modelLineName, segmentCode, brandId });
  }

  // Extract concise platform_code by stripping brand prefix if helpful, fallback to cleanDisplay
  let pfCode = cleanDisplay.replace(new RegExp(`^${brandName}\\s+`, 'i'), '').trim() || cleanDisplay;
  pfCode = trunc(pfCode, 100);
  let pfKey = trunc(`${mlKey}-${pfCode}`.toUpperCase().replace(/\s+/g, ''), 100);
  if (usedPlatformKeys.has(pfKey)) {
    const suffix = `-${dmCode}`;
    pfKey = trunc(pfKey, 100 - suffix.length) + suffix;
  }
  usedPlatformKeys.add(pfKey);

  const pfId = `PF-${dmCode}`;
  platformMap.set(dmCode, {
    platformId: pfId,
    dmCode,
    modelLineId: modelLineMap.get(mlKey).modelLineId,
    platformCode: pfCode,
    platformKey: pfKey,
    displayName: trunc(cleanDisplay, 200),
    rawDisplayName: rawDmTitle,
    brandId,
    brandName,
    modelLineName,
    segmentCode
  });
}

idMapping.brands = [...brandMap.values()];
idMapping.modelLines = [...modelLineMap.values()];
idMapping.platforms = [...platformMap.values()];

// Count cycle usage per BT to prioritize clean variant_key on collision
const btUsageCount = new Map();
for (const c of cycleRows) {
  const bt = c['Biến thể tại vòng'].trim();
  btUsageCount.set(bt, (btUsageCount.get(bt) || 0) + 1);
}

// Sort variantRows by usage count desc, then BT code asc so highest-used BT keeps clean variant_key
const sortedVariants = [...variantRows].sort((a, b) => {
  const ua = btUsageCount.get(a['BT nguồn']) || 0;
  const ub = btUsageCount.get(b['BT nguồn']) || 0;
  if (ub !== ua) return ub - ua;
  return a['BT nguồn'].localeCompare(b['BT nguồn']);
});

const variantMap = new Map();
const usedVariantKeys = new Set();

for (const v of sortedVariants) {
  const btCode = v['BT nguồn'].trim();
  const dmCode = v['Mã dòng'].trim();
  const pf = platformMap.get(dmCode);
  assert(pf, `Missing platform for ${dmCode}`);

  const cpuCode = trunc((v['CPU'] || '').trim(), 100);
  const gpuCode = trunc((v['GPU'] || '').trim(), 100);
  const touchFlag = v['Cảm ứng'] === 'CÓ CẢM ỨNG' ? 'YES' : 'NO';

  let screenRaw = (v['Màn hình'] || '').trim();
  let screenSize = screenRaw === '' ? null : trunc(screenRaw, 50);

  if (btCode === 'BT-000290' && screenRaw === 'v') {
    screenSize = null;
    addDecision('CATALOG_VARIANT', btCode, 'screen_size', 'v', null, 'Giá trị nguồn "v" là ký tự gõ nhầm, không suy đoán kích thước màn hình');
  } else if (btCode === 'BT-000272' && /core\s*i5/i.test(screenRaw)) {
    screenSize = null;
    addDecision('CATALOG_VARIANT', btCode, 'screen_size', screenRaw, null, 'Nguồn nhập nhầm tên CPU vào cột Màn hình, đặt NULL để chờ kiểm tra');
  }

  let baseKey = `${pf.platformKey}|${cpuCode}|${gpuCode}|${touchFlag}${screenSize ? '|' + screenSize : ''}`
    .trim()
    .toUpperCase()
    .replace(/\s+/g, ' ');
  baseKey = trunc(baseKey, 300);

  let variantKey = baseKey;
  if (usedVariantKeys.has(variantKey)) {
    const suffix = `|${btCode}`;
    variantKey = trunc(baseKey, 300 - suffix.length) + suffix;
    addDecision('CATALOG_VARIANT', btCode, 'variant_key', baseKey, variantKey, `Trùng thông số phân loại với biến thể khác cùng ${dmCode}; giữ tách biệt ID nguồn theo Sổ tay §07`);
  }
  usedVariantKeys.add(variantKey);

  // Clean variant_name from Tên biến thể chuẩn đề nghị
  const rawVarName = v['Tên biến thể chuẩn đề nghị'].trim();
  const parts = rawVarName.split(' | ');
  const { cleanDisplay: cleanModelPrefix } = normalizeBrandAndTitle(parts[0]);
  const cleanVarName = trunc([cleanModelPrefix, ...parts.slice(1)].join(' | '), 300);

  const approvalStatus = v['Quyết định đề xuất'] === 'Giữ nhóm' ? 'APPROVED' : 'PENDING';

  variantMap.set(btCode, {
    variantId: btCode,
    platformId: pf.platformId,
    dmCode,
    cpuCode,
    gpuCode,
    touchFlag,
    screenSize,
    variantKey,
    variantName: cleanVarName,
    approvalStatus,
    scope: v['Phạm vi kế thừa'],
    brandId: pf.brandId,
    brandName: pf.brandName,
    modelLineName: pf.modelLineName,
    segmentCode: pf.segmentCode
  });
}

idMapping.variants = [...variantMap.values()].sort((a, b) => a.variantId.localeCompare(b.variantId));

// ==================== 2. BUILD EVIDENCE INDEX FOR RAM/SSD & SALES ====================
const cleanBySerial = new Map();
for (const c of cleanRows) {
  const ser = c['Serial'].trim().toUpperCase();
  if (!cleanBySerial.has(ser)) cleanBySerial.set(ser, {});
  cleanBySerial.get(ser)[c['Trường']] = c['Giá trị chuẩn bị'];
}

function formatRam(gbStr) {
  if (!gbStr || !String(gbStr).trim()) return 'Chưa rõ';
  const n = Number(String(gbStr).trim());
  if (!Number.isFinite(n) || n <= 0) return 'Chưa rõ';
  return `${n}GB`;
}

function formatSsd(gbStr) {
  if (!gbStr || !String(gbStr).trim()) return 'Chưa rõ';
  const n = Number(String(gbStr).trim());
  if (!Number.isFinite(n) || n <= 0) return 'Chưa rõ';
  if (n === 1024) return '1TB';
  if (n === 2048) return '2TB';
  return `${n}GB`;
}

function parseExactRamSsdFromText(txt) {
  if (!txt) return { ram: null, ssd: null };
  const ramMatches = [...txt.matchAll(/\bram\s*[:\-]?\s*(\d+)\s*gb\b/gi)];
  const ssdMatches = [...txt.matchAll(/\b(?:ssd|nvme|hdd)\s*[:\-]?\s*(\d+)\s*(gb|tb)\b/gi)];
  let ram = null;
  let ssd = null;
  if (ramMatches.length === 1) {
    ram = `${ramMatches[0][1]}GB`;
  }
  if (ssdMatches.length === 1) {
    const val = Number(ssdMatches[0][1]);
    const unit = ssdMatches[0][2].toUpperCase();
    ssd = unit === 'TB' ? `${val}TB` : (val === 1024 ? '1TB' : val === 2048 ? '2TB' : `${val}GB`);
  }
  return { ram, ssd };
}

// Index sales rows by transaction_id and (tab)
const dsByTxn = new Map();
const webByTxn = new Map();
const dsBySerial = new Map();
for (const s of saleRows) {
  const txn = s['Giao dịch'].trim();
  const ser = s['Serial chuẩn theo nhật ký'].trim().toUpperCase();
  if (s['Tab nguồn'] === 'DATABASE_BÁN HÀNG') {
    dsByTxn.set(txn, s);
    if (ser) {
      if (!dsBySerial.has(ser)) dsBySerial.set(ser, []);
      dsBySerial.get(ser).push(s);
    }
  } else {
    // Note: TXN-20261110-0164 appears once in GIAO DỊCH BÁN (5CG1401QY7) and once in DATABASE_BÁN HÀNG (5CG3234880)
    webByTxn.set(txn, s);
  }
}

// ==================== 3. PREPARE ACTIVE INVENTORY (97) & CLOSED CYCLES (507) ====================
const stockBySerial = new Map();
for (const r of stockRows) {
  stockBySerial.set(r['Serial'].trim().toUpperCase(), r);
}
const whereBySerial = new Map();
for (const r of whereRows) {
  whereBySerial.set(r['Serial'].trim().toUpperCase(), r);
}

const configMap = new Map(); // config_key -> config obj
function ensureConfig(variantId, ramCode, ssdCode) {
  const v = variantMap.get(variantId);
  assert(v, `Missing variant ${variantId}`);
  const r = ramCode || 'Chưa rõ';
  const s = ssdCode || 'Chưa rõ';
  const key = trunc(`${v.variantKey}|${r}|${s}`.trim().toUpperCase().replace(/\s+/g, ' '), 400);
  if (!configMap.has(key)) {
    const cfgId = `CFG-${sha256Text(key).slice(0, 16)}`;
    let disp = v.variantName;
    if (r !== 'Chưa rõ') disp += ` | ${r}`;
    if (s !== 'Chưa rõ') disp += ` | ${s}`;
    configMap.set(key, {
      configId: cfgId,
      variantId: v.variantId,
      ramCode: trunc(r, 30),
      ssdCode: trunc(s, 30),
      configKey: key,
      displayName: trunc(disp, 400),
      prices: []
    });
  }
  return configMap.get(key);
}

function mapIntakeType(rawType) {
  const t = (rawType || '').trim().toUpperCase();
  if (t === 'PURCHASE' || t === 'MUA/NHẬP HÀNG') return 'PURCHASE';
  if (t === 'SỐ DƯ ĐẦU KỲ') return 'OPENING_BALANCE';
  if (t === 'CUSTOMER_BUYBACK' || t === 'THU MÁY KHÁCH') return 'CUSTOMER_BUYBACK';
  if (t === 'CUSTOMER_RETURN') return 'CUSTOMER_RETURN';
  if (t === 'CUSTOMER_EXCHANGE_RETURN') return 'CUSTOMER_RETURN';
  throw new Error(`Unknown intake_type: ${rawType}`);
}

const activeInventoryList = [];
const inspectionRequestList = [];

for (const cyc of activeCycleRows) {
  const serialKey = cyc['Serial'].trim().toUpperCase();
  const stock = stockBySerial.get(serialKey);
  assert(stock, `Active cycle missing in TỒN HIỆN TẠI: ${serialKey}`);
  assert(cyc['Vòng tồn'] === stock['Mã vòng tồn'], `Cycle ID mismatch for ${serialKey}`);

  const variantId = stock['BT chuẩn đề nghị'].trim();
  const ramCode = formatRam(stock['RAM GB']);
  const ssdCode = formatSsd(stock['SSD GB']);
  const cfg = ensureConfig(variantId, ramCode, ssdCode);

  const salePrice = Number(stock['Giá bán dự kiến'] || 0);
  if (salePrice > 0) cfg.prices.push(salePrice);

  const state = stock['Trạng thái'].trim();
  const intakeType = mapIntakeType(stock['Nghiệp vụ nhập kế thừa']);
  const intakeAt = excelSerialToDateTime(stock['Ngày nhập']);
  const readyAt = excelSerialToDateTime(stock['Ngày lên kệ']);
  const lastPausedAt = state === 'NEEDS_INSPECTION' ? intakeAt : null;

  const { cleanDisplay: cleanModelText } = normalizeBrandAndTitle(stock['Tên máy']);
  let intakeRef = null;
  const noteParts = [
    `Snapshot ${SNAPSHOT_ASOF}`,
    `source_intake_type=${stock['Nghiệp vụ nhập kế thừa']}`,
    `cfg_key=${stock['Khóa cấu hình']}`,
    `dieu_kien=${stock['Điều kiện kế thừa']}`,
    `phan_nhom=${stock['Chất lượng phân nhóm']}`,
    `kiem_kho=${stock['Kiểm kho thực tế']}`
  ];

  if (serialKey === '5CG1401QY7') {
    intakeRef = 'TXN-20261110-0164';
    noteParts.push('source_intake_type_raw=CUSTOMER_BUYBACK');
    noteParts.push('inheritance_intake_type=CUSTOMER_EXCHANGE_RETURN');
    noteParts.push('exchange_order=TXN-20261110-0164');
    noteParts.push('replacement_serial=5CG3234880');
    noteParts.push('exchange_date=null');
  }

  const eventId = `EVT-MIG-AI-${sha256Text(stock['Mã vòng tồn']).slice(0, 16)}`;

  activeInventoryList.push({
    cycleId: stock['Mã vòng tồn'],
    serialKey,
    configKey: cfg.configKey,
    configId: cfg.configId,
    variantId,
    sourceModelText: trunc(cleanModelText, 200),
    intakeType,
    intakeReference: intakeRef,
    intakeAt,
    readyAt,
    state,
    salePrice,
    note: noteParts.join(' | '),
    pausedDays: 0,
    lastPausedAt,
    eventId
  });

  if (state === 'NEEDS_INSPECTION') {
    const cycleNum = stock['Mã vòng tồn'].split('::')[1] || '1';
    const reqType = (intakeType === 'CUSTOMER_RETURN' || intakeType === 'CUSTOMER_BUYBACK') ? 'CUSTOMER_RETURN' : 'INITIAL';
    inspectionRequestList.push({
      inspectionRequestId: `INSP-MIG-${serialKey}-${cycleNum}`,
      cycleId: stock['Mã vòng tồn'],
      serialKey,
      requestType: reqType,
      reason: serialKey === '5CG1401QY7'
        ? 'Đổi máy đơn TXN-20261110-0164 (máy cũ thu về kiểm tra, chủ shop xác nhận 01/12/2026)'
        : `Kế thừa tồn kho cần kiểm tra (${stock['Nghiệp vụ nhập kế thừa']} - ${stock['Điều kiện kế thừa']})`,
      status: 'OPEN',
      note: noteParts.join(' | '),
      requiredDataComplete: 0,
      createdAt: intakeAt,
      updatedAt: SNAPSHOT_CAPTURED_AT
    });
  }
}

// Closed cycles
function mapCloseType(rawResult) {
  const r = (rawResult || '').trim().toUpperCase();
  if (r === 'SALE' || r === 'BÁN HÀNG') return 'SALE';
  if (r === 'GIFT') return 'GIFT';
  if (r === 'SỬ DỤNG NỘI BỘ/TẶNG' || r === 'INTERNAL') return 'INTERNAL';
  if (r === 'SUPPLIER_RETURN') return 'SUPPLIER_RETURN';
  if (r === 'OTHER' || r === 'KIỂM TRA MÁY') return 'OTHER';
  throw new Error(`Unknown close_type: ${rawResult}`);
}

const activeSerialSet = new Set(activeInventoryList.map((a) => a.serialKey));
const returnedClosedSerials = new Set(); // 11 machines sold before & currently back in shop

const closedCycleList = [];
// Track 1-1 link between TXN-WEB-... and DATABASE_BÁN HÀNG
const claimedDsTxn = new Set();

// First, link direct source_reference -> DATABASE_BÁN HÀNG
for (const cyc of closedCycleRows) {
  const serialKey = cyc['Serial'].trim().toUpperCase();
  const ref = (cyc['Giao dịch'] || '').trim();
  if (ref && dsByTxn.has(ref) && !(serialKey === '5CG1401QY7' && ref === 'TXN-20261110-0164')) {
    const ds = dsByTxn.get(ref);
    if (ds['Serial chuẩn theo nhật ký'].trim().toUpperCase() === serialKey) {
      claimedDsTxn.add(ref);
    }
  }
}

// Map closed_cycle TXN-WEB-... -> matching DATABASE_BÁN HÀNG row (same serial, ±3 days, not already claimed)
const webCycleToDs = new Map();
for (const cyc of closedCycleRows) {
  const serialKey = cyc['Serial'].trim().toUpperCase();
  const ref = (cyc['Giao dịch'] || '').trim();
  if (!ref.startsWith('TXN-WEB-')) continue;
  const webRow = webByTxn.get(ref);
  const cycDateNum = webRow ? Number(webRow['Ngày bán']) : Number(cyc['Ngày đóng']);
  const candidates = (dsBySerial.get(serialKey) || []).filter(
    (d) => !claimedDsTxn.has(d['Giao dịch'].trim()) && Math.abs(Number(d['Ngày bán']) - cycDateNum) <= 3
  );
  if (candidates.length === 1) {
    const match = candidates[0];
    claimedDsTxn.add(match['Giao dịch'].trim());
    webCycleToDs.set(cyc['Vòng tồn'], match);
    idMapping.webToDataSaleLinks.push({
      cycleId: cyc['Vòng tồn'],
      serialKey,
      warehouseTxnId: ref,
      salesTxnId: match['Giao dịch'].trim()
    });
  } else if (candidates.length > 1) {
    // Prefer "Hoàn tất" and closest date
    const completed = candidates.filter((c) => c['Trạng thái đơn'] === 'Hoàn tất');
    const pool = completed.length ? completed : candidates;
    pool.sort((a, b) => Math.abs(Number(a['Ngày bán']) - cycDateNum) - Math.abs(Number(b['Ngày bán']) - cycDateNum));
    const match = pool[0];
    claimedDsTxn.add(match['Giao dịch'].trim());
    webCycleToDs.set(cyc['Vòng tồn'], match);
    idMapping.webToDataSaleLinks.push({
      cycleId: cyc['Vòng tồn'],
      serialKey,
      warehouseTxnId: ref,
      salesTxnId: match['Giao dịch'].trim(),
      note: 'Chọn bản Hoàn tất gần ngày nhất'
    });
  }
}

for (const cyc of closedCycleRows) {
  const serialKey = cyc['Serial'].trim().toUpperCase();
  const cycleId = cyc['Vòng tồn'].trim();
  const variantId = cyc['Biến thể tại vòng'].trim();
  const v = variantMap.get(variantId);
  assert(v, `Missing variant ${variantId} for closed cycle ${cycleId}`);

  const ref = (cyc['Giao dịch'] || '').trim();
  const closeType = mapCloseType(cyc['Kết quả']);
  const intakeAt = excelSerialToDateTime(cyc['Ngày nhập']);
  const readyAt = excelSerialToDateTime(cyc['Ngày lên kệ']);
  const closedAt = excelSerialToDateTime(cyc['Ngày đóng']);

  // Match sale record
  let matchedSale = null;
  if (serialKey === '5CG1401QY7' && ref === 'TXN-20261110-0164') {
    matchedSale = webByTxn.get(ref); // GIAO DỊCH BÁN row with MÁY CŨ ĐÃ THU LẠI
  } else if (ref && webByTxn.has(ref)) {
    matchedSale = webByTxn.get(ref);
  } else if (ref && dsByTxn.has(ref)) {
    matchedSale = dsByTxn.get(ref);
  }
  const linkedDs = webCycleToDs.get(cycleId) || (ref && dsByTxn.has(ref) && !(serialKey === '5CG1401QY7' && ref === 'TXN-20261110-0164') ? dsByTxn.get(ref) : null);

  // Determine RAM/SSD strictly from evidence (matched sale config -> linked DS config -> sheet 09)
  let ramCode = null;
  let ssdCode = null;
  for (const cand of [matchedSale, linkedDs]) {
    if (cand && cand['Cấu hình khi bán']) {
      const parsed = parseExactRamSsdFromText(cand['Cấu hình khi bán']);
      if (!ramCode && parsed.ram) ramCode = parsed.ram;
      if (!ssdCode && parsed.ssd) ssdCode = parsed.ssd;
    }
  }
  const cl = cleanBySerial.get(serialKey);
  if (cl) {
    if (!ramCode && cl.ram_gb) ramCode = formatRam(cl.ram_gb);
    if (!ssdCode && cl.ssd_gb) ssdCode = formatSsd(cl.ssd_gb);
  }
  const cfg = ensureConfig(variantId, ramCode || 'Chưa rõ', ssdCode || 'Chưa rõ');

  const customerName = (cyc['Khách của lần bán'] || matchedSale?.['Tên khách'] || '').trim() || null;
  const customerPhone = (cyc['SĐT'] || matchedSale?.['SĐT'] || '').trim() || null;

  let saleDate = null;
  if (matchedSale && matchedSale['Ngày bán']) {
    saleDate = excelSerialToDateTime(matchedSale['Ngày bán']);
  } else if (closeType === 'SALE') {
    saleDate = closedAt;
  }

  let grossRevenue = null;
  let discount = null;
  let salePriceSnapshot = null;
  if (matchedSale) {
    const net = matchedSale['Thực thu'] !== '' ? Number(matchedSale['Thực thu']) : null;
    const disc = matchedSale['Giảm giá'] !== '' ? Number(matchedSale['Giảm giá']) : 0;
    let gross = matchedSale['Giá gộp'] !== '' ? Number(matchedSale['Giá gộp']) : null;
    if (gross === null && net !== null) gross = net + disc;
    grossRevenue = gross;
    discount = disc;
    salePriceSnapshot = net;
  }

  let warrantyPeriod = (matchedSale?.['Bảo hành nguồn'] || linkedDs?.['Bảo hành nguồn'] || '').trim() || null;
  let warrantyExpiry = excelSerialToDate(matchedSale?.['Hết bảo hành'] || linkedDs?.['Hết bảo hành'] || '');
  if (warrantyPeriod === '3') warrantyPeriod = '3 tháng';
  if (warrantyPeriod === '6') warrantyPeriod = '6 tháng';

  const saleNotes = [];
  if (cycleId.startsWith('C0MJGY3::')) saleNotes.push('Serial nguồn C0MJGY3 -> chuẩn JXV79Y3');
  if (cycleId.startsWith('PF41Q2R8::')) saleNotes.push('Serial nguồn PF41Q2R8 -> chuẩn PC2HH808');
  if (serialKey === '6CQYXD3') {
    saleNotes.push('Đơn gốc xác nhận: TXN-20261106-0153 (chủ shop xác nhận 01/12/2026)');
  }
  if (serialKey === '5CG3234880') {
    saleNotes.push('Máy thay thế đơn đổi TXN-20261110-0164 (máy cũ 5CG1401QY7, chủ shop xác nhận 01/12/2026)');
  }
  if (serialKey === '5CG1401QY7') {
    saleNotes.push('Vòng 1 trước khi đổi máy đơn TXN-20261110-0164; máy đã thu về kiểm tra tại 5CG1401QY7::2');
  }

  const isReturnedToShop = activeSerialSet.has(serialKey);
  if (isReturnedToShop) {
    returnedClosedSerials.add(serialKey);
    const openCyc = activeInventoryList.find((a) => a.serialKey === serialKey);
    saleNotes.push(`Máy đã quay lại shop tại vòng mở ${openCyc.cycleId}`);
    if (linkedDs?.['Trạng thái đơn'] === 'Trả hàng' || serialKey === '5CG1401QY7') {
      warrantyExpiry = null;
      warrantyPeriod = 'Đã thu hồi máy (lịch sử)';
    }
  }

  let closeReason = `Nguồn ${cyc['Tab nguồn']} dòng ${cyc['Dòng nguồn']} | Kết quả nguồn: ${cyc['Kết quả']}`;
  if (cyc['Kết quả'] === 'KIỂM TRA MÁY') {
    closeReason = `CẦN XÁC NHẬN: Vòng đóng nguồn ghi KIỂM TRA MÁY nhưng không có vòng mở | ${closeReason}`;
  }
  if (cycleId.startsWith('C0MJGY3::') || cycleId.startsWith('PF41Q2R8::')) {
    closeReason += ` | Serial alias: ${cycleId.split('::')[0]} -> ${serialKey}`;
  }

  const closeEventId = `EVT-MIG-CC-${sha256Text(cycleId).slice(0, 16)}`;

  closedCycleList.push({
    cycleId,
    serialKey,
    configKey: cfg.configKey,
    configId: cfg.configId,
    variantId,
    sourceModelText: trunc(v.variantName.split(' | ')[0], 200),
    intakeAt,
    readyAt,
    closedAt,
    closeType,
    sourceReference: ref || null,
    salePriceSnapshot,
    closeEventId,
    closeReason,
    pausedDays: 0,
    customerName,
    customerPhone,
    saleNote: saleNotes.length ? saleNotes.join(' | ') : null,
    discount,
    warrantyPeriod,
    warrantyExpiry,
    isShipping: false,
    isDelivered: closeType === 'SALE',
    deliveryDate: closeType === 'SALE' && saleDate ? saleDate.slice(0, 10) : null,
    paymentStatus: (matchedSale?.['Thanh toán'] || '').trim() || null,
    grossRevenue,
    productFullName: trunc((matchedSale?.['Tên sản phẩm nguồn'] || '').trim() || v.variantName.split(' | ')[0], 255),
    productSummary: (matchedSale?.['Cấu hình khi bán'] || '').trim() || null,
    saleDate,
    closedBy: 'MIGRATION',
    linkedDsTxnId: linkedDs ? linkedDs['Giao dịch'].trim() : null
  });
}

// Compute default_sale_price for cat_configs from active prices (mode/most frequent)
for (const cfg of configMap.values()) {
  if (cfg.prices.length > 0) {
    const freq = new Map();
    for (const p of cfg.prices) freq.set(p, (freq.get(p) || 0) + 1);
    cfg.defaultSalePrice = [...freq.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
  } else {
    cfg.defaultSalePrice = null;
  }
}
idMapping.configs = [...configMap.values()].map(({ prices, ...rest }) => rest);

// ==================== 4. SERIAL REGISTRY (563) ====================
const closedBySerial = new Map();
for (const cc of closedCycleList) {
  if (!closedBySerial.has(cc.serialKey)) closedBySerial.set(cc.serialKey, []);
  closedBySerial.get(cc.serialKey).push(cc);
}
const activeBySerial = new Map(activeInventoryList.map((a) => [a.serialKey, a]));

const serialRegistryList = [];
for (const w of whereRows) {
  const serialKey = w['Serial'].trim().toUpperCase();
  const active = activeBySerial.get(serialKey);
  const closeds = closedBySerial.get(serialKey) || [];
  assert(active || closeds.length > 0, `Serial ${serialKey} has neither active nor closed cycle`);

  // Determine first_seen_at across all cycles
  const allIntakeDates = [];
  if (active && active.intakeAt) allIntakeDates.push(active.intakeAt);
  for (const c of closeds) if (c.intakeAt) allIntakeDates.push(c.intakeAt);
  allIntakeDates.sort();
  const firstSeenAt = allIntakeDates[0] || SNAPSHOT_CAPTURED_AT;

  let currentState = w['Trạng thái'].trim();
  let currentCycleId = null;
  let currentConfigKey = null;
  let brandId = null;
  let lastEventId = null;

  if (active) {
    assert(currentState === active.state, `State mismatch for ${serialKey}`);
    currentCycleId = active.cycleId;
    currentConfigKey = active.configKey;
    brandId = variantMap.get(active.variantId).brandId;
    lastEventId = active.eventId;
  } else {
    assert(currentState === 'CLOSED', `Expected CLOSED for ${serialKey}, got ${currentState}`);
    // Find latest cycle matching "Vòng tồn hiện tại hoặc cuối"
    const latestCycleId = w['Vòng tồn hiện tại hoặc cuối'].trim();
    const latest = closeds.find((c) => c.cycleId === latestCycleId) || closeds[closeds.length - 1];
    currentCycleId = null;
    currentConfigKey = latest.configKey;
    brandId = variantMap.get(latest.variantId).brandId;
    lastEventId = latest.closeEventId;
  }

  serialRegistryList.push({
    serialKey,
    serialDisplay: w['Serial'].trim(),
    brandId,
    currentCycleId,
    currentConfigKey,
    currentState,
    firstSeenAt,
    lastEventId
  });
}

// ==================== 5. SALES ORDERS (793 DATABASE_BÁN HÀNG) ====================
function extractBrandSeriesSegment(productName) {
  const p = (productName || '').trim();
  const lower = p.toLowerCase();

  let brand = 'Khác';
  if (/\bdell\b/i.test(lower)) brand = 'Dell';
  else if (/\bhp\b/i.test(lower)) brand = 'HP';
  else if (/\blenovo\b/i.test(lower)) brand = 'Lenovo';
  else if (/\basus\b|\baus\b/i.test(lower)) brand = 'ASUS';
  else if (/\bacer\b/i.test(lower)) brand = 'Acer';
  else if (/\bmacbook\b|\bapple\b/i.test(lower)) brand = 'Apple';
  else if (/\bsurface\b|\bmicrosoft\b/i.test(lower)) brand = 'Microsoft';
  else if (/\bmsi\b/i.test(lower)) brand = 'MSI';
  else if (/\bgigabyte\b/i.test(lower)) brand = 'Gigabyte';
  else if (/\bcolorful\b/i.test(lower)) brand = 'Colorful';

  let series = 'Khác';
  if (lower.includes('latitude')) series = 'Latitude';
  else if (lower.includes('inspiron')) series = 'Inspiron';
  else if (lower.includes('vostro')) series = 'Vostro';
  else if (lower.includes('xps')) series = 'XPS';
  else if (lower.includes('precision')) series = 'Precision';
  else if (lower.includes('thinkpad') || lower.includes('think pad')) series = 'ThinkPad';
  else if (lower.includes('thinkbook') || lower.includes('think book')) series = 'ThinkBook';
  else if (lower.includes('ideapad') || lower.includes('idea pad')) series = 'IdeaPad';
  else if (lower.includes('legion')) series = 'Legion';
  else if (lower.includes('yoga')) series = 'Yoga';
  else if (lower.includes('loq')) series = 'LOQ';
  else if (lower.includes('elitebook') || lower.includes('elite book')) series = 'EliteBook';
  else if (lower.includes('probook') || lower.includes('pro book')) series = 'ProBook';
  else if (lower.includes('zbook') || lower.includes('z book')) series = 'ZBook';
  else if (lower.includes('pavilion')) series = 'Pavilion';
  else if (lower.includes('victus')) series = 'Victus';
  else if (lower.includes('omen')) series = 'Omen';
  else if (lower.includes('envy')) series = 'Envy';
  else if (lower.includes('zenbook') || lower.includes('zen book')) series = 'ZenBook';
  else if (lower.includes('vivobook') || lower.includes('vivo book')) series = 'VivoBook';
  else if (lower.includes('expertbook') || lower.includes('expert book')) series = 'ExpertBook';
  else if (lower.includes('tuf')) series = 'TUF';
  else if (lower.includes('rog')) series = 'ROG';
  else if (lower.includes('aspire')) series = 'Aspire';
  else if (lower.includes('swift')) series = 'Swift';
  else if (lower.includes('nitro')) series = 'Nitro';
  else if (lower.includes('predator')) series = 'Predator';
  else if (lower.includes('macbook air')) series = 'MacBook Air';
  else if (lower.includes('macbook pro')) series = 'MacBook Pro';
  else if (lower.includes('macbook')) series = 'MacBook';
  else if (lower.includes('surface')) series = 'Surface';
  else if (lower.includes('bravo')) series = 'Bravo';
  else if (lower.includes('katana')) series = 'Katana';
  else if (lower.includes('thin')) series = 'Thin';
  else if (lower.includes('modern')) series = 'Modern';

  let segment = 'Văn phòng';
  if (brand === 'Apple') segment = 'MacBook';
  else if (['Nitro', 'Predator', 'TUF', 'ROG', 'LOQ', 'Legion', 'Victus', 'Omen', 'Bravo', 'Katana', 'Thin'].includes(series) || lower.includes('gaming')) segment = 'Gaming';
  else if (['Precision', 'ZBook'].includes(series)) segment = 'Máy trạm';

  const modelName = trunc(p.replace(/\s+(core|ryzen|intel|amd)\b.*$/i, '').replace(/^Laptop\s+/i, '').trim() || p, 255);
  return { brand, series, segment, modelName };
}

// Build reverse map: DS transaction_id -> closed_cycle
const dsTxnToClosedCycle = new Map();
for (const cc of closedCycleList) {
  if (cc.linkedDsTxnId && !dsTxnToClosedCycle.has(cc.linkedDsTxnId)) {
    dsTxnToClosedCycle.set(cc.linkedDsTxnId, cc);
  }
}

const salesOrderList = [];
for (const s of dsSaleRows) {
  const txnId = s['Giao dịch'].trim();
  const saleDate = excelSerialToDateTime(s['Ngày bán']);
  const monthDate = saleDate ? `${saleDate.slice(0, 7)}-01` : null;
  const serialStd = s['Serial chuẩn theo nhật ký'].trim().toUpperCase();
  const serialRaw = s['Serial nguồn'].trim();

  let serialKeys = serialStd || null;
  let dataQuality = s['Khả năng truy vết'].trim();
  const notes = [];

  if (serialRaw === '0') {
    serialKeys = null;
    dataQuality = 'Serial nguồn không hợp lệ (0) - đã cách ly';
    notes.push('CÁCH LY ĐỊNH DANH: Serial nguồn = 0');
  } else if (!serialStd) {
    serialKeys = null;
    dataQuality = 'Thiếu serial - lịch sử nguồn';
  }

  if (serialRaw && serialStd && serialRaw.toUpperCase() !== serialStd) {
    notes.push(`Serial nguồn=${serialRaw} -> chuẩn=${serialStd}`);
  }

  const matchedCc = dsTxnToClosedCycle.get(txnId) || null;
  const matchedCycleId = matchedCc ? matchedCc.cycleId : null;
  if (matchedCc && matchedCc.sourceReference && matchedCc.sourceReference !== txnId) {
    notes.push(`Tham chiếu kho: ${matchedCc.sourceReference}`);
  }
  if (s['Vai trò sau xác nhận'] && s['Vai trò sau xác nhận'] !== 'LỊCH SỬ NGUỒN') {
    notes.push(`Vai trò xác nhận: ${s['Vai trò sau xác nhận']}`);
  }
  if (s['Đơn nghiệp vụ liên kết']) {
    notes.push(`Đơn nghiệp vụ liên kết: ${s['Đơn nghiệp vụ liên kết']} (${s['Quy tắc chống cộng lặp']})`);
  }

  const orderStatus = s['Trạng thái đơn'].trim();
  const paymentStatus = s['Thanh toán'].trim();
  const isInvalidOrder = /hủy|huỷ|trả/i.test(orderStatus);
  const isReturnedMachine = serialStd && returnedClosedSerials.has(serialStd);

  let warrantyPeriod = (s['Bảo hành nguồn'] || '').trim() || null;
  let warrantyExpiry = excelSerialToDate(s['Hết bảo hành']);
  let careStatus = 'CHUA_CHAM_SOC';
  if (isInvalidOrder || isReturnedMachine) {
    careStatus = 'VOIDED';
    if (isInvalidOrder) warrantyExpiry = null;
  }

  const { brand, series, segment, modelName } = extractBrandSeriesSegment(s['Tên sản phẩm nguồn']);
  const phone = (s['SĐT'] || '').trim() || null;

  salesOrderList.push({
    transactionId: txnId,
    saleDate,
    monthDate,
    customerName: trunc((s['Tên khách'] || '').trim(), 200) || null,
    customerPhone: phone,
    customerType: 'Khách mua lần đầu',
    firstSource: 'Chưa rõ',
    secondSource: 'Chưa rõ',
    lastSource: 'Chưa rõ',
    normalizedSource: 'Chưa rõ',
    inboxType: 'Đơn mua thẳng',
    isStudent: false,
    orderStatus,
    paymentStatus,
    productName: trunc(s['Tên sản phẩm nguồn'], 500),
    brand,
    series,
    segment,
    modelName,
    configSummary: s['Cấu hình khi bán'] || null,
    warrantyPeriod,
    warrantyExpiry,
    isShipping: false,
    isDelivered: orderStatus === 'Hoàn tất',
    deliveryDate: orderStatus === 'Hoàn tất' && saleDate ? saleDate.slice(0, 10) : null,
    grossRevenue: Number(s['Giá gộp'] || 0),
    discount: Number(s['Giảm giá'] || 0),
    netRevenue: Number(s['Thực thu'] || 0),
    dataQualityStatus: trunc(dataQuality, 255),
    importedAt: SNAPSHOT_CAPTURED_AT,
    note: notes.length ? notes.join(' | ') : null,
    serialKeys,
    matchedCycleId,
    origin: 'DATASALE',
    orderCategory: 'MACHINE',
    careStatus,
    careCount: 0
  });
}

// ==================== 6. CRM CUSTOMERS (ONLY VALID 10-DIGIT PHONES FROM SOURCE) ====================
// Strict rule: DO NOT prepend '0' to malformed phone numbers!
const VALID_PHONE_RE = /^0[235789]\d{8}$/;
const crmGroups = new Map();
for (const so of salesOrderList) {
  if (!so.customerPhone || !VALID_PHONE_RE.test(so.customerPhone)) continue;
  if (!crmGroups.has(so.customerPhone)) crmGroups.set(so.customerPhone, []);
  crmGroups.get(so.customerPhone).push(so);
}

const crmCustomerList = [];
for (const [phone, orders] of crmGroups.entries()) {
  const validOrders = orders.filter((o) => !/hủy|huỷ|trả|cancel/i.test(o.orderStatus || ''));
  const totalOrders = validOrders.length;
  const totalSpent = validOrders.reduce((acc, o) => acc + (o.netRevenue || 0), 0);
  const dates = validOrders.map((o) => o.saleDate).filter(Boolean).sort();
  const firstOrderAt = dates[0] || null;
  const lastOrderAt = dates[dates.length - 1] || null;

  // Latest customer name across all orders for this phone
  const sortedByDate = [...orders].sort((a, b) => (b.saleDate || '').localeCompare(a.saleDate || ''));
  const fullName = sortedByDate.find((o) => o.customerName)?.customerName || null;
  const customerType = totalOrders > 1 ? 'Khách cũ' : 'Khách mua lần đầu';

  crmCustomerList.push({
    phoneNormalized: phone,
    fullName,
    customerType,
    firstOrderAt,
    lastOrderAt,
    totalOrders,
    totalSpent
  });
}

// ==================== 7. EVENT LOG (605 MIGRATION EVENTS) ====================
const eventLogList = [];
eventLogList.push({
  eventId: `EVT-MIG-SNAP-20261201`,
  idempotencyKey: `MIG-20261201-SNAPSHOT`,
  eventType: 'MIGRATION',
  entityType: 'SNAPSHOT',
  entityId: SNAPSHOT_ID,
  serialKey: null,
  cycleId: null,
  afterSnapshot: JSON.stringify({
    snapshotId: SNAPSHOT_ID,
    asofDate: SNAPSHOT_ASOF,
    xlsxSha256: xlsxHash,
    docxSha256: docxHash,
    counts: {
      brands: idMapping.brands.length,
      modelLines: idMapping.modelLines.length,
      platforms: idMapping.platforms.length,
      variants: idMapping.variants.length,
      configs: idMapping.configs.length,
      serialRegistry: serialRegistryList.length,
      activeInventory: activeInventoryList.length,
      closedCycles: closedCycleList.length,
      salesOrders: salesOrderList.length,
      crmCustomers: crmCustomerList.length
    }
  }),
  sourceType: 'MIGRATION',
  sourceReference: SNAPSHOT_ID,
  actor: ACTOR,
  eventAt: SNAPSHOT_CAPTURED_AT,
  notes: 'Khởi tạo nạp dữ liệu kế thừa snapshot 01/12/2026 từ QKShop_DuLieu_KeThua_20261201.xlsx'
});

for (const ai of activeInventoryList) {
  eventLogList.push({
    eventId: ai.eventId,
    idempotencyKey: `MIG-20261201-AI-${ai.cycleId}`,
    eventType: 'MIGRATION',
    entityType: 'ACTIVE_INVENTORY',
    entityId: ai.cycleId,
    serialKey: ai.serialKey,
    cycleId: ai.cycleId,
    afterSnapshot: JSON.stringify({
      cycleId: ai.cycleId,
      serialKey: ai.serialKey,
      state: ai.state,
      intakeType: ai.intakeType,
      salePrice: ai.salePrice,
      configId: ai.configId
    }),
    sourceType: 'MIGRATION',
    sourceReference: ai.intakeReference || SNAPSHOT_ID,
    actor: ACTOR,
    eventAt: ai.intakeAt,
    notes: `Kế thừa vòng mở ${ai.cycleId} (${ai.state})`
  });
}

for (const cc of closedCycleList) {
  eventLogList.push({
    eventId: cc.closeEventId,
    idempotencyKey: `MIG-20261201-CC-${cc.cycleId}`,
    eventType: 'MIGRATION',
    entityType: 'CLOSED_CYCLE',
    entityId: cc.cycleId,
    serialKey: cc.serialKey,
    cycleId: cc.cycleId,
    afterSnapshot: JSON.stringify({
      cycleId: cc.cycleId,
      serialKey: cc.serialKey,
      closeType: cc.closeType,
      sourceReference: cc.sourceReference,
      configId: cc.configId
    }),
    sourceType: 'MIGRATION',
    sourceReference: cc.sourceReference || SNAPSHOT_ID,
    actor: ACTOR,
    eventAt: cc.closedAt,
    notes: `Kế thừa vòng đóng ${cc.cycleId} (${cc.closeType})`
  });
}

// ==================== 8. DATA ISSUES (40 + 8 + 6 = 54) ====================
const dataIssueList = [];
function addIssue(entityType, entityId, issueType, severity, sourceRef, message, suggestedAction, businessImpact, question) {
  const fp = sha256Text(`${entityType}|${entityId}|${issueType}|${message}`).slice(0, 64);
  const issueId = `MIG-${fp.slice(0, 28)}`;
  dataIssueList.push({
    issueId,
    issueFingerprint: fp,
    entityType,
    entityId: trunc(entityId, 100),
    issueType,
    severity,
    sourceReference: trunc(sourceRef, 100),
    message,
    suggestedAction,
    status: 'OPEN',
    firstSeenAt: SNAPSHOT_CAPTURED_AT,
    lastSeenAt: SNAPSHOT_CAPTURED_AT
  });
  pendingIssues.push({
    issueId,
    entityType,
    entityId,
    issueType,
    severity,
    sourceReference: sourceRef,
    message,
    businessImpact,
    question
  });
}

for (let i = 0; i < todoRows.length; i++) {
  const r = todoRows[i];
  const cat = r['Hạng mục'];
  const detail = r['Chi tiết'];
  const ser = r['Serial'];
  if (cat === 'SĐT cần kiểm tra') {
    const txn = detail.split(';')[0].trim();
    addIssue('SALES_ORDER', txn, 'INVALID_PHONE', 'LOW', 'CẦN LÀM RÕ',
      `${cat}: ${detail}`,
      'Giữ nguyên SĐT nguồn, đối chiếu khách hàng để bổ sung đủ 10 số trước khi ghép CRM.',
      'Đơn hàng không tự động ghép vào hồ sơ CRM.',
      `Giao dịch ${txn} có SĐT "${detail.split(';')[1]?.trim() || ''}" chưa hợp lệ. Vui lòng cung cấp SĐT đúng của khách?`);
  } else if (cat === 'Chưa có giá bán dự kiến') {
    addIssue('ACTIVE_INVENTORY', ser, 'MISSING_SALE_PRICE', 'MEDIUM', 'TỒN HIỆN TẠI',
      `${cat}: ${detail}`,
      'Cập nhật giá bán dự kiến thực tế cho máy trước khi xuất bán.',
      'Giá trị tồn kho tính bằng 0 VNĐ và POS chưa có giá niêm yết mặc định.',
      `Máy serial ${ser} đang tồn nhưng giá bán dự kiến = 0. Giá bán dự kiến là bao nhiêu?`);
  } else if (cat === 'Cần làm sạch biến thể') {
    addIssue('VARIANT', ser, 'INCOMPLETE_VARIANT_SPEC', 'MEDIUM', 'CHUẨN HÓA BIẾN THỂ',
      `${cat}: ${detail}`,
      'Kiểm tra máy thực tế để bổ sung mã CPU/GPU còn thiếu trước khi duyệt gộp biến thể.',
      'Biến thể đang để trạng thái PENDING, chưa gộp nhóm báo giá chuẩn.',
      `Máy serial ${ser} bị thiếu thông tin (${detail}). Thông số thực tế là gì?`);
  } else if (cat === 'Chưa xác định đủ nơi giữ máy') {
    addIssue('MACHINE', ser, 'UNCONFIRMED_LOCATION', 'HIGH', 'MÁY ĐANG Ở ĐÂU',
      `${cat}: ${detail}`,
      'Kiểm tra thực tế máy đang ở shop hay đã bán cho khách.',
      'Chưa khẳng định được nơi giữ hiện tại trong kho.',
      `Máy serial ${ser} gặp trạng thái "${detail}". Hiện máy đang ở đâu?`);
  } else if (cat === 'Thiếu RAM/SSD') {
    addIssue('ACTIVE_INVENTORY', ser, 'MISSING_RAM_SSD', 'MEDIUM', 'TỒN HIỆN TẠI',
      `${cat}: ${detail}`,
      'Kiểm tra vật lý RAM và SSD của máy để cập nhật cấu hình.',
      'Cấu hình máy đang hiển thị RAM/SSD là "Chưa rõ".',
      `Máy serial ${ser} đang thiếu thông số RAM/SSD. Cấu hình thực tế là bao nhiêu GB?`);
  } else if (cat === 'Serial không hợp lệ') {
    addIssue('SALES_ORDER', 'TXN-20260809-0044', 'INVALID_SERIAL_ZERO', 'HIGH', 'LỊCH SỬ BÁN',
      `${cat}: ${detail}`,
      'Giữ tách biệt ở lịch sử bán, bổ sung serial thực tế nếu tìm lại được hóa đơn.',
      'Không truy vết được vòng đời kho cho đơn TXN-20260809-0044.',
      'Đơn TXN-20260809-0044 đang ghi serial = "0". Serial thực tế của máy đã bán là gì?');
  }
}

for (const s of saleOnlyRows) {
  addIssue('SALES_ORDER', s['Serial'], 'SALE_WITHOUT_INVENTORY_CYCLE', 'MEDIUM', s['Giao dịch cuối'],
    `Serial ${s['Serial']} chỉ có giao dịch Sale (${s['Giao dịch cuối']}, ngày ${excelSerialToDate(s['Ngày bán cuối'])}), chưa có hồ sơ nhập/đóng kho.`,
    'Giữ lịch sử bán & bảo hành, không tạo phiếu nhập kho giả; kiểm tra lại sổ nhập cũ nếu cần.',
    'Không có trong 563 hồ sơ vòng đời kho.',
    `Serial ${s['Serial']} (đơn ${s['Giao dịch cuối']}) chưa có hồ sơ nhập kho. Có chứng từ nhập cũ không?`);
}

// 6 technical anomalies discovered during strict normalization
addIssue('VARIANT', 'BT-000272', 'INVALID_SCREEN_FIELD_CPU', 'LOW', 'CHUẨN HÓA BIẾN THỂ',
  'BT-000272 (Dell G15 Gaming G15 5520) có cột Màn hình ghi nhầm tên CPU "Core I5-12500H"; đã đặt screen_size=NULL.',
  'Cập nhật lại thông số kích thước màn hình chuẩn (ví dụ 15.6" FHD).',
  'Hiển thị thiếu thông số màn hình trên biến thể.',
  'Biến thể BT-000272 bị ghi nhầm CPU vào cột màn hình. Kích thước màn hình thực tế là gì?');

addIssue('VARIANT', 'BT-000290', 'INVALID_SCREEN_FIELD_TYPO', 'LOW', 'CHUẨN HÓA BIẾN THỂ',
  'BT-000290 (Acer Predator Helios Neo PHN16-71) có cột Màn hình ghi ký tự lỗi "v"; đã đặt screen_size=NULL.',
  'Cập nhật thông số màn hình chuẩn cho BT-000290.',
  'Hiển thị thiếu thông số màn hình trên biến thể.',
  'Biến thể BT-000290 có màn hình ghi "v". Thông số màn hình đúng là gì?');

addIssue('PLATFORM', 'DM-000110', 'MULTIPLE_NAMES_SAME_DM', 'LOW', 'CHUẨN HÓA BIẾN THỂ',
  'Mã dòng DM-000110 có 2 tên khác nhau: ASUS Vivobook 15X M3504YA - L1268W và Laptop Asus Vivobook 15X A1503ZA-L1139W (BT-000227).',
  'Xác nhận tách DM riêng cho A1503ZA-L1139W hoặc chuẩn hóa tên dòng.',
  'Hai model khác nhau đang dùng chung mã dòng DM-000110.',
  'DM-000110 đang chứa cả M3504YA và A1503ZA (BT-000227). Có cần tách riêng không?');

addIssue('VARIANT', 'BT-000087', 'DUPLICATE_VARIANT_SPEC', 'LOW', 'CHUẨN HÓA BIẾN THỂ',
  'BT-000087 (0 vòng) và BT-000088 (6 vòng) cùng DM-000067 và cùng thông số thiếu GPU; tạm giữ tách bằng hậu tố key.',
  'Xác nhận GPU của 2 biến thể để quyết định gộp hay giữ riêng.',
  'Hai mã biến thể giống thông số đang tồn tại song song.',
  'BT-000087 và BT-000088 có cùng thông số trên DM-000067. Có gộp về BT-000088 không?');

addIssue('SALES_ORDER', 'TXN-20260919-0228', 'POSSIBLE_SERIAL_TYPO_MATCH', 'MEDIUM', 'LỊCH SỬ BÁN',
  'Nghi lệch 1 ký tự serial giữa Sale và Kho: Sale ghi MR2L5QWY (TXN-20260919-0228) / NHQ5XSV001942037E43400 (TXN-20260831-0129) vs Kho ghi MP2L5QWY::1 / NHQ5XSV0019942037E43400::1. Không tự ghép theo quy tắc Sổ tay §03.',
  'Kiểm tra đối chiếu serial thực tế để xác nhận alias trước khi liên kết.',
  'Hai đơn Sale và 2 vòng đóng kho tương ứng chưa liên kết matched_cycle_id.',
  'Xác nhận giúp 2 cặp MR2L5QWY/MP2L5QWY và NHQ5XSV001942037E43400/NHQ5XSV0019942037E43400 có phải lỗi gõ nhầm 1 ký tự không?');

addIssue('CLOSED_CYCLE', '5BF1M63::2', 'WEB_SALE_WITHOUT_DATASALE', 'LOW', 'TXN-WEB-20261026-120400-3A240F',
  'Vòng đóng 5BF1M63::2 (TXN-WEB-20261026-120400-3A240F, khách Nỡ, ngày 2026-10-26) có ở GIAO DỊCH BÁN nhưng chưa có dòng tương ứng trong DATABASE_BÁN HÀNG.',
  'Kiểm tra lại sổ DATABASE_BÁN HÀNG ngày 26/10/2026 xem có bỏ sót ghi đơn bán máy 5BF1M63 không.',
  'Đơn vẫn có trong vòng đóng kho và tra cứu bảo hành, nhưng chưa có trong bảng doanh thu DATABASE_BÁN HÀNG.',
  'Giao dịch kho TXN-WEB-20261026-120400-3A240F (serial 5BF1M63, ngày 26/10/2026) có cần bổ sung vào sổ bán hàng không?');

assert(dataIssueList.length === 54, `Expected 54 data issues, got ${dataIssueList.length}`);

// ==================== 9. WRITE NORMALIZED JSON, MAPPINGS, DECISIONS, PENDING & SQL ====================
const normalizedBundle = {
  snapshotId: SNAPSHOT_ID,
  asofDate: SNAPSHOT_ASOF,
  sourceCapturedAt: SNAPSHOT_CAPTURED_AT,
  sourceHashes: { xlsx: xlsxHash, docx: docxHash },
  counts: {
    brands: idMapping.brands.length,
    modelLines: idMapping.modelLines.length,
    platforms: idMapping.platforms.length,
    variants: idMapping.variants.length,
    configs: idMapping.configs.length,
    serialRegistry: serialRegistryList.length,
    activeInventory: activeInventoryList.length,
    inspectionRequests: inspectionRequestList.length,
    closedCycles: closedCycleList.length,
    salesOrdersImported: salesOrderList.length,
    salesHistoryAllSourceRows: saleRows.length,
    crmCustomers: crmCustomerList.length,
    eventLogs: eventLogList.length,
    dataIssues: dataIssueList.length
  },
  brands: idMapping.brands,
  modelLines: idMapping.modelLines,
  platforms: idMapping.platforms,
  variants: idMapping.variants,
  configs: idMapping.configs,
  serialRegistry: serialRegistryList,
  activeInventory: activeInventoryList,
  inspectionRequests: inspectionRequestList,
  closedCycles: closedCycleList,
  salesOrders: salesOrderList,
  allSourceSalesRecords891: saleRows,
  evidenceCleaning425: cleanRows,
  crmCustomers: crmCustomerList
};

fs.writeFileSync(path.join(OUT_DIR, '01_normalized_data.json'), JSON.stringify(normalizedBundle, null, 2), 'utf8');
fs.writeFileSync(path.join(OUT_DIR, '03_id_mapping.json'), JSON.stringify(idMapping, null, 2), 'utf8');
fs.writeFileSync(path.join(OUT_DIR, '04_decision_log.json'), JSON.stringify(decisionLog, null, 2), 'utf8');
fs.writeFileSync(path.join(OUT_DIR, '05_pending_issues.json'), JSON.stringify(pendingIssues, null, 2), 'utf8');

// Generate SQL
const sql = [];
sql.push('-- ============================================================================');
sql.push(`-- QKShop Legacy Data Inheritance SQL (Snapshot ${SNAPSHOT_ASOF})`);
sql.push(`-- Source XLSX SHA256: ${xlsxHash}`);
sql.push(`-- Source DOCX SHA256: ${docxHash}`);
sql.push('-- Idempotent: safe to re-run without duplicating rows or distorting totals.');
sql.push('-- ============================================================================');
sql.push('SET NAMES utf8mb4;');
sql.push("SET time_zone = '+07:00';");
sql.push('SET FOREIGN_KEY_CHECKS = 1;');
sql.push('START TRANSACTION;');
sql.push('');

// 1. system_config
sql.push('-- 1. System Config (disable auto GSheet overwrite)');
for (const [k, v, desc] of [
  ['GSHEET_SYNC_ENABLED', 'false', 'Bật/Tắt đồng bộ Google Sheet tự động'],
  ['GSHEET_SYNC_INTERVAL_MINUTES', '360', 'Tần suất đồng bộ Google Sheet (phút)'],
  ['GSHEET_DONE_MARKER', 'Đã xuất kho', 'Ký hiệu đánh dấu đã xuất kho trên Sheet']
]) {
  sql.push(`INSERT INTO \`system_config\` (\`config_key\`, \`config_value\`, \`description\`, \`updated_at\`) VALUES (${sqlVal(k)}, ${sqlVal(v)}, ${sqlVal(desc)}, ${sqlVal(SNAPSHOT_CAPTURED_AT)}) ON DUPLICATE KEY UPDATE \`config_value\` = VALUES(\`config_value\`), \`description\` = VALUES(\`description\`), \`updated_at\` = VALUES(\`updated_at\`);`);
}
sql.push('');

// 2. cat_brands
sql.push(`-- 2. cat_brands (${idMapping.brands.length})`);
for (const b of idMapping.brands) {
  sql.push(`INSERT INTO \`cat_brands\` (\`active\`, \`brand_id\`, \`brand_key\`, \`brand_name\`, \`created_at\`, \`updated_at\`) VALUES (b'1', ${sqlVal(b.brandId)}, ${sqlVal(b.brandKey)}, ${sqlVal(b.brandName)}, ${sqlVal(SNAPSHOT_CAPTURED_AT)}, ${sqlVal(SNAPSHOT_CAPTURED_AT)}) ON DUPLICATE KEY UPDATE \`brand_name\` = VALUES(\`brand_name\`), \`updated_at\` = VALUES(\`updated_at\`);`);
}
sql.push('');

// 3. cat_model_lines
sql.push(`-- 3. cat_model_lines (${idMapping.modelLines.length})`);
for (const m of idMapping.modelLines) {
  sql.push(`INSERT INTO \`cat_model_lines\` (\`active\`, \`model_line_id\`, \`model_line_key\`, \`model_line_name\`, \`segment_code\`, \`brand_id\`, \`created_at\`, \`updated_at\`) VALUES (b'1', ${sqlVal(m.modelLineId)}, ${sqlVal(m.modelLineKey)}, ${sqlVal(m.modelLineName)}, ${sqlVal(m.segmentCode)}, ${sqlVal(m.brandId)}, ${sqlVal(SNAPSHOT_CAPTURED_AT)}, ${sqlVal(SNAPSHOT_CAPTURED_AT)}) ON DUPLICATE KEY UPDATE \`model_line_name\` = VALUES(\`model_line_name\`), \`segment_code\` = VALUES(\`segment_code\`), \`updated_at\` = VALUES(\`updated_at\`);`);
}
sql.push('');

// 4. cat_platforms
sql.push(`-- 4. cat_platforms (${idMapping.platforms.length})`);
for (const p of idMapping.platforms) {
  sql.push(`INSERT INTO \`cat_platforms\` (\`active\`, \`approval_status\`, \`display_name\`, \`platform_code\`, \`platform_id\`, \`platform_key\`, \`model_line_id\`, \`created_at\`, \`updated_at\`) VALUES (b'1', 'APPROVED', ${sqlVal(p.displayName)}, ${sqlVal(p.platformCode)}, ${sqlVal(p.platformId)}, ${sqlVal(p.platformKey)}, ${sqlVal(p.modelLineId)}, ${sqlVal(SNAPSHOT_CAPTURED_AT)}, ${sqlVal(SNAPSHOT_CAPTURED_AT)}) ON DUPLICATE KEY UPDATE \`display_name\` = VALUES(\`display_name\`), \`platform_code\` = VALUES(\`platform_code\`), \`platform_key\` = VALUES(\`platform_key\`), \`updated_at\` = VALUES(\`updated_at\`);`);
}
sql.push('');

// 5. cat_variants
sql.push(`-- 5. cat_variants (${idMapping.variants.length})`);
for (const v of idMapping.variants) {
  sql.push(`INSERT INTO \`cat_variants\` (\`active\`, \`approval_status\`, \`cpu_code\`, \`gpu_code\`, \`screen_size\`, \`touch_flag\`, \`variant_id\`, \`variant_key\`, \`variant_name\`, \`platform_id\`, \`created_at\`, \`updated_at\`) VALUES (b'1', ${sqlVal(v.approvalStatus)}, ${sqlVal(v.cpuCode)}, ${sqlVal(v.gpuCode)}, ${sqlVal(v.screenSize)}, ${sqlVal(v.touchFlag)}, ${sqlVal(v.variantId)}, ${sqlVal(v.variantKey)}, ${sqlVal(v.variantName)}, ${sqlVal(v.platformId)}, ${sqlVal(SNAPSHOT_CAPTURED_AT)}, ${sqlVal(SNAPSHOT_CAPTURED_AT)}) ON DUPLICATE KEY UPDATE \`approval_status\` = VALUES(\`approval_status\`), \`cpu_code\` = VALUES(\`cpu_code\`), \`gpu_code\` = VALUES(\`gpu_code\`), \`screen_size\` = VALUES(\`screen_size\`), \`touch_flag\` = VALUES(\`touch_flag\`), \`variant_key\` = VALUES(\`variant_key\`), \`variant_name\` = VALUES(\`variant_name\`), \`updated_at\` = VALUES(\`updated_at\`);`);
}
sql.push('');

// 6. cat_configs
sql.push(`-- 6. cat_configs (${idMapping.configs.length})`);
for (const c of idMapping.configs) {
  sql.push(`INSERT INTO \`cat_configs\` (\`active\`, \`config_id\`, \`config_key\`, \`default_sale_price\`, \`display_name\`, \`ram_code\`, \`ssd_code\`, \`variant_id\`, \`created_at\`, \`updated_at\`) VALUES (b'1', ${sqlVal(c.configId)}, ${sqlVal(c.configKey)}, ${sqlVal(c.defaultSalePrice)}, ${sqlVal(c.displayName)}, ${sqlVal(c.ramCode)}, ${sqlVal(c.ssdCode)}, ${sqlVal(c.variantId)}, ${sqlVal(SNAPSHOT_CAPTURED_AT)}, ${sqlVal(SNAPSHOT_CAPTURED_AT)}) ON DUPLICATE KEY UPDATE \`default_sale_price\` = VALUES(\`default_sale_price\`), \`display_name\` = VALUES(\`display_name\`), \`updated_at\` = VALUES(\`updated_at\`);`);
}
sql.push('');

// 7. serial_registry
sql.push(`-- 7. serial_registry (${serialRegistryList.length})`);
for (const sr of serialRegistryList) {
  const cfgLookup = `(SELECT \`id\` FROM \`cat_configs\` WHERE \`config_id\` = ${sqlVal(idMapping.configs.find((c) => c.configKey === sr.currentConfigKey).configId)})`;
  sql.push(`INSERT INTO \`serial_registry\` (\`brand_id\`, \`current_cycle_id\`, \`current_state\`, \`first_seen_at\`, \`last_event_id\`, \`serial_display\`, \`serial_key\`, \`updated_at\`, \`current_config_id\`) VALUES (${sqlVal(sr.brandId)}, ${sqlVal(sr.currentCycleId)}, ${sqlVal(sr.currentState)}, ${sqlVal(sr.firstSeenAt)}, ${sqlVal(sr.lastEventId)}, ${sqlVal(sr.serialDisplay)}, ${sqlVal(sr.serialKey)}, ${sqlVal(SNAPSHOT_CAPTURED_AT)}, ${cfgLookup}) ON DUPLICATE KEY UPDATE \`brand_id\` = VALUES(\`brand_id\`), \`current_cycle_id\` = VALUES(\`current_cycle_id\`), \`current_state\` = VALUES(\`current_state\`), \`last_event_id\` = VALUES(\`last_event_id\`), \`current_config_id\` = VALUES(\`current_config_id\`), \`updated_at\` = VALUES(\`updated_at\`);`);
}
sql.push('');

// 8. active_inventory
sql.push(`-- 8. active_inventory (${activeInventoryList.length})`);
for (const ai of activeInventoryList) {
  const cfgLookup = `(SELECT \`id\` FROM \`cat_configs\` WHERE \`config_id\` = ${sqlVal(ai.configId)})`;
  sql.push(`INSERT INTO \`active_inventory\` (\`batch_id\`, \`created_at\`, \`cycle_id\`, \`intake_at\`, \`intake_reference\`, \`intake_type\`, \`last_paused_at\`, \`note\`, \`paused_days\`, \`ready_at\`, \`sale_price\`, \`serial_key\`, \`source_model_text\`, \`state\`, \`updated_at\`, \`config_id\`, \`warranty_expiry\`, \`warranty_period\`) VALUES (NULL, ${sqlVal(ai.intakeAt)}, ${sqlVal(ai.cycleId)}, ${sqlVal(ai.intakeAt)}, ${sqlVal(ai.intakeReference)}, ${sqlVal(ai.intakeType)}, ${sqlVal(ai.lastPausedAt)}, ${sqlVal(ai.note)}, ${sqlVal(ai.pausedDays)}, ${sqlVal(ai.readyAt)}, ${sqlVal(ai.salePrice)}, ${sqlVal(ai.serialKey)}, ${sqlVal(ai.sourceModelText)}, ${sqlVal(ai.state)}, ${sqlVal(SNAPSHOT_CAPTURED_AT)}, ${cfgLookup}, NULL, NULL) ON DUPLICATE KEY UPDATE \`state\` = VALUES(\`state\`), \`sale_price\` = VALUES(\`sale_price\`), \`note\` = VALUES(\`note\`), \`config_id\` = VALUES(\`config_id\`), \`updated_at\` = VALUES(\`updated_at\`);`);
}
sql.push('');

// 9. inspection_requests
sql.push(`-- 9. inspection_requests (${inspectionRequestList.length})`);
for (const ir of inspectionRequestList) {
  sql.push(`INSERT INTO \`inspection_requests\` (\`assigned_to\`, \`completed_at\`, \`created_at\`, \`cycle_id\`, \`inspection_request_id\`, \`note\`, \`progress_notes\`, \`reason\`, \`request_type\`, \`required_data_complete\`, \`serial_key\`, \`started_at\`, \`status\`, \`updated_at\`) VALUES (NULL, NULL, ${sqlVal(ir.createdAt)}, ${sqlVal(ir.cycleId)}, ${sqlVal(ir.inspectionRequestId)}, ${sqlVal(ir.note)}, NULL, ${sqlVal(ir.reason)}, ${sqlVal(ir.requestType)}, b'0', ${sqlVal(ir.serialKey)}, NULL, ${sqlVal(ir.status)}, ${sqlVal(ir.updatedAt)}) ON DUPLICATE KEY UPDATE \`reason\` = VALUES(\`reason\`), \`note\` = VALUES(\`note\`), \`status\` = VALUES(\`status\`), \`updated_at\` = VALUES(\`updated_at\`);`);
}
sql.push('');

// 10. closed_cycles
sql.push(`-- 10. closed_cycles (${closedCycleList.length})`);
for (const cc of closedCycleList) {
  const cfgLookup = `(SELECT \`id\` FROM \`cat_configs\` WHERE \`config_id\` = ${sqlVal(cc.configId)})`;
  sql.push(`INSERT INTO \`closed_cycles\` (\`close_event_id\`, \`close_reason\`, \`close_type\`, \`closed_at\`, \`closed_by\`, \`cod_amount\`, \`created_at\`, \`customer_name\`, \`customer_phone\`, \`cycle_id\`, \`delivery_date\`, \`deposit_amount\`, \`discount\`, \`gross_revenue\`, \`intake_at\`, \`intake_type\`, \`is_delivered\`, \`is_shipping\`, \`paused_days\`, \`payment_status\`, \`product_full_name\`, \`product_summary\`, \`ready_at\`, \`sale_date\`, \`sale_note\`, \`sale_price_snapshot\`, \`serial_key\`, \`source_model_text\`, \`source_reference\`, \`warranty_expiry\`, \`warranty_period\`, \`config_id\`) VALUES (${sqlVal(cc.closeEventId)}, ${sqlVal(cc.closeReason)}, ${sqlVal(cc.closeType)}, ${sqlVal(cc.closedAt)}, ${sqlVal(cc.closedBy)}, 0, ${sqlVal(cc.closedAt)}, ${sqlVal(cc.customerName)}, ${sqlVal(cc.customerPhone)}, ${sqlVal(cc.cycleId)}, ${sqlVal(cc.deliveryDate)}, 0, ${sqlVal(cc.discount)}, ${sqlVal(cc.grossRevenue)}, ${sqlVal(cc.intakeAt)}, NULL, ${cc.isDelivered ? "b'1'" : "b'0'"}, b'0', 0, ${sqlVal(cc.paymentStatus)}, ${sqlVal(cc.productFullName)}, ${sqlVal(cc.productSummary)}, ${sqlVal(cc.readyAt)}, ${sqlVal(cc.saleDate)}, ${sqlVal(cc.saleNote)}, ${sqlVal(cc.salePriceSnapshot)}, ${sqlVal(cc.serialKey)}, ${sqlVal(cc.sourceModelText)}, ${sqlVal(cc.sourceReference)}, ${sqlVal(cc.warrantyExpiry)}, ${sqlVal(cc.warrantyPeriod)}, ${cfgLookup}) ON DUPLICATE KEY UPDATE \`close_reason\` = VALUES(\`close_reason\`), \`sale_note\` = VALUES(\`sale_note\`), \`customer_name\` = VALUES(\`customer_name\`), \`customer_phone\` = VALUES(\`customer_phone\`), \`config_id\` = VALUES(\`config_id\`), \`warranty_period\` = VALUES(\`warranty_period\`), \`warranty_expiry\` = VALUES(\`warranty_expiry\`);`);
}
sql.push('');

// 11. crm_customers
sql.push(`-- 11. crm_customers (${crmCustomerList.length})`);
for (const c of crmCustomerList) {
  sql.push(`INSERT INTO \`crm_customers\` (\`created_at\`, \`customer_type\`, \`first_order_at\`, \`full_name\`, \`last_order_at\`, \`phone_normalized\`, \`total_orders\`, \`total_spent\`, \`updated_at\`) VALUES (${sqlVal(SNAPSHOT_CAPTURED_AT)}, ${sqlVal(c.customerType)}, ${sqlVal(c.firstOrderAt)}, ${sqlVal(c.fullName)}, ${sqlVal(c.lastOrderAt)}, ${sqlVal(c.phoneNormalized)}, ${sqlVal(c.totalOrders)}, ${sqlVal(c.totalSpent)}, ${sqlVal(SNAPSHOT_CAPTURED_AT)}) ON DUPLICATE KEY UPDATE \`customer_type\` = VALUES(\`customer_type\`), \`first_order_at\` = VALUES(\`first_order_at\`), \`full_name\` = VALUES(\`full_name\`), \`last_order_at\` = VALUES(\`last_order_at\`), \`total_orders\` = VALUES(\`total_orders\`), \`total_spent\` = VALUES(\`total_spent\`), \`updated_at\` = VALUES(\`updated_at\`);`);
}
sql.push('');

// 12. sales_orders
sql.push(`-- 12. sales_orders (${salesOrderList.length} from DATABASE_BÁN HÀNG)`);
for (const so of salesOrderList) {
  sql.push(`INSERT INTO \`sales_orders\` (\`transaction_id\`, \`sale_date\`, \`month_date\`, \`customer_name\`, \`customer_phone\`, \`customer_type\`, \`first_source\`, \`second_source\`, \`last_source\`, \`normalized_source\`, \`inbox_type\`, \`is_student\`, \`order_status\`, \`payment_status\`, \`product_name\`, \`brand\`, \`series\`, \`segment\`, \`model_name\`, \`config_summary\`, \`warranty_period\`, \`warranty_expiry\`, \`is_shipping\`, \`is_delivered\`, \`delivery_date\`, \`deposit_amount\`, \`cod_amount\`, \`gross_revenue\`, \`discount\`, \`net_revenue\`, \`data_quality_status\`, \`imported_at\`, \`note\`, \`serial_keys\`, \`matched_cycle_id\`, \`origin\`, \`order_category\`, \`care_status\`, \`care_count\`, \`created_at\`, \`updated_at\`) VALUES (${sqlVal(so.transactionId)}, ${sqlVal(so.saleDate)}, ${sqlVal(so.monthDate)}, ${sqlVal(so.customerName)}, ${sqlVal(so.customerPhone)}, ${sqlVal(so.customerType)}, ${sqlVal(so.firstSource)}, ${sqlVal(so.secondSource)}, ${sqlVal(so.lastSource)}, ${sqlVal(so.normalizedSource)}, ${sqlVal(so.inboxType)}, b'0', ${sqlVal(so.orderStatus)}, ${sqlVal(so.paymentStatus)}, ${sqlVal(so.productName)}, ${sqlVal(so.brand)}, ${sqlVal(so.series)}, ${sqlVal(so.segment)}, ${sqlVal(so.modelName)}, ${sqlVal(so.configSummary)}, ${sqlVal(so.warrantyPeriod)}, ${sqlVal(so.warrantyExpiry)}, b'0', ${so.isDelivered ? "b'1'" : "b'0'"}, ${sqlVal(so.deliveryDate)}, 0, 0, ${sqlVal(so.grossRevenue)}, ${sqlVal(so.discount)}, ${sqlVal(so.netRevenue)}, ${sqlVal(so.dataQualityStatus)}, ${sqlVal(so.importedAt)}, ${sqlVal(so.note)}, ${sqlVal(so.serialKeys)}, ${sqlVal(so.matchedCycleId)}, ${sqlVal(so.origin)}, ${sqlVal(so.orderCategory)}, ${sqlVal(so.careStatus)}, ${sqlVal(so.careCount)}, ${sqlVal(SNAPSHOT_CAPTURED_AT)}, ${sqlVal(SNAPSHOT_CAPTURED_AT)}) ON DUPLICATE KEY UPDATE \`serial_keys\` = VALUES(\`serial_keys\`), \`matched_cycle_id\` = VALUES(\`matched_cycle_id\`), \`data_quality_status\` = VALUES(\`data_quality_status\`), \`note\` = VALUES(\`note\`), \`care_status\` = VALUES(\`care_status\`), \`warranty_expiry\` = VALUES(\`warranty_expiry\`), \`updated_at\` = VALUES(\`updated_at\`);`);
}
sql.push('');

// Link sales_orders.crm_customer_id for exact 10-digit valid phones only
sql.push('-- 13. Link sales_orders.crm_customer_id for valid 10-digit phones');
sql.push('UPDATE `sales_orders` so JOIN `crm_customers` c ON so.`customer_phone` = c.`phone_normalized` SET so.`crm_customer_id` = c.`id` WHERE so.`crm_customer_id` IS NULL OR so.`crm_customer_id` <> c.`id`;');
sql.push('');

// 14. event_log
sql.push(`-- 14. event_log (${eventLogList.length})`);
for (const ev of eventLogList) {
  sql.push(`INSERT IGNORE INTO \`event_log\` (\`actor\`, \`after_snapshot\`, \`before_snapshot\`, \`cycle_id\`, \`entity_id\`, \`entity_type\`, \`event_at\`, \`event_id\`, \`event_type\`, \`idempotency_key\`, \`notes\`, \`serial_key\`, \`source_reference\`, \`source_type\`) VALUES (${sqlVal(ev.actor)}, ${sqlVal(ev.afterSnapshot)}, NULL, ${sqlVal(ev.cycleId)}, ${sqlVal(ev.entityId)}, ${sqlVal(ev.entityType)}, ${sqlVal(ev.eventAt)}, ${sqlVal(ev.eventId)}, ${sqlVal(ev.eventType)}, ${sqlVal(ev.idempotencyKey)}, ${sqlVal(ev.notes)}, ${sqlVal(ev.serialKey)}, ${sqlVal(ev.sourceReference)}, ${sqlVal(ev.sourceType)});`);
}
sql.push('');

// 15. data_issues
sql.push(`-- 15. data_issues (${dataIssueList.length})`);
for (const di of dataIssueList) {
  sql.push(`INSERT INTO \`data_issues\` (\`attempt_count\`, \`created_at\`, \`entity_id\`, \`entity_type\`, \`first_seen_at\`, \`issue_fingerprint\`, \`issue_id\`, \`issue_type\`, \`last_seen_at\`, \`message\`, \`resolved_at\`, \`severity\`, \`source_reference\`, \`status\`, \`suggested_action\`, \`updated_at\`) VALUES (0, ${sqlVal(SNAPSHOT_CAPTURED_AT)}, ${sqlVal(di.entityId)}, ${sqlVal(di.entityType)}, ${sqlVal(di.firstSeenAt)}, ${sqlVal(di.issueFingerprint)}, ${sqlVal(di.issueId)}, ${sqlVal(di.issueType)}, ${sqlVal(di.lastSeenAt)}, ${sqlVal(di.message)}, NULL, ${sqlVal(di.severity)}, ${sqlVal(di.sourceReference)}, ${sqlVal(di.status)}, ${sqlVal(di.suggestedAction)}, ${sqlVal(SNAPSHOT_CAPTURED_AT)}) ON DUPLICATE KEY UPDATE \`last_seen_at\` = VALUES(\`last_seen_at\`), \`message\` = VALUES(\`message\`), \`updated_at\` = VALUES(\`updated_at\`);`);
}
sql.push('');
sql.push('COMMIT;');

fs.writeFileSync(path.join(OUT_DIR, '02_import_qkshop_20261201.sql'), sql.join('\n'), 'utf8');

console.log(JSON.stringify(normalizedBundle.counts, null, 2));
console.log('SQL lines:', sql.length);
console.log('Decision log entries:', decisionLog.length);
console.log('Pending issues entries:', pendingIssues.length);
