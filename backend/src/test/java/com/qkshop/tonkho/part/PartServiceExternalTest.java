package com.qkshop.tonkho.part;

import com.qkshop.tonkho.core.service.InvoiceCodeService;
import com.qkshop.tonkho.salesreport.OrderDataSyncService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.math.BigDecimal;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class PartServiceExternalTest {

    @Mock
    private PartRepository partRepository;
    @Mock
    private PartHistoryRepository partHistoryRepository;
    @Mock
    private PartOrderRepository partOrderRepository;
    @Mock
    private InvoiceCodeService invoiceCodeService;
    @Mock
    private OrderDataSyncService orderDataSyncService;

    @InjectMocks
    private PartService partService;

    @Test
    void createPartOrder_mixedInStockAndExternal_onlyDeductsInStock() {
        Part inStock = Part.builder()
                .id(20L)
                .sku("LK-RAM-0001")
                .name("RAM DDR4 8GB 3200MHz")
                .category("RAM")
                .quantity(4)
                .retailPrice(new BigDecimal("450000"))
                .importPrice(new BigDecimal("300000"))
                .warrantyMonths(12)
                .build();

        when(invoiceCodeService.generatePartInvoiceCode(any())).thenReturn("LK00011212");
        when(partRepository.findBySkuForUpdate("LK-RAM-0001")).thenReturn(Optional.of(inStock));
        when(partOrderRepository.save(any(PartOrder.class))).thenAnswer(inv -> inv.getArgument(0));

        Map<String, Object> stockItem = new HashMap<>();
        stockItem.put("sku", "LK-RAM-0001");
        stockItem.put("quantity", 1);
        stockItem.put("unitPrice", 450000);
        stockItem.put("warrantyValue", 12);
        stockItem.put("warrantyUnit", "THANG");

        Map<String, Object> externalItem = new HashMap<>();
        externalItem.put("isCustom", true);
        externalItem.put("sku", "NGOAI-KHO");
        externalItem.put("name", "Quạt tản nhiệt ThinkPad T14 Gen 2");
        externalItem.put("category", "FAN");
        externalItem.put("quantity", 2);
        externalItem.put("unitPrice", 350000);
        externalItem.put("warrantyValue", 3);
        externalItem.put("warrantyUnit", "THANG");
        externalItem.put("serialNumber", "SN-EXT-01");

        Map<String, Object> payload = new HashMap<>();
        payload.put("customerName", "Lê Văn D");
        payload.put("customerPhone", "0912345678");
        payload.put("discount", 50000);
        payload.put("parts", List.of(stockItem, externalItem));

        PartOrder order = partService.createPartOrder(payload, "admin");

        // Chỉ trừ tồn kho linh kiện trong kho (4 - 1 = 3)
        assertEquals(3, inStock.getQuantity());
        verify(partRepository, times(1)).save(inStock);
        verify(partRepository, never()).findBySkuForUpdate("NGOAI-KHO");

        // Tổng: 450,000 + 2 * 350,000 = 1,150,000; Giảm 50,000 => 1,100,000
        assertEquals(new BigDecimal("1150000"), order.getTotalAmount());
        assertEquals(new BigDecimal("1100000"), order.getFinalAmount());
        assertEquals(2, order.getItems().size());

        PartOrderItem savedExt = order.getItems().get(1);
        assertNull(savedExt.getPartId());
        assertEquals(PartService.EXTERNAL_PART_SKU, savedExt.getSku());
        assertEquals("Quạt tản nhiệt ThinkPad T14 Gen 2", savedExt.getPartName());
        assertEquals("FAN", savedExt.getCategory());
        assertEquals("3 Tháng", savedExt.getWarrantyPeriod());
        assertEquals("SN-EXT-01", savedExt.getSerialNumber());
        assertNotNull(savedExt.getWarrantyExpiry());

        verify(orderDataSyncService, times(1)).syncPartOrderToSalesOrder(eq(order), isNull(), eq(true));
    }

    @Test
    void createPartOrder_externalWithoutName_throwsException() {
        when(invoiceCodeService.generatePartInvoiceCode(any())).thenReturn("LK00021212");

        Map<String, Object> externalItem = new HashMap<>();
        externalItem.put("isCustom", true);
        externalItem.put("name", "  ");
        externalItem.put("quantity", 1);
        externalItem.put("unitPrice", 200000);

        Map<String, Object> payload = new HashMap<>();
        payload.put("customerName", "Lê Văn E");
        payload.put("customerPhone", "0987654321");
        payload.put("parts", List.of(externalItem));

        IllegalArgumentException ex = assertThrows(IllegalArgumentException.class,
                () -> partService.createPartOrder(payload, "admin"));
        assertTrue(ex.getMessage().contains("tên linh kiện ngoài kho"));
    }

    @Test
    void returnPartOrder_doesNotRestockExternalItem() {
        Part inStock = Part.builder()
                .id(20L)
                .sku("LK-RAM-0001")
                .name("RAM DDR4 8GB 3200MHz")
                .quantity(3)
                .build();

        PartOrder order = PartOrder.builder()
                .id(88L)
                .orderCode("LK00011212")
                .customerName("Lê Văn D")
                .customerPhone("0912345678")
                .status("COMPLETED")
                .build();
        order.addItem(PartOrderItem.builder()
                .partId(20L)
                .sku("LK-RAM-0001")
                .partName("RAM DDR4 8GB 3200MHz")
                .quantity(1)
                .unitPrice(new BigDecimal("450000"))
                .build());
        order.addItem(PartOrderItem.builder()
                .partId(null)
                .sku(PartService.EXTERNAL_PART_SKU)
                .partName("Quạt tản nhiệt ngoài kho")
                .quantity(2)
                .unitPrice(new BigDecimal("350000"))
                .build());

        when(partOrderRepository.findById(88L)).thenReturn(Optional.of(order));
        when(partRepository.findBySkuForUpdate("LK-RAM-0001")).thenReturn(Optional.of(inStock));
        when(partOrderRepository.save(any(PartOrder.class))).thenAnswer(inv -> inv.getArgument(0));

        PartOrder returned = partService.returnPartOrder(88L, "Khách đổi ý", "admin");

        assertEquals("RETURNED", returned.getStatus());
        assertEquals(4, inStock.getQuantity());
        verify(partRepository, times(1)).save(inStock);
        verify(partRepository, never()).findBySkuForUpdate(PartService.EXTERNAL_PART_SKU);
    }
}
