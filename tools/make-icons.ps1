# Rebuild the Android launcher icons from the website icon, so the app and the
# site never drift apart.
#   powershell.exe -NoProfile -ExecutionPolicy Bypass -File tools/make-icons.ps1
#
# The source picture is a hexagon on a black square. Android scales a launcher
# icon up and masks it, which used to push the hexagon's points past the mask.
# The artwork is therefore drawn into a padded canvas: the hexagon keeps a
# margin on every side, and the padding matches the source black so no seam
# shows.
Add-Type -AssemblyName System.Drawing

$root = (Get-Location).Path
$source = Join-Path $root 'assets/icon-512-v3.png'
if (-not (Test-Path $source)) { throw "Missing $source" }
$img = [System.Drawing.Image]::FromFile($source)

# The source's own background, so padding blends into the artwork.
$corner = $img.GetPixel(2, 2)
$backHex = ('#{0:x2}{1:x2}{2:x2}' -f $corner.R, $corner.G, $corner.B)
$back = [System.Drawing.Color]::FromArgb(255, $corner.R, $corner.G, $corner.B)

# Legacy launcher size is 48dp; 0.82 leaves a visible margin inside the mask.
$LEGACY_SCALE = 0.82
# Adaptive foreground is 108dp with a 72dp safe zone; 0.70 keeps the hexagon
# inside it after the launcher crops the canvas.
$ADAPTIVE_SCALE = 0.70

$sizes = [ordered]@{ 'mdpi' = 48; 'hdpi' = 72; 'xhdpi' = 96; 'xxhdpi' = 144; 'xxxhdpi' = 192 }

function New-Canvas($px, $fill) {
    $bitmap = New-Object System.Drawing.Bitmap $px, $px
    if ($fill -ne $null) {
        $g = [System.Drawing.Graphics]::FromImage($bitmap)
        $g.Clear($fill)
        $g.Dispose()
    }
    return $bitmap
}

function Draw-Artwork($bitmap, $fraction, $graphics) {
    $side = [int]($bitmap.Width * $fraction)
    $offset = [int](($bitmap.Width - $side) / 2)
    $own = $null
    if ($graphics -eq $null) { $own = [System.Drawing.Graphics]::FromImage($bitmap); $graphics = $own }
    $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $graphics.DrawImage($img, $offset, $offset, $side, $side)
    if ($own -ne $null) { $own.Dispose() }
}

function Save-Icon($bitmap, $path) {
    $bitmap.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
    $bitmap.Dispose()
}

foreach ($density in $sizes.Keys) {
    $px = $sizes[$density]
    $dir = Join-Path $root "android/app/src/main/res/mipmap-$density"
    if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir | Out-Null }

    # Square icon, padded on the source black.
    $flat = New-Canvas $px $back
    Draw-Artwork $flat $LEGACY_SCALE
    Save-Icon $flat (Join-Path $dir 'ic_launcher.png')

    # Round icon: the same padded picture, clipped to a circle. The clip has to
    # be live while the artwork is drawn, or its square corners come back.
    $round = New-Canvas $px $null
    $rg = [System.Drawing.Graphics]::FromImage($round)
    $rg.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $rg.Clear([System.Drawing.Color]::Transparent)
    $clip = New-Object System.Drawing.Drawing2D.GraphicsPath
    $clip.AddEllipse(0, 0, $px, $px)
    $rg.SetClip($clip)
    $brush = New-Object System.Drawing.SolidBrush $back
    $rg.FillRectangle($brush, 0, 0, $px, $px)
    Draw-Artwork $round $LEGACY_SCALE $rg
    $brush.Dispose()
    $rg.Dispose()
    Save-Icon $round (Join-Path $dir 'ic_launcher_round.png')

    # Adaptive foreground: 108dp canvas, transparent margin so the launcher's
    # background colour shows through instead of a second black square.
    $fp = [int]($px * 2.25)
    $foreground = New-Canvas $fp $null
    Draw-Artwork $foreground $ADAPTIVE_SCALE
    Save-Icon $foreground (Join-Path $dir 'ic_launcher_foreground.png')

    Write-Host "mipmap-$density  $px / $fp  background $backHex"
}

$img.Dispose()
Write-Host 'Launcher icons rebuilt from assets/icon-512-v3.png'
