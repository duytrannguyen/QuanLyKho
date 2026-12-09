#!/usr/bin/env bash
set -u

# ==============================================================================
# AUTO BACKUP CSDL MYSQL - QUẢN LÝ KHO QKSHOP
# - Tự động sao lưu ngay khi khởi động Docker Desktop / container
# - Tự động sao lưu định kỳ mỗi ngày 1 lần vào buổi sáng (mặc định 08:00)
# - Tự động chạy bù nếu máy tính Sleep qua giờ sáng
# - Tự động nén .sql.gz và dọn các bản sao lưu cũ hơn KEEP_DAYS ngày
# ==============================================================================

DB_HOST="${DB_HOST:-db}"
DB_PORT="${DB_PORT:-3306}"
DB_USERNAME="${DB_USERNAME:-root}"
DB_PASSWORD="${DB_PASSWORD:-dongduy122}"
DB_NAME="${DB_NAME:-qkshop_tonkho}"

BACKUP_DIR="${BACKUP_DIR:-/backups}"
BACKUP_HOUR="${BACKUP_HOUR:-8}"
BACKUP_MINUTE="${BACKUP_MINUTE:-0}"
KEEP_DAYS="${KEEP_DAYS:-30}"
BACKUP_ON_START="${BACKUP_ON_START:-true}"
ONCE_PER_DAY="${ONCE_PER_DAY:-true}"

LOG_FILE="${BACKUP_DIR}/backup.log"

mkdir -p "$BACKUP_DIR"

log() {
    local msg="[$(date '+%Y-%m-%d %H:%M:%S')] $1"
    echo "$msg"
    echo "$msg" >> "$LOG_FILE"
}

wait_for_mysql() {
    local max_attempts=60
    local attempt=1
    while [ "$attempt" -le "$max_attempts" ]; do
        if MYSQL_PWD="$DB_PASSWORD" mysqladmin ping -h "$DB_HOST" -P "$DB_PORT" -u "$DB_USERNAME" --silent >/dev/null 2>&1; then
            return 0
        fi
        log "Đang chờ MySQL (${DB_HOST}:${DB_PORT}) sẵn sàng... (${attempt}/${max_attempts})"
        sleep 3
        attempt=$((attempt + 1))
    done
    log "LỖI: Không thể kết nối tới MySQL sau ${max_attempts} lần thử."
    return 1
}

has_backup_today() {
    local today="$1"
    local existing
    existing=$(find "$BACKUP_DIR" -maxdepth 1 -type f -name "${DB_NAME}_${today}_*.sql.gz" -size +100c 2>/dev/null | head -n 1)
    [ -n "$existing" ]
}

cleanup_old_backups() {
    local deleted
    deleted=$(find "$BACKUP_DIR" -maxdepth 1 -type f -name "${DB_NAME}_*.sql.gz" -mtime +"$KEEP_DAYS" -print -delete 2>/dev/null || true)
    if [ -n "$deleted" ]; then
        log "Đã dọn dẹp các bản sao lưu cũ hơn ${KEEP_DAYS} ngày."
    fi
}

run_backup() {
    local reason="$1"
    local force="${2:-false}"
    local today
    today=$(date '+%Y%m%d')

    if [ "$ONCE_PER_DAY" = "true" ] && [ "$force" != "true" ]; then
        if has_backup_today "$today"; then
            log "Bỏ qua (${reason}): Hôm nay (${today}) đã có bản sao lưu hợp lệ."
            return 0
        fi
    fi

    if ! wait_for_mysql; then
        return 1
    fi

    local timestamp
    timestamp=$(date '+%Y%m%d_%H%M%S')
    local target_file="${BACKUP_DIR}/${DB_NAME}_${timestamp}.sql.gz"
    local tmp_file="${target_file}.tmp"

    log "Bắt đầu sao lưu CSDL '${DB_NAME}' (Lý do: ${reason})..."

    if (
        set -o pipefail
        MYSQL_PWD="$DB_PASSWORD" mysqldump \
            -h "$DB_HOST" \
            -P "$DB_PORT" \
            -u "$DB_USERNAME" \
            --default-character-set=utf8mb4 \
            --single-transaction \
            --quick \
            --routines \
            --triggers \
            --events \
            "$DB_NAME" | gzip -9 > "$tmp_file"
    ); then
        local file_size
        file_size=$(wc -c < "$tmp_file" | tr -d ' ')
        if [ "$file_size" -gt 100 ]; then
            mv "$tmp_file" "$target_file"
            local size_kb=$(( (file_size + 1023) / 1024 ))
            log "THÀNH CÔNG: Đã lưu ${target_file} (${size_kb} KB)."
            cleanup_old_backups
            return 0
        else
            rm -f "$tmp_file"
            log "LỖI: File sao lưu tạo ra quá nhỏ (${file_size} bytes), đã hủy."
            return 1
        fi
    else
        rm -f "$tmp_file"
        log "LỖI: Quá trình mysqldump thất bại."
        return 1
    fi
}

# Cho phép gọi thủ công từ bên ngoài: docker exec qkshop_backup bash -c "... --once"
if [ "${1:-}" = "--once" ]; then
    run_backup "thu-cong" "true"
    exit $?
fi

# Bắt tín hiệu dừng container gọn gàng
trap 'log "Dịch vụ tự động sao lưu đang dừng..."; exit 0' TERM INT

log "=========================================================="
log "Khởi động dịch vụ Auto Backup MySQL QKShop"
log "CSDL: ${DB_NAME} | Lịch sáng: $(printf '%02d:%02d' "$((10#$BACKUP_HOUR))" "$((10#$BACKUP_MINUTE))") | Giữ lại: ${KEEP_DAYS} ngày | 1 bản/ngày: ${ONCE_PER_DAY}"
log "=========================================================="

# 1. Tự động sao lưu ngay khi Docker Desktop / container vừa khởi động
if [ "$BACKUP_ON_START" = "true" ]; then
    run_backup "khoi-dong-docker"
fi

# 2. Vòng lặp kiểm tra mỗi 60 giây để sao lưu mỗi ngày 1 lần vào buổi sáng
#    (Tự chạy bù nếu máy tính Sleep qua khung giờ buổi sáng)
TARGET_MINUTES=$(( 10#$BACKUP_HOUR * 60 + 10#$BACKUP_MINUTE ))

while true; do
    sleep 60 &
    wait $!

    CUR_HOUR=$(date '+%H')
    CUR_MINUTE=$(date '+%M')
    CUR_MINUTES=$(( 10#$CUR_HOUR * 60 + 10#$CUR_MINUTE ))
    TODAY=$(date '+%Y%m%d')

    if [ "$CUR_MINUTES" -ge "$TARGET_MINUTES" ]; then
        if ! has_backup_today "$TODAY"; then
            run_backup "dinh-ky-buoi-sang"
        fi
    fi
done
