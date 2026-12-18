package com.qkshop.tonkho.core.export;

import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.ByteArrayResource;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class ExcelExportHelperTest {

    record Item(String name, BigDecimal price, LocalDateTime at) {
    }

    private static final List<ExcelColumn<Item>> CATALOG = List.of(
            ExcelColumn.text("name", "Tên", 20, Item::name),
            ExcelColumn.money("price", "Giá", Item::price),
            ExcelColumn.dateTime("at", "Thời gian", Item::at));

    private static Sheet read(ByteArrayResource res) throws Exception {
        return new XSSFWorkbook(res.getInputStream()).getSheetAt(0);
    }

    @Test
    @DisplayName("Xuất toàn bộ dòng, cột trống = tất cả cột, có STT")
    void exportsAllRowsAndColumns() throws Exception {
        List<Item> rows = new ArrayList<>();
        for (int i = 0; i < 1234; i++) {
            rows.add(new Item("May " + i, BigDecimal.valueOf(1000), LocalDateTime.now()));
        }
        Sheet sheet = read(ExcelExportHelper.build("Test", CATALOG, "", rows));
        assertEquals(1234, sheet.getLastRowNum());
        Row header = sheet.getRow(0);
        assertEquals("STT", header.getCell(0).getStringCellValue());
        assertEquals("Thời gian", header.getCell(3).getStringCellValue());
    }

    @Test
    @DisplayName("Chỉ xuất các cột được chọn, giữ thứ tự danh mục; có dòng tổng cộng")
    void exportsSelectedColumnsWithTotal() throws Exception {
        List<Item> rows = List.of(new Item("A", BigDecimal.valueOf(100), null), new Item("B", BigDecimal.valueOf(250), null));
        Sheet sheet = read(ExcelExportHelper.build("Test", CATALOG, "price,name", rows, true));
        Row header = sheet.getRow(0);
        assertEquals("Tên", header.getCell(1).getStringCellValue());
        assertEquals("Giá", header.getCell(2).getStringCellValue());
        assertNull(header.getCell(3));
        assertEquals(350d, sheet.getRow(3).getCell(2).getNumericCellValue());
    }

    @Test
    @DisplayName("Báo lỗi khi cột không hợp lệ hoặc khoảng ngày sai")
    void rejectsInvalidInput() {
        assertThrows(IllegalArgumentException.class,
                () -> ExcelExportHelper.build("Test", CATALOG, "unknown", List.<Item>of()));
        assertThrows(IllegalArgumentException.class,
                () -> ExcelExportHelper.validateRange(LocalDate.of(2026, 2, 1), LocalDate.of(2026, 1, 1)));
    }

    @Test
    @DisplayName("Lọc khoảng ngày bao gồm cả hai đầu mút")
    void inRangeInclusive() {
        LocalDate from = LocalDate.of(2026, 1, 1);
        LocalDate to = LocalDate.of(2026, 1, 31);
        assertTrue(ExcelExportHelper.inRange(LocalDateTime.of(2026, 1, 31, 23, 59), from, to));
        assertTrue(ExcelExportHelper.inRange(LocalDate.of(2026, 1, 1), from, to));
        assertFalse(ExcelExportHelper.inRange(LocalDate.of(2026, 2, 1), from, to));
        assertFalse(ExcelExportHelper.inRange(null, from, to));
        assertTrue(ExcelExportHelper.inRange(null, null, null));
    }
}
