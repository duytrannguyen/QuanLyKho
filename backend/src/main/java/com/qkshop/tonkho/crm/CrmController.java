package com.qkshop.tonkho.crm;

import com.qkshop.tonkho.core.dto.ApiResponse;
import com.qkshop.tonkho.crm.CrmDtos.*;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

/**
 * API tra cứu khách hàng (CRM): danh sách khách + tổng giao dịch, và toàn bộ hóa đơn của từng khách.
 */
@Slf4j
@RestController
@RequestMapping("/api/crm")
@RequiredArgsConstructor
public class CrmController {

    private final CrmQueryService queryService;
    private final CrmCustomerLinkService linkService;

    @GetMapping("/summary")
    @PreAuthorize("hasRole('ADMIN') or hasAnyAuthority('CRM_VIEW', 'CRM_CARE', 'CRM_MANAGE')")
    public ResponseEntity<ApiResponse<CrmSummary>> getSummary() {
        return ResponseEntity.ok(ApiResponse.ok(queryService.getSummary()));
    }

    @GetMapping("/customers")
    @PreAuthorize("hasRole('ADMIN') or hasAnyAuthority('CRM_VIEW', 'CRM_CARE', 'CRM_MANAGE')")
    public ResponseEntity<ApiResponse<PageResult<CustomerItem>>> searchCustomers(
            @RequestParam(defaultValue = "") String keyword,
            @RequestParam(defaultValue = "") String filterType,
            @RequestParam(defaultValue = "lastOrderAt") String sortBy,
            @RequestParam(defaultValue = "desc") String direction,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        return ResponseEntity.ok(ApiResponse.ok(
                queryService.searchCustomers(keyword, filterType, sortBy, direction, page, size)));
    }

    @GetMapping("/customers/{id}")
    @PreAuthorize("hasRole('ADMIN') or hasAnyAuthority('CRM_VIEW', 'CRM_CARE', 'CRM_MANAGE')")
    public ResponseEntity<ApiResponse<CustomerItem>> getCustomer(@PathVariable Long id) {
        return ResponseEntity.ok(ApiResponse.ok(queryService.getCustomer(id)));
    }

    @PutMapping("/customers/{id}")
    @PreAuthorize("hasRole('ADMIN') or hasAuthority('CRM_MANAGE')")
    public ResponseEntity<ApiResponse<CustomerItem>> updateCustomer(
            @PathVariable Long id,
            @Valid @RequestBody UpdateCustomerRequest request) {
        CustomerItem updated = queryService.updateCustomer(id, request);
        return ResponseEntity.ok(ApiResponse.okWithMessage("Cập nhật thông tin khách hàng thành công.", updated));
    }

