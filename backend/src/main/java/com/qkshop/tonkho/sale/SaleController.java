package com.qkshop.tonkho.sale;

import com.qkshop.tonkho.core.dto.ApiResponse;
import com.qkshop.tonkho.inventory.ActiveInventory;
import com.qkshop.tonkho.inventory.ClosedCycle;
import com.qkshop.tonkho.inventory.CycleState;
import com.qkshop.tonkho.inventory.InventoryCycleService;
import com.qkshop.tonkho.inventory.InventoryDurationHelper;
import com.qkshop.tonkho.inventory.ClosedCycleRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.Map;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/api/sale")
@RequiredArgsConstructor
public class SaleController {

    private final InventoryCycleService inventoryCycleService;
    private final SalesConfigRepository salesConfigRepo;
    private final ClosedCycleRepository closedCycleRepository;
    private final com.qkshop.tonkho.machine.SerialRegistryRepository serialRegistryRepository;
    private final com.qkshop.tonkho.log.EventLogRepository eventLogRepository;
    private final com.qkshop.tonkho.accessory.AccessoryOrderItemRepository accessoryOrderItemRepository;
    private final com.qkshop.tonkho.accessory.AccessoryOrderRepository accessoryOrderRepository;
    private final com.qkshop.tonkho.repair.RepairOrderItemRepository repairOrderItemRepository;
    private final com.qkshop.tonkho.repair.RepairOrderRepository repairOrderRepository;
    private final com.qkshop.tonkho.salesreport.SalesOrderRepository salesOrderRepository;
    private final com.qkshop.tonkho.inventory.ActiveInventoryRepository activeInventoryRepository;
    private final com.qkshop.tonkho.accessory.AccessoryRepository accessoryRepository;
    private final com.qkshop.tonkho.accessory.AccessoryHistoryRepository accessoryHistoryRepository;
    private final com.qkshop.tonkho.part.PartRepository partRepository;
    private final com.qkshop.tonkho.part.PartHistoryRepository partHistoryRepository;
    private final com.qkshop.tonkho.part.PartOrderRepository partOrderRepository;
    private final com.qkshop.tonkho.part.PartOrderItemRepository partOrderItemRepository;
    private final com.qkshop.tonkho.crm.CrmQueryService crmQueryService;
    private final com.qkshop.tonkho.repair.RepairOrderService repairOrderService;
    private final com.qkshop.tonkho.salesreport.OrderDataSyncService orderDataSyncService;
    private final com.qkshop.tonkho.inspection.InspectionService inspectionService;

    @PostMapping("/lookup")
    public ResponseEntity<ApiResponse<Map<String, Object>>> lookupSaleCandidate(@RequestBody Map<String, String> payload) {
        String query = payload.get("keyword");
        if (query == null || query.trim().isEmpty()) {
            query = payload.get("serial");
        }
        if (query == null || query.trim().isEmpty()) {
            throw new IllegalArgumentException("Vui lòng nhập tên máy hoặc số Serial.");
        }

        ActiveInventory ai = inventoryCycleService.lookupSaleCandidate(query);
        Map<String, Object> result = mapActiveInventoryToSaleDTO(ai);

        ApiResponse<Map<String, Object>> response = new ApiResponse<>();
        response.setSuccess(true);
        response.setData(result);
        return ResponseEntity.ok(response);
    }

    @GetMapping("/search-candidates")
    public ResponseEntity<ApiResponse<List<Map<String, Object>>>> searchCandidates(
            @RequestParam(required = false, defaultValue = "") String query) {
        if (query == null || query.trim().isEmpty()) {
            return ResponseEntity.ok(ApiResponse.ok(java.util.Collections.emptyList()));
        }
        List<ActiveInventory> list = inventoryCycleService.searchSaleCandidates(query.trim());
        List<Map<String, Object>> results = list.stream()
                .map(this::mapActiveInventoryToSaleDTO)
                .collect(Collectors.toList());
        return ResponseEntity.ok(ApiResponse.ok(results));
    }

    private Map<String, Object> mapActiveInventoryToSaleDTO(ActiveInventory ai) {
        Map<String, Object> result = new java.util.HashMap<>();
        result.put("id", ai.getId());
        result.put("cycleId", ai.getCycleId());
        result.put("serialKey", ai.getSerialKey());
        result.put("configId", ai.getConfig() != null ? ai.getConfig().getConfigId() : null);
        result.put("sourceModelText", ai.getSourceModelText());
        result.put("state", ai.getState().name());
        result.put("salePrice", ai.getSalePrice());
        LocalDateTime now = LocalDateTime.now();
        long storageDays = InventoryDurationHelper.calculateStorageDays(ai, now);
        long pausedDays = InventoryDurationHelper.calculateTotalPausedDays(ai, now);
        result.put("intakeAt", ai.getIntakeAt());
        result.put("storageDays", storageDays);
        result.put("pausedDays", pausedDays);
        result.put("sellableDays", InventoryDurationHelper.calculateSellableDays(storageDays, pausedDays));
        result.put("warrantyPeriod", ai.getWarrantyPeriod());
        result.put("warrantyExpiry", ai.getWarrantyExpiry());

        if (ai.getConfig() != null) {
            com.qkshop.tonkho.sale.SalesConfig cfg = ai.getConfig();
            result.put("ram", cfg.getRamCode());
            result.put("ssd", cfg.getSsdCode());
            result.put("configDisplayName", com.qkshop.tonkho.catalog.CatalogService.ensureTouchInDisplayName(cfg));

            if (cfg.getVariant() != null) {
                com.qkshop.tonkho.catalog.VariantV2 var = cfg.getVariant();
                result.put("cpuCode", var.getCpuCode());
                result.put("gpuCode", var.getGpuCode());
                result.put("screenSize", var.getScreenSize());
                result.put("touchFlag", var.getTouchFlag());
                result.put("variantName", var.getVariantName());

                if (var.getPlatform() != null) {
                    com.qkshop.tonkho.catalog.Platform pf = var.getPlatform();
                    result.put("platformCode", pf.getPlatformCode());
                    result.put("platformDisplayName", pf.getDisplayName());

                    if (pf.getModelLine() != null) {
                        com.qkshop.tonkho.catalog.ModelLine ml = pf.getModelLine();
                        result.put("modelLineName", ml.getModelLineName());
                        result.put("segmentCode", ml.getSegmentCode() != null ? ml.getSegmentCode().name() : null);

                        if (ml.getBrand() != null) {
                            result.put("brandName", ml.getBrand().getBrandName());
                        }
                    }
                }
            }
        }
        return result;
    }

    @PostMapping("/submit")
    @PreAuthorize("hasRole('ADMIN') or hasAuthority('SALE_MACHINE')")
    public ResponseEntity<ApiResponse<ClosedCycle>> submitSale(
            @RequestHeader(value = "X-Request-Id", required = false) String requestId,
            @RequestBody Map<String, Object> payload) {

        if (requestId == null) {
            requestId = UUID.randomUUID().toString();
        }

        String serialKey = (String) payload.get("serial");
        Object priceObj = payload.get("finalPrice");
        BigDecimal finalPrice = BigDecimal.ZERO;
        if (priceObj != null && !priceObj.toString().trim().isEmpty()) {
            finalPrice = new BigDecimal(priceObj.toString());
        }
        String salesperson = (String) payload.get("salesperson");
        if (salesperson == null) salesperson = "SYSTEM";

        Object rawPhoneObj = payload.get("customerPhone");
        if (rawPhoneObj != null && !rawPhoneObj.toString().trim().isEmpty()) {
            String normalizedPhone = com.qkshop.tonkho.crm.PhoneNormalizer.normalize(rawPhoneObj.toString());
            if (normalizedPhone == null) {
                throw new IllegalArgumentException("Số điện thoại không hợp lệ (Vui lòng nhập 10 chữ số, bắt đầu bằng 03, 05, 07, 08, 09)");
            }
            payload.put("customerPhone", normalizedPhone);
        }

        ClosedCycle closed = inventoryCycleService.submitSale(requestId, serialKey, finalPrice, salesperson, payload);

        ApiResponse<ClosedCycle> response = new ApiResponse<>();
        response.setSuccess(true);
        response.setData(closed);
        response.setRequestId(requestId);

        return ResponseEntity.ok(response);
    }

    public ResponseEntity<ApiResponse<Map<String, Object>>> getShippingOrders(
            String status,
            String keyword) {
        return getShippingOrders(status, keyword, "ALL");
    }

    @GetMapping("/shipping-orders")
    public ResponseEntity<ApiResponse<Map<String, Object>>> getShippingOrders(
            @RequestParam(required = false, defaultValue = "all") String status,
            @RequestParam(required = false) String keyword,
            @RequestParam(required = false, defaultValue = "ALL") String orderType) {

        Boolean isDelivered = null;
        if ("pending".equalsIgnoreCase(status)) {
            isDelivered = false;
        } else if ("delivered".equalsIgnoreCase(status)) {
            isDelivered = true;
        }

        String cleanKeyword = (keyword != null && !keyword.trim().isEmpty()) ? keyword.trim() : null;
        String normType = (orderType != null && !orderType.trim().isEmpty()) ? orderType.trim().toUpperCase() : "ALL";
        boolean includeMachines = "ALL".equals(normType) || "MACHINE".equals(normType);
        boolean includeParts = "ALL".equals(normType) || "PART".equals(normType);

        List<Map<String, Object>> mappedOrders = new java.util.ArrayList<>();

        if (includeMachines) {
            List<ClosedCycle> machineList = closedCycleRepository.findShippingOrders(isDelivered, cleanKeyword);
            List<Map<String, Object>> mappedMachines = mapClosedCyclesBatch(machineList);
            for (Map<String, Object> m : mappedMachines) {
                m.put("orderType", "MACHINE");
            }
            mappedOrders.addAll(mappedMachines);
        }

        if (includeParts) {
            List<com.qkshop.tonkho.part.PartOrder> partList = partOrderRepository.findShippingOrders(isDelivered, cleanKeyword);
            for (com.qkshop.tonkho.part.PartOrder po : partList) {
                mappedOrders.add(mapPartOrderToShippingDetail(po));
            }
        }

        mappedOrders.sort((a, b) -> {
            LocalDateTime da = a.get("saleDate") instanceof LocalDateTime dtA ? dtA : null;
            LocalDateTime db = b.get("saleDate") instanceof LocalDateTime dtB ? dtB : null;
            if (da == null && db == null) return 0;
            if (da == null) return 1;
            if (db == null) return -1;
            return db.compareTo(da);
        });

        long machineTotal = closedCycleRepository.countByIsShippingTrue();
        long machinePending = closedCycleRepository.countByIsShippingTrueAndIsDeliveredFalse();
        long machineDelivered = closedCycleRepository.countByIsShippingTrueAndIsDeliveredTrue();

        long partTotal = partOrderRepository.countActiveShippingOrders();
        long partPending = partOrderRepository.countPendingShippingOrders();
        long partDelivered = partOrderRepository.countDeliveredShippingOrders();

        long total;
        long pending;
        long delivered;
        if ("MACHINE".equals(normType)) {
            total = machineTotal;
            pending = machinePending;
            delivered = machineDelivered;
        } else if ("PART".equals(normType)) {
            total = partTotal;
            pending = partPending;
            delivered = partDelivered;
        } else {
            total = machineTotal + partTotal;
            pending = machinePending + partPending;
            delivered = machineDelivered + partDelivered;
        }

        Map<String, Object> data = new java.util.HashMap<>();
        data.put("total", total);
        data.put("pending", pending);
        data.put("delivered", delivered);
        data.put("machineTotal", machineTotal);
        data.put("machinePending", machinePending);
        data.put("machineDelivered", machineDelivered);
        data.put("partTotal", partTotal);
        data.put("partPending", partPending);
        data.put("partDelivered", partDelivered);
        data.put("orderType", normType);
        data.put("orders", mappedOrders);

        return ResponseEntity.ok(ApiResponse.okWithMessage("Lấy danh sách đơn ship thành công", data));
    }

