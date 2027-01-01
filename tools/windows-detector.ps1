param([switch]$SelfTest);
$ErrorActionPreference='Stop';
function IpNum([string]$ip){
  $a=[Net.IPAddress]::Parse($ip);
  if($a.AddressFamily -ne [Net.Sockets.AddressFamily]::InterNetwork){throw 'Se requiere IPv4.'};
  $b=$a.GetAddressBytes();
  return ([uint64]$b[0]*16777216+[uint64]$b[1]*65536+[uint64]$b[2]*256+[uint64]$b[3]);
};
function IpText([uint64]$v){
  return ('{0}.{1}.{2}.{3}' -f (($v -shr 24) -band 255),(($v -shr 16) -band 255),(($v -shr 8) -band 255),($v -band 255));
};
function Range([string]$ip,[int]$bits){
  if($bits -lt 0 -or $bits -gt 32){throw 'Prefijo incorrecto.'};
  $n=IpNum $ip; $size=[uint64][Math]::Pow(2,32-$bits);
  $start=[uint64]([Math]::Floor($n/$size)*$size);
  return @{Start=$start;End=$start+$size-1;Bits=$bits};
};
function Private($r){
  return (($r.Start -ge 167772160 -and $r.End -le 184549375) -or ($r.Start -ge 2886729728 -and $r.End -le 2887778303) -or ($r.Start -ge 3232235520 -and $r.End -le 3232301055));
};
function Network {
  $options=@();
  foreach($adapter in @(Get-NetAdapter -Physical | Where-Object Status -eq 'Up')){
    $cfg=Get-NetIPConfiguration -InterfaceIndex $adapter.ifIndex;
    foreach($gw in @($cfg.IPv4DefaultGateway)){
      if(!$gw){continue};
      foreach($addr in @($cfg.IPv4Address)){
        if(!$addr){continue};
        $r=Range $addr.IPAddress $addr.PrefixLength;
        if($r.Bits -gt 30 -or !(Private $r)){continue};
        $g=IpNum $gw.NextHop; $l=IpNum $addr.IPAddress;
        if($g -le $r.Start -or $g -ge $r.End -or $l -le $r.Start -or $l -ge $r.End -or $l -eq $g){continue};
        $options+=@{Index=[int]$adapter.ifIndex;Local=[string]$addr.IPAddress;Gateway=[string]$gw.NextHop;Range=$r;Name=[string]$adapter.Name};
      };
    };
  };
  if($options.Count -eq 0){throw 'Conecta el PC a una red IPv4 privada por Wi-Fi o Ethernet.'};
  if($options.Count -ne 1){throw 'Hay varias redes privadas activas. Deja conectada solo la red de tu hogar.'};
  return $options[0];
};
function CheckRoutes($n){
  $r=$n.Range; $onlink=$false;
  foreach($route in @(Get-NetRoute -AddressFamily IPv4 -PolicyStore ActiveStore)){
    $p=$route.DestinationPrefix.Split('/'); $a=Range $p[0] ([int]$p[1]);
    if($a.End -lt $r.Start -or $a.Start -gt $r.End -or $a.Bits -lt $r.Bits){continue};
    if($route.InterfaceIndex -ne $n.Index -or $route.NextHop -ne '0.0.0.0'){throw 'Hay rutas superpuestas. Desconecta la VPN o la otra red antes de buscar.'};
    if($a.Start -eq $r.Start -and $a.End -eq $r.End){$onlink=$true};
  };
  if(!$onlink){throw 'No hay una ruta local directa.'};
};
function RefreshNeighbors($n){
  $r=$n.Range;
  if($r.Bits -lt 24){throw 'Red mayor a 254 direcciones. Usa la lectura pasiva.'};
  CheckRoutes $n;
  $batch=@();
  for($v=$r.Start+1;$v -lt $r.End;$v++){
    if($v -eq (IpNum $n.Local)){continue};
    $batch+=IpText $v;
    if($batch.Count -ge 12 -or $v -eq $r.End - 1){RunPingBatch $batch; $batch=@()};
  };
  if($batch.Count){RunPingBatch $batch};
  $after=Network;
  if($after.Index -ne $n.Index -or $after.Local -ne $n.Local -or $after.Gateway -ne $n.Gateway -or $after.Range.Bits -ne $r.Bits){throw 'La red cambio durante la busqueda.'};
  CheckRoutes $after;
};
function RunPingBatch($addresses){
  $pings=@(); $tasks=@();
  try{
    foreach($ip in $addresses){
      $ping=New-Object System.Net.NetworkInformation.Ping; $pings+= $ping;
      try{$tasks+= $ping.SendPingAsync([Net.IPAddress]::Parse($ip),900)}catch{};
    };
    if($tasks.Count){try{[Threading.Tasks.Task]::WaitAll([Threading.Tasks.Task[]]$tasks)}catch{}};
  }finally{foreach($ping in $pings){$ping.Dispose()}};
};
function MakeReport($n,$rows,[bool]$refresh){
  $r=$n.Range; $seen=@{}; $seen[$n.Local]='LOCAL';
  foreach($entry in $rows){
    try{$ip=IpNum $entry.IPAddress}catch{continue};
    $state=([string]$entry.State).ToUpperInvariant();
    if($ip -le $r.Start -or $ip -ge $r.End -or $entry.IPAddress -eq $n.Local -or $state -notin @('REACHABLE','STALE','DELAY','PROBE','PERMANENT','NOARP')){continue};
    $seen[[string]$entry.IPAddress]=$state;
  };
  $devices=@(foreach($ip in @($seen.Keys | Sort-Object @{Expression={if($_ -eq $n.Local){0}elseif($_ -eq $n.Gateway){1}else{2}}},@{Expression={IpNum $_}} | Select-Object -First 254)){@{ip=$ip;state=$seen[$ip]}});
  return @{schema=1;mode=$(if($refresh){'refresh'}else{'passive'});network=((IpText $r.Start)+'/'+$r.Bits);gateway=$n.Gateway;local=$n.Local;observedAt=[DateTimeOffset]::UtcNow.ToUnixTimeSeconds();devices=$devices};
};
if($SelfTest){
  if((IpText (IpNum '192.168.1.21')) -ne '192.168.1.21'){throw 'IPv4 roundtrip'};
  $r=Range '192.168.1.21' 24;
  if(!(Private $r) -or (IpText $r.Start) -ne '192.168.1.0' -or (Private (Range '8.8.8.8' 24))){throw 'CIDR validation'};
  $n=@{Index=1;Local='192.168.1.21';Gateway='192.168.1.1';Range=$r};
  $rows=@(@{IPAddress='192.168.1.1';State='Reachable'},@{IPAddress='192.168.1.2';State='Unreachable'},@{IPAddress='8.8.8.8';State='Reachable'});
  $result=MakeReport $n $rows $false;
  if($result.devices.Count -ne 2 -or $result.network -ne '192.168.1.0/24'){throw 'Report validation'};
  $result | ConvertTo-Json -Depth 4 -Compress; return;
};
Add-Type -AssemblyName System.Windows.Forms;
[System.Windows.Forms.Application]::EnableVisualStyles();
$form=New-Object System.Windows.Forms.Form;
$form.Text='AtDev Home - Detector Windows'; $form.Width=620; $form.Height=415; $form.StartPosition='CenterScreen'; $form.FormBorderStyle='FixedDialog'; $form.MaximizeBox=$false;
$label=New-Object System.Windows.Forms.Label; $label.SetBounds(15,15,570,45); $label.Text='Consulta los equipos IPv4 visibles desde tu PC. Usa el detector solo en una red de tu hogar, con permiso del propietario.';
$passive=New-Object System.Windows.Forms.Button; $passive.SetBounds(15,70,270,35); $passive.Text='Leer dispositivos conocidos';
$refresh=New-Object System.Windows.Forms.Button; $refresh.SetBounds(300,70,270,35); $refresh.Text='Buscar dispositivos';
$list=New-Object System.Windows.Forms.ListBox; $list.SetBounds(15,120,555,170);
$status=New-Object System.Windows.Forms.Label; $status.SetBounds(15,298,555,32); $status.Text='Selecciona una opcion para comenzar.';
$save=New-Object System.Windows.Forms.Button; $save.SetBounds(15,333,555,35); $save.Text='Guardar informe JSON para AtDev Home'; $save.Enabled=$false;
$form.Controls.AddRange(@($label,$passive,$refresh,$list,$status,$save));
$script:report=$null;
function Detect([bool]$active){
  try{
    $n=Network;
    $mode=if($active){'Enviar un ping a cada equipo de la red privada (max. 254)'}else{'Consultar la tabla de vecinos conocidos'};
    $confirm=[System.Windows.Forms.MessageBox]::Show(($mode+' de '+$n.Name+' (router '+$n.Gateway+'). Confirma que tienes permiso.'),'Autorizar deteccion','YesNo','Question');
    if($confirm -ne [System.Windows.Forms.DialogResult]::Yes){return};
    $script:report=$null; $save.Enabled=$false; $list.Items.Clear(); $passive.Enabled=$false; $refresh.Enabled=$false;
    $status.Text='Consultando la red...'; $status.Refresh(); $form.Refresh();
    if($active){RefreshNeighbors $n};
    $neighbors=@(Get-NetNeighbor -InterfaceIndex $n.Index -AddressFamily IPv4 -ErrorAction SilentlyContinue);
    $script:report=MakeReport $n $neighbors $active;
    foreach($d in $script:report.devices){[void]$list.Items.Add(($d.ip+'  -  '+$d.state))};
    $status.Text=($script:report.devices.Count.ToString()+' equipos observados. No es una lista en tiempo real.');
    $save.Enabled=$true;
  }catch{
    $status.Text='No se pudo consultar la red.';
    [void][System.Windows.Forms.MessageBox]::Show($_.Exception.Message,'AtDev Home','OK','Warning');
  }finally{$passive.Enabled=$true; $refresh.Enabled=$true};
};
$passive.Add_Click({Detect $false}); $refresh.Add_Click({Detect $true});
$save.Add_Click({
  if(!$script:report){return};
  $dialog=New-Object System.Windows.Forms.SaveFileDialog; $dialog.Filter='Informe JSON (*.json)|*.json'; $dialog.FileName='atdev-home-red.json'; $dialog.AddExtension=$true;
  try{if($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK){$script:report | ConvertTo-Json -Depth 4 -Compress | Set-Content -LiteralPath $dialog.FileName -Encoding ASCII; [void][System.Windows.Forms.MessageBox]::Show('Importa el archivo en Direccion y red del hogar de AtDev Home.','Informe guardado')}}catch{[void][System.Windows.Forms.MessageBox]::Show($_.Exception.Message,'Error')}finally{$dialog.Dispose()};
});
[void]$form.ShowDialog(); $form.Dispose();
