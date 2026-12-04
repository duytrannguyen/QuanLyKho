package com.qkshop.tonkho;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;

import java.io.BufferedReader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.List;

@SpringBootApplication
@EnableScheduling
public class TonKhoApplication {

    public static void main(String[] args) {
        loadDotEnv();
        SpringApplication.run(TonKhoApplication.class, args);
    }

    /**
     * Tự động đọc và nạp tất cả các biến cấu hình từ file .env ở thư mục gốc dự án
     * vào System Properties nếu chưa được thiết lập qua biến môi trường hệ điều hành.
     */
    private static void loadDotEnv() {
        List<Path> candidates = List.of(
                Paths.get(".env"),
                Paths.get("..", ".env")
        );
        for (Path path : candidates) {
            if (Files.isRegularFile(path)) {
                try (BufferedReader reader = Files.newBufferedReader(path, StandardCharsets.UTF_8)) {
                    String line;
                    while ((line = reader.readLine()) != null) {
                        String trimmed = line.trim();
                        if (trimmed.isEmpty() || trimmed.startsWith("#")) {
                            continue;
                        }
                        int eqIdx = trimmed.indexOf('=');
                        if (eqIdx <= 0) {
                            continue;
                        }
                        String key = trimmed.substring(0, eqIdx).trim();
                        String value = trimmed.substring(eqIdx + 1).trim();
                        if ((value.startsWith("\"") && value.endsWith("\""))
                                || (value.startsWith("'") && value.endsWith("'"))) {
                            value = value.substring(1, value.length() - 1);
                        }
                        if (System.getenv(key) == null && System.getProperty(key) == null) {
                            System.setProperty(key, value);
                        }
                    }
                    break;
                } catch (Exception ignored) {
                }
            }
        }
    }
}
