<?php
declare(strict_types=1);
require dirname(__DIR__).'/src/Home.php';
ini_set('display_errors','0');ini_set('log_errors','1');
$timezone=getenv('HOME_PHP_TIMEZONE')?:'America/Santiago';
if(!in_array($timezone,DateTimeZone::listIdentifiers(),true))$timezone='UTC';
date_default_timezone_set($timezone);

function esc(mixed $s):string{return htmlspecialchars((string)$s,ENT_QUOTES|ENT_SUBSTITUTE,'UTF-8');}
function stop(string $message,int $code):never{http_response_code($code);header('Content-Type: text/plain; charset=UTF-8');echo $message;exit;}
function field(string $key,string $default=''):string{$v=$_POST[$key]??$default;if(!is_string($v))throw new DomainException('Datos no válidos.');return $v;}
function redirectTo(string $page='panel'):never{header('Location: /?page='.rawurlencode($page),true,303);exit;}
function csrf():string{return '<input type="hidden" name="csrf" value="'.esc($_SESSION['csrf']).'">';}
function flash(string $msg):void{$_SESSION['flash']=$msg;}
function upload(string $name,int $max):array{
    $file=$_FILES[$name]??null;
    if(!is_array($file)||($file['error']??null)!==UPLOAD_ERR_OK||!is_int($file['size']??null)||$file['size']<1||$file['size']>$max||!is_string($file['tmp_name']??null)||!is_uploaded_file($file['tmp_name']))throw new DomainException('Selecciona un archivo JSON válido.');
    $raw=file_get_contents($file['tmp_name'],false,null,0,$max+1);
    if($raw===false||strlen($raw)>$max)throw new DomainException('Archivo demasiado grande.');
    try{$obj=json_decode($raw,true,32,JSON_THROW_ON_ERROR);}catch(JsonException){throw new DomainException('JSON no válido.');}
    if(!is_array($obj))throw new DomainException('Archivo no válido.');return $obj;
}
function signedIn(HomeStore $db):bool{
    return isset($_SESSION['epoch'],$_SESSION['last'],$_SESSION['created'])&&is_string($_SESSION['epoch'])&&hash_equals((string)$db->config('session_epoch'),$_SESSION['epoch'])&&$_SESSION['last']>time()-3600&&$_SESSION['created']>time()-28800;
}
function setLogin(HomeStore $db):void{session_regenerate_id(true);$_SESSION=['csrf'=>bin2hex(random_bytes(32)),'epoch'=>$db->config('session_epoch'),'last'=>time(),'created'=>time()];}

