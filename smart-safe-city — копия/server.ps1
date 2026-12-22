# Smart City «Безопасный город» — Встроенный HTTP & REST API Сервер
# Файл: server.ps1

$ErrorActionPreference = "Stop"
$Port = 3000
$BaseDir = $PSScriptRoot
$DbFile = Join-Path $BaseDir "data\database.json"
$SeedFile = Join-Path $BaseDir "data\database.seed.json"

Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "   СИТУАЦИОННЫЙ ЦЕНТР «БЕЗОПАСНЫЙ ГОРОД»" -ForegroundColor Green
Write-Host "   Единая цифровая платформа мониторинга и безопасности" -ForegroundColor White
Write-Host "============================================================" -ForegroundColor Cyan

if (-not (Test-Path $DbFile)) {
    Write-Host "[ОШИБКА] База данных не найдена: $DbFile" -ForegroundColor Red
    exit 1
}

# Эталонная копия демо-данных (для кнопки «Сбросить демо-данные»)
if (-not (Test-Path $SeedFile)) { Copy-Item $DbFile $SeedFile }

function Get-Db {
    $raw = [System.IO.File]::ReadAllText($DbFile, [System.Text.Encoding]::UTF8)
    return ($raw | ConvertFrom-Json)
}

function Save-Db ($db) {
    $json = $db | ConvertTo-Json -Depth 20
    [System.IO.File]::WriteAllText($DbFile, $json, [System.Text.Encoding]::UTF8)
}

# Инициализация HttpListener
$Listener = New-Object System.Net.HttpListener
$Prefix = "http://localhost:$Port/"

try {
    $Listener.Prefixes.Add($Prefix)
    $Listener.Start()
} catch {
    $Port = 8080
    $Prefix = "http://localhost:$Port/"
    $Listener = New-Object System.Net.HttpListener
    $Listener.Prefixes.Add($Prefix)
    $Listener.Start()
}

Write-Host "[OK] Сервер успешно запущен: $Prefix" -ForegroundColor Green
Write-Host "[ИНФО] Откройте в браузере: $Prefix" -ForegroundColor Yellow
Write-Host "[ИНФО] Для остановки нажмите Ctrl+C" -ForegroundColor Gray
try { Start-Process $Prefix } catch {}

# Таблица MIME типов
$MimeTypes = @{
    ".html" = "text/html; charset=utf-8"
    ".htm"  = "text/html; charset=utf-8"
    ".css"  = "text/css; charset=utf-8"
    ".js"   = "application/javascript; charset=utf-8"
    ".mjs"  = "application/javascript; charset=utf-8"
    ".ts"   = "application/javascript; charset=utf-8"
    ".tsx"  = "application/javascript; charset=utf-8"
    ".json" = "application/json; charset=utf-8"
    ".png"  = "image/png"
    ".jpg"  = "image/jpeg"
    ".svg"  = "image/svg+xml"
    ".ico"  = "image/x-icon"
}

