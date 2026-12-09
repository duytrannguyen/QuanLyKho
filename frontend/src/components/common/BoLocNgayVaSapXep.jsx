import React from 'react';
import { Calendar, ArrowUpDown, X } from 'lucide-react';
import { getTodayDateString } from '../../utils/dinh_dang';

function formatLocalYmd(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseLocalStartOfDay(ymd) {
  if (!ymd) return null;
  const [y, m, d] = ymd.split('-').map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d, 0, 0, 0, 0).getTime();
}

function parseLocalEndOfDay(ymd) {
  if (!ymd) return null;
  const [y, m, d] = ymd.split('-').map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d, 23, 59, 59, 999).getTime();
}

/**
 * Lọc danh sách theo khoảng ngày (local time) và sắp xếp theo thời gian.
 */
export function filterAndSortByDate(items, getDateFn, fromDate, toDate, sortOrder = 'DESC') {
  const list = Array.isArray(items) ? items : [];
  const startMs = parseLocalStartOfDay(fromDate);
  const endMs = parseLocalEndOfDay(toDate);

  const filtered = (startMs === null && endMs === null)
    ? [...list]
    : list.filter((item) => {
        const raw = getDateFn(item);
        if (!raw) return false;
        const ts = new Date(raw).getTime();
        if (Number.isNaN(ts)) return false;
        if (startMs !== null && ts < startMs) return false;
        if (endMs !== null && ts > endMs) return false;
        return true;
      });

  filtered.sort((a, b) => {
    const ta = new Date(getDateFn(a) || 0).getTime() || 0;
    const tb = new Date(getDateFn(b) || 0).getTime() || 0;
    return sortOrder === 'ASC' ? ta - tb : tb - ta;
  });

  return filtered;
}

export default function BoLocNgayVaSapXep({
  fromDate,
  onFromDateChange,
  toDate,
  onToDateChange,
  sortOrder = 'DESC',
  onSortOrderChange,
  showQuickPresets = true,
  className = '',
}) {
  const today = getTodayDateString();

  const applyPreset = (type) => {
    const now = new Date();
    if (type === 'ALL') {
      onFromDateChange('');
      onToDateChange('');
    } else if (type === 'TODAY') {
      onFromDateChange(today);
      onToDateChange(today);
    } else if (type === 'LAST_7') {
      const from = new Date(now);
      from.setDate(now.getDate() - 6);
      onFromDateChange(formatLocalYmd(from));
      onToDateChange(today);
    } else if (type === 'THIS_MONTH') {
      const firstDay = new Date(now.getFullYear(), now.getMonth(), 1);
      onFromDateChange(formatLocalYmd(firstDay));
      onToDateChange(today);
    }
  };

  const hasDateFilter = Boolean(fromDate || toDate);

  return (
    <div className={`d-flex flex-wrap align-items-center gap-2 ${className}`}>
      {showQuickPresets && (
        <div className="btn-group btn-group-sm" role="group" aria-label="Chọn nhanh khoảng ngày">
          <button
            type="button"
            className={`btn ${!hasDateFilter ? 'btn-primary' : 'btn-outline-secondary bg-white'}`}
            onClick={() => applyPreset('ALL')}
          >
            Tất cả
          </button>
          <button
            type="button"
            className={`btn ${fromDate === today && toDate === today ? 'btn-primary' : 'btn-outline-secondary bg-white'}`}
            onClick={() => applyPreset('TODAY')}
          >
            Hôm nay
          </button>
          <button
            type="button"
            className="btn btn-outline-secondary bg-white"
            onClick={() => applyPreset('LAST_7')}
          >
            7 ngày
          </button>
          <button
            type="button"
            className="btn btn-outline-secondary bg-white"
            onClick={() => applyPreset('THIS_MONTH')}
          >
            Tháng này
          </button>
        </div>
      )}

      <div className="input-group input-group-sm" style={{ width: 'auto' }}>
        <span className="input-group-text bg-white text-secondary">
          <Calendar size={14} className="me-1" /> Từ
        </span>
        <input
          type="date"
          className="form-control bg-white"
          value={fromDate}
          onChange={(e) => onFromDateChange(e.target.value)}
          aria-label="Từ ngày"
        />
        <span className="input-group-text bg-white text-secondary">Đến</span>
        <input
          type="date"
          className="form-control bg-white"
          value={toDate}
          onChange={(e) => onToDateChange(e.target.value)}
          aria-label="Đến ngày"
        />
        {hasDateFilter && (
          <button
            type="button"
            className="btn btn-outline-secondary bg-white"
            title="Xóa lọc ngày"
            onClick={() => {
              onFromDateChange('');
              onToDateChange('');
            }}
          >
            <X size={14} />
          </button>
        )}
      </div>

      <div className="input-group input-group-sm" style={{ width: 'auto' }}>
        <span className="input-group-text bg-white text-secondary">
          <ArrowUpDown size={14} className="me-1" /> Sắp xếp
        </span>
        <select
          className="form-select bg-white fw-medium"
          value={sortOrder}
          onChange={(e) => onSortOrderChange(e.target.value)}
          aria-label="Sắp xếp theo ngày"
        >
          <option value="DESC">Mới nhất trước</option>
          <option value="ASC">Cũ nhất trước</option>
        </select>
      </div>
    </div>
  );
}
