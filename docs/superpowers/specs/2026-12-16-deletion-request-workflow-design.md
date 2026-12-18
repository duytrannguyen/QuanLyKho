# Thiết Kế Kỹ Thuật: Quy Trình Gửi & Duyệt Yêu Cầu Xóa Hóa Đơn / Sản Phẩm Nhập Sai

**Ngày tạo:** 2026-12-16  
**Dự án:** Quản Lý Kho QKShop (Java 21 / Spring Boot 3.3.5 & React 19 / Vite 6)  
**Trạng thái:** Chờ phê duyệt thiết kế

---

## 1. Mục Đích & Bối Cảnh (Intent & Why)

Trong vận hành thực tế tại QKShop, nhân viên bán hàng, kỹ thuật viên hoặc quản lý kho đôi khi thao tác nhầm:
- Lập nhầm hóa đơn (bán nhầm Serial máy, bấm nhầm khách hàng/số lượng phụ kiện - linh kiện, tạo nhầm phiếu sửa chữa).
- Nhập kho nhầm sản phẩm (nhập sai Serial máy mới, tạo nhầm mã SKU phụ kiện/linh kiện, hoặc nhập nhầm số lượng thêm vào kho).

Hiện tại hệ thống mới chỉ có luồng **Hoàn hàng / Đổi trả** (dành cho khách mua thật rồi trả hàng — lưu vết chu kỳ `CUSTOMER_RETURN` / `RETURNED`) chứ chưa có luồng **Xóa hóa đơn lập sai** để khôi phục kho về nguyên trạng như chưa từng bán. Đồng thời, các quyền xóa sản phẩm (`MACHINE_DELETE`, `ACCESSORY_MANAGE`, `PART_MANAGE`) trước đây cho phép tài khoản `ADMIN` thường hoặc người có quyền bấm xóa trực tiếp mà không qua kiểm soát của chủ hệ thống.

Tính năng này thiết lập cơ chế kiểm soát tập trung:
1. **Chỉ duy nhất tài khoản gốc `SUPERADMIN`** (`username = "admin"` hoặc `role = SUPERADMIN`) có quyền thực thi xóa hóa đơn / sản phẩm nhập sai.
2. **Mọi tài khoản khác** (`ADMIN`, `MANAGER`, `STAFF`) khi phát hiện nhập/lập sai sẽ bấm **"Yêu cầu xóa"**, nhập lý do cụ thể và gửi lên `SUPERADMIN`.
3. **`SUPERADMIN` nhận thông báo thời gian thực (SSE + Chuông thông báo)** kèm đường dẫn trực tiếp đến phiếu yêu cầu để kiểm tra đối chiếu, bấm **Duyệt & Xóa** (hoặc **Từ chối**).
4. **Tài khoản gửi yêu cầu nhận lại thông báo thời gian thực** về kết quả xử lý (Đã xóa thành công hoặc Đã từ chối kèm lý do) và đường dẫn xem chi tiết phiếu yêu cầu.

---

## 2. Mục Tiêu, Phi Mục Tiêu & Điều Cần Tránh

### Mục tiêu (Goals)
- Kiểm soát 100% thao tác xóa dữ liệu nhạy cảm qua `SUPERADMIN`.
- Khi `SUPERADMIN` duyệt xóa (**Phương án 1** người dùng đã chốt):
  - Xóa hẳn bản ghi hóa đơn / sản phẩm / lượt nhập bị sai khỏi bảng nghiệp vụ.
  - Hoàn nguyên chính xác 100% tồn kho liên quan (máy quay về tồn kho `READY` như trước khi bán kèm giá gốc niêm yết & bảo hành hãng gốc nếu có; sạc kho, phụ kiện/quà tặng kèm `PK-KEM-`, linh kiện nâng cấp, phụ kiện lẻ, linh kiện lẻ, vật tư sửa chữa được cộng trả lại kho; lượt nhập thêm số lượng bị sai được trừ hoàn lại tồn kho).
  - Gỡ sạch bản ghi doanh thu tương ứng trong `sales_orders` và tính lại chỉ số khách hàng CRM (`CrmCustomerLinkService.recalculateCustomer`), xóa cache báo cáo/CRM.
  - Lưu trữ bất biến **Snapshot JSON** của đối tượng trước khi xóa ngay trong bảng `deletion_requests` và ghi `EventLog` (`EventType.CORRECTION`) để phục vụ kiểm toán về sau.
- Hệ thống thông báo (`AppNotification` + SSE) hỗ trợ gửi đích danh theo tài khoản (`recipientUsername`) hoặc vai trò (`targetRole = "SUPERADMIN"`), không lộ thông báo riêng tư sang tài khoản khác, đồng thời vẫn tương thích ngược hoàn toàn với các thông báo toàn cục hiện có.

### Phi mục tiêu (Non-Goals)
- Không thay thế nghiệp vụ **Hoàn hàng / Đổi trả của khách hàng thật** (`ORDER_RETURN`): khách mua thật rồi đổi ý trả hàng vẫn dùng chức năng Hoàn hàng hiện tại.
- Không cho phép xóa cứng một Serial máy đang ở trong kho nếu Serial đó **đã có lịch sử chu kỳ bán/trả hoàn tất trước đó** trong `closed_cycles` (để bảo toàn lịch sử bảo hành của các giao dịch cũ; nếu hóa đơn bán của máy đó là hóa đơn lập nhầm thì xóa hóa đơn nhầm đó trước để gỡ `ClosedCycle`, sau đó mới có thể xóa Serial máy).

