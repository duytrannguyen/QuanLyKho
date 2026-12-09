import React from 'react';
import { Check, ChevronRight } from 'lucide-react';
import logoQK from '../../../assets/qkshop_logo.png';
import {
  DEFAULT_WARRANTY,
  POLICY_LINES,
  getFullModelName,
  getPriceText,
  getGpuText
} from './bangGiaConstants';

const specRowStyle = {
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
};

/**
 * Thẻ giá (dùng cho xem trước trên màn hình)
 */
export function PriceCard({ item }) {
  const modelTitle = item.modelTitle || getFullModelName(item);

  return (
    <div style={{
      border: '1.5px solid #111',
      padding: '8px 12px',
      display: 'flex',
      flexDirection: 'column',
      fontFamily: 'Arial, Helvetica, sans-serif',
      background: '#fff',
      width: '100%',
      height: '100%',
      overflow: 'hidden',
      margin: 0,
      boxSizing: 'border-box'
    }}>
      {/* 1. Logo (cố định chiều cao) */}
      <div style={{ textAlign: 'center', marginBottom: '4px', height: '20px', flexShrink: 0 }}>
        <img src={logoQK} alt="QK Shop" style={{ height: '20px', maxWidth: '100%', objectFit: 'contain', display: 'inline-block' }} />
      </div>

      {/* 2. Tên máy (khóa cứng chiều cao luôn bằng 2 dòng, tự căn giữa khi chỉ có 1 dòng) */}
      <div style={{
        background: '#000',
        color: '#fff',
        textAlign: 'center',
        fontWeight: 900,
        fontSize: '14px',
        lineHeight: 1.15,
        height: '44px',
        padding: '4px 10px',
        width: '100%',
        boxSizing: 'border-box',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
        flexShrink: 0
      }}>
        <div style={{
          display: '-webkit-box',
          WebkitLineClamp: 2,
          WebkitBoxOrient: 'vertical',
          overflow: 'hidden',
          wordBreak: 'break-word'
        }}>
          {modelTitle}
        </div>
      </div>

      {/* 3. Giá bán (cố định chiều cao) */}
      <div style={{
        textAlign: 'center',
        fontWeight: 900,
        fontSize: '19px',
        lineHeight: 1.15,
        margin: '6px 0 4px',
        color: '#000',
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        flexShrink: 0
      }}>
        Giá: {getPriceText(item)}
      </div>

      <div style={{ borderBottom: '2px solid #000', margin: '0 8px 6px', flexShrink: 0 }} />

      {/* 4. 6 trường thông số: chia đều 6 hàng cố định, không bao giờ ẩn Trọng lượng */}
      <div style={{
        flex: 1,
        minHeight: 0,
        display: 'grid',
        gridTemplateRows: 'repeat(6, minmax(0, 1fr))',
        alignItems: 'center',
        overflow: 'hidden',
        fontSize: '12.5px',
        color: '#000',
        lineHeight: 1.2
      }}>
        <div style={specRowStyle}><b>CPU:</b> {item.cpuCode || ''}</div>
        <div style={specRowStyle}><b>RAM:</b> {item.ramCode || ''}</div>
        <div style={specRowStyle}><b>SSD:</b> {item.ssdCode || ''}</div>
        <div style={specRowStyle}><b>Màn hình:</b> {item.screenSpec || ''}</div>
        <div style={specRowStyle}><b>VGA:</b> {getGpuText(item)}</div>
        <div style={specRowStyle}>
          <b>Trọng lượng:</b> {item.weightKg || ''}{item.weightKg ? <i style={{ fontWeight: 'normal' }}>Kg</i> : ''}
        </div>
      </div>

      {/* 5. Thanh bảo hành (khóa cứng chiều cao) */}
      <div style={{
        background: '#333',
        color: '#fff',
        textAlign: 'center',
        fontWeight: 700,
        fontSize: '13px',
        height: '32px',
        padding: '0 6px',
        margin: '6px 0',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        flexShrink: 0
      }}>
        {item.warrantyText || DEFAULT_WARRANTY}
      </div>

      {/* 6. Chính sách & Quà tặng (neo cố định đáy thẻ) */}
      <div style={{
        fontSize: '9px',
        fontStyle: 'italic',
        fontWeight: 700,
        lineHeight: 1.3,
        color: '#000',
        flexShrink: 0,
        whiteSpace: 'normal',
        wordWrap: 'break-word'
      }}>
        {POLICY_LINES.map(line => <div key={line}>{line}</div>)}
      </div>
    </div>
  );
}

/**
 * Thanh tiến trình các bước
 */
export function StepIndicator({ step, canGoTo, onGoTo }) {
  const steps = [
    { n: 1, label: 'Chọn máy' },
    { n: 2, label: 'Chỉnh sửa thông tin' },
    { n: 3, label: 'Xem trước & In' },
  ];
  return (
    <div className="d-flex align-items-center flex-wrap gap-2 mb-4">
      {steps.map(({ n, label }, idx) => {
        const isActive = step === n;
        const isDone = step > n;
        const enabled = canGoTo(n);
        return (
          <div key={n} className="d-flex align-items-center gap-2">
            <button
              type="button"
              className={`btn btn-sm rounded-pill d-flex align-items-center gap-2 px-3 py-2 border-0 ${
                isActive ? 'btn-primary shadow-sm' : isDone ? 'btn-light text-success' : 'btn-light text-secondary'
              }`}
              disabled={!enabled && !isActive}
              onClick={() => enabled && onGoTo(n)}
            >
              <span
                className={`rounded-circle d-flex align-items-center justify-content-center fw-bold ${
                  isActive ? 'bg-white text-primary' : isDone ? 'bg-success text-white' : 'bg-secondary text-white'
                }`}
                style={{ width: 22, height: 22, fontSize: 12 }}
              >
                {isDone ? <Check size={13} /> : n}
              </span>
              <span className="fw-semibold">{label}</span>
            </button>
            {idx < steps.length - 1 && <ChevronRight size={16} className="text-secondary opacity-50" />}
          </div>
        );
      })}
    </div>
  );
}