    private Map<String, Object> mapPartOrderToShippingDetail(com.qkshop.tonkho.part.PartOrder po) {
        Map<String, Object> map = new java.util.HashMap<>();
        map.put("id", po.getId());
        map.put("partOrderId", po.getId());
        map.put("orderType", "PART");
        map.put("cycleId", po.getOrderCode());
        map.put("orderCode", po.getOrderCode());
        map.put("sourceReference", po.getOrderCode());
        map.put("customerName", po.getCustomerName());
        map.put("customerPhone", po.getCustomerPhone());
        map.put("salesperson", hasText(po.getSalesperson()) ? po.getSalesperson() : "Không rõ");
        map.put("saleDate", po.getSaleDate());
        map.put("closedAt", po.getSaleDate());
        map.put("targetDevice", po.getTargetDevice());
        map.put("salePrice", po.getFinalAmount() != null ? po.getFinalAmount() : BigDecimal.ZERO);
        map.put("grossRevenue", po.getTotalAmount() != null ? po.getTotalAmount() : BigDecimal.ZERO);
        map.put("discount", po.getDiscount() != null ? po.getDiscount() : BigDecimal.ZERO);

        BigDecimal deposit = po.getDepositAmount() != null ? po.getDepositAmount() : BigDecimal.ZERO;
        BigDecimal finalAmt = po.getFinalAmount() != null ? po.getFinalAmount() : BigDecimal.ZERO;
        BigDecimal cod = po.getCodAmount() != null ? po.getCodAmount() : finalAmt.subtract(deposit).max(BigDecimal.ZERO);
        map.put("depositAmount", deposit);
        map.put("codAmount", cod);

        boolean delivered = Boolean.TRUE.equals(po.getIsDelivered());
        String payStatus;
        if (delivered || (finalAmt.compareTo(BigDecimal.ZERO) > 0 && deposit.compareTo(finalAmt) >= 0)) {
            payStatus = "Đã thanh toán";
        } else if (deposit.compareTo(BigDecimal.ZERO) > 0) {
            payStatus = "Đặt cọc";
        } else {
            payStatus = "Chưa thanh toán";
        }
        map.put("paymentStatus", payStatus);

        map.put("isShipping", Boolean.TRUE.equals(po.getIsShipping()));
        map.put("isDelivered", delivered);
        map.put("deliveryDate", po.getDeliveryDate());
        map.put("shippingCarrier", po.getShippingCarrier());
        map.put("trackingCode", po.getTrackingCode());
        map.put("shippingAddress", po.getShippingAddress());
        map.put("saleNote", po.getSaleNote());

        List<Map<String, Object>> itemMaps = new java.util.ArrayList<>();
        List<String> itemLabels = new java.util.ArrayList<>();
        List<String> serialsOrSkus = new java.util.ArrayList<>();
        String resolvedWarrantyPeriod = null;
        java.time.LocalDate maxExpiry = null;

        if (po.getItems() != null) {
            for (com.qkshop.tonkho.part.PartOrderItem item : po.getItems()) {
                Map<String, Object> itMap = new java.util.HashMap<>();
                itMap.put("id", item.getId());
                itMap.put("partId", item.getPartId());
                itMap.put("sku", item.getSku());
                itMap.put("partName", item.getPartName());
                itMap.put("category", item.getCategory());
                itMap.put("quantity", item.getQuantity());
                itMap.put("unitPrice", item.getUnitPrice());
                itMap.put("warrantyMonths", item.getWarrantyMonths());
                itMap.put("warrantyPeriod", item.getWarrantyPeriod());
                itMap.put("warrantyExpiry", item.getWarrantyExpiry());
                itMap.put("serialNumber", item.getSerialNumber());
                itMap.put("note", item.getNote());
                itemMaps.add(itMap);

                int qty = item.getQuantity() != null ? item.getQuantity() : 1;
                itemLabels.add(item.getPartName() + " (x" + qty + ")");
                if (hasText(item.getSerialNumber())) {
                    serialsOrSkus.add(item.getSerialNumber().trim());
                } else if (hasText(item.getSku())) {
                    serialsOrSkus.add(item.getSku().trim());
                }
                if (resolvedWarrantyPeriod == null && hasText(item.getWarrantyPeriod())) {
                    resolvedWarrantyPeriod = item.getWarrantyPeriod();
                } else if (resolvedWarrantyPeriod != null && hasText(item.getWarrantyPeriod())
                        && !resolvedWarrantyPeriod.equalsIgnoreCase(item.getWarrantyPeriod())) {
                    resolvedWarrantyPeriod = "Theo từng linh kiện";
                }
                if (item.getWarrantyExpiry() != null && (maxExpiry == null || item.getWarrantyExpiry().isAfter(maxExpiry))) {
                    maxExpiry = item.getWarrantyExpiry();
                }
            }
        }

        String joinedItems = itemLabels.isEmpty() ? "Đơn bán linh kiện" : String.join(", ", itemLabels);
        String modelTitle = itemLabels.size() <= 1
                ? joinedItems
                : itemLabels.get(0) + " (+" + (itemLabels.size() - 1) + " LK)";
        String cfgInfo = hasText(po.getTargetDevice())
                ? "Lắp máy: " + po.getTargetDevice() + " • " + joinedItems
                : joinedItems;

        map.put("sourceModelText", modelTitle);
        map.put("productFullName", joinedItems);
        map.put("productSummary", cfgInfo);
        map.put("configInfo", cfgInfo);
        map.put("serialKey", serialsOrSkus.isEmpty() ? po.getOrderCode() : String.join(", ", serialsOrSkus));
        map.put("warrantyPeriod", resolvedWarrantyPeriod != null ? resolvedWarrantyPeriod : "Không BH");
        map.put("warrantyExpiry", delivered ? maxExpiry : null);
        map.put("items", itemMaps);

        return map;
    }

    @GetMapping("/warranty")
    public ResponseEntity<ApiResponse<Map<String, Object>>> checkWarranty(
            @RequestParam(required = false, defaultValue = "") String keyword) {
        if (keyword == null || keyword.trim().isEmpty()) {
            Map<String, Object> emptyData = new java.util.HashMap<>();
            emptyData.put("machines", java.util.Collections.emptyList());
            emptyData.put("accessories", java.util.Collections.emptyList());
            emptyData.put("repairs", java.util.Collections.emptyList());
            emptyData.put("keyword", "");
            return ResponseEntity.ok(ApiResponse.okWithMessage("Vui lòng nhập từ khóa tra cứu", emptyData));
        }

        String cleanKeyword = keyword.trim();

        // 1. Máy móc từ ClosedCycle
        List<ClosedCycle> list = closedCycleRepository.searchWarranty(cleanKeyword);
        List<Map<String, Object>> machines = mapClosedCyclesBatch(list);

        // 1a. Bổ sung đơn máy lịch sử chỉ có trong SalesOrder (chưa có ClosedCycle tương ứng)
        Set<String> seenCycles = machines.stream()
                .map(m -> m.get("cycleId"))
                .filter(java.util.Objects::nonNull)
                .map(Object::toString)
                .collect(Collectors.toSet());
        Set<String> seenOrderCodes = machines.stream()
                .map(m -> m.get("sourceReference"))
                .filter(java.util.Objects::nonNull)
                .map(Object::toString)
                .collect(Collectors.toSet());
        for (com.qkshop.tonkho.salesreport.SalesOrder legacySo : salesOrderRepository.searchMachineOrders(cleanKeyword)) {
            boolean alreadyByCycle = legacySo.getMatchedCycleId() != null && seenCycles.contains(legacySo.getMatchedCycleId());
            boolean alreadyByCode = legacySo.getTransactionId() != null && seenOrderCodes.contains(legacySo.getTransactionId());
            if (!alreadyByCycle && !alreadyByCode) {
                machines.add(mapLegacyMachineSalesOrder(legacySo));
                if (legacySo.getMatchedCycleId() != null) seenCycles.add(legacySo.getMatchedCycleId());
                if (legacySo.getTransactionId() != null) seenOrderCodes.add(legacySo.getTransactionId());
            }
        }

        // 1b. Máy móc đang tồn kho (ActiveInventory) nếu tra cứu theo serial
        String normSerial = com.qkshop.tonkho.machine.SerialRegistry.normalizeSerialKey(cleanKeyword);
        activeInventoryRepository.findBySerialKey(normSerial).ifPresent(ai -> {
            boolean alreadySameCycle = machines.stream().anyMatch(m -> ai.getCycleId().equals(m.get("cycleId")));
            if (!alreadySameCycle) {
                machines.add(0, mapActiveInventoryToWarrantyDetail(ai));
            }
        });

        // 2. Phụ kiện: Gom nhóm theo từng hóa đơn bán phụ kiện (AccessoryOrder)
        List<com.qkshop.tonkho.accessory.AccessoryOrder> directAccOrders = accessoryOrderRepository.searchOrders(cleanKeyword);
        List<com.qkshop.tonkho.accessory.AccessoryOrderItem> accItems = accessoryOrderItemRepository.searchWarrantyItems(cleanKeyword);

        Map<Long, com.qkshop.tonkho.accessory.AccessoryOrder> accOrderMap = new java.util.LinkedHashMap<>();
        if (directAccOrders != null) {
            for (com.qkshop.tonkho.accessory.AccessoryOrder o : directAccOrders) {
                if (o != null && o.getId() != null) {
                    accOrderMap.put(o.getId(), o);
                }
            }
        }
        if (accItems != null) {
            for (com.qkshop.tonkho.accessory.AccessoryOrderItem item : accItems) {
                if (item != null && item.getOrder() != null && item.getOrder().getId() != null) {
                    accOrderMap.putIfAbsent(item.getOrder().getId(), item.getOrder());
                }
            }
        }

        List<Map<String, Object>> accessories = new java.util.ArrayList<>();
        for (com.qkshop.tonkho.accessory.AccessoryOrder order : accOrderMap.values()) {
            Map<String, Object> m = new java.util.HashMap<>();
            m.put("id", order.getId());
            m.put("orderCode", order.getOrderCode());
            m.put("saleDate", order.getSaleDate());
            m.put("customerName", order.getCustomerName());
            m.put("customerPhone", order.getCustomerPhone());
            m.put("salesperson", order.getSalesperson());
            m.put("totalAmount", order.getTotalAmount());
            m.put("discount", order.getDiscount());
            m.put("finalAmount", order.getFinalAmount());
            m.put("saleNote", order.getSaleNote());

            List<Map<String, Object>> itemList = new java.util.ArrayList<>();
            if (order.getItems() != null) {
                for (com.qkshop.tonkho.accessory.AccessoryOrderItem item : order.getItems()) {
                    Map<String, Object> itMap = new java.util.HashMap<>();
                    itMap.put("id", item.getId());
                    itMap.put("accessoryId", item.getAccessoryId());
                    itMap.put("isExternal", item.getAccessoryId() == null
                            || com.qkshop.tonkho.accessory.AccessoryService.EXTERNAL_ACCESSORY_SKU.equalsIgnoreCase(item.getSku()));
                    itMap.put("sku", item.getSku());
                    itMap.put("accessoryName", item.getAccessoryName());
                    itMap.put("quantity", item.getQuantity());
                    itMap.put("price", item.getPrice());
                    itMap.put("warrantyMonths", item.getWarrantyMonths());
                    itMap.put("warrantyPeriod", item.getWarrantyPeriod());
                    itMap.put("warrantyExpiry", item.getWarrantyExpiry());
                    itMap.put("serialNumber", item.getSerialNumber());
                    itMap.put("note", item.getNote());
                    itemList.add(itMap);
                }
            }
            m.put("items", itemList);
            accessories.add(m);
        }

        // 3. Dịch vụ sửa chữa: Gom nhóm theo từng hóa đơn sửa chữa (RepairOrder)
        List<com.qkshop.tonkho.repair.RepairOrder> directOrders = repairOrderRepository.searchOrders(cleanKeyword);
        List<com.qkshop.tonkho.repair.RepairOrderItem> repairItems = repairOrderItemRepository.searchWarrantyItems(cleanKeyword);

        Map<Long, com.qkshop.tonkho.repair.RepairOrder> orderMap = new java.util.LinkedHashMap<>();
        if (directOrders != null) {
            for (com.qkshop.tonkho.repair.RepairOrder o : directOrders) {
                if (o != null && o.getId() != null) {
                    orderMap.put(o.getId(), o);
                }
            }
        }
        if (repairItems != null) {
            for (com.qkshop.tonkho.repair.RepairOrderItem item : repairItems) {
                if (item != null && item.getRepairOrder() != null && item.getRepairOrder().getId() != null) {
                    orderMap.putIfAbsent(item.getRepairOrder().getId(), item.getRepairOrder());
                }
            }
        }

        List<Map<String, Object>> repairs = new java.util.ArrayList<>();
        for (com.qkshop.tonkho.repair.RepairOrder order : orderMap.values()) {
            Map<String, Object> rMap = new java.util.HashMap<>();
            rMap.put("id", order.getId());
            rMap.put("orderCode", order.getOrderCode());
            rMap.put("customerName", order.getCustomerName());
            rMap.put("customerPhone", order.getCustomerPhone());
            rMap.put("deviceModel", order.getDeviceModel());
            rMap.put("deviceSerial", order.getDeviceSerial());
            rMap.put("intakeCondition", order.getIntakeCondition());
            rMap.put("accessoriesReceived", order.getAccessoriesReceived());
            rMap.put("promisedDate", order.getPromisedDate());
            rMap.put("status", order.getStatus());
            rMap.put("createdDate", order.getCreatedDate());
            rMap.put("completedAt", order.getCompletedAt());
            rMap.put("technicianName", order.getTechnicianName());
            rMap.put("totalAmount", order.getTotalAmount());
            rMap.put("note", order.getNote());
            rMap.put("intakeWarrantyType", com.qkshop.tonkho.repair.RepairOrderService.resolveEffectiveIntakeWarrantyType(order));
            rMap.put("warrantyClassificationNote", order.getWarrantyClassificationNote());
            rMap.put("machineWarrantyExpiry", order.getMachineWarrantyExpiry());
            rMap.put("sourceOrderCode", order.getSourceOrderCode());

            List<Map<String, Object>> itemList = new java.util.ArrayList<>();
            if (order.getItems() != null) {
                for (com.qkshop.tonkho.repair.RepairOrderItem item : order.getItems()) {
                    Map<String, Object> itemMap = new java.util.HashMap<>();
                    itemMap.put("id", item.getId());
                    itemMap.put("serviceName", item.getServiceName());
                    itemMap.put("quantity", item.getQuantity());
                    itemMap.put("price", item.getPrice());
                    itemMap.put("warrantyMonths", item.getWarrantyMonths());
                    itemMap.put("warrantyPeriod", item.getWarrantyPeriod());
                    itemMap.put("warrantyExpiry", item.getWarrantyExpiry());
                    itemMap.put("note", item.getNote());
                    itemList.add(itemMap);
                }
            }
            rMap.put("items", itemList);

            repairs.add(rMap);
        }

        // 4. Linh kiện bán lẻ: Gom nhóm theo từng hóa đơn bán linh kiện (PartOrder)
        List<com.qkshop.tonkho.part.PartOrder> directPartOrders = partOrderRepository.searchOrders(cleanKeyword);
        List<com.qkshop.tonkho.part.PartOrderItem> partItems = partOrderItemRepository.searchWarrantyItems(cleanKeyword);

        Map<Long, com.qkshop.tonkho.part.PartOrder> partOrderMap = new java.util.LinkedHashMap<>();
        if (directPartOrders != null) {
            for (com.qkshop.tonkho.part.PartOrder o : directPartOrders) {
                if (o != null && o.getId() != null) {
                    partOrderMap.put(o.getId(), o);
                }
            }
        }
        if (partItems != null) {
            for (com.qkshop.tonkho.part.PartOrderItem item : partItems) {
                if (item != null && item.getOrder() != null && item.getOrder().getId() != null) {
                    partOrderMap.putIfAbsent(item.getOrder().getId(), item.getOrder());
                }
            }
        }

        List<Map<String, Object>> parts = new java.util.ArrayList<>();
        for (com.qkshop.tonkho.part.PartOrder order : partOrderMap.values()) {
            Map<String, Object> pm = new java.util.HashMap<>();
            pm.put("id", order.getId());
            pm.put("orderCode", order.getOrderCode());
            pm.put("saleDate", order.getSaleDate());
            pm.put("customerName", order.getCustomerName());
            pm.put("customerPhone", order.getCustomerPhone());
            pm.put("salesperson", order.getSalesperson());
            pm.put("targetDevice", order.getTargetDevice());
            pm.put("totalAmount", order.getTotalAmount());
            pm.put("discount", order.getDiscount());
            pm.put("finalAmount", order.getFinalAmount());
            pm.put("saleNote", order.getSaleNote());
            pm.put("status", order.getStatus());
            pm.put("isShipping", order.getIsShipping());
            pm.put("isDelivered", order.getIsDelivered());
            pm.put("deliveryDate", order.getDeliveryDate());

            List<Map<String, Object>> pItemList = new java.util.ArrayList<>();
            if (order.getItems() != null) {
                for (com.qkshop.tonkho.part.PartOrderItem item : order.getItems()) {
                    Map<String, Object> itMap = new java.util.HashMap<>();
                    itMap.put("id", item.getId());
                    itMap.put("partId", item.getPartId());
                    itMap.put("isExternal", item.getPartId() == null
                            || com.qkshop.tonkho.part.PartService.EXTERNAL_PART_SKU.equalsIgnoreCase(item.getSku()));
                    itMap.put("sku", item.getSku());
                    itMap.put("partName", item.getPartName());
                    itMap.put("category", item.getCategory());
                    itMap.put("quantity", item.getQuantity());
                    itMap.put("unitPrice", item.getUnitPrice());
                    itMap.put("priceTier", item.getPriceTier());
                    itMap.put("warrantyMonths", item.getWarrantyMonths());
                    itMap.put("warrantyPeriod", item.getWarrantyPeriod());
                    itMap.put("warrantyExpiry", item.getWarrantyExpiry());
                    itMap.put("serialNumber", item.getSerialNumber());
                    itMap.put("note", item.getNote());
                    pItemList.add(itMap);
                }
            }
            pm.put("items", pItemList);
            parts.add(pm);
        }

        Map<String, Object> data = new java.util.HashMap<>();
        data.put("keyword", cleanKeyword);
        data.put("machines", machines);
        data.put("accessories", accessories);
        data.put("repairs", repairs);
        data.put("parts", parts);

        return ResponseEntity.ok(ApiResponse.okWithMessage("Tra cứu bảo hành thành công", data));
    }