### Điều cần tránh (Anti-Goals)
- **Tuyệt đối không để âm tồn kho** khi hủy một lượt nhập thêm phụ kiện/linh kiện (nếu số lượng tồn hiện tại nhỏ hơn số lượng của phiếu nhập sai do hàng đã xuất bán một phần, hệ thống phải chặn và báo rõ lý do).
- **Tuyệt đối không để trùng lặp yêu cầu xóa**: Một đối tượng đang có yêu cầu ở trạng thái `PENDING` thì không cho gửi thêm yêu cầu `PENDING` thứ hai.
- **Không dẫn người dùng tới đường dẫn chết (404 / trống dữ liệu)** sau khi bản ghi gốc đã bị xóa hẳn: Mọi thông báo yêu cầu và kết quả đều dẫn về `/yeu-cau-xoa?id={requestId}` nơi lưu đầy đủ snapshot đối tượng.

---

## 3. Ràng Buộc Kỹ Thuật (Constraints)

Tuân thủ nghiêm ngặt tiêu chuẩn dự án trong `GEMINI.md`:
- **Backend:** Java 21, Spring Boot 3.3.5, package `com.qkshop.tonkho.*`, DI qua `@RequiredArgsConstructor` (`private final`), phản hồi bọc trong `ApiResponse<T>`, mọi thao tác ghi/xóa kho dùng `@Transactional(rollbackFor = Exception.class)`, validation `@Valid` / `@NotBlank` / `@NotNull` và thông điệp tiếng Việt chuẩn.
- **Frontend:** React 19, Vite 6, Bootstrap 5.3 + `lucide-react`, mọi HTTP call đặt tập trung tại `frontend/src/api/index.js` qua `axiosClient`, quản lý state `loading`/`error` đầy đủ, dùng `formatCurrency` / `formatDate` từ `frontend/src/utils/dinh_dang.js`.
- **Database:** MySQL với Hibernate `ddl-auto: update`; các cột mới thêm vào bảng cũ (`app_notifications`) phải `nullable` để tương thích dữ liệu hiện có.

---

## 4. Các Phương Án Đã Cân Nhắc & Quyết Định (Approaches)

### 4.1. Xử lý dữ liệu khi Superadmin duyệt xóa
- **Phương án 1 (Đã chọn):** Xóa hẳn bản ghi nhập/lập sai + hoàn nguyên tồn kho về trạng thái trước giao dịch + gỡ khỏi `sales_orders`/CRM + lưu snapshot JSON vào `deletion_requests` và `EventLog`. *Lý do chọn:* Giữ sạch số liệu tồn kho, doanh thu và lịch sử chu kỳ máy như chưa từng có thao tác nhầm.
- **Phương án 2 (Loại):** Hủy mềm (`ĐÃ HỦY DO NHẬP SAI`) giữ lại dòng hóa đơn với doanh thu = 0. *Lý do loại:* Làm nhiễu danh sách đơn hàng và để lại chu kỳ đóng giả trong lịch sử Serial máy.

### 4.2. Kiến trúc màn hình duyệt & điều hướng thông báo
- **Cách 1 (Đã chọn):** Xây dựng trang tập trung `/yeu-cau-xoa` trên thanh menu (`Superadmin` xem & xử lý toàn bộ yêu cầu; tài khoản thường xem "Yêu cầu xóa của tôi" và có thể tự thu hồi khi còn `PENDING`), kết hợp gắn nút **"Yêu cầu xóa"** + huy hiệu **"Chờ duyệt xóa"** ngay trên các màn hình nghiệp vụ gốc. Link thông báo trỏ về `/yeu-cau-xoa?id={id}` (kèm nút mở nhanh sang trang gốc khi đối tượng chưa xóa). *Lý do chọn:* Quản lý tập trung, không trôi yêu cầu, và sau khi bản ghi gốc đã xóa hẳn thì người gửi bấm thông báo vẫn đọc được đầy đủ thông tin từ snapshot.
- **Cách 2 (Loại):** Duyệt phân tán trên 8 trang lẻ qua query URL, không có trang tập trung. *Lý do loại:* Phân mảnh logic, dễ sót yêu cầu và gãy link xem lại sau khi hóa đơn bị xóa cứng.

---

## 5. Thiết Kế Chi Tiết Backend

### 5.1. Chính sách phân quyền xóa (`SUPERADMIN` độc quyền thực thi xóa)
Helper kiểm tra Superadmin thống nhất ở Backend (đồng bộ với `CustomUserDetailsService` và `NguCanhXacThuc.jsx`):
- Người dùng hiện tại là Superadmin khi: `"admin".equalsIgnoreCase(username)` hoặc có authority `"ROLE_SUPERADMIN"` / `"SUPERADMIN"`.
- Các endpoint xóa trực tiếp hiện có (`DELETE /api/machines/{serial}`, `DELETE /api/accessory/{id}`, `DELETE /api/part/{id}`) được siết lại `@PreAuthorize("hasRole('SUPERADMIN') or hasAuthority('SUPERADMIN')")` để đảm bảo mọi tài khoản dưới `SUPERADMIN` đều bắt buộc đi qua luồng gửi yêu cầu xóa.
- **[Quyết định kỹ thuật đề xuất — Quyền gửi yêu cầu xóa]:** Bất kỳ tài khoản đã đăng nhập nào có quyền truy cập màn hình nghiệp vụ đều được phép bấm **"Yêu cầu xóa"** đối với bản ghi trên màn hình đó (vì hành động này không tự xóa dữ liệu mà chỉ lập phiếu trình `SUPERADMIN` kèm tên người gửi và lý do). Mã quyền `MACHINE_DELETE` cũ vẫn giữ trong enum `AppPermission` để tương thích CSDL cũ nhưng cập nhật mô tả rõ: chỉ `SUPERADMIN` mới thực thi xóa trực tiếp.
- Bổ sung endpoint xóa trực tiếp dành riêng cho `SUPERADMIN` đối với hóa đơn & lượt nhập kho (dùng chung cùng một hàm service thực thi xóa với luồng duyệt yêu cầu, giúp `SUPERADMIN` có thể bấm "Xóa ngay" trực tiếp trên màn hình gốc mà không cần tự gửi yêu cầu cho chính mình).