    @GetMapping("/customers/{id}/orders")
    @PreAuthorize("hasRole('ADMIN') or hasAnyAuthority('CRM_VIEW', 'CRM_CARE', 'CRM_MANAGE')")
    public ResponseEntity<ApiResponse<PageResult<OrderItem>>> getCustomerOrders(
            @PathVariable Long id,
            @RequestParam(defaultValue = "") String category,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "50") int size) {
        return ResponseEntity.ok(ApiResponse.ok(queryService.getCustomerOrders(id, category, page, size)));
    }

    @GetMapping("/orders/{id}")
    @PreAuthorize("hasRole('ADMIN') or hasAnyAuthority('CRM_VIEW', 'CRM_CARE', 'CRM_MANAGE')")
    public ResponseEntity<ApiResponse<OrderItem>> getOrder(@PathVariable Long id) {
        return ResponseEntity.ok(ApiResponse.ok(queryService.getOrder(id)));
    }

    @GetMapping("/unlinked-orders")
    @PreAuthorize("hasRole('ADMIN') or hasAnyAuthority('CRM_VIEW', 'CRM_CARE', 'CRM_MANAGE')")
    public ResponseEntity<ApiResponse<PageResult<OrderItem>>> getUnlinkedOrders(
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        return ResponseEntity.ok(ApiResponse.ok(queryService.getUnlinkedOrders(page, size)));
    }

    @PostMapping("/orders/assign")
    @PreAuthorize("hasRole('ADMIN') or hasAuthority('CRM_MANAGE')")
    public ResponseEntity<ApiResponse<Void>> assignOrder(@Valid @RequestBody AssignOrderRequest request) {
        try {
            queryService.assignOrder(request);
            log.info("[CRM] Đã gán đơn {} cho khách có SĐT {}", request.orderId(), request.phone());
            return ResponseEntity.ok(ApiResponse.okWithMessage("Đã gán đơn hàng cho khách hàng thành công.", null));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(ApiResponse.error("INVALID_PHONE", e.getMessage()));
        }
    }

    @GetMapping("/customers/{id}/care-notes")
    @PreAuthorize("hasRole('ADMIN') or hasAnyAuthority('CRM_VIEW', 'CRM_CARE', 'CRM_MANAGE')")
    public ResponseEntity<ApiResponse<java.util.List<CareNoteItem>>> getCareNotes(
            @PathVariable Long id,
            @RequestParam(required = false) Long orderId) {
        return ResponseEntity.ok(ApiResponse.ok(queryService.getCareNotes(id, orderId)));
    }

    @PostMapping("/customers/{id}/care-notes")
    @PreAuthorize("hasRole('ADMIN') or hasAnyAuthority('CRM_CARE', 'CRM_MANAGE')")
    public ResponseEntity<ApiResponse<CareNoteItem>> addCareNote(
            @PathVariable Long id,
            @Valid @RequestBody CreateCareNoteRequest request,
            java.security.Principal principal) {
        String username = principal != null ? principal.getName() : "Nhân viên";
        CareNoteItem item = queryService.addCareNote(id, request, username);
        return ResponseEntity.ok(ApiResponse.okWithMessage("Thêm ghi chú chăm sóc khách hàng thành công.", item));
    }

    @GetMapping("/customers/export-excel")
    @PreAuthorize("hasRole('ADMIN') or hasAuthority('EXPORT_DATA')")
    public ResponseEntity<org.springframework.core.io.Resource> exportCustomersExcel(
            @RequestParam(defaultValue = "") String keyword,
            @RequestParam(defaultValue = "") String filterType,
            @RequestParam(defaultValue = "lastOrderAt") String sortBy,
            @RequestParam(defaultValue = "desc") String direction,
            @RequestParam(required = false) @org.springframework.format.annotation.DateTimeFormat(iso = org.springframework.format.annotation.DateTimeFormat.ISO.DATE) java.time.LocalDate from,
            @RequestParam(required = false) @org.springframework.format.annotation.DateTimeFormat(iso = org.springframework.format.annotation.DateTimeFormat.ISO.DATE) java.time.LocalDate to,
            @RequestParam(defaultValue = "LAST") String dateField,
            @RequestParam(required = false) String columns) {
        return com.qkshop.tonkho.core.export.ExcelExportHelper.toResponse(
                queryService.generateCustomersExcel(keyword, filterType, sortBy, direction, from, to, dateField, columns),
                "Danh_Sach_Khach_Hang_CRM");
    }

    @GetMapping("/expired-warranty/summary")
    @PreAuthorize("hasRole('ADMIN') or hasAnyAuthority('CRM_VIEW', 'CRM_CARE', 'CRM_MANAGE')")
    public ResponseEntity<ApiResponse<ExpiredWarrantySummary>> getExpiredWarrantySummary() {
        return ResponseEntity.ok(ApiResponse.ok(queryService.getExpiredWarrantySummary()));
    }

    @GetMapping("/expired-warranty/brands")
    @PreAuthorize("hasRole('ADMIN') or hasAnyAuthority('CRM_VIEW', 'CRM_CARE', 'CRM_MANAGE')")
    public ResponseEntity<ApiResponse<java.util.List<String>>> getExpiredWarrantyBrands() {
        return ResponseEntity.ok(ApiResponse.ok(queryService.getExpiredWarrantyBrands()));
    }

    @GetMapping("/expired-warranty/orders")
    @PreAuthorize("hasRole('ADMIN') or hasAnyAuthority('CRM_VIEW', 'CRM_CARE', 'CRM_MANAGE')")
    public ResponseEntity<ApiResponse<PageResult<ExpiredWarrantyOrderItem>>> getExpiredWarrantyOrders(
            @RequestParam(defaultValue = "") String keyword,
            @RequestParam(defaultValue = "") String brand,
            @RequestParam(defaultValue = "") String range,
            @RequestParam(defaultValue = "") String repairFilter,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        return ResponseEntity.ok(ApiResponse.ok(
                queryService.searchExpiredWarrantyOrders(keyword, brand, range, repairFilter, page, size)));
    }

    @GetMapping("/expired-warranty/export-excel")
    @PreAuthorize("hasRole('ADMIN') or hasAuthority('EXPORT_DATA')")
    public ResponseEntity<org.springframework.core.io.Resource> exportExpiredWarrantyExcel(
            @RequestParam(defaultValue = "") String keyword,
            @RequestParam(defaultValue = "") String brand,
            @RequestParam(defaultValue = "") String range,
            @RequestParam(defaultValue = "") String repairFilter,
            @RequestParam(required = false) @org.springframework.format.annotation.DateTimeFormat(iso = org.springframework.format.annotation.DateTimeFormat.ISO.DATE) java.time.LocalDate from,
            @RequestParam(required = false) @org.springframework.format.annotation.DateTimeFormat(iso = org.springframework.format.annotation.DateTimeFormat.ISO.DATE) java.time.LocalDate to,
            @RequestParam(defaultValue = "SALE") String dateField,
            @RequestParam(required = false) String columns) {
        return com.qkshop.tonkho.core.export.ExcelExportHelper.toResponse(
                queryService.generateExpiredWarrantyExcel(keyword, brand, range, repairFilter, from, to, dateField, columns),
                "May_Het_Han_Bao_Hanh");
    }

    @PostMapping("/rebuild")
    @PreAuthorize("hasRole('ADMIN') or hasAuthority('CRM_MANAGE')")
    public ResponseEntity<ApiResponse<Map<String, Object>>> rebuild() {
        log.info("[CRM] Yêu cầu dựng lại dữ liệu khách hàng từ đơn hàng.");
        try {
            Map<String, Object> result = linkService.rebuildAll();
            return ResponseEntity.ok(ApiResponse.okWithMessage(
                    "Đã dựng lại dữ liệu khách hàng: " + result.get("totalCustomers") + " khách, "
                            + result.get("unlinkedOrders") + " đơn chưa xác định khách.",
                    result));
        } catch (IllegalStateException e) {
            return ResponseEntity.status(409).body(ApiResponse.error("REBUILD_IN_PROGRESS", e.getMessage()));
        }
    }
}
