$ErrorActionPreference="Stop"
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null=[Windows.Media.SpeechSynthesis.SpeechSynthesizer,Windows.Media.SpeechSynthesis,ContentType=WindowsRuntime]
$null=[Windows.Media.SpeechSynthesis.SpeechSynthesisStream,Windows.Media.SpeechSynthesis,ContentType=WindowsRuntime]
$synth=[Windows.Media.SpeechSynthesis.SpeechSynthesizer]::new()
$voice=[Windows.Media.SpeechSynthesis.SpeechSynthesizer]::AllVoices | Where-Object Language -eq 'th-TH' | Select-Object -First 1
$synth.Voice=$voice
$taskMethod=[System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {$_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'} | Select-Object -First 1
$text=(Get-Content -Encoding UTF8 -Raw claudedocs/film/../staging/booths.local.json|ConvertFrom-Json).scripts.event.Replace("ค่ะ","ครับ")
$task=$taskMethod.MakeGenericMethod([Windows.Media.SpeechSynthesis.SpeechSynthesisStream]).Invoke($null,@($synth.SynthesizeTextToStreamAsync($text)))
$stream=[System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($task.GetAwaiter().GetResult())
$out=[IO.File]::Create((Join-Path (Get-Location) "claudedocs/film/Thai-Demo.wav"))
$stream.CopyTo($out)
$out.Dispose()
$stream.Dispose()
$synth.Dispose()