### 5.2. Định tuyến thông báo riêng tư (`com.qkshop.tonkho.notification`)
Mở rộng `AppNotification` (bảng `app_notifications`):
- `recipientUsername` (`VARCHAR(50)`, nullable, có index `idx_noti_recipient`): Nếu có giá trị, chỉ tài khoản có `username` khớp (không phân biệt hoa thường) mới nhìn thấy và thao tác đọc/xóa thông báo này.
- `targetRole` (`VARCHAR(30)`, nullable, có index `idx_noti_target_role`): Nếu bằng `"SUPERADMIN"`, mọi phiên đăng nhập của tài khoản Superadmin đều nhìn thấy.
- Nếu cả `recipientUsername == null` và `targetRole == null`: Thông báo toàn cục (giữ nguyên hành vi cũ cho thông báo đồng bộ/hệ thống).
- Các loại `type` mới để hiển thị icon trực quan trên `PhanDau.jsx`:
  - `DELETION_REQUEST`: Yêu cầu xóa mới gửi tới Superadmin.
  - `DELETION_APPROVED`: Thông báo yêu cầu xóa đã được Superadmin thực hiện thành công.
  - `DELETION_REJECTED`: Thông báo yêu cầu xóa bị Superadmin từ chối.

Nâng cấp `NotificationService` & `NotificationController`:
- Thay `List<SseEmitter>` bằng danh sách `SseClient(SseEmitter emitter, String username, boolean isSuperAdmin)`.
- Khi client kết nối `GET /api/notifications/stream`, lấy `Authentication` từ `SecurityContextHolder` (đã được `JwtAuthenticationFilter` xác thực qua `?token=`) để gắn `username` và `isSuperAdmin`.
- Khi phát thông báo qua SSE:
  - Nếu có `recipientUsername`: chỉ gửi tới các `SseClient` có `username` trùng khớp.
  - Nếu có `targetRole = "SUPERADMIN"`: chỉ gửi tới các `SseClient` có `isSuperAdmin == true`.
  - Nếu cả hai đều `null`: broadcast toàn bộ như cũ.
- Các truy vấn `getNotifications`, `getUnreadCount`, `markAsRead`, `markAllAsRead`, `deleteNotification`, `deleteAllRead` đều lọc theo điều kiện hiển thị của user hiện tại:
  `(n.recipientUsername IS NULL AND n.targetRole IS NULL) OR LOWER(n.recipientUsername) = LOWER(:username) OR (:isSuperAdmin = true AND n.targetRole = 'SUPERADMIN')`.

### 5.3. Mô hình dữ liệu Yêu cầu xóa (`com.qkshop.tonkho.deletion`)

#### Enum `DeletionTargetType`
1. `ORDER_MACHINE` — Hóa đơn bán máy (`targetKey` = `cycleId` của `ClosedCycle`, hiển thị mã đơn `transactionId` / `sourceReference` hoặc `cycleId`).
2. `ORDER_ACCESSORY` — Hóa đơn bán phụ kiện lẻ (`targetKey` = `String.valueOf(accessoryOrder.id)`, mã hiển thị `orderCode`). *Lưu ý: Không cho gửi yêu cầu xóa riêng lẻ cho đơn `PK-KEM-*` vì đơn phụ kiện kèm máy đi theo hóa đơn máy `ORDER_MACHINE`.*
3. `ORDER_PART` — Hóa đơn bán linh kiện lẻ (`targetKey` = `String.valueOf(partOrder.id)`, mã hiển thị `orderCode`).
4. `ORDER_REPAIR` — Phiếu dịch vụ sửa chữa (`targetKey` = `String.valueOf(repairOrder.id)`, mã hiển thị `orderCode`).
5. `PRODUCT_MACHINE` — Máy tồn kho nhập sai (`targetKey` = `serialKey` chuẩn hóa, mã hiển thị `serialKey`).
6. `PRODUCT_ACCESSORY` — Mã phụ kiện trong kho tạo nhầm (`targetKey` = `String.valueOf(accessory.id)`, mã hiển thị `sku`).
7. `PRODUCT_PART` — Mã linh kiện trong kho tạo nhầm (`targetKey` = `String.valueOf(part.id)`, mã hiển thị `sku`).
8. `IMPORT_ACCESSORY_ENTRY` — Lượt nhập thêm số lượng phụ kiện bị sai (`targetKey` = `String.valueOf(accessoryHistory.id)` với `action = "IMPORT"`, mã hiển thị `sku + " (+" + quantity + ")"`).
9. `IMPORT_PART_ENTRY` — Lượt nhập thêm số lượng linh kiện bị sai (`targetKey` = `String.valueOf(partHistory.id)` với `action = "IMPORT"`, mã hiển thị `sku + " (+" + quantity + ")"`).

