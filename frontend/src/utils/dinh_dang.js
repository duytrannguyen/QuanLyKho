import { AlertCircle, Clock, ShieldCheck, Wrench } from 'lucide-react';

export const formatCurrency = (value) => {
  if (value === null || value === undefined || value === '') return '';
  // Nếu là kiểu number (bao gồm float/double có phần thập phân như AOV)
  if (typeof value === 'number') {
    if (isNaN(value)) return '';
    return Math.round(value).toLocaleString('vi-VN');
  }
  const str = value.toString().trim();
  if (!str) return '';
  // Nếu là chuỗi số thực chưa định dạng kiểu API trả về: ví dụ "11445907.82"
  if (/^\d+\.\d{1,2}$/.test(str)) {
    return Math.round(parseFloat(str)).toLocaleString('vi-VN');
  }
  // Chuỗi số nhập liệu từ form người dùng (kể cả có chứa dấu chấm phân cách)
  const cleaned = str.replace(/\D/g, '');
  if (!cleaned) return '';
  return parseInt(cleaned, 10).toLocaleString('vi-VN');
};

export const dinhDangTien = formatCurrency;

export const parseCurrency = (formattedValue) => {
  if (formattedValue === null || formattedValue === undefined || formattedValue === '') return '';
  return formattedValue.toString().replace(/\D/g, '');
};

export const EVENT_TYPE_MAP = {
  'INTAKE_CREATED': 'Nhập máy',
  'INTAKE_BATCH_CREATED': 'Nhập lô máy',
  'INSPECTION_CREATED': 'Tạo yêu cầu kiểm tra',
  'INSPECTION_PROGRESS_SAVED': 'Lưu tiến độ kiểm tra',
  'INSPECTION_PASSED': 'Duyệt đạt kiểm tra',
  'INSPECTION_REJECTED': 'Hủy/Trả kiểm tra',
  'SENT_BACK_TO_INSPECTION': 'Đưa về kiểm tra lại',
  'SALE_COMPLETED': 'Giao dịch bán',
  'SALE_SYNC_MATCHED': 'Đồng bộ bán hàng',
  'SALE_SYNC_RETURN': 'Đồng bộ đổi/trả',
  'SALE_SYNC_CANCEL': 'Đồng bộ hủy đơn',
  'CYCLE_CLOSED_SOLD': 'Đã bán',
  'CYCLE_CLOSED_RETURNED': 'Trả lại khách/NCC',
  'CYCLE_CLOSED_GIFT': 'Xuất tặng',
  'CYCLE_CLOSED_SUPPLIER_RETURN': 'Trả nhà cung cấp',
  'CYCLE_CLOSED_INTERNAL': 'Dùng nội bộ',
  'CYCLE_CLOSED_OTHER': 'Xuất khác',
  'CONFIG_UPDATED': 'Cập nhật cấu hình',
  'PRICE_UPDATED': 'Cập nhật giá',
  'NOTE_UPDATED': 'Cập nhật ghi chú',
  'MIGRATION': 'Migration dữ liệu',
  'CORRECTION': 'Sửa lỗi dữ liệu',
  'SYSTEM': 'Thao tác hệ thống',
};

export const formatEventType = (eventType) => {
  if (!eventType) return '-';
  return EVENT_TYPE_MAP[eventType] || eventType;
};

export const getCleanWarrantyType = (warrantyPeriod) => {
  if (!warrantyPeriod) return 'Không có';
  return warrantyPeriod
    .replace(/\s*[\/\-]\s*ngày\s*hết\s*(bảo\s*hành|hạn).*$/i, '')
    .replace(/\s*[\/\-]\s*hết\s*(bảo\s*hành|hạn).*$/i, '')
    .replace(/\s*\(\s*ngày\s*hết\s*(bảo\s*hành|hạn).*?\)/i, '')
    .replace(/\s*[\/\-]\s*\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4}\s*$/i, '')
    .trim() || warrantyPeriod;
};

/**
 * Tính toán ngày hết hạn bảo hành theo định dạng YYYY-MM-DD
 * @param {string|Date} baseDate - Ngày bắt đầu/ngày bán (VD: "2026-10-27" hoặc "2026-10-27T15:56:00")
 * @param {string} warrantyText - Chuỗi gói bảo hành (VD: "1 Ngày", "15 ngày", "6 tháng", "1 năm", ...)
 * @returns {string} Chuỗi ngày YYYY-MM-DD hoặc rỗng nếu không xác định
 */
