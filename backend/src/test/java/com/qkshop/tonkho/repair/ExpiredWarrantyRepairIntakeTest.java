package com.qkshop.tonkho.repair;

import com.qkshop.tonkho.crm.CrmDtos.ExpiredWarrantyOrderItem;
import com.qkshop.tonkho.crm.CrmDtos.ExpiredWarrantySummary;
import com.qkshop.tonkho.crm.CrmDtos.PageResult;
import com.qkshop.tonkho.crm.CrmQueryService;
import com.qkshop.tonkho.salesreport.SalesOrder;
import com.qkshop.tonkho.salesreport.SalesOrderRepository;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.test.context.TestPropertySource;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest
@Transactional
@TestPropertySource(properties = {
        "spring.task.scheduling.enabled=false",
        "gsheet.enabled=false",
        "gsheet.cron-enabled=false",
        "gsheet.scheduler.enabled=false",
        "crm.startup-sync.enabled=false"
})
class ExpiredWarrantyRepairIntakeTest {

    @Autowired
    private RepairOrderService repairOrderService;

    @Autowired
    private SalesOrderRepository salesOrderRepository;

    @Autowired
    private CrmQueryService crmQueryService;

    @Test
    @DisplayName("Máy hết hạn bảo hành vẫn tiếp nhận sửa chữa, phân loại theo lúc tiếp nhận (còn hạn / hết hạn) và ghi nhận lịch sử")
    void testExpiredWarrantyMachineRepairIntakeAndHistoryClassification() {
        String suffix = String.format("%06d", System.currentTimeMillis() % 1_000_000L);
        String serial = "SN-EXP-REP-" + suffix;
        String txnCode = "BM-EXP-" + suffix;
        String phone = "0938" + suffix;
        LocalDate saleLocalDate = LocalDate.now().minusMonths(8);
        LocalDate expiryDate = LocalDate.now().minusDays(45);

        SalesOrder expiredMachineOrder = SalesOrder.builder()
                .transactionId(txnCode)
                .saleDate(saleLocalDate.atTime(10, 0))
                .monthDate(saleLocalDate.withDayOfMonth(1))
                .orderCategory("MACHINE")
                .orderStatus("Hoàn tất")
                .paymentStatus("Đã thanh toán")
                .customerName("Trần Minh Hoàng")
                .customerPhone(phone)
                .productName("Dell XPS 15 9520")
                .brand("Dell")
                .modelName("XPS 15 9520")
                .configSummary("i7-12700H | 16GB | 512GB | 15.6 FHD+")
                .serialKeys(serial)
                .warrantyPeriod("6 Tháng")
                .warrantyExpiry(expiryDate)
                .grossRevenue(new BigDecimal("24500000"))
                .discount(BigDecimal.ZERO)
                .netRevenue(new BigDecimal("24500000"))
                .origin("WEB_APP")
                .build();
        salesOrderRepository.saveAndFlush(expiredMachineOrder);

        // 1. Kiểm tra tại thời điểm hiện tại (đã hết hạn 45 ngày)
        Map<String, Object> checkExpired = repairOrderService.checkWarrantyEligibility(serial, phone, LocalDate.now(), txnCode);
        assertEquals("EXPIRED", checkExpired.get("status"));
        assertTrue(Boolean.TRUE.equals(checkExpired.get("isExpired")));
        assertTrue(Boolean.TRUE.equals(checkExpired.get("canReceiveRepair")));
        assertEquals(RepairOrder.WARRANTY_TYPE_OUT_OF_WARRANTY, checkExpired.get("suggestedIntakeWarrantyType"));
        assertNotNull(checkExpired.get("suggestedClassificationNote"));

        // 2. Kiểm tra lùi về thời điểm máy còn trong hạn bảo hành -> gợi ý IN_WARRANTY
        LocalDate inWarrantyDate = expiryDate.minusDays(15);
        Map<String, Object> checkInWarranty = repairOrderService.checkWarrantyEligibility(serial, phone, inWarrantyDate, txnCode);
        assertEquals("VALID", checkInWarranty.get("status"));
        assertTrue(Boolean.TRUE.equals(checkInWarranty.get("isUnderWarranty")));
        assertEquals(RepairOrder.WARRANTY_TYPE_IN_WARRANTY, checkInWarranty.get("suggestedIntakeWarrantyType"));

        // 3. Ghi nhận 1 lần sửa chữa lúc máy còn hạn bảo hành (quá khứ)
        Map<String, Object> inWarrantyPayload = new HashMap<>();
        inWarrantyPayload.put("customerName", "Trần Minh Hoàng");
        inWarrantyPayload.put("customerPhone", phone);
        inWarrantyPayload.put("deviceModel", "Dell XPS 15 9520");
        inWarrantyPayload.put("deviceSerial", serial);
        inWarrantyPayload.put("sourceOrderCode", txnCode);
        inWarrantyPayload.put("createdDate", inWarrantyDate.toString());
        inWarrantyPayload.put("status", "COMPLETED");
        inWarrantyPayload.put("intakeWarrantyType", RepairOrder.WARRANTY_TYPE_IN_WARRANTY);
        inWarrantyPayload.put("services", List.of(Map.of(
                "serviceName", "Bảo dưỡng định kỳ trong hạn BH",
                "price", 0,
                "quantity", 1,
                "warrantyPeriod", "Theo BH máy (Còn hạn)"
        )));
        RepairOrder inWarrantyOrder = repairOrderService.createRepairOrder(inWarrantyPayload);
        assertEquals(RepairOrder.WARRANTY_TYPE_IN_WARRANTY, inWarrantyOrder.getIntakeWarrantyType());

        // 4. Khi máy đã hết hạn bảo hành, nếu chọn gói "Theo BH máy (Còn hạn)" phải báo lỗi hướng dẫn rõ
        Map<String, Object> invalidOutWarrantyPayload = new HashMap<>();
        invalidOutWarrantyPayload.put("customerName", "Trần Minh Hoàng");
        invalidOutWarrantyPayload.put("customerPhone", phone);
        invalidOutWarrantyPayload.put("deviceModel", "Dell XPS 15 9520");
        invalidOutWarrantyPayload.put("deviceSerial", serial);
        invalidOutWarrantyPayload.put("intakeWarrantyType", RepairOrder.WARRANTY_TYPE_OUT_OF_WARRANTY);
        invalidOutWarrantyPayload.put("services", List.of(Map.of(
                "serviceName", "Thay pin Dell XPS 9520",
                "price", 1250000,
                "quantity", 1,
                "warrantyPeriod", "Theo BH máy (Còn hạn)"
        )));
        assertThrows(IllegalArgumentException.class,
                () -> repairOrderService.createRepairOrder(invalidOutWarrantyPayload));

        // 5. Tiếp nhận sửa chữa hợp lệ cho máy hết hạn bảo hành (không cần ghi chú phân loại)
        Map<String, Object> validOutWarrantyPayload = new HashMap<>();
        validOutWarrantyPayload.put("customerName", "Trần Minh Hoàng");
        validOutWarrantyPayload.put("customerPhone", phone);
        validOutWarrantyPayload.put("deviceModel", "Dell XPS 15 9520");
        validOutWarrantyPayload.put("deviceSerial", serial);
        validOutWarrantyPayload.put("sourceOrderCode", txnCode);
        validOutWarrantyPayload.put("status", "IN_REPAIR");
        validOutWarrantyPayload.put("intakeWarrantyType", RepairOrder.WARRANTY_TYPE_OUT_OF_WARRANTY);
        validOutWarrantyPayload.put("intakeCondition", "Pin chai 48%, máy nóng khi render");
        validOutWarrantyPayload.put("services", List.of(
                Map.of(
                        "serviceName", "Thay Pin zin Dell XPS 9520 86Wh",
                        "price", 1450000,
                        "quantity", 1,
                        "warrantyPeriod", "6 Tháng"
                ),
                Map.of(
                        "serviceName", "Vệ sinh máy & tra keo MX4 hỗ trợ hậu mãi",
                        "price", 0,
                        "quantity", 1,
                        "warrantyPeriod", "Không bảo hành"
                )
        ));

        RepairOrder outWarrantyOrder = repairOrderService.createRepairOrder(validOutWarrantyPayload);
        assertNotNull(outWarrantyOrder.getId());
        assertEquals(RepairOrder.WARRANTY_TYPE_OUT_OF_WARRANTY, outWarrantyOrder.getIntakeWarrantyType());
        assertNull(outWarrantyOrder.getWarrantyClassificationNote());
        assertEquals(expiryDate, outWarrantyOrder.getMachineWarrantyExpiry());
        assertEquals(txnCode, outWarrantyOrder.getSourceOrderCode());

        // 6. Kiểm tra phân loại Máy làm dịch vụ (SERVICE_MACHINE) cho cả máy ngoài và dịch vụ nâng cấp riêng
        Map<String, Object> checkExternal = repairOrderService.checkWarrantyEligibility("SN-KHACH-NGOAI-" + suffix, phone, LocalDate.now(), null);
        assertEquals("EXTERNAL_MACHINE", checkExternal.get("status"));
        assertEquals(RepairOrder.WARRANTY_TYPE_SERVICE_MACHINE, checkExternal.get("suggestedIntakeWarrantyType"));

        Map<String, Object> serviceMachinePayload = new HashMap<>();
        serviceMachinePayload.put("customerName", "Trần Minh Hoàng");
        serviceMachinePayload.put("customerPhone", phone);
        serviceMachinePayload.put("deviceModel", "Dell XPS 15 9520");
        serviceMachinePayload.put("deviceSerial", serial);
        serviceMachinePayload.put("sourceOrderCode", txnCode);
        serviceMachinePayload.put("status", "IN_REPAIR");
        serviceMachinePayload.put("intakeWarrantyType", RepairOrder.WARRANTY_TYPE_SERVICE_MACHINE);
        serviceMachinePayload.put("services", List.of(Map.of(
                "serviceName", "Nâng cấp SSD NVMe 1TB",
                "price", 1850000,
                "quantity", 1,
                "warrantyPeriod", "12 Tháng"
        )));
        RepairOrder serviceOrder = repairOrderService.createRepairOrder(serviceMachinePayload);
        assertEquals(RepairOrder.WARRANTY_TYPE_SERVICE_MACHINE, serviceOrder.getIntakeWarrantyType());

        // 7. Kiểm tra lịch sử sửa chữa của máy ghi nhận đầy đủ cả 3 lần với 3 phân loại riêng biệt
        List<RepairOrder> history = repairOrderService.getOrdersBySerialOrSourceOrder(serial, txnCode);
        assertEquals(3, history.size());
        assertEquals(RepairOrder.WARRANTY_TYPE_SERVICE_MACHINE, history.get(0).getIntakeWarrantyType());
        assertEquals(RepairOrder.WARRANTY_TYPE_OUT_OF_WARRANTY, history.get(1).getIntakeWarrantyType());
        assertEquals(RepairOrder.WARRANTY_TYPE_IN_WARRANTY, history.get(2).getIntakeWarrantyType());

        // 8. Kiểm tra danh sách Máy hết hạn bảo hành trên CRM hiển thị đúng thống kê lịch sử sửa chữa & bộ lọc
        crmQueryService.invalidateCache();
        PageResult<ExpiredWarrantyOrderItem> pageRes =
                crmQueryService.searchExpiredWarrantyOrders(serial, "Dell", "", "HAS_REPAIR", 0, 20);
        assertEquals(1, pageRes.totalElements());
        ExpiredWarrantyOrderItem item = pageRes.items().get(0);
        assertEquals(3, item.repairCount());
        assertEquals(1, item.inWarrantyRepairCount());
        assertEquals(1, item.outOfWarrantyRepairCount());
        assertEquals(1, item.serviceMachineRepairCount());
        assertEquals(RepairOrder.WARRANTY_TYPE_SERVICE_MACHINE, item.lastIntakeWarrantyType());
        assertEquals("IN_REPAIR", item.lastRepairStatus());

        PageResult<ExpiredWarrantyOrderItem> inRepairNow =
                crmQueryService.searchExpiredWarrantyOrders(serial, "", "", "IN_REPAIR_NOW", 0, 20);
        assertEquals(1, inRepairNow.totalElements());

        PageResult<ExpiredWarrantyOrderItem> noRepair =
                crmQueryService.searchExpiredWarrantyOrders(serial, "", "", "NO_REPAIR", 0, 20);
        assertEquals(0, noRepair.totalElements());

        ExpiredWarrantySummary summary = crmQueryService.getExpiredWarrantySummary();
        assertTrue(summary.repairedExpiredCount() >= 1);

        ByteArrayResource excel = crmQueryService.generateExpiredWarrantyExcel(serial, "Dell", "", "HAS_REPAIR");
        assertNotNull(excel);
        assertTrue(excel.contentLength() > 0);
    }

