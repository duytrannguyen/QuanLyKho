package com.qkshop.tonkho.salesreport;

import com.qkshop.tonkho.salesreport.dto.SalesDashboardResponse;
import com.qkshop.tonkho.salesreport.dto.SalesDashboardResponse.*;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.time.temporal.TemporalAdjusters;
import java.util.*;
import java.util.stream.Collectors;

@Slf4j
@Service
@RequiredArgsConstructor
public class SalesReportService {

    private final SalesOrderRepository salesOrderRepo;

    private static final DateTimeFormatter DISPLAY_DATE_FMT = DateTimeFormatter.ofPattern("dd/MM");

    @Transactional(readOnly = true)
    public SalesDashboardResponse getDashboardData(String preset, LocalDate customFrom, LocalDate customTo) {
        // 1. Xác định khoảng thời gian kỳ hiện tại và kỳ trước để so sánh
        PeriodWindow window = resolvePeriodWindow(preset, customFrom, customTo);

        LocalDateTime currentStart = window.startDate.atStartOfDay();
        LocalDateTime currentEnd = window.endDate.atTime(23, 59, 59, 999999999);

        LocalDateTime prevStart = window.prevStartDate.atStartOfDay();
        LocalDateTime prevEnd = window.prevEndDate.atTime(23, 59, 59, 999999999);

        // 2. Lấy dữ liệu KPI tổng quan cho cả 2 kỳ
        Object[] curKpiRow = salesOrderRepo.getSummaryKpis(currentStart, currentEnd);
        Object[] prevKpiRow = salesOrderRepo.getSummaryKpis(prevStart, prevEnd);

        KpiData curKpi = parseKpiRow(curKpiRow);
        KpiData prevKpi = parseKpiRow(prevKpiRow);

        // Doanh thu & số đơn theo nguồn cho 2 kỳ để tính KPI nguồn (Tái sử dụng kết quả truy vấn cho biểu đồ bên dưới)
        List<SalesOrderRepository.GroupAggregate> curSourceRows = salesOrderRepo.getRevenueBySource(currentStart, currentEnd);
        List<SalesOrderRepository.GroupAggregate> prevSourceRows = salesOrderRepo.getRevenueBySource(prevStart, prevEnd);
        Map<String, Double> curSourceMap = toSourceRevenueMap(curSourceRows);
        Map<String, Double> prevSourceMap = toSourceRevenueMap(prevSourceRows);
        Map<String, Long> curSourceOrderMap = toSourceOrderMap(curSourceRows);
        Map<String, Long> prevSourceOrderMap = toSourceOrderMap(prevSourceRows);

        // Doanh thu & sản lượng theo ngành hàng (Máy móc, Phụ kiện, Sửa chữa)
        List<SalesOrderRepository.GroupAggregate> curCategoryRows = salesOrderRepo.getCategoryMix(currentStart, currentEnd);
        List<SalesOrderRepository.GroupAggregate> prevCategoryRows = salesOrderRepo.getCategoryMix(prevStart, prevEnd);
        Map<String, CategoryStats> curCategoryMap = toCategoryStatsMap(curCategoryRows);
        Map<String, CategoryStats> prevCategoryMap = toCategoryStatsMap(prevCategoryRows);

        // 3. Xây dựng KpiSection
        KpiSection kpis = buildKpiSection(curKpi, prevKpi, curSourceMap, prevSourceMap, curSourceOrderMap, prevSourceOrderMap, curCategoryMap, prevCategoryMap, window.periodUnit);

        // 4. Doanh thu theo ngày trong kỳ
        List<DailyRevenuePoint> dailyRevenue = buildDailyRevenue(currentStart, currentEnd, window.startDate, window.endDate);

        // 5. Top 10 Model bán chạy nhất
        List<TopModelItem> topModels = buildTopModels(currentStart, currentEnd);

        // 6. Xếp hạng Nguồn chốt chuẩn hoá theo số đơn hàng (tái sử dụng curSourceRows)
        List<SourceRevenueItem> revenueBySource = buildRevenueBySourceFromRows(curSourceRows, curKpi.totalOrders);

        // 7. Các lát cắt biểu đồ cơ cấu (Donut / Pie)
        CategoryStats curMach = curCategoryMap.getOrDefault("Máy móc", new CategoryStats(curKpi.netRevenue, curKpi.soldMachineCount));
        double machineRevenueDenominator = curMach.netRevenue() > 0 ? curMach.netRevenue() : curKpi.netRevenue;
        long machineOrdersDenominator = curKpi.soldMachineCount > 0 ? curKpi.soldMachineCount : curKpi.totalOrders;

        List<ChartSlice> brandMix = buildBrandMix(currentStart, currentEnd, machineRevenueDenominator);
        List<ChartSlice> seriesMix = buildSeriesMix(currentStart, currentEnd, machineOrdersDenominator);
        List<ChartSlice> segmentMix = buildSegmentMix(currentStart, currentEnd, machineRevenueDenominator);
        List<ChartSlice> firstSourceMix = buildFirstSourceMix(currentStart, currentEnd, curKpi.totalOrders);
        List<ChartSlice> inboxVsDirect = buildInboxVsDirect(currentStart, currentEnd, curKpi.netRevenue);
        List<ChartSlice> customerTypeMix = buildCustomerTypeMix(currentStart, currentEnd, curKpi.totalOrders);
        List<ChartSlice> studentMix = buildStudentMix(currentStart, currentEnd, curKpi.totalOrders);
        List<ChartSlice> categoryMix = buildSlices(curCategoryRows, curKpi.netRevenue, true);

        // 8. Thống kê chất lượng dữ liệu
        long issuesCount = salesOrderRepo.countDataIssuesInPeriod(currentStart, currentEnd);
        long unknownSourceCount = curSourceMap.getOrDefault("Chưa rõ", 0.0) > 0 ?
                revenueBySource.stream().filter(s -> "Chưa rõ".equals(s.getSource())).mapToLong(SourceRevenueItem::getOrderCount).findFirst().orElse(0L) : 0L;

        DataQualitySummary dq = DataQualitySummary.builder()
                .totalOrdersInPeriod(curKpi.totalOrders)
                .issuesCount(issuesCount)
                .unknownSourceCount(unknownSourceCount)
                .build();

        return SalesDashboardResponse.builder()
                .preset(preset)
                .periodLabel(window.periodLabel)
                .previousPeriodLabel(window.prevPeriodLabel)
                .startDate(window.startDate)
                .endDate(window.endDate)
                .prevStartDate(window.prevStartDate)
                .prevEndDate(window.prevEndDate)
                .kpis(kpis)
                .dailyRevenue(dailyRevenue)
                .topModels(topModels)
                .revenueBySource(revenueBySource)
                .brandMix(brandMix)
                .seriesMix(seriesMix)
                .segmentMix(segmentMix)
                .firstSourceMix(firstSourceMix)
                .inboxVsDirect(inboxVsDirect)
                .customerTypeMix(customerTypeMix)
                .studentMix(studentMix)
                .categoryMix(categoryMix)
                .dataQuality(dq)
                .build();
    }

