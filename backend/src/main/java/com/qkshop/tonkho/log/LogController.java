package com.qkshop.tonkho.log;

import com.qkshop.tonkho.core.dto.ApiResponse;
import com.qkshop.tonkho.log.EventLog;
import com.qkshop.tonkho.log.EventLogRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;

@RestController
@RequestMapping("/api/logs")
@RequiredArgsConstructor
public class LogController {

    private final EventLogRepository eventLogRepository;

    @GetMapping
    @org.springframework.security.access.prepost.PreAuthorize("hasRole('ADMIN') or hasAnyAuthority('LOGS_VIEW', 'LOG_VIEW')")
    public ResponseEntity<ApiResponse<Page<EventLog>>> getLogs(
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size,
            @RequestParam(required = false) String search,
            @RequestParam(required = false) String fromDate,
            @RequestParam(required = false) String toDate,
            @RequestParam(defaultValue = "DESC") String sortDir) {

        LocalDateTime fromAt = null;
        LocalDateTime toAt = null;
        if (fromDate != null && !fromDate.isBlank()) {
            try {
                fromAt = LocalDate.parse(fromDate.trim()).atStartOfDay();
            } catch (Exception ignored) {}
        }
        if (toDate != null && !toDate.isBlank()) {
            try {
                toAt = LocalDate.parse(toDate.trim()).atTime(LocalTime.MAX);
            } catch (Exception ignored) {}
        }

        Sort.Direction direction = "ASC".equalsIgnoreCase(sortDir) ? Sort.Direction.ASC : Sort.Direction.DESC;
        PageRequest pageable = PageRequest.of(page, size, Sort.by(direction, "eventAt").and(Sort.by(direction, "id")));
        String cleanSearch = (search != null && !search.trim().isEmpty()) ? search.trim() : null;

        Page<EventLog> logs = eventLogRepository.searchLogs(cleanSearch, fromAt, toAt, pageable);
        return ResponseEntity.ok(ApiResponse.ok(logs));
    }
}
