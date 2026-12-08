# Builds a ready-to-deploy copy of Tiny BRE into one folder.
#
# Copyright (c) 2026 Thorsten Kummerow
# Author: Thorsten Kummerow

<#
.SYNOPSIS
    Builds a ready-to-deploy copy of Tiny BRE: generates the geodata, then publishes the server
    (frontend and data included) into one folder that only needs to be copied to the server.

.DESCRIPTION
    1. Runs tools/TinyBre.Prep, which downloads OpenStreetMap and LoD2 data (cached under
       tools/cache, so later runs are fast) and writes src/TinyBre.Server/wwwroot/data.
    2. Runs "dotnet publish" in Release configuration into the output folder (emptied first).
    3. Checks that the geodata made it into the output.

    The output contains no App_Data folder: the parked aircraft state lives only on the server.
    When updating, copy the new files over the old ones (or keep App_Data aside), so that it
    survives.

.PARAMETER Output
    Target folder, relative to the repository root or absolute. Default: publish

.PARAMETER SkipPrep
    Reuse the geodata already in wwwroot/data instead of running the prep tool.

.PARAMETER RefreshOsm
    Query Overpass again instead of using the cached OpenStreetMap download.

.PARAMETER Runtime
    Optional runtime identifier, e.g. linux-x64 or win-x64. Produces a self-contained build that
    runs without an installed .NET runtime. Without it the build is framework-dependent and needs
    the ASP.NET Core 10 runtime on the server.

.EXAMPLE
    ./publish.ps1
    ./publish.ps1 -SkipPrep
    ./publish.ps1 -RefreshOsm -Runtime linux-x64 -Output C:\deploy\tiny-bre
#>
[CmdletBinding()]
param(
    [string]$Output = 'publish',
    [switch]$SkipPrep,
    [switch]$RefreshOsm,
    [string]$Runtime
)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$server = Join-Path $root 'src/TinyBre.Server'
$prep = Join-Path $root 'tools/TinyBre.Prep'
$dataDir = Join-Path $server 'wwwroot/data'
$dataFiles = @('airport.json', 'buildings.bin', 'buildings.json')
$outDir = if ([System.IO.Path]::IsPathRooted($Output)) { $Output } else { Join-Path $root $Output }

function Invoke-Step([string]$title, [scriptblock]$action) {
    Write-Host ''
    Write-Host "== $title" -ForegroundColor Cyan
    & $action
    if ($LASTEXITCODE -ne 0) { throw "$title failed (exit code $LASTEXITCODE)." }
}

if (-not (Get-Command dotnet -ErrorAction SilentlyContinue)) {
    throw 'The .NET SDK (dotnet) was not found. Install the .NET 10 SDK first.'
}

# 1. geodata
if ($SkipPrep) {
    $missing = $dataFiles | Where-Object { -not (Test-Path (Join-Path $dataDir $_)) }
    if ($missing) { throw "-SkipPrep, but geodata is missing in ${dataDir}: $($missing -join ', ')" }
    Write-Host 'Using the existing geodata (-SkipPrep).'
} else {
    $command = if ($RefreshOsm) { 'refresh' } else { 'all' }
    Invoke-Step "Generating geodata (prep tool, '$command')" {
        dotnet run --project $prep -c Release -- $command
    }
}

# 2. publish
if (Test-Path $outDir) {
    # never wipe something that does not look like an earlier publish output
    $looksLikeOutput = (Test-Path (Join-Path $outDir 'TinyBre.Server.dll')) -or
                       (Test-Path (Join-Path $outDir 'TinyBre.Server.exe')) -or
                       -not (Get-ChildItem $outDir -Force | Select-Object -First 1)
    if (-not $looksLikeOutput) { throw "$outDir exists and does not look like a Tiny BRE publish folder; choose another -Output." }
    Remove-Item $outDir -Recurse -Force
}
$publishArgs = @('publish', $server, '-c', 'Release', '-o', $outDir)
if ($Runtime) { $publishArgs += @('-r', $Runtime, '--self-contained', 'true') }
Invoke-Step 'Publishing the server' { dotnet @publishArgs }

# 3. check
$outData = Join-Path $outDir 'wwwroot/data'
$missing = $dataFiles | Where-Object { -not (Test-Path (Join-Path $outData $_)) }
if ($missing) { throw "The published output lacks geodata: $($missing -join ', ')" }

$size = (Get-ChildItem $outDir -Recurse -File | Measure-Object Length -Sum).Sum / 1MB
$contact = (Get-Content (Join-Path $outDir 'appsettings.json') -Raw | ConvertFrom-Json).TinyBre.Contact

Write-Host ''
Write-Host "Done: $outDir ($([math]::Round($size, 1)) MB)" -ForegroundColor Green
Write-Host "Contact in the User-Agent: $contact (TinyBre:Contact in appsettings.json, or TinyBre__Contact)"
Write-Host 'Copy the whole folder to the server and start it there, e.g.:'
if ($Runtime -and $Runtime.StartsWith('win')) {
    Write-Host '  set ASPNETCORE_URLS=http://127.0.0.1:5024 && TinyBre.Server.exe'
} elseif ($Runtime) {
    Write-Host '  ASPNETCORE_URLS=http://127.0.0.1:5024 ./TinyBre.Server'
} else {
    Write-Host '  ASPNETCORE_URLS=http://127.0.0.1:5024 dotnet TinyBre.Server.dll'
}