    private Map<String, Double> toSourceRevenueMap(List<SalesOrderRepository.GroupAggregate> list) {
        Map<String, Double> map = new HashMap<>();
        for (SalesOrderRepository.GroupAggregate item : list) {
            map.put(item.getGroupName(), item.getTotalRevenue());
        }
        return map;
    }

    private Map<String, Long> toSourceOrderMap(List<SalesOrderRepository.GroupAggregate> list) {
        Map<String, Long> map = new HashMap<>();
        for (SalesOrderRepository.GroupAggregate item : list) {
            map.put(item.getGroupName(), item.getOrderCount() != null ? item.getOrderCount() : 0L);
        }
        return map;
    }

    private record CategoryStats(double netRevenue, long orderCount) {}

    private Map<String, CategoryStats> toCategoryStatsMap(List<SalesOrderRepository.GroupAggregate> list) {
        Map<String, CategoryStats> map = new HashMap<>();
        for (SalesOrderRepository.GroupAggregate item : list) {
            map.put(item.getGroupName(), new CategoryStats(item.getTotalRevenue(), item.getOrderCount()));
        }
        return map;
    }

    private KpiSection buildKpiSection(KpiData cur, KpiData prev,
                                       Map<String, Double> curSources, Map<String, Double> prevSources,
                                       Map<String, Long> curSourceOrders, Map<String, Long> prevSourceOrders,
                                       Map<String, CategoryStats> curCats, Map<String, CategoryStats> prevCats,
                                       String unit) {
        double curAov = cur.totalOrders > 0 ? Math.round(cur.netRevenue / cur.totalOrders) : 0;
        double prevAov = prev.totalOrders > 0 ? Math.round(prev.netRevenue / prev.totalOrders) : 0;

        double curDiscRate = cur.grossRevenue > 0 ? (cur.totalDiscount / cur.grossRevenue) * 100 : 0;
        double prevDiscRate = prev.grossRevenue > 0 ? (prev.totalDiscount / prev.grossRevenue) * 100 : 0;

        double curRetRate = cur.totalOrders > 0 ? ((double) cur.returningCustomers / cur.totalOrders) * 100 : 0;
        double prevRetRate = prev.totalOrders > 0 ? ((double) prev.returningCustomers / prev.totalOrders) * 100 : 0;

        double curStudentRate = cur.totalOrders > 0 ? ((double) cur.studentOrders / cur.totalOrders) * 100 : 0;
        double prevStudentRate = prev.totalOrders > 0 ? ((double) prev.studentOrders / prev.totalOrders) * 100 : 0;

        CategoryStats curMach = curCats.getOrDefault("Máy móc", new CategoryStats(0, 0));
        CategoryStats prevMach = prevCats.getOrDefault("Máy móc", new CategoryStats(0, 0));

        CategoryStats curAcc = curCats.getOrDefault("Phụ kiện", new CategoryStats(0, 0));
        CategoryStats prevAcc = prevCats.getOrDefault("Phụ kiện", new CategoryStats(0, 0));

        CategoryStats curPart = curCats.getOrDefault("Linh kiện", new CategoryStats(0, 0));
        CategoryStats prevPart = prevCats.getOrDefault("Linh kiện", new CategoryStats(0, 0));

        CategoryStats curRep = curCats.getOrDefault("Dịch vụ sửa chữa", new CategoryStats(0, 0));
        CategoryStats prevRep = prevCats.getOrDefault("Dịch vụ sửa chữa", new CategoryStats(0, 0));

        return KpiSection.builder()
                .actualRevenue(createMetric(cur.netRevenue, prev.netRevenue, unit, true))
                .grossRevenue(createMetric(cur.grossRevenue, prev.grossRevenue, unit, true))
                .soldUnits(createMetric(cur.soldMachineCount, prev.soldMachineCount, unit, false))
                .aov(createMetric(curAov, prevAov, unit, true))

                // KPI riêng biệt theo Ngành hàng
                .machineRevenue(createMetric(curMach.netRevenue(), prevMach.netRevenue(), unit, true))
                .machineOrders(createMetric((double) curMach.orderCount(), (double) prevMach.orderCount(), unit, false))
                .accessoryRevenue(createMetric(curAcc.netRevenue(), prevAcc.netRevenue(), unit, true))
                .accessoryOrders(createMetric((double) curAcc.orderCount(), (double) prevAcc.orderCount(), unit, false))
                .partRevenue(createMetric(curPart.netRevenue(), prevPart.netRevenue(), unit, true))
                .partOrders(createMetric((double) curPart.orderCount(), (double) prevPart.orderCount(), unit, false))
                .repairRevenue(createMetric(curRep.netRevenue(), prevRep.netRevenue(), unit, true))
                .repairOrders(createMetric((double) curRep.orderCount(), (double) prevRep.orderCount(), unit, false))

                .zaloRevenue(createMetric(curSources.getOrDefault("Zalo", 0.0), prevSources.getOrDefault("Zalo", 0.0), unit, true))
                .tiktokRevenue(createMetric(curSources.getOrDefault("TikTok", 0.0), prevSources.getOrDefault("TikTok", 0.0), unit, true))
                .facebookRevenue(createMetric(curSources.getOrDefault("Facebook", 0.0), prevSources.getOrDefault("Facebook", 0.0), unit, true))
                .googleRevenue(createMetric(curSources.getOrDefault("Google", 0.0), prevSources.getOrDefault("Google", 0.0), unit, true))
                .referralRevenue(createMetric(curSources.getOrDefault("Người quen giới thiệu", 0.0), prevSources.getOrDefault("Người quen giới thiệu", 0.0), unit, true))

                .zaloOrders(createMetric((double) curSourceOrders.getOrDefault("Zalo", 0L), (double) prevSourceOrders.getOrDefault("Zalo", 0L), unit, false))
                .tiktokOrders(createMetric((double) curSourceOrders.getOrDefault("TikTok", 0L), (double) prevSourceOrders.getOrDefault("TikTok", 0L), unit, false))
                .facebookOrders(createMetric((double) curSourceOrders.getOrDefault("Facebook", 0L), (double) prevSourceOrders.getOrDefault("Facebook", 0L), unit, false))
                .googleOrders(createMetric((double) curSourceOrders.getOrDefault("Google", 0L), (double) prevSourceOrders.getOrDefault("Google", 0L), unit, false))
                .referralOrders(createMetric((double) curSourceOrders.getOrDefault("Người quen giới thiệu", 0L), (double) prevSourceOrders.getOrDefault("Người quen giới thiệu", 0L), unit, false))

                .discountRate(createMetric(curDiscRate, prevDiscRate, unit, false))
                .totalDiscount(createMetric(cur.totalDiscount, prev.totalDiscount, unit, true))
                .firstTimeCustomers(createMetric(cur.firstTimeCustomers, prev.firstTimeCustomers, unit, false))
                .returningCustomers(createMetric(cur.returningCustomers, prev.returningCustomers, unit, false))
                .returningRate(createMetric(curRetRate, prevRetRate, unit, false))
                .studentOrders(createMetric(cur.studentOrders, prev.studentOrders, unit, false))
                .studentRate(createMetric(curStudentRate, prevStudentRate, unit, false))
                .build();
    }

