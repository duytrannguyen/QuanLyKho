package com.qkshop.tonkho.crm;

import com.qkshop.tonkho.accessory.AccessoryOrder;
import com.qkshop.tonkho.accessory.AccessoryOrderItem;
import com.qkshop.tonkho.crm.CrmDtos.*;
import com.qkshop.tonkho.inventory.ClosedCycle;
import com.qkshop.tonkho.repair.RepairOrder;
import com.qkshop.tonkho.repair.RepairOrderItem;
import com.qkshop.tonkho.salesreport.SalesOrder;
import com.qkshop.tonkho.exception.ResourceNotFoundException;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.*;

@Service
@RequiredArgsConstructor
public class CrmQueryService {

    private static final Set<String> SORTABLE = Set.of("lastOrderAt", "totalOrders", "totalSpent", "fullName", "firstOrderAt");
    private static final Set<String> CATEGORIES = Set.of("MACHINE", "ACCESSORY", "PART", "REPAIR");
    private static final int MAX_PAGE_SIZE = 100;
    private static final int MAX_EXPORT_SIZE = 10000;

    private final CrmCustomerRepository customerRepo;
    private final CrmOrderRepository orderRepo;
    private final CrmCustomerLinkService linkService;
    private final CrmCareNoteRepository careNoteRepo;
    private final com.qkshop.tonkho.machine.SerialRegistryRepository serialRegistryRepo;
    private final com.qkshop.tonkho.inventory.ActiveInventoryRepository activeInventoryRepo;
    private final com.qkshop.tonkho.inventory.ClosedCycleRepository closedCycleRepo;
    private final com.qkshop.tonkho.accessory.AccessoryOrderRepository accessoryOrderRepo;
    private final com.qkshop.tonkho.part.PartOrderRepository partOrderRepo;
    private final com.qkshop.tonkho.repair.RepairOrderRepository repairOrderRepo;
    private final com.qkshop.tonkho.salesreport.OrderDataSyncService orderDataSyncService;

    @Transactional(readOnly = true)
    public PageResult<CustomerItem> searchCustomers(String keyword, String sortBy, String direction, int page, int size) {
        return searchCustomers(keyword, "", sortBy, direction, page, size);
    }

    @Transactional(readOnly = true)
    public PageResult<CustomerItem> searchCustomers(String keyword, String filterType, String sortBy, String direction, int page, int size) {
        return searchCustomersInternal(keyword, filterType, sortBy, direction, page, size, MAX_PAGE_SIZE);
    }

    private PageResult<CustomerItem> searchCustomersInternal(String keyword, String filterType, String sortBy, String direction, int page, int size, int maxLimit) {
        String kw = normalizeKeyword(keyword);
        String ft = filterType == null ? "" : filterType.trim().toUpperCase(Locale.ROOT);
        String sortProp = SORTABLE.contains(sortBy) ? sortBy : "lastOrderAt";
        Sort.Direction dir = "asc".equalsIgnoreCase(direction) ? Sort.Direction.ASC : Sort.Direction.DESC;
        PageRequest pageable = PageRequest.of(Math.max(page, 0), clampSize(size, maxLimit),
                Sort.by(dir, sortProp).and(Sort.by(Sort.Direction.DESC, "id")));

        LocalDate today = LocalDate.now();
        LocalDate expiringBefore = today.plusDays(30);
        LocalDateTime sixMonthsAgo = LocalDateTime.now().minusMonths(6);
        LocalDateTime twelveMonthsAgo = LocalDateTime.now().minusMonths(12);
        LocalDateTime sevenDaysAgo = LocalDateTime.now().minusDays(7);
        LocalDateTime fourteenDaysAgo = LocalDateTime.now().minusDays(14);

        Page<CrmCustomer> result = customerRepo.searchWithFilter(
                kw, ft, expiringBefore,
                sixMonthsAgo, twelveMonthsAgo, sevenDaysAgo,
                today.minusMonths(6), today.minusMonths(12), today.minusDays(7),
                pageable);

        List<Long> customerIds = result.getContent().stream().map(CrmCustomer::getId).toList();
        Map<Long, List<SalesOrder>> orderMap = Collections.emptyMap();
        MachineRepurchaseBatchContext batchCtx = MachineRepurchaseBatchContext.empty();
        if (!customerIds.isEmpty()) {
            List<SalesOrder> orders = orderRepo.findByCrmCustomerIdInOrderBySaleDateDescIdDesc(customerIds);
            orderMap = orders.stream().collect(java.util.stream.Collectors.groupingBy(SalesOrder::getCrmCustomerId));
            batchCtx = buildBatchContext(orders);
        }

        final Map<Long, List<SalesOrder>> finalOrderMap = orderMap;
        final MachineRepurchaseBatchContext finalBatchCtx = batchCtx;
        List<CustomerItem> items = result.getContent().stream().map(c -> {
            List<SalesOrder> customerOrders = finalOrderMap.getOrDefault(c.getId(), Collections.emptyList());
            CareStatusEvaluation eval = evaluateCareStatus(customerOrders, sixMonthsAgo, twelveMonthsAgo, sevenDaysAgo, fourteenDaysAgo, finalBatchCtx);
            return CustomerItem.from(c, eval.tag, eval.label, eval.appointmentDate);
        }).toList();

        return new PageResult<>(items, result.getTotalElements(), result.getTotalPages(), result.getNumber(), result.getSize());
    }

    public record MachineRepurchaseBatchContext(
            Set<String> activeSerialKeys,
            Map<String, com.qkshop.tonkho.machine.SerialRegistry> registryMap,
            Map<String, List<com.qkshop.tonkho.inventory.ClosedCycle>> closedCyclesMap
    ) {
        public static MachineRepurchaseBatchContext empty() {
            return new MachineRepurchaseBatchContext(Collections.emptySet(), Collections.emptyMap(), Collections.emptyMap());
        }
    }

    public MachineRepurchaseBatchContext buildBatchContext(Collection<SalesOrder> orders) {
        if (orders == null || orders.isEmpty()) {
            return MachineRepurchaseBatchContext.empty();
        }

        Set<String> serials = new HashSet<>();
        for (SalesOrder o : orders) {
            String serial = extractSerialKey(o);
            if (serial != null && !serial.isBlank()) {
                serials.add(com.qkshop.tonkho.machine.SerialRegistry.normalizeSerialKey(serial));
            }
            if (o.getTransactionId() != null && o.getTransactionId().startsWith("PK-KEM-")) {
                String cycleKey = o.getTransactionId().substring("PK-KEM-".length()).trim();
                String s = cycleKey.contains("::") ? cycleKey.split("::")[0].trim() : cycleKey;
                if (!s.isBlank()) {
                    serials.add(com.qkshop.tonkho.machine.SerialRegistry.normalizeSerialKey(s));
                }
            }
        }

        if (serials.isEmpty()) {
            return MachineRepurchaseBatchContext.empty();
        }

        Set<String> activeSerials = activeInventoryRepo.findExistingSerialKeysIn(serials);
        List<com.qkshop.tonkho.machine.SerialRegistry> regs = serialRegistryRepo.findBySerialKeyIn(new ArrayList<>(serials));
        Map<String, com.qkshop.tonkho.machine.SerialRegistry> regMap = regs.stream()
                .collect(java.util.stream.Collectors.toMap(
                        com.qkshop.tonkho.machine.SerialRegistry::getSerialKey,
                        r -> r,
                        (a, b) -> a));

        List<com.qkshop.tonkho.inventory.ClosedCycle> cycles = closedCycleRepo.findBySerialKeyInOrderByClosedAtDesc(serials);
        Map<String, List<com.qkshop.tonkho.inventory.ClosedCycle>> cycleMap = cycles.stream()
                .collect(java.util.stream.Collectors.groupingBy(com.qkshop.tonkho.inventory.ClosedCycle::getSerialKey));

        return new MachineRepurchaseBatchContext(activeSerials, regMap, cycleMap);
    }

    private record CareStatusEvaluation(String tag, String label, LocalDate appointmentDate) {}

    public boolean isMachineRepurchased(SalesOrder order) {
        return isMachineRepurchased(order, null);
    }

