$ErrorActionPreference='Stop'
[Console]::InputEncoding = New-Object System.Text.UTF8Encoding
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding
$request = [Console]::In.ReadToEnd() | ConvertFrom-Json
Add-Type -AssemblyName System.Speech
$speaker = New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
  $voices = @($speaker.GetInstalledVoices() | Where-Object { $_.Enabled } | ForEach-Object { @{id=$_.VoiceInfo.Name;label=$_.VoiceInfo.Name;language=$_.VoiceInfo.Culture.Name} })
  if ($request.action -eq 'voices') { @{ok=$true;voices=$voices} | ConvertTo-Json -Compress -Depth 4; exit 0 }
  if ($request.action -ne 'speak' -or -not $request.text -or -not $request.output) { throw 'Invalid offline speech request.' }
  if ($request.voice) { $speaker.SelectVoice([string]$request.voice) }
  $speaker.Rate = [Math]::Max(-4,[Math]::Min(3,[int]$request.rate))
  $format = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000,[System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,[System.Speech.AudioFormat.AudioChannel]::Mono)
  $speaker.SetOutputToWaveFile([string]$request.output,$format)
  $speaker.Speak([string]$request.text)
  $speaker.SetOutputToNull()
  @{ok=$true} | ConvertTo-Json -Compress
} finally { $speaker.Dispose() }