$origin=rtrim(getenv('HOME_PHP_ORIGIN')?:'http://127.0.0.1:8780','/');
$parts=parse_url($origin);$loopback=in_array($parts['host']??'',['localhost','127.0.0.1'],true);
if(!$parts||!isset($parts['scheme'],$parts['host'])||isset($parts['user'])||isset($parts['pass'])||isset($parts['path'])||isset($parts['query'])||isset($parts['fragment'])||(!($loopback&&$parts['scheme']==='http')&&$parts['scheme']!=='https'))stop('Configura HOME_PHP_ORIGIN como una URL HTTPS o HTTP de loopback.',503);
$host=$parts['host'].(isset($parts['port'])?':'.$parts['port']:'');
if(($_SERVER['HTTP_HOST']??'')!==$host)stop('Host no autorizado.',403);
header('X-Content-Type-Options: nosniff');header('Referrer-Policy: no-referrer');header('X-Frame-Options: DENY');
header("Content-Security-Policy: default-src 'self'; script-src 'none'; style-src 'self'; img-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
header('Permissions-Policy: camera=(), microphone=(), geolocation=()');header('Cache-Control: no-store');
if(($_GET['asset']??'')==='style'){
    header('Content-Type: text/css; charset=UTF-8');readfile(dirname(__DIR__,2).'/public/style.css');exit;
}
$storage=getenv('HOME_PHP_STORAGE')?:dirname(__DIR__).'/storage';
umask(0077);
try{
    if(!is_dir($storage)&&!mkdir($storage,0700,true)&&!is_dir($storage))throw new RuntimeException('Storage unavailable.');
    $resolved=realpath($storage);$root=realpath(__DIR__);
    if($resolved===false||$root===false||$resolved===$root||str_starts_with($resolved,$root.DIRECTORY_SEPARATOR))throw new RuntimeException('Storage must be outside the document root.');
    $db=new HomeStore($resolved);
    $sessionDir=$resolved.'/sessions';
    if(!is_dir($sessionDir)&&!mkdir($sessionDir,0700,true)&&!is_dir($sessionDir))throw new RuntimeException('Session storage unavailable.');
    ini_set('session.use_strict_mode','1');ini_set('session.use_only_cookies','1');ini_set('session.gc_maxlifetime','3600');ini_set('session.save_path',$sessionDir);
    session_name('atdev_home_local');
    session_set_cookie_params(['lifetime'=>0,'path'=>'/','secure'=>$parts['scheme']==='https','httponly'=>true,'samesite'=>'Strict']);
    if(!session_start())throw new RuntimeException('Session unavailable.');
}catch(Throwable $e){error_log('AtDev Home PHP storage initialization failed: '.get_class($e));stop('No se pudo abrir el almacenamiento. Revisa PHP y los permisos del directorio privado.',503);}
$_SESSION['csrf']??=bin2hex(random_bytes(32));
$auth=$db->initialized()&&signedIn($db);
if($auth)$_SESSION['last']=time();
else{unset($_SESSION['epoch'],$_SESSION['last'],$_SESSION['created']);}
$page=is_string($_GET['page']??null)?$_GET['page']:'panel';
$pages=['panel','network','settings','assistant'];
if(!in_array($page,$pages,true)&&!isset(sections()[$page]))$page='panel';
$error='';$message=$_SESSION['flash']??'';unset($_SESSION['flash']);
$setupToken=getenv('HOME_PHP_SETUP_TOKEN')?:'';
$localSetup=$loopback&&in_array($_SERVER['REMOTE_ADDR']??'',['127.0.0.1','::1'],true)&&!isset($_SERVER['HTTP_X_FORWARDED_FOR'])&&!isset($_SERVER['HTTP_FORWARDED']);
$setupAllowed=$localSetup||strlen($setupToken)>=24;
if($_SERVER['REQUEST_METHOD']==='POST'){
    try{
        if(isset($_SERVER['HTTP_ORIGIN'])&&$_SERVER['HTTP_ORIGIN']!==$origin)stop('Origen no autorizado.',403);
        if(!hash_equals($_SESSION['csrf'],field('csrf')))stop('Solicitud no autorizada. Actualiza la página.',403);
        $action=field('action');
        if($action==='setup'){
            if($db->initialized()||!$setupAllowed||(!$localSetup&&!hash_equals($setupToken,field('setup_token'))))throw new DomainException('Configuración no autorizada.');
            $password=field('password');if($password!==field('confirm'))throw new DomainException('Las contraseñas no coinciden.');
            $db->setup(field('name'),$password);setLogin($db);flash('Hogar local creado.');redirectTo();
        }
        if($action==='login'){
            if(!$db->login(field('password')))throw new DomainException('Contraseña incorrecta o demasiados intentos. Espera 10 minutos si has alcanzado el límite.');
            setLogin($db);redirectTo();
        }
        if(!$auth)stop('Inicia sesión.',401);
        switch($action){
            case 'logout':
                $_SESSION=[];session_destroy();setcookie(session_name(),'', ['expires'=>time()-3600,'path'=>'/','secure'=>$parts['scheme']==='https','httponly'=>true,'samesite'=>'Strict']);redirectTo();
            case 'create':
                if(!isset(sections()[$page]))throw new DomainException('Sección no válida.');
                $db->create($page,is_array($_POST['data']??null)?$_POST['data']:[]);flash('Registro guardado.');redirectTo($page);
            case 'update':
            case 'delete':
                if(!isset(sections()[$page]))throw new DomainException('Sección no válida.');
                $id=field('id');$version=filter_var(field('version'),FILTER_VALIDATE_INT);
                $record=$db->get($id);
                if(!$record||$record['kind']!==$page||$version===false)throw new DomainException('Registro no válido.');
                if($action==='delete'){
                    if(field('confirm_delete')!=='1')throw new DomainException('Confirma la eliminación.');
                    $db->delete($id,$version);flash('Registro eliminado.');
                }else{$db->update($id,$version,is_array($_POST['data']??null)?$_POST['data']:[]);flash('Registro actualizado.');}
                redirectTo($page);
            case 'rename':
                $db->rename(field('name'));flash('Nombre actualizado.');redirectTo('settings');
            case 'password':
                $next=field('next');if($next!==field('confirm'))throw new DomainException('Las contraseñas no coinciden.');
                $db->changePassword(field('old'),$next);setLogin($db);flash('Contraseña actualizada.');redirectTo('settings');
            case 'import':
                if(field('consent')!=='1')throw new DomainException('Confirma la importación local.');
                $r=$db->import(upload('file',2000000));flash($r['inserted'].' registros importados; '.$r['skipped'].' ya existentes omitidos.');redirectTo('settings');
            case 'scan':
                if(field('consent')!=='1')throw new DomainException('Confirma que el informe pertenece a tu hogar.');
                $db->saveScan(upload('file',20000));flash('Informe privado guardado.');redirectTo('network');
            case 'clear_scan':
                $db->deleteScan();flash('Informe eliminado.');redirectTo('network');
            case 'export':
                header('Content-Type: application/json; charset=UTF-8');header('Content-Disposition: attachment; filename="atdev-home-local.json"');
                echo json_encode(['version'=>1,'exported'=>gmdate(DATE_ATOM),'items'=>$db->list()],JSON_THROW_ON_ERROR|JSON_UNESCAPED_UNICODE|JSON_PRETTY_PRINT);exit;
            default:stop('Acción no encontrada.',404);
        }
    }catch(DomainException $e){$error=$e->getMessage();http_response_code(400);}
    catch(Throwable $e){error_log('AtDev Home PHP operation failed: '.get_class($e));$error='No se pudo completar la operación local.';http_response_code(500);}
}elseif($_SERVER['REQUEST_METHOD']!=='GET'){stop('Método no permitido.',405);}
header('Content-Type: text/html; charset=UTF-8');
function beginForm(string $action='',bool $upload=false):void{
    echo '<form class="form" method="post"'.($upload?' enctype="multipart/form-data"':'').'>'.csrf().'<input type="hidden" name="action" value="'.esc($action).'">';
}
function recordForm(string $kind,?array $record=null):void{
    $data=$record['data']??[];beginForm($record?'update':'create');
    if($record)echo '<input type="hidden" name="id" value="'.esc($record['id']).'"><input type="hidden" name="version" value="'.esc($record['updated_at']).'">';
    foreach(sections()[$kind][1] as $f){
        [$key,$label,$type]=$f;$req=($f[3]??false)?' required':'';$v=$data[$key]??'';$id='field-'.$key;
        echo '<div class="field">';
        if($type==='checkbox')echo '<label class="check-label"><input type="checkbox" name="data['.esc($key).']" value="1"'.($v===true?' checked':'').'>'.esc($label).'</label>';
        else{
            echo '<label for="'.esc($id).'">'.esc($label).'</label>';
            $name=' name="data['.esc($key).']" id="'.esc($id).'"'.$req;
            if($type==='textarea')echo '<textarea'.$name.' maxlength="4000" rows="4">'.esc($v).'</textarea>';
            elseif($type==='select'){
                echo '<select'.$name.'>';foreach($f[4] as $option)echo '<option'.($v===$option?' selected':'').'>'.esc($option).'</option>';echo '</select>';
            }else echo '<input'.$name.' type="'.esc($type).'" value="'.esc($v).'"'.($type==='number'?' min="1" max="1000000000" step="1"':($type==='text'?' maxlength="180"':'')).'>';
        }
        echo '</div>';
    }
    echo '<button class="primary" type="submit">'.($record?'Guardar cambios':'Añadir registro').'</button></form>';
    if($record){beginForm('delete');echo '<input type="hidden" name="id" value="'.esc($record['id']).'"><input type="hidden" name="version" value="'.esc($record['updated_at']).'"><label class="check-label"><input type="checkbox" name="confirm_delete" value="1" required> Confirmo que quiero borrar este registro.</label><button class="danger" type="submit">Eliminar registro</button></form>';}
}
function clp(int $n):string{return '$'.number_format($n,0,',','.');}
?>
<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>AtDev Home — Edición PHP</title><link rel="stylesheet" href="/?asset=style"><link rel="stylesheet" href="/local.css"></head>
<body>
<a class="skip" href="#content">Saltar al contenido</a>
<header><div class="masthead wrap"><a class="brand" href="/"><span class="house" aria-hidden="true">⌂</span><span>AtDev <b>Home</b><small>Edición local PHP</small></span></a><a class="account-bar" href="<?=esc(CLOUD_HOME)?>">AtDev Home en línea</a></div>
<nav class="topnav" aria-label="Navegación"><div class="wrap"><a href="/?page=panel">Inicio</a><a href="/?page=network">Red local</a><a href="/?page=assistant">Asistente</a><a href="/?page=settings">Configuración</a></div></nav></header>
<div class="wrap layout">
<aside id="sidebar"><h2>Mi hogar</h2><nav>
<?php if($auth): foreach(sections() as $k=>$s): ?><a<?= $page===$k?' class="active"':'' ?> href="/?page=<?=esc($k)?>"><?=esc($s[0])?></a><?php endforeach; ?>
<a href="/?page=network">Red local</a><a href="/?page=settings">Mis datos</a>
<?php endif; ?>
</nav><h2>Servicios en línea</h2><nav><a href="<?=esc(CLOUD_HOME)?>#panel">Hogar compartido</a><a href="<?=esc(CLOUD_HOME)?>auth/login">AtDev Accounts</a><a href="<?=esc(CLOUD_HOME)?>#assistant">Asistente IA</a></nav>
<?php if($auth): beginForm('logout'); ?><button type="submit">Cerrar sesión local</button></form><?php endif; ?>
</aside>
<main id="content">
<?php if($error): ?><p class="error" role="alert"><?=esc($error)?></p><?php endif; ?><?php if($message): ?><p class="status" role="status"><?=esc($message)?></p><?php endif; ?>
<?php if(!$db->initialized()): ?>
<h1>Configura tu hogar local</h1><p>Los registros de esta edición permanecen en este servidor. No se vinculan automáticamente a AtDev Accounts.</p>
<?php if(!$setupAllowed): ?><p class="notice">La configuración está bloqueada. El propietario del servidor debe configurar un token de instalación.</p>
<?php else: beginForm('setup'); if(!$localSetup): ?><label>Token de instalación <input type="password" name="setup_token" required autocomplete="off"></label><?php endif; ?>
<label>Nombre de tu hogar <input name="name" maxlength="80" required></label>
<label>Contraseña local <input type="password" name="password" minlength="12" maxlength="72" autocomplete="new-password" required></label>
<label>Repetir contraseña <input type="password" name="confirm" minlength="12" maxlength="72" autocomplete="new-password" required></label>
<p class="muted">Elige una contraseña diferente a tu AtDev Account.</p><button type="submit" class="primary">Crear hogar local</button></form><?php endif; ?>
<?php elseif(!$auth): ?>
<h1>Entrar al hogar local</h1><p>Utiliza la contraseña creada en esta instalación PHP, no la contraseña de AtDev Accounts.</p>
<?php beginForm('login'); ?><label>Contraseña local <input type="password" name="password" autocomplete="current-password" required maxlength="72"></label><button type="submit" class="primary">Entrar</button></form>
<?php elseif($page==='panel'):
$items=$db->list();$tasks=array_filter($items,static fn($i)=>$i['kind']==='tasks'&&!$i['data']['done']);$shopping=array_filter($items,static fn($i)=>$i['kind']==='shopping'&&!$i['data']['done']);
$month=date('Y-m');$income=0;$expense=0;
foreach($items as $r)if($r['kind']==='expenses'&&str_starts_with($r['data']['date'],$month)){if($r['data']['type']==='Ingreso')$income+=$r['data']['amount'];else $expense+=$r['data']['amount'];}
?>
<h1><?=esc($db->config('name'))?></h1><p class="notice">Edición PHP local: funciona sin Internet. Los cambios no se sincronizan con tu hogar en Cloudflare.</p>
<div class="stats"><div><span class="muted">Tareas pendientes</span><strong><?=count($tasks)?></strong></div><div><span class="muted">Compras pendientes</span><strong><?=count($shopping)?></strong></div><div><span class="muted">Saldo del mes</span><strong><?=esc(clp($income-$expense))?></strong></div></div>
<h2>Herramientas del hogar</h2><div class="section-grid"><?php foreach(sections() as $key=>$s): ?><article><h3><a href="/?page=<?=esc($key)?>"><?=esc($s[0])?></a></h3><p><?=count(array_filter($items,static fn($r)=>$r['kind']===$key))?> registros</p></article><?php endforeach; ?></div>
<h2>Últimos cambios</h2><?php if(!$items): ?><p class="empty">Todavía no hay registros. Añade tu primera tarea.</p><?php else: ?><ul><?php foreach(array_slice($items,0,8) as $r): ?><li><a href="/?page=<?=esc($r['kind'])?>&amp;edit=<?=esc($r['id'])?>"><?=esc($r['data']['title'])?></a> — <?=esc(sections()[$r['kind']][0])?></li><?php endforeach; ?></ul><?php endif; ?>
<?php elseif(isset(sections()[$page])):
$rows=$db->list($page);$editId=is_string($_GET['edit']??null)?$_GET['edit']:'';$selected=$editId!==''?$db->get($editId):null;if($selected&&$selected['kind']!==$page)$selected=null;
$q=is_string($_GET['q']??null)?substr($_GET['q'],0,120):'';if($q!=='')$rows=array_values(array_filter($rows,static fn($r)=>stripos(implode(' ',array_map(static fn($v)=>is_scalar($v)?(string)$v:'',$r['data'])),$q)!==false));
?>
<h1><?=esc(sections()[$page][0])?></h1>
<form class="toolbar" method="get"><input type="hidden" name="page" value="<?=esc($page)?>"><label for="q">Buscar</label><input id="q" name="q" value="<?=esc($q)?>" maxlength="120"><button type="submit">Buscar</button><a class="button" href="/?page=<?=esc($page)?>">Ver todo</a></form>
<?php if(!$rows): ?><p class="empty">No hay registros para mostrar.</p><?php else: ?><div class="table-wrap"><table><thead><tr><th>Nombre</th><th>Detalles</th><th>Acción</th></tr></thead><tbody><?php foreach($rows as $r): ?><tr><td><?=esc($r['data']['title'])?></td><td class="local-details"><?php foreach(sections()[$page][1] as $f){$val=$r['data'][$f[0]]??'';if($f[0]==='title'||$val==='')continue;echo '<div><b>'.esc($f[1]).':</b> '.esc(is_bool($val)?($val?'Sí':'No'):($f[2]==='number'?clp($val):$val)).'</div>';} ?></td><td><a href="/?page=<?=esc($page)?>&amp;edit=<?=esc($r['id'])?>#editor">Editar</a></td></tr><?php endforeach; ?></tbody></table></div><?php endif; ?>
<h2 id="editor"><?= $selected?'Editar registro':'Nuevo registro' ?></h2><?php recordForm($page,$selected);if($selected): ?><p><a href="/?page=<?=esc($page)?>">Cancelar edición</a></p><?php endif; ?>
<?php elseif($page==='network'): $scan=$db->scan();?>
<h1>Dispositivos de la red local</h1><p>Importa un informe generado por el detector para Windows o Linux. Los datos se guardan en este servidor; no se consultan en Internet.</p>
<div class="links"><a class="button" href="<?=esc(CLOUD_HOME)?>downloads/atdev-home-windows.cmd">Detector Windows</a><a class="button" href="<?=esc(CLOUD_HOME)?>downloads/atdev-home-local.py">Detector Linux</a></div>
<?php beginForm('scan',true); ?><label>Informe JSON <input type="file" name="file" accept=".json,application/json" required></label><label class="check-label"><input type="checkbox" name="consent" value="1" required> Confirmo que pertenece a mi hogar y tengo autorización.</label><button class="primary" type="submit">Importar detección</button></form>
<?php if($scan): ?><h2>Última observación</h2><p>Red: <?=esc($scan['network'])?> · Router: <?=esc($scan['gateway'])?> · <?=count($scan['devices'])?> equipos observados</p><p class="muted"><?=esc(date('d/m/Y H:i',$scan['observedAt']))?>. No es una lista en tiempo real.</p><div class="table-wrap"><table><thead><tr><th>IP privada</th><th>Estado observado</th></tr></thead><tbody><?php foreach($scan['devices'] as $d): ?><tr><td><?=esc($d['ip'])?></td><td><?=esc($d['state'])?></td></tr><?php endforeach; ?></tbody></table></div><p><a class="button" href="https://<?=esc($scan['gateway'])?>/" target="_blank" rel="noopener noreferrer">Abrir panel HTTPS del router</a></p><?php beginForm('clear_scan'); ?><button type="submit" class="danger">Eliminar informe</button></form><?php endif; ?>
<?php elseif($page==='assistant'): ?>
<h1>Asistente de AtDev Home</h1><p>El asistente utiliza Workers AI en la edición en línea. La edición PHP no envía ninguna ficha o registro local a la IA.</p><a class="button primary" href="<?=esc(CLOUD_HOME)?>#assistant">Abrir asistente con AtDev Accounts</a>
<?php elseif($page==='settings'): ?>
<h1>Configuración local</h1><h2>Nombre del hogar</h2><?php beginForm('rename'); ?><label>Nombre <input name="name" value="<?=esc($db->config('name'))?>" required maxlength="80"></label><button type="submit" class="primary">Guardar</button></form>
<h2>Cambiar contraseña local</h2><?php beginForm('password'); ?><label>Actual <input type="password" name="old" autocomplete="current-password" required maxlength="72"></label><label>Nueva <input type="password" name="next" minlength="12" maxlength="72" autocomplete="new-password" required></label><label>Confirmar <input type="password" name="confirm" minlength="12" maxlength="72" autocomplete="new-password" required></label><button type="submit">Cambiar contraseña</button></form>
<h2>Importar y exportar</h2><p>Importa una copia JSON de los registros de la edición en línea o de otra instalación local. Los registros existentes no se sobrescriben. No se importa la dirección privada ni la cuenta.</p>
<?php beginForm('import',true); ?><label>Archivo de registros (JSON, hasta 2 MB) <input name="file" type="file" accept=".json,application/json" required></label><label class="check-label"><input type="checkbox" name="consent" value="1" required> Quiero guardar esta copia local.</label><button class="primary" type="submit">Importar registros</button></form>
<?php beginForm('export'); ?><p class="muted">La copia JSON no está cifrada. Guárdala en un lugar privado.</p><button type="submit">Exportar registros locales</button></form>
<p><a href="<?=esc(CLOUD_HOME)?>#settings">Abrir configuración del hogar en línea</a></p>
<?php endif; ?>
</main></div><footer class="wrap">© 2026 AtDev Dev · Edición PHP <?=esc(HOME_VERSION)?> · <a href="<?=esc(CLOUD_HOME)?>">AtDev Home en línea</a></footer>
</body></html>
