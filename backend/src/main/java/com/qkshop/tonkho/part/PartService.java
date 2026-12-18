package com.qkshop.tonkho.part;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.text.Normalizer;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.*;

@Slf4j
@Service
@RequiredArgsConstructor
public class PartService {

    public static final String EXTERNAL_PART_SKU = "NGOAI-KHO";

    private final PartRepository partRepository;
    private final PartHistoryRepository partHistoryRepository;
    private final PartOrderRepository partOrderRepository;
    private final com.qkshop.tonkho.core.service.InvoiceCodeService invoiceCodeService;
    private final com.qkshop.tonkho.salesreport.OrderDataSyncService orderDataSyncService;

    public List<Part> getAllParts(String keyword, String category, String stockFilter) {
        List<Part> list;
        if (keyword != null && !keyword.trim().isEmpty()) {
            list = partRepository.searchParts(keyword.trim());
        } else if (category != null && !category.trim().isEmpty() && !"ALL".equalsIgnoreCase(category)) {
            list = partRepository.findByCategoryOrderByCreatedAtDesc(category.trim());
        } else {
            list = partRepository.findAllByOrderByCreatedAtDesc();
        }

        if (stockFilter != null && !stockFilter.trim().isEmpty() && !"ALL".equalsIgnoreCase(stockFilter)) {
            switch (stockFilter.toUpperCase()) {
                case "IN_STOCK":
                    return list.stream().filter(p -> p.getQuantity() > 5).toList();
                case "LOW_STOCK":
                    return list.stream().filter(p -> p.getQuantity() > 0 && p.getQuantity() <= 5).toList();
                case "OUT_OF_STOCK":
                    return list.stream().filter(p -> p.getQuantity() <= 0).toList();
                default:
                    break;
            }
        }
        return list;
    }

    public List<Part> getAvailableParts(String keyword, String category) {
        List<Part> list;
        if (keyword != null && !keyword.trim().isEmpty()) {
            list = partRepository.searchAvailableParts(keyword.trim());
        } else {
            list = partRepository.findByQuantityGreaterThan(0);
        }

        if (category != null && !category.trim().isEmpty() && !"ALL".equalsIgnoreCase(category)) {
            String catClean = category.trim().toUpperCase();
            return list.stream().filter(p -> catClean.equalsIgnoreCase(p.getCategory())).toList();
        }
        return list;
    }

    public Part getPartById(Long id) {
        return partRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Không tìm thấy linh kiện với ID: " + id));
    }

    public Optional<Part> getPartBySku(String sku) {
        if (sku == null || sku.trim().isEmpty()) return Optional.empty();
        return partRepository.findBySku(sku.trim());
    }

    @Transactional(rollbackFor = Exception.class)
    public Part importPart(Map<String, Object> payload, String username) {
        String name = (String) payload.get("name");
        String category = (String) payload.get("category");
        int quantity = parseInteger(payload.get("quantity"), 1);
        BigDecimal retailPrice = parseBigDecimal(payload.get("retailPrice"), BigDecimal.ZERO);
        BigDecimal upgradePrice = parseBigDecimal(payload.get("upgradePrice"), BigDecimal.ZERO);
        BigDecimal importPrice = parseBigDecimal(payload.get("importPrice"), BigDecimal.ZERO);
        String warrantyPeriod = (String) payload.get("warrantyPeriod");
        int warrantyMonths = parseInteger(payload.get("warrantyMonths"), 1);
        String note = (String) payload.get("note");
        String sku = (String) payload.get("sku");

        if (name == null || name.trim().isEmpty()) {
            throw new IllegalArgumentException("Vui lòng nhập tên linh kiện");
        }
        if (category == null || category.trim().isEmpty()) {
            throw new IllegalArgumentException("Vui lòng chọn loại linh kiện (RAM, SSD, Pin, Màn hình...)");
        }
        if (quantity <= 0) {
            throw new IllegalArgumentException("Số lượng nhập phải lớn hơn 0");
        }

        if (warrantyPeriod == null || warrantyPeriod.trim().isEmpty()) {
            warrantyPeriod = warrantyMonths > 0 ? (warrantyMonths + " Tháng") : "Không bảo hành";
        }

        Part part;
        boolean isNew = false;

        if (sku != null && !sku.trim().isEmpty()) {
            String cleanSku = sku.trim();
            Optional<Part> existingOpt = partRepository.findBySku(cleanSku);
            if (existingOpt.isPresent()) {
                part = existingOpt.get();
                part.setQuantity(part.getQuantity() + quantity);
                if (retailPrice.compareTo(BigDecimal.ZERO) > 0) {
                    part.setRetailPrice(retailPrice);
                }
                if (upgradePrice.compareTo(BigDecimal.ZERO) > 0) {
                    part.setUpgradePrice(upgradePrice);
                }
                if (importPrice.compareTo(BigDecimal.ZERO) > 0) {
                    part.setImportPrice(importPrice);
                }
                if (warrantyPeriod != null && !warrantyPeriod.isBlank()) {
                    part.setWarrantyPeriod(warrantyPeriod);
                    part.setWarrantyMonths(warrantyMonths);
                }
                if (note != null && !note.isBlank()) {
                    part.setNote(note);
                }
            } else {
                isNew = true;
                part = Part.builder()
                        .sku(cleanSku)
                        .name(name.trim())
                        .category(category.trim().toUpperCase())
                        .quantity(quantity)
                        .retailPrice(retailPrice)
                        .upgradePrice(upgradePrice)
                        .importPrice(importPrice)
                        .warrantyPeriod(warrantyPeriod.trim())
                        .warrantyMonths(warrantyMonths)
                        .note(note)
                        .build();
            }
        } else {
            isNew = true;
            String generatedSku = generateNextSku(category);
            part = Part.builder()
                    .sku(generatedSku)
                    .name(name.trim())
                    .category(category.trim().toUpperCase())
                    .quantity(quantity)
                    .retailPrice(retailPrice)
                    .upgradePrice(upgradePrice)
                    .importPrice(importPrice)
                    .warrantyPeriod(warrantyPeriod.trim())
                    .warrantyMonths(warrantyMonths)
                    .note(note)
                    .build();
        }

        Part saved = partRepository.save(part);

        PartHistory history = PartHistory.builder()
                .sku(saved.getSku())
                .name(saved.getName())
                .quantity(quantity)
                .price(retailPrice)
                .action("IMPORT")
                .note(isNew ? ("Nhập mới linh kiện: " + saved.getName()) : ("Nhập thêm số lượng (+ " + quantity + ")"))
                .createdBy(username != null ? username : "SYSTEM")
                .build();
        partHistoryRepository.save(history);

        log.info("Đã nhập kho linh kiện SKU: {}, Tên: {}, SL: {}", saved.getSku(), saved.getName(), quantity);
        return saved;
    }

