package com.qkshop.tonkho.machine;

import com.qkshop.tonkho.core.export.ExcelColumn;
import com.qkshop.tonkho.inventory.dto.ClosedCycleDTO;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

/**
 * Danh mục cột cho file Excel xuất lịch sử mã máy (Quản lý mã máy / Sổ xuất khác).
 * Key cột phải khớp với frontend: src/constants/cotXuatExcel.js
 */
public final class MachineHistoryExcelColumns {

    private static final Map<String, String> INTAKE = Map.of(
            "PURCHASE", "Mua nhập hàng", "CUSTOMER_BUYBACK", "Khách bán lại",
            "CUSTOMER_RETURN", "Khách đổi/trả", "OPENING_BALANCE", "Tồn đầu kỳ",
            "SALE_CANCELLATION", "Hủy đơn bán");

    private static final Map<String, String> STATUS = Map.ofEntries(
            Map.entry("NEEDS_INSPECTION", "Cần kiểm tra"), Map.entry("READY", "Sẵn sàng bán"),
            Map.entry("CLOSED", "Đã đóng"), Map.entry("SALE", "Đã bán"),
            Map.entry("RETURN", "Đã trả khách"), Map.entry("CUSTOMER_RETURN", "Khách đổi trả"),
            Map.entry("CANCEL", "Đã hủy"), Map.entry("TRANSFER", "Chuyển kho"),
            Map.entry("OTHER", "Xuất khác"), Map.entry("GIFT", "Xuất tặng"),
            Map.entry("INTERNAL", "Dùng nội bộ"), Map.entry("SUPPLIER_RETURN", "Trả NCC"));

    public static final List<ExcelColumn<ClosedCycleDTO>> CATALOG = List.of(
            ExcelColumn.text("serialKey", "Serial", 18, ClosedCycleDTO::getSerialKey),
            ExcelColumn.text("brandName", "Hãng", 12, ClosedCycleDTO::getBrandName),
            ExcelColumn.text("segment", "Phân khúc", 12, ClosedCycleDTO::getSegment),
            ExcelColumn.text("modelName", "Tên máy / Model", 35, MachineHistoryExcelColumns::modelName),
            ExcelColumn.text("configDisplayName", "Cấu hình", 45, d -> firstText(d.getConfigDisplayName(), d.getProductSummary())),
            ExcelColumn.text("intakeType", "Loại nhập", 16, d -> label(INTAKE, d.getIntakeType())),
            ExcelColumn.text("status", "Trạng thái", 16, d -> label(STATUS, d.getCloseType() != null ? d.getCloseType() : d.getState())),
            ExcelColumn.dateTime("intakeAt", "Ngày nhập", ClosedCycleDTO::getIntakeAt),
            ExcelColumn.dateTime("readyAt", "Ngày sẵn sàng bán", ClosedCycleDTO::getReadyAt),
            ExcelColumn.dateTime("closedAt", "Ngày xuất / đóng", ClosedCycleDTO::getClosedAt),
            ExcelColumn.money("salePrice", "Giá bán (VNĐ)", d -> d.getSalePriceSnapshot() != null ? d.getSalePriceSnapshot() : d.getGrossRevenue()),
            ExcelColumn.money("discount", "Chiết khấu (VNĐ)", ClosedCycleDTO::getDiscount),
            ExcelColumn.text("customerName", "Khách hàng", 22, ClosedCycleDTO::getCustomerName),
            ExcelColumn.text("customerPhone", "SĐT khách", 14, ClosedCycleDTO::getCustomerPhone),
            ExcelColumn.text("salesperson", "Nhân viên bán", 18, ClosedCycleDTO::getSalesperson),
            ExcelColumn.text("sourceReference", "Mã phiếu / tham chiếu", 20, ClosedCycleDTO::getSourceReference),
            ExcelColumn.text("closeReason", "Lý do xuất", 30, d -> firstText(d.getCloseReason(), d.getNote())),
            ExcelColumn.text("closedBy", "Người thực hiện", 18, ClosedCycleDTO::getClosedBy),
            ExcelColumn.text("warrantyPeriod", "Gói bảo hành", 14, ClosedCycleDTO::getWarrantyPeriod),
            ExcelColumn.date("warrantyExpiry", "Hạn bảo hành", ClosedCycleDTO::getWarrantyExpiry),
            ExcelColumn.number("storageDays", "Số ngày lưu kho", ClosedCycleDTO::getStorageDays),
            ExcelColumn.number("pausedDays", "Ngày chờ KT/sửa", ClosedCycleDTO::getPausedDays),
            ExcelColumn.number("sellableDays", "Tuổi tồn bán hàng", ClosedCycleDTO::getSellableDays),
            ExcelColumn.text("note", "Ghi chú", 30, ClosedCycleDTO::getNote)
    );

    private MachineHistoryExcelColumns() {
    }

    /** Mốc thời gian dùng để lọc theo khoảng ngày: INTAKE (ngày nhập) hoặc CLOSED (ngày xuất/đóng). */
    public static LocalDateTime dateOf(ClosedCycleDTO d, String dateField) {
        return "INTAKE".equalsIgnoreCase(dateField) ? d.getIntakeAt() : d.getClosedAt();
    }

    private static String modelName(ClosedCycleDTO d) {
        return firstText(d.getProductFullName(), d.getSourceModelText());
    }

    private static String label(Map<String, String> map, String code) {
        return code == null ? null : map.getOrDefault(code, code);
    }

    private static String firstText(String a, String b) {
        return a != null && !a.isBlank() ? a : b;
    }
}
