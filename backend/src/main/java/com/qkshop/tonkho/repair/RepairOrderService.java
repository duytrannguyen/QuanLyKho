package com.qkshop.tonkho.repair;

import com.qkshop.tonkho.salesreport.SourceNormalizer;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

@Slf4j
@Service
@RequiredArgsConstructor
public class RepairOrderService {

    private final RepairOrderRepository repairOrderRepository;
    private final RepairOrderItemRepository repairOrderItemRepository;
    private final com.qkshop.tonkho.accessory.AccessoryRepository accessoryRepository;
    private final com.qkshop.tonkho.accessory.AccessoryHistoryRepository accessoryHistoryRepository;
    private final com.qkshop.tonkho.salesreport.OrderDataSyncService orderDataSyncService;
    private final com.qkshop.tonkho.part.PartService partService;
    private final com.qkshop.tonkho.part.PartRepository partRepository;
    private final com.qkshop.tonkho.part.PartHistoryRepository partHistoryRepository;
    private final com.qkshop.tonkho.core.service.InvoiceCodeService invoiceCodeService;
    private final com.qkshop.tonkho.inventory.ClosedCycleRepository closedCycleRepository;
    private final com.qkshop.tonkho.inventory.ActiveInventoryRepository activeInventoryRepository;
    private final com.qkshop.tonkho.salesreport.SalesOrderRepository salesOrderRepository;
    private final com.qkshop.tonkho.crm.CrmQueryService crmQueryService;

    private static final java.time.format.DateTimeFormatter VN_DATE_FMT =
            java.time.format.DateTimeFormatter.ofPattern("dd/MM/yyyy");

    public List<RepairOrder> getAllOrders(String keyword) {
        return getAllOrders(keyword, null);
    }

    public List<RepairOrder> getAllOrders(String keyword, String intakeWarrantyType) {
        List<RepairOrder> list;
        if (keyword != null && !keyword.trim().isEmpty()) {
            list = repairOrderRepository.searchOrders(keyword.trim());
        } else {
            list = repairOrderRepository.findAllByOrderByCreatedDateDesc();
        }
        String normalizedFilter = normalizeIntakeWarrantyType(intakeWarrantyType);
        if (normalizedFilter != null) {
            return list.stream()
                    .filter(o -> normalizedFilter.equals(resolveEffectiveIntakeWarrantyType(o)))
                    .toList();
        }
        return list;
    }

    public static String normalizeIntakeWarrantyType(Object raw) {
        if (raw == null) return null;
        String s = raw.toString().trim().toUpperCase(java.util.Locale.ROOT);
        if (s.isEmpty() || "ALL".equals(s)) return null;
        if ("IN_WARRANTY".equals(s) || "CON_HAN".equals(s) || "CON_BAO_HANH".equals(s)
                || s.contains("CÒN HẠN") || s.contains("CON HAN") || "VALID".equals(s)) {
            return RepairOrder.WARRANTY_TYPE_IN_WARRANTY;
        }
        if ("OUT_OF_WARRANTY".equals(s) || "HET_HAN".equals(s) || "HET_BAO_HANH".equals(s)
                || s.contains("HẾT HẠN") || s.contains("HET HAN") || s.contains("HẾT BẢO HÀNH")
                || "EXPIRED".equals(s)) {
            return RepairOrder.WARRANTY_TYPE_OUT_OF_WARRANTY;
        }
        if ("SERVICE_MACHINE".equals(s) || "MAY_DICH_VU".equals(s) || "MAY_LAM_DICH_VU".equals(s)
                || "DICH_VU".equals(s) || s.contains("DỊCH VỤ") || s.contains("DICH VU")
                || "EXTERNAL".equals(s) || "EXTERNAL_MACHINE".equals(s)) {
            return RepairOrder.WARRANTY_TYPE_SERVICE_MACHINE;
        }
        return null;
    }

    public static String resolveEffectiveIntakeWarrantyType(RepairOrder order) {
        if (order == null) return RepairOrder.WARRANTY_TYPE_SERVICE_MACHINE;
        String normalized = normalizeIntakeWarrantyType(order.getIntakeWarrantyType());
        if (normalized != null) return normalized;
        if (order.getItems() != null) {
            boolean hasMachineWarranty = order.getItems().stream()
                    .anyMatch(it -> it.getWarrantyPeriod() != null
                            && it.getWarrantyPeriod().toLowerCase(java.util.Locale.ROOT).contains("theo bh"));
            if (hasMachineWarranty) {
                return RepairOrder.WARRANTY_TYPE_IN_WARRANTY;
            }
        }
        if (order.getMachineWarrantyExpiry() != null && order.getCreatedDate() != null) {
            return !order.getCreatedDate().toLocalDate().isAfter(order.getMachineWarrantyExpiry())
                    ? RepairOrder.WARRANTY_TYPE_IN_WARRANTY
                    : RepairOrder.WARRANTY_TYPE_OUT_OF_WARRANTY;
        }
        if (order.getSourceOrderCode() != null && !order.getSourceOrderCode().isBlank()) {
            return RepairOrder.WARRANTY_TYPE_OUT_OF_WARRANTY;
        }
        return RepairOrder.WARRANTY_TYPE_SERVICE_MACHINE;
    }

    public RepairOrder getOrderById(Long id) {
        return repairOrderRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Không tìm thấy đơn dịch vụ sửa chữa với ID: " + id));
    }

