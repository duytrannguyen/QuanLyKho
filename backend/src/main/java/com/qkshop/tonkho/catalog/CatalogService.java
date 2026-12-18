package com.qkshop.tonkho.catalog;

import com.qkshop.tonkho.sale.SalesConfigRepository;
import com.qkshop.tonkho.sale.SalesConfig;
import com.qkshop.tonkho.core.enums.SegmentCode;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.Optional;
import java.util.UUID;

/**
 * Service quản lý danh mục (Brand, ModelLine, Platform, Variant, Config).
 * Sử dụng pattern findOrCreate để đảm bảo luôn có khóa chuẩn.
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class CatalogService {

    private static final java.util.regex.Pattern CLEAN_MODEL_PATTERN =
            java.util.regex.Pattern.compile("(?i) (core|ryzen|ram|ssd|intel|amd|/|- \\d{4})");
    private static final java.util.regex.Pattern INTEL_CORE_PATTERN =
            java.util.regex.Pattern.compile("(?i)^(?:intel(?:\\(r\\)|®)?\\s+)?core(?:\\(tm\\)|™)?\\s*(.*)$");
    private static final java.util.regex.Pattern CORE_I_SERIES_PATTERN =
            java.util.regex.Pattern.compile("(?i)^i([3579])(?:\\s*-\\s*|\\s+)?(.*)$");
    private static final java.util.regex.Pattern CORE_ULTRA_PATTERN =
            java.util.regex.Pattern.compile("(?i)^ultra\\s*(.*)$");
    private static final java.util.regex.Pattern AMD_RYZEN_PATTERN =
            java.util.regex.Pattern.compile("(?i)^(?:amd\\s+)?ryzen(?:\\(tm\\)|™)?\\s*(.*)$");
    private static final java.util.regex.Pattern RYZEN_TIER_PATTERN =
            java.util.regex.Pattern.compile("(?i)^([3579])(.*)$");

    private final BrandRepository brandRepo;
    private final ModelLineRepository modelLineRepo;
    private final PlatformRepository platformRepo;
    private final VariantV2Repository variantRepo;
    private final SalesConfigRepository configRepo;

    private String appendConfigPart(String base, String part) {
        if (part == null || part.trim().isEmpty()) return base;
        String p = part.trim();
        if (p.equalsIgnoreCase("N/A") || p.equalsIgnoreCase("NA") || p.equalsIgnoreCase("ONBOARD")
                || p.equalsIgnoreCase("CHƯA GHI NHẬN") || p.equalsIgnoreCase("CHƯA RÕ")) {
            return base;
        }

        String normalizedBase = base.toLowerCase().replaceAll("\\s+", "");
        String normalizedPart = p.toLowerCase().replaceAll("\\s+", "");

        if (normalizedBase.contains(normalizedPart)) return base;
        return base + " | " + p;
    }

    private String buildPlatformDisplayName(Brand brandObj, ModelLine mlObj, String rawPlatformCode) {
        String brandName = brandObj != null && brandObj.getBrandName() != null ? brandObj.getBrandName().trim() : "";
        String modelLineName = mlObj != null && mlObj.getModelLineName() != null ? mlObj.getModelLineName().trim() : "";
        String code = rawPlatformCode != null ? rawPlatformCode.trim() : "";

        // Loại bỏ tiền tố hãng bị lặp (ví dụ "Acer Acer Nitro 5" -> "Acer Nitro 5")
        if (!brandName.isEmpty()) {
            String dupBrandPattern = "(?i)^(" + java.util.regex.Pattern.quote(brandName) + "\\s+)+";
            code = code.replaceAll(dupBrandPattern, brandName + " ").trim();
            modelLineName = modelLineName.replaceAll(dupBrandPattern, brandName + " ").trim();
        }

        String prefix = modelLineName;
        if (!brandName.isEmpty() && !modelLineName.toLowerCase().startsWith(brandName.toLowerCase())) {
            prefix = (brandName + " " + modelLineName).trim();
        }

        String displayName = code.isEmpty() ? prefix : code;
        String lowerDisplay = displayName.toLowerCase();
        if (!brandName.isEmpty() && !lowerDisplay.contains(brandName.toLowerCase())
                && !modelLineName.isEmpty() && !lowerDisplay.contains(modelLineName.toLowerCase())) {
            displayName = (prefix + " " + displayName).trim();
        } else if (!brandName.isEmpty() && !lowerDisplay.contains(brandName.toLowerCase())) {
            displayName = (brandName + " " + displayName).trim();
        }

        if (!brandName.isEmpty()) {
            String dupBrandPattern = "(?i)^(" + java.util.regex.Pattern.quote(brandName) + "\\s+)+";
            displayName = displayName.replaceAll(dupBrandPattern, brandName + " ").trim();
        }
        if (displayName.length() > 200) {
            displayName = displayName.substring(0, 200);
        }
        return displayName;
    }

    /**
     * Trả về nhãn hiển thị trạng thái cảm ứng thống nhất.
     */
    public static String formatTouchLabel(String touchFlag) {
        return "YES".equalsIgnoreCase(touchFlag) ? "Cảm ứng" : "Không cảm ứng";
    }

    /**
     * Đảm bảo chuỗi tên cấu hình luôn hiển thị rõ thông số "Cảm ứng" hoặc "Không cảm ứng"
     * (kể cả với các bản ghi cũ chưa lưu nhãn này trong displayName).
     */
    public static String ensureTouchInDisplayName(SalesConfig cfg) {
        if (cfg == null) {
            return null;
        }
        VariantV2 variant = cfg.getVariant();
        if (variant == null) {
            return cfg.getDisplayName();
        }
        return ensureTouchInDisplayName(
                cfg.getDisplayName(),
                variant.getTouchFlag(),
                variant.getScreenSize(),
                cfg.getRamCode(),
                cfg.getSsdCode()
        );
    }

    public static String ensureTouchInDisplayName(
            String displayName,
            String touchFlag,
            String screenSize,
            String ramCode,
            String ssdCode) {
        if (displayName == null || displayName.isBlank() || touchFlag == null || touchFlag.isBlank()) {
            return displayName;
        }
        if (displayName.toLowerCase().replaceAll("\\s+", "").contains("cảmứng")) {
            return displayName;
        }

        String touchLabel = formatTouchLabel(touchFlag);
        String[] rawParts = displayName.split("\\s*\\|\\s*");
        java.util.List<String> parts = new java.util.ArrayList<>();
        for (String p : rawParts) {
            String trimmed = p.trim();
            if (!trimmed.isEmpty()) {
                parts.add(trimmed);
            }
        }
        if (parts.isEmpty()) {
            return touchLabel;
        }

        int insertIndex = parts.size();
        String[] anchors = {screenSize, ramCode, ssdCode};
        for (String anchor : anchors) {
            if (anchor == null || anchor.isBlank()) continue;
            String normAnchor = anchor.trim().toLowerCase().replaceAll("\\s+", "");
            for (int i = 0; i < parts.size(); i++) {
                String normPart = parts.get(i).toLowerCase().replaceAll("\\s+", "");
                if (normPart.equals(normAnchor)) {
                    insertIndex = Math.min(insertIndex, i);
                    break;
                }
            }
            if (insertIndex < parts.size()) {
                break;
            }
        }
        parts.add(insertIndex, touchLabel);
        return String.join(" | ", parts);
    }

    private String appendTouchLabel(String base, String touchFlag) {
        if (base == null) base = "";
        if (base.toLowerCase().replaceAll("\\s+", "").contains("cảmứng")) return base;
        String touchLabel = formatTouchLabel(touchFlag);
        return base.isEmpty() ? touchLabel : base + " | " + touchLabel;
    }

    private String buildVariantDisplayName(String platformDisplayName, String cpu, String gpu, String touchFlag, String screenSize) {
        String variantName = platformDisplayName != null ? platformDisplayName : "";
        variantName = appendConfigPart(variantName, cpu);
        variantName = appendConfigPart(variantName, gpu);
        variantName = appendTouchLabel(variantName, touchFlag);
        variantName = appendConfigPart(variantName, screenSize);
        if (variantName.length() > 300) {
            variantName = variantName.substring(0, 300);
        }
        return variantName;
    }

    private String buildConfigDisplayName(String variantName, String ram, String ssd) {
        String displayName = variantName != null ? variantName : "";
        displayName = appendConfigPart(displayName, ram);
        displayName = appendConfigPart(displayName, ssd);
        if (displayName.length() > 300) {
            displayName = displayName.substring(0, 300);
        }
        return displayName;
    }

    /**
     * Dọn dẹp chuỗi cấu hình dính liền trong tên máy
     */
    public String cleanModelString(String input) {
        if (input == null) return "";
        String lower = input.toLowerCase();
        java.util.regex.Matcher m = CLEAN_MODEL_PATTERN.matcher(lower);
        if (m.find() && m.start() > 0) {
            return input.substring(0, m.start()).trim();
        }
        return input.trim();
    }

    /**
     * Tìm hoặc tạo hãng.
     */
    @Transactional
    public Brand findOrCreateBrand(String brandName) {
        if (brandName == null || brandName.isBlank()) brandName = "KHÁC";
        String key = brandName.trim().toUpperCase().replaceAll("\\s+", "");
        if (key.length() > 100) key = key.substring(0, 100);
        Optional<Brand> existing = brandRepo.findByBrandKey(key);
        if (existing.isPresent()) {
            return existing.get();
        }

        String safeBrandName = brandName.trim();
        if (safeBrandName.length() > 100) safeBrandName = safeBrandName.substring(0, 100);

        Brand newBrand = Brand.builder()
                .brandId("BRD-" + System.currentTimeMillis() + "-" + UUID.randomUUID().toString().substring(0, 4))
                .brandName(safeBrandName)
                .brandKey(key)
                .build();
        return brandRepo.save(newBrand);
    }

    /**
     * Chuẩn hóa chuỗi phân khúc đầu vào thành enum SegmentCode.
     */
    public SegmentCode parseSegmentCode(String segmentStr) {
        if (segmentStr == null || segmentStr.trim().isEmpty()) {
            return SegmentCode.OFFICE;
        }
        String segStr = segmentStr.trim().toUpperCase();
        if (segStr.contains("VĂN PHÒNG") || segStr.equals("OFFICE")) return SegmentCode.OFFICE;
        if (segStr.contains("GAMING")) return SegmentCode.GAMING;
        if (segStr.contains("MÁY TRẠM") || segStr.contains("WORKSTATION") || segStr.contains("ĐỒ HỌA")) return SegmentCode.WORKSTATION;
        if (segStr.contains("MACBOOK")) return SegmentCode.MACBOOK;
        if (segStr.contains("CHƯA PHÂN LOẠI") || segStr.equals("UNCLASSIFIED")) return SegmentCode.UNCLASSIFIED;
        try {
            return SegmentCode.valueOf(segStr);
        } catch (Exception e) {
            return SegmentCode.OFFICE;
        }
    }

    /**
     * Tìm hoặc tạo dòng máy (Model Line).
     */
    @Transactional
    public ModelLine findOrCreateModelLine(Brand brand, String modelLineName, SegmentCode segmentCode) {
        return findOrCreateModelLine(brand, modelLineName, segmentCode, false);
    }

    /**
     * Tìm hoặc tạo dòng máy (Model Line), cho phép cập nhật phân khúc khi người dùng chủ động chỉnh sửa.
     */
    @Transactional
    public ModelLine findOrCreateModelLine(Brand brand, String modelLineName, SegmentCode segmentCode, boolean overrideExistingSegment) {
        if (modelLineName == null || modelLineName.isBlank()) modelLineName = "Chưa phân loại";
        if (segmentCode == null) segmentCode = SegmentCode.UNCLASSIFIED;
        String key = (brand.getBrandKey() + "-" + modelLineName).trim().toUpperCase().replaceAll("\\s+", "");
        if (key.length() > 200) key = key.substring(0, 200);
        Optional<ModelLine> existing = modelLineRepo.findByModelLineKey(key);
        if (existing.isPresent()) {
            ModelLine ml = existing.get();
            boolean shouldUpgradeFromUnclassified = (ml.getSegmentCode() == null || ml.getSegmentCode() == SegmentCode.UNCLASSIFIED)
                    && segmentCode != SegmentCode.UNCLASSIFIED;
            boolean shouldOverride = overrideExistingSegment
                    && segmentCode != SegmentCode.UNCLASSIFIED
                    && ml.getSegmentCode() != segmentCode;
            if (shouldUpgradeFromUnclassified || shouldOverride) {
                ml.setSegmentCode(segmentCode);
                return modelLineRepo.save(ml);
            }
            return ml;
        }

        String safeModelLineName = modelLineName.trim();
        if (safeModelLineName.length() > 200) safeModelLineName = safeModelLineName.substring(0, 200);

        ModelLine newLine = ModelLine.builder()
                .modelLineId("ML-" + System.currentTimeMillis() + "-" + UUID.randomUUID().toString().substring(0, 4))
                .brand(brand)
                .segmentCode(segmentCode)
                .modelLineName(safeModelLineName)
                .modelLineKey(key)
                .build();
        return modelLineRepo.save(newLine);
    }

    /**
     * Tìm hoặc tạo Platform.
     */
    @Transactional
    public Platform findOrCreatePlatform(ModelLine modelLine, String platformCode) {
        if (platformCode == null || platformCode.isBlank()) platformCode = "Laptop";
        String safePlatformCode = cleanModelString(platformCode);
        if (safePlatformCode.isBlank()) safePlatformCode = "Laptop";
        if (safePlatformCode.length() > 100) safePlatformCode = safePlatformCode.substring(0, 100);

        String key = (modelLine.getModelLineKey() + "-" + safePlatformCode).trim().toUpperCase().replaceAll("\\s+", "");
        if (key.length() > 100) key = key.substring(0, 100);
        Optional<Platform> existing = platformRepo.findByPlatformKey(key);
        if (existing.isPresent()) {
            return existing.get();
        }

        // Khớp ngược nếu người dùng nhập kèm tên Hãng ở đầu Model (VD: "Dell Latitude 7440" vs "Latitude 7440")
        String brandName = modelLine.getBrand() != null && modelLine.getBrand().getBrandName() != null
                ? modelLine.getBrand().getBrandName().trim() : "";
        String displayName = buildPlatformDisplayName(modelLine.getBrand(), modelLine, safePlatformCode);

        if (!brandName.isEmpty()) {
            String stripped = safePlatformCode.replaceFirst("(?i)^" + java.util.regex.Pattern.quote(brandName) + "\\s+", "").trim();
            if (!stripped.isEmpty() && !stripped.equalsIgnoreCase(safePlatformCode)) {
                String strippedKey = (modelLine.getModelLineKey() + "-" + stripped).trim().toUpperCase().replaceAll("\\s+", "");
                if (strippedKey.length() > 100) strippedKey = strippedKey.substring(0, 100);
                Optional<Platform> strippedExisting = platformRepo.findByPlatformKey(strippedKey);
                if (strippedExisting.isPresent()) {
                    return strippedExisting.get();
                }
            }
        }

        if (modelLine.getModelLineId() != null) {
            String normTargetDisplay = displayName.trim().replaceAll("\\s+", " ");
            for (Platform p : platformRepo.findByModelLine_ModelLineIdAndActiveTrue(modelLine.getModelLineId())) {
                String pDisplay = p.getDisplayName() != null ? p.getDisplayName().trim().replaceAll("\\s+", " ") : "";
                if (pDisplay.equalsIgnoreCase(normTargetDisplay)) {
                    return p;
                }
            }
        }

        Platform newPlatform = Platform.builder()
                .platformId("PF-" + System.currentTimeMillis() + "-" + UUID.randomUUID().toString().substring(0, 4))
                .modelLine(modelLine)
                .platformCode(safePlatformCode)
                .platformKey(key)
                .displayName(displayName)
                .build();
        return platformRepo.save(newPlatform);
    }

    /**
     * Chuẩn hóa tên chip CPU:
     * - Gộp "Intel Core ..." và "Core ..." thành một chuẩn duy nhất "Intel Core ...".
     * - Gộp "AMD Ryzen ..." và "Ryzen ..." thành một chuẩn duy nhất "AMD Ryzen ...".
     */
    public String normalizeCpuCode(String rawCpu) {
        if (rawCpu == null) return "";
        String cleaned = rawCpu.trim().replaceAll("\\s+", " ");
        if (cleaned.isEmpty() || "N/A".equalsIgnoreCase(cleaned) || "NA".equalsIgnoreCase(cleaned)) {
            return "";
        }

        java.util.regex.Matcher coreMatcher = INTEL_CORE_PATTERN.matcher(cleaned);
        if (coreMatcher.matches()) {
            String rest = coreMatcher.group(1) != null ? coreMatcher.group(1).trim() : "";
            if (rest.isEmpty()) {
                return "Intel Core";
            }

            java.util.regex.Matcher iMatcher = CORE_I_SERIES_PATTERN.matcher(rest);
            if (iMatcher.matches()) {
                String tier = iMatcher.group(1);
                String model = iMatcher.group(2) != null ? iMatcher.group(2).trim() : "";
                return model.isEmpty() ? ("Intel Core i" + tier) : ("Intel Core i" + tier + "-" + model);
            }

            java.util.regex.Matcher ultraMatcher = CORE_ULTRA_PATTERN.matcher(rest);
            if (ultraMatcher.matches()) {
                String suffix = ultraMatcher.group(1) != null ? ultraMatcher.group(1).trim() : "";
                return suffix.isEmpty() ? "Intel Core Ultra" : "Intel Core Ultra " + suffix;
            }

            return "Intel Core " + rest;
        }

        java.util.regex.Matcher ryzenMatcher = AMD_RYZEN_PATTERN.matcher(cleaned);
        if (ryzenMatcher.matches()) {
            String rest = ryzenMatcher.group(1) != null ? ryzenMatcher.group(1).trim() : "";
            if (rest.isEmpty()) {
                return "AMD Ryzen";
            }
            java.util.regex.Matcher tierMatcher = RYZEN_TIER_PATTERN.matcher(rest);
            if (tierMatcher.matches()) {
                String tier = tierMatcher.group(1);
                String model = tierMatcher.group(2) != null ? tierMatcher.group(2).trim() : "";
                if (model.isEmpty()) {
                    return "AMD Ryzen " + tier;
                }
                if (model.startsWith("-")) {
                    return "AMD Ryzen " + tier + model;
                }
                return "AMD Ryzen " + tier + " " + model;
            }
            return "AMD Ryzen " + rest;
        }

        return cleaned;
    }

    private String normalizeForCompare(String raw) {
        if (raw == null) return "";
        return raw.trim()
                .replace("''", "\"")
                .replace("″", "\"")
                .replace("“", "\"")
                .replace("”", "\"")
                .replace("′′", "\"")
                .replace("®", "")
                .replace("™", "")
                .replaceAll("\\s+", " ");
    }

    /**
     * Tìm hoặc tạo Biến thể kỹ thuật (Variant).
     */
    @Transactional
    public VariantV2 findOrCreateVariant(Platform platform, String cpu, String gpu, String touch, String screenSize) {
        String t = touch != null ? touch.trim().toUpperCase() : "";
        String safeTouch = (t.equals("YES") || (t.contains("CẢM ỨNG") && !t.contains("KHÔNG"))) ? "YES" : "NO";
        String safeCpu = normalizeCpuCode(cpu);

        String safeGpu = gpu != null ? gpu.trim() : "";
        if ("N/A".equalsIgnoreCase(safeGpu) || "ONBOARD".equalsIgnoreCase(safeGpu)) safeGpu = "";

        String safeScreen = screenSize != null ? screenSize.trim() : "";

        String key = VariantV2.buildVariantKey(platform.getPlatformKey(), safeCpu, safeGpu, safeTouch, safeScreen);
        if (key.length() > 300) key = key.substring(0, 300);
        Optional<VariantV2> existing = variantRepo.findByVariantKey(key);
        if (existing.isPresent()) {
            VariantV2 v = existing.get();
            if (!Boolean.TRUE.equals(v.getActive())) {
                v.setActive(true);
                v = variantRepo.save(v);
            }
            return v;
        }

        // Khớp ngược biến thể cũ trong DB (kể cả khi DB cũ lưu thiếu tiền tố "Intel "/"AMD ", dư khoảng trắng hoặc khác ký hiệu ngoặc kép màn hình 14″ vs 14'')
        if (platform.getPlatformId() != null) {
            String normTargetGpu = normalizeForCompare(safeGpu);
            String normTargetScreen = normalizeForCompare(safeScreen);

            java.util.List<VariantV2> platformVariants = variantRepo.findByPlatform_PlatformIdAndActiveTrue(platform.getPlatformId());
            for (VariantV2 candidate : platformVariants) {
                String candCpu = normalizeCpuCode(candidate.getCpuCode());
                String candGpu = candidate.getGpuCode() != null ? candidate.getGpuCode().trim() : "";
                if ("N/A".equalsIgnoreCase(candGpu) || "ONBOARD".equalsIgnoreCase(candGpu)) candGpu = "";
                String candTouch = "YES".equalsIgnoreCase(candidate.getTouchFlag()) ? "YES" : "NO";
                String candScreen = candidate.getScreenSize() != null ? candidate.getScreenSize().trim() : "";

                if (candCpu.equalsIgnoreCase(safeCpu)
                        && normalizeForCompare(candGpu).equalsIgnoreCase(normTargetGpu)
                        && candTouch.equals(safeTouch)
                        && normalizeForCompare(candScreen).equalsIgnoreCase(normTargetScreen)) {
                    return candidate;
                }
            }
        }

        if (safeCpu.length() > 100) safeCpu = safeCpu.substring(0, 100);
        if (safeGpu.length() > 100) safeGpu = safeGpu.substring(0, 100);

        String variantName = buildVariantDisplayName(platform.getDisplayName(), safeCpu, safeGpu, safeTouch, safeScreen);

        VariantV2 newVariant = VariantV2.builder()
                .variantId("VAR-" + System.currentTimeMillis() + "-" + UUID.randomUUID().toString().substring(0, 4))
                .platform(platform)
                .cpuCode(safeCpu)
                .gpuCode(safeGpu)
                .touchFlag(safeTouch)
                .screenSize(safeScreen)
                .variantKey(key)
                .variantName(variantName)
                .build();
        return variantRepo.save(newVariant);
    }

    /**
     * Tìm hoặc tạo Cấu hình bán hàng (SalesConfig).
     */
    @Transactional
    public SalesConfig findOrCreateConfig(VariantV2 variant, String ram, String ssd) {
        if (ram == null || ram.isBlank()) ram = "Chưa rõ";
        if (ssd == null || ssd.isBlank()) ssd = "Chưa rõ";
        String key = SalesConfig.buildConfigKey(variant.getVariantKey(), ram, ssd);
        if (key.length() > 300) key = key.substring(0, 300);
        Optional<SalesConfig> existing = configRepo.findByConfigKey(key);
        if (existing.isPresent()) {
            SalesConfig c = existing.get();
            if (!Boolean.TRUE.equals(c.getActive())) {
                c.setActive(true);
                c = configRepo.save(c);
            }
            return c;
        }

        String safeRam = ram.trim();
        if (safeRam.length() > 30) safeRam = safeRam.substring(0, 30);
        String safeSsd = ssd.trim();
        if (safeSsd.length() > 30) safeSsd = safeSsd.substring(0, 30);

        String displayName = buildConfigDisplayName(variant.getVariantName(), safeRam, safeSsd);

        SalesConfig newConfig = SalesConfig.builder()
                .configId("CFG-" + System.currentTimeMillis() + "-" + UUID.randomUUID().toString().substring(0, 4))
                .variant(variant)
                .ramCode(safeRam)
                .ssdCode(safeSsd)
                .configKey(key)
                .displayName(displayName)
                .build();
        return configRepo.save(newConfig);
    }

    /**
     * Chạy một lần để sửa lại toàn bộ tên cấu hình bị lặp trên hệ thống
     */
    @Transactional
    public void fixAllDisplayNames() {
        java.util.List<Platform> platforms = platformRepo.findAll();
        for (Platform platObj : platforms) {
            ModelLine mlObj = platObj.getModelLine();
            Brand brandObj = mlObj.getBrand();
            String displayName = buildPlatformDisplayName(brandObj, mlObj, platObj.getPlatformCode());
            platObj.setDisplayName(displayName);
        }
        platformRepo.saveAll(platforms);

        java.util.List<VariantV2> variants = variantRepo.findAll();
        for (VariantV2 varObj : variants) {
            String variantName = buildVariantDisplayName(
                    varObj.getPlatform().getDisplayName(),
                    varObj.getCpuCode(),
                    varObj.getGpuCode(),
                    varObj.getTouchFlag(),
                    varObj.getScreenSize()
            );
            varObj.setVariantName(variantName);
        }
        variantRepo.saveAll(variants);

        java.util.List<SalesConfig> configs = configRepo.findAll();
        for (SalesConfig cfg : configs) {
            String displayName = buildConfigDisplayName(
                    cfg.getVariant().getVariantName(),
                    cfg.getRamCode(),
                    cfg.getSsdCode()
            );
            cfg.setDisplayName(displayName);
        }
        configRepo.saveAll(configs);
    }
}
