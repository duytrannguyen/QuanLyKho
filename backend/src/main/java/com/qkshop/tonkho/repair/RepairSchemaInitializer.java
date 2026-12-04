package com.qkshop.tonkho.repair;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.annotation.Order;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import javax.sql.DataSource;
import java.sql.Connection;

/**
 * Đảm bảo bảng repair_orders luôn có đầy đủ các cột phân loại bảo hành lúc tiếp nhận,
 * kể cả khi môi trường triển khai cấu hình HIBERNATE_DDL_AUTO=none.
 */
@Slf4j
@Component
@Order(1)
@RequiredArgsConstructor
public class RepairSchemaInitializer implements ApplicationRunner {

    private final JdbcTemplate jdbcTemplate;
    private final DataSource dataSource;

    @Value("${app.startup-seed.enabled:false}")
    private boolean startupSeedEnabled;

    @Override
    public void run(ApplicationArguments args) {
        try (Connection conn = dataSource.getConnection()) {
            String productName = conn.getMetaData().getDatabaseProductName();
            if (productName == null || (!productName.toLowerCase().contains("mysql")
                    && !productName.toLowerCase().contains("mariadb"))) {
                return;
            }
        } catch (Exception e) {
            log.warn("[RepairSchemaInitializer] Không thể kiểm tra metadata cơ sở dữ liệu: {}", e.getMessage());
            return;
        }

        try {
            if (!tableExists("repair_orders")) {
                return;
            }

            ensureColumn("repair_orders", "intake_warranty_type", "VARCHAR(50) NULL");
            ensureColumn("repair_orders", "warranty_classification_note", "TEXT NULL");
            ensureColumn("repair_orders", "machine_warranty_expiry", "DATE NULL");
            ensureColumn("repair_orders", "source_order_code", "VARCHAR(60) NULL");
            ensureColumn("repair_orders", "completed_at", "DATETIME(6) NULL");

            ensureIndex("repair_orders", "idx_ro_source_order", "source_order_code");
            ensureIndex("repair_orders", "idx_ro_intake_warranty", "intake_warranty_type");

            if (startupSeedEnabled) {
                backfillLegacyRepairClassification();
                backfillCompletedAtAndPendingWarranty();
            } else {
                log.info("[RepairSchemaInitializer] Đã hoàn tất kiểm tra/bổ sung cột và chỉ mục; bỏ qua cập nhật dữ liệu trong bảng (app.startup-seed.enabled=false).");
            }
        } catch (Exception e) {
            log.warn("[RepairSchemaInitializer] Lỗi khi đồng bộ cấu trúc bảng repair_orders: {}", e.getMessage());
        }
    }

