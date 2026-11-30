# Rebuild the Android launcher icons from the website icon, so the app and the
# site never drift apart. Run from the repo root:
#   powershell.exe -NoProfile -ExecutionPolicy Bypass -File tools/make-icons.ps1
Add-Type -AssemblyName System.Drawing

$root = (Get-Location).Path
$source = Join-Path $root 'assets/icon-512-v3.png'
if (-not (Test-Path $source)) { throw "Missing $source" }
$img = [System.Drawing.Image]::FromFile($source)

# density -> legacy launcher size (48dp)
$sizes = [ordered]@{ 'mdpi' = 48; 'hdpi' = 72; 'xhdpi' = 96; 'xxhdpi' = 144; 'xxxhdpi' = 192 }

function Save-Scaled($bitmap, $path) {
    $bitmap.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
    $bitmap.Dispose()
}

foreach ($density in $sizes.Keys) {
    $px = $sizes[$density]
    $dir = Join-Path $root "android/app/src/main/res/mipmap-$density"
    if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir | Out-Null }

    # Square icon.
    $flat = New-Object System.Drawing.Bitmap $px, $px
    $g = [System.Drawing.Graphics]::FromImage($flat)
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.DrawImage($img, 0, 0, $px, $px)
    $g.Dispose()
    Save-Scaled $flat (Join-Path $dir 'ic_launcher.png')

    # Round icon: same picture, clipped to a circle.
    $round = New-Object System.Drawing.Bitmap $px, $px
    $rg = [System.Drawing.Graphics]::FromImage($round)
    $rg.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $rg.Clear([System.Drawing.Color]::Transparent)
    $clip = New-Object System.Drawing.Drawing2D.GraphicsPath
    $clip.AddEllipse(0, 0, $px, $px)
    $rg.SetClip($clip)
    $rg.DrawImage($img, 0, 0, $px, $px)
    $rg.Dispose()
    Save-Scaled $round (Join-Path $dir 'ic_launcher_round.png')

    # Adaptive foreground: 108dp at the same density (2.25x the legacy size).
    # The artwork keeps its own margin, so the whole hexagon stays inside the
    # 72dp safe zone of Android's mask.
    $fp = [int]($px * 2.25)
    $foreground = New-Object System.Drawing.Bitmap $fp, $fp
    $fg = [System.Drawing.Graphics]::FromImage($foreground)
    $fg.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $fg.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $fg.DrawImage($img, 0, 0, $fp, $fp)
    $fg.Dispose()
    Save-Scaled $foreground (Join-Path $dir 'ic_launcher_foreground.png')

    Write-Host "mipmap-$density  $px / $fp"
}

$img.Dispose()
Write-Host 'Launcher icons rebuilt from assets/icon-512-v3.png'
