<# :
@echo off
rem Installa la bacheca su Windows, in una macchina virtuale Linux. Basta un doppio clic.
rem Questo file e' sia un .cmd, che chiede i permessi di amministratore, sia lo script PowerShell qui sotto.
set "BACHECA_FILE=%~f0"
fltmc >nul 2>&1
if errorlevel 1 (
  powershell -NoProfile -Command "Start-Process -Verb RunAs -FilePath $env:BACHECA_FILE"
  exit /b
)
chcp 65001 >nul
powershell -NoProfile -ExecutionPolicy Bypass -Command "& ([scriptblock]::Create([IO.File]::ReadAllText($env:BACHECA_FILE))) %*"
set "BACHECA_ESITO=%errorlevel%"
if not defined BACHECA_SENZA_PAUSA pause
exit /b %BACHECA_ESITO%
#>
# Cosa fa: accende Hyper-V, crea la macchina virtuale "Bacheca" (Ubuntu), ci mette Docker e la bacheca, e lascia
# nella cartella scelta i comandi da usare dopo. Si può rilanciare: riprende da dove era rimasto.
# Le risposte stanno in <cartella>\privato\impostazioni.json.
param(
  [string]$Cartella,          # dove mettere tutto; se manca la chiede
  [string]$Commutatore,       # un commutatore virtuale che c'è già, al posto di quello che creerebbe
  [string]$Pacchetto = 'ghcr.io/comparesan/bacheca',
  [string]$ImmaginiDocker,    # un file di `docker save` da caricare nella macchina, per provare senza registro
  [string]$Risposte,          # un file con le risposte per ./bacheca installa, per provare senza tastiera
  [switch]$Ripristina,        # riparte dall'ultimo backup nella cartella backup, senza chiederlo
  [switch]$SoloFunzioni       # per i test
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$NomeVm = 'Bacheca'
$Ubuntu = 'https://cloud-images.ubuntu.com/releases/noble/release'
$FileUbuntu = 'ubuntu-24.04-server-cloudimg-amd64.img'

function Passo($testo) { Write-Host ''; Write-Host "== $testo" -ForegroundColor Cyan }
function Fermati($testo) { throw "BACHECA: $testo" }

function Chiedi($domanda, $predefinito, [scriptblock]$valida, $errore) {
  while ($true) {
    $testo = $domanda
    if ($predefinito) { $testo = "$domanda [$predefinito]" }
    $risposta = (Read-Host $testo).Trim()
    if (-not $risposta) { $risposta = "$predefinito" }
    if (& $valida $risposta) { return $risposta }
    Write-Host "  $errore" -ForegroundColor Yellow
  }
}

function Test-Ip($testo) { $testo -match '^((25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(25[0-5]|2[0-4]\d|1?\d?\d)$' }
function Test-Cartella($testo) { $testo -match '^[A-Za-z]:\\[A-Za-z0-9_.\\-]+$' }

# ── I file per il primo avvio di Ubuntu (cloud-init)
function Get-DatiUtente($chiavePubblica) {
@"
#cloud-config
hostname: bacheca
timezone: Europe/Rome
ssh_pwauth: false
users:
  - name: bacheca
    groups: [docker]
    shell: /bin/bash
    sudo: ALL=(ALL) NOPASSWD:ALL
    ssh_authorized_keys:
      - $chiavePubblica
package_update: true
packages: [docker.io, docker-compose-v2, curl, openssl, perl]
write_files:
  # Gli aggiornamenti di sicurezza si installano da soli; se serve, la macchina riparte di notte.
  - path: /etc/apt/apt.conf.d/52bacheca
    content: |
      Unattended-Upgrade::Automatic-Reboot "true";
      Unattended-Upgrade::Automatic-Reboot-Time "03:30";
runcmd:
  - [install, -d, -o, bacheca, -g, bacheca, /opt/bacheca, /opt/bacheca/backup]
"@ -replace "`r", ''
}
function Get-DatiRete($mac, $ip, $prefisso, $gateway, $dns) {
@"
version: 2
ethernets:
  rete:
    match: { macaddress: "$mac" }
    dhcp4: false
    addresses: [$ip/$prefisso]
    routes: [{ to: default, via: $gateway }]
    nameservers: { addresses: [$($dns -join ', ')] }
"@ -replace "`r", ''
}

# ── Ubuntu distribuisce il disco in formato qcow2, che Hyper-V non legge: qui diventa un VHD a dimensione fissa,
# che poi Convert-VHD trasforma. C# e non PowerShell perché sono gigabyte. Senza sintassi recente: la compila
# anche Windows PowerShell 5.1.
$Convertitore = @'
using System;
using System.IO;
using System.IO.Compression;
using System.Text;
public static class DiscoBacheca {
  static void Leggi(Stream s, byte[] b, int n) {
    int fatto = 0;
    while (fatto < n) {
      int letti = s.Read(b, fatto, n - fatto);
      if (letti <= 0) throw new InvalidDataException("Il disco scaricato e' incompleto.");
      fatto += letti;
    }
  }
  static ulong Numero(byte[] b, int da, int quanti) {
    ulong v = 0;
    for (int i = 0; i < quanti; i++) v = (v << 8) | b[da + i];
    return v;
  }
  static void Scrivi(byte[] b, int da, ulong v, int quanti) {
    for (int i = quanti - 1; i >= 0; i--) { b[da + i] = (byte)v; v >>= 8; }
  }
  static ulong[] Tabella(Stream s, long da, int voci) {
    byte[] b = new byte[voci * 8];
    s.Position = da;
    Leggi(s, b, b.Length);
    ulong[] t = new ulong[voci];
    for (int i = 0; i < voci; i++) t[i] = Numero(b, i * 8, 8);
    return t;
  }
  public static void Converti(string origine, string destinazione) {
    using (FileStream q = new FileStream(origine, FileMode.Open, FileAccess.Read, FileShare.Read, 1 << 20))
    using (FileStream v = new FileStream(destinazione, FileMode.Create, FileAccess.ReadWrite, FileShare.None, 1 << 20)) {
      byte[] h = new byte[112];
      Leggi(q, h, h.Length);
      ulong versione = Numero(h, 4, 4);
      if (Numero(h, 0, 4) != 0x514649fb || versione < 2 || versione > 3) throw new InvalidDataException("Il disco scaricato non e' un qcow2.");
      // Niente disco di base, niente cifratura, nessuna estensione che cambi la lettura (il bit 0 dice solo "non chiuso bene").
      if (Numero(h, 8, 8) != 0 || Numero(h, 32, 4) != 0 || (versione == 3 && (Numero(h, 72, 8) & ~1UL) != 0))
        throw new InvalidDataException("Il disco scaricato usa funzioni qcow2 non previste.");
      int bit = (int)Numero(h, 20, 4);
      int blocco = 1 << bit;
      long misura = (long)Numero(h, 24, 8);
      long totale = (misura + 1048575) / 1048576 * 1048576;
      int perTabella = blocco / 8;
      ulong[] l1 = Tabella(q, (long)Numero(h, 40, 8), (int)Numero(h, 36, 4));
      const ulong Posizione = 0x00fffffffffffe00UL;
      int x = 62 - (bit - 8);
      byte[] dati = new byte[blocco];
      v.SetLength(totale);
      for (int i = 0; i < l1.Length; i++) {
        long tabella = (long)(l1[i] & Posizione);
        if (tabella == 0) continue;
        ulong[] l2 = Tabella(q, tabella, perTabella);
        for (int j = 0; j < perTabella; j++) {
          long dove = ((long)i * perTabella + j) * blocco;
          if (dove >= misura) break;
          ulong voce = l2[j];
          if ((voce & (1UL << 62)) != 0) {
            q.Position = (long)(voce & ((1UL << x) - 1));
            using (DeflateStream d = new DeflateStream(q, CompressionMode.Decompress, true)) Leggi(d, dati, blocco);
          } else {
            long da = (long)(voce & Posizione);
            if (da == 0 || (voce & 1) != 0) continue; // tutto zero, come il file appena creato
            q.Position = da;
            Leggi(q, dati, blocco);
          }
          v.Position = dove;
          v.Write(dati, 0, (int)Math.Min(blocco, misura - dove));
        }
      }
      v.Position = totale;
      v.Write(Piede(totale), 0, 512);
    }
  }
  static byte[] Piede(long misura) { // la coda di 512 byte che rende un disco grezzo un VHD fisso
    byte[] p = new byte[512];
    Encoding.ASCII.GetBytes("conectix").CopyTo(p, 0);
    Scrivi(p, 8, 2, 4);
    Scrivi(p, 12, 0x00010000, 4);
    Scrivi(p, 16, ulong.MaxValue, 8);
    Scrivi(p, 24, (ulong)(DateTime.UtcNow - new DateTime(2000, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalSeconds, 4);
    Encoding.ASCII.GetBytes("win ").CopyTo(p, 28);
    Scrivi(p, 32, 0x00010000, 4);
    Encoding.ASCII.GetBytes("Wi2k").CopyTo(p, 36);
    Scrivi(p, 40, (ulong)misura, 8);
    Scrivi(p, 48, (ulong)misura, 8);
    long settori = Math.Min(misura / 512, 65535L * 16 * 255);
    long perTraccia, testine, cilindriPerTestine;
    if (settori >= 65535L * 16 * 63) { perTraccia = 255; testine = 16; cilindriPerTestine = settori / perTraccia; }
    else {
      perTraccia = 17; cilindriPerTestine = settori / perTraccia;
      testine = Math.Max(4, (cilindriPerTestine + 1023) / 1024);
      if (cilindriPerTestine >= testine * 1024 || testine > 16) { perTraccia = 31; testine = 16; cilindriPerTestine = settori / perTraccia; }
      if (cilindriPerTestine >= testine * 1024) { perTraccia = 63; testine = 16; cilindriPerTestine = settori / perTraccia; }
    }
    Scrivi(p, 56, (ulong)(cilindriPerTestine / testine), 2);
    p[58] = (byte)testine;
    p[59] = (byte)perTraccia;
    Scrivi(p, 60, 2, 4);
    Guid.NewGuid().ToByteArray().CopyTo(p, 68);
    uint somma = 0;
    foreach (byte b in p) somma += b;
    Scrivi(p, 64, ~somma, 4);
    return p;
  }
}
'@

if ($SoloFunzioni) { return }

# ── Windows PowerShell trasforma in errore anche un semplice avviso di un programma esterno: qui conta solo l'esito.
function Esegui([string]$programma, [string[]]$argomenti, [switch]$Tollera) {
  $ErrorActionPreference = 'Continue'
  & $programma @argomenti
  if ($LASTEXITCODE -ne 0 -and -not $Tollera) { Fermati "$programma non è riuscito (codice $LASTEXITCODE)." }
}
function Opzioni-Ssh {
  '-i', "$Privato\chiave", '-o', "UserKnownHostsFile=$Privato\known_hosts", '-o', 'StrictHostKeyChecking=accept-new',
  '-o', 'ConnectTimeout=5', '-o', 'BatchMode=yes', '-o', 'ServerAliveInterval=15', '-o', 'LogLevel=ERROR'
}
function Nella-Macchina([string]$comando, [switch]$Tollera, [switch]$Terminale) {
  $argomenti = (Opzioni-Ssh) + @("bacheca@$($Impostazioni.ip)", $comando)
  if (-not $Terminale) { Esegui 'ssh.exe' $argomenti -Tollera:$Tollera; return }
  # Così ssh riceve la tastiera e lo schermo veri: le domande non finiscono con un a capo, e altrimenti non si vedrebbero.
  $p = Start-Process ssh.exe -NoNewWindow -Wait -PassThru -ArgumentList (@('-t') + $argomenti[0..($argomenti.Count - 2)] + "`"$comando`"")
  $global:LASTEXITCODE = $p.ExitCode
}
function Copia-Nella-Macchina([string[]]$file, [string]$dove) {
  Esegui 'scp.exe' ((Opzioni-Ssh) + $file + @("bacheca@$($Impostazioni.ip):$dove"))
}
function Riserva([string]$cartella) { # solo Administrators e SYSTEM: qui ci sono chiavi e backup
  New-Item -ItemType Directory -Force $cartella | Out-Null
  Esegui 'icacls.exe' @($cartella, '/setowner', '*S-1-5-32-544', '/Q') | Out-Null
  Esegui 'icacls.exe' @($cartella, '/inheritance:r', '/grant:r', '*S-1-5-32-544:(OI)(CI)F', '*S-1-5-18:(OI)(CI)F', '/Q') | Out-Null
}
function Salva-Impostazioni { $Impostazioni | ConvertTo-Json | Set-Content -Encoding UTF8 "$Privato\impostazioni.json" }

try {
  Write-Host 'Bacheca della Scuola: installazione su Windows' -ForegroundColor Green
  Write-Host 'Servono circa 30 minuti, Internet e un riavvio del server se Hyper-V non è già acceso.'

  # ── Il computer va bene?
  $sistema = Get-CimInstance Win32_OperatingSystem
  $computer = Get-CimInstance Win32_ComputerSystem
  if ([int]$sistema.BuildNumber -lt 17763) { Fermati 'Serve Windows Server 2019, o Windows 10 Pro, o una versione più recente.' }
  if ($env:PROCESSOR_ARCHITECTURE -ne 'AMD64') { Fermati 'Serve un processore Intel o AMD a 64 bit.' }
  if ($computer.TotalPhysicalMemory -lt 7GB) { Fermati 'Servono almeno 8 GB di memoria: 4 vanno alla bacheca.' }

  # ── La cartella
  if (-not $Cartella) {
    # Dopo il riavvio, o a una seconda esecuzione, è quella da cui è partito questo file.
    $qui = Split-Path $env:BACHECA_FILE
    if (Test-Path "$qui\privato\impostazioni.json") { $Cartella = $qui }
    else {
      $disco = Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' | Sort-Object FreeSpace -Descending | Select-Object -First 1
      $Cartella = Chiedi 'Cartella della bacheca' "$($disco.DeviceID)\Bacheca" { param($r) Test-Cartella $r } 'Scrivi un percorso come D:\Bacheca, senza spazi.'
    }
  }
  $Cartella = $Cartella.TrimEnd('\')
  if (-not (Test-Cartella $Cartella)) { Fermati "La cartella $Cartella non va bene: serve un percorso come D:\Bacheca, senza spazi." }
  $Privato = "$Cartella\privato"
  $volume = Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='$($Cartella.Substring(0, 2))'"
  if (-not $volume -or $volume.DriveType -ne 3 -or $volume.FileSystem -notin 'NTFS', 'ReFS') { Fermati "La cartella deve stare su un disco di questo computer, NTFS o ReFS." }
  if (-not (Test-Path "$Privato\impostazioni.json")) {
    if ((Test-Path $Cartella) -and (Get-ChildItem -Force $Cartella)) { Fermati "$Cartella contiene già altro: scegline una nuova." }
    if ($volume.FreeSpace -lt 60GB) { Fermati "Sul disco $($volume.DeviceID) servono almeno 60 GB liberi." }
  }
  Riserva $Cartella
  # I comandi li può aprire chiunque: chiedono da soli i permessi di amministratore.
  Esegui 'icacls.exe' @($Cartella, '/grant', '*S-1-5-32-545:(OI)(CI)RX', '/Q') | Out-Null
  foreach ($c in $Privato, "$Cartella\backup", "$Cartella\certificati") { Riserva $c }
  if ($env:BACHECA_FILE -ne "$Cartella\Installa-Bacheca.cmd") { Copy-Item -Force $env:BACHECA_FILE "$Cartella\Installa-Bacheca.cmd" }

  # ── La rete, prima del riavvio: dopo si va avanti da soli
  if (Test-Path "$Privato\impostazioni.json") { $Impostazioni = Get-Content -Raw -Encoding UTF8 "$Privato\impostazioni.json" | ConvertFrom-Json }
  else {
    Passo 'La rete della macchina virtuale'
    $strada = Get-NetRoute -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue | Sort-Object { $_.RouteMetric + $_.InterfaceMetric } | Select-Object -First 1
    if (-not $strada) { Fermati 'Questo computer non è collegato a una rete con Internet.' }
    $mio = Get-NetIPAddress -InterfaceIndex $strada.InterfaceIndex -AddressFamily IPv4 | Select-Object -First 1
    $dnsMiei = (Get-DnsClientServerAddress -InterfaceIndex $strada.InterfaceIndex -AddressFamily IPv4).ServerAddresses -join ' '
    Write-Host "Questo computer ha l'indirizzo $($mio.IPAddress). La bacheca ne vuole uno suo, libero e fisso, nella stessa rete:"
    Write-Host 'chiedilo a chi gestisce la rete della Scuola. Deve restare fuori da quelli che il router assegna da solo.'
    $ip = Chiedi "Indirizzo della bacheca nella rete" '' { param($r) (Test-Ip $r) -and $r -ne $mio.IPAddress } 'Scrivi un indirizzo come 192.168.1.50, diverso da quello di questo computer.'
    if (Test-Connection -ComputerName $ip -Count 2 -Quiet) { Fermati "A $ip risponde già un altro dispositivo. Rilancia e scegli un indirizzo libero." }
    $prefisso = Chiedi 'Lunghezza della maschera (24 = 255.255.255.0)' $mio.PrefixLength { param($r) $r -match '^(8|9|[12]\d|30)$' } 'Un numero da 8 a 30.'
    $gateway = Chiedi 'Gateway' $strada.NextHop { param($r) Test-Ip $r } 'Scrivi un indirizzo come 192.168.1.1.'
    $dns = Chiedi 'Server DNS, separati da spazi' $dnsMiei { param($r) $r -and -not ($r -split '\s+' | Where-Object { -not (Test-Ip $_) }) } 'Scrivi uno o più indirizzi, separati da spazi.'
    $Impostazioni = [pscustomobject]@{ ip = $ip; prefisso = [int]$prefisso; gateway = $gateway; dns = @($dns -split '\s+') }
    Salva-Impostazioni
  }

  # ── Hyper-V
  Passo 'Hyper-V'
  $riavvia = $false
  if (-not (Get-Service vmms -ErrorAction SilentlyContinue)) {
    $processore = Get-CimInstance Win32_Processor | Select-Object -First 1
    if (-not $computer.HypervisorPresent -and -not $processore.VirtualizationFirmwareEnabled) {
      Fermati ('La virtualizzazione è spenta. Se questo è un computer fisico, accendila nel BIOS (Intel VT-x o AMD-V) e rilancia. ' +
        'Se è già una macchina virtuale, questo programma non fa per te: crea una macchina Ubuntu accanto a questa e segui la guida per Linux.')
    }
    if ($sistema.ProductType -eq 1) {
      $f = Enable-WindowsOptionalFeature -Online -FeatureName Microsoft-Hyper-V -All -NoRestart -WarningAction SilentlyContinue
      $riavvia = $f.RestartNeeded
    } else {
      $f = Install-WindowsFeature Hyper-V -IncludeManagementTools -WarningAction SilentlyContinue
      if (-not $f.Success) { Fermati 'Windows non è riuscito ad accendere Hyper-V.' }
      $riavvia = "$($f.RestartNeeded)" -ne 'No'
    }
    if (-not $riavvia -and -not (Get-Service vmms -ErrorAction SilentlyContinue)) { $riavvia = $true }
  }
  if ($riavvia) {
    # Al prossimo accesso di un amministratore riparte da solo.
    Set-ItemProperty 'HKLM:\Software\Microsoft\Windows\CurrentVersion\RunOnce' 'Bacheca' "`"$Cartella\Installa-Bacheca.cmd`""
    Write-Host "Hyper-V è pronto, ma serve un riavvio. Quando rientri, l'installazione riprende da sola."
    Write-Host "Se non riparte: doppio clic su $Cartella\Installa-Bacheca.cmd"
    if ((Read-Host 'Scrivi RIAVVIA per riavviare adesso, o premi Invio per farlo dopo') -eq 'RIAVVIA') { Restart-Computer -Force }
    exit 0
  }
  Start-Service vmms
  Write-Host 'Acceso.'

  if (-not (Get-Command ssh.exe -ErrorAction SilentlyContinue)) {
    Passo 'Il programma ssh di Windows'
    Add-WindowsCapability -Online -Name 'OpenSSH.Client~~~~0.0.1.0' | Out-Null
    $env:Path += ";$env:SystemRoot\System32\OpenSSH"
  }

  # ── La macchina virtuale
  $vm = Get-VM -Name $NomeVm -ErrorAction SilentlyContinue
  if ($vm -and "$($vm.Notes)" -ne "bacheca $Cartella") { Fermati "C'è già una macchina virtuale di nome $NomeVm, che non viene da questa cartella. Non la tocco." }
  if (-not $vm) {
    Passo 'Scarico Ubuntu (circa 600 MB)'
    $lavoro = "$Privato\lavoro"
    Remove-Item -Recurse -Force $lavoro -ErrorAction SilentlyContinue
    New-Item -ItemType Directory $lavoro | Out-Null
    Esegui 'curl.exe' @('-fSL', '--retry', '3', '-o', "$lavoro\ubuntu.img", "$Ubuntu/$FileUbuntu")
    Esegui 'curl.exe' @('-fsSL', '--retry', '3', '-o', "$lavoro\SHA256SUMS", "$Ubuntu/SHA256SUMS")
    $riga = @(Get-Content "$lavoro\SHA256SUMS" | Where-Object { $_ -match "^([0-9a-f]{64}) \*?$([regex]::Escape($FileUbuntu))$" })
    if ($riga.Count -ne 1 -or (Get-FileHash -Algorithm SHA256 "$lavoro\ubuntu.img").Hash -ne $riga[0].Substring(0, 64)) { Fermati 'Il file di Ubuntu è arrivato rovinato. Rilancia.' }

    Passo 'Preparo il disco'
    Add-Type -TypeDefinition $Convertitore
    [DiscoBacheca]::Converti("$lavoro\ubuntu.img", "$lavoro\ubuntu.vhd")
    $disco = "$Privato\bacheca.vhdx"
    $avvio = "$Privato\avvio.vhdx"
    Remove-Item -Force $avvio -ErrorAction SilentlyContinue
    if (Test-Path $disco) {
      # La macchina non c'è più ma il suo disco sì: può contenere i dati della Scuola, quindi si mette da parte.
      $daParte = "bacheca-vecchio-$(Get-Date -Format yyyyMMddHHmmss).vhdx"
      Rename-Item $disco $daParte
      Write-Host "C'era già un disco della bacheca: l'ho messo da parte in $Privato\$daParte. Se non serve, cancellalo." -ForegroundColor Yellow
    }
    Convert-VHD -Path "$lavoro\ubuntu.vhd" -DestinationPath $disco -VHDType Dynamic
    Resize-VHD -Path $disco -SizeBytes 60GB

    # Un indirizzo fisso anche per la scheda di rete: da lì la macchina riconosce la sua configurazione.
    $b = New-Object byte[] 3
    [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
    $mac = '00:15:5d:' + (($b | ForEach-Object { $_.ToString('x2') }) -join ':')
    # Con -N vuoto Windows PowerShell perde l'argomento: le virgolette dentro gli apici lo tengono.
    if (-not (Test-Path "$Privato\chiave")) { cmd /c "ssh-keygen.exe -q -t ed25519 -N `"`" -C bacheca -f `"$Privato\chiave`"" }
    if (-not (Test-Path "$Privato\chiave.pub")) { Fermati 'Non riesco a creare la chiave ssh.' }
    # ssh-keygen la riserva a chi sta installando, ma la usano anche altri amministratori e, per la copia dei backup,
    # SYSTEM: e ssh rifiuta una chiave che altri possono leggere. Quelli della cartella non vanno bene: Hyper-V ci aggiunge i propri.
    Esegui 'icacls.exe' @("$Privato\chiave", '/reset', '/Q') | Out-Null
    Esegui 'icacls.exe' @("$Privato\chiave", '/inheritance:r', '/grant:r', '*S-1-5-32-544:F', '*S-1-5-18:F', '/Q') | Out-Null
    Esegui 'icacls.exe' @("$Privato\chiave", '/setowner', '*S-1-5-32-544', '/Q') | Out-Null
    Remove-Item -Force "$Privato\known_hosts" -ErrorAction SilentlyContinue

    # cloud-init legge la configurazione da un piccolo disco FAT di nome CIDATA.
    New-VHD -Path $avvio -SizeBytes 64MB -Dynamic | Out-Null
    $montato = Mount-VHD -Path $avvio -Passthru | Get-Disk
    try {
      $montato | Initialize-Disk -PartitionStyle MBR
      $lettera = ($montato | New-Partition -UseMaximumSize -AssignDriveLetter | Format-Volume -FileSystem FAT32 -NewFileSystemLabel CIDATA -Confirm:$false).DriveLetter
      $senzaBom = New-Object Text.UTF8Encoding $false
      [IO.File]::WriteAllText("${lettera}:\user-data", (Get-DatiUtente (Get-Content "$Privato\chiave.pub").Trim()), $senzaBom)
      [IO.File]::WriteAllText("${lettera}:\network-config", (Get-DatiRete $mac $Impostazioni.ip $Impostazioni.prefisso $Impostazioni.gateway $Impostazioni.dns), $senzaBom)
      [IO.File]::WriteAllText("${lettera}:\meta-data", "instance-id: bacheca-$([guid]::NewGuid())`n", $senzaBom)
    } finally { Dismount-VHD -Path $avvio }

    if (-not $Commutatore) {
      $strada = Get-NetRoute -DestinationPrefix '0.0.0.0/0' | Sort-Object { $_.RouteMetric + $_.InterfaceMetric } | Select-Object -First 1
      $scheda = Get-NetAdapter -InterfaceIndex $strada.InterfaceIndex
      # Se il collegamento passa già da un commutatore di Hyper-V si usa quello.
      $gia = Get-VMNetworkAdapter -ManagementOS -ErrorAction SilentlyContinue | Where-Object { $_.MacAddress -eq ($scheda.MacAddress -replace '-', '') } | Select-Object -First 1
      if ($gia) { $Commutatore = $gia.SwitchName }
      else {
        Write-Host "Collego la macchina alla rete con la scheda `"$($scheda.Name)`". La rete di questo server si interrompe per qualche secondo."
        Read-Host 'Premi Invio per continuare' | Out-Null
        New-VMSwitch -Name $NomeVm -NetAdapterName $scheda.Name -AllowManagementOS $true | Out-Null
        $Commutatore = $NomeVm
        Start-Sleep 10
      }
    }

    Passo 'Creo la macchina virtuale'
    $vm = New-VM -Name $NomeVm -Generation 2 -MemoryStartupBytes 4GB -VHDPath $disco -SwitchName $Commutatore -Path $Privato
    try {
      Set-VM -VM $vm -ProcessorCount ([Math]::Min(2, $computer.NumberOfLogicalProcessors)) -StaticMemory -CheckpointType Disabled `
        -AutomaticStartAction Start -AutomaticStartDelay 30 -AutomaticStopAction ShutDown
      Set-VMFirmware -VM $vm -EnableSecureBoot On -SecureBootTemplate MicrosoftUEFICertificateAuthority
      Set-VMNetworkAdapter -VM $vm -StaticMacAddress ($mac -replace ':', '')
      Add-VMHardDiskDrive -VM $vm -Path $avvio
      Set-VMFirmware -VM $vm -FirstBootDevice (Get-VMHardDiskDrive -VM $vm | Where-Object Path -eq $disco)
      Set-VM -VM $vm -Notes "bacheca $Cartella"
    } catch { Remove-VM -VM $vm -Force; throw }
    Remove-Item -Recurse -Force $lavoro
  }
  if ((Get-VM -Name $NomeVm).State -ne 'Running') { Start-VM -Name $NomeVm }

  Passo 'Aspetto che Ubuntu sia pronto (la prima volta alcuni minuti)'
  $fine = (Get-Date).AddMinutes(20)
  while ($true) {
    $stato = Nella-Macchina 'cloud-init status --wait >/dev/null 2>&1; docker info >/dev/null 2>&1 && test -w /opt/bacheca && echo pronta' -Tollera 2>$null
    if ("$stato" -match 'pronta') { break }
    if ((Get-Date) -gt $fine) {
      Nella-Macchina 'cloud-init status --long; docker --version' -Tollera # il motivo, per chi deve capire
      Fermati "La macchina virtuale non risponde a $($Impostazioni.ip), o non riesce a scaricare Docker. Controlla indirizzo, gateway e DNS, poi rilancia."
    }
    Start-Sleep 5
  }
  Write-Host 'Pronto.'

  # ── La bacheca
  if ($ImmaginiDocker) {
    Copia-Nella-Macchina @($ImmaginiDocker) '/tmp/immagini.tar'
    Nella-Macchina 'docker load -q -i /tmp/immagini.tar && rm /tmp/immagini.tar'
  }
  Nella-Macchina 'test -e /opt/bacheca/.versione' -Tollera
  if ($LASTEXITCODE -ne 0) {
    Passo 'Scarico la bacheca'
    Nella-Macchina "docker run --rm --user `$(id -u):`$(id -g) -v /opt/bacheca:/bacheca $Pacchetto"
  }
  Nella-Macchina 'test -e /opt/bacheca/.env' -Tollera
  $daInstallare = $LASTEXITCODE -ne 0
  if ($daInstallare -and -not $Risposte) {
    Write-Host ''
    Write-Host "Se il certificato HTTPS lo dà la Scuola, copia adesso certificato.pem e chiave.pem in $Cartella\certificati"
    Write-Host "Se invece devi riavere una bacheca che c'era già, copia il suo backup più recente in $Cartella\backup"
    Read-Host 'Poi, o se non serve, premi Invio' | Out-Null
  }
  $backup = $null
  if ($daInstallare) {
    $backup = Get-ChildItem "$Cartella\backup" -Filter 'bacheca-*.tar.gpg' | Sort-Object Name | Select-Object -Last 1
    if ($backup -and -not $Ripristina) {
      $scelta = ''
      if (-not $Risposte) { $scelta = Read-Host "Scrivi BACKUP per ripartire da $($backup.Name) (serve la passphrase), o premi Invio per una bacheca vuota" }
      if ($scelta -ne 'BACKUP') { $backup = $null }
    }
    if ($Ripristina -and -not $backup) { Fermati "Non trovo backup in $Cartella\backup." }
  }
  $certificati = @("$Cartella\certificati\certificato.pem", "$Cartella\certificati\chiave.pem")
  if ((Test-Path $certificati[0]) -and (Test-Path $certificati[1])) {
    Copia-Nella-Macchina $certificati '/opt/bacheca/docker/certificati/'
    Nella-Macchina 'chmod 600 /opt/bacheca/docker/certificati/chiave.pem'
    if (-not $daInstallare) { Nella-Macchina 'cd /opt/bacheca && docker compose restart web' }
  }
  if ($daInstallare) {
    if ($backup) {
      Passo 'Rimetto la bacheca dal backup'
      Copia-Nella-Macchina @($backup.FullName) '/opt/bacheca/backup/'
      $comando = "cd /opt/bacheca && ./bacheca ripristina backup/$($backup.Name) && ./bacheca controlla"
    } else {
      Passo 'Le domande sulla Scuola'
      $comando = 'cd /opt/bacheca && CARTELLA_BACKUP=./backup ./bacheca installa'
    }
    if ($Risposte) {
      Copia-Nella-Macchina @($Risposte) '/tmp/risposte'
      Nella-Macchina "($comando) < /tmp/risposte; esito=`$?; rm /tmp/risposte; exit `$esito" -Tollera
    } else { Nella-Macchina $comando -Terminale -Tollera }
  } else { Nella-Macchina 'cd /opt/bacheca && ./bacheca avvia' -Tollera }
  $aPosto = $LASTEXITCODE -eq 0

  # ── I comandi per dopo, e la copia dei backup fuori dalla macchina virtuale
  $ssh = "ssh.exe -t -i `"%~dp0privato\chiave`" -o UserKnownHostsFile=`"%~dp0privato\known_hosts`" -o LogLevel=ERROR bacheca@$($Impostazioni.ip)"
  $comandi = @{
    'Aggiorna'  = "$ssh `"cd /opt/bacheca && ./bacheca aggiorna`"`r`npause"
    'Controlla' = "$ssh `"cd /opt/bacheca && ./bacheca controlla`"`r`npause"
    'Terminale' = "$ssh `"cd /opt/bacheca && ./bacheca; exec bash -l`""
  }
  foreach ($nome in $comandi.Keys) {
    Set-Content -Encoding ASCII "$Cartella\$nome.cmd" ("@echo off`r`nset `"BACHECA_FILE=%~f0`"`r`nfltmc >nul 2>&1`r`nif errorlevel 1 (`r`n" +
      "  powershell -NoProfile -Command `"Start-Process -Verb RunAs -FilePath `$env:BACHECA_FILE`"`r`n  exit /b`r`n)`r`nchcp 65001 >nul`r`n$($comandi[$nome])")
  }
  @"
# Porta in $Cartella\backup i backup nuovi, e toglie quelli di oltre 30 giorni. Lo lancia ogni giorno l'Utilità di pianificazione.
# Se il collegamento non riesce, il motivo è in privato\copia-backup.log.
`$dove = '$Cartella\backup'
`$opzioni = @('-i', '$Privato\chiave', '-o', 'UserKnownHostsFile=$Privato\known_hosts', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=20', '-o', 'LogLevel=ERROR')
`$nomi = @(ssh.exe -E '$Privato\copia-backup.log' @opzioni bacheca@$($Impostazioni.ip) 'cd /opt/bacheca/backup && ls bacheca-*.tar.gpg' | Where-Object { `$_ -match '^bacheca-[0-9-]+\.tar\.gpg$' })
if (`$LASTEXITCODE -ne 0) { exit 1 }
`$esito = 0
foreach (`$nome in `$nomi) {
  if (Test-Path "`$dove\`$nome") { continue }
  scp.exe -p @opzioni "bacheca@$($Impostazioni.ip):/opt/bacheca/backup/`$nome" "`$dove\in-corso.tmp"
  if (`$LASTEXITCODE -eq 0) { Move-Item -Force "`$dove\in-corso.tmp" "`$dove\`$nome" } else { `$esito = 1 }
}
# Si cancella solo se ce n'è uno recente: se la macchina è ferma da un mese, quelli vecchi sono gli unici.
`$tutti = Get-ChildItem `$dove -Filter 'bacheca-*.tar.gpg'
if (`$tutti | Where-Object LastWriteTime -gt (Get-Date).AddDays(-3)) { `$tutti | Where-Object LastWriteTime -lt (Get-Date).AddDays(-30) | Remove-Item -Force }
exit `$esito
"@ | Set-Content -Encoding UTF8 "$Privato\copia-backup.ps1"
  $azione = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$Privato\copia-backup.ps1`""
  $quando = New-ScheduledTaskTrigger -Daily -At '06:00'
  $regole = New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 4)
  Register-ScheduledTask -Force -TaskName 'Bacheca - copia dei backup' -User 'S-1-5-18' -RunLevel Highest -Action $azione -Trigger $quando -Settings $regole | Out-Null
  Start-ScheduledTask 'Bacheca - copia dei backup'

  Nella-Macchina 'test -e /opt/bacheca/.env' -Tollera
  if ($LASTEXITCODE -ne 0) { Fermati "L'installazione si è interrotta prima delle risposte. Rilancia $Cartella\Installa-Bacheca.cmd" }
  if ($daInstallare) {
    Write-Host ''
    Write-Host 'PASSPHRASE DEI BACKUP: copiala adesso nel gestore delle password della Scuola. Senza, i backup non si aprono.' -ForegroundColor Yellow
    Nella-Macchina 'sed -n s/^BACKUP_PASSPHRASE=//p /opt/bacheca/.env'
  }
  Write-Host ''
  Write-Host "In $Cartella trovi: Aggiorna, Controlla, Terminale (tutti gli altri comandi) e la cartella backup."
  Write-Host "L'indirizzo della bacheca deve puntare, nel DNS della Scuola, a $($Impostazioni.ip)."
  if (-not $aPosto) { Fermati "Qualcosa non va ancora: leggi le righe con la ✗ qui sopra. Dopo averle corrette, usa Controlla." }
  Write-Host 'Fatto.' -ForegroundColor Green
  exit 0
} catch {
  Write-Host ''
  if ("$_" -like 'BACHECA: *') { Write-Host "✗ $("$_".Substring(9))" -ForegroundColor Red }
  else { Write-Host "✗ Errore imprevisto: $_" -ForegroundColor Red; Write-Host $_.ScriptStackTrace }
  exit 1
}
