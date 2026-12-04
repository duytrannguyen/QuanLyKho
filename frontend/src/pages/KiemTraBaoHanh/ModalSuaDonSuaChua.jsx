import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { X, Edit3, Save, Wrench, User, Phone, Calendar, ClipboardList, ShieldAlert, Monitor, ShieldCheck, AlertCircle } from 'lucide-react';
import { apiBaoHanh } from '../../api';
import { useToast } from '../../contexts/notification/NguCanhThongBao';
import {
  tinhNgayHetHanBaoHanh,
  normalizePhoneInput,
  isValidVietnamPhone,
  INTAKE_WARRANTY_TYPES,
  getIntakeWarrantyMeta,
} from '../../utils/dinh_dang';

export default function ModalSuaDonSuaChua({ order, onClose, onSuccess }) {
  const navigate = useNavigate();
  const { showToast } = useToast();
  const initialMeta = getIntakeWarrantyMeta(order.intakeWarrantyType, order.items, order.machineWarrantyExpiry, order.createdDate);
  const [customerName, setCustomerName] = useState(order.customerName || '');
  const [customerPhone, setCustomerPhone] = useState(order.customerPhone || '');
  const [deviceModel, setDeviceModel] = useState(order.deviceModel || '');
  const [technicianName, setTechnicianName] = useState(order.technicianName || '');
  const [note, setNote] = useState(order.note || '');
  const [intakeWarrantyType, setIntakeWarrantyType] = useState(initialMeta.code);
  const [items, setItems] = useState(() => (order.items || []).map(it => ({
    id: it.id,
    serviceName: it.serviceName,
    quantity: it.quantity,
    warrantyPeriod: it.warrantyPeriod || (it.warrantyMonths > 0 ? `${it.warrantyMonths} Tháng` : 'Không BH'),
    warrantyMonths: it.warrantyMonths !== undefined ? it.warrantyMonths : 0,
    warrantyExpiry: it.warrantyExpiry ? String(it.warrantyExpiry).slice(0, 10) : '',
    note: it.note || ''
  })));
  const [isSaving, setIsSaving] = useState(false);

  const isOrderCompleted = (order.status || '').toUpperCase() === 'COMPLETED';

  const handleItemChange = (index, field, value) => {
    const updated = [...items];
    const item = { ...updated[index], [field]: value };

    if (field === 'warrantyPeriod') {
      if (isOrderCompleted) {
        const autoExpiry = tinhNgayHetHanBaoHanh(order.completedAt || order.createdDate || order.orderDate, value);
        item.warrantyExpiry = autoExpiry || '';
      } else {
        item.warrantyExpiry = '';
      }
    }

    updated[index] = item;
    setItems(updated);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!customerName.trim() || !customerPhone.trim() || !deviceModel.trim()) {
      showToast('Vui lòng nhập tên khách, SĐT và tên máy sửa chữa', 'warning');
      return;
    }

    const cleanPhone = normalizePhoneInput(customerPhone);
    if (!isValidVietnamPhone(cleanPhone)) {
      showToast('Số điện thoại không hợp lệ (Vui lòng nhập 10 chữ số, bắt đầu bằng 03, 05, 07, 08, 09)', 'danger');
      return;
    }

    // Kiểm tra tính hợp lệ của từng dịch vụ
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const sName = (it.serviceName || '').trim();
      const wPeriod = (it.warrantyPeriod || '').trim();
      const sNote = (it.note || '').trim();

      if (!wPeriod) {
        showToast(`Dịch vụ "${sName}": Vui lòng chọn hoặc nhập Gói bảo hành (bắt buộc)`, 'danger');
        return;
      }

      const lower = wPeriod.toLowerCase();
      if ((order.isReturned || order.warrantyCancelled) && (lower.includes('theo bh') || lower.includes('bảo hành máy') || lower.includes('rma'))) {
        showToast(`Dịch vụ "${sName}": Máy này đã được shop thu lại về kho, bảo hành cũ đã bị hủy. Không thể chọn "Theo BH máy"!`, 'danger');
        return;
      }
      if (intakeWarrantyType !== INTAKE_WARRANTY_TYPES.IN_WARRANTY && (lower.includes('theo bh') || lower.includes('bảo hành máy'))) {
        showToast(`Dịch vụ "${sName}": Phiếu đang phân loại ${intakeWarrantyType === INTAKE_WARRANTY_TYPES.SERVICE_MACHINE ? 'Máy làm dịch vụ' : 'Hết hạn bảo hành'} nên không thể chọn "Theo BH máy"!`, 'danger');
        return;
      }
      if ((lower.includes('từ chối') || lower.includes('tu choi')) && !sNote) {
        showToast(`Dịch vụ "${sName}": Do từ chối bảo hành, bắt buộc nhập lý do vào cột Ghi chú`, 'danger');
        return;
      }
    }

    setIsSaving(true);
    try {
      await apiBaoHanh.updateRepairOrder(order.id, {
        customerName: customerName.trim(),
        customerPhone: cleanPhone,
        deviceModel: deviceModel.trim(),
        technicianName: technicianName.trim(),
        note: note.trim(),
        intakeWarrantyType,
        items: items.map(it => {
          let calculatedMonths = 0;
          const periodText = (it.warrantyPeriod || '').trim();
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
            id: it.id,
            warrantyPeriod: periodText,
            warrantyMonths: calculatedMonths,
            warrantyExpiry: it.warrantyExpiry || null,
            note: it.note || ''
          };
        })
      });
      showToast('Cập nhật phiếu sửa chữa thành công!', 'success');
      onSuccess?.();
      onClose();

    } catch (err) {
      showToast(err.userMessage || err.message || 'Lỗi khi cập nhật phiếu sửa chữa', 'danger');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="modal fade show d-block" style={{ backgroundColor: 'rgba(0,0,0,0.6)', zIndex: 1065 }} tabIndex="-1">
      <div className="modal-dialog modal-xl modal-dialog-centered modal-dialog-scrollable">
        <div className="modal-content shadow-lg border-0 rounded-4 overflow-hidden">
          
          {/* Header */}
          <div className="modal-header bg-primary bg-gradient text-white py-3 border-bottom-0">
            <h5 className="modal-title fw-bold d-flex align-items-center gap-2 m-0">
              <Wrench size={20} />
              Chỉnh Sửa Phiếu Dịch Vụ Sửa Chữa #{order.orderCode}
            </h5>
            <button type="button" className="btn-close btn-close-white" onClick={onClose} disabled={isSaving} />
          </div>

          <form onSubmit={handleSubmit} className="d-flex flex-column" style={{ overflow: 'hidden' }}>
            <div className="modal-body p-4 bg-light">
              
              {/* Card 1: Thông tin chung */}
              <div className="card shadow-sm border-0 mb-4 rounded-3">
                <div className="card-header bg-white py-3 border-bottom">
                  <h6 className="fw-bold text-dark m-0 d-flex align-items-center">
                    <ClipboardList size={18} className="me-2 text-primary" />
                    Thông tin khách hàng & Thiết bị
                  </h6>
                </div>
                <div className="card-body">
                  <div className="row g-3">
                    <div className="col-12 col-md-6 col-lg-3">
                      <label className="form-label small fw-semibold text-secondary mb-1">Tên khách hàng</label>
                      <div className="input-group input-group-sm">
                        <span className="input-group-text bg-light text-muted border-end-0"><User size={15} /></span>
                        <input
                          type="text"
                          className="form-control border-start-0 ps-0"
                          value={customerName}
                          onChange={(e) => setCustomerName(e.target.value)}
                          required
                        />
                      </div>
                    </div>

                    <div className="col-12 col-md-6 col-lg-3">
                      <label className="form-label small fw-semibold text-secondary mb-1">Số điện thoại</label>
                      <div className="input-group input-group-sm">
                        <span className="input-group-text bg-light text-muted border-end-0"><Phone size={15} /></span>
                        <input
                          type="text"
                          className="form-control border-start-0 ps-0"
                          value={customerPhone}
                          onChange={(e) => setCustomerPhone(e.target.value)}
                          required
                        />
                      </div>
                    </div>

                    <div className="col-12 col-md-6 col-lg-3">
                      <label className="form-label small fw-semibold text-secondary mb-1">Thiết bị sửa chữa</label>
                      <div className="input-group input-group-sm">
                        <span className="input-group-text bg-light text-muted border-end-0"><Monitor size={15} /></span>
                        <input
                          type="text"
                          className="form-control border-start-0 ps-0"
                          placeholder="VD: Dell XPS 9500..."
                          value={deviceModel}
                          onChange={(e) => setDeviceModel(e.target.value)}
                          required
                        />
                      </div>
                    </div>

                    <div className="col-12 col-md-6 col-lg-3">
                      <label className="form-label small fw-semibold text-secondary mb-1">Kỹ thuật viên</label>
                      <div className="input-group input-group-sm">
                        <span className="input-group-text bg-light text-muted border-end-0"><Wrench size={15} /></span>
                        <input
                          type="text"
                          className="form-control border-start-0 ps-0"
                          placeholder="Tên KTV..."
                          value={technicianName}
                          onChange={(e) => setTechnicianName(e.target.value)}
                        />
                      </div>
                    </div>

                    <div className="col-12 col-md-6">
                      <label className="form-label small fw-semibold text-secondary mb-1">Phân loại theo lúc tiếp nhận *</label>
                      <select
                        className="form-select form-select-sm fw-semibold"
                        value={intakeWarrantyType}
                        onChange={(e) => setIntakeWarrantyType(e.target.value)}
                      >
                        <option value={INTAKE_WARRANTY_TYPES.SERVICE_MACHINE}>Máy làm dịch vụ</option>
                        <option value={INTAKE_WARRANTY_TYPES.OUT_OF_WARRANTY}>Hết hạn bảo hành (Ngoài hạn BH)</option>
                        <option value={INTAKE_WARRANTY_TYPES.IN_WARRANTY}>Còn hạn bảo hành (Trong hạn BH)</option>
                      </select>
                    </div>

                    <div className="col-12">
                      <label className="form-label small fw-semibold text-secondary mb-1">Ghi chú chung của phiếu</label>
                      <textarea
                        className="form-control form-control-sm"
                        rows="2"
                        placeholder="Ghi chú thêm về tình trạng nhận máy..."
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Card 2: Chi tiết dịch vụ */}
              <div className="card shadow-sm border-0 rounded-3">
                <div className="card-header bg-white py-3 border-bottom">
                  <h6 className="fw-bold text-dark m-0 d-flex align-items-center">
                    <ShieldAlert size={18} className="me-2 text-primary" />
                    Chỉnh sửa bảo hành theo từng dịch vụ
                  </h6>
                </div>
                <div className="card-body p-0">
                  <div className="table-responsive">
                    <table className="table table-hover align-middle mb-0">
                      <thead className="table-light text-secondary small">
                        <tr>
                          <th className="ps-3 py-3" style={{ width: '26%' }}>Dịch vụ / Linh kiện</th>
                          <th className="py-3 text-center" style={{ width: '8%' }}>SL</th>
                          <th className="py-3" style={{ width: '22%' }}>
                            Gói bảo hành <span className="text-danger">*</span>
                          </th>
                          <th className="py-3" style={{ width: '18%' }}>Ngày hết hạn</th>
                          <th className="pe-3 py-3" style={{ width: '26%' }}>
                            Ghi chú / Tem <span className="text-muted fw-normal" style={{ fontSize: '11px' }}>(bắt buộc nếu từ chối)</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {items.length === 0 ? (
                          <tr>
                            <td colSpan="5" className="text-center py-4 text-muted small">
                              Phiếu này chưa có dịch vụ / linh kiện — nhấn <strong>"Mở Giao Diện Sửa Chữa Đầy Đủ"</strong> bên dưới để thêm dịch vụ.
                            </td>
                          </tr>
                        ) : items.map((it, idx) => {
                          const lower = (it.warrantyPeriod || '').toLowerCase();
                          const isRefused = lower.includes('từ chối') || lower.includes('tu choi');

                          return (
                            <tr key={it.id || idx}>
                              <td className="ps-4 py-3 fw-medium text-dark">{it.serviceName}</td>
                              <td className="text-center">
                                <span className="badge bg-secondary rounded-pill px-2">{it.quantity}</span>
                              </td>
                              <td className="py-3">
                                <input
                                  type="text"
                                  className={`form-control ${!it.warrantyPeriod?.trim() ? 'border-warning shadow-none' : ''}`}
                                  placeholder="Chọn / Nhập..."
                                  list={`modal-warranty-suggestions-${idx}`}
                                  value={it.warrantyPeriod || ''}
                                  onChange={(e) => handleItemChange(idx, 'warrantyPeriod', e.target.value)}
                                  required
                                />
                                <datalist id={`modal-warranty-suggestions-${idx}`}>
                                  <option value="Theo BH máy (Còn hạn)" />
                                  <option value="Từ chối bảo hành" />
                                  <option value="Không bảo hành" />
                                  <option value="Bao test 7 ngày" />
                                  <option value="15 Ngày" />
                                  <option value="1 Tháng" />
                                  <option value="2 Tháng" />
                                  <option value="3 Tháng" />
                                  <option value="6 Tháng" />
                                  <option value="12 Tháng" />
                                  <option value="24 Tháng" />
                                  <option value="36 Tháng" />
                                </datalist>
                              </td>
                              <td className="py-3">
                                <input
                                  type="date"
                                  className="form-control text-muted"
                                  value={isOrderCompleted ? (it.warrantyExpiry || '') : ''}
                                  onChange={(e) => handleItemChange(idx, 'warrantyExpiry', e.target.value)}
                                  disabled={!isOrderCompleted || isRefused || lower.includes('theo bh')}
                                  title={!isOrderCompleted ? 'Thời gian bảo hành chỉ bắt đầu tính khi phiếu chuyển sang trạng thái 3 (Hoàn tất)' : ''}
                                />
                                {!isOrderCompleted && (
                                  <div className="text-warning-emphasis mt-1" style={{ fontSize: '11px' }}>
                                    Chờ hoàn tất (TT 3)
                                  </div>
                                )}
                              </td>
                              <td className="pe-4 py-3">
                                <div className="position-relative">
                                  <input
                                    type="text"
                                    className={`form-control ${isRefused && !it.note?.trim() ? 'is-invalid pe-4' : ''}`}
                                    placeholder={isRefused ? 'Bắt buộc nhập lý do từ chối...' : 'Ghi chú thêm...'}
                                    value={it.note || ''}
                                    onChange={(e) => handleItemChange(idx, 'note', e.target.value)}
                                  />
                                  {isRefused && !it.note?.trim() && (
                                    <div className="invalid-feedback d-block mt-1" style={{ fontSize: '12px' }}>
                                      * Cần ghi rõ lý do từ chối
                                    </div>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="modal-footer bg-white border-top py-3 px-4 d-flex justify-content-between">
              <button
                type="button"
                className="btn btn-outline-primary px-3 fw-semibold d-flex align-items-center gap-1.5"
                onClick={() => {
                  onClose();
                  navigate('/dich-vu-sua-chua', { state: { editOrder: order } });
                }}
              >
                <Wrench size={16} /> Mở Giao Diện Sửa Chữa Đầy Đủ
              </button>
              <div className="d-flex gap-2">
                <button type="button" className="btn btn-light border px-4 fw-medium text-secondary" onClick={onClose} disabled={isSaving}>
                  Hủy bỏ
                </button>
                <button type="submit" className="btn btn-primary px-4 fw-bold d-flex align-items-center gap-2 shadow-sm" disabled={isSaving}>
                  {isSaving ? <span className="spinner-border spinner-border-sm" /> : <Save size={18} />}
                  <span>Lưu thay đổi</span>
                </button>
              </div>
            </div>
          </form>

        </div>
      </div>
    </div>
  );
}