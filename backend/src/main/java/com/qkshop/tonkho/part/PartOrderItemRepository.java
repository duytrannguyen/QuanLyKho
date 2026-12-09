package com.qkshop.tonkho.part;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface PartOrderItemRepository extends JpaRepository<PartOrderItem, Long> {

    @Query("SELECT i FROM PartOrderItem i JOIN FETCH i.order o WHERE " +
           "LOWER(o.customerPhone) LIKE LOWER(CONCAT('%', :keyword, '%')) OR " +
           "LOWER(o.customerName) LIKE LOWER(CONCAT('%', :keyword, '%')) OR " +
           "LOWER(o.orderCode) LIKE LOWER(CONCAT('%', :keyword, '%')) OR " +
           "LOWER(i.sku) LIKE LOWER(CONCAT('%', :keyword, '%')) OR " +
           "LOWER(i.partName) LIKE LOWER(CONCAT('%', :keyword, '%')) OR " +
           "LOWER(COALESCE(i.serialNumber, '')) LIKE LOWER(CONCAT('%', :keyword, '%')) " +
           "ORDER BY o.saleDate DESC")
    List<PartOrderItem> searchWarrantyItems(@Param("keyword") String keyword);
}
