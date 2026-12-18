package com.qkshop.tonkho.intake;

import com.qkshop.tonkho.inspection.InspectionService;
import com.qkshop.tonkho.sync.IdempotencyService;
import com.qkshop.tonkho.catalog.CatalogService;
import com.qkshop.tonkho.machine.SerialRegistryRepository;
import com.qkshop.tonkho.log.EventLogRepository;
import com.qkshop.tonkho.inventory.ActiveInventoryRepository;
import com.qkshop.tonkho.inventory.ClosedCycle;
import com.qkshop.tonkho.inventory.ClosedCycleRepository;
import com.qkshop.tonkho.core.enums.CloseType;
import com.qkshop.tonkho.core.enums.SourceType;
import com.qkshop.tonkho.core.enums.SegmentCode;
import com.qkshop.tonkho.inspection.InspectionRequestType;
import com.qkshop.tonkho.core.enums.EventType;
import com.qkshop.tonkho.inventory.CycleState;
import com.qkshop.tonkho.catalog.VariantV2;
import com.qkshop.tonkho.machine.SerialRegistry;
import com.qkshop.tonkho.sale.SalesConfig;
import com.qkshop.tonkho.catalog.Platform;
import com.qkshop.tonkho.catalog.ModelLine;
import com.qkshop.tonkho.log.EventLog;
import com.qkshop.tonkho.sync.CommandLedger;
import com.qkshop.tonkho.catalog.Brand;
import com.qkshop.tonkho.inventory.ActiveInventory;
import com.qkshop.tonkho.machine.dto.BulkMachineImportRequest;
import com.qkshop.tonkho.machine.dto.MachineImportRequest;
import com.qkshop.tonkho.salesreport.OrderDataSyncService;
import com.qkshop.tonkho.salesreport.SalesOrder;
import com.qkshop.tonkho.salesreport.SalesOrderRepository;

import com.fasterxml.jackson.databind.ObjectMapper;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.time.LocalDateTime;