export const tinhNgayHetHanBaoHanh = (baseDate, warrantyText) => {
  if (!warrantyText) return '';
  const cleanText = warrantyText.trim().toLowerCase();
  if (
    cleanText.includes('không bh') || 
    cleanText.includes('không bảo hành') || 
    cleanText.includes('khong bh') || 
    cleanText.includes('từ chối') || 
    cleanText.includes('tu choi') || 
    cleanText.includes('theo bh') || 
    cleanText.includes('theo bảo hành') || 
    cleanText === '0' || 
    cleanText === '0 tháng' || 
    cleanText === '0 ngày' ||
    cleanText === 'none'
  ) {
    return '';
  }

  // Ngày bắt đầu
  let d = baseDate ? new Date(baseDate) : new Date();
  if (isNaN(d.getTime())) {
    d = new Date();
  }

  // Kiểm tra nếu người dùng nhập trực tiếp một ngày (DD/MM/YYYY)
  const dmyMatch = warrantyText.match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
  if (dmyMatch) {
    const day = parseInt(dmyMatch[1], 10);
    const month = parseInt(dmyMatch[2], 10) - 1;
    const year = parseInt(dmyMatch[3], 10);
    const target = new Date(year, month, day);
    return target.toISOString().slice(0, 10);
  }

  // Tách số lượng và đơn vị
  const numMatch = cleanText.match(/(\d+)/);
  if (!numMatch) return '';
  const num = parseInt(numMatch[1], 10);
  if (num <= 0) return '';

  const res = new Date(d.getTime());
  if (cleanText.includes('ngày') || cleanText.includes('ngay') || cleanText.includes('day')) {
    res.setDate(res.getDate() + num);
  } else if (cleanText.includes('năm') || cleanText.includes('nam') || cleanText.includes('year')) {
    res.setFullYear(res.getFullYear() + num);
  } else {
    // Mặc định hoặc có từ "tháng" / "t" / "month"
    res.setMonth(res.getMonth() + num);
  }

  const yyyy = res.getFullYear();
  const mm = String(res.getMonth() + 1).padStart(2, '0');
  const dd = String(res.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
};

/**
 * Định dạng ngày sang chuẩn Việt Nam DD/MM/YYYY (chỉ lưu/hiển thị ngày, không hiển thị giờ)
 * @param {string|Date} dateStr - Chuỗi ngày hoặc đối tượng Date
 * @returns {string} Chuỗi định dạng DD/MM/YYYY hoặc '—' nếu rỗng/lỗi
 */
export const formatDate = (dateStr) => {
  if (!dateStr) return '—';
  try {
    const d = dateStr instanceof Date ? dateStr : new Date(dateStr);
    if (isNaN(d.getTime())) {
      // Trường hợp chuỗi yyyy-MM-dd
      if (typeof dateStr === 'string' && /^\d{4}-\d{2}-\d{2}/.test(dateStr)) {
        const [y, m, day] = dateStr.slice(0, 10).split('-');
        return `${day}/${m}/${y}`;
      }
      return String(dateStr);
    }
    return d.toLocaleDateString('vi-VN', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric'
    });
  } catch {
    return String(dateStr);
  }
};

/**
 * Lấy ngày hôm nay theo chuẩn YYYY-MM-DD cho input type="date"
 * @returns {string} YYYY-MM-DD
 */
export const getTodayDateString = () => {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
};

/**
 * Định dạng số tiền có đuôi 'đ' hoặc '0 đ'
 */
export const formatMoney = (val) => {
  if (val === null || val === undefined || val === '') return '0 đ';
  const num = Number(val);
  if (isNaN(num)) return val + ' đ';
  return num.toLocaleString('vi-VN') + ' đ';
};

/**
 * Đánh giá trạng thái hết hạn bảo hành của một mục / linh kiện / dịch vụ
 */