    /**
     * Kiểm tra xem máy trong đơn hàng này đã được bán lại cho shop (hoặc thu hồi) hay chưa.
     * Sử dụng Batch Context để tra cứu in-memory (O(1)), tránh triệt để N+1 query.
     */
    public boolean isMachineRepurchased(SalesOrder order, MachineRepurchaseBatchContext ctx) {
        if (order == null) return false;

        if ("DA_BAN_LAI".equalsIgnoreCase(order.getCareStatus()) || "VOIDED".equalsIgnoreCase(order.getCareStatus())) {
            return true;
        }
        if (isOrderCancelledOrReturned(order.getOrderStatus())) {
            return true;
        }

        if (order.getTransactionId() != null && order.getTransactionId().startsWith("PK-KEM-")) {
            String cycleKey = order.getTransactionId().substring("PK-KEM-".length()).trim();
            String serial = cycleKey.contains("::") ? cycleKey.split("::")[0].trim() : cycleKey;
            if (!serial.isBlank()) {
                String normSerial = com.qkshop.tonkho.machine.SerialRegistry.normalizeSerialKey(serial);
                if (ctx != null) {
                    if (ctx.activeSerialKeys().contains(normSerial)) return true;
                    var reg = ctx.registryMap().get(normSerial);
                    if (reg != null && reg.getCurrentState() != com.qkshop.tonkho.inventory.CycleState.CLOSED) {
                        return true;
                    }
                } else {
                    if (activeInventoryRepo.existsBySerialKey(normSerial)) return true;
                    var regOpt = serialRegistryRepo.findBySerialKey(normSerial);
                    if (regOpt.isPresent() && regOpt.get().getCurrentState() != com.qkshop.tonkho.inventory.CycleState.CLOSED) {
                        return true;
                    }
                }
            }
        }

        boolean isMachine = "MACHINE".equalsIgnoreCase(order.getOrderCategory()) || order.getOrderCategory() == null;
        if (!isMachine) return false;

        String serial = extractSerialKey(order);
        if (serial != null && !serial.isBlank()) {
            String normSerial = com.qkshop.tonkho.machine.SerialRegistry.normalizeSerialKey(serial);

            if (ctx != null) {
                if (ctx.activeSerialKeys().contains(normSerial)) {
                    return true;
                }
                var reg = ctx.registryMap().get(normSerial);
                if (reg != null) {
                    if (reg.getCurrentState() != com.qkshop.tonkho.inventory.CycleState.CLOSED) {
                        return true;
                    }
                    String currentCycle = reg.getCurrentCycleId();
                    if (currentCycle != null && !currentCycle.isBlank()) {
                        String matched = order.getMatchedCycleId();
                        if (matched != null && !matched.isBlank()) {
                            String cleanMatched = matched.replace("CYC-", "").replace("CYCLE-", "").trim();
                            String cleanCurrent = currentCycle.replace("CYC-", "").replace("CYCLE-", "").trim();
                            if (!cleanCurrent.equalsIgnoreCase(cleanMatched)) {
                                return true;
                            }
                        }
                    }
                }
                if (order.getSaleDate() != null) {
                    var cycles = ctx.closedCyclesMap().get(normSerial);
                    if (cycles != null && cycles.size() > 1) {
                        var latest = cycles.get(0);
                        if (latest.getClosedAt() != null && latest.getClosedAt().isAfter(order.getSaleDate().plusDays(1))) {
                            return true;
                        }
                    }
                }
            } else {
                if (activeInventoryRepo.existsBySerialKey(normSerial)) {
                    return true;
                }
                var regOpt = serialRegistryRepo.findBySerialKey(normSerial);
                if (regOpt.isPresent()) {
                    var reg = regOpt.get();
                    if (reg.getCurrentState() != com.qkshop.tonkho.inventory.CycleState.CLOSED) {
                        return true;
                    }
                    String currentCycle = reg.getCurrentCycleId();
                    if (currentCycle != null && !currentCycle.isBlank()) {
                        String matched = order.getMatchedCycleId();
                        if (matched != null && !matched.isBlank()) {
                            String cleanMatched = matched.replace("CYC-", "").replace("CYCLE-", "").trim();
                            String cleanCurrent = currentCycle.replace("CYC-", "").replace("CYCLE-", "").trim();
                            if (!cleanCurrent.equalsIgnoreCase(cleanMatched)) {
                                return true;
                            }
                        }
                    }
                }
                if (order.getSaleDate() != null) {
                    var cycles = closedCycleRepo.findBySerialKeyOrderByClosedAtDesc(normSerial);
                    if (cycles != null && cycles.size() > 1) {
                        var latest = cycles.get(0);
                        if (latest.getClosedAt() != null && latest.getClosedAt().isAfter(order.getSaleDate().plusDays(1))) {
                            return true;
                        }
                    }
                }
            }
        }

        return false;
    }

    private String extractSerialKey(SalesOrder order) {
        if (order.getSerialKeys() != null && !order.getSerialKeys().isBlank()) {
            String s = order.getSerialKeys().trim();
            if (s.contains(",")) s = s.split(",")[0].trim();
            if (s.contains(";")) s = s.split(";")[0].trim();
            return s;
        }
        if (order.getMatchedCycleId() != null && !order.getMatchedCycleId().isBlank()) {
            var ccOpt = closedCycleRepo.findByCycleId(order.getMatchedCycleId());
            if (ccOpt.isPresent() && ccOpt.get().getSerialKey() != null) {
                return ccOpt.get().getSerialKey();
            }
        }
        return null;
    }

    public static boolean isOfficeSegment(String segment) {
        if (segment == null || segment.isBlank()) return false;
        String lower = segment.toLowerCase(Locale.ROOT);
        return lower.contains("văn phòng") || lower.contains("van phong") || lower.contains("office");
    }

    private CareStatusEvaluation evaluateCareStatus(
            List<SalesOrder> orders,
            LocalDateTime sixMonthsAgo,
            LocalDateTime twelveMonthsAgo,
            LocalDateTime sevenDaysAgo,
            LocalDateTime fourteenDaysAgo) {
        return evaluateCareStatus(orders, sixMonthsAgo, twelveMonthsAgo, sevenDaysAgo, fourteenDaysAgo, null);
    }

    private CareStatusEvaluation evaluateCareStatus(
            List<SalesOrder> orders,
            LocalDateTime sixMonthsAgo,
            LocalDateTime twelveMonthsAgo,
            LocalDateTime sevenDaysAgo,
            LocalDateTime fourteenDaysAgo,
            MachineRepurchaseBatchContext ctx) {

        if (orders == null || orders.isEmpty()) {
            return new CareStatusEvaluation("NORMAL", "Chưa có giao dịch", null);
        }

        List<SalesOrder> primaryOrders = orders.stream()
                .filter(o -> o.getTransactionId() == null || !o.getTransactionId().startsWith("PK-KEM-"))
                .toList();

        List<SalesOrder> evalOrders = primaryOrders.isEmpty() ? orders : primaryOrders;

        LocalDate today = LocalDate.now();
        java.time.format.DateTimeFormatter dtf = java.time.format.DateTimeFormatter.ofPattern("dd/MM/yyyy");

        int activeOrderCount = 0;
        int repurchasedCount = 0;
        for (SalesOrder o : evalOrders) {
            if (isOrderCancelledOrReturned(o.getOrderStatus())) continue;
            if (isMachineRepurchased(o, ctx)) {
                repurchasedCount++;
            } else {
                activeOrderCount++;
            }
        }

        if (activeOrderCount == 0 && repurchasedCount > 0) {
            return new CareStatusEvaluation("VOIDED", "Đã bán lại cho shop", null);
        }

        // 1. Kiểm tra có đơn ĐANG HẸN KHÁCH không
        for (SalesOrder o : evalOrders) {
            if (isOrderCancelledOrReturned(o.getOrderStatus())) continue;
            if (isMachineRepurchased(o, ctx)) continue;
            if ("DANG_HEN".equalsIgnoreCase(o.getCareStatus())) {
                String dateStr = o.getNextCareDate() != null ? ": " + o.getNextCareDate().format(dtf) : "";
                return new CareStatusEvaluation("APPOINTMENT", "Đang hẹn khách" + dateStr, o.getNextCareDate());
            }
        }

        // 2. Kiểm tra có đơn ĐẾN HẠN CHĂM SÓC (CARE_DUE) không (bỏ qua đơn đang ship chưa giao & đơn đang sửa chưa xong)
        for (SalesOrder o : evalOrders) {
            if (isOrderCancelledOrReturned(o.getOrderStatus())) continue;
            if (isOrderPendingOrInProgress(o)) continue;
            if (isMachineRepurchased(o, ctx)) continue;
            boolean isMachine = "MACHINE".equalsIgnoreCase(o.getOrderCategory()) || o.getOrderCategory() == null;
            LocalDateTime careStart = resolveEffectiveCareStart(o);

            if (isMachine) {
                if (o.getNextCareDate() != null && !o.getNextCareDate().isAfter(today)) {
                    return new CareStatusEvaluation("CARE_DUE", "Đến hạn vệ sinh máy", o.getNextCareDate());
                }
                if (o.getNextCareDate() == null && careStart != null
                        && !"HOAN_TAT_1_LAN".equalsIgnoreCase(o.getCareStatus())
                        && !"DA_VE_SINH".equalsIgnoreCase(o.getCareStatus())) {
                    boolean isOffice = isOfficeSegment(o.getSegment());
                    if (isOffice && !careStart.isAfter(twelveMonthsAgo)) {
                        return new CareStatusEvaluation("CARE_DUE", "Đến hạn vệ sinh (12 tháng)", null);
                    }
                    if (!isOffice && !careStart.isAfter(sixMonthsAgo)) {
                        return new CareStatusEvaluation("CARE_DUE", "Đến hạn vệ sinh (6 tháng)", null);
                    }
                }
            } else {
                if (!"HOAN_TAT_1_LAN".equalsIgnoreCase(o.getCareStatus()) && careStart != null) {
                    if (!careStart.isAfter(sevenDaysAgo)) {
                        return new CareStatusEvaluation("CARE_DUE", "Cần thăm hỏi sau mua (> 7 ngày)", null);
                    }
                }
            }
        }

        // 3. Kiểm tra có đơn ĐÃ HOÀN TẤT không
        boolean hasCompleted = false;
        for (SalesOrder o : evalOrders) {
            if (isOrderCancelledOrReturned(o.getOrderStatus())) continue;
            if (isMachineRepurchased(o, ctx)) continue;
            if ("DA_VE_SINH".equalsIgnoreCase(o.getCareStatus()) || "HOAN_TAT_1_LAN".equalsIgnoreCase(o.getCareStatus())) {
                hasCompleted = true;
                break;
            }
        }
        if (hasCompleted) {
            return new CareStatusEvaluation("COMPLETED", "Đã chăm sóc hoàn tất", null);
        }

        return new CareStatusEvaluation("NORMAL", "Đang dùng tốt", null);
    }

