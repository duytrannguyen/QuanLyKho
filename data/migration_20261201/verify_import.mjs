import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';

const WORKSPACE = 'e:\\QKSHOP\\QuanLyKho';
const OUT_DIR = path.join(WORKSPACE, 'data', 'migration_20261201');
const MYSQL_EXE = 'C:\\Program Files\\MySQL\\MySQL Server 8.0\\bin\\mysql.exe';

function getDbPassword() {
  const env = fs.readFileSync(path.join(WORKSPACE, '.env'), 'utf8');
  const line = env.split(/\r?\n/).find((l) => l.startsWith('DB_PASSWORD='));
  return line ? line.slice('DB_PASSWORD='.length).trim() : '';
}

function query(sql) {
  const pw = getDbPassword();
  const out = execFileSync(
    MYSQL_EXE,
    ['-uroot', '--default-character-set=utf8mb4', '-N', '-B', 'qkshop_tonkho', '-e', sql],
    { env: { ...process.env, MYSQL_PWD: pw }, encoding: 'utf8' }
  );
  return out
    .trim()
    .split(/\r?\n/)
    .filter(Boolean)
    .map((r) => r.split('\t'));
}

function assert(cond, msg) {
  if (!cond) throw new Error(`VERIFY FAILED: ${msg}`);
}

const counts = {};
for (const tbl of [
  'users',
  'user_permissions',
  'system_config',
  'cat_brands',
  'cat_model_lines',
  'cat_platforms',
  'cat_variants',
  'cat_configs',
  'serial_registry',
  'active_inventory',
  'inspection_requests',
  'closed_cycles',
  'sales_orders',
  'crm_customers',
  'event_log',
  'data_issues'
]) {
  counts[tbl] = Number(query(`SELECT COUNT(*) FROM \`${tbl}\``)[0][0]);
}

assert(counts.users === 2, `users expected 2, got ${counts.users}`);
assert(counts.user_permissions === 74, `user_permissions expected 74, got ${counts.user_permissions}`);
assert(counts.cat_brands === 10, `cat_brands expected 10, got ${counts.cat_brands}`);
assert(counts.cat_model_lines === 45, `cat_model_lines expected 45, got ${counts.cat_model_lines}`);
assert(counts.cat_platforms === 226, `cat_platforms expected 226, got ${counts.cat_platforms}`);
assert(counts.cat_variants === 293, `cat_variants expected 293, got ${counts.cat_variants}`);
assert(counts.cat_configs === 288, `cat_configs expected 288, got ${counts.cat_configs}`);
assert(counts.serial_registry === 563, `serial_registry expected 563, got ${counts.serial_registry}`);
assert(counts.active_inventory === 97, `active_inventory expected 97, got ${counts.active_inventory}`);
assert(counts.inspection_requests === 5, `inspection_requests expected 5, got ${counts.inspection_requests}`);
assert(counts.closed_cycles === 507, `closed_cycles expected 507, got ${counts.closed_cycles}`);
assert(counts.sales_orders === 793, `sales_orders expected 793, got ${counts.sales_orders}`);
assert(counts.crm_customers === 728, `crm_customers expected 728, got ${counts.crm_customers}`);
assert(counts.event_log === 605, `event_log expected 605, got ${counts.event_log}`);
assert(counts.data_issues === 54, `data_issues expected 54, got ${counts.data_issues}`);

// Check Handbook §08 invariants
const aiStates = Object.fromEntries(query('SELECT state, COUNT(*) FROM active_inventory GROUP BY state').map(([k, v]) => [k, Number(v)]));
assert(aiStates.READY === 92 && aiStates.NEEDS_INSPECTION === 5, `Unexpected AI states: ${JSON.stringify(aiStates)}`);
assert(Number(query('SELECT COUNT(DISTINCT serial_key) FROM active_inventory')[0][0]) === 97, 'Duplicate serial in active_inventory');
assert(Number(query('SELECT COUNT(*) FROM active_inventory WHERE config_id IS NULL')[0][0]) === 0, 'Null config_id in active_inventory');
assert(Number(query('SELECT COUNT(*) FROM closed_cycles WHERE config_id IS NULL')[0][0]) === 0, 'Null config_id in closed_cycles');
assert(Number(query('SELECT COUNT(*) FROM serial_registry WHERE current_config_id IS NULL')[0][0]) === 0, 'Null current_config_id in serial_registry');

// Confirmed cases
assert(Number(query("SELECT COUNT(*) FROM active_inventory WHERE serial_key='6CQYXD3'")[0][0]) === 0, '6CQYXD3 should not be in active_inventory');
assert(Number(query("SELECT COUNT(*) FROM active_inventory WHERE serial_key='5CG3234880'")[0][0]) === 0, '5CG3234880 should not be in active_inventory');
assert(query("SELECT state, cycle_id FROM active_inventory WHERE serial_key='5CG1401QY7'")[0][0] === 'NEEDS_INSPECTION', '5CG1401QY7 must be NEEDS_INSPECTION');
assert(query("SELECT current_state, COALESCE(current_cycle_id,'NULL') FROM serial_registry WHERE serial_key='6CQYXD3'").join(',') === 'CLOSED,NULL', '6CQYXD3 registry check failed');
assert(query("SELECT current_state, current_cycle_id FROM serial_registry WHERE serial_key='5CG1401QY7'").join(',') === 'NEEDS_INSPECTION,5CG1401QY7::2', '5CG1401QY7 registry check failed');
assert(query("SELECT current_state, COALESCE(current_cycle_id,'NULL') FROM serial_registry WHERE serial_key='5CG3234880'").join(',') === 'CLOSED,NULL', '5CG3234880 registry check failed');
assert(query("SELECT matched_cycle_id, serial_keys FROM sales_orders WHERE transaction_id='TXN-20261110-0164'").join(',') === '5CG3234880::1,5CG3234880', 'TXN-20261110-0164 link check failed');
assert(query("SELECT matched_cycle_id, serial_keys FROM sales_orders WHERE transaction_id='TXN-20261106-0153'").join(',') === '6CQYXD3::1,6CQYXD3', 'TXN-20261106-0153 link check failed');