export const getItemExpiryStatus = (expiryDate, periodText = '', orderStatus = '') => {
  const lower = (periodText || '').toLowerCase();
  if (lower.includes('từ chối') || lower.includes('tu choi')) {
    return { text: 'Từ chối bảo hành', badge: 'bg-danger-subtle text-danger border border-danger-subtle', icon: AlertCircle };
  }
  if (lower.includes('theo bh') || lower.includes('theo bảo hành')) {
    return { text: 'Theo BH máy (Còn hạn)', badge: 'bg-primary-subtle text-primary border border-primary-subtle', icon: ShieldCheck };
  }
  const normalizedStatus = String(orderStatus || '').trim().toUpperCase();
  const isNoWarranty =
    lower.includes('không bh') ||
    lower.includes('không bảo hành') ||
    lower.includes('khong bh') ||
    lower === '0' ||
    lower === '0 tháng' ||
    lower === '0 ngày' ||
    lower === 'none';

  if (normalizedStatus === 'CANCELLED') {
    return { text: 'Đã hủy phiếu', badge: 'bg-secondary-subtle text-secondary border', icon: AlertCircle };
  }
  if (normalizedStatus === 'RETURNED') {
    return { text: 'Đã hoàn trả (Hủy BH)', badge: 'bg-danger-subtle text-danger border border-danger-subtle', icon: AlertCircle };
  }
  if (normalizedStatus === 'PENDING_SHIPPING' && !expiryDate && !isNoWarranty) {
    return { text: 'Chờ giao (Chưa tính BH)', badge: 'bg-warning-subtle text-warning-emphasis border border-warning-subtle', icon: Clock };
  }
  if (normalizedStatus && normalizedStatus !== 'COMPLETED' && !expiryDate && !isNoWarranty && periodText) {
    return { text: 'Chờ hoàn tất (chưa tính BH)', badge: 'bg-warning-subtle text-warning-emphasis border border-warning-subtle', icon: Clock };
  }
  if (!expiryDate) {
    return { text: periodText || 'Không bảo hành', badge: 'bg-secondary bg-opacity-10 text-secondary', icon: AlertCircle };
  }

  const now = new Date();
  const end = new Date(expiryDate);
  end.setHours(23, 59, 59, 999);
  const diffDays = Math.ceil((end.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));

  if (diffDays < 0) {
    return { isExpired: true, text: `Hết hạn (${Math.abs(diffDays)} ngày trước)`, badge: 'bg-danger bg-opacity-10 text-danger border border-danger-subtle', icon: AlertCircle };
  }
  return { isExpired: false, text: `Còn hạn (${diffDays} ngày)`, badge: 'bg-success bg-opacity-10 text-success border border-success-subtle', icon: ShieldCheck };
};

/**
 * Biểu thức chính quy kiểm tra số điện thoại Việt Nam hợp lệ (10 chữ số, bắt đầu bằng 02, 03, 05, 07, 08, 09)
 */
export const PHONE_REGEX = /^(0[235789])[0-9]{8}$/;

/**
 * Chuẩn hóa chuỗi số điện thoại nhập vào (loại bỏ ký tự không phải số, chuyển đầu +84/84/0084 về 0)
 */
export const normalizePhoneInput = (rawPhone) => {
  if (!rawPhone) return '';
  let digits = String(rawPhone).trim().replace(/\D/g, '');
  if (digits.startsWith('0084') && digits.length === 13) {
    digits = '0' + digits.slice(4);
  } else if (digits.startsWith('84') && digits.length === 11) {
    digits = '0' + digits.slice(2);
  } else if (digits.length === 9 && digits.charAt(0) !== '0') {
    digits = '0' + digits;
  }
  return digits;
};

/**
 * Kiểm tra số điện thoại có đúng định dạng 10 chữ số chuẩn Việt Nam hay không
 */
export const isValidVietnamPhone = (rawPhone) => {
  const clean = normalizePhoneInput(rawPhone);
  return PHONE_REGEX.test(clean);
};

/**
 * Tạo nhanh thông tin Khách vãng lai với SĐT chuẩn 10 chữ số (0999 + 6 số cuối timestamp)
 */
export const taoThongTinKhachVangLai = () => {
  const timestamp = Date.now().toString().slice(-6);
  return {
    customerName: `Khách vãng lai ${timestamp}`,
    customerPhone: `0999${timestamp}`
  };
};

/**
 * Chuẩn hóa nhãn cảm ứng ("Cảm ứng" / "Không cảm ứng") từ touchFlag hoặc chuỗi đầu vào.
 */
export const formatTouchLabel = (touchFlag) => {
  if (touchFlag === null || touchFlag === undefined || touchFlag === '') return '';
  const upper = String(touchFlag).trim().toUpperCase();
  if (upper === 'YES' || (upper.includes('CẢM ỨNG') && !upper.includes('KHÔNG'))) {
    return 'Cảm ứng';
  }
  return 'Không cảm ứng';
};

/**
 * Đảm bảo chuỗi tên cấu hình luôn hiển thị đầy đủ "Cảm ứng" hoặc "Không cảm ứng"
 * ngay cả với dữ liệu cũ chưa lưu nhãn này trong displayName.
 */
export const formatConfigDisplayName = (rawName, touchFlag, { screenSize, ram, ssd } = {}) => {
  if (!rawName) return '';
  const str = String(rawName).trim();
  if (!str) return '';
  const touchLabel = formatTouchLabel(touchFlag);
  if (!touchLabel) return str;
  if (str.toLowerCase().replace(/\s+/g, '').includes('cảmứng')) {
    return str;
  }

  const parts = str.split(/\s*\|\s*/).map(p => p.trim()).filter(Boolean);
  if (parts.length === 0) return touchLabel;

  let insertIndex = parts.length;
  const anchors = [screenSize, ram, ssd];
  for (const anchor of anchors) {
    if (!anchor || !String(anchor).trim()) continue;
    const normAnchor = String(anchor).trim().toLowerCase().replace(/\s+/g, '');
    const foundIdx = parts.findIndex(p => p.toLowerCase().replace(/\s+/g, '') === normAnchor);
    if (foundIdx >= 0) {
      insertIndex = foundIdx;
      break;
    }
  }
  parts.splice(insertIndex, 0, touchLabel);
  return parts.join(' | ');
};