    private boolean isOrderCancelledOrReturned(String status) {
        if (status == null) return false;
        String s = status.toLowerCase(Locale.ROOT);
        return s.contains("hủy") || s.contains("huỷ") || s.contains("trả") || s.contains("hoàn hàng") || s.contains("cancel");
    }

    private boolean isOrderPendingOrInProgress(SalesOrder order) {
        if (order == null) return false;
        if (Boolean.TRUE.equals(order.getIsShipping()) && !Boolean.TRUE.equals(order.getIsDelivered())) {
            return true;
        }
        String status = order.getOrderStatus();
        if (status == null) return false;
        String s = status.toLowerCase(Locale.ROOT);
        return s.contains("chờ") || s.contains("đang");
    }

    private LocalDateTime resolveEffectiveCareStart(SalesOrder order) {
        if (order == null) return null;
        if (Boolean.TRUE.equals(order.getIsShipping()) && order.getDeliveryDate() != null) {
            return order.getDeliveryDate().atStartOfDay();
        }
        return order.getSaleDate();
    }

    @Transactional(readOnly = true)
    public CustomerItem getCustomer(Long id) {
        CrmCustomer c = customerRepo.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy khách hàng với mã " + id));

        List<SalesOrder> orders = orderRepo.findByCrmCustomerIdOrderBySaleDateDescIdDesc(id);
        MachineRepurchaseBatchContext batchCtx = buildBatchContext(orders);
        LocalDateTime sixMonthsAgo = LocalDateTime.now().minusMonths(6);
        LocalDateTime twelveMonthsAgo = LocalDateTime.now().minusMonths(12);
        LocalDateTime sevenDaysAgo = LocalDateTime.now().minusDays(7);
        LocalDateTime fourteenDaysAgo = LocalDateTime.now().minusDays(14);
        CareStatusEvaluation eval = evaluateCareStatus(orders, sixMonthsAgo, twelveMonthsAgo, sevenDaysAgo, fourteenDaysAgo, batchCtx);
        return CustomerItem.from(c, eval.tag, eval.label, eval.appointmentDate);
    }

    @Transactional(readOnly = true)
    public PageResult<OrderItem> getCustomerOrders(Long customerId, String category, int page, int size) {
        if (!customerRepo.existsById(customerId)) {
            throw new ResourceNotFoundException("Không tìm thấy khách hàng với mã " + customerId);
        }
        String cat = category == null ? "" : category.trim().toUpperCase(Locale.ROOT);
        if (!cat.isEmpty() && !CATEGORIES.contains(cat)) cat = "";

        List<SalesOrder> allCustomerOrders = orderRepo.findByCrmCustomerIdOrderBySaleDateDescIdDesc(customerId);
        MachineRepurchaseBatchContext batchCtx = buildBatchContext(allCustomerOrders);
        Map<Long, OrderEnrichment> enrichmentMap = buildOrderEnrichments(allCustomerOrders);

        List<SalesOrder> accompanyingOrders = new ArrayList<>();
        List<SalesOrder> primaryOrders = new ArrayList<>();

        for (SalesOrder o : allCustomerOrders) {
            if (o.getTransactionId() != null && o.getTransactionId().startsWith("PK-KEM-")) {
                accompanyingOrders.add(o);
            } else {
                primaryOrders.add(o);
            }
        }

        Map<Long, OrderItem> accompanyingMap = new HashMap<>();
        Set<Long> matchedAccIds = new HashSet<>();

        for (SalesOrder acc : accompanyingOrders) {
            String accTxn = acc.getTransactionId();
            String cycleKey = accTxn.substring("PK-KEM-".length()).trim();

            SalesOrder matchedMachine = null;
            for (SalesOrder m : primaryOrders) {
                if ("MACHINE".equalsIgnoreCase(m.getOrderCategory()) || m.getOrderCategory() == null) {
                    String mCycle = m.getMatchedCycleId() != null ? m.getMatchedCycleId().replace("CYC-", "").trim() : "";
                    if (!mCycle.isEmpty() && mCycle.equalsIgnoreCase(cycleKey)) {
                        matchedMachine = m;
                        break;
                    }
                    if (m.getSerialKeys() != null && !m.getSerialKeys().isBlank()) {
                        String serial = m.getSerialKeys().trim();
                        if (cycleKey.startsWith(serial) || cycleKey.contains(serial)) {
                            matchedMachine = m;
                            break;
                        }
                    }
                }
            }

            if (matchedMachine != null) {
                accompanyingMap.put(matchedMachine.getId(), OrderItem.from(acc, null, false, enrichmentMap.get(acc.getId())));
                matchedAccIds.add(acc.getId());
            }
        }

        List<OrderItem> combinedList = new ArrayList<>();

        for (SalesOrder o : primaryOrders) {
            OrderItem accItem = accompanyingMap.get(o.getId());
            boolean voided = isMachineRepurchased(o, batchCtx);
            combinedList.add(OrderItem.from(o, accItem, voided, enrichmentMap.get(o.getId())));
        }

        for (SalesOrder acc : accompanyingOrders) {
            if (!matchedAccIds.contains(acc.getId())) {
                combinedList.add(OrderItem.from(acc, null, false, enrichmentMap.get(acc.getId())));
            }
        }

        List<OrderItem> filteredList;
        if (cat.isEmpty()) {
            filteredList = combinedList;
        } else {
            final String targetCat = cat;
            filteredList = combinedList.stream()
                    .filter(i -> targetCat.equalsIgnoreCase(i.orderCategory()))
                    .toList();
        }

        int totalElements = filteredList.size();
        int pageSize = clampSize(size);
        int totalPages = (int) Math.ceil((double) totalElements / pageSize);
        int fromIndex = Math.min(Math.max(page, 0) * pageSize, totalElements);
        int toIndex = Math.min(fromIndex + pageSize, totalElements);
        List<OrderItem> pageContent = filteredList.subList(fromIndex, toIndex);

        return new PageResult<>(pageContent, totalElements, totalPages, page, pageSize);
    }

    @Transactional(readOnly = true)
    public PageResult<OrderItem> getUnlinkedOrders(int page, int size) {
        Page<SalesOrder> result = orderRepo.findUnlinkedOrders(PageRequest.of(Math.max(page, 0), clampSize(size)));
        MachineRepurchaseBatchContext batchCtx = buildBatchContext(result.getContent());
        Map<Long, OrderEnrichment> enrichmentMap = buildOrderEnrichments(result.getContent());
        return new PageResult<>(
                result.getContent().stream()
                        .map(o -> OrderItem.from(o, null, isMachineRepurchased(o, batchCtx), enrichmentMap.get(o.getId())))
                        .toList(),
                result.getTotalElements(), result.getTotalPages(), result.getNumber(), result.getSize());
    }

    @Transactional(readOnly = true)
    public OrderItem getOrder(Long orderId) {
        SalesOrder order = orderRepo.findById(orderId)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy hóa đơn với mã " + orderId));
        SalesOrder matchedAcc = null;
        if ("MACHINE".equalsIgnoreCase(order.getOrderCategory()) || order.getOrderCategory() == null) {
            String mCycle = order.getMatchedCycleId() != null ? order.getMatchedCycleId().replace("CYC-", "").trim() : "";
            String serial = order.getSerialKeys() != null ? order.getSerialKeys().trim() : "";
            if (order.getCrmCustomerId() != null && (!mCycle.isEmpty() || !serial.isEmpty())) {
                List<SalesOrder> candidates = orderRepo.findByCrmCustomerIdOrderBySaleDateDescIdDesc(order.getCrmCustomerId());
                for (SalesOrder c : candidates) {
                    if (c.getTransactionId() != null && c.getTransactionId().startsWith("PK-KEM-")) {
                        String cycleKey = c.getTransactionId().substring("PK-KEM-".length()).trim();
                        if ((!mCycle.isEmpty() && mCycle.equalsIgnoreCase(cycleKey)) ||
                            (!serial.isEmpty() && (cycleKey.startsWith(serial) || cycleKey.contains(serial)))) {
                            matchedAcc = c;
                            break;
                        }
                    }
                }
            }
        }
        List<SalesOrder> toEnrich = new ArrayList<>();
        toEnrich.add(order);
        if (matchedAcc != null) {
            toEnrich.add(matchedAcc);
        }
        MachineRepurchaseBatchContext batchCtx = buildBatchContext(toEnrich);
        Map<Long, OrderEnrichment> enrichmentMap = buildOrderEnrichments(toEnrich);
        OrderItem accItem = matchedAcc != null
                ? OrderItem.from(matchedAcc, null, isMachineRepurchased(matchedAcc, batchCtx), enrichmentMap.get(matchedAcc.getId()))
                : null;
        boolean voided = isMachineRepurchased(order, batchCtx);
        return OrderItem.from(order, accItem, voided, enrichmentMap.get(order.getId()));
    }

