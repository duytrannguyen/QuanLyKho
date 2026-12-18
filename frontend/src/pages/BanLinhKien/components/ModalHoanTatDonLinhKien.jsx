import React from 'react';
import { CheckCircle, ShieldCheck, Printer, Truck } from 'lucide-react';
import { formatCurrency, formatDate } from '../../../utils/dinh_dang';
import { inPhieuBanLinhKien } from '../utils/inPhieuBanLinhKien';

export default function ModalHoanTatDonLinhKien({ order, onClose }) {
  if (!order) return null;

  const isPendingShip = order.isShipping && !order.isDelivered;

  return (
    <div
      className="modal show d-block"
      tabIndex="-1"
      style={{ backgroundColor: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(3px)', zIndex: 1060 }}
    >
      <div className="modal-dialog modal-dialog-centered modal-lg">
        <div className="modal-content border-0 shadow-lg">
          <div className="modal-header bg-success text-white py-3">
            <h5 className="modal-title fw-bold d-flex align-items-center">
              <CheckCircle className="me-2" size={24} />
              Xuất Bán Linh Kiện Thành Công
            </h5>
            <button type="button" className="btn-close btn-close-white" onClick={onClose} />
          </div>

          <div className="modal-body p-4">
            <div className="alert alert-success border-success-subtle bg-success-subtle text-success-emphasis rounded-3 mb-4 d-flex align-items-center">
              <ShieldCheck size={20} className="me-2 flex-shrink-0" />
              <span>
                Mã đơn <strong>#{order.orderCode}</strong> đã được lưu và đồng bộ vào hệ thống. Khách có thể tra cứu bảo hành bằng SĐT{' '}
                <strong>{order.customerPhone}</strong>.
              </span>
            </div>

            {isPendingShip && (
              <div className="alert alert-warning border-warning-subtle rounded-3 mb-4 d-flex align-items-center small">
                <Truck size={18} className="me-2 flex-shrink-0" />
                <span>
                  Đơn đang ở trạng thái <strong>Chờ giao hàng (Ship COD)</strong>. Thời hạn bảo hành sẽ tự động kích hoạt ngay khi xác nhận khách đã nhận hàng.
                </span>
              </div>
            )}

            <div className="p-3 bg-light rounded-3 border mb-4">
              <div className="row g-3 small">
                <div className="col-sm-6">
                  <div className="text-muted mb-1">Khách hàng</div>
                  <div className="fw-bold fs-6">{order.customerName}</div>
                </div>
                <div className="col-sm-6">
                  <div className="text-muted mb-1">Số điện thoại</div>
                  <div className="fw-bold fs-6">{order.customerPhone}</div>
                </div>
                <div className="col-sm-6">
                  <div className="text-muted mb-1">Ngày bán</div>
                  <div className="fw-medium">{formatDate(order.saleDate)}</div>
                </div>
                <div className="col-sm-6">
                  <div className="text-muted mb-1">Tổng thanh toán</div>
                  <div className="text-danger fw-bold fs-5">
                    {formatCurrency(order.finalAmount != null ? order.finalAmount : order.totalAmount)} đ
                    {Number(order.discount) > 0 && (
                      <span className="text-success fs-6 ms-2 fw-medium">
                        (Đã giảm: {formatCurrency(order.discount)} đ)
                      </span>
                    )}
                  </div>
                </div>
                {order.targetDevice && (
                  <div className="col-12">
                    <div className="text-muted mb-1">Máy lắp đặt</div>
                    <div className="fw-medium text-dark">{order.targetDevice}</div>
                  </div>
                )}
              </div>
            </div>

            <h6 className="fw-bold text-dark mb-3">Chi tiết linh kiện &amp; Bảo hành:</h6>
            <div className="table-responsive border rounded-3 shadow-sm">
              <table className="table table-hover mb-0">
                <thead className="table-light small text-secondary fw-semibold">
                  <tr>
                    <th className="ps-3 py-2">Linh kiện</th>
                    <th className="text-center py-2">SL</th>
                    <th className="text-end py-2">Đơn giá</th>
                    <th className="text-center py-2">Bảo hành</th>
                    <th className="text-center py-2">Hạn bảo hành</th>
                  </tr>
                </thead>
                <tbody className="align-middle">
                  {(order.items || []).map((it, idx) => (
                    <tr key={idx}>
                      <td className="ps-3 py-2">
                        <div className="d-flex align-items-center gap-2 flex-wrap">
                          <strong className="text-dark">{it.partName}</strong>
                          {(it.partId == null || it.sku === 'NGOAI-KHO') && (
                            <span className="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle" style={{ fontSize: '10.5px' }}>
                              Ngoài kho
                            </span>
                          )}
                        </div>
                        <div className="small text-muted">
                          {it.sku !== 'NGOAI-KHO' ? it.sku : 'Linh kiện ngoài kho'}
                          {it.serialNumber ? ` • Tem/SN: ${it.serialNumber}` : ''}
                        </div>
                      </td>
                      <td className="text-center fw-medium">{it.quantity}</td>
                      <td className="text-end">{formatCurrency(it.unitPrice || 0)} đ</td>
                      <td className="text-center">
                        {it.warrantyPeriod && it.warrantyPeriod !== 'Không BH' ? (
                          <span className="badge bg-success-subtle text-success border border-success border-opacity-25 px-2 py-1">
                            {it.warrantyPeriod}
                          </span>
                        ) : (
                          <span className="badge bg-secondary-subtle text-secondary px-2 py-1">Không BH</span>
                        )}
                      </td>
                      <td className="text-center text-primary fw-bold">
                        {it.warrantyExpiry ? formatDate(it.warrantyExpiry) : (isPendingShip ? 'Chờ giao' : '---')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="modal-footer bg-light border-top">
            <button
              type="button"
              className="btn btn-outline-primary fw-semibold d-flex align-items-center"
              onClick={() => inPhieuBanLinhKien(order)}
            >
              <Printer size={18} className="me-2" /> In phiếu bán &amp; BH
            </button>
            <button type="button" className="btn btn-primary px-4 fw-bold" onClick={onClose}>
              Hoàn tất &amp; Tạo đơn mới
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