#### Enum `DeletionRequestStatus`
- `PENDING` — Đang chờ Superadmin xử lý.
- `APPROVED` — Superadmin đã duyệt và thực hiện xóa thành công.
- `REJECTED` — Superadmin đã từ chối yêu cầu.
- `CANCELLED` — Người gửi tự thu hồi yêu cầu trước khi Superadmin xử lý.

#### Entity `DeletionRequest` (bảng `deletion_requests`)
| Trường | Kiểu | Mô tả |
|---|---|---|
| `id` | `Long` (PK, Auto Increment) | Mã định danh phiếu yêu cầu |
| `requestCode` | `String(40)` (Unique, Not Null) | Mã phiếu hiển thị, VD: `YCX-20261216-0001` |
| `targetType` | `DeletionTargetType` (`VARCHAR(40)`, Not Null) | Loại đối tượng cần xóa |
| `targetKey` | `String(100)` (Not Null) | Khóa định danh kỹ thuật (`cycleId`, `serialKey`, hoặc `id`) |
| `targetCode` | `String(100)` (Not Null) | Mã nghiệp vụ hiển thị (`BM...`, `PK-...`, `LK-...`, `SC-...`, `Serial`, `SKU`) |
| `targetSummary` | `String(500)` (Not Null) | Tóm tắt dễ đọc (VD: `Đơn máy Dell Latitude 7420 • Serial ABC123 • Khách: Nguyễn Văn A • 12.500.000đ`) |
| `originLink` | `String(255)` | Đường dẫn tới màn hình gốc để Superadmin mở đối chiếu khi chưa xóa (VD: `/bao-hanh?q=BM...`, `/tra-cuu?q=ABC123`, `/ton-kho-phu-kien?q=PK001`) |
| `targetSnapshot` | `TEXT` / `JSON` | Snapshot JSON đầy đủ thông tin đối tượng + danh sách chi tiết tồn kho dự kiến hoàn trả |
| `reason` | `TEXT` (Not Null) | Lý do yêu cầu xóa do người gửi nhập |
| `status` | `DeletionRequestStatus` (`VARCHAR(20)`, Not Null) | `PENDING` / `APPROVED` / `REJECTED` / `CANCELLED` |
| `requestedBy` | `String(50)` (Not Null) | `username` tài khoản gửi yêu cầu |
| `requestedByName` | `String(100)` | Họ tên hiển thị người gửi yêu cầu |
| `reviewedBy` | `String(50)` | `username` Superadmin xử lý |
| `reviewedByName` | `String(100)` | Họ tên Superadmin xử lý |
| `reviewNote` | `TEXT` | Ghi chú phê duyệt hoặc lý do từ chối của Superadmin |
| `executionSummary` | `TEXT` | Kết quả hoàn kho thực tế sau khi xóa (VD: `Đã xóa đơn BM202612-001, đưa máy Serial ABC123 về kho Sẵn sàng (12.500.000đ), hoàn +1 Sạc Dell 65W, +1 Chuột không dây`) |
| `createdAt` | `LocalDateTime` (Not Null) | Thời điểm gửi yêu cầu |
| `reviewedAt` | `LocalDateTime` | Thời điểm Superadmin xử lý / người gửi thu hồi |

Indexes: `(status, created_at)`, `(requested_by, created_at)`, `(target_type, target_key, status)`.

### 5.4. Thuật toán Thực thi Xóa & Hoàn nguyên Tồn kho (`DeletionExecutionService`)

Tất cả chạy trong `@Transactional(rollbackFor = Exception.class)` (dùng chung cho cả 2 trường hợp: `SUPERADMIN` duyệt yêu cầu `approveRequest(id)` và `SUPERADMIN` bấm xóa trực tiếp `directDelete(...)`):