    private Map<Long, OrderEnrichment> buildOrderEnrichments(List<SalesOrder> orders) {
        if (orders == null || orders.isEmpty()) {
            return Collections.emptyMap();
        }
        Set<String> cycleIds = new LinkedHashSet<>();
        Set<String> machineSourceRefs = new LinkedHashSet<>();
        Set<String> accOrderCodes = new LinkedHashSet<>();
        Set<String> partOrderCodes = new LinkedHashSet<>();
        Set<String> repairOrderCodes = new LinkedHashSet<>();

        for (SalesOrder o : orders) {
            if (o.getMatchedCycleId() != null && !o.getMatchedCycleId().isBlank()) {
                String raw = o.getMatchedCycleId().trim();
                cycleIds.add(raw);
                if (raw.startsWith("CYC-")) {
                    cycleIds.add(raw.substring(4));
                } else {
                    cycleIds.add("CYC-" + raw);
                }
            }
            String txn = o.getTransactionId() != null ? o.getTransactionId().trim() : "";
            if (!txn.isEmpty()) {
                String cat = o.getOrderCategory() != null ? o.getOrderCategory().trim().toUpperCase(Locale.ROOT) : "MACHINE";
                if ("ACCESSORY".equals(cat) || txn.startsWith("PK")) {
                    accOrderCodes.add(txn);
                } else if ("PART".equals(cat) || txn.startsWith("LK")) {
                    partOrderCodes.add(txn);
                } else if ("REPAIR".equals(cat) || txn.startsWith("SC")) {
                    repairOrderCodes.add(txn);
                } else {
                    machineSourceRefs.add(txn);
                }
            }
        }

        Map<String, ClosedCycle> ccByCycleId = new HashMap<>();
        if (!cycleIds.isEmpty()) {
            for (ClosedCycle cc : closedCycleRepo.findByCycleIdIn(cycleIds)) {
                if (cc.getCycleId() != null && !cc.getCycleId().isBlank()) {
                    ccByCycleId.putIfAbsent(cc.getCycleId().trim().toLowerCase(Locale.ROOT), cc);
                }
            }
        }

        Map<String, ClosedCycle> ccBySourceRef = new HashMap<>();
        if (!machineSourceRefs.isEmpty()) {
            for (ClosedCycle cc : closedCycleRepo.findBySourceReferenceIn(machineSourceRefs)) {
                if (cc.getSourceReference() != null && !cc.getSourceReference().isBlank()) {
                    ccBySourceRef.putIfAbsent(cc.getSourceReference().trim().toLowerCase(Locale.ROOT), cc);
                }
            }
        }

        Map<String, AccessoryOrder> accByCode = new HashMap<>();
        if (!accOrderCodes.isEmpty()) {
            for (AccessoryOrder ao : accessoryOrderRepo.findByOrderCodeInWithItems(accOrderCodes)) {
                if (ao.getOrderCode() != null && !ao.getOrderCode().isBlank()) {
                    accByCode.putIfAbsent(ao.getOrderCode().trim().toLowerCase(Locale.ROOT), ao);
                }
            }
        }

        Map<String, com.qkshop.tonkho.part.PartOrder> partByCode = new HashMap<>();
        if (!partOrderCodes.isEmpty() && partOrderRepo != null) {
            for (com.qkshop.tonkho.part.PartOrder po : partOrderRepo.findByOrderCodeInWithItems(partOrderCodes)) {
                if (po.getOrderCode() != null && !po.getOrderCode().isBlank()) {
                    partByCode.putIfAbsent(po.getOrderCode().trim().toLowerCase(Locale.ROOT), po);
                }
            }
        }

        Map<String, RepairOrder> repByCode = new HashMap<>();
        if (!repairOrderCodes.isEmpty()) {
            for (RepairOrder ro : repairOrderRepo.findByOrderCodeInWithItems(repairOrderCodes)) {
                if (ro.getOrderCode() != null && !ro.getOrderCode().isBlank()) {
                    repByCode.putIfAbsent(ro.getOrderCode().trim().toLowerCase(Locale.ROOT), ro);
                }
            }
        }

        Map<Long, OrderEnrichment> result = new HashMap<>();
        for (SalesOrder o : orders) {
            if (o.getId() == null) {
                continue;
            }
            ClosedCycle cc = resolveClosedCycleForOrder(o, ccByCycleId, ccBySourceRef);
            String txnKey = o.getTransactionId() != null ? o.getTransactionId().trim().toLowerCase(Locale.ROOT) : "";
            AccessoryOrder ao = txnKey.isEmpty() ? null : accByCode.get(txnKey);
            com.qkshop.tonkho.part.PartOrder po = txnKey.isEmpty() ? null : partByCode.get(txnKey);
            RepairOrder ro = txnKey.isEmpty() ? null : repByCode.get(txnKey);

            List<OrderDetailLineItem> detailItems = buildDetailItems(ao, po, ro);
            Boolean isShipping = (cc != null && Boolean.TRUE.equals(cc.getIsShipping()))
                    || (ao != null && Boolean.TRUE.equals(ao.getIsShipping()))
                    || (po != null && Boolean.TRUE.equals(po.getIsShipping()));
            Boolean isDelivered = (cc != null && Boolean.TRUE.equals(cc.getIsDelivered()))
                    || (ao != null && Boolean.TRUE.equals(ao.getIsDelivered()))
                    || (po != null && Boolean.TRUE.equals(po.getIsDelivered()));
            LocalDate deliveryDate = cc != null && cc.getDeliveryDate() != null
                    ? cc.getDeliveryDate()
                    : (po != null && po.getDeliveryDate() != null
                            ? po.getDeliveryDate()
                            : (ao != null ? ao.getDeliveryDate() : null));

            String fallbackSalesperson = cc != null && cc.getClosedBy() != null && !cc.getClosedBy().isBlank()
                    ? cc.getClosedBy()
                    : (ao != null && ao.getSalesperson() != null && !ao.getSalesperson().isBlank()
                            ? ao.getSalesperson()
                            : (po != null && po.getSalesperson() != null && !po.getSalesperson().isBlank()
                                    ? po.getSalesperson()
                                    : (ro != null ? ro.getTechnicianName() : null)));

            String carrier = cc != null ? cc.getShippingCarrier() : (po != null ? po.getShippingCarrier() : null);
            String tracking = cc != null ? cc.getTrackingCode() : (po != null ? po.getTrackingCode() : null);
            String address = cc != null ? cc.getShippingAddress() : (po != null ? po.getShippingAddress() : null);
            java.math.BigDecimal deposit = cc != null ? cc.getDepositAmount() : (po != null ? po.getDepositAmount() : null);
            java.math.BigDecimal cod = cc != null ? cc.getCodAmount() : (po != null ? po.getCodAmount() : null);

            result.put(o.getId(), new OrderEnrichment(
                    isShipping,
                    isDelivered,
                    deliveryDate,
                    carrier,
                    tracking,
                    address,
                    deposit,
                    cod,
                    cc != null ? cc.getUpgradeNote() : null,
                    cc != null ? cc.getChargerName() : null,
                    cc != null ? cc.getChargerSku() : null,
                    ro != null ? ro.getDeviceSerial() : null,
                    ro != null ? ro.getIntakeCondition() : null,
                    ro != null ? ro.getAccessoriesReceived() : null,
                    ro != null ? ro.getPromisedDate() : null,
                    ro != null ? ro.getStatus() : null,
                    ro != null ? com.qkshop.tonkho.repair.RepairOrderService.resolveEffectiveIntakeWarrantyType(ro) : null,
                    ro != null ? ro.getWarrantyClassificationNote() : null,
                    ro != null ? ro.getMachineWarrantyExpiry() : null,
                    ro != null ? ro.getSourceOrderCode() : null,
                    fallbackSalesperson,
                    detailItems));
        }
        return result;
    }