    @Transactional(rollbackFor = Exception.class)
    public Part updatePart(Long id, Map<String, Object> payload, String username) {
        Part part = getPartById(id);

        if (payload.containsKey("name")) {
            String name = (String) payload.get("name");
            if (name != null && !name.trim().isEmpty()) {
                part.setName(name.trim());
            }
        }
        if (payload.containsKey("category")) {
            String cat = (String) payload.get("category");
            if (cat != null && !cat.trim().isEmpty()) {
                part.setCategory(cat.trim().toUpperCase());
            }
        }
        if (payload.containsKey("retailPrice")) {
            part.setRetailPrice(parseBigDecimal(payload.get("retailPrice"), part.getRetailPrice()));
        }
        if (payload.containsKey("upgradePrice")) {
            part.setUpgradePrice(parseBigDecimal(payload.get("upgradePrice"), part.getUpgradePrice()));
        }
        if (payload.containsKey("importPrice")) {
            part.setImportPrice(parseBigDecimal(payload.get("importPrice"), part.getImportPrice()));
        }
        if (payload.containsKey("warrantyPeriod")) {
            part.setWarrantyPeriod((String) payload.get("warrantyPeriod"));
        }
        if (payload.containsKey("warrantyMonths")) {
            part.setWarrantyMonths(parseInteger(payload.get("warrantyMonths"), part.getWarrantyMonths()));
        }
        if (payload.containsKey("note")) {
            part.setNote((String) payload.get("note"));
        }

        if (payload.containsKey("quantity")) {
            int newQty = parseInteger(payload.get("quantity"), part.getQuantity());
            if (newQty != part.getQuantity()) {
                int diff = newQty - part.getQuantity();
                part.setQuantity(newQty);

                PartHistory history = PartHistory.builder()
                        .sku(part.getSku())
                        .name(part.getName())
                        .quantity(diff)
                        .price(part.getRetailPrice())
                        .action("MANUAL_ADJUST")
                        .note("Điều chỉnh tồn kho từ " + (newQty - diff) + " sang " + newQty)
                        .createdBy(username != null ? username : "SYSTEM")
                        .build();
                partHistoryRepository.save(history);
            }
        }

        return partRepository.save(part);
    }

    @Transactional(rollbackFor = Exception.class)
    public void deletePart(Long id, String username) {
        Part part = getPartById(id);
        PartHistory history = PartHistory.builder()
                .sku(part.getSku())
                .name(part.getName())
                .quantity(-part.getQuantity())
                .price(part.getRetailPrice())
                .action("DELETE")
                .note("Xóa linh kiện khỏi danh mục hệ thống (Tồn kho lúc xóa: " + part.getQuantity() + ")")
                .createdBy(username != null ? username : "SYSTEM")
                .build();
        partHistoryRepository.save(history);

        partRepository.delete(part);
        log.info("Người dùng {} đã xóa linh kiện SKU: {}", username, part.getSku());
    }

    @Transactional(rollbackFor = Exception.class)
    public boolean swapInPart(String sku, int quantity, String cycleId, String customerName, String customerPhone, String salesperson, String reason) {
        if (sku == null || sku.trim().isEmpty() || quantity <= 0) return false;
        Optional<Part> partOpt = partRepository.findBySku(sku.trim());
        if (partOpt.isEmpty()) {
            log.warn("Không tìm thấy linh kiện SKU {} để nhập hồi swap máy {}", sku, cycleId);
            return false;
        }

        Part part = partOpt.get();
        part.setQuantity(part.getQuantity() + quantity);
        partRepository.save(part);

        PartHistory history = PartHistory.builder()
                .sku(part.getSku())
                .name(part.getName())
                .quantity(quantity)
                .price(part.getImportPrice() != null ? part.getImportPrice() : BigDecimal.ZERO)
                .action("SWAP_IN")
                .orderCode(cycleId)
                .customerName(customerName)
                .customerPhone(customerPhone)
                .note(reason != null ? reason : ("Thu hồi linh kiện tháo máy nâng cấp chu kỳ " + cycleId))
                .createdBy(salesperson != null ? salesperson : "BÁN HÀNG")
                .build();
        partHistoryRepository.save(history);
        return true;
    }

    @Transactional(rollbackFor = Exception.class)
    public boolean deductForRepair(String sku, int quantity, BigDecimal unitPrice, String orderCode,
                                    String customerName, String customerPhone, String deviceModel, String technicianName) {
        if (sku == null || sku.trim().isEmpty() || quantity <= 0) return false;
        Optional<Part> partOpt = partRepository.findBySku(sku.trim());
        if (partOpt.isEmpty()) {
            log.warn("Không tìm thấy linh kiện SKU {} để trừ tồn khi làm sửa chữa {}", sku, orderCode);
            return false;
        }

        Part part = partOpt.get();
        if (part.getQuantity() < quantity) {
            throw new IllegalStateException("Linh kiện " + part.getName() + " (SKU: " + part.getSku()
                    + ") không đủ số lượng trong kho (Còn: " + part.getQuantity() + ", Yêu cầu: " + quantity + ")");
        }

        part.setQuantity(part.getQuantity() - quantity);
        partRepository.save(part);

        PartHistory history = PartHistory.builder()
                .sku(part.getSku())
                .name(part.getName())
                .quantity(-quantity)
                .price(unitPrice != null ? unitPrice : part.getRetailPrice())
                .action("REPAIR_USE")
                .orderCode(orderCode)
                .customerName(customerName)
                .customerPhone(customerPhone)
                .note("Sử dụng cho đơn sửa chữa " + orderCode + " (Máy: " + deviceModel + ")")
                .createdBy(technicianName != null ? technicianName : "KTV")
                .build();
        partHistoryRepository.save(history);
        return true;
    }

