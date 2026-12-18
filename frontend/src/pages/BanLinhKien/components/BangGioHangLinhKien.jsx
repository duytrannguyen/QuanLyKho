import React, { useState } from 'react';
import {
  ShoppingCart,
  Minus,
  Plus,
  Trash2,
  Barcode,
  ShieldCheck,
  Tag,
  Package,
  Sparkles,
  FileText,
} from 'lucide-react';
import { formatCurrency } from '../../../utils/dinh_dang';

const PART_CATEGORIES = [
  { code: 'RAM', label: 'RAM' },
  { code: 'SSD', label: 'SSD' },
  { code: 'HDD', label: 'HDD' },
  { code: 'PIN', label: 'Pin' },
  { code: 'MAN', label: 'Màn hình' },
  { code: 'PHIM', label: 'Bàn phím' },
  { code: 'SAC', label: 'Sạc' },
  { code: 'FAN', label: 'Quạt' },
  { code: 'MAIN', label: 'Main' },
  { code: 'KHAC', label: 'Khác' },
];

function tinhNgayHetHanNgan(saleDateStr, warrantyValue, warrantyUnit, isShipping) {
  if (isShipping) return 'Kích hoạt khi nhận';
  const val = parseInt(warrantyValue, 10) || 0;
  if (val <= 0) return 'Không BH';

  const base = saleDateStr ? new Date(`${saleDateStr}T00:00:00`) : new Date();
  if (Number.isNaN(base.getTime())) return '---';

  const d = new Date(base.getTime());
  if (warrantyUnit === 'NGAY') {
    d.setDate(d.getDate() + val);
  } else if (warrantyUnit === 'NAM') {
    d.setFullYear(d.getFullYear() + val);
  } else {
    d.setMonth(d.getMonth() + val);
  }
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `đến ${dd}/${mm}/${yyyy}`;
}

