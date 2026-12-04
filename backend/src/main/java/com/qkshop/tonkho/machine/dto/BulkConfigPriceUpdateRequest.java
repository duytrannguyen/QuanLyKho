package com.qkshop.tonkho.machine.dto;

import jakarta.validation.constraints.NotEmpty;
import lombok.*;

import java.math.BigDecimal;
import java.util.List;

/**
 * Payload cập nhật hàng loạt cấu hình và/hoặc giá bán cho các máy đang tồn kho.
 */
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class BulkConfigPriceUpdateRequest {

    @NotEmpty(message = "Vui lòng chọn ít nhất 1 máy để cập nhật")
    private List<String> serials;

    private boolean updatePrice;
    private BigDecimal price;

    private boolean updateConfig;
    private String brand;
    private String productLine;
    private String modelFull;
    private String segment;
    private boolean updateSegment;
    private String cpu;
    private String gpu;
    private String ram;
    private String ssd;
    private String touchscreen;
    private String screenSize;
}