1. **`ORDER_MACHINE` (`cycleId` hoặc `TXN:{transactionId}` với đơn lịch sử):**
   - **[Quyết định kỹ thuật đề xuất — Hỗ trợ cả đơn lịch sử `fromSalesOrderOnly`]:** Nếu đơn máy trên `/bao-hanh` là dữ liệu nạp lịch sử chỉ nằm trong `sales_orders` (không có `ClosedCycle`, `targetKey = "TXN:" + transactionId`), hệ thống chỉ xóa `crm_care_notes` liên kết, xóa dòng `SalesOrder` đó và tính lại chỉ số `CrmCustomer` mà không tác động `ActiveInventory`.
   - Với đơn máy chuẩn có `ClosedCycle` (tìm theo `cycleId`):
     - **[Quyết định kỹ thuật đề xuất — Đảo ngược linh kiện tháo máy `SWAP_IN`]:** Kiểm tra `part_histories` theo `orderCode = cycleId` có dòng `action == "SWAP_IN"` hay không. Nếu đơn chưa hoàn trả mà có linh kiện tháo từ máy khách đã cộng vào kho (`SWAP_IN`), hệ thống khóa dòng `partRepository.findBySkuForUpdate(sku)` và kiểm tra tồn kho hiện tại `part.getQuantity() >= swapInQty` (nếu nhỏ hơn do linh kiện tháo máy đó đã xuất cho đơn khác thì chặn xóa và báo rõ mã SKU bị thiếu để không âm kho), sau đó trừ ngược lại số lượng `SWAP_IN` khỏi `Part.quantity`.
     - Nếu `ClosedCycle.closeType` là `SALE` hoặc `GIFT` (đơn chưa hoàn trả): bắt buộc `!activeInventoryRepository.existsBySerialKey(serialKey)` rồi tái tạo `ActiveInventory` về trạng thái `CycleState.READY`, khôi phục `intakeType = cc.getIntakeType() != null ? cc.getIntakeType() : IntakeType.NEW_PURCHASE`, `intakeAt = cc.getIntakeAt() != null ? cc.getIntakeAt() : now`, `readyAt = cc.getReadyAt() != null ? cc.getReadyAt() : now`, `salePrice = resolveOriginalMachinePrice(cc)`, khôi phục bảo hành hãng/ngoài nếu có (`SourceNormalizer.isExternalWarranty`), cập nhật lại `SerialRegistry` (`currentCycleId`, `currentState = READY`). Đồng thời cộng trả lại kho toàn bộ sạc kho & phụ kiện/quà tặng của đơn kèm `PK-KEM-{cycleId}` (nếu đơn `PK-KEM-` chưa ở trạng thái `RETURNED`/`CANCELLED`), xóa luôn bản ghi `AccessoryOrder` `PK-KEM-` kèm theo và bản ghi `SalesOrder` của `PK-KEM-`, cộng trả lại các linh kiện `UPGRADE_USE` trong `part_histories` (nếu chưa hoàn).
     - Nếu `ClosedCycle.closeType == CUSTOMER_RETURN` (đơn đã hoàn trả máy về kho trước đó, kho đã được cộng lại rồi): **không** cộng kho lần 2, chỉ xóa bản ghi `ClosedCycle`, đơn `PK-KEM-` liên kết và các dòng `SalesOrder` tương ứng để làm sạch lịch sử đơn lập sai.
   - **[Quyết định kỹ thuật đề xuất — Dọn sạch dòng biến động xuất kho của đơn nhầm]:** Xóa các dòng biến động xuất kho nhầm tương ứng của đơn đó trong `part_histories` (`orderCode == cycleId`) và `accessory_history` (ghi chú chứa mã đơn / `PK-KEM-`), vì toàn bộ vết kiểm toán đã được lưu bất biến trong `deletion_requests` và `event_log`.
   - Tìm mọi dòng `SalesOrder` liên kết (`matchedCycleId == cycleId` hoặc `transactionId` khớp đơn máy và `PK-KEM-`): lưu lại `crmCustomerId`, xóa `crm_care_notes` gắn `orderId` (thêm `deleteByOrderId` trong `CrmCareNoteRepository`), xóa `SalesOrder`, xóa `ClosedCycle`.
   - Nếu có `crmCustomerId`: gọi `crmCustomerLinkService.recalculateCustomer(crmCustomerId)` và `crmQueryService.clearCache()`.

2. **`ORDER_ACCESSORY` (`orderId`):**
   - Tìm `AccessoryOrder`. Chặn nếu `orderCode` bắt đầu bằng `PK-KEM-` (hướng dẫn xóa từ đơn máy gốc).
   - Nếu trạng thái đơn **chưa** phải `RETURNED` / `CANCELLED`: với từng `AccessoryOrderItem` không phải hàng ngoài kho (`EXT-OUTSIDE`), cộng trả lại `item.getQuantity()` vào `Accessory.quantity`. Dọn các dòng `AccessoryHistory` gắn với `orderCode` của đơn nhầm này.
   - Tìm `SalesOrder` có `transactionId == order.getOrderCode()`: xóa `crm_care_notes` theo `orderId`, xóa `SalesOrder`, tính lại `CrmCustomer` và xóa cache CRM.
   - Xóa `AccessoryOrder` (cascade xóa `AccessoryOrderItem`).

3. **`ORDER_PART` (`orderId`):**
   - Tìm `PartOrder`.
   - Nếu trạng thái đơn **chưa** phải `RETURNED` / `CANCELLED`: với từng `PartOrderItem` không phải hàng ngoài kho (`LK-NGOAI`), dùng `partRepository.findBySkuForUpdate(sku)` cộng trả lại `item.getQuantity()` vào `Part.quantity`. Dọn các dòng `PartHistory` có `orderCode == order.getOrderCode()`.
   - Tìm `SalesOrder` có `transactionId == order.getOrderCode()` (hoặc `"LK-" + orderCode` theo quy ước đồng bộ trong `OrderDataSyncService`): xóa `crm_care_notes` theo `orderId`, xóa `SalesOrder`, tính lại `CrmCustomer` và xóa cache CRM.
   - Xóa `PartOrder` (cascade xóa `PartOrderItem`).

4. **`ORDER_REPAIR` (`orderId`):**
   - Tìm `RepairOrder`.
   - Nếu trạng thái phiếu **chưa** phải `CANCELLED`: với từng `RepairOrderItem` có `sku` trong kho (linh kiện hoặc phụ kiện — khớp đúng thứ tự tra cứu `PartRepository` / `AccessoryRepository` của `RepairOrderService.restoreItemStock`), cộng trả lại số lượng vào kho. Dọn các dòng `PartHistory` / `AccessoryHistory` gắn với `order.getOrderCode()`.
   - Tìm `SalesOrder` có `transactionId == order.getOrderCode()`: xóa `crm_care_notes` theo `orderId`, xóa `SalesOrder`, tính lại `CrmCustomer` và xóa cache CRM.
   - Xóa `RepairOrder` (cascade xóa `RepairOrderItem`).