    @GetMapping("/order/{cycleId}")
    public ResponseEntity<ApiResponse<Map<String, Object>>> getOrderDetail(@PathVariable String cycleId) {
        ClosedCycle cc = closedCycleRepository.findByCycleId(cycleId)
                .orElseThrow(() -> new IllegalArgumentException("Không tìm thấy đơn hàng với mã chu kỳ: " + cycleId));
        return ResponseEntity.ok(ApiResponse.ok(mapClosedCycleToDetail(cc)));
    }

    @PutMapping("/order/{cycleId}")
    @PreAuthorize("hasRole('ADMIN') or hasAuthority('ORDER_EDIT')")
    @org.springframework.transaction.annotation.Transactional(rollbackFor = Exception.class)
    public ResponseEntity<ApiResponse<Map<String, Object>>> updateMachineOrder(
            @PathVariable String cycleId,
            @RequestBody Map<String, Object> payload) {
        ClosedCycle cc = closedCycleRepository.findByCycleId(cycleId)
                .orElseThrow(() -> new IllegalArgumentException("Không tìm thấy đơn máy với mã chu kỳ: " + cycleId));

        if (payload.containsKey("customerName")) {
            cc.setCustomerName((String) payload.get("customerName"));
        }
        if (payload.containsKey("customerPhone")) {
            String rawPhone = (String) payload.get("customerPhone");
            if (rawPhone != null && !rawPhone.trim().isEmpty()) {
                String normalizedPhone = com.qkshop.tonkho.crm.PhoneNormalizer.normalize(rawPhone);
                if (normalizedPhone == null) {
                    throw new IllegalArgumentException("Số điện thoại không hợp lệ (Vui lòng nhập 10 chữ số, bắt đầu bằng 03, 05, 07, 08, 09)");
                }
                cc.setCustomerPhone(normalizedPhone);
            } else {
                cc.setCustomerPhone(rawPhone);
            }
        }
        boolean isReturnedOrCancelled = cc.getCloseType() == com.qkshop.tonkho.core.enums.CloseType.CUSTOMER_RETURN
                || cc.getCloseType() == com.qkshop.tonkho.core.enums.CloseType.CANCEL;

        if (payload.containsKey("paymentStatus")) {
            cc.setPaymentStatus((String) payload.get("paymentStatus"));
        }

        if (payload.containsKey("isShipping")) {
            Object sObj = payload.get("isShipping");
            boolean isShip = sObj instanceof Boolean b ? b : "true".equalsIgnoreCase(String.valueOf(sObj));
            cc.setIsShipping(isShip);
        }
        if (payload.containsKey("isDelivered")) {
            Object dObj = payload.get("isDelivered");
            boolean isDeliv = dObj instanceof Boolean b ? b : "true".equalsIgnoreCase(String.valueOf(dObj));
            cc.setIsDelivered(isDeliv);
        }
        if (payload.containsKey("deliveryDate")) {
            Object dtObj = payload.get("deliveryDate");
            if (dtObj != null && !dtObj.toString().trim().isEmpty()) {
                try {
                    cc.setDeliveryDate(java.time.LocalDate.parse(dtObj.toString().trim().substring(0, 10)));
                } catch (Exception e) {
                    throw new IllegalArgumentException("Định dạng ngày nhận hàng không hợp lệ (YYYY-MM-DD)");
                }
            } else {
                cc.setDeliveryDate(null);
            }
        }

        if (payload.containsKey("warrantyPeriod")) {
            String wp = (String) payload.get("warrantyPeriod");
            cc.setWarrantyPeriod(wp);
            if (!payload.containsKey("warrantyExpiry") && wp != null && !isReturnedOrCancelled) {
                java.time.LocalDate baseDate = cc.getDeliveryDate() != null
                        ? cc.getDeliveryDate()
                        : (cc.getSaleDate() != null ? cc.getSaleDate().toLocalDate() : java.time.LocalDate.now());
                cc.setWarrantyExpiry(calculateExpiryFromPeriod(baseDate, wp));
            }
        }
        if (payload.containsKey("warrantyExpiry")) {
            Object expObj = payload.get("warrantyExpiry");
            if (expObj != null && !expObj.toString().trim().isEmpty()) {
                cc.setWarrantyExpiry(java.time.LocalDate.parse(expObj.toString().trim().substring(0, 10)));
            } else {
                cc.setWarrantyExpiry(null);
            }
        }

        boolean isCompanyWarranty = com.qkshop.tonkho.salesreport.SourceNormalizer.isExternalWarranty(cc.getWarrantyPeriod());

        if (!Boolean.TRUE.equals(cc.getIsShipping())) {
            cc.setIsShipping(false);
            cc.setIsDelivered(true);
            cc.setShippingCarrier(null);
            cc.setTrackingCode(null);
            cc.setShippingAddress(null);
            cc.setDepositAmount(BigDecimal.ZERO);
            cc.setCodAmount(BigDecimal.ZERO);
            if (!payload.containsKey("paymentStatus") && !isReturnedOrCancelled) {
                cc.setPaymentStatus("Đã thanh toán");
            }
            if (!isReturnedOrCancelled && cc.getWarrantyExpiry() == null && hasText(cc.getWarrantyPeriod())) {
                java.time.LocalDate baseDate = cc.getSaleDate() != null ? cc.getSaleDate().toLocalDate() : java.time.LocalDate.now();
                cc.setWarrantyExpiry(calculateExpiryFromPeriod(baseDate, cc.getWarrantyPeriod()));
            }
        } else {
            if (payload.containsKey("shippingCarrier")) {
                String carrier = payload.get("shippingCarrier") != null ? payload.get("shippingCarrier").toString().trim() : null;
                cc.setShippingCarrier(hasText(carrier) ? carrier : null);
            }
            if (payload.containsKey("trackingCode")) {
                String tracking = payload.get("trackingCode") != null ? payload.get("trackingCode").toString().trim() : null;
                cc.setTrackingCode(hasText(tracking) ? tracking : null);
            }
            if (payload.containsKey("shippingAddress")) {
                String addr = payload.get("shippingAddress") != null ? payload.get("shippingAddress").toString().trim() : "";
                if (addr.isEmpty()) {
                    throw new IllegalArgumentException("Vui lòng nhập địa chỉ nhận hàng cho đơn gửi ship");
                }
                cc.setShippingAddress(addr);
            }

            BigDecimal totalOrderValue = resolveTotalOrderValueForShipping(cc);
            if (payload.containsKey("depositAmount")) {
                cc.setDepositAmount(parseNonNegativeMoney(payload.get("depositAmount"), "Tiền đặt cọc"));
            }
            BigDecimal deposit = cc.getDepositAmount() != null ? cc.getDepositAmount() : BigDecimal.ZERO;
            if (totalOrderValue.compareTo(BigDecimal.ZERO) > 0 && deposit.compareTo(totalOrderValue) > 0) {
                throw new IllegalArgumentException("Tiền đặt cọc (" + deposit.toPlainString()
                        + "đ) không được vượt quá tổng thanh toán của đơn hàng (" + totalOrderValue.toPlainString() + "đ)");
            }

            if (payload.containsKey("codAmount") && payload.get("codAmount") != null
                    && !payload.get("codAmount").toString().trim().isEmpty()) {
                BigDecimal cod = parseNonNegativeMoney(payload.get("codAmount"), "Tiền thu hộ COD");
                if (totalOrderValue.compareTo(BigDecimal.ZERO) > 0 && deposit.add(cod).compareTo(totalOrderValue) > 0) {
                    throw new IllegalArgumentException("Tổng tiền đặt cọc và thu hộ COD không được vượt quá tổng thanh toán của đơn hàng");
                }
                cc.setCodAmount(cod);
            } else if (payload.containsKey("depositAmount") || cc.getCodAmount() == null) {
                cc.setCodAmount(totalOrderValue.subtract(deposit).max(BigDecimal.ZERO));
            }

            if (cc.getDeliveryDate() != null && cc.getSaleDate() != null
                    && cc.getDeliveryDate().isBefore(cc.getSaleDate().toLocalDate())) {
                throw new IllegalArgumentException("Ngày khách nhận hàng (" + cc.getDeliveryDate()
                        + ") không được nhỏ hơn ngày xuất bán (" + cc.getSaleDate().toLocalDate() + ")");
            }

            if (!Boolean.TRUE.equals(cc.getIsDelivered())) {
                cc.setDeliveryDate(null);
                if (!isCompanyWarranty && !isReturnedOrCancelled) {
                    cc.setWarrantyExpiry(null);
                }
            } else {
                if (cc.getDeliveryDate() == null) {
                    java.time.LocalDate today = java.time.LocalDate.now();
                    java.time.LocalDate saleLocal = cc.getSaleDate() != null ? cc.getSaleDate().toLocalDate() : today;
                    cc.setDeliveryDate(today.isBefore(saleLocal) ? saleLocal : today);
                }
                if (!isReturnedOrCancelled && cc.getWarrantyExpiry() == null && hasText(cc.getWarrantyPeriod())) {
                    cc.setWarrantyExpiry(calculateExpiryFromPeriod(cc.getDeliveryDate(), cc.getWarrantyPeriod()));
                }
            }

            if (!payload.containsKey("paymentStatus") && !isReturnedOrCancelled) {
                if (Boolean.TRUE.equals(cc.getIsDelivered())
                        || (totalOrderValue.compareTo(BigDecimal.ZERO) > 0 && deposit.compareTo(totalOrderValue) >= 0)) {
                    cc.setPaymentStatus("Đã thanh toán");
                } else if (deposit.compareTo(BigDecimal.ZERO) > 0) {
                    cc.setPaymentStatus("Đặt cọc");
                } else {
                    cc.setPaymentStatus("Chưa thanh toán");
                }
            }
        }

        if (payload.containsKey("saleNote")) {
            String sn = payload.get("saleNote") != null ? payload.get("saleNote").toString().trim() : null;
            cc.setSaleNote((sn == null || sn.isEmpty()) ? null : sn);
        }

        ClosedCycle saved = closedCycleRepository.save(cc);

        // Đồng bộ toàn diện sang SalesOrder, đơn phụ kiện kèm PK-KEM- và hồ sơ CRM
        try {
            orderDataSyncService.syncClosedCycleToSalesOrder(saved, payload, true);
            if (crmQueryService != null) {
                crmQueryService.clearCache();
            }
        } catch (Exception e) {
            org.slf4j.LoggerFactory.getLogger(SaleController.class).warn("Không thể đồng bộ SalesOrder từ updateMachineOrder: {}", e.getMessage());
        }

        return ResponseEntity.ok(ApiResponse.okWithMessage("Cập nhật đơn máy thành công", mapClosedCycleToDetail(saved)));
    }