/**
 * Service xử lý Nhập máy theo Blueprint §4.7 và §7.
 * Nguồn dữ liệu DUY NHẤT: active_inventory (V2). Không còn ghi V1 (machines).
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class IntakeService {

    private final IdempotencyService idempotencyService;
    private final CatalogService catalogService;
    private final SerialRegistryRepository serialRegistryRepo;
    private final ActiveInventoryRepository activeInventoryRepo;
    private final ClosedCycleRepository closedCycleRepo;
    private final SalesOrderRepository salesOrderRepo;
    private final OrderDataSyncService orderDataSyncService;
    private final EventLogRepository eventLogRepo;
    private final ObjectMapper objectMapper;
    private final InspectionService inspectionService;
    private final PlatformTransactionManager transactionManager;
    private final com.qkshop.tonkho.accessory.AccessoryOrderRepository accessoryOrderRepo;
    private final com.qkshop.tonkho.accessory.AccessoryRepository accessoryRepo;
    private final com.qkshop.tonkho.accessory.AccessoryHistoryRepository accessoryHistoryRepo;
    private final com.qkshop.tonkho.part.PartRepository partRepo;
    private final com.qkshop.tonkho.part.PartHistoryRepository partHistoryRepo;

    /**
     * Nhập một máy mới.
     * Kiểm tra idempotency, validate khóa ngoại và serial.
     */
    @Transactional(rollbackFor = Exception.class)
    public ActiveInventory createInventoryCycle(MachineImportRequest payload, String requestId, String actor) {
        // 1. Idempotency check
        Optional<CommandLedger> existingCommand = idempotencyService.checkAndGet(requestId);
        if (existingCommand.isPresent()) {
            if (!idempotencyService.payloadMatches(existingCommand.get(), payload)) {
                throw new IllegalArgumentException("IDEMPOTENCY_CONFLICT: Request ID đã được dùng cho payload khác");
            }
            try {
                String resultJson = existingCommand.get().getResultData();
                ActiveInventory result = objectMapper.readValue(resultJson, ActiveInventory.class);
                return result;
            } catch (Exception e) {
                log.error("Lỗi parse idempotent result", e);
            }
        }

        try {
            // 2. Validate Serial
            String serialKey = SerialRegistry.normalizeSerialKey(payload.getSerial());
            if (serialKey == null || serialKey.isEmpty()) {
                throw new IllegalArgumentException("Serial không hợp lệ");
            }
            if (activeInventoryRepo.existsBySerialKey(serialKey)) {
                throw new IllegalArgumentException("Serial đang có một vòng tồn mở (đã trong kho)");
            }

            // 3. Resolve Catalog
            Brand brand = catalogService.findOrCreateBrand(payload.getBrand());
            SegmentCode segmentCode = SegmentCode.OFFICE;
            if (payload.getSegment() != null && !payload.getSegment().trim().isEmpty()) {
                String segStr = payload.getSegment().trim().toUpperCase();
                if (segStr.contains("VĂN PHÒNG") || segStr.equals("OFFICE")) segmentCode = SegmentCode.OFFICE;
                else if (segStr.contains("GAMING")) segmentCode = SegmentCode.GAMING;
                else if (segStr.contains("MÁY TRẠM") || segStr.contains("WORKSTATION") || segStr.contains("ĐỒ HỌA")) segmentCode = SegmentCode.WORKSTATION;
                else if (segStr.contains("MACBOOK")) segmentCode = SegmentCode.MACBOOK;
                else {
                    try { segmentCode = SegmentCode.valueOf(segStr); } catch (Exception e) {}
                }
            }
            ModelLine modelLine = catalogService.findOrCreateModelLine(brand, payload.getProductLine(), segmentCode);
            Platform platform = catalogService.findOrCreatePlatform(modelLine, payload.getModelFull());
            VariantV2 variant = catalogService.findOrCreateVariant(platform, payload.getCpu(), payload.getGpu(), payload.getTouchscreen(), payload.getScreenSize());
            SalesConfig config = catalogService.findOrCreateConfig(variant, payload.getRam(), payload.getSsd());

            // 4. Update/Create Serial Registry
            SerialRegistry registry = serialRegistryRepo.findBySerialKey(serialKey)
                    .orElseGet(() -> SerialRegistry.builder()
                            .serialKey(serialKey)
                            .serialDisplay(payload.getSerial().trim())
                            .brandId(brand.getBrandId())
                            .build());

            String cycleId = "CYC-" + System.currentTimeMillis() + "-" + UUID.randomUUID().toString().substring(0, 8);
            CycleState initialState = CycleState.NEEDS_INSPECTION;
            LocalDateTime readyAt = null;

            if (payload.getInitialStatus() != null) {
                String statusStr = payload.getInitialStatus().trim().toUpperCase();
                if (statusStr.equals("SẴN SÀNG BÁN") || statusStr.equals("SAN_SANG_BAN") || statusStr.equals("READY")) {
                    initialState = CycleState.READY;
                    readyAt = LocalDateTime.now();
                }
            }

            // Resolve IntakeType từ string input
            IntakeType intakeType = IntakeType.PURCHASE;
            if (payload.getImportType() != null) {
                switch (payload.getImportType().trim().toUpperCase()) {
                    case "MUA/NHẬP HÀNG", "MUA NHẬP HÀNG", "MUA_NHAP_HANG", "PURCHASE" -> intakeType = IntakeType.PURCHASE;
                    case "KHÁCH ĐỔI/TRẢ", "KHACH_DOI_TRA", "CUSTOMER_RETURN" -> intakeType = IntakeType.CUSTOMER_RETURN;
                    case "THU LẠI CỦA KHÁCH", "THU_LAI_CUA_KHACH", "CUSTOMER_BUYBACK", "KHÁCH BÁN LẠI" -> intakeType = IntakeType.CUSTOMER_BUYBACK;
                    case "TỒN ĐẦU KỲ", "TON_DAU_KY", "OPENING_BALANCE" -> intakeType = IntakeType.OPENING_BALANCE;
                    default -> {
                        try { intakeType = IntakeType.valueOf(payload.getImportType().trim()); }
                        catch (Exception e) { intakeType = IntakeType.PURCHASE; }
                    }
                }
            }

            // Validate logic: Nếu máy đã có trong hệ thống và đã CLOSED, chỉ được phép Thu lại hoặc Đổi trả
            if (registry.getId() != null && registry.getCurrentState() == CycleState.CLOSED) {
                if (intakeType == IntakeType.PURCHASE || intakeType == IntakeType.OPENING_BALANCE) {
                    throw new IllegalArgumentException("Máy có số Serial này đã từng được bán/xuất kho. Vui lòng chọn nghiệp vụ nhập là 'Khách đổi/trả' hoặc 'Thu lại của khách' để nhập lại kho.");
                }
            }

            // Nếu là Khách đổi/trả (CUSTOMER_RETURN) hoặc Thu mua lại từ khách (CUSTOMER_BUYBACK), đồng bộ chu kỳ đóng gần nhất & hủy bảo hành đơn cũ
            if (intakeType == IntakeType.CUSTOMER_RETURN || intakeType == IntakeType.CUSTOMER_BUYBACK) {
                reconcileCustomerReturn(serialKey, cycleId, intakeType);
            }

            registry.setCurrentCycleId(cycleId);
            registry.setCurrentConfig(config);
            registry.setCurrentState(initialState);
            registry = serialRegistryRepo.save(registry);

            LocalDateTime now = LocalDateTime.now();
            LocalDateTime intakeAt = now;
            if (payload.getImportDate() != null && !payload.getImportDate().trim().isEmpty()) {
                String rawDate = payload.getImportDate().trim();
                java.time.LocalDate parsedDate = null;
                try {
                    parsedDate = java.time.LocalDate.parse(rawDate);
                } catch (Exception e1) {
                    try {
                        parsedDate = java.time.LocalDate.parse(rawDate, java.time.format.DateTimeFormatter.ofPattern("d/M/yyyy"));
                    } catch (Exception e2) {
                        log.warn("Invalid importDate format: {}", payload.getImportDate());
                    }
                }
                if (parsedDate != null && !parsedDate.equals(now.toLocalDate())) {
                    intakeAt = parsedDate.atStartOfDay();
                }
            }

            String wp = payload.getWarrantyPeriod() != null ? payload.getWarrantyPeriod().trim() : null;
            java.time.LocalDate fixedCompanyExpiry = payload.getWarrantyExpiry();
            if (fixedCompanyExpiry == null) {
                fixedCompanyExpiry = com.qkshop.tonkho.salesreport.SourceNormalizer.extractSpecificDate(wp);
            }

            BigDecimal initialSalePrice = payload.getPrice();
            if ((initialSalePrice == null || initialSalePrice.compareTo(BigDecimal.ZERO) <= 0)
                    && config != null && config.getDefaultSalePrice() != null
                    && config.getDefaultSalePrice().compareTo(BigDecimal.ZERO) > 0) {
                initialSalePrice = config.getDefaultSalePrice();
            }

            String resolvedBatchId = (payload.getBatchId() != null && !payload.getBatchId().trim().isEmpty())
                    ? payload.getBatchId().trim()
                    : null;
            if (resolvedBatchId != null && resolvedBatchId.length() > 50) {
                resolvedBatchId = resolvedBatchId.substring(0, 50);
            }

            ActiveInventory inventory = ActiveInventory.builder()
                    .cycleId(cycleId)
                    .serialKey(serialKey)
                    .config(config)
                    .sourceModelText(catalogService.cleanModelString(payload.getModelFull()))
                    .intakeType(intakeType)
                    .intakeAt(intakeAt)
                    .state(initialState)
                    .readyAt(readyAt)
                    .lastPausedAt(initialState == CycleState.NEEDS_INSPECTION ? intakeAt : null)
                    .salePrice(initialSalePrice)
                    .note(payload.getNotes())
                    .warrantyPeriod(wp)
                    .warrantyExpiry(fixedCompanyExpiry)
                    .batchId(resolvedBatchId)
                    .build();
            inventory = activeInventoryRepo.save(inventory);

            // Tự động tạo yêu cầu kiểm tra
            if (initialState == CycleState.NEEDS_INSPECTION) {
                InspectionRequestType reqType = InspectionRequestType.INITIAL;
                if (intakeType == IntakeType.CUSTOMER_RETURN || intakeType == IntakeType.CUSTOMER_BUYBACK) {
                    reqType = InspectionRequestType.CUSTOMER_RETURN;
                }
                inspectionService.createInspectionRequest(cycleId, reqType, intakeAt);
            }

            // 6. Ghi Event Log
            EventLog event = EventLog.builder()
                    .eventId("EVT-" + System.currentTimeMillis() + "-" + UUID.randomUUID().toString().substring(0, 8))
                    .idempotencyKey(requestId)
                    .eventType(EventType.INTAKE_CREATED)
                    .entityType("ACTIVE_INVENTORY")
                    .entityId(cycleId)
                    .serialKey(serialKey)
                    .cycleId(cycleId)
                    .afterSnapshot(objectMapper.writeValueAsString(inventory))
                    .sourceType(SourceType.WEB_APP)
                    .actor(actor)
                    .build();
            eventLogRepo.save(event);

            registry.setLastEventId(event.getEventId());
            serialRegistryRepo.save(registry);

            // 7. Ghi nhận Idempotency
            idempotencyService.recordSuccess(requestId, "INTAKE_SINGLE", payload, objectMapper.writeValueAsString(inventory), actor);

            return inventory;
        } catch (IllegalArgumentException e) {
            idempotencyService.recordFailure(requestId, "INTAKE_SINGLE", payload, e.getMessage(), actor);
            throw e;
        } catch (Exception e) {
            idempotencyService.recordFailure(requestId, "INTAKE_SINGLE", payload, e.getMessage(), actor);
            throw new RuntimeException("Nhập máy thất bại: " + e.getMessage(), e);
        }
    }

    private void reconcileCustomerReturn(String serialKey, String newCycleId, IntakeType intakeType) {
        if (closedCycleRepo == null) return;
        try {
            ClosedCycle closedCycle = closedCycleRepo.findTopBySerialKeyOrderByClosedAtDesc(serialKey)
                    .orElseGet(() -> closedCycleRepo.findBySerialKeyOrderByClosedAtDesc(serialKey).stream()
                            .findFirst()
                            .orElse(null));

            // Hoàn kho phụ kiện quà tặng kèm máy trước khi đồng bộ sổ cái
            if (closedCycle != null && closedCycle.getCycleId() != null) {
                if (accessoryOrderRepo != null && accessoryRepo != null && accessoryHistoryRepo != null) {
                    for (String accOrderCode : OrderDataSyncService.resolveBundledAccessoryCodes(closedCycle.getCycleId())) {
                        accessoryOrderRepo.findByOrderCode(accOrderCode).ifPresent(ao -> {
                            if (!"RETURNED".equalsIgnoreCase(ao.getStatus()) && !"CANCELLED".equalsIgnoreCase(ao.getStatus())) {
                                ao.setStatus("RETURNED");
                                accessoryOrderRepo.save(ao);
                                if (ao.getItems() != null) {
                                    for (com.qkshop.tonkho.accessory.AccessoryOrderItem item : ao.getItems()) {
                                        boolean isExternal = item.getAccessoryId() == null
                                                || com.qkshop.tonkho.accessory.AccessoryService.EXTERNAL_ACCESSORY_SKU.equalsIgnoreCase(item.getSku());
                                        if (!isExternal && item.getSku() != null && item.getQuantity() != null && item.getQuantity() > 0) {
                                            accessoryRepo.findBySku(item.getSku()).ifPresent(acc -> {
                                                acc.setQuantity(acc.getQuantity() + item.getQuantity());
                                                accessoryRepo.save(acc);
                                                com.qkshop.tonkho.accessory.AccessoryHistory restHist = new com.qkshop.tonkho.accessory.AccessoryHistory();
                                                restHist.setSku(acc.getSku());
                                                restHist.setName(acc.getName());
                                                restHist.setQuantity(item.getQuantity());
                                                restHist.setPrice(item.getPrice());
                                                restHist.setAction("RETURN");
                                                restHist.setCustomerName(closedCycle.getCustomerName());
                                                restHist.setCustomerPhone(closedCycle.getCustomerPhone());
                                                restHist.setNote("Hoàn kho do khách trả máy chu kỳ " + closedCycle.getCycleId() + " (" + accOrderCode + ")");
                                                accessoryHistoryRepo.save(restHist);
                                            });
                                        }
                                    }
                                }
                            }
                        });
                    }
                }
            }

            if (closedCycle != null) {
                closedCycle.setCloseType(CloseType.CUSTOMER_RETURN);
                String reason = (intakeType == IntakeType.CUSTOMER_BUYBACK)
                        ? "Shop thu mua lại máy từ khách - nhập lại kho với chu kỳ " + newCycleId
                        : "Khách đổi/trả máy - nhập lại kho với chu kỳ " + newCycleId;
                closedCycle.setCloseReason(reason);
                closedCycle.setWarrantyExpiry(null);
                closedCycle.setWarrantyPeriod("Đã hủy (Đã thu lại máy)");
                closedCycle.setSaleNote((closedCycle.getSaleNote() != null ? closedCycle.getSaleNote() + " | " : "") + reason);
                ClosedCycle savedCc = closedCycleRepo.save(closedCycle);
                if (orderDataSyncService != null) {
                    orderDataSyncService.syncClosedCycleToSalesOrder(savedCc);
                }
            } else if (salesOrderRepo != null) {
                salesOrderRepo.findBySerialKeysContaining(serialKey).stream()
                        .filter(s -> s.getOrderCategory() == null || "MACHINE".equalsIgnoreCase(s.getOrderCategory()))
                        .filter(s -> s.getTransactionId() == null || !s.getTransactionId().startsWith("PK-KEM-"))
                        .max(Comparator.comparing(
                                (SalesOrder s) -> s.getSaleDate() != null ? s.getSaleDate() : LocalDateTime.MIN)
                                .thenComparing(s -> s.getId() != null ? s.getId() : 0L))
                        .ifPresent(so -> {
                            so.setOrderStatus("Trả hàng");
                            so.setPaymentStatus("Đã hoàn tiền");
                            so.setNetRevenue(BigDecimal.ZERO);
                            so.setWarrantyExpiry(null);
                            so.setWarrantyPeriod("Đã hủy (Đã thu máy)");
                            String noteText = (intakeType == IntakeType.CUSTOMER_BUYBACK)
                                    ? "Shop thu mua lại máy - nhập lại kho " + newCycleId
                                    : "Khách trả máy - nhập lại kho " + newCycleId;
                            so.setNote((so.getNote() != null ? so.getNote() + " | " : "") + noteText);
                            salesOrderRepo.save(so);
                        });
            }

            if (closedCycle != null && closedCycle.getCycleId() != null) {

                // Hoàn kho linh kiện nâng cấp nếu chưa hoàn
                if (partRepo != null && partHistoryRepo != null) {
                    List<com.qkshop.tonkho.part.PartHistory> partHists = partHistoryRepo.findByOrderCode(closedCycle.getCycleId());
                    boolean alreadyRestoredPart = partHists.stream().anyMatch(h -> "RETURN".equalsIgnoreCase(h.getAction()));
                    if (!alreadyRestoredPart) {
                        for (com.qkshop.tonkho.part.PartHistory ph : partHists) {
                            if ("UPGRADE_USE".equalsIgnoreCase(ph.getAction()) && ph.getQuantity() != null && ph.getQuantity() < 0 && ph.getSku() != null) {
                                int returnQty = Math.abs(ph.getQuantity());
                                partRepo.findBySku(ph.getSku()).ifPresent(part -> {
                                    part.setQuantity(part.getQuantity() + returnQty);
                                    partRepo.save(part);
                                    com.qkshop.tonkho.part.PartHistory restHist = com.qkshop.tonkho.part.PartHistory.builder()
                                            .sku(part.getSku())
                                            .name(part.getName())
                                            .quantity(returnQty)
                                            .price(ph.getPrice())
                                            .action("RETURN")
                                            .orderCode(closedCycle.getCycleId())
                                            .customerName(closedCycle.getCustomerName())
                                            .customerPhone(closedCycle.getCustomerPhone())
                                            .note("Hoàn kho linh kiện do khách trả máy chu kỳ " + closedCycle.getCycleId())
                                            .createdBy("SYSTEM")
                                            .build();
                                    partHistoryRepo.save(restHist);
                                });
                            }
                        }
                    }
                }
            }
        } catch (Exception e) {
            log.warn("Không thể đồng bộ trạng thái trả hàng cho serial {}: {}", serialKey, e.getMessage());
        }
    }

    /**
     * Đối chiếu nhanh danh sách Serial với tồn kho hiện tại và lịch sử chu kỳ đóng.
     */
    @Transactional(readOnly = true)
    public java.util.Map<String, java.util.Map<String, Object>> checkBatchSerials(List<String> rawSerials, String rawImportType) {
        java.util.Map<String, java.util.Map<String, Object>> results = new java.util.LinkedHashMap<>();
        if (rawSerials == null || rawSerials.isEmpty()) {
            return results;
        }

        java.util.Set<String> uniqueKeys = new java.util.LinkedHashSet<>();
        for (String raw : rawSerials) {
            String key = SerialRegistry.normalizeSerialKey(raw);
            if (key != null && !key.isEmpty()) {
                uniqueKeys.add(key);
            }
        }
        if (uniqueKeys.isEmpty()) {
            return results;
        }

        IntakeType intakeType = IntakeType.PURCHASE;
        if (rawImportType != null) {
            switch (rawImportType.trim().toUpperCase()) {
                case "MUA/NHẬP HÀNG", "MUA NHẬP HÀNG", "MUA_NHAP_HANG", "PURCHASE" -> intakeType = IntakeType.PURCHASE;
                case "KHÁCH ĐỔI/TRẢ", "KHACH_DOI_TRA", "CUSTOMER_RETURN" -> intakeType = IntakeType.CUSTOMER_RETURN;
                case "THU LẠI CỦA KHÁCH", "THU_LAI_CUA_KHACH", "CUSTOMER_BUYBACK", "KHÁCH BÁN LẠI" -> intakeType = IntakeType.CUSTOMER_BUYBACK;
                case "TỒN ĐẦU KỲ", "TON_DAU_KY", "OPENING_BALANCE" -> intakeType = IntakeType.OPENING_BALANCE;
                default -> {
                    try { intakeType = IntakeType.valueOf(rawImportType.trim()); }
                    catch (Exception e) { intakeType = IntakeType.PURCHASE; }
                }
            }
        }

        java.util.Map<String, ActiveInventory> activeMap = new java.util.HashMap<>();
        for (ActiveInventory ai : activeInventoryRepo.findBySerialKeyIn(uniqueKeys)) {
            if (ai.getSerialKey() != null) {
                activeMap.put(ai.getSerialKey().toUpperCase(), ai);
            }
        }

        java.util.Map<String, SerialRegistry> registryMap = new java.util.HashMap<>();
        for (SerialRegistry sr : serialRegistryRepo.findBySerialKeyIn(new ArrayList<>(uniqueKeys))) {
            if (sr.getSerialKey() != null) {
                registryMap.put(sr.getSerialKey().toUpperCase(), sr);
            }
        }

        java.util.Map<String, ClosedCycle> closedMap = new java.util.HashMap<>();
        if (closedCycleRepo != null) {
            for (ClosedCycle cc : closedCycleRepo.findBySerialKeyInOrderByClosedAtDesc(uniqueKeys)) {
                if (cc.getSerialKey() != null) {
                    closedMap.putIfAbsent(cc.getSerialKey().toUpperCase(), cc);
                }
            }
        }

        for (String key : uniqueKeys) {
            java.util.Map<String, Object> info = new java.util.LinkedHashMap<>();
            info.put("serialKey", key);

            ActiveInventory active = activeMap.get(key);
            if (active != null) {
                String modelName = active.getSourceModelText();
                if ((modelName == null || modelName.isBlank()) && active.getConfig() != null) {
                    modelName = active.getConfig().getDisplayName();
                }
                String stateText = active.getState() == CycleState.READY ? "Sẵn sàng bán" : "Cần kiểm tra";
                info.put("valid", false);
                info.put("code", "IN_STOCK");
                info.put("label", "Đang tồn kho");
                info.put("note", "Đang có trong kho" + (modelName != null && !modelName.isBlank() ? ": " + modelName : "") + " (" + stateText + ")");
                results.put(key, info);
                continue;
            }

            SerialRegistry reg = registryMap.get(key);
            ClosedCycle lastClosed = closedMap.get(key);
            boolean wasClosed = (reg != null && reg.getCurrentState() == CycleState.CLOSED) || lastClosed != null;

            if (wasClosed) {
                if (intakeType == IntakeType.PURCHASE || intakeType == IntakeType.OPENING_BALANCE) {
                    info.put("valid", false);
                    info.put("code", "CLOSED_HISTORY");
                    info.put("label", "Đã từng xuất/bán");
                    info.put("note", "Máy đã xuất kho trước đó — đổi nghiệp vụ sang 'Khách đổi/trả' hoặc 'Thu lại của khách' để nhập lại");
                } else {
                    info.put("valid", true);
                    info.put("code", "VALID_REIMPORT");
                    info.put("label", "Hợp lệ (Nhập lại)");
                    info.put("note", "Đã đối chiếu lịch sử xuất kho — hợp lệ nhập lại theo diện đổi/trả hoặc thu mua");
                }
                results.put(key, info);
                continue;
            }

            info.put("valid", true);
            info.put("code", "VALID_NEW");
            info.put("label", "Hợp lệ");
            info.put("note", "Chưa có trong kho — sẵn sàng nhập mới");
            results.put(key, info);
        }

        return results;
    }

    /**
     * Nhập lô nhiều máy cùng cấu hình.
     * Mỗi máy chạy trong một transaction độc lập (REQUIRES_NEW) để 1 serial lỗi không làm hỏng các máy khác.
     */
    public java.util.Map<String, Object> createInventoryCyclesBatch(BulkMachineImportRequest payload, String batchRequestId, String actor) {
        // Idempotency check cho cả lô
        Optional<CommandLedger> existingCommand = idempotencyService.checkAndGet(batchRequestId);
        if (existingCommand.isPresent()) {
            if (!idempotencyService.payloadMatches(existingCommand.get(), payload)) {
                throw new IllegalArgumentException("IDEMPOTENCY_CONFLICT: Batch Request ID đã được dùng cho payload khác");
            }
            try {
                return objectMapper.readValue(existingCommand.get().getResultData(), java.util.Map.class);
            } catch (Exception e) {
                log.error("Lỗi parse idempotent result batch", e);
            }
        }

        List<String> success = new ArrayList<>();
        List<String> failed = new ArrayList<>();
        List<String> errors = new ArrayList<>();

        TransactionTemplate txTemplate = null;
        if (transactionManager != null) {
            txTemplate = new TransactionTemplate(transactionManager);
            txTemplate.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        }

        for (String rawSerial : payload.getSerials()) {
            try {
                MachineImportRequest singleReq = payload.getCommonConfig();
                MachineImportRequest req = MachineImportRequest.builder()
                        .serial(rawSerial.trim())
                        .brand(singleReq.getBrand())
                        .productLine(singleReq.getProductLine())
                        .modelFull(singleReq.getModelFull())
                        .segment(singleReq.getSegment())
                        .cpu(singleReq.getCpu())
                        .gpu(singleReq.getGpu())
                        .ram(singleReq.getRam())
                        .ssd(singleReq.getSsd())
                        .touchscreen(singleReq.getTouchscreen())
                        .screenSize(singleReq.getScreenSize())
                        .price(singleReq.getPrice())
                        .notes(singleReq.getNotes())
                        .importType(singleReq.getImportType())
                        .initialStatus(singleReq.getInitialStatus())
                        .importDate(singleReq.getImportDate())
                        .warrantyPeriod(singleReq.getWarrantyPeriod())
                        .warrantyExpiry(singleReq.getWarrantyExpiry())
                        .batchId((singleReq.getBatchId() != null && !singleReq.getBatchId().trim().isEmpty())
                                ? singleReq.getBatchId().trim()
                                : batchRequestId)
                        .build();

                String subRequestId = batchRequestId + "-" + rawSerial.trim();
                if (txTemplate != null) {
                    txTemplate.executeWithoutResult(status -> createInventoryCycle(req, subRequestId, actor));
                } else {
                    createInventoryCycle(req, subRequestId, actor);
                }
                success.add(rawSerial);
            } catch (Exception e) {
                failed.add(rawSerial);
                errors.add(rawSerial + ": " + e.getMessage());
            }
        }

        java.util.Map<String, Object> result = new java.util.HashMap<>();
        result.put("total", payload.getSerials().size());
        result.put("successCount", success.size());
        result.put("failedCount", failed.size());
        result.put("successList", success);
        result.put("failedList", failed);
        result.put("errors", errors);

        try {
            idempotencyService.recordSuccess(batchRequestId, "INTAKE_BATCH", payload, objectMapper.writeValueAsString(result), actor);
        } catch (Exception e) {
            log.error("Không thể lưu idempotency cho batch", e);
        }

        return result;
    }
}