/**
 * Phân loại bảo hành / dịch vụ của thiết bị tại thời điểm tiếp nhận sửa chữa
 */
export const INTAKE_WARRANTY_TYPES = {
  IN_WARRANTY: 'IN_WARRANTY',
  OUT_OF_WARRANTY: 'OUT_OF_WARRANTY',
  SERVICE_MACHINE: 'SERVICE_MACHINE',
};

/**
 * Xác định thông tin hiển thị phân loại bảo hành / dịch vụ lúc tiếp nhận của một phiếu sửa chữa
 */
export const getIntakeWarrantyMeta = (intakeWarrantyType, items = [], machineWarrantyExpiry = null, createdDate = null) => {
  let resolved = (intakeWarrantyType || '').trim().toUpperCase();
  if (resolved !== 'IN_WARRANTY' && resolved !== 'OUT_OF_WARRANTY' && resolved !== 'SERVICE_MACHINE') {
    const hasMachineWarrantyItem = Array.isArray(items) && items.some(it =>
      String(it?.warrantyPeriod || '').toLowerCase().includes('theo bh')
    );
    if (hasMachineWarrantyItem) {
      resolved = 'IN_WARRANTY';
    } else if (machineWarrantyExpiry && createdDate) {
      const exp = new Date(machineWarrantyExpiry);
      exp.setHours(23, 59, 59, 999);
      const created = new Date(createdDate);
      resolved = !isNaN(exp.getTime()) && !isNaN(created.getTime()) && created <= exp
        ? 'IN_WARRANTY'
        : 'OUT_OF_WARRANTY';
    } else {
      resolved = 'SERVICE_MACHINE';
    }
  }

  if (resolved === 'IN_WARRANTY') {
    return {
      code: 'IN_WARRANTY',
      label: 'Lúc tiếp nhận: Còn hạn bảo hành',
      shortLabel: 'Còn hạn BH',
      printLabel: 'Còn hạn bảo hành',
      badgeClass: 'bg-success-subtle text-success border border-success-subtle',
      icon: ShieldCheck,
    };
  }

  if (resolved === 'SERVICE_MACHINE') {
    return {
      code: 'SERVICE_MACHINE',
      label: 'Phân loại: Máy làm dịch vụ',
      shortLabel: 'Máy làm dịch vụ',
      printLabel: 'Máy làm dịch vụ',
      badgeClass: 'bg-info-subtle text-info-emphasis border border-info-subtle',
      icon: Wrench,
    };
  }

  return {
    code: 'OUT_OF_WARRANTY',
    label: 'Lúc tiếp nhận: Hết hạn bảo hành',
    shortLabel: 'Hết hạn BH',
    printLabel: 'Hết hạn bảo hành',
    badgeClass: 'bg-danger-subtle text-danger border border-danger-subtle',
    icon: AlertCircle,
  };
};

export const EXTERNAL_WARRANTY_OPTIONS = [
  'Bảo hành hãng',
  'Bảo hành FPT',
  'Bảo hành TGDD',
  'Bảo hành DMX'
];

export const isExternalWarranty = (value) => {
  if (!value) return false;
  const trimmed = String(value).trim();
  if (EXTERNAL_WARRANTY_OPTIONS.includes(trimmed)) return true;
  const lower = trimmed.toLowerCase();
  return (
    lower.includes('hãng') ||
    lower.includes('hang') ||
    lower.includes('fpt') ||
    lower.includes('tgdd') ||
    lower.includes('dmx')
  );
};

export const getExternalWarrantyMatch = (value) => {
  if (!value) return null;
  const trimmed = String(value).trim();
  const exact = EXTERNAL_WARRANTY_OPTIONS.find((opt) => opt.toLowerCase() === trimmed.toLowerCase());
  if (exact) return exact;
  const lower = trimmed.toLowerCase();
  if (lower.includes('fpt')) return 'Bảo hành FPT';
  if (lower.includes('tgdd')) return 'Bảo hành TGDD';
  if (lower.includes('dmx')) return 'Bảo hành DMX';
  if (lower.includes('hãng') || lower.includes('hang')) return 'Bảo hành hãng';
  return null;
};