    @Transactional(rollbackFor = Exception.class)
    public RepairOrder createRepairOrder(Map<String, Object> payload) {
        String customerName = (String) payload.get("customerName");
        String customerPhone = (String) payload.get("customerPhone");
        String deviceModel = (String) payload.get("deviceModel");

        if (customerName == null || customerName.trim().isEmpty()) {
            throw new IllegalArgumentException("Vui lòng nhập tên khách hàng");
        }
        if (customerPhone == null || customerPhone.trim().isEmpty()) {
            throw new IllegalArgumentException("Vui lòng nhập số điện thoại khách");
        }
        String normalizedPhone = com.qkshop.tonkho.crm.PhoneNormalizer.normalize(customerPhone);
        if (normalizedPhone == null) {
            throw new IllegalArgumentException("Số điện thoại không hợp lệ (Vui lòng nhập 10 chữ số, bắt đầu bằng 03, 05, 07, 08, 09)");
        }
        customerPhone = normalizedPhone;
        if (deviceModel == null || deviceModel.trim().isEmpty()) {
            throw new IllegalArgumentException("Vui lòng nhập tên máy của khách (VD: Dell XPS 9500)");
        }

        List<Map<String, Object>> rawItemsReq = (List<Map<String, Object>>) payload.get("services");
        List<Map<String, Object>> itemsReq = new java.util.ArrayList<>();
        if (rawItemsReq != null) {
            for (Map<String, Object> row : rawItemsReq) {
                if (row != null && row.get("serviceName") != null && !row.get("serviceName").toString().trim().isEmpty()) {
                    itemsReq.add(row);
                }
            }
        }

        boolean hasExplicitCreatedDate = false;
        LocalDateTime createdDate = LocalDateTime.now();
        Object dateObj = payload.get("createdDate");
        if (dateObj != null && !dateObj.toString().trim().isEmpty()) {
            String strDate = dateObj.toString().trim();
            try {
                if (strDate.length() == 10) {
                    createdDate = java.time.LocalDate.parse(strDate).atStartOfDay();
                    hasExplicitCreatedDate = true;
                } else {
                    createdDate = LocalDateTime.parse(strDate);
                    hasExplicitCreatedDate = true;
                }
            } catch (Exception ignored) {}
        }

        // Sinh mã hóa đơn chuẩn 10 ký tự: SC + STT 4 số trong tháng + ddMM 4 số (Ví dụ: SC00010111)
        String orderCode = invoiceCodeService.generateRepairInvoiceCode(createdDate);

        String initialStatus = payload.get("status") != null && !payload.get("status").toString().trim().isEmpty()
                ? payload.get("status").toString().trim().toUpperCase()
                : "RECEIVED";
        boolean isInitialCompleted = "COMPLETED".equals(initialStatus);
        LocalDateTime initialCompletedAt = null;
        if (isInitialCompleted) {
            initialCompletedAt = parseCompletedAt(payload.get("completedAt"), payload.get("completedDate"));
            if (initialCompletedAt == null) {
                LocalDateTime now = LocalDateTime.now();
                initialCompletedAt = (hasExplicitCreatedDate && createdDate.toLocalDate().isBefore(now.toLocalDate()))
                        ? createdDate
                        : now;
            }
        }
        LocalDate warrantyBaseDate = isInitialCompleted ? initialCompletedAt.toLocalDate() : null;

        String deviceSerial = payload.get("deviceSerial") != null ? payload.get("deviceSerial").toString().trim() : null;
        if (deviceSerial != null && deviceSerial.isEmpty()) {
            deviceSerial = null;
        }
        String requestedSourceOrder = payload.get("sourceOrderCode") != null ? payload.get("sourceOrderCode").toString().trim() : null;
        if (requestedSourceOrder != null && requestedSourceOrder.isEmpty()) {
            requestedSourceOrder = null;
        }

        LocalDate baseDate = createdDate.toLocalDate();
        Map<String, Object> eligibility = checkWarrantyEligibility(deviceSerial, customerPhone, baseDate, requestedSourceOrder);

        // Kiểm tra tính hợp lệ bảo hành: Nếu máy đã thu lại thì từ chối tiếp nhận bảo hành miễn phí (0đ hoặc theo BH)
        if (Boolean.TRUE.equals(eligibility.get("isReturned"))) {
            String explicitWarrantyType = normalizeIntakeWarrantyType(payload.get("intakeWarrantyType"));
            if (RepairOrder.WARRANTY_TYPE_IN_WARRANTY.equals(explicitWarrantyType)) {
                throw new IllegalArgumentException("Từ chối phân loại Còn hạn bảo hành: Máy có số Serial " + deviceSerial
                        + " đã được shop thu lại về kho, gói bảo hành cũ đã BỊ HỦY. Chỉ tiếp nhận sửa chữa theo diện Hết hạn bảo hành (dịch vụ tính phí).");
            }
            for (Map<String, Object> itemReq : itemsReq) {
                BigDecimal price = parseBigDecimal(itemReq.get("price"), BigDecimal.ZERO);
                String wPeriod = itemReq.get("warrantyPeriod") != null ? itemReq.get("warrantyPeriod").toString().toLowerCase() : "";
                String sName = itemReq.get("serviceName") != null ? itemReq.get("serviceName").toString().toLowerCase() : "";
                if (price.compareTo(BigDecimal.ZERO) <= 0
                        || wPeriod.contains("theo bh")
                        || wPeriod.contains("bảo hành máy")
                        || sName.contains("bảo hành")
                        || sName.contains("rma")) {
                    throw new IllegalArgumentException("Từ chối tiếp nhận bảo hành: Máy có số Serial " + deviceSerial
                            + " đã được shop thu lại về kho. Toàn bộ gói bảo hành của khách hàng trước đó đã BỊ HỦY. Cửa hàng chỉ tiếp nhận sửa chữa dịch vụ tính phí (vui lòng nhập giá dịch vụ > 0đ).");
                }
            }
        }

        String resolvedIntakeWarrantyType = normalizeIntakeWarrantyType(payload.get("intakeWarrantyType"));
        if (resolvedIntakeWarrantyType == null) {
            resolvedIntakeWarrantyType = normalizeIntakeWarrantyType(eligibility.get("suggestedIntakeWarrantyType"));
        }
        if (resolvedIntakeWarrantyType == null) {
            resolvedIntakeWarrantyType = RepairOrder.WARRANTY_TYPE_SERVICE_MACHINE;
        }

        if (!RepairOrder.WARRANTY_TYPE_IN_WARRANTY.equals(resolvedIntakeWarrantyType)) {
            String typeText = RepairOrder.WARRANTY_TYPE_SERVICE_MACHINE.equals(resolvedIntakeWarrantyType)
                    ? "Máy làm dịch vụ"
                    : "Hết hạn bảo hành";
            for (Map<String, Object> itemReq : itemsReq) {
                String wPeriod = itemReq.get("warrantyPeriod") != null ? itemReq.get("warrantyPeriod").toString().toLowerCase() : "";
                String sName = itemReq.get("serviceName") != null ? itemReq.get("serviceName").toString().trim() : "Dịch vụ";
                if (wPeriod.contains("theo bh") || wPeriod.contains("bảo hành máy")) {
                    throw new IllegalArgumentException("Dịch vụ \"" + sName + "\": Máy tiếp nhận thuộc phân loại " + typeText + " nên không thể áp dụng gói \"Theo BH máy (Còn hạn)\". Vui lòng chọn thời hạn bảo hành riêng cho hạng mục sửa chữa (VD: Không bảo hành, Bao test 7 ngày, 1 Tháng, 6 Tháng...).");
                }
            }
        }

        String classificationNote = payload.get("warrantyClassificationNote") != null
                ? payload.get("warrantyClassificationNote").toString().trim()
                : null;
        if (classificationNote != null && classificationNote.isEmpty()) {
            classificationNote = null;
        }

        LocalDate machineWarrantyExpiry = null;
        if (payload.get("machineWarrantyExpiry") != null && !payload.get("machineWarrantyExpiry").toString().trim().isEmpty()) {
            try {
                machineWarrantyExpiry = LocalDate.parse(payload.get("machineWarrantyExpiry").toString().trim().substring(0, 10));
            } catch (Exception ignored) {}
        }
        if (machineWarrantyExpiry == null && eligibility.get("warrantyExpiry") instanceof LocalDate expDate) {
            machineWarrantyExpiry = expDate;
        }

        String resolvedSourceOrderCode = requestedSourceOrder;
        if (resolvedSourceOrderCode == null && eligibility.get("sourceOrderCode") != null) {
            String autoCode = eligibility.get("sourceOrderCode").toString().trim();
            if (!autoCode.isEmpty()) {
                resolvedSourceOrderCode = autoCode;
            }
        }

        String intakeCondition = payload.get("intakeCondition") != null ? payload.get("intakeCondition").toString().trim() : null;
        String accessoriesReceived = payload.get("accessoriesReceived") != null ? payload.get("accessoriesReceived").toString().trim() : null;
        LocalDate promisedDate = null;
        if (payload.get("promisedDate") != null && !payload.get("promisedDate").toString().trim().isEmpty()) {
            try {
                promisedDate = LocalDate.parse(payload.get("promisedDate").toString().trim());
            } catch (Exception ignored) {}
        }

        RepairOrder order = RepairOrder.builder()
                .orderCode(orderCode)
                .customerName(customerName.trim())
                .customerPhone(customerPhone.trim())
                .deviceModel(deviceModel.trim())
                .deviceSerial(deviceSerial)
                .intakeCondition(intakeCondition)
                .accessoriesReceived(accessoriesReceived)
                .promisedDate(promisedDate)
                .createdDate(createdDate)
                .completedAt(initialCompletedAt)
                .technicianName(payload.get("technicianName") != null ? payload.get("technicianName").toString().trim() : null)
                .note(payload.get("note") != null ? payload.get("note").toString().trim() : null)
                .intakeWarrantyType(resolvedIntakeWarrantyType)
                .warrantyClassificationNote(classificationNote)
                .machineWarrantyExpiry(machineWarrantyExpiry)
                .sourceOrderCode(resolvedSourceOrderCode)
                .status(initialStatus)
                .totalAmount(BigDecimal.ZERO)
                .build();

        BigDecimal totalAmount = BigDecimal.ZERO;

        for (Map<String, Object> itemReq : itemsReq) {
            String serviceName = (String) itemReq.get("serviceName");
            if (serviceName == null || serviceName.trim().isEmpty()) continue;

            int quantity = parseInteger(itemReq.get("quantity"), 1);
            BigDecimal price = parseBigDecimal(itemReq.get("price"), BigDecimal.ZERO);
            int warrantyMonths = parseInteger(itemReq.get("warrantyMonths"), 0);

            String warrantyPeriod = null;
            if (itemReq.get("warrantyPeriod") != null) {
                warrantyPeriod = itemReq.get("warrantyPeriod").toString().trim();
            }
            if ((warrantyPeriod == null || warrantyPeriod.isEmpty()) && warrantyMonths > 0) {
                warrantyPeriod = warrantyMonths + " Tháng";
            }

            // Thời hạn bảo hành chỉ bắt đầu tính khi phiếu ở trạng thái 3 (COMPLETED)
            LocalDate warrantyExpiry = null;
            if (isInitialCompleted) {
                if (itemReq.get("warrantyExpiry") != null && !itemReq.get("warrantyExpiry").toString().trim().isEmpty()) {
                    try {
                        warrantyExpiry = LocalDate.parse(itemReq.get("warrantyExpiry").toString().trim());
                    } catch (Exception ignored) {}
                }
                if (warrantyExpiry == null) {
                    warrantyExpiry = calculateItemWarrantyExpiry(warrantyBaseDate, warrantyPeriod, warrantyMonths);
                }
            }

            String sku = (String) itemReq.get("sku");
            if (!"CANCELLED".equals(initialStatus) && sku != null && !sku.trim().isEmpty()) {
                deductItemStock(sku.trim(), quantity, price, orderCode, customerName.trim(), customerPhone.trim(), deviceModel.trim(), order.getTechnicianName());
            }

            RepairOrderItem item = RepairOrderItem.builder()
                    .serviceName(serviceName.trim())
                    .sku(sku != null && !sku.trim().isEmpty() ? sku.trim() : null)
                    .quantity(quantity)
                    .price(price)
                    .warrantyMonths(warrantyMonths)
                    .warrantyPeriod(warrantyPeriod)
                    .warrantyExpiry(warrantyExpiry)
                    .note((String) itemReq.get("note"))
                    .build();

            order.addItem(item);
            totalAmount = totalAmount.add(price.multiply(BigDecimal.valueOf(quantity)));
        }

        order.setTotalAmount(totalAmount);
        RepairOrder saved = repairOrderRepository.save(order);

        // Tự động đồng bộ sang sổ cái SalesOrder để Báo cáo Doanh số ghi nhận đầy đủ
        syncRepairOrderToSalesOrder(saved);

        return saved;
    }

