import { useEffect, useMemo, useState } from 'react';
import { FileSpreadsheet, X, SquareCheck, Square, Calendar, Filter, Columns3, AlertCircle } from 'lucide-react';
import { docLoiTaiFile } from '../../utils/taiFile';

const pad = (n) => String(n).padStart(2, '0');
const toIso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Tính khoảng ngày theo mốc nhanh. */
const tinhKhoangNgay = (preset) => {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  switch (preset) {
    case 'TODAY':
      return { from: toIso(today), to: toIso(today) };
    case 'LAST_7_DAYS':
      return { from: toIso(new Date(today.getTime() - 6 * 86400000)), to: toIso(today) };
    case 'LAST_30_DAYS':
      return { from: toIso(new Date(today.getTime() - 29 * 86400000)), to: toIso(today) };
    case 'THIS_MONTH':
      return { from: toIso(new Date(today.getFullYear(), today.getMonth(), 1)), to: toIso(today) };
    case 'LAST_MONTH':
      return {
        from: toIso(new Date(today.getFullYear(), today.getMonth() - 1, 1)),
        to: toIso(new Date(today.getFullYear(), today.getMonth(), 0)),
      };
    case 'THIS_YEAR':
      return { from: toIso(new Date(today.getFullYear(), 0, 1)), to: toIso(today) };
    default:
      return { from: '', to: '' };
  }
};

const MOC_THOI_GIAN = [
  { value: 'ALL', label: 'Tất cả' },
  { value: 'TODAY', label: 'Hôm nay' },
  { value: 'LAST_7_DAYS', label: '7 ngày' },
  { value: 'LAST_30_DAYS', label: '30 ngày' },
  { value: 'THIS_MONTH', label: 'Tháng này' },
  { value: 'LAST_MONTH', label: 'Tháng trước' },
  { value: 'THIS_YEAR', label: 'Năm nay' },
  { value: 'CUSTOM', label: 'Tùy chọn' },
];

/**
 * Modal tùy chọn xuất Excel dùng chung.
 *
 * @param {object}   props
 * @param {boolean}  props.isOpen
 * @param {Function} props.onClose
 * @param {string}   props.title          Tiêu đề modal
 * @param {string}   props.storageKey     Khóa lưu lựa chọn cột trong localStorage
 * @param {Array}    props.columns        [{ key, label }]
 * @param {Array}    [props.filters]      [{ name, label, options: [{ value, label }] }]
 * @param {object}   [props.initialFilters] Giá trị bộ lọc mặc định (thường là bộ lọc đang áp dụng trên trang)
 * @param {object|false} [props.dateConfig] { fields?: [{ value, label }], presets?: string[], required?: boolean, defaultPreset?: string } hoặc false để ẩn
 * @param {string}   [props.note]         Ghi chú hiển thị phía dưới
 * @param {Function} props.onExport       async ({ columns, filters, from, to, dateField }) => void
 */
