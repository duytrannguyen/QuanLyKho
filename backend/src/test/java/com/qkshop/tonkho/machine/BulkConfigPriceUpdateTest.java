package com.qkshop.tonkho.machine;

import com.qkshop.tonkho.catalog.CatalogService;
import com.qkshop.tonkho.core.enums.SegmentCode;
import com.qkshop.tonkho.inventory.ActiveInventory;
import com.qkshop.tonkho.inventory.ActiveInventoryRepository;
import com.qkshop.tonkho.inventory.ClosedCycle;
import com.qkshop.tonkho.inventory.ClosedCycleRepository;
import com.qkshop.tonkho.inventory.InventoryCycleService;
import com.qkshop.tonkho.machine.dto.BulkConfigPriceUpdateRequest;
import com.qkshop.tonkho.machine.dto.BulkConfigPriceUpdateResponse;
import com.qkshop.tonkho.machine.dto.MachineImportRequest;
import com.qkshop.tonkho.sale.SalesConfig;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.TestPropertySource;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.util.List;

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
class BulkConfigPriceUpdateTest {

    @Autowired
    private MachineService machineService;

    @Autowired
    private ActiveInventoryRepository activeInventoryRepository;

    @Autowired
    private ClosedCycleRepository closedCycleRepository;

    @Autowired
    private SerialRegistryRepository serialRegistryRepository;

    @Autowired
    private InventoryCycleService inventoryCycleService;

    private MachineImportRequest buildSampleImport(String serial, String priceStr) {
        return MachineImportRequest.builder()
                .serial(serial)
                .brand("Dell")
                .productLine("LatitudeTestBulk")
                .modelFull("Dell LatitudeTestBulk 7440")
                .segment("OFFICE")
                .cpu("Core i5-1345U")
                .gpu("Intel Iris Xe Graphics")
                .ram("16GB")
                .ssd("256GB")
                .touchscreen("Không cảm ứng")
                .screenSize("14 inch FHD+")
                .importType("MUA/NHẬP HÀNG")
                .initialStatus("SẴN SÀNG BÁN")
                .price(new BigDecimal(priceStr))
                .build();
    }