    private boolean tableExists(String tableName) {
        Integer count = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ?",
                Integer.class,
                tableName);
        return count != null && count > 0;
    }

    private void ensureColumn(String tableName, String columnName, String columnDefinition) {
        Integer count = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ?",
                Integer.class,
                tableName,
                columnName);
        if (count == null || count == 0) {
            String sql = "ALTER TABLE `" + tableName + "` ADD COLUMN `" + columnName + "` " + columnDefinition;
            jdbcTemplate.execute(sql);
            log.info("[RepairSchemaInitializer] Đã bổ sung cột `{}` vào bảng `{}`.", columnName, tableName);
        }
    }

    private void ensureIndex(String tableName, String indexName, String columnName) {
        Integer count = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = ? AND index_name = ?",
                Integer.class,
                tableName,
                indexName);
        if (count == null || count == 0) {
            String sql = "CREATE INDEX `" + indexName + "` ON `" + tableName + "` (`" + columnName + "`)";
            jdbcTemplate.execute(sql);
            log.info("[RepairSchemaInitializer] Đã tạo chỉ mục `{}` trên bảng `{}`.", indexName, tableName);
        }
    }

    private void backfillLegacyRepairClassification() {
        Integer nullCount = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM repair_orders WHERE intake_warranty_type IS NULL OR TRIM(intake_warranty_type) = ''",
                Integer.class);
        if (nullCount == null || nullCount == 0) {
            return;
        }

        // 1. Đánh dấu IN_WARRANTY nếu có hạng mục ghi "Theo BH" hoặc serial còn hạn tại thời điểm tiếp nhận
        int updatedInWarrantyByItem = jdbcTemplate.update("""
                UPDATE repair_orders ro
                SET ro.intake_warranty_type = 'IN_WARRANTY',
                    ro.warranty_classification_note = COALESCE(NULLIF(TRIM(ro.warranty_classification_note), ''), 'Tiếp nhận trong thời hạn bảo hành máy')
                WHERE (ro.intake_warranty_type IS NULL OR TRIM(ro.intake_warranty_type) = '')
                  AND EXISTS (
                      SELECT 1 FROM repair_order_items roi
                      WHERE roi.repair_order_id = ro.id
                        AND LOWER(COALESCE(roi.warranty_period, '')) LIKE '%theo bh%'
                  )
                """);

        int updatedBySalesOrder = 0;
        if (tableExists("sales_orders")) {
            updatedBySalesOrder = jdbcTemplate.update("""
                    UPDATE repair_orders ro
                    JOIN sales_orders so ON ro.device_serial IS NOT NULL
                        AND TRIM(ro.device_serial) <> ''
                        AND LOWER(TRIM(so.serial_keys)) = LOWER(TRIM(ro.device_serial))
                        AND (so.order_category = 'MACHINE' OR so.order_category IS NULL)
                        AND so.warranty_expiry IS NOT NULL
                    SET ro.machine_warranty_expiry = COALESCE(ro.machine_warranty_expiry, so.warranty_expiry),
                        ro.source_order_code = COALESCE(ro.source_order_code, so.transaction_id),
                        ro.intake_warranty_type = CASE
                            WHEN DATE(ro.created_date) <= so.warranty_expiry THEN 'IN_WARRANTY'
                            ELSE 'OUT_OF_WARRANTY'
                        END,
                        ro.warranty_classification_note = COALESCE(
                            NULLIF(TRIM(ro.warranty_classification_note), ''),
                            CASE
                                WHEN DATE(ro.created_date) <= so.warranty_expiry
                                    THEN CONCAT('Còn hạn bảo hành gốc đến ngày ', DATE_FORMAT(so.warranty_expiry, '%d/%m/%Y'), ' tại thời điểm tiếp nhận')
                                ELSE CONCAT('Hết hạn bảo hành gốc từ ngày ', DATE_FORMAT(so.warranty_expiry, '%d/%m/%Y'), ' - Tiếp nhận sửa chữa ngoài hạn bảo hành')
                            END
                        )
                    WHERE (ro.intake_warranty_type IS NULL OR TRIM(ro.intake_warranty_type) = '')
                    """);
        }

        int updatedRemaining = jdbcTemplate.update("""
                UPDATE repair_orders ro
                SET ro.intake_warranty_type = 'SERVICE_MACHINE',
                    ro.warranty_classification_note = COALESCE(NULLIF(TRIM(ro.warranty_classification_note), ''), 'Máy làm dịch vụ - Tiếp nhận sửa chữa / bảo dưỡng dịch vụ')
                WHERE ro.intake_warranty_type IS NULL OR TRIM(ro.intake_warranty_type) = ''
                """);

        log.info("[RepairSchemaInitializer] Đã chuẩn hóa dữ liệu phân loại tiếp nhận cho phiếu sửa chữa cũ (Trong BH: {}, Theo đơn máy: {}, Ngoài BH: {}).",
                updatedInWarrantyByItem, updatedBySalesOrder, updatedRemaining);
    }

    private void backfillCompletedAtAndPendingWarranty() {
        // 1. Gán completed_at cho các phiếu cũ đã ở trạng thái COMPLETED nhưng chưa có mốc completed_at
        int filledCompleted = jdbcTemplate.update("""
                UPDATE repair_orders
                SET completed_at = COALESCE(updated_at, created_date)
                WHERE UPPER(COALESCE(status, '')) = 'COMPLETED'
                  AND completed_at IS NULL
                """);

        // 2. Xóa hạn bảo hành sớm ở các phiếu đang tiếp nhận / đang sửa (chưa chuyển sang trạng thái 3 - COMPLETED)
        int clearedPendingExpiry = jdbcTemplate.update("""
                UPDATE repair_order_items roi
                JOIN repair_orders ro ON roi.repair_order_id = ro.id
                SET roi.warranty_expiry = NULL
                WHERE UPPER(COALESCE(ro.status, 'RECEIVED')) <> 'COMPLETED'
                  AND roi.warranty_expiry IS NOT NULL
                """);

        if (filledCompleted > 0 || clearedPendingExpiry > 0) {
            log.info("[RepairSchemaInitializer] Đồng bộ mốc hoàn tất & hạn BH sửa chữa (Đã gán completed_at: {}, Đưa về chờ hoàn tất: {}).",
                    filledCompleted, clearedPendingExpiry);
        }
    }
}
