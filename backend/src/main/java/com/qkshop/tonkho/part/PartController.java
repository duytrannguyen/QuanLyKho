package com.qkshop.tonkho.part;

import com.qkshop.tonkho.core.dto.ApiResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.*;

@RestController
@RequestMapping("/api/part")
@RequiredArgsConstructor
public class PartController {

    private final PartService partService;

    @GetMapping("/all")
    public ResponseEntity<ApiResponse<List<Part>>> getAllParts(
            @RequestParam(required = false) String keyword,
            @RequestParam(required = false) String category,
            @RequestParam(required = false) String stockFilter) {
        List<Part> list = partService.getAllParts(keyword, category, stockFilter);
        return ResponseEntity.ok(ApiResponse.okWithMessage("Lấy danh sách linh kiện thành công", list));
    }

    @GetMapping("/available")
    public ResponseEntity<ApiResponse<List<Part>>> getAvailableParts(
            @RequestParam(required = false) String keyword,
            @RequestParam(required = false) String category) {
        List<Part> list = partService.getAvailableParts(keyword, category);
        return ResponseEntity.ok(ApiResponse.okWithMessage("Lấy danh sách linh kiện có sẵn thành công", list));
    }

    @GetMapping("/{id}")
    public ResponseEntity<ApiResponse<Part>> getPartById(@PathVariable Long id) {
        Part part = partService.getPartById(id);
        return ResponseEntity.ok(ApiResponse.okWithMessage("Chi tiết linh kiện", part));
    }

    @GetMapping("/next-sku")
    public ResponseEntity<ApiResponse<String>> getNextSku(@RequestParam(defaultValue = "KHAC") String category) {
        String sku = partService.generateNextSku(category);
        return ResponseEntity.ok(ApiResponse.okWithMessage("Mã SKU gợi ý", sku));
    }

    @GetMapping("/categories")
    public ResponseEntity<ApiResponse<List<Map<String, String>>>> getCategories() {
        List<Map<String, String>> categories = List.of(
                Map.of("code", "RAM", "label", "RAM (Bộ nhớ trong)"),
                Map.of("code", "SSD", "label", "SSD (Ổ cứng thể rắn)"),
                Map.of("code", "HDD", "label", "HDD (Ổ cứng cơ)"),
                Map.of("code", "PIN", "label", "Pin (Battery)"),
                Map.of("code", "MAN", "label", "Màn hình (Screen/LCD)"),
                Map.of("code", "PHIM", "label", "Bàn phím (Keyboard)"),
                Map.of("code", "SAC", "label", "Sạc / Nguồn (Adapter)"),
                Map.of("code", "MAIN", "label", "Bo mạch chủ (Mainboard)"),
                Map.of("code", "FAN", "label", "Quạt tản nhiệt / Heatsink"),
                Map.of("code", "BANLE", "label", "Bản lề (Hinge)"),
                Map.of("code", "LOA", "label", "Loa (Speaker)"),
                Map.of("code", "KHAC", "label", "Linh kiện khác")
        );
        return ResponseEntity.ok(ApiResponse.ok(categories));
    }

