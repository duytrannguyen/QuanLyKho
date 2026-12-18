import React, { useState } from 'react';
import { RotateCcw, BatteryCharging, ClipboardCheck, DollarSign, Info } from 'lucide-react';
import { formatCurrency, parseCurrency } from '../../utils/dinh_dang';

export default function ModalHoanTraMay({
  order,
  returnReason,
  setReturnReason,
  returnState,
  setReturnState,
  restoreCharger,
  setRestoreCharger,
  restoreAccessories,
  setRestoreAccessories,
  restoreUpgradeParts,
  setRestoreUpgradeParts,
  returnSalePrice,
  setReturnSalePrice,
  forfeitDeposit: forfeitDepositProp,
  setForfeitDeposit: setForfeitDepositProp,
  retainedDepositAmount: retainedDepositAmountProp,
  setRetainedDepositAmount: setRetainedDepositAmountProp,
  isSubmitting = false,
  title = 'Xác Nhận Đổi Trả / Thu Hồi Máy Về Kho',
  alertText,
  reasonLabel = 'Lý do đổi trả / thu hồi',
  reasonPlaceholder = 'VD: Khách nâng đời máy khác, máy không phù hợp nhu cầu...',
  idPrefix = 'returnModal',
  onSubmit,
  onClose,
}) {
  const [localForfeit, setLocalForfeit] = useState(false);
  const [localRetained, setLocalRetained] = useState(
    Number(order?.depositAmount) > 0 ? String(Number(order.depositAmount)) : ''
  );

  if (!order) return null;

  const isPartOrder = order.orderType === 'PART';
  const orderDeposit = Number(order.depositAmount) || 0;
  const isUndeliveredZeroDeposit = Boolean(order.isShipping) && !Boolean(order.isDelivered) && orderDeposit <= 0;
  const forfeitDeposit = forfeitDepositProp !== undefined ? forfeitDepositProp : localForfeit;
  const setForfeitDeposit = setForfeitDepositProp || setLocalForfeit;
  const retainedDepositAmount = retainedDepositAmountProp !== undefined ? retainedDepositAmountProp : localRetained;
  const setRetainedDepositAmount = setRetainedDepositAmountProp || setLocalRetained;

  const hasChargerName = Boolean(!isPartOrder && order.chargerName && String(order.chargerName).trim());
  const hasWarehouseCharger = Boolean(hasChargerName && order.chargerSku && String(order.chargerSku).trim());

  return (
    <div className="modal show d-block" tabIndex="-1" style={{ backgroundColor: 'rgba(0,0,0,0.5)' }}>
      <div className="modal-dialog modal-dialog-centered">
        <div className="modal-content rounded-4 border-0 shadow">
          <div className="modal-header bg-danger bg-opacity-10 border-0 p-4">
            <div className="d-flex align-items-center gap-2">
              <div className="p-2 bg-danger bg-opacity-25 text-danger rounded-3">
                <RotateCcw size={20} />
              </div>
              <h5 className="modal-title fw-bold text-danger m-0">{title}</h5>
            </div>
            <button
              type="button"
              className="btn-close"
              onClick={onClose}
              disabled={isSubmitting}
            ></button>
          </div>

          <form onSubmit={onSubmit}>
            <div className="modal-body p-4">
              <div className="alert alert-warning py-2 px-3 small rounded-3 mb-3">
                {alertText || (
                  <>
                    Thao tác này sẽ chuyển chu kỳ máy sang <strong>CUSTOMER_RETURN</strong>, hủy quyền bảo hành đơn cũ và tự động đưa máy trở lại kho hoạt động với <strong>giá gốc niêm yết</strong>.
                  </>
                )}
              </div>

              <div className="mb-3">
                <label className="form-label small fw-bold text-secondary text-uppercase mb-1">
                  {isPartOrder ? 'Đơn Linh Kiện & Sản Phẩm' : 'Máy & Serial'}
                </label>
                <div className="p-2.5 bg-light rounded-3 border">
                  <div className="fw-bold text-dark">{order.sourceModelText || 'Không rõ sản phẩm'}</div>
                  <div className="font-monospace small text-primary fw-bold mt-0.5">
                    {isPartOrder ? `Mã đơn: ${order.orderCode}` : `Serial: ${order.serialKey}`}
                  </div>
                  {isPartOrder && Array.isArray(order.items) && order.items.length > 0 && (
                    <div className="mt-2 pt-2 border-top small text-secondary">
                      {order.items.map((it, i) => (
                        <div key={it.id || i}>
                          • <strong>{it.partName}</strong> ({it.sku}) — Cộng lại <strong>+{it.quantity}</strong> tồn kho
                        </div>
                      ))}
                    </div>
                  )}
                  {hasChargerName && (
                    <div className="mt-2 pt-2 border-top d-flex flex-wrap align-items-center gap-2 small">
                      <span className="d-inline-flex align-items-center gap-1 text-secondary fw-semibold">
                        <BatteryCharging size={14} className="text-warning" />
                        Sạc kèm theo máy:
                      </span>
                      <span className="fw-semibold text-dark">{order.chargerName}</span>
                      {hasWarehouseCharger ? (
                        <span className="badge bg-warning bg-opacity-15 text-dark border border-warning border-opacity-50 font-monospace">
                          SKU: {order.chargerSku}
                        </span>
                      ) : (
                        <span className="badge bg-secondary bg-opacity-10 text-secondary border">
                          Sạc ngoài kho — Không cộng tồn kho
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {isUndeliveredZeroDeposit && (
                <div className="alert alert-secondary py-2 px-3 small rounded-3 mb-3 d-flex align-items-start gap-2">
                  <Info size={16} className="flex-shrink-0 mt-0.5 text-secondary" />
                  <span>
                    Đơn ship COD <strong>chưa thu tiền (Cọc: 0đ)</strong>: Hệ thống sẽ tự động ghi nhận trạng thái thanh toán là{' '}
                    <strong>&quot;Giao thất bại / Không thu tiền&quot;</strong>.
                  </span>
                </div>
              )}

              {orderDeposit > 0 && (
                <div className="p-3 bg-warning bg-opacity-10 border border-warning border-opacity-50 rounded-3 mb-3">
                  <div className="d-flex justify-content-between align-items-center mb-2">
                    <span className="small fw-bold text-dark d-flex align-items-center gap-1">
                      <DollarSign size={15} className="text-warning-emphasis" />
                      Xử lý tiền khách đã đặt cọc:
                    </span>
                    <span className="badge bg-success text-white font-monospace">
                      Đã cọc: {formatCurrency(orderDeposit)} đ
                    </span>
                  </div>
                  <div className="form-check form-switch mb-1">
                    <input
                      className="form-check-input"
                      type="checkbox"
                      id={`${idPrefix}ForfeitDepositCheck`}
                      checked={forfeitDeposit}
                      onChange={(e) => {
                        setForfeitDeposit(e.target.checked);
                        if (e.target.checked && !retainedDepositAmount) {
                          setRetainedDepositAmount(String(orderDeposit));
                        }
                      }}
                    />
                    <label
                      className="form-check-label small fw-bold text-dark"
                      htmlFor={`${idPrefix}ForfeitDepositCheck`}
                      style={{ cursor: 'pointer' }}
                    >
                      Giữ tiền cọc bù phí vận chuyển / phí hoàn hàng 2 chiều
                    </label>
                  </div>
                  {forfeitDeposit ? (
                    <div className="mt-2">
                      <label className="form-label small text-secondary fw-semibold mb-1">
                        Số tiền cọc giữ lại (Tối đa {formatCurrency(orderDeposit)}đ)
                      </label>
                      <div className="input-group input-group-sm">
                        <input
                          type="text"
                          className="form-control font-monospace fw-bold text-danger"
                          value={formatCurrency(retainedDepositAmount)}
                          onChange={(e) => setRetainedDepositAmount(parseCurrency(e.target.value))}
                          required
                        />
                        <span className="input-group-text bg-white">đ</span>
                      </div>
                      <div className="small text-warning-emphasis mt-1" style={{ fontSize: '0.72rem' }}>
                        Trạng thái thanh toán sẽ ghi nhận: <strong>Giữ cọc bù phí ship</strong>.
                      </div>
                    </div>
                  ) : (
                    <div className="small text-muted" style={{ fontSize: '0.72rem' }}>
                      Mặc định hoàn trả lại tiền cọc cho khách (Trạng thái: <strong>Đã hoàn tiền</strong>).
                    </div>
                  )}
                </div>
              )}

              {!isPartOrder && (
                <div className="mb-3">
                  <div className="d-flex justify-content-between align-items-center mb-1">
                    <label className="form-label small fw-bold text-secondary text-uppercase mb-0">
                      Giá máy gốc trả về kho (VNĐ) <span className="text-danger">*</span>
                    </label>
                    <span className="badge bg-primary bg-opacity-10 text-primary border border-primary border-opacity-25 font-monospace" style={{ fontSize: '0.7rem' }}>
                      Tự động tách giá gốc
                    </span>
                  </div>
                  <div className="input-group">
                    <input
                      type="text"
                      className="form-control rounded-start-3 font-monospace fw-bold text-primary"
                      value={formatCurrency(returnSalePrice)}
                      onChange={(e) => setReturnSalePrice(parseCurrency(e.target.value))}
                      placeholder="Nhập giá máy gốc..."
                      required
                    />
                    <span className="input-group-text bg-light rounded-end-3 text-secondary fw-semibold">đ</span>
                  </div>
                  <div className="form-text text-muted" style={{ fontSize: '0.72rem' }}>
                    Giá bán niêm yết khi máy quay lại kho. Đã bóc tách riêng linh kiện nâng cấp, phụ kiện và chiết khấu của đơn cũ.
                  </div>
                </div>
              )}

              <div className="mb-3">
                <label className="form-label small fw-bold text-secondary text-uppercase mb-1">
                  {reasonLabel} <span className="text-danger">*</span>
                </label>
                <textarea
                  className="form-control rounded-3"
                  rows="2"
                  value={returnReason}
                  onChange={(e) => setReturnReason(e.target.value)}
                  placeholder={reasonPlaceholder}
                  required
                ></textarea>
              </div>

              {!isPartOrder && (
                <>
                  <div className="mb-3">
                    <label className="form-label small fw-bold text-secondary text-uppercase mb-1">
                      Trạng thái nhập lại kho
                    </label>
                    <select
                      className="form-select rounded-3"
                      value={returnState}
                      onChange={(e) => setReturnState(e.target.value)}
                    >
                      <option value="READY">Sẵn sàng bán lại ngay (READY)</option>
                      <option value="NEEDS_INSPECTION">Cần kiểm tra / KTV test lại máy (NEEDS_INSPECTION)</option>
                    </select>
                    {returnState === 'NEEDS_INSPECTION' && (
                      <div className="alert alert-info py-2 px-3 small rounded-3 mt-2 mb-0 d-flex align-items-start gap-2">
                        <ClipboardCheck size={16} className="flex-shrink-0 mt-0.5" />
                        <span>
                          Hệ thống sẽ tự động tạo phiếu <strong>Kiểm định hoàn trả (CUSTOMER_RETURN)</strong> đưa máy vào hàng chờ Kiểm Định để KTV test lại trước khi mở bán.
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="p-3 bg-light rounded-3 border mb-2">
                    {hasWarehouseCharger && (
                      <div className="form-check mb-2">
                        <input
                          className="form-check-input"
                          type="checkbox"
                          id={`${idPrefix}ChargerCheck`}
                          checked={restoreCharger}
                          onChange={(e) => setRestoreCharger(e.target.checked)}
                        />
                        <label className="form-check-label small fw-semibold text-dark d-block" htmlFor={`${idPrefix}ChargerCheck`}>
                          Hoàn kho sạc kèm theo máy ({order.chargerName})
                        </label>
                        <div className="text-muted" style={{ fontSize: '0.72rem' }}>
                          Cộng lại +1 tồn kho phụ kiện. Bỏ chọn nếu khách làm mất sạc hoặc giữ lại sạc cũ.
                        </div>
                      </div>
                    )}

                    {hasChargerName && !hasWarehouseCharger && (
                      <div className="small text-secondary mb-2 pb-2 border-bottom">
                        <BatteryCharging size={14} className="me-1 text-secondary" />
                        Sạc kèm theo máy (<strong>{order.chargerName}</strong>) là sạc ngoài kho nên không cộng tồn kho.
                      </div>
                    )}

                    <div className="form-check mb-2">
                      <input
                        className="form-check-input"
                        type="checkbox"
                        id={`${idPrefix}AccCheck`}
                        checked={restoreAccessories}
                        onChange={(e) => setRestoreAccessories(e.target.checked)}
                      />
                      <label className="form-check-label small fw-semibold text-dark d-block" htmlFor={`${idPrefix}AccCheck`}>
                        Hoàn kho các phụ kiện / quà tặng kèm theo đơn
                      </label>
                      <div className="text-muted" style={{ fontSize: '0.72rem' }}>
                        Nếu bỏ chọn và có phụ kiện mua thêm tính tiền, hóa đơn phụ kiện sẽ được giữ nguyên doanh thu.
                      </div>
                    </div>

                    <div className="form-check mb-0">
                      <input
                        className="form-check-input"
                        type="checkbox"
                        id={`${idPrefix}PartsCheck`}
                        checked={restoreUpgradeParts}
                        onChange={(e) => setRestoreUpgradeParts(e.target.checked)}
                      />
                      <label className="form-check-label small fw-semibold text-dark" htmlFor={`${idPrefix}PartsCheck`}>
                        Hoàn kho các linh kiện đã nâng cấp (RAM/SSD)
                      </label>
                    </div>
                  </div>
                </>
              )}
            </div>

            <div className="modal-footer border-0 p-4 pt-0">
              <button
                type="button"
                className="btn btn-light rounded-pill px-4 fw-medium"
                onClick={onClose}
                disabled={isSubmitting}
              >
                Hủy bỏ
              </button>
              <button
                type="submit"
                className="btn btn-danger rounded-pill px-4 fw-medium d-inline-flex align-items-center gap-2 shadow-sm"
                disabled={isSubmitting}
              >
                {isSubmitting ? (
                  <>
                    <span className="spinner-border spinner-border-sm" role="status"></span>
                    <span>Đang xử lý...</span>
                  </>
                ) : (
                  <>
                    <RotateCcw size={16} />
                    <span>Xác nhận hoàn kho</span>
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
