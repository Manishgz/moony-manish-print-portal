# ==============================================================================
# Moony Manish Shop — Windows Printer Auto-Detect & Microsoft PDF Fallback Setup
# Run on Windows 10 / 11 PC as Administrator:
#   PowerShell -ExecutionPolicy Bypass -File .\setup_printers_windows.ps1
# ==============================================================================

$ErrorActionPreference = "Continue"
Write-Host "=== Moony Manish Shop: Windows Printer & Driver Setup ===" -ForegroundColor Cyan

# 1. Ensure built-in Microsoft Print to PDF is enabled (auto-fallback)
Write-Host "`n[1/4] Checking Microsoft Print to PDF fallback..." -ForegroundColor Yellow
try {
    $pdfFeature = Get-WindowsOptionalFeature -Online -FeatureName "Printing-PrintToPDFServices-Features" -ErrorAction Stop
    if ($pdfFeature.State -ne "Enabled") {
        Write-Host "Enabling Microsoft Print to PDF..." -ForegroundColor Green
        Enable-WindowsOptionalFeature -Online -FeatureName "Printing-PrintToPDFServices-Features" -NoRestart | Out-Null
    } else {
        Write-Host "Microsoft Print to PDF is already ENABLED." -ForegroundColor Green
    }
} catch {
    Write-Host "Note: Run as Administrator to verify/enable Windows Optional Features." -ForegroundColor DarkYellow
}

# 2. Trigger Plug-and-Play scan for newly connected USB / Wi-Fi printers
Write-Host "`n[2/4] Scanning for connected USB / Wi-Fi printers..." -ForegroundColor Yellow
try {
    pnputil /scan-devices | Out-Null
    Write-Host "Hardware scan completed." -ForegroundColor Green
} catch {
    Write-Host "pnputil scan skipped." -ForegroundColor DarkYellow
}

# 3. Inspect installed printers and universal class drivers
Write-Host "`n[3/4] Installed Printers & Universal Drivers:" -ForegroundColor Yellow
$printers = Get-Printer | Select-Object Name, DriverName, PortName, PrinterStatus, Shared
$printers | Format-Table -AutoSize

$physicalPrinters = $printers | Where-Object {
    $_.Name -notmatch "Microsoft Print to PDF|Microsoft XPS|OneNote|Fax|Send To OneNote"
}

if ($physicalPrinters) {
    Write-Host "Detected $($physicalPrinters.Count) physical/network printer(s)." -ForegroundColor Green
} else {
    Write-Host "No physical printer found — Microsoft Print to PDF will be used as automatic fallback!" -ForegroundColor Yellow
}

$universalDrivers = Get-PrinterDriver | Where-Object {
    $_.Name -match "IPP Class|PCL6 Class|Print To PDF|Universal|Generic|HP|Canon|Epson|Brother|Samsung|Ricoh|Kyocera|Xerox|Pantum"
} | Select-Object Name, Manufacturer, MajorVersion
Write-Host "`nInstalled Universal / Brand Drivers:" -ForegroundColor Yellow
$universalDrivers | Format-Table -AutoSize

# 4. Save detected list for reference + optional Add Printer Wizard
$outJson = Join-Path $PSScriptRoot "detected_printers.json"
$report = [PSCustomObject]@{
    scannedAt = (Get-Date).ToString("o")
    hasPhysicalPrinter = [bool]$physicalPrinters
    fallbackPrinter = "Microsoft Print to PDF"
    printers = @($printers)
    drivers = @($universalDrivers)
}
$report | ConvertTo-Json -Depth 4 | Set-Content -Path $outJson -Encoding UTF8
Write-Host "`n[4/4] Saved scan report to $outJson" -ForegroundColor Green

Write-Host "`nOfficial Universal Driver Portals (install only for your brand):" -ForegroundColor Cyan
Write-Host "  HP / Samsung : https://support.hp.com/drivers"
Write-Host "  Canon        : https://www.canon.co.in/support"
Write-Host "  Epson        : https://www.epson.co.in/support"
Write-Host "  Brother      : https://support.brother.com/g/b/countrytop.aspx"
Write-Host "  Ricoh        : https://support.ricoh.com/"
Write-Host "  Kyocera      : https://www.kyoceradocumentsolutions.com/support_product/"
Write-Host "  Xerox        : https://www.support.xerox.com/"
Write-Host "  Pantum       : https://global.pantum.com/support/download/driver/"

$openWiz = Read-Host "`nOpen Windows Add Printer Wizard now? (y/n)"
if ($openWiz -match "^[yY]") {
    Start-Process "rundll32.exe" -ArgumentList "printui.dll,PrintUIEntry /il"
}
