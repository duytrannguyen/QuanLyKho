package com.qkshop.tonkho.log;

import com.qkshop.tonkho.log.EventLog;
import com.qkshop.tonkho.core.enums.EventType;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

public interface EventLogRepository extends JpaRepository<EventLog, Long> {
    Optional<EventLog> findByEventId(String eventId);
    List<EventLog> findByEventIdIn(java.util.Collection<String> eventIds);
    Optional<EventLog> findByIdempotencyKey(String idempotencyKey);
    boolean existsByIdempotencyKey(String idempotencyKey);

    List<EventLog> findBySerialKey(String serialKey);
    List<EventLog> findByCycleId(String cycleId);
    List<EventLog> findByEventType(EventType eventType);

    Page<EventLog> findAllByOrderByEventAtDesc(Pageable pageable);
    Page<EventLog> findBySerialKeyOrderByEventAtDesc(String serialKey, Pageable pageable);
    Page<EventLog> findByActorOrderByEventAtDesc(String actor, Pageable pageable);

    @Query("""
        SELECT e FROM EventLog e
        WHERE (:keyword IS NULL OR :keyword = ''
               OR LOWER(COALESCE(e.serialKey, '')) LIKE LOWER(CONCAT('%', :keyword, '%'))
               OR LOWER(COALESCE(e.actor, '')) LIKE LOWER(CONCAT('%', :keyword, '%'))
               OR LOWER(COALESCE(e.eventId, '')) LIKE LOWER(CONCAT('%', :keyword, '%'))
               OR LOWER(COALESCE(e.cycleId, '')) LIKE LOWER(CONCAT('%', :keyword, '%'))
               OR LOWER(COALESCE(e.sourceReference, '')) LIKE LOWER(CONCAT('%', :keyword, '%')))
          AND (:fromAt IS NULL OR e.eventAt >= :fromAt)
          AND (:toAt IS NULL OR e.eventAt <= :toAt)
    """)
    Page<EventLog> searchLogs(
            @Param("keyword") String keyword,
            @Param("fromAt") LocalDateTime fromAt,
            @Param("toAt") LocalDateTime toAt,
            Pageable pageable);

    List<EventLog> findByEventAtBetweenOrderByEventAtDesc(LocalDateTime from, LocalDateTime to);
}