    @Transactional(rollbackFor = Exception.class)
    public RepairOrder updateRepairOrder(Long id, Map<String, Object> payload) {
        RepairOrder order = getOrderById(id);
        String initialStatus = order.getStatus() != null ? order.getStatus().trim().toUpperCase() : "COMPLETED";
        String targetStatus = initialStatus;
        if (payload.containsKey("status") && payload.get("status") != null) {
            String s = payload.get("status").toString().trim().toUpperCase();
            if (!s.isEmpty()) {
                targetStatus = s;
            }
        }

        String customerName = (String) payload.get("customerName");
        String customerPhone = (String) payload.get("customerPhone");
        String deviceModel = (String) payload.get("deviceModel");

        if (customerName != null && !customerName.trim().isEmpty()) {
            order.setCustomerName(customerName.trim());
        }
        if (customerPhone != null && !customerPhone.trim().isEmpty()) {
            String normalizedPhone = com.qkshop.tonkho.crm.PhoneNormalizer.normalize(customerPhone);
            if (normalizedPhone == null) {
                throw new IllegalArgumentException("Số điện thoại không hợp lệ (Vui lòng nhập 10 chữ số, bắt đầu bằng 03, 05, 07, 08, 09)");
            }
            order.setCustomerPhone(normalizedPhone);
        }
        if (deviceModel != null && !deviceModel.trim().isEmpty()) {
            order.setDeviceModel(deviceModel.trim());
        }

        if (payload.containsKey("technicianName")) {
            order.setTechnicianName((String) payload.get("technicianName"));
        }
        if (payload.containsKey("note")) {
            order.setNote((String) payload.get("note"));
        }
        if (payload.containsKey("deviceSerial")) {
            String rawSerial = payload.get("deviceSerial") != null ? payload.get("deviceSerial").toString().trim() : null;
            order.setDeviceSerial(rawSerial != null && !rawSerial.isEmpty() ? rawSerial : null);
        }
        if (payload.containsKey("sourceOrderCode")) {
            String rawSrc = payload.get("sourceOrderCode") != null ? payload.get("sourceOrderCode").toString().trim() : null;
            order.setSourceOrderCode(rawSrc != null && !rawSrc.isEmpty() ? rawSrc : null);
        }
        if (payload.containsKey("intakeCondition")) {
            order.setIntakeCondition((String) payload.get("intakeCondition"));
        }
        if (payload.containsKey("accessoriesReceived")) {
            order.setAccessoriesReceived((String) payload.get("accessoriesReceived"));
        }
        if (payload.containsKey("promisedDate")) {
            Object pdObj = payload.get("promisedDate");
            if (pdObj != null && !pdObj.toString().trim().isEmpty()) {
                try {
                    order.setPromisedDate(LocalDate.parse(pdObj.toString().trim()));
                } catch (Exception ignored) {}
            } else {
                order.setPromisedDate(null);
            }
        }

        Object dateObj = payload.get("createdDate");
        if (dateObj != null && !dateObj.toString().trim().isEmpty()) {
            String strDate = dateObj.toString().trim();
            try {
                if (strDate.length() == 10) {
                    order.setCreatedDate(java.time.LocalDate.parse(strDate).atStartOfDay());
                } else {
                    order.setCreatedDate(LocalDateTime.parse(strDate));
                }
            } catch (Exception ignored) {}
        }

        LocalDate evalBaseDate = order.getCreatedDate() != null ? order.getCreatedDate().toLocalDate() : LocalDate.now();
        Map<String, Object> eligibility = checkWarrantyEligibility(
                order.getDeviceSerial(), order.getCustomerPhone(), evalBaseDate, order.getSourceOrderCode());

        if (payload.containsKey("intakeWarrantyType")) {
            String normalizedType = normalizeIntakeWarrantyType(payload.get("intakeWarrantyType"));
            if (normalizedType != null) {
                if (Boolean.TRUE.equals(eligibility.get("isReturned"))
                        && RepairOrder.WARRANTY_TYPE_IN_WARRANTY.equals(normalizedType)) {
                    throw new IllegalArgumentException("Từ chối phân loại Còn hạn bảo hành: Máy có số Serial "
                            + order.getDeviceSerial() + " đã được shop thu lại về kho, gói bảo hành cũ đã BỊ HỦY. Chỉ tiếp nhận sửa chữa theo diện Hết hạn bảo hành (dịch vụ tính phí).");
                }
                order.setIntakeWarrantyType(normalizedType);
            }
        } else if (order.getIntakeWarrantyType() == null || order.getIntakeWarrantyType().isBlank()) {
            String suggested = normalizeIntakeWarrantyType(eligibility.get("suggestedIntakeWarrantyType"));
            order.setIntakeWarrantyType(suggested != null ? suggested : RepairOrder.WARRANTY_TYPE_SERVICE_MACHINE);
        }

        if (payload.containsKey("warrantyClassificationNote")) {
            String cNote = payload.get("warrantyClassificationNote") != null
                    ? payload.get("warrantyClassificationNote").toString().trim()
                    : "";
            order.setWarrantyClassificationNote(cNote);
        }
        if (payload.containsKey("machineWarrantyExpiry")) {
            Object mExp = payload.get("machineWarrantyExpiry");
            if (mExp != null && !mExp.toString().trim().isEmpty()) {
                try {
                    order.setMachineWarrantyExpiry(LocalDate.parse(mExp.toString().trim().substring(0, 10)));
                } catch (Exception ignored) {}
            } else {
                order.setMachineWarrantyExpiry(null);
            }
        } else if (order.getMachineWarrantyExpiry() == null && eligibility.get("warrantyExpiry") instanceof LocalDate expDate) {
            order.setMachineWarrantyExpiry(expDate);
        }
        if ((order.getSourceOrderCode() == null || order.getSourceOrderCode().isBlank())
                && eligibility.get("sourceOrderCode") != null) {
            String autoCode = eligibility.get("sourceOrderCode").toString().trim();
            if (!autoCode.isEmpty()) {
                order.setSourceOrderCode(autoCode);
            }
        }

        List<Map<String, Object>> rawItemsUpdate = (List<Map<String, Object>>) payload.get("services");
        if (rawItemsUpdate != null) {
            List<Map<String, Object>> itemsReq = new java.util.ArrayList<>();
            for (Map<String, Object> row : rawItemsUpdate) {
                if (row != null && row.get("serviceName") != null && !row.get("serviceName").toString().trim().isEmpty()) {
                    itemsReq.add(row);
                }
            }

            String checkSerial = order.getDeviceSerial();
            if (Boolean.TRUE.equals(eligibility.get("isReturned"))) {
                for (Map<String, Object> itemReq : itemsReq) {
                    BigDecimal price = parseBigDecimal(itemReq.get("price"), BigDecimal.ZERO);
                    String wPeriod = itemReq.get("warrantyPeriod") != null ? itemReq.get("warrantyPeriod").toString().toLowerCase() : "";
                    String sName = itemReq.get("serviceName") != null ? itemReq.get("serviceName").toString().toLowerCase() : "";
                    if (price.compareTo(BigDecimal.ZERO) <= 0
                            || wPeriod.contains("theo bh")
                            || wPeriod.contains("bảo hành máy")
                            || sName.contains("bảo hành")
                            || sName.contains("rma")) {
                        throw new IllegalArgumentException("Từ chối tiếp nhận bảo hành: Máy có số Serial " + checkSerial
                                + " đã được shop thu lại về kho. Toàn bộ gói bảo hành của khách hàng trước đó đã BỊ HỦY. Cửa hàng chỉ tiếp nhận sửa chữa dịch vụ tính phí (vui lòng nhập giá dịch vụ > 0đ).");
                    }
                }
            } else if (!RepairOrder.WARRANTY_TYPE_IN_WARRANTY.equals(resolveEffectiveIntakeWarrantyType(order))) {
                for (Map<String, Object> itemReq : itemsReq) {
                    String wPeriod = itemReq.get("warrantyPeriod") != null ? itemReq.get("warrantyPeriod").toString().toLowerCase() : "";
                    String sName = itemReq.get("serviceName") != null ? itemReq.get("serviceName").toString().trim() : "Dịch vụ";
                    if (wPeriod.contains("theo bh") || wPeriod.contains("bảo hành máy")) {
                        throw new IllegalArgumentException("Dịch vụ \"" + sName + "\": Máy tiếp nhận thuộc diện Hết hạn bảo hành / Máy làm dịch vụ nên không thể áp dụng gói \"Theo BH máy (Còn hạn)\". Vui lòng chọn thời hạn bảo hành riêng cho hạng mục sửa chữa (VD: Không bảo hành, Bao test 7 ngày, 1 Tháng, 6 Tháng...).");
                    }
                }
            }

            // 1. Hoàn kho các linh kiện / phụ kiện của danh sách cũ nếu đơn cũ đang ở trạng thái hoạt động (chưa bị CANCELLED)
            if (!"CANCELLED".equals(initialStatus) && order.getItems() != null) {
                for (RepairOrderItem oldItem : order.getItems()) {
                    if (oldItem.getSku() != null && !oldItem.getSku().trim().isEmpty()) {
                        int oldQty = oldItem.getQuantity() != null ? oldItem.getQuantity() : 1;
                        restoreItemStock(
                                oldItem.getSku().trim(),
                                oldQty,
                                oldItem.getPrice(),
                                order.getOrderCode(),
                                order.getCustomerName(),
                                order.getCustomerPhone(),
                                "Hoàn kho do cập nhật phiếu sửa chữa " + order.getOrderCode(),
                                order.getTechnicianName()
                        );
                    }
                }
            }

            boolean wasCompleted = "COMPLETED".equals(initialStatus);
            boolean willBeCompleted = "COMPLETED".equals(targetStatus);
            if (willBeCompleted) {
                LocalDateTime explicitCompleted = parseCompletedAt(payload.get("completedAt"), payload.get("completedDate"));
                if (explicitCompleted != null) {
                    order.setCompletedAt(explicitCompleted);
                } else if (!wasCompleted || order.getCompletedAt() == null) {
                    order.setCompletedAt(LocalDateTime.now());
                }
            } else {
                order.setCompletedAt(null);
            }
            LocalDate warrantyBaseDate = willBeCompleted ? order.getCompletedAt().toLocalDate() : null;

            order.getItems().clear();
            BigDecimal totalAmount = BigDecimal.ZERO;

            for (Map<String, Object> itemReq : itemsReq) {
                String serviceName = (String) itemReq.get("serviceName");
                if (serviceName == null || serviceName.trim().isEmpty()) continue;

                int quantity = parseInteger(itemReq.get("quantity"), 1);
                BigDecimal price = parseBigDecimal(itemReq.get("price"), BigDecimal.ZERO);
                int warrantyMonths = parseInteger(itemReq.get("warrantyMonths"), 0);

                String warrantyPeriod = null;
                if (itemReq.get("warrantyPeriod") != null) {
                    warrantyPeriod = itemReq.get("warrantyPeriod").toString().trim();
                }
                if ((warrantyPeriod == null || warrantyPeriod.isEmpty()) && warrantyMonths > 0) {
                    warrantyPeriod = warrantyMonths + " Tháng";
                }

                // Chỉ tính hạn bảo hành khi trạng thái đơn đạt mức 3 (COMPLETED)
                LocalDate warrantyExpiry = null;
                if (willBeCompleted) {
                    if (wasCompleted && itemReq.get("warrantyExpiry") != null && !itemReq.get("warrantyExpiry").toString().trim().isEmpty()) {
                        try {
                            warrantyExpiry = LocalDate.parse(itemReq.get("warrantyExpiry").toString().trim());
                        } catch (Exception ignored) {}
                    }
                    if (warrantyExpiry == null) {
                        warrantyExpiry = calculateItemWarrantyExpiry(warrantyBaseDate, warrantyPeriod, warrantyMonths);
                    }
                }

                String itemSku = (String) itemReq.get("sku");
                // Chỉ trừ kho linh kiện mới nếu trạng thái đích không phải CANCELLED
                if (!"CANCELLED".equals(targetStatus) && itemSku != null && !itemSku.trim().isEmpty()) {
                    deductItemStock(
                            itemSku.trim(),
                            quantity,
                            price,
                            order.getOrderCode(),
                            order.getCustomerName(),
                            order.getCustomerPhone(),
                            order.getDeviceModel(),
                            order.getTechnicianName()
                    );
                }

                RepairOrderItem item = RepairOrderItem.builder()
                        .serviceName(serviceName.trim())
                        .sku(itemSku != null && !itemSku.trim().isEmpty() ? itemSku.trim() : null)
                        .quantity(quantity)
                        .price(price)
                        .warrantyMonths(warrantyMonths)
                        .warrantyPeriod(warrantyPeriod)
                        .warrantyExpiry(warrantyExpiry)
                        .note((String) itemReq.get("note"))
                        .build();

                order.addItem(item);
                totalAmount = totalAmount.add(price.multiply(BigDecimal.valueOf(quantity)));
            }
            order.setTotalAmount(totalAmount);
            order.setStatus(targetStatus);
        } else {
            // Không sửa danh sách dịch vụ: Nếu có đổi trạng thái thì gọi updateOrderStatus
            if (!targetStatus.equals(initialStatus)) {
                updateOrderStatus(order.getId(), targetStatus);
                order = getOrderById(id);
            }
        }

        RepairOrder saved = repairOrderRepository.save(order);
        syncRepairOrderToSalesOrder(saved);
        return saved;
    }

