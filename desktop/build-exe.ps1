param(
  [string]$OutDir = "dist-desktop",
  [string]$ExeName = "VoxLine.exe"
)

$ErrorActionPreference = "Stop"

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$sourcePath = Join-Path $scriptDir "VoxLineLauncher.cs"
$iconPath = Join-Path $scriptDir "voxline.ico"
$outputDir = Join-Path $scriptDir $OutDir
$outputPath = Join-Path $outputDir $ExeName

$cscCandidates = @(
  "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe",
  "$env:WINDIR\Microsoft.NET\Framework\v4.0.30319\csc.exe"
)

$cscPath = $cscCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $cscPath) {
  throw "Built-in .NET Framework compiler (csc.exe) was not found."
}

New-Item -ItemType Directory -Force -Path $outputDir | Out-Null

$compileArgs = @(
  "/nologo",
  "/target:winexe",
  "/optimize+",
  "/r:System.Windows.Forms.dll",
  "/out:$outputPath"
)

if (Test-Path $iconPath) {
  $compileArgs += "/win32icon:$iconPath"
}

$compileArgs += $sourcePath

& $cscPath @compileArgs
if ($LASTEXITCODE -ne 0) {
  throw "Compilation failed with exit code $LASTEXITCODE"
}

$hash = (Get-FileHash -Path $outputPath -Algorithm SHA256).Hash.ToLower()
"$hash  $ExeName" | Set-Content -Path "$outputPath.sha256" -NoNewline

Write-Host "Built $outputPath"
Write-Host "SHA256: $hash"