    private ClosedCycle resolveClosedCycleForOrder(
            SalesOrder o,
            Map<String, ClosedCycle> ccByCycleId,
            Map<String, ClosedCycle> ccBySourceRef) {
        if (o.getMatchedCycleId() != null && !o.getMatchedCycleId().isBlank()) {
            String key = o.getMatchedCycleId().trim().toLowerCase(Locale.ROOT);
            ClosedCycle cc = ccByCycleId.get(key);
            if (cc != null) {
                return cc;
            }
            String alt = key.startsWith("cyc-") ? key.substring(4) : "cyc-" + key;
            cc = ccByCycleId.get(alt);
            if (cc != null) {
                return cc;
            }
        }
        if (o.getTransactionId() != null && !o.getTransactionId().isBlank()) {
            return ccBySourceRef.get(o.getTransactionId().trim().toLowerCase(Locale.ROOT));
        }
        return null;
    }

    private List<OrderDetailLineItem> buildDetailItems(
            AccessoryOrder ao,
            com.qkshop.tonkho.part.PartOrder po,
            RepairOrder ro) {
        List<OrderDetailLineItem> items = new ArrayList<>();
        if (ao != null && ao.getItems() != null) {
            for (AccessoryOrderItem item : ao.getItems()) {
                String sku = item.getSku() != null ? item.getSku().trim() : "";
                String sn = item.getSerialNumber() != null ? item.getSerialNumber().trim() : "";
                String skuOrSerial = (!sku.isEmpty() && !sn.isEmpty())
                        ? (sku + " | SN: " + sn)
                        : (!sn.isEmpty() ? sn : (sku.isEmpty() ? null : sku));
                items.add(new OrderDetailLineItem(
                        item.getAccessoryName(),
                        skuOrSerial,
                        item.getQuantity(),
                        item.getPrice(),
                        item.getWarrantyPeriod(),
                        item.getWarrantyExpiry(),
                        item.getNote()));
            }
        } else if (po != null && po.getItems() != null) {
            for (com.qkshop.tonkho.part.PartOrderItem item : po.getItems()) {
                String sku = item.getSku() != null ? item.getSku().trim() : "";
                String sn = item.getSerialNumber() != null ? item.getSerialNumber().trim() : "";
                String skuOrSerial = (!sku.isEmpty() && !sn.isEmpty())
                        ? (sku + " | SN: " + sn)
                        : (!sn.isEmpty() ? sn : (sku.isEmpty() ? null : sku));
                items.add(new OrderDetailLineItem(
                        item.getPartName(),
                        skuOrSerial,
                        item.getQuantity(),
                        item.getUnitPrice(),
                        item.getWarrantyPeriod(),
                        item.getWarrantyExpiry(),
                        item.getNote()));
            }
        } else if (ro != null && ro.getItems() != null) {
            for (RepairOrderItem item : ro.getItems()) {
                items.add(new OrderDetailLineItem(
                        item.getServiceName(),
                        item.getSku(),
                        item.getQuantity(),
                        item.getPrice(),
                        item.getWarrantyPeriod(),
                        item.getWarrantyExpiry(),
                        item.getNote()));
            }
        }
        return items;
    }

    @Transactional(readOnly = true)
    public CrmSummary getSummary() {
        CachedData<CrmSummary> cached = summaryCache;
        if (cached != null && cached.isValid()) {
            return cached.data();
        }

        LocalDate today = LocalDate.now();
        LocalDate expiringBefore = today.plusDays(30);
        LocalDateTime sixMonthsAgo = LocalDateTime.now().minusMonths(6);
        LocalDateTime twelveMonthsAgo = LocalDateTime.now().minusMonths(12);
        LocalDateTime sevenDaysAgo = LocalDateTime.now().minusDays(7);
        LocalDate sixMonthsAgoDate = today.minusMonths(6);
        LocalDate twelveMonthsAgoDate = today.minusMonths(12);
        LocalDate sevenDaysAgoDate = today.minusDays(7);

        long total = customerRepo.count();
        long unlinked = orderRepo.countByCrmCustomerIdIsNull();
        long expiring = customerRepo.countWarrantyExpiring(expiringBefore);
        long expired = customerRepo.countWarrantyExpired();
        long maintenanceDue = customerRepo.countMaintenanceDue(sixMonthsAgo, twelveMonthsAgo, sixMonthsAgoDate, twelveMonthsAgoDate);
        long careDue = customerRepo.countCareDue(sixMonthsAgo, twelveMonthsAgo, sevenDaysAgo, sixMonthsAgoDate, twelveMonthsAgoDate, sevenDaysAgoDate);
        long appointments = customerRepo.countAppointments();
        long completed = customerRepo.countCareCompleted(sixMonthsAgo, twelveMonthsAgo, sevenDaysAgo, sixMonthsAgoDate, twelveMonthsAgoDate, sevenDaysAgoDate);

        CrmSummary res = new CrmSummary(total, unlinked, expiring, expired, maintenanceDue, careDue, appointments, completed);
        summaryCache = new CachedData<>(res, System.currentTimeMillis() + 15_000);
        return res;
    }

    @Transactional(rollbackFor = Exception.class)
    public CustomerItem updateCustomer(Long id, UpdateCustomerRequest req) {
        CrmCustomer c = customerRepo.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy khách hàng với mã " + id));

        if (req.fullName() != null && !req.fullName().isBlank()) {
            c.setFullName(req.fullName().trim());
        }
        c.setAddress(req.address() != null ? req.address().trim() : null);
        c.setBirthDate(req.birthDate());
        c.setEmail(req.email() != null ? req.email().trim() : null);
        c.setPreferenceNote(req.preferenceNote() != null ? req.preferenceNote().trim() : null);

        customerRepo.save(c);
        orderDataSyncService.propagateCustomerToOrders(c);
        invalidateCache();
        return CustomerItem.from(c);
    }

    @Transactional(rollbackFor = Exception.class)
    public void assignOrder(AssignOrderRequest request) {
        String phone = PhoneNormalizer.normalize(request.phone());
        if (phone == null) {
            throw new IllegalArgumentException("Số điện thoại không hợp lệ. Vui lòng nhập số gồm 10 chữ số, bắt đầu bằng 0.");
        }
        SalesOrder order = orderRepo.findById(request.orderId())
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy đơn hàng với mã " + request.orderId()));

        order.setCustomerPhone(phone);
        String name = request.customerName() == null ? "" : request.customerName().trim();
        if (!name.isEmpty()) {
            order.setCustomerName(name);
        }
        orderRepo.save(order);

        // Đồng bộ SĐT chuẩn hóa & tên về các bảng đơn gốc (ClosedCycle, PK-KEM-, AccessoryOrder, RepairOrder)
        if (order.getMatchedCycleId() != null && !order.getMatchedCycleId().isBlank()) {
            closedCycleRepo.findByCycleId(order.getMatchedCycleId()).ifPresent(cc -> {
                cc.setCustomerPhone(phone);
                if (!name.isEmpty()) cc.setCustomerName(name);
                closedCycleRepo.save(cc);
            });
            for (String pkKemCode : com.qkshop.tonkho.salesreport.OrderDataSyncService.resolveBundledAccessoryCodes(order.getMatchedCycleId())) {
                accessoryOrderRepo.findByOrderCode(pkKemCode).ifPresent(ao -> {
                    ao.setCustomerPhone(phone);
                    if (!name.isEmpty()) ao.setCustomerName(name);
                    accessoryOrderRepo.save(ao);
                });
            }
        }
        if (order.getTransactionId() != null && !order.getTransactionId().isBlank()) {
            String txnId = order.getTransactionId().trim();
            closedCycleRepo.findBySourceReference(txnId).ifPresent(cc -> {
                cc.setCustomerPhone(phone);
                if (!name.isEmpty()) cc.setCustomerName(name);
                closedCycleRepo.save(cc);
            });
            accessoryOrderRepo.findByOrderCode(txnId).ifPresent(ao -> {
                ao.setCustomerPhone(phone);
                if (!name.isEmpty()) ao.setCustomerName(name);
                accessoryOrderRepo.save(ao);
            });
            if (partOrderRepo != null) {
                partOrderRepo.findByOrderCode(txnId).ifPresent(po -> {
                    po.setCustomerPhone(phone);
                    if (!name.isEmpty()) po.setCustomerName(name);
                    partOrderRepo.save(po);
                });
            }
            repairOrderRepo.findByOrderCode(txnId).ifPresent(ro -> {
                ro.setCustomerPhone(phone);
                if (!name.isEmpty()) ro.setCustomerName(name);
                repairOrderRepo.save(ro);
            });
        }

        orderDataSyncService.syncCustomerFromOrder(
                order,
                phone,
                name.isEmpty() ? order.getCustomerName() : name,
                order.getShippingAddress(),
                !name.isEmpty());

        invalidateCache();
    }

    @Transactional(readOnly = true)
    public List<CareNoteItem> getCareNotes(Long customerId) {
        return getCareNotes(customerId, null);
    }

