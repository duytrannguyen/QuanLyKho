package com.qkshop.tonkho.repair;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface RepairOrderRepository extends JpaRepository<RepairOrder, Long> {

    Optional<RepairOrder> findByOrderCode(String orderCode);

    List<RepairOrder> findAllByOrderByCreatedDateDesc();

    boolean existsByOrderCode(String orderCode);

    @Query("SELECT r.orderCode FROM RepairOrder r WHERE r.createdDate >= :startOfMonth AND r.createdDate < :endOfMonth AND r.orderCode LIKE 'SC%'")
    List<String> findOrderCodesInMonth(@Param("startOfMonth") java.time.LocalDateTime startOfMonth, @Param("endOfMonth") java.time.LocalDateTime endOfMonth);

    @Query("SELECT r FROM RepairOrder r WHERE LOWER(r.customerPhone) LIKE LOWER(CONCAT('%', :keyword, '%')) " +
           "OR LOWER(r.customerName) LIKE LOWER(CONCAT('%', :keyword, '%')) " +
           "OR LOWER(r.orderCode) LIKE LOWER(CONCAT('%', :keyword, '%')) " +
           "OR LOWER(r.deviceModel) LIKE LOWER(CONCAT('%', :keyword, '%')) " +
           "OR (r.deviceSerial IS NOT NULL AND LOWER(r.deviceSerial) LIKE LOWER(CONCAT('%', :keyword, '%'))) " +
           "OR (r.sourceOrderCode IS NOT NULL AND LOWER(r.sourceOrderCode) LIKE LOWER(CONCAT('%', :keyword, '%'))) " +
           "OR (r.warrantyClassificationNote IS NOT NULL AND LOWER(r.warrantyClassificationNote) LIKE LOWER(CONCAT('%', :keyword, '%'))) " +
           "ORDER BY r.createdDate DESC")
    List<RepairOrder> searchOrders(@Param("keyword") String keyword);

    List<RepairOrder> findByDeviceSerialIgnoreCaseOrderByCreatedDateDesc(String deviceSerial);

    @Query("""
        SELECT DISTINCT r FROM RepairOrder r
        LEFT JOIN FETCH r.items
        WHERE (:hasSerials = true AND r.deviceSerial IS NOT NULL AND UPPER(TRIM(r.deviceSerial)) IN :upperSerials)
           OR (:hasOrderCodes = true AND r.sourceOrderCode IS NOT NULL AND UPPER(TRIM(r.sourceOrderCode)) IN :upperOrderCodes)
        ORDER BY r.createdDate DESC, r.id DESC
        """)
    List<RepairOrder> findRepairHistoryBatch(
            @Param("hasSerials") boolean hasSerials,
            @Param("upperSerials") java.util.Collection<String> upperSerials,
            @Param("hasOrderCodes") boolean hasOrderCodes,
            @Param("upperOrderCodes") java.util.Collection<String> upperOrderCodes);

    @Query("SELECT DISTINCT r FROM RepairOrder r LEFT JOIN FETCH r.items WHERE r.orderCode IN :orderCodes")
    List<RepairOrder> findByOrderCodeInWithItems(@Param("orderCodes") java.util.Collection<String> orderCodes);

    List<RepairOrder> findByCustomerPhone(String customerPhone);
}