    private KpiMetric createMetric(double current, double previous, String unit, boolean isMoney) {
        double changePct = 0.0;
        String trend = "FLAT";
        String changeText;

        if (previous > 0) {
            changePct = ((current - previous) / previous) * 100;
            if (changePct > 0.05) {
                trend = "UP";
                changeText = String.format("Tăng %.0f%% so với %s trước", Math.abs(changePct), unit);
            } else if (changePct < -0.05) {
                trend = "DOWN";
                changeText = String.format("Giảm %.0f%% so với %s trước", Math.abs(changePct), unit);
            } else {
                changeText = "Không đổi so với " + unit + " trước";
            }
        } else if (current > 0) {
            trend = "UP";
            changeText = "Mới phát sinh so với " + unit + " trước";
        } else {
            changeText = "Không đổi so với " + unit + " trước";
        }

        return KpiMetric.builder()
                .current(current)
                .previous(previous)
                .changePct(Math.round(changePct * 10.0) / 10.0)
                .changeText(changeText)
                .trend(trend)
                .build();
    }

    private List<DailyRevenuePoint> buildDailyRevenue(LocalDateTime start, LocalDateTime end, LocalDate sDate, LocalDate eDate) {
        List<SalesOrderRepository.DailyRevenueAggregate> rows = salesOrderRepo.getDailyRevenue(start, end);
        Map<String, SalesOrderRepository.DailyRevenueAggregate> map = rows.stream()
                .collect(Collectors.toMap(SalesOrderRepository.DailyRevenueAggregate::getSaleDateStr, r -> r, (a, b) -> a));

        List<DailyRevenuePoint> result = new ArrayList<>();
        long daysBetween = java.time.temporal.ChronoUnit.DAYS.between(sDate, eDate);
        if (daysBetween <= 62) {
            LocalDate curr = sDate;
            while (!curr.isAfter(eDate)) {
                String dStr = curr.toString();
                SalesOrderRepository.DailyRevenueAggregate agg = map.get(dStr);
                result.add(DailyRevenuePoint.builder()
                        .dateStr(dStr)
                        .displayDate(curr.format(DISPLAY_DATE_FMT))
                        .orderCount(agg != null ? agg.getOrderCount() : 0L)
                        .revenue(agg != null ? agg.getTotalRevenue() : 0.0)
                        .build());
                curr = curr.plusDays(1);
            }
        } else {
            for (SalesOrderRepository.DailyRevenueAggregate r : rows) {
                LocalDate d = LocalDate.parse(r.getSaleDateStr());
                result.add(DailyRevenuePoint.builder()
                        .dateStr(r.getSaleDateStr())
                        .displayDate(d.format(DISPLAY_DATE_FMT))
                        .orderCount(r.getOrderCount())
                        .revenue(r.getTotalRevenue())
                        .build());
            }
        }
        return result;
    }

