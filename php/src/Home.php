<?php
declare(strict_types=1);

const HOME_VERSION = '0.4.0';
const CLOUD_HOME = 'https://atdev-home.cristopheriguaran-7.workers.dev/';
function sections(): array {
    return [
        'tasks'=>['Tareas',[['title','Tarea','text',true],['person','Responsable','text'],['date','Fecha límite','date'],['done','Completada','checkbox']]],
        'shopping'=>['Compras',[['title','Producto','text',true],['quantity','Cantidad','text'],['done','Comprado','checkbox']]],
        'events'=>['Calendario',[['title','Evento','text',true],['date','Fecha','date',true],['time','Hora','time'],['details','Detalles','textarea']]],
        'expenses'=>['Economía',[['title','Concepto','text',true],['type','Tipo','select',true,['Gasto','Ingreso']],['amount','Monto (CLP)','number',true],['date','Fecha','date',true],['category','Categoría','select',true,['Alimentación','Transporte','Servicios','Educación','Salud','Ocio','Otros']],['details','Detalles','textarea']]],
        'recipes'=>['Recetas',[['title','Nombre','text',true],['ingredients','Ingredientes','textarea',true],['details','Preparación','textarea',true]]],
        'meals'=>['Menú semanal',[['title','Plato','text',true],['date','Fecha','date',true],['type','Comida','select',true,['Desayuno','Almuerzo','Once','Cena']],['details','Notas','textarea']]],
        'notes'=>['Notas',[['title','Título','text',true],['details','Contenido','textarea',true]]],
        'pantry'=>['Despensa',[['title','Producto','text',true],['quantity','Cantidad','text'],['date','Vencimiento','date'],['details','Ubicación o notas','textarea']]],
        'devices'=>['Mi casa',[['title','Dispositivo','text',true],['room','Habitación','text',true],['type','Estado anotado','select',true,['Funciona','Revisar','Apagado','Desconocido']],['details','Notas','textarea']]],
    ];
}
function validDate(string $v): bool {
    return preg_match('/^(\d{4})-(\d{2})-(\d{2})$/D',$v,$m)===1 && checkdate((int)$m[2],(int)$m[3],(int)$m[1]);
}
function textValue(mixed $v, int $max): string {
    if (!is_string($v) || strlen($v)>$max || !preg_match('//u',$v)) throw new DomainException('Texto no válido o demasiado largo.');
    return trim($v);
}
function validateRecord(string $kind, array $data, bool $form=false): array {
    $section=sections()[$kind]??null;
    if(!$section) throw new DomainException('Sección no válida.');
    $out=[];
    foreach($section[1] as $f){
        [$key,$label,$type]=$f; $required=$f[3]??false; $v=$data[$key]??null;
        if($type==='checkbox'){
            if($form) $out[$key]=$v==='1';
            else {if($v!==null && !is_bool($v)) throw new DomainException('Estado no válido.');$out[$key]=$v===true;}
            continue;
        }
        if($type==='number'){
            if($form && is_string($v) && preg_match('/^[1-9][0-9]{0,9}$/D',$v)) $v=(int)$v;
            if(!is_int($v)||$v<1||$v>1000000000) throw new DomainException('Escribe un monto entero positivo.');
            $out[$key]=$v;continue;
        }
        $v=textValue($v??'', $type==='textarea'?16000:720);
        if($required&&$v==='') throw new DomainException('Completa: '.$label.'.');
        if($type==='date'&&$v!==''&&!validDate($v)) throw new DomainException('Fecha no válida.');
        if($type==='time'&&$v!==''&&!preg_match('/^(?:[01]\d|2[0-3]):[0-5]\d$/D',$v)) throw new DomainException('Hora no válida.');
        if($type==='select'&&!in_array($v,$f[4],true)) throw new DomainException($label.' no válido.');
        $out[$key]=$v;
    }
    return $out;
}
function homeName(mixed $v): string {
    $v=textValue($v,320); if($v==='') throw new DomainException('Escribe un nombre para el hogar.'); return $v;
}
function passwordValid(mixed $v): string {
    // bcrypt only processes up to 72 bytes; never silently truncate.
    if(!is_string($v)||strlen($v)<12||strlen($v)>72||str_contains($v,"\0")) throw new DomainException('Usa una contraseña local de 12 a 72 bytes.');
    return $v;
}
function privateIp(mixed $v): bool {
    if(!is_string($v)||filter_var($v,FILTER_VALIDATE_IP,FILTER_FLAG_IPV4)===false)return false;
    $n=unpack('N',inet_pton($v))[1];
    return ($n>=167772160&&$n<=184549375)||($n>=2886729728&&$n<=2887778303)||($n>=3232235520&&$n<=3232301055);
}
function validateScan(array $v): array {
    $invalid=static function():never{throw new DomainException('Informe de red no válido. Usa un detector de AtDev Home.');};
    if(($v['schema']??null)!==1||!in_array($v['mode']??null,['passive','refresh'],true)||!is_string($v['network']??null)||!preg_match('/^([0-9.]+)\/(\d{1,2})$/D',$v['network'],$m))$invalid();
    $bits=(int)$m[2];if($bits<8||$bits>30||($v['mode']==='refresh'&&$bits<24)||!privateIp($m[1]))$invalid();
    $num=static fn(string $ip):int=>unpack('N',inet_pton($ip))[1];
    $start=$num($m[1]);$size=2**(32-$bits);$end=$start+$size-1;
    if($start%$size!==0||!privateIp(long2ip($end))||explode('.',$m[1])[0]!==explode('.',long2ip($end))[0])$invalid();
    $inside=static fn(mixed $ip):bool=>privateIp($ip)&&$num($ip)>$start&&$num($ip)<$end;
    $local=$v['local']??null;$gateway=$v['gateway']??null;$at=$v['observedAt']??null;
    if(!$inside($local)||!$inside($gateway)||$local===$gateway||!is_int($at)||$at<946684800||$at>time()+600||!is_array($v['devices']??null)||!array_is_list($v['devices'])||count($v['devices'])>254)$invalid();
    $seen=[];$devices=[];$states=['LOCAL','REACHABLE','STALE','DELAY','PROBE','PERMANENT','NOARP'];
    foreach($v['devices'] as $d){
        if(!is_array($d)||!$inside($d['ip']??null)||isset($seen[$d['ip']])||!in_array($d['state']??null,$states,true)||(($d['state']==='LOCAL')!==($d['ip']===$local)))$invalid();
        $seen[$d['ip']]=true;$devices[]=['ip'=>$d['ip'],'state'=>$d['state']];
    }
    if(!isset($seen[$local]))$invalid();
    usort($devices,static fn($a,$b)=>$num($a['ip'])<=>$num($b['ip']));
    return ['schema'=>1,'mode'=>$v['mode'],'network'=>$v['network'],'gateway'=>$gateway,'local'=>$local,'observedAt'=>$at,'devices'=>$devices];
}
final class HomeStore {
    private PDO $db;
    private string $key;
    public function __construct(string $dir) {
        if(PHP_INT_SIZE<8||!extension_loaded('pdo_sqlite')||!extension_loaded('openssl')) throw new RuntimeException('Se requiere PHP de 64 bits con PDO SQLite y OpenSSL.');
        if(!is_dir($dir)&&!mkdir($dir,0700,true)&&!is_dir($dir)) throw new RuntimeException('No se pudo crear el directorio privado.');
        if(!is_dir($dir)||!is_writable($dir))throw new RuntimeException('El directorio privado no es accesible.');
        $keyPath=$dir.'/home.key';
        $f=fopen($keyPath,'c+b');
        if(!$f||!flock($f,LOCK_EX))throw new RuntimeException('No se pudo abrir la clave local.');
        try{
            $key=stream_get_contents($f);
            if($key===''){
                // Never replace a missing/empty key if the database already contains data.
                if(is_file($dir.'/home.sqlite')&&filesize($dir.'/home.sqlite')>0)throw new RuntimeException('Falta la clave del almacenamiento local.');
                $key=random_bytes(32);rewind($f);if(fwrite($f,$key)!==32)throw new RuntimeException('No se pudo guardar la clave.');fflush($f);
            }
            if(strlen($key)!==32)throw new RuntimeException('Clave local no válida.');
            $this->key=$key;
        }finally{flock($f,LOCK_UN);fclose($f);}
        @chmod($keyPath,0600);
        $this->db=new PDO('sqlite:'.$dir.'/home.sqlite',null,null,[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC]);
        @chmod($dir.'/home.sqlite',0600);
        $this->db->exec('PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; CREATE TABLE IF NOT EXISTS config(k TEXT PRIMARY KEY,v TEXT NOT NULL); CREATE TABLE IF NOT EXISTS records(id TEXT PRIMARY KEY,kind TEXT NOT NULL,body TEXT NOT NULL,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,source_id TEXT UNIQUE); CREATE INDEX IF NOT EXISTS records_kind ON records(kind,updated_at); CREATE TABLE IF NOT EXISTS login_limit(id INTEGER PRIMARY KEY CHECK(id=1),start INTEGER NOT NULL,n INTEGER NOT NULL);');
    }
    private function query(string $sql,array $args=[]): PDOStatement { $s=$this->db->prepare($sql);$s->execute($args);return $s; }
    private function atomic(callable $fn): mixed {
        $this->db->exec('BEGIN IMMEDIATE');
        try{$result=$fn();$this->db->exec('COMMIT');return $result;}catch(Throwable $e){$this->db->exec('ROLLBACK');throw $e;}
    }
    private function seal(array $data,string $aad): string {
        $iv=random_bytes(12);$plain=json_encode($data,JSON_THROW_ON_ERROR|JSON_UNESCAPED_UNICODE);
        $cipher=openssl_encrypt($plain,'aes-256-gcm',$this->key,OPENSSL_RAW_DATA,$iv,$tag,$aad,16);
        if($cipher===false)throw new RuntimeException('No se pudo cifrar.');return base64_encode($iv.$tag.$cipher);
    }
    private function open(string $body,string $aad): array {
        $raw=base64_decode($body,true);if($raw===false||strlen($raw)<28)throw new RuntimeException('Registro ilegible.');
        $plain=openssl_decrypt(substr($raw,28),'aes-256-gcm',$this->key,OPENSSL_RAW_DATA,substr($raw,0,12),substr($raw,12,16),$aad);
        if($plain===false)throw new RuntimeException('No se pudo descifrar el registro.');
        $result=json_decode($plain,true,32,JSON_THROW_ON_ERROR);if(!is_array($result))throw new RuntimeException('Registro ilegible.');return $result;
    }
    public function config(string $key): ?string {$v=$this->query('SELECT v FROM config WHERE k=?',[$key])->fetchColumn();return $v===false?null:$v;}
    private function put(string $key,string $value):void{$this->query('INSERT INTO config VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v',[$key,$value]);}
    public function initialized():bool{return $this->config('password')!==null;}
    public function setup(string $name,string $password): void {
        $this->atomic(function()use($name,$password){
            if($this->initialized())throw new DomainException('El hogar ya está configurado.');
            $this->put('name',homeName($name));$this->put('password',password_hash(passwordValid($password),PASSWORD_DEFAULT));$this->put('session_epoch',bin2hex(random_bytes(16)));
        });
    }
    public function login(string $password):bool{
        return $this->atomic(function()use($password){
            $t=time();$row=$this->query('SELECT start,n FROM login_limit WHERE id=1')->fetch();
            $active=$row&&$row['start']>$t-600;$start=$active?(int)$row['start']:$t;$n=$active?(int)$row['n']:0;
            if($n>=5)return false;
            $hash=$this->config('password');
            if($hash!==null&&strlen($password)<=72&&password_verify($password,$hash)){
                $this->query('DELETE FROM login_limit');return true;
            }
            $this->query('INSERT INTO login_limit VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET start=excluded.start,n=excluded.n',[$start,$n+1]);return false;
        });
    }
    public function rename(string $name):void{$this->put('name',homeName($name));}
    public function changePassword(string $old,string $next): void {
        $this->atomic(function()use($old,$next){
            if(strlen($old)>72||!password_verify($old,(string)$this->config('password')))throw new DomainException('Contraseña actual incorrecta.');
            $this->put('password',password_hash(passwordValid($next),PASSWORD_DEFAULT));$this->put('session_epoch',bin2hex(random_bytes(16)));
        });
    }
    private function decode(array $row):array {
        return ['id'=>$row['id'],'kind'=>$row['kind'],'data'=>$this->open($row['body'],'record:'.$row['id'].':'.$row['kind']),'created_at'=>(int)$row['created_at'],'updated_at'=>(int)$row['updated_at']];
    }
    public function list(?string $kind=null):array{
        $rows=$kind===null?$this->query('SELECT * FROM records ORDER BY updated_at DESC,id')->fetchAll():$this->query('SELECT * FROM records WHERE kind=? ORDER BY updated_at DESC,id',[$kind])->fetchAll();
        return array_map(fn($r)=>$this->decode($r),$rows);
    }
    public function get(string $id):?array{$row=$this->query('SELECT * FROM records WHERE id=?',[$id])->fetch();return $row?$this->decode($row):null;}
    private function insert(string $kind,array $data,?string $source=null):string {
        if((int)$this->query('SELECT COUNT(*) FROM records')->fetchColumn()>=2000)throw new DomainException('Límite de 2.000 registros.');
        $id=bin2hex(random_bytes(16));$now=time();
        $this->query('INSERT INTO records VALUES(?,?,?,?,?,?)',[$id,$kind,$this->seal($data,'record:'.$id.':'.$kind),$now,$now,$source]);return $id;
    }
    public function create(string $kind,array $data):string{return $this->atomic(fn()=>$this->insert($kind,validateRecord($kind,$data,true)));}
    public function update(string $id,int $version,array $data):void {
        $this->atomic(function()use($id,$version,$data){
            $row=$this->get($id);if(!$row)throw new DomainException('Registro no encontrado.');
            if($row['updated_at']!==$version)throw new DomainException('El registro cambió. Recarga la página.');
            $kind=$row['kind'];$this->query('UPDATE records SET body=?,updated_at=? WHERE id=?',[$this->seal(validateRecord($kind,$data,true),'record:'.$id.':'.$kind),max(time(),$version+1),$id]);
        });
    }
    public function delete(string $id,int $version):void{
        if($this->query('DELETE FROM records WHERE id=? AND updated_at=?',[$id,$version])->rowCount()!==1)throw new DomainException('El registro cambió o no existe.');
    }
    public function import(array $doc):array{
        if(($doc['version']??null)!==1||!is_array($doc['items']??null)||!array_is_list($doc['items'])||count($doc['items'])>2000)throw new DomainException('El archivo no es una exportación válida.');
        $incoming=[];
        foreach($doc['items'] as $r){
            if(!is_array($r)||!is_string($r['id']??null)||!preg_match('/^[a-f0-9-]{32,36}$/D',$r['id'])||!is_string($r['kind']??null)||!is_array($r['data']??null))throw new DomainException('La exportación contiene un registro no válido.');
            $incoming[]=[$r['id'],$r['kind'],validateRecord($r['kind'],$r['data'])];
        }
        return $this->atomic(function()use($incoming){
            $inserted=0;$skipped=0;
            foreach($incoming as [$source,$kind,$data]){
                if($this->query('SELECT 1 FROM records WHERE source_id=? OR id=?',[$source,$source])->fetchColumn()){$skipped++;continue;}
                $this->insert($kind,$data,$source);$inserted++;
            }
            return ['inserted'=>$inserted,'skipped'=>$skipped];
        });
    }
    public function saveScan(array $report):void{$this->put('scan',$this->seal(validateScan($report),'scan:local'));}
    public function scan():?array{$value=$this->config('scan');return $value===null?null:$this->open($value,'scan:local');}
    public function deleteScan():void{$this->query("DELETE FROM config WHERE k='scan'");}
}
