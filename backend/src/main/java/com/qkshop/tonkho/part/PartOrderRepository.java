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
}
