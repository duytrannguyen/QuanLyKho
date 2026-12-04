package com.qkshop.tonkho.machine.dto;

import lombok.*;

import java.math.BigDecimal;
import java.util.List;

/**
 * Kết quả trả về sau khi cập nhật hàng loạt cấu hình và/hoặc giá bán.
 */
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class BulkConfigPriceUpdateResponse {
    private int updatedCount;
    private List<String> updatedSerials;
    private String targetConfigId;
    private String targetConfigName;
    private BigDecimal appliedPrice;
    private boolean configUpdated;
    private boolean priceUpdated;
}
