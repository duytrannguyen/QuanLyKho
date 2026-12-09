import React, { useState } from 'react';
import { ShoppingCart, Minus, Plus, Trash2, Barcode } from 'lucide-react';
import { formatCurrency } from '../../../utils/dinh_dang';

function tinhNgayHetHanNgan(saleDateStr, warrantyValue, warrantyUnit, isShipping) {
  if (isShipping) return 'Khi nhận hàng';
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
  return `→ ${dd}/${mm}/${yyyy}`;
}

export default function BangGioHangLinhKien({
  cartItems,
  saleDate,
  isShipping,
  onUpdateItem,
  onRemoveItem,
  onChangePriceTier,
}) {
  const [expandedSkus, setExpandedSkus] = useState({});

  const toggleExtra = (sku) => {
    setExpandedSkus((prev) => ({ ...prev, [sku]: !prev[sku] }));
  };

  const totalQty = cartItems.reduce((sum, it) => sum + (it.quantity || 0), 0);

  return (
    <div className="card shadow-sm border-0">
      <div className="card-header bg-white border-bottom py-2 px-3 d-flex align-items-center justify-content-between">
        <div className="d-flex align-items-center gap-2">
          <ShoppingCart className="text-primary" size={18} />
          <h6 className="fw-bold m-0 text-dark">Giỏ Hàng Linh Kiện</h6>
        </div>
        <span className="badge bg-primary bg-opacity-10 text-primary px-2 py-1 fw-semibold">
          {cartItems.length} mã • {totalQty} sp
        </span>
      </div>

      <div className="card-body p-0">
        {cartItems.length === 0 ? (
          <div className="text-center py-4 px-3 bg-light bg-opacity-50">
            <ShoppingCart size={28} className="text-secondary opacity-50 mb-2" />
            <div className="text-muted fw-semibold small">Giỏ hàng đang trống</div>
            <div className="text-muted" style={{ fontSize: '12px' }}>
              Tìm kiếm hoặc bấm vào linh kiện phía trên để thêm nhanh vào đơn
            </div>
          </div>
        ) : (
          <div className="table-responsive">
            <table className="table table-hover align-middle mb-0">
              <thead className="table-light text-secondary" style={{ fontSize: '11.5px' }}>
                <tr>
                  <th className="ps-3 py-2 text-uppercase fw-semibold" style={{ minWidth: '190px' }}>Linh kiện</th>
                  <th className="py-2 text-center text-uppercase fw-semibold" style={{ width: '98px' }}>SL</th>
                  <th className="py-2 text-end text-uppercase fw-semibold" style={{ width: '132px' }}>Đơn giá</th>
                  <th className="py-2 text-center text-uppercase fw-semibold" style={{ width: '136px' }}>Bảo hành</th>
                  <th className="py-2 text-end text-uppercase fw-semibold" style={{ width: '115px' }}>Thành tiền</th>
                  <th className="py-2 text-end pe-3" style={{ width: '66px' }}></th>
                </tr>
              </thead>
              <tbody>
                {cartItems.map((item) => {
                  const hasUpgrade =
                    Number(item.upgradePrice) > 0 &&
                    Number(item.upgradePrice) !== Number(item.retailPrice);
                  const hasExtra = !!(item.serialNumber?.trim() || item.note?.trim());
                  const isExtraOpen = !!expandedSkus[item.sku];
                  const expiryHint = tinhNgayHetHanNgan(
                    saleDate,
                    item.warrantyValue,
                    item.warrantyUnit,
                    isShipping
                  );

                  return (
                    <React.Fragment key={item.sku}>
                      <tr>
                        {/* Cột 1: Tên + SKU + Badge */}
                        <td className="ps-3 py-2">
                          <div className="fw-semibold text-dark lh-sm" style={{ fontSize: '13.5px' }}>
                            {item.name}
                          </div>
                          <div className="d-flex flex-wrap align-items-center gap-1 mt-1" style={{ fontSize: '11.5px' }}>
                            <code className="text-muted">{item.sku}</code>
                            <span className="text-muted">• Tồn {item.maxStock}</span>
                            {item.serialNumber?.trim() && (
                              <span className="badge bg-info-subtle text-info-emphasis border border-info border-opacity-25 px-1">
                                SN: {item.serialNumber.trim()}
                              </span>
                            )}
                          </div>
                        </td>

                        {/* Cột 2: Số lượng */}
                        <td className="py-2 text-center">
                          <div className="input-group input-group-sm mx-auto" style={{ width: '90px' }}>
                            <button
                              type="button"
                              className="btn btn-light border px-1"
                              onClick={() =>
                                item.quantity > 1
                                  ? onUpdateItem(item.sku, { quantity: item.quantity - 1 })
                                  : onRemoveItem(item.sku)
                              }
                            >
                              <Minus size={13} />
                            </button>
                            <input
                              type="text"
                              className="form-control text-center fw-bold px-0 bg-white"
                              value={item.quantity}
                              readOnly
                            />
                            <button
                              type="button"
                              className="btn btn-light border px-1"
                              disabled={item.quantity >= item.maxStock}
                              title={
                                item.quantity >= item.maxStock
                                  ? `Tối đa tồn kho (${item.maxStock})`
                                  : 'Tăng số lượng'
                              }
                              onClick={() =>
                                onUpdateItem(item.sku, {
                                  quantity: Math.min(item.maxStock, item.quantity + 1),
                                })
                              }
                            >
                              <Plus size={13} />
                            </button>
                          </div>
                        </td>

                        {/* Cột 3: Đơn giá + Chuyển nhanh Lẻ/Ưu đãi */}
                        <td className="py-2 text-end">
                          <input
                            type="text"
                            inputMode="numeric"
                            className="form-control form-control-sm text-end fw-semibold"
                            value={formatCurrency(item.unitPrice)}
                            onChange={(e) => {
                              const raw = e.target.value.replace(/\D/g, '');
                              onUpdateItem(item.sku, {
                                unitPrice: raw ? parseInt(raw, 10) : 0,
                                priceTier: 'CUSTOM',
                              });
                            }}
                          />
                          {hasUpgrade && (
                            <div className="d-flex justify-content-end gap-1 mt-1">
                              <button
                                type="button"
                                className={`btn py-0 px-1 border ${
                                  item.priceTier === 'RETAIL'
                                    ? 'btn-primary border-primary'
                                    : 'btn-light text-muted'
                                }`}
                                style={{ fontSize: '10.5px', lineHeight: 1.4 }}
                                onClick={() => onChangePriceTier(item.sku, 'RETAIL')}
                              >
                                Lẻ
                              </button>
                              <button
                                type="button"
                                className={`btn py-0 px-1 border ${
                                  item.priceTier === 'UPGRADE'
                                    ? 'btn-success border-success'
                                    : 'btn-light text-muted'
                                }`}
                                style={{ fontSize: '10.5px', lineHeight: 1.4 }}
                                onClick={() => onChangePriceTier(item.sku, 'UPGRADE')}
                              >
                                Ưu đãi
                              </button>
                            </div>
                          )}
                        </td>

                        {/* Cột 4: Bảo hành */}
                        <td className="py-2 text-center">
                          <div className="input-group input-group-sm mx-auto" style={{ width: '124px' }}>
                            <input
                              type="number"
                              min="0"
                              className="form-control text-center fw-semibold px-1"
                              placeholder="0"
                              value={item.warrantyValue === 0 ? '0' : (item.warrantyValue ?? '')}
                              onChange={(e) => {
                                const raw = e.target.value;
                                const num = raw === '' ? 0 : Math.max(0, parseInt(raw, 10) || 0);
                                onUpdateItem(item.sku, { warrantyValue: num });
                              }}
                            />
                            <select
                              className="form-select px-1 bg-light"
                              style={{ maxWidth: '68px', fontSize: '12px' }}
                              value={item.warrantyUnit || 'THANG'}
                              onChange={(e) =>
                                onUpdateItem(item.sku, { warrantyUnit: e.target.value })
                              }
                            >
                              <option value="NGAY">Ngày</option>
                              <option value="THANG">Tháng</option>
                              <option value="NAM">Năm</option>
                            </select>
                          </div>
                          <div
                            className={`mt-1 ${
                              (parseInt(item.warrantyValue, 10) || 0) > 0
                                ? 'text-success'
                                : 'text-muted'
                            }`}
                            style={{ fontSize: '10.5px' }}
                          >
                            {expiryHint}
                          </div>
                        </td>

                        {/* Cột 5: Thành tiền */}
                        <td className="py-2 text-end fw-bold text-primary" style={{ fontSize: '13.5px' }}>
                          {formatCurrency((item.unitPrice || 0) * (item.quantity || 1))}đ
                        </td>

                        {/* Cột 6: Tem/SN & Xóa */}
                        <td className="py-2 text-end pe-3">
                          <div className="d-inline-flex gap-1">
                            <button
                              type="button"
                              className={`btn btn-sm p-1 border-0 rounded-2 ${
                                isExtraOpen || hasExtra
                                  ? 'bg-info bg-opacity-10 text-info-emphasis'
                                  : 'text-secondary bg-light'
                              }`}
                              title="Nhập Serial / Tem BH & ghi chú riêng"
                              onClick={() => toggleExtra(item.sku)}
                            >
                              <Barcode size={15} />
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm p-1 border-0 rounded-2 text-danger bg-danger bg-opacity-10"
                              title="Xóa khỏi giỏ"
                              onClick={() => onRemoveItem(item.sku)}
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>
                        </td>
                      </tr>

                      {/* Dòng phụ nhập Serial / Ghi chú: chỉ hiện khi bấm icon Barcode */}
                      {isExtraOpen && (
                        <tr className="bg-light bg-opacity-75">
                          <td colSpan={6} className="px-3 py-2">
                            <div className="row g-2 align-items-center">
                              <div className="col-md-5">
                                <input
                                  type="text"
                                  className="form-control form-control-sm bg-white"
                                  placeholder="Số Serial / Mã tem bảo hành (tùy chọn)..."
                                  value={item.serialNumber || ''}
                                  onChange={(e) =>
                                    onUpdateItem(item.sku, { serialNumber: e.target.value })
                                  }
                                />
                              </div>
                              <div className="col-md-7">
                                <input
                                  type="text"
                                  className="form-control form-control-sm bg-white"
                                  placeholder="Ghi chú riêng cho linh kiện này..."
                                  value={item.note || ''}
                                  onChange={(e) =>
                                    onUpdateItem(item.sku, { note: e.target.value })
                                  }
                                />
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
