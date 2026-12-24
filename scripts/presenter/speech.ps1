$ErrorActionPreference="Stop"
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null=[Windows.Media.SpeechSynthesis.SpeechSynthesizer,Windows.Media.SpeechSynthesis,ContentType=WindowsRuntime]
$null=[Windows.Media.SpeechSynthesis.SpeechSynthesisStream,Windows.Media.SpeechSynthesis,ContentType=WindowsRuntime]
$synth=[Windows.Media.SpeechSynthesis.SpeechSynthesizer]::new()
$voice=[Windows.Media.SpeechSynthesis.SpeechSynthesizer]::AllVoices | Where-Object Language -eq 'th-TH' | Select-Object -First 1
if (!$voice) { throw "Thai speech voice unavailable" }
$synth.Voice=$voice
$taskMethod=[System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {$_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'} | Select-Object -First 1
$text=Get-Content -Encoding UTF8 -Raw -LiteralPath "script.txt"
$task=$taskMethod.MakeGenericMethod([Windows.Media.SpeechSynthesis.SpeechSynthesisStream]).Invoke($null,@($synth.SynthesizeTextToStreamAsync($text)))
$stream=[System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($task.GetAwaiter().GetResult())
$out=[IO.File]::Create((Join-Path (Get-Location) "speech.wav"))
$stream.CopyTo($out)
$out.Dispose()
$stream.Dispose()
$synth.Dispose()

