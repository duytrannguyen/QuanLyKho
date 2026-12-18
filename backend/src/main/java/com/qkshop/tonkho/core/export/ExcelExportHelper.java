package com.qkshop.tonkho.core.export;

import org.apache.poi.ss.usermodel.*;
import org.apache.poi.ss.util.CellRangeAddress;
import org.apache.poi.xssf.streaming.SXSSFSheet;
import org.apache.poi.xssf.streaming.SXSSFWorkbook;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.math.BigDecimal;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.time.temporal.TemporalAccessor;
import java.util.*;
import java.util.stream.Collectors;

/**
 * Tiện ích dùng chung để xuất danh sách bản ghi ra file Excel (.xlsx),
 * hỗ trợ chọn cột, lọc theo khoảng thời gian và giới hạn số dòng an toàn.
 */
public final class ExcelExportHelper {

    /** Số dòng tối đa mỗi file để tránh tràn bộ nhớ. */
    public static final int MAX_ROWS = 50_000;

    private static final DateTimeFormatter FILE_DATE = DateTimeFormatter.ofPattern("yyyyMMdd_HHmm");

    private ExcelExportHelper() {
    }

    /** Lọc danh mục cột theo chuỗi key phân tách bởi dấu phẩy, giữ thứ tự của danh mục. Rỗng = tất cả. */
    public static <T> List<ExcelColumn<T>> selectColumns(List<ExcelColumn<T>> catalog, String columnsCsv) {
        if (columnsCsv == null || columnsCsv.isBlank()) {
            return catalog;
        }
        Set<String> keys = Arrays.stream(columnsCsv.split(","))
                .map(String::trim)
                .filter(s -> !s.isEmpty())
                .collect(Collectors.toSet());
        List<ExcelColumn<T>> selected = catalog.stream().filter(c -> keys.contains(c.key())).toList();
        if (selected.isEmpty()) {
            throw new IllegalArgumentException("Không có cột hợp lệ nào được chọn để xuất Excel");
        }
        return selected;
    }

    /** Kiểm tra khoảng thời gian hợp lệ. */
    public static void validateRange(LocalDate from, LocalDate to) {
        if (from != null && to != null && from.isAfter(to)) {
            throw new IllegalArgumentException("Ngày bắt đầu không được lớn hơn ngày kết thúc");
        }
    }

    /** Kiểm tra giá trị ngày/giờ có nằm trong [from, to] hay không (null = không giới hạn). */
    public static boolean inRange(TemporalAccessor value, LocalDate from, LocalDate to) {
        if (from == null && to == null) {
            return true;
        }
        if (value == null) {
            return false;
        }
        LocalDate d = value instanceof LocalDateTime ldt ? ldt.toLocalDate() : LocalDate.from(value);
        return (from == null || !d.isBefore(from)) && (to == null || !d.isAfter(to));
    }

    /** Tạo file Excel: cột STT luôn đứng đầu, sau đó là các cột được chọn. */
    public static <T> ByteArrayResource build(String sheetName, List<ExcelColumn<T>> catalog,
                                              String columnsCsv, List<T> rows) {
        return build(sheetName, catalog, columnsCsv, rows, false);
    }

    /**
     * Tạo file Excel, tùy chọn thêm dòng TỔNG CỘNG cuối bảng (cộng dồn các cột tiền).
     */
    public static <T> ByteArrayResource build(String sheetName, List<ExcelColumn<T>> catalog,
                                              String columnsCsv, List<T> rows, boolean totalRow) {
        List<ExcelColumn<T>> columns = selectColumns(catalog, columnsCsv);
        List<T> data = rows == null ? List.of() : rows;
        if (data.size() > MAX_ROWS) {
            throw new IllegalArgumentException("Dữ liệu vượt quá " + MAX_ROWS
                    + " dòng. Vui lòng thu hẹp bộ lọc hoặc khoảng thời gian.");
        }

        try (SXSSFWorkbook wb = new SXSSFWorkbook(200);
             ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            SXSSFSheet sheet = wb.createSheet(sheetName);
            Map<ExcelColumn.Type, CellStyle> styles = createStyles(wb);

            Row header = sheet.createRow(0);
            writeHeader(header, 0, "STT", styles.get(null));
            sheet.setColumnWidth(0, 6 * 256);
            for (int i = 0; i < columns.size(); i++) {
                writeHeader(header, i + 1, columns.get(i).header(), styles.get(null));
                sheet.setColumnWidth(i + 1, Math.min(columns.get(i).width(), 80) * 256);
            }

            double[] sums = new double[columns.size()];
            for (int r = 0; r < data.size(); r++) {
                T item = data.get(r);
                Row row = sheet.createRow(r + 1);
                row.createCell(0).setCellValue(r + 1);
                for (int c = 0; c < columns.size(); c++) {
                    ExcelColumn<T> col = columns.get(c);
                    Object value;
                    try {
                        value = col.extractor().apply(item);
                    } catch (RuntimeException ex) {
                        value = null;
                    }
                    writeCell(row.createCell(c + 1), value, col.type(), styles);
                    if (col.type() == ExcelColumn.Type.MONEY && value instanceof Number n) {
                        sums[c] += n.doubleValue();
                    }
                }
            }

            if (totalRow && !data.isEmpty()) {
                Row total = sheet.createRow(data.size() + 1);
                CellStyle bold = styles.get(ExcelColumn.Type.TEXT);
                Cell label = total.createCell(0);
                label.setCellValue("TỔNG CỘNG (" + data.size() + " dòng)");
                label.setCellStyle(bold);
                for (int c = 0; c < columns.size(); c++) {
                    if (columns.get(c).type() == ExcelColumn.Type.MONEY) {
                        Cell cell = total.createCell(c + 1);
                        cell.setCellValue(sums[c]);
                        cell.setCellStyle(styles.get(ExcelColumn.Type.NUMBER));
                    }
                }
            }

            sheet.createFreezePane(0, 1);
            sheet.setAutoFilter(new CellRangeAddress(0, Math.max(data.size(), 1), 0, columns.size()));
            wb.write(out);
            wb.dispose();
            return new ByteArrayResource(out.toByteArray());
        } catch (IOException e) {
            throw new IllegalStateException("Lỗi tạo file Excel: " + e.getMessage(), e);
        }
    }

