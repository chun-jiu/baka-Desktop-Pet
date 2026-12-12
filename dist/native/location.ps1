param([string]$Accuracy = "default")
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Devices.Geolocation.Geolocator, Windows.Devices.Geolocation, ContentType = WindowsRuntime]
$null = [Windows.Devices.Geolocation.GeolocationAccessStatus, Windows.Devices.Geolocation, ContentType = WindowsRuntime]

$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]
function Await($op, $type) {
  $asTask = $asTaskGeneric.MakeGenericMethod($type)
  $task = $asTask.Invoke($null, @($op))
  $task.Wait(-1) | Out-Null
  $task.Result
}

try {
  $access = Await ([Windows.Devices.Geolocation.Geolocator]::RequestAccessAsync()) ([Windows.Devices.Geolocation.GeolocationAccessStatus])
  if ($access -ne [Windows.Devices.Geolocation.GeolocationAccessStatus]::Allowed) { exit 2 }
  $locator = New-Object Windows.Devices.Geolocation.Geolocator
  if ($Accuracy -eq "high") {
    # GNSS first: on a machine with a GPS receiver this is the only mode that
    # asks it, and it is what "system location is broken, use GPS" means.
    $locator.DesiredAccuracy = [Windows.Devices.Geolocation.PositionAccuracy]::High
  } else {
    $locator.DesiredAccuracy = [Windows.Devices.Geolocation.PositionAccuracy]::Default
  }
  $position = Await ($locator.GetGeopositionAsync()) ([Windows.Devices.Geolocation.Geoposition])
  $coord = $position.Coordinate
  Write-Output ("lat=" + $coord.Point.Position.Latitude)
  Write-Output ("lon=" + $coord.Point.Position.Longitude)
  Write-Output ("acc=" + [int]$coord.Accuracy)
} catch {
  exit 1
}