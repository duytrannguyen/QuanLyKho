package com.qkshop.tonkho.machine;

import com.qkshop.tonkho.exception.ResourceNotFoundException;
import com.qkshop.tonkho.machine.dto.BulkConfigPriceUpdateRequest;
import com.qkshop.tonkho.machine.dto.BulkConfigPriceUpdateResponse;
import com.qkshop.tonkho.machine.dto.BulkMachineImportRequest;
import com.qkshop.tonkho.machine.dto.MachineImportRequest;
import com.qkshop.tonkho.inventory.ActiveInventory;
import com.qkshop.tonkho.inventory.ActiveInventoryRepository;
import com.qkshop.tonkho.inventory.CycleState;
import com.qkshop.tonkho.inventory.ClosedCycle;
import com.qkshop.tonkho.inventory.ClosedCycleRepository;
import com.qkshop.tonkho.inventory.InventoryDurationHelper;
import com.qkshop.tonkho.inventory.dto.ClosedCycleDTO;
import com.qkshop.tonkho.inspection.InspectionRequestRepository;
import com.qkshop.tonkho.inspection.InspectionRequestStatus;
import com.qkshop.tonkho.inspection.InspectionRequestType;
import com.qkshop.tonkho.inspection.dto.InspectionRequest;
import com.qkshop.tonkho.sale.SalesConfig;
import com.qkshop.tonkho.sale.SalesConfigRepository;
import com.qkshop.tonkho.user.UserRepository;
import com.qkshop.tonkho.core.StateTransitionService;
import com.qkshop.tonkho.core.enums.CloseType;
import com.qkshop.tonkho.core.enums.EventType;
import com.qkshop.tonkho.core.enums.SegmentCode;
import com.qkshop.tonkho.core.enums.SourceType;
import com.qkshop.tonkho.catalog.Brand;
import com.qkshop.tonkho.catalog.CatalogService;
import com.qkshop.tonkho.catalog.ModelLine;
import com.qkshop.tonkho.catalog.Platform;
import com.qkshop.tonkho.catalog.VariantV2;
import com.qkshop.tonkho.catalog.VariantV2Repository;
import com.qkshop.tonkho.log.EventLog;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.context.annotation.Lazy;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.util.StringUtils;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.*;
import java.util.stream.Collectors;