    @Transactional(rollbackFor = Exception.class)
    public RepairOrder updateOrderStatus(Long id, String newStatus) {
        if (newStatus == null || newStatus.trim().isEmpty()) {
            throw new IllegalArgumentException("Trạng thái đơn sửa chữa không được để trống");
        }
        RepairOrder order = getOrderById(id);
        String cleanNewStatus = newStatus.trim().toUpperCase();
        String currentStatus = order.getStatus() != null ? order.getStatus().trim().toUpperCase() : "COMPLETED";

        if (cleanNewStatus.equals(currentStatus)) {
            return order;
        }

        if ("CANCELLED".equals(cleanNewStatus) && !"CANCELLED".equals(currentStatus)) {
            // Chuyển sang CANCELLED -> hoàn kho toàn bộ linh kiện/phụ kiện
            if (order.getItems() != null) {
                for (RepairOrderItem item : order.getItems()) {
                    if (item.getSku() != null && !item.getSku().trim().isEmpty()) {
                        int qty = item.getQuantity() != null ? item.getQuantity() : 1;
                        restoreItemStock(
                                item.getSku().trim(),
                                qty,
                                item.getPrice(),
                                order.getOrderCode(),
                                order.getCustomerName(),
                                order.getCustomerPhone(),
                                "Hoàn kho do hủy phiếu sửa chữa " + order.getOrderCode(),
                                order.getTechnicianName()
                        );
                    }
                }
            }
        } else if (!"CANCELLED".equals(cleanNewStatus) && "CANCELLED".equals(currentStatus)) {
            // Khôi phục từ CANCELLED sang trạng thái hoạt động/hoàn tất -> trừ kho lại
            if (order.getItems() != null) {
                for (RepairOrderItem item : order.getItems()) {
                    if (item.getSku() != null && !item.getSku().trim().isEmpty()) {
                        int qty = item.getQuantity() != null ? item.getQuantity() : 1;
                        deductItemStock(
                                item.getSku().trim(),
                                qty,
                                item.getPrice(),
                                order.getOrderCode(),
                                order.getCustomerName(),
                                order.getCustomerPhone(),
                                order.getDeviceModel(),
                                order.getTechnicianName()
                        );
                    }
                }
            }
        }

        if ("COMPLETED".equals(cleanNewStatus)) {
            LocalDateTime completedTime = LocalDateTime.now();
            order.setCompletedAt(completedTime);
            LocalDate warrantyBaseDate = completedTime.toLocalDate();
            if (order.getItems() != null) {
                for (RepairOrderItem item : order.getItems()) {
                    int months = item.getWarrantyMonths() != null ? item.getWarrantyMonths() : 0;
                    if ((item.getWarrantyPeriod() == null || item.getWarrantyPeriod().trim().isEmpty()) && months > 0) {
                        item.setWarrantyPeriod(months + " Tháng");
                    }
                    item.setWarrantyExpiry(calculateItemWarrantyExpiry(warrantyBaseDate, item.getWarrantyPeriod(), months));
                }
            }
        } else {
            order.setCompletedAt(null);
            if (order.getItems() != null) {
                for (RepairOrderItem item : order.getItems()) {
                    item.setWarrantyExpiry(null);
                }
            }
        }

        order.setStatus(cleanNewStatus);
        RepairOrder saved = repairOrderRepository.save(order);
        syncRepairOrderToSalesOrder(saved);
        return saved;
    }

