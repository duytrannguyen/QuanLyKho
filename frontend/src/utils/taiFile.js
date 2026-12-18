/**
 * Tiện ích tải file (Excel/PDF...) từ dữ liệu Blob trả về bởi axiosClient.
 */

const EXCEL_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Tải Blob xuống máy với tên file chỉ định. */
export const taiFileBlob = (data, tenFile, mime = EXCEL_MIME) => {
  const blob = data instanceof Blob ? data : new Blob([data], { type: mime });
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', tenFile);
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => window.URL.revokeObjectURL(url), 1000);
};

/** Tạo tên file Excel dạng Tien_To_YYYYMMDD_HHmm.xlsx */
export const taoTenFileExcel = (tienTo) => {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${tienTo}_${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}.xlsx`;
};

/** Đọc thông báo lỗi từ phản hồi lỗi (kể cả khi phản hồi là Blob JSON). */
export const docLoiTaiFile = async (err, macDinh = 'Xuất file Excel thất bại. Vui lòng thử lại.') => {
  try {
    if (err instanceof Blob) {
      const json = JSON.parse(await err.text());
      return json.message || json.userMessage || macDinh;
    }
  } catch {
    return macDinh;
  }
  return err?.userMessage || err?.message || macDinh;
};