    private List<TopModelItem> buildTopModels(LocalDateTime start, LocalDateTime end) {
        List<SalesOrderRepository.GroupAggregate> rows = salesOrderRepo.getTopModels(start, end);
        List<TopModelItem> list = new ArrayList<>();
        int rank = 1;
        for (SalesOrderRepository.GroupAggregate r : rows) {
            if (rank > 10) break;
            double aov = r.getOrderCount() > 0 ? Math.round(r.getTotalRevenue() / r.getOrderCount()) : 0;
            list.add(TopModelItem.builder()
                    .rank(rank++)
                    .modelName(r.getGroupName())
                    .orderCount(r.getOrderCount())
                    .revenue(r.getTotalRevenue())
                    .aov(aov)
                    .build());
        }
        return list;
    }

    private List<SourceRevenueItem> buildRevenueBySourceFromRows(List<SalesOrderRepository.GroupAggregate> rows, long totalOrders) {
        List<SourceRevenueItem> list = new ArrayList<>();
        for (SalesOrderRepository.GroupAggregate r : rows) {
            long orderCount = r.getOrderCount() != null ? r.getOrderCount() : 0L;
            double aov = orderCount > 0 ? Math.round(r.getTotalRevenue() / orderCount) : 0;
            double share = totalOrders > 0 ? ((double) orderCount / totalOrders) * 100 : 0;
            list.add(SourceRevenueItem.builder()
                    .source(r.getGroupName())
                    .orderCount(orderCount)
                    .revenue(r.getTotalRevenue())
                    .aov(aov)
                    .sharePct(Math.round(share * 10.0) / 10.0)
                    .build());
        }
        return list;
    }