    @Test
    void testBulkUpdateConfigAndPricePreservesClosedCycleAndUnselectedSerials() {
        long ts = System.currentTimeMillis();
        String s1 = "SN-BULK-1-" + ts;
        String s2 = "SN-BULK-2-" + ts;
        String sSold = "SN-BULK-SOLD-" + ts;

        ActiveInventory ai1 = machineService.importSingleMachine(buildSampleImport(s1, "17500000"), "admin_test");
        ActiveInventory ai2 = machineService.importSingleMachine(buildSampleImport(s2, "17000000"), "admin_test");
        ActiveInventory aiSold = machineService.importSingleMachine(buildSampleImport(sSold, "17500000"), "admin_test");

        String oldConfigId = ai1.getConfig().getConfigId();
        assertEquals(oldConfigId, ai2.getConfig().getConfigId());
        assertEquals(oldConfigId, aiSold.getConfig().getConfigId());

        // Xuất bán sSold để kiểm chứng máy đã xuất không bị thay đổi cấu hình/giá
        ClosedCycle closed = inventoryCycleService.submitSale(
                "REQ-BULK-SALE-" + ts, sSold, new BigDecimal("17500000"), "admin_test", null);
        assertEquals(oldConfigId, closed.getConfig().getConfigId());

        // 1. Chỉ cập nhật cấu hình (RAM 16GB -> 32GB, SSD 256GB -> 512GB) cho cả s1 và s2, giữ nguyên giá từng máy
        assertTrue(ai1.getConfig().getDisplayName().contains("Không cảm ứng"),
                "Tên cấu hình mới tạo cho máy không cảm ứng phải hiển thị rõ 'Không cảm ứng'");

        BulkConfigPriceUpdateRequest configOnlyReq = BulkConfigPriceUpdateRequest.builder()
                .serials(List.of(s1, s2))
                .updateConfig(true)
                .updatePrice(false)
                .brand("Dell")
                .productLine("LatitudeTestBulk")
                .modelFull("Dell LatitudeTestBulk 7440")
                .segment("OFFICE")
                .updateSegment(false)
                .cpu("Core i5-1345U")
                .gpu("Intel Iris Xe Graphics")
                .ram("32GB")
                .ssd("512GB")
                .touchscreen("Không cảm ứng")
                .screenSize("14 inch FHD+")
                .build();

        BulkConfigPriceUpdateResponse res1 = machineService.updateBulkConfigAndPrice(configOnlyReq, "admin_test");
        assertEquals(2, res1.getUpdatedCount());
        assertTrue(res1.isConfigUpdated());
        assertFalse(res1.isPriceUpdated());
        assertNotNull(res1.getTargetConfigId());
        assertNotEquals(oldConfigId, res1.getTargetConfigId());

        ActiveInventory updated1 = activeInventoryRepository.findBySerialKey(s1).orElseThrow();
        ActiveInventory updated2 = activeInventoryRepository.findBySerialKey(s2).orElseThrow();
        assertEquals("32GB", updated1.getConfig().getRamCode());
        assertEquals("512GB", updated1.getConfig().getSsdCode());
        assertEquals(new BigDecimal("17500000"), updated1.getSalePrice(), "Giá máy s1 phải được giữ nguyên");
        assertEquals(new BigDecimal("17000000"), updated2.getSalePrice(), "Giá máy s2 phải được giữ nguyên");

        SerialRegistry sr1 = serialRegistryRepository.findBySerialKey(s1).orElseThrow();
        assertEquals(updated1.getConfig().getConfigId(), sr1.getCurrentConfig().getConfigId());

        // Máy đã bán vẫn giữ đúng cấu hình & giá cũ
        ClosedCycle closedAfter = closedCycleRepository.findById(closed.getId()).orElseThrow();
        assertEquals(oldConfigId, closedAfter.getConfig().getConfigId());
        assertEquals("16GB", closedAfter.getConfig().getRamCode());
        assertEquals(new BigDecimal("17500000"), closedAfter.getSalePriceSnapshot());

        // 2. Cập nhật cả cấu hình (sang Workstation + Cảm ứng) và giá mới cho riêng s1
        BulkConfigPriceUpdateRequest subsetReq = BulkConfigPriceUpdateRequest.builder()
                .serials(List.of(s1))
                .updateConfig(true)
                .updatePrice(true)
                .price(new BigDecimal("19500000"))
                .brand("Dell")
                .productLine("LatitudeTestBulk")
                .modelFull("Dell LatitudeTestBulk 7440")
                .segment("WORKSTATION")
                .updateSegment(true)
                .cpu("Core i5-1345U")
                .gpu("Intel Iris Xe Graphics")
                .ram("32GB")
                .ssd("1TB")
                .touchscreen("Cảm ứng")
                .screenSize("14 inch FHD+")
                .build();

        BulkConfigPriceUpdateResponse res2 = machineService.updateBulkConfigAndPrice(subsetReq, "admin_test");
        assertEquals(1, res2.getUpdatedCount());
        assertTrue(res2.isConfigUpdated());
        assertTrue(res2.isPriceUpdated());

        ActiveInventory afterSubset1 = activeInventoryRepository.findBySerialKey(s1).orElseThrow();
        ActiveInventory afterSubset2 = activeInventoryRepository.findBySerialKey(s2).orElseThrow();
        SalesConfig cfg1 = afterSubset1.getConfig();
        assertEquals("1TB", cfg1.getSsdCode());
        assertEquals("YES", cfg1.getVariant().getTouchFlag());
        assertTrue(cfg1.getDisplayName().contains("| Cảm ứng |"),
                "Tên cấu hình máy cảm ứng phải hiển thị rõ '| Cảm ứng |'");
        assertEquals(SegmentCode.WORKSTATION, cfg1.getVariant().getPlatform().getModelLine().getSegmentCode());
        assertEquals(new BigDecimal("19500000"), afterSubset1.getSalePrice());
        // s2 không được chọn -> giữ nguyên 512GB và giá 17tr
        assertEquals("512GB", afterSubset2.getConfig().getSsdCode());
        assertEquals(new BigDecimal("17000000"), afterSubset2.getSalePrice());
    }

    @Test
    void testBulkUpdateRejectsEmptyChange() {
        BulkConfigPriceUpdateRequest invalidReq = BulkConfigPriceUpdateRequest.builder()
                .serials(List.of("SN-DUMMY"))
                .updateConfig(false)
                .updatePrice(false)
                .build();

        IllegalArgumentException ex = assertThrows(IllegalArgumentException.class,
                () -> machineService.updateBulkConfigAndPrice(invalidReq, "admin_test"));
        assertTrue(ex.getMessage().contains("Chưa có thay đổi"));
    }

    @Test
    void testEnsureTouchInDisplayNameHandlesLegacyAndExistingStrings() {
        String legacyNoTouch = "Dell Latitude 7410 | Intel Core i5 | Intel UHD Graphics | 14\" FHD | 16GB | 512GB";
        String enrichedNoTouch = CatalogService.ensureTouchInDisplayName(
                legacyNoTouch, "NO", "14\" FHD", "16GB", "512GB");
        assertEquals(
                "Dell Latitude 7410 | Intel Core i5 | Intel UHD Graphics | Không cảm ứng | 14\" FHD | 16GB | 512GB",
                enrichedNoTouch
        );

        String enrichedTouch = CatalogService.ensureTouchInDisplayName(
                legacyNoTouch, "YES", "14\" FHD", "16GB", "512GB");
        assertEquals(
                "Dell Latitude 7410 | Intel Core i5 | Intel UHD Graphics | Cảm ứng | 14\" FHD | 16GB | 512GB",
                enrichedTouch
        );

        String alreadyHasTouch = "Dell Latitude 7440 | Core i5-1345U | KHÔNG CẢM ỨNG | 14'' FHD+ | 16GB | 256GB";
        assertEquals(
                alreadyHasTouch,
                CatalogService.ensureTouchInDisplayName(alreadyHasTouch, "NO", "14'' FHD+", "16GB", "256GB")
        );
    }
}