    @PutMapping("/order/{cycleId}/confirm-delivery")
    @PreAuthorize("hasRole('ADMIN') or hasAuthority('SHIP_MANAGE')")
    @org.springframework.transaction.annotation.Transactional(rollbackFor = Exception.class)
    public ResponseEntity<ApiResponse<Map<String, Object>>> confirmDelivery(
            @PathVariable String cycleId,
            @RequestBody(required = false) Map<String, Object> payload) {
        ClosedCycle cc = closedCycleRepository.findByCycleId(cycleId)
                .orElseThrow(() -> new IllegalArgumentException("Không tìm thấy đơn máy với mã chu kỳ: " + cycleId));

        if (cc.getCloseType() != com.qkshop.tonkho.core.enums.CloseType.SALE
                && cc.getCloseType() != com.qkshop.tonkho.core.enums.CloseType.GIFT) {
            throw new IllegalStateException("Không thể xác nhận giao hàng cho đơn không ở trạng thái xuất bán (Trạng thái hiện tại: "
                    + (cc.getCloseType() != null ? cc.getCloseType().getDisplayName() : "Không rõ") + ")");
        }

        java.time.LocalDate delDate = java.time.LocalDate.now();
        if (payload != null && payload.containsKey("deliveryDate") && payload.get("deliveryDate") != null && !payload.get("deliveryDate").toString().isBlank()) {
            try {
                delDate = java.time.LocalDate.parse(payload.get("deliveryDate").toString().trim().substring(0, 10));
            } catch (Exception e) {
                throw new IllegalArgumentException("Định dạng ngày nhận hàng không hợp lệ (YYYY-MM-DD)");
            }
        }
        if (cc.getSaleDate() != null && delDate.isBefore(cc.getSaleDate().toLocalDate())) {
            throw new IllegalArgumentException("Ngày khách nhận hàng (" + delDate
                    + ") không được nhỏ hơn ngày xuất bán (" + cc.getSaleDate().toLocalDate() + ")");
        }

        cc.setIsShipping(true);
        cc.setIsDelivered(true);
        cc.setDeliveryDate(delDate);
        cc.setPaymentStatus("Đã thanh toán");

        boolean isCompanyWarranty = com.qkshop.tonkho.salesreport.SourceNormalizer.isExternalWarranty(cc.getWarrantyPeriod());
        if (!isCompanyWarranty) {
            // Kích hoạt tính hạn bảo hành từ ngày nhận hàng nếu là bảo hành cửa hàng
            if (cc.getWarrantyPeriod() != null && !cc.getWarrantyPeriod().isBlank()) {
                cc.setWarrantyExpiry(calculateExpiryFromPeriod(delDate, cc.getWarrantyPeriod()));
            }
        }

        ClosedCycle saved = closedCycleRepository.save(cc);

        // Đồng bộ SalesOrder máy, đơn phụ kiện kèm PK-KEM- và CRM
        try {
            orderDataSyncService.syncClosedCycleToSalesOrder(saved);

            if (crmQueryService != null) {
                crmQueryService.clearCache();
            }
        } catch (Exception e) {
            org.slf4j.LoggerFactory.getLogger(SaleController.class).warn("Không thể đồng bộ SalesOrder từ confirmDelivery: {}", e.getMessage());
        }

        return ResponseEntity.ok(ApiResponse.okWithMessage("Xác nhận khách đã nhận hàng & kích hoạt bảo hành thành công", mapClosedCycleToDetail(saved)));
    }

    @PostMapping({"/order/{cycleId}/return-shipping", "/order/{cycleId}/return-order"})
    @PreAuthorize("hasRole('ADMIN') or hasAuthority('ORDER_RETURN')")
    @org.springframework.transaction.annotation.Transactional(rollbackFor = Exception.class)
    public ResponseEntity<ApiResponse<Map<String, Object>>> returnShippingOrder(
            @PathVariable String cycleId,
            @RequestBody(required = false) Map<String, Object> payload) {
        ClosedCycle cc = closedCycleRepository.findByCycleId(cycleId)
                .orElseThrow(() -> new IllegalArgumentException("Không tìm thấy đơn máy với mã chu kỳ: " + cycleId));

        if (cc.getCloseType() == com.qkshop.tonkho.core.enums.CloseType.CUSTOMER_RETURN) {
            throw new IllegalStateException("Đơn máy với mã chu kỳ " + cycleId + " đã được hoàn trả về kho trước đó. Không thể thực hiện lại thao tác hoàn hàng.");
        }
        if (cc.getCloseType() != com.qkshop.tonkho.core.enums.CloseType.SALE
                && cc.getCloseType() != com.qkshop.tonkho.core.enums.CloseType.GIFT) {
            throw new IllegalStateException("Chỉ hỗ trợ hoàn trả về kho đối với đơn xuất bán hoặc xuất tặng (loại hiện tại: " + cc.getCloseType().getDisplayName() + ").");
        }
        if (activeInventoryRepository.existsBySerialKey(cc.getSerialKey())) {
            throw new IllegalStateException("Máy Serial " + cc.getSerialKey() + " hiện đang có mặt trong kho hoạt động, không thể nhập lại thêm lần nữa.");
        }

        String reason = payload != null && payload.get("reason") != null && !payload.get("reason").toString().trim().isEmpty()
                ? payload.get("reason").toString().trim()
                : "Khách từ chối nhận hàng / Hoàn hàng về kho";
        String returnStateStr = payload != null && payload.get("returnState") != null ? payload.get("returnState").toString().trim() : "READY";
        boolean restoreAccessories = parseBooleanOption(payload, "restoreAccessories", true);
        boolean restoreCharger = parseBooleanOption(payload, "restoreCharger", restoreAccessories);
        boolean restoreUpgradeParts = parseBooleanOption(payload, "restoreUpgradeParts", true);

        // 1. Giữ lại thông tin bảo hành hãng / đơn vị ngoài gốc trước khi đóng chu kỳ trả hàng
        String originalWarrantyPeriod = cc.getWarrantyPeriod();
        java.time.LocalDate originalWarrantyExpiry = cc.getWarrantyExpiry();
        boolean isCompanyWarranty = com.qkshop.tonkho.salesreport.SourceNormalizer.isExternalWarranty(originalWarrantyPeriod);
        String invWp = isCompanyWarranty ? originalWarrantyPeriod : null;
        java.time.LocalDate invExp = isCompanyWarranty ? originalWarrantyExpiry : null;

        // Xác định giá gốc niêm yết của máy (tránh lấy nhầm tổng hóa đơn thanh toán cũ)
        BigDecimal returnSalePrice = resolveOriginalMachinePrice(cc, payload, restoreUpgradeParts);

        // Xác định trạng thái thanh toán hoàn đơn (Policy A4)
        boolean wasDelivered = !Boolean.TRUE.equals(cc.getIsShipping()) || Boolean.TRUE.equals(cc.getIsDelivered());
        BigDecimal deposit = cc.getDepositAmount() != null ? cc.getDepositAmount() : BigDecimal.ZERO;
        boolean forfeitDeposit = parseBooleanOption(payload, "forfeitDeposit", false);

        // Cập nhật ClosedCycle
        StringBuilder returnNoteBuilder = new StringBuilder("[HOÀN HÀNG/TRẢ MÁY]: ").append(reason);
        if (cc.getChargerName() != null && !cc.getChargerName().isBlank()) {
            if (cc.getChargerSku() != null && !cc.getChargerSku().isBlank()) {
                returnNoteBuilder.append(restoreCharger ? " | Đã hoàn kho sạc: " : " | Không hoàn kho sạc: ")
                        .append(cc.getChargerName());
            } else {
                returnNoteBuilder.append(" | Sạc ngoài kho: ").append(cc.getChargerName());
            }
        }

        String resolvedReturnPaymentStatus;
        if (!wasDelivered && deposit.compareTo(BigDecimal.ZERO) <= 0) {
            resolvedReturnPaymentStatus = "Giao thất bại / Không thu tiền";
        } else if (forfeitDeposit && deposit.compareTo(BigDecimal.ZERO) > 0) {
            BigDecimal retained = deposit;
            if (payload != null && payload.get("retainedDepositAmount") != null
                    && !payload.get("retainedDepositAmount").toString().trim().isEmpty()) {
                retained = parseNonNegativeMoney(payload.get("retainedDepositAmount"), "Số tiền giữ cọc");
            }
            if (retained.compareTo(deposit) > 0) {
                throw new IllegalArgumentException("Số tiền giữ cọc (" + retained.toPlainString()
                        + "đ) không được vượt quá tiền đặt cọc của đơn (" + deposit.toPlainString() + "đ)");
            }
            if (retained.compareTo(BigDecimal.ZERO) > 0) {
                resolvedReturnPaymentStatus = "Giữ cọc bù phí ship";
                returnNoteBuilder.append(" | Giữ cọc bù phí ship: ").append(String.format("%,.0f", retained)).append("đ");
            } else {
                resolvedReturnPaymentStatus = "Đã hoàn tiền";
            }
        } else {
            resolvedReturnPaymentStatus = "Đã hoàn tiền";
        }

        var swapInRecords = partHistoryRepository.findByOrderCodeOrderByCreatedAtDesc(cycleId).stream()
                .filter(h -> "SWAP_IN".equals(h.getAction()))
                .toList();
        if (!swapInRecords.isEmpty()) {
            String swapDesc = swapInRecords.stream()
                    .map(h -> h.getName() + " (" + h.getSku() + " x" + h.getQuantity() + ")")
                    .collect(Collectors.joining(", "));
            returnNoteBuilder.append(" | Lưu ý KTV: Đơn có linh kiện tháo máy đã nhập kho swap [").append(swapDesc).append("]");
        }

        cc.setCloseType(com.qkshop.tonkho.core.enums.CloseType.CUSTOMER_RETURN);
        cc.setCloseReason(reason);
        cc.setPaymentStatus(resolvedReturnPaymentStatus);
        cc.setSaleNote((cc.getSaleNote() != null ? cc.getSaleNote() + " | " : "") + returnNoteBuilder);
        cc.setWarrantyExpiry(null);
        cc.setWarrantyPeriod("Đã hủy (Đã thu lại máy)");
        ClosedCycle savedCc = closedCycleRepository.save(cc);

        // 2. Tái tạo ActiveInventory
        com.qkshop.tonkho.inventory.CycleState nextState = "NEEDS_INSPECTION".equalsIgnoreCase(returnStateStr)
                ? com.qkshop.tonkho.inventory.CycleState.NEEDS_INSPECTION
                : com.qkshop.tonkho.inventory.CycleState.READY;
        String newCycleId = "CYC-" + System.currentTimeMillis() + "-" + UUID.randomUUID().toString().substring(0, 8);
        LocalDateTime now = LocalDateTime.now();

        com.qkshop.tonkho.inventory.ActiveInventory ai = com.qkshop.tonkho.inventory.ActiveInventory.builder()
                .cycleId(newCycleId)
                .serialKey(cc.getSerialKey())
                .config(cc.getConfig())
                .sourceModelText(cc.getSourceModelText())
                .intakeType(com.qkshop.tonkho.intake.IntakeType.CUSTOMER_RETURN)
                .intakeAt(now)
                .state(nextState)
                .readyAt(nextState == com.qkshop.tonkho.inventory.CycleState.READY ? now : null)
                .lastPausedAt(nextState == com.qkshop.tonkho.inventory.CycleState.NEEDS_INSPECTION ? now : null)
                .salePrice(returnSalePrice)
                .note("Nhập lại từ đơn hoàn " + cc.getCycleId() + ": " + reason)
                .warrantyPeriod(invWp)
                .warrantyExpiry(invExp)
                .build();
        activeInventoryRepository.save(ai);

        // Tự động tạo phiếu kiểm định khi hoàn về trạng thái NEEDS_INSPECTION
        boolean inspectionCreated = false;
        if (nextState == com.qkshop.tonkho.inventory.CycleState.NEEDS_INSPECTION) {
            inspectionService.createInspectionRequest(
                    newCycleId,
                    com.qkshop.tonkho.inspection.InspectionRequestType.CUSTOMER_RETURN
            );
            inspectionCreated = true;
        }

        // Ghi EventLog hoàn trả và cập nhật SerialRegistry
        String actor = resolveCurrentActor();
        com.qkshop.tonkho.log.EventLog returnEvent = com.qkshop.tonkho.log.EventLog.builder()
                .eventId("EVT-" + System.currentTimeMillis() + "-" + UUID.randomUUID().toString().substring(0, 8))
                .idempotencyKey(UUID.randomUUID().toString())
                .eventType(com.qkshop.tonkho.core.enums.EventType.SALE_SYNC_RETURN)
                .entityType("ACTIVE_INVENTORY")
                .entityId(newCycleId)
                .serialKey(cc.getSerialKey())
                .cycleId(newCycleId)
                .sourceType(com.qkshop.tonkho.core.enums.SourceType.WEB_APP)
                .actor(actor)
                .notes("Hoàn trả máy từ đơn " + cycleId + " (" + nextState.name() + "): " + reason)
                .build();
        eventLogRepository.save(returnEvent);

        serialRegistryRepository.findBySerialKey(cc.getSerialKey()).ifPresent(reg -> {
            reg.setCurrentCycleId(newCycleId);
            reg.setCurrentConfig(cc.getConfig());
            reg.setCurrentState(nextState);
            reg.setLastEventId(returnEvent.getEventId());
            serialRegistryRepository.save(reg);
        });

        // 3. Hoàn sạc kèm theo máy & phụ kiện/quà tặng kèm (PK-KEM-)
        boolean chargerRestored = restoreBundledAccessoriesAndCharger(cc, cycleId, restoreAccessories, restoreCharger);

        // 4. Hoàn linh kiện nâng cấp
        if (restoreUpgradeParts) {
            restoreUpgradePartsToStock(cc, cycleId, actor);
        }

        // 5. Đồng bộ toàn diện SalesOrder máy + đơn phụ kiện PK-KEM- + bảo hành + CRM
        orderDataSyncService.syncClosedCycleToSalesOrder(savedCc);

        if (crmQueryService != null) {
            crmQueryService.clearCache();
        }

        return ResponseEntity.ok(ApiResponse.okWithMessage("Hoàn hàng và nhập lại kho thành công", Map.of(
                "cycleId", cycleId,
                "newCycleId", newCycleId,
                "serialKey", cc.getSerialKey(),
                "state", nextState.name(),
                "salePrice", returnSalePrice != null ? returnSalePrice : BigDecimal.ZERO,
                "chargerRestored", chargerRestored,
                "inspectionCreated", inspectionCreated
        )));
    }