    private List<ChartSlice> buildBrandMix(LocalDateTime start, LocalDateTime end, double totalRevenue) {
        return buildSlices(salesOrderRepo.getBrandMix(start, end), totalRevenue, true);
    }

    private List<ChartSlice> buildSeriesMix(LocalDateTime start, LocalDateTime end, long totalOrders) {
        return buildSlices(salesOrderRepo.getSeriesMix(start, end), (double) totalOrders, false);
    }

    private List<ChartSlice> buildSegmentMix(LocalDateTime start, LocalDateTime end, double totalRevenue) {
        return buildSlices(salesOrderRepo.getSegmentMix(start, end), totalRevenue, true);
    }

    private List<ChartSlice> buildFirstSourceMix(LocalDateTime start, LocalDateTime end, long totalOrders) {
        return buildSlices(salesOrderRepo.getFirstSourceMix(start, end), (double) totalOrders, false);
    }

    private List<ChartSlice> buildInboxVsDirect(LocalDateTime start, LocalDateTime end, double totalRevenue) {
        return buildSlices(salesOrderRepo.getInboxTypeMix(start, end), totalRevenue, true);
    }

    private List<ChartSlice> buildCustomerTypeMix(LocalDateTime start, LocalDateTime end, long totalOrders) {
        return buildSlices(salesOrderRepo.getCustomerTypeMix(start, end), (double) totalOrders, false);
    }

    private List<ChartSlice> buildStudentMix(LocalDateTime start, LocalDateTime end, long totalOrders) {
        return buildSlices(salesOrderRepo.getStudentMix(start, end), (double) totalOrders, false);
    }

    private List<ChartSlice> buildCategoryMix(LocalDateTime start, LocalDateTime end, double totalRevenue) {
        return buildSlices(salesOrderRepo.getCategoryMix(start, end), totalRevenue, true);
    }

    private List<ChartSlice> buildSlices(List<SalesOrderRepository.GroupAggregate> rows, double total, boolean useRevenue) {
        Map<String, ChartSlice> map = new LinkedHashMap<>();
        for (SalesOrderRepository.GroupAggregate r : rows) {
            String name = (r.getGroupName() == null || r.getGroupName().isBlank()) ? "Chưa rõ" : r.getGroupName().trim();
            double val = useRevenue ? r.getTotalRevenue() : (double) r.getOrderCount();
            long count = r.getOrderCount();

            if (map.containsKey(name)) {
                ChartSlice existing = map.get(name);
                double newVal = existing.getValue() + val;
                long newCount = existing.getCount() + count;
                double newPct = total > 0 ? (newVal / total) * 100 : 0;
                map.put(name, ChartSlice.builder()
                        .name(name)
                        .value(newVal)
                        .count(newCount)
                        .percentage(Math.round(newPct * 10.0) / 10.0)
                        .build());
            } else {
                double pct = total > 0 ? (val / total) * 100 : 0;
                map.put(name, ChartSlice.builder()
                        .name(name)
                        .value(val)
                        .count(count)
                        .percentage(Math.round(pct * 10.0) / 10.0)
                        .build());
            }
        }
        return new ArrayList<>(map.values());
    }

    private record KpiData(
            long totalOrders,
            double netRevenue,
            double grossRevenue,
            double totalDiscount,
            long firstTimeCustomers,
            long returningCustomers,
            long studentOrders,
            long soldMachineCount
    ) {}

