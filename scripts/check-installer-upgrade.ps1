# Silent-mode upgrade checks for the installer, using a separate test identity so nothing is
# shared with a real Sentinel install. See docs/RELEASING.md, "Upgrades", for how to build the
# two installers and run this through an unpackaged process.
# Usage: check-installer-upgrade.ps1 -Old <0.1.0 setup.exe> -New <0.1.1 setup.exe> -Work <folder>
param([Parameter(Mandatory)][string]$Old, [Parameter(Mandatory)][string]$New, [Parameter(Mandatory)][string]$Work,
    [switch]$IncludeRunningApp)
$ErrorActionPreference = 'Stop'

$name = 'SentinelUpgradeTest'
$id = 'dev.sentinel.upgradetest'
$a = Join-Path $Work 'A\SentinelUpgradeTest'
$b = Join-Path $Work 'B\SentinelUpgradeTest'
$uninstKey = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\$name"
$manuKey = "HKCU:\Software\Sentinel\$name"
$runKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
$data = Join-Path $env:LOCALAPPDATA $id
$startLnk = Join-Path ([Environment]::GetFolderPath('Programs')) "$name.lnk"
$deskLnk = Join-Path ([Environment]::GetFolderPath('Desktop')) "$name.lnk"
$script:failed = 0

# Everything belonging to a real install, to prove at the end that none of it changed.
function Get-RealState {
    $keys = 'HKCU:\Software\Sentinel\Sentinel',
        'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Sentinel'
    $state = foreach ($k in $keys) {
        $p = Get-ItemProperty $k -ErrorAction SilentlyContinue
        if ($p) { $p.PSObject.Properties | Where-Object Name -notlike 'PS*' | ForEach-Object { "$k $($_.Name)=$($_.Value)" } }
    }
    $state += "Run=" + (Get-ItemProperty $runKey).Sentinel
    $lnks = (Join-Path ([Environment]::GetFolderPath('Programs')) 'Sentinel.lnk'),
        (Join-Path ([Environment]::GetFolderPath('Desktop')) 'Sentinel.lnk')
    foreach ($l in $lnks) { if (Test-Path $l) { $state += "$l " + (Get-FileHash $l).Hash } else { $state += "$l absent" } }
    $dir = (Get-ItemProperty 'HKCU:\Software\Sentinel\Sentinel' -ErrorAction SilentlyContinue).'(default)'
    if ($dir -and (Test-Path $dir)) { $state += Get-ChildItem $dir -File | ForEach-Object { "$($_.FullName) $((Get-FileHash $_.FullName).Hash)" } }
    $state -join "`n"
}