export default function BangGioHangLinhKien({
  cartItems,
  saleDate,
  isShipping,
  onUpdateItem,
  onRemoveItem,
  onChangePriceTier,
}) {
  const [expandedKeys, setExpandedKeys] = useState({});

  const toggleExtra = (itemKey) => {
    setExpandedKeys((prev) => ({ ...prev, [itemKey]: !prev[itemKey] }));
  };

  const totalQty = cartItems.reduce((sum, it) => sum + (Number(it.quantity) || 0), 0);
  const externalCount = cartItems.filter((it) => it.isCustom).length;
  const subTotal = cartItems.reduce(
    (sum, it) => sum + (Number(it.unitPrice) || 0) * (Number(it.quantity) || 1),
    0
  );

  return (
    <div className="card shadow-sm border-0">
      {/* HEADER GIỎ HÀNG */}
      <div className="card-header bg-white border-bottom py-2.5 px-3 d-flex flex-wrap align-items-center justify-content-between gap-2">
        <div className="d-flex align-items-center gap-2">
          <div className="bg-primary bg-opacity-10 text-primary p-1.5 rounded-2 d-flex align-items-center justify-content-center">
            <ShoppingCart size={17} />
          </div>
          <div>
            <h6 className="fw-bold m-0 text-dark" style={{ fontSize: '14.5px' }}>
              Giỏ Hàng Linh Kiện
            </h6>
          </div>
        </div>

        <div className="d-flex align-items-center gap-1.5 flex-wrap">
          {externalCount > 0 && (
            <span
              className="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle px-2 py-1 fw-semibold"
              style={{ fontSize: '11.5px' }}
            >
              {externalCount} ngoài kho
            </span>
          )}
          <span
            className="badge bg-primary bg-opacity-10 text-primary px-2.5 py-1 fw-semibold"
            style={{ fontSize: '12px' }}
          >
            {cartItems.length} dòng • {totalQty} SP
          </span>
        </div>
      </div>

      {/* DANH SÁCH SẢN PHẨM TRONG GIỎ */}
      <div className="card-body p-0">
        {cartItems.length === 0 ? (
          <div className="text-center py-5 px-3 bg-light bg-opacity-50">
            <div className="bg-white rounded-circle d-inline-flex p-3 shadow-sm mb-2">
              <ShoppingCart size={28} className="text-secondary opacity-50" />
            </div>
            <div className="text-dark fw-semibold small mb-1">Giỏ hàng đang trống</div>
            <div className="text-muted" style={{ fontSize: '12px' }}>
              Chọn linh kiện có sẵn ở khung trên hoặc bấm <strong>+ Ngoài kho</strong> để tự nhập trực tiếp vào hóa đơn
            </div>
          </div>
        ) : (
          <div className="d-flex flex-column divide-y">
            {cartItems.map((item, idx) => {
              const itemKey = item.cartKey || item.sku;
              const isCustom = !!item.isCustom;
              const hasUpgrade =
                !isCustom &&
                Number(item.upgradePrice) > 0 &&
                Number(item.upgradePrice) !== Number(item.retailPrice);
              const hasSerial = !!item.serialNumber?.trim();
              const hasNote = !!item.note?.trim();
              const hasExtra = hasSerial || hasNote;
              const isExtraOpen = !!expandedKeys[itemKey];
              const lineTotal = (Number(item.unitPrice) || 0) * (Number(item.quantity) || 1);
              const warrantyVal = parseInt(item.warrantyValue, 10) || 0;
              const expiryHint = tinhNgayHetHanNgan(
                saleDate,
                item.warrantyValue,
                item.warrantyUnit,
                isShipping
              );

              return (
                <div
                  key={itemKey}
                  className={`p-3 ${idx > 0 ? 'border-top' : ''}`}
                  style={{
                    backgroundColor: isCustom ? '#fffdf5' : '#ffffff',
                    borderLeft: isCustom ? '3px solid #f59e0b' : '3px solid transparent',
                  }}
                >
                  {/* TẦNG 1: ĐỊNH DANH SẢN PHẨM + THÀNH TIỀN + XÓA */}
                  <div className="d-flex align-items-start justify-content-between gap-2 mb-2.5">
                    <div className="d-flex align-items-start gap-2 flex-grow-1 min-w-0">
                      {/* Số thứ tự */}
                      <span
                        className={`badge rounded-circle d-inline-flex align-items-center justify-content-center flex-shrink-0 mt-0.5 ${
                          isCustom
                            ? 'bg-warning-subtle text-warning-emphasis border border-warning-subtle'
                            : 'bg-light text-secondary border'
                        }`}
                        style={{ width: '24px', height: '24px', fontSize: '11.5px' }}
                      >
                        {idx + 1}
                      </span>

                      <div className="flex-grow-1 min-w-0">
                        {isCustom ? (
                          <div className="d-flex flex-column gap-1.5">
                            <div className="d-flex flex-column flex-sm-row gap-1.5">
                              <select
                                className="form-select form-select-sm bg-white fw-semibold text-secondary flex-shrink-0"
                                style={{ width: '115px', fontSize: '12.5px' }}
                                value={item.category || 'KHAC'}
                                onChange={(e) => onUpdateItem(itemKey, { category: e.target.value })}
                                title="Loại linh kiện"
                              >
                                {PART_CATEGORIES.map((c) => (
                                  <option key={c.code} value={c.code}>
                                    {c.label}
                                  </option>
                                ))}
                              </select>
                              <input
                                type="text"
                                className="form-control form-control-sm fw-semibold bg-white flex-grow-1"
                                placeholder="Nhập tên linh kiện ngoài kho (VD: Quạt CPU ThinkPad T14, Cáp màn hình...)"
                                value={item.name}
                                autoFocus={!item.name}
                                onChange={(e) => onUpdateItem(itemKey, { name: e.target.value })}
                              />
                            </div>
                            <div className="d-flex flex-wrap align-items-center gap-1.5">
                              <span
                                className="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle d-inline-flex align-items-center gap-1"
                                style={{ fontSize: '11px' }}
                              >
                                <Sparkles size={11} /> Ngoài kho • Không trừ tồn
                              </span>
                              {hasSerial && (
                                <span
                                  className="badge bg-info-subtle text-info-emphasis border border-info-subtle"
                                  style={{ fontSize: '11px' }}
                                >
                                  SN: {item.serialNumber.trim()}
                                </span>
                              )}
                              {hasNote && (
                                <span
                                  className="badge bg-light text-secondary border text-truncate"
                                  style={{ fontSize: '11px', maxWidth: '220px' }}
                                  title={item.note.trim()}
                                >
                                  Ghi chú: {item.note.trim()}
                                </span>
                              )}
                            </div>
                          </div>
                        ) : (
                          <>
                            <div
                              className="fw-bold text-dark lh-sm"
                              style={{ fontSize: '14px' }}
                            >
                              {item.name}
                            </div>
                            <div className="d-flex flex-wrap align-items-center gap-1.5 mt-1">
                              {item.category && (
                                <span
                                  className="badge bg-light text-secondary border fw-medium"
                                  style={{ fontSize: '10.5px' }}
                                >
                                  {item.category}
                                </span>
                              )}
                              <code
                                className="text-muted bg-light px-1.5 rounded"
                                style={{ fontSize: '11px' }}
                              >
                                {item.sku}
                              </code>
                              <span
                                className="text-success fw-medium d-inline-flex align-items-center gap-0.5"
                                style={{ fontSize: '11.5px' }}
                              >
                                <Package size={11} /> Tồn: {item.maxStock}
                              </span>
                              {hasSerial && (
                                <span
                                  className="badge bg-info-subtle text-info-emphasis border border-info-subtle"
                                  style={{ fontSize: '11px' }}
                                >
                                  SN: {item.serialNumber.trim()}
                                </span>
                              )}
                              {hasNote && (
                                <span
                                  className="badge bg-light text-secondary border text-truncate"
                                  style={{ fontSize: '11px', maxWidth: '200px' }}
                                  title={item.note.trim()}
                                >
                                  {item.note.trim()}
                                </span>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Thành tiền + Nút xóa */}
                    <div className="d-flex align-items-center gap-2 flex-shrink-0">
                      <div className="text-end">
                        <div
                          className="fw-bold text-primary lh-1 text-nowrap"
                          style={{ fontSize: '15px' }}
                        >
                          {formatCurrency(lineTotal)} <span style={{ fontSize: '12px' }}>đ</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-sm p-1.5 border-0 rounded-2 text-danger bg-danger bg-opacity-10"
                        title="Xóa linh kiện khỏi giỏ"
                        onClick={() => onRemoveItem(itemKey)}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>

                  {/* TẦNG 2: THANH THÔNG SỐ (SỐ LƯỢNG • ĐƠN GIÁ • BẢO HÀNH • TEM/GHI CHÚ) */}
                  <div className="ps-0 ps-sm-4">
                    <div className="row g-2 align-items-end">
                      {/* 1. Số lượng */}
                      <div className="col-5 col-sm-auto">
                        <label
                          className="form-label text-muted fw-semibold mb-1 d-block text-uppercase"
                          style={{ fontSize: '10.5px', letterSpacing: '0.3px' }}
                        >
                          Số lượng
                        </label>
                        <div className="input-group input-group-sm" style={{ width: '100px' }}>
                          <button
                            type="button"
                            className="btn btn-light border px-1.5"
                            onClick={() =>
                              item.quantity > 1
                                ? onUpdateItem(itemKey, { quantity: item.quantity - 1 })
                                : onRemoveItem(itemKey)
                            }
                            title="Giảm số lượng"
                          >
                            <Minus size={13} />
                          </button>
                          <input
                            type="text"
                            inputMode="numeric"
                            className="form-control text-center fw-bold px-1 bg-white"
                            value={item.quantity}
                            onChange={(e) => {
                              const raw = e.target.value.replace(/\D/g, '');
                              if (!raw) return;
                              const parsed = Math.max(1, parseInt(raw, 10) || 1);
                              const nextQty = isCustom
                                ? parsed
                                : Math.min(item.maxStock || parsed, parsed);
                              onUpdateItem(itemKey, { quantity: nextQty });
                            }}
                          />
                          <button
                            type="button"
                            className="btn btn-light border px-1.5"
                            disabled={!isCustom && item.quantity >= item.maxStock}
                            title={
                              !isCustom && item.quantity >= item.maxStock
                                ? `Tối đa tồn kho (${item.maxStock})`
                                : 'Tăng số lượng'
                            }
                            onClick={() =>
                              onUpdateItem(itemKey, {
                                quantity: isCustom
                                  ? item.quantity + 1
                                  : Math.min(item.maxStock, item.quantity + 1),
                              })
                            }
                          >
                            <Plus size={13} />
                          </button>
                        </div>
                      </div>

                      {/* 2. Đơn giá */}
                      <div className="col-7 col-sm">
                        <div className="d-flex align-items-center justify-content-between mb-1">
                          <label
                            className="form-label text-muted fw-semibold m-0 text-uppercase d-flex align-items-center gap-1"
                            style={{ fontSize: '10.5px', letterSpacing: '0.3px' }}
                          >
                            <Tag size={10} /> Đơn giá
                          </label>
                          {hasUpgrade && (
                            <div className="d-inline-flex gap-1">
                              <button
                                type="button"
                                className={`btn py-0 px-1.5 border ${
                                  item.priceTier === 'RETAIL'
                                    ? 'btn-primary border-primary'
                                    : 'btn-light text-muted'
                                }`}
                                style={{ fontSize: '10px', lineHeight: 1.4 }}
                                onClick={() => onChangePriceTier(itemKey, 'RETAIL')}
                              >
                                Giá lẻ
                              </button>
                              <button
                                type="button"
                                className={`btn py-0 px-1.5 border ${
                                  item.priceTier === 'UPGRADE'
                                    ? 'btn-success border-success'
                                    : 'btn-light text-muted'
                                }`}
                                style={{ fontSize: '10px', lineHeight: 1.4 }}
                                onClick={() => onChangePriceTier(itemKey, 'UPGRADE')}
                              >
                                Ưu đãi
                              </button>
                            </div>
                          )}
                        </div>
                        <div className="input-group input-group-sm">
                          <input
                            type="text"
                            inputMode="numeric"
                            className="form-control text-end fw-semibold bg-white"
                            value={formatCurrency(item.unitPrice)}
                            onChange={(e) => {
                              const raw = e.target.value.replace(/\D/g, '');
                              onUpdateItem(itemKey, {
                                unitPrice: raw ? parseInt(raw, 10) : 0,
                                priceTier: 'CUSTOM',
                              });
                            }}
                            placeholder="0"
                          />
                          <span className="input-group-text bg-light text-muted px-2">đ</span>
                        </div>
                      </div>

                      {/* 3. Bảo hành */}
                      <div className="col-7 col-sm">
                        <div className="d-flex align-items-center justify-content-between mb-1 gap-1">
                          <label
                            className="form-label text-muted fw-semibold m-0 text-uppercase d-flex align-items-center gap-1"
                            style={{ fontSize: '10.5px', letterSpacing: '0.3px' }}
                          >
                            <ShieldCheck size={11} /> Bảo hành
                          </label>
                          <span
                            className={`text-truncate ${
                              warrantyVal > 0 ? 'text-success fw-semibold' : 'text-muted'
                            }`}
                            style={{ fontSize: '10.5px' }}
                            title={expiryHint}
                          >
                            {expiryHint}
                          </span>
                        </div>
                        <div className="input-group input-group-sm">
                          <input
                            type="number"
                            min="0"
                            className="form-control text-center fw-semibold bg-white px-1.5"
                            style={{ maxWidth: '64px' }}
                            placeholder="0"
                            value={item.warrantyValue === 0 ? '0' : (item.warrantyValue ?? '')}
                            onChange={(e) => {
                              const raw = e.target.value;
                              const num = raw === '' ? 0 : Math.max(0, parseInt(raw, 10) || 0);
                              onUpdateItem(itemKey, { warrantyValue: num });
                            }}
                          />
                          <select
                            className="form-select bg-light fw-medium px-2"
                            style={{ fontSize: '12px' }}
                            value={item.warrantyUnit || 'THANG'}
                            onChange={(e) =>
                              onUpdateItem(itemKey, { warrantyUnit: e.target.value })
                            }
                          >
                            <option value="NGAY">Ngày</option>
                            <option value="THANG">Tháng</option>
                            <option value="NAM">Năm</option>
                          </select>
                        </div>
                      </div>

                      {/* 4. Nút mở Tem/Serial & Ghi chú */}
                      <div className="col-5 col-sm-auto">
                        <label
                          className="form-label text-muted fw-semibold mb-1 d-block text-uppercase"
                          style={{ fontSize: '10.5px', letterSpacing: '0.3px' }}
                        >
                          Chi tiết
                        </label>
                        <button
                          type="button"
                          className={`btn btn-sm w-100 d-inline-flex align-items-center justify-content-center gap-1.5 fw-medium border ${
                            isExtraOpen
                              ? 'btn-info text-white border-info'
                              : hasExtra
                              ? 'bg-info-subtle text-info-emphasis border-info-subtle'
                              : 'btn-light text-secondary'
                          }`}
                          style={{ fontSize: '12px', height: '31px' }}
                          onClick={() => toggleExtra(itemKey)}
                          title="Nhập Serial / Tem bảo hành & ghi chú riêng cho linh kiện"
                        >
                          <Barcode size={14} />
                          <span>Tem / Ghi chú</span>
                        </button>
                      </div>
                    </div>

                    {/* DÒNG MỞ RỘNG: SERIAL / TEM BH & GHI CHÚ RIÊNG */}
                    {isExtraOpen && (
                      <div className="mt-2.5 p-2.5 rounded-3 bg-light border border-light-subtle">
                        <div className="row g-2">
                          <div className="col-md-5">
                            <div className="input-group input-group-sm">
                              <span className="input-group-text bg-white text-muted border-end-0 px-2">
                                <Barcode size={13} />
                              </span>
                              <input
                                type="text"
                                className="form-control border-start-0 ps-1 bg-white"
                                placeholder="Số Serial / Mã tem BH..."
                                value={item.serialNumber || ''}
                                onChange={(e) =>
                                  onUpdateItem(itemKey, { serialNumber: e.target.value })
                                }
                              />
                            </div>
                          </div>
                          <div className="col-md-7">
                            <div className="input-group input-group-sm">
                              <span className="input-group-text bg-white text-muted border-end-0 px-2">
                                <FileText size={13} />
                              </span>
                              <input
                                type="text"
                                className="form-control border-start-0 ps-1 bg-white"
                                placeholder="Ghi chú riêng cho linh kiện này..."
                                value={item.note || ''}
                                onChange={(e) =>
                                  onUpdateItem(itemKey, { note: e.target.value })
                                }
                              />
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* FOOTER TÓM TẮT NHANH */}
      {cartItems.length > 0 && (
        <div className="card-footer bg-light bg-opacity-75 border-top py-2 px-3 d-flex justify-content-between align-items-center small">
          <span className="text-secondary">
            Tổng cộng: <strong className="text-dark">{totalQty}</strong> sản phẩm ({cartItems.length} dòng)
          </span>
          <span className="text-secondary">
            Tạm tính: <strong className="text-primary fs-6 ms-1">{formatCurrency(subTotal)} đ</strong>
          </span>
        </div>
      )}
    </div>
  );
}
