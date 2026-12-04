package com.qkshop.tonkho.repair;

import jakarta.persistence.*;
import lombok.*;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;

@Entity
@Table(name = "repair_orders", indexes = {
    @Index(name = "idx_ro_created_date", columnList = "created_date"),
    @Index(name = "idx_ro_phone", columnList = "customer_phone"),
    @Index(name = "idx_ro_serial", columnList = "device_serial"),
    @Index(name = "idx_ro_source_order", columnList = "source_order_code"),
    @Index(name = "idx_ro_intake_warranty", columnList = "intake_warranty_type")
})
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class RepairOrder {

    public static final String WARRANTY_TYPE_IN_WARRANTY = "IN_WARRANTY";
    public static final String WARRANTY_TYPE_OUT_OF_WARRANTY = "OUT_OF_WARRANTY";
    public static final String WARRANTY_TYPE_SERVICE_MACHINE = "SERVICE_MACHINE";

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "order_code", nullable = false, unique = true, length = 50)
    private String orderCode; // Mã đơn dịch vụ: SC-yyyyMMdd-XXXX

    @Column(name = "customer_name", nullable = false, length = 100)
    private String customerName;

    @Column(name = "customer_phone", nullable = false, length = 20)
    private String customerPhone;

    @Column(name = "device_model", nullable = false, length = 200)
    private String deviceModel; // Tên máy

    @Column(name = "device_serial", length = 100)
    private String deviceSerial; // Serial máy tiếp nhận

    @Column(name = "intake_condition", columnDefinition = "TEXT")
    private String intakeCondition; // Tình trạng máy khi tiếp nhận (trầy xước, nứt vỡ, mất nguồn...)

    @Column(name = "accessories_received", length = 255)
    private String accessoriesReceived; // Phụ kiện gửi kèm (sạc, túi, chuột...)

    @Column(name = "promised_date")
    private java.time.LocalDate promisedDate; // Ngày hẹn trả máy

    @Column(name = "created_date", nullable = false)
    private LocalDateTime createdDate;

    /**
     * Thời điểm phiếu chuyển sang trạng thái Đã hoàn tất (COMPLETED - trạng thái số 3).
     * Đây là mốc bắt đầu tính thời hạn bảo hành cho các dịch vụ / linh kiện trong phiếu.
     */
    @Column(name = "completed_at")
    private LocalDateTime completedAt;

    @Column(name = "technician_name", length = 100)
    private String technicianName;

    @Column(name = "total_amount")
    @Builder.Default
    private BigDecimal totalAmount = BigDecimal.ZERO;

    @Column(name = "status", length = 50)
    @Builder.Default
    private String status = "RECEIVED";

    @Column(name = "note", columnDefinition = "TEXT")
    private String note;

    /**
     * Phân loại tình trạng bảo hành / dịch vụ của máy tại thời điểm tiếp nhận:
     * - IN_WARRANTY: Còn hạn bảo hành
     * - OUT_OF_WARRANTY: Hết hạn bảo hành
     * - SERVICE_MACHINE: Máy làm dịch vụ
     */
    @Column(name = "intake_warranty_type", length = 50)
    private String intakeWarrantyType;

    /**
     * Ghi chú phân loại cụ thể lúc tiếp nhận (VD: Hết hạn BH gốc ngày dd/MM/yyyy - Tiếp nhận sửa chữa tính phí / hỗ trợ hậu mãi...).
     */
    @Column(name = "warranty_classification_note", columnDefinition = "TEXT")
    private String warrantyClassificationNote;

    /**
     * Mốc ngày hết hạn bảo hành gốc của máy được ghi nhận tại thời điểm tiếp nhận (nếu có).
     */
    @Column(name = "machine_warranty_expiry")
    private java.time.LocalDate machineWarrantyExpiry;

    /**
     * Mã đơn bán máy gốc (transactionId / cycleId) liên kết với thiết bị này trong hệ thống (nếu có).
     */
    @Column(name = "source_order_code", length = 60)
    private String sourceOrderCode;

    @OneToMany(mappedBy = "repairOrder", cascade = CascadeType.ALL, orphanRemoval = true)
    @Builder.Default
    private List<RepairOrderItem> items = new ArrayList<>();

    @Column(name = "created_at")
    private LocalDateTime createdAt;

    @Column(name = "updated_at")
    private LocalDateTime updatedAt;

    @PrePersist
    public void prePersist() {
        this.createdAt = LocalDateTime.now();
        this.updatedAt = LocalDateTime.now();
        if (this.status == null || this.status.isBlank()) {
            this.status = "COMPLETED";
        }
        if (this.intakeWarrantyType == null || this.intakeWarrantyType.isBlank()) {
            this.intakeWarrantyType = WARRANTY_TYPE_SERVICE_MACHINE;
        }
    }

    @PreUpdate
    public void preUpdate() {
        this.updatedAt = LocalDateTime.now();
    }

    public void addItem(RepairOrderItem item) {
        items.add(item);
        item.setRepairOrder(this);
    }
}