while ($Listener.IsListening) {
    try {
        $Context = $Listener.GetContext()
        $Request = $Context.Request
        $Response = $Context.Response

        # CORS заголовки
        $Response.AddHeader("Access-Control-Allow-Origin", "*")
        $Response.AddHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
        $Response.AddHeader("Access-Control-Allow-Headers", "Content-Type, Authorization")

        if ($Request.HttpMethod -eq "OPTIONS") {
            $Response.StatusCode = 200
            $Response.Close()
            continue
        }

        $RawUrl = $Request.Url.AbsolutePath
        $Method = $Request.HttpMethod

        # Чтение тела запроса для POST/PUT
        $Body = ""
        if ($Request.HasEntityBody) {
            $Reader = New-Object System.IO.StreamReader($Request.InputStream, $Request.ContentEncoding)
            $Body = $Reader.ReadToEnd()
            $Reader.Close()
        }

        # -------------------------------------------------------------
        # REST API МАРШРУТЫ
        # -------------------------------------------------------------
        if ($RawUrl -eq "/api/db" -and $Method -eq "GET") {
            $raw = [System.IO.File]::ReadAllText($DbFile, [System.Text.Encoding]::UTF8)
            $buffer = [System.Text.Encoding]::UTF8.GetBytes($raw)
            $Response.ContentType = "application/json; charset=utf-8"
            $Response.ContentLength64 = $buffer.Length
            $Response.OutputStream.Write($buffer, 0, $buffer.Length)
            $Response.Close()
            continue
        }

        if ($RawUrl -eq "/api/db/reset" -and $Method -eq "POST") {
            Copy-Item $SeedFile $DbFile -Force
            $buffer = [System.Text.Encoding]::UTF8.GetBytes('{"success": true, "message": "База данных сброшена к начальному состоянию"}')
            $Response.ContentType = "application/json; charset=utf-8"
            $Response.ContentLength64 = $buffer.Length
            $Response.OutputStream.Write($buffer, 0, $buffer.Length)
            $Response.Close()
            continue
        }

        # POST /api/db/save (полная замена базы данных — сырой JSON без перекодирования)
        if ($RawUrl -eq "/api/db/save" -and $Method -eq "POST") {
            $ok = $false
            try {
                $null = $Body | ConvertFrom-Json   # проверка валидности
                [System.IO.File]::WriteAllText($DbFile, $Body, (New-Object System.Text.UTF8Encoding($false)))
                $ok = $true
            } catch { Write-Host "[ОШИБКА СОХРАНЕНИЯ]: $_" -ForegroundColor DarkRed }
            $buffer = [System.Text.Encoding]::UTF8.GetBytes($(if ($ok) { '{"success": true}' } else { '{"success": false}' }))
            if (-not $ok) { $Response.StatusCode = 400 }
            $Response.ContentType = "application/json; charset=utf-8"
            $Response.ContentLength64 = $buffer.Length
            $Response.OutputStream.Write($buffer, 0, $buffer.Length)
            $Response.Close()
            continue
        }

        # GET /api/incidents
        if ($RawUrl -eq "/api/incidents" -and $Method -eq "GET") {
            $db = Get-Db
            $json = $db.incidents | ConvertTo-Json -Depth 10
            $buffer = [System.Text.Encoding]::UTF8.GetBytes($json)
            $Response.ContentType = "application/json; charset=utf-8"
            $Response.ContentLength64 = $buffer.Length
            $Response.OutputStream.Write($buffer, 0, $buffer.Length)
            $Response.Close()
            continue
        }

        # POST /api/incidents (Создание инцидента)
        if ($RawUrl -eq "/api/incidents" -and $Method -eq "POST") {
            $db = Get-Db
            $newInc = $Body | ConvertFrom-Json
            
            # Генерация ID
            $rnd = Get-Random -Minimum 1051 -Maximum 9999
            if (-not $newInc.id) {
                $newInc | Add-Member -MemberType NoteProperty -Name "id" -Value "INC-2026-$rnd"
            }
            if (-not $newInc.createdAt) {
                $newInc | Add-Member -MemberType NoteProperty -Name "createdAt" -Value ((Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ"))
            }
            $newInc | Add-Member -MemberType NoteProperty -Name "updatedAt" -Value ((Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ"))

            $incList = [System.Collections.ArrayList]@($db.incidents)
            $incList.Insert(0, $newInc)
            $db.incidents = $incList

            # Добавление аудита
            $logEntry = [PSCustomObject]@{
                id = "log-" + (Get-Random -Minimum 1000 -Maximum 9999)
                timestamp = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
                userName = "Диспетчер"
                role = "dispatcher"
                action = "CREATE_INCIDENT"
                target = "Инцидент " + $newInc.id
                details = $newInc.title
            }
            $logList = [System.Collections.ArrayList]@($db.auditLogs)
            $logList.Insert(0, $logEntry)
            $db.auditLogs = $logList

            # Уведомление, если инцидент критический
            if ($newInc.severity -eq "critical" -or $newInc.severity -eq "high") {
                $notif = [PSCustomObject]@{
                    id = "notif-" + (Get-Random -Minimum 100 -Maximum 999)
                    title = "КРИТИЧЕСКИЙ ИНЦИДЕНТ: " + $newInc.title
                    message = "Зарегистрировано происшествие: " + $newInc.address + " (" + $newInc.district + ")"
                    severity = $newInc.severity
                    timestamp = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
                    read = $false
                    linkModule = "incidents"
                    linkId = $newInc.id
                }
                $notifList = [System.Collections.ArrayList]@($db.notifications)
                $notifList.Insert(0, $notif)
                $db.notifications = $notifList
            }

            Save-Db $db
            $respJson = $newInc | ConvertTo-Json -Depth 10
            $buffer = [System.Text.Encoding]::UTF8.GetBytes($respJson)
            $Response.ContentType = "application/json; charset=utf-8"
            $Response.ContentLength64 = $buffer.Length
            $Response.OutputStream.Write($buffer, 0, $buffer.Length)
            $Response.Close()
            continue
        }

        # PUT /api/incidents/:id (Обновление инцидента)
        if ($RawUrl -match "^/api/incidents/(INC-[0-9\-]+)$" -and $Method -eq "PUT") {
            $incId = $Matches[1]
            $db = Get-Db
            $payload = $Body | ConvertFrom-Json
            
            for ($i = 0; $i -lt $db.incidents.Count; $i++) {
                if ($db.incidents[$i].id -eq $incId) {
                    # Обновляем поля
                    foreach ($prop in $payload.PSObject.Properties) {
                        $db.incidents[$i] | Add-Member -MemberType NoteProperty -Name $prop.Name -Value $prop.Value -Force
                    }
                    $db.incidents[$i].updatedAt = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
                    break
                }
            }

            Save-Db $db
            $respJson = '{"success": true, "id": "' + $incId + '"}'
            $buffer = [System.Text.Encoding]::UTF8.GetBytes($respJson)
            $Response.ContentType = "application/json; charset=utf-8"
            $Response.ContentLength64 = $buffer.Length
            $Response.OutputStream.Write($buffer, 0, $buffer.Length)
            $Response.Close()
            continue
        }

        # POST /api/ai/chat (Интеллектуальный помощник диспетчера)
        if ($RawUrl -eq "/api/ai/chat" -and $Method -eq "POST") {
            $db = Get-Db
            $reqObj = $Body | ConvertFrom-Json
            $q = if ($reqObj.query) { $reqObj.query.ToLower() } else { "" }

            $answer = "Я анализирую городские данные по вашему запросу. "
            $citations = @()

            if ($q -match "критическ" -or $q -match "critical") {
                $crits = @($db.incidents | Where-Object { $_.severity -eq "critical" -and $_.status -ne "closed" })
                $answer = "В настоящее время зафиксировано " + $crits.Count + " активных критических инцидентов: "
                foreach ($c in $crits) {
                    $answer += "• [" + $c.id + "] " + $c.title + " (" + $c.address + "); "
                    $citations += $c.id
                }
            } elseif ($q -match "район" -or $q -match "статистик" -or $q -match "где больше") {
                $districts = $db.incidents | Group-Object district | Sort-Object Count -Descending
                $top = $districts[0]
                $answer = "Наибольшее количество инцидентов зарегистрировано в районе «" + $top.Name + "» (" + $top.Count + " инцидентов). Всего по городу: " + $db.incidents.Count + "."
                $citations += "Аналитический срез по районам"
            } elseif ($q -match "датчик" -or $q -match "sensor" -or $q -match "превыш") {
                $warns = @($db.sensors | Where-Object { $_.status -eq "critical" -or $_.status -eq "warning" })
                $answer = "Внимания требуют " + $warns.Count + " датчиков: "
                foreach ($s in $warns) {
                    $answer += "• " + $s.name + " (" + $s.currentValue + " " + $s.unit + ", статус: " + $s.statusLabel + "); "
                    $citations += $s.id
                }
            } elseif ($q -match "камер" -or $q -match "camera" -or $q -match "связ") {
                $off = @($db.cameras | Where-Object { $_.status -eq "offline" })
                $answer = "Всего подключено " + $db.cameras.Count + " камер. Из них недоступно: " + $off.Count + " (Камера " + $off[0].name + " не отвечает более 2 часов)."
                $citations += $off[0].id
            } elseif ($q -match "служб" -or $q -match "мчс" -or $q -match "милици" -or $q -match "скор") {
                $ready = @($db.emergencyUnits | Where-Object { $_.status -eq "ready" })
                $enRoute = @($db.emergencyUnits | Where-Object { $_.status -eq "en_route" -or $_.status -eq "on_scene" })
                $answer = "Статус служб реагирования: " + $ready.Count + " экипажей готовы к выезду, " + $enRoute.Count + " экипажей на вызове/на месте."
                $citations += "Реестр оперативных подразделений"
            } else {
                $answer = "По текущим городским данным: активных инцидентов — " + $db.incidents.Count + ", камер онлайн — " + (@($db.cameras | Where-Object {$_.status -eq 'online'})).Count + " из " + $db.cameras.Count + ", среднее время реагирования — 6.8 минут. Уточните, по какому разделу (инциденты, датчики, камеры, транспорт) вам нужна сводка."
                $citations += "Сводка Ситуационного центра"
            }

            $aiResp = [PSCustomObject]@{
                id = "ai-msg-" + (Get-Random -Minimum 1000 -Maximum 9999)
                role = "assistant"
                text = $answer
                citations = $citations
                timestamp = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
            }

            $respJson = $aiResp | ConvertTo-Json -Depth 5
            $buffer = [System.Text.Encoding]::UTF8.GetBytes($respJson)
            $Response.ContentType = "application/json; charset=utf-8"
            $Response.ContentLength64 = $buffer.Length
            $Response.OutputStream.Write($buffer, 0, $buffer.Length)
            $Response.Close()
            continue
        }

        # -------------------------------------------------------------
        # ОБСЛУЖИВАНИЕ СТАТИЧЕСКИХ ФАЙЛОВ
        # -------------------------------------------------------------
        $FilePath = $RawUrl.TrimStart('/')
        if ([string]::IsNullOrWhiteSpace($FilePath)) {
            $FilePath = "index.html"
        }
        $LocalFile = Join-Path $BaseDir $FilePath
        $FullLocal = [System.IO.Path]::GetFullPath($LocalFile)
        if (-not $FullLocal.StartsWith([System.IO.Path]::GetFullPath($BaseDir))) {
            $Response.StatusCode = 403
            $Response.Close()
            continue
        }

        if (-not (Test-Path $LocalFile)) {
            # Если запрос не найден, пробуем index.html (для SPA роутинга)
            $LocalFile = Join-Path $BaseDir "index.html"
        }

        if (Test-Path $LocalFile) {
            $ext = [System.IO.Path]::GetExtension($LocalFile).ToLower()
            $mime = if ($MimeTypes.ContainsKey($ext)) { $MimeTypes[$ext] } else { "application/octet-stream" }
            $bytes = [System.IO.File]::ReadAllBytes($LocalFile)
            $Response.ContentType = $mime
            $Response.AddHeader("Cache-Control", "no-cache")
            $Response.ContentLength64 = $bytes.Length
            $Response.OutputStream.Write($bytes, 0, $bytes.Length)
            $Response.Close()
        } else {
            $Response.StatusCode = 404
            $Response.Close()
        }
    } catch {
        # Игнорировать прерывания при выходе
        if (-not $Listener.IsListening) { break }
        Write-Host "[ОШИБКА ОБРАБОТКИ]: $_" -ForegroundColor DarkRed
    }
}