5. **`PRODUCT_MACHINE` (`serialKey`):**
   - Gọi logic tương đương `MachineService.deleteMachine(serialKey, reviewerUsername)`: chặn nếu `closed_cycles` đã có lịch sử của `serialKey`; xóa `InspectionRequest` của `cycleId`, xóa `ActiveInventory`, xóa `SerialRegistry`.

6. **`PRODUCT_ACCESSORY` (`accessoryId`):**
   - Kiểm tra `Accessory` tồn tại.
   - **[Quyết định kỹ thuật đề xuất — Bảo vệ toàn vẹn danh mục SKU]:** Chặn xóa danh mục mã `Accessory` nếu mã `sku` đó đang được tham chiếu trong hóa đơn phụ kiện (`accessory_order_items`), phiếu sửa chữa (`repair_order_items`) hoặc sạc kèm đơn máy (`closed_cycles.charger_sku`), kèm thông báo rõ: nếu chỉ nhập sai số lượng thêm thì xóa lượt nhập kho; nếu lập nhầm đơn thì xóa đơn trước.
   - Nếu chưa phát sinh đơn nào: xóa lịch sử `IMPORT` của mã tạo nhầm và xóa `Accessory` (vết kiểm toán lưu trong `deletion_requests` + `event_log`).

7. **`PRODUCT_PART` (`partId`):**
   - Kiểm tra `Part` tồn tại.
   - **[Quyết định kỹ thuật đề xuất — Bảo vệ toàn vẹn danh mục SKU]:** Chặn xóa danh mục mã `Part` nếu mã `sku` đó đang nằm trong `part_order_items`, `repair_order_items` hoặc lịch sử nâng cấp máy `UPGRADE_USE`/`SWAP_IN` của đơn máy đang tồn tại.
   - Nếu chưa phát sinh đơn nào: xóa lịch sử `IMPORT` của mã tạo nhầm và xóa `Part` (vết kiểm toán lưu trong `deletion_requests` + `event_log`).

8. **`IMPORT_ACCESSORY_ENTRY` (`historyId`):**
   - Tìm `AccessoryHistory` theo `id`, xác nhận `action == "IMPORT"` và `quantity > 0`.
   - Tìm `Accessory` theo `sku`: kiểm tra tồn kho hiện tại `accessory.getQuantity() >= history.getQuantity()` (nếu nhỏ hơn thì báo lỗi tiếng Việt rõ ràng vì một phần hàng nhập đã được xuất bán).
   - Trừ `accessory.setQuantity(accessory.getQuantity() - history.getQuantity())`, lưu `Accessory`, xóa bản ghi `AccessoryHistory` nhập sai và ghi nhận vào `EventLog`.

9. **`IMPORT_PART_ENTRY` (`historyId`):**
   - Tìm `PartHistory` theo `id`, xác nhận `action == "IMPORT"` và `quantity > 0`.
   - Tìm `Part` theo `sku` (`findBySkuForUpdate`): kiểm tra `part.getQuantity() >= history.getQuantity()`.
   - Trừ `part.setQuantity(part.getQuantity() - history.getQuantity())`, lưu `Part`, xóa bản ghi `PartHistory` nhập sai và ghi nhận vào `EventLog`.

Mọi thao tác thực thi xóa thành công đều ghi 1 dòng bất biến vào `EventLog` (`EventType.CORRECTION`, `beforeSnapshot` = JSON snapshot của đối tượng trước khi xóa, `notes` = người yêu cầu + lý do + người duyệt + tóm tắt hoàn kho) để xuất hiện đầy đủ trên trang **Nhật ký hoạt động** (`/nhat-ky`).

### 5.5. Luồng Thông báo Hai chiều
- **Khi tài khoản thường tạo `DeletionRequest`:**
  - Lưu `DeletionRequest` (`status = PENDING`).
  - Gọi `notificationService.sendToRole("SUPERADMIN", "Yêu cầu xóa dữ liệu mới (" + req.getRequestCode() + ")", requestedByName + " yêu cầu xóa " + req.getTargetSummary() + " • Lý do: " + req.getReason(), "DELETION_REQUEST", "/yeu-cau-xoa?id=" + req.getId())`.
- **Khi `SUPERADMIN` bấm Duyệt & Xóa (`approve`):**
  - Thực thi xóa & hoàn kho trong cùng transaction, cập nhật `status = APPROVED`, `executionSummary`, `reviewedBy`, `reviewedAt`.
  - Gọi `notificationService.sendToUser(req.getRequestedBy(), "Đã duyệt xóa " + req.getTargetCode(), "Superadmin đã thực hiện xóa " + req.getTargetSummary() + ". " + executionSummary, "DELETION_APPROVED", "/yeu-cau-xoa?id=" + req.getId())`.
- **Khi `SUPERADMIN` bấm Từ chối (`reject`):**
  - Cập nhật `status = REJECTED`, `reviewNote`, `reviewedBy`, `reviewedAt`.
  - Gọi `notificationService.sendToUser(req.getRequestedBy(), "Từ chối yêu cầu xóa " + req.getTargetCode(), "Yêu cầu xóa " + req.getTargetSummary() + " đã bị từ chối. Phản hồi: " + reviewNote, "DELETION_REJECTED", "/yeu-cau-xoa?id=" + req.getId())`.

