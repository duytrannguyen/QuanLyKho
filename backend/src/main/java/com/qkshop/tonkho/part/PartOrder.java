package com.qkshop.tonkho.part;

import jakarta.persistence.*;
import lombok.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;

@Entity
@Table(name = "part_orders", indexes = {
    @Index(name = "idx_po_sale_date", columnList = "sale_date"),
    @Index(name = "idx_po_phone", columnList = "customer_phone"),
    @Index(name = "idx_po_status", columnList = "status")
})
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class PartOrder {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "order_code", nullable = false, unique = true, length = 50)
    private String orderCode;

    @Column(name = "sale_date", nullable = false)
    private LocalDateTime saleDate;

    @Column(name = "customer_name", nullable = false, length = 100)
    private String customerName;

    @Column(name = "customer_phone", nullable = false, length = 20)
    private String customerPhone;

    @Column(length = 100)
    private String salesperson;

    @Column(name = "target_device", length = 200)
    private String targetDevice; // Dòng máy khách lắp linh kiện vào (tùy chọn)

    @Column(name = "total_amount", precision = 15, scale = 2)
    @Builder.Default
    private BigDecimal totalAmount = BigDecimal.ZERO;

    @Column(name = "discount", precision = 15, scale = 2)
    @Builder.Default
    private BigDecimal discount = BigDecimal.ZERO;

    @Column(name = "final_amount", precision = 15, scale = 2)
    @Builder.Default
    private BigDecimal finalAmount = BigDecimal.ZERO;

    @Column(name = "sale_note", columnDefinition = "TEXT")
    private String saleNote;

    @Column(name = "is_shipping")
    @Builder.Default
    private Boolean isShipping = false;

    @Column(name = "is_delivered")
    @Builder.Default
    private Boolean isDelivered = true;

    @Column(name = "delivery_date")
    private LocalDate deliveryDate;

    @Column(name = "shipping_carrier", length = 50)
    private String shippingCarrier;

    @Column(name = "tracking_code", length = 100)
    private String trackingCode;

    @Column(name = "shipping_address", length = 255)
    private String shippingAddress;

    @Column(name = "deposit_amount", precision = 15, scale = 2)
    @Builder.Default
    private BigDecimal depositAmount = BigDecimal.ZERO;

    @Column(name = "cod_amount", precision = 15, scale = 2)
    @Builder.Default
    private BigDecimal codAmount = BigDecimal.ZERO;

    @Column(name = "status", length = 30)
    @Builder.Default
    private String status = "COMPLETED"; // COMPLETED, PENDING_SHIPPING, RETURNED, CANCELLED

    @OneToMany(mappedBy = "order", cascade = CascadeType.ALL, orphanRemoval = true)
    @Builder.Default
    private List<PartOrderItem> items = new ArrayList<>();

    @Column(name = "created_at")
    private LocalDateTime createdAt;

    @Column(name = "updated_at")
    private LocalDateTime updatedAt;

    @PrePersist
    public void prePersist() {
        this.createdAt = LocalDateTime.now();
        this.updatedAt = LocalDateTime.now();
        if (this.totalAmount == null) this.totalAmount = BigDecimal.ZERO;
        if (this.discount == null) this.discount = BigDecimal.ZERO;
        if (this.finalAmount == null) this.finalAmount = BigDecimal.ZERO;
        if (this.depositAmount == null) this.depositAmount = BigDecimal.ZERO;
        if (this.codAmount == null) this.codAmount = BigDecimal.ZERO;
        if (this.isShipping == null) this.isShipping = false;
        if (this.isDelivered == null) this.isDelivered = !Boolean.TRUE.equals(this.isShipping);
        if (this.status == null || this.status.isBlank()) {
            this.status = (Boolean.TRUE.equals(this.isShipping) && !Boolean.TRUE.equals(this.isDelivered))
                    ? "PENDING_SHIPPING" : "COMPLETED";
        }
    }

    @PreUpdate
    public void preUpdate() {
        this.updatedAt = LocalDateTime.now();
    }

    public void addItem(PartOrderItem item) {
        items.add(item);
        item.setOrder(this);
    }
}
