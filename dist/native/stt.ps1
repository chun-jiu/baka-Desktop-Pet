param([string]$WavePath)
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Speech
$culture = New-Object System.Globalization.CultureInfo 'zh-CN'
$engine = New-Object System.Speech.Recognition.SpeechRecognitionEngine $culture
# Input before the grammar: with the order reversed this engine answers
# Recognize() with "no audio input is supplied".
$engine.SetInputToWaveFile($WavePath)
$engine.LoadGrammar((New-Object System.Speech.Recognition.DictationGrammar))
$parts = New-Object System.Collections.Generic.List[string]
while ($true) {
  try { $result = $engine.Recognize() } catch { break }
  if ($null -eq $result) { break }
  if ($result.Text) { $parts.Add($result.Text) }
}
$engine.Dispose()
Write-Output ($parts -join '')
