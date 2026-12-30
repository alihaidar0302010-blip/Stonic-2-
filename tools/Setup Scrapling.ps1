$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$pythonCommand = Get-Command python -ErrorAction SilentlyContinue
if (-not $pythonCommand) { throw 'Python 3.10 or newer is required. Install Python, then run this setup again.' }
$python = $pythonCommand.Source
$versionText = & $python --version 2>&1 | Out-String
if ($versionText -notmatch 'Python\s+(\d+)\.(\d+)') { throw 'Could not read the installed Python version.' }
if ([int]$Matches[1] -lt 3 -or ([int]$Matches[1] -eq 3 -and [int]$Matches[2] -lt 10)) { throw 'Scrapling requires Python 3.10 or newer.' }
$environment = Join-Path $projectRoot 'extensions\scrapling-venv'
$venvPython = Join-Path $environment 'Scripts\python.exe'
if (-not (Test-Path -LiteralPath $venvPython)) { & $python -m venv $environment; if ($LASTEXITCODE -ne 0) { throw 'Could not create the private Scrapling Python environment.' } }
& $venvPython -m pip install --upgrade pip
if ($LASTEXITCODE -ne 0) { throw 'Could not prepare pip for Scrapling.' }
& $venvPython -m pip install 'scrapling[ai,fetchers]'
if ($LASTEXITCODE -ne 0) { throw 'Could not install Scrapling and its MCP/browser support.' }
$scrapling = Join-Path $environment 'Scripts\scrapling.exe'
& $venvPython -I -B -c 'from scrapling.cli import main; main()' install
if ($LASTEXITCODE -ne 0) { throw 'Scrapling installed, but its browser runtime setup did not finish.' }
$mcp = Join-Path $environment 'Scripts\scrapling-mcp.exe'
if (-not (Test-Path -LiteralPath $mcp)) { throw 'The Scrapling MCP launcher was not installed.' }
Write-Host "Scrapling is ready for Stonic 2. Open Settings > Integrations and select Check Scrapling." -ForegroundColor Green