    @Transactional(readOnly = true)
    public List<CareNoteItem> getCareNotes(Long customerId, Long orderId) {
        if (!customerRepo.existsById(customerId)) {
            throw new ResourceNotFoundException("Không tìm thấy khách hàng với mã " + customerId);
        }
        List<CrmCareNote> list;
        if (orderId != null && orderId > 0) {
            list = careNoteRepo.findByCustomer_IdAndOrderIdOrderByCreatedAtDesc(customerId, orderId);
        } else {
            list = careNoteRepo.findByCustomer_IdOrderByCreatedAtDesc(customerId);
        }
        return list.stream()
                .map(CareNoteItem::from)
                .toList();
    }

    @Transactional(rollbackFor = Exception.class)
    public CareNoteItem addCareNote(Long customerId, CreateCareNoteRequest req, String username) {
        CrmCustomer c = customerRepo.findById(customerId)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy khách hàng với mã " + customerId));

        if (req.orderId() == null || req.orderId() <= 0) {
            throw new IllegalArgumentException("Mục hóa đơn / thiết bị cần chăm sóc là bắt buộc.");
        }

        Long orderId = req.orderId();
        SalesOrder order = orderRepo.findById(orderId)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy hóa đơn với mã " + orderId));

        String txnId = req.orderTransactionId() != null && !req.orderTransactionId().isBlank()
                ? req.orderTransactionId().trim()
                : order.getTransactionId();
        String prodName = req.orderProductName() != null && !req.orderProductName().isBlank()
                ? req.orderProductName().trim()
                : order.getProductName();

        String outcome = req.careOutcome() != null && !req.careOutcome().isBlank()
                ? req.careOutcome().trim()
                : "GENERAL_NOTE";

        LocalDate nextCycle = req.nextCycleDate();

        order.setLastCareDate(LocalDate.now());
        order.setCareCount((order.getCareCount() == null ? 0 : order.getCareCount()) + 1);

        boolean isMachine = "MACHINE".equalsIgnoreCase(order.getOrderCategory()) || order.getOrderCategory() == null;

        if ("MACHINE_REPURCHASED".equalsIgnoreCase(outcome)) {
            order.setCareStatus("DA_BAN_LAI");
            order.setNextCareDate(null);
            nextCycle = null;
        } else if (isMachine) {
            if ("MAINTENANCE_COMPLETED".equalsIgnoreCase(outcome)) {
                order.setLastMaintenanceDate(LocalDate.now());
                LocalDate cycleDate = nextCycle != null ? nextCycle : LocalDate.now().plusMonths(6);
                order.setNextCareDate(cycleDate);
                order.setCareStatus("DA_VE_SINH");
                nextCycle = cycleDate;
            } else if ("APPOINTMENT_SET".equalsIgnoreCase(outcome) || req.followUpDate() != null) {
                order.setCareStatus("DANG_HEN");
                if (req.followUpDate() != null) {
                    order.setNextCareDate(req.followUpDate());
                }
            } else {
                if (order.getCareStatus() == null) {
                    order.setCareStatus("DANG_CHAM_SOC");
                }
            }
        } else {
            if ("ONE_TIME_COMPLETED".equalsIgnoreCase(outcome)) {
                order.setCareStatus("HOAN_TAT_1_LAN");
                order.setNextCareDate(null);
            } else if ("APPOINTMENT_SET".equalsIgnoreCase(outcome) || req.followUpDate() != null) {
                order.setCareStatus("DANG_HEN");
                if (req.followUpDate() != null) {
                    order.setNextCareDate(req.followUpDate());
                }
            } else {
                if (order.getCareStatus() == null) {
                    order.setCareStatus("DANG_CHAM_SOC");
                }
            }
        }

        orderRepo.save(order);

        CrmCareNote note = CrmCareNote.builder()
                .customer(c)
                .interactionType(req.interactionType().trim())
                .content(req.content().trim())
                .followUpDate(req.followUpDate())
                .createdBy(username != null && !username.isBlank() ? username : "Nhân viên")
                .orderId(orderId)
                .orderTransactionId(txnId)
                .orderProductName(prodName)
                .careOutcome(outcome)
                .nextCycleDate(nextCycle)
                .build();

        CrmCareNote saved = careNoteRepo.save(note);
        invalidateCache();
        return CareNoteItem.from(saved);
    }

    /** Xuất danh sách khách hàng theo bộ lọc (giữ tương thích chữ ký cũ). */
    @Transactional(readOnly = true)
    public org.springframework.core.io.ByteArrayResource generateCustomersExcel(String keyword, String filterType, String sortBy, String direction) {
        return generateCustomersExcel(keyword, filterType, sortBy, direction, null, null, "LAST", null);
    }

    /**
     * Xuất TOÀN BỘ khách hàng khớp bộ lọc ra Excel, cho phép chọn cột và lọc theo khoảng ngày.
     *
     * @param dateField LAST = theo đơn gần nhất (mặc định), FIRST = theo đơn đầu tiên
     */
    @Transactional(readOnly = true)
    public org.springframework.core.io.ByteArrayResource generateCustomersExcel(String keyword, String filterType, String sortBy, String direction,
                                                                              LocalDate from, LocalDate to, String dateField, String columns) {
        com.qkshop.tonkho.core.export.ExcelExportHelper.validateRange(from, to);
        int limit = com.qkshop.tonkho.core.export.ExcelExportHelper.MAX_ROWS;
        boolean byFirst = "FIRST".equalsIgnoreCase(dateField);
        List<CustomerItem> list = searchCustomersInternal(keyword, filterType, sortBy, direction, 0, limit, limit).items().stream()
                .filter(c -> com.qkshop.tonkho.core.export.ExcelExportHelper.inRange(byFirst ? c.firstOrderAt() : c.lastOrderAt(), from, to))
                .toList();
        return com.qkshop.tonkho.core.export.ExcelExportHelper.build("KhachHang_CRM", CUSTOMER_COLUMNS, columns, list);
    }

    private static final List<com.qkshop.tonkho.core.export.ExcelColumn<CustomerItem>> CUSTOMER_COLUMNS = List.of(
            com.qkshop.tonkho.core.export.ExcelColumn.text("phone", "Số điện thoại", 16, CustomerItem::phone),
            com.qkshop.tonkho.core.export.ExcelColumn.text("fullName", "Họ tên", 26, CustomerItem::fullName),
            com.qkshop.tonkho.core.export.ExcelColumn.text("customerType", "Phân loại", 18, CustomerItem::customerType),
            com.qkshop.tonkho.core.export.ExcelColumn.text("address", "Địa chỉ", 34, CustomerItem::address),
            com.qkshop.tonkho.core.export.ExcelColumn.text("email", "Email", 26, CustomerItem::email),
            com.qkshop.tonkho.core.export.ExcelColumn.date("birthDate", "Ngày sinh", CustomerItem::birthDate),
            com.qkshop.tonkho.core.export.ExcelColumn.number("totalOrders", "Tổng đơn", CustomerItem::totalOrders),
            com.qkshop.tonkho.core.export.ExcelColumn.money("totalSpent", "Tổng chi tiêu (VNĐ)", CustomerItem::totalSpent),
            com.qkshop.tonkho.core.export.ExcelColumn.dateTime("firstOrderAt", "Đơn đầu tiên", CustomerItem::firstOrderAt),
            com.qkshop.tonkho.core.export.ExcelColumn.dateTime("lastOrderAt", "Đơn gần nhất", CustomerItem::lastOrderAt),
            com.qkshop.tonkho.core.export.ExcelColumn.text("preferenceNote", "Ghi chú sở thích / nhu cầu", 40, CustomerItem::preferenceNote)
    );

    private record CachedData<T>(T data, long expiresAt) {
        boolean isValid() {
            return System.currentTimeMillis() < expiresAt;
        }
    }

    private volatile CachedData<CrmSummary> summaryCache;
    private volatile CachedData<ExpiredWarrantySummary> expiredSummaryCache;
    private volatile CachedData<List<String>> expiredBrandsCache;

    public void invalidateCache() {
        summaryCache = null;
        expiredSummaryCache = null;
        expiredBrandsCache = null;
    }

    public void clearCache() {
        invalidateCache();
    }

    @Transactional(readOnly = true)
    public ExpiredWarrantySummary getExpiredWarrantySummary() {
        CachedData<ExpiredWarrantySummary> c = expiredSummaryCache;
        if (c != null && c.isValid()) {
            return c.data();
        }

        LocalDate today = LocalDate.now();
        LocalDate thirtyDaysAgo = today.minusDays(30);
        LocalDate threeMonthsAgo = today.minusMonths(3);

        long total = orderRepo.countTotalExpiredWarranty();
        long within30Days = orderRepo.countExpiredWithin30Days(thirtyDaysAgo);
        long oneToThreeMonths = orderRepo.countExpired1To3Months(thirtyDaysAgo, threeMonthsAgo);
        long overThreeMonths = orderRepo.countExpiredOver3Months(threeMonthsAgo);
        long repairedCount = orderRepo.countRepairedExpiredWarranty();

        ExpiredWarrantySummary res = new ExpiredWarrantySummary(total, within30Days, oneToThreeMonths, overThreeMonths, repairedCount);
        expiredSummaryCache = new CachedData<>(res, System.currentTimeMillis() + 15_000);
        return res;
    }