    @Transactional(rollbackFor = Exception.class)
    public boolean deductForUpgrade(String sku, int quantity, BigDecimal unitPrice, String cycleId,
                                     String customerName, String customerPhone, String salesperson) {
        return deductForUpgrade(sku, quantity, unitPrice, cycleId, customerName, customerPhone, salesperson, null);
    }

    @Transactional(rollbackFor = Exception.class)
    public boolean deductForUpgrade(String sku, int quantity, BigDecimal unitPrice, String cycleId,
                                     String customerName, String customerPhone, String salesperson, String machineWarranty) {
        if (sku == null || sku.trim().isEmpty() || quantity <= 0) return false;
        Optional<Part> partOpt = partRepository.findBySku(sku.trim());
        if (partOpt.isEmpty()) {
            log.warn("Không tìm thấy linh kiện SKU {} để trừ tồn nâng cấp máy {}", sku, cycleId);
            return false;
        }

        Part part = partOpt.get();
        if (part.getQuantity() < quantity) {
            throw new IllegalStateException("Linh kiện nâng cấp " + part.getName() + " (SKU: " + part.getSku()
                    + ") không đủ số lượng trong kho (Còn: " + part.getQuantity() + ", Yêu cầu: " + quantity + ")");
        }

        part.setQuantity(part.getQuantity() - quantity);
        partRepository.save(part);

        String warrantyNote = (machineWarranty != null && !machineWarranty.isBlank())
                ? " (Bảo hành theo máy: " + machineWarranty + ")"
                : "";

        PartHistory history = PartHistory.builder()
                .sku(part.getSku())
                .name(part.getName())
                .quantity(-quantity)
                .price(unitPrice != null ? unitPrice : (part.getUpgradePrice() != null && part.getUpgradePrice().compareTo(BigDecimal.ZERO) > 0 ? part.getUpgradePrice() : part.getRetailPrice()))
                .action("UPGRADE_USE")
                .orderCode(cycleId)
                .customerName(customerName)
                .customerPhone(customerPhone)
                .note("Sử dụng nâng cấp máy chu kỳ " + cycleId + warrantyNote)
                .createdBy(salesperson != null ? salesperson : "BÁN HÀNG")
                .build();
        partHistoryRepository.save(history);
        return true;
    }

    public List<PartHistory> getHistories(String sku) {
        if (sku != null && !sku.trim().isEmpty()) {
            return partHistoryRepository.findBySkuOrderByCreatedAtDesc(sku.trim());
        }
        return partHistoryRepository.findAllByOrderByCreatedAtDesc();
    }

    // ═══════════════════════════════════════════════════════════════════════
    // BÁN LINH KIỆN LẺ & QUẢN LÝ ĐƠN LINH KIỆN
    // ═══════════════════════════════════════════════════════════════════════

