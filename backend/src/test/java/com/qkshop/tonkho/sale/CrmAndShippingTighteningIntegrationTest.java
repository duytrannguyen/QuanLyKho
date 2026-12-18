package com.qkshop.tonkho.sale;

import com.qkshop.tonkho.crm.CrmCustomer;
import com.qkshop.tonkho.crm.CrmCustomerRepository;
import com.qkshop.tonkho.crm.CrmDtos;
import com.qkshop.tonkho.crm.CrmQueryService;
import com.qkshop.tonkho.inventory.ActiveInventory;
import com.qkshop.tonkho.inventory.ActiveInventoryRepository;
import com.qkshop.tonkho.inventory.ClosedCycle;
import com.qkshop.tonkho.inventory.ClosedCycleRepository;
import com.qkshop.tonkho.machine.MachineService;
import com.qkshop.tonkho.machine.dto.MachineImportRequest;
import com.qkshop.tonkho.part.Part;
import com.qkshop.tonkho.part.PartOrder;
import com.qkshop.tonkho.part.PartOrderRepository;
import com.qkshop.tonkho.part.PartRepository;
import com.qkshop.tonkho.part.PartService;
import com.qkshop.tonkho.salesreport.SalesOrder;
import com.qkshop.tonkho.salesreport.SalesOrderRepository;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.context.TestPropertySource;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest
@TestPropertySource(properties = {
        "spring.task.scheduling.enabled=false",
        "gsheet.enabled=false",
        "gsheet.cron-enabled=false",
        "gsheet.scheduler.enabled=false",
        "crm.startup-sync.enabled=false"
})
@Transactional
class CrmAndShippingTighteningIntegrationTest {

    @Autowired
    private SaleController saleController;

    @Autowired
    private MachineService machineService;

    @Autowired
    private PartService partService;

    @Autowired
    private PartRepository partRepo;

    @Autowired
    private PartOrderRepository partOrderRepo;

    @Autowired
    private ClosedCycleRepository closedCycleRepo;

    @Autowired
    private ActiveInventoryRepository activeInventoryRepo;

    @Autowired
    private SalesOrderRepository salesOrderRepo;

    @Autowired
    private CrmQueryService crmQueryService;

    @Autowired
    private CrmCustomerRepository crmCustomerRepo;

    @Autowired
    private EntityManager entityManager;