    private void deductItemStock(String cleanSku, int quantity, BigDecimal price, String orderCode,
                                 String customerName, String customerPhone, String deviceModel, String technicianName) {
        boolean deductedInParts = partService.deductForRepair(
                cleanSku, quantity, price, orderCode, customerName, customerPhone, deviceModel, technicianName);
        if (!deductedInParts) {
            var accOpt = accessoryRepository.findBySku(cleanSku);
            if (accOpt.isPresent()) {
                var acc = accOpt.get();
                if (acc.getQuantity() < quantity) {
                    throw new IllegalStateException("Linh kiện/phụ kiện " + acc.getName() + " (SKU: " + cleanSku
                            + ") không đủ số lượng tồn kho (Còn: " + acc.getQuantity() + ", Yêu cầu: " + quantity + ")");
                }
                acc.setQuantity(acc.getQuantity() - quantity);
                accessoryRepository.save(acc);

                com.qkshop.tonkho.accessory.AccessoryHistory hist = new com.qkshop.tonkho.accessory.AccessoryHistory();
                hist.setSku(cleanSku);
                hist.setName(acc.getName());
                hist.setQuantity(quantity);
                hist.setPrice(price);
                hist.setAction("REPAIR_USE");
                hist.setNote("Sử dụng cho đơn sửa chữa: " + orderCode + " (" + deviceModel + ")");
                hist.setCustomerName(customerName);
                hist.setCustomerPhone(customerPhone);
                accessoryHistoryRepository.save(hist);
            } else {
                log.warn("Không tìm thấy linh kiện/phụ kiện với SKU {} khi xử lý đơn sửa chữa", cleanSku);
            }
        }
    }

