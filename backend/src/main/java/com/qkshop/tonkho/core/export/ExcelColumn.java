package com.qkshop.tonkho.core.export;

import java.util.function.Function;

/**
 * Định nghĩa 1 cột trong file Excel xuất ra.
 *
 * @param key       mã cột (frontend gửi lên trong tham số {@code columns})
 * @param header    tiêu đề cột tiếng Việt
 * @param width     độ rộng cột (đơn vị ký tự)
 * @param type      kiểu dữ liệu để định dạng ô
 * @param extractor hàm lấy giá trị từ bản ghi
 */
public record ExcelColumn<T>(String key, String header, int width, Type type, Function<T, Object> extractor) {

    public enum Type { TEXT, NUMBER, MONEY, DATE, DATETIME }

    public static <T> ExcelColumn<T> text(String key, String header, int width, Function<T, Object> extractor) {
        return new ExcelColumn<>(key, header, width, Type.TEXT, extractor);
    }

    public static <T> ExcelColumn<T> number(String key, String header, Function<T, Object> extractor) {
        return new ExcelColumn<>(key, header, 12, Type.NUMBER, extractor);
    }

    public static <T> ExcelColumn<T> money(String key, String header, Function<T, Object> extractor) {
        return new ExcelColumn<>(key, header, 18, Type.MONEY, extractor);
    }

    public static <T> ExcelColumn<T> date(String key, String header, Function<T, Object> extractor) {
        return new ExcelColumn<>(key, header, 14, Type.DATE, extractor);
    }

    public static <T> ExcelColumn<T> dateTime(String key, String header, Function<T, Object> extractor) {
        return new ExcelColumn<>(key, header, 18, Type.DATETIME, extractor);
    }
}