    @Test
    @DisplayName("Cho phép tạo phiếu chưa có dịch vụ, bổ sung sau và chỉ bắt đầu tính bảo hành khi chuyển sang trạng thái 3 (COMPLETED)")
    void testOptionalServicesAtIntakeAndWarrantyStartsOnCompletedStatus() {
        String suffix = String.format("%06d", (System.currentTimeMillis() + 123) % 1_000_000L);
        LocalDate intakeDate = LocalDate.now().minusDays(5);

        // 1. Tạo phiếu ở trạng thái 1 (RECEIVED) và chưa nhập dịch vụ (danh sách dịch vụ rỗng)
        Map<String, Object> intakePayload = new HashMap<>();
        intakePayload.put("customerName", "Nguyễn Văn Bảo");
        intakePayload.put("customerPhone", "0977" + suffix);
        intakePayload.put("deviceModel", "Lenovo ThinkPad T14 Gen 3");
        intakePayload.put("intakeCondition", "Kiểm tra lỗi không lên hình");
        intakePayload.put("createdDate", intakeDate.toString());
        intakePayload.put("status", "RECEIVED");
        intakePayload.put("intakeWarrantyType", RepairOrder.WARRANTY_TYPE_SERVICE_MACHINE);
        intakePayload.put("services", List.of());

        RepairOrder created = repairOrderService.createRepairOrder(intakePayload);
        assertNotNull(created.getId());
        assertEquals("RECEIVED", created.getStatus());
        assertNull(created.getCompletedAt());
        assertTrue(created.getItems().isEmpty());

        // 2. Bổ sung dịch vụ ở trạng thái 2 (IN_REPAIR) -> vẫn CHƯA tính hạn bảo hành
        Map<String, Object> addServicesPayload = new HashMap<>();
        addServicesPayload.put("status", "IN_REPAIR");
        addServicesPayload.put("services", List.of(Map.of(
                "serviceName", "Thay màn hình FHD IPS",
                "price", 2200000,
                "quantity", 1,
                "warrantyMonths", 6,
                "warrantyPeriod", "6 Tháng"
        )));
        RepairOrder inRepair = repairOrderService.updateRepairOrder(created.getId(), addServicesPayload);
        assertEquals("IN_REPAIR", inRepair.getStatus());
        assertEquals(1, inRepair.getItems().size());
        assertNull(inRepair.getCompletedAt());
        assertNull(inRepair.getItems().get(0).getWarrantyExpiry(),
                "Đang ở trạng thái 2 (IN_REPAIR) thì chưa bắt đầu tính hạn bảo hành");

        // 3. Chuyển sang trạng thái 3 (COMPLETED) -> bắt đầu tính hạn bảo hành kể từ ngày hoàn thành (hôm nay), KHÔNG tính từ intakeDate 5 ngày trước
        RepairOrder completed = repairOrderService.updateOrderStatus(created.getId(), "COMPLETED");
        assertEquals("COMPLETED", completed.getStatus());
        assertNotNull(completed.getCompletedAt());
        LocalDate expectedExpiry = LocalDate.now().plusMonths(6);
        assertEquals(expectedExpiry, completed.getItems().get(0).getWarrantyExpiry());
    }
}
