$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$extensionRoot = Join-Path $projectRoot 'extensions'
$pythonRuntime = Join-Path $projectRoot 'runtime\desktop\resources\hermes-runtime\python\python.exe'
New-Item -ItemType Directory -Path $extensionRoot -Force | Out-Null
$nodeTarget = Join-Path $extensionRoot 'node.exe'
if (-not (Test-Path -LiteralPath $nodeTarget)) {
  $nodeCommand = Get-Command node -ErrorAction SilentlyContinue
  if ($nodeCommand -and ([int]((& $nodeCommand.Source -p 'process.versions.node.split(".")[0]')) -ge 24)) {
    Copy-Item -LiteralPath $nodeCommand.Source -Destination $nodeTarget
  } else {
    throw 'Install Node.js 24 or newer from nodejs.org, then run this setup again. Its SQLite build is needed for memory search.'
  }
}
Write-Host 'Installing the local wake-word engine. Microphone access stays off until you enable it in Stonic.'
& $pythonRuntime -I -B -m pip install --disable-pip-version-check --target (Join-Path $extensionRoot 'python') 'vosk==0.3.45' 'sounddevice==0.5.5'
if ($LASTEXITCODE -ne 0) { throw 'The local Python packages could not be installed.' }
$modelFolder = Join-Path $extensionRoot 'vosk-model-small-en-us-0.15'
if (-not (Test-Path -LiteralPath (Join-Path $modelFolder 'am\final.mdl'))) {
  Write-Host 'Downloading the English offline speech model from the Vosk publisher.'
  $modelZip = Join-Path $extensionRoot 'vosk-model-small-en-us-0.15.zip'
  Invoke-WebRequest -Uri 'https://alphacephei.com/vosk/models/vosk-model-small-en-us-0.15.zip' -OutFile $modelZip
  Expand-Archive -LiteralPath $modelZip -DestinationPath $extensionRoot -Force
}
$tunnelBinary = Join-Path $extensionRoot 'cloudflared.exe'
if (-not (Test-Path -LiteralPath $tunnelBinary)) {
  Write-Host 'Downloading the optional HTTPS phone gateway helper from Cloudflare.'
  $release = Invoke-RestMethod -Uri 'https://api.github.com/repos/cloudflare/cloudflared/releases/latest'
  $asset = $release.assets | Where-Object name -eq 'cloudflared-windows-amd64.exe' | Select-Object -First 1
  if (-not $asset) { throw 'Cloudflare did not provide the expected Windows helper.' }
  Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $tunnelBinary
  if ($asset.digest -and $asset.digest.StartsWith('sha256:')) {
    $actualDigest = (Get-FileHash -LiteralPath $tunnelBinary -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($actualDigest -ne $asset.digest.Substring(7)) { throw 'The Cloudflare helper checksum did not match.' }
  }
  $release | Select-Object tag_name, published_at | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $extensionRoot 'cloudflared-release.json')
}
Write-Host 'Local feature dependencies are ready. No microphone, account pairing or public tunnel was started.'