    private boolean parseBooleanOption(Map<String, Object> payload, String key, boolean defaultValue) {
        if (payload == null || !payload.containsKey(key) || payload.get(key) == null) {
            return defaultValue;
        }
        Object val = payload.get(key);
        if (val instanceof Boolean b) {
            return b;
        }
        return !"false".equalsIgnoreCase(val.toString().trim());
    }

    private String resolveCurrentActor() {
        var auth = org.springframework.security.core.context.SecurityContextHolder.getContext().getAuthentication();
        return (auth != null && auth.getName() != null && !auth.getName().isBlank()) ? auth.getName() : "SYSTEM";
    }

    /**
     * Hoàn kho tách biệt cho Sạc kèm theo máy và Phụ kiện/quà tặng bán kèm (PK-KEM-...).
     * Bảo toàn trạng thái COMPLETED và doanh thu phụ kiện nếu khách chỉ trả máy & giữ lại phụ kiện mua thêm có thu tiền.
     */
    private boolean restoreBundledAccessoriesAndCharger(
            ClosedCycle cc,
            String cycleId,
            boolean restoreAccessories,
            boolean restoreCharger) {
        boolean chargerRestored = false;
        if (!restoreAccessories && !restoreCharger) {
            // Nếu chỉ còn 0đ quà tặng/sạc mà khách vẫn giữ thì đơn PK-KEM vẫn đóng theo máy hoàn trừ khi có tiền phụ kiện mua thêm
            for (String pkKemCode : com.qkshop.tonkho.salesreport.OrderDataSyncService.resolveBundledAccessoryCodes(cycleId)) {
                accessoryOrderRepository.findByOrderCode(pkKemCode).ifPresent(accOrder -> {
                    if ("RETURNED".equalsIgnoreCase(accOrder.getStatus()) || "CANCELLED".equalsIgnoreCase(accOrder.getStatus())) {
                        return;
                    }
                    boolean hasPaidAmount = accOrder.getFinalAmount() != null && accOrder.getFinalAmount().compareTo(BigDecimal.ZERO) > 0;
                    if (hasPaidAmount) {
                        appendKeepPaidAccessoriesMarker(accOrder, "Khách trả máy, giữ lại phụ kiện mua thêm");
                        accOrder.setStatus("COMPLETED");
                    } else {
                        accOrder.setStatus("RETURNED");
                    }
                    accessoryOrderRepository.save(accOrder);
                });
            }
            return false;
        }

        for (String pkKemCode : com.qkshop.tonkho.salesreport.OrderDataSyncService.resolveBundledAccessoryCodes(cycleId)) {
            var optOrder = accessoryOrderRepository.findByOrderCode(pkKemCode);
            if (optOrder.isEmpty()) continue;

            var accOrder = optOrder.get();
            if ("RETURNED".equalsIgnoreCase(accOrder.getStatus()) || "CANCELLED".equalsIgnoreCase(accOrder.getStatus())) {
                continue;
            }

            if (accOrder.getItems() != null) {
                for (var item : accOrder.getItems()) {
                    boolean isBundledCharger = item.getNote() != null && item.getNote().contains("[Sạc kèm theo máy");
                    boolean shouldRestoreItem = isBundledCharger ? restoreCharger : restoreAccessories;
                    if (!shouldRestoreItem) continue;

                    accessoryRepository.findBySku(item.getSku()).ifPresent(acc -> {
                        acc.setQuantity((acc.getQuantity() != null ? acc.getQuantity() : 0) + item.getQuantity());
                        accessoryRepository.save(acc);

                        com.qkshop.tonkho.accessory.AccessoryHistory hist = new com.qkshop.tonkho.accessory.AccessoryHistory();
                        hist.setSku(acc.getSku());
                        hist.setName(acc.getName());
                        hist.setQuantity(item.getQuantity());
                        hist.setPrice(item.getPrice());
                        hist.setAction("RETURN");
                        hist.setNote(isBundledCharger
                                ? "Hoàn kho sạc kèm theo máy do hủy/trả đơn máy " + cycleId
                                : "Hoàn kho phụ kiện do hủy/trả đơn máy " + cycleId);
                        hist.setCustomerName(cc.getCustomerName());
                        hist.setCustomerPhone(cc.getCustomerPhone());
                        accessoryHistoryRepository.save(hist);
                    });
                    if (isBundledCharger) {
                        chargerRestored = true;
                    }
                }
            }

            boolean keepPaidAccessories = !restoreAccessories
                    && accOrder.getFinalAmount() != null
                    && accOrder.getFinalAmount().compareTo(BigDecimal.ZERO) > 0;
            if (keepPaidAccessories) {
                appendKeepPaidAccessoriesMarker(accOrder, "Đã hoàn đơn máy " + cycleId + ", khách giữ lại phụ kiện mua thêm");
                accOrder.setStatus("COMPLETED");
            } else {
                accOrder.setStatus("RETURNED");
            }
            accessoryOrderRepository.save(accOrder);
        }
        return chargerRestored;
    }

    private void appendKeepPaidAccessoriesMarker(com.qkshop.tonkho.accessory.AccessoryOrder accOrder, String detail) {
        String existing = accOrder.getSaleNote() != null ? accOrder.getSaleNote() : "";
        if (!existing.contains("[GIU_PHU_KIEN_BAN_THEM]")) {
            accOrder.setSaleNote((existing.isBlank() ? "" : existing + " | ") + "[GIU_PHU_KIEN_BAN_THEM] " + detail);
        }
    }

    private void restoreUpgradePartsToStock(ClosedCycle cc, String cycleId, String actor) {
        boolean alreadyReturned = partHistoryRepository.findByOrderCodeOrderByCreatedAtDesc(cycleId).stream()
                .anyMatch(h -> "RETURN".equals(h.getAction()));
        if (alreadyReturned) {
            return;
        }
        var upgradeHistories = partHistoryRepository.findByOrderCodeOrderByCreatedAtDesc(cycleId).stream()
                .filter(h -> "UPGRADE_USE".equals(h.getAction()))
                .toList();
        for (var ph : upgradeHistories) {
            partRepository.findBySku(ph.getSku()).ifPresent(p -> {
                p.setQuantity((p.getQuantity() != null ? p.getQuantity() : 0) + Math.abs(ph.getQuantity()));
                partRepository.save(p);

                com.qkshop.tonkho.part.PartHistory rh = com.qkshop.tonkho.part.PartHistory.builder()
                        .sku(p.getSku())
                        .name(p.getName())
                        .quantity(Math.abs(ph.getQuantity()))
                        .price(ph.getPrice())
                        .action("RETURN")
                        .orderCode(cycleId)
                        .customerName(cc.getCustomerName())
                        .customerPhone(cc.getCustomerPhone())
                        .note("Hoàn kho linh kiện nâng cấp do hủy/trả đơn máy " + cycleId)
                        .createdBy(actor)
                        .build();
                partHistoryRepository.save(rh);
            });
        }
    }

    /**
     * Xác định giá máy gốc niêm yết để trả về kho khi hủy / hoàn đơn bán máy.
     * Tránh việc lấy nhầm tổng tiền thanh toán của hóa đơn (vốn đã bao gồm phụ kiện, phí nâng cấp và chiết khấu).
     */
    private BigDecimal resolveOriginalMachinePrice(ClosedCycle cc, Map<String, Object> payload, boolean restoreUpgradeParts) {
        // 1. Người dùng chỉ định giá cụ thể từ giao diện
        if (payload != null) {
            Object pObj = payload.get("salePrice");
            if (pObj == null) pObj = payload.get("price");
            if (pObj != null && !pObj.toString().trim().isEmpty()) {
                try {
                    String clean = pObj.toString().replaceAll("[^0-9]", "");
                    if (!clean.isEmpty()) {
                        BigDecimal p = new BigDecimal(clean);
                        if (p.compareTo(BigDecimal.ZERO) > 0) {
                            return p;
                        }
                    }
                } catch (Exception ignored) {}
            }
        }

        // 2. Doanh thu gộp của thân máy lúc bán (grossRevenue - giá niêm yết tại thời điểm xuất kho chu kỳ đó)
        if (cc.getGrossRevenue() != null && cc.getGrossRevenue().compareTo(BigDecimal.ZERO) > 0) {
            return cc.getGrossRevenue();
        }

        // 3. Fallback giá niêm yết chuẩn theo cấu hình máy trong bảng giá hệ thống (SalesConfig.defaultSalePrice)
        if (cc.getConfig() != null && cc.getConfig().getDefaultSalePrice() != null
                && cc.getConfig().getDefaultSalePrice().compareTo(BigDecimal.ZERO) > 0) {
            return cc.getConfig().getDefaultSalePrice();
        }

        // 4. Khôi phục từ salePriceSnapshot: Giá gốc = salePriceSnapshot + discount - upgradeTotal (nếu đã hoàn linh kiện nâng cấp)
        BigDecimal basePrice = cc.getSalePriceSnapshot() != null ? cc.getSalePriceSnapshot() : BigDecimal.ZERO;
        BigDecimal discount = cc.getDiscount() != null ? cc.getDiscount() : BigDecimal.ZERO;
        BigDecimal upgradeTotal = BigDecimal.ZERO;

        if (restoreUpgradeParts && cc.getUpgradeNote() != null) {
            java.util.regex.Matcher m = java.util.regex.Pattern.compile("[(\\[]\\+([0-9.,]+)[^)\\]]*[)\\]]").matcher(cc.getUpgradeNote());
            while (m.find()) {
                try {
                    String numStr = m.group(1).replaceAll("[^0-9]", "");
                    if (!numStr.isEmpty()) {
                        upgradeTotal = upgradeTotal.add(new BigDecimal(numStr));
                    }
                } catch (Exception ignored) {}
            }
        }

        BigDecimal calculatedOriginal = basePrice.add(discount).subtract(upgradeTotal);
        if (calculatedOriginal.compareTo(BigDecimal.ZERO) > 0) {
            return calculatedOriginal;
        } else if (basePrice.compareTo(BigDecimal.ZERO) > 0) {
            return basePrice;
        }

        return BigDecimal.ZERO;
    }