    private void restoreItemStock(String cleanSku, int oldQty, BigDecimal price, String orderCode,
                                  String customerName, String customerPhone, String note, String technicianName) {
        var partOpt = partRepository.findBySku(cleanSku);
        if (partOpt.isPresent()) {
            var part = partOpt.get();
            part.setQuantity((part.getQuantity() != null ? part.getQuantity() : 0) + oldQty);
            partRepository.save(part);

            if (partHistoryRepository != null) {
                com.qkshop.tonkho.part.PartHistory ph = com.qkshop.tonkho.part.PartHistory.builder()
                        .sku(cleanSku)
                        .name(part.getName())
                        .quantity(oldQty)
                        .price(price)
                        .action("RETURN")
                        .orderCode(orderCode)
                        .customerName(customerName)
                        .customerPhone(customerPhone)
                        .note(note)
                        .createdBy(technicianName != null ? technicianName : "Hệ thống")
                        .build();
                partHistoryRepository.save(ph);
            }
            return;
        }

        var accOpt = accessoryRepository.findBySku(cleanSku);
        if (accOpt.isPresent()) {
            var acc = accOpt.get();
            acc.setQuantity(acc.getQuantity() + oldQty);
            accessoryRepository.save(acc);

            com.qkshop.tonkho.accessory.AccessoryHistory hist = new com.qkshop.tonkho.accessory.AccessoryHistory();
            hist.setSku(cleanSku);
            hist.setName(acc.getName());
            hist.setQuantity(oldQty);
            hist.setPrice(price);
            hist.setAction("RETURN");
            hist.setNote(note);
            hist.setCustomerName(customerName);
            hist.setCustomerPhone(customerPhone);
            accessoryHistoryRepository.save(hist);
        }
    }

    private void syncRepairOrderToSalesOrder(RepairOrder order) {
        if (orderDataSyncService != null) {
            try {
                orderDataSyncService.syncRepairOrderToSalesOrder(order, true);
            } catch (Exception e) {
                log.warn("Không thể đồng bộ SalesOrder từ RepairOrder {}: {}", order.getOrderCode(), e.getMessage());
            }
        }
        if (crmQueryService != null) {
            crmQueryService.invalidateCache();
        }
    }

    public Map<String, Object> checkWarrantyEligibility(String serial, String phone) {
        return checkWarrantyEligibility(serial, phone, LocalDate.now(), null);
    }

    public Map<String, Object> checkWarrantyEligibility(String serial, String phone, LocalDate intakeDate, String orderCode) {
        Map<String, Object> res = new java.util.HashMap<>();
        LocalDate evalDate = intakeDate != null ? intakeDate : LocalDate.now();
        String cleanSerial = serial != null ? extractPrimarySerial(serial) : "";
        String cleanOrderCode = orderCode != null ? orderCode.trim() : "";

        res.put("canReceiveRepair", true);
        res.put("evaluatedDate", evalDate);

        if (cleanSerial.isEmpty() && cleanOrderCode.isEmpty()) {
            res.put("eligible", true);
            res.put("isReturned", false);
            res.put("suggestedIntakeWarrantyType", RepairOrder.WARRANTY_TYPE_SERVICE_MACHINE);
            res.put("suggestedClassificationNote", "Máy làm dịch vụ - Tiếp nhận sửa chữa / bảo dưỡng / nâng cấp theo yêu cầu khách");
            return res;
        }

        if (!cleanSerial.isEmpty()) {
            res.put("serial", cleanSerial);
        }

        // 1. Kiểm tra xem máy hiện tại có đang trong kho (ActiveInventory) không
        var activeOpt = !cleanSerial.isEmpty()
                ? activeInventoryRepository.findBySerialKey(cleanSerial)
                : java.util.Optional.<com.qkshop.tonkho.inventory.ActiveInventory>empty();
        // 2. Lấy chu kỳ bán / đóng gần nhất
        var lastClosedOpt = !cleanSerial.isEmpty()
                ? closedCycleRepository.findTopBySerialKeyOrderByClosedAtDesc(cleanSerial)
                : java.util.Optional.<com.qkshop.tonkho.inventory.ClosedCycle>empty();

        boolean isReturned = false;
        String reason = null;

        if (activeOpt.isPresent()) {
            var ai = activeOpt.get();
            if (ai.getIntakeType() == com.qkshop.tonkho.intake.IntakeType.CUSTOMER_RETURN
                    || ai.getIntakeType() == com.qkshop.tonkho.intake.IntakeType.CUSTOMER_BUYBACK) {
                isReturned = true;
            } else if (lastClosedOpt.isPresent()) {
                // Đã từng có chu kỳ đóng và hiện đang tồn kho chu kỳ mới => Máy đã thu hồi về kho
                isReturned = true;
            }
        }

        if (!isReturned && lastClosedOpt.isPresent()) {
            var cc = lastClosedOpt.get();
            if (cc.getCloseType() == com.qkshop.tonkho.core.enums.CloseType.CUSTOMER_RETURN
                    || (cc.getWarrantyPeriod() != null && cc.getWarrantyPeriod().contains("Đã hủy"))) {
                isReturned = true;
            }
        }

        if (isReturned) {
            res.put("eligible", false);
            res.put("isReturned", true);
            res.put("warrantyCancelled", true);
            res.put("status", "VOIDED");
            res.put("suggestedIntakeWarrantyType", RepairOrder.WARRANTY_TYPE_OUT_OF_WARRANTY);
            res.put("suggestedClassificationNote", "Máy đã thu hồi về kho (Hủy bảo hành đơn cũ) - Tiếp nhận sửa chữa dịch vụ tính phí");
            reason = "Máy này (Serial: " + cleanSerial + ") đã được shop thu lại về kho từ khách hàng trước đó. Gói bảo hành cũ đã BỊ HỦY HOÀN TOÀN. Cửa hàng từ chối tiếp nhận bảo hành miễn phí theo đơn cũ. Chỉ tiếp nhận sửa chữa dịch vụ tính phí.";
            res.put("reason", reason);

            if (lastClosedOpt.isPresent()) {
                var cc = lastClosedOpt.get();
                res.put("previousCustomerName", cc.getCustomerName());
                res.put("previousCustomerPhone", cc.getCustomerPhone());
                res.put("previousCycleId", cc.getCycleId());
                res.put("previousSaleDate", cc.getSaleDate());
            }
            if (activeOpt.isPresent()) {
                var ai = activeOpt.get();
                res.put("currentCycleId", ai.getCycleId());
                res.put("isInStock", true);
            }
            enrichRepairHistoryStats(res, cleanSerial, cleanOrderCode);
            return res;
        }

        // 3. Máy không bị thu lại: Kiểm tra hạn bảo hành từ ClosedCycle gần nhất nếu có
        if (lastClosedOpt.isPresent()) {
            var cc = lastClosedOpt.get();
            String srcCode = (cc.getSourceReference() != null && !cc.getSourceReference().isBlank())
                    ? cc.getSourceReference().trim()
                    : cc.getCycleId();
            String modelText = (cc.getProductFullName() != null && !cc.getProductFullName().isBlank())
                    ? cc.getProductFullName().trim()
                    : cc.getSourceModelText();

            populateEligibilityFromSoldRecord(
                    res,
                    evalDate,
                    cc.getCustomerName(),
                    cc.getCustomerPhone(),
                    modelText,
                    cc.getWarrantyPeriod(),
                    cc.getWarrantyExpiry(),
                    srcCode,
                    cc.getSaleDate());
            enrichRepairHistoryStats(res, cleanSerial, srcCode);
            return res;
        }

        // 4. Fallback kiểm tra đơn bán máy lịch sử trong SalesOrder (bao gồm dữ liệu kế thừa trên trang Máy hết hạn bảo hành)
        com.qkshop.tonkho.salesreport.SalesOrder matchedSo = findMatchingMachineSalesOrder(cleanSerial, cleanOrderCode);
        if (matchedSo != null) {
            if ("DA_BAN_LAI".equalsIgnoreCase(matchedSo.getCareStatus()) || "VOIDED".equalsIgnoreCase(matchedSo.getCareStatus())) {
                res.put("eligible", false);
                res.put("isReturned", true);
                res.put("warrantyCancelled", true);
                res.put("status", "VOIDED");
                res.put("suggestedIntakeWarrantyType", RepairOrder.WARRANTY_TYPE_OUT_OF_WARRANTY);
                res.put("suggestedClassificationNote", "Máy đã thu hồi về kho (Hủy bảo hành đơn cũ) - Tiếp nhận sửa chữa dịch vụ tính phí");
                res.put("reason", "Đơn hàng gốc đã được đánh dấu thu lại / vô hiệu bảo hành. Chỉ tiếp nhận sửa chữa dịch vụ tính phí.");
                enrichRepairHistoryStats(res, cleanSerial, matchedSo.getTransactionId());
                return res;
            }

            if ((cleanSerial == null || cleanSerial.isEmpty()) && matchedSo.getSerialKeys() != null && !matchedSo.getSerialKeys().isBlank()) {
                cleanSerial = extractPrimarySerial(matchedSo.getSerialKeys());
                res.put("serial", cleanSerial);
            }
            String prodName = (matchedSo.getProductName() != null && !matchedSo.getProductName().isBlank())
                    ? matchedSo.getProductName().trim()
                    : matchedSo.getModelName();
            populateEligibilityFromSoldRecord(
                    res,
                    evalDate,
                    matchedSo.getCustomerName(),
                    matchedSo.getCustomerPhone(),
                    prodName,
                    matchedSo.getWarrantyPeriod(),
                    matchedSo.getWarrantyExpiry(),
                    matchedSo.getTransactionId(),
                    matchedSo.getSaleDate());
            enrichRepairHistoryStats(res, cleanSerial, matchedSo.getTransactionId());
            return res;
        }

        // 5. Máy ngoài (chưa từng mua tại shop) -> Phân loại mặc định: Máy làm dịch vụ
        res.put("eligible", true);
        res.put("isReturned", false);
        res.put("isUnderWarranty", false);
        res.put("isExpired", false);
        res.put("status", "EXTERNAL_MACHINE");
        res.put("suggestedIntakeWarrantyType", RepairOrder.WARRANTY_TYPE_SERVICE_MACHINE);
        res.put("suggestedClassificationNote", "Máy làm dịch vụ - Tiếp nhận sửa chữa / bảo dưỡng / nâng cấp theo yêu cầu khách");
        res.put("reason", "Máy nhận làm dịch vụ ngoài (chưa có thông tin xuất bán trong hệ thống)");
        enrichRepairHistoryStats(res, cleanSerial, cleanOrderCode);
        return res;
    }