/**
 * MachineService — API facade cho tất cả thao tác máy.
 * Nguồn dữ liệu DUY NHẤT: V2 (ActiveInventory, ClosedCycle, SerialRegistry).
 * Không còn bảng machines, variants (V1) trong logic nghiệp vụ.
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class MachineService {

    private final ActiveInventoryRepository activeInventoryRepository;
    private final ClosedCycleRepository closedCycleRepository;
    private final SerialRegistryRepository serialRegistryRepository;
    private final InspectionRequestRepository inspectionRequestRepository;
    private final UserRepository userRepository;
    private final StateTransitionService stateTransitionService;
    private final CatalogService catalogService;
    private final com.qkshop.tonkho.catalog.BrandRepository brandRepository;
    private final SalesConfigRepository salesConfigRepository;
    private final VariantV2Repository variantV2Repository;
    private final com.qkshop.tonkho.log.EventLogRepository eventLogRepository;
    private final com.qkshop.tonkho.salesreport.SalesOrderRepository salesOrderRepository;
    private final PlatformTransactionManager transactionManager;
    @Lazy
    private final com.qkshop.tonkho.intake.IntakeService intakeService;

    // ==================== READ ====================

    /**
     * Tra cứu chi tiết máy theo serial.
     * Ưu tiên ActiveInventory (đang trong kho), fallback sang ClosedCycle (lịch sử).
     */
    public Map<String, Object> getBySerial(String serial) {
        String key = SerialRegistry.normalizeSerialKey(serial);

        // Tìm trong kho đang hoạt động
        Optional<ActiveInventory> aiOpt = activeInventoryRepository.findBySerialKey(key);
        if (aiOpt.isPresent()) {
            return buildDetailFromActiveInventory(aiOpt.get());
        }

        // Tìm trong lịch sử đã đóng
        List<ClosedCycle> history = closedCycleRepository.findBySerialKeyOrderByClosedAtDesc(key);
        if (!history.isEmpty()) {
            return buildDetailFromClosedCycle(history.get(0), history);
        }

        throw new ResourceNotFoundException("Không tìm thấy máy với serial: " + serial);
    }

    /**
     * Tìm kiếm lịch sử — tất cả ActiveInventory + ClosedCycle, trả DTO đầy đủ thông tin.
     */
    @Transactional(readOnly = true)
    public Page<ClosedCycleDTO> searchHistory(String query, String brand, String segment, String status, int page, int size) {
        List<ClosedCycleDTO> filtered = filterHistory(query, brand, segment, status);
        int start = (int) PageRequest.of(page, size).getOffset();
        start = Math.min(start, filtered.size());
        int end = Math.min(start + size, filtered.size());
        return new PageImpl<>(filtered.subList(start, end), PageRequest.of(page, size), filtered.size());
    }

    /**
     * Xuất TOÀN BỘ lịch sử mã máy khớp bộ lọc ra Excel (không phân trang).
     *
     * @param dateField INTAKE = lọc theo ngày nhập, CLOSED (mặc định) = lọc theo ngày xuất/đóng
     */
    @Transactional(readOnly = true)
    public org.springframework.core.io.ByteArrayResource exportHistoryExcel(String query, String brand, String segment, String status,
                                                                           java.time.LocalDate from, java.time.LocalDate to,
                                                                           String dateField, String columns) {
        com.qkshop.tonkho.core.export.ExcelExportHelper.validateRange(from, to);
        List<ClosedCycleDTO> rows = filterHistory(query, brand, segment, status).stream()
                .filter(d -> com.qkshop.tonkho.core.export.ExcelExportHelper.inRange(
                        MachineHistoryExcelColumns.dateOf(d, dateField), from, to))
                .collect(Collectors.toList());
        return com.qkshop.tonkho.core.export.ExcelExportHelper.build(
                "Lich_Su_Ma_May", MachineHistoryExcelColumns.CATALOG, columns, rows);
    }

    /** Lọc lịch sử mã máy (dùng chung cho tìm kiếm phân trang và xuất Excel). */
    private List<ClosedCycleDTO> filterHistory(String query, String brand, String segment, String status) {
        List<ClosedCycleDTO> combined = new ArrayList<>();
        Map<String, String> brandMap = brandRepository.findAll().stream()
                .filter(b -> b.getBrandId() != null && b.getBrandName() != null)
                .collect(Collectors.toMap(com.qkshop.tonkho.catalog.Brand::getBrandId, com.qkshop.tonkho.catalog.Brand::getBrandName, (a, b) -> a));

        // Quyết định tập dữ liệu cần truy vấn dựa trên bộ lọc trạng thái để tối ưu RAM
        boolean includeActive = true;
        boolean includeClosed = true;
        CycleState targetState = null;
        CloseType targetCloseType = null;

        if (StringUtils.hasText(status) && !"Tất cả".equalsIgnoreCase(status)) {
            try {
                targetState = CycleState.valueOf(status.toUpperCase());
            } catch (Exception ignored) {}

            try {
                targetCloseType = CloseType.valueOf(status.toUpperCase());
            } catch (Exception ignored) {}

            if (status.equalsIgnoreCase("ACTIVE_ONLY") || targetState != null) {
                includeClosed = false;
            } else if (status.equalsIgnoreCase("CLOSED_ONLY") || targetCloseType != null) {
                includeActive = false;
            }
        }

        List<ActiveInventory> actives = Collections.emptyList();
        if (includeActive) {
            actives = targetState != null
                    ? activeInventoryRepository.findByStateWithHierarchy(targetState)
                    : activeInventoryRepository.findAllWithHierarchy();
        }

        List<ClosedCycle> closeds = Collections.emptyList();
        if (includeClosed) {
            closeds = targetCloseType != null
                    ? closedCycleRepository.findByCloseTypeWithHierarchy(targetCloseType)
                    : closedCycleRepository.findAllWithHierarchy();
        }

        // Batch-fetch SerialRegistry & SalesOrder một lần duy nhất thay vì N+1 query trên từng dòng
        Set<String> allSerialKeys = new HashSet<>();
        Set<String> closedCycleIds = new HashSet<>();
        Set<String> closedSourceRefs = new HashSet<>();
        for (ActiveInventory ai : actives) {
            if (ai.getSerialKey() != null) allSerialKeys.add(ai.getSerialKey());
        }
        for (ClosedCycle cc : closeds) {
            if (cc.getSerialKey() != null) allSerialKeys.add(cc.getSerialKey());
            if (cc.getCycleId() != null) closedCycleIds.add(cc.getCycleId());
            if (cc.getSourceReference() != null && !cc.getSourceReference().isBlank()) {
                closedSourceRefs.add(cc.getSourceReference());
            }
        }

        Map<String, com.qkshop.tonkho.salesreport.SalesOrder> salesOrderByKey = new HashMap<>();
        if (salesOrderRepository != null) {
            if (!closedCycleIds.isEmpty()) {
                salesOrderRepository.findMachineOrdersByMatchedCycleIdIn(closedCycleIds).forEach(so -> {
                    if (so.getMatchedCycleId() != null) {
                        salesOrderByKey.putIfAbsent("CYC:" + so.getMatchedCycleId(), so);
                    }
                });
            }
            if (!closedSourceRefs.isEmpty()) {
                salesOrderRepository.findByTransactionIdIn(closedSourceRefs).forEach(so -> {
                    if (so.getTransactionId() != null
                            && (so.getOrderCategory() == null || "MACHINE".equalsIgnoreCase(so.getOrderCategory()))) {
                        salesOrderByKey.putIfAbsent("TXN:" + so.getTransactionId(), so);
                    }
                });
            }
        }

        Map<String, SerialRegistry> srMap = allSerialKeys.isEmpty()
                ? Collections.emptyMap()
                : serialRegistryRepository.findBySerialKeyIn(new ArrayList<>(allSerialKeys)).stream()
                        .collect(Collectors.toMap(SerialRegistry::getSerialKey, sr -> sr, (a, b) -> a));

        LocalDateTime now = LocalDateTime.now();
        Map<String, LocalDateTime> openInspectionCreatedMap = Collections.emptyMap();
        boolean needsPauseFallback = actives.stream()
                .anyMatch(ai -> ai.getState() == CycleState.NEEDS_INSPECTION && ai.getLastPausedAt() == null);
        if (needsPauseFallback && inspectionRequestRepository != null) {
            openInspectionCreatedMap = inspectionRequestRepository.findByStatusIn(List.of(
                    InspectionRequestStatus.OPEN,
                    InspectionRequestStatus.IN_PROGRESS,
                    InspectionRequestStatus.RECHECK_REQUESTED)).stream()
                    .filter(r -> r.getCycleId() != null && r.getCreatedAt() != null)
                    .collect(Collectors.toMap(
                            InspectionRequest::getCycleId,
                            InspectionRequest::getCreatedAt,
                            (a, b) -> a.isBefore(b) ? a : b));
        }

        // 1. Máy đang trong kho (Active)
        for (ActiveInventory ai : actives) {
            SerialRegistry sr = srMap.get(ai.getSerialKey());
            String brandId = sr != null ? sr.getBrandId() : null;
            String brandName = brandId != null ? brandMap.get(brandId) : null;
            String segName = null;

            if (ai.getConfig() != null && ai.getConfig().getVariant() != null
                    && ai.getConfig().getVariant().getPlatform() != null
                    && ai.getConfig().getVariant().getPlatform().getModelLine() != null) {
                var ml = ai.getConfig().getVariant().getPlatform().getModelLine();
                if (ml.getSegmentCode() != null) {
                    segName = ml.getSegmentCode().name();
                }
                if (ml.getBrand() != null) {
                    if (brandName == null) brandName = ml.getBrand().getBrandName();
                    if (brandId == null) brandId = ml.getBrand().getBrandId();
                }
            }

            String configName = ai.getConfig() != null ? CatalogService.ensureTouchInDisplayName(ai.getConfig()) : null;

            long storageDays = InventoryDurationHelper.calculateStorageDays(ai, now);
            LocalDateTime fallbackPause = openInspectionCreatedMap.get(ai.getCycleId());
            long pausedDays = InventoryDurationHelper.calculateTotalPausedDays(ai, now, fallbackPause);
            long sellableDays = InventoryDurationHelper.calculateSellableDays(storageDays, pausedDays);

            combined.add(ClosedCycleDTO.builder()
                    .cycleId(ai.getCycleId())
                    .serialKey(ai.getSerialKey())
                    .sourceModelText(ai.getSourceModelText())
                    .configId(ai.getConfig() != null ? ai.getConfig().getConfigId() : null)
                    .configDisplayName(configName)
                    .intakeType(ai.getIntakeType() != null ? ai.getIntakeType().name() : null)
                    .state(ai.getState() != null ? ai.getState().name() : null)
                    .intakeAt(ai.getIntakeAt())
                    .readyAt(ai.getReadyAt())
                    .lastPausedAt(ai.getLastPausedAt())
                    .salePriceSnapshot(ai.getSalePrice())
                    .note(ai.getNote())
                    .warrantyPeriod(ai.getWarrantyPeriod())
                    .warrantyExpiry(ai.getWarrantyExpiry())
                    .brandId(brandId)
                    .brandName(brandName)
                    .segment(segName)
                    .storageDays(storageDays)
                    .pausedDays(pausedDays)
                    .sellableDays(sellableDays)
                    .build());
        }

        // 2. Máy đã đóng (Closed)
        for (ClosedCycle cc : closeds) {
            SerialRegistry sr = srMap.get(cc.getSerialKey());
            String brandId = sr != null ? sr.getBrandId() : null;
            String brandName = brandId != null ? brandMap.get(brandId) : null;
            String segName = null;

            if (cc.getConfig() != null && cc.getConfig().getVariant() != null
                    && cc.getConfig().getVariant().getPlatform() != null
                    && cc.getConfig().getVariant().getPlatform().getModelLine() != null) {
                var ml = cc.getConfig().getVariant().getPlatform().getModelLine();
                if (ml.getSegmentCode() != null) {
                    segName = ml.getSegmentCode().name();
                }
                if (ml.getBrand() != null) {
                    if (brandName == null) brandName = ml.getBrand().getBrandName();
                    if (brandId == null) brandId = ml.getBrand().getBrandId();
                }
            }

            String configName = cc.getConfig() != null ? CatalogService.ensureTouchInDisplayName(cc.getConfig()) : null;

            long storageDays = InventoryDurationHelper.calculateStorageDays(cc);
            long pausedDays = InventoryDurationHelper.calculateTotalPausedDays(cc);
            long sellableDays = InventoryDurationHelper.calculateSellableDays(storageDays, pausedDays);

            com.qkshop.tonkho.salesreport.SalesOrder linkedSo = salesOrderByKey.get("CYC:" + cc.getCycleId());
            if (linkedSo == null && cc.getSourceReference() != null) {
                linkedSo = salesOrderByKey.get("TXN:" + cc.getSourceReference());
            }

            String customerName = (cc.getCustomerName() != null && !cc.getCustomerName().isBlank())
                    ? cc.getCustomerName()
                    : (linkedSo != null ? linkedSo.getCustomerName() : null);
            String customerPhone = (cc.getCustomerPhone() != null && !cc.getCustomerPhone().isBlank())
                    ? cc.getCustomerPhone()
                    : (linkedSo != null ? linkedSo.getCustomerPhone() : null);
            LocalDateTime saleDate = cc.getSaleDate() != null ? cc.getSaleDate()
                    : (linkedSo != null && linkedSo.getSaleDate() != null ? linkedSo.getSaleDate() : cc.getClosedAt());
            BigDecimal netPrice = cc.getSalePriceSnapshot() != null ? cc.getSalePriceSnapshot()
                    : (linkedSo != null ? linkedSo.getNetRevenue() : null);
            BigDecimal grossRev = cc.getGrossRevenue() != null ? cc.getGrossRevenue()
                    : (linkedSo != null ? linkedSo.getGrossRevenue() : null);
            BigDecimal disc = cc.getDiscount() != null ? cc.getDiscount()
                    : (linkedSo != null ? linkedSo.getDiscount() : null);
            String payStatus = (cc.getPaymentStatus() != null && !cc.getPaymentStatus().isBlank())
                    ? cc.getPaymentStatus()
                    : (linkedSo != null ? linkedSo.getPaymentStatus() : null);
            String prodFull = (cc.getProductFullName() != null && !cc.getProductFullName().isBlank())
                    ? cc.getProductFullName()
                    : (linkedSo != null ? linkedSo.getProductName() : null);
            String prodSum = (cc.getProductSummary() != null && !cc.getProductSummary().isBlank())
                    ? cc.getProductSummary()
                    : (linkedSo != null ? linkedSo.getConfigSummary() : null);
            String salesperson = (linkedSo != null && linkedSo.getSalesperson() != null && !linkedSo.getSalesperson().isBlank())
                    ? linkedSo.getSalesperson()
                    : cc.getClosedBy();
            String warrantyPeriod = (cc.getWarrantyPeriod() != null && !cc.getWarrantyPeriod().isBlank())
                    ? cc.getWarrantyPeriod()
                    : (linkedSo != null ? linkedSo.getWarrantyPeriod() : null);
            java.time.LocalDate warrantyExpiry = cc.getWarrantyExpiry() != null ? cc.getWarrantyExpiry()
                    : (linkedSo != null ? linkedSo.getWarrantyExpiry() : null);

            combined.add(ClosedCycleDTO.builder()
                    .cycleId(cc.getCycleId())
                    .serialKey(cc.getSerialKey())
                    .sourceModelText(cc.getSourceModelText())
                    .configId(cc.getConfig() != null ? cc.getConfig().getConfigId() : null)
                    .configDisplayName(configName)
                    .intakeType(cc.getIntakeType() != null ? cc.getIntakeType().name() : null)
                    .closeType(cc.getCloseType() != null ? cc.getCloseType().name() : null)
                    .intakeAt(cc.getIntakeAt())
                    .closedAt(cc.getClosedAt())
                    .saleDate(saleDate)
                    .grossRevenue(grossRev)
                    .discount(disc)
                    .salePriceSnapshot(netPrice)
                    .paymentStatus(payStatus)
                    .customerName(customerName)
                    .customerPhone(customerPhone)
                    .productFullName(prodFull)
                    .productSummary(prodSum)
                    .upgradeNote(cc.getUpgradeNote())
                    .chargerName(cc.getChargerName() != null ? cc.getChargerName() : (linkedSo != null ? linkedSo.getChargerName() : null))
                    .chargerSku(cc.getChargerSku() != null ? cc.getChargerSku() : (linkedSo != null ? linkedSo.getChargerSku() : null))
                    .note(cc.getSaleNote() != null ? cc.getSaleNote() : (cc.getCloseReason() != null ? cc.getCloseReason() : (linkedSo != null ? linkedSo.getNote() : null)))
                    .sourceReference(cc.getSourceReference() != null ? cc.getSourceReference() : (linkedSo != null ? linkedSo.getTransactionId() : null))
                    .closeReason(cc.getCloseReason())
                    .closedBy(cc.getClosedBy())
                    .salesperson(salesperson)
                    .warrantyPeriod(warrantyPeriod)
                    .warrantyExpiry(warrantyExpiry)
                    .isShipping(cc.getIsShipping())
                    .isDelivered(cc.getIsDelivered())
                    .deliveryDate(cc.getDeliveryDate())
                    .shippingCarrier(cc.getShippingCarrier())
                    .trackingCode(cc.getTrackingCode())
                    .shippingAddress(cc.getShippingAddress())
                    .depositAmount(cc.getDepositAmount())
                    .codAmount(cc.getCodAmount())
                    .brandId(brandId)
                    .brandName(brandName)
                    .segment(segName)
                    .readyAt(cc.getReadyAt())
                    .storageDays(storageDays)
                    .pausedDays(pausedDays)
                    .sellableDays(sellableDays)
                    .build());
        }

        // 3. Sắp xếp: Ưu tiên closedAt (nếu có) giảm dần, sau đó đến intakeAt giảm dần
        combined.sort((a, b) -> {
            LocalDateTime timeA = a.getClosedAt() != null ? a.getClosedAt() : a.getIntakeAt();
            LocalDateTime timeB = b.getClosedAt() != null ? b.getClosedAt() : b.getIntakeAt();
            if (timeA == null && timeB == null) return 0;
            if (timeA == null) return 1;
            if (timeB == null) return -1;
            return timeB.compareTo(timeA);
        });

        // 4. Lọc
        List<ClosedCycleDTO> filtered = combined.stream()
            .filter(dto -> {
                if (StringUtils.hasText(query)) {
                    String q = query.trim().toLowerCase();
                    boolean match = (dto.getSerialKey() != null && dto.getSerialKey().toLowerCase().contains(q))
                            || (dto.getSourceModelText() != null && dto.getSourceModelText().toLowerCase().contains(q))
                            || (dto.getProductFullName() != null && dto.getProductFullName().toLowerCase().contains(q))
                            || (dto.getConfigId() != null && dto.getConfigId().toLowerCase().contains(q))
                            || (dto.getConfigDisplayName() != null && dto.getConfigDisplayName().toLowerCase().contains(q))
                            || (dto.getBrandName() != null && dto.getBrandName().toLowerCase().contains(q))
                            || (dto.getCustomerName() != null && dto.getCustomerName().toLowerCase().contains(q))
                            || (dto.getCustomerPhone() != null && dto.getCustomerPhone().toLowerCase().contains(q))
                            || (dto.getSourceReference() != null && dto.getSourceReference().toLowerCase().contains(q));
                    if (!match) return false;
                }
                if (StringUtils.hasText(brand) && !"Tất cả".equalsIgnoreCase(brand)) {
                    String b = brand.trim().toLowerCase();
                    boolean matchBrand = (dto.getBrandName() != null && dto.getBrandName().toLowerCase().contains(b))
                            || (dto.getBrandId() != null && dto.getBrandId().equalsIgnoreCase(brand))
                            || (dto.getSourceModelText() != null && dto.getSourceModelText().toLowerCase().contains(b));
                    if (!matchBrand) return false;
                }
                if (StringUtils.hasText(segment) && !"Tất cả".equalsIgnoreCase(segment)) {
                    String seg = segment.trim().toUpperCase();
                    boolean matchSegment = dto.getSegment() != null && dto.getSegment().equalsIgnoreCase(seg);
                    if (!matchSegment) return false;
                }
                if (StringUtils.hasText(status) && !"Tất cả".equalsIgnoreCase(status)) {
                    if (status.equalsIgnoreCase("ACTIVE_ONLY")) {
                        return dto.getState() != null;
                    } else if (status.equalsIgnoreCase("CLOSED_ONLY")) {
                        return dto.getCloseType() != null;
                    }
                    
                    if (dto.getCloseType() == null && dto.getState() == null) return false;
                    boolean matchStatus = (dto.getCloseType() != null && dto.getCloseType().equalsIgnoreCase(status))
                                       || (dto.getState() != null && dto.getState().equalsIgnoreCase(status));
                    if (!matchStatus) return false;
                }
                return true;
            })
            .collect(Collectors.toList());

        return filtered;
    }

    // ==================== CREATE ====================

    /**
     * Nhập đơn 1 máy — delegate hoàn toàn sang IntakeService (V2).
     */
    @Transactional
    public ActiveInventory importSingleMachine(MachineImportRequest request, String username) {
        if (request.getSerial() == null || request.getSerial().trim().isEmpty()) {
            throw new IllegalArgumentException("Serial là bắt buộc khi nhập đơn lẻ.");
        }
        String serialKey = SerialRegistry.normalizeSerialKey(request.getSerial());
        if (activeInventoryRepository.existsBySerialKey(serialKey)) {
            throw new com.qkshop.tonkho.exception.DuplicateSerialException("Máy có serial '" + request.getSerial() + "' đã tồn tại trong kho.");
        }
        return intakeService.createInventoryCycle(request, UUID.randomUUID().toString(), username);
    }

    // ==================== UPDATE ====================

    /**
     * Cập nhật giá bán hàng loạt cho danh sách serial.
     */
    @Transactional(rollbackFor = Exception.class)
    public int updateBulkPrice(Map<String, Object> payload) {
        if (payload == null) {
            throw new IllegalArgumentException("Dữ liệu cập nhật giá không hợp lệ");
        }
        Object serialsObj = payload.get("serials");
        if (!(serialsObj instanceof List<?> rawList) || rawList.isEmpty()) {
            throw new IllegalArgumentException("Vui lòng chọn ít nhất 1 máy để cập nhật giá");
        }
        Object priceObj = payload.get("price");
        BigDecimal newPrice = null;
        if (priceObj != null && !priceObj.toString().trim().isEmpty()) {
            String clean = priceObj.toString().replaceAll("[^0-9.]", "").trim();
            if (!clean.isEmpty()) {
                newPrice = new BigDecimal(clean);
            }
        }

        Set<String> normalizedKeys = normalizeSerialKeys(rawList);
        if (normalizedKeys.isEmpty()) {
            return 0;
        }

        List<ActiveInventory> matchedInventories = activeInventoryRepository.findBySerialKeyIn(normalizedKeys);
        for (ActiveInventory ai : matchedInventories) {
            ai.setSalePrice(newPrice);
        }
        activeInventoryRepository.saveAll(matchedInventories);
        return matchedInventories.size();
    }

    /**
     * Cập nhật hàng loạt cấu hình và/hoặc giá bán cho danh sách serial đang tồn kho.
     * Sử dụng Re-link Pattern để không làm biến dạng dữ liệu máy đã xuất hay hóa đơn cũ.
     */
    @Transactional(rollbackFor = Exception.class)
    public BulkConfigPriceUpdateResponse updateBulkConfigAndPrice(BulkConfigPriceUpdateRequest request, String username) {
        if (request == null) {
            throw new IllegalArgumentException("Dữ liệu cập nhật không hợp lệ");
        }
        if (!request.isUpdateConfig() && !request.isUpdatePrice()) {
            throw new IllegalArgumentException("Chưa có thay đổi nào về cấu hình hoặc giá bán để cập nhật");
        }

        Set<String> normalizedKeys = normalizeSerialKeys(request.getSerials());
        if (normalizedKeys.isEmpty()) {
            throw new IllegalArgumentException("Vui lòng chọn ít nhất 1 máy để cập nhật");
        }

        if (request.isUpdatePrice()) {
            if (request.getPrice() == null || request.getPrice().compareTo(BigDecimal.ZERO) <= 0) {
                throw new IllegalArgumentException("Giá bán mới phải lớn hơn 0");
            }
        }

        ResolvedCatalogTarget target = null;
        if (request.isUpdateConfig()) {
            if (!StringUtils.hasText(request.getBrand())) {
                throw new IllegalArgumentException("Vui lòng nhập Hãng");
            }
            if (!StringUtils.hasText(request.getProductLine())) {
                throw new IllegalArgumentException("Vui lòng nhập Dòng máy");
            }
            if (!StringUtils.hasText(request.getModelFull())) {
                throw new IllegalArgumentException("Vui lòng nhập Model đầy đủ");
            }
            if (!StringUtils.hasText(request.getRam())) {
                throw new IllegalArgumentException("Vui lòng nhập dung lượng RAM");
            }
            if (!StringUtils.hasText(request.getSsd())) {
                throw new IllegalArgumentException("Vui lòng nhập dung lượng SSD");
            }

            target = resolveTargetConfig(
                    request.getBrand().trim(),
                    request.getProductLine().trim(),
                    request.getSegment() != null ? request.getSegment().trim() : "",
                    request.getModelFull().trim(),
                    request.getCpu() != null ? request.getCpu().trim() : "",
                    request.getGpu() != null ? request.getGpu().trim() : "",
                    request.getRam().trim(),
                    request.getSsd().trim(),
                    request.getTouchscreen() != null ? request.getTouchscreen().trim() : "",
                    request.getScreenSize() != null ? request.getScreenSize().trim() : "",
                    request.isUpdateSegment()
            );
        }

        List<ActiveInventory> matchedInventories = activeInventoryRepository.findBySerialKeyIn(normalizedKeys);
        if (matchedInventories.isEmpty()) {
            throw new ResourceNotFoundException("Không tìm thấy máy đang tồn kho nào khớp với danh sách serial đã chọn");
        }

        Map<String, SerialRegistry> registryMap = request.isUpdateConfig()
                ? serialRegistryRepository.findBySerialKeyIn(new ArrayList<>(normalizedKeys)).stream()
                        .collect(Collectors.toMap(SerialRegistry::getSerialKey, sr -> sr, (a, b) -> a))
                : Collections.emptyMap();

        String safeActor = StringUtils.hasText(username) ? username : "SYSTEM";
        List<SerialRegistry> registriesToSave = new ArrayList<>();
        List<EventLog> eventLogs = new ArrayList<>();
        List<String> updatedSerials = new ArrayList<>();
        Set<SalesConfig> oldConfigsToCheck = new LinkedHashSet<>();
        SalesConfig effectiveConfig = target != null ? target.config() : null;

        for (ActiveInventory ai : matchedInventories) {
            SalesConfig oldConfig = ai.getConfig();
            String oldConfigName = oldConfig != null ? oldConfig.getDisplayName() : "Chưa gán";
            BigDecimal oldPrice = ai.getSalePrice();

            if (target != null) {
                ai.setConfig(target.config());
                ai.setSourceModelText(target.cleanedModelText());
                if (oldConfig != null && !oldConfig.getConfigId().equals(target.config().getConfigId())) {
                    oldConfigsToCheck.add(oldConfig);
                }

                SerialRegistry sr = registryMap.get(ai.getSerialKey());
                if (sr != null) {
                    sr.setCurrentConfig(target.config());
                    sr.setBrandId(target.brand().getBrandId());
                    registriesToSave.add(sr);
                }

                eventLogs.add(buildInventoryUpdateEvent(
                        EventType.CONFIG_UPDATED,
                        ai,
                        safeActor,
                        "Cập nhật cấu hình hàng loạt: " + oldConfigName + " → " + target.config().getDisplayName()
                ));
            } else if (effectiveConfig == null) {
                effectiveConfig = ai.getConfig();
            }

            if (request.isUpdatePrice()) {
                ai.setSalePrice(request.getPrice());
                String oldPriceText = oldPrice != null ? oldPrice.toPlainString() + "đ" : "Chưa có";
                eventLogs.add(buildInventoryUpdateEvent(
                        EventType.PRICE_UPDATED,
                        ai,
                        safeActor,
                        "Cập nhật giá hàng loạt: " + oldPriceText + " → " + request.getPrice().toPlainString() + "đ"
                ));
            }

            updatedSerials.add(ai.getSerialKey());
        }

        activeInventoryRepository.saveAll(matchedInventories);
        for (SalesConfig oldConfig : oldConfigsToCheck) {
            deactivateOrphanedConfigAndVariant(oldConfig);
        }
        if (!registriesToSave.isEmpty()) {
            serialRegistryRepository.saveAll(registriesToSave);
        }
        if (!eventLogs.isEmpty()) {
            eventLogRepository.saveAll(eventLogs);
        }

        return BulkConfigPriceUpdateResponse.builder()
                .updatedCount(matchedInventories.size())
                .updatedSerials(updatedSerials)
                .targetConfigId(effectiveConfig != null ? effectiveConfig.getConfigId() : null)
                .targetConfigName(effectiveConfig != null ? effectiveConfig.getDisplayName() : null)
                .appliedPrice(request.isUpdatePrice() ? request.getPrice() : null)
                .configUpdated(request.isUpdateConfig())
                .priceUpdated(request.isUpdatePrice())
                .build();
    }

    private Set<String> normalizeSerialKeys(Collection<?> rawList) {
        Set<String> normalizedKeys = new LinkedHashSet<>();
        if (rawList == null) {
            return normalizedKeys;
        }
        for (Object item : rawList) {
            if (item == null) continue;
            String key = SerialRegistry.normalizeSerialKey(item.toString());
            if (key != null && !key.isEmpty()) {
                normalizedKeys.add(key);
            }
        }
        return normalizedKeys;
    }

    private EventLog buildInventoryUpdateEvent(EventType eventType, ActiveInventory ai, String actor, String notes) {
        return EventLog.builder()
                .eventId("EVT-" + System.currentTimeMillis() + "-" + UUID.randomUUID().toString().substring(0, 8))
                .idempotencyKey(UUID.randomUUID().toString())
                .eventType(eventType)
                .entityType("ACTIVE_INVENTORY")
                .entityId(ai.getCycleId())
                .serialKey(ai.getSerialKey())
                .cycleId(ai.getCycleId())
                .sourceType(SourceType.WEB_APP)
                .actor(actor)
                .notes(notes)
                .build();
    }

    private record ResolvedCatalogTarget(Brand brand, SalesConfig config, String cleanedModelText) {}

    private ResolvedCatalogTarget resolveTargetConfig(
            String brandName,
            String productLine,
            String segmentStr,
            String modelFull,
            String cpu,
            String gpu,
            String ram,
            String ssd,
            String touch,
            String screenSize,
            boolean overrideExistingSegment) {
        Brand brandObj = catalogService.findOrCreateBrand(brandName);
        SegmentCode segmentCode = catalogService.parseSegmentCode(segmentStr);
        // Re-link Pattern: Tìm hoặc tạo cấu hình chuẩn mục tiêu, chuyển con trỏ config của máy
        // Tuyệt đối không sửa Entity Brand / Platform / SalesConfig dùng chung để không làm biến dạng các máy khác
        ModelLine mlObj = catalogService.findOrCreateModelLine(brandObj, productLine, segmentCode, overrideExistingSegment);
        Platform platObj = catalogService.findOrCreatePlatform(mlObj, modelFull);
        VariantV2 varObj = catalogService.findOrCreateVariant(platObj, cpu, gpu, touch, screenSize);
        SalesConfig cfgObj = catalogService.findOrCreateConfig(varObj, ram, ssd);
        return new ResolvedCatalogTarget(brandObj, cfgObj, catalogService.cleanModelString(modelFull));
    }

    /**
     * Cập nhật thông tin máy trực tiếp trên bản ghi đang tồn — hỗ trợ sửa cả số Serial và cấu hình mà không tạo máy mới.
     */
    @Transactional(rollbackFor = Exception.class)
    public ActiveInventory updateMachine(String serial, Map<String, Object> updates, String username) {
        String key = SerialRegistry.normalizeSerialKey(serial);
        ActiveInventory ai = activeInventoryRepository.findBySerialKey(key)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy máy trong kho: " + serial));

        // 1. Hỗ trợ chỉnh sửa trực tiếp số Serial nếu nhập nhầm (không tạo bản ghi mới)
        Object rawNewSerialObj = updates.containsKey("newSerial") ? updates.get("newSerial") : updates.get("serial");
        if (rawNewSerialObj != null && !rawNewSerialObj.toString().trim().isEmpty()) {
            String rawNewSerial = rawNewSerialObj.toString().trim();
            String newKey = SerialRegistry.normalizeSerialKey(rawNewSerial);
            if (newKey == null || newKey.length() < 2 || newKey.length() > 100) {
                throw new IllegalArgumentException("Số Serial mới không hợp lệ (độ dài từ 2 đến 100 ký tự)");
            }
            if (!newKey.equals(key)) {
                if (activeInventoryRepository.existsBySerialKey(newKey)) {
                    throw new IllegalArgumentException("Số Serial '" + rawNewSerial + "' đang tồn tại trên một máy khác trong kho!");
                }

                boolean oldHasClosedHistory = !closedCycleRepository.findBySerialKey(key).isEmpty();
                Optional<SerialRegistry> oldRegOpt = serialRegistryRepository.findBySerialKey(key);
                Optional<SerialRegistry> targetRegOpt = serialRegistryRepository.findBySerialKey(newKey);
                String fallbackBrandId = oldRegOpt.map(SerialRegistry::getBrandId)
                        .orElseGet(() -> ai.getConfig() != null
                                && ai.getConfig().getVariant() != null
                                && ai.getConfig().getVariant().getPlatform() != null
                                && ai.getConfig().getVariant().getPlatform().getModelLine() != null
                                && ai.getConfig().getVariant().getPlatform().getModelLine().getBrand() != null
                                ? ai.getConfig().getVariant().getPlatform().getModelLine().getBrand().getBrandId()
                                : "BRD-DEFAULT");

                if (!oldHasClosedHistory) {
                    if (targetRegOpt.isPresent()) {
                        oldRegOpt.ifPresent(sr -> {
                            serialRegistryRepository.delete(sr);
                            serialRegistryRepository.flush();
                        });
                        SerialRegistry targetReg = targetRegOpt.get();
                        targetReg.setSerialDisplay(rawNewSerial);
                        targetReg.setCurrentCycleId(ai.getCycleId());
                        targetReg.setCurrentConfig(ai.getConfig());
                        targetReg.setCurrentState(ai.getState());
                        serialRegistryRepository.saveAndFlush(targetReg);
                    } else if (oldRegOpt.isPresent()) {
                        SerialRegistry oldReg = oldRegOpt.get();
                        oldReg.setSerialKey(newKey);
                        oldReg.setSerialDisplay(rawNewSerial);
                        serialRegistryRepository.saveAndFlush(oldReg);
                    } else {
                        SerialRegistry createdReg = SerialRegistry.builder()
                                .serialKey(newKey)
                                .serialDisplay(rawNewSerial)
                                .brandId(fallbackBrandId)
                                .currentCycleId(ai.getCycleId())
                                .currentConfig(ai.getConfig())
                                .currentState(ai.getState())
                                .build();
                        serialRegistryRepository.saveAndFlush(createdReg);
                    }
                } else {
                    oldRegOpt.ifPresent(sr -> {
                        sr.setCurrentState(CycleState.CLOSED);
                        serialRegistryRepository.saveAndFlush(sr);
                    });
                    SerialRegistry targetReg = targetRegOpt.orElseGet(() -> SerialRegistry.builder()
                            .serialKey(newKey)
                            .serialDisplay(rawNewSerial)
                            .brandId(fallbackBrandId)
                            .build());
                    targetReg.setSerialDisplay(rawNewSerial);
                    targetReg.setCurrentCycleId(ai.getCycleId());
                    targetReg.setCurrentConfig(ai.getConfig());
                    targetReg.setCurrentState(ai.getState());
                    serialRegistryRepository.saveAndFlush(targetReg);
                }

                ai.setSerialKey(newKey);

                List<InspectionRequest> cycleReqs = inspectionRequestRepository.findByCycleId(ai.getCycleId());
                if (cycleReqs != null && !cycleReqs.isEmpty()) {
                    for (InspectionRequest req : cycleReqs) {
                        req.setSerialKey(newKey);
                    }
                    inspectionRequestRepository.saveAll(cycleReqs);
                }

                List<EventLog> cycleEvents = eventLogRepository.findByCycleId(ai.getCycleId());
                if (cycleEvents != null && !cycleEvents.isEmpty()) {
                    for (EventLog ev : cycleEvents) {
                        ev.setSerialKey(newKey);
                    }
                    eventLogRepository.saveAll(cycleEvents);
                }

                key = newKey;
            }
        }

        // 2. Cập nhật nghiệp vụ nhập & ngày nhập nếu có
        if (updates.containsKey("importType") && updates.get("importType") != null) {
            String rawType = updates.get("importType").toString().trim();
            if (!rawType.isEmpty()) {
                com.qkshop.tonkho.intake.IntakeType resolvedType = ai.getIntakeType();
                switch (rawType.toUpperCase()) {
                    case "MUA/NHẬP HÀNG", "MUA NHẬP HÀNG", "MUA_NHAP_HANG", "PURCHASE" ->
                            resolvedType = com.qkshop.tonkho.intake.IntakeType.PURCHASE;
                    case "KHÁCH ĐỔI/TRẢ", "KHACH_DOI_TRA", "CUSTOMER_RETURN" ->
                            resolvedType = com.qkshop.tonkho.intake.IntakeType.CUSTOMER_RETURN;
                    case "THU LẠI CỦA KHÁCH", "THU_LAI_CUA_KHACH", "CUSTOMER_BUYBACK", "KHÁCH BÁN LẠI" ->
                            resolvedType = com.qkshop.tonkho.intake.IntakeType.CUSTOMER_BUYBACK;
                    case "TỒN ĐẦU KỲ", "TON_DAU_KY", "OPENING_BALANCE" ->
                            resolvedType = com.qkshop.tonkho.intake.IntakeType.OPENING_BALANCE;
                    default -> {
                        try { resolvedType = com.qkshop.tonkho.intake.IntakeType.valueOf(rawType); }
                        catch (Exception ignored) {}
                    }
                }
                ai.setIntakeType(resolvedType);
            }
        }

        if (updates.containsKey("importDate") && updates.get("importDate") != null) {
            String rawDate = updates.get("importDate").toString().trim();
            if (!rawDate.isEmpty()) {
                try {
                    java.time.LocalDate parsedDate = java.time.LocalDate.parse(rawDate);
                    if (ai.getIntakeAt() == null || !ai.getIntakeAt().toLocalDate().equals(parsedDate)) {
                        ai.setIntakeAt(parsedDate.atStartOfDay());
                    }
                } catch (Exception ignored) {}
            }
        }

        if (updates.containsKey("price")) {
            Object priceObj = updates.get("price");
            if (priceObj != null && !priceObj.toString().trim().isEmpty()) {
                try { ai.setSalePrice(new BigDecimal(priceObj.toString())); }
                catch (NumberFormatException e) { throw new IllegalArgumentException("Giá bán không hợp lệ"); }
            } else {
                ai.setSalePrice(null);
            }
        }

        if (updates.containsKey("notes")) {
            ai.setNote(updates.get("notes") != null ? updates.get("notes").toString() : "");
        }

        if (updates.containsKey("warrantyPeriod")) {
            String wp = updates.get("warrantyPeriod") != null ? updates.get("warrantyPeriod").toString().trim() : null;
            ai.setWarrantyPeriod(wp);
            if (updates.containsKey("warrantyExpiry")) {
                Object expObj = updates.get("warrantyExpiry");
                if (expObj != null && !expObj.toString().trim().isEmpty()) {
                    try {
                        ai.setWarrantyExpiry(java.time.LocalDate.parse(expObj.toString().trim()));
                    } catch (Exception ignored) {
                        ai.setWarrantyExpiry(null);
                    }
                } else {
                    ai.setWarrantyExpiry(null);
                }
            } else {
                ai.setWarrantyExpiry(com.qkshop.tonkho.salesreport.SourceNormalizer.extractSpecificDate(wp));
            }
        } else if (updates.containsKey("warrantyExpiry")) {
            Object expObj = updates.get("warrantyExpiry");
            if (expObj != null && !expObj.toString().trim().isEmpty()) {
                try {
                    ai.setWarrantyExpiry(java.time.LocalDate.parse(expObj.toString().trim()));
                } catch (Exception ignored) {
                    ai.setWarrantyExpiry(null);
                }
            } else {
                ai.setWarrantyExpiry(null);
            }
        }

        if (updates.containsKey("status")) {
            String statusStr = updates.get("status").toString();
            switch (statusStr) {
                case "SAN_SANG_BAN", "READY" -> {
                    LocalDateTime now = LocalDateTime.now();
                    ai.setState(CycleState.READY);
                    if (ai.getReadyAt() == null) ai.setReadyAt(now);
                    InventoryDurationHelper.accumulatePausedDays(ai, now);
                    // Đóng các InspectionRequest đang mở
                    closeOpenInspectionRequests(ai.getCycleId(), username);
                    // Đồng bộ SerialRegistry
                    serialRegistryRepository.findBySerialKey(key).ifPresent(sr -> {
                        sr.setCurrentState(CycleState.READY);
                        serialRegistryRepository.save(sr);
                    });
                }
                case "CAN_KIEM_TRA", "NEEDS_INSPECTION", "DANG_KIEM_TRA" -> {
                    ai.setState(CycleState.NEEDS_INSPECTION);
                    if (ai.getLastPausedAt() == null) {
                        ai.setLastPausedAt(LocalDateTime.now());
                    }
                    String notes = updates.get("notes") != null ? updates.get("notes").toString() : null;
                    ensureOpenInspectionRequest(ai, notes);
                    // Đồng bộ SerialRegistry
                    serialRegistryRepository.findBySerialKey(key).ifPresent(sr -> {
                        sr.setCurrentState(CycleState.NEEDS_INSPECTION);
                        serialRegistryRepository.save(sr);
                    });
                }
                case "DA_BAN" -> {
                    throw new IllegalArgumentException("Vui lòng thực hiện xuất bán máy qua màn hình Bán Hàng để ghi nhận đầy đủ hóa đơn và doanh thu.");
                }
                case "HUY_TRA" -> {
                    stateTransitionService.transitionToClosed(ai.getCycleId(), CloseType.CANCEL, "UPDATE_API", username, updates.get("notes") != null ? updates.get("notes").toString() : "");
                    return ai; // transitionToClosed already saves and handles everything
                }
                case "CLOSED", "EXPORT_OTHER" -> {
                    CloseType closeType = CloseType.OTHER;
                    if (updates.containsKey("closeType") && updates.get("closeType") != null) {
                        try {
                            closeType = CloseType.valueOf(updates.get("closeType").toString().trim().toUpperCase());
                        } catch (Exception ignored) {}
                    }
                    String customRef = updates.get("reference") != null ? updates.get("reference").toString().trim() : "";
                    String ref = !customRef.isBlank()
                            ? customRef
                            : "XK-" + java.time.format.DateTimeFormatter.ofPattern("yyyyMMdd").format(java.time.LocalDate.now()) + "-" + (ai.getSerialKey().length() > 6 ? ai.getSerialKey().substring(ai.getSerialKey().length() - 6) : ai.getSerialKey());
                    String reason = updates.get("notes") != null ? updates.get("notes").toString() : "";
                    stateTransitionService.transitionToClosed(ai.getCycleId(), closeType, ref, username, reason);
                    return ai;
                }
            }
        }

        SalesConfig replacedOldConfig = null;
        if (updates.containsKey("brand") && updates.containsKey("modelFull") && updates.containsKey("cpu")) {
            String brandName = updates.get("brand") != null ? updates.get("brand").toString() : "";
            String productLine = updates.get("productLine") != null ? updates.get("productLine").toString() : "";
            String segmentStr = updates.get("segment") != null ? updates.get("segment").toString() : "";
            String modelFull = updates.get("modelFull") != null ? updates.get("modelFull").toString() : "";
            String cpu = updates.get("cpu") != null ? updates.get("cpu").toString() : "";
            String gpu = updates.get("gpu") != null ? updates.get("gpu").toString() : "";
            String ram = updates.get("ram") != null ? updates.get("ram").toString() : "";
            String ssd = updates.get("ssd") != null ? updates.get("ssd").toString() : "";
            String touch = updates.get("touchscreen") != null ? updates.get("touchscreen").toString() : "";
            String screenSize = updates.get("screenSize") != null ? updates.get("screenSize").toString() : "";

            if (!isConfigUnchanged(ai, brandName, productLine, segmentStr, modelFull, cpu, gpu, ram, ssd, touch, screenSize)) {
                SalesConfig oldConfig = ai.getConfig();
                ResolvedCatalogTarget target = resolveTargetConfig(
                        brandName, productLine, segmentStr, modelFull,
                        cpu, gpu, ram, ssd, touch, screenSize, false
                );

                ai.setConfig(target.config());
                ai.setSourceModelText(target.cleanedModelText());
                if (oldConfig != null && !oldConfig.getConfigId().equals(target.config().getConfigId())) {
                    replacedOldConfig = oldConfig;
                }

                serialRegistryRepository.findBySerialKey(key).ifPresent(sr -> {
                    sr.setCurrentConfig(target.config());
                    sr.setBrandId(target.brand().getBrandId());
                    serialRegistryRepository.save(sr);
                });
            }
        }

        activeInventoryRepository.save(ai);
        if (replacedOldConfig != null) {
            deactivateOrphanedConfigAndVariant(replacedOldConfig);
        }
        return ai;
    }

    private boolean isConfigUnchanged(
            ActiveInventory ai,
            String brandName,
            String productLine,
            String segmentStr,
            String modelFull,
            String cpu,
            String gpu,
            String ram,
            String ssd,
            String touch,
            String screenSize) {
        if (ai == null || ai.getConfig() == null || ai.getConfig().getVariant() == null
                || ai.getConfig().getVariant().getPlatform() == null
                || ai.getConfig().getVariant().getPlatform().getModelLine() == null
                || ai.getConfig().getVariant().getPlatform().getModelLine().getBrand() == null) {
            return false;
        }
        SalesConfig cfg = ai.getConfig();
        VariantV2 var = cfg.getVariant();
        Platform plat = var.getPlatform();
        ModelLine ml = plat.getModelLine();
        Brand br = ml.getBrand();

        String curBrand = br.getBrandName() != null ? br.getBrandName().trim() : "";
        String curLine = ml.getModelLineName() != null ? ml.getModelLineName().trim() : "";
        String curPlatform = plat.getPlatformCode() != null ? plat.getPlatformCode().trim() : "";
        String curCpu = catalogService.normalizeCpuCode(var.getCpuCode());
        String newCpu = catalogService.normalizeCpuCode(cpu);
        String curGpu = normalizeOptionalSpec(var.getGpuCode(), true);
        String newGpu = normalizeOptionalSpec(gpu, true);
        String curRam = cfg.getRamCode() != null ? cfg.getRamCode().trim() : "";
        String newRam = (ram == null || ram.isBlank()) ? "Chưa rõ" : ram.trim();
        String curSsd = cfg.getSsdCode() != null ? cfg.getSsdCode().trim() : "";
        String newSsd = (ssd == null || ssd.isBlank()) ? "Chưa rõ" : ssd.trim();
        String curTouch = "YES".equalsIgnoreCase(var.getTouchFlag()) ? "YES" : "NO";
        String tUpper = touch != null ? touch.trim().toUpperCase() : "";
        String newTouch = (tUpper.equals("YES") || (tUpper.contains("CẢM ỨNG") && !tUpper.contains("KHÔNG"))) ? "YES" : "NO";
        String curScreen = normalizeOptionalSpec(var.getScreenSize(), false);
        String newScreen = normalizeOptionalSpec(screenSize, false);

        return curBrand.equalsIgnoreCase(brandName != null ? brandName.trim() : "")
                && curLine.equalsIgnoreCase(productLine != null ? productLine.trim() : "")
                && curPlatform.equalsIgnoreCase(catalogService.cleanModelString(modelFull))
                && curCpu.equalsIgnoreCase(newCpu)
                && curGpu.equalsIgnoreCase(newGpu)
                && curRam.equalsIgnoreCase(newRam)
                && curSsd.equalsIgnoreCase(newSsd)
                && curTouch.equals(newTouch)
                && curScreen.equalsIgnoreCase(newScreen);
    }

    private String normalizeOptionalSpec(String val, boolean isGpu) {
        if (val == null) return "";
        String s = val.trim().replaceAll("\\s+", " ");
        if (s.isEmpty() || "N/A".equalsIgnoreCase(s)) return "";
        if (isGpu && "ONBOARD".equalsIgnoreCase(s)) return "";
        return s;
    }

    private void deactivateOrphanedConfigAndVariant(SalesConfig oldConfig) {
        if (oldConfig == null || oldConfig.getConfigId() == null) {
            return;
        }
        long remainingActive = activeInventoryRepository.countByConfig_ConfigIdAndStateNot(
                oldConfig.getConfigId(), CycleState.CLOSED);
        if (remainingActive == 0 && Boolean.TRUE.equals(oldConfig.getActive())) {
            oldConfig.setActive(false);
            salesConfigRepository.save(oldConfig);
        }

        VariantV2 oldVariant = oldConfig.getVariant();
        if (oldVariant != null && oldVariant.getVariantId() != null) {
            List<SalesConfig> activeConfigs = salesConfigRepository.findByVariant_VariantIdAndActiveTrue(
                    oldVariant.getVariantId());
            if (activeConfigs.isEmpty() && Boolean.TRUE.equals(oldVariant.getActive())) {
                oldVariant.setActive(false);
                variantV2Repository.save(oldVariant);
            }
        }
    }

    private void closeOpenInspectionRequests(String cycleId, String actor) {
        List<InspectionRequest> requests = inspectionRequestRepository.findByCycleId(cycleId);
        if (requests == null || requests.isEmpty()) {
            return;
        }
        LocalDateTime now = LocalDateTime.now();
        for (InspectionRequest req : requests) {
            if (req.getStatus() == InspectionRequestStatus.OPEN
                    || req.getStatus() == InspectionRequestStatus.IN_PROGRESS
                    || req.getStatus() == InspectionRequestStatus.RECHECK_REQUESTED) {
                req.setStatus(InspectionRequestStatus.PASSED);
                req.setCompletedAt(now);
                req.setAssignedTo(actor);
                inspectionRequestRepository.save(req);
            }
        }
    }

    private void ensureOpenInspectionRequest(ActiveInventory ai, String reason) {
        List<InspectionRequestStatus> openStatuses = List.of(
                InspectionRequestStatus.OPEN,
                InspectionRequestStatus.IN_PROGRESS,
                InspectionRequestStatus.RECHECK_REQUESTED);
        if (inspectionRequestRepository.findByCycleIdAndStatusIn(ai.getCycleId(), openStatuses).isEmpty()) {
            InspectionRequestType reqType = (ai.getIntakeType() == com.qkshop.tonkho.intake.IntakeType.CUSTOMER_RETURN)
                    ? InspectionRequestType.CUSTOMER_RETURN : InspectionRequestType.INITIAL;
            InspectionRequest req = InspectionRequest.builder()
                    .inspectionRequestId("INSP-" + System.currentTimeMillis() + "-" + UUID.randomUUID().toString().substring(0, 4))
                    .cycleId(ai.getCycleId())
                    .serialKey(ai.getSerialKey())
                    .requestType(reqType)
                    .status(InspectionRequestStatus.OPEN)
                    .reason(reason)
                    .build();
            inspectionRequestRepository.save(req);
        }
    }

    // ==================== DELETE ====================

    /**
     * Xóa máy — chỉ cho phép khi máy chưa từng phát sinh giao dịch lịch sử.
     * Chỉ ADMIN mới được xóa (kiểm soát tại Controller).
     */
    @Transactional
    public void deleteMachine(String serial, String username) {
        String key = SerialRegistry.normalizeSerialKey(serial);

        // Bảo vệ tính toàn vẹn dữ liệu: Không cho xóa máy đã có chu kỳ đóng (đã bán / trả)
        boolean hasClosedCycles = !closedCycleRepository.findBySerialKeyOrderByClosedAtDesc(key).isEmpty();
        if (hasClosedCycles) {
            throw new IllegalStateException("Máy có serial '" + serial + "' đã có lịch sử chu kỳ trong hệ thống. Không thể xóa cứng để bảo vệ tính toàn vẹn dữ liệu.");
        }

        // Xóa tất cả InspectionRequest liên quan đến chu kỳ của máy
        activeInventoryRepository.findBySerialKey(key).ifPresent(ai -> {
            List<InspectionRequest> requests = inspectionRequestRepository.findByCycleId(ai.getCycleId());
            if (!requests.isEmpty()) {
                inspectionRequestRepository.deleteAll(requests);
            }
            activeInventoryRepository.delete(ai);
        });

        // Xóa SerialRegistry
        serialRegistryRepository.findBySerialKey(key).ifPresent(serialRegistryRepository::delete);

        log.info("Đã xóa máy {} bởi {}", serial, username);
    }

    // ==================== BULK ====================

    public Map<String, Object> importBulkMachines(BulkMachineImportRequest bulkRequest, String username) {
        List<String> successSerials = new ArrayList<>();
        List<Map<String, String>> errorSerials = new ArrayList<>();

        TransactionTemplate txTemplate = new TransactionTemplate(transactionManager);
        txTemplate.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);

        for (String serial : bulkRequest.getSerials()) {
            String trimmedSerial = serial.trim();
            if (trimmedSerial.isEmpty()) continue;

            MachineImportRequest singleRequest = MachineImportRequest.builder()
                    .serial(trimmedSerial)
                    .brand(bulkRequest.getCommonConfig().getBrand())
                    .productLine(bulkRequest.getCommonConfig().getProductLine())
                    .modelFull(bulkRequest.getCommonConfig().getModelFull())
                    .segment(bulkRequest.getCommonConfig().getSegment())
                    .cpu(bulkRequest.getCommonConfig().getCpu())
                    .gpu(bulkRequest.getCommonConfig().getGpu())
                    .ram(bulkRequest.getCommonConfig().getRam())
                    .ssd(bulkRequest.getCommonConfig().getSsd())
                    .touchscreen(bulkRequest.getCommonConfig().getTouchscreen())
                    .screenSize(bulkRequest.getCommonConfig().getScreenSize())
                    .price(bulkRequest.getCommonConfig().getPrice())
                    .notes(bulkRequest.getCommonConfig().getNotes())
                    .importType(bulkRequest.getCommonConfig().getImportType())
                    .initialStatus(bulkRequest.getCommonConfig().getInitialStatus())
                    .importDate(bulkRequest.getCommonConfig().getImportDate())
                    .warrantyPeriod(bulkRequest.getCommonConfig().getWarrantyPeriod())
                    .warrantyExpiry(bulkRequest.getCommonConfig().getWarrantyExpiry())
                    .batchId(bulkRequest.getCommonConfig().getBatchId())
                    .build();

            try {
                txTemplate.executeWithoutResult(status -> importSingleMachine(singleRequest, username));
                successSerials.add(trimmedSerial);
            } catch (com.qkshop.tonkho.exception.DuplicateSerialException e) {
                errorSerials.add(Map.of("serial", trimmedSerial, "error", "Trùng lặp serial"));
            } catch (Exception e) {
                errorSerials.add(Map.of("serial", trimmedSerial, "error", e.getMessage() != null ? e.getMessage() : "Lỗi không xác định"));
            }
        }

        Map<String, Object> result = new HashMap<>();
        result.put("totalProcessed", successSerials.size() + errorSerials.size());
        result.put("successCount", successSerials.size());
        result.put("errorCount", errorSerials.size());
        result.put("successSerials", successSerials);
        result.put("errorDetails", errorSerials);
        return result;
    }

    public Map<String, Object> importBulkFromExcel(org.springframework.web.multipart.MultipartFile file, String username) {
        List<String> successSerials = new ArrayList<>();
        List<Map<String, String>> errorSerials = new ArrayList<>();

        TransactionTemplate txTemplate = new TransactionTemplate(transactionManager);
        txTemplate.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);

        try (java.io.InputStream is = file.getInputStream();
             org.apache.poi.ss.usermodel.Workbook workbook = org.apache.poi.ss.usermodel.WorkbookFactory.create(is)) {

            org.apache.poi.ss.usermodel.Sheet sheet = workbook.getSheetAt(0);
            java.util.Iterator<org.apache.poi.ss.usermodel.Row> rows = sheet.iterator();
            int rowNumber = 0;

            while (rows.hasNext()) {
                org.apache.poi.ss.usermodel.Row currentRow = rows.next();
                if (rowNumber == 0) { rowNumber++; continue; }

                try {
                    String serial = getCellValueAsString(currentRow.getCell(0));
                    if (serial == null || serial.trim().isEmpty()) {
                        rowNumber++;
                        continue;
                    }

                    MachineImportRequest req = MachineImportRequest.builder()
                            .serial(serial.trim())
                            .brand(getCellValueAsString(currentRow.getCell(1)))
                            .productLine(getCellValueAsString(currentRow.getCell(2)))
                            .modelFull(getCellValueAsString(currentRow.getCell(3)))
                            .segment(getCellValueAsString(currentRow.getCell(4)))
                            .cpu(getCellValueAsString(currentRow.getCell(5)))
                            .gpu(getCellValueAsString(currentRow.getCell(6)))
                            .ram(getCellValueAsString(currentRow.getCell(7)))
                            .ssd(getCellValueAsString(currentRow.getCell(8)))
                            .touchscreen(getCellValueAsString(currentRow.getCell(9)))
                            .importType(Optional.ofNullable(getCellValueAsString(currentRow.getCell(10))).filter(s -> !s.isEmpty()).orElse("MUA/NHẬP HÀNG"))
                            .initialStatus(Optional.ofNullable(getCellValueAsString(currentRow.getCell(11))).filter(s -> !s.isEmpty()).orElse("SẴN SÀNG BÁN"))
                            .price(parseBigDecimal(getCellValueAsString(currentRow.getCell(12))))
                            .importDate(getCellValueAsString(currentRow.getCell(13)))
                            .warrantyPeriod(getCellValueAsString(currentRow.getCell(14)))
                            .screenSize(getCellValueAsString(currentRow.getCell(15)))
                            .warrantyExpiry(parseExcelLocalDate(getCellValueAsString(currentRow.getCell(16))))
                            .notes(getCellValueAsString(currentRow.getCell(17)))
                            .build();

                    txTemplate.executeWithoutResult(status -> importSingleMachine(req, username));
                    successSerials.add(serial.trim());

                } catch (com.qkshop.tonkho.exception.DuplicateSerialException e) {
                    errorSerials.add(Map.of("row", String.valueOf(rowNumber + 1), "error", "Trùng lặp serial"));
                } catch (Exception e) {
                    errorSerials.add(Map.of("row", String.valueOf(rowNumber + 1), "error", e.getMessage() != null ? e.getMessage() : "Lỗi dòng"));
                }
                rowNumber++;
            }
        } catch (Exception e) {
            throw new RuntimeException("Lỗi đọc file Excel: " + e.getMessage());
        }

        Map<String, Object> result = new HashMap<>();
        result.put("totalProcessed", successSerials.size() + errorSerials.size());
        result.put("successCount", successSerials.size());
        result.put("errorCount", errorSerials.size());
        result.put("successSerials", successSerials);
        result.put("errorDetails", errorSerials);
        return result;
    }

    public Map<String, Object> previewBulkFromExcel(org.springframework.web.multipart.MultipartFile file) {
        List<Map<String, Object>> validMachines = new ArrayList<>();
        List<Map<String, String>> errorSerials = new ArrayList<>();
        Set<String> seenSerials = new HashSet<>();

        try (java.io.InputStream is = file.getInputStream();
             org.apache.poi.ss.usermodel.Workbook workbook = org.apache.poi.ss.usermodel.WorkbookFactory.create(is)) {

            org.apache.poi.ss.usermodel.Sheet sheet = workbook.getSheetAt(0);
            java.util.Iterator<org.apache.poi.ss.usermodel.Row> rows = sheet.iterator();
            int rowNumber = 0;

            while (rows.hasNext()) {
                org.apache.poi.ss.usermodel.Row currentRow = rows.next();
                if (rowNumber == 0) { rowNumber++; continue; }

                try {
                    String serial = getCellValueAsString(currentRow.getCell(0));
                    if (serial == null || serial.trim().isEmpty()) {
                        rowNumber++;
                        continue;
                    }
                    String trimmedSerial = serial.trim();

                    if (seenSerials.contains(trimmedSerial)) {
                        errorSerials.add(Map.of("row", String.valueOf(rowNumber + 1), "error", "Trùng lặp trong file (" + trimmedSerial + ")"));
                        rowNumber++;
                        continue;
                    }
                    seenSerials.add(trimmedSerial);

                    String brand = getCellValueAsString(currentRow.getCell(1));
                    String productLine = getCellValueAsString(currentRow.getCell(2));
                    String modelFull = getCellValueAsString(currentRow.getCell(3));
                    String segment = getCellValueAsString(currentRow.getCell(4));
                    String cpu = getCellValueAsString(currentRow.getCell(5));
                    String gpu = getCellValueAsString(currentRow.getCell(6));
                    String ram = getCellValueAsString(currentRow.getCell(7));
                    String ssd = getCellValueAsString(currentRow.getCell(8));
                    String touchscreen = getCellValueAsString(currentRow.getCell(9));
                    String importType = Optional.ofNullable(getCellValueAsString(currentRow.getCell(10))).filter(s -> !s.isEmpty()).orElse("MUA/NHẬP HÀNG");
                    String initialStatus = Optional.ofNullable(getCellValueAsString(currentRow.getCell(11))).filter(s -> !s.isEmpty()).orElse("SẴN SÀNG BÁN");
                    BigDecimal price = parseBigDecimal(getCellValueAsString(currentRow.getCell(12)));
                    String importDate = getCellValueAsString(currentRow.getCell(13));
                    String warrantyPeriod = getCellValueAsString(currentRow.getCell(14));
                    String screenSize = getCellValueAsString(currentRow.getCell(15));
                    java.time.LocalDate warrantyExpiry = parseExcelLocalDate(getCellValueAsString(currentRow.getCell(16)));
                    String notes = getCellValueAsString(currentRow.getCell(17));

                    String configKey = String.format("%s|%s|%s|%s|%s|%s|%s|%s|%s|%s|%s|%s|%s|%s|%s|%s",
                            brand, productLine, modelFull, segment, cpu, gpu, ram, ssd, touchscreen, screenSize,
                            importType, initialStatus, price, importDate, warrantyPeriod, warrantyExpiry, notes);

                    Map<String, Object> machine = new HashMap<>();
                    machine.put("serial", trimmedSerial);
                    machine.put("brand", brand);
                    machine.put("productLine", productLine);
                    machine.put("modelFull", modelFull);
                    machine.put("segment", segment);
                    machine.put("cpu", cpu);
                    machine.put("gpu", gpu);
                    machine.put("ram", ram);
                    machine.put("ssd", ssd);
                    machine.put("touchscreen", touchscreen);
                    machine.put("screenSize", screenSize);
                    machine.put("importType", importType);
                    machine.put("initialStatus", initialStatus);
                    machine.put("price", price);
                    machine.put("importDate", importDate);
                    machine.put("warrantyPeriod", warrantyPeriod);
                    machine.put("warrantyExpiry", warrantyExpiry != null ? warrantyExpiry.toString() : null);
                    machine.put("notes", notes);
                    machine.put("configKey", configKey);
                    validMachines.add(machine);

                } catch (Exception e) {
                    errorSerials.add(Map.of("row", String.valueOf(rowNumber + 1), "error", e.getMessage() != null ? e.getMessage() : "Lỗi dòng"));
                }
                rowNumber++;
            }
        } catch (Exception e) {
            throw new RuntimeException("Lỗi đọc file Excel: " + e.getMessage());
        }

        Map<String, List<Map<String, Object>>> grouped = new HashMap<>();
        for (Map<String, Object> m : validMachines) {
            grouped.computeIfAbsent((String) m.get("configKey"), k -> new ArrayList<>()).add(m);
        }

        List<Map<String, Object>> previewGroups = new ArrayList<>();
        for (List<Map<String, Object>> group : grouped.values()) {
            Map<String, Object> groupInfo = new HashMap<>(group.get(0));
            groupInfo.remove("serial");
            groupInfo.remove("configKey");
            List<String> serials = group.stream().map(m -> (String) m.get("serial")).toList();
            groupInfo.put("serials", serials);
            groupInfo.put("count", serials.size());
            previewGroups.add(groupInfo);
        }

        Map<String, Object> result = new HashMap<>();
        result.put("totalValid", validMachines.size());
        result.put("groups", previewGroups);
        result.put("errorDetails", errorSerials);
        return result;
    }

    // ==================== HELPERS ====================

    private Map<String, Object> buildDetailFromActiveInventory(ActiveInventory ai) {
        Map<String, Object> detail = new HashMap<>();
        detail.put("serial", ai.getSerialKey());
        detail.put("cycleId", ai.getCycleId());
        detail.put("state", ai.getState().name());
        detail.put("intakeType", ai.getIntakeType() != null ? ai.getIntakeType().name() : null);
        LocalDateTime now = LocalDateTime.now();
        long storageDays = InventoryDurationHelper.calculateStorageDays(ai, now);
        long pausedDays = InventoryDurationHelper.calculateTotalPausedDays(ai, now);
        detail.put("intakeAt", ai.getIntakeAt());
        detail.put("readyAt", ai.getReadyAt());
        detail.put("storageDays", storageDays);
        detail.put("pausedDays", pausedDays);
        detail.put("sellableDays", InventoryDurationHelper.calculateSellableDays(storageDays, pausedDays));
        detail.put("salePrice", ai.getSalePrice());
        detail.put("note", ai.getNote());
        detail.put("warrantyPeriod", ai.getWarrantyPeriod());
        detail.put("warrantyExpiry", ai.getWarrantyExpiry());
        detail.put("sourceModelText", ai.getSourceModelText());
        detail.put("configId", ai.getConfig() != null ? ai.getConfig().getConfigId() : null);

        if (ai.getConfig() != null) {
            SalesConfig cfg = ai.getConfig();
            detail.put("ram", cfg.getRamCode());
            detail.put("ssd", cfg.getSsdCode());
            detail.put("configDisplayName", CatalogService.ensureTouchInDisplayName(cfg));
            if (cfg.getVariant() != null) {
                detail.put("cpu", cfg.getVariant().getCpuCode());
                detail.put("gpu", cfg.getVariant().getGpuCode());
                detail.put("touch", cfg.getVariant().getTouchFlag());
                detail.put("screenSize", cfg.getVariant().getScreenSize());
                if (cfg.getVariant().getPlatform() != null) {
                    detail.put("platform", cfg.getVariant().getPlatform().getDisplayName());
                    detail.put("platformCode", cfg.getVariant().getPlatform().getPlatformCode());
                    if (cfg.getVariant().getPlatform().getModelLine() != null) {
                        detail.put("productLine", cfg.getVariant().getPlatform().getModelLine().getModelLineName());
                        detail.put("segment", cfg.getVariant().getPlatform().getModelLine().getSegmentCode().name());
                        if (cfg.getVariant().getPlatform().getModelLine().getBrand() != null) {
                            detail.put("brand", cfg.getVariant().getPlatform().getModelLine().getBrand().getBrandName());
                        }
                    }
                }
            }
        }
        return detail;
    }

    private Map<String, Object> buildDetailFromClosedCycle(ClosedCycle cc, List<ClosedCycle> history) {
        Map<String, Object> detail = new HashMap<>();
        detail.put("serial", cc.getSerialKey());
        detail.put("cycleId", cc.getCycleId());
        detail.put("state", "CLOSED");
        detail.put("closeType", cc.getCloseType().name());
        long storageDays = InventoryDurationHelper.calculateStorageDays(cc);
        long pausedDays = InventoryDurationHelper.calculateTotalPausedDays(cc);
        detail.put("closedAt", cc.getClosedAt());
        detail.put("intakeAt", cc.getIntakeAt());
        detail.put("storageDays", storageDays);
        detail.put("pausedDays", pausedDays);
        detail.put("sellableDays", InventoryDurationHelper.calculateSellableDays(storageDays, pausedDays));
        detail.put("salePrice", cc.getSalePriceSnapshot());
        detail.put("customerName", cc.getCustomerName());
        detail.put("customerPhone", cc.getCustomerPhone());
        detail.put("warrantyPeriod", cc.getWarrantyPeriod());
        detail.put("warrantyExpiry", cc.getWarrantyExpiry());
        detail.put("sourceModelText", cc.getSourceModelText());
        detail.put("configId", cc.getConfig() != null ? cc.getConfig().getConfigId() : null);

        if (cc.getConfig() != null) {
            SalesConfig cfg = cc.getConfig();
            detail.put("ram", cfg.getRamCode());
            detail.put("ssd", cfg.getSsdCode());
            detail.put("configDisplayName", CatalogService.ensureTouchInDisplayName(cfg));
            if (cfg.getVariant() != null) {
                detail.put("cpu", cfg.getVariant().getCpuCode());
                detail.put("gpu", cfg.getVariant().getGpuCode());
                detail.put("touch", cfg.getVariant().getTouchFlag());
                detail.put("screenSize", cfg.getVariant().getScreenSize());
                if (cfg.getVariant().getPlatform() != null) {
                    detail.put("platform", cfg.getVariant().getPlatform().getDisplayName());
                    detail.put("platformCode", cfg.getVariant().getPlatform().getPlatformCode());
                    if (cfg.getVariant().getPlatform().getModelLine() != null) {
                        detail.put("productLine", cfg.getVariant().getPlatform().getModelLine().getModelLineName());
                        detail.put("segment", cfg.getVariant().getPlatform().getModelLine().getSegmentCode().name());
                        if (cfg.getVariant().getPlatform().getModelLine().getBrand() != null) {
                            detail.put("brand", cfg.getVariant().getPlatform().getModelLine().getBrand().getBrandName());
                        }
                    }
                }
            }
        }

        detail.put("history", history);
        return detail;
    }

    private java.time.LocalDate parseExcelLocalDate(String raw) {
        if (raw == null || raw.trim().isEmpty()) return null;
        String s = raw.trim();
        try {
            return java.time.LocalDate.parse(s);
        } catch (Exception e1) {
            try {
                return java.time.LocalDate.parse(s, java.time.format.DateTimeFormatter.ofPattern("d/M/yyyy"));
            } catch (Exception e2) {
                return null;
            }
        }
    }

    private String getCellValueAsString(org.apache.poi.ss.usermodel.Cell cell) {
        if (cell == null) return "";
        return switch (cell.getCellType()) {
            case STRING -> cell.getStringCellValue();
            case NUMERIC -> {
                if (org.apache.poi.ss.usermodel.DateUtil.isCellDateFormatted(cell)) {
                    java.time.LocalDate ld = cell.getLocalDateTimeCellValue().toLocalDate();
                    yield ld.toString();
                }
                yield String.valueOf((long) cell.getNumericCellValue());
            }
            case BOOLEAN -> String.valueOf(cell.getBooleanCellValue());
            default -> "";
        };
    }

    public org.springframework.core.io.ByteArrayResource generateExcelTemplate(List<MachineImportRequest> data) {
        try (org.apache.poi.xssf.usermodel.XSSFWorkbook workbook = new org.apache.poi.xssf.usermodel.XSSFWorkbook();
             java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream()) {
            
            org.apache.poi.ss.usermodel.Sheet sheet = workbook.createSheet("Template Nhập Máy");
            org.apache.poi.ss.usermodel.Row headerRow = sheet.createRow(0);
            
            String[] headers = {"Serial", "Hãng", "Dòng máy", "Model đầy đủ", "Phân khúc", "CPU", "GPU", "RAM", "SSD", "Cảm ứng", "Nghiệp vụ nhập", "Trạng thái", "Giá bán", "Ngày nhập", "Bảo hành", "Màn hình", "Hạn BH hãng", "Ghi chú"};
            for (int i = 0; i < headers.length; i++) {
                org.apache.poi.ss.usermodel.Cell cell = headerRow.createCell(i);
                cell.setCellValue(headers[i]);
                org.apache.poi.ss.usermodel.CellStyle style = workbook.createCellStyle();
                org.apache.poi.ss.usermodel.Font font = workbook.createFont();
                font.setBold(true);
                style.setFont(font);
                cell.setCellStyle(style);
            }

            if (data != null && !data.isEmpty()) {
                int rowIdx = 1;
                for (MachineImportRequest req : data) {
                    org.apache.poi.ss.usermodel.Row row = sheet.createRow(rowIdx++);
                    row.createCell(0).setCellValue(req.getSerial() != null ? req.getSerial() : "");
                    row.createCell(1).setCellValue(req.getBrand() != null ? req.getBrand() : "");
                    row.createCell(2).setCellValue(req.getProductLine() != null ? req.getProductLine() : "");
                    row.createCell(3).setCellValue(req.getModelFull() != null ? req.getModelFull() : "");
                    row.createCell(4).setCellValue(req.getSegment() != null ? req.getSegment() : "");
                    row.createCell(5).setCellValue(req.getCpu() != null ? req.getCpu() : "");
                    row.createCell(6).setCellValue(req.getGpu() != null ? req.getGpu() : "");
                    row.createCell(7).setCellValue(req.getRam() != null ? req.getRam() : "");
                    row.createCell(8).setCellValue(req.getSsd() != null ? req.getSsd() : "");
                    row.createCell(9).setCellValue(req.getTouchscreen() != null ? req.getTouchscreen() : "");
                    row.createCell(10).setCellValue(req.getImportType() != null ? req.getImportType() : "MUA/NHẬP HÀNG");
                    row.createCell(11).setCellValue(req.getInitialStatus() != null ? req.getInitialStatus() : "SẴN SÀNG BÁN");
                    if (req.getPrice() != null) {
                        row.createCell(12).setCellValue(req.getPrice().doubleValue());
                    } else {
                        row.createCell(12).setCellValue("");
                    }
                    row.createCell(13).setCellValue(req.getImportDate() != null ? req.getImportDate() : "");
                    row.createCell(14).setCellValue(req.getWarrantyPeriod() != null ? req.getWarrantyPeriod() : "");
                    row.createCell(15).setCellValue(req.getScreenSize() != null ? req.getScreenSize() : "");
                    row.createCell(16).setCellValue(req.getWarrantyExpiry() != null ? req.getWarrantyExpiry().toString() : "");
                    row.createCell(17).setCellValue(req.getNotes() != null ? req.getNotes() : "");
                }
            }

            for (int i = 0; i < headers.length; i++) {
                sheet.autoSizeColumn(i);
            }

            // Add Data Validation (Dropdowns)
            addValidationToSheet(sheet, 4, new String[]{"Văn phòng (Office)", "Gaming", "Máy trạm (Workstation)", "MacBook"});
            addValidationToSheet(sheet, 7, new String[]{"4GB", "8GB", "16GB", "32GB", "64GB"});
            addValidationToSheet(sheet, 8, new String[]{"128GB", "256GB", "512GB", "1TB", "2TB"});
            addValidationToSheet(sheet, 9, new String[]{"Không cảm ứng", "Cảm ứng"});
            addValidationToSheet(sheet, 10, new String[]{"MUA/NHẬP HÀNG", "THU LẠI CỦA KHÁCH", "KHÁCH ĐỔI/TRẢ", "TỒN ĐẦU KỲ"});
            addValidationToSheet(sheet, 11, new String[]{"SẴN SÀNG BÁN", "CẦN KIỂM TRA"});
            addValidationToSheet(sheet, 14, new String[]{"BH phần cứng 3 tháng", "BH phần cứng 6 tháng", "BH phần cứng 9 tháng", "BH phần cứng 12 tháng", "Bảo hành hãng", "Bảo hành FPT", "Bảo hành TGDD", "Bảo hành DMX", "Không BH"});

            workbook.write(out);
            return new org.springframework.core.io.ByteArrayResource(out.toByteArray());
        } catch (Exception e) {
            throw new RuntimeException("Lỗi tạo file Excel: " + e.getMessage());
        }
    }

    private void addValidationToSheet(org.apache.poi.ss.usermodel.Sheet sheet, int colIdx, String[] options) {
        org.apache.poi.ss.usermodel.DataValidationHelper validationHelper = sheet.getDataValidationHelper();
        org.apache.poi.ss.util.CellRangeAddressList addressList = new org.apache.poi.ss.util.CellRangeAddressList(1, 1000, colIdx, colIdx);
        org.apache.poi.ss.usermodel.DataValidationConstraint constraint = validationHelper.createExplicitListConstraint(options);
        org.apache.poi.ss.usermodel.DataValidation dataValidation = validationHelper.createValidation(constraint, addressList);
        dataValidation.setSuppressDropDownArrow(true);
        dataValidation.setShowErrorBox(true);
        sheet.addValidationData(dataValidation);
    }

    private BigDecimal parseBigDecimal(String val) {
        if (val == null || val.trim().isEmpty()) return null;
        try { return new BigDecimal(val.trim()); } catch (Exception e) { return null; }
    }

    /**
     * Nhập lại máy về kho từ luồng xuất khác / đóng chu kỳ (Hoàn tác xuất khác).
     */
    @Transactional(rollbackFor = Exception.class)
    public ActiveInventory reopenExportedMachine(String serial, Map<String, Object> payload, String username) {
        String key = SerialRegistry.normalizeSerialKey(serial);
        // Kiểm tra xem máy có đang trong ActiveInventory không
        if (activeInventoryRepository.findBySerialKey(key).isPresent()) {
            throw new IllegalStateException("Máy có Serial " + serial + " hiện đang tồn tại trong kho hoạt động.");
        }

        // Tìm ClosedCycle gần nhất của serial này
        List<ClosedCycle> closedList = closedCycleRepository.findBySerialKeyOrderByClosedAtDesc(key);
        if (closedList.isEmpty()) {
            throw new ResourceNotFoundException("Không tìm thấy dữ liệu xuất kho của máy có Serial: " + serial);
        }
        ClosedCycle latestClosed = closedList.get(0);

        String targetStateStr = payload != null && payload.get("targetState") != null
                ? payload.get("targetState").toString().trim().toUpperCase()
                : "READY";
        CycleState nextState = "NEEDS_INSPECTION".equalsIgnoreCase(targetStateStr)
                ? CycleState.NEEDS_INSPECTION
                : CycleState.READY;

        String reason = payload != null && payload.get("reason") != null
                ? payload.get("reason").toString().trim()
                : "Nhập lại máy về kho từ luồng xuất khác";

        String newCycleId = "CYC-" + System.currentTimeMillis() + "-" + java.util.UUID.randomUUID().toString().substring(0, 8);

        BigDecimal price = latestClosed.getSalePriceSnapshot();
        if ((price == null || price.compareTo(BigDecimal.ZERO) <= 0) && latestClosed.getConfig() != null) {
            price = latestClosed.getConfig().getDefaultSalePrice();
        }

        LocalDateTime now = LocalDateTime.now();
        ActiveInventory ai = ActiveInventory.builder()
                .cycleId(newCycleId)
                .serialKey(key)
                .config(latestClosed.getConfig())
                .sourceModelText(latestClosed.getSourceModelText())
                .intakeType(latestClosed.getIntakeType() != null ? latestClosed.getIntakeType() : com.qkshop.tonkho.intake.IntakeType.OPENING_BALANCE)
                .intakeAt(now)
                .state(nextState)
                .readyAt(nextState == CycleState.READY ? now : null)
                .lastPausedAt(nextState == CycleState.NEEDS_INSPECTION ? now : null)
                .salePrice(price)
                .note("Nhập lại kho từ máy xuất khác (" + (latestClosed.getSourceReference() != null ? latestClosed.getSourceReference() : latestClosed.getCycleId()) + "): " + reason)
                .warrantyPeriod(latestClosed.getWarrantyPeriod())
                .warrantyExpiry(latestClosed.getWarrantyExpiry())
                .build();
        ai = activeInventoryRepository.save(ai);

        if (nextState == CycleState.NEEDS_INSPECTION) {
            ensureOpenInspectionRequest(ai, reason);
        }

        // Cập nhật SerialRegistry
        serialRegistryRepository.findBySerialKey(key).ifPresentOrElse(sr -> {
            sr.setCurrentCycleId(newCycleId);
            sr.setCurrentState(nextState);
            serialRegistryRepository.save(sr);
        }, () -> {
            SerialRegistry newSr = SerialRegistry.builder()
                    .serialKey(key)
                    .currentCycleId(newCycleId)
                    .currentState(nextState)
                    .build();
            serialRegistryRepository.save(newSr);
        });

        // Ghi EventLog
        EventLog event = EventLog.builder()
                .eventId("EVT-" + System.currentTimeMillis() + "-" + java.util.UUID.randomUUID().toString().substring(0, 8))
                .idempotencyKey(java.util.UUID.randomUUID().toString())
                .eventType(com.qkshop.tonkho.core.enums.EventType.INTAKE_CREATED)
                .entityType("ACTIVE_INVENTORY")
                .entityId(newCycleId)
                .serialKey(key)
                .cycleId(newCycleId)
                .sourceType(com.qkshop.tonkho.core.enums.SourceType.WEB_APP)
                .actor(username)
                .notes("Hoàn tác/Nhập lại kho từ máy xuất khác: " + reason)
                .build();
        eventLogRepository.save(event);

        // Đánh dấu vào ClosedCycle cũ
        latestClosed.setCloseReason((latestClosed.getCloseReason() != null ? latestClosed.getCloseReason() + " | " : "") + "[ĐÃ NHẬP LẠI KHO BỞI " + username + "]: " + reason);
        closedCycleRepository.save(latestClosed);

        return ai;
    }
}
