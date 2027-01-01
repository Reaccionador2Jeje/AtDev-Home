import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import worker,{verifyIdToken,accountUserId} from '../src/worker.js';
import {validateItem,balance,dateValid,validatePrivate,routerURL,privateGateway,validateScan} from '../public/model.js';
const base='https://home.example.test';
const hash=async s=>Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))).toString('base64url');
const id=()=>crypto.randomUUID();
function database(){
  const db=new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../migrations/0001_home.sql',import.meta.url),'utf8'));
  db.exec(readFileSync(new URL('../migrations/0002_private_home.sql',import.meta.url),'utf8'));
  db.exec(readFileSync(new URL('../migrations/0003_home_scan.sql',import.meta.url),'utf8'));
  db.exec(readFileSync(new URL('../migrations/0004_ai_guests.sql',import.meta.url),'utf8'));
  db.exec(readFileSync(new URL('../migrations/0005_family_access.sql',import.meta.url),'utf8'));
  function prepare(sql){
    return {bind(...args){
      const statement=db.prepare(sql);
      return {first:async()=>statement.get(...args)??null,all:async()=>({results:statement.all(...args)}),run:async()=>({meta:{changes:Number(statement.run(...args).changes)}})};
    }};
  }
  return {db,prepare,async batch(stmts){db.exec('BEGIN');try{const result=[];for(const s of stmts)result.push(await s.run());db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}}};
}
async function fixture(){
  const DB=database(),env={DB,APP_ORIGIN:base,ACCOUNTS_ISSUER:'https://atdev-accounts.cristopheriguaran-7.workers.dev',ACCOUNTS_CLIENT_ID:'atdev-home',AI_ENABLED:'false',HOME_PRIVATE_KEY:Buffer.alloc(32,42).toString('base64url')};
  const owner='A'.repeat(43),member='B'.repeat(43),outsider='C'.repeat(43),tokens=[owner,member,outsider];
  for(let i=0;i<3;i++){
    DB.db.prepare('INSERT INTO users VALUES(?,?,?)').run('user-'+i,'Persona '+i,1);
    DB.db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(await hash(tokens[i]),'user-'+i,Math.floor(Date.now()/1000)+3600);
  }
  async function req(path,{token=owner,method='GET',body,origin=base,ip='192.0.2.1'}={}){
    return worker.fetch(new Request(base+path,{method,headers:{Origin:origin,'CF-Connecting-IP':ip,Cookie:'home_session='+token,...(body!==undefined?{'Content-Type':'application/json'}:{})},body:body===undefined?undefined:JSON.stringify(body)}),env);
  }
  return {DB,env,req,owner,member,outsider};
}
test('validates dates, expense amounts, select options and ignores untrusted fields',()=>{
  assert.equal(dateValid('2026-02-30'),false);
  assert.equal(dateValid('2024-02-29'),true);
  assert.throws(()=>validateItem('expenses',{title:'Test',type:'Gasto',amount:-1,date:'2026-12-01',category:'Otros'}));
  assert.throws(()=>validateItem('constructor',{}));
  assert.deepEqual(validateItem('shopping',{title:' Pan ',quantity:'2',role:'owner'}),{title:'Pan',quantity:'2',done:false});
  const items=[{kind:'expenses',data:{date:'2026-12-01',type:'Gasto',amount:100}},{kind:'expenses',data:{date:'2026-12-02',type:'Ingreso',amount:500}},{kind:'expenses',data:{date:'2026-11-01',type:'Gasto',amount:50}}];
  assert.deepEqual(balance(items,'2026-12'),{income:500,expense:100});
});
test('requires authentication, blocks cross-origin mutation and signs out',async()=>{
  const {req,owner}=await fixture();
  assert.equal((await req('/api/homes',{token:'missing'})).status,401);
  assert.equal((await req('/api/homes',{method:'POST',origin:'https://evil.example',body:{name:'Mal'}})).status,403);
  assert.equal((await req('/api/session')).status,200);
  const r=await req('/api/logout',{method:'POST',body:{}});
  assert.equal(r.status,200);assert.match(r.headers.get('set-cookie'),/Max-Age=0/);
  assert.equal((await req('/api/homes',{token:owner})).status,401);
});
test('household isolation, invitations, roles, shared CRUD and conflicting edits',async()=>{
  const {req,member,outsider}=await fixture();
  const create=await req('/api/homes',{method:'POST',body:{name:'Casa'}});assert.equal(create.status,201);
  const {id}=await create.json(); const path='/api/homes/'+id;
  assert.equal((await req(path+'/items',{token:outsider})).status,404);
  const invite=await req(path+'/invites',{method:'POST',body:{}});assert.equal(invite.status,201);
  const {code}=await invite.json();
  assert.equal((await req('/api/join',{method:'POST',token:member,body:{code}})).status,200);
  assert.equal((await req('/api/join',{method:'POST',token:outsider,body:{code}})).status,404);
  assert.equal((await req(path+'/invites',{method:'POST',token:member,body:{}})).status,403);
  assert.equal((await req(path,{method:'PATCH',token:member,body:{name:'No'}})).status,403);
  const item=await req(path+'/items',{method:'POST',token:member,body:{kind:'tasks',data:{title:'Barrer',person:'Familia',date:'2026-12-31',done:false}}});
  assert.equal(item.status,201);const {id:itemId}=await item.json();
  const list=await (await req(path+'/items')).json();assert.equal(list[0].data.title,'Barrer');
  assert.equal((await req(path+'/items/'+itemId,{method:'PATCH',body:{data:{...list[0].data,done:true},version:list[0].updated_at}})).status,200);
  assert.equal((await req(path+'/items/'+itemId,{method:'PATCH',body:{data:{...list[0].data,done:false},version:list[0].updated_at}})).status,409);
  assert.equal((await req(path+'/items/'+itemId,{method:'DELETE',token:outsider})).status,404);
  assert.equal((await req(path+'/members/user-1',{method:'DELETE'})).status,200);
  assert.equal((await req(path+'/items',{token:member})).status,404);
  assert.equal((await req(path+'/items/'+itemId,{method:'DELETE'})).status,200);
  assert.equal((await (await req(path+'/items')).json()).length,0);
});
test('AI is opt-in, limited and does not send household records',async()=>{
  const {req,env}=await fixture();
  assert.equal((await req('/api/assistant',{method:'POST',body:{prompt:'Hola',consent:true}})).status,503);
  const calls=[];env.AI_ENABLED='true';env.AI={run:async(model,params)=>{calls.push(params);return {response:'Hola.'};}};
  assert.equal((await req('/api/assistant',{method:'POST',body:{prompt:'Hola',consent:false}})).status,400);
  for(let i=0;i<10;i++)assert.equal((await req('/api/assistant',{method:'POST',body:{prompt:'Hola',consent:true}})).status,200);
  assert.equal((await req('/api/assistant',{method:'POST',body:{prompt:'Hola',consent:true}})).status,429);
  assert.equal(calls.length,10);assert.equal(calls[0].messages[1].content,'Hola');
});
test('OIDC validates signature, issuer, audience and nonce',async()=>{
  const pair=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
  const jwk=await crypto.subtle.exportKey('jwk',pair.publicKey);jwk.kid='test';jwk.alg='RS256';
  const expected={issuer:'https://accounts.example',clientId:'home',nonce:'nonce'},at=1000;
  const claims={iss:expected.issuer,aud:expected.clientId,nonce:expected.nonce,sub:'1',iat:900,exp:1200};
  const enc=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
  async function make(data){const payload=enc({alg:'RS256',kid:'test'})+'.'+enc(data);const sig=await crypto.subtle.sign('RSASSA-PKCS1-v1_5',pair.privateKey,new TextEncoder().encode(payload));return payload+'.'+Buffer.from(sig).toString('base64url');}
  const token=await make(claims);
  assert.equal((await verifyIdToken(token,{keys:[jwk]},expected,at)).sub,'1');
  for(const invalid of [{aud:'other'},{iss:'wrong'},{nonce:'wrong'},{exp:999}]){
    await assert.rejects(verifyIdToken(await make({...claims,...invalid}),{keys:[jwk]},expected,at));
  }
  await assert.rejects(verifyIdToken(token.replace(/\.[^.]+$/,' .bogus'),{keys:[jwk]},expected,at));
});
test('OAuth start has PKCE and nonce, callback rejects mismatched state',async()=>{
  const {env}=await fixture();
  const login=await worker.fetch(new Request(base+'/auth/login'),env);
  assert.equal(login.status,303);const u=new URL(login.headers.get('location'));
  assert.equal(u.searchParams.get('redirect_uri'),base+'/auth/callback');
  assert.equal(u.searchParams.get('code_challenge_method'),'S256');
  assert.ok(u.searchParams.get('nonce'));assert.ok(u.searchParams.get('state'));
  const cookie=login.headers.get('set-cookie').split(';')[0];
  const res=await worker.fetch(new Request(base+'/auth/callback?code=test&state=bad',{headers:{Cookie:cookie}}),env);
  assert.match(res.headers.get('location'),/auth_error=response/);
});
test('complete OAuth callback creates hashed local session and consumes state',async t=>{
  const {env,DB}=await fixture();
  const legacy='https://atdev-accounts.onrender.com|123';
  DB.db.prepare('INSERT INTO users VALUES(?,?,?)').run(legacy,'Anterior',1);
  const home=id();DB.db.prepare('INSERT INTO homes VALUES(?,?,?)').run(home,'Casa existente',1);
  DB.db.prepare('INSERT INTO memberships VALUES(?,?,?,?)').run(home,legacy,'owner',1);
  const start=await worker.fetch(new Request(base+'/auth/login?next=assistant'),env);
  assert.equal(new URL(start.headers.get('location')).origin,env.ACCOUNTS_ISSUER);
  const params=new URL(start.headers.get('location')).searchParams;
  const another=await worker.fetch(new Request(base+'/auth/login'),env);
  const firstCookie=start.headers.getSetCookie()[0],secondCookie=another.headers.getSetCookie()[0];
  assert.notEqual(firstCookie.split('=')[0],secondCookie.split('=')[0]);
  assert.match(firstCookie,/Max-Age=1800/);
  assert.match(firstCookie,/HttpOnly; SameSite=Lax/);
  const browser=[firstCookie,secondCookie].map(c=>c.split(';')[0]).join('; ');
  const pair=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
  const jwk=await crypto.subtle.exportKey('jwk',pair.publicKey);jwk.kid='test';
  const at=Math.floor(Date.now()/1000);
  const enc=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
  const payload=enc({alg:'RS256',kid:'test'})+'.'+enc({iss:env.ACCOUNTS_ISSUER,aud:env.ACCOUNTS_CLIENT_ID,sub:'123',nonce:params.get('nonce'),iat:at,exp:at+1000});
  const sig=await crypto.subtle.sign('RSASSA-PKCS1-v1_5',pair.privateKey,new TextEncoder().encode(payload));
  const token=payload+'.'+Buffer.from(sig).toString('base64url');
  t.mock.method(globalThis,'fetch',async()=>{throw Error('Public fetch must not be used for official binding');});
  env.ACCOUNTS={fetch:async(url,options)=>{
    if(url.endsWith('/oauth/token')){
      assert.equal(await hash(options.body.get('code_verifier')),params.get('code_challenge'));
      assert.equal(options.body.get('code'),'real-code');
      return Response.json({id_token:token,access_token:'provider-access-token',token_type:'Bearer',expires_in:500});
    }
    if(url.endsWith('/.well-known/jwks.json'))return Response.json({keys:[jwk]});
    if(url.endsWith('/oauth/userinfo')){
      assert.equal(options.headers.Authorization,'Bearer provider-access-token');
      return Response.json({sub:'123',name:'Cris'});
    }
    throw Error('Unexpected request');
  }};
  const url=base+'/auth/callback?code=real-code&state='+params.get('state');
  const response=await worker.fetch(new Request(url,{headers:{Cookie:browser}}),env);
  assert.equal(response.headers.get('location'),'/#assistant');
  const value=response.headers.getSetCookie().find(c=>c.startsWith('home_session=')).split(';')[0];
  const session=await worker.fetch(new Request(base+'/api/session',{headers:{Cookie:value}}),env);
  const signedIn=await session.json();assert.equal(signedIn.user.name,'Cris');assert.equal(signedIn.user.id,legacy);assert.equal(signedIn.homes[0].id,home);
  assert.equal(DB.db.prepare('SELECT count(*) AS n FROM sessions WHERE token_hash=?').get(value.split('=')[1]).n,0);
  assert.equal(DB.db.prepare('SELECT count(*) AS n FROM oauth_attempts').get().n,1);
  assert.ok(!response.headers.getSetCookie().some(c=>c.startsWith(secondCookie.split('=')[0]+'=')));
  const replay=await worker.fetch(new Request(url,{headers:{Cookie:browser}}),env);
  assert.match(replay.headers.get('location'),/auth_error=expired/);
});
test('private addresses and router fields validate and only allow private gateway IPv4',()=>{
  assert.equal(privateGateway('192.168.1.1'),true);
  assert.equal(privateGateway('172.31.0.1'),true);
  assert.equal(privateGateway('10.0.0.1'),true);
  for(const value of ['8.8.8.8','127.0.0.1','169.254.1.1','172.32.0.1','192.168.1.1:80','192.168.001.1','https://192.168.1.1','192.168.1.256','router.local','192.168.1.1/a'])assert.equal(privateGateway(value),false,value);
  assert.throws(()=>validatePrivate({gateway:'https://evil.example'}));
  assert.equal(routerURL(validatePrivate({gateway:'192.168.1.1',protocol:'https'})),'https://192.168.1.1/');
  assert.equal(routerURL({gateway:'8.8.8.8'}),null);
});
test('private profile ciphertext, owner-only access, separate from shared records and supports delete',async()=>{
  const {req,DB,member,outsider}=await fixture();
  const {id}=await (await req('/api/homes',{method:'POST',body:{name:'Casa'}})).json();
  const path='/api/homes/'+id;
  const {code}=await (await req(path+'/invites',{method:'POST',body:{}})).json();
  await req('/api/join',{method:'POST',token:member,body:{code}});
  const privatePath=path+'/private';
  assert.equal((await req(privatePath,{token:member})).status,403);
  assert.equal((await req(privatePath,{token:outsider})).status,404);
  const profile={street:'Dirección ficticia',gateway:'192.168.1.1',protocol:'https',plan:300,download:270.5};
  const saved=await req(privatePath,{method:'PATCH',body:{profile,version:null}});
  assert.equal(saved.status,200);
  const ciphertext=DB.db.prepare('SELECT ciphertext FROM home_private WHERE home_id=?').get(id).ciphertext;
  assert.ok(!ciphertext.includes(profile.street)&&!ciphertext.includes(profile.gateway));
  const read=await (await req(privatePath)).json();assert.equal(read.profile.street,profile.street);
  assert.equal(read.profile.download,270.5);
  assert.equal((await req(privatePath,{method:'PATCH',body:{profile,version:null}})).status,409);
  assert.equal((await req(privatePath,{method:'PATCH',token:member,body:{profile,version:read.version}})).status,403);
  assert.deepEqual(await (await req(path+'/items',{token:member})).json(),[]);
  assert.equal((await req(privatePath,{method:'DELETE',token:member})).status,403);
  assert.equal((await req(privatePath,{method:'DELETE'})).status,200);
  assert.equal((await (await req(privatePath)).json()).profile,null);
});
const sampleScan=()=>({schema:1,mode:'refresh',network:'192.168.1.0/24',gateway:'192.168.1.1',local:'192.168.1.20',observedAt:Math.floor(Date.now()/1000),devices:[{ip:'192.168.1.1',state:'REACHABLE'},{ip:'192.168.1.20',state:'LOCAL'},{ip:'192.168.1.30',state:'STALE',mac:'excluded'}]});
test('scan accepts only local private observations and strips unneeded metadata',()=>{
  const scan=sampleScan();assert.equal(validateScan(scan).devices.length,3);
  assert.equal(validateScan(scan).devices[2].mac,undefined);
  for(const patch of [{gateway:'8.8.8.8'},{network:'192.168.0.0/16'},{network:'192.168.1.3/24'},{devices:[...scan.devices,{ip:'192.168.2.1',state:'STALE'}]},{devices:[...scan.devices,scan.devices[0]]},{devices:[...scan.devices,{ip:'192.168.1.32',state:'FAILED'}]}]){
    assert.throws(()=>validateScan({...scan,...patch}));
  }
});
test('device scan is independently encrypted, owner-only, versioned and deletable',async()=>{
  const {req,DB,member,outsider,env}=await fixture();
  const {id}=await (await req('/api/homes',{method:'POST',body:{name:'Casa'}})).json();
  const base='/api/homes/'+id,path=base+'/scan';
  const {code}=await (await req(base+'/invites',{method:'POST',body:{}})).json();
  await req('/api/join',{method:'POST',token:member,body:{code}});
  assert.equal((await req(path,{token:member})).status,403);
  assert.equal((await req(path,{token:outsider})).status,404);
  assert.equal((await req(path,{method:'PATCH',token:member,body:{profile:sampleScan(),version:null}})).status,403);
  assert.equal((await req(path,{method:'PATCH',body:{profile:sampleScan(),version:null}})).status,200);
  assert.ok(!DB.db.prepare('SELECT ciphertext FROM home_scan WHERE home_id=?').get(id).ciphertext.includes('192.168.1.'));
  const read=await (await req(path)).json();assert.equal(read.profile.devices.length,3);
  assert.equal((await req(path,{method:'PATCH',body:{profile:sampleScan(),version:null}})).status,409);
  assert.equal((await (await req(base+'/private')).json()).profile,null);
  assert.deepEqual(await (await req(base+'/items',{token:member})).json(),[]);
  env.AI_ENABLED='true';env.AI={run:async(_model,data)=>{assert.ok(!JSON.stringify(data).includes('192.168.1.'));return {response:'Hola'};}};
  assert.equal((await req('/api/assistant',{method:'POST',body:{prompt:'Hola',consent:true}})).status,200);
  assert.equal((await req(path,{method:'DELETE',token:member})).status,403);
  assert.equal((await req(path,{method:'DELETE'})).status,200);
  assert.equal((await (await req(path)).json()).profile,null);
});
test('guest assistant is opt-in, limited by pseudonym and shared quota without access to household data',async()=>{
  const {req,env,DB}=await fixture(),calls=[];
  env.AI_ENABLED='true';env.AI={run:async(model,params)=>{calls.push(params);return {response:'Hola, familia.'};}};
  const ask=(ip,body={prompt:'Hola',consent:true},origin=base)=>req('/api/assistant',{method:'POST',token:'missing',body,ip,origin});
  assert.equal((await ask('192.0.2.1')).status,401);
  env.AI_GUEST_ENABLED='true';
  const session=await (await req('/api/session',{token:'missing'})).json();
  assert.equal(session.aiGuestEnabled,true);assert.equal(session.user,null);
  assert.equal((await ask('192.0.2.1',{prompt:'Hola',consent:false})).status,400);
  assert.equal((await ask('192.0.2.1',{prompt:'Hola',consent:true},'https://evil.test')).status,403);
  const first=await ask('192.0.2.1');
  assert.equal(first.status,200);assert.deepEqual(await first.json(),{answer:'Hola, familia.',mode:'guest'});
  assert.equal((await ask('192.0.2.1')).status,200);
  assert.equal((await ask('192.0.2.1')).status,429);
  for(const ip of ['192.0.2.2','192.0.2.3'])for(let i=0;i<2;i++)assert.equal((await ask(ip)).status,200);
  assert.equal((await ask('192.0.2.4')).status,429);
  assert.equal(calls.length,6);
  assert.equal(calls[0].max_tokens,384);
  assert.equal(calls[0].messages[1].content,'Hola');
  assert.ok(!JSON.stringify(DB.db.prepare('SELECT * FROM ai_guest_usage').all()).includes('192.0.2.'));
  assert.equal((await req('/api/homes',{token:'missing'})).status,401);
  assert.equal((await req('/api/homes',{token:'missing',method:'POST',body:{name:'No'}})).status,401);
  assert.equal((await req('/api/assistant',{method:'POST',body:{prompt:'Hola',consent:true}})).status,200);
  DB.db.prepare('UPDATE ai_global SET count=30').run();
  assert.equal((await req('/api/assistant',{method:'POST',body:{prompt:'Hola',consent:true}})).status,429);
});
test('assistant supports direct, OpenAI-compatible and nested Worker AI response formats',async()=>{
  const {req,env}=await fixture();env.AI_ENABLED='true';
  for(const response of [
      {response:'Clásico'},
      {choices:[{message:{content:'Chat moderno'}}]},
      {result:{choices:[{message:{content:'Sobre JSON'}}]},success:true},
      Response.json({choices:[{message:{content:'Respuesta HTTP'}}]})
  ]){
    env.AI={run:async()=>response};
    const r=await req('/api/assistant',{method:'POST',body:{prompt:'Hola',consent:true}});assert.equal(r.status,200);assert.ok((await r.json()).answer.length>0);
  }
  env.AI={run:async()=>({error:{message:'Private provider information'}})};
  const err=await req('/api/assistant',{method:'POST',body:{prompt:'Hola',consent:true}});
  assert.equal(err.status,503);assert.ok(!(await err.json()).error.includes('Private provider information'));
});
test('assistant retries unavailable model with a bounded fallback; does not retry quota failures',async()=>{
  const {req,env,DB}=await fixture();env.AI_ENABLED='true';const models=[];
  env.AI={run:async model=>{models.push(model);if(models.length===1)throw new Error('unsupported model');return {choices:[{message:{content:'Modelo alternativo'}}]};}};
  const ask=()=>req('/api/assistant',{method:'POST',body:{prompt:'Hola',consent:true}});
  const response=await ask();assert.equal(response.status,200);assert.equal((await response.json()).answer,'Modelo alternativo');
  assert.deepEqual(models,['@cf/meta/llama-4-scout-17b-16e-instruct','@cf/ibm-granite/granite-4.0-h-micro']);
  assert.equal(DB.db.prepare('SELECT count FROM ai_global').get().count,2);
  env.AI={run:async model=>{models.push(model);throw new Error('quota');}};
  assert.equal((await ask()).status,503);assert.equal(models.length,3);
  DB.db.prepare('UPDATE ai_global SET count=29').run();
  env.AI={run:async model=>{models.push(model);throw new Error('unsupported model');}};
  assert.equal((await ask()).status,503);assert.equal(models.length,4);assert.equal(DB.db.prepare('SELECT count FROM ai_global').get().count,30);
});
test('bulk item creation is authorized, validated and atomic within household cap',async()=>{
  const {req,DB,outsider}=await fixture();
  const {id}=await (await req('/api/homes',{method:'POST',body:{name:'Casa'}})).json();
  const path='/api/homes/'+id+'/items';
  const entries=[{kind:'tasks',data:{title:'Barrer'}},{kind:'shopping',data:{title:'Leche',quantity:'1 litro'}}];
  const batch=(entries,token)=>req(path+'/bulk',{method:'POST',token,body:{entries}});
  assert.equal((await batch(entries,outsider)).status,404);
  assert.equal((await batch([...entries,{kind:'expenses',data:{title:'No inventar'}}])).status,400);
  assert.equal((await (await req(path)).json()).length,0);
  assert.equal((await batch(Array(41).fill(entries[0]))).status,400);
  const result=await batch(entries);assert.equal(result.status,201);assert.equal((await result.json()).count,2);
  assert.equal((await (await req(path)).json()).length,2);
  const data=JSON.stringify({title:'Tarea',person:'',date:'',done:false});
  const insert=DB.db.prepare('INSERT INTO items VALUES(?,?,?,?,?,?,?)');
  DB.db.exec('BEGIN');for(let i=0;i<1997;i++)insert.run(crypto.randomUUID(),id,'tasks',data,1,1,'user-0');DB.db.exec('COMMIT');
  assert.equal((await batch(entries)).status,409);
  assert.equal(DB.db.prepare('SELECT COUNT(*) AS n FROM items').get().n,1999);
});