    private void populateEligibilityFromSoldRecord(
            Map<String, Object> res,
            LocalDate evalDate,
            String customerName,
            String customerPhone,
            String deviceModel,
            String warrantyPeriod,
            LocalDate warrantyExpiry,
            String sourceOrderCode,
            LocalDateTime saleDate) {
        res.put("isReturned", false);
        res.put("customerName", customerName);
        res.put("customerPhone", customerPhone);
        res.put("deviceModel", deviceModel);
        res.put("warrantyPeriod", warrantyPeriod);
        res.put("warrantyExpiry", warrantyExpiry);
        res.put("sourceOrderCode", sourceOrderCode);
        res.put("saleDate", saleDate);

        if (warrantyExpiry != null) {
            if (evalDate.isAfter(warrantyExpiry)) {
                long daysExpired = java.time.temporal.ChronoUnit.DAYS.between(warrantyExpiry, evalDate);
                res.put("eligible", false);
                res.put("isUnderWarranty", false);
                res.put("isExpired", true);
                res.put("daysExpired", daysExpired);
                res.put("status", "EXPIRED");
                res.put("suggestedIntakeWarrantyType", RepairOrder.WARRANTY_TYPE_OUT_OF_WARRANTY);
                res.put("suggestedClassificationNote",
                        "Hết hạn bảo hành gốc từ ngày " + warrantyExpiry.format(VN_DATE_FMT)
                                + " (quá hạn " + daysExpired + " ngày tính đến lúc tiếp nhận) - Tiếp nhận sửa chữa / bảo dưỡng ngoài hạn BH");
                res.put("reason", "Máy đã hết hạn bảo hành vào ngày " + warrantyExpiry.format(VN_DATE_FMT)
                        + " (quá hạn " + daysExpired + " ngày). Vẫn tiếp nhận sửa chữa và ghi nhận lịch sử theo phân loại Hết hạn bảo hành.");
            } else {
                long daysRemaining = java.time.temporal.ChronoUnit.DAYS.between(evalDate, warrantyExpiry);
                res.put("eligible", true);
                res.put("isUnderWarranty", true);
                res.put("isExpired", false);
                res.put("daysRemaining", daysRemaining);
                res.put("status", "VALID");
                res.put("suggestedIntakeWarrantyType", RepairOrder.WARRANTY_TYPE_IN_WARRANTY);
                res.put("suggestedClassificationNote",
                        "Còn hạn bảo hành gốc đến ngày " + warrantyExpiry.format(VN_DATE_FMT)
                                + " (còn " + daysRemaining + " ngày tính từ lúc tiếp nhận)");
                res.put("reason", "Máy còn trong thời hạn bảo hành đến ngày " + warrantyExpiry.format(VN_DATE_FMT)
                        + " (còn " + daysRemaining + " ngày).");
            }
        } else {
            res.put("eligible", true);
            res.put("isUnderWarranty", true);
            res.put("isExpired", false);
            res.put("status", "UNKNOWN");
            res.put("suggestedIntakeWarrantyType", RepairOrder.WARRANTY_TYPE_IN_WARRANTY);
            res.put("suggestedClassificationNote", "Máy mua tại shop (Bảo hành theo thỏa thuận) - Tiếp nhận kiểm tra / sửa chữa");
            res.put("reason", "Không có ngày hết hạn cố định (Bảo hành theo thỏa thuận hoặc kiểm tra đơn)");
        }
    }

    private com.qkshop.tonkho.salesreport.SalesOrder findMatchingMachineSalesOrder(String cleanSerial, String cleanOrderCode) {
        if (salesOrderRepository == null) return null;
        if (cleanOrderCode != null && !cleanOrderCode.isEmpty()) {
            var byTxn = salesOrderRepository.findByTransactionId(cleanOrderCode);
            if (byTxn.isPresent() && isValidMachineOrder(byTxn.get())) {
                return byTxn.get();
            }
            var byCycle = salesOrderRepository.findByMatchedCycleId(cleanOrderCode);
            if (byCycle.isPresent() && isValidMachineOrder(byCycle.get())) {
                return byCycle.get();
            }
        }
        if (cleanSerial != null && !cleanSerial.isEmpty()) {
            return salesOrderRepository.findBySerialKeysContaining(cleanSerial).stream()
                    .filter(this::isValidMachineOrder)
                    .filter(so -> containsExactSerial(so.getSerialKeys(), cleanSerial))
                    .max(java.util.Comparator.comparing(
                            so -> so.getSaleDate() != null ? so.getSaleDate() : LocalDateTime.MIN))
                    .orElse(null);
        }
        return null;
    }

