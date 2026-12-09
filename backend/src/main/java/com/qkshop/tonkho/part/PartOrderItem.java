package com.qkshop.tonkho.part;

import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.persistence.*;
import lombok.*;

import java.math.BigDecimal;
import java.time.LocalDate;

@Entity
@Table(name = "part_order_items", indexes = {
    @Index(name = "idx_poi_sku", columnList = "sku"),
    @Index(name = "idx_poi_serial", columnList = "serial_number")
})
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class PartOrderItem {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "order_id", nullable = false)
    @JsonIgnore
    private PartOrder order;

    @Column(name = "part_id")
    private Long partId;

    @Column(nullable = false, length = 50)
    private String sku;

    @Column(name = "part_name", nullable = false, length = 200)
    private String partName;

    @Column(length = 50)
    private String category;

    @Column(nullable = false)
    private Integer quantity;

    @Column(name = "unit_price", nullable = false, precision = 15, scale = 2)
    private BigDecimal unitPrice;

    @Column(name = "import_price_snapshot", precision = 15, scale = 2)
    @Builder.Default
    private BigDecimal importPriceSnapshot = BigDecimal.ZERO;

    @Column(name = "price_tier", length = 30)
    @Builder.Default
    private String priceTier = "RETAIL"; // RETAIL, UPGRADE, CUSTOM

    @Column(name = "warranty_months")
    @Builder.Default
    private Integer warrantyMonths = 0;

    @Column(name = "warranty_period", length = 50)
    private String warrantyPeriod;

    @Column(name = "warranty_expiry")
    private LocalDate warrantyExpiry;

    @Column(name = "serial_number", length = 100)
    private String serialNumber;

    @Column(length = 255)
    private String note;
}