test('only the official Workers issuer can reuse an existing Render account subject',async()=>{
  const {env,DB}=await fixture(),legacy='https://atdev-accounts.onrender.com|old';
  DB.db.prepare('INSERT INTO users VALUES(?,?,?)').run(legacy,'Prueba',1);
  assert.equal(await accountUserId(env,env.ACCOUNTS_ISSUER,'old'),legacy);
  assert.equal(await accountUserId(env,env.ACCOUNTS_ISSUER,'new'),env.ACCOUNTS_ISSUER+'|new');
  assert.equal(await accountUserId(env,'https://different.example','old'),'https://different.example|old');
});
test('family invitation creates PIN-only member, no email, owner privileges or other homes',async()=>{
  const {req,DB,outsider}=await fixture();
  const {id:home}=await (await req('/api/homes',{method:'POST',body:{name:'Casa'}})).json(),base='/api/homes/'+home;
  const {id:other}=await (await req('/api/homes',{method:'POST',token:outsider,body:{name:'Otra'}})).json();
  const issue=await req(base+'/family-access',{method:'POST',body:{}});
  assert.equal(issue.status,201);const {id:invite,code}=await issue.json();
  assert.equal((await req(base+'/family-access',{token:outsider})).status,404);
  const access=(path,data,token='missing',origin)=>req('/api/family/'+path,{method:'POST',token,body:{code,...data},origin});
  assert.deepEqual(await (await access('status',{})).json(),{state:'pending'});
  assert.equal((await access('activate',{name:'Mamá',pin:'123456'})).status,400);
  assert.equal((await access('activate',{name:'Mamá',pin:'582941'},'missing','https://evil.example')).status,403);
  const activation=await access('activate',{name:'Mamá',pin:'582941'});assert.equal(activation.status,201);
  const session=activation.headers.getSetCookie()[0].split(';')[0].split('=')[1];
  assert.ok(activation.headers.get('set-cookie').includes('HttpOnly'));
  const who=await (await req('/api/session',{token:session})).json();
  assert.equal(who.user.name,'Mamá');assert.equal(who.user.kind,'family');assert.equal(who.homes.length,1);assert.equal(who.homes[0].role,'member');
  assert.equal((await access('activate',{name:'Intruso',pin:'286739'})).status,409);
  assert.equal((await req(base+'/items',{method:'POST',token:session,body:{kind:'shopping',data:{title:'Pan'}}})).status,201);
  assert.equal((await req(base+'/private',{token:session})).status,403);
  assert.equal((await req(base+'/scan',{token:session})).status,403);
  assert.equal((await req(base+'/invites',{token:session,method:'POST',body:{}})).status,403);
  assert.equal((await req(base+'/family-access',{token:session})).status,403);
  assert.equal((await req('/api/homes',{method:'POST',token:session,body:{name:'No'}})).status,403);
  assert.equal((await req('/api/join',{method:'POST',token:session,body:{code:'A'.repeat(43)}})).status,403);
  assert.equal((await req('/api/homes/'+other+'/items',{token:session})).status,404);
  const stored=DB.db.prepare('SELECT * FROM family_access WHERE id=?').get(invite);
  assert.notEqual(stored.pin_hash,'582941');assert.notEqual(stored.token_hash,code);
  assert.ok(!JSON.stringify(stored).includes('582941'));
  assert.deepEqual(await (await access('status',{})).json(),{state:'active'});
  const signedOut=await req('/api/logout',{method:'POST',token:session,body:{}});assert.equal(signedOut.status,200);
  assert.equal((await req(base+'/items',{token:session})).status,401);
  for(let i=0;i<5;i++)assert.equal((await access('login',{pin:'386725'})).status,401);
  assert.equal((await access('login',{pin:'582941'})).status,429);
  DB.db.prepare('UPDATE family_access SET window_until=0 WHERE id=?').run(invite);
  const login=await access('login',{pin:'582941'});assert.equal(login.status,200);
  const token=login.headers.getSetCookie()[0].split(';')[0].split('=')[1];
  const reset=await req(base+'/family-access/'+invite,{method:'PATCH',body:{action:'reset'}});assert.equal(reset.status,200);
  assert.equal((await req(base+'/items',{token})).status,401);
  assert.equal((await access('status',{})).status,404);
  const renewedCode=(await reset.json()).code;
  const renewed=await req('/api/family/activate',{method:'POST',token:'missing',body:{code:renewedCode,pin:'935217',name:'Mamá'}});assert.equal(renewed.status,201);
  const renewedToken=renewed.headers.getSetCookie()[0].split(';')[0].split('=')[1];
  assert.equal((await (await req('/api/session',{token:renewedToken})).json()).user.id,who.user.id);
  assert.equal((await req(base+'/family-access/'+invite,{method:'DELETE'})).status,200);
  assert.equal((await req(base+'/items',{token:renewedToken})).status,401);
  assert.equal((await (await req(base+'/items')).json()).length,1);
  assert.equal((await req('/api/family/status',{method:'POST',token:'missing',body:{code:renewedCode}})).status,404);
});
test('expired invitations and pending revocations cannot be activated',async()=>{
  const {req,DB}=await fixture(),{id}=await (await req('/api/homes',{method:'POST',body:{name:'Casa'}})).json();
  const path='/api/homes/'+id+'/family-access';
  const first=await (await req(path,{method:'POST',body:{}})).json();
  DB.db.prepare('UPDATE family_access SET expires_at=0 WHERE id=?').run(first.id);
  const activate=code=>req('/api/family/activate',{method:'POST',token:'missing',body:{code,pin:'936184',name:'Familiar'}});
  assert.equal((await activate(first.code)).status,404);
  const second=await (await req(path,{method:'POST',body:{}})).json();
  assert.equal((await req(path+'/'+second.id,{method:'DELETE'})).status,200);
  assert.equal((await activate(second.code)).status,404);
});

