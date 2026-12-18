import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { 
  X, Printer, Copy, Check, FileText, User, Phone, 
  Calendar, Laptop, ShieldCheck, AlertCircle, 
  Tag, Package, DollarSign, CheckCircle2, UserCheck, 
  Hash, Layers, Cpu, HardDrive, Info, Smartphone,
  Truck, MapPin, Wrench, Clock, Zap, Lock
} from 'lucide-react';
import { apiSuaChua } from '../../api';
import { useAuth } from '../../contexts/NguCanhXacThuc';
import { useToast } from '../../contexts/notification/NguCanhThongBao';
import { dinhDangTien, formatDate, getCleanWarrantyType, getIntakeWarrantyMeta, INTAKE_WARRANTY_TYPES } from '../../utils/dinh_dang';
import { CategoryBadge, OrderStatusBadge } from './HoaDonKhachHang';
import { isCancelledOrReturned } from './crmCommon';
import logoQK from '../../assets/qkshop_logo.png';

export default function ModalChiTietHoaDonCRM({ order, onClose, onReceiveRepair }) {
  const navigate = useNavigate();
  const { hasPermission, requirePermission } = useAuth();
  const { showToast } = useToast();
  const canRepair = hasPermission('SERVICE_REPAIR');
  const [copiedKey, setCopiedKey] = useState(null);
  const [repairHistory, setRepairHistory] = useState([]);
  const [loadingRepairs, setLoadingRepairs] = useState(false);

  const isMachineOrder = !order?.orderCategory || order.orderCategory === 'MACHINE';

  useEffect(() => {
    if (!order || !isMachineOrder) {
      setRepairHistory([]);
      return;
    }
    const serial = order.serialKeys || '';
    const orderCode = order.transactionId || order.matchedCycleId || '';
    if (!serial && !orderCode) return;

    setLoadingRepairs(true);
    apiSuaChua.getOrdersBySerial(serial, orderCode)
      .then((res) => setRepairHistory(res?.data?.data || res?.data || []))
      .catch(() => setRepairHistory([]))
      .finally(() => setLoadingRepairs(false));
  }, [order, isMachineOrder]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  if (!order) return null;

  const copyToClipboard = (text, key) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  // Tính trạng thái hạn bảo hành
  const getWarrantyInfo = () => {
    if (order.isWarrantyVoided || isCancelledOrReturned(order.orderStatus)) {
      return {
        status: 'VOIDED',
        label: 'Đã hủy bảo hành (Đã thu hồi / Hoàn trả)',
        className: 'bg-danger bg-opacity-10 text-danger border-danger-subtle'
      };
    }
    if (order.isShipping && !order.isDelivered && !order.warrantyExpiry) {
      return {
        status: 'PENDING_DELIVERY',
        label: 'Chờ khách nhận hàng (Kích hoạt khi giao thành công)',
        className: 'bg-warning bg-opacity-15 text-warning-emphasis border-warning'
      };
    }
    if (!order.warrantyExpiry) {
      return {
        status: 'UNKNOWN',
        label: order.warrantyPeriod || 'Chưa thiết lập',
        className: 'bg-secondary bg-opacity-10 text-secondary border-secondary-subtle'
      };
    }
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const expDate = new Date(order.warrantyExpiry);
    expDate.setHours(0, 0, 0, 0);
    const diffTime = expDate - today;
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

    if (diffDays >= 0) {
      return {
        status: 'ACTIVE',
        diffDays,
        label: `Còn ${diffDays} ngày bảo hành`,
        className: 'bg-success bg-opacity-10 text-success border-success-subtle'
      };
    } else {
      return {
        status: 'EXPIRED',
        diffDays: Math.abs(diffDays),
        label: `Đã hết hạn ${Math.abs(diffDays)} ngày trước`,
        className: 'bg-danger bg-opacity-10 text-danger border-danger-subtle'
      };
    }
  };

  const warrantyStatus = getWarrantyInfo();

  // In hóa đơn / Phiếu xuất kho kiêm bảo hành (GIỮ NGUYÊN HOÀN TOÀN)
  const handlePrint = () => {
    const printWindow = window.open('', '_blank', 'width=850,height=900');
    if (!printWindow) {
      alert('Vui lòng cho phép trình duyệt mở popup để in hóa đơn.');
      return;
    }

    const htmlContent = `
      <!DOCTYPE html>
      <html lang="vi">
      <head>
        <meta charset="utf-8">
        <title>Hóa Đơn & Phiếu Bảo Hành - ${order.transactionId}</title>
        <style>
          * { box-sizing: border-box; margin: 0; padding: 0; font-family: 'Segoe UI', Arial, sans-serif; }
          body { padding: 32px; color: #1e293b; font-size: 14px; line-height: 1.5; }
          .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0d6efd; padding-bottom: 16px; margin-bottom: 20px; }
          .logo { font-size: 24px; font-weight: 800; color: #0d6efd; letter-spacing: -0.5px; }
          .subtitle { font-size: 12px; color: #64748b; margin-top: 2px; }
          .title { text-align: center; margin: 20px 0; }
          .title h2 { font-size: 20px; font-weight: 700; text-transform: uppercase; color: #0f172a; }
          .title p { font-size: 12px; color: #64748b; margin-top: 4px; }
          .section { margin-bottom: 20px; }
          .section-title { font-size: 13px; font-weight: 700; color: #0d6efd; border-bottom: 1px solid #e2e8f0; padding-bottom: 6px; margin-bottom: 10px; text-transform: uppercase; }
          .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
          .info-row { display: flex; margin-bottom: 6px; }
          .info-label { width: 140px; color: #64748b; font-weight: 500; font-size: 13px; }
          .info-val { flex: 1; font-weight: 600; color: #0f172a; }
          .table { width: 100%; border-collapse: collapse; margin-top: 10px; }
          .table th, .table td { border: 1px solid #cbd5e1; padding: 8px 12px; text-align: left; }
          .table th { background-color: #f8fafc; font-weight: 600; font-size: 12px; text-transform: uppercase; }
          .total-box { margin-top: 15px; text-align: right; font-size: 14px; }
          .total-box .total-price { font-size: 20px; font-weight: 800; color: #0d6efd; }
          .terms { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 12px; margin-top: 20px; font-size: 11px; color: #475569; }
          .terms h4 { font-size: 12px; margin-bottom: 6px; color: #0f172a; }
          .signatures { display: flex; justify-content: space-between; margin-top: 40px; text-align: center; }
          .sign-col { width: 200px; }
          .sign-title { font-weight: 600; margin-bottom: 60px; }
          @media print {
            body { padding: 15px; }
            button { display: none; }
          }
        </style>
      </head>
      <body>
        <div class="header">
          <div>
            <div class="logo"><img src="${logoQK.startsWith('data:') || logoQK.startsWith('http') ? logoQK : `${window.location.origin}${logoQK}`}" alt="QKSHOP.VN" style="height: 34px; width: auto; object-fit: contain; display: block; margin-bottom: 4px;" /></div>
            <div class="subtitle">Hệ thống Laptop & Phụ Kiện Uy Tín</div>
            <div class="subtitle">Hotline: 0939 558 894 | Website: qkshop.vn</div>
          </div>
          <div style="text-align: right;">
            <div style="font-size: 12px; color: #64748b;">Mã hóa đơn: <strong style="color: #0d6efd; font-family: monospace;">${order.transactionId}</strong></div>
            ${order.matchedCycleId ? `<div style="font-size: 12px; color: #64748b;">Mã chu kỳ: <strong>${order.matchedCycleId}</strong></div>` : ''}
            <div style="font-size: 12px; color: #64748b;">Ngày in: ${new Date().toLocaleDateString('vi-VN')}</div>
          </div>
        </div>

        <div class="title">
          <h2>HÓA ĐƠN XUẤT KHO KIÊM BẢO HÀNH</h2>
          <p>Ngày lập đơn: ${formatDate(order.saleDate)}</p>
        </div>

        <div class="section">
          <div class="section-title">I. Thông Tin Khách Hàng</div>
          <div class="grid">
            <div class="info-row">
              <span class="info-label">Khách hàng:</span>
              <span class="info-val">${order.customerName || 'Khách vãng lai'}</span>
            </div>
            <div class="info-row">
              <span class="info-label">Số điện thoại:</span>
              <span class="info-val">${order.customerPhone || '—'}</span>
            </div>
            <div class="info-row">
              <span class="info-label">Nhân viên bán:</span>
              <span class="info-val">${order.salesperson || 'QKShop'}</span>
            </div>
            <div class="info-row">
              <span class="info-label">Gói bảo hành:</span>
              <span class="info-val">${getCleanWarrantyType(order.warrantyPeriod) || 'Theo quy định'}</span>
            </div>
              ${(order.isShipping || order.shippingAddress || order.trackingCode || order.shippingCarrier || Number(order.depositAmount) > 0 || Number(order.codAmount) > 0) ? `
              <div class="info-row">
                <span class="info-label">Giao hàng:</span>
                <span class="info-val">${order.isDelivered ? `Đã giao (${formatDate(order.deliveryDate)})` : (order.isShipping ? 'Đơn ship xa (chờ nhận)' : 'Tại cửa hàng')}</span>
              </div>
              ${order.shippingCarrier || order.trackingCode ? `
              <div class="info-row">
                <span class="info-label">Vận đơn:</span>
                <span class="info-val">${[order.shippingCarrier, order.trackingCode].filter(Boolean).join(' - ')}</span>
              </div>` : ''}
              ${order.shippingAddress ? `
              <div class="info-row" style="grid-column: span 2;">
                <span class="info-label">Địa chỉ nhận:</span>
                <span class="info-val">${String(order.shippingAddress).replace(/</g, '&lt;')}</span>
              </div>` : ''}
              ` : ''}
              ${(order.orderCategory === 'REPAIR' && (order.deviceSerial || order.intakeCondition || order.accessoriesReceived || order.promisedDate)) ? `
              ${order.deviceSerial ? `<div class="info-row"><span class="info-label">Serial tiếp nhận:</span><span class="info-val" style="font-family:monospace;">${String(order.deviceSerial).replace(/</g, '&lt;')}</span></div>` : ''}
              ${order.promisedDate ? `<div class="info-row"><span class="info-label">Ngày hẹn trả:</span><span class="info-val">${formatDate(order.promisedDate)}</span></div>` : ''}
              ${order.intakeCondition ? `<div class="info-row" style="grid-column: span 2;"><span class="info-label">Tình trạng máy:</span><span class="info-val">${String(order.intakeCondition).replace(/</g, '&lt;')}</span></div>` : ''}
              ${order.accessoriesReceived ? `<div class="info-row" style="grid-column: span 2;"><span class="info-label">Phụ kiện kèm:</span><span class="info-val">${String(order.accessoriesReceived).replace(/</g, '&lt;')}</span></div>` : ''}
              ` : ''}
          </div>
        </div>

        <div class="section">
          <div class="section-title">II. Chi Tiết Mặt Hàng & Giao Dịch</div>
          <table class="table">
            <thead>
              <tr>
                <th style="width: 40px; text-align: center;">STT</th>
                <th>Sản phẩm / Mặt hàng</th>
                <th>Serial / SKU</th>
                <th>Cấu hình / Chi tiết</th>
                <th style="text-align: right;">Thành tiền</th>
              </tr>
            </thead>
            <tbody>
              ${Array.isArray(order.detailItems) && order.detailItems.length > 0
                ? order.detailItems.map((item, idx) => {
                    const qty = Number(item.quantity || 1);
                    const unitPrice = Number(item.price || 0);
                    const lineTotal = unitPrice * qty;
                    const itemDetails = [
                      `SL: ${qty}`,
                      item.warrantyPeriod ? `BH: ${getCleanWarrantyType(item.warrantyPeriod)}` : null,
                      item.warrantyExpiry ? `Hết hạn: ${formatDate(item.warrantyExpiry)}` : null,
                      item.note || null
                    ].filter(Boolean).join(' | ');
                    return `
              <tr>
                <td style="text-align: center;">${idx + 1}</td>
                <td><strong>${String(item.name || 'Sản phẩm').replace(/</g, '&lt;')}</strong></td>
                <td style="font-family: monospace; font-weight: bold;">${String(item.skuOrSerial || '—').replace(/</g, '&lt;')}</td>
                <td>${String(itemDetails || '—').replace(/</g, '&lt;')}</td>
                <td style="text-align: right; font-weight: bold;">${dinhDangTien(lineTotal)} đ</td>
              </tr>`;
                  }).join('')
                : `
              <tr>
                <td style="text-align: center;">1</td>
                <td>
                  <strong>${String(order.productName || 'Sản phẩm').replace(/</g, '&lt;')}</strong>
                  ${order.brand ? `<br><small style="color:#64748b;">Hãng: ${String(order.brand).replace(/</g, '&lt;')}</small>` : ''}
                  ${order.upgradeNote ? `<br><small style="color:#b45309;">Nâng cấp: ${String(order.upgradeNote).replace(/</g, '&lt;')}</small>` : ''}
                </td>
                <td style="font-family: monospace; font-weight: bold;">
                  ${String(order.serialKeys || order.modelName || '—').replace(/</g, '&lt;')}
                </td>
                <td>${String(order.configSummary || order.note || '—').replace(/</g, '&lt;')}</td>
                <td style="text-align: right; font-weight: bold;">
                  ${dinhDangTien(order.netRevenue || 0)} đ
                </td>
              </tr>`}
              ${order.chargerName ? `
              <tr>
                <td style="text-align: center;">${(Array.isArray(order.detailItems) && order.detailItems.length > 0 ? order.detailItems.length : 1) + 1}</td>
                <td>
                  <strong style="color:#15803d;">Sạc kèm theo máy: ${String(order.chargerName).replace(/</g, '&lt;')}</strong>
                </td>
                <td style="font-family: monospace;">${String(order.chargerSku || 'Kèm máy').replace(/</g, '&lt;')}</td>
                <td>SL: 1 | Bảo hành đồng bộ theo máy (${String(getCleanWarrantyType(order.warrantyPeriod) || 'Theo máy').replace(/</g, '&lt;')})</td>
                <td style="text-align: right; font-weight: bold; color:#15803d;">0 đ (Kèm máy)</td>
              </tr>` : ''}
              ${order.accompanyingOrder ? (
                Array.isArray(order.accompanyingOrder.detailItems) && order.accompanyingOrder.detailItems.length > 0
                  ? order.accompanyingOrder.detailItems.map((accItem, accIdx) => {
                      const baseIdx = (Array.isArray(order.detailItems) && order.detailItems.length > 0 ? order.detailItems.length : 1) + (order.chargerName ? 1 : 0);
                      const qty = Number(accItem.quantity || 1);
                      const lineTotal = Number(accItem.price || 0) * qty;
                      const accDetails = [
                        `SL: ${qty}`,
                        accItem.warrantyPeriod ? `BH: ${getCleanWarrantyType(accItem.warrantyPeriod)}` : null,
                        accItem.note || null
                      ].filter(Boolean).join(' | ');
                      return `
              <tr>
                <td style="text-align: center;">${baseIdx + accIdx + 1}</td>
                <td>
                  <strong>${String(accItem.name || 'Phụ kiện kèm').replace(/</g, '&lt;')}</strong>
                  <br><small style="color:#0284c7;">(Đơn kèm: ${String(order.accompanyingOrder.transactionId).replace(/</g, '&lt;')})</small>
                </td>
                <td style="font-family: monospace;">${String(accItem.skuOrSerial || 'Kèm máy').replace(/</g, '&lt;')}</td>
                <td>${String(accDetails || 'Theo máy').replace(/</g, '&lt;')}</td>
                <td style="text-align: right; font-weight: bold;">${dinhDangTien(lineTotal)} đ</td>
              </tr>`;
                    }).join('')
                  : `
              <tr>
                <td style="text-align: center;">${(Array.isArray(order.detailItems) && order.detailItems.length > 0 ? order.detailItems.length : 1) + (order.chargerName ? 1 : 0) + 1}</td>
                <td>
                  <strong>${String(order.accompanyingOrder.productName || 'Phụ kiện kèm').replace(/</g, '&lt;')}</strong>
                  <br><small style="color:#0284c7;">(Đơn kèm: ${String(order.accompanyingOrder.transactionId).replace(/</g, '&lt;')})</small>
                </td>
                <td style="font-family: monospace;">Kèm máy</td>
                <td>${String(order.accompanyingOrder.note || 'Theo máy').replace(/</g, '&lt;')}</td>
                <td style="text-align: right; font-weight: bold;">
                  ${dinhDangTien(order.accompanyingOrder.netRevenue || 0)} đ
                </td>
              </tr>`
              ) : ''}
            </tbody>
          </table>

          <div class="total-box">
            ${Number(order.grossRevenue) > 0 ? `<div style="color: #64748b; font-size: 13px;">Giá niêm yết: ${dinhDangTien(order.grossRevenue)} đ</div>` : ''}
            ${Number(order.discount) > 0 ? `<div style="color: #dc2626; font-size: 13px; font-weight: 600;">Chiết khấu / Giảm giá: -${dinhDangTien(order.discount)} đ</div>` : ''}
            ${Number(order.depositAmount) > 0 ? `<div style="color: #059669; font-size: 13px;">Đã đặt cọc: ${dinhDangTien(order.depositAmount)} đ</div>` : ''}
            ${Number(order.codAmount) > 0 ? `<div style="color: #dc2626; font-size: 13px;">Thu hộ COD: ${dinhDangTien(order.codAmount)} đ</div>` : ''}
            <div style="margin-top: 6px; border-top: 1px dashed #cbd5e1; padding-top: 6px;">
              Tổng thanh toán: <span class="total-price">${dinhDangTien(order.combinedNetRevenue || order.netRevenue || 0)} đ</span>
            </div>
          </div>
        </div>

        <div class="section">
          <div class="section-title">III. Cam Kết & Điều Khoản Bảo Hành</div>
          <div class="terms">
            <h4>Quy định bảo hành tại QKShop:</h4>
            <p>1. Sản phẩm còn nguyên tem bảo hành, số Serial/IMEI phải trùng khớp với hóa đơn trên hệ thống.</p>
            <p>2. Không bảo hành các trường hợp máy bị rơi vỡ, cấn móp, vào nước, cháy nổ nguồn điện hoặc có dấu hiệu tự ý can thiệp phần cứng.</p>
            <p>3. Thời hạn bảo hành: <strong>${getCleanWarrantyType(order.warrantyPeriod) || 'Theo quy định'}</strong> (Từ ngày <strong>${formatDate((order.isShipping && order.isDelivered && order.deliveryDate) ? order.deliveryDate : order.saleDate)}</strong> ${order.warrantyExpiry ? `đến ngày <strong>${formatDate(order.warrantyExpiry)}</strong>` : ''}).</p>
          </div>
        </div>

        <div class="signatures">
          <div class="sign-col">
            <div class="sign-title">KHÁCH HÀNG</div>
            <div style="font-size: 12px; color: #94a3b8;">(Ký và ghi rõ họ tên)</div>
          </div>
          <div class="sign-col">
            <div class="sign-title">ĐẠI DIỆN BÁN HÀNG</div>
            <div style="font-size: 12px; color: #94a3b8;">(Ký và ghi rõ họ tên)</div>
            <div style="margin-top: 45px; font-weight: 600;">${order.salesperson || 'QKShop'}</div>
          </div>
        </div>

        <script>
          window.onload = function() {
            setTimeout(function() {
              window.print();
            }, 300);
          };
        </script>
      </body>
      </html>
    `;

    printWindow.document.open();
    printWindow.document.write(htmlContent);
    printWindow.document.close();
  };

  return (
    <div 
      className="modal fade show d-block animate__animated animate__fadeIn animate__faster" 
      tabIndex="-1" 
      style={{ backgroundColor: 'rgba(15, 23, 42, 0.7)', backdropFilter: 'blur(4px)', zIndex: 1055 }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-dialog modal-dialog-centered modal-xl modal-dialog-scrollable animate__animated animate__zoomIn animate__faster">
        <div className="modal-content border-0 shadow-lg rounded-4 overflow-hidden bg-light">
          
          {/* --- HEADER --- */}
          <div className="modal-header bg-white border-bottom px-4 py-3 d-flex flex-wrap justify-content-between align-items-center gap-3">
            <div className="d-flex align-items-center gap-3">
              <div className="bg-primary bg-opacity-10 p-3 rounded-circle text-primary d-none d-sm-flex">
                <FileText size={24} />
              </div>
              <div>
                <div className="d-flex align-items-center gap-2 flex-wrap mb-1">
                  <h5 className="modal-title fw-bolder text-dark mb-0 me-2">Chi Tiết Hóa Đơn</h5>
                  
                  <div className="badge bg-light text-primary border border-primary-subtle font-monospace fs-6 px-2 py-1 d-flex align-items-center gap-2">
                    {order.transactionId}
                    <button 
                      type="button" 
                      className="btn btn-sm p-0 border-0 hover-opacity"
                      onClick={() => copyToClipboard(order.transactionId, 'transactionId')}
                      title="Sao chép mã hóa đơn"
                    >
                      {copiedKey === 'transactionId' ? <Check size={14} className="text-success" /> : <Copy size={14} className="text-secondary" />}
                    </button>
                  </div>
                  
                  <CategoryBadge category={order.orderCategory} />
                </div>

                <div className="small text-muted d-flex align-items-center gap-3 flex-wrap">
                  <span className="d-flex align-items-center gap-1">
                    <Calendar size={14} /> Ngày lập: <strong className="text-dark">{formatDate(order.saleDate)}</strong>
                  </span>
                  {order.matchedCycleId && (
                    <span className="d-flex align-items-center gap-1">
                      <Hash size={14} /> Chu kỳ: <strong className="text-dark font-monospace">{order.matchedCycleId}</strong>
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="d-flex align-items-center gap-2">
              <button 
                type="button" 
                className="btn btn-outline-primary rounded-pill px-4 d-none d-sm-flex align-items-center gap-2 shadow-sm hover-primary"
                onClick={handlePrint}
              >
                <Printer size={16} /> In hóa đơn
              </button>
              <button type="button" className="btn-close shadow-none p-3" aria-label="Đóng" onClick={onClose} />
            </div>
          </div>

          {/* --- MODAL BODY --- */}
          <div className="modal-body p-4 p-md-4">
            
            {/* 1. KHỐI TÀI CHÍNH TỔNG QUAN (Financial Summary) */}
            <div className="row g-3 mb-4">
              <div className="col-6 col-lg-3">
                <div className="bg-white border rounded-4 p-3 h-100 shadow-sm">
                  <div className="text-muted small fw-medium mb-1 d-flex align-items-center gap-1">
                    <Tag size={14} /> Giá niêm yết
                  </div>
                  <div className="fs-5 fw-bold text-dark mt-2">
                    {dinhDangTien(order.grossRevenue || order.netRevenue || 0)} đ
                  </div>
                </div>
              </div>

              <div className="col-6 col-lg-3">
                <div className="bg-white border rounded-4 p-3 h-100 shadow-sm">
                  <div className="text-muted small fw-medium mb-1 d-flex align-items-center gap-1">
                    <DollarSign size={14} /> Giảm giá
                  </div>
                  <div className={`fs-5 fw-bold mt-2 ${Number(order.discount) > 0 ? 'text-danger' : 'text-secondary'}`}>
                    {Number(order.discount) > 0 ? `- ${dinhDangTien(order.discount)} đ` : '0 đ'}
                  </div>
                </div>
              </div>

              <div className="col-6 col-lg-3">
                <div className="bg-white border rounded-4 p-3 h-100 shadow-sm">
                  <div className="text-muted small fw-medium mb-2">Trạng thái xử lý</div>
                  <div className="d-flex flex-column align-items-start gap-2">
                    <OrderStatusBadge status={order.orderStatus} />
                    {order.paymentStatus && (
                      <span className="badge bg-light text-secondary border px-2 py-1 fw-medium">
                        {order.paymentStatus}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="col-6 col-lg-3">
                <div className="bg-success bg-opacity-10 border border-success border-opacity-25 rounded-4 p-3 h-100 shadow-sm d-flex flex-column justify-content-center">
                  <div className="text-success small fw-bold text-uppercase mb-1">Tổng thực thu</div>
                  <div className="fs-4 fw-bolder text-success lh-1 mt-1">
                    {dinhDangTien(order.combinedNetRevenue || order.netRevenue || 0)} đ
                  </div>
                  {order.accompanyingOrder && (
                    <div className="text-success text-opacity-75 small fw-medium mt-2" style={{ fontSize: '0.75rem' }}>
                      Máy: {dinhDangTien(order.netRevenue)} + Phụ kiện: {dinhDangTien(order.accompanyingOrder.netRevenue)}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* 2. GRID CHI TIẾT (2 cột) */}
            <div className="row g-4">
              
              {/* CỘT TRÁI: Khách hàng & Bảo hành */}
              <div className="col-12 col-lg-5 d-flex flex-column gap-4">
                
                {/* Khối Khách hàng */}
                <div className="card border-0 shadow-sm rounded-4 h-100">
                  <div className="card-header bg-white border-bottom py-3 px-4">
                    <h6 className="fw-bold text-dark m-0 d-flex align-items-center gap-2">
                      <div className="bg-primary bg-opacity-10 p-1 rounded text-primary"><User size={16} /></div>
                      Thông tin Khách hàng
                    </h6>
                  </div>
                  <div className="card-body p-0">
                    <ul className="list-group list-group-flush">
                      
                      <li className="list-group-item d-flex justify-content-between align-items-start px-4 py-3 border-0 border-bottom">
                        <span className="text-muted small w-50">Họ và tên:</span>
                        <span className="fw-bold text-dark text-end w-50">
                          {order.customerName || <span className="fst-italic text-muted fw-normal">Khách vãng lai</span>}
                        </span>
                      </li>

                      <li className="list-group-item d-flex justify-content-between align-items-center px-4 py-3 border-0 border-bottom">
                        <span className="text-muted small">Số điện thoại:</span>
                        <div className="d-flex align-items-center gap-2">
                          <span className="fw-bold text-dark font-monospace">{order.customerPhone || '—'}</span>
                          {order.customerPhone && (
                            <button type="button" className="btn btn-sm btn-light rounded-circle p-1 text-secondary hover-primary" onClick={() => copyToClipboard(order.customerPhone, 'phone')}>
                              {copiedKey === 'phone' ? <Check size={14} className="text-success" /> : <Copy size={14} />}
                            </button>
                          )}
                        </div>
                      </li>

                      {order.customerType && (
                        <li className="list-group-item d-flex justify-content-between align-items-center px-4 py-3 border-0 border-bottom">
                          <span className="text-muted small">Phân loại:</span>
                          <span className="badge bg-info bg-opacity-10 text-info border border-info rounded-pill px-3 py-1">
                            {order.customerType}
                          </span>
                        </li>
                      )}

                      {order.isStudent !== null && order.isStudent !== undefined && (
                        <li className="list-group-item d-flex justify-content-between align-items-center px-4 py-3 border-0 border-bottom">
                          <span className="text-muted small">Ưu đãi sinh viên:</span>
                          <span className={`badge rounded-pill ${order.isStudent ? 'bg-success bg-opacity-10 text-success border border-success-subtle' : 'bg-light text-secondary border'}`}>
                            {order.isStudent ? 'Có ưu đãi HSSV' : 'Không có'}
                          </span>
                        </li>
                      )}

                      <li className="list-group-item d-flex justify-content-between align-items-center px-4 py-3 border-0 border-bottom">
                        <span className="text-muted small">Nhân viên chốt:</span>
                        <div className="d-flex align-items-center gap-1">
                          <UserCheck size={16} className="text-success" />
                          <span className="fw-semibold text-dark">{order.salesperson || 'QKShop'}</span>
                        </div>
                      </li>

                      {(order.lastSource || order.firstSource) && (
                        <li className="list-group-item d-flex justify-content-between align-items-center px-4 py-3 border-0">
                          <span className="text-muted small">Nguồn biết đến:</span>
                          <span className="badge bg-light text-dark border px-2 py-1">
                            {order.lastSource || order.firstSource}
                          </span>
                        </li>
                      )}

                    </ul>
                  </div>
                </div>

                {/* Khối Bảo hành */}
                <div className="card border-0 shadow-sm rounded-4">
                  <div className="card-header bg-white border-bottom py-3 px-4">
                    <h6 className="fw-bold text-dark m-0 d-flex align-items-center gap-2">
                      <div className="bg-success bg-opacity-10 p-1 rounded text-success"><ShieldCheck size={16} /></div>
                      Chính sách Bảo hành
                    </h6>
                  </div>
                  <div className="card-body p-4">
                    <div className="d-flex flex-column gap-3">
                      <div className="d-flex justify-content-between align-items-center pb-2 border-bottom">
                        <span className="text-muted small">Gói bảo hành:</span>
                        <span className="fw-bold text-primary">
                          {getCleanWarrantyType(order.warrantyPeriod) || 'Theo tiêu chuẩn'}
                        </span>
                      </div>
                      
                      <div className="d-flex justify-content-between align-items-center pb-2 border-bottom">
                        <span className="text-muted small">Ngày hết hạn:</span>
                        <span className="fw-bold text-dark">
                          {order.warrantyExpiry
                            ? formatDate(order.warrantyExpiry)
                            : (order.isShipping && !order.isDelivered && !order.isWarrantyVoided ? 'Chờ nhận hàng' : '—')}
                        </span>
                      </div>

                      {(order.warrantyExpiry || warrantyStatus.status === 'VOIDED' || warrantyStatus.status === 'PENDING_DELIVERY') && (
                        <div className="d-flex justify-content-between align-items-center pt-1 gap-2">
                          <span className="text-muted small">Tình trạng:</span>
                          <span className={`badge rounded-pill border px-3 py-2 fw-medium text-wrap text-end ${warrantyStatus.className}`}>
                            {warrantyStatus.label}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Khối Vận chuyển & Giao nhận (nếu là đơn ship hoặc có dữ liệu vận đơn) */}
                {(order.isShipping || order.shippingCarrier || order.trackingCode || order.shippingAddress || Number(order.depositAmount) > 0 || Number(order.codAmount) > 0) && (
                  <div className="card border-0 shadow-sm rounded-4">
                    <div className="card-header bg-white border-bottom py-3 px-4">
                      <h6 className="fw-bold text-dark m-0 d-flex align-items-center gap-2">
                        <div className="bg-info bg-opacity-10 p-1 rounded text-info"><Truck size={16} /></div>
                        Giao nhận & Vận chuyển
                      </h6>
                    </div>
                    <div className="card-body p-4">
                      <div className="d-flex flex-column gap-3">
                        <div className="d-flex justify-content-between align-items-center pb-2 border-bottom">
                          <span className="text-muted small">Hình thức đơn:</span>
                          <span className={`badge rounded-pill ${order.isShipping ? 'bg-primary bg-opacity-10 text-primary border border-primary-subtle' : 'bg-light text-secondary border'}`}>
                            {order.isShipping ? 'Đơn ship xa' : 'Tại cửa hàng'}
                          </span>
                        </div>

                        {order.isShipping && (
                          <div className="d-flex justify-content-between align-items-center pb-2 border-bottom">
                            <span className="text-muted small">Trạng thái giao:</span>
                            <span className={`badge rounded-pill border d-inline-flex align-items-center gap-1 ${order.isDelivered ? 'bg-success bg-opacity-10 text-success border-success-subtle' : 'bg-warning bg-opacity-15 text-warning-emphasis border-warning'}`}>
                              {order.isDelivered ? <CheckCircle2 size={13} /> : <Clock size={13} />}
                              {order.isDelivered
                                ? `Đã giao${order.deliveryDate ? ` (${formatDate(order.deliveryDate)})` : ''}`
                                : 'Đang giao / Chờ nhận hàng'}
                            </span>
                          </div>
                        )}

                        {order.shippingCarrier && (
                          <div className="d-flex justify-content-between align-items-center pb-2 border-bottom">
                            <span className="text-muted small">Đơn vị vận chuyển:</span>
                            <span className="fw-semibold text-dark">{order.shippingCarrier}</span>
                          </div>
                        )}

                        {order.trackingCode && (
                          <div className="d-flex justify-content-between align-items-center pb-2 border-bottom">
                            <span className="text-muted small">Mã vận đơn:</span>
                            <span className="fw-bold text-primary font-monospace">{order.trackingCode}</span>
                          </div>
                        )}

                        {order.shippingAddress && (
                          <div className="pb-2 border-bottom">
                            <div className="text-muted small mb-1 d-flex align-items-center gap-1">
                              <MapPin size={13} /> Địa chỉ giao hàng:
                            </div>
                            <div className="fw-medium text-dark small">{order.shippingAddress}</div>
                          </div>
                        )}

                        {Number(order.depositAmount) > 0 && (
                          <div className="d-flex justify-content-between align-items-center pb-2 border-bottom">
                            <span className="text-muted small">Đã đặt cọc:</span>
                            <span className="fw-bold text-success">{dinhDangTien(order.depositAmount)} đ</span>
                          </div>
                        )}

                        {Number(order.codAmount) > 0 && (
                          <div className="d-flex justify-content-between align-items-center">
                            <span className="text-muted small">Thu hộ COD:</span>
                            <span className="fw-bold text-danger">{dinhDangTien(order.codAmount)} đ</span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}

              </div>

              {/* CỘT PHẢI: Thiết bị & Phụ kiện */}
              <div className="col-12 col-lg-7 d-flex flex-column gap-4">
                
                {/* Khối Thông tin sản phẩm */}
                <div className="card border-0 shadow-sm rounded-4">
                  <div className="card-header bg-white border-bottom py-3 px-4">
                    <h6 className="fw-bold text-dark m-0 d-flex align-items-center gap-2">
                      <div className="bg-primary bg-opacity-10 p-1 rounded text-primary"><Laptop size={16} /></div>
                      Sản phẩm & Cấu hình
                    </h6>
                  </div>
                  <div className="card-body p-4">
                    
                    {/* Tên & Serial */}
                    <div className="bg-light p-4 rounded-4 mb-4">
                      <div className="d-flex flex-column flex-md-row justify-content-between gap-3">
                        <div className="flex-grow-1">
                          <div className="text-muted small fw-semibold text-uppercase mb-1">Tên sản phẩm</div>
                          <h5 className="fw-bolder text-dark mb-3">
                            {order.productName || <span className="fst-italic text-muted fw-normal">Chưa cập nhật tên</span>}
                          </h5>
                          
                          <div className="d-flex flex-wrap gap-2">
                            {order.brand && <span className="badge bg-white text-dark border shadow-sm">Hãng: {order.brand}</span>}
                            {order.modelName && <span className="badge bg-white text-dark border shadow-sm">Dòng: {order.modelName}</span>}
                            {order.series && <span className="badge bg-white text-dark border shadow-sm">Series: {order.series}</span>}
                            {order.segment && <span className="badge bg-info bg-opacity-10 text-info border border-info shadow-sm">{order.segment}</span>}
                          </div>
                        </div>

                        {order.serialKeys && (
                          <div className="text-md-end border-start-md ps-md-4 mt-3 mt-md-0">
                            <div className="text-muted small fw-semibold text-uppercase mb-2">Số Serial / IMEI</div>
                            <div className="d-inline-flex align-items-center gap-2 bg-white px-3 py-2 rounded-3 border shadow-sm">
                              <span className="font-monospace fw-bold fs-6 text-primary">{order.serialKeys}</span>
                              <button 
                                type="button" 
                                className="btn btn-sm btn-light p-1 rounded-circle text-secondary hover-primary"
                                onClick={() => copyToClipboard(order.serialKeys, 'serial')}
                              >
                                {copiedKey === 'serial' ? <Check size={16} className="text-success" /> : <Copy size={16} />}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Cấu hình & Ghi chú */}
                    <div className="row g-4">
                      {order.configSummary && (
                        <div className="col-12">
                          <div className="d-flex align-items-start gap-2">
                            <Cpu size={18} className="text-primary mt-1 flex-shrink-0" />
                            <div className="w-100">
                              <div className="text-muted small fw-semibold mb-1">Cấu hình chi tiết</div>
                              <div className="text-dark bg-white border rounded-3 p-3" style={{ whiteSpace: 'pre-line', fontSize: '0.9rem' }}>
                                {order.configSummary}
                              </div>
                            </div>
                          </div>
                        </div>
                      )}

                      {order.upgradeNote && (
                        <div className="col-12">
                          <div className="d-flex align-items-start gap-2">
                            <HardDrive size={18} className="text-warning mt-1 flex-shrink-0" />
                            <div className="w-100">
                              <div className="text-muted small fw-semibold mb-1">Nâng cấp linh kiện / cấu hình</div>
                              <div className="text-dark bg-warning bg-opacity-10 border border-warning-subtle rounded-3 p-3" style={{ whiteSpace: 'pre-line', fontSize: '0.9rem' }}>
                                {order.upgradeNote}
                              </div>
                            </div>
                          </div>
                        </div>
                      )}

                      {order.chargerName && (
                        <div className="col-12">
                          <div className="d-flex align-items-start gap-2">
                            <Zap size={18} className="text-success mt-1 flex-shrink-0" />
                            <div className="w-100">
                              <div className="text-muted small fw-semibold mb-1">Sạc kèm theo máy</div>
                              <div className="text-dark bg-success bg-opacity-10 border border-success-subtle rounded-3 p-3 d-flex flex-wrap align-items-center justify-content-between gap-2" style={{ fontSize: '0.9rem' }}>
                                <div className="d-flex flex-wrap align-items-center gap-2">
                                  <span className="fw-semibold">{order.chargerName}</span>
                                  {order.chargerSku && (
                                    <span className="badge bg-white text-secondary border font-monospace">{order.chargerSku}</span>
                                  )}
                                </div>
                                <span className="badge bg-white text-success border border-success-subtle">
                                  0 đ • Bảo hành đồng bộ theo máy
                                </span>
                              </div>
                            </div>
                          </div>
                        </div>
                      )}

                      {order.orderCategory === 'REPAIR' && (order.deviceSerial || order.intakeCondition || order.accessoriesReceived || order.promisedDate || order.repairStatus || order.intakeWarrantyType) && (
                        <div className="col-12">
                          <div className="d-flex align-items-start gap-2">
                            <Wrench size={18} className="text-secondary mt-1 flex-shrink-0" />
                            <div className="w-100">
                              <div className="text-muted small fw-semibold mb-2">Thông tin tiếp nhận sửa chữa & Phân loại bảo hành</div>
                              <div className="bg-light border rounded-3 p-3 d-flex flex-column gap-2 small">
                                {(() => {
                                  const meta = getIntakeWarrantyMeta(order.intakeWarrantyType, order.detailItems, order.machineWarrantyExpiry, order.saleDate);
                                  const MetaIcon = meta.icon;
                                  return (
                                    <div className="d-flex justify-content-between align-items-center flex-wrap gap-1 pb-1 border-bottom">
                                      <span className="text-muted">Phân loại lúc tiếp nhận:</span>
                                      <span className={`badge rounded-pill px-2.5 py-1 d-inline-flex align-items-center gap-1 ${meta.badgeClass}`}>
                                        <MetaIcon size={12} />
                                        <span>{meta.label}</span>
                                      </span>
                                    </div>
                                  );
                                })()}
                                {order.deviceSerial && (
                                  <div className="d-flex justify-content-between">
                                    <span className="text-muted">Serial máy tiếp nhận:</span>
                                    <span className="font-monospace fw-bold text-dark">{order.deviceSerial}</span>
                                  </div>
                                )}
                                {order.repairStatus && (
                                  <div className="d-flex justify-content-between">
                                    <span className="text-muted">Trạng thái sửa chữa:</span>
                                    <span className="fw-semibold text-primary">{order.repairStatus}</span>
                                  </div>
                                )}
                                {order.promisedDate && (
                                  <div className="d-flex justify-content-between">
                                    <span className="text-muted">Ngày hẹn trả:</span>
                                    <span className="fw-semibold text-dark">{formatDate(order.promisedDate)}</span>
                                  </div>
                                )}
                                {order.intakeCondition && (
                                  <div>
                                    <span className="text-muted">Tình trạng khi nhận: </span>
                                    <span className="text-dark">{order.intakeCondition}</span>
                                  </div>
                                )}
                                {order.accessoriesReceived && (
                                  <div>
                                    <span className="text-muted">Phụ kiện gửi kèm: </span>
                                    <span className="text-dark">{order.accessoriesReceived}</span>
                                  </div>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>
                      )}

                      {order.note && (
                        <div className="col-12">
                          <div className="d-flex align-items-start gap-2">
                            <Info size={18} className="text-warning mt-1 flex-shrink-0" />
                            <div className="w-100">
                              <div className="text-muted small fw-semibold mb-1">Ghi chú giao dịch</div>
                              <div className="text-dark bg-warning bg-opacity-10 border border-warning-subtle rounded-3 p-3 fst-italic" style={{ whiteSpace: 'pre-line', fontSize: '0.9rem' }}>
                                {order.note}
                              </div>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>

                  </div>
                </div>

                {/* Chi tiết từng sản phẩm / dịch vụ (nếu có) */}
                {Array.isArray(order.detailItems) && order.detailItems.length > 0 && (
                  <div className="card border-0 shadow-sm rounded-4 overflow-hidden">
                    <div className="card-header bg-white border-bottom py-3 px-4 d-flex justify-content-between align-items-center">
                      <h6 className="fw-bold text-dark m-0 d-flex align-items-center gap-2">
                        <div className="bg-primary bg-opacity-10 p-1 rounded text-primary"><Layers size={16} /></div>
                        Chi tiết sản phẩm / dịch vụ ({order.detailItems.length})
                      </h6>
                    </div>
                    <div className="table-responsive">
                      <table className="table table-hover align-middle mb-0 small">
                        <thead className="table-light text-secondary">
                          <tr>
                            <th className="ps-4">Tên mặt hàng / dịch vụ</th>
                            <th>SKU / Serial</th>
                            <th className="text-center">SL</th>
                            <th>Bảo hành</th>
                            <th className="text-end pe-4">Thành tiền</th>
                          </tr>
                        </thead>
                        <tbody>
                          {order.detailItems.map((item, idx) => {
                            const lineTotal = Number(item.price || 0) * Number(item.quantity || 1);
                            return (
                              <tr key={`${item.skuOrSerial || item.name}-${idx}`}>
                                <td className="ps-4">
                                  <div className="fw-semibold text-dark">{item.name}</div>
                                  {item.note && <div className="text-muted fst-italic" style={{ fontSize: '11px' }}>{item.note}</div>}
                                </td>
                                <td className="font-monospace text-secondary">{item.skuOrSerial || '—'}</td>
                                <td className="text-center fw-semibold">{item.quantity || 1}</td>
                                <td>
                                  <div className="fw-medium text-primary">{getCleanWarrantyType(item.warrantyPeriod) || 'Không BH'}</div>
                                  {item.warrantyExpiry && (
                                    <div className="text-muted" style={{ fontSize: '11px' }}>Đến: {formatDate(item.warrantyExpiry)}</div>
                                  )}
                                </td>
                                <td className="text-end pe-4 fw-bold text-dark">{dinhDangTien(lineTotal)} đ</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* Khối Phụ kiện kèm theo (nếu có) */}
                {order.accompanyingOrder && (
                  <div className="card border-0 border-start border-info border-4 shadow-sm rounded-4 overflow-hidden">
                    <div className="card-body p-4 bg-info bg-opacity-10 d-flex flex-column gap-3">
                      <div className="d-flex flex-column flex-md-row justify-content-between align-items-md-center gap-3">
                        <div>
                          <div className="d-flex align-items-center gap-2 mb-2">
                            <Package size={18} className="text-info" />
                            <h6 className="fw-bold text-dark m-0">Phụ kiện bán kèm</h6>
                            <span className="badge bg-white text-info border border-info font-monospace rounded-pill ms-2">
                              {order.accompanyingOrder.transactionId}
                            </span>
                          </div>
                          <div className="fw-semibold text-dark fs-6">
                            {order.accompanyingOrder.productName}
                          </div>
                          {order.accompanyingOrder.note && (
                            <div className="text-muted small fst-italic mt-1">
                              {order.accompanyingOrder.note}
                            </div>
                          )}
                        </div>
                        <div className="text-md-end bg-white p-3 rounded-4 shadow-sm border border-info-subtle">
                          <div className="text-muted small mb-1">Giá phụ kiện</div>
                          <div className="fs-5 fw-bolder text-info">
                            +{dinhDangTien(order.accompanyingOrder.netRevenue || 0)} đ
                          </div>
                        </div>
                      </div>

                      {Array.isArray(order.accompanyingOrder.detailItems) && order.accompanyingOrder.detailItems.length > 0 && (
                        <div className="bg-white rounded-3 border p-2">
                          <table className="table table-sm mb-0 small align-middle">
                            <thead className="text-muted">
                              <tr>
                                <th>Phụ kiện</th>
                                <th>SKU / Serial</th>
                                <th className="text-center">SL</th>
                                <th>Bảo hành</th>
                                <th className="text-end">Đơn giá</th>
                              </tr>
                            </thead>
                            <tbody>
                              {order.accompanyingOrder.detailItems.map((accItem, idx) => (
                                <tr key={`${accItem.skuOrSerial || accItem.name}-${idx}`}>
                                  <td className="fw-medium text-dark">{accItem.name}</td>
                                  <td className="font-monospace text-secondary">{accItem.skuOrSerial || '—'}</td>
                                  <td className="text-center">{accItem.quantity || 1}</td>
                                  <td className="text-primary">{getCleanWarrantyType(accItem.warrantyPeriod) || 'Theo máy'}</td>
                                  <td className="text-end fw-semibold">{dinhDangTien(accItem.price || 0)} đ</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Khối Lịch sử sửa chữa & Phân loại bảo hành của thiết bị (Đối với đơn Máy móc) */}
                {isMachineOrder && (
                  <div className="card border-0 shadow-sm rounded-4 overflow-hidden">
                    <div className="card-header bg-white border-bottom py-3 px-4 d-flex justify-content-between align-items-center flex-wrap gap-2">
                      <h6 className="fw-bold text-dark m-0 d-flex align-items-center gap-2">
                        <div className="bg-warning bg-opacity-15 p-1 rounded text-warning-emphasis"><Wrench size={16} /></div>
                        Lịch sử Tiếp nhận Sửa chữa & Phân loại ({repairHistory.length})
                      </h6>
                      {order.serialKeys && (
                        <span className="badge bg-light text-secondary border font-monospace">SN: {order.serialKeys}</span>
                      )}
                    </div>
                    <div className="card-body p-4">
                      {loadingRepairs ? (
                        <div className="text-center py-3 text-muted small">
                          <span className="spinner-border spinner-border-sm text-primary me-2" />
                          Đang tải lịch sử sửa chữa...
                        </div>
                      ) : repairHistory.length === 0 ? (
                        <div className="text-center py-3 bg-light rounded-3 border small text-secondary">
                          Chưa phát sinh lịch sử tiếp nhận sửa chữa / bảo dưỡng cho thiết bị này.
                        </div>
                      ) : (
                        <div className="d-flex flex-column gap-2.5">
                          {repairHistory.map((rep) => {
                            const repMeta = getIntakeWarrantyMeta(
                              rep.intakeWarrantyType,
                              rep.items,
                              rep.machineWarrantyExpiry,
                              rep.createdDate
                            );
                            const RepMetaIcon = repMeta.icon;
                            return (
                              <div key={rep.id} className="p-3 rounded-3 border bg-light small">
                                <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-1.5">
                                  <div className="d-flex flex-wrap align-items-center gap-2">
                                    <span className="badge bg-primary font-monospace">{rep.orderCode}</span>
                                    <span className="text-muted">{formatDate(rep.createdDate)}</span>
                                    <span className={`badge rounded-pill px-2 py-0.5 d-inline-flex align-items-center gap-1 ${repMeta.badgeClass}`}>
                                      <RepMetaIcon size={11} />
                                      <span>{repMeta.label}</span>
                                    </span>
                                  </div>
                                  <span className="fw-bold text-danger">{dinhDangTien(rep.totalAmount || 0)} đ</span>
                                </div>
                                {rep.intakeCondition && (
                                  <div className="text-secondary mb-1">
                                    <strong>Tình trạng lúc nhận:</strong> {rep.intakeCondition}
                                  </div>
                                )}
                                {Array.isArray(rep.items) && rep.items.length > 0 && (
                                  <div className="text-dark mt-1">
                                    <strong>Hạng mục:</strong>{' '}
                                    {rep.items.map((it) => `${it.serviceName} (${it.warrantyPeriod || 'Không BH'}${it.warrantyExpiry ? ` - Đến ${formatDate(it.warrantyExpiry)}` : (rep.status !== 'COMPLETED' && rep.status !== 'CANCELLED' ? ' - Chờ hoàn tất' : '')})`).join(', ')}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                )}

              </div>
            </div>

          </div>

          {/* --- MODAL FOOTER --- */}
          <div className="modal-footer bg-white border-top px-4 py-3 d-flex flex-wrap justify-content-between align-items-center gap-3">
            <div className="text-muted small d-none d-md-block">
              Nhấn <strong>"In Phiếu Bảo Hành"</strong> để xuất phiếu bản cứng cho khách hàng.
            </div>
            <div className="d-flex flex-wrap flex-grow-1 flex-md-grow-0 gap-2 w-100 w-md-auto justify-content-end">
              <button type="button" className="btn btn-light border text-secondary rounded-pill px-4 fw-medium" onClick={onClose}>
                Đóng
              </button>
              {isMachineOrder && !order.isWarrantyVoided && (
                <button
                  type="button"
                  className="btn btn-warning text-dark rounded-pill px-4 d-flex align-items-center justify-content-center gap-2 shadow-sm fw-bold"
                  onClick={() => {
                    if (!requirePermission('SERVICE_REPAIR', showToast, 'Tiếp nhận sửa chữa thiết bị')) return;
                    if (onReceiveRepair) {
                      onReceiveRepair(order);
                      return;
                    }
                    const primarySn = order.serialKeys ? String(order.serialKeys).split(/[,;|]/)[0].trim() : '';
                    const wType = warrantyStatus.status === 'ACTIVE'
                      ? INTAKE_WARRANTY_TYPES.IN_WARRANTY
                      : INTAKE_WARRANTY_TYPES.OUT_OF_WARRANTY;
                    const params = new URLSearchParams();
                    if (primarySn) params.set('prefillSerial', primarySn);
                    if (order.customerName) params.set('prefillCustomer', order.customerName);
                    if (order.customerPhone) params.set('prefillPhone', order.customerPhone);
                    if (order.productName) params.set('prefillModel', order.productName);
                    if (order.transactionId) params.set('prefillSourceOrder', order.transactionId);
                    params.set('prefillWarrantyType', wType);
                    if (order.warrantyExpiry) params.set('prefillExpiry', String(order.warrantyExpiry).slice(0, 10));
                    onClose();
                    navigate(`/dich-vu-sua-chua?${params.toString()}`);
                  }}
                >
                  <Wrench size={16} />
                  <span>
                    {warrantyStatus.status === 'EXPIRED'
                      ? 'Tiếp nhận sửa chữa (Hết hạn BH)'
                      : 'Tiếp nhận bảo hành / sửa chữa'}
                  </span>
                  {!canRepair && <Lock size={13} className="text-danger" />}
                </button>
              )}
              <button type="button" className="btn btn-primary rounded-pill px-4 d-flex align-items-center justify-content-center gap-2 shadow-sm hover-primary fw-medium" onClick={handlePrint}>
                <Printer size={18} /> In Phiếu Bảo Hành
              </button>
            </div>
          </div>

        </div>
      </div>
      
      {/* CSS Utility Classes */}
      <style dangerouslySetInnerHTML={{__html: `
        .border-start-md { border-left: none; }
        @media (min-width: 768px) {
          .border-start-md { border-left: 1px solid #dee2e6 !important; }
        }
        .hover-opacity:hover { opacity: 0.7; }
        .hover-primary:hover { background-color: #0d6efd !important; color: white !important; }
      `}} />
    </div>
  );
}