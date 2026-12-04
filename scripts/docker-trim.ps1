# Trả lại ổ C phần dung lượng Docker đã dọn (cache build, image cũ).
#   powershell -ExecutionPolicy Bypass -File scripts/docker-trim.ps1
# Docker Desktop (WSL2) giữ dữ liệu trong file docker_data.vhdx: file chỉ co lại khi đã bật sparse
# (làm một lần lúc Docker tắt: fsutil sparse setflag "<file>") VÀ chạy fstrim sau khi dọn.
# docker-build / docker-accept / docker-rollback tự gọi script này. Web vẫn chạy bình thường trong lúc trim.
$ErrorActionPreference = 'Stop'

$vhdx = Join-Path $env:LOCALAPPDATA 'Docker\wsl\disk\docker_data.vhdx'
Add-Type -Namespace HangDa -Name DiskSize -MemberDefinition '[DllImport("kernel32.dll", CharSet=CharSet.Unicode)] public static extern uint GetCompressedFileSizeW(string n, out uint h);'
function Get-VhdxGB {
  if (-not (Test-Path -LiteralPath $vhdx)) { return $null }
  $high = 0
  $low = [HangDa.DiskSize]::GetCompressedFileSizeW($vhdx, [ref]$high)
  [math]::Round(((([uint64]$high -shl 32) + $low) / 1GB), 2)
}

$truoc = Get-VhdxGB
docker run --rm --privileged --pid=host alpine:3.20 nsenter -t 1 -m -- fstrim -a | Out-Null
if ($LASTEXITCODE -ne 0) { Write-Host 'Không trim được (Docker chưa chạy?). Bỏ qua.' -ForegroundColor Yellow; exit 0 }
Start-Sleep -Seconds 3
$sau = Get-VhdxGB
if ($null -ne $truoc) { Write-Host ("Ổ ảo Docker: {0} GB -> {1} GB trên ổ C." -f $truoc, $sau) }
if ((fsutil sparse queryflag $vhdx) -notmatch 'is set') {
  Write-Host "Lưu ý: docker_data.vhdx chưa bật sparse nên không co được. Tắt Docker Desktop rồi chạy: fsutil sparse setflag `"$vhdx`"" -ForegroundColor Yellow
}