    /** Đóng gói file thành ResponseEntity tải xuống, tên file kèm thời điểm xuất. */
    public static ResponseEntity<Resource> toResponse(ByteArrayResource resource, String filePrefix) {
        String fileName = filePrefix + "_" + LocalDateTime.now().format(FILE_DATE) + ".xlsx";
        String encoded = URLEncoder.encode(fileName, StandardCharsets.UTF_8).replace("+", "%20");
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION,
                        "attachment; filename=\"" + fileName + "\"; filename*=UTF-8''" + encoded)
                .header(HttpHeaders.ACCESS_CONTROL_EXPOSE_HEADERS, HttpHeaders.CONTENT_DISPOSITION)
                .contentType(MediaType.parseMediaType(
                        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"))
                .contentLength(resource.contentLength())
                .body(resource);
    }

    private static void writeHeader(Row row, int idx, String text, CellStyle style) {
        Cell cell = row.createCell(idx);
        cell.setCellValue(text);
        cell.setCellStyle(style);
    }

    private static void writeCell(Cell cell, Object value, ExcelColumn.Type type, Map<ExcelColumn.Type, CellStyle> styles) {
        if (value == null) {
            cell.setBlank();
            return;
        }
        CellStyle style = (type == ExcelColumn.Type.TEXT || type == ExcelColumn.Type.NUMBER) ? null : styles.get(type);
        if (style != null) {
            cell.setCellStyle(style);
        }
        if (value instanceof LocalDateTime ldt) {
            cell.setCellValue(ldt);
        } else if (value instanceof LocalDate ld) {
            cell.setCellValue(ld);
        } else if (value instanceof BigDecimal bd) {
            cell.setCellValue(bd.doubleValue());
        } else if (value instanceof Number n) {
            cell.setCellValue(n.doubleValue());
        } else if (value instanceof Boolean b) {
            cell.setCellValue(b ? "Có" : "Không");
        } else {
            cell.setCellValue(value.toString());
        }
    }

    private static Map<ExcelColumn.Type, CellStyle> createStyles(Workbook wb) {
        Map<ExcelColumn.Type, CellStyle> map = new HashMap<>();
        DataFormat df = wb.createDataFormat();

        CellStyle header = wb.createCellStyle();
        Font font = wb.createFont();
        font.setBold(true);
        font.setColor(IndexedColors.WHITE.getIndex());
        header.setFont(font);
        header.setFillForegroundColor(IndexedColors.DARK_BLUE.getIndex());
        header.setFillPattern(FillPatternType.SOLID_FOREGROUND);
        header.setAlignment(HorizontalAlignment.CENTER);
        header.setVerticalAlignment(VerticalAlignment.CENTER);
        header.setWrapText(true);
        map.put(null, header);

        CellStyle money = wb.createCellStyle();
        money.setDataFormat(df.getFormat("#,##0"));
        map.put(ExcelColumn.Type.MONEY, money);

        // Kiểu in đậm cho dòng tổng cộng (key TEXT = nhãn, NUMBER = số tiền; không áp cho ô dữ liệu thường)
        Font boldFont = wb.createFont();
        boldFont.setBold(true);
        CellStyle boldText = wb.createCellStyle();
        boldText.setFont(boldFont);
        map.put(ExcelColumn.Type.TEXT, boldText);
        CellStyle boldMoney = wb.createCellStyle();
        boldMoney.setFont(boldFont);
        boldMoney.setDataFormat(df.getFormat("#,##0"));
        map.put(ExcelColumn.Type.NUMBER, boldMoney);

        CellStyle date = wb.createCellStyle();
        date.setDataFormat(df.getFormat("dd/mm/yyyy"));
        map.put(ExcelColumn.Type.DATE, date);

        CellStyle dateTime = wb.createCellStyle();
        dateTime.setDataFormat(df.getFormat("dd/mm/yyyy hh:mm"));
        map.put(ExcelColumn.Type.DATETIME, dateTime);
        return map;
    }
}