    private KpiData parseKpiRow(Object[] row) {
        if (row == null || row.length == 0 || row[0] == null) {
            return new KpiData(0, 0, 0, 0, 0, 0, 0, 0);
        }
        Object[] cols = (row[0] instanceof Object[]) ? (Object[]) row[0] : row;
        long totalOrders = cols.length > 0 && cols[0] != null ? ((Number) cols[0]).longValue() : 0L;
        double netRev = cols.length > 1 && cols[1] != null ? ((Number) cols[1]).doubleValue() : 0.0;
        double grossRev = cols.length > 2 && cols[2] != null ? ((Number) cols[2]).doubleValue() : 0.0;
        double disc = cols.length > 3 && cols[3] != null ? ((Number) cols[3]).doubleValue() : 0.0;
        long firstTime = cols.length > 4 && cols[4] != null ? ((Number) cols[4]).longValue() : 0L;
        long returning = cols.length > 5 && cols[5] != null ? ((Number) cols[5]).longValue() : 0L;
        long student = cols.length > 6 && cols[6] != null ? ((Number) cols[6]).longValue() : 0L;
        long soldMachineCount = cols.length > 7 && cols[7] != null ? ((Number) cols[7]).longValue() : totalOrders;

        return new KpiData(totalOrders, netRev, grossRev, disc, firstTime, returning, student, soldMachineCount);
    }

    private record PeriodWindow(
            LocalDate startDate,
            LocalDate endDate,
            LocalDate prevStartDate,
            LocalDate prevEndDate,
            String periodLabel,
            String prevPeriodLabel,
            String periodUnit
    ) {}

