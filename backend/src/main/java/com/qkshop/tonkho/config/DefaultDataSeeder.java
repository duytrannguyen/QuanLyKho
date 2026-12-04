package com.qkshop.tonkho.config;

import com.qkshop.tonkho.user.AppPermission;
import com.qkshop.tonkho.user.User;
import com.qkshop.tonkho.user.UserRepository;
import com.qkshop.tonkho.user.UserRole;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.CommandLineRunner;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.util.Objects;

@Slf4j
@Component
@RequiredArgsConstructor
public class DefaultDataSeeder implements CommandLineRunner {

    private final UserRepository userRepository;
    private final PasswordEncoder passwordEncoder;

    @Value("${app.admin.auto-create:false}")
    private boolean autoCreateAdmin;

    @Value("${app.admin.sync-credentials:false}")
    private boolean syncAdminCredentials;

    @Value("${app.admin.username:admin}")
    private String adminUsername;

    @Value("${app.admin.password:admin123}")
    private String adminPassword;

    @Value("${app.admin.fullname:Quản Trị Viên Gốc QKShop}")
    private String adminFullName;

    @Value("${app.admin.email:admin@qkshop.vn}")
    private String adminEmail;

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void run(String... args) {
        if (!autoCreateAdmin) {
            log.info("======== BỎ QUA KHỞI TẠO TÀI KHOẢN GỐC (ADMIN_AUTO_CREATE=false) ========");
            return;
        }

        // Tự động kiểm tra và đảm bảo tài khoản Quản trị viên tối cao (SUPERADMIN) luôn tồn tại theo cấu hình .env
        if (!userRepository.existsByUsername(adminUsername)) {
            User admin = User.builder()
                    .username(adminUsername)
                    .passwordHash(passwordEncoder.encode(adminPassword))
                    .fullName(adminFullName)
                    .email(adminEmail)
                    .role(UserRole.SUPERADMIN)
                    .permissions(AppPermission.allCodes())
                    .isActive(true)
                    .build();
            userRepository.save(admin);
            log.info("======== ĐÃ KHỞI TẠO TÀI KHOẢN GỐC TỪ .ENV (Username: {}, Vai trò: SUPERADMIN) ========", adminUsername);
        } else {
            // Nếu đã tồn tại, đồng bộ thông tin, mật khẩu và quyền SUPERADMIN theo cấu hình trong file .env
            userRepository.findByUsername(adminUsername).ifPresent(admin -> {
                boolean modified = false;
                if (!Boolean.TRUE.equals(admin.getIsActive())) {
                    admin.setIsActive(true);
                    modified = true;
                }
                if (admin.getRole() != UserRole.SUPERADMIN) {
                    admin.setRole(UserRole.SUPERADMIN);
                    modified = true;
                }
                if (admin.getPermissions() == null || !admin.getPermissions().containsAll(AppPermission.allCodes())) {
                    admin.setPermissions(AppPermission.allCodes());
                    modified = true;
                }
                if (syncAdminCredentials) {
                    if (!Objects.equals(admin.getFullName(), adminFullName)) {
                        admin.setFullName(adminFullName);
                        modified = true;
                    }
                    if (!Objects.equals(admin.getEmail(), adminEmail)) {
                        admin.setEmail(adminEmail);
                        modified = true;
                    }
                    if (admin.getPasswordHash() == null || !passwordEncoder.matches(adminPassword, admin.getPasswordHash())) {
                        admin.setPasswordHash(passwordEncoder.encode(adminPassword));
                        modified = true;
                    }
                }
                if (modified) {
                    userRepository.save(admin);
                    log.info("======== ĐÃ ĐỒNG BỘ TÀI KHOẢN GỐC ({}) THEO CẤU HÌNH .ENV ========", adminUsername);
                }
            });
        }
    }
}
