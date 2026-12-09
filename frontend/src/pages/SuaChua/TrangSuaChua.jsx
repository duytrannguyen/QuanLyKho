import React, { useState, useEffect, useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import {
  Wrench, Plus, Search, CheckCircle, RotateCcw, User, UserPlus, Phone,
  Laptop, Trash2, Printer, ShieldCheck, Edit3, X, AlertCircle, Eye, Cpu, List, FileText, XCircle, Clock
} from 'lucide-react';
import { useToast } from '../../contexts/notification/NguCanhThongBao';
import { apiSuaChua, apiLinhKien } from '../../api';
import {
  formatCurrency, parseCurrency, formatDate, getTodayDateString, getItemExpiryStatus,
  normalizePhoneInput, isValidVietnamPhone, taoThongTinKhachVangLai,
  INTAKE_WARRANTY_TYPES, getIntakeWarrantyMeta
} from '../../utils/dinh_dang';
import { printIntakeTicket, printPaymentInvoice } from '../../utils/inPhieuSuaChua';

// ======================================================================
// CÁC COMPONENT DÙNG CHUNG
// ======================================================================

const StatusBadge = ({ status }) => {
  switch (status) {
    case 'RECEIVED':
      return <span className="badge rounded-pill bg-warning-subtle text-warning-emphasis border border-warning-subtle px-2 py-1">Mới tiếp nhận</span>;
    case 'IN_REPAIR':
      return <span className="badge rounded-pill bg-info-subtle text-info-emphasis border border-info-subtle px-2 py-1">Đang sửa chữa</span>;
    case 'COMPLETED':
      return <span className="badge rounded-pill bg-success-subtle text-success-emphasis border border-success-subtle px-2 py-1">Đã hoàn tất</span>;
    case 'CANCELLED':
      return <span className="badge rounded-pill bg-danger-subtle text-danger-emphasis border border-danger-subtle px-2 py-1">Hủy / Trả về</span>;
    default:
      return <span className="badge rounded-pill bg-secondary-subtle text-secondary border px-2 py-1">{status || 'Chờ xử lý'}</span>;
  }
};

// ======================================================================
// COMPONENT 1: MODAL XEM CHI TIẾT & LƯU THÀNH CÔNG (TỐI ƯU MOBILE)
// ======================================================================
const OrderViewerModal = ({ order, type, onClose, onEdit, onStatusChange }) => {
  if (!order) return null;
  const isSuccess = type === 'SUCCESS';
  const intakeMeta = getIntakeWarrantyMeta(
    order.intakeWarrantyType,
    order.items,
    order.machineWarrantyExpiry,
    order.createdDate
  );
  const IntakeIcon = intakeMeta.icon;

  return (
    <div className="modal show d-block" tabIndex="-1" style={{ backgroundColor: 'rgba(15, 23, 42, 0.55)', zIndex: 1050 }}>
      <div className="modal-dialog modal-dialog-centered modal-xl modal-dialog-scrollable modal-fullscreen-md-down">
        <div className="modal-content border-0 shadow-lg rounded-3 overflow-hidden">
          <div className={`modal-header text-white py-3 px-3 px-md-4 ${isSuccess ? 'bg-success' : 'bg-dark'}`}>
            <h6 className="modal-title fw-bold d-flex flex-wrap align-items-center gap-2 mb-0 fs-6">
              {isSuccess ? <CheckCircle size={19} /> : <Wrench className="text-warning" size={19} />}
              <span>{isSuccess ? 'Hóa Đơn Dịch Vụ' : 'Chi Tiết Đơn'}</span>
              <span className="badge bg-white bg-opacity-25 font-monospace">{order.orderCode}</span>
            </h6>
            <button type="button" className="btn-close btn-close-white" onClick={onClose}></button>
          </div>

          <div className="modal-body p-3 p-md-4 bg-light bg-opacity-50">
            {isSuccess && (
              <div className="alert alert-success border-success-subtle bg-success-subtle text-success-emphasis rounded-3 mb-3 py-2 px-3 small d-flex align-items-start gap-2">
                <CheckCircle size={16} className="flex-shrink-0 mt-1" />
                <span>
                  Hóa đơn dịch vụ sửa chữa đã được cập nhật đồng bộ. Có thể tra cứu bảo hành bằng số điện thoại <strong>{order.customerPhone}</strong>.
                </span>
              </div>
            )}

            {/* Thanh phân loại bảo hành lúc nhận */}
            <div className={`p-3 rounded-3 border mb-3 d-flex flex-wrap justify-content-between align-items-center gap-2 ${
              intakeMeta.code === INTAKE_WARRANTY_TYPES.IN_WARRANTY
                ? 'bg-success bg-opacity-10 border-success-subtle'
                : intakeMeta.code === INTAKE_WARRANTY_TYPES.SERVICE_MACHINE
                ? 'bg-info bg-opacity-10 border-info-subtle'
                : 'bg-danger bg-opacity-10 border-danger-subtle'
            }`}>
              <div className="d-flex flex-wrap align-items-center gap-2">
                <span className={`badge rounded-pill px-3 py-1 d-inline-flex align-items-center gap-1 fw-bold ${intakeMeta.badgeClass}`}>
                  <IntakeIcon size={13} />
                  <span>{intakeMeta.label}</span>
                </span>
                {order.machineWarrantyExpiry && (
                  <span className="text-secondary small">
                    Hạn BH gốc: <strong className="text-dark">{formatDate(order.machineWarrantyExpiry)}</strong>
                  </span>
                )}
              </div>
              <div className="d-flex align-items-baseline gap-2 ms-auto">
                <span className="small text-secondary fw-semibold">Tổng tiền:</span>
                <span className="text-danger fw-bold fs-5">{formatCurrency(order.totalAmount)} đ</span>
              </div>
            </div>

            {/* Thông tin khách hàng & Tiến độ */}
            <div className="row g-3 mb-3">
              <div className={isSuccess ? 'col-12' : 'col-lg-7'}>
                <div className="bg-white rounded-3 border p-3 h-100">
                  <div className="text-uppercase text-muted fw-bold mb-2 pb-2 border-bottom" style={{ fontSize: '0.72rem', letterSpacing: '0.04em' }}>
                    Thông tin khách hàng &amp; thiết bị
                  </div>
                  <div className="row g-2 small">
                    <div className="col-12 col-sm-6">
                      <span className="text-muted">Khách hàng:</span>{' '}
                      <strong className="text-dark">{order.customerName}</strong>
                    </div>
                    <div className="col-12 col-sm-6">
                      <span className="text-muted">Số điện thoại:</span>{' '}
                      <strong className="text-dark font-monospace">{order.customerPhone}</strong>
                    </div>
                    <div className="col-12 col-sm-6">
                      <span className="text-muted">Dòng máy:</span>{' '}
                      <strong className="text-primary">{order.deviceModel}</strong>
                    </div>
                    {!isSuccess && (
                      <div className="col-12 col-sm-6">
                        <span className="text-muted">Số Serial:</span>{' '}
                        <span className="font-monospace fw-bold text-dark">{order.deviceSerial || '—'}</span>
                      </div>
                    )}
                    {isSuccess && (
                      <div className="col-12 col-sm-6">
                        <span className="text-muted">Hẹn trả máy:</span>{' '}
                        <strong className="text-danger">{formatDate(order.promisedDate) || '—'}</strong>
                      </div>
                    )}
                    {(!isSuccess || order.intakeCondition) && (
                      <div className="col-12 col-sm-6">
                        <span className="text-muted">Tình trạng lúc nhận:</span>{' '}
                        <span className="text-dark">{order.intakeCondition || '—'}</span>
                      </div>
                    )}
                    {!isSuccess && (
                      <div className="col-12 col-sm-6">
                        <span className="text-muted">Phụ kiện kèm:</span>{' '}
                        <span className="text-dark">{order.accessoriesReceived || '—'}</span>
                      </div>
                    )}
                    {order.note && !isSuccess && (
                      <div className="col-12 pt-2 mt-1 border-top">
                        <span className="text-muted">Ghi chú:</span>{' '}
                        <span className="text-dark">{order.note}</span>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {!isSuccess && (
                <div className="col-lg-5">
                  <div className="bg-white rounded-3 border p-3 h-100">
                    <div className="text-uppercase text-muted fw-bold mb-2 pb-2 border-bottom" style={{ fontSize: '0.72rem', letterSpacing: '0.04em' }}>
                      Tiến độ &amp; Bảo hành
                    </div>
                    <div className="row g-2 small">
                      <div className="col-6">
                        <span className="text-muted">Mã hóa đơn:</span>{' '}
                        <span className="badge bg-primary font-monospace">{order.orderCode}</span>
                      </div>
                      <div className="col-6">
                        <span className="text-muted">Kỹ thuật viên:</span>{' '}
                        <strong className="text-dark">{order.technicianName || '—'}</strong>
                      </div>
                      <div className="col-6">
                        <span className="text-muted">Ngày nhận:</span>{' '}
                        <span className="text-dark fw-medium">{formatDate(order.createdDate)}</span>
                      </div>
                      <div className="col-6">
                        <span className="text-muted">Hẹn trả máy:</span>{' '}
                        <strong className="text-danger">{formatDate(order.promisedDate) || '—'}</strong>
                      </div>
                      <div className="col-12">
                        <span className="text-muted">Bắt đầu tính BH:</span>{' '}
                        {order.status === 'COMPLETED' && order.completedAt ? (
                          <span className="text-success fw-bold">{formatDate(order.completedAt)}</span>
                        ) : (
                          <span className="text-warning-emphasis fw-semibold">Chờ hoàn tất (TT 3)</span>
                        )}
                      </div>
                      <div className="col-12 pt-2 mt-1 border-top d-flex flex-column flex-sm-row align-items-stretch align-items-sm-center justify-content-between gap-2">
                        <span className="fw-semibold text-secondary">Trạng thái:</span>
                        <select
                          className="form-select form-select-sm fw-bold border-primary shadow-sm"
                          value={order.status || 'RECEIVED'}
                          onChange={(e) => onStatusChange(order.id, e.target.value)}
                        >
                          <option value="RECEIVED">1. Mới tiếp nhận (RECEIVED)</option>
                          <option value="IN_REPAIR">2. Đang sửa chữa (IN_REPAIR)</option>
                          <option value="COMPLETED">3. Hoàn tất &amp; Giao khách (COMPLETED)</option>
                          <option value="CANCELLED">4. Hủy phiếu / Không sửa (CANCELLED)</option>
                        </select>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Danh sách dịch vụ: Desktop Table / Mobile Cards */}
            <div className="bg-white rounded-3 border overflow-hidden">
              <div className="px-3 py-2 bg-light border-bottom d-flex justify-content-between align-items-center">
                <h6 className="fw-bold mb-0 text-dark small text-uppercase">Danh sách dịch vụ &amp; Linh kiện bảo hành</h6>
                <span className="badge bg-secondary-subtle text-secondary rounded-pill">{order.items?.length || 0} mục</span>
              </div>

              {(!order.items || order.items.length === 0) ? (
                <div className="text-center py-4 px-3 text-muted small">
                  Chưa nhập dịch vụ / linh kiện thực hiện — có thể nhấn <strong>"Sửa đơn"</strong> để bổ sung sau khi kiểm tra xong.
                </div>
              ) : (
                <>
                  {/* Desktop Table */}
                  <div className="table-responsive d-none d-md-block">
                    <table className="table table-hover align-middle mb-0">
                      <thead className="table-light small text-uppercase text-secondary">
                        <tr>
                          <th className="ps-3 py-2 text-center" style={{ width: '55px' }}>STT</th>
                          <th className="py-2">Dịch vụ / Linh kiện</th>
                          <th className="py-2 text-center" style={{ width: '65px' }}>SL</th>
                          <th className="py-2 text-end" style={{ width: '130px' }}>Đơn giá</th>
                          <th className="py-2 text-center" style={{ width: '125px' }}>Bảo hành</th>
                          <th className="py-2 text-center" style={{ width: '130px' }}>Hạn bảo hành</th>
                          {!isSuccess && <th className="pe-3 py-2 text-end" style={{ width: '135px' }}>Trạng thái</th>}
                        </tr>
                      </thead>
                      <tbody>
                        {order.items.map((it, idx) => {
                          const itExp = getItemExpiryStatus(it.warrantyExpiry, it.warrantyPeriod, order.status);
                          const ItExpIcon = itExp.icon;
                          return (
                            <tr key={idx}>
                              <td className="ps-3 py-2 text-center fw-semibold text-muted">{idx + 1}</td>
                              <td className="py-2">
                                <div className="fw-semibold text-dark">{it.serviceName}</div>
                                {!isSuccess && it.note && (
                                  <div className="small text-muted mt-1 d-flex align-items-center gap-1">
                                    <AlertCircle size={12} className="flex-shrink-0" />
                                    <span>Ghi chú/Tem: {it.note}</span>
                                  </div>
                                )}
                              </td>
                              <td className="text-center">{it.quantity}</td>
                              <td className="text-end fw-medium text-nowrap">{formatCurrency(it.price)} đ</td>
                              <td className="text-center">
                                {it.warrantyPeriod ? (
                                  <span className="badge bg-light text-dark border">{it.warrantyPeriod}</span>
                                ) : it.warrantyMonths > 0 ? (
                                  <span className="badge bg-light text-dark border">{it.warrantyMonths} Tháng</span>
                                ) : (
                                  <span className="badge bg-secondary-subtle text-secondary">Không BH</span>
                                )}
                              </td>
                              <td className="text-center fw-bold text-dark text-nowrap">
                                {it.warrantyExpiry
                                  ? formatDate(it.warrantyExpiry)
                                  : (order.status === 'COMPLETED' ? '—' : <span className="text-warning-emphasis fw-semibold small">Chờ hoàn tất</span>)}
                              </td>
                              {!isSuccess && (
                                <td className="pe-3 text-end text-nowrap">
                                  <span className={`badge rounded-pill px-2 py-1 small d-inline-flex align-items-center gap-1 ${itExp.badge}`}>
                                    <ItExpIcon size={12} /> {itExp.text}
                                  </span>
                                </td>
                              )}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile Card List */}
                  <div className="d-md-none divide-y">
                    {order.items.map((it, idx) => {
                      const itExp = getItemExpiryStatus(it.warrantyExpiry, it.warrantyPeriod, order.status);
                      const ItExpIcon = itExp.icon;
                      return (
                        <div key={idx} className={`p-3 ${idx > 0 ? 'border-top' : ''}`}>
                          <div className="d-flex justify-content-between align-items-start gap-2 mb-1">
                            <div className="fw-semibold text-dark small">
                              <span className="text-muted me-1">#{idx + 1}</span>
                              {it.serviceName}
                            </div>
                            <div className="fw-bold text-danger text-nowrap small">
                              {formatCurrency(it.price)} đ
                            </div>
                          </div>

                          {!isSuccess && it.note && (
                            <div className="small text-muted mb-2 d-flex align-items-center gap-1">
                              <AlertCircle size={12} className="flex-shrink-0" />
                              <span>{it.note}</span>
                            </div>
                          )}

                          <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 small mt-2">
                            <div className="d-flex flex-wrap align-items-center gap-1">
                              <span className="badge bg-light text-dark border">SL: {it.quantity}</span>
                              {it.warrantyPeriod ? (
                                <span className="badge bg-light text-dark border">{it.warrantyPeriod}</span>
                              ) : it.warrantyMonths > 0 ? (
                                <span className="badge bg-light text-dark border">{it.warrantyMonths} Tháng</span>
                              ) : (
                                <span className="badge bg-secondary-subtle text-secondary">Không BH</span>
                              )}
                              <span className="text-muted">
                                Hạn:{' '}
                                <strong className="text-dark">
                                  {it.warrantyExpiry
                                    ? formatDate(it.warrantyExpiry)
                                    : (order.status === 'COMPLETED' ? '—' : 'Chờ hoàn tất')}
                                </strong>
                              </span>
                            </div>
                            {!isSuccess && (
                              <span className={`badge rounded-pill px-2 py-1 d-inline-flex align-items-center gap-1 ${itExp.badge}`}>
                                <ItExpIcon size={11} /> {itExp.text}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          </div>

          <div className="modal-footer bg-white border-top py-2 py-md-3 px-3 px-md-4 d-flex flex-column flex-md-row justify-content-between align-items-stretch align-items-md-center gap-2">
            <div className="d-flex flex-wrap gap-2">
              {!isSuccess && (
                <button type="button" className="btn btn-warning fw-semibold d-flex align-items-center justify-content-center flex-fill flex-md-grow-0 px-3" onClick={() => onEdit(order)}>
                  <Edit3 size={16} className="me-1" /> Sửa đơn
                </button>
              )}
              <button type="button" className="btn btn-outline-primary d-flex align-items-center justify-content-center flex-fill flex-md-grow-0" onClick={() => printIntakeTicket(order)}>
                <Printer size={16} className="me-1" /> In Nhận Máy
              </button>
              <button type="button" className="btn btn-outline-success d-flex align-items-center justify-content-center flex-fill flex-md-grow-0" onClick={() => printPaymentInvoice(order)}>
                <Printer size={16} className="me-1" /> In Thanh Toán
              </button>
            </div>
            <button type="button" className="btn btn-secondary px-4 fw-medium" onClick={onClose}>Đóng</button>
          </div>
        </div>
      </div>
    </div>
  );
};

// ======================================================================
// COMPONENT 2: MODAL CHỌN LINH KIỆN TỪ KHO (TỐI ƯU MOBILE)
// ======================================================================
const PartPickerModal = ({ availableParts, onClose, onPick }) => {
  const [term, setTerm] = useState('');

  const filtered = availableParts.filter(p => {
    if (!term.trim()) return true;
    const q = term.toLowerCase();
    return (p.name || '').toLowerCase().includes(q) || (p.sku || '').toLowerCase().includes(q);
  });

  return (
    <div className="modal show d-block" tabIndex="-1" style={{ backgroundColor: 'rgba(15, 23, 42, 0.55)', zIndex: 1060 }}>
      <div className="modal-dialog modal-dialog-centered modal-lg modal-dialog-scrollable modal-fullscreen-md-down">
        <div className="modal-content border-0 shadow-lg rounded-3 overflow-hidden">
          <div className="modal-header bg-white border-bottom py-3 px-3 px-md-4">
            <div>
              <h6 className="modal-title fw-bold text-dark d-flex align-items-center mb-0 fs-6">
                <Cpu size={19} className="me-2 text-primary" /> Chọn Linh Kiện Từ Kho
              </h6>
              <small className="text-muted d-block mt-1">Tự động điền đơn giá, bảo hành và trừ tồn kho</small>
            </div>
            <button type="button" className="btn-close" onClick={onClose}></button>
          </div>

          <div className="p-3 bg-light border-bottom">
            <div className="input-group">
              <span className="input-group-text bg-white border-end-0 text-muted">
                <Search size={16} />
              </span>
              <input
                type="text"
                className="form-control border-start-0 ps-0 bg-white"
                placeholder="Tìm tên linh kiện, mã SKU..."
                value={term}
                onChange={e => setTerm(e.target.value)}
                autoFocus
              />
            </div>
          </div>

          <div className="modal-body p-0 overflow-y-auto" style={{ maxHeight: '65vh' }}>
            {filtered.length === 0 ? (
              <div className="text-center py-5 text-muted">
                <Cpu size={36} className="text-secondary opacity-50 mb-2" />
                <div>Không tìm thấy linh kiện.</div>
              </div>
            ) : (
              <>
                {/* Desktop Table */}
                <div className="table-responsive d-none d-md-block">
                  <table className="table table-hover align-middle mb-0">
                    <thead className="table-light small text-uppercase text-secondary">
                      <tr>
                        <th className="ps-3 text-center" style={{ width: '55px' }}>STT</th>
                        <th>Mã SKU</th>
                        <th>Tên linh kiện &amp; Thông số</th>
                        <th className="text-center">Tồn kho</th>
                        <th className="text-end">Giá bán lẻ</th>
                        <th className="text-center">Bảo hành</th>
                        <th className="pe-3 text-end"></th>
                      </tr>
                    </thead>
                    <tbody>
                      {filtered.map((part, idx) => (
                        <tr key={part.id} style={{ cursor: 'pointer' }} onClick={() => onPick(part)}>
                          <td className="ps-3 text-center fw-semibold text-muted">{idx + 1}</td>
                          <td className="text-nowrap"><span className="badge bg-light text-dark font-monospace border px-2 py-1">{part.sku}</span></td>
                          <td>
                            <div className="fw-semibold text-dark">{part.name}</div>
                            {part.note && <small className="text-muted d-block">{part.note}</small>}
                          </td>
                          <td className="text-center text-nowrap">
                            <span className={`badge rounded-pill px-2 py-1 ${part.quantity > 5 ? 'bg-success-subtle text-success-emphasis' : 'bg-warning-subtle text-warning-emphasis'}`}>
                              Còn {part.quantity}
                            </span>
                          </td>
                          <td className="text-end fw-bold text-primary text-nowrap">
                            {part.retailPrice ? `${formatCurrency(part.retailPrice)}đ` : '0đ'}
                          </td>
                          <td className="text-center text-nowrap">
                            <span className="badge bg-light text-secondary border">
                              {part.warrantyPeriod || (part.warrantyMonths ? `${part.warrantyMonths}T` : 'Không BH')}
                            </span>
                          </td>
                          <td className="pe-3 text-end">
                            <button
                              type="button"
                              className="btn btn-sm btn-primary rounded-pill px-3 fw-medium"
                              onClick={(e) => { e.stopPropagation(); onPick(part); }}
                            >
                              Chọn
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Card List */}
                <div className="d-md-none">
                  {filtered.map((part, idx) => (
                    <div
                      key={part.id}
                      className={`p-3 ${idx > 0 ? 'border-top' : ''}`}
                      style={{ cursor: 'pointer' }}
                      onClick={() => onPick(part)}
                    >
                      <div className="d-flex justify-content-between align-items-start gap-2 mb-1">
                        <div>
                          <span className="badge bg-light text-dark font-monospace border me-1">#{idx + 1}</span>
                          <span className="badge bg-light text-primary font-monospace border">{part.sku}</span>
                        </div>
                        <span className={`badge rounded-pill px-2 py-1 ${part.quantity > 5 ? 'bg-success-subtle text-success-emphasis' : 'bg-warning-subtle text-warning-emphasis'}`}>
                          Còn {part.quantity}
                        </span>
                      </div>

                      <div className="fw-semibold text-dark mt-1">{part.name}</div>
                      {part.note && <small className="text-muted d-block">{part.note}</small>}

                      <div className="d-flex justify-content-between align-items-center mt-2 pt-2 border-top">
                        <div className="d-flex align-items-center gap-2">
                          <span className="fw-bold text-primary">
                            {part.retailPrice ? `${formatCurrency(part.retailPrice)}đ` : '0đ'}
                          </span>
                          <span className="badge bg-light text-secondary border">
                            {part.warrantyPeriod || (part.warrantyMonths ? `${part.warrantyMonths}T` : 'Không BH')}
                          </span>
                        </div>
                        <button
                          type="button"
                          className="btn btn-sm btn-primary rounded-pill px-3 fw-medium"
                          onClick={(e) => { e.stopPropagation(); onPick(part); }}
                        >
                          Chọn
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>

          <div className="modal-footer bg-light py-2 px-3 px-md-4">
            <button type="button" className="btn btn-secondary w-100 w-md-auto rounded-pill px-4" onClick={onClose}>Đóng</button>
          </div>
        </div>
      </div>
    </div>
  );
};

// ======================================================================
// COMPONENT CHÍNH: TRANG SỬA CHỮA (TỐI ƯU DESKTOP & MOBILE)
// ======================================================================
export default function TrangSuaChua() {
  const { showToast, confirm } = useToast();
  const location = useLocation();

  const [activeTab, setActiveTab] = useState('FORM');
  const [orders, setOrders] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');

  const [editingOrderId, setEditingOrderId] = useState(null);
  const [editingOrderCode, setEditingOrderCode] = useState('');

  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [deviceModel, setDeviceModel] = useState('');
  const [deviceSerial, setDeviceSerial] = useState('');
  const [intakeCondition, setIntakeCondition] = useState('');
  const [accessoriesReceived, setAccessoriesReceived] = useState('');
  const [promisedDate, setPromisedDate] = useState('');
  const [orderStatus, setOrderStatus] = useState('RECEIVED');
  const [technicianName, setTechnicianName] = useState('');
  const [createdDate, setCreatedDate] = useState(() => getTodayDateString());
  const [note, setNote] = useState('');
  const [intakeWarrantyType, setIntakeWarrantyType] = useState(INTAKE_WARRANTY_TYPES.SERVICE_MACHINE);
  const [machineWarrantyExpiry, setMachineWarrantyExpiry] = useState('');
  const [sourceOrderCode, setSourceOrderCode] = useState('');

  const [activeFilterStatus, setActiveFilterStatus] = useState('ALL');
  const [activeWarrantyFilter, setActiveWarrantyFilter] = useState('ALL');

  const [services, setServices] = useState([{ serviceName: '', sku: '', price: '', quantity: 1, warrantyPeriod: '1 Tháng', note: '' }]);

  const [warrantyEligibility, setWarrantyEligibility] = useState(null);
  const [isCheckingEligibility, setIsCheckingEligibility] = useState(false);

  const [availableParts, setAvailableParts] = useState([]);
  const [showPartPickerModal, setShowPartPickerModal] = useState(false);

  const [completedOrder, setCompletedOrder] = useState(null);
  const [selectedOrderDetail, setSelectedOrderDetail] = useState(null);

  useEffect(() => {
    fetchOrders();
    fetchAvailableParts();
    if (location.state?.editOrder) handleEditOrder(location.state.editOrder);
    const params = new URLSearchParams(location.search);
    if (params.get('prefillSerial') || params.get('serial')) setDeviceSerial(params.get('prefillSerial') || params.get('serial'));
    if (params.get('prefillCustomer') || params.get('customer')) setCustomerName(params.get('prefillCustomer') || params.get('customer'));
    if (params.get('prefillPhone') || params.get('phone')) setCustomerPhone(params.get('prefillPhone') || params.get('phone'));
    if (params.get('prefillModel') || params.get('device')) setDeviceModel(params.get('prefillModel') || params.get('device'));
    if (params.get('prefillSourceOrder')) setSourceOrderCode(params.get('prefillSourceOrder'));
    if (params.get('prefillExpiry')) setMachineWarrantyExpiry(params.get('prefillExpiry'));
    const pfWarrantyType = params.get('prefillWarrantyType');
    if (
      pfWarrantyType === INTAKE_WARRANTY_TYPES.IN_WARRANTY ||
      pfWarrantyType === INTAKE_WARRANTY_TYPES.OUT_OF_WARRANTY ||
      pfWarrantyType === INTAKE_WARRANTY_TYPES.SERVICE_MACHINE
    ) {
      setIntakeWarrantyType(pfWarrantyType);
    }
  }, [location.state, location.search]);

  useEffect(() => {
    const cleanSerial = (deviceSerial || '').trim();
    const cleanSrcOrder = (sourceOrderCode || '').trim();
    if (!cleanSerial && !cleanSrcOrder) {
      setWarrantyEligibility(null);
      return;
    }
    const timer = setTimeout(() => {
      checkSerialEligibility(cleanSerial, customerPhone, createdDate, cleanSrcOrder);
    }, 450);
    return () => clearTimeout(timer);
  }, [deviceSerial, createdDate, sourceOrderCode]);

  const checkSerialEligibility = async (serial, phone, intakeDateStr, orderCodeStr) => {
    if (!serial && !orderCodeStr) return;
    setIsCheckingEligibility(true);
    try {
      const res = await apiSuaChua.checkWarrantyEligibility(serial, phone, intakeDateStr, orderCodeStr);
      const data = res.data?.data || res.data || null;
      setWarrantyEligibility(data);
      if (data && !editingOrderId) {
        if (!customerName.trim() && data.customerName) setCustomerName(data.customerName);
        if (!customerPhone.trim() && data.customerPhone) setCustomerPhone(data.customerPhone);
        if (!deviceModel.trim() && data.deviceModel) setDeviceModel(data.deviceModel);
        if (data.warrantyExpiry) setMachineWarrantyExpiry(String(data.warrantyExpiry).slice(0, 10));
        if (data.sourceOrderCode && !sourceOrderCode) setSourceOrderCode(data.sourceOrderCode);
        if (data.suggestedIntakeWarrantyType) {
          setIntakeWarrantyType(data.suggestedIntakeWarrantyType);
        }
      }
    } catch (e) {
      console.warn('Lỗi kiểm tra tính hợp lệ bảo hành:', e);
      setWarrantyEligibility(null);
    } finally {
      setIsCheckingEligibility(false);
    }
  };

  const fetchAvailableParts = async () => {
    try {
      const res = await apiLinhKien.getAvailable();
      setAvailableParts(res.data?.data || res.data || []);
    } catch (err) {
      console.error('Lỗi kho:', err);
    }
  };

  const fetchOrders = async (keyword = '') => {
    setIsLoading(true);
    try {
      const res = await apiSuaChua.getOrders(keyword ? { keyword } : {});
      setOrders(res.data?.data || res.data || []);
    } catch (err) {
      console.error('Lỗi đơn:', err);
    } finally {
      setIsLoading(false);
    }
  };

  const handleAddServiceRow = () =>
    setServices([...services, { serviceName: '', sku: '', price: '', quantity: 1, warrantyPeriod: '1 Tháng', note: '' }]);

  const handleRemoveServiceRow = (index) => {
    if (services.length <= 1) return setServices([{ serviceName: '', price: '', quantity: 1, warrantyPeriod: '1 Tháng', note: '' }]);
    setServices(services.filter((_, i) => i !== index));
  };

  const handleUpdateServiceField = (index, field, value) => {
    const updated = [...services];
    updated[index] = { ...updated[index], [field]: value };
    setServices(updated);
  };

  const handlePickPart = (part) => {
    const months = part.warrantyMonths !== undefined ? part.warrantyMonths : 1;
    const period = part.warrantyPeriod || (months > 0 ? `${months} Tháng` : 'Không bảo hành');
    const newRow = { serviceName: part.name, sku: part.sku, price: part.retailPrice || 0, quantity: 1, warrantyPeriod: period, partStock: part.quantity, note: '' };
    if (services.length === 1 && !services[0].serviceName.trim() && !services[0].price) setServices([newRow]);
    else setServices([...services, newRow]);
    setShowPartPickerModal(false);
    showToast(`Đã thêm: ${part.name}`, 'success');
  };

  const resetForm = () => {
    setEditingOrderId(null); setEditingOrderCode(''); setCustomerName(''); setCustomerPhone('');
    setDeviceModel(''); setDeviceSerial(''); setIntakeCondition(''); setAccessoriesReceived('');
    setPromisedDate(''); setOrderStatus('RECEIVED'); setTechnicianName(''); setCreatedDate(getTodayDateString());
    setNote(''); setIntakeWarrantyType(INTAKE_WARRANTY_TYPES.SERVICE_MACHINE);
    setMachineWarrantyExpiry(''); setSourceOrderCode('');
    setWarrantyEligibility(null); setServices([{ serviceName: '', price: '', quantity: 1, warrantyPeriod: '1 Tháng', note: '' }]);
  };

  const handleEditOrder = (order) => {
    setActiveTab('FORM');
    setEditingOrderId(order.id); setEditingOrderCode(order.orderCode); setCustomerName(order.customerName || ''); setCustomerPhone(order.customerPhone || '');
    setDeviceModel(order.deviceModel || ''); setDeviceSerial(order.deviceSerial || ''); setIntakeCondition(order.intakeCondition || ''); setAccessoriesReceived(order.accessoriesReceived || '');
    setPromisedDate(order.promisedDate ? String(order.promisedDate).slice(0, 10) : ''); setOrderStatus(order.status || 'RECEIVED'); setTechnicianName(order.technicianName || '');
    setNote(order.note || ''); if (order.createdDate) setCreatedDate(order.createdDate.slice(0, 10));
    const meta = getIntakeWarrantyMeta(order.intakeWarrantyType, order.items, order.machineWarrantyExpiry, order.createdDate);
    setIntakeWarrantyType(meta.code);
    setMachineWarrantyExpiry(order.machineWarrantyExpiry ? String(order.machineWarrantyExpiry).slice(0, 10) : '');
    setSourceOrderCode(order.sourceOrderCode || '');

    if (order.items && order.items.length > 0) {
      setServices(order.items.map(it => ({
        serviceName: it.serviceName || '', sku: it.sku || '', price: it.price || 0, quantity: it.quantity || 1,
        warrantyPeriod: it.warrantyPeriod || (it.warrantyMonths > 0 ? `${it.warrantyMonths} Tháng` : 'Không bảo hành'),
        warrantyExpiry: it.warrantyExpiry ? String(it.warrantyExpiry).slice(0, 10) : '', note: it.note || ''
      })));
    } else setServices([{ serviceName: '', price: '', quantity: 1, warrantyPeriod: '1 Tháng', note: '' }]);

    window.scrollTo({ top: 0, behavior: 'smooth' });
    showToast(`Đang sửa hóa đơn ${order.orderCode}`, 'info');
  };

  const handleSaveOrder = async () => {
    if (!customerName.trim() || !customerPhone.trim()) return showToast('Vui lòng nhập Tên khách hàng và Số điện thoại', 'danger');
    const cleanPhone = normalizePhoneInput(customerPhone);
    if (!isValidVietnamPhone(cleanPhone)) {
      return showToast('Số điện thoại không hợp lệ (Vui lòng nhập 10 chữ số, bắt đầu bằng 03, 05, 07, 08, 09)', 'danger');
    }
    if (!deviceModel.trim()) return showToast('Vui lòng nhập Tên máy', 'danger');

    const validServices = services.filter(s => (s.serviceName || '').trim().length > 0);

    for (let i = 0; i < services.length; i++) {
      const s = services[i];
      const sName = (s.serviceName || '').trim();
      const wPeriod = (s.warrantyPeriod || '').trim();
      const sNote = (s.note || '').trim();
      if (!sName) continue;
      if (!wPeriod) return showToast(`Dòng ${i + 1}: Bắt buộc nhập Bảo hành`, 'danger');
      if (intakeWarrantyType !== INTAKE_WARRANTY_TYPES.IN_WARRANTY && wPeriod.toLowerCase().includes('theo bh')) {
        return showToast(`Dòng ${i + 1}: Máy phân loại ${intakeWarrantyType === INTAKE_WARRANTY_TYPES.SERVICE_MACHINE ? 'Máy làm dịch vụ' : 'Hết hạn bảo hành'} nên không thể chọn "Theo BH máy". Vui lòng chọn thời hạn BH riêng cho dịch vụ/linh kiện!`, 'danger');
      }
      if ((wPeriod.toLowerCase().includes('từ chối') || wPeriod.toLowerCase().includes('tu choi')) && !sNote) {
        return showToast(`Dòng ${i + 1}: Từ chối bảo hành bắt buộc nhập ghi chú`, 'danger');
      }
    }

    if (warrantyEligibility?.isReturned) {
      if (intakeWarrantyType === INTAKE_WARRANTY_TYPES.IN_WARRANTY) {
        return showToast('Máy đã thu lại về kho, gói bảo hành cũ đã bị hủy. Chỉ được chọn phân loại Hết hạn bảo hành (sửa chữa tính phí)!', 'danger');
      }
      for (let i = 0; i < validServices.length; i++) {
        const s = validServices[i];
        const sPrice = parseFloat(s.price) || 0;
        const wPeriod = (s.warrantyPeriod || '').toLowerCase();
        const sName = (s.serviceName || '').toLowerCase();
        if (sPrice <= 0 || wPeriod.includes('theo bh') || wPeriod.includes('bảo hành') || sName.includes('bảo hành') || sName.includes('rma')) {
          return showToast(`Dòng ${i + 1}: Máy này đã được thu lại về kho, gói bảo hành cũ đã BỊ HỦY. Chỉ nhận sửa chữa dịch vụ tính phí (nhập đơn giá > 0đ)!`, 'danger');
        }
      }
    }

    if (!await confirm(`Xác nhận ${editingOrderId ? 'cập nhật' : 'lưu mới'} đơn dịch vụ cho ${customerName}?`)) return;

    setIsLoading(true);
    try {
      const payload = {
        customerName: customerName.trim(), customerPhone: cleanPhone, deviceModel: deviceModel.trim(),
        deviceSerial: deviceSerial ? deviceSerial.trim() : null, intakeCondition: intakeCondition ? intakeCondition.trim() : null,
        accessoriesReceived: accessoriesReceived ? accessoriesReceived.trim() : null, promisedDate: promisedDate || null,
        status: orderStatus || 'RECEIVED', technicianName: technicianName.trim(), createdDate, note: note.trim(),
        intakeWarrantyType,
        machineWarrantyExpiry: machineWarrantyExpiry || null,
        sourceOrderCode: sourceOrderCode ? sourceOrderCode.trim() : null,
        services: validServices.map(s => {
          const periodText = s.warrantyPeriod ? String(s.warrantyPeriod).trim() : 'Không bảo hành';
          let calculatedMonths = 0;
          const lower = periodText.toLowerCase();
          if (!lower.includes('không') && !lower.includes('từ chối') && !lower.includes('theo bh') && lower !== '0' && lower !== 'none') {
            const match = lower.match(/(\d+)/);
            if (match) {
              const val = parseInt(match[1], 10);
              if (lower.includes('năm') || lower.includes('nam')) calculatedMonths = val * 12;
              else if (lower.includes('ngày') || lower.includes('ngay')) calculatedMonths = Math.ceil(val / 30);
              else calculatedMonths = val;
            }
          }
          return {
            serviceName: s.serviceName.trim(),
            sku: s.sku || null,
            price: parseFloat(s.price) || 0,
            quantity: parseInt(s.quantity) || 1,
            warrantyMonths: calculatedMonths,
            warrantyPeriod: periodText,
            note: s.note ? s.note.trim() : ''
          };
        })
      };

      let res;
      if (editingOrderId) {
        res = await apiSuaChua.updateOrder(editingOrderId, payload);
        showToast('Cập nhật thành công!', 'success');
      } else {
        res = await apiSuaChua.createOrder(payload);
        showToast('Lưu mới thành công!', 'success');
      }

      setCompletedOrder(res.data?.data || res.data);
      resetForm();
      fetchOrders();
    } catch (err) {
      showToast(err.userMessage || err.message || 'Lỗi khi lưu', 'danger');
    } finally {
      setIsLoading(false);
    }
  };

  const handleQuickStatusChange = async (orderId, newStatus) => {
    if (!orderId || !newStatus) return;
    try {
      const res = await apiSuaChua.updateOrderStatus(orderId, newStatus);
      const updatedOrder = res?.data?.data || res?.data;
      showToast(`Đã chuyển trạng thái: ${newStatus}`, 'success');
      fetchOrders();
      if (selectedOrderDetail && selectedOrderDetail.id === orderId) {
        setSelectedOrderDetail(updatedOrder && updatedOrder.id ? updatedOrder : { ...selectedOrderDetail, status: newStatus });
      }
    } catch (err) {
      showToast(err.userMessage || err.message || 'Lỗi cập nhật trạng thái', 'danger');
    }
  };

  const totalAmount = useMemo(
    () => services.reduce((sum, s) => sum + (parseFloat(s.price) || 0) * (parseInt(s.quantity) || 1), 0),
    [services]
  );

  const statusCounts = useMemo(() => {
    const counts = { ALL: orders.length, RECEIVED: 0, IN_REPAIR: 0, COMPLETED: 0, CANCELLED: 0 };
    orders.forEach(o => {
      const st = o.status || 'RECEIVED';
      if (counts[st] !== undefined) counts[st] += 1;
    });
    return counts;
  }, [orders]);

  const filteredOrders = useMemo(() => {
    return orders.filter(ord => {
      const matchStatus = activeFilterStatus === 'ALL' || (ord.status || 'RECEIVED') === activeFilterStatus;
      if (!matchStatus) return false;
      if (activeWarrantyFilter === 'ALL') return true;
      const meta = getIntakeWarrantyMeta(ord.intakeWarrantyType, ord.items, ord.machineWarrantyExpiry, ord.createdDate);
      return meta.code === activeWarrantyFilter;
    });
  }, [orders, activeFilterStatus, activeWarrantyFilter]);

  const clearMachineWarrantyOnServices = () => {
    setServices(prev =>
      prev.map(s =>
        String(s.warrantyPeriod || '').toLowerCase().includes('theo bh')
          ? { ...s, warrantyPeriod: '1 Tháng' }
          : s
      )
    );
  };

  return (
    <div className="container-fluid px-2 px-sm-3 px-md-4 py-3 py-md-4 bg-light min-vh-100">
      {/* ================= TOP BAR: TIÊU ĐỀ + SEGMENTED TAB FULL-WIDTH MOBILE ================= */}
      <div className="d-flex flex-column flex-md-row justify-content-between align-items-stretch align-items-md-center gap-3 mb-3">
        <div>
          <h4 className="fw-bold text-dark d-flex align-items-center gap-2 mb-0 fs-5 fs-md-4">
            <span className="p-2 rounded-3 bg-warning-subtle text-warning-emphasis d-inline-flex">
              <Wrench size={19} />
            </span>
            <span>Quản Lý Sửa Chữa &amp; Dịch Vụ</span>
          </h4>
          <p className="text-secondary small mb-0 mt-1 d-none d-sm-block">
            Tiếp nhận sửa chữa, theo dõi tiến độ, in phiếu bảo hành và tra cứu lịch sử
          </p>
        </div>

        <div className="bg-white border rounded-pill p-1 shadow-sm d-flex gap-1" role="tablist">
          <button
            type="button"
            className={`btn btn-sm rounded-pill px-3 py-2 fw-semibold flex-fill d-flex align-items-center justify-content-center gap-2 ${
              activeTab === 'FORM' ? 'btn-primary shadow-sm' : 'btn-light bg-transparent border-0 text-secondary'
            }`}
            onClick={() => setActiveTab('FORM')}
          >
            {editingOrderId ? <Edit3 size={15} /> : <FileText size={15} />}
            <span className="text-truncate">{editingOrderId ? `Sửa: ${editingOrderCode}` : 'Tạo Đơn Mới'}</span>
          </button>
          <button
            type="button"
            className={`btn btn-sm rounded-pill px-3 py-2 fw-semibold flex-fill d-flex align-items-center justify-content-center gap-2 ${
              activeTab === 'LIST' ? 'btn-primary shadow-sm' : 'btn-light bg-transparent border-0 text-secondary'
            }`}
            onClick={() => setActiveTab('LIST')}
          >
            <List size={15} />
            <span>Danh Sách</span>
            <span className={`badge rounded-pill ${activeTab === 'LIST' ? 'bg-white text-primary' : 'bg-secondary-subtle text-dark'}`}>
              {orders.length}
            </span>
          </button>
        </div>
      </div>

      {/* ================= TAB 1: FORM TIẾP NHẬN / CẬP NHẬT ================= */}
      {activeTab === 'FORM' && (
        <div className="fade show active">
          {/* Gợi ý bảo hành dùng chung cho cả Desktop Table và Mobile Card */}
          <datalist id="warranty-suggestions-list">
            {intakeWarrantyType === INTAKE_WARRANTY_TYPES.IN_WARRANTY && (
              <option value="Theo BH máy (Còn hạn)" />
            )}
            <option value="Từ chối bảo hành" />
            <option value="Không bảo hành" />
            <option value="Bao test 7 ngày" />
            <option value="1 Tháng" />
            <option value="3 Tháng" />
            <option value="6 Tháng" />
            <option value="12 Tháng" />
          </datalist>

          {/* Thanh thông báo duy nhất khi ở chế độ Chỉnh sửa */}
          {editingOrderId && (
            <div className="alert alert-warning border-warning-subtle bg-warning-subtle text-warning-emphasis rounded-3 py-2 px-3 mb-3 d-flex flex-wrap justify-content-between align-items-center gap-2 shadow-sm">
              <div className="d-flex align-items-center gap-2 small fw-semibold">
                <Edit3 size={16} className="flex-shrink-0" />
                <span>Đang sửa hóa đơn <strong className="text-danger font-monospace">{editingOrderCode}</strong></span>
              </div>
              <button
                type="button"
                className="btn btn-sm btn-outline-dark rounded-pill px-3 py-1 d-flex align-items-center gap-1 bg-white"
                onClick={resetForm}
              >
                <X size={14} /> Hủy sửa &amp; Tạo mới
              </button>
            </div>
          )}

          {/* HÀNG 1: KHÁCH HÀNG & THIẾT BỊ (7) | ĐIỀU PHỐI & TIẾN ĐỘ (5) */}
          <div className="row g-3 mb-3">
            {/* Khối trái: Khách hàng & Thiết bị */}
            <div className="col-lg-7">
              <div className="card border-0 shadow-sm rounded-3 h-100">
                <div className="card-header bg-white border-bottom py-2 px-3 d-flex justify-content-between align-items-center gap-2">
                  <h6 className="fw-bold mb-0 text-dark d-flex align-items-center gap-2 small text-uppercase">
                    <User size={16} className="text-primary" />
                    <span>Khách hàng &amp; Thiết bị</span>
                  </h6>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-primary py-1 px-2 px-sm-3 rounded-pill fw-semibold d-flex align-items-center gap-1 text-nowrap"
                    onClick={() => {
                      const walkIn = taoThongTinKhachVangLai();
                      setCustomerName(walkIn.customerName);
                      setCustomerPhone(walkIn.customerPhone);
                    }}
                  >
                    <UserPlus size={14} /> <span>Khách vãng lai</span>
                  </button>
                </div>
                <div className="card-body p-3">
                  <div className="row g-2 g-md-3">
                    <div className="col-12 col-sm-6">
                      <label className="form-label text-secondary fw-semibold small mb-1">Tên khách hàng <span className="text-danger">*</span></label>
                      <div className="input-group">
                        <span className="input-group-text bg-light text-muted"><User size={15} /></span>
                        <input className="form-control" placeholder="Nhập họ tên khách..." value={customerName} onChange={e => setCustomerName(e.target.value)} />
                      </div>
                    </div>

                    <div className="col-12 col-sm-6">
                      <label className="form-label text-secondary fw-semibold small mb-1">Số điện thoại <span className="text-danger">*</span></label>
                      <div className="input-group">
                        <span className="input-group-text bg-light text-muted"><Phone size={15} /></span>
                        <input type="tel" inputMode="tel" className="form-control font-monospace" placeholder="09xx xxx xxx" value={customerPhone} onChange={e => setCustomerPhone(e.target.value)} />
                      </div>
                    </div>

                    <div className="col-12 col-sm-7">
                      <label className="form-label text-secondary fw-semibold small mb-1">Tên máy <span className="text-danger">*</span></label>
                      <div className="input-group">
                        <span className="input-group-text bg-light text-muted"><Laptop size={15} /></span>
                        <input className="form-control" placeholder="VD: Dell XPS 13 9310..." value={deviceModel} onChange={e => setDeviceModel(e.target.value)} />
                      </div>
                    </div>

                    <div className="col-12 col-sm-5">
                      <label className="form-label text-secondary fw-semibold small mb-1 d-flex justify-content-between align-items-center">
                        <span>Số Serial máy</span>
                        {isCheckingEligibility && (
                          <span className="spinner-border spinner-border-sm text-primary" style={{ width: '12px', height: '12px' }}></span>
                        )}
                      </label>
                      <input
                        className="form-control font-monospace"
                        placeholder="Nhập serial tra cứu..."
                        value={deviceSerial}
                        onChange={e => setDeviceSerial(e.target.value)}
                      />
                    </div>

                    <div className="col-12 col-sm-6">
                      <label className="form-label text-secondary fw-semibold small mb-1">Tình trạng lúc nhận</label>
                      <input
                        className="form-control"
                        placeholder="VD: Trầy vỏ, không lên nguồn..."
                        value={intakeCondition}
                        onChange={e => setIntakeCondition(e.target.value)}
                      />
                    </div>

                    <div className="col-12 col-sm-6">
                      <label className="form-label text-secondary fw-semibold small mb-1">Phụ kiện kèm theo</label>
                      <input
                        className="form-control"
                        placeholder="VD: Sạc zin, túi chống sốc..."
                        value={accessoriesReceived}
                        onChange={e => setAccessoriesReceived(e.target.value)}
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Khối phải: Điều phối & Tiến độ */}
            <div className="col-lg-5">
              <div className="card border-0 shadow-sm rounded-3 h-100">
                <div className="card-header bg-white border-bottom py-2 px-3 d-flex align-items-center">
                  <h6 className="fw-bold mb-0 text-dark d-flex align-items-center gap-2 small text-uppercase">
                    <Clock size={16} className="text-primary" />
                    <span>Điều phối &amp; Tiến độ</span>
                  </h6>
                </div>
                <div className="card-body p-3">
                  <div className="row g-2 g-md-3">
                    <div className="col-12 col-sm-6">
                      <label className="form-label text-secondary fw-semibold small mb-1">Trạng thái xử lý</label>
                      <select
                        className="form-select fw-semibold"
                        value={orderStatus}
                        onChange={e => setOrderStatus(e.target.value)}
                      >
                        <option value="RECEIVED">1. Mới tiếp nhận</option>
                        <option value="IN_REPAIR">2. Đang sửa chữa</option>
                        <option value="COMPLETED">3. Hoàn tất &amp; Giao khách</option>
                        <option value="CANCELLED">4. Hủy phiếu</option>
                      </select>
                    </div>

                    <div className="col-12 col-sm-6">
                      <label className="form-label text-secondary fw-semibold small mb-1">Kỹ thuật viên</label>
                      <input
                        className="form-control"
                        placeholder="Tên KTV phụ trách..."
                        value={technicianName}
                        onChange={e => setTechnicianName(e.target.value)}
                      />
                    </div>

                    <div className="col-6">
                      <label className="form-label text-secondary fw-semibold small mb-1">Ngày tạo đơn</label>
                      <input
                        type="date"
                        className="form-control"
                        value={createdDate}
                        onChange={e => setCreatedDate(e.target.value)}
                      />
                    </div>

                    <div className="col-6">
                      <label className="form-label text-secondary fw-semibold small mb-1">Ngày hẹn giao</label>
                      <input
                        type="date"
                        className="form-control"
                        value={promisedDate}
                        onChange={e => setPromisedDate(e.target.value)}
                      />
                    </div>

                    <div className="col-12">
                      <label className="form-label text-secondary fw-semibold small mb-1">Ghi chú chung</label>
                      <textarea
                        rows={2}
                        className="form-control"
                        placeholder="Lưu ý thêm về yêu cầu của khách, mật khẩu máy..."
                        value={note}
                        onChange={e => setNote(e.target.value)}
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* HÀNG 2: CẢNH BÁO / KẾT QUẢ TRA CỨU SERIAL */}
          {warrantyEligibility?.isReturned && (
            <div className="alert alert-danger border border-danger border-opacity-50 d-flex align-items-start gap-2 gap-md-3 p-3 rounded-3 shadow-sm mb-3">
              <XCircle className="text-danger flex-shrink-0 mt-1" size={20} />
              <div className="flex-grow-1 small">
                <div className="fw-bold text-danger d-flex align-items-center gap-2 flex-wrap">
                  <span>TỪ CHỐI TIẾP NHẬN BẢO HÀNH MIỄN PHÍ</span>
                  <span className="badge bg-danger text-white">MÁY ĐÃ THU LẠI VỀ KHO</span>
                </div>
                <div className="text-danger-emphasis mt-1">
                  {warrantyEligibility.reason || 'Máy này đã được shop thu lại về kho. Toàn bộ chính sách và quyền lợi bảo hành cho khách hàng trước đó đã BỊ HỦY HOÀN TOÀN.'}
                </div>
                {warrantyEligibility.previousCustomerName && (
                  <div className="text-muted mt-1">
                    Khách hàng cũ: <strong>{warrantyEligibility.previousCustomerName}</strong> ({warrantyEligibility.previousCustomerPhone || 'Không rõ SĐT'})
                  </div>
                )}
                <div className="fw-semibold text-danger mt-1">
                  Cửa hàng CHỈ TIẾP NHẬN sửa chữa dịch vụ tính phí. Không áp dụng bảo hành miễn phí (giá 0đ hoặc Theo BH máy) cho serial này!
                </div>
              </div>
            </div>
          )}

          {!warrantyEligibility?.isReturned && warrantyEligibility && (warrantyEligibility.status === 'EXPIRED' || warrantyEligibility.status === 'VALID') && (
            <div className={`alert d-flex align-items-start gap-2 gap-md-3 p-3 rounded-3 shadow-sm mb-3 ${
              warrantyEligibility.status === 'VALID'
                ? 'alert-success border border-success-subtle'
                : 'alert-warning border border-warning-subtle'
            }`}>
              {warrantyEligibility.status === 'VALID' ? (
                <ShieldCheck className="text-success flex-shrink-0 mt-1" size={20} />
              ) : (
                <Clock className="text-warning-emphasis flex-shrink-0 mt-1" size={20} />
              )}
              <div className="flex-grow-1 small">
                <div className="fw-bold text-dark d-flex flex-wrap align-items-center gap-2">
                  <span>
                    {warrantyEligibility.status === 'VALID'
                      ? 'MÁY MUA TẠI SHOP — CÒN HẠN BẢO HÀNH GỐC'
                      : 'MÁY MUA TẠI SHOP — ĐÃ HẾT HẠN BẢO HÀNH GỐC (VẪN TIẾP NHẬN SỬA CHỮA)'}
                  </span>
                  {warrantyEligibility.sourceOrderCode && (
                    <span className="badge bg-white text-dark border font-monospace">
                      Đơn gốc: {warrantyEligibility.sourceOrderCode}
                    </span>
                  )}
                  {Number(warrantyEligibility.repairCount || 0) > 0 && (
                    <span className="badge bg-primary text-white">
                      Đã từng sửa {warrantyEligibility.repairCount} lần
                    </span>
                  )}
                </div>
                <div className="mt-1 text-dark">{warrantyEligibility.reason}</div>
              </div>
            </div>
          )}

          {/* HÀNG 3: PHÂN LOẠI THEO LÚC TIẾP NHẬN */}
          <div className="card border-0 shadow-sm rounded-3 mb-3">
            <div className="card-body p-3">
              <div className="d-flex flex-wrap justify-content-between align-items-center mb-2 gap-2">
                <label className="form-label fw-bold text-dark small mb-0 d-flex align-items-center gap-2">
                  <ShieldCheck size={16} className="text-primary" />
                  <span>Phân loại theo lúc tiếp nhận <span className="text-danger">*</span></span>
                </label>
                {machineWarrantyExpiry && (
                  <span className="badge bg-light text-secondary border fw-normal">
                    Hạn BH gốc máy: <strong className="text-dark">{formatDate(machineWarrantyExpiry)}</strong>
                  </span>
                )}
              </div>

              <div className="row g-2">
                <div className="col-12 col-md-4">
                  <button
                    type="button"
                    onClick={() => setIntakeWarrantyType(INTAKE_WARRANTY_TYPES.IN_WARRANTY)}
                    disabled={Boolean(warrantyEligibility?.isReturned)}
                    className={`btn w-100 text-start py-2 px-3 rounded-3 border d-flex align-items-center gap-2 ${
                      intakeWarrantyType === INTAKE_WARRANTY_TYPES.IN_WARRANTY
                        ? 'bg-success bg-opacity-10 border-success text-success shadow-sm'
                        : 'bg-white border-secondary-subtle text-secondary'
                    }`}
                  >
                    <ShieldCheck size={18} className="flex-shrink-0" />
                    <div className="lh-sm">
                      <div className="small fw-bold">Còn hạn bảo hành</div>
                      <div className="opacity-75" style={{ fontSize: '0.73rem' }}>Trong hạn BH gốc</div>
                    </div>
                  </button>
                </div>

                <div className="col-12 col-md-4">
                  <button
                    type="button"
                    onClick={() => {
                      setIntakeWarrantyType(INTAKE_WARRANTY_TYPES.OUT_OF_WARRANTY);
                      clearMachineWarrantyOnServices();
                    }}
                    className={`btn w-100 text-start py-2 px-3 rounded-3 border d-flex align-items-center gap-2 ${
                      intakeWarrantyType === INTAKE_WARRANTY_TYPES.OUT_OF_WARRANTY
                        ? 'bg-danger bg-opacity-10 border-danger text-danger shadow-sm'
                        : 'bg-white border-secondary-subtle text-secondary'
                    }`}
                  >
                    <AlertCircle size={18} className="flex-shrink-0" />
                    <div className="lh-sm">
                      <div className="small fw-bold">Hết hạn bảo hành</div>
                      <div className="opacity-75" style={{ fontSize: '0.73rem' }}>Quá hạn BH máy</div>
                    </div>
                  </button>
                </div>

                <div className="col-12 col-md-4">
                  <button
                    type="button"
                    onClick={() => {
                      setIntakeWarrantyType(INTAKE_WARRANTY_TYPES.SERVICE_MACHINE);
                      clearMachineWarrantyOnServices();
                    }}
                    className={`btn w-100 text-start py-2 px-3 rounded-3 border d-flex align-items-center gap-2 ${
                      intakeWarrantyType === INTAKE_WARRANTY_TYPES.SERVICE_MACHINE
                        ? 'bg-info bg-opacity-10 border-info text-info-emphasis shadow-sm'
                        : 'bg-white border-secondary-subtle text-secondary'
                    }`}
                  >
                    <Wrench size={18} className="flex-shrink-0" />
                    <div className="lh-sm">
                      <div className="small fw-bold">Máy làm dịch vụ</div>
                      <div className="opacity-75" style={{ fontSize: '0.73rem' }}>Dịch vụ / Nâng cấp</div>
                    </div>
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* HÀNG 4: DANH SÁCH DỊCH VỤ / LINH KIỆN & THANH CHỐT ĐƠN */}
          <div className="card border-0 shadow-sm rounded-3 mb-2">
            <div className="card-header bg-white border-bottom py-3 px-3 d-flex flex-column flex-md-row justify-content-between align-items-stretch align-items-md-center gap-2">
              <div>
                <h6 className="fw-bold mb-0 text-dark">
                  Danh sách Dịch vụ / Linh kiện thực hiện{' '}
                  <span className="text-muted fw-normal small d-inline-block">(có thể bổ sung sau)</span>
                </h6>
                <small className="text-secondary d-block mt-1">
                  Bảo hành dịch vụ bắt đầu tính khi phiếu chuyển sang trạng thái <strong>3. Hoàn tất &amp; Giao khách</strong>.
                </small>
              </div>
              <div className="d-flex gap-2">
                <button
                  type="button"
                  className="btn btn-sm btn-outline-success flex-fill flex-md-grow-0 d-flex align-items-center justify-content-center gap-1 rounded-pill px-3 py-2 py-md-1 fw-semibold"
                  onClick={() => setShowPartPickerModal(true)}
                >
                  <Cpu size={15} /> Chọn từ kho
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-outline-primary flex-fill flex-md-grow-0 d-flex align-items-center justify-content-center gap-1 rounded-pill px-3 py-2 py-md-1 fw-semibold"
                  onClick={handleAddServiceRow}
                >
                  <Plus size={15} /> Thêm dòng
                </button>
              </div>
            </div>

            {/* DESKTOP VIEW: BẢNG DỊCH VỤ */}
            <div className="table-responsive bg-white d-none d-lg-block">
              <table className="table table-hover align-middle mb-0">
                <thead className="table-light text-secondary small text-uppercase">
                  <tr>
                    <th className="ps-3 py-2 text-center" style={{ width: '5%' }}>STT</th>
                    <th className="py-2" style={{ width: '28%' }}>Tên dịch vụ / Linh kiện</th>
                    <th className="py-2 text-center" style={{ width: '8%' }}>SL</th>
                    <th className="py-2 text-end" style={{ width: '17%' }}>Đơn giá</th>
                    <th className="py-2 text-center" style={{ width: '17%' }}>Bảo hành</th>
                    <th className="py-2" style={{ width: '20%' }}>Ghi chú</th>
                    <th className="pe-3 py-2 text-center" style={{ width: '5%' }}></th>
                  </tr>
                </thead>
                <tbody>
                  {services.map((row, idx) => {
                    const isRefused =
                      (row.warrantyPeriod || '').toLowerCase().includes('từ chối') ||
                      (row.warrantyPeriod || '').toLowerCase().includes('tu choi');
                    return (
                      <tr key={idx}>
                        <td className="ps-3 py-2 text-center text-muted fw-semibold">{idx + 1}</td>
                        <td className="py-2">
                          <input
                            type="text"
                            className="form-control form-control-sm"
                            placeholder="VD: Cài Win, Thay Pin..."
                            value={row.serviceName}
                            onChange={e => handleUpdateServiceField(idx, 'serviceName', e.target.value)}
                          />
                          {row.sku && (
                            <div className="d-flex align-items-center gap-1 mt-1 flex-wrap">
                              <span className="badge bg-light text-primary font-monospace border" style={{ fontSize: '10px' }}>
                                SKU: {row.sku}
                              </span>
                              {row.partStock !== undefined && (
                                <span className="badge bg-success-subtle text-success" style={{ fontSize: '10px' }}>
                                  Kho: {row.partStock}
                                </span>
                              )}
                              <button
                                type="button"
                                className="btn btn-link btn-sm text-danger p-0 ms-1 text-decoration-none"
                                style={{ fontSize: '11px' }}
                                onClick={() => handleUpdateServiceField(idx, 'sku', '')}
                              >
                                &times; gỡ
                              </button>
                            </div>
                          )}
                        </td>
                        <td className="text-center py-2">
                          <input
                            type="number"
                            min="1"
                            className="form-control form-control-sm text-center px-1"
                            value={row.quantity}
                            onChange={e => handleUpdateServiceField(idx, 'quantity', parseInt(e.target.value) || 1)}
                          />
                        </td>
                        <td className="text-end py-2">
                          <div className="input-group input-group-sm">
                            <input
                              type="text"
                              inputMode="numeric"
                              className="form-control text-end fw-semibold text-danger border-end-0"
                              placeholder="0"
                              value={formatCurrency(row.price)}
                              onChange={e => handleUpdateServiceField(idx, 'price', parseCurrency(e.target.value))}
                            />
                            <span className="input-group-text bg-light text-muted">đ</span>
                          </div>
                        </td>
                        <td className="text-center py-2">
                          <input
                            type="text"
                            className="form-control form-control-sm text-center fw-medium px-2"
                            placeholder="Chọn / Nhập..."
                            list="warranty-suggestions-list"
                            value={row.warrantyPeriod ?? ''}
                            onChange={e => handleUpdateServiceField(idx, 'warrantyPeriod', e.target.value)}
                          />
                        </td>
                        <td className="py-2">
                          <div className="position-relative">
                            <input
                              type="text"
                              className={`form-control form-control-sm ${isRefused && !row.note?.trim() ? 'border-danger pe-4' : ''}`}
                              placeholder={isRefused ? 'Bắt buộc nhập lý do...' : 'Tem / Ghi chú...'}
                              value={row.note}
                              onChange={e => handleUpdateServiceField(idx, 'note', e.target.value)}
                            />
                            {isRefused && !row.note?.trim() && (
                              <AlertCircle
                                size={14}
                                className="text-danger position-absolute top-50 translate-middle-y"
                                style={{ right: '8px' }}
                              />
                            )}
                          </div>
                        </td>
                        <td className="pe-3 text-center py-2">
                          <button
                            type="button"
                            className="btn btn-outline-danger btn-sm p-1 d-inline-flex align-items-center justify-content-center"
                            title="Xóa dòng"
                            onClick={() => handleRemoveServiceRow(idx)}
                          >
                            <Trash2 size={15} />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* MOBILE / TABLET VIEW: THẺ DỊCH VỤ KHÔNG CUỘN NGANG */}
            <div className="d-lg-none p-2 p-sm-3 bg-light bg-opacity-50 d-flex flex-column gap-2">
              {services.map((row, idx) => {
                const isRefused =
                  (row.warrantyPeriod || '').toLowerCase().includes('từ chối') ||
                  (row.warrantyPeriod || '').toLowerCase().includes('tu choi');
                return (
                  <div key={idx} className="bg-white border rounded-3 p-3 shadow-sm">
                    <div className="d-flex justify-content-between align-items-center mb-2 pb-2 border-bottom">
                      <span className="badge bg-primary-subtle text-primary-emphasis rounded-pill px-2 py-1">
                        Dịch vụ #{idx + 1}
                      </span>
                      <button
                        type="button"
                        className="btn btn-outline-danger btn-sm py-1 px-2 d-inline-flex align-items-center gap-1"
                        onClick={() => handleRemoveServiceRow(idx)}
                      >
                        <Trash2 size={14} /> <span>Xóa</span>
                      </button>
                    </div>

                    <div className="row g-2">
                      <div className="col-12">
                        <label className="form-label small text-secondary fw-semibold mb-1">Tên dịch vụ / Linh kiện</label>
                        <input
                          type="text"
                          className="form-control"
                          placeholder="VD: Cài Win, Thay Pin..."
                          value={row.serviceName}
                          onChange={e => handleUpdateServiceField(idx, 'serviceName', e.target.value)}
                        />
                        {row.sku && (
                          <div className="d-flex align-items-center gap-1 mt-1 flex-wrap">
                            <span className="badge bg-light text-primary font-monospace border">SKU: {row.sku}</span>
                            {row.partStock !== undefined && (
                              <span className="badge bg-success-subtle text-success">Kho: {row.partStock}</span>
                            )}
                            <button
                              type="button"
                              className="btn btn-link btn-sm text-danger p-0 ms-1 text-decoration-none"
                              onClick={() => handleUpdateServiceField(idx, 'sku', '')}
                            >
                              &times; gỡ
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="col-4">
                        <label className="form-label small text-secondary fw-semibold mb-1">SL</label>
                        <input
                          type="number"
                          min="1"
                          className="form-control text-center"
                          value={row.quantity}
                          onChange={e => handleUpdateServiceField(idx, 'quantity', parseInt(e.target.value) || 1)}
                        />
                      </div>

                      <div className="col-8">
                        <label className="form-label small text-secondary fw-semibold mb-1">Đơn giá</label>
                        <div className="input-group">
                          <input
                            type="text"
                            inputMode="numeric"
                            className="form-control text-end fw-semibold text-danger border-end-0"
                            placeholder="0"
                            value={formatCurrency(row.price)}
                            onChange={e => handleUpdateServiceField(idx, 'price', parseCurrency(e.target.value))}
                          />
                          <span className="input-group-text bg-light text-muted">đ</span>
                        </div>
                      </div>

                      <div className="col-12 col-sm-6">
                        <label className="form-label small text-secondary fw-semibold mb-1">Bảo hành</label>
                        <input
                          type="text"
                          className="form-control fw-medium"
                          placeholder="Chọn / Nhập..."
                          list="warranty-suggestions-list"
                          value={row.warrantyPeriod ?? ''}
                          onChange={e => handleUpdateServiceField(idx, 'warrantyPeriod', e.target.value)}
                        />
                      </div>

                      <div className="col-12 col-sm-6">
                        <label className="form-label small text-secondary fw-semibold mb-1">Ghi chú</label>
                        <div className="position-relative">
                          <input
                            type="text"
                            className={`form-control ${isRefused && !row.note?.trim() ? 'border-danger pe-4' : ''}`}
                            placeholder={isRefused ? 'Bắt buộc nhập lý do...' : 'Tem / Ghi chú...'}
                            value={row.note}
                            onChange={e => handleUpdateServiceField(idx, 'note', e.target.value)}
                          />
                          {isRefused && !row.note?.trim() && (
                            <AlertCircle
                              size={15}
                              className="text-danger position-absolute top-50 translate-middle-y"
                              style={{ right: '10px' }}
                            />
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* FOOTER CHỐT ĐƠN (STICKY BOTTOM TRÊN MOBILE ĐỂ DỄ THAO TÁC) */}
            <div
              className="card-footer bg-white border-top py-3 px-3 sticky-bottom shadow-sm"
              style={{ zIndex: 1020 }}
            >
              <div className="d-flex flex-column flex-md-row justify-content-between align-items-stretch align-items-md-center gap-2 gap-md-3">
                <div className="d-flex justify-content-between align-items-center order-1 order-md-2 ms-md-auto gap-3">
                  <div>
                    <div className="small text-secondary lh-1">Tổng thanh toán</div>
                    <div className="fw-bold text-danger fs-5 lh-sm mt-1">{formatCurrency(totalAmount)} đ</div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-outline-secondary btn-sm px-3 py-2 d-md-none d-inline-flex align-items-center gap-1 fw-medium"
                    onClick={resetForm}
                  >
                    <RotateCcw size={15} />
                    <span>{editingOrderId ? 'Hủy' : 'Làm mới'}</span>
                  </button>
                </div>

                <button
                  type="button"
                  className="btn btn-outline-secondary btn-sm px-3 py-2 d-none d-md-inline-flex align-items-center gap-1 fw-medium order-md-1"
                  onClick={resetForm}
                >
                  <RotateCcw size={15} />
                  <span>{editingOrderId ? 'Hủy bỏ' : 'Làm mới form'}</span>
                </button>

                <button
                  type="button"
                  className={`btn fw-bold px-4 py-2 d-flex align-items-center justify-content-center gap-2 shadow-sm order-2 order-md-3 ${
                    editingOrderId ? 'btn-warning text-dark' : 'btn-primary'
                  }`}
                  onClick={handleSaveOrder}
                  disabled={isLoading}
                >
                  <CheckCircle size={18} />
                  <span>{editingOrderId ? 'Cập Nhật Hóa Đơn' : 'Lưu Đơn Dịch Vụ Mới'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= TAB 2: DANH SÁCH ĐƠN GẦN ĐÂY ================= */}
      {activeTab === 'LIST' && (
        <div className="fade show active">
          <div className="card shadow-sm border-0 rounded-3 overflow-hidden">
            {/* Bộ lọc + Tìm kiếm tối ưu vuốt ngang trên mobile */}
            <div className="card-header bg-white border-bottom py-3 px-3 d-flex flex-column gap-2">
              <div className="d-flex flex-column flex-xl-row justify-content-between align-items-stretch align-items-xl-center gap-2">
                {/* Pill lọc trạng thái: 1 hàng cuộn ngang trên mobile */}
                <ul className="nav nav-pills small gap-1 mb-0 flex-nowrap overflow-x-auto pb-1 pb-xl-0">
                  <li className="nav-item flex-shrink-0">
                    <button
                      className={`nav-link py-1 px-3 rounded-pill text-nowrap ${activeFilterStatus === 'ALL' ? 'active fw-bold' : 'text-secondary bg-light'}`}
                      onClick={() => setActiveFilterStatus('ALL')}
                    >
                      Tất cả ({statusCounts.ALL})
                    </button>
                  </li>
                  <li className="nav-item flex-shrink-0">
                    <button
                      className={`nav-link py-1 px-3 rounded-pill text-nowrap ${activeFilterStatus === 'RECEIVED' ? 'active bg-warning text-dark fw-bold' : 'text-secondary bg-light'}`}
                      onClick={() => setActiveFilterStatus('RECEIVED')}
                    >
                      Mới nhận ({statusCounts.RECEIVED})
                    </button>
                  </li>
                  <li className="nav-item flex-shrink-0">
                    <button
                      className={`nav-link py-1 px-3 rounded-pill text-nowrap ${activeFilterStatus === 'IN_REPAIR' ? 'active bg-info text-dark fw-bold' : 'text-secondary bg-light'}`}
                      onClick={() => setActiveFilterStatus('IN_REPAIR')}
                    >
                      Đang sửa ({statusCounts.IN_REPAIR})
                    </button>
                  </li>
                  <li className="nav-item flex-shrink-0">
                    <button
                      className={`nav-link py-1 px-3 rounded-pill text-nowrap ${activeFilterStatus === 'COMPLETED' ? 'active bg-success text-white fw-bold' : 'text-secondary bg-light'}`}
                      onClick={() => setActiveFilterStatus('COMPLETED')}
                    >
                      Hoàn tất ({statusCounts.COMPLETED})
                    </button>
                  </li>
                  <li className="nav-item flex-shrink-0">
                    <button
                      className={`nav-link py-1 px-3 rounded-pill text-nowrap ${activeFilterStatus === 'CANCELLED' ? 'active bg-danger text-white fw-bold' : 'text-secondary bg-light'}`}
                      onClick={() => setActiveFilterStatus('CANCELLED')}
                    >
                      Đã hủy ({statusCounts.CANCELLED})
                    </button>
                  </li>
                </ul>

                {/* Lọc phân loại & Tìm kiếm: full-width linh hoạt trên mobile */}
                <div className="row g-2 flex-xl-nowrap">
                  <div className="col-12 col-sm-6 col-xl-auto">
                    <select
                      className="form-select form-select-sm bg-light fw-semibold w-100"
                      value={activeWarrantyFilter}
                      onChange={(e) => setActiveWarrantyFilter(e.target.value)}
                    >
                      <option value="ALL">Mọi phân loại lúc nhận</option>
                      <option value={INTAKE_WARRANTY_TYPES.IN_WARRANTY}>Lúc nhận: Còn hạn bảo hành</option>
                      <option value={INTAKE_WARRANTY_TYPES.OUT_OF_WARRANTY}>Lúc nhận: Hết hạn bảo hành</option>
                      <option value={INTAKE_WARRANTY_TYPES.SERVICE_MACHINE}>Phân loại: Máy làm dịch vụ</option>
                    </select>
                  </div>
                  <div className="col-12 col-sm-6 col-xl-auto">
                    <div className="input-group input-group-sm" style={{ minWidth: '220px' }}>
                      <span className="input-group-text bg-light text-muted border-end-0">
                        <Search size={15} />
                      </span>
                      <input
                        type="text"
                        className="form-control border-start-0 ps-0"
                        placeholder="Tìm mã đơn, SĐT, tên máy..."
                        value={searchTerm}
                        onChange={e => {
                          setSearchTerm(e.target.value);
                          fetchOrders(e.target.value);
                        }}
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {isLoading ? (
              <div className="text-center py-5 text-muted bg-white">
                <div className="spinner-border spinner-border-sm text-primary me-2" role="status"></div>
                Đang tải danh sách đơn...
              </div>
            ) : filteredOrders.length === 0 ? (
              <div className="text-center py-5 text-muted bg-white">
                <Wrench size={34} className="opacity-25 mb-2" />
                <p className="mb-0 small">Không có đơn nào phù hợp.</p>
              </div>
            ) : (
              <>
                {/* DESKTOP VIEW: BẢNG DANH SÁCH ĐƠN */}
                <div className="table-responsive bg-white d-none d-lg-block">
                  <table className="table table-hover align-middle mb-0">
                    <thead className="table-light text-secondary small text-uppercase">
                      <tr>
                        <th className="ps-3 py-3 text-center" style={{ width: '5%' }}>STT</th>
                        <th className="py-3" style={{ width: '13%' }}>Mã Đơn / Ngày</th>
                        <th className="py-3" style={{ width: '17%' }}>Khách Hàng &amp; SĐT</th>
                        <th className="py-3" style={{ width: '20%' }}>Thiết bị</th>
                        <th className="py-3" style={{ width: '16%' }}>Phân loại lúc nhận</th>
                        <th className="py-3 text-center" style={{ width: '11%' }}>Trạng thái</th>
                        <th className="py-3 text-end" style={{ width: '9%' }}>Tổng tiền</th>
                        <th className="pe-3 py-3 text-center" style={{ width: '9%' }}>Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredOrders.map((ord, idx) => {
                        const ordIntakeMeta = getIntakeWarrantyMeta(
                          ord.intakeWarrantyType,
                          ord.items,
                          ord.machineWarrantyExpiry,
                          ord.createdDate
                        );
                        const OrdIntakeIcon = ordIntakeMeta.icon;
                        return (
                          <tr key={ord.id} style={{ cursor: 'pointer' }} onClick={() => setSelectedOrderDetail(ord)}>
                            <td className="ps-3 text-center fw-semibold text-muted">{idx + 1}</td>
                            <td className="text-nowrap">
                              <div className="fw-bold text-primary font-monospace">{ord.orderCode}</div>
                              <div className="small text-muted">{formatDate(ord.createdDate)}</div>
                            </td>
                            <td>
                              <div className="fw-semibold text-dark">{ord.customerName}</div>
                              <div className="small font-monospace text-muted">{ord.customerPhone}</div>
                            </td>
                            <td>
                              <div className="fw-medium text-dark text-truncate" style={{ maxWidth: '230px' }} title={ord.deviceModel}>
                                {ord.deviceModel}
                              </div>
                              {ord.deviceSerial && (
                                <span className="badge bg-light text-secondary font-monospace border mt-1" style={{ fontSize: '10px' }}>
                                  SN: {ord.deviceSerial}
                                </span>
                              )}
                            </td>
                            <td className="text-nowrap">
                              <span
                                className={`badge rounded-pill px-2 py-1 d-inline-flex align-items-center gap-1 ${ordIntakeMeta.badgeClass}`}
                                style={{ fontSize: '0.73rem' }}
                              >
                                <OrdIntakeIcon size={11} />
                                <span>{ordIntakeMeta.shortLabel}</span>
                              </span>
                            </td>
                            <td className="text-center text-nowrap">
                              <StatusBadge status={ord.status} />
                            </td>
                            <td className="text-end fw-bold text-danger text-nowrap">
                              {formatCurrency(ord.totalAmount)} đ
                            </td>
                            <td className="pe-3 text-center text-nowrap">
                              <div className="d-flex gap-1 justify-content-center" onClick={e => e.stopPropagation()}>
                                <button
                                  className="btn btn-sm btn-outline-primary d-inline-flex align-items-center gap-1 px-2 py-1"
                                  onClick={() => handleEditOrder(ord)}
                                >
                                  <Edit3 size={13} /> Sửa
                                </button>
                                <button
                                  className="btn btn-sm btn-light border d-inline-flex align-items-center gap-1 px-2 py-1 text-dark"
                                  onClick={() => setSelectedOrderDetail(ord)}
                                >
                                  <Eye size={13} /> Xem
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* MOBILE / TABLET VIEW: THẺ ĐƠN SỬA CHỮA */}
                <div className="d-lg-none p-2 p-sm-3 bg-light bg-opacity-50 d-flex flex-column gap-2">
                  {filteredOrders.map((ord, idx) => {
                    const ordIntakeMeta = getIntakeWarrantyMeta(
                      ord.intakeWarrantyType,
                      ord.items,
                      ord.machineWarrantyExpiry,
                      ord.createdDate
                    );
                    const OrdIntakeIcon = ordIntakeMeta.icon;
                    return (
                      <div
                        key={ord.id}
                        className="bg-white border rounded-3 p-3 shadow-sm"
                        style={{ cursor: 'pointer' }}
                        onClick={() => setSelectedOrderDetail(ord)}
                      >
                        {/* Hàng 1: STT + Mã đơn + Trạng thái */}
                        <div className="d-flex justify-content-between align-items-start gap-2 mb-2">
                          <div>
                            <div className="d-flex align-items-center gap-2">
                              <span className="badge bg-light text-muted border">#{idx + 1}</span>
                              <span className="fw-bold text-primary font-monospace">{ord.orderCode}</span>
                            </div>
                            <div className="small text-muted mt-1">{formatDate(ord.createdDate)}</div>
                          </div>
                          <StatusBadge status={ord.status} />
                        </div>

                        {/* Hàng 2: Khách hàng & Thiết bị */}
                        <div className="small border-top pt-2 mb-2 d-flex flex-column gap-1">
                          <div className="d-flex justify-content-between align-items-center gap-2">
                            <span className="fw-semibold text-dark text-truncate">
                              <User size={13} className="text-muted me-1" />
                              {ord.customerName}
                            </span>
                            <span className="font-monospace text-secondary text-nowrap">{ord.customerPhone}</span>
                          </div>
                          <div className="text-dark fw-medium">
                            <Laptop size={13} className="text-muted me-1" />
                            {ord.deviceModel}
                          </div>
                          {ord.deviceSerial && (
                            <div>
                              <span className="badge bg-light text-secondary font-monospace border" style={{ fontSize: '10px' }}>
                                SN: {ord.deviceSerial}
                              </span>
                            </div>
                          )}
                        </div>

                        {/* Hàng 3: Phân loại BH + Tổng tiền */}
                        <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 border-top pt-2 mb-2">
                          <span
                            className={`badge rounded-pill px-2 py-1 d-inline-flex align-items-center gap-1 ${ordIntakeMeta.badgeClass}`}
                            style={{ fontSize: '0.73rem' }}
                          >
                            <OrdIntakeIcon size={11} />
                            <span>{ordIntakeMeta.shortLabel}</span>
                          </span>
                          <span className="fw-bold text-danger fs-6">{formatCurrency(ord.totalAmount)} đ</span>
                        </div>

                        {/* Hàng 4: Nút thao tác dễ chạm */}
                        <div className="d-flex gap-2 pt-1" onClick={e => e.stopPropagation()}>
                          <button
                            className="btn btn-sm btn-outline-primary flex-fill py-2 fw-semibold d-flex align-items-center justify-content-center gap-1"
                            onClick={() => handleEditOrder(ord)}
                          >
                            <Edit3 size={14} /> Sửa đơn
                          </button>
                          <button
                            className="btn btn-sm btn-light border flex-fill py-2 fw-semibold text-dark d-flex align-items-center justify-content-center gap-1"
                            onClick={() => setSelectedOrderDetail(ord)}
                          >
                            <Eye size={14} /> Xem chi tiết
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ================= MODALS ================= */}
      {selectedOrderDetail && (
        <OrderViewerModal
          order={selectedOrderDetail}
          type="DETAIL"
          onClose={() => setSelectedOrderDetail(null)}
          onEdit={(o) => {
            setSelectedOrderDetail(null);
            handleEditOrder(o);
          }}
          onStatusChange={handleQuickStatusChange}
        />
      )}
      {completedOrder && (
        <OrderViewerModal
          order={completedOrder}
          type="SUCCESS"
          onClose={() => setCompletedOrder(null)}
        />
      )}
      {showPartPickerModal && (
        <PartPickerModal
          availableParts={availableParts}
          onClose={() => setShowPartPickerModal(false)}
          onPick={handlePickPart}
        />
      )}
    </div>
  );
}