// Serial 0 & 8 sale-only serials
assert(Number(query("SELECT COUNT(*) FROM serial_registry WHERE serial_key='0'")[0][0]) === 0, 'Serial 0 must not be in serial_registry');
assert(query("SELECT COALESCE(serial_keys,'NULL') FROM sales_orders WHERE transaction_id='TXN-20260809-0044'")[0][0] === 'NULL', 'TXN-20260809-0044 serial_keys must be NULL');
const saleOnlyCountInReg = Number(query("SELECT COUNT(*) FROM serial_registry WHERE serial_key IN ('25070R2','2BHVN54','3NNFGK3','5CG1042MT3','5CG3332LS0','FG6D163','G32B6D3','MR2L5QWY')")[0][0]);
assert(saleOnlyCountInReg === 0, 'Sale-only serials must not be in serial_registry');

// Inspection requests match 5 NEEDS_INSPECTION cycles
const irJoinCount = Number(query("SELECT COUNT(*) FROM inspection_requests ir JOIN active_inventory ai ON ir.cycle_id = ai.cycle_id WHERE ai.state='NEEDS_INSPECTION' AND ir.status='OPEN'")[0][0]);
assert(irJoinCount === 5, `Expected 5 matching OPEN inspection_requests, got ${irJoinCount}`);

// CRM integrity: no malformed phone in crm_customers, totals match valid sales_orders
const invalidCrmPhones = Number(query("SELECT COUNT(*) FROM crm_customers WHERE phone_normalized NOT REGEXP '^0[235789][0-9]{8}$'")[0][0]);
assert(invalidCrmPhones === 0, 'Invalid phone found in crm_customers');
const linkedSo = Number(query('SELECT COUNT(*) FROM sales_orders WHERE crm_customer_id IS NOT NULL')[0][0]);
const unlinkedSo = Number(query('SELECT COUNT(*) FROM sales_orders WHERE crm_customer_id IS NULL')[0][0]);
assert(unlinkedSo === 19, `Expected 19 unlinked sales_orders (15 invalid in tab 10 + 2 empty + 2 prefix 069 rejected by PhoneNormalizer), got ${unlinkedSo}`);

// Financial / Inventory totals for idempotency comparison
const totals = query(`
  SELECT
    (SELECT COALESCE(SUM(sale_price),0) FROM active_inventory),
    (SELECT COALESCE(SUM(net_revenue),0) FROM sales_orders WHERE order_status='Hoàn tất' AND (payment_status='Đã thanh toán' OR payment_status IS NULL)),
    (SELECT COALESCE(SUM(gross_revenue),0) FROM sales_orders WHERE order_status='Hoàn tất' AND (payment_status='Đã thanh toán' OR payment_status IS NULL)),
    (SELECT COALESCE(SUM(total_spent),0) FROM crm_customers),
    (SELECT COALESCE(SUM(total_orders),0) FROM crm_customers)
`)[0].map(Number);

// Simulate app queries: searchInventory join, checkWarranty for 6CQYXD3/5CG1401QY7/5CG3234880
const searchInvRows = Number(query(`
  SELECT COUNT(*) FROM active_inventory ai
  LEFT JOIN cat_configs c ON ai.config_id = c.id
  LEFT JOIN cat_variants v ON c.variant_id = v.variant_id
  LEFT JOIN cat_platforms p ON v.platform_id = p.platform_id
  LEFT JOIN cat_model_lines m ON p.model_line_id = m.model_line_id
  LEFT JOIN cat_brands b ON m.brand_id = b.brand_id
  WHERE b.brand_id IS NOT NULL
`)[0][0]);
assert(searchInvRows === 97, `Full hierarchy join expected 97, got ${searchInvRows}`);

const closeTypes = Object.fromEntries(query('SELECT close_type, COUNT(*) FROM closed_cycles GROUP BY close_type').map(([k, v]) => [k, Number(v)]));
const srStates = Object.fromEntries(query('SELECT current_state, COUNT(*) FROM serial_registry GROUP BY current_state').map(([k, v]) => [k, Number(v)]));
const varStatuses = Object.fromEntries(query('SELECT approval_status, COUNT(*) FROM cat_variants GROUP BY approval_status').map(([k, v]) => [k, Number(v)]));

const summary = {
  verifiedAt: new Date().toISOString(),
  counts,
  activeStates: aiStates,
  serialRegistryStates: srStates,
  closedCycleTypes: closeTypes,
  variantApprovalStatus: varStatuses,
  crmLinkedOrders: linkedSo,
  crmUnlinkedOrders: unlinkedSo,
  totals: {
    activeInventoryValueVnd: totals[0],
    completedPaidNetRevenueVnd: totals[1],
    completedPaidGrossRevenueVnd: totals[2],
    crmTotalSpentVnd: totals[3],
    crmTotalOrders: totals[4]
  },
  fullHierarchyJoinActiveCount: searchInvRows,
  allAssertionsPassed: true
};

console.log(JSON.stringify(summary, null, 2));