function Check([string]$what, [bool]$ok) {
    if ($ok) { "  PASS  $what" } else { "  FAIL  $what"; $script:failed++ }
}
function Install([string]$setup, [string]$dir, [string]$extra = '') {
    # /D= must be last and unquoted.
    $p = Start-Process $setup -ArgumentList "/S $extra /D=$dir" -PassThru
    if (-not $p.WaitForExit(180000)) { $p.Kill(); throw "installer did not finish: $setup" }
    $p.ExitCode
}
function Target([string]$lnk) {
    if (-not (Test-Path $lnk)) { return $null }
    (New-Object -ComObject WScript.Shell).CreateShortcut($lnk).TargetPath
}
function RunValue { (Get-ItemProperty $runKey).$name }
function Set-SignIn([string]$dir) { Set-ItemProperty $runKey -Name $name -Value "`"$dir\sentinel-app.exe`" --background" }
function Seed-Data {
    New-Item -ItemType Directory -Force "$data\logs" | Out-Null
    Set-Content "$data\sentinel.db" ('database ' + [guid]::NewGuid())
    Set-Content "$data\logs\sentinel.log" 'log'
    (Get-FileHash "$data\sentinel.db").Hash
}
function Reset-Test {
    Get-Process sentinel-app -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "$Work\*" } | Stop-Process -Force
    foreach ($d in $a, $b) {
        if (Test-Path "$d\uninstall.exe") { Start-Process "$d\uninstall.exe" -ArgumentList "/S _?=$d" -Wait }
    }
    Remove-ItemProperty $runKey -Name $name -ErrorAction SilentlyContinue
    foreach ($p in $uninstKey, $manuKey, $data, $startLnk, $deskLnk, "$Work\A", "$Work\B") {
        if ($p -notlike '*UpgradeTest*' -and $p -notlike '*upgradetest*' -and $p -notlike "$Work\*") { throw "refusing to remove $p" }
        if (Test-Path $p) { Remove-Item $p -Recurse -Force }
    }
}
function Assert-Installed([string]$dir, [string]$version) {
    $u = Get-ItemProperty $uninstKey -ErrorAction SilentlyContinue
    Check "uninstall entry is $version" ($u.DisplayVersion -eq $version)
    Check 'uninstall entry names the install folder' ($u.UninstallString -eq "`"$dir\uninstall.exe`"")
    $entries = @(Get-ChildItem 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall' | Where-Object { $_.PSChildName -like "$name*" })
    Check 'exactly one uninstall entry' ($entries.Count -eq 1)
    Check 'program and uninstaller present' ((Test-Path "$dir\sentinel-app.exe") -and (Test-Path "$dir\uninstall.exe"))
    Check 'Start Menu shortcut starts it' ((Target $startLnk) -eq "$dir\sentinel-app.exe")
}

if (Test-Path $uninstKey) { throw "a previous test install is still registered: $uninstKey" }
$realBefore = Get-RealState
New-Item -ItemType Directory -Force $Work | Out-Null
try {
    "1. Upgrade into the same folder, sign-in start on"
    Check 'old installs' ((Install $Old $a) -eq 0)
    $db = Seed-Data; Set-SignIn $a
    $oldExe = (Get-FileHash "$a\sentinel-app.exe").Hash
    Check 'new installs' ((Install $New $a) -eq 0)
    Assert-Installed $a '0.1.1'
    Check 'program was replaced' ((Get-FileHash "$a\sentinel-app.exe").Hash -ne $oldExe)
    Check 'database unchanged' ((Get-FileHash "$data\sentinel.db").Hash -eq $db)
    Check 'sign-in entry kept' ((RunValue) -eq "`"$a\sentinel-app.exe`" --background")
    Reset-Test

    "2. Upgrade into a different folder, sign-in start on, desktop shortcut present"
    Check 'old installs' ((Install $Old $a) -eq 0)
    $db = Seed-Data; Set-SignIn $a
    Check 'desktop shortcut exists before' ((Target $deskLnk) -eq "$a\sentinel-app.exe")
    Check 'new installs' ((Install $New $b) -eq 0)
    Assert-Installed $b '0.1.1'
    Check 'old program files and folder removed' (-not (Test-Path $a))
    Check 'database unchanged' ((Get-FileHash "$data\sentinel.db").Hash -eq $db)
    Check 'logs kept' (Test-Path "$data\logs\sentinel.log")
    Check 'sign-in entry points at the new program' ((RunValue) -eq "`"$b\sentinel-app.exe`" --background")
    Check 'desktop shortcut starts the new program' ((Target $deskLnk) -eq "$b\sentinel-app.exe")
    Reset-Test

    "3. Different folder with /NS (shortcuts not recreated by the template)"
    Check 'old installs' ((Install $Old $a) -eq 0)
    Check 'new installs' ((Install $New $b '/NS') -eq 0)
    Check 'Start Menu shortcut retargeted' ((Target $startLnk) -eq "$b\sentinel-app.exe")
    Check 'desktop shortcut retargeted' ((Target $deskLnk) -eq "$b\sentinel-app.exe")
    Check 'sign-in entry not created when it was off' ($null -eq (RunValue))
    Reset-Test

    "4. Old folder also holds a file Sentinel did not install (stands for the quarantine)"
    Check 'old installs' ((Install $Old $a) -eq 0)
    New-Item -ItemType Directory -Force "$a\.sentinel-quarantine" | Out-Null
    Set-Content "$a\.sentinel-quarantine\item.bin" 'keep me'
    Check 'new installs' ((Install $New $b) -eq 0)
    Check 'program files removed' ((-not (Test-Path "$a\sentinel-app.exe")) -and (-not (Test-Path "$a\uninstall.exe")))
    Check 'other file kept' ((Get-Content "$a\.sentinel-quarantine\item.bin") -eq 'keep me')
    Reset-Test

    "5. A remembered folder that is no longer registered is left alone"
    Check 'old installs' ((Install $Old $a) -eq 0)
    Start-Process "$a\uninstall.exe" -ArgumentList "/S _?=$a" -Wait
    New-Item -ItemType Directory -Force $a | Out-Null
    # A stand-in for somebody else's uninstaller: it is the test installer, which would install if run.
    Copy-Item $Old "$a\uninstall.exe" -Force
    Set-Content "$a\sentinel-app.exe" 'not ours'
    $foreign = (Get-FileHash "$a\uninstall.exe").Hash
    Check 'new installs' ((Install $New $b) -eq 0)
    Check 'unregistered folder untouched' ((Test-Path "$a\sentinel-app.exe") -and ((Get-FileHash "$a\uninstall.exe").Hash -eq $foreign))
    Remove-Item "$a\uninstall.exe", "$a\sentinel-app.exe"
    Reset-Test

    if (-not $IncludeRunningApp) { "6. SKIPPED (opens a Sentinel window; pass -IncludeRunningApp)" }
    else {
    "6. Old copy running from the old folder (silent install closes it)"
    # The single-instance name is fixed in the app, so a running real Sentinel would swallow the start.
    if (Get-Process sentinel-app -ErrorAction SilentlyContinue) { throw 'close Sentinel before this check' }
    Check 'old installs' ((Install $Old $a) -eq 0)
    $proc = Start-Process "$a\sentinel-app.exe" -ArgumentList '--background' -PassThru
    Start-Sleep -Seconds 4
    Check 'old copy is running' (-not $proc.HasExited)
    Check 'new installs' ((Install $New $b) -eq 0)
    $proc.Refresh()
    Check 'old copy was closed' $proc.HasExited
    Check 'old program files and folder removed' (-not (Test-Path $a))
    Assert-Installed $b '0.1.1'
    Reset-Test
    }

    "7. Uninstalling the upgraded copy leaves data, removes entry and sign-in start"
    Check 'old installs' ((Install $Old $a) -eq 0)
    Check 'new installs' ((Install $New $a) -eq 0)
    $db = Seed-Data; Set-SignIn $a
    Start-Process "$a\uninstall.exe" -ArgumentList "/S _?=$a" -Wait
    Check 'uninstall entry removed' (-not (Test-Path $uninstKey))
    Check 'sign-in entry removed' ($null -eq (RunValue))
    Check 'database kept' ((Get-FileHash "$data\sentinel.db").Hash -eq $db)
}
finally {
    Reset-Test
    if (Test-Path $Work) { Remove-Item $Work -Recurse -Force }
}
"Real install state"
Check 'unchanged by these checks' ((Get-RealState) -eq $realBefore)
"FAILURES: $script:failed"
