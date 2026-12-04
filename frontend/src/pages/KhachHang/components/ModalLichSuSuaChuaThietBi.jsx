import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Wrench, ShieldCheck, AlertCircle, Printer, Edit3, Plus,
  Calendar, User, Laptop, FileText, Lock
} from 'lucide-react';
import { apiSuaChua } from '../../../api';
import { useAuth } from '../../../contexts/NguCanhXacThuc';
import { useToast } from '../../../contexts/notification/NguCanhThongBao';
import { formatCurrency, formatDate, getIntakeWarrantyMeta } from '../../../utils/dinh_dang';
import { printIntakeTicket, printPaymentInvoice } from '../../../utils/inPhieuSuaChua';

/**
 * Modal hiển thị toàn bộ Lịch Sử Sửa Chữa của một thiết bị,
 * phân loại rõ ràng theo thời điểm tiếp nhận (Còn hạn bảo hành hay Hết hạn bảo hành) kèm ghi chú phân loại cụ thể.
 */
export default function ModalLichSuSuaChuaThietBi({ order, onClose, onCreateNewRepair, onHistoryChanged }) {
  const navigate = useNavigate();
  const { hasPermission, requirePermission } = useAuth();
  const { showToast } = useToast();

  const canCreateRepair = hasPermission('SERVICE_REPAIR');
  const canEditRepair = hasPermission('SERVICE_REPAIR|ORDER_EDIT');

  const [loading, setLoading] = useState(true);
  const [repairs, setRepairs] = useState([]);
  const [typeFilter, setTypeFilter] = useState('ALL'); // 'ALL' | 'IN_WARRANTY' | 'OUT_OF_WARRANTY'

  const serialParam = order?.serialKeys || order?.serialKey || '';
  const orderCodeParam = order?.transactionId || order?.cycleId || '';

  const loadHistory = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiSuaChua.getOrdersBySerial(serialParam, orderCodeParam);
      setRepairs(res?.data?.data || res?.data || []);
    } catch (err) {
      console.error('Lỗi tải lịch sử sửa chữa thiết bị:', err);
      setRepairs([]);
    } finally {
      setLoading(false);
    }
  }, [serialParam, orderCodeParam]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const handleQuickStatusChange = async (repairId, newStatus) => {
    if (!requirePermission('SERVICE_REPAIR', showToast, 'Cập nhật trạng thái phiếu sửa chữa')) return;
    try {
      await apiSuaChua.updateOrderStatus(repairId, newStatus);
      showToast('Đã cập nhật trạng thái phiếu sửa chữa!', 'success');
      await loadHistory();
      if (onHistoryChanged) onHistoryChanged();
    } catch (err) {
      showToast(err?.userMessage || err?.message || 'Không thể cập nhật trạng thái.', 'danger');
    }
  };

  if (!order) return null;

  const activeRepairs = repairs.filter((r) => (r.status || '').toUpperCase() !== 'CANCELLED');
  const inWarrantyCount = activeRepairs.filter(
    (r) => getIntakeWarrantyMeta(r.intakeWarrantyType, r.items, r.machineWarrantyExpiry, r.createdDate).code === 'IN_WARRANTY'
  ).length;
  const serviceMachineCount = activeRepairs.filter(
    (r) => getIntakeWarrantyMeta(r.intakeWarrantyType, r.items, r.machineWarrantyExpiry, r.createdDate).code === 'SERVICE_MACHINE'
  ).length;
  const outOfWarrantyCount = activeRepairs.length - inWarrantyCount - serviceMachineCount;

  const displayedRepairs = repairs.filter((r) => {
    if (typeFilter === 'ALL') return true;
    const meta = getIntakeWarrantyMeta(r.intakeWarrantyType, r.items, r.machineWarrantyExpiry, r.createdDate);
    return meta.code === typeFilter;
  });

  const renderStatusBadge = (st) => {
    switch (st) {
      case 'RECEIVED':
        return <span className="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle">Mới tiếp nhận</span>;
      case 'IN_REPAIR':
        return <span className="badge bg-info-subtle text-info-emphasis border border-info-subtle">Đang sửa chữa</span>;
      case 'COMPLETED':
        return <span className="badge bg-success-subtle text-success-emphasis border border-success-subtle">Đã hoàn tất</span>;
      case 'CANCELLED':
        return <span className="badge bg-secondary-subtle text-secondary border">Đã hủy phiếu</span>;
      default:
        return <span className="badge bg-light text-dark border">{st || 'Chờ xử lý'}</span>;
    }
  };

  return (
    <div
      className="modal show d-block"
      tabIndex="-1"
      style={{ backgroundColor: 'rgba(15, 23, 42, 0.65)', backdropFilter: 'blur(3px)', zIndex: 1058 }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-dialog modal-dialog-centered modal-xl modal-dialog-scrollable">
        <div className="modal-content border-0 shadow-lg rounded-4 overflow-hidden">
          {/* Header */}
          <div className="modal-header bg-white border-bottom py-3 px-4 d-flex flex-wrap justify-content-between align-items-center gap-2">
            <div className="d-flex align-items-center gap-2.5">
              <div className="bg-warning bg-opacity-15 text-warning-emphasis p-2.5 rounded-3">
                <Wrench size={20} />
              </div>
              <div>
                <h5 className="modal-title fw-bold text-dark mb-0">
                  Lịch Sử Tiếp Nhận & Sửa Chữa Thiết Bị
                </h5>
                <div className="small text-secondary d-flex flex-wrap align-items-center gap-2 mt-0.5">
                  <span className="fw-semibold text-dark">{order.productName || order.sourceModelText || 'Laptop'}</span>
                  {serialParam && <span className="badge bg-light text-dark border font-monospace">SN: {serialParam}</span>}
                  {order.warrantyExpiry && (
                    <span className="text-danger fw-medium">
                      • Hạn BH gốc: {formatDate(order.warrantyExpiry)}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="d-flex align-items-center gap-2">
              {onCreateNewRepair && (
                <button
                  type="button"
                  className="btn btn-sm btn-primary rounded-pill px-3 py-1.5 fw-bold d-inline-flex align-items-center gap-1.5 shadow-sm"
                  onClick={() => {
                    if (!requirePermission('SERVICE_REPAIR', showToast, 'Tiếp nhận sửa chữa thiết bị')) return;
                    onCreateNewRepair(order);
                  }}
                >
                  <Plus size={15} />
                  <span>Tiếp nhận sửa chữa mới</span>
                  {!canCreateRepair && <Lock size={12} className="text-warning" />}
                </button>
              )}
              <button type="button" className="btn-close" onClick={onClose} />
            </div>
          </div>

          {/* Body */}
          <div className="modal-body p-4 bg-light" style={{ maxHeight: '75vh', overflowY: 'auto' }}>
            {/* Thống kê & Bộ lọc phân loại lúc tiếp nhận */}
            <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3 bg-white p-2.5 px-3 rounded-3 border shadow-2xs">
              <div className="d-flex flex-wrap align-items-center gap-2">
                <button
                  type="button"
                  className={`btn btn-sm rounded-pill px-3 py-1 fw-semibold ${
                    typeFilter === 'ALL' ? 'btn-dark text-white' : 'btn-light border text-secondary'
                  }`}
                  onClick={() => setTypeFilter('ALL')}
                >
                  Tất cả lần nhận ({repairs.length})
                </button>
                <button
                  type="button"
                  className={`btn btn-sm rounded-pill px-3 py-1 fw-semibold d-inline-flex align-items-center gap-1 ${
                    typeFilter === 'OUT_OF_WARRANTY'
                      ? 'btn-danger text-white'
                      : 'btn-white bg-white border border-danger-subtle text-danger'
                  }`}
                  onClick={() => setTypeFilter('OUT_OF_WARRANTY')}
                >
                  <AlertCircle size={13} />
                  <span>Lúc nhận: Hết hạn BH ({outOfWarrantyCount})</span>
                </button>
                <button
                  type="button"
                  className={`btn btn-sm rounded-pill px-3 py-1 fw-semibold d-inline-flex align-items-center gap-1 ${
                    typeFilter === 'IN_WARRANTY'
                      ? 'btn-success text-white'
                      : 'btn-white bg-white border border-success-subtle text-success'
                  }`}
                  onClick={() => setTypeFilter('IN_WARRANTY')}
                >
                  <ShieldCheck size={13} />
                  <span>Lúc nhận: Còn hạn BH ({inWarrantyCount})</span>
                </button>
                <button
                  type="button"
                  className={`btn btn-sm rounded-pill px-3 py-1 fw-semibold d-inline-flex align-items-center gap-1 ${
                    typeFilter === 'SERVICE_MACHINE'
                      ? 'btn-info text-dark'
                      : 'btn-white bg-white border border-info-subtle text-info-emphasis'
                  }`}
                  onClick={() => setTypeFilter('SERVICE_MACHINE')}
                >
                  <Wrench size={13} />
                  <span>Máy làm dịch vụ ({serviceMachineCount})</span>
                </button>
              </div>

              <div className="small text-secondary">
                Khách hàng: <strong className="text-dark">{order.customerName || 'Khách lẻ'}</strong> ({order.customerPhone || '—'})
              </div>
            </div>

            {loading ? (
              <div className="text-center py-5">
                <div className="spinner-border text-primary spinner-border-sm me-2" />
                <span className="text-secondary fw-medium">Đang tải lịch sử sửa chữa của thiết bị...</span>
              </div>
            ) : displayedRepairs.length === 0 ? (
              <div className="text-center py-5 bg-white rounded-4 border">
                <Wrench size={36} className="text-secondary opacity-25 mb-2" />
                <div className="fw-bold text-dark">Chưa có lịch sử sửa chữa nào theo bộ lọc đang chọn</div>
                <p className="small text-secondary mb-3">
                  Thiết bị hết hạn bảo hành vẫn có thể tiếp nhận sửa chữa, bảo dưỡng và lưu lịch sử phân loại đầy đủ tại đây.
                </p>
                {onCreateNewRepair && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm rounded-pill px-4 fw-semibold d-inline-flex align-items-center gap-1.5"
                    onClick={() => {
                      if (!requirePermission('SERVICE_REPAIR', showToast, 'Tiếp nhận sửa chữa thiết bị')) return;
                      onCreateNewRepair(order);
                    }}
                  >
                    <Plus size={15} />
                    <span>Tạo phiếu tiếp nhận sửa chữa đầu tiên</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="d-flex flex-column gap-3">
                {displayedRepairs.map((rep) => {
                  const intakeMeta = getIntakeWarrantyMeta(
                    rep.intakeWarrantyType,
                    rep.items,
                    rep.machineWarrantyExpiry,
                    rep.createdDate
                  );
                  const IntakeIcon = intakeMeta.icon;

                  return (
                    <div key={rep.id} className="card border-0 shadow-sm rounded-4 overflow-hidden bg-white">
                      {/* Dòng tiêu đề phiếu */}
                      <div className="card-header bg-white border-bottom py-2.5 px-3.5 d-flex flex-wrap justify-content-between align-items-center gap-2">
                        <div className="d-flex flex-wrap align-items-center gap-2">
                          <span className="badge bg-primary font-monospace fs-6 px-2.5 py-1">{rep.orderCode}</span>
                          <span className="small text-secondary d-inline-flex align-items-center gap-1">
                            <Calendar size={13} /> Tiếp nhận: <strong className="text-dark">{formatDate(rep.createdDate)}</strong>
                          </span>
                          {rep.status === 'COMPLETED' && rep.completedAt && (
                            <span className="small text-success d-inline-flex align-items-center gap-1">
                              <ShieldCheck size={13} /> Hoàn tất (tính BH): <strong>{formatDate(rep.completedAt)}</strong>
                            </span>
                          )}
                          <span className={`badge rounded-pill px-2.5 py-1 d-inline-flex align-items-center gap-1 fw-semibold ${intakeMeta.badgeClass}`}>
                            <IntakeIcon size={13} />
                            <span>{intakeMeta.label}</span>
                          </span>
                          {renderStatusBadge(rep.status)}
                        </div>

                        <div className="d-flex align-items-center gap-1.5">
                          {canCreateRepair && (
                            <select
                              className="form-select form-select-sm py-0.5 px-2 small"
                              style={{ width: 'auto', fontSize: '0.76rem' }}
                              value={rep.status || 'RECEIVED'}
                              onChange={(e) => handleQuickStatusChange(rep.id, e.target.value)}
                              title="Cập nhật nhanh trạng thái phiếu"
                            >
                              <option value="RECEIVED">Mới tiếp nhận</option>
                              <option value="IN_REPAIR">Đang sửa chữa</option>
                              <option value="COMPLETED">Đã hoàn tất</option>
                              <option value="CANCELLED">Hủy phiếu</option>
                            </select>
                          )}
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-primary py-0.5 px-2 rounded-pill d-inline-flex align-items-center gap-1"
                            style={{ fontSize: '0.75rem' }}
                            onClick={() => printIntakeTicket(rep)}
                            title="In phiếu tiếp nhận máy"
                          >
                            <Printer size={12} /> Nhận máy
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-success py-0.5 px-2 rounded-pill d-inline-flex align-items-center gap-1"
                            style={{ fontSize: '0.75rem' }}
                            onClick={() => printPaymentInvoice(rep)}
                            title="In phiếu thanh toán & bảo hành dịch vụ"
                          >
                            <Printer size={12} /> Thanh toán
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-light border py-0.5 px-2 rounded-pill d-inline-flex align-items-center gap-1"
                            style={{ fontSize: '0.75rem' }}
                            onClick={() => {
                              if (!requirePermission('SERVICE_REPAIR|ORDER_EDIT', showToast, 'Chỉnh sửa phiếu sửa chữa')) return;
                              onClose();
                              navigate('/dich-vu-sua-chua', { state: { editOrder: rep } });
                            }}
                          >
                            <Edit3 size={12} /> Sửa
                            {!canEditRepair && <Lock size={10} className="text-warning" />}
                          </button>
                        </div>
                      </div>

                      <div className="card-body p-3.5">
                        <div className="row g-2 small mb-2.5 text-secondary">
                          <div className="col-md-4">
                            <strong>Tình trạng lúc nhận:</strong>{' '}
                            <span className="text-dark">{rep.intakeCondition || '—'}</span>
                          </div>
                          <div className="col-md-4">
                            <strong>Phụ kiện gửi kèm:</strong>{' '}
                            <span className="text-dark">{rep.accessoriesReceived || '—'}</span>
                          </div>
                          <div className="col-md-4">
                            <strong>Kỹ thuật viên:</strong>{' '}
                            <span className="text-dark">{rep.technicianName || 'QKShop'}</span>
                          </div>
                          {rep.machineWarrantyExpiry && (
                            <div className="col-md-4">
                              <strong>Hạn BH gốc của máy:</strong>{' '}
                              <span className="text-dark">{formatDate(rep.machineWarrantyExpiry)}</span>
                            </div>
                          )}
                          {rep.note && (
                            <div className="col-12">
                              <strong>Ghi chú phiếu:</strong> <span className="text-dark">{rep.note}</span>
                            </div>
                          )}
                        </div>

                        {/* Bảng dịch vụ / linh kiện */}
                        {(!Array.isArray(rep.items) || rep.items.length === 0) ? (
                          <div className="p-2.5 bg-light border rounded-3 small text-muted text-center">
                            Chưa nhập hạng mục dịch vụ / linh kiện (có thể bổ sung sau).
                          </div>
                        ) : (
                          <div className="table-responsive border rounded-3">
                            <table className="table table-sm align-middle mb-0 small">
                              <thead className="table-light text-secondary">
                                <tr>
                                  <th className="ps-3">Dịch vụ / Linh kiện thực hiện</th>
                                  <th className="text-center" style={{ width: '65px' }}>SL</th>
                                  <th className="text-end" style={{ width: '120px' }}>Đơn giá</th>
                                  <th className="text-center" style={{ width: '130px' }}>BH hạng mục</th>
                                  <th className="text-center pe-3" style={{ width: '120px' }}>Hạn BH mới</th>
                                </tr>
                              </thead>
                              <tbody>
                                {rep.items.map((it, idx) => (
                                  <tr key={it.id || idx}>
                                    <td className="ps-3">
                                      <strong className="text-dark">{it.serviceName}</strong>
                                      {it.note && <div className="text-muted" style={{ fontSize: '0.72rem' }}>Ghi chú: {it.note}</div>}
                                    </td>
                                    <td className="text-center">{it.quantity || 1}</td>
                                    <td className="text-end fw-semibold">{formatCurrency(it.price || 0)} đ</td>
                                    <td className="text-center">
                                      <span className="badge bg-light text-dark border">
                                        {it.warrantyPeriod || (it.warrantyMonths > 0 ? `${it.warrantyMonths} Tháng` : 'Không BH')}
                                      </span>
                                    </td>
                                    <td className="text-center pe-3">
                                      {it.warrantyExpiry ? formatDate(it.warrantyExpiry) : (rep.status === 'COMPLETED' ? '—' : <span className="text-warning-emphasis fw-semibold">Chờ hoàn tất</span>)}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}

                        <div className="d-flex justify-content-end align-items-center mt-2 pt-2 border-top">
                          <span className="small text-secondary me-2">Tổng chi phí phiếu:</span>
                          <span className="fw-bolder text-danger fs-6">{formatCurrency(rep.totalAmount || 0)} đ</span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="modal-footer bg-white border-top py-2.5 px-4">
            <button type="button" className="btn btn-secondary rounded-pill px-4 btn-sm fw-medium" onClick={onClose}>
              Đóng
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