export default function ModalTuyChonXuatExcel({
  isOpen,
  onClose,
  title = 'Tùy chọn xuất Excel',
  storageKey,
  columns,
  filters = [],
  initialFilters = {},
  dateConfig = {},
  note,
  onExport,
}) {
  const allKeys = useMemo(() => columns.map((c) => c.key), [columns]);
  const [selected, setSelected] = useState(allKeys);
  const [filterValues, setFilterValues] = useState(initialFilters);
  const [preset, setPreset] = useState('ALL');
  const [range, setRange] = useState({ from: '', to: '' });
  const [dateField, setDateField] = useState('');
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');

  const presets = dateConfig
    ? MOC_THOI_GIAN.filter((p) => !dateConfig.presets || dateConfig.presets.includes(p.value))
    : [];

  // Khởi tạo lại mỗi lần mở modal
  useEffect(() => {
    if (!isOpen) return;
    let saved = null;
    try {
      saved = JSON.parse(localStorage.getItem(`xuatExcel:${storageKey}`) || 'null');
    } catch {
      saved = null;
    }
    const valid = Array.isArray(saved) ? saved.filter((k) => allKeys.includes(k)) : [];
    setSelected(valid.length ? valid : allKeys);
    setFilterValues(initialFilters);
    const start = dateConfig?.defaultPreset || 'ALL';
    setPreset(start);
    setRange(tinhKhoangNgay(start));
    setDateField(dateConfig?.fields?.[0]?.value || '');
    setError('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  if (!isOpen) return null;

  const toggleColumn = (key) =>
    setSelected((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));

  const changePreset = (value) => {
    setPreset(value);
    if (value !== 'CUSTOM') setRange(tinhKhoangNgay(value));
  };

  const handleExport = async () => {
    setError('');
    if (selected.length === 0) {
      setError('Vui lòng chọn ít nhất 1 cột để xuất.');
      return;
    }
    if (range.from && range.to && range.from > range.to) {
      setError('Ngày bắt đầu không được lớn hơn ngày kết thúc.');
      return;
    }
    if (dateConfig?.required && (!range.from || !range.to)) {
      setError('Vui lòng chọn đầy đủ khoảng thời gian.');
      return;
    }
    setExporting(true);
    try {
      localStorage.setItem(`xuatExcel:${storageKey}`, JSON.stringify(selected));
      const orderedColumns = allKeys.filter((k) => selected.includes(k));
      await onExport({
        columns: orderedColumns.length === allKeys.length ? '' : orderedColumns.join(','),
        filters: filterValues,
        from: range.from || undefined,
        to: range.to || undefined,
        dateField: dateField || undefined,
        preset,
      });
      onClose();
    } catch (err) {
      setError(await docLoiTaiFile(err));
    } finally {
      setExporting(false);
    }
  };

  return (
    <div
      className="modal fade show d-block"
      style={{ backgroundColor: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(3px)', zIndex: 1080 }}
      tabIndex="-1"
      role="dialog"
      aria-modal="true"
    >
      <div className="modal-dialog modal-lg modal-dialog-centered modal-dialog-scrollable">
        <div className="modal-content border-0 shadow-lg" style={{ borderRadius: '16px' }}>
          <div className="modal-header border-bottom px-4 py-3">
            <h5 className="modal-title fw-bold d-flex align-items-center gap-2 m-0">
              <FileSpreadsheet size={22} className="text-success" /> {title}
            </h5>
            <button type="button" className="btn btn-sm btn-light rounded-circle" onClick={onClose} disabled={exporting} aria-label="Đóng">
              <X size={18} />
            </button>
          </div>

          <div className="modal-body px-4 py-3">
            {(filters.length > 0 || dateConfig) && (
              <div className="mb-4">
                <div className="fw-semibold mb-2 d-flex align-items-center gap-2">
                  <Filter size={16} className="text-primary" /> Điều kiện lọc
                </div>
                <div className="row g-3">
                  {filters.map((f) => (
                    <div className="col-md-6" key={f.name}>
                      <label className="form-label small text-muted mb-1">{f.label}</label>
                      <select
                        className="form-select form-select-sm"
                        value={filterValues[f.name] ?? ''}
                        onChange={(e) => setFilterValues((prev) => ({ ...prev, [f.name]: e.target.value }))}
                      >
                        {f.options.map((o) => (
                          <option key={o.value} value={o.value}>{o.label}</option>
                        ))}
                      </select>
                    </div>
                  ))}
                  {dateConfig?.fields?.length > 1 && (
                    <div className="col-md-6">
                      <label className="form-label small text-muted mb-1">Lọc theo mốc thời gian</label>
                      <select className="form-select form-select-sm" value={dateField} onChange={(e) => setDateField(e.target.value)}>
                        {dateConfig.fields.map((o) => (
                          <option key={o.value} value={o.value}>{o.label}</option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                {dateConfig && (
                  <div className="mt-3">
                    <label className="form-label small text-muted mb-1 d-flex align-items-center gap-1">
                      <Calendar size={14} /> Khoảng thời gian
                      {dateConfig.fields?.length === 1 && <span>({dateConfig.fields[0].label})</span>}
                    </label>
                    <div className="d-flex flex-wrap gap-2 mb-2">
                      {presets.map((p) => (
                        <button
                          key={p.value}
                          type="button"
                          className={`btn btn-sm rounded-pill ${preset === p.value ? 'btn-primary' : 'btn-outline-secondary'}`}
                          onClick={() => changePreset(p.value)}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                    <div className="row g-2">
                      <div className="col-6">
                        <input
                          type="date"
                          className="form-control form-control-sm"
                          value={range.from}
                          max={range.to || undefined}
                          onChange={(e) => { setPreset('CUSTOM'); setRange((r) => ({ ...r, from: e.target.value })); }}
                          aria-label="Từ ngày"
                        />
                      </div>
                      <div className="col-6">
                        <input
                          type="date"
                          className="form-control form-control-sm"
                          value={range.to}
                          min={range.from || undefined}
                          onChange={(e) => { setPreset('CUSTOM'); setRange((r) => ({ ...r, to: e.target.value })); }}
                          aria-label="Đến ngày"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="d-flex justify-content-between align-items-center mb-2">
              <div className="fw-semibold d-flex align-items-center gap-2">
                <Columns3 size={16} className="text-primary" /> Chọn cột xuất ({selected.length}/{columns.length})
              </div>
              <div className="d-flex gap-2">
                <button type="button" className="btn btn-sm btn-link text-decoration-none p-0" onClick={() => setSelected(allKeys)}>
                  Chọn tất cả
                </button>
                <span className="text-muted">|</span>
                <button type="button" className="btn btn-sm btn-link text-decoration-none p-0 text-secondary" onClick={() => setSelected([])}>
                  Bỏ chọn
                </button>
              </div>
            </div>
            <div className="row g-2">
              {columns.map((c) => {
                const checked = selected.includes(c.key);
                return (
                  <div className="col-6 col-md-4" key={c.key}>
                    <button
                      type="button"
                      onClick={() => toggleColumn(c.key)}
                      className={`btn btn-sm w-100 text-start d-flex align-items-center gap-2 border ${checked ? 'border-primary bg-primary-subtle' : 'bg-white'}`}
                      aria-pressed={checked}
                    >
                      {checked ? <SquareCheck size={16} className="text-primary flex-shrink-0" /> : <Square size={16} className="text-muted flex-shrink-0" />}
                      <span className="text-truncate">{c.label}</span>
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="alert alert-info small mt-4 mb-0 py-2">
              Hệ thống sẽ xuất <strong>toàn bộ</strong> bản ghi khớp điều kiện lọc (không giới hạn theo trang, tối đa 50.000 dòng/file).
              {note && <div className="mt-1">{note}</div>}
            </div>
            {error && (
              <div className="alert alert-danger small mt-3 mb-0 py-2 d-flex align-items-center gap-2">
                <AlertCircle size={16} /> {error}
              </div>
            )}
          </div>

          <div className="modal-footer border-top px-4 py-3">
            <button type="button" className="btn btn-light" onClick={onClose} disabled={exporting}>Hủy</button>
            <button type="button" className="btn btn-success d-flex align-items-center gap-2" onClick={handleExport} disabled={exporting}>
              {exporting ? <span className="spinner-border spinner-border-sm" /> : <FileSpreadsheet size={16} />}
              {exporting ? 'Đang xuất...' : 'Xuất Excel'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