    @SuppressWarnings("unchecked")
    @Transactional(rollbackFor = Exception.class)
    public PartOrder createPartOrder(Map<String, Object> payload, String username) {
        List<Map<String, Object>> itemsReq = (List<Map<String, Object>>) payload.get("parts");
        if (itemsReq == null || itemsReq.isEmpty()) {
            throw new IllegalArgumentException("Vui lòng chọn ít nhất 1 linh kiện để xuất bán");
        }

        String customerName = strVal(payload.get("customerName"));
        String customerPhone = strVal(payload.get("customerPhone"));
        if (customerName.isEmpty() || customerPhone.isEmpty()) {
            throw new IllegalArgumentException("Vui lòng nhập Tên khách hàng và Số điện thoại");
        }

        String normalizedPhone = com.qkshop.tonkho.crm.PhoneNormalizer.normalize(customerPhone);
        if (normalizedPhone == null) {
            throw new IllegalArgumentException("Số điện thoại không hợp lệ (Vui lòng nhập 10 chữ số, bắt đầu bằng 03, 05, 07, 08, 09)");
        }

        String salesperson = strVal(payload.get("salesperson"));
        if (salesperson.isEmpty() && username != null && !username.isBlank()) {
            salesperson = username;
        }
        String saleNote = strVal(payload.get("saleNote"));
        String targetDevice = strVal(payload.get("targetDevice"));

        LocalDateTime saleDate = LocalDateTime.now();
        String saleDateStr = strVal(payload.get("saleDate"));
        if (!saleDateStr.isEmpty()) {
            try {
                if (saleDateStr.length() == 10) {
                    LocalDate parsedDate = LocalDate.parse(saleDateStr);
                    saleDate = parsedDate.equals(LocalDate.now()) ? LocalDateTime.now() : parsedDate.atStartOfDay();
                } else {
                    saleDate = LocalDateTime.parse(saleDateStr);
                }
            } catch (Exception ignored) {}
        }

        boolean isShipping = parseBoolean(payload.get("isShipping"), false);
        boolean isDelivered = !isShipping || parseBoolean(payload.get("isDelivered"), false);
        boolean pendingShipping = isShipping && !isDelivered;
        LocalDate deliveryDate = null;
        String deliveryDateStr = strVal(payload.get("deliveryDate"));
        if (!deliveryDateStr.isEmpty()) {
            try {
                deliveryDate = LocalDate.parse(deliveryDateStr.substring(0, 10));
            } catch (Exception e) {
                throw new IllegalArgumentException("Định dạng ngày nhận hàng không hợp lệ (YYYY-MM-DD)");
            }
            if (isShipping && deliveryDate.isBefore(saleDate.toLocalDate())) {
                throw new IllegalArgumentException("Ngày khách nhận hàng không được nhỏ hơn ngày bán (" + saleDate.toLocalDate() + ")");
            }
        }
        if (isDelivered && isShipping && deliveryDate == null) {
            LocalDate today = LocalDate.now();
            deliveryDate = today.isBefore(saleDate.toLocalDate()) ? saleDate.toLocalDate() : today;
        }
        if (!isDelivered) {
            deliveryDate = null;
        }

        String shippingCarrier = isShipping ? strVal(payload.get("shippingCarrier")) : null;
        String trackingCode = isShipping ? strVal(payload.get("trackingCode")) : null;
        String shippingAddress = isShipping ? strVal(payload.get("shippingAddress")) : null;
        if (isShipping && payload.containsKey("shippingAddress") && (shippingAddress == null || shippingAddress.isEmpty())) {
            throw new IllegalArgumentException("Vui lòng nhập địa chỉ nhận hàng cho đơn gửi ship");
        }
        BigDecimal depositAmount = isShipping ? parseNonNegativeMoney(payload.get("depositAmount"), "Tiền đặt cọc") : BigDecimal.ZERO;

        String orderCode = invoiceCodeService.generatePartInvoiceCode(saleDate);

        PartOrder order = PartOrder.builder()
                .orderCode(orderCode)
                .saleDate(saleDate)
                .customerName(customerName)
                .customerPhone(normalizedPhone)
                .salesperson(salesperson.isEmpty() ? null : salesperson)
                .targetDevice(targetDevice.isEmpty() ? null : targetDevice)
                .saleNote(saleNote.isEmpty() ? null : saleNote)
                .isShipping(isShipping)
                .isDelivered(isDelivered)
                .deliveryDate(deliveryDate)
                .shippingCarrier(shippingCarrier != null && !shippingCarrier.isEmpty() ? shippingCarrier : null)
                .trackingCode(trackingCode != null && !trackingCode.isEmpty() ? trackingCode : null)
                .shippingAddress(shippingAddress != null && !shippingAddress.isEmpty() ? shippingAddress : null)
                .depositAmount(depositAmount)
                .status(pendingShipping ? "PENDING_SHIPPING" : "COMPLETED")
                .totalAmount(BigDecimal.ZERO)
                .discount(BigDecimal.ZERO)
                .finalAmount(BigDecimal.ZERO)
                .build();

        BigDecimal totalAmount = BigDecimal.ZERO;
        LocalDate warrantyBaseDate = pendingShipping ? null : (deliveryDate != null ? deliveryDate : saleDate.toLocalDate());

        for (Map<String, Object> itemReq : itemsReq) {
            int quantity = parseInteger(itemReq.get("quantity"), 1);
            if (quantity <= 0) {
                throw new IllegalArgumentException("Số lượng linh kiện phải lớn hơn 0");
            }

            boolean external = isExternalItem(itemReq);
            Long partId = null;
            String itemSku;
            String itemName;
            String itemCategory;
            BigDecimal defaultRetailPrice = BigDecimal.ZERO;
            BigDecimal importPriceSnapshot = BigDecimal.ZERO;
            int defaultMonths = 0;

            if (external) {
                itemName = strVal(itemReq.get("name"));
                if (itemName.isEmpty()) {
                    itemName = strVal(itemReq.get("partName"));
                }
                if (itemName.isEmpty()) {
                    throw new IllegalArgumentException("Vui lòng nhập tên linh kiện ngoài kho");
                }
                itemSku = EXTERNAL_PART_SKU;
                String catReq = strVal(itemReq.get("category"));
                itemCategory = catReq.isEmpty() ? "KHAC" : catReq.toUpperCase();
            } else {
                String sku = strVal(itemReq.get("sku"));
                if (sku.isEmpty()) {
                    throw new IllegalArgumentException("Thông tin mã linh kiện không hợp lệ");
                }

                Part part = partRepository.findBySkuForUpdate(sku)
                        .orElseThrow(() -> new IllegalArgumentException("Không tìm thấy linh kiện với mã SKU: " + sku));

                if (part.getQuantity() < quantity) {
                    throw new IllegalStateException("Linh kiện " + part.getName() + " (SKU: " + part.getSku()
                            + ") không đủ tồn kho (Còn: " + part.getQuantity() + ", Yêu cầu: " + quantity + ")");
                }

                part.setQuantity(part.getQuantity() - quantity);
                partRepository.save(part);

                partId = part.getId();
                itemSku = part.getSku();
                itemName = part.getName();
                itemCategory = part.getCategory();
                defaultRetailPrice = part.getRetailPrice() != null ? part.getRetailPrice() : BigDecimal.ZERO;
                importPriceSnapshot = part.getImportPrice() != null ? part.getImportPrice() : BigDecimal.ZERO;
                defaultMonths = part.getWarrantyMonths() != null ? part.getWarrantyMonths() : 0;
            }

            BigDecimal unitPrice = defaultRetailPrice;
            if (itemReq.get("unitPrice") != null && !itemReq.get("unitPrice").toString().trim().isEmpty()) {
                unitPrice = parseBigDecimal(itemReq.get("unitPrice"), unitPrice);
            } else if (itemReq.get("price") != null && !itemReq.get("price").toString().trim().isEmpty()) {
                unitPrice = parseBigDecimal(itemReq.get("price"), unitPrice);
            }
            if (unitPrice.compareTo(BigDecimal.ZERO) < 0) {
                throw new IllegalArgumentException("Đơn giá bán không được âm cho linh kiện: " + itemName);
            }

            String priceTier = strVal(itemReq.get("priceTier"));
            if (priceTier.isEmpty()) priceTier = external ? "CUSTOM" : "RETAIL";

            Integer wValue = itemReq.get("warrantyValue") != null && !itemReq.get("warrantyValue").toString().trim().isEmpty()
                    ? parseInteger(itemReq.get("warrantyValue"), 0) : null;
            String wUnit = strVal(itemReq.get("warrantyUnit")).toUpperCase();
            if (wUnit.isEmpty()) wUnit = "THANG";
            String wPeriodReq = strVal(itemReq.get("warrantyPeriod"));
            int wMonths = parseInteger(itemReq.get("warrantyMonths"), defaultMonths);

            String warrantyPeriod;
            LocalDate warrantyExpiry = null;

            if (wValue != null && wValue > 0) {
                if ("NGAY".equals(wUnit)) {
                    warrantyPeriod = !wPeriodReq.isEmpty() ? wPeriodReq : (wValue + " Ngày");
                    wMonths = (int) Math.ceil(wValue / 30.0);
                    if (warrantyBaseDate != null) warrantyExpiry = warrantyBaseDate.plusDays(wValue);
                } else if ("NAM".equals(wUnit)) {
                    warrantyPeriod = !wPeriodReq.isEmpty() ? wPeriodReq : (wValue + " Năm");
                    wMonths = wValue * 12;
                    if (warrantyBaseDate != null) warrantyExpiry = warrantyBaseDate.plusYears(wValue);
                } else {
                    warrantyPeriod = !wPeriodReq.isEmpty() ? wPeriodReq : (wValue + " Tháng");
                    wMonths = wValue;
                    if (warrantyBaseDate != null) warrantyExpiry = warrantyBaseDate.plusMonths(wValue);
                }
            } else if (wValue != null && wValue == 0) {
                warrantyPeriod = "Không BH";
                wMonths = 0;
            } else if (wMonths > 0) {
                warrantyPeriod = !wPeriodReq.isEmpty() ? wPeriodReq : (wMonths + " Tháng");
                if (warrantyBaseDate != null) warrantyExpiry = warrantyBaseDate.plusMonths(wMonths);
            } else {
                warrantyPeriod = "Không BH";
                wMonths = 0;
            }

            String serialNumber = strVal(itemReq.get("serialNumber"));
            String itemNote = strVal(itemReq.get("note"));

            PartOrderItem orderItem = PartOrderItem.builder()
                    .partId(partId)
                    .sku(itemSku)
                    .partName(itemName)
                    .category(itemCategory)
                    .quantity(quantity)
                    .unitPrice(unitPrice)
                    .importPriceSnapshot(importPriceSnapshot)
                    .priceTier(priceTier.toUpperCase())
                    .warrantyMonths(wMonths)
                    .warrantyPeriod(warrantyPeriod)
                    .warrantyExpiry(warrantyExpiry)
                    .serialNumber(serialNumber.isEmpty() ? null : serialNumber)
                    .note(itemNote.isEmpty() ? null : itemNote)
                    .build();

            order.addItem(orderItem);
            totalAmount = totalAmount.add(unitPrice.multiply(BigDecimal.valueOf(quantity)));

            PartHistory history = PartHistory.builder()
                    .sku(itemSku)
                    .name(itemName)
                    .quantity(-quantity)
                    .price(unitPrice)
                    .action("SELL")
                    .orderCode(orderCode)
                    .customerName(customerName)
                    .customerPhone(normalizedPhone)
                    .note((external ? "[Ngoài kho] " : "") + "Xuất bán lẻ đơn " + orderCode
                            + (!targetDevice.isEmpty() ? " • Máy: " + targetDevice : "")
                            + (!serialNumber.isEmpty() ? " • SN/Tem: " + serialNumber : "")
                            + (!itemNote.isEmpty() ? " • " + itemNote : ""))
                    .createdBy(username != null ? username : (!salesperson.isEmpty() ? salesperson : "BÁN HÀNG"))
                    .build();
            partHistoryRepository.save(history);
        }

        if (order.getItems().isEmpty()) {
            throw new IllegalArgumentException("Vui lòng chọn hoặc nhập ít nhất 1 linh kiện hợp lệ để xuất bán");
        }

        BigDecimal discount = parseBigDecimal(payload.get("discount"), BigDecimal.ZERO);
        if (discount.compareTo(BigDecimal.ZERO) < 0) discount = BigDecimal.ZERO;
        BigDecimal finalAmount = totalAmount.subtract(discount);
        if (finalAmount.compareTo(BigDecimal.ZERO) < 0) finalAmount = BigDecimal.ZERO;

        order.setTotalAmount(totalAmount);
        order.setDiscount(discount);
        order.setFinalAmount(finalAmount);

        if (isShipping) {
            if (depositAmount.compareTo(finalAmount) > 0) {
                throw new IllegalArgumentException("Tiền đặt cọc (" + depositAmount.toPlainString()
                        + "đ) không được vượt quá tổng thanh toán của đơn hàng (" + finalAmount.toPlainString() + "đ)");
            }
            BigDecimal expectedCod = finalAmount.subtract(depositAmount).max(BigDecimal.ZERO);
            BigDecimal codAmount;
            if (payload.get("codAmount") != null && !payload.get("codAmount").toString().trim().isEmpty()) {
                codAmount = parseNonNegativeMoney(payload.get("codAmount"), "Tiền thu hộ COD");
                if (codAmount.compareTo(BigDecimal.ZERO) == 0 && expectedCod.compareTo(BigDecimal.ZERO) > 0 && !isDelivered) {
                    codAmount = expectedCod;
                }
                if (depositAmount.add(codAmount).compareTo(finalAmount) > 0) {
                    throw new IllegalArgumentException("Tổng tiền đặt cọc và thu hộ COD không được vượt quá tổng thanh toán của đơn hàng");
                }
            } else {
                codAmount = expectedCod;
            }
            order.setCodAmount(codAmount);
        } else {
            order.setDepositAmount(BigDecimal.ZERO);
            order.setCodAmount(BigDecimal.ZERO);
        }

        PartOrder saved = partOrderRepository.save(order);
        syncPartOrderToSalesOrder(saved, null, true);

        log.info("Đã tạo đơn bán linh kiện {} cho khách {} ({}), tổng thực thu: {}",
                saved.getOrderCode(), saved.getCustomerName(), saved.getCustomerPhone(), saved.getFinalAmount());
        return saved;
    }