    @PutMapping("/accessory-order/{orderId}")
    @PreAuthorize("hasRole('ADMIN') or hasAuthority('ORDER_EDIT')")
    @org.springframework.transaction.annotation.Transactional(rollbackFor = Exception.class)
    public ResponseEntity<ApiResponse<Map<String, Object>>> updateAccessoryOrder(
            @PathVariable Long orderId,
            @RequestBody Map<String, Object> payload) {
        com.qkshop.tonkho.accessory.AccessoryOrder order = accessoryOrderRepository.findById(orderId)
                .orElseThrow(() -> new IllegalArgumentException("Không tìm thấy hóa đơn phụ kiện ID: " + orderId));

        if (payload.containsKey("customerName")) {
            order.setCustomerName((String) payload.get("customerName"));
        }
        if (payload.containsKey("customerPhone")) {
            String rawPhone = (String) payload.get("customerPhone");
            if (rawPhone != null && !rawPhone.trim().isEmpty()) {
                String normalizedPhone = com.qkshop.tonkho.crm.PhoneNormalizer.normalize(rawPhone);
                if (normalizedPhone == null) {
                    throw new IllegalArgumentException("Số điện thoại không hợp lệ (Vui lòng nhập 10 chữ số, bắt đầu bằng 03, 05, 07, 08, 09)");
                }
                order.setCustomerPhone(normalizedPhone);
            } else {
                order.setCustomerPhone(rawPhone);
            }
        }
        if (payload.containsKey("saleNote")) {
            order.setSaleNote((String) payload.get("saleNote"));
        }

        // Cập nhật bảo hành cho từng item con nếu có gửi lên
        if (payload.containsKey("items")) {
            List<Map<String, Object>> itemsReq = (List<Map<String, Object>>) payload.get("items");
            if (itemsReq != null && order.getItems() != null) {
                for (Map<String, Object> itReq : itemsReq) {
                    if (itReq.get("id") == null) continue;
                    Long itemId = Long.valueOf(itReq.get("id").toString());
                    for (com.qkshop.tonkho.accessory.AccessoryOrderItem item : order.getItems()) {
                        if (item.getId().equals(itemId)) {
                            String newPeriod = null;
                            if (itReq.containsKey("warrantyPeriod")) {
                                newPeriod = (String) itReq.get("warrantyPeriod");
                                item.setWarrantyPeriod(newPeriod);
                            }
                            if (itReq.containsKey("warrantyMonths")) {
                                Object wm = itReq.get("warrantyMonths");
                                if (wm != null && !wm.toString().trim().isEmpty()) {
                                    item.setWarrantyMonths(Integer.parseInt(wm.toString()));
                                }
                            }
                            if (itReq.containsKey("warrantyExpiry")) {
                                Object exp = itReq.get("warrantyExpiry");
                                if (exp != null && !exp.toString().trim().isEmpty()) {
                                    item.setWarrantyExpiry(java.time.LocalDate.parse(exp.toString().trim()));
                                } else {
                                    item.setWarrantyExpiry(null);
                                }
                            } else if (newPeriod != null) {
                                java.time.LocalDate baseDate = order.getSaleDate() != null ? order.getSaleDate().toLocalDate() : java.time.LocalDate.now();
                                item.setWarrantyExpiry(calculateExpiryFromPeriod(baseDate, newPeriod));
                            }
                            if (itReq.containsKey("note")) {
                                item.setNote((String) itReq.get("note"));
                            }
                            break;
                        }
                    }
                }
            }
        }

        com.qkshop.tonkho.accessory.AccessoryOrder savedAccOrder = accessoryOrderRepository.save(order);

        // Đồng bộ đầy đủ sang bảng SalesOrder (bảo hành, serial, thông tin khách) và CRM
        try {
            orderDataSyncService.syncAccessoryOrderToSalesOrder(savedAccOrder, null, true);
            if (crmQueryService != null) {
                crmQueryService.clearCache();
            }
        } catch (Exception e) {
            org.slf4j.LoggerFactory.getLogger(SaleController.class)
                    .warn("Không thể đồng bộ SalesOrder từ updateAccessoryOrder {}: {}", order.getOrderCode(), e.getMessage());
        }

        return ResponseEntity.ok(ApiResponse.okWithMessage("Cập nhật hóa đơn phụ kiện thành công", Map.of("id", order.getId())));
    }

    private java.time.LocalDate calculateExpiryFromPeriod(java.time.LocalDate baseDate, String period) {
        if (baseDate == null) baseDate = java.time.LocalDate.now();
        return com.qkshop.tonkho.salesreport.SourceNormalizer.calculateWarrantyExpiry(baseDate, period);
    }

    @PutMapping("/repair-order/{orderId}")
    @PreAuthorize("hasRole('ADMIN') or hasAnyAuthority('ORDER_EDIT', 'SERVICE_REPAIR')")
    @org.springframework.transaction.annotation.Transactional(rollbackFor = Exception.class)
    public ResponseEntity<ApiResponse<Map<String, Object>>> updateRepairOrderWarranty(
            @PathVariable Long orderId,
            @RequestBody Map<String, Object> payload) {
        com.qkshop.tonkho.repair.RepairOrder order = repairOrderRepository.findById(orderId)
                .orElseThrow(() -> new IllegalArgumentException("Không tìm thấy phiếu sửa chữa ID: " + orderId));

        if (payload.containsKey("customerName")) {
            order.setCustomerName((String) payload.get("customerName"));
        }
        if (payload.containsKey("customerPhone")) {
            String rawPhone = (String) payload.get("customerPhone");
            if (rawPhone != null && !rawPhone.trim().isEmpty()) {
                String normalizedPhone = com.qkshop.tonkho.crm.PhoneNormalizer.normalize(rawPhone);
                if (normalizedPhone == null) {
                    throw new IllegalArgumentException("Số điện thoại không hợp lệ (Vui lòng nhập 10 chữ số, bắt đầu bằng 03, 05, 07, 08, 09)");
                }
                order.setCustomerPhone(normalizedPhone);
            } else {
                order.setCustomerPhone(rawPhone);
            }
        }
        if (payload.containsKey("deviceModel")) {
            order.setDeviceModel((String) payload.get("deviceModel"));
        }
        if (payload.containsKey("technicianName")) {
            order.setTechnicianName((String) payload.get("technicianName"));
        }
        if (payload.containsKey("note")) {
            order.setNote((String) payload.get("note"));
        }

        // Kiểm tra tính hợp lệ bảo hành: Nếu máy đã thu lại thì từ chối cập nhật thành gói bảo hành theo máy
        String deviceSerial = order.getDeviceSerial();
        boolean isReturned = false;
        if (deviceSerial != null && !deviceSerial.trim().isEmpty()) {
            Map<String, Object> eligibility = repairOrderService.checkWarrantyEligibility(deviceSerial.trim(), order.getCustomerPhone());
            isReturned = Boolean.TRUE.equals(eligibility.get("isReturned"));
        }

        if (payload.containsKey("intakeWarrantyType")) {
            String normalizedType = com.qkshop.tonkho.repair.RepairOrderService.normalizeIntakeWarrantyType(payload.get("intakeWarrantyType"));
            if (normalizedType != null) {
                if (isReturned && com.qkshop.tonkho.repair.RepairOrder.WARRANTY_TYPE_IN_WARRANTY.equals(normalizedType)) {
                    throw new IllegalArgumentException("Máy có số Serial " + deviceSerial
                            + " đã được shop thu lại về kho, gói bảo hành cũ đã bị hủy. Chỉ được phân loại là Hết hạn bảo hành (sửa chữa tính phí)!");
                }
                order.setIntakeWarrantyType(normalizedType);
            }
        }
        if (payload.containsKey("warrantyClassificationNote")) {
            order.setWarrantyClassificationNote((String) payload.get("warrantyClassificationNote"));
        }

        boolean isNonWarrantyIntake = !com.qkshop.tonkho.repair.RepairOrder.WARRANTY_TYPE_IN_WARRANTY.equals(
                com.qkshop.tonkho.repair.RepairOrderService.resolveEffectiveIntakeWarrantyType(order));

        // Cập nhật bảo hành cho từng item dịch vụ nếu có gửi lên
        if (payload.containsKey("items")) {
            List<Map<String, Object>> itemsReq = (List<Map<String, Object>>) payload.get("items");
            if (itemsReq != null && order.getItems() != null) {
                boolean isOrderCompleted = "COMPLETED".equalsIgnoreCase(order.getStatus());
                java.time.LocalDate baseDate = isOrderCompleted
                        ? (order.getCompletedAt() != null
                            ? order.getCompletedAt().toLocalDate()
                            : (order.getCreatedDate() != null ? order.getCreatedDate().toLocalDate() : java.time.LocalDate.now()))
                        : null;
                for (Map<String, Object> itReq : itemsReq) {
                    if (itReq.get("id") == null) continue;
                    Long itemId = Long.valueOf(itReq.get("id").toString());
                    for (com.qkshop.tonkho.repair.RepairOrderItem item : order.getItems()) {
                        if (item.getId().equals(itemId)) {
                            String newPeriod = null;
                            if (itReq.containsKey("warrantyPeriod")) {
                                newPeriod = (String) itReq.get("warrantyPeriod");
                                if (isReturned && newPeriod != null) {
                                    String lp = newPeriod.toLowerCase();
                                    if (lp.contains("theo bh") || lp.contains("bảo hành máy") || lp.contains("rma")) {
                                        throw new IllegalArgumentException("Từ chối tiếp nhận bảo hành: Máy có số Serial " + deviceSerial
                                                + " đã được shop thu lại về kho. Toàn bộ gói bảo hành của khách hàng trước đó đã BỊ HỦY. Cửa hàng chỉ tiếp nhận sửa chữa dịch vụ tính phí!");
                                    }
                                } else if (isNonWarrantyIntake && newPeriod != null) {
                                    String lp = newPeriod.toLowerCase();
                                    if (lp.contains("theo bh") || lp.contains("bảo hành máy")) {
                                        throw new IllegalArgumentException("Máy tiếp nhận thuộc diện Hết hạn bảo hành / Máy làm dịch vụ nên không thể chọn \"Theo BH máy (Còn hạn)\". Vui lòng chọn thời hạn bảo hành riêng cho dịch vụ/linh kiện!");
                                    }
                                }
                                item.setWarrantyPeriod(newPeriod);
                            }
                            if (itReq.containsKey("warrantyMonths")) {
                                Object wm = itReq.get("warrantyMonths");
                                if (wm != null && !wm.toString().trim().isEmpty()) {
                                    item.setWarrantyMonths(Integer.parseInt(wm.toString()));
                                }
                            }
                            if (!isOrderCompleted) {
                                item.setWarrantyExpiry(null);
                            } else if (itReq.containsKey("warrantyExpiry")) {
                                Object exp = itReq.get("warrantyExpiry");
                                if (exp != null && !exp.toString().trim().isEmpty()) {
                                    item.setWarrantyExpiry(java.time.LocalDate.parse(exp.toString().trim()));
                                } else {
                                    item.setWarrantyExpiry(com.qkshop.tonkho.repair.RepairOrderService.calculateItemWarrantyExpiry(
                                            baseDate,
                                            item.getWarrantyPeriod(),
                                            item.getWarrantyMonths() != null ? item.getWarrantyMonths() : 0));
                                }
                            } else if (newPeriod != null) {
                                item.setWarrantyExpiry(com.qkshop.tonkho.repair.RepairOrderService.calculateItemWarrantyExpiry(
                                        baseDate,
                                        newPeriod,
                                        item.getWarrantyMonths() != null ? item.getWarrantyMonths() : 0));
                            }
                            if (itReq.containsKey("note")) {
                                item.setNote((String) itReq.get("note"));
                            }
                            break;
                        }
                    }
                }
            }
        }

        com.qkshop.tonkho.repair.RepairOrder savedRepairOrder = repairOrderRepository.save(order);

        // Đồng bộ đầy đủ sang bảng SalesOrder (bảo hành, serial, model, kỹ thuật viên) và CRM
        try {
            orderDataSyncService.syncRepairOrderToSalesOrder(savedRepairOrder, true);
            if (crmQueryService != null) {
                crmQueryService.clearCache();
            }
        } catch (Exception e) {
            org.slf4j.LoggerFactory.getLogger(SaleController.class)
                    .warn("Không thể đồng bộ SalesOrder từ updateRepairOrderWarranty {}: {}", order.getOrderCode(), e.getMessage());
        }

        return ResponseEntity.ok(ApiResponse.okWithMessage("Cập nhật phiếu dịch vụ sửa chữa thành công", Map.of("id", order.getId())));
    }

