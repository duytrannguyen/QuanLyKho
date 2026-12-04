import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Wrench, Plus, Trash2, CheckCircle, Printer, ShieldCheck, AlertCircle,
  User, Phone, Laptop, Calendar, Cpu, Search, ExternalLink, Clock
} from 'lucide-react';
import { apiSuaChua, apiLinhKien } from '../../../api';
import { useToast } from '../../../contexts/notification/NguCanhThongBao';
import {
  formatCurrency,
  parseCurrency,
  formatDate,
  getTodayDateString,
  normalizePhoneInput,
  isValidVietnamPhone,
  INTAKE_WARRANTY_TYPES,
} from '../../../utils/dinh_dang';
import { printIntakeTicket, printPaymentInvoice } from '../../../utils/inPhieuSuaChua';

/**
 * Modal Tiếp Nhận Sửa Chữa & Ghi Nhận Phân Loại Bảo Hành trực tiếp cho thiết bị (đặc biệt là máy hết hạn bảo hành).
 */
export default function ModalTiepNhanSuaChuaMayHetBH({ order, onClose, onSuccess }) {
  const navigate = useNavigate();
  const { showToast } = useToast();

  const primarySerial = order?.serialKeys
    ? String(order.serialKeys).split(/[,;|]/)[0].trim()
    : (order?.serialKey || '');

  const computeInitialWarrantyType = (intakeDateStr) => {
    if (order?.warrantyExpiry && intakeDateStr) {
      const exp = new Date(order.warrantyExpiry);
      const intake = new Date(intakeDateStr);
      exp.setHours(23, 59, 59, 999);
      if (!isNaN(exp.getTime()) && !isNaN(intake.getTime()) && intake <= exp) {
        return INTAKE_WARRANTY_TYPES.IN_WARRANTY;
      }
    }
    return INTAKE_WARRANTY_TYPES.OUT_OF_WARRANTY;
  };

  const todayStr = getTodayDateString();
  const initialType = computeInitialWarrantyType(todayStr);

  const [customerName, setCustomerName] = useState(order?.customerName || '');
  const [customerPhone, setCustomerPhone] = useState(order?.customerPhone || '');
  const [deviceModel, setDeviceModel] = useState(order?.productName || order?.modelName || order?.sourceModelText || '');
  const [deviceSerial, setDeviceSerial] = useState(primarySerial);
  const [createdDate, setCreatedDate] = useState(todayStr);
  const [promisedDate, setPromisedDate] = useState('');
  const [technicianName, setTechnicianName] = useState('');
  const [status, setStatus] = useState('RECEIVED');
  const [intakeCondition, setIntakeCondition] = useState('');
  const [accessoriesReceived, setAccessoriesReceived] = useState('');
  const [note, setNote] = useState('');

  const [intakeWarrantyType, setIntakeWarrantyType] = useState(initialType);

  const [services, setServices] = useState([
    { serviceName: '', sku: '', price: '', quantity: 1, warrantyPeriod: '1 Tháng', note: '' }
  ]);

  const [availableParts, setAvailableParts] = useState([]);
  const [showPartSearch, setShowPartSearch] = useState(false);
  const [partKeyword, setPartKeyword] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [savedRepairOrder, setSavedRepairOrder] = useState(null);

  useEffect(() => {
    apiLinhKien.getAvailable()
      .then((res) => setAvailableParts(res?.data?.data || res?.data || []))
      .catch(() => setAvailableParts([]));
  }, []);

  // Tự động cập nhật gợi ý phân loại khi đổi Ngày tiếp nhận
  const handleCreatedDateChange = (newDate) => {
    setCreatedDate(newDate);
    const autoType = computeInitialWarrantyType(newDate);
    setIntakeWarrantyType(autoType);
  };

  const handleSelectWarrantyType = (newType) => {
    setIntakeWarrantyType(newType);
    // Nếu chuyển sang Hết hạn bảo hành hoặc Máy làm dịch vụ, đổi các dòng đang để "Theo BH máy" sang "1 Tháng"
    if (newType !== INTAKE_WARRANTY_TYPES.IN_WARRANTY) {
      setServices((prev) =>
        prev.map((s) =>
          String(s.warrantyPeriod || '').toLowerCase().includes('theo bh')
            ? { ...s, warrantyPeriod: '1 Tháng' }
            : s
        )
      );
    }
  };

  const handleAddRow = () => {
    setServices([
      ...services,
      { serviceName: '', sku: '', price: '', quantity: 1, warrantyPeriod: '1 Tháng', note: '' }
    ]);
  };

  const handleRemoveRow = (idx) => {
    if (services.length <= 1) {
      setServices([{ serviceName: '', sku: '', price: '', quantity: 1, warrantyPeriod: '1 Tháng', note: '' }]);
      return;
    }
    setServices(services.filter((_, i) => i !== idx));
  };

  const handleUpdateService = (idx, field, value) => {
    setServices((prev) => prev.map((row, i) => (i === idx ? { ...row, [field]: value } : row)));
  };

  const handlePickPart = (part) => {
    const months = part.warrantyMonths !== undefined ? part.warrantyMonths : 1;
    const period = part.warrantyPeriod || (months > 0 ? `${months} Tháng` : 'Không bảo hành');
    const newRow = {
      serviceName: part.name,
      sku: part.sku,
      price: part.retailPrice || 0,
      quantity: 1,
      warrantyPeriod: period,
      partStock: part.quantity,
      note: ''
    };
    if (services.length === 1 && !services[0].serviceName.trim() && !services[0].price) {
      setServices([newRow]);
    } else {
      setServices([...services, newRow]);
    }
    setShowPartSearch(false);
    setPartKeyword('');
  };

  const handleOpenFullRepairPage = () => {
    const params = new URLSearchParams();
    if (deviceSerial) params.set('prefillSerial', deviceSerial);
    if (customerName) params.set('prefillCustomer', customerName);
    if (customerPhone) params.set('prefillPhone', customerPhone);
    if (deviceModel) params.set('prefillModel', deviceModel);
    if (order?.transactionId) params.set('prefillSourceOrder', order.transactionId);
    params.set('prefillWarrantyType', intakeWarrantyType);
    if (order?.warrantyExpiry) params.set('prefillExpiry', String(order.warrantyExpiry).slice(0, 10));
    onClose();
    navigate(`/dich-vu-sua-chua?${params.toString()}`);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!customerName.trim() || !customerPhone.trim()) {
      return showToast('Vui lòng nhập đầy đủ Tên khách hàng và Số điện thoại.', 'danger');
    }
    const cleanPhone = normalizePhoneInput(customerPhone);
    if (!isValidVietnamPhone(cleanPhone)) {
      return showToast('Số điện thoại không hợp lệ (gồm 10 chữ số chuẩn Việt Nam).', 'danger');
    }
    if (!deviceModel.trim()) {
      return showToast('Vui lòng nhập Tên thiết bị / dòng máy.', 'danger');
    }

    const validServices = services.filter((s) => (s.serviceName || '').trim().length > 0);

    for (let i = 0; i < validServices.length; i++) {
      const s = validServices[i];
      const wPeriod = (s.warrantyPeriod || '').trim();
      const lower = wPeriod.toLowerCase();
      if (!wPeriod) {
        return showToast(`Dòng ${i + 1}: Vui lòng nhập thời hạn bảo hành cho dịch vụ.`, 'danger');
      }
      if (intakeWarrantyType !== INTAKE_WARRANTY_TYPES.IN_WARRANTY && lower.includes('theo bh')) {
        return showToast(
          `Dòng ${i + 1}: Máy đang phân loại ${intakeWarrantyType === INTAKE_WARRANTY_TYPES.SERVICE_MACHINE ? 'Máy làm dịch vụ' : 'Hết hạn bảo hành'} nên không chọn "Theo BH máy". Hãy chọn gói BH riêng (Không bảo hành, 1 Tháng, 6 Tháng...).`,
          'danger'
        );
      }
      if ((lower.includes('từ chối') || lower.includes('tu choi')) && !(s.note || '').trim()) {
        return showToast(`Dòng ${i + 1}: Bắt buộc ghi rõ lý do khi chọn Từ chối bảo hành.`, 'danger');
      }
    }

    setSubmitting(true);
    try {
      const payload = {
        customerName: customerName.trim(),
        customerPhone: cleanPhone,
        deviceModel: deviceModel.trim(),
        deviceSerial: deviceSerial ? deviceSerial.trim() : null,
        sourceOrderCode: order?.transactionId || order?.cycleId || null,
        machineWarrantyExpiry: order?.warrantyExpiry ? String(order.warrantyExpiry).slice(0, 10) : null,
        intakeWarrantyType,
        intakeCondition: intakeCondition.trim() || null,
        accessoriesReceived: accessoriesReceived.trim() || null,
        promisedDate: promisedDate || null,
        status,
        technicianName: technicianName.trim() || null,
        createdDate,
        note: note.trim() || null,
        services: validServices.map((s) => {
          const periodText = String(s.warrantyPeriod || 'Không bảo hành').trim();
          let calculatedMonths = 0;
          const lower = periodText.toLowerCase();
          if (!lower.includes('không') && !lower.includes('từ chối') && !lower.includes('theo bh') && lower !== '0') {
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
            quantity: parseInt(s.quantity, 10) || 1,
            warrantyMonths: calculatedMonths,
            warrantyPeriod: periodText,
            note: s.note ? s.note.trim() : ''
          };
        })
      };

      const res = await apiSuaChua.createOrder(payload);
      const created = res?.data?.data || res?.data || res;
      setSavedRepairOrder(created);
      showToast(`Đã tiếp nhận sửa chữa & ghi nhận lịch sử mã ${created?.orderCode || ''}!`, 'success');
      if (onSuccess) onSuccess(created);
    } catch (err) {
      showToast(err?.userMessage || err?.message || 'Không thể lưu phiếu tiếp nhận sửa chữa.', 'danger');
    } finally {
      setSubmitting(false);
    }
  };

  const totalAmount = services.reduce(
    (sum, s) => sum + (parseFloat(s.price) || 0) * (parseInt(s.quantity, 10) || 1),
    0
  );

  const filteredParts = availableParts.filter((p) => {
    if (!partKeyword.trim()) return true;
    const q = partKeyword.toLowerCase();
    return (p.name || '').toLowerCase().includes(q) || (p.sku || '').toLowerCase().includes(q);
  });

  if (!order) return null;

  return (
    <div
      className="modal show d-block"
      tabIndex="-1"
      style={{ backgroundColor: 'rgba(15, 23, 42, 0.65)', backdropFilter: 'blur(3px)', zIndex: 1060 }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div className="modal-dialog modal-dialog-centered modal-xl modal-dialog-scrollable">
        <div className="modal-content border-0 shadow-lg rounded-4 overflow-hidden">
          {/* Header */}
          <div className={`modal-header text-white py-3 px-4 ${savedRepairOrder ? 'bg-success' : 'bg-dark'}`}>
            <div className="d-flex align-items-center gap-2">
              {savedRepairOrder ? <CheckCircle size={22} /> : <Wrench size={22} className="text-warning" />}
              <div>
                <h5 className="modal-title fw-bold mb-0">
                  {savedRepairOrder
                    ? `Đã Tiếp Nhận & Ghi Nhận Lịch Sử Sửa Chữa: ${savedRepairOrder.orderCode}`
                    : 'Tiếp Nhận Sửa Chữa & Phân Loại Bảo Hành Thiết Bị'}
                </h5>
                <small className="text-white-50">
                  Đơn mua gốc: <strong>{order.transactionId}</strong>
                  {order.warrantyExpiry ? ` • Hạn BH gốc: ${formatDate(order.warrantyExpiry)} (Quá hạn ${order.daysExpired || 0} ngày)` : ''}
                </small>
              </div>
            </div>
            <button type="button" className="btn-close btn-close-white" onClick={onClose} disabled={submitting} />
          </div>

          {/* Màn hình lưu thành công */}
          {savedRepairOrder ? (
            <>
              <div className="modal-body p-4 bg-light">
                <div className="alert alert-success border-success-subtle bg-success-subtle text-success-emphasis rounded-3 mb-3">
                  <div className="fw-bold mb-1">
                    Đã lưu phiếu sửa chữa <strong>{savedRepairOrder.orderCode}</strong> vào lịch sử của thiết bị!
                  </div>
                  <div className="small">
                    • Phân loại lúc tiếp nhận:{' '}
                    <strong>
                      {savedRepairOrder.intakeWarrantyType === INTAKE_WARRANTY_TYPES.IN_WARRANTY
                        ? 'Còn hạn bảo hành'
                        : savedRepairOrder.intakeWarrantyType === INTAKE_WARRANTY_TYPES.SERVICE_MACHINE
                        ? 'Máy làm dịch vụ'
                        : 'Hết hạn bảo hành'}
                    </strong>
                  </div>
                </div>

                <div className="card border-0 shadow-sm rounded-3 p-3 bg-white">
                  <div className="row g-2 small">
                    <div className="col-md-4"><strong>Khách hàng:</strong> {savedRepairOrder.customerName}</div>
                    <div className="col-md-4"><strong>Số điện thoại:</strong> {savedRepairOrder.customerPhone}</div>
                    <div className="col-md-4"><strong>Thiết bị:</strong> {savedRepairOrder.deviceModel}</div>
                    <div className="col-md-4"><strong>Số Serial:</strong> <span className="font-monospace">{savedRepairOrder.deviceSerial || '—'}</span></div>
                    <div className="col-md-4"><strong>Ngày tiếp nhận:</strong> {formatDate(savedRepairOrder.createdDate)}</div>
                    <div className="col-md-4"><strong>Tổng chi phí:</strong> <span className="text-danger fw-bold">{formatCurrency(savedRepairOrder.totalAmount)} đ</span></div>
                  </div>
                </div>
              </div>

              <div className="modal-footer bg-white border-top py-3 px-4 d-flex flex-wrap justify-content-between gap-2">
                <div className="d-flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="btn btn-outline-primary rounded-pill px-3 d-inline-flex align-items-center gap-1.5"
                    onClick={() => printIntakeTicket(savedRepairOrder)}
                  >
                    <Printer size={16} />
                    <span>In Phiếu Nhận Máy</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline-success rounded-pill px-3 d-inline-flex align-items-center gap-1.5"
                    onClick={() => printPaymentInvoice(savedRepairOrder)}
                  >
                    <Printer size={16} />
                    <span>In Phiếu Thanh Toán</span>
                  </button>
                </div>
                <button type="button" className="btn btn-primary rounded-pill px-4 fw-bold" onClick={onClose}>
                  Hoàn tất & Đóng
                </button>
              </div>
            </>
          ) : (
            <form onSubmit={handleSubmit} className="d-flex flex-column" style={{ overflow: 'hidden' }}>
              <div className="modal-body p-4 bg-light" style={{ maxHeight: '76vh', overflowY: 'auto' }}>
                {/* Banner thông tin máy hết hạn BH vẫn được tiếp nhận bình thường */}
                <div className="alert alert-warning border border-warning-subtle d-flex align-items-start gap-2.5 py-2.5 px-3 rounded-3 mb-3 small">
                  <Clock size={18} className="text-warning-emphasis flex-shrink-0 mt-0.5" />
                  <div>
                    <strong className="text-dark">Thiết bị đã hết hạn bảo hành gốc ({formatDate(order.warrantyExpiry)}):</strong>{' '}
                    Hệ thống cho phép tiếp nhận sửa chữa, bảo dưỡng hoặc nâng cấp bình thường và tự động lưu vào <strong>Lịch sử sửa chữa</strong> của máy kèm nhãn phân loại tại thời điểm tiếp nhận.
                  </div>
                </div>

                {/* KHỐI 1: PHÂN LOẠI TÌNH TRẠNG BẢO HÀNH LÚC TIẾP NHẬN */}
                <div className="card border-0 shadow-sm rounded-3 mb-3 bg-white">
                  <div className="card-header bg-white border-bottom py-2.5 px-3 d-flex flex-wrap justify-content-between align-items-center gap-2">
                    <span className="fw-bold text-dark small text-uppercase d-flex align-items-center gap-1.5">
                      <ShieldCheck size={16} className="text-primary" />
                      1. Phân loại theo lúc tiếp nhận *
                    </span>
                    <span className="badge bg-light text-secondary border">
                      Đối chiếu theo ngày tiếp nhận: {formatDate(createdDate)}
                    </span>
                  </div>
                  <div className="card-body p-3">
                    <div className="d-flex flex-column flex-sm-row gap-2">
                      <button
                        type="button"
                        onClick={() => handleSelectWarrantyType(INTAKE_WARRANTY_TYPES.OUT_OF_WARRANTY)}
                        className={`btn flex-fill text-start p-2.5 rounded-3 border d-flex align-items-center gap-2 transition-all ${
                          intakeWarrantyType === INTAKE_WARRANTY_TYPES.OUT_OF_WARRANTY
                            ? 'bg-danger bg-opacity-10 border-danger text-danger fw-bold shadow-2xs'
                            : 'bg-light border-secondary-subtle text-secondary'
                        }`}
                      >
                        <AlertCircle size={16} className="flex-shrink-0" />
                        <div>
                          <div className="small fw-bold">Hết hạn bảo hành</div>
                          <div style={{ fontSize: '0.68rem' }} className="opacity-75">
                            Quá hạn BH gốc
                          </div>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleSelectWarrantyType(INTAKE_WARRANTY_TYPES.SERVICE_MACHINE)}
                        className={`btn flex-fill text-start p-2.5 rounded-3 border d-flex align-items-center gap-2 transition-all ${
                          intakeWarrantyType === INTAKE_WARRANTY_TYPES.SERVICE_MACHINE
                            ? 'bg-info bg-opacity-15 border-info text-info-emphasis fw-bold shadow-2xs'
                            : 'bg-light border-secondary-subtle text-secondary'
                        }`}
                      >
                        <Wrench size={16} className="flex-shrink-0" />
                        <div>
                          <div className="small fw-bold">Máy làm dịch vụ</div>
                          <div style={{ fontSize: '0.68rem' }} className="opacity-75">
                            Dịch vụ / Nâng cấp
                          </div>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleSelectWarrantyType(INTAKE_WARRANTY_TYPES.IN_WARRANTY)}
                        className={`btn flex-fill text-start p-2.5 rounded-3 border d-flex align-items-center gap-2 transition-all ${
                          intakeWarrantyType === INTAKE_WARRANTY_TYPES.IN_WARRANTY
                            ? 'bg-success bg-opacity-10 border-success text-success fw-bold shadow-2xs'
                            : 'bg-light border-secondary-subtle text-secondary'
                        }`}
                      >
                        <ShieldCheck size={16} className="flex-shrink-0" />
                        <div>
                          <div className="small fw-bold">Còn hạn bảo hành</div>
                          <div style={{ fontSize: '0.68rem' }} className="opacity-75">
                            Trong hạn BH
                          </div>
                        </div>
                      </button>
                    </div>
                  </div>
                </div>

                {/* KHỐI 2: THÔNG TIN KHÁCH HÀNG, THIẾT BỊ & TÌNH TRẠNG NHẬN */}
                <div className="card border-0 shadow-sm rounded-3 mb-3 bg-white">
                  <div className="card-header bg-white border-bottom py-2.5 px-3">
                    <span className="fw-bold text-dark small text-uppercase">
                      2. Thông tin khách hàng & Tình trạng máy lúc nhận
                    </span>
                  </div>
                  <div className="card-body p-3">
                    <div className="row g-2.5">
                      <div className="col-md-6 col-lg-3">
                        <label className="form-label small fw-semibold text-secondary mb-1">Khách hàng *</label>
                        <div className="input-group input-group-sm">
                          <span className="input-group-text bg-light"><User size={14} /></span>
                          <input className="form-control" value={customerName} onChange={(e) => setCustomerName(e.target.value)} required />
                        </div>
                      </div>
                      <div className="col-md-6 col-lg-3">
                        <label className="form-label small fw-semibold text-secondary mb-1">Số điện thoại *</label>
                        <div className="input-group input-group-sm">
                          <span className="input-group-text bg-light"><Phone size={14} /></span>
                          <input className="form-control font-monospace" value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} required />
                        </div>
                      </div>
                      <div className="col-md-6 col-lg-3">
                        <label className="form-label small fw-semibold text-secondary mb-1">Tên thiết bị *</label>
                        <div className="input-group input-group-sm">
                          <span className="input-group-text bg-light"><Laptop size={14} /></span>
                          <input className="form-control" value={deviceModel} onChange={(e) => setDeviceModel(e.target.value)} required />
                        </div>
                      </div>
                      <div className="col-md-6 col-lg-3">
                        <label className="form-label small fw-semibold text-secondary mb-1">Số Serial máy</label>
                        <input className="form-control form-control-sm font-monospace" value={deviceSerial} onChange={(e) => setDeviceSerial(e.target.value)} />
                      </div>

                      <div className="col-md-4">
                        <label className="form-label small fw-semibold text-secondary mb-1">Tình trạng máy lúc nhận</label>
                        <input
                          className="form-control form-control-sm"
                          placeholder="VD: Máy nóng, chai pin, liệt phím, trầy vỏ nhẹ..."
                          value={intakeCondition}
                          onChange={(e) => setIntakeCondition(e.target.value)}
                        />
                      </div>
                      <div className="col-md-4">
                        <label className="form-label small fw-semibold text-secondary mb-1">Phụ kiện gửi kèm</label>
                        <input
                          className="form-control form-control-sm"
                          placeholder="VD: Sạc zin theo máy, túi chống sốc..."
                          value={accessoriesReceived}
                          onChange={(e) => setAccessoriesReceived(e.target.value)}
                        />
                      </div>
                      <div className="col-md-4">
                        <label className="form-label small fw-semibold text-secondary mb-1">Ghi chú thêm</label>
                        <input
                          className="form-control form-control-sm"
                          placeholder="Ghi chú nội bộ / yêu cầu khách..."
                          value={note}
                          onChange={(e) => setNote(e.target.value)}
                        />
                      </div>

                      <div className="col-6 col-lg-3">
                        <label className="form-label small fw-semibold text-secondary mb-1">Trạng thái phiếu</label>
                        <select className="form-select form-select-sm fw-semibold" value={status} onChange={(e) => setStatus(e.target.value)}>
                          <option value="RECEIVED">1. Mới tiếp nhận</option>
                          <option value="IN_REPAIR">2. Đang sửa chữa</option>
                          <option value="COMPLETED">3. Hoàn tất & Giao khách</option>
                        </select>
                      </div>
                      <div className="col-6 col-lg-3">
                        <label className="form-label small fw-semibold text-secondary mb-1">Kỹ thuật viên</label>
                        <input className="form-control form-control-sm" placeholder="Tên KTV tiếp nhận..." value={technicianName} onChange={(e) => setTechnicianName(e.target.value)} />
                      </div>
                      <div className="col-6 col-lg-3">
                        <label className="form-label small fw-semibold text-secondary mb-1">Ngày tiếp nhận</label>
                        <input type="date" className="form-control form-control-sm" value={createdDate} onChange={(e) => handleCreatedDateChange(e.target.value)} />
                      </div>
                      <div className="col-6 col-lg-3">
                        <label className="form-label small fw-semibold text-secondary mb-1">Ngày hẹn trả</label>
                        <input type="date" className="form-control form-control-sm" value={promisedDate} onChange={(e) => setPromisedDate(e.target.value)} />
                      </div>
                    </div>
                  </div>
                </div>

                {/* KHỐI 3: HẠNG MỤC SỬA CHỮA / BẢO DƯỠNG / LINH KIỆN */}
                <div className="card border-0 shadow-sm rounded-3 bg-white">
                  <div className="card-header bg-white border-bottom py-2.5 px-3 d-flex flex-wrap justify-content-between align-items-center gap-2">
                    <div>
                      <span className="fw-bold text-dark small text-uppercase">
                        3. Danh sách dịch vụ / Linh kiện thực hiện <span className="text-muted fw-normal text-none">(có thể nhập sau)</span>
                      </span>
                      <div className="text-secondary" style={{ fontSize: '0.73rem' }}>
                        Thời gian bảo hành bắt đầu tính kể từ khi phiếu chuyển sang trạng thái <strong>3. Hoàn tất &amp; Giao khách</strong>.
                      </div>
                    </div>
                    <div className="d-flex gap-2">
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-success rounded-pill px-3 py-1 d-inline-flex align-items-center gap-1"
                        onClick={() => setShowPartSearch((prev) => !prev)}
                      >
                        <Cpu size={13} />
                        <span>Chọn linh kiện kho</span>
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-primary rounded-pill px-3 py-1 d-inline-flex align-items-center gap-1"
                        onClick={handleAddRow}
                      >
                        <Plus size={13} />
                        <span>Thêm dòng</span>
                      </button>
                    </div>
                  </div>

                  {showPartSearch && (
                    <div className="p-2.5 bg-light border-bottom">
                      <div className="input-group input-group-sm mb-2">
                        <span className="input-group-text bg-white"><Search size={14} /></span>
                        <input
                          type="text"
                          className="form-control"
                          placeholder="Tìm nhanh tên linh kiện hoặc mã SKU trong kho..."
                          value={partKeyword}
                          onChange={(e) => setPartKeyword(e.target.value)}
                          autoFocus
                        />
                      </div>
                      <div className="d-flex flex-wrap gap-1.5" style={{ maxHeight: '130px', overflowY: 'auto' }}>
                        {filteredParts.length === 0 ? (
                          <small className="text-muted px-1">Không có linh kiện tồn kho phù hợp.</small>
                        ) : (
                          filteredParts.slice(0, 20).map((p) => (
                            <button
                              key={p.id}
                              type="button"
                              className="btn btn-sm btn-white bg-white border rounded-pill px-2.5 py-1 small d-inline-flex align-items-center gap-1.5"
                              onClick={() => handlePickPart(p)}
                            >
                              <span className="fw-semibold text-dark">{p.name}</span>
                              <span className="badge bg-primary-subtle text-primary">{formatCurrency(p.retailPrice || 0)}đ</span>
                              <span className="text-muted" style={{ fontSize: '0.7rem' }}>(Kho: {p.quantity})</span>
                            </button>
                          ))
                        )}
                      </div>
                    </div>
                  )}

                  <div className="table-responsive">
                    <table className="table table-hover align-middle mb-0 small">
                      <thead className="table-light text-secondary">
                        <tr>
                          <th className="ps-3 text-center" style={{ width: '5%' }}>STT</th>
                          <th style={{ width: '30%' }}>Tên dịch vụ / Linh kiện</th>
                          <th className="text-center" style={{ width: '9%' }}>SL</th>
                          <th className="text-end" style={{ width: '18%' }}>Đơn giá</th>
                          <th className="text-center" style={{ width: '16%' }}>BH dịch vụ/LK</th>
                          <th style={{ width: '17%' }}>Ghi chú / Tem</th>
                          <th className="pe-3 text-center" style={{ width: '5%' }}></th>
                        </tr>
                      </thead>
                      <tbody>
                        {services.map((row, idx) => (
                          <tr key={idx}>
                            <td className="ps-3 text-center text-muted fw-semibold">{idx + 1}</td>
                            <td>
                              <input
                                type="text"
                                className="form-control form-control-sm"
                                placeholder="VD: Vệ sinh tra keo, Thay pin, Sửa nguồn..."
                                value={row.serviceName}
                                onChange={(e) => handleUpdateService(idx, 'serviceName', e.target.value)}
                              />
                              {row.sku && (
                                <span className="badge bg-light text-primary border font-monospace mt-1" style={{ fontSize: '10px' }}>
                                  SKU: {row.sku}
                                </span>
                              )}
                            </td>
                            <td>
                              <input
                                type="number"
                                min="1"
                                className="form-control form-control-sm text-center px-1"
                                value={row.quantity}
                                onChange={(e) => handleUpdateService(idx, 'quantity', parseInt(e.target.value, 10) || 1)}
                              />
                            </td>
                            <td>
                              <div className="input-group input-group-sm">
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  className="form-control text-end fw-semibold text-danger"
                                  placeholder="0"
                                  value={formatCurrency(row.price)}
                                  onChange={(e) => handleUpdateService(idx, 'price', parseCurrency(e.target.value))}
                                />
                                <span className="input-group-text bg-light text-muted">đ</span>
                              </div>
                            </td>
                            <td>
                              <input
                                type="text"
                                className="form-control form-control-sm text-center"
                                list={`expired-repair-warranty-${idx}`}
                                value={row.warrantyPeriod}
                                onChange={(e) => handleUpdateService(idx, 'warrantyPeriod', e.target.value)}
                              />
                              <datalist id={`expired-repair-warranty-${idx}`}>
                                {intakeWarrantyType === INTAKE_WARRANTY_TYPES.IN_WARRANTY && (
                                  <option value="Theo BH máy (Còn hạn)" />
                                )}
                                <option value="Không bảo hành" />
                                <option value="Bao test 7 ngày" />
                                <option value="1 Tháng" />
                                <option value="3 Tháng" />
                                <option value="6 Tháng" />
                                <option value="12 Tháng" />
                                <option value="Từ chối bảo hành" />
                              </datalist>
                            </td>
                            <td>
                              <input
                                type="text"
                                className="form-control form-control-sm"
                                placeholder="Ghi chú / Tem..."
                                value={row.note}
                                onChange={(e) => handleUpdateService(idx, 'note', e.target.value)}
                              />
                            </td>
                            <td className="pe-3 text-center">
                              <button
                                type="button"
                                className="btn btn-sm btn-outline-danger p-1"
                                onClick={() => handleRemoveRow(idx)}
                              >
                                <Trash2 size={14} />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot className="table-light border-top">
                        <tr>
                          <td colSpan={3} className="text-end fw-semibold text-secondary py-2.5">Tổng chi phí dự kiến / thanh toán:</td>
                          <td className="text-end fw-bold text-danger fs-6 py-2.5">{formatCurrency(totalAmount)} đ</td>
                          <td colSpan={3}></td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>
              </div>

              {/* Footer */}
              <div className="modal-footer bg-white border-top py-2.5 px-4 d-flex flex-wrap justify-content-between align-items-center gap-2">
                <button
                  type="button"
                  className="btn btn-sm btn-outline-secondary rounded-pill px-3 d-inline-flex align-items-center gap-1.5"
                  onClick={handleOpenFullRepairPage}
                  disabled={submitting}
                >
                  <ExternalLink size={14} />
                  <span>Mở giao diện sửa chữa đầy đủ</span>
                </button>

                <div className="d-flex gap-2">
                  <button
                    type="button"
                    className="btn btn-light border rounded-pill px-4 btn-sm fw-medium"
                    onClick={onClose}
                    disabled={submitting}
                  >
                    Hủy
                  </button>
                  <button
                    type="submit"
                    className="btn btn-primary rounded-pill px-4 btn-sm fw-bold d-inline-flex align-items-center gap-1.5 shadow-sm"
                    disabled={submitting}
                  >
                    {submitting ? <span className="spinner-border spinner-border-sm" /> : <CheckCircle size={16} />}
                    <span>Lưu Tiếp Nhận & Ghi Lịch Sử</span>
                  </button>
                </div>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
