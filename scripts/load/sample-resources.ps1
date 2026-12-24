# Samples CPU, memory and disk of the app processes and containers during a load test.
# Usage: powershell -File scripts/load/sample-resources.ps1 -Out resources.csv -Seconds 15 -Minutes 20
param(
  [string]$Out = "resources.csv",
  [int]$Seconds = 15,
  [int]$Minutes = 20,
  [string]$StorageDir = "storage-load"
)

$cores = [Environment]::ProcessorCount
"time,node_cpu_pct,node_mem_mb,node_processes,postgres_cpu,postgres_mem,redis_cpu,redis_mem,storage_mb,disk_free_gb" | Out-File -Encoding utf8 $Out
$previous = @{}
$end = (Get-Date).AddMinutes($Minutes)

while ((Get-Date) -lt $end) {
  $procs = Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
    Where-Object { $_.CommandLine -match 'jobfair-ai' -and ($_.CommandLine -match 'next' -or $_.CommandLine -match 'worker') }
  $cpuSeconds = 0.0
  $memory = 0.0
  foreach ($p in $procs) {
    $process = Get-Process -Id $p.ProcessId -ErrorAction SilentlyContinue
    if ($process) {
      $now = $process.TotalProcessorTime.TotalSeconds
      if ($previous.ContainsKey($p.ProcessId)) { $cpuSeconds += $now - $previous[$p.ProcessId] }
      $previous[$p.ProcessId] = $now
      $memory += $process.WorkingSet64 / 1MB
    }
  }
  $cpuPct = [math]::Round(100 * $cpuSeconds / ($Seconds * $cores), 1)

  $stats = docker stats --no-stream --format "{{.Name}},{{.CPUPerc}},{{.MemUsage}}" 2>$null
  $pg = ($stats | Where-Object { $_ -match 'postgres' }) -split ','
  $rd = ($stats | Where-Object { $_ -match 'redis' }) -split ','

  $storage = 0
  if (Test-Path $StorageDir) {
    $storage = [math]::Round(((Get-ChildItem $StorageDir -Recurse -File -ErrorAction SilentlyContinue | Measure-Object Length -Sum).Sum) / 1MB, 1)
  }
  $drive = (Get-Item $StorageDir -ErrorAction SilentlyContinue).PSDrive
  $free = if ($drive) { [math]::Round($drive.Free / 1GB, 1) } else { "" }

  "$((Get-Date).ToString('s')),$cpuPct,$([math]::Round($memory)),$($procs.Count),$($pg[1]),$(($pg[2] -split '/')[0].Trim()),$($rd[1]),$(($rd[2] -split '/')[0].Trim()),$storage,$free" |
    Out-File -Encoding utf8 -Append $Out
  Start-Sleep -Seconds $Seconds
}