    private Map<String, Object> mapActiveInventoryToWarrantyDetail(ActiveInventory ai) {
        Map<String, Object> map = new java.util.HashMap<>();
        map.put("id", ai.getId());
        map.put("cycleId", ai.getCycleId());
        map.put("serialKey", ai.getSerialKey());
        map.put("sourceModelText", ai.getSourceModelText());

        String customerName = "Máy đang trong kho (Chưa bán)";
        String customerPhone = "—";
        if (ai.getIntakeType() == com.qkshop.tonkho.intake.IntakeType.CUSTOMER_RETURN
                || ai.getIntakeType() == com.qkshop.tonkho.intake.IntakeType.CUSTOMER_BUYBACK) {
            java.util.Optional<ClosedCycle> lastCcOpt = closedCycleRepository.findTopBySerialKeyOrderByClosedAtDesc(ai.getSerialKey());
            if (lastCcOpt.isPresent() && lastCcOpt.get().getCustomerName() != null) {
                ClosedCycle lastCc = lastCcOpt.get();
                map.put("previousCustomerName", lastCc.getCustomerName());
                map.put("previousCustomerPhone", lastCc.getCustomerPhone());
                map.put("previousSaleDate", lastCc.getSaleDate());
                map.put("previousOrderCode", lastCc.getSourceReference());
                customerName = "Máy trong kho (Đã thu lại từ: " + lastCc.getCustomerName() + ")";
                customerPhone = lastCc.getCustomerPhone();
            } else {
                customerName = "Máy đang trong kho (Đã thu lại)";
            }
        }
        map.put("customerName", customerName);
        map.put("customerPhone", customerPhone);
        map.put("saleDate", null);
        map.put("closedAt", null);
        map.put("intakeAt", ai.getIntakeAt());
        map.put("readyAt", ai.getReadyAt());
        map.put("intakeType", ai.getIntakeType() != null ? ai.getIntakeType().name() : null);
        map.put("warrantyPeriod", ai.getWarrantyPeriod() != null ? ai.getWarrantyPeriod() : "Không BH");
        map.put("salePrice", ai.getSalePrice());
        map.put("discount", BigDecimal.ZERO);
        map.put("grossRevenue", ai.getSalePrice());
        map.put("paymentStatus", "TỒN KHO");
        map.put("warrantyExpiry", ai.getWarrantyExpiry());
        map.put("productFullName", ai.getSourceModelText());
        map.put("productSummary", ai.getConfig() != null ? com.qkshop.tonkho.catalog.CatalogService.ensureTouchInDisplayName(ai.getConfig()) : "");
        map.put("sourceReference", ai.getIntakeReference());
        map.put("closeReason", null);
        map.put("upgradeNote", null);
        LocalDateTime now = LocalDateTime.now();
        long storageDays = InventoryDurationHelper.calculateStorageDays(ai, now);
        long pausedDays = InventoryDurationHelper.calculateTotalPausedDays(ai, now);
        map.put("saleNote", ai.getNote());
        map.put("storageDays", storageDays);
        map.put("pausedDays", pausedDays);
        map.put("sellableDays", InventoryDurationHelper.calculateSellableDays(storageDays, pausedDays));
        map.put("salesperson", "Kho");
        map.put("isVoided", false);
        map.put("isInStock", true);
        map.put("isInStockNow", true);
        map.put("currentState", ai.getState() != null ? ai.getState().name() : "READY");
        map.put("currentInventoryState", ai.getState() != null ? ai.getState().name() : "READY");
        String stateDesc = (ai.getState() == CycleState.READY)
                ? "Đang tồn kho (Sẵn sàng bán)"
                : "Đang tồn kho (Chờ kiểm định)";
        map.put("currentMachineStateText", stateDesc);

        if (ai.getConfig() != null) {
            com.qkshop.tonkho.sale.SalesConfig cfg = ai.getConfig();
            map.put("configId", cfg.getConfigId());
            map.put("configDisplayName", com.qkshop.tonkho.catalog.CatalogService.ensureTouchInDisplayName(cfg));
            map.put("ramCode", cfg.getRamCode());
            map.put("ssdCode", cfg.getSsdCode());
            map.put("defaultSalePrice", cfg.getDefaultSalePrice());
            if (cfg.getVariant() != null) {
                com.qkshop.tonkho.catalog.VariantV2 var = cfg.getVariant();
                map.put("cpuCode", var.getCpuCode());
                map.put("gpuCode", var.getGpuCode());
                map.put("screenSize", var.getScreenSize());
                map.put("touchFlag", var.getTouchFlag());
            }
        }
        return map;
    }

    private List<Map<String, Object>> mapClosedCyclesBatch(List<ClosedCycle> list) {
        if (list == null || list.isEmpty()) {
            return new java.util.ArrayList<>();
        }
        java.util.Set<String> eventIds = list.stream()
                .map(ClosedCycle::getCloseEventId)
                .filter(java.util.Objects::nonNull)
                .collect(java.util.stream.Collectors.toSet());
        Map<String, String> actorByEventId = eventIds.isEmpty()
                ? java.util.Collections.emptyMap()
                : eventLogRepository.findByEventIdIn(eventIds).stream()
                        .filter(ev -> ev.getEventId() != null && ev.getActor() != null)
                        .collect(java.util.stream.Collectors.toMap(
                                com.qkshop.tonkho.log.EventLog::getEventId,
                                com.qkshop.tonkho.log.EventLog::getActor,
                                (a, b) -> a));

        java.util.List<String> serialKeys = list.stream()
                .map(ClosedCycle::getSerialKey)
                .filter(java.util.Objects::nonNull)
                .distinct()
                .collect(java.util.stream.Collectors.toList());
        Map<String, String> currentCycleBySerial = serialKeys.isEmpty()
                ? java.util.Collections.emptyMap()
                : serialRegistryRepository.findBySerialKeyIn(serialKeys).stream()
                        .filter(sr -> sr.getSerialKey() != null && sr.getCurrentCycleId() != null)
                        .collect(java.util.stream.Collectors.toMap(
                                com.qkshop.tonkho.machine.SerialRegistry::getSerialKey,
                                com.qkshop.tonkho.machine.SerialRegistry::getCurrentCycleId,
                                (a, b) -> a));

        Map<String, ActiveInventory> activeInvBySerial = serialKeys.isEmpty()
                ? java.util.Collections.emptyMap()
                : activeInventoryRepository.findBySerialKeyIn(serialKeys).stream()
                        .filter(ai -> ai.getSerialKey() != null)
                        .collect(java.util.stream.Collectors.toMap(
                                ActiveInventory::getSerialKey,
                                ai -> ai,
                                (a, b) -> a));

        java.util.List<String> cycleIds = list.stream()
                .map(ClosedCycle::getCycleId)
                .filter(java.util.Objects::nonNull)
                .distinct()
                .collect(java.util.stream.Collectors.toList());
        java.util.List<String> sourceRefs = list.stream()
                .map(ClosedCycle::getSourceReference)
                .filter(ref -> ref != null && !ref.isBlank())
                .distinct()
                .collect(java.util.stream.Collectors.toList());

        Map<String, com.qkshop.tonkho.salesreport.SalesOrder> salesOrderByKey = new java.util.HashMap<>();
        if (!cycleIds.isEmpty()) {
            salesOrderRepository.findMachineOrdersByMatchedCycleIdIn(cycleIds).forEach(so -> {
                if (so.getMatchedCycleId() != null) {
                    salesOrderByKey.putIfAbsent("CYC:" + so.getMatchedCycleId(), so);
                }
            });
        }
        if (!sourceRefs.isEmpty()) {
            salesOrderRepository.findByTransactionIdIn(sourceRefs).forEach(so -> {
                if (so.getTransactionId() != null
                        && (so.getOrderCategory() == null || "MACHINE".equalsIgnoreCase(so.getOrderCategory()))) {
                    salesOrderByKey.putIfAbsent("TXN:" + so.getTransactionId(), so);
                }
            });
        }

        List<Map<String, Object>> result = new java.util.ArrayList<>(list.size());
        for (ClosedCycle cc : list) {
            result.add(mapClosedCycleToDetail(cc, actorByEventId, currentCycleBySerial, activeInvBySerial, salesOrderByKey));
        }
        return result;
    }

    private Map<String, Object> mapClosedCycleToDetail(ClosedCycle cc) {
        return mapClosedCycleToDetail(cc, null, null, null, null);
    }