    @Transactional(readOnly = true)
    public List<PartOrder> getPartOrders(String keyword, String status) {
        List<PartOrder> list = (keyword != null && !keyword.trim().isEmpty())
                ? partOrderRepository.searchOrders(keyword.trim())
                : partOrderRepository.findAllByOrderBySaleDateDesc();

        if (status != null && !status.trim().isEmpty() && !"ALL".equalsIgnoreCase(status.trim())) {
            String st = status.trim().toUpperCase();
            list = list.stream()
                    .filter(o -> o.getStatus() != null && o.getStatus().equalsIgnoreCase(st))
                    .toList();
        }
        return list;
    }

    @Transactional(readOnly = true)
    public PartOrder getPartOrderById(Long id) {
        return partOrderRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Không tìm thấy đơn bán linh kiện với ID: " + id));
    }

    @Transactional(rollbackFor = Exception.class)
    public PartOrder updatePartOrder(Long id, Map<String, Object> payload, String username) {
        PartOrder order = getPartOrderById(id);

        if (payload.containsKey("customerName")) {
            String name = strVal(payload.get("customerName"));
            if (!name.isEmpty()) order.setCustomerName(name);
        }
        if (payload.containsKey("customerPhone")) {
            String phone = strVal(payload.get("customerPhone"));
            if (!phone.isEmpty()) {
                String norm = com.qkshop.tonkho.crm.PhoneNormalizer.normalize(phone);
                if (norm == null) {
                    throw new IllegalArgumentException("Số điện thoại không hợp lệ");
                }
                order.setCustomerPhone(norm);
            }
        }
        if (payload.containsKey("salesperson")) {
            String sp = strVal(payload.get("salesperson"));
            order.setSalesperson(sp.isEmpty() ? null : sp);
        }
        if (payload.containsKey("targetDevice")) {
            String td = strVal(payload.get("targetDevice"));
            order.setTargetDevice(td.isEmpty() ? null : td);
        }
        if (payload.containsKey("saleNote")) {
            String sn = strVal(payload.get("saleNote"));
            order.setSaleNote(sn.isEmpty() ? null : sn);
        }
        if (payload.containsKey("discount")) {
            BigDecimal disc = parseNonNegativeMoney(payload.get("discount"), "Giảm giá");
            order.setDiscount(disc);
            BigDecimal total = order.getTotalAmount() != null ? order.getTotalAmount() : BigDecimal.ZERO;
            order.setFinalAmount(total.subtract(disc).max(BigDecimal.ZERO));
        }

        if (payload.containsKey("isShipping")) {
            order.setIsShipping(parseBoolean(payload.get("isShipping"), Boolean.TRUE.equals(order.getIsShipping())));
        }
        if (payload.containsKey("isDelivered")) {
            order.setIsDelivered(parseBoolean(payload.get("isDelivered"), Boolean.TRUE.equals(order.getIsDelivered())));
        }
        if (payload.containsKey("deliveryDate")) {
            String dStr = strVal(payload.get("deliveryDate"));
            if (dStr.isEmpty()) {
                order.setDeliveryDate(null);
            } else {
                try {
                    order.setDeliveryDate(LocalDate.parse(dStr.substring(0, 10)));
                } catch (Exception e) {
                    throw new IllegalArgumentException("Định dạng ngày nhận hàng không hợp lệ (YYYY-MM-DD)");
                }
            }
        }

        boolean isReturnedOrCancelled = "RETURNED".equalsIgnoreCase(order.getStatus())
                || "CANCELLED".equalsIgnoreCase(order.getStatus());

        if (!Boolean.TRUE.equals(order.getIsShipping())) {
            order.setIsShipping(false);
            order.setIsDelivered(true);
            order.setShippingCarrier(null);
            order.setTrackingCode(null);
            order.setShippingAddress(null);
            order.setDepositAmount(BigDecimal.ZERO);
            order.setCodAmount(BigDecimal.ZERO);
            if (!isReturnedOrCancelled) {
                order.setStatus("COMPLETED");
                LocalDate baseDate = order.getSaleDate() != null ? order.getSaleDate().toLocalDate() : LocalDate.now();
                applyPartItemsWarrantyExpiry(order, baseDate);
            }
        } else {
            if (payload.containsKey("shippingCarrier")) {
                String c = strVal(payload.get("shippingCarrier"));
                order.setShippingCarrier(c.isEmpty() ? null : c);
            }
            if (payload.containsKey("trackingCode")) {
                String t = strVal(payload.get("trackingCode"));
                order.setTrackingCode(t.isEmpty() ? null : t);
            }
            if (payload.containsKey("shippingAddress")) {
                String a = strVal(payload.get("shippingAddress"));
                if (a.isEmpty()) {
                    throw new IllegalArgumentException("Vui lòng nhập địa chỉ nhận hàng cho đơn gửi ship");
                }
                order.setShippingAddress(a);
            }

            BigDecimal finalAmt = order.getFinalAmount() != null ? order.getFinalAmount() : BigDecimal.ZERO;
            if (payload.containsKey("depositAmount")) {
                order.setDepositAmount(parseNonNegativeMoney(payload.get("depositAmount"), "Tiền đặt cọc"));
            }
            BigDecimal dep = order.getDepositAmount() != null ? order.getDepositAmount() : BigDecimal.ZERO;
            if (dep.compareTo(finalAmt) > 0) {
                throw new IllegalArgumentException("Tiền đặt cọc không được vượt quá tổng thanh toán của đơn hàng");
            }

            if (payload.containsKey("codAmount") && payload.get("codAmount") != null && !payload.get("codAmount").toString().trim().isEmpty()) {
                BigDecimal cod = parseNonNegativeMoney(payload.get("codAmount"), "Tiền thu hộ COD");
                if (dep.add(cod).compareTo(finalAmt) > 0) {
                    throw new IllegalArgumentException("Tổng tiền đặt cọc và thu hộ COD không được vượt quá tổng thanh toán của đơn hàng");
                }
                order.setCodAmount(cod);
            } else if (payload.containsKey("depositAmount") || payload.containsKey("discount") || order.getCodAmount() == null) {
                order.setCodAmount(finalAmt.subtract(dep).max(BigDecimal.ZERO));
            }

            if (order.getDeliveryDate() != null && order.getSaleDate() != null
                    && order.getDeliveryDate().isBefore(order.getSaleDate().toLocalDate())) {
                throw new IllegalArgumentException("Ngày khách nhận hàng không được nhỏ hơn ngày bán (" + order.getSaleDate().toLocalDate() + ")");
            }

            if (!isReturnedOrCancelled) {
                if (Boolean.TRUE.equals(order.getIsDelivered())) {
                    order.setStatus("COMPLETED");
                    if (order.getDeliveryDate() == null) {
                        LocalDate today = LocalDate.now();
                        LocalDate saleLocal = order.getSaleDate() != null ? order.getSaleDate().toLocalDate() : today;
                        order.setDeliveryDate(today.isBefore(saleLocal) ? saleLocal : today);
                    }
                    applyPartItemsWarrantyExpiry(order, order.getDeliveryDate());
                } else {
                    order.setStatus("PENDING_SHIPPING");
                    order.setDeliveryDate(null);
                    if (order.getItems() != null) {
                        for (PartOrderItem item : order.getItems()) {
                            item.setWarrantyExpiry(null);
                        }
                    }
                }
            }
        }

        PartOrder saved = partOrderRepository.save(order);
        syncPartOrderToSalesOrder(saved, null, true);
        log.info("Người dùng {} đã cập nhật đơn bán linh kiện {}", username, saved.getOrderCode());
        return saved;
    }

