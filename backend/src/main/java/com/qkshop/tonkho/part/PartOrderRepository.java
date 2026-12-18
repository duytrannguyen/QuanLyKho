package com.qkshop.tonkho.part;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.LocalDateTime;
import java.util.Collection;
import java.util.List;
import java.util.Optional;

@Repository
public interface PartOrderRepository extends JpaRepository<PartOrder, Long> {

    Optional<PartOrder> findByOrderCode(String orderCode);

    boolean existsByOrderCode(String orderCode);

    List<PartOrder> findAllByOrderBySaleDateDesc();

    List<PartOrder> findByCustomerPhoneOrderBySaleDateDesc(String customerPhone);

    @Query("SELECT DISTINCT o FROM PartOrder o LEFT JOIN FETCH o.items WHERE o.orderCode IN :codes")
    List<PartOrder> findByOrderCodeInWithItems(@Param("codes") Collection<String> codes);

    @Query("SELECT o.orderCode FROM PartOrder o WHERE o.saleDate >= :start AND o.saleDate < :end")
    List<String> findOrderCodesInMonth(@Param("start") LocalDateTime start, @Param("end") LocalDateTime end);

    @Query("SELECT DISTINCT o FROM PartOrder o LEFT JOIN FETCH o.items WHERE " +
           "LOWER(o.orderCode) LIKE LOWER(CONCAT('%', :kw, '%')) OR " +
           "LOWER(o.customerName) LIKE LOWER(CONCAT('%', :kw, '%')) OR " +
           "LOWER(o.customerPhone) LIKE LOWER(CONCAT('%', :kw, '%')) OR " +
           "LOWER(COALESCE(o.targetDevice, '')) LIKE LOWER(CONCAT('%', :kw, '%')) OR " +
           "LOWER(COALESCE(o.trackingCode, '')) LIKE LOWER(CONCAT('%', :kw, '%')) " +
           "ORDER BY o.saleDate DESC")
    List<PartOrder> searchOrders(@Param("kw") String keyword);

    @Query("SELECT DISTINCT o FROM PartOrder o LEFT JOIN FETCH o.items it " +
           "WHERE o.isShipping = true " +
           "AND (o.status IS NULL OR UPPER(o.status) NOT IN ('RETURNED', 'CANCELLED')) " +
           "AND (:isDelivered IS NULL OR o.isDelivered = :isDelivered) " +
           "AND (:keyword IS NULL OR :keyword = '' OR " +
           "     LOWER(o.orderCode) LIKE LOWER(CONCAT('%', :keyword, '%')) OR " +
           "     LOWER(o.customerName) LIKE LOWER(CONCAT('%', :keyword, '%')) OR " +
           "     o.customerPhone LIKE CONCAT('%', :keyword, '%') OR " +
           "     LOWER(COALESCE(o.trackingCode, '')) LIKE LOWER(CONCAT('%', :keyword, '%')) OR " +
           "     LOWER(COALESCE(o.shippingCarrier, '')) LIKE LOWER(CONCAT('%', :keyword, '%')) OR " +
           "     LOWER(COALESCE(o.targetDevice, '')) LIKE LOWER(CONCAT('%', :keyword, '%')) OR " +
           "     LOWER(COALESCE(it.partName, '')) LIKE LOWER(CONCAT('%', :keyword, '%')) OR " +
           "     LOWER(COALESCE(it.sku, '')) LIKE LOWER(CONCAT('%', :keyword, '%')) OR " +
           "     LOWER(COALESCE(it.serialNumber, '')) LIKE LOWER(CONCAT('%', :keyword, '%'))) " +
           "ORDER BY o.saleDate DESC, o.id DESC")
    List<PartOrder> findShippingOrders(@Param("isDelivered") Boolean isDelivered, @Param("keyword") String keyword);

    @Query("SELECT COUNT(o) FROM PartOrder o WHERE o.isShipping = true AND (o.status IS NULL OR UPPER(o.status) NOT IN ('RETURNED', 'CANCELLED'))")
    long countActiveShippingOrders();

    @Query("SELECT COUNT(o) FROM PartOrder o WHERE o.isShipping = true AND (o.isDelivered IS NULL OR o.isDelivered = false) AND (o.status IS NULL OR UPPER(o.status) NOT IN ('RETURNED', 'CANCELLED'))")
    long countPendingShippingOrders();

    @Query("SELECT COUNT(o) FROM PartOrder o WHERE o.isShipping = true AND o.isDelivered = true AND (o.status IS NULL OR UPPER(o.status) NOT IN ('RETURNED', 'CANCELLED'))")
    long countDeliveredShippingOrders();
}
