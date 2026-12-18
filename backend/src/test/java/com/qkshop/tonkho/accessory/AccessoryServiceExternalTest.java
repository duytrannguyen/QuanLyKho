package com.qkshop.tonkho.accessory;

import com.qkshop.tonkho.core.service.InvoiceCodeService;
import com.qkshop.tonkho.salesreport.OrderDataSyncService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class AccessoryServiceExternalTest {

    @Mock
    private AccessoryRepository accessoryRepository;
    @Mock
    private AccessoryHistoryRepository accessoryHistoryRepository;
    @Mock
    private AccessoryOrderRepository accessoryOrderRepository;
    @Mock
    private AccessoryOrderItemRepository accessoryOrderItemRepository;
    @Mock
    private OrderDataSyncService orderDataSyncService;
    @Mock
    private InvoiceCodeService invoiceCodeService;

    @InjectMocks
    private AccessoryService accessoryService;

    @Test
    void createAccessoryOrder_mixedInStockAndExternal_onlyDeductsInStock() {
        Accessory inStock = new Accessory();
        inStock.setId(10L);
        inStock.setSku("PK-CHUOT-0001");
        inStock.setName("Chuột Logitech M185");
        inStock.setQuantity(5);
        inStock.setPrice(new BigDecimal("250000"));
        inStock.setDefaultWarrantyMonths(6);

        when(invoiceCodeService.generateAccessoryInvoiceCode(any())).thenReturn("PK00011212");
        when(accessoryRepository.findBySku("PK-CHUOT-0001")).thenReturn(Optional.of(inStock));
        when(accessoryOrderRepository.save(any(AccessoryOrder.class))).thenAnswer(inv -> inv.getArgument(0));

        Map<String, Object> stockItem = new HashMap<>();
        stockItem.put("sku", "PK-CHUOT-0001");
        stockItem.put("quantity", 2);
        stockItem.put("price", 250000);
        stockItem.put("warrantyValue", 6);
        stockItem.put("warrantyUnit", "THANG");

        Map<String, Object> externalItem = new HashMap<>();
        externalItem.put("isCustom", true);
        externalItem.put("sku", "NGOAI-KHO");
        externalItem.put("name", "Cáp chuyển Type-C sang HDMI 2m");
        externalItem.put("quantity", 1);
        externalItem.put("price", 180000);
        externalItem.put("warrantyValue", 3);
        externalItem.put("warrantyUnit", "THANG");

        Map<String, Object> payload = new HashMap<>();
        payload.put("customerName", "Nguyễn Văn A");
        payload.put("customerPhone", "0912345678");
        payload.put("discount", 30000);
        payload.put("accessories", List.of(stockItem, externalItem));

        AccessoryOrder order = accessoryService.createAccessoryOrder(payload);

        // Chỉ trừ tồn kho của món trong kho (5 - 2 = 3)
        assertEquals(3, inStock.getQuantity());
        verify(accessoryRepository, times(1)).save(inStock);
        verify(accessoryRepository, never()).findBySku("NGOAI-KHO");

        // Tổng tiền: 2 * 250,000 + 1 * 180,000 = 680,000; Giảm 30,000 => 650,000
        assertEquals(new BigDecimal("680000"), order.getTotalAmount());
        assertEquals(new BigDecimal("650000"), order.getFinalAmount());
        assertEquals(2, order.getItems().size());

        AccessoryOrderItem savedExternal = order.getItems().get(1);
        assertNull(savedExternal.getAccessoryId());
        assertEquals(AccessoryService.EXTERNAL_ACCESSORY_SKU, savedExternal.getSku());
        assertEquals("Cáp chuyển Type-C sang HDMI 2m", savedExternal.getAccessoryName());
        assertEquals("3 Tháng", savedExternal.getWarrantyPeriod());
        assertNotNull(savedExternal.getWarrantyExpiry());

        verify(orderDataSyncService, times(1)).syncAccessoryOrderToSalesOrder(eq(order), isNull(), eq(true));
    }

    @Test
    void createAccessoryOrder_externalWithoutName_throwsException() {
        when(invoiceCodeService.generateAccessoryInvoiceCode(any())).thenReturn("PK00021212");

        Map<String, Object> externalItem = new HashMap<>();
        externalItem.put("isCustom", true);
        externalItem.put("name", "   ");
        externalItem.put("quantity", 1);
        externalItem.put("price", 50000);

        Map<String, Object> payload = new HashMap<>();
        payload.put("customerName", "Nguyễn Văn B");
        payload.put("customerPhone", "0987654321");
        payload.put("accessories", List.of(externalItem));

        IllegalArgumentException ex = assertThrows(IllegalArgumentException.class,
                () -> accessoryService.createAccessoryOrder(payload));
        assertTrue(ex.getMessage().contains("tên phụ kiện ngoài kho"));
    }

    @Test
    void returnAccessoryOrder_doesNotRestockExternalItem() {
        Accessory inStock = new Accessory();
        inStock.setId(10L);
        inStock.setSku("PK-CHUOT-0001");
        inStock.setName("Chuột Logitech M185");
        inStock.setQuantity(3);

        AccessoryOrder order = AccessoryOrder.builder()
                .id(99L)
                .orderCode("PK00011212")
                .customerName("Nguyễn Văn A")
                .customerPhone("0912345678")
                .status("COMPLETED")
                .build();
        order.addItem(AccessoryOrderItem.builder()
                .accessoryId(10L)
                .sku("PK-CHUOT-0001")
                .accessoryName("Chuột Logitech M185")
                .quantity(2)
                .price(new BigDecimal("250000"))
                .build());
        order.addItem(AccessoryOrderItem.builder()
                .accessoryId(null)
                .sku(AccessoryService.EXTERNAL_ACCESSORY_SKU)
                .accessoryName("Cáp HDMI ngoài kho")
                .quantity(1)
                .price(new BigDecimal("180000"))
                .build());

        when(accessoryOrderRepository.findById(99L)).thenReturn(Optional.of(order));
        when(accessoryRepository.findBySku("PK-CHUOT-0001")).thenReturn(Optional.of(inStock));
        when(accessoryOrderRepository.save(any(AccessoryOrder.class))).thenAnswer(inv -> inv.getArgument(0));

        AccessoryOrder returned = accessoryService.returnAccessoryOrder(99L, "Khách đổi ý", "admin");

        assertEquals("RETURNED", returned.getStatus());
        assertEquals(5, inStock.getQuantity());
        verify(accessoryRepository, times(1)).save(inStock);
        verify(accessoryRepository, never()).findBySku(AccessoryService.EXTERNAL_ACCESSORY_SKU);
    }

    @Test
    void deductAccessories_externalPaidAccessoryWithMachine_savesOrderAndSyncsRevenue() {
        when(accessoryOrderRepository.save(any(AccessoryOrder.class))).thenAnswer(inv -> inv.getArgument(0));

        Map<String, Object> extItem = new HashMap<>();
        extItem.put("isCustom", true);
        extItem.put("sku", "NGOAI-KHO");
        extItem.put("name", "Túi chống sốc 14 inch ngoài kho");
        extItem.put("quantity", 1);
        extItem.put("isGift", false);
        extItem.put("price", 150000);

        accessoryService.deductAccessories(
                List.of(extItem),
                "Trần Thị C",
                "0911223344",
                "CYC-001",
                "NV1",
                LocalDateTime.of(2026, 12, 12, 10, 0),
                false,
                true,
                LocalDate.of(2026, 12, 12),
                "6 Tháng",
                LocalDate.of(2027, 6, 12)
        );

        verify(accessoryRepository, never()).findBySku(any());
        verify(accessoryRepository, never()).save(any());

        ArgumentCaptor<AccessoryOrder> orderCaptor = ArgumentCaptor.forClass(AccessoryOrder.class);
        verify(accessoryOrderRepository, times(1)).save(orderCaptor.capture());
        AccessoryOrder savedOrder = orderCaptor.getValue();

        assertEquals("PK-KEM-001", savedOrder.getOrderCode());
        assertEquals(new BigDecimal("150000"), savedOrder.getTotalAmount());
        assertEquals(1, savedOrder.getItems().size());
        assertNull(savedOrder.getItems().get(0).getAccessoryId());
        assertEquals(AccessoryService.EXTERNAL_ACCESSORY_SKU, savedOrder.getItems().get(0).getSku());
        verify(orderDataSyncService, times(1)).syncAccessoryOrderToSalesOrder(eq(savedOrder), isNull(), eq(true));
    }
}