    @Transactional(rollbackFor = Exception.class)
    public PartOrder returnPartOrder(Long id, String reason, String username) {
        Map<String, Object> payload = new HashMap<>();
        if (reason != null) {
            payload.put("reason", reason);
        }
        return returnPartOrder(id, payload, username);
    }

    @Transactional(rollbackFor = Exception.class)
    public PartOrder returnPartOrder(Long id, Map<String, Object> payload, String username) {
        PartOrder order = getPartOrderById(id);
        if ("RETURNED".equalsIgnoreCase(order.getStatus()) || "CANCELLED".equalsIgnoreCase(order.getStatus())) {
            throw new IllegalStateException("Đơn linh kiện " + order.getOrderCode() + " đã được hoàn trả hoặc hủy trước đó");
        }

        String reason = payload != null && payload.get("reason") != null ? payload.get("reason").toString().trim() : null;
        boolean wasDelivered = !Boolean.TRUE.equals(order.getIsShipping()) || Boolean.TRUE.equals(order.getIsDelivered());
        BigDecimal deposit = order.getDepositAmount() != null ? order.getDepositAmount() : BigDecimal.ZERO;
        boolean forfeitDeposit = payload != null && parseBoolean(payload.get("forfeitDeposit"), false);

        String resolvedPaymentStatus;
        String depositAuditSuffix = "";
        if (!wasDelivered && deposit.compareTo(BigDecimal.ZERO) <= 0) {
            resolvedPaymentStatus = "Giao thất bại / Không thu tiền";
        } else if (forfeitDeposit && deposit.compareTo(BigDecimal.ZERO) > 0) {
            BigDecimal retained = deposit;
            if (payload.get("retainedDepositAmount") != null && !payload.get("retainedDepositAmount").toString().trim().isEmpty()) {
                retained = parseNonNegativeMoney(payload.get("retainedDepositAmount"), "Số tiền giữ cọc");
            }
            if (retained.compareTo(deposit) > 0) {
                throw new IllegalArgumentException("Số tiền giữ cọc (" + retained.toPlainString()
                        + "đ) không được vượt quá tiền đặt cọc của đơn (" + deposit.toPlainString() + "đ)");
            }
            if (retained.compareTo(BigDecimal.ZERO) > 0) {
                resolvedPaymentStatus = "Giữ cọc bù phí ship";
                depositAuditSuffix = " | Giữ cọc bù phí ship: " + String.format("%,.0f", retained) + "đ";
            } else {
                resolvedPaymentStatus = "Đã hoàn tiền";
            }
        } else {
            resolvedPaymentStatus = "Đã hoàn tiền";
        }

        if (order.getItems() != null) {
            for (PartOrderItem item : order.getItems()) {
                boolean isExternal = item.getPartId() == null
                        || EXTERNAL_PART_SKU.equalsIgnoreCase(item.getSku());
                if (item.getQuantity() != null && item.getQuantity() > 0) {
                    if (!isExternal && item.getSku() != null && !item.getSku().isBlank()) {
                        partRepository.findBySkuForUpdate(item.getSku()).ifPresent(part -> {
                            part.setQuantity(part.getQuantity() + item.getQuantity());
                            partRepository.save(part);
                        });
                    }

                    PartHistory history = PartHistory.builder()
                            .sku(item.getSku() != null ? item.getSku() : EXTERNAL_PART_SKU)
                            .name(item.getPartName())
                            .quantity(item.getQuantity())
                            .price(item.getUnitPrice())
                            .action("RETURN")
                            .orderCode(order.getOrderCode())
                            .customerName(order.getCustomerName())
                            .customerPhone(order.getCustomerPhone())
                            .note((isExternal ? "[Ngoài kho] " : "") + "Hoàn trả đơn linh kiện " + order.getOrderCode()
                                    + (reason != null && !reason.isBlank() ? " • Lý do: " + reason : "")
                                    + depositAuditSuffix)
                            .createdBy(username != null ? username : "SYSTEM")
                            .build();
                    partHistoryRepository.save(history);
                }
                item.setWarrantyPeriod("Đã hủy (Hoàn hàng)");
                item.setWarrantyExpiry(null);
            }
        }

        order.setStatus("RETURNED");
        String existingNote = order.getSaleNote() != null ? order.getSaleNote() : "";
        String appendNote = "[HOÀN HÀNG] " + (reason != null && !reason.isBlank() ? reason : "Khách trả linh kiện về kho") + depositAuditSuffix;
        order.setSaleNote(existingNote.isBlank() ? appendNote : (existingNote + "\n" + appendNote));

        PartOrder saved = partOrderRepository.save(order);
        syncPartOrderToSalesOrder(saved, resolvedPaymentStatus, false);
        log.info("Người dùng {} đã hoàn trả đơn bán linh kiện {} ({})", username, saved.getOrderCode(), resolvedPaymentStatus);
        return saved;
    }

