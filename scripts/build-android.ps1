$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path $PSScriptRoot -Parent
Push-Location $projectRoot
try {
    $javaCandidates = @($env:RECONNECTION_JAVA_HOME, 'C:\Program Files\Android\Android Studio\jbr', $env:JAVA_HOME)
    $gameJavaHome = $javaCandidates | Where-Object { $_ -and (Test-Path -LiteralPath (Join-Path $_ 'bin/java.exe')) } | Select-Object -First 1
    if (-not $gameJavaHome) { throw 'Install JDK 21 or set RECONNECTION_JAVA_HOME first.' }
    $env:JAVA_HOME = $gameJavaHome
    if (-not $env:ANDROID_HOME) { $env:ANDROID_HOME = Join-Path $env:LOCALAPPDATA 'Android\Sdk' }
    if (-not (Test-Path -LiteralPath $env:ANDROID_HOME)) { throw 'Set ANDROID_HOME to the Android SDK directory.' }
    $env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
    $env:CAP_TELEMETRY_DISABLED = '1'
    & npm.cmd run build
    if ($LASTEXITCODE -ne 0) { throw 'Game build failed.' }
    & npx.cmd cap sync android
    if ($LASTEXITCODE -ne 0) { throw 'Native sync failed.' }
    Push-Location android
    try {
        & .\gradlew.bat "-Dorg.gradle.java.home=$gameJavaHome" --no-daemon assembleDebug
        if ($LASTEXITCODE -ne 0) { throw 'Android build failed.' }
    } finally { Pop-Location }
    $gamePackage = Get-Content package.json -Raw | ConvertFrom-Json
    $releaseFolder = Join-Path $projectRoot 'release'
    New-Item -ItemType Directory -Path $releaseFolder -Force | Out-Null
    $apkDestination = Join-Path $releaseFolder ("ReConnection-Android-" + $gamePackage.version + '-debug.apk')
    Copy-Item -LiteralPath android/app/build/outputs/apk/debug/app-debug.apk -Destination $apkDestination
    $hashAlgorithm = [Security.Cryptography.SHA256]::Create()
    $apkStream = [IO.File]::OpenRead($apkDestination)
    try { $apkHash = ([BitConverter]::ToString($hashAlgorithm.ComputeHash($apkStream))).Replace('-', '').ToLowerInvariant() }
    finally { $apkStream.Dispose(); $hashAlgorithm.Dispose() }
    [IO.File]::WriteAllText($apkDestination + '.sha256', $apkHash + '  ' + (Split-Path $apkDestination -Leaf) + [Environment]::NewLine)
    Write-Output $apkDestination
} finally { Pop-Location }