### 5.6. Danh sách REST Endpoints (`/api/deletion-requests`)
Tất cả trả về `ResponseEntity<ApiResponse<T>>`:
- `POST /api/deletion-requests` — Gửi yêu cầu xóa mới (`{ targetType, targetKey, reason }`). Hệ thống tự truy vấn DB để dựng `targetCode`, `targetSummary`, `originLink`, `targetSnapshot` chính xác (không tin dữ liệu tóm tắt từ client) và chặn trùng nếu đã có yêu cầu `PENDING` cho cùng `(targetType, targetKey)`.
- `GET /api/deletion-requests` — Lấy danh sách yêu cầu xóa (có lọc `status`, `targetType`, `keyword`, phân trang `page`, `size`). Nếu là `SUPERADMIN` thì trả toàn bộ hệ thống; nếu là tài khoản khác thì chỉ trả các yêu cầu có `requestedBy == currentUsername`.
- `GET /api/deletion-requests/pending-count` — Trả số lượng yêu cầu đang `PENDING` (của toàn hệ thống cho `SUPERADMIN`, hoặc của bản thân cho user thường) để hiển thị badge trên menu.
- `GET /api/deletion-requests/pending-keys?targetTypes=...` — Trả danh sách cặp `targetType:targetKey` đang `PENDING` để các màn hình gốc hiển thị nhãn *"Chờ duyệt xóa"* và khóa nút gửi trùng.
- `GET /api/deletion-requests/{id}` — Xem chi tiết 1 phiếu yêu cầu (kèm `targetSnapshot`). Chỉ `SUPERADMIN` hoặc chính `requestedBy` mới được xem.
- `POST /api/deletion-requests/{id}/approve` — Chỉ `SUPERADMIN`: Duyệt và thực thi xóa ngay (`{ reviewNote }`).
- `POST /api/deletion-requests/{id}/reject` — Chỉ `SUPERADMIN`: Từ chối yêu cầu (`{ reviewNote }` bắt buộc nhập lý do từ chối).
- `POST /api/deletion-requests/{id}/cancel` — Người gửi (`requestedBy`) tự thu hồi yêu cầu khi còn ở trạng thái `PENDING`.
- `POST /api/deletion-requests/direct-delete` — Chỉ `SUPERADMIN`: Xóa trực tiếp ngay tại màn hình gốc (`{ targetType, targetKey, reason }`) mà không cần tạo phiếu chờ, vẫn tự lưu bản ghi `DeletionRequest` ở trạng thái `APPROVED` (`requestedBy = reviewedBy = superadmin`) + `EventLog` để đồng nhất 100% lịch sử kiểm toán.

---

## 6. Thiết Kế Chi Tiết Frontend

### 6.1. Tập trung API (`frontend/src/api/index.js`)
Thêm `apiYeuCauXoa` sử dụng `axiosClient` cho toàn bộ 9 endpoints trên.

### 6.2. Component dùng chung để Gửi yêu cầu / Xóa trực tiếp
1. `ModalYeuCauXoa.jsx` (`frontend/src/components/common/ModalYeuCauXoa.jsx`):
   - Dùng chung ở mọi màn hình nghiệp vụ khi bấm nút **"Yêu cầu xóa"** (với tài khoản thường) hoặc **"Xóa (Superadmin)"** (với `SUPERADMIN`).
   - Hiển thị rõ đối tượng sắp xóa (Loại dữ liệu, Mã đơn/Serial/SKU, Tóm tắt thông tin, Cảnh báo hoàn kho).
   - Ô nhập **Lý do xóa / nhập sai** (bắt buộc, có các chip gợi ý nhanh: *"Nhập sai Serial / mã sản phẩm"*, *"Chọn nhầm sản phẩm khi lập hóa đơn"*, *"Nhập sai số lượng nhập kho"*, *"Lập trùng hóa đơn"*).
   - Nếu `isSuperAdmin === true`: gọi `apiYeuCauXoa.directDelete(...)` xóa và hoàn kho ngay lập tức.
   - Nếu `isSuperAdmin === false`: gọi `apiYeuCauXoa.create(...)` gửi yêu cầu tới Superadmin và cập nhật trạng thái dòng sang *"Chờ duyệt xóa"*.

### 6.3. Tích hợp nút "Yêu cầu xóa" & nhãn "Chờ duyệt xóa" tại các màn hình gốc
1. **Hóa đơn (4 loại):**
   - `TrangKiemTraBaoHanh.jsx` (Tra cứu đơn & Bảo hành — nơi tập trung cả Đơn máy, Đơn phụ kiện, Đơn linh kiện, Phiếu sửa chữa) & các modal chi tiết tương ứng (`ModalChiTietDonHang`, `ModalChiTietPhuKien`, `ModalChiTietSuaChua`).
   - `TrangDonShip.jsx` (Đơn ship máy & linh kiện).
   - `TrangLichSuBanPhuKien.jsx` (Lịch sử bán phụ kiện lẻ): **[Quyết định kỹ thuật đề xuất]** Bổ sung tab **"Hóa đơn phụ kiện lẻ"** (gọi `GET /api/accessory/orders`, ẩn các đơn đi kèm máy `PK-KEM-*`) để gửi yêu cầu xóa nguyên hóa đơn `ORDER_ACCESSORY` đồng nhất với `TrangLichSuBanLinhKien.jsx`, đồng thời tại tab **"Nhập kho"** cho phép gửi yêu cầu xóa từng lượt nhập sai số lượng (`IMPORT_ACCESSORY_ENTRY`).
   - `TrangLichSuBanLinhKien.jsx` (Lịch sử bán linh kiện lẻ).
   - `TrangTraCuuSuaChua.jsx` (Danh sách phiếu sửa chữa).