    @Transactional(rollbackFor = Exception.class)
    public PartOrder confirmPartOrderDelivery(Long id, LocalDate deliveryDate, String username) {
        PartOrder order = getPartOrderById(id);
        if ("RETURNED".equalsIgnoreCase(order.getStatus()) || "CANCELLED".equalsIgnoreCase(order.getStatus())) {
            throw new IllegalStateException("Không thể xác nhận giao hàng cho đơn đã hủy/hoàn");
        }

        LocalDate actualDate = deliveryDate != null ? deliveryDate : LocalDate.now();
        if (order.getSaleDate() != null && actualDate.isBefore(order.getSaleDate().toLocalDate())) {
            throw new IllegalArgumentException("Ngày khách nhận hàng (" + actualDate
                    + ") không được nhỏ hơn ngày xuất bán (" + order.getSaleDate().toLocalDate() + ")");
        }

        order.setIsShipping(true);
        order.setIsDelivered(true);
        order.setDeliveryDate(actualDate);
        order.setStatus("COMPLETED");

        applyPartItemsWarrantyExpiry(order, actualDate);

        PartOrder saved = partOrderRepository.save(order);
        syncPartOrderToSalesOrder(saved, "Đã thanh toán", false);
        log.info("Người dùng {} đã xác nhận giao thành công đơn linh kiện {} ngày {}", username, saved.getOrderCode(), actualDate);
        return saved;
    }