    @Transactional(readOnly = true)
    public List<String> getExpiredWarrantyBrands() {
        CachedData<List<String>> c = expiredBrandsCache;
        if (c != null && c.isValid()) {
            return c.data();
        }

        List<String> res = orderRepo.findExpiredWarrantyBrands();
        expiredBrandsCache = new CachedData<>(res, System.currentTimeMillis() + 60_000);
        return res;
    }

    @Transactional(readOnly = true)
    public PageResult<ExpiredWarrantyOrderItem> searchExpiredWarrantyOrders(
            String keyword, String brand, String range, int page, int size) {
        return searchExpiredWarrantyOrders(keyword, brand, range, "", page, size);
    }

    @Transactional(readOnly = true)
    public PageResult<ExpiredWarrantyOrderItem> searchExpiredWarrantyOrders(
            String keyword, String brand, String range, String repairFilter, int page, int size) {
        String kw = normalizeKeyword(keyword);
        String b = brand == null ? "" : brand.trim();
        String r = range == null ? "" : range.trim().toUpperCase(Locale.ROOT);
        String rf = repairFilter == null ? "" : repairFilter.trim().toUpperCase(Locale.ROOT);

        LocalDate today = LocalDate.now();
        LocalDate thirtyDaysAgo = today.minusDays(30);
        LocalDate threeMonthsAgo = today.minusMonths(3);
        LocalDate sixMonthsAgo = today.minusMonths(6);

        PageRequest pageable = PageRequest.of(Math.max(page, 0), clampSize(size));
        Page<SalesOrder> result = orderRepo.findExpiredWarrantyOrders(kw, b, r, rf, thirtyDaysAgo, threeMonthsAgo, sixMonthsAgo, pageable);

        MachineRepurchaseBatchContext batchCtx = buildBatchContext(result.getContent());
        RepairHistoryBatchContext repairCtx = buildRepairHistoryBatchContext(result.getContent());
        List<ExpiredWarrantyOrderItem> items = result.getContent().stream()
                .map(s -> mapToExpiredWarrantyOrderItem(s, today, batchCtx, repairCtx))
                .toList();

        return new PageResult<>(items, result.getTotalElements(), result.getTotalPages(), result.getNumber(), result.getSize());
    }

    private record RepairHistoryStats(
            int repairCount,
            int inWarrantyRepairCount,
            int outOfWarrantyRepairCount,
            int serviceMachineRepairCount,
            LocalDateTime lastRepairDate,
            String lastRepairOrderCode,
            String lastRepairStatus,
            String lastIntakeWarrantyType,
            String lastClassificationNote
    ) {
        static RepairHistoryStats empty() {
            return new RepairHistoryStats(0, 0, 0, 0, null, null, null, null, null);
        }
    }

    private record RepairHistoryBatchContext(
            Map<String, List<RepairOrder>> byUpperSerial,
            Map<String, List<RepairOrder>> byUpperOrderCode
    ) {
        static RepairHistoryBatchContext empty() {
            return new RepairHistoryBatchContext(Collections.emptyMap(), Collections.emptyMap());
        }
    }

    private RepairHistoryBatchContext buildRepairHistoryBatchContext(Collection<SalesOrder> orders) {
        if (orders == null || orders.isEmpty() || repairOrderRepo == null) {
            return RepairHistoryBatchContext.empty();
        }
        Set<String> upperSerials = new LinkedHashSet<>();
        Set<String> upperOrderCodes = new LinkedHashSet<>();

        for (SalesOrder o : orders) {
            if (o.getSerialKeys() != null && !o.getSerialKeys().isBlank()) {
                for (String token : o.getSerialKeys().split("[,;|]")) {
                    String s = token.trim().toUpperCase(Locale.ROOT);
                    if (!s.isEmpty()) upperSerials.add(s);
                }
            }
            if (o.getTransactionId() != null && !o.getTransactionId().isBlank()) {
                upperOrderCodes.add(o.getTransactionId().trim().toUpperCase(Locale.ROOT));
            }
            if (o.getMatchedCycleId() != null && !o.getMatchedCycleId().isBlank()) {
                String c = o.getMatchedCycleId().trim().toUpperCase(Locale.ROOT);
                upperOrderCodes.add(c);
                if (c.startsWith("CYC-")) upperOrderCodes.add(c.substring(4));
                else upperOrderCodes.add("CYC-" + c);
            }
        }

        if (upperSerials.isEmpty() && upperOrderCodes.isEmpty()) {
            return RepairHistoryBatchContext.empty();
        }

        List<RepairOrder> repairs = repairOrderRepo.findRepairHistoryBatch(
                !upperSerials.isEmpty(),
                upperSerials.isEmpty() ? List.of("__NONE__") : upperSerials,
                !upperOrderCodes.isEmpty(),
                upperOrderCodes.isEmpty() ? List.of("__NONE__") : upperOrderCodes);

        Map<String, List<RepairOrder>> bySerial = new HashMap<>();
        Map<String, List<RepairOrder>> byCode = new HashMap<>();
        for (RepairOrder ro : repairs) {
            if (ro.getStatus() != null && "CANCELLED".equalsIgnoreCase(ro.getStatus())) {
                continue;
            }
            if (ro.getDeviceSerial() != null && !ro.getDeviceSerial().isBlank()) {
                bySerial.computeIfAbsent(ro.getDeviceSerial().trim().toUpperCase(Locale.ROOT), k -> new ArrayList<>()).add(ro);
            }
            if (ro.getSourceOrderCode() != null && !ro.getSourceOrderCode().isBlank()) {
                byCode.computeIfAbsent(ro.getSourceOrderCode().trim().toUpperCase(Locale.ROOT), k -> new ArrayList<>()).add(ro);
            }
        }
        return new RepairHistoryBatchContext(bySerial, byCode);
    }

    private RepairHistoryStats resolveRepairStatsForOrder(SalesOrder s, RepairHistoryBatchContext repairCtx) {
        if (s == null || repairCtx == null) return RepairHistoryStats.empty();
        Map<Long, RepairOrder> uniqueRepairs = new LinkedHashMap<>();

        if (s.getSerialKeys() != null && !s.getSerialKeys().isBlank()) {
            for (String token : s.getSerialKeys().split("[,;|]")) {
                String key = token.trim().toUpperCase(Locale.ROOT);
                if (!key.isEmpty()) {
                    for (RepairOrder ro : repairCtx.byUpperSerial().getOrDefault(key, Collections.emptyList())) {
                        uniqueRepairs.putIfAbsent(ro.getId(), ro);
                    }
                }
            }
        }
        if (s.getTransactionId() != null && !s.getTransactionId().isBlank()) {
            String txnKey = s.getTransactionId().trim().toUpperCase(Locale.ROOT);
            for (RepairOrder ro : repairCtx.byUpperOrderCode().getOrDefault(txnKey, Collections.emptyList())) {
                uniqueRepairs.putIfAbsent(ro.getId(), ro);
            }
        }
        if (s.getMatchedCycleId() != null && !s.getMatchedCycleId().isBlank()) {
            String cKey = s.getMatchedCycleId().trim().toUpperCase(Locale.ROOT);
            for (RepairOrder ro : repairCtx.byUpperOrderCode().getOrDefault(cKey, Collections.emptyList())) {
                uniqueRepairs.putIfAbsent(ro.getId(), ro);
            }
            String altKey = cKey.startsWith("CYC-") ? cKey.substring(4) : "CYC-" + cKey;
            for (RepairOrder ro : repairCtx.byUpperOrderCode().getOrDefault(altKey, Collections.emptyList())) {
                uniqueRepairs.putIfAbsent(ro.getId(), ro);
            }
        }

        if (uniqueRepairs.isEmpty()) {
            return RepairHistoryStats.empty();
        }

        List<RepairOrder> sorted = new ArrayList<>(uniqueRepairs.values());
        sorted.sort(Comparator.comparing(
                (RepairOrder r) -> r.getCreatedDate() != null ? r.getCreatedDate() : LocalDateTime.MIN,
                Comparator.reverseOrder()).thenComparing(
                r -> r.getId() != null ? r.getId() : 0L, Comparator.reverseOrder()));

        int inWarranty = 0;
        int outOfWarranty = 0;
        int serviceMachine = 0;
        for (RepairOrder ro : sorted) {
            String effType = com.qkshop.tonkho.repair.RepairOrderService.resolveEffectiveIntakeWarrantyType(ro);
            if (RepairOrder.WARRANTY_TYPE_IN_WARRANTY.equals(effType)) {
                inWarranty++;
            } else if (RepairOrder.WARRANTY_TYPE_SERVICE_MACHINE.equals(effType)) {
                serviceMachine++;
            } else {
                outOfWarranty++;
            }
        }
        RepairOrder latest = sorted.get(0);
        return new RepairHistoryStats(
                sorted.size(),
                inWarranty,
                outOfWarranty,
                serviceMachine,
                latest.getCreatedDate(),
                latest.getOrderCode(),
                latest.getStatus(),
                com.qkshop.tonkho.repair.RepairOrderService.resolveEffectiveIntakeWarrantyType(latest),
                latest.getWarrantyClassificationNote());
    }

