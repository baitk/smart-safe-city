# Smart Safe City - Test Suite
$ErrorActionPreference = "Stop"
$ProjectDir = (Get-Item $PSScriptRoot).Parent.FullName

Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "   SMART SAFE CITY - AUTOMATED TEST SUITE" -ForegroundColor Green
Write-Host "============================================================" -ForegroundColor Cyan

$TotalTests = 0
$PassedTests = 0

function Assert-Check ($name, [bool]$condition, $details = "") {
    $script:TotalTests++
    if ($condition) {
        $script:PassedTests++
        Write-Host " [PASS] $name" -ForegroundColor Green
    } else {
        Write-Host " [FAIL] $name - $details" -ForegroundColor Red
    }
}

# 1. Check required project files
$requiredFiles = @(
    "index.html",
    "server.ps1",
    "start-server.bat",
    "package.json",
    "tsconfig.json",
    "vite.config.ts",
    ".env.example",
    "data\database.json",
    "data\schema.sql",
    "src\app.js",
    "src\style.css",
    "src\types\index.ts",
    "src\services\i18n.ts",
    "server\index.ts",
    "client.html",
    "open-client.bat"
)

foreach ($f in $requiredFiles) {
    $fullPath = Join-Path $ProjectDir $f
    Assert-Check "File exists: $f" (Test-Path $fullPath) "Not found at $fullPath"
}

# 2. Check JSON database validity
$dbFile = Join-Path $ProjectDir "data\database.json"
$db = $null
try {
    $raw = [System.IO.File]::ReadAllText($dbFile, [System.Text.Encoding]::UTF8)
    $db = $raw | ConvertFrom-Json
    Assert-Check "data\database.json is valid JSON" ($null -ne $db)
} catch {
    Assert-Check "data\database.json is valid JSON" $false $_.Exception.Message
}

if ($db) {
    # 3. Check data entities
    Assert-Check "City settings present (Bishkek)" ($null -ne $db.settings)
    Assert-Check "Users registered (>= 5 roles)" ($db.users.Count -ge 5)
    Assert-Check "Emergency units registered (>= 4)" ($db.emergencyUnits.Count -ge 4)
    Assert-Check "Incidents seeded (>= 8)" ($db.incidents.Count -ge 8)
    Assert-Check "CCTV cameras seeded (>= 8)" ($db.cameras.Count -ge 8)
    Assert-Check "IoT sensors seeded (>= 6)" ($db.sensors.Count -ge 6)
    Assert-Check "Traffic segments seeded (>= 3)" ($db.trafficSegments.Count -ge 3)
    Assert-Check "Traffic events seeded (>= 2)" ($db.trafficEvents.Count -ge 2)
    Assert-Check "Streetlights seeded (>= 3)" ($db.streetlights.Count -ge 3)
    Assert-Check "Citizen reports seeded (>= 3)" ($db.citizenReports.Count -ge 3)
    Assert-Check "Notifications seeded (>= 3)" ($db.notifications.Count -ge 3)
    Assert-Check "Integrations configured (>= 5)" ($db.integrations.Count -ge 5)
    Assert-Check "Audit logs active (>= 3)" ($db.auditLogs.Count -ge 3)

    # 4. Check Bishkek coordinates
    $coordsValid = $true
    foreach ($inc in $db.incidents) {
        $lat = [double]$inc.coords[0]
        $lng = [double]$inc.coords[1]
        if ($lat -lt 42.7 -or $lat -gt 43.0 -or $lng -lt 74.4 -or $lng -gt 74.8) {
            $coordsValid = $false
        }
    }
    Assert-Check "All incident GPS coordinates are inside Bishkek bounds" $coordsValid

    # 5. Check RBAC roles
    $roles = $db.users | Select-Object -ExpandProperty role
    $hasAllRoles = ($roles -contains "admin") -and ($roles -contains "dispatcher") -and ($roles -contains "operator") -and ($roles -contains "analyst") -and ($roles -contains "citizen")
    Assert-Check "RBAC covers all 5 roles (Admin, Dispatcher, Operator, Analyst, Citizen)" $hasAllRoles

    # 6. Check sensor thresholds (either upper-bound: warning < critical, or lower-bound: warning > critical)
    $sensorsValid = $true
    foreach ($s in $db.sensors) {
        if ($null -eq $s.warningThreshold -or $null -eq $s.criticalThreshold -or $s.warningThreshold -eq $s.criticalThreshold) {
            $sensorsValid = $false
        }
    }
    Assert-Check "Sensor thresholds are distinct and configured" $sensorsValid
}

Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "TEST RESULT: $PassedTests / $TotalTests tests passed successfully!" -ForegroundColor Green
Write-Host "============================================================" -ForegroundColor Cyan

if ($PassedTests -ne $TotalTests) {
    exit 1
}