    private void applyPartItemsWarrantyExpiry(PartOrder order, LocalDate baseDate) {
        if (order.getItems() == null || baseDate == null) return;
        for (PartOrderItem item : order.getItems()) {
            if (item.getWarrantyExpiry() == null && item.getWarrantyMonths() != null && item.getWarrantyMonths() > 0) {
                String wp = item.getWarrantyPeriod() != null ? item.getWarrantyPeriod().toLowerCase(Locale.ROOT) : "";
                if (wp.contains("ngày")) {
                    int days = extractLeadingInt(wp, item.getWarrantyMonths() * 30);
                    item.setWarrantyExpiry(baseDate.plusDays(days));
                } else if (wp.contains("năm")) {
                    int years = extractLeadingInt(wp, Math.max(1, item.getWarrantyMonths() / 12));
                    item.setWarrantyExpiry(baseDate.plusYears(years));
                } else {
                    item.setWarrantyExpiry(baseDate.plusMonths(item.getWarrantyMonths()));
                }
            }
        }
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

    private void syncPartOrderToSalesOrder(PartOrder order, String explicitPaymentStatus, boolean overwriteCustomerName) {
        if (orderDataSyncService == null) return;
        try {
            orderDataSyncService.syncPartOrderToSalesOrder(order, explicitPaymentStatus, overwriteCustomerName);
        } catch (Exception e) {
            log.warn("Không thể đồng bộ SalesOrder từ PartOrder {}: {}", order.getOrderCode(), e.getMessage());
        }
    }

    private boolean isExternalItem(Map<String, Object> itemReq) {
        if (itemReq == null) return false;
        Object isCustomObj = itemReq.get("isCustom");
        Object isExternalObj = itemReq.get("isExternal");
        if (Boolean.TRUE.equals(isCustomObj) || "true".equalsIgnoreCase(String.valueOf(isCustomObj))) {
            return true;
        }
        if (Boolean.TRUE.equals(isExternalObj) || "true".equalsIgnoreCase(String.valueOf(isExternalObj))) {
            return true;
        }
        String sku = strVal(itemReq.get("sku"));
        return sku.isEmpty() || EXTERNAL_PART_SKU.equalsIgnoreCase(sku);
    }

    private String strVal(Object val) {
        return val == null ? "" : val.toString().trim();
    }

    private boolean parseBoolean(Object val, boolean defaultValue) {
        if (val == null) return defaultValue;
        if (val instanceof Boolean b) return b;
        String s = val.toString().trim();
        if (s.isEmpty()) return defaultValue;
        return "true".equalsIgnoreCase(s) || "1".equals(s);
    }

    private int extractLeadingInt(String text, int fallback) {
        if (text == null) return fallback;
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("(\\d+)").matcher(text);
        if (m.find()) {
            try {
                return Integer.parseInt(m.group(1));
            } catch (Exception ignored) {}
        }
        return fallback;
    }

    public String generateNextSku(String category) {
        String catCode = normalizeCategoryCode(category);
        String prefix = "LK-" + catCode + "-";
        String maxSku = partRepository.findMaxSkuByPrefix(prefix).orElse(null);
        int maxSeq = 0;
        if (maxSku != null && maxSku.toUpperCase().startsWith(prefix)) {
            try {
                String numPart = maxSku.substring(prefix.length()).replaceAll("[^0-9]", "");
                if (!numPart.isEmpty()) {
                    maxSeq = Integer.parseInt(numPart);
                }
            } catch (Exception ignored) {}
        }
        return String.format("LK-%s-%04d", catCode, maxSeq + 1);
    }

    private String normalizeCategoryCode(String category) {
        if (category == null || category.trim().isEmpty()) return "KHAC";
        String cat = category.trim().toUpperCase();
        if (cat.contains("RAM")) return "RAM";
        if (cat.contains("SSD")) return "SSD";
        if (cat.contains("HDD")) return "HDD";
        if (cat.contains("PIN") || cat.contains("BATTERY")) return "PIN";
        if (cat.contains("MAN") || cat.contains("SCREEN") || cat.contains("DISP")) return "MAN";
        if (cat.contains("PHIM") || cat.contains("KEYBOARD")) return "PHIM";
        if (cat.contains("SAC") || cat.contains("ADAPTER") || cat.contains("CHARGER")) return "SAC";
        if (cat.contains("MAIN")) return "MAIN";
        if (cat.contains("FAN") || cat.contains("TAN")) return "FAN";
        if (cat.contains("BANLE") || cat.contains("HINGE")) return "BANLE";
        if (cat.contains("LOA") || cat.contains("SPEAKER")) return "LOA";

        String clean = Normalizer.normalize(cat, Normalizer.Form.NFD)
                .replaceAll("\\p{InCombiningDiacriticalMarks}+", "")
                .replaceAll("[^A-Z0-9]", "");
        return clean.length() > 6 ? clean.substring(0, 6) : (clean.isEmpty() ? "KHAC" : clean);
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