    private PeriodWindow resolvePeriodWindow(String preset, LocalDate customFrom, LocalDate customTo) {
        LocalDate today = LocalDate.now();
        String p = preset != null ? preset.toUpperCase(Locale.ROOT) : "THIS_MONTH";

        LocalDate start;
        LocalDate end;
        LocalDate prevStart;
        LocalDate prevEnd;
        String label;
        String prevLabel;
        String unit = "tháng";

        switch (p) {
            case "TODAY" -> {
                start = today;
                end = today;
                prevStart = today.minusDays(1);
                prevEnd = today.minusDays(1);
                label = "Hôm nay (" + today.format(DISPLAY_DATE_FMT) + ")";
                prevLabel = "Hôm qua";
                unit = "ngày";
            }
            case "YESTERDAY" -> {
                LocalDate yesterday = today.minusDays(1);
                start = yesterday;
                end = yesterday;
                prevStart = today.minusDays(2);
                prevEnd = today.minusDays(2);
                label = "Hôm qua (" + yesterday.format(DISPLAY_DATE_FMT) + ")";
                prevLabel = "Hôm kia";
                unit = "ngày";
            }
            case "THIS_WEEK" -> {
                start = today.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY));
                end = today.with(TemporalAdjusters.nextOrSame(DayOfWeek.SUNDAY));
                prevStart = start.minusWeeks(1);
                prevEnd = end.minusWeeks(1);
                label = "Tuần này (" + start.format(DISPLAY_DATE_FMT) + " - " + end.format(DISPLAY_DATE_FMT) + ")";
                prevLabel = "Tuần trước (" + prevStart.format(DISPLAY_DATE_FMT) + " - " + prevEnd.format(DISPLAY_DATE_FMT) + ")";
                unit = "tuần";
            }
            case "LAST_WEEK" -> {
                LocalDate lastMonday = today.minusWeeks(1).with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY));
                start = lastMonday;
                end = lastMonday.with(TemporalAdjusters.nextOrSame(DayOfWeek.SUNDAY));
                prevStart = start.minusWeeks(1);
                prevEnd = end.minusWeeks(1);
                label = "Tuần trước (" + start.format(DISPLAY_DATE_FMT) + " - " + end.format(DISPLAY_DATE_FMT) + ")";
                prevLabel = "Tuần trước đó (" + prevStart.format(DISPLAY_DATE_FMT) + " - " + prevEnd.format(DISPLAY_DATE_FMT) + ")";
                unit = "tuần";
            }
            case "LAST_MONTH" -> {
                LocalDate lastMonth = today.minusMonths(1);
                start = lastMonth.with(TemporalAdjusters.firstDayOfMonth());
                end = lastMonth.with(TemporalAdjusters.lastDayOfMonth());
                LocalDate monthBefore = today.minusMonths(2);
                prevStart = monthBefore.with(TemporalAdjusters.firstDayOfMonth());
                prevEnd = monthBefore.with(TemporalAdjusters.lastDayOfMonth());
                label = "Tháng trước (" + start.getMonthValue() + "/" + start.getYear() + ")";
                prevLabel = "Tháng " + prevStart.getMonthValue() + "/" + prevStart.getYear();
                unit = "tháng";
            }
            case "ALL_TIME" -> {
                start = LocalDate.of(2026, 1, 1);
                end = today.plusDays(1);
                prevStart = start.minusYears(1);
                prevEnd = start.minusDays(1);
                label = "Toàn thời gian";
                prevLabel = "Kỳ trước";
                unit = "kỳ";
            }
            case "CUSTOM" -> {
                start = (customFrom != null) ? customFrom : today.with(TemporalAdjusters.firstDayOfMonth());
                end = (customTo != null) ? customTo : today;
                long len = java.time.temporal.ChronoUnit.DAYS.between(start, end) + 1;
                prevEnd = start.minusDays(1);
                prevStart = prevEnd.minusDays(len - 1);
                label = start.format(DISPLAY_DATE_FMT) + " - " + end.format(DISPLAY_DATE_FMT);
                prevLabel = prevStart.format(DISPLAY_DATE_FMT) + " - " + prevEnd.format(DISPLAY_DATE_FMT);
                unit = "kỳ";
            }
            case "THIS_MONTH" -> {
                start = today.with(TemporalAdjusters.firstDayOfMonth());
                end = today.with(TemporalAdjusters.lastDayOfMonth());
                LocalDate lastMonth = today.minusMonths(1);
                prevStart = lastMonth.with(TemporalAdjusters.firstDayOfMonth());
                prevEnd = lastMonth.with(TemporalAdjusters.lastDayOfMonth());
                label = "Tháng này (" + start.getMonthValue() + "/" + start.getYear() + ")";
                prevLabel = "Tháng trước (" + prevStart.getMonthValue() + "/" + prevStart.getYear() + ")";
                unit = "tháng";
            }
            default -> {
                start = today.with(TemporalAdjusters.firstDayOfMonth());
                end = today.with(TemporalAdjusters.lastDayOfMonth());
                LocalDate lastMonth = today.minusMonths(1);
                prevStart = lastMonth.with(TemporalAdjusters.firstDayOfMonth());
                prevEnd = lastMonth.with(TemporalAdjusters.lastDayOfMonth());
                label = "Tháng này (" + start.getMonthValue() + "/" + start.getYear() + ")";
                prevLabel = "Tháng trước (" + prevStart.getMonthValue() + "/" + prevStart.getYear() + ")";
                unit = "tháng";
            }
        }

        return new PeriodWindow(start, end, prevStart, prevEnd, label, prevLabel, unit);
    }

    @Transactional(readOnly = true)
    public org.springframework.core.io.ByteArrayResource generateSalesReportExcel(String preset, LocalDate customFrom, LocalDate customTo) {
        return generateSalesReportExcel(preset, customFrom, customTo, null, null, null, null);
    }

    /**
     * Xuất TOÀN BỘ đơn hàng hoàn tất trong kỳ ra Excel, cho phép lọc ngành hàng / hình thức bán / nhân viên và chọn cột.
     *
     * @param category     MACHINE | ACCESSORY | PART | REPAIR (rỗng = tất cả)
     * @param shipping     SHIP | STORE (rỗng = tất cả)
     * @param salesperson  tên nhân viên bán (rỗng = tất cả, so khớp không phân biệt hoa thường)
     */
    @Transactional(readOnly = true)
    public org.springframework.core.io.ByteArrayResource generateSalesReportExcel(String preset, LocalDate customFrom, LocalDate customTo,
                                                                                String category, String shipping, String salesperson,
                                                                                String columns) {
        com.qkshop.tonkho.core.export.ExcelExportHelper.validateRange(customFrom, customTo);
        PeriodWindow window = resolvePeriodWindow(preset, customFrom, customTo);
        LocalDateTime currentStart = window.startDate.atStartOfDay();
        LocalDateTime currentEnd = window.endDate.atTime(23, 59, 59, 999999999);

        String cat = category == null ? "" : category.trim().toUpperCase(java.util.Locale.ROOT);
        String ship = shipping == null ? "" : shipping.trim().toUpperCase(java.util.Locale.ROOT);
        String staff = salesperson == null ? "" : salesperson.trim();

        List<SalesOrder> orders = salesOrderRepo.findCompletedOrdersInPeriod(currentStart, currentEnd).stream()
                .filter(o -> cat.isEmpty() || cat.equals(categoryCode(o)))
                .filter(o -> ship.isEmpty() || ("SHIP".equals(ship) == Boolean.TRUE.equals(o.getIsShipping())))
                .filter(o -> staff.isEmpty() || staff.equalsIgnoreCase(o.getSalesperson() == null ? "" : o.getSalesperson().trim()))
                .toList();
        log.info("[SALES_REPORT] Xuất Excel {} đơn hàng ({} -> {})", orders.size(), window.startDate, window.endDate);
        return com.qkshop.tonkho.core.export.ExcelExportHelper.build("Bao_Cao_Doanh_So", SALES_COLUMNS, columns, orders, true);
    }

    private static String categoryCode(SalesOrder o) {
        String c = o.getOrderCategory() == null ? "" : o.getOrderCategory().toUpperCase(java.util.Locale.ROOT);
        return switch (c) {
            case "ACCESSORY", "PART", "REPAIR" -> c;
            default -> "MACHINE";
        };
    }

    private static final java.util.Map<String, String> CATEGORY_LABELS = java.util.Map.of(
            "MACHINE", "Máy móc", "ACCESSORY", "Phụ kiện", "PART", "Linh kiện", "REPAIR", "Dịch vụ sửa chữa");

    private static final List<com.qkshop.tonkho.core.export.ExcelColumn<SalesOrder>> SALES_COLUMNS = List.of(
            com.qkshop.tonkho.core.export.ExcelColumn.text("transactionId", "Mã đơn hàng", 18, SalesOrder::getTransactionId),
            com.qkshop.tonkho.core.export.ExcelColumn.dateTime("saleDate", "Ngày bán / Giao", SalesOrder::getSaleDate),
            com.qkshop.tonkho.core.export.ExcelColumn.text("customerName", "Tên khách hàng", 24,
                    o -> o.getCustomerName() != null ? o.getCustomerName() : "Khách vãng lai"),
            com.qkshop.tonkho.core.export.ExcelColumn.text("customerPhone", "Số điện thoại", 15, SalesOrder::getCustomerPhone),
            com.qkshop.tonkho.core.export.ExcelColumn.text("customerType", "Phân loại khách", 16, SalesOrder::getCustomerType),
            com.qkshop.tonkho.core.export.ExcelColumn.text("category", "Ngành hàng", 16, o -> CATEGORY_LABELS.get(categoryCode(o))),
            com.qkshop.tonkho.core.export.ExcelColumn.text("productName", "Tên sản phẩm / Dòng máy", 34,
                    o -> o.getProductName() != null ? o.getProductName() : o.getModelName()),
            com.qkshop.tonkho.core.export.ExcelColumn.text("serialKeys", "Số Serial", 20, SalesOrder::getSerialKeys),
            com.qkshop.tonkho.core.export.ExcelColumn.text("configSummary", "Cấu hình chi tiết", 40, SalesOrder::getConfigSummary),
            com.qkshop.tonkho.core.export.ExcelColumn.text("warrantyPeriod", "Gói bảo hành", 14, SalesOrder::getWarrantyPeriod),
            com.qkshop.tonkho.core.export.ExcelColumn.date("warrantyExpiry", "Hạn bảo hành", SalesOrder::getWarrantyExpiry),
            com.qkshop.tonkho.core.export.ExcelColumn.text("shipping", "Hình thức bán", 20, o -> Boolean.TRUE.equals(o.getIsShipping())
                    ? "Đơn ship xa" + (Boolean.TRUE.equals(o.getIsDelivered()) ? " (Đã nhận)" : " (Chờ giao)")
                    : "Tại cửa hàng"),
            com.qkshop.tonkho.core.export.ExcelColumn.money("grossRevenue", "Đơn giá niêm yết (VNĐ)",
                    o -> o.getGrossRevenue() != null ? o.getGrossRevenue() : java.math.BigDecimal.ZERO),
            com.qkshop.tonkho.core.export.ExcelColumn.money("discount", "Chiết khấu (VNĐ)",
                    o -> o.getDiscount() != null ? o.getDiscount() : java.math.BigDecimal.ZERO),
            com.qkshop.tonkho.core.export.ExcelColumn.money("netRevenue", "Thực thu (VNĐ)",
                    o -> o.getNetRevenue() != null ? o.getNetRevenue() : java.math.BigDecimal.ZERO),
            com.qkshop.tonkho.core.export.ExcelColumn.text("salesperson", "Nhân viên bán", 18, SalesOrder::getSalesperson),
            com.qkshop.tonkho.core.export.ExcelColumn.text("source", "Nguồn chốt", 16,
                    o -> o.getNormalizedSource() != null ? o.getNormalizedSource() : o.getLastSource())
    );
}