test('OAuth distinguishes missing cookies, provider rejection and legacy attempts',async()=>{
  const {env,DB}=await fixture();
  const start=await worker.fetch(new Request(base+'/auth/login'),env);
  const state=new URL(start.headers.get('location')).searchParams.get('state');
  const browser=start.headers.getSetCookie()[0].split(';')[0].split('=')[1].split('.')[0];
  const url=base+'/auth/callback?code=fake-code&state='+state;
  const noCookie=await worker.fetch(new Request(url),env);
  assert.equal(noCookie.headers.get('location'),'/?auth_error=browser#inicio');
  assert.equal(DB.db.prepare('SELECT count(*) AS n FROM oauth_attempts').get().n,1);
  let called=0;
  env.ACCOUNTS={fetch:async(url,options)=>{
    called++;assert.ok(url.endsWith('/oauth/token'));
    assert.equal(options.body.get('code'),'fake-code');
    return Response.json({error:'invalid_grant',error_description:'private provider text'},{status:400});
  }};
  const result=await worker.fetch(new Request(url,{headers:{Cookie:'home_oauth='+browser+'; home_oauth_next=assistant'}}),env);
  assert.equal(result.headers.get('location'),'/?auth_error=token_invalid_grant#assistant');
  assert.equal(called,1);
  assert.equal(DB.db.prepare('SELECT count(*) AS n FROM oauth_attempts').get().n,0);
  assert.ok(!result.headers.getSetCookie().some(c=>c.startsWith('home_session=')));
});
test('administrator transfer is confirmed, member-only, atomic and preserves shared records and private ownership',async()=>{
  const {env,req,DB,member,outsider}=await fixture();
  const home=(await (await req('/api/homes',{method:'POST',body:{name:'Casa'}})).json()).id;
  const path='/api/homes/'+home;
  const invite=async token=>{const {code}=await (await req(path+'/invites',{method:'POST',body:{}})).json();assert.equal((await req('/api/join',{token,method:'POST',body:{code}})).status,200);};
  await invite(member);
  const profile={street:'Dirección ficticia',gateway:'192.168.1.1'};
  assert.equal((await req(path+'/private',{method:'PATCH',body:{profile,version:null}})).status,200);
  assert.equal((await req(path+'/items',{method:'POST',body:{kind:'shopping',data:{title:'Pan',quantity:'1'}}})).status,201);
  const target=path+'/members/user-1',other=path+'/members/user-2',body={action:'transfer-admin',confirm:true};
  assert.equal((await req(target,{method:'PATCH',body:{action:'transfer-admin'}})).status,400);
  assert.equal((await req(target,{method:'PATCH',origin:'https://evil.example',body})).status,403);
  assert.equal((await req(target,{method:'PATCH',token:member,body})).status,403);
  assert.equal((await req(target,{method:'PATCH',token:outsider,body})).status,404);
  assert.equal((await req(other,{method:'PATCH',body})).status,409);
  const family=(await (await req(path+'/family-access',{method:'POST',body:{}})).json()).id;
  assert.equal((await req(path+'/members/'+encodeURIComponent('family:'+family),{method:'PATCH',body})).status,400);
  assert.equal((await req(path+'/members/user-0',{method:'PATCH',body})).status,400);
  await invite(outsider);
  // Competing requests from the previous administrator must not both succeed.
  const race=await Promise.all([req(target,{method:'PATCH',body}),req(other,{method:'PATCH',body})]);
  assert.equal(race.filter(r=>r.status===200).length,1);
  const winner=race[0].status===200?member:outsider;
  assert.equal(DB.db.prepare("SELECT count(*) AS n FROM memberships WHERE home_id=? AND role='owner'").get(home).n,1);
  assert.equal((await (await req('/api/session')).json()).homes[0].role,'member');
  assert.equal((await (await req('/api/session',{token:winner})).json()).homes[0].role,'owner');
  assert.equal((await req(path+'/private')).status,403);
  const read=await (await req(path+'/private',{token:winner})).json();
  assert.equal(read.profile.street,profile.street);
  assert.equal((await (await req(path+'/items')).json()).length,1);
  assert.equal((await req(path+'/invites',{method:'POST',body:{}})).status,403);
  assert.equal((await req(path+'/family-access',{method:'GET',token:winner})).status,200);
  assert.equal((await req(path+'/members/user-0',{method:'PATCH',token:winner,body})).status,200);
  assert.equal((await (await req('/api/session')).json()).homes[0].role,'owner');
});
