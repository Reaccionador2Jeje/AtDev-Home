<?php
declare(strict_types=1);
require dirname(__DIR__).'/src/Home.php';
function check(bool $v,string $why):void{if(!$v)throw new RuntimeException($why);}
function rejects(callable $fn):void{try{$fn();}catch(DomainException){return;}throw new RuntimeException('Expected rejection');}
$dir=sys_get_temp_dir().'/atdev-home-test-'.bin2hex(random_bytes(8));
try{
    $s=new HomeStore($dir);
    check(!$s->initialized(),'Initial state');
    $s->setup('Casa de prueba','password local 123');check($s->initialized(),'Setup');
    rejects(fn()=>$s->setup('Otro hogar','password local 123'));
    check(!$s->login('bad'),'Bad login');check($s->login('password local 123'),'Valid login');
    $id=$s->create('tasks',['title'=>'Lavar platos','person'=>'Familia','date'=>'2026-12-31']);
    $r=$s->get($id);check($r['data']['title']==='Lavar platos'&&$r['data']['done']===false,'Create');
    $s->update($id,$r['updated_at'],['title'=>'Lavar platos','person'=>'Familia','date'=>'2026-12-31','done'=>'1']);
    check($s->get($id)['data']['done']===true,'Update');rejects(fn()=>$s->update($id,$r['updated_at'],['title'=>'Conflicto']));
    rejects(fn()=>$s->create('expenses',['title'=>'Compra','type'=>'Gasto','amount'=>'-1','date'=>'2026-12-31','category'=>'Otros']));
    $import=['version'=>1,'items'=>[['id'=>'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','kind'=>'shopping','data'=>['title'=>'Pan','quantity'=>'2','done'=>false]]]];
    check($s->import($import)['inserted']===1,'Import');check($s->import($import)['skipped']===1,'Deduplicate');
    $bad=$import;$bad['items'][]=['id'=>'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','kind'=>'unknown','data'=>[]];rejects(fn()=>$s->import($bad));
    check(count($s->list())===2,'Atomic import');
    $scan=['schema'=>1,'mode'=>'passive','network'=>'192.168.1.0/24','gateway'=>'192.168.1.1','local'=>'192.168.1.20','observedAt'=>time(),'devices'=>[['ip'=>'192.168.1.20','state'=>'LOCAL'],['ip'=>'192.168.1.1','state'=>'REACHABLE','mac'=>'not needed']]];
    $s->saveScan($scan);check(count($s->scan()['devices'])===2&&!isset($s->scan()['devices'][0]['mac']),'Scan redaction');
    $bad=$scan;$bad['gateway']='8.8.8.8';rejects(fn()=>$s->saveScan($bad));$s->deleteScan();check($s->scan()===null,'Scan deletion');
    $pdo=new PDO('sqlite:'.$dir.'/home.sqlite');check(!str_contains($pdo->query('SELECT body FROM records LIMIT 1')->fetchColumn(),'Lavar platos'),'Encryption');unset($pdo);
    $again=new HomeStore($dir);check($again->get($id)['data']['done']===true,'Persist');
    $epoch=$again->config('session_epoch');$again->changePassword('password local 123','password local 456');check($epoch!==$again->config('session_epoch'),'Invalidate old sessions');check($again->login('password local 456'),'New password');
    for($i=0;$i<5;$i++)check(!$again->login('wrong'),'Wrong attempt');check(!$again->login('password local 456'),'Rate limit');
    $again->delete($id,$again->get($id)['updated_at']);check($again->get($id)===null,'Delete');
    unset($s,$again);echo "PHP store tests passed.\n";
}finally{foreach(glob($dir.'/*')?:[] as $f)@unlink($f);@rmdir($dir);}
