[CmdletBinding()]
param(
  [string]$InstallRoot
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$ProgressPreference = 'SilentlyContinue'

$owner = 'alihaidar0302010-blip'
$repository = 'Stonic-2-'
$releaseTag = 'stonic2-runtime-20261230'
$assets = @(
  @{
    Name = 'stonic2-runtime-core.zip'
    Sha256 = '37e521720c2ba69deae090e7a835d0666aca76559185610d5591ff3059c260be'
  },
  @{
    Name = 'stonic2-runtime-ai.zip'
    Sha256 = '10417a65f1738397c4f936d26ac07a765e965ec287c7a54dfcaa1f8a88999722'
  },
  @{
    Name = 'stonic2-original-ui-dist.zip'
    Sha256 = '301e7bb26ca124677a69da773c15a19993b23d40e24146d45dcc7353725c48d4'
  },
  @{
    Name = 'stonic2-runtime-licenses.zip'
    Sha256 = 'b52e712300d717ca7a0e6bc54f7a71ecf6b4699555c330a841154a2b997a57d8'
  }
)

$requiredFiles = @(
  'runtime\desktop\Stonic AI.exe',
  'runtime\desktop\resources\app.asar',
  'runtime\desktop\resources\hermes-runtime\python\python.exe',
  'runtime\THIRD-PARTY-NOTICES.txt',
  'runtime\THIRD-PARTY-LICENSES\MouseInfo-0.1.3-GPL-3.0-or-later.txt',
  'runtime\THIRD-PARTY-LICENSES\PyGetWindow-0.0.9-BSD-3-Clause.txt',
  'runtime\THIRD-PARTY-LICENSES\pygame-2.6.1-LGPL-2.1-only.txt',
  'runtime\THIRD-PARTY-LICENSES\dnspython-2.9.0-ISC.txt',
  'runtime\THIRD-PARTY-LICENSES\flatbuffers-25.12.19-Apache-2.0.txt',
  'runtime\THIRD-PARTY-LICENSES\loguru-0.7.3-MIT.txt',
  'runtime\THIRD-PARTY-LICENSES\sentencex-1.0.31-MIT.txt',
  'reference\original\dist\assets\index-CerpdyQV.js',
  'reference\original\dist\assets\index-Bk21F76i.css'
)
$expectedAssetHashes = @{
  'reference\original\dist\assets\index-CerpdyQV.js' = 'e6047c7da76377260fa40b677cd3247b1743c542a994c8623edc89336a4c2b32'
  'reference\original\dist\assets\index-Bk21F76i.css' = '387a1debeeb6a93054bca5cc50c06209187284845b87426e209e9926159e5a19'
}

if ([string]::IsNullOrWhiteSpace($InstallRoot)) {
  $InstallRoot = Split-Path -Parent $PSScriptRoot
}
$root = [System.IO.Path]::GetFullPath($InstallRoot)
if (-not (Test-Path -LiteralPath $root -PathType Container)) {
  throw "Install root does not exist: $root"
}

function Test-RequiredFiles([string]$BasePath) {
  foreach ($relativePath in $requiredFiles) {
    $path = Join-Path $BasePath $relativePath
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
      return $false
    }
  }

  foreach ($relativePath in $expectedAssetHashes.Keys) {
    $path = Join-Path $BasePath $relativePath
    $actualHash = (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($actualHash -ne $expectedAssetHashes[$relativePath]) {
      throw "Required recovered UI asset failed its SHA-256 check: $relativePath"
    }
  }

  return $true
}

$runtimeTarget = Join-Path $root 'runtime\desktop'
$distTarget = Join-Path $root 'reference\original\dist'
$hasRuntime = Test-Path -LiteralPath $runtimeTarget
$hasDist = Test-Path -LiteralPath $distTarget

if ($hasRuntime -and $hasDist) {
  if (-not (Test-RequiredFiles $root)) {
    throw 'The runtime appears partially installed. Nothing was overwritten; use a clean clone or restore the missing files manually.'
  }
  Write-Host 'Required Stonic runtime and original UI assets are already installed and verified.'
  return
}

if ($hasRuntime -or $hasDist) {
  throw 'A partial runtime installation already exists. Nothing was overwritten; use a clean clone or resolve the partial installation manually.'
}

$stageName = '.stonic2-runtime-stage-' + [guid]::NewGuid().ToString('N')
$stageRoot = Join-Path $root $stageName
$payloadRoot = Join-Path $stageRoot 'payload'
$downloadsRoot = Join-Path $stageRoot 'downloads'
$runtimeMoved = $false

New-Item -ItemType Directory -Path $downloadsRoot -Force | Out-Null
New-Item -ItemType Directory -Path $payloadRoot -Force | Out-Null

try {
  foreach ($asset in $assets) {
    $downloadPath = Join-Path $downloadsRoot $asset.Name
    Write-Host "Downloading $($asset.Name)..."
    $downloadUri = "https://github.com/$owner/$repository/releases/download/$releaseTag/$($asset.Name)"
    Invoke-WebRequest -Uri $downloadUri -OutFile $downloadPath -UseBasicParsing

    $actualHash = (Get-FileHash -LiteralPath $downloadPath -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($actualHash -ne $asset.Sha256) {
      throw "SHA-256 mismatch for $($asset.Name). Expected $($asset.Sha256), received $actualHash."
    }
    Write-Host "Verified SHA-256 for $($asset.Name)."
    Expand-Archive -LiteralPath $downloadPath -DestinationPath $payloadRoot -Force
  }

  $restrictedSkill = Join-Path $payloadRoot 'runtime\desktop\resources\hermes-runtime\src\skills\productivity\powerpoint'
  if (Test-Path -LiteralPath $restrictedSkill) {
    throw 'The public runtime archive contains a skill whose license prohibits redistribution.'
  }

  if (-not (Test-RequiredFiles $payloadRoot)) {
    throw 'Downloaded archives do not contain all required Stonic runtime and original UI files.'
  }

  $stagedRuntime = Join-Path $payloadRoot 'runtime\desktop'
  $stagedDist = Join-Path $payloadRoot 'reference\original\dist'
  if (-not (Test-Path -LiteralPath $stagedRuntime -PathType Container) -or
      -not (Test-Path -LiteralPath $stagedDist -PathType Container)) {
    throw 'The staged archives are missing a required destination directory.'
  }

  if (Test-Path -LiteralPath $runtimeTarget) {
    throw "Runtime destination appeared during installation; refusing to overwrite: $runtimeTarget"
  }
  if (Test-Path -LiteralPath $distTarget) {
    throw "Original UI destination appeared during installation; refusing to overwrite: $distTarget"
  }

  $runtimeParent = Split-Path -Parent $runtimeTarget
  if (-not (Test-Path -LiteralPath $runtimeParent)) {
    New-Item -ItemType Directory -Path $runtimeParent -Force | Out-Null
  }
  Move-Item -LiteralPath $stagedRuntime -Destination $runtimeTarget
  $runtimeMoved = $true

  $distParent = Split-Path -Parent $distTarget
  if (-not (Test-Path -LiteralPath $distParent -PathType Container)) {
    throw "Expected source directory is missing: $distParent"
  }
  Move-Item -LiteralPath $stagedDist -Destination $distTarget

  if (-not (Test-RequiredFiles $root)) {
    throw 'Post-install verification failed; required files are missing.'
  }

  Write-Host 'Stonic runtime and original UI assets installed and verified.'
}
catch {
  if ($runtimeMoved -and -not (Test-Path -LiteralPath $distTarget) -and
      (Test-Path -LiteralPath $runtimeTarget) -and
      (Test-Path -LiteralPath (Join-Path $payloadRoot 'runtime'))) {
    Move-Item -LiteralPath $runtimeTarget -Destination (Join-Path $payloadRoot 'runtime\desktop')
  }
  throw "Stonic runtime installation failed: $($_.Exception.Message)"
}
finally {
  if (Test-Path -LiteralPath $stageRoot -PathType Container) {
    Remove-Item -LiteralPath $stageRoot -Recurse -Force
  }
}