    private ExpiredWarrantyOrderItem mapToExpiredWarrantyOrderItem(
            SalesOrder s,
            LocalDate today,
            MachineRepurchaseBatchContext ctx,
            RepairHistoryBatchContext repairCtx) {
        long days = s.getWarrantyExpiry() != null ? java.time.temporal.ChronoUnit.DAYS.between(s.getWarrantyExpiry(), today) : 0;
        boolean isVoided = isMachineRepurchased(s, ctx);
        RepairHistoryStats rStats = resolveRepairStatsForOrder(s, repairCtx);
        return new ExpiredWarrantyOrderItem(
                s.getId(),
                s.getTransactionId(),
                s.getSaleDate(),
                s.getCrmCustomerId(),
                s.getCustomerName(),
                s.getCustomerPhone(),
                s.getProductName(),
                s.getBrand(),
                s.getModelName(),
                s.getConfigSummary(),
                s.getSerialKeys(),
                s.getWarrantyPeriod(),
                s.getWarrantyExpiry(),
                Math.max(days, 0),
                s.getNetRevenue(),
                s.getSalesperson(),
                s.getOrderStatus(),
                s.getCareStatus(),
                s.getLastCareDate(),
                isVoided,
                rStats.repairCount(),
                rStats.inWarrantyRepairCount(),
                rStats.outOfWarrantyRepairCount(),
                rStats.serviceMachineRepairCount(),
                rStats.lastRepairDate(),
                rStats.lastRepairOrderCode(),
                rStats.lastRepairStatus(),
                rStats.lastIntakeWarrantyType(),
                rStats.lastClassificationNote()
        );
    }

    @Transactional(readOnly = true)
    public org.springframework.core.io.ByteArrayResource generateExpiredWarrantyExcel(
            String keyword, String brand, String range) {
        return generateExpiredWarrantyExcel(keyword, brand, range, "");
    }

    @Transactional(readOnly = true)
    public org.springframework.core.io.ByteArrayResource generateExpiredWarrantyExcel(
            String keyword, String brand, String range, String repairFilter) {
        return generateExpiredWarrantyExcel(keyword, brand, range, repairFilter, null, null, "SALE", null);
    }

    /** Dòng dữ liệu xuất Excel máy hết hạn bảo hành (đơn hàng + thống kê sửa chữa). */
    private record ExpiredWarrantyRow(SalesOrder order, RepairHistoryStats stats, long overdueDays) {
    }

    /**
     * Xuất TOÀN BỘ máy hết hạn bảo hành khớp bộ lọc ra Excel, cho phép chọn cột và lọc theo khoảng ngày.
     *
     * @param dateField SALE = theo ngày mua (mặc định), EXPIRY = theo ngày hết hạn BH
     */
    @Transactional(readOnly = true)
    public org.springframework.core.io.ByteArrayResource generateExpiredWarrantyExcel(
            String keyword, String brand, String range, String repairFilter,
            LocalDate from, LocalDate to, String dateField, String columns) {
        com.qkshop.tonkho.core.export.ExcelExportHelper.validateRange(from, to);
        String kw = normalizeKeyword(keyword);
        String b = brand == null ? "" : brand.trim();
        String r = range == null ? "" : range.trim().toUpperCase(Locale.ROOT);
        String rf = repairFilter == null ? "" : repairFilter.trim().toUpperCase(Locale.ROOT);

        LocalDate today = LocalDate.now();
        LocalDate thirtyDaysAgo = today.minusDays(30);
        LocalDate threeMonthsAgo = today.minusMonths(3);
        LocalDate sixMonthsAgo = today.minusMonths(6);
        boolean byExpiry = "EXPIRY".equalsIgnoreCase(dateField);

        List<SalesOrder> orders = orderRepo.findAllExpiredWarrantyOrders(kw, b, r, rf, thirtyDaysAgo, threeMonthsAgo, sixMonthsAgo).stream()
                .filter(s -> com.qkshop.tonkho.core.export.ExcelExportHelper.inRange(
                        byExpiry ? s.getWarrantyExpiry() : s.getSaleDate(), from, to))
                .toList();
        RepairHistoryBatchContext repairCtx = buildRepairHistoryBatchContext(orders);

        List<ExpiredWarrantyRow> rows = orders.stream()
                .map(s -> new ExpiredWarrantyRow(s, resolveRepairStatsForOrder(s, repairCtx),
                        s.getWarrantyExpiry() != null
                                ? Math.max(java.time.temporal.ChronoUnit.DAYS.between(s.getWarrantyExpiry(), today), 0)
                                : 0))
                .toList();
        return com.qkshop.tonkho.core.export.ExcelExportHelper.build("May_Het_Han_Bao_Hanh", EXPIRED_WARRANTY_COLUMNS, columns, rows);
    }

    private static String describeIntakeWarrantyType(String type) {
        if (type == null) return null;
        if (RepairOrder.WARRANTY_TYPE_IN_WARRANTY.equals(type)) return "Còn hạn bảo hành";
        if (RepairOrder.WARRANTY_TYPE_SERVICE_MACHINE.equals(type)) return "Máy làm dịch vụ";
        return "Hết hạn bảo hành";
    }

    private static final java.time.format.DateTimeFormatter VN_DATE = java.time.format.DateTimeFormatter.ofPattern("dd/MM/yyyy");

    private static final List<com.qkshop.tonkho.core.export.ExcelColumn<ExpiredWarrantyRow>> EXPIRED_WARRANTY_COLUMNS = List.of(
            com.qkshop.tonkho.core.export.ExcelColumn.text("transactionId", "Mã đơn hàng", 18, x -> x.order().getTransactionId()),
            com.qkshop.tonkho.core.export.ExcelColumn.dateTime("saleDate", "Ngày mua", x -> x.order().getSaleDate()),
            com.qkshop.tonkho.core.export.ExcelColumn.text("customerName", "Tên khách hàng", 24, x -> x.order().getCustomerName()),
            com.qkshop.tonkho.core.export.ExcelColumn.text("customerPhone", "Số điện thoại", 15, x -> x.order().getCustomerPhone()),
            com.qkshop.tonkho.core.export.ExcelColumn.text("productName", "Tên thiết bị / Laptop", 34, x -> x.order().getProductName()),
            com.qkshop.tonkho.core.export.ExcelColumn.text("brand", "Hãng", 12, x -> x.order().getBrand()),
            com.qkshop.tonkho.core.export.ExcelColumn.text("serialKeys", "Số Serial", 20, x -> x.order().getSerialKeys()),
            com.qkshop.tonkho.core.export.ExcelColumn.text("configSummary", "Cấu hình", 40, x -> x.order().getConfigSummary()),
            com.qkshop.tonkho.core.export.ExcelColumn.text("warrantyPeriod", "Hạn BH gốc", 14, x -> x.order().getWarrantyPeriod()),
            com.qkshop.tonkho.core.export.ExcelColumn.date("warrantyExpiry", "Ngày hết hạn BH", x -> x.order().getWarrantyExpiry()),
            com.qkshop.tonkho.core.export.ExcelColumn.number("overdueDays", "Số ngày quá hạn", ExpiredWarrantyRow::overdueDays),
            com.qkshop.tonkho.core.export.ExcelColumn.money("netRevenue", "Doanh thu (VNĐ)", x -> x.order().getNetRevenue()),
            com.qkshop.tonkho.core.export.ExcelColumn.text("salesperson", "Nhân viên bán", 18, x -> x.order().getSalesperson()),
            com.qkshop.tonkho.core.export.ExcelColumn.text("careStatus", "Trạng thái CSKH", 18,
                    x -> x.order().getCareStatus() != null ? x.order().getCareStatus() : "Chưa chăm sóc"),
            com.qkshop.tonkho.core.export.ExcelColumn.number("repairCount", "Số lần sửa chữa", x -> x.stats().repairCount()),
            com.qkshop.tonkho.core.export.ExcelColumn.text("lastRepair", "Lần sửa gần nhất", 26, x -> x.stats().lastRepairDate() != null
                    ? x.stats().lastRepairOrderCode() + " (" + x.stats().lastRepairDate().format(VN_DATE) + ")"
                    : null),
            com.qkshop.tonkho.core.export.ExcelColumn.text("lastIntakeWarrantyType", "Phân loại tiếp nhận gần nhất", 24,
                    x -> describeIntakeWarrantyType(x.stats().lastIntakeWarrantyType()))
    );

    private static String normalizeKeyword(String keyword) {
        if (keyword == null) return "";
        String kw = keyword.trim();
        String digits = kw.replaceAll("[\\s.\\-]", "");
        return digits.matches("\\d+") ? digits : kw;
    }

    private static int clampSize(int size) {
        return clampSize(size, MAX_PAGE_SIZE);
    }

    private static int clampSize(int size, int maxLimit) {
        if (size <= 0) return 20;
        return Math.min(size, maxLimit);
    }
}
