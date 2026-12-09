<#
.SYNOPSIS
    Sao lưu nhanh CSDL MySQL QKShop từ Docker container qkshop_db ra file .sql.gz.
.DESCRIPTION
    Tự động kiểm tra container qkshop_db, chạy mysqldump và nén thành .sql.gz vào thư mục deploy\backups.
    Hỗ trợ chạy thủ công bất cứ lúc nào trên Windows PowerShell.
.EXAMPLE
    .\deploy\scripts\backup_now.ps1
.EXAMPLE
    .\deploy\scripts\backup_now.ps1 -KeepDays 30
#>

param(
    [string]$ContainerName = "qkshop_db",
    [string]$BackupDir = (Join-Path $PSScriptRoot "..\backups"),
    [int]$KeepDays = 30
)

$ErrorActionPreference = "Stop"

# Tạo thư mục lưu backup nếu chưa có
if (-not (Test-Path -LiteralPath $BackupDir)) {
    New-Item -ItemType Directory -Path $BackupDir -Force | Out-Null
}
$BackupDir = (Resolve-Path -LiteralPath $BackupDir).Path
$LogFile = Join-Path $BackupDir "backup.log"

function Write-BackupLog {
    param([string]$Message)
    $line = "[{0}] {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $Message
    Write-Host $line
    Add-Content -Path $LogFile -Value $line -Encoding UTF8
}

# Kiểm tra Docker Engine đang chạy
try {
    $null = docker info 2>&1
    if ($LASTEXITCODE -ne 0) {
        throw "Docker Desktop chưa khởi động."
    }
} catch {
    Write-BackupLog "LỖI: Docker Desktop chưa chạy hoặc không thể kết nối Docker Engine."
    exit 1
}

# Kiểm tra container MySQL đang chạy
$running = docker inspect -f "{{.State.Running}}" $ContainerName 2>$null
if ($LASTEXITCODE -ne 0 -or $running.Trim() -ne "true") {
    Write-BackupLog "LỖI: Container '$ContainerName' chưa chạy. Hãy chạy 'docker compose up -d' trong thư mục deploy."
    exit 1
}

# Lấy tên DB trực tiếp từ biến môi trường bên trong container
$dbName = (docker exec $ContainerName sh -c 'printf "%s" "${MYSQL_DATABASE:-qkshop_tonkho}"').Trim()
if ([string]::IsNullOrWhiteSpace($dbName)) {
    $dbName = "qkshop_tonkho"
}

$timestamp = Get-Date -Format "yyyyMMdd_HHmmss"
$targetFile = Join-Path $BackupDir "${dbName}_${timestamp}.sql.gz"
$tmpFile = "${targetFile}.tmp"

Write-BackupLog "Bắt đầu sao lưu thủ công CSDL '$dbName' từ container '$ContainerName'..."

try {
    # Chạy mysqldump và nén gzip ngay trong container rồi stream nhị phân ra file trên Windows
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = "docker"
    $psi.Arguments = "exec $ContainerName sh -c `"MYSQL_PWD=`"`$MYSQL_ROOT_PASSWORD`" mysqldump -uroot --default-character-set=utf8mb4 --single-transaction --quick --routines --triggers --events '$dbName' | gzip -9`""
    $psi.UseShellExecute = $false
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.CreateNoWindow = $true

    $proc = New-Object System.Diagnostics.Process
    $proc.StartInfo = $psi
    $null = $proc.Start()

    $fs = [System.IO.File]::Open($tmpFile, [System.IO.FileMode]::Create, [System.IO.FileAccess]::Write)
    try {
        $proc.StandardOutput.BaseStream.CopyTo($fs)
    } finally {
        $fs.Close()
    }

    $stderr = $proc.StandardError.ReadToEnd()
    $proc.WaitForExit()

    if ($proc.ExitCode -ne 0) {
        throw "mysqldump thoát với mã lỗi $($proc.ExitCode): $stderr"
    }

    $fileInfo = Get-Item -LiteralPath $tmpFile
    if ($fileInfo.Length -le 100) {
        throw "File sao lưu quá nhỏ ($($fileInfo.Length) bytes), có thể quá trình dump bị lỗi."
    }

    Move-Item -LiteralPath $tmpFile -Destination $targetFile -Force
    $sizeKb = [math]::Ceiling($fileInfo.Length / 1KB)
    Write-BackupLog "THÀNH CÔNG: Đã lưu $targetFile ($sizeKb KB)."

    # Dọn dẹp file cũ hơn KeepDays
    $cutoff = (Get-Date).AddDays(-$KeepDays)
    $oldFiles = Get-ChildItem -LiteralPath $BackupDir -Filter "${dbName}_*.sql.gz" -File |
        Where-Object { $_.LastWriteTime -lt $cutoff }
    if ($oldFiles) {
        $oldFiles | Remove-Item -Force
        Write-BackupLog "Đã xóa $($oldFiles.Count) bản sao lưu cũ hơn $KeepDays ngày."
    }
} catch {
    if (Test-Path -LiteralPath $tmpFile) {
        Remove-Item -LiteralPath $tmpFile -Force -ErrorAction SilentlyContinue
    }
    Write-BackupLog "LỖI: $($_.Exception.Message)"
    exit 1
}