    @PostMapping("/import")
    @PreAuthorize("hasRole('ADMIN') or hasAuthority('IMPORT_PART')")
    public ResponseEntity<ApiResponse<Part>> importPart(
            @RequestBody Map<String, Object> payload,
            Authentication authentication) {
        String username = authentication != null ? authentication.getName() : "SYSTEM";
        Part saved = partService.importPart(payload, username);
        return ResponseEntity.ok(ApiResponse.okWithMessage("Nhập kho linh kiện thành công", saved));
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasRole('ADMIN') or hasAuthority('PART_MANAGE')")
    public ResponseEntity<ApiResponse<Part>> updatePart(
            @PathVariable Long id,
            @RequestBody Map<String, Object> payload,
            Authentication authentication) {
        String username = authentication != null ? authentication.getName() : "SYSTEM";
        Part updated = partService.updatePart(id, payload, username);
        return ResponseEntity.ok(ApiResponse.okWithMessage("Cập nhật thông tin linh kiện thành công", updated));
    }

    @DeleteMapping("/{id}")
    @PreAuthorize("hasRole('ADMIN') or hasAuthority('PART_MANAGE')")
    public ResponseEntity<ApiResponse<Void>> deletePart(
            @PathVariable Long id,
            Authentication authentication) {
        String username = authentication != null ? authentication.getName() : "SYSTEM";
        partService.deletePart(id, username);
        return ResponseEntity.ok(ApiResponse.okWithMessage("Đã xóa linh kiện thành công", null));
    }

    @GetMapping("/history")
    public ResponseEntity<ApiResponse<List<PartHistory>>> getHistories(
            @RequestParam(required = false) String sku) {
        List<PartHistory> list = partService.getHistories(sku);
        return ResponseEntity.ok(ApiResponse.okWithMessage("Lấy lịch sử biến động linh kiện thành công", list));
    }

    @PostMapping("/sell-standalone")
    @PreAuthorize("hasRole('ADMIN') or hasAuthority('SALE_PART')")
    public ResponseEntity<ApiResponse<PartOrder>> sellStandalone(
            @RequestBody Map<String, Object> payload,
            Authentication authentication) {
        String username = authentication != null ? authentication.getName() : "SYSTEM";
        PartOrder order = partService.createPartOrder(payload, username);
        return ResponseEntity.ok(ApiResponse.okWithMessage("Xuất bán linh kiện thành công", order));
    }

    @GetMapping("/orders")
    @PreAuthorize("hasRole('ADMIN') or hasAuthority('SALE_PART') or hasAuthority('PART_HISTORY') or hasAuthority('WARRANTY_CHECK')")
    public ResponseEntity<ApiResponse<List<PartOrder>>> getPartOrders(
            @RequestParam(required = false) String keyword,
            @RequestParam(required = false) String status) {
        List<PartOrder> orders = partService.getPartOrders(keyword, status);
        return ResponseEntity.ok(ApiResponse.okWithMessage("Lấy danh sách đơn bán linh kiện thành công", orders));
    }

    @GetMapping("/order/{id}")
    @PreAuthorize("hasRole('ADMIN') or hasAuthority('SALE_PART') or hasAuthority('PART_HISTORY') or hasAuthority('WARRANTY_CHECK')")
    public ResponseEntity<ApiResponse<PartOrder>> getPartOrderById(@PathVariable Long id) {
        PartOrder order = partService.getPartOrderById(id);
        return ResponseEntity.ok(ApiResponse.okWithMessage("Chi tiết đơn bán linh kiện", order));
    }

    @PutMapping("/order/{id}")
    @PreAuthorize("hasRole('ADMIN') or hasAuthority('ORDER_EDIT')")
    public ResponseEntity<ApiResponse<PartOrder>> updatePartOrder(
            @PathVariable Long id,
            @RequestBody Map<String, Object> payload,
            Authentication authentication) {
        String username = authentication != null ? authentication.getName() : "SYSTEM";
        PartOrder updated = partService.updatePartOrder(id, payload, username);
        return ResponseEntity.ok(ApiResponse.okWithMessage("Cập nhật đơn bán linh kiện thành công", updated));
    }

    @PostMapping("/order/{id}/return")
    @PreAuthorize("hasRole('ADMIN') or hasAuthority('ORDER_RETURN')")
    public ResponseEntity<ApiResponse<PartOrder>> returnPartOrder(
            @PathVariable Long id,
            @RequestBody(required = false) Map<String, Object> payload,
            Authentication authentication) {
        String username = authentication != null ? authentication.getName() : "SYSTEM";
        String reason = payload != null && payload.get("reason") != null ? payload.get("reason").toString() : null;
        PartOrder returned = partService.returnPartOrder(id, reason, username);
        return ResponseEntity.ok(ApiResponse.okWithMessage("Hoàn trả đơn linh kiện và cộng lại tồn kho thành công", returned));
    }

    @PostMapping("/order/{id}/confirm-delivery")
    @PreAuthorize("hasRole('ADMIN') or hasAuthority('SHIP_MANAGE') or hasAuthority('SALE_PART')")
    public ResponseEntity<ApiResponse<PartOrder>> confirmPartOrderDelivery(
            @PathVariable Long id,
            @RequestBody(required = false) Map<String, Object> payload,
            Authentication authentication) {
        String username = authentication != null ? authentication.getName() : "SYSTEM";
        java.time.LocalDate deliveryDate = null;
        if (payload != null && payload.get("deliveryDate") != null && !payload.get("deliveryDate").toString().isBlank()) {
            deliveryDate = java.time.LocalDate.parse(payload.get("deliveryDate").toString().trim().substring(0, 10));
        }
        PartOrder confirmed = partService.confirmPartOrderDelivery(id, deliveryDate, username);
        return ResponseEntity.ok(ApiResponse.okWithMessage("Đã xác nhận giao hàng và kích hoạt bảo hành linh kiện", confirmed));
    }
}