2. **Sản phẩm kho & Lượt nhập kho (3 nhóm):**
   - `TrangTimKiemTonKho.jsx` (Tồn kho máy): với máy chưa từng có chu kỳ đóng, `SUPERADMIN` thấy nút Xóa trực tiếp, tài khoản khác thấy nút **"Yêu cầu xóa"** (thay vì bị ẩn/khóa cứng).
   - `TrangTonKhoPhuKien.jsx` & `TrangNhapPhuKien.jsx`: nút xóa/yêu cầu xóa mã phụ kiện, và trong bảng Lịch sử nhập phụ kiện (`action === 'IMPORT'`) có nút xóa/yêu cầu xóa lượt nhập nhầm số lượng.
   - `TrangTonKhoLinhKien.jsx` & `TrangNhapLinhKien.jsx`: nút xóa/yêu cầu xóa mã linh kiện, và trong bảng Lịch sử nhập linh kiện (`action === 'IMPORT'`) có nút xóa/yêu cầu xóa lượt nhập nhầm số lượng.

### 6.4. Trang Trung tâm `/yeu-cau-xoa` (`TrangYeuCauXoa.jsx`)
- Đăng ký route `/yeu-cau-xoa` trong `App.jsx` (mọi tài khoản đã đăng nhập đều truy cập được: `SUPERADMIN` thấy toàn bộ yêu cầu cần duyệt; tài khoản khác thấy danh sách yêu cầu của chính mình).
- Thêm mục **"Yêu cầu xóa dữ liệu"** vào nhóm `QUẢN TRỊ HỆ THỐNG` trên `ThanhBen.jsx` (hiển thị cho mọi user đã đăng nhập để theo dõi yêu cầu của mình, kèm badge đếm số yêu cầu `PENDING` nổi bật cho `SUPERADMIN`).
- Giao diện `TrangYeuCauXoa.jsx`:
  - Thẻ thống kê nhanh: *Đang chờ duyệt*, *Đã duyệt xóa*, *Đã từ chối*, *Tổng yêu cầu*.
  - Bộ lọc theo Trạng thái (`Tất cả`, `Chờ duyệt`, `Đã duyệt`, `Từ chối`), Nhóm đối tượng (`Hóa đơn`, `Sản phẩm / Phiếu nhập`), và ô tìm kiếm mã đơn/serial/người gửi.
  - Khi URL có `?id={requestId}` (đi từ thông báo trên `PhanDau.jsx` sang): tự động mở ngay Modal/Panel chi tiết của phiếu yêu cầu đó, hiển thị:
    - Người gửi, thời gian gửi, lý do yêu cầu xóa.
    - Bảng thông tin chi tiết đối tượng trích xuất từ `targetSnapshot` (kể cả khi đối tượng đã bị xóa hẳn vẫn hiển thị đầy đủ các mặt hàng, khách hàng, tổng tiền, tồn kho hoàn trả).
    - Nút **"Mở màn hình gốc để kiểm tra"** (`originLink`) khi phiếu đang `PENDING`.
    - Với `SUPERADMIN` (khi `status === 'PENDING'`): Ô nhập ghi chú phản hồi + nút **"Duyệt & Thực hiện xóa"** (màu đỏ xác nhận) và nút **"Từ chối yêu cầu"**.
    - Với người gửi (khi `status === 'PENDING'`): Nút **"Thu hồi yêu cầu"** nếu phát hiện không cần xóa nữa.

### 6.5. Chuông thông báo (`PhanDau.jsx`)
- Bổ sung icon & màu sắc nổi bật cho 3 loại thông báo mới (`DELETION_REQUEST` màu cam/đỏ cảnh báo cho Superadmin, `DELETION_APPROVED` màu xanh lá cho người gửi, `DELETION_REJECTED` màu đỏ/xám cho người gửi).
- Khi nhận sự kiện SSE `NOTIFICATION`, ngoài việc đẩy vào chuông và hiện Toast, phát thêm `CustomEvent('qkshop:deletion-notification')` để `ThanhBen.jsx` và `TrangYeuCauXoa.jsx` (nếu đang mở) tự động cập nhật ngay số đếm `PENDING` và danh sách mà không cần F5.

---

## 7. Phần Để Lại Cho Bước Lập Kế Hoạch & Thi Công (Left to Builder)

- Cấu trúc chính xác các trường trong chuỗi JSON `targetSnapshot` cho từng `DeletionTargetType` (miễn đảm bảo hiển thị rõ các trường quan trọng trên UI: mã, tên sản phẩm/khách hàng, số lượng, giá trị, ngày tạo và chi tiết các hạng mục con).
- Chi tiết CSS/bố cục thẻ, bảng và modal theo chuẩn Bootstrap 5.3 hiện có của các trang trong QKShop.
- Tách nhỏ các helper kiểm tra và khôi phục kho giữa `SaleController` và `DeletionExecutionService` để tái sử dụng sạch sẽ, không lặp code.
