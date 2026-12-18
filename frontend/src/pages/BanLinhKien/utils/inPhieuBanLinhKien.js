import { formatCurrency, formatDate } from '../../../utils/dinh_dang';

export function escapeHtml(str) {
  if (str == null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function inPhieuBanLinhKien(order) {
  if (!order) return;
  const win = window.open('', '_blank', 'width=880,height=740');
  if (!win) return;

  const items = order.items || [];
  const rowsHtml = items
    .map((it, idx) => {
      const unitPrice = Number(it.unitPrice ?? it.price ?? 0);
      const qty = Number(it.quantity ?? 1);
      const lineTotal = unitPrice * qty;
      const warrantyText =
        it.warrantyPeriod || (it.warrantyMonths > 0 ? `${it.warrantyMonths} Tháng` : 'Không BH');
      const expiryText = it.warrantyExpiry ? formatDate(it.warrantyExpiry) : (order.isShipping && !order.isDelivered ? 'Kích hoạt khi nhận' : '---');
      const serialLine = it.serialNumber
        ? `<div style="font-size:11.5px;color:#0f766e;margin-top:2px;">Tem/SN: <strong>${escapeHtml(it.serialNumber)}</strong></div>`
        : '';
      const noteLine = it.note
        ? `<div style="font-size:11.5px;color:#64748b;margin-top:2px;">Ghi chú: ${escapeHtml(it.note)}</div>`
        : '';

      return `
        <tr>
          <td style="text-align:center">${idx + 1}</td>
          <td>
            <strong>${escapeHtml(it.partName || it.name || '')}</strong>
            <div style="font-size:11.5px;color:#64748b;">${(it.partId == null || it.sku === 'NGOAI-KHO') ? 'Ngoài kho' : `SKU: ${escapeHtml(it.sku || '')}`}${it.category ? ` • ${escapeHtml(it.category)}` : ''}</div>
            ${serialLine}
            ${noteLine}
          </td>
          <td style="text-align:center;font-weight:600;">${qty}</td>
          <td style="text-align:right">${formatCurrency(unitPrice)} đ</td>
          <td style="text-align:center">${escapeHtml(warrantyText)}</td>
          <td style="text-align:center;font-weight:600;color:#0d6efd;">${escapeHtml(expiryText)}</td>
          <td style="text-align:right;font-weight:700;">${formatCurrency(lineTotal)} đ</td>
        </tr>
      `;
    })
    .join('');

  const totalAmount = Number(order.totalAmount ?? 0);
  const discount = Number(order.discount ?? 0);
  const finalAmount = Number(order.finalAmount ?? totalAmount);

  const shipInfoHtml = order.isShipping
    ? `
      <div class="box" style="margin-top:10px;background:#fff7ed;border-color:#fed7aa;">
        <strong>Thông tin giao hàng (Ship COD):</strong>
        ${order.shippingCarrier ? `ĐVVC: ${escapeHtml(order.shippingCarrier)} &nbsp;|&nbsp;` : ''}
        ${order.trackingCode ? `Mã vận đơn: <strong>${escapeHtml(order.trackingCode)}</strong> &nbsp;|&nbsp;` : ''}
        Trạng thái: <strong>${order.isDelivered ? 'Đã giao hàng' : 'Chờ giao hàng'}</strong>
        ${order.shippingAddress ? `<div style="margin-top:4px;">Địa chỉ: ${escapeHtml(order.shippingAddress)}</div>` : ''}
        <div style="margin-top:4px;">Đã cọc: <strong>${formatCurrency(order.depositAmount || 0)} đ</strong> &nbsp;|&nbsp; Thu hộ COD: <strong style="color:#dc2626;">${formatCurrency(order.codAmount || 0)} đ</strong></div>
      </div>
    `
    : '';

  win.document.write(`
    <!doctype html>
    <html lang="vi">
      <head>
        <meta charset="utf-8" />
        <title>Phiếu Xuất Bán & Bảo Hành Linh Kiện #${escapeHtml(order.orderCode)}</title>
        <style>
          body { font-family: Arial, Helvetica, sans-serif; padding: 24px; color: #1e293b; font-size: 13.5px; }
          .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0d6efd; padding-bottom: 12px; margin-bottom: 16px; }
          .title { text-align: center; margin: 14px 0 16px; font-size: 18px; letter-spacing: 0.4px; color: #0f172a; }
          .box { background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px 14px; font-size: 13px; line-height: 1.6; }
          table { width: 100%; border-collapse: collapse; margin-top: 14px; }
          th, td { border: 1px solid #cbd5e1; padding: 8px 10px; font-size: 12.5px; vertical-align: middle; }
          th { background: #f1f5f9; font-weight: 700; color: #334155; }
          .summary { margin-top: 16px; display: flex; justify-content: flex-end; }
          .summary-table { width: 320px; border-collapse: collapse; }
          .summary-table td { border: none; padding: 5px 4px; font-size: 13.5px; }
          .footer-note { margin-top: 22px; font-size: 12px; color: #64748b; border-top: 1px dashed #cbd5e1; padding-top: 10px; line-height: 1.6; }
          .sign-row { display: flex; justify-content: space-between; margin-top: 28px; text-align: center; }
          .sign-col { width: 42%; }
          @media print { body { padding: 10px; } }
        </style>
      </head>
      <body>
        <div class="header">
          <div>
            <h2 style="margin:0;color:#0d6efd;">QKSHOP.VN</h2>
            <div style="font-size:12px;color:#64748b;margin-top:4px;">Hotline: 0939 558 894 | Website: qkshop.vn</div>
          </div>
          <div style="text-align:right;font-size:13px;line-height:1.5;">
            <div>Mã đơn: <strong>#${escapeHtml(order.orderCode)}</strong></div>
            <div>Ngày bán: ${escapeHtml(formatDate(order.saleDate))}</div>
            ${order.salesperson ? `<div>NV bán: ${escapeHtml(order.salesperson)}</div>` : ''}
          </div>
        </div>

        <h3 class="title">PHIẾU XUẤT BÁN &amp; BẢO HÀNH LINH KIỆN</h3>

        <div class="box">
          <div>
            <strong>Khách hàng:</strong> ${escapeHtml(order.customerName || 'Khách vãng lai')}
            &nbsp;&nbsp;|&nbsp;&nbsp;
            <strong>SĐT:</strong> ${escapeHtml(order.customerPhone || '---')}
          </div>
          ${order.targetDevice ? `<div><strong>Máy lắp đặt / sử dụng:</strong> ${escapeHtml(order.targetDevice)}</div>` : ''}
          ${order.saleNote ? `<div><strong>Ghi chú:</strong> ${escapeHtml(order.saleNote)}</div>` : ''}
        </div>
        ${shipInfoHtml}

        <table>
          <thead>
            <tr>
              <th style="width:5%">STT</th>
              <th style="width:36%">Tên linh kiện / Thông tin</th>
              <th style="width:7%">SL</th>
              <th style="width:14%">Đơn giá</th>
              <th style="width:12%">Bảo hành</th>
              <th style="width:12%">Hạn BH</th>
              <th style="width:14%">Thành tiền</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>

        <div class="summary">
          <table class="summary-table">
            <tr>
              <td>Tổng tiền hàng:</td>
              <td style="text-align:right;font-weight:600;">${formatCurrency(totalAmount)} đ</td>
            </tr>
            ${
              discount > 0
                ? `<tr>
                    <td>Giảm giá / Chiết khấu:</td>
                    <td style="text-align:right;font-weight:600;color:#16a34a;">- ${formatCurrency(discount)} đ</td>
                  </tr>`
                : ''
            }
            <tr style="border-top:1px solid #cbd5e1;">
              <td style="font-weight:700;font-size:15px;padding-top:8px;">TỔNG THANH TOÁN:</td>
              <td style="text-align:right;font-weight:700;font-size:17px;color:#dc2626;padding-top:8px;">${formatCurrency(finalAmount)} đ</td>
            </tr>
          </table>
        </div>

        <div class="footer-note">
          • Quý khách vui lòng giữ nguyên tem bảo hành trên linh kiện và không để rơi vỡ, vào nước, cháy nổ.<br/>
          • Tra cứu bảo hành nhanh bằng Số điện thoại <strong>${escapeHtml(order.customerPhone || '')}</strong> hoặc mã đơn <strong>#${escapeHtml(order.orderCode)}</strong>.
        </div>

        <div class="sign-row">
          <div class="sign-col">
            <strong>Khách hàng</strong>
            <div style="font-size:11.5px;color:#94a3b8;margin-top:4px;">(Ký, ghi rõ họ tên)</div>
          </div>
          <div class="sign-col">
            <strong>Đại diện QKShop</strong>
            <div style="font-size:11.5px;color:#94a3b8;margin-top:4px;">(Ký, ghi rõ họ tên)</div>
          </div>
        </div>

        <script>window.onload = () => { window.print(); };</script>
      </body>
    </html>
  `);
  win.document.close();
}