    private Map<String, Object> mapClosedCycleToDetail(
            ClosedCycle cc,
            Map<String, String> actorByEventId,
            Map<String, String> currentCycleBySerial,
            Map<String, ActiveInventory> activeInvBySerial,
            Map<String, com.qkshop.tonkho.salesreport.SalesOrder> salesOrderByKey) {
        com.qkshop.tonkho.salesreport.SalesOrder linkedSo = null;
        if (salesOrderByKey != null) {
            if (cc.getCycleId() != null) {
                linkedSo = salesOrderByKey.get("CYC:" + cc.getCycleId());
            }
            if (linkedSo == null && cc.getSourceReference() != null) {
                linkedSo = salesOrderByKey.get("TXN:" + cc.getSourceReference());
            }
        } else {
            linkedSo = orderDataSyncService.resolveMatchingSalesOrder(cc).orElse(null);
        }

        Map<String, Object> map = new java.util.HashMap<>();
        map.put("id", cc.getId());
        map.put("cycleId", cc.getCycleId());
        map.put("serialKey", cc.getSerialKey());
        map.put("sourceModelText", cc.getSourceModelText());
        map.put("customerName", hasText(cc.getCustomerName()) ? cc.getCustomerName() : (linkedSo != null ? linkedSo.getCustomerName() : null));
        map.put("customerPhone", hasText(cc.getCustomerPhone()) ? cc.getCustomerPhone() : (linkedSo != null ? linkedSo.getCustomerPhone() : null));
        LocalDateTime resolvedSaleDate = cc.getSaleDate() != null ? cc.getSaleDate()
                : (linkedSo != null && linkedSo.getSaleDate() != null ? linkedSo.getSaleDate() : cc.getClosedAt());
        map.put("saleDate", resolvedSaleDate);
        map.put("closedAt", cc.getClosedAt());
        map.put("intakeAt", cc.getIntakeAt());
        map.put("readyAt", cc.getReadyAt());
        map.put("intakeType", cc.getIntakeType() != null ? cc.getIntakeType().name() : null);
        map.put("warrantyPeriod", hasText(cc.getWarrantyPeriod()) ? cc.getWarrantyPeriod() : (linkedSo != null ? linkedSo.getWarrantyPeriod() : null));
        map.put("warrantyExpiry", cc.getWarrantyExpiry() != null ? cc.getWarrantyExpiry() : (linkedSo != null ? linkedSo.getWarrantyExpiry() : null));
        map.put("salePrice", cc.getSalePriceSnapshot() != null ? cc.getSalePriceSnapshot() : (linkedSo != null ? linkedSo.getNetRevenue() : null));
        map.put("discount", cc.getDiscount() != null ? cc.getDiscount() : (linkedSo != null ? linkedSo.getDiscount() : null));
        map.put("grossRevenue", cc.getGrossRevenue() != null ? cc.getGrossRevenue() : (linkedSo != null ? linkedSo.getGrossRevenue() : null));
        map.put("paymentStatus", hasText(cc.getPaymentStatus()) ? cc.getPaymentStatus() : (linkedSo != null ? linkedSo.getPaymentStatus() : null));
        map.put("productFullName", hasText(cc.getProductFullName()) ? cc.getProductFullName() : (linkedSo != null ? linkedSo.getProductName() : null));
        map.put("productSummary", hasText(cc.getProductSummary()) ? cc.getProductSummary() : (linkedSo != null ? linkedSo.getConfigSummary() : null));
        String resolvedRef = hasText(cc.getSourceReference()) ? cc.getSourceReference() : (linkedSo != null ? linkedSo.getTransactionId() : null);
        map.put("sourceReference", resolvedRef);
        map.put("orderCode", resolvedRef);
        map.put("closeReason", cc.getCloseReason());
        map.put("upgradeNote", cc.getUpgradeNote());
        map.put("chargerName", hasText(cc.getChargerName()) ? cc.getChargerName() : (linkedSo != null ? linkedSo.getChargerName() : null));
        map.put("chargerSku", hasText(cc.getChargerSku()) ? cc.getChargerSku() : (linkedSo != null ? linkedSo.getChargerSku() : null));
        long storageDays = InventoryDurationHelper.calculateStorageDays(cc);
        long pausedDays = InventoryDurationHelper.calculateTotalPausedDays(cc);
        map.put("saleNote", hasText(cc.getSaleNote()) ? cc.getSaleNote() : (linkedSo != null ? linkedSo.getNote() : null));
        map.put("storageDays", storageDays);
        map.put("pausedDays", pausedDays);
        map.put("sellableDays", InventoryDurationHelper.calculateSellableDays(storageDays, pausedDays));

        String salesperson = (linkedSo != null && hasText(linkedSo.getSalesperson())) ? linkedSo.getSalesperson() : null;
        if (!hasText(salesperson) && cc.getCloseEventId() != null) {
            if (actorByEventId != null) {
                salesperson = actorByEventId.get(cc.getCloseEventId());
            } else {
                java.util.Optional<com.qkshop.tonkho.log.EventLog> eventOpt = eventLogRepository.findByEventId(cc.getCloseEventId());
                if (eventOpt.isPresent() && eventOpt.get().getActor() != null) {
                    salesperson = eventOpt.get().getActor();
                }
            }
        }
        if (!hasText(salesperson) || "SYSTEM".equalsIgnoreCase(salesperson) || "Không rõ".equalsIgnoreCase(salesperson)) {
            if (hasText(cc.getClosedBy())) {
                salesperson = cc.getClosedBy();
            } else {
                salesperson = "Không rõ";
            }
        }
        map.put("salesperson", salesperson);
        if (linkedSo != null) {
            map.put("salesOrderId", linkedSo.getId());
            map.put("crmCustomerId", linkedSo.getCrmCustomerId());
            map.put("customerType", linkedSo.getCustomerType());
            map.put("isStudent", linkedSo.getIsStudent());
            map.put("firstSource", linkedSo.getFirstSource());
            map.put("lastSource", linkedSo.getLastSource());
            map.put("normalizedSource", linkedSo.getNormalizedSource());
            map.put("careStatus", linkedSo.getCareStatus());
        }

        boolean isCustomerReturn = cc.getCloseType() == com.qkshop.tonkho.core.enums.CloseType.CUSTOMER_RETURN;
        boolean isVoided = isCustomerReturn;

        String currentCycle = null;
        if (currentCycleBySerial != null) {
            currentCycle = currentCycleBySerial.get(cc.getSerialKey());
        } else if (serialRegistryRepository != null) {
            java.util.Optional<com.qkshop.tonkho.machine.SerialRegistry> regOpt = serialRegistryRepository.findBySerialKey(cc.getSerialKey());
            if (regOpt.isPresent()) {
                currentCycle = regOpt.get().getCurrentCycleId();
            }
        }
        if (currentCycle != null && !currentCycle.equals(cc.getCycleId())) {
            isVoided = true;
        }

        ActiveInventory ai = activeInvBySerial != null ? activeInvBySerial.get(cc.getSerialKey()) : null;
        if (ai == null && activeInventoryRepository != null) {
            ai = activeInventoryRepository.findBySerialKey(cc.getSerialKey()).orElse(null);
        }

        if (ai != null) {
            isVoided = true;
            map.put("isInStockNow", true);
            map.put("currentInventoryState", ai.getState() != null ? ai.getState().name() : null);
            map.put("currentCycleId", ai.getCycleId());
            String stateDesc = (ai.getState() == CycleState.READY)
                    ? "Đang tồn kho (Sẵn sàng bán)"
                    : "Đang tồn kho (Chờ kiểm định)";
            map.put("currentMachineStateText", stateDesc);
        } else if (currentCycle != null && !currentCycle.equals(cc.getCycleId())) {
            map.put("isInStockNow", false);
            map.put("currentCycleId", currentCycle);
            map.put("currentMachineStateText", "Đã xuất bán chu kỳ mới (" + currentCycle + ")");
        } else {
            map.put("isInStockNow", false);
            map.put("currentCycleId", cc.getCycleId());
            map.put("currentMachineStateText", isCustomerReturn ? "Đã thu lại / Khách trả máy" : "Đã xuất bán cho khách");
        }

        map.put("isVoided", isVoided);
        map.put("closeType", cc.getCloseType() != null ? cc.getCloseType().name() : "SALE");
        map.put("closeTypeName", isCustomerReturn ? "Khách đổi trả" : "Bán hàng");
        map.put("isShipping", Boolean.TRUE.equals(cc.getIsShipping()));
        map.put("isDelivered", Boolean.TRUE.equals(cc.getIsDelivered()));
        map.put("deliveryDate", cc.getDeliveryDate());
        map.put("shippingCarrier", cc.getShippingCarrier());
        map.put("trackingCode", cc.getTrackingCode());
        map.put("shippingAddress", cc.getShippingAddress());
        map.put("depositAmount", cc.getDepositAmount());
        map.put("codAmount", cc.getCodAmount());

        if (isVoided) {
            map.put("warrantyCancelled", true);
            map.put("isWarrantyEligible", false);
            map.put("warrantyExpiry", null);
            map.put("warrantyPeriod", "Đã hủy (Đã thu lại máy)");
            map.put("warrantyStatus", "VOIDED");
            map.put("warrantyStatusText", "Đã hủy bảo hành (Đã thu máy)");
            map.put("warrantyDenialReason", "Máy đã được shop thu lại về kho. Toàn bộ chính sách và quyền lợi bảo hành cho khách hàng này đã chấm dứt.");
        } else {
            map.put("warrantyCancelled", false);
            map.put("isWarrantyEligible", true);
            map.put("warrantyStatus", "ACTIVE");
            map.put("warrantyStatusText", "Đang áp dụng bảo hành");
            map.put("warrantyDenialReason", null);
        }

        String configInfo = "";
        if (cc.getConfig() != null) {
            com.qkshop.tonkho.sale.SalesConfig cfg = cc.getConfig();
            configInfo = com.qkshop.tonkho.catalog.CatalogService.ensureTouchInDisplayName(cfg);
            map.put("configId", cfg.getConfigId());
            map.put("configDisplayName", configInfo);
            map.put("ramCode", cfg.getRamCode());
            map.put("ssdCode", cfg.getSsdCode());
            map.put("defaultSalePrice", cfg.getDefaultSalePrice());

            if (cfg.getVariant() != null) {
                com.qkshop.tonkho.catalog.VariantV2 var = cfg.getVariant();
                map.put("cpuCode", var.getCpuCode());
                map.put("gpuCode", var.getGpuCode());
                map.put("screenSize", var.getScreenSize());
                map.put("touchFlag", var.getTouchFlag());
                map.put("variantName", var.getVariantName());

                if (var.getPlatform() != null) {
                    com.qkshop.tonkho.catalog.Platform pf = var.getPlatform();
                    map.put("platformCode", pf.getPlatformCode());
                    map.put("platformDisplayName", pf.getDisplayName());

                    if (pf.getModelLine() != null) {
                        com.qkshop.tonkho.catalog.ModelLine ml = pf.getModelLine();
                        map.put("modelLineName", ml.getModelLineName());
                        map.put("segmentCode", ml.getSegmentCode() != null ? ml.getSegmentCode().name() : null);

                        if (ml.getBrand() != null) {
                            map.put("brandName", ml.getBrand().getBrandName());
                        }
                    }
                }
            }
        }
        if (cc.getUpgradeNote() != null && !cc.getUpgradeNote().isEmpty()) {
            configInfo += " (Nâng cấp: " + cc.getUpgradeNote() + ")";
        }
        map.put("configInfo", configInfo.isEmpty() ? "Không rõ cấu hình" : configInfo);

        return map;
    }

    private Map<String, Object> mapLegacyMachineSalesOrder(com.qkshop.tonkho.salesreport.SalesOrder so) {
        Map<String, Object> map = new java.util.HashMap<>();
        String statusLower = so.getOrderStatus() != null ? so.getOrderStatus().toLowerCase() : "";
        boolean isReturned = statusLower.contains("trả") || statusLower.contains("hủy") || statusLower.contains("huỷ");
        String firstSerial = so.getSerialKeys();
        if (firstSerial != null && firstSerial.contains(",")) {
            firstSerial = firstSerial.split(",")[0].trim();
        }
        ActiveInventory ai = hasText(firstSerial)
                ? activeInventoryRepository.findBySerialKey(firstSerial.trim()).orElse(null)
                : null;
        boolean isVoided = isReturned || ai != null;

        map.put("id", so.getId());
        map.put("salesOrderId", so.getId());
        map.put("crmCustomerId", so.getCrmCustomerId());
        map.put("cycleId", so.getMatchedCycleId() != null ? so.getMatchedCycleId() : so.getTransactionId());
        map.put("serialKey", so.getSerialKeys());
        map.put("sourceModelText", hasText(so.getModelName()) ? so.getModelName() : so.getProductName());
        map.put("customerName", so.getCustomerName());
        map.put("customerPhone", so.getCustomerPhone());
        map.put("saleDate", so.getSaleDate());
        map.put("closedAt", so.getSaleDate());
        map.put("warrantyPeriod", isVoided ? "Đã hủy (Đã thu lại máy)" : so.getWarrantyPeriod());
        map.put("warrantyExpiry", isVoided ? null : so.getWarrantyExpiry());
        map.put("salePrice", so.getNetRevenue());
        map.put("discount", so.getDiscount());
        map.put("grossRevenue", so.getGrossRevenue());
        map.put("paymentStatus", so.getPaymentStatus());
        map.put("productFullName", so.getProductName());
        map.put("productSummary", so.getConfigSummary());
        map.put("configInfo", hasText(so.getConfigSummary()) ? so.getConfigSummary() : so.getProductName());
        map.put("sourceReference", so.getTransactionId());
        map.put("orderCode", so.getTransactionId());
        map.put("chargerName", so.getChargerName());
        map.put("chargerSku", so.getChargerSku());
        map.put("saleNote", so.getNote());
        map.put("salesperson", hasText(so.getSalesperson()) ? so.getSalesperson() : "Không rõ");
        map.put("customerType", so.getCustomerType());
        map.put("isStudent", so.getIsStudent());
        map.put("firstSource", so.getFirstSource());
        map.put("lastSource", so.getLastSource());
        map.put("normalizedSource", so.getNormalizedSource());
        map.put("careStatus", so.getCareStatus());
        map.put("brandName", so.getBrand());
        map.put("modelLineName", so.getModelName());
        map.put("segmentCode", so.getSegment());
        map.put("isShipping", Boolean.TRUE.equals(so.getIsShipping()));
        map.put("isDelivered", Boolean.TRUE.equals(so.getIsDelivered()));
        map.put("deliveryDate", so.getDeliveryDate());
        map.put("shippingCarrier", so.getShippingCarrier());
        map.put("trackingCode", so.getTrackingCode());
        map.put("shippingAddress", so.getShippingAddress());
        map.put("depositAmount", so.getDepositAmount());
        map.put("codAmount", so.getCodAmount());
        map.put("closeType", isReturned ? "CUSTOMER_RETURN" : "SALE");
        map.put("closeTypeName", isReturned ? "Khách đổi trả" : "Bán hàng");
        map.put("isVoided", isVoided);
        map.put("warrantyCancelled", isVoided);
        map.put("isWarrantyEligible", !isVoided);
        map.put("warrantyStatus", isVoided ? "VOIDED" : "ACTIVE");
        map.put("warrantyStatusText", isVoided ? "Đã hủy bảo hành (Đã thu máy)" : "Đang áp dụng bảo hành");
        map.put("isInStockNow", ai != null);
        map.put("currentMachineStateText", ai != null ? "Đang tồn kho" : (isReturned ? "Đã thu lại / Khách trả máy" : "Đã xuất bán cho khách"));
        map.put("fromSalesOrderOnly", true);
        return map;
    }

    private boolean hasText(String s) {
        return s != null && !s.isBlank();
    }

    private BigDecimal resolveTotalOrderValueForShipping(ClosedCycle cc) {
        BigDecimal machineNet = cc.getSalePriceSnapshot() != null ? cc.getSalePriceSnapshot() : BigDecimal.ZERO;
        BigDecimal bundledAccPaid = BigDecimal.ZERO;
        if (cc.getCycleId() != null) {
            for (String pkCode : com.qkshop.tonkho.salesreport.OrderDataSyncService.resolveBundledAccessoryCodes(cc.getCycleId())) {
                var optAcc = accessoryOrderRepository.findByOrderCode(pkCode);
                if (optAcc.isPresent()) {
                    var accOrder = optAcc.get();
                    if (!"RETURNED".equalsIgnoreCase(accOrder.getStatus())
                            && !"CANCELLED".equalsIgnoreCase(accOrder.getStatus())
                            && accOrder.getFinalAmount() != null
                            && accOrder.getFinalAmount().compareTo(BigDecimal.ZERO) > 0) {
                        bundledAccPaid = bundledAccPaid.add(accOrder.getFinalAmount());
                    }
                    break;
                }
            }
        }
        return machineNet.add(bundledAccPaid);
    }

    private BigDecimal parseNonNegativeMoney(Object raw, String fieldLabel) {
        if (raw == null) return BigDecimal.ZERO;
        String str = raw.toString().trim();
        if (str.isEmpty()) return BigDecimal.ZERO;
        if (str.startsWith("-")) {
            throw new IllegalArgumentException(fieldLabel + " không được là số âm");
        }
        String clean = str.replaceAll("[^0-9.]", "");
        if (clean.isEmpty()) return BigDecimal.ZERO;
        try {
            BigDecimal val = new BigDecimal(clean);
            if (val.compareTo(BigDecimal.ZERO) < 0) {
                throw new IllegalArgumentException(fieldLabel + " không được là số âm");
            }
            return val;
        } catch (NumberFormatException e) {
            throw new IllegalArgumentException(fieldLabel + " không đúng định dạng số");
        }
    }
}