    private boolean isValidMachineOrder(com.qkshop.tonkho.salesreport.SalesOrder so) {
        if (so == null) return false;
        boolean isMachine = so.getOrderCategory() == null || "MACHINE".equalsIgnoreCase(so.getOrderCategory());
        if (!isMachine) return false;
        if (so.getTransactionId() != null && so.getTransactionId().startsWith("PK-KEM-")) return false;
        if (so.getOrderStatus() != null) {
            String s = so.getOrderStatus().toLowerCase(java.util.Locale.ROOT);
            if (s.contains("hủy") || s.contains("huỷ") || s.contains("trả") || s.contains("cancel")) {
                return false;
            }
        }
        return true;
    }

    private static boolean containsExactSerial(String serialKeys, String targetSerial) {
        if (serialKeys == null || targetSerial == null) return false;
        for (String token : serialKeys.split("[,;|]")) {
            if (token.trim().equalsIgnoreCase(targetSerial.trim())) {
                return true;
            }
        }
        return false;
    }

    private static String extractPrimarySerial(String rawSerial) {
        if (rawSerial == null) return "";
        for (String token : rawSerial.split("[,;|]")) {
            String t = token.trim();
            if (!t.isEmpty()) return t;
        }
        return rawSerial.trim();
    }

    private void enrichRepairHistoryStats(Map<String, Object> res, String cleanSerial, String sourceOrderCode) {
        List<RepairOrder> history = getOrdersBySerialOrSourceOrder(cleanSerial, sourceOrderCode);
        List<RepairOrder> activeHistory = history.stream()
                .filter(r -> r.getStatus() == null || !"CANCELLED".equalsIgnoreCase(r.getStatus()))
                .toList();
        long inWarrantyCount = activeHistory.stream()
                .filter(r -> RepairOrder.WARRANTY_TYPE_IN_WARRANTY.equals(resolveEffectiveIntakeWarrantyType(r)))
                .count();
        long outOfWarrantyCount = activeHistory.stream()
                .filter(r -> RepairOrder.WARRANTY_TYPE_OUT_OF_WARRANTY.equals(resolveEffectiveIntakeWarrantyType(r)))
                .count();
        long serviceMachineCount = activeHistory.size() - inWarrantyCount - outOfWarrantyCount;

        res.put("repairCount", activeHistory.size());
        res.put("inWarrantyRepairCount", inWarrantyCount);
        res.put("outOfWarrantyRepairCount", outOfWarrantyCount);
        res.put("serviceMachineRepairCount", serviceMachineCount);
        if (!activeHistory.isEmpty()) {
            RepairOrder latest = activeHistory.get(0);
            res.put("lastRepairOrderCode", latest.getOrderCode());
            res.put("lastRepairDate", latest.getCreatedDate());
            res.put("lastRepairStatus", latest.getStatus());
            res.put("lastIntakeWarrantyType", resolveEffectiveIntakeWarrantyType(latest));
        }
    }

    public static LocalDate calculateExpiryFromPeriod(LocalDate baseDate, String period) {
        if (baseDate == null) baseDate = LocalDate.now();
        return com.qkshop.tonkho.salesreport.SourceNormalizer.calculateWarrantyExpiry(baseDate, period);
    }

    public static LocalDate calculateItemWarrantyExpiry(LocalDate baseDate, String warrantyPeriod, int warrantyMonths) {
        if (baseDate == null) return null;
        if (warrantyPeriod != null && !warrantyPeriod.trim().isEmpty()) {
            String clean = warrantyPeriod.trim().toLowerCase(java.util.Locale.ROOT);
            if (clean.contains("không") || clean.contains("khong")
                    || clean.contains("từ chối") || clean.contains("tu choi")
                    || clean.contains("theo bh") || clean.equals("0") || clean.equals("none")) {
                return null;
            }
            LocalDate calculated = calculateExpiryFromPeriod(baseDate, warrantyPeriod.trim());
            if (calculated != null) {
                return calculated;
            }
        }
        if (warrantyMonths > 0) {
            return baseDate.plusMonths(warrantyMonths);
        }
        return null;
    }

    private LocalDateTime parseCompletedAt(Object completedAtObj, Object completedDateObj) {
        Object raw = completedAtObj != null ? completedAtObj : completedDateObj;
        if (raw == null || raw.toString().trim().isEmpty()) return null;
        String s = raw.toString().trim();
        try {
            if (s.length() == 10) {
                return LocalDate.parse(s).atTime(java.time.LocalTime.now());
            }
            return LocalDateTime.parse(s);
        } catch (Exception ignored) {
            return null;
        }
    }

    public List<RepairOrder> getOrdersBySerial(String serial) {
        return getOrdersBySerialOrSourceOrder(serial, null);
    }

    public List<RepairOrder> getOrdersBySerialOrSourceOrder(String serial, String sourceOrderCode) {
        java.util.Set<String> upperSerials = new java.util.LinkedHashSet<>();
        if (serial != null && !serial.trim().isEmpty()) {
            for (String token : serial.split("[,;|]")) {
                String clean = token.trim().toUpperCase(java.util.Locale.ROOT);
                if (!clean.isEmpty()) {
                    upperSerials.add(clean);
                }
            }
        }
        java.util.Set<String> upperOrderCodes = new java.util.LinkedHashSet<>();
        if (sourceOrderCode != null && !sourceOrderCode.trim().isEmpty()) {
            String code = sourceOrderCode.trim().toUpperCase(java.util.Locale.ROOT);
            upperOrderCodes.add(code);
            if (code.startsWith("CYC-")) {
                upperOrderCodes.add(code.substring(4));
            } else {
                upperOrderCodes.add("CYC-" + code);
            }
        }

        if (upperSerials.isEmpty() && upperOrderCodes.isEmpty()) {
            return java.util.Collections.emptyList();
        }

        return repairOrderRepository.findRepairHistoryBatch(
                !upperSerials.isEmpty(),
                upperSerials.isEmpty() ? List.of("__NONE__") : upperSerials,
                !upperOrderCodes.isEmpty(),
                upperOrderCodes.isEmpty() ? List.of("__NONE__") : upperOrderCodes);
    }

    public List<RepairOrderItem> searchServiceItems(String keyword) {
        List<RepairOrderItem> list;
        if (keyword == null || keyword.trim().isEmpty()) {
            list = repairOrderItemRepository.findAll();
        } else {
            list = repairOrderItemRepository.searchWarrantyItems(keyword.trim());
        }
        for (RepairOrderItem item : list) {
            item.populateOrderDetails();
        }
        return list;
    }

    private Integer parseInteger(Object val, int defaultValue) {
        if (val == null) return defaultValue;
        try {
            return Integer.parseInt(val.toString().trim());
        } catch (Exception e) {
            return defaultValue;
        }
    }

    private BigDecimal parseBigDecimal(Object val, BigDecimal defaultValue) {
        if (val == null) return defaultValue;
        try {
            String clean = val.toString().replaceAll("[^0-9.]", "").trim();
            return clean.isEmpty() ? defaultValue : new BigDecimal(clean);
        } catch (Exception e) {
            return defaultValue;
        }
    }
}
