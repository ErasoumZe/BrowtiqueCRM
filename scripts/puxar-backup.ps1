# Browtique - copia os backups do servidor (AWS) para este computador e para o OneDrive.
# Roda sozinho pelo Agendador de Tarefas: todo dia e quando o computador liga.
# Computador: guarda 30 dias em %USERPROFILE%\Backups\Browtique\copias
# OneDrive:   guarda os 7 mais recentes em %OneDrive%\Backups Browtique (vai para a nuvem sozinho)

$ErrorActionPreference = 'Stop'
$base    = Join-Path $env:USERPROFILE 'Backups\Browtique'
$copias  = Join-Path $base 'copias'
$nuvem   = Join-Path $env:OneDrive 'Backups Browtique'
$chave   = Join-Path $env:USERPROFILE '.ssh\browtique.pem'
$log     = Join-Path $base 'backup.log'
$servidor = 'ubuntu@54.21.42.215'

function Write-Log($texto) { "$(Get-Date -Format 'yyyy-MM-dd HH:mm') $texto" | Add-Content -Path $log -Encoding UTF8 }

try {
  New-Item -ItemType Directory -Force $copias, $nuvem | Out-Null

  # Traz os arquivos do servidor (banco e arquivos dos ultimos 14 dias). So copia o que ainda nao existe aqui.
  $lista = ssh -i $chave -o BatchMode=yes -o ConnectTimeout=20 $servidor "ls backups/ | grep -E '^(banco|arquivos)-.*\.gz$'"
  if ($LASTEXITCODE -ne 0) { throw "nao conectou no servidor (IP de casa mudou? ver COMO-DEPLOYAR.md)" }
  $novos = 0
  foreach ($nome in $lista) {
    $destino = Join-Path $copias $nome
    if (-not (Test-Path $destino)) {
      scp -i $chave -o BatchMode=yes -q "${servidor}:backups/$nome" $destino
      if ($LASTEXITCODE -ne 0) { throw "falhou ao copiar $nome" }
      $novos++
    }
  }

  # Computador: apaga copias com mais de 30 dias.
  Get-ChildItem $copias -File | Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-30) } | Remove-Item -Force

  # OneDrive: so os 7 backups mais recentes de cada tipo.
  foreach ($tipo in 'banco', 'arquivos') {
    $recentes = Get-ChildItem $copias -File -Filter "$tipo-*.gz" | Sort-Object Name -Descending | Select-Object -First 7
    foreach ($a in $recentes) {
      $alvo = Join-Path $nuvem $a.Name
      if (-not (Test-Path $alvo)) { Copy-Item $a.FullName $alvo }
    }
    $manter = $recentes.Name
    Get-ChildItem $nuvem -File -Filter "$tipo-*.gz" | Where-Object { $manter -notcontains $_.Name } | Remove-Item -Force
  }

  Write-Log "ok: $novos arquivo(s) novo(s); computador=$((Get-ChildItem $copias -File).Count) OneDrive=$((Get-ChildItem $nuvem -File).Count)"
} catch {
  Write-Log "ERRO: $($_.Exception.Message)"
  exit 1
}