    @BeforeEach
    void setUpSecurity() {
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken("admin", null, List.of(new SimpleGrantedAuthority("ROLE_ADMIN")))
        );
    }

    private void importReadyMachine(String serial, BigDecimal price, String warrantyPeriod, LocalDate warrantyExpiry) {
        machineService.importSingleMachine(MachineImportRequest.builder()
                .serial(serial)
                .brand("Dell")
                .productLine("Latitude")
                .modelFull("Dell Latitude 7440")
                .segment("OFFICE")
                .cpu("i7-1365U")
                .ram("16GB")
                .ssd("512GB")
                .importType("MUA/NHẬP HÀNG")
                .initialStatus("SẴN SÀNG BÁN")
                .price(price)
                .warrantyPeriod(warrantyPeriod)
                .warrantyExpiry(warrantyExpiry)
                .build(), "admin");
    }

    @Test
    @DisplayName("Đơn máy ship bảo hành hãng + nâng cấp: Giữ hạn BH hãng, khớp Giá gộp - Giảm = Thực thu, chưa cộng chi tiêu CRM khi Chờ giao")
    void testPendingShippingPreservesExternalWarrantyAndGrossMathAndExcludesCrmUntilDelivered() {
        long ts = System.currentTimeMillis();
        String serial = "SN-SHIP-EXT-" + ts;
        String phone = "0911" + String.format("%06d", Math.abs(ts % 1000000));
        LocalDate fptExpiry = LocalDate.of(2028, 6, 30);

        importReadyMachine(serial, new BigDecimal("15000000"), "Bảo hành FPT", fptExpiry);

        String ramSku = "LK-RAM-UPG-" + ts;
        partRepo.save(Part.builder()
                .sku(ramSku)
                .name("RAM 16GB DDR5")
                .category("RAM")
                .quantity(5)
                .retailPrice(new BigDecimal("900000"))
                .upgradePrice(new BigDecimal("800000"))
                .warrantyMonths(12)
                .warrantyPeriod("12 Tháng")
                .build());

        LocalDate saleLocalDate = LocalDate.now().minusDays(10);
        Map<String, Object> payload = new HashMap<>();
        payload.put("serial", serial);
        payload.put("customerName", "Trần Quốc Ship");
        payload.put("customerPhone", phone);
        payload.put("salesperson", "nv_ship");
        payload.put("saleDate", saleLocalDate.toString());
        payload.put("grossRevenue", "15000000"); // Giá gốc thân máy
        payload.put("discount", "300000");
        payload.put("finalPrice", "15500000"); // 15tr - 300k + 800k nâng cấp
        payload.put("saleRam", "32GB DDR5");
        payload.put("saleSsd", "512GB");
        payload.put("upgradeNote", "RAM: 32GB DDR5 (+800.000đ) [BH theo máy: Bảo hành FPT]");
        payload.put("warrantyPeriod", "Bảo hành FPT");
        payload.put("warrantyExpiry", fptExpiry.toString());
        payload.put("isShipping", true);
        payload.put("isDelivered", false);
        payload.put("shippingCarrier", "Viettel Post");
        payload.put("trackingCode", "VTP-" + ts);
        payload.put("shippingAddress", "123 Nguyễn Huệ, Quận 1, TP.HCM");
        payload.put("depositAmount", "2000000");
        payload.put("accessories", List.of(Map.of(
                "sku", ramSku,
                "name", "Nâng cấp RAM: RAM 16GB DDR5",
                "quantity", 1,
                "isGift", false,
                "isUpgrade", true,
                "price", 800000
        )));

        ClosedCycle cc = saleController.submitSale(UUID.randomUUID().toString(), payload).getBody().getData();
        entityManager.flush();
        entityManager.clear();

        ClosedCycle savedCc = closedCycleRepo.findByCycleId(cc.getCycleId()).orElseThrow();
        SalesOrder savedSo = salesOrderRepo.findByMatchedCycleId(cc.getCycleId()).orElseThrow();

        // 1. Bảo hành FPT / hãng KHÔNG được bị xóa khi chờ giao hàng
        assertEquals(fptExpiry, savedCc.getWarrantyExpiry(), "ClosedCycle phải giữ nguyên ngày hết hạn Bảo hành FPT khi chờ giao");
        assertEquals(fptExpiry, savedSo.getWarrantyExpiry(), "SalesOrder phải giữ nguyên ngày hết hạn Bảo hành FPT khi chờ giao");

        // 2. Tài chính: ClosedCycle giữ giá gốc thân máy (15tr), SalesOrder có Giá gộp = 15.8tr (15tr + 800k) để 15.8tr - 0.3tr = 15.5tr
        assertEquals(0, new BigDecimal("15000000").compareTo(savedCc.getGrossRevenue()));
        assertEquals(0, new BigDecimal("15800000").compareTo(savedSo.getGrossRevenue()),
                "SalesOrder.grossRevenue phải bằng Giá thân máy + Phí nâng cấp để Giá gộp - Giảm giá = Thực thu");
        assertEquals(0, new BigDecimal("300000").compareTo(savedSo.getDiscount()));
        assertEquals(0, new BigDecimal("15500000").compareTo(savedSo.getNetRevenue()));

        // 3. Đặt cọc 2tr -> Tự động tính COD = 13.5tr, paymentStatus = Đặt cọc
        assertEquals(0, new BigDecimal("2000000").compareTo(savedCc.getDepositAmount()));
        assertEquals(0, new BigDecimal("13500000").compareTo(savedCc.getCodAmount()));
        assertEquals("Đặt cọc", savedSo.getPaymentStatus());
        assertEquals("Chờ giao hàng", savedSo.getOrderStatus());

        // 4. Cấu hình tóm tắt phải tự động có đủ CPU và RAM đã nâng cấp nếu frontend chưa truyền productSummary
        assertTrue(savedSo.getConfigSummary().contains("32GB"), "configSummary phải phản ánh RAM thực xuất 32GB: " + savedSo.getConfigSummary());

        // 5. CRM khi đơn đang Chờ giao hàng: Hồ sơ khách tồn tại nhưng totalOrders = 0, totalSpent = 0, KHÔNG bị nhắc CARE_DUE
        CrmCustomer pendingCust = crmCustomerRepo.findByPhoneNormalized(phone).orElseThrow();
        assertEquals(0, pendingCust.getTotalOrders(), "Đơn đang Chờ giao hàng chưa được cộng vào totalOrders CRM");
        assertEquals(0, BigDecimal.ZERO.compareTo(pendingCust.getTotalSpent()), "Đơn đang Chờ giao hàng chưa được cộng vào totalSpent CRM");

        // 6. Chặn ngày nhận hàng nhỏ hơn ngày bán
        assertThrows(IllegalArgumentException.class, () ->
                saleController.confirmDelivery(cc.getCycleId(), Map.of("deliveryDate", saleLocalDate.minusDays(1).toString())),
                "Phải chặn ngày khách nhận hàng trước ngày bán"
        );

        // 7. Xác nhận giao hàng hợp lệ -> Cộng ngay vào totalOrders & totalSpent CRM
        LocalDate validDeliveryDate = saleLocalDate.plusDays(3);
        saleController.confirmDelivery(cc.getCycleId(), Map.of("deliveryDate", validDeliveryDate.toString()));
        entityManager.flush();
        entityManager.clear();

        CrmCustomer deliveredCust = crmCustomerRepo.findByPhoneNormalized(phone).orElseThrow();
        assertEquals(1, deliveredCust.getTotalOrders(), "Sau khi xác nhận giao hàng, totalOrders phải tăng lên 1");
        assertEquals(0, new BigDecimal("15500000").compareTo(deliveredCust.getTotalSpent()),
                "Sau khi xác nhận giao hàng, totalSpent phải ghi nhận đủ 15.5tr");
    }

    @Test
    @DisplayName("Kiểm soát chặt thông số Ship, tắt Ship xóa sạch rác vận đơn/COD và xóa ghi chú không bị hồi sinh")
    void testShippingValidationAndDisableShippingClearsFieldsAndNoteClearPersists() {
        long ts = System.currentTimeMillis();
        String serial = "SN-VAL-SHIP-" + ts;
        String phone = "0933" + String.format("%06d", Math.abs(ts % 1000000));
        importReadyMachine(serial, new BigDecimal("12000000"), "BH phần cứng 6 tháng", null);

        // 1. Đơn ship thiếu địa chỉ giao hàng -> chặn
        Map<String, Object> missingAddrPayload = new HashMap<>();
        missingAddrPayload.put("serial", serial);
        missingAddrPayload.put("customerName", "Khách Thiếu ĐC");
        missingAddrPayload.put("customerPhone", phone);
        missingAddrPayload.put("finalPrice", "12000000");
        missingAddrPayload.put("isShipping", true);
        missingAddrPayload.put("shippingAddress", "   ");
        assertThrows(IllegalArgumentException.class, () ->
                saleController.submitSale(UUID.randomUUID().toString(), missingAddrPayload),
                "Đơn ship bắt buộc phải có địa chỉ nhận hàng"
        );

        // 2. Đặt cọc vượt quá tổng thanh toán -> chặn
        Map<String, Object> overDepositPayload = new HashMap<>(missingAddrPayload);
        overDepositPayload.put("shippingAddress", "88 Lý Thường Kiệt, Hà Nội");
        overDepositPayload.put("depositAmount", "15000000");
        assertThrows(IllegalArgumentException.class, () ->
                saleController.submitSale(UUID.randomUUID().toString(), overDepositPayload),
                "Tiền đặt cọc không được vượt quá tổng thanh toán"
        );

        // 3. Tạo đơn ship hợp lệ
        Map<String, Object> validPayload = new HashMap<>(missingAddrPayload);
        validPayload.put("shippingAddress", "88 Lý Thường Kiệt, Hà Nội");
        validPayload.put("shippingCarrier", "GHTK");
        validPayload.put("trackingCode", "GHTK-888");
        validPayload.put("depositAmount", "1000000");
        validPayload.put("saleNote", "Ghi chú ban đầu cần xóa");
        validPayload.put("warrantyPeriod", "BH phần cứng 6 tháng");
        ClosedCycle cc = saleController.submitSale(UUID.randomUUID().toString(), validPayload).getBody().getData();

        // 4. Sửa đơn: Tắt isShipping -> false và xóa trắng saleNote -> ""
        Map<String, Object> updatePayload = new HashMap<>();
        updatePayload.put("isShipping", false);
        updatePayload.put("saleNote", "");
        saleController.updateMachineOrder(cc.getCycleId(), updatePayload);
        entityManager.flush();
        entityManager.clear();

        ClosedCycle updatedCc = closedCycleRepo.findByCycleId(cc.getCycleId()).orElseThrow();
        SalesOrder updatedSo = salesOrderRepo.findByMatchedCycleId(cc.getCycleId()).orElseThrow();

        assertFalse(updatedCc.getIsShipping());
        assertTrue(updatedCc.getIsDelivered(), "Đơn mua tại cửa hàng (isShipping=false) bắt buộc isDelivered=true");
        assertNull(updatedCc.getShippingCarrier());
        assertNull(updatedCc.getTrackingCode());
        assertNull(updatedCc.getShippingAddress());
        assertEquals(0, BigDecimal.ZERO.compareTo(updatedCc.getDepositAmount()));
        assertEquals(0, BigDecimal.ZERO.compareTo(updatedCc.getCodAmount()));
        assertTrue(updatedCc.getSaleNote() == null || updatedCc.getSaleNote().isBlank(),
                "Xóa ghi chú trên ClosedCycle không được bị copy ngược từ SalesOrder");

        CrmDtos.OrderItem crmOrder = crmQueryService.getOrder(updatedSo.getId());
        assertFalse(crmOrder.isShipping());
        assertEquals(0, BigDecimal.ZERO.compareTo(crmOrder.codAmount()));
        assertEquals(0, BigDecimal.ZERO.compareTo(crmOrder.depositAmount()));
        assertNotNull(crmOrder.warrantyExpiry(), "Chuyển về bán tại quầy phải kích hoạt ngay hạn bảo hành");
    }

    @Test
    @DisplayName("Hoàn đơn ship: Phân biệt Bom hàng 0đ cọc vs Giữ cọc bù phí ship, chặn xác nhận giao sau khi hoàn, và đánh dấu voided trên getOrder")
    void testReturnShippingPaymentStatusesAndBlockConfirmAfterReturn() {
        long ts = System.currentTimeMillis();

        // Ca A: Ship COD 100% (cọc = 0đ, chưa giao) -> Khách từ chối nhận hàng
        String serialA = "SN-RET-COD0-" + ts;
        LocalDate tgddExpiry = LocalDate.of(2028, 9, 15);
        importReadyMachine(serialA, new BigDecimal("11000000"), "Bảo hành TGDD", tgddExpiry);

        Map<String, Object> payloadA = new HashMap<>();
        payloadA.put("serial", serialA);
        payloadA.put("customerName", "Khách Bom COD");
        payloadA.put("customerPhone", "0971" + String.format("%06d", Math.abs(ts % 1000000)));
        payloadA.put("finalPrice", "11000000");
        payloadA.put("warrantyPeriod", "Bảo hành TGDD");
        payloadA.put("warrantyExpiry", tgddExpiry.toString());
        payloadA.put("isShipping", true);
        payloadA.put("isDelivered", false);
        payloadA.put("shippingAddress", "99 Trần Phú, Nha Trang");
        payloadA.put("depositAmount", "0");

        ClosedCycle ccA = saleController.submitSale(UUID.randomUUID().toString(), payloadA).getBody().getData();
        saleController.returnShippingOrder(ccA.getCycleId(), Map.of("reason", "Khách không nghe máy, bưu tá hoàn"));
        entityManager.flush();
        entityManager.clear();

        ClosedCycle retCcA = closedCycleRepo.findByCycleId(ccA.getCycleId()).orElseThrow();
        SalesOrder retSoA = salesOrderRepo.findByMatchedCycleId(ccA.getCycleId()).orElseThrow();
        ActiveInventory reopenedA = activeInventoryRepo.findBySerialKey(serialA).orElseThrow();

        assertEquals("Giao thất bại / Không thu tiền", retCcA.getPaymentStatus());
        assertEquals("Giao thất bại / Không thu tiền", retSoA.getPaymentStatus());
        assertEquals("Bảo hành TGDD", reopenedA.getWarrantyPeriod());
        assertEquals(tgddExpiry, reopenedA.getWarrantyExpiry(), "Hoàn máy Bảo hành TGDD phải giữ nguyên hạn BH gốc");

        // getOrder trên CRM phải báo isWarrantyVoided = true
        CrmDtos.OrderItem crmItemA = crmQueryService.getOrder(retSoA.getId());
        assertTrue(crmItemA.isWarrantyVoided(), "CrmQueryService.getOrder phải trả về isWarrantyVoided=true cho máy đã hoàn kho");

        // Chặn tuyệt đối confirmDelivery trên đơn đã hoàn trả
        assertThrows(IllegalStateException.class, () ->
                saleController.confirmDelivery(ccA.getCycleId(), Map.of("deliveryDate", LocalDate.now().toString())),
                "Không được phép xác nhận giao hàng cho đơn đã hoàn kho"
        );

        // Ca B: Ship có cọc 500k -> Hoàn hàng và chọn giữ lại cọc bù phí ship
        String serialB = "SN-RET-FORFEIT-" + ts;
        importReadyMachine(serialB, new BigDecimal("13000000"), "BH phần cứng 6 tháng", null);
        Map<String, Object> payloadB = new HashMap<>();
        payloadB.put("serial", serialB);
        payloadB.put("customerName", "Khách Mất Cọc");
        payloadB.put("customerPhone", "0972" + String.format("%06d", Math.abs(ts % 1000000)));
        payloadB.put("finalPrice", "13000000");
        payloadB.put("isShipping", true);
        payloadB.put("isDelivered", false);
        payloadB.put("shippingAddress", "12 Lê Lợi, Huế");
        payloadB.put("depositAmount", "500000");

        ClosedCycle ccB = saleController.submitSale(UUID.randomUUID().toString(), payloadB).getBody().getData();
        saleController.returnShippingOrder(ccB.getCycleId(), Map.of(
                "reason", "Khách hủy đơn khi hàng đã tới bưu cục",
                "forfeitDeposit", true,
                "retainedDepositAmount", "300000"
        ));
        entityManager.flush();
        entityManager.clear();

        SalesOrder retSoB = salesOrderRepo.findByMatchedCycleId(ccB.getCycleId()).orElseThrow();
        assertEquals("Giữ cọc bù phí ship", retSoB.getPaymentStatus());
        assertTrue(retSoB.getNote().contains("300"), "Ghi chú đơn hoàn phải ghi rõ số tiền giữ cọc bù phí ship: " + retSoB.getNote());
    }

    @Test
    @DisplayName("Đổi SĐT khách trên đơn máy phải tính lại ngay totalOrders và totalSpent cho CẢ khách cũ lẫn khách mới")
    void testChangingCustomerPhoneRecalculatesOldAndNewCrmCustomers() {
        long ts = System.currentTimeMillis();
        String phoneA = "0981" + String.format("%06d", Math.abs(ts % 1000000));
        String phoneB = "0982" + String.format("%06d", Math.abs((ts + 1) % 1000000));

        String serial1 = "SN-MOVE-1-" + ts;
        String serial2 = "SN-MOVE-2-" + ts;
        importReadyMachine(serial1, new BigDecimal("14000000"), "BH phần cứng 6 tháng", null);
        importReadyMachine(serial2, new BigDecimal("16000000"), "BH phần cứng 6 tháng", null);

        saleController.submitSale(UUID.randomUUID().toString(), new HashMap<>(Map.of(
                "serial", serial1,
                "customerName", "Khách Hàng A",
                "customerPhone", phoneA,
                "finalPrice", "14000000"
        )));
        ClosedCycle cc2 = saleController.submitSale(UUID.randomUUID().toString(), new HashMap<>(Map.of(
                "serial", serial2,
                "customerName", "Khách Hàng A",
                "customerPhone", phoneA,
                "finalPrice", "16000000"
        ))).getBody().getData();

        entityManager.flush();
        entityManager.clear();

        CrmCustomer custABefore = crmCustomerRepo.findByPhoneNormalized(phoneA).orElseThrow();
        assertEquals(2, custABefore.getTotalOrders());
        assertEquals(0, new BigDecimal("30000000").compareTo(custABefore.getTotalSpent()));

        // Chuyển đơn số 2 từ Khách A sang Khách B
        saleController.updateMachineOrder(cc2.getCycleId(), Map.of(
                "customerName", "Khách Hàng B",
                "customerPhone", phoneB
        ));
        entityManager.flush();
        entityManager.clear();

        CrmCustomer custAAfter = crmCustomerRepo.findByPhoneNormalized(phoneA).orElseThrow();
        CrmCustomer custBAfter = crmCustomerRepo.findByPhoneNormalized(phoneB).orElseThrow();

        assertEquals(1, custAAfter.getTotalOrders(), "Khách cũ A phải giảm totalOrders từ 2 xuống 1");
        assertEquals(0, new BigDecimal("14000000").compareTo(custAAfter.getTotalSpent()),
                "Khách cũ A phải giảm totalSpent từ 30tr xuống 14tr");
        assertEquals(1, custBAfter.getTotalOrders(), "Khách mới B phải có totalOrders = 1");
        assertEquals(0, new BigDecimal("16000000").compareTo(custBAfter.getTotalSpent()),
                "Khách mới B phải có totalSpent = 16tr");
    }

    @Test
    @DisplayName("Đơn Linh Kiện Ship: Gộp chung Quản Lý Đơn Ship, hiển thị đủ detailItems trên CRM, lan tỏa sửa hồ sơ CRM và chuẩn mốc CSKH")
    void testPartOrderShippingUnifiedInShippingListAndFullCrmIntegration() {
        long ts = System.currentTimeMillis();
        String phone = "0966" + String.format("%06d", Math.abs(ts % 1000000));
        String partSku = "LK-SSD-SHIP-" + ts;

        partRepo.save(Part.builder()
                .sku(partSku)
                .name("SSD Samsung 980 512GB")
                .category("SSD")
                .quantity(10)
                .retailPrice(new BigDecimal("1200000"))
                .upgradePrice(new BigDecimal("1100000"))
                .warrantyMonths(36)
                .warrantyPeriod("36 Tháng")
                .build());

        LocalDate saleDate10DaysAgo = LocalDate.now().minusDays(10);
        Map<String, Object> partPayload = new HashMap<>();
        partPayload.put("customerName", "Lê Linh Kiện Ship");
        partPayload.put("customerPhone", phone);
        partPayload.put("salesperson", "nv_lk");
        partPayload.put("targetDevice", "ThinkPad X1 Carbon Gen 9");
        partPayload.put("saleDate", saleDate10DaysAgo.toString());
        partPayload.put("discount", "100000");
        partPayload.put("isShipping", true);
        partPayload.put("isDelivered", false);
        partPayload.put("shippingCarrier", "GHN");
        partPayload.put("trackingCode", "GHN-LK-" + ts);
        partPayload.put("shippingAddress", "456 Lê Duẩn, Đà Nẵng");
        partPayload.put("depositAmount", "200000");
        partPayload.put("parts", List.of(Map.of(
                "sku", partSku,
                "quantity", 1,
                "unitPrice", "1200000",
                "warrantyValue", 36,
                "warrantyUnit", "THANG",
                "serialNumber", "SN-SSD-980-" + ts
        )));

        PartOrder createdPo = partService.createPartOrder(partPayload, "nv_lk");
        entityManager.flush();
        entityManager.clear();

        // 1. Trang Quản Lý Đơn Ship tập trung phải trả về cả đơn Linh kiện ship
        Map<String, Object> shipData = saleController.getShippingOrders("pending", "GHN-LK-" + ts, "ALL").getBody().getData();
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> shipOrders = (List<Map<String, Object>>) shipData.get("orders");
        assertFalse(shipOrders.isEmpty(), "API Quản lý đơn ship tập trung phải chứa đơn Linh kiện đang chờ giao");
        Map<String, Object> foundShip = shipOrders.stream()
                .filter(m -> createdPo.getOrderCode().equals(m.get("orderCode")))
                .findFirst().orElseThrow();
        assertEquals("PART", foundShip.get("orderType"));
        assertEquals(0, new BigDecimal("900000").compareTo(new BigDecimal(foundShip.get("codAmount").toString())));

        // 2. CRM: Lọc theo category="PART" phải trả đúng đơn PART và enrich đầy đủ detailItems
        CrmCustomer cust = crmCustomerRepo.findByPhoneNormalized(phone).orElseThrow();
        assertEquals(0, cust.getTotalOrders(), "Đơn linh kiện đang ship chưa giao thì chưa cộng totalOrders");

        // Dù saleDate cách đây 10 ngày (> 7 ngày), đơn chưa giao hàng KHÔNG được nhảy vào phễu CARE_DUE
        CrmDtos.CustomerItem custItemPending = crmQueryService.getCustomer(cust.getId());
        assertNotEquals("CARE_DUE", custItemPending.careStatusTag(),
                "Đơn linh kiện chưa giao tới khách không được nhắc thăm hỏi sau mua (> 7 ngày)");

        CrmDtos.PageResult<CrmDtos.OrderItem> partOrdersInCrm = crmQueryService.getCustomerOrders(cust.getId(), "PART", 0, 20);
        assertEquals(1, partOrdersInCrm.totalElements(), "Bộ lọc category=PART trong CRM phải trả về đúng 1 đơn linh kiện");
        CrmDtos.OrderItem crmPartItem = partOrdersInCrm.items().get(0);
        assertEquals("PART", crmPartItem.orderCategory());
        assertEquals(1, crmPartItem.detailItems().size(), "Hóa đơn linh kiện trong CRM phải được enrich đầy đủ detailItems");
        assertEquals("SSD Samsung 980 512GB", crmPartItem.detailItems().get(0).name());

        // 3. Sửa thông tin khách trong CRM -> phải lan tỏa xuống cả PartOrder
        crmQueryService.updateCustomer(cust.getId(), new CrmDtos.UpdateCustomerRequest(
                "Lê Linh Kiện Đã Đổi Tên",
                "789 Nguyễn Văn Linh, Đà Nẵng",
                null,
                null,
                null
        ));
        entityManager.flush();
        entityManager.clear();

        PartOrder propagatedPo = partOrderRepo.findByOrderCode(createdPo.getOrderCode()).orElseThrow();
        assertEquals("Lê Linh Kiện Đã Đổi Tên", propagatedPo.getCustomerName());
        assertEquals("789 Nguyễn Văn Linh, Đà Nẵng", propagatedPo.getShippingAddress());

        // 4. Chặn ngày giao linh kiện < ngày bán, và xác nhận giao hôm nay -> cộng doanh thu CRM & chưa bị nhắc CARE_DUE ngay hôm nay
        assertThrows(IllegalArgumentException.class, () ->
                partService.confirmPartOrderDelivery(createdPo.getId(), saleDate10DaysAgo.minusDays(1), "admin")
        );

        partService.confirmPartOrderDelivery(createdPo.getId(), LocalDate.now(), "admin");
        entityManager.flush();
        entityManager.clear();

        CrmCustomer custAfterDeliv = crmCustomerRepo.findByPhoneNormalized(phone).orElseThrow();
        assertEquals(1, custAfterDeliv.getTotalOrders());
        assertEquals(0, new BigDecimal("1100000").compareTo(custAfterDeliv.getTotalSpent()));

        // Vì khách vừa mới nhận hàng HÔM NAY (deliveryDate = today), mốc 7 ngày phải tính từ deliveryDate nên CHƯA đến hạn CARE_DUE!
        CrmDtos.CustomerItem custItemJustDelivered = crmQueryService.getCustomer(cust.getId());
        assertNotEquals("CARE_DUE", custItemJustDelivered.careStatusTag(),
                "Khách vừa nhận hàng ship hôm nay thì mốc thăm hỏi 7 ngày phải tính từ deliveryDate chứ không phải saleDate 10 ngày trước");
    }
}
