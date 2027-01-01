import { sections, validateItem, validatePrivate, validateScan } from '../public/model.js';

const encoder=new TextEncoder(), decoder=new TextDecoder();
const VERSION='0.6.2';
const OFFICIAL_ACCOUNTS='https://atdev-accounts.cristopheriguaran-7.workers.dev';
const OAUTH_TTL=1800;
const validOAuthRandom=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{43}$/.test(v);
const oauthCookieName=state=>'home_oauth_'+state.slice(0,18);
const now=()=>Math.floor(Date.now()/1000);
const b64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const from64 = v => Uint8Array.from(atob(v.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(v.length/4)*4,'=')),c=>c.charCodeAt(0));
const random=()=>b64(crypto.getRandomValues(new Uint8Array(32)));
const hash=async value=>b64(await crypto.subtle.digest('SHA-256',encoder.encode(value)));
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY'};
class HTTPError extends Error {constructor(status,message){super(message);this.status=status;}}
const fail=(status,message)=>{throw new HTTPError(status,message);};
const json=(value,status=200)=>Response.json(value,{status,headers});
const redirect=(path,cookies=[])=>{const h=new Headers({...headers,Location:path});for(const c of cookies)h.append('Set-Cookie',c);return new Response(null,{status:303,headers:h});};
function cookie(req,name){return (req.headers.get('Cookie')||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(name+'='))?.slice(name.length+1)||'';}
function setCookie(req,name,value,age){return name+'='+value+'; Path=/; HttpOnly; SameSite=Lax; Max-Age='+age+(new URL(req.url).protocol==='https:'?'; Secure':'');}
const query=(env,sql,...args)=>env.DB.prepare(sql).bind(...args);
const one=(env,sql,...args)=>query(env,sql,...args).first();
const all=async(env,sql,...args)=>(await query(env,sql,...args).all()).results;
const run=(env,sql,...args)=>query(env,sql,...args).run();
const origin = req => new URL(req.url).origin;
function configured(req,env) {
  const local=['localhost','127.0.0.1'].includes(new URL(req.url).hostname);
  return Boolean(env.ACCOUNTS_ISSUER && env.ACCOUNTS_CLIENT_ID && (env.APP_ORIGIN===origin(req) || (!env.APP_ORIGIN&&local)));
}
async function body(req) {
  if(!req.headers.get('content-type')?.includes('application/json'))fail(415,'Se esperaba JSON.');
  const reader=req.body?.getReader();if(!reader)fail(400,'Faltan datos.');
  let total=0, chunks=[];
  for(;;){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>20000){await reader.cancel();fail(413,'Datos demasiado largos.');}chunks.push(value);}
  const bytes=new Uint8Array(total);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}
  let v;try{v=JSON.parse(decoder.decode(bytes));}catch{fail(400,'JSON no válido.');}
  if(!v||typeof v!=='object'||Array.isArray(v))fail(400,'Datos no válidos.');return v;
}
function homeName(v){if(typeof v!=='string'||!v.trim()||v.trim().length>80)fail(400,'Escribe un nombre de hogar (hasta 80 caracteres).');return v.trim();}
function requireSameOrigin(req){if(req.headers.get('Origin')!==origin(req))fail(403,'Origen no permitido.');}
async function session(req,env){
  const token=cookie(req,'home_session');if(!/^[A-Za-z0-9_-]{43}$/.test(token)||!env.DB)return null;
  return one(env,`SELECT u.id,u.name,CASE WHEN u.id LIKE 'family:%' THEN 'family' ELSE 'account' END AS kind
    FROM sessions s JOIN users u ON u.id=s.user_id
    LEFT JOIN family_access f ON u.id='family:'||f.id
    WHERE s.token_hash=? AND s.expires_at>? AND (u.id NOT LIKE 'family:%' OR
      (f.revoked_at IS NULL AND f.pin_hash IS NOT NULL AND EXISTS
      (SELECT 1 FROM memberships m WHERE m.user_id=u.id AND m.home_id=f.home_id AND m.role='member')))`,await hash(token),now());
}
async function membership(env,user,id,owner=false){
  const row=await one(env,'SELECT role FROM memberships WHERE home_id=? AND user_id=?',id,user.id);
  if(!row)fail(404,'Hogar no encontrado.');if(owner&&row.role!=='owner')fail(403,'Solo quien administra el hogar puede hacer esto.');
  return row;
}
function issuer(env){const u=new URL(env.ACCOUNTS_ISSUER);if(u.protocol!=='https:'||u.pathname!=='/'||u.search||u.hash)fail(503,'Proveedor de cuentas no configurado.');return u.origin;}
class OAuthProviderError extends Error {
  constructor(code,status=0){super('Accounts request failed');this.code=code;this.status=status;}
}
async function providerJSON(env,provider,path,options={}){
  const url=provider+path,init={...options,redirect:'error',signal:AbortSignal.timeout(15000)};
  let response;
  try{
    response=provider===OFFICIAL_ACCOUNTS&&typeof env.ACCOUNTS?.fetch==='function'
      ?await env.ACCOUNTS.fetch(url,init):await fetch(url,init);
  }catch{throw new OAuthProviderError('network');}
  if(!response.ok){
    let code='http';
    try{const payload=await response.json();if(['invalid_grant','invalid_client','invalid_request','unauthorized_client','unsupported_grant_type','invalid_token','access_denied','server_error','temporarily_unavailable'].includes(payload.error))code=payload.error;}catch{}
    throw new OAuthProviderError(code,response.status);
  }
  try{return await response.json();}catch{throw new OAuthProviderError('invalid_response',response.status);}
}
export async function verifyIdToken(token,keys,expected,at=now()){
  if(typeof token!=='string'||token.length>16000)throw Error('Bad ID token');
  const parts=token.split('.');if(parts.length!==3)throw Error('Bad ID token');
  const [h,p,sig]=parts;
  const head=JSON.parse(decoder.decode(from64(h))),claims=JSON.parse(decoder.decode(from64(p)));
  if(head.alg!=='RS256'||typeof head.kid!=='string')throw Error('Bad token algorithm');
  const jwk=keys.keys?.find(k=>k.kid===head.kid&&k.kty==='RSA'&&(!k.alg||k.alg==='RS256')&&(!k.use||k.use==='sig'));
  if(!jwk)throw Error('Unknown key');
  const key=await crypto.subtle.importKey('jwk',jwk,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
  if(!await crypto.subtle.verify('RSASSA-PKCS1-v1_5',key,from64(sig),encoder.encode(h+'.'+p)))throw Error('Bad signature');
  const aud=Array.isArray(claims.aud)?claims.aud:[claims.aud];
  if(claims.iss!==expected.issuer||!aud.includes(expected.clientId)||(aud.length>1&&claims.azp!==expected.clientId)||(claims.azp&&claims.azp!==expected.clientId)||claims.nonce!==expected.nonce||!Number.isFinite(claims.exp)||claims.exp<=at||!Number.isFinite(claims.iat)||claims.iat>at+60||(claims.nbf!==undefined&&(!Number.isFinite(claims.nbf)||claims.nbf>at))||typeof claims.sub!=='string'||!claims.sub||claims.sub.length>200) throw Error('Invalid token claims');
  if(claims.token_use&&claims.token_use!=='id')throw Error('Wrong token type');
  return claims;
}
async function login(req,env){
  const next=new URL(req.url).searchParams.get('next')==='assistant'?'assistant':'panel';
  if(!env.DB||!configured(req,env))return redirect('/?auth_error=configuration#'+(next==='assistant'?next:'inicio'));
  const state=random(), browser=random(), verifier=random(), nonce=random();
  await env.DB.batch([query(env,'DELETE FROM oauth_attempts WHERE expires_at<=?',now()),query(env,'DELETE FROM sessions WHERE expires_at<=?',now()),query(env,'INSERT INTO oauth_attempts VALUES(?,?,?,?,?)',await hash(state),await hash(browser),verifier,nonce,now()+OAUTH_TTL)]);
  const params=new URLSearchParams({client_id:env.ACCOUNTS_CLIENT_ID,redirect_uri:origin(req)+'/auth/callback',response_type:'code',scope:'openid profile',state,nonce,code_challenge:await hash(verifier),code_challenge_method:'S256'});
  return redirect(issuer(env)+'/oauth/authorize?'+params,[setCookie(req,oauthCookieName(state),browser+'.'+next,OAUTH_TTL)]);
}
// Accounts moved from Render to its own Worker with the same persisted
// PostgreSQL users and RSA signing key. Only this exact verified issuer may
// reuse an existing legacy subject; all other providers remain isolated.
export async function accountUserId(env,provider,sub){
  const current=provider+'|'+sub;
  if(provider===OFFICIAL_ACCOUNTS){
    const legacy='https://atdev-accounts.onrender.com|'+sub;
    if(await one(env,'SELECT id FROM users WHERE id=?',legacy))return legacy;
  }
  return current;
}
async function callback(req,env){
  const p=new URL(req.url).searchParams,state=p.get('state'),code=p.get('code');
  const name=validOAuthRandom(state)?oauthCookieName(state):null;
  const specific=name?cookie(req,name):'';
  // Preserve compatibility with attempts started by the previous release.
  const [browser,returnTo]=specific?specific.split('.'):[cookie(req,'home_oauth'),cookie(req,'home_oauth_next')];
  const next=returnTo==='assistant'?'assistant':'panel';
  const clear=name?[setCookie(req,name,'',0)]:[];
  if(name&&!specific&&browser)clear.push(setCookie(req,'home_oauth','',0),setCookie(req,'home_oauth_next','',0));
  let stage='configuration';
  try{
    if(!configured(req,env)||!env.DB)throw Error('Not configured');
    stage='response';
    if(!validOAuthRandom(state))throw Error('Invalid OAuth state');
    stage='browser';
    if(!validOAuthRandom(browser))throw Error('Missing browser cookie');
    stage='expired';
    const attempt=await one(env,'DELETE FROM oauth_attempts WHERE state_hash=? AND browser_hash=? AND expires_at>? RETURNING verifier,nonce',await hash(state),await hash(browser),now());
    if(!attempt)throw Error('Expired callback');
    stage=p.get('error')==='access_denied'?'denied':'response';
    if(p.has('error')||!code||code.length>2048)throw Error('Invalid OAuth response');
    const provider=issuer(env);
    stage='token';
    const tokens=await providerJSON(env,provider,'/oauth/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'authorization_code',client_id:env.ACCOUNTS_CLIENT_ID,redirect_uri:origin(req)+'/auth/callback',code,code_verifier:attempt.verifier})});
    if(typeof tokens?.access_token!=='string'||!tokens.access_token||typeof tokens.id_token!=='string')throw Error('Invalid tokens');
    stage='jwks';
    const keys=await providerJSON(env,provider,'/.well-known/jwks.json');
    stage='identity';
    const claims=await verifyIdToken(tokens.id_token,keys,{issuer:provider,clientId:env.ACCOUNTS_CLIENT_ID,nonce:attempt.nonce});
    stage='userinfo';
    const info=await providerJSON(env,provider,'/oauth/userinfo',{headers:{Authorization:'Bearer '+tokens.access_token}});
    if(info.sub!==claims.sub)throw Error('Mismatched subject');
    stage='session';
    const userId=await accountUserId(env,provider,claims.sub),displayName=String(info.name||'Mi cuenta').slice(0,80),token=random();
    // Short-lived local session, no token/refresh token stored; log in again after expiry.
    const ttl=Math.min(3600,Math.floor(Number(tokens.expires_in)));
    if(!Number.isFinite(ttl)||ttl<1)throw Error('Invalid expiry');
    const old=cookie(req,'home_session');
    const statements=[query(env,'INSERT INTO users VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name',userId,displayName,now()),query(env,'INSERT INTO sessions VALUES(?,?,?)',await hash(token),userId,now()+ttl)];
    if(old)statements.push(query(env,'DELETE FROM sessions WHERE token_hash=?',await hash(old)));
    await env.DB.batch(statements);
    return redirect('/#'+next,[...clear,setCookie(req,'home_session',token,ttl)]);
  }catch(error){
    const providerError=error instanceof OAuthProviderError?error:null;
    // Log stable diagnostic labels only; never log codes, state, tokens, cookies,
    // personal data, URLs or exception messages.
    const diagnostic=stage==='token'&&providerError?.code==='invalid_grant'?'token_invalid_grant':stage;
    console.error(JSON.stringify({event:'home_oauth_failed',stage:diagnostic,status:providerError?.status||0,code:providerError?.code||'local'}));
    return redirect('/?auth_error='+diagnostic+'#'+(next==='assistant'?next:'inicio'),clear);
  }
}
async function homes(env,user){
  return all(env,'SELECT h.id,h.name,m.role FROM homes h JOIN memberships m ON h.id=m.home_id WHERE m.user_id=? ORDER BY h.created_at',user.id);
}
const aiEnabled=env=>env.AI_ENABLED==='true'&&!!env.AI&&!!env.DB;
const guestEnabled=(req,env)=>aiEnabled(env)&&env.AI_GUEST_ENABLED==='true'&&configured(req,env)&&typeof env.HOME_PRIVATE_KEY==='string'&&env.HOME_PRIVATE_KEY.length===43;
async function guestFingerprint(req,env,day){
  // Domain-separated daily pseudonym. Never store an IP or forward it to the model.
  let key;try{
    const raw=from64(env.HOME_PRIVATE_KEY||'');if(raw.length!==32)throw Error('bad key');
    const root=await crypto.subtle.importKey('raw',raw,'HKDF',false,['deriveKey']);
    key=await crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:encoder.encode('AtDev Home guest AI counter v1'),info:encoder.encode(day)},root,{name:'HMAC',hash:'SHA-256',length:256},false,['sign']);
  }catch{fail(503,'El acceso de invitado no está disponible.');}
  const candidate=req.headers.get('CF-Connecting-IP')||'';
  const ip=/^[0-9a-fA-F:.]{1,45}$/.test(candidate)?candidate:'unknown';
  return b64(await crypto.subtle.sign('HMAC',key,encoder.encode(ip)));
}
// Workers AI may return the classic response field, OpenAI-compatible
// choices, or an HTTP JSON envelope. Never stringify a provider error as chat.
async function answerText(value){
  if(value instanceof Response){
    if(!value.ok)throw new Error('ai_http_'+value.status);
    value=await value.json();
  }
  const extract=v=>{
    if(typeof v==='string')return v.trim();
    if(!v||typeof v!=='object'||v.success===false||v.error)return '';
    const candidates=[v.response,v.output_text,v.generated_text,v.choices?.[0]?.message?.content,v.choices?.[0]?.text];
    for(const candidate of candidates){
      if(typeof candidate==='string'&&candidate.trim())return candidate.trim();
      if(Array.isArray(candidate)){
        const text=candidate.filter(x=>x?.type==='text'&&typeof x.text==='string').map(x=>x.text).join(' ').trim();
        if(text)return text;
      }
    }
    return '';
  };
  const answer=extract(value)||extract(value?.result);
  if(answer)return answer;
  // Record only format signals, never the provider payload or family query.
  const shape=['response','result','choices','output_text','generated_text','error','success'].filter(k=>value&&typeof value==='object'&&Object.hasOwn(value,k)).join('-');
  throw new Error('ai_empty_'+(shape||typeof value));
}
function aiFailureCode(error,env){
  if(typeof env.AI?.run!=='function')return 'binding';
  const message=String(error?.message||'');
  if(/^ai_(empty|http)_[a-zA-Z0-9_-]{1,100}$/.test(message))return message;
  const code=String(error?.code||message.match(/\b(?:error|code)[: =]+(\d{3,5})\b/i)?.[1]||'');
  if(/^\d{3,5}$/.test(code))return 'provider-'+code;
  if(/deprecated|model not found|unsupported model/i.test(message))return 'model';
  if(/quota|limit|capacity|429/i.test(message))return 'quota';
  if(/unauthori[sz]ed|forbidden|permission|401|403/i.test(message))return 'permission';
  return ['TypeError','AbortError','AiError','InferenceUpstreamError','Error'].includes(error?.name)?error.name:'provider';
}
async function ai(req,env,user){
  if(!aiEnabled(env))fail(503,'El asistente de IA aún no está habilitado.');
  if(!user&&!guestEnabled(req,env))fail(401,'Inicia sesión con AtDev Accounts.');
  const {prompt,consent}=await body(req),max=user?2000:1500;
  if(consent!==true||typeof prompt!=='string'||!prompt.trim()||prompt.length>max)fail(400,'Escribe una pregunta de hasta '+max+' caracteres y acepta enviarla al servicio de IA.');
  const day=new Date().toISOString().slice(0,10);
  // Check the shared ceiling first; atomic reservation below protects concurrent requests.
  const total=await one(env,'SELECT count FROM ai_global WHERE day=?',day);
  if(total?.count>=30)fail(429,'El asistente alcanzó su límite diario. Intenta mañana.');
  if(user){
    const personal=await one(env,'INSERT INTO ai_usage VALUES(?,?,1) ON CONFLICT(user_id,day) DO UPDATE SET count=count+1 WHERE count<10 RETURNING count',user.id,day);
    if(!personal)fail(429,'Alcanzaste el límite diario de preguntas de tu cuenta.');
  }else{
    const guests=await one(env,"SELECT count FROM ai_guest_usage WHERE day=? AND visitor='global'",day);
    if(guests?.count>=6)fail(429,'El cupo de invitados de hoy se agotó. Entra con AtDev Accounts.');
    const visitor=await guestFingerprint(req,env,day);
    await run(env,'DELETE FROM ai_guest_usage WHERE day<?',day);
    const personal=await one(env,'INSERT INTO ai_guest_usage VALUES(?,?,1) ON CONFLICT(day,visitor) DO UPDATE SET count=count+1 WHERE count<2 RETURNING count',day,visitor);
    if(!personal)fail(429,'Alcanzaste las 2 preguntas de invitado de hoy para tu conexión. Entra con AtDev Accounts.');
    const guestsReserved=await one(env,"INSERT INTO ai_guest_usage VALUES(?,'global',1) ON CONFLICT(day,visitor) DO UPDATE SET count=count+1 WHERE count<6 RETURNING count",day);
    if(!guestsReserved)fail(429,'El cupo de invitados de hoy se agotó. Entra con AtDev Accounts.');
  }
  // Atomic shared counter; denied or failed attempts may consume a slot, but never extra inference.
  const global=await one(env,'INSERT INTO ai_global VALUES(?,1) ON CONFLICT(day) DO UPDATE SET count=count+1 WHERE count<30 RETURNING count',day);
  if(!global)fail(429,'El asistente alcanzó su límite diario. Intenta mañana.');
  const primary=env.AI_MODEL||'@cf/meta/llama-4-scout-17b-16e-instruct';
  const models=[...new Set([primary,'@cf/ibm-granite/granite-4.0-h-micro'])];
  const input={messages:[{role:'system',content:'Eres el asistente de AtDev Home. Responde en español claro y apropiado para familias y menores. Ayuda con organización, cocina segura, tareas y explicaciones educativas. No pidas dirección, identidad, contraseñas ni datos privados. No afirmes controlar dispositivos ni realizar cambios. No des contenido sexual explícito, instrucciones peligrosas ni consejos médicos, legales o financieros personalizados. Ante urgencias recomienda ayuda de un adulto de confianza o profesional. Sé breve y honesto.'},{role:'user',content:prompt.trim()}],max_tokens:user?512:384,stream:false};
  let code='provider';
  for(let i=0;i<models.length;i++){
    if(i>0){
      const retry=await one(env,'INSERT INTO ai_global VALUES(?,1) ON CONFLICT(day) DO UPDATE SET count=count+1 WHERE count<30 RETURNING count',day);
      if(!retry)break;
    }
    try{
      const answer=await answerText(await env.AI.run(models[i],input));
      return json({answer,mode:user?'account':'guest'});
    }catch(error){
      code=aiFailureCode(error,env);
      console.error(JSON.stringify({event:'home_ai_provider_failed',code}));
      if(code!=='model'&&code!=='provider-5028'&&!code.startsWith('ai_empty_'))break;
    }
  }
  fail(503,'El proveedor de IA no pudo responder ahora ('+code+'). Inténtalo más tarde.');
}
async function privateKey(env){
  try{
    const bytes=from64(env.HOME_PRIVATE_KEY||'');
    if(bytes.length!==32)throw Error('bad key');
    return await crypto.subtle.importKey('raw',bytes,{name:'AES-GCM'},false,['encrypt','decrypt']);
  }catch{fail(503,'El almacenamiento privado aún no está configurado.');}
}
async function privateProfile(req,env,user,home,scan=false){
  const table=scan?'home_scan':'home_private', validate=scan?validateScan:validatePrivate;
  await membership(env,user,home,true);
  const method=req.method;
  if(method==='DELETE'){
    await run(env,`DELETE FROM ${table} WHERE home_id=? AND EXISTS(SELECT 1 FROM memberships WHERE home_id=? AND user_id=? AND role='owner')`,home,home,user.id);await membership(env,user,home,true);return json({ok:true});
  }
  const key=await privateKey(env),aad=encoder.encode((scan?'atdev-home-scan-v1:':'atdev-home-private-v1:')+home);
  const row=await one(env,`SELECT ciphertext,updated_at FROM ${table} WHERE home_id=?`,home);
  if(method==='GET'){
    if(!row)return json({profile:null,version:null});
    try{
      const [nonce,cipher,extra]=row.ciphertext.split('.');
      if(extra!==undefined)throw Error('bad record');
      const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:from64(nonce),additionalData:aad},key,from64(cipher));
      return json({profile:validate(JSON.parse(decoder.decode(plain))),version:row.updated_at});
    }catch{fail(503,'No se pudo descifrar la ficha privada.');}
  }
  if(method==='PATCH'){
    const {profile,version}=await body(req);
    let valid;try{valid=validate(profile);}catch(e){fail(400,e.message);}
    if(version!==(row?.updated_at??null))fail(409,'La ficha cambió. Vuelve a cargar los datos.');
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad},key,encoder.encode(JSON.stringify(valid)));
    const sealed=b64(iv)+'.'+b64(cipher),stamp=Math.max(now(),(row?.updated_at??0)+1);
    let result;
    if(row)result=await run(env,`UPDATE ${table} SET ciphertext=?,updated_at=? WHERE home_id=? AND updated_at=? AND EXISTS(SELECT 1 FROM memberships WHERE home_id=? AND user_id=? AND role='owner')`,sealed,stamp,home,version,home,user.id);
    else result=await run(env,`INSERT OR IGNORE INTO ${table} SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM memberships WHERE home_id=? AND user_id=? AND role='owner')`,home,sealed,stamp,home,user.id);
    if(!result.meta.changes){await membership(env,user,home,true);fail(409,'La ficha cambió. Vuelve a cargar los datos.');}
    return json({ok:true,version:stamp});
  }
  fail(405,'Método no permitido.');
}
const FAMILY_SESSION_TTL=7*86400;
const FAMILY_INVITE_TTL=86400;
const FAMILY_ATTEMPTS=5;
const FAMILY_WINDOW=900;
function familyCode(value){
  if(typeof value!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(value))fail(400,'Enlace familiar no válido.');
  return value;
}
function validPin(pin,creating=false){
  if(typeof pin!=='string'||!/^\d{6,8}$/.test(pin))fail(400,'El PIN debe tener entre 6 y 8 números.');
  if(creating&&(/^([0-9])\1+$/.test(pin)||['123456','654321','1234567','7654321','12345678','87654321','012345','123123','121212'].includes(pin)))fail(400,'Elige un PIN menos fácil de adivinar.');
  return pin;
}
async function familyPinHash(env,id,pin,salt){
  // Derive an independent secret from the existing server key, never expose
  // the actual PIN or store a fast, unkeyed PIN hash.
  let root;
  try{const bytes=from64(env.HOME_PRIVATE_KEY||'');if(bytes.length!==32)throw Error('bad key');root=await crypto.subtle.importKey('raw',bytes,'HKDF',false,['deriveKey']);}
  catch{fail(503,'El acceso familiar todavía no está configurado.');}
  const key=await crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:encoder.encode('AtDev Home PIN v1'),info:encoder.encode(id)},root,{name:'HMAC',hash:'SHA-256',length:256},false,['sign']);
  const peppered=await crypto.subtle.sign('HMAC',key,encoder.encode(pin));
  const material=await crypto.subtle.importKey('raw',peppered,'PBKDF2',false,['deriveBits']);
  return b64(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:from64(salt),iterations:100000},material,256));
}
function safeEqual(a,b){
  if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;
  let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0;
}
function familyCookie(req,token){return { ...headers, 'Content-Type':'application/json','Set-Cookie':setCookie(req,'home_session',token,FAMILY_SESSION_TTL)};}
async function familyEntry(req,env,path,user){
  if(user)fail(409,'Cierra tu sesión actual antes de entrar con otro perfil.');
  if(!env.DB||!configured(req,env))fail(503,'El acceso familiar no está disponible.');
  const {code,pin,name}=await body(req),digest=await hash(familyCode(code)),stamp=now();
  const access=await one(env,'SELECT id,home_id,pin_hash,salt,expires_at,revoked_at FROM family_access WHERE token_hash=?',digest);
  if(!access||access.revoked_at!==null||(!access.pin_hash&&access.expires_at<=stamp))fail(404,'Este enlace familiar no es válido o caducó. Pide uno nuevo a quien administra tu hogar.');
  if(path==='/api/family/status')return json({state:access.pin_hash?'active':'pending'});
  const userId='family:'+access.id;
  if(path==='/api/family/activate'){
    if(access.pin_hash)fail(409,'Este perfil ya está activado. Entra con tu PIN.');
    const display=homeName(name),chosen=validPin(pin,true),salt=b64(crypto.getRandomValues(new Uint8Array(16)));
    const verifier=await familyPinHash(env,access.id,chosen,salt),token=random(),tokenHash=await hash(token);
    // Every statement is conditional on the winning random salt. D1 batch is
    // atomic: only one activation can create the member/session, including resets.
    const result=await env.DB.batch([
      query(env,`UPDATE family_access SET pin_hash=?,salt=?,attempts=0,window_until=0
        WHERE id=? AND token_hash=? AND pin_hash IS NULL AND revoked_at IS NULL AND expires_at>?
        AND ((SELECT COUNT(*) FROM memberships WHERE home_id=family_access.home_id)<30 OR
        EXISTS(SELECT 1 FROM memberships WHERE user_id=? AND home_id=family_access.home_id AND role='member'))`,verifier,salt,access.id,digest,stamp,userId),
      query(env,`INSERT INTO users SELECT ?,?,? FROM family_access WHERE id=? AND token_hash=? AND salt=?
        ON CONFLICT(id) DO UPDATE SET name=excluded.name`,userId,display,stamp,access.id,digest,salt),
      query(env,`INSERT OR IGNORE INTO memberships SELECT home_id,?,'member',? FROM family_access WHERE id=? AND token_hash=? AND salt=?`,userId,stamp,access.id,digest,salt),
      query(env,`INSERT INTO sessions SELECT ?,?,? FROM family_access WHERE id=? AND token_hash=? AND salt=?`,tokenHash,userId,stamp+FAMILY_SESSION_TTL,access.id,digest,salt)
    ]);
    if(!result[0].meta.changes||!result[3].meta.changes)fail(409,'No se pudo activar el enlace. Puede haber sido utilizado o el hogar está lleno.');
    return new Response(JSON.stringify({ok:true}),{status:201,headers:familyCookie(req,token)});
  }
  if(path==='/api/family/login'){
    if(!access.pin_hash)fail(409,'Primero activa tu perfil familiar.');
    const chosen=validPin(pin);
    // An atomic counter per random access link prevents concurrent brute force.
    const reserved=await one(env,`UPDATE family_access SET attempts=CASE WHEN window_until<=? THEN 1 ELSE attempts+1 END,
      window_until=CASE WHEN window_until<=? THEN ? ELSE window_until END
      WHERE id=? AND token_hash=? AND pin_hash=? AND revoked_at IS NULL AND (window_until<=? OR attempts<?)
      RETURNING id`,stamp,stamp,stamp+FAMILY_WINDOW,access.id,digest,access.pin_hash,stamp,FAMILY_ATTEMPTS);
    if(!reserved)fail(429,'Demasiados intentos. Espera 15 minutos o pide que restablezcan tu acceso.');
    const correct=await familyPinHash(env,access.id,chosen,access.salt);
    if(!safeEqual(correct,access.pin_hash))fail(401,'PIN incorrecto.');
    const token=random(),tokenHash=await hash(token);
    const result=await env.DB.batch([
      query(env,`INSERT INTO sessions SELECT ?,?,? FROM family_access f WHERE f.id=? AND f.token_hash=? AND f.pin_hash=? AND f.revoked_at IS NULL
        AND EXISTS(SELECT 1 FROM memberships m WHERE m.home_id=f.home_id AND m.user_id=? AND m.role='member')`,tokenHash,userId,stamp+FAMILY_SESSION_TTL,access.id,digest,access.pin_hash,userId),
      query(env,'UPDATE family_access SET attempts=0,window_until=0 WHERE id=? AND token_hash=? AND pin_hash=? AND revoked_at IS NULL',access.id,digest,access.pin_hash)
    ]);
    if(!result[0].meta.changes)fail(403,'Tu acceso familiar ya no está disponible.');
    return new Response(JSON.stringify({ok:true}),{headers:familyCookie(req,token)});
  }
  fail(404,'No encontrado.');
}
async function revokeFamily(env,home,id,owner){
  const stamp=now(),userId='family:'+id;
  const result=await env.DB.batch([
    query(env,'UPDATE family_access SET revoked_at=? WHERE id=? AND home_id=? AND revoked_at IS NULL AND EXISTS(SELECT 1 FROM memberships WHERE home_id=? AND user_id=? AND role=\'owner\')',stamp,id,home,home,owner),
    query(env,`DELETE FROM sessions WHERE user_id=? AND EXISTS(SELECT 1 FROM family_access WHERE id=? AND home_id=? AND revoked_at IS NOT NULL) AND EXISTS(SELECT 1 FROM memberships WHERE home_id=? AND user_id=? AND role='owner')`,userId,id,home,home,owner),
    query(env,`DELETE FROM memberships WHERE user_id=? AND home_id=? AND role='member' AND EXISTS(SELECT 1 FROM family_access WHERE id=? AND home_id=? AND revoked_at IS NOT NULL) AND EXISTS(SELECT 1 FROM memberships WHERE home_id=? AND user_id=? AND role='owner')`,userId,home,id,home,home,owner)
  ]);
  return result[0].meta.changes;
}
async function familyAdmin(req,env,user,home,item){
  await membership(env,user,home,true);
  if(user.kind==='family')fail(403,'Solo una cuenta administradora puede gestionar invitaciones.');
  const method=req.method,stamp=now();
  if(!item&&method==='GET'){
    const rows=await all(env,`SELECT f.id,u.name,CASE WHEN f.pin_hash IS NOT NULL THEN 'active' WHEN f.expires_at>? THEN 'pending' ELSE 'expired' END AS state,
      f.expires_at FROM family_access f LEFT JOIN users u ON u.id='family:'||f.id WHERE f.home_id=? AND f.revoked_at IS NULL
      ORDER BY f.created_at DESC LIMIT 60`,stamp,home);
    return json(rows);
  }
  if(!item&&method==='POST'){
    const id=crypto.randomUUID(),code=random(),digest=await hash(code);
    const result=await run(env,`INSERT INTO family_access(id,home_id,token_hash,expires_at,created_at)
      SELECT ?,?,?,?,? WHERE (SELECT COUNT(*) FROM family_access WHERE home_id=? AND revoked_at IS NULL AND pin_hash IS NULL AND expires_at>?)<10
      AND (SELECT COUNT(*) FROM memberships WHERE home_id=?)<30 AND EXISTS(SELECT 1 FROM memberships WHERE home_id=? AND user_id=? AND role='owner')`,id,home,digest,stamp+FAMILY_INVITE_TTL,stamp,home,stamp,home,home,user.id);
    if(!result.meta.changes)fail(429,'Hay demasiadas invitaciones pendientes o el hogar está lleno.');
    return json({id,code,expiresIn:FAMILY_INVITE_TTL},201);
  }
  if(item&&/^[a-f0-9-]{36}$/.test(item)&&method==='DELETE'){
    if(!await revokeFamily(env,home,item,user.id))fail(404,'Acceso no encontrado.');
    return json({ok:true});
  }
  if(item&&/^[a-f0-9-]{36}$/.test(item)&&method==='PATCH'){
    const {action}=await body(req);if(action!=='reset')fail(400,'Acción no válida.');
    const code=random(),digest=await hash(code),userId='family:'+item;
    // Reset only an existing member, preserving their id, authorship and family records.
    const result=await env.DB.batch([
      query(env,`UPDATE family_access SET token_hash=?,expires_at=?,pin_hash=NULL,salt=NULL,attempts=0,window_until=0
        WHERE id=? AND home_id=? AND revoked_at IS NULL AND EXISTS(SELECT 1 FROM memberships WHERE user_id=? AND home_id=? AND role='member') AND EXISTS(SELECT 1 FROM memberships WHERE home_id=? AND user_id=? AND role='owner')`,digest,stamp+FAMILY_INVITE_TTL,item,home,userId,home,home,user.id),
      query(env,`DELETE FROM sessions WHERE user_id=? AND EXISTS(SELECT 1 FROM family_access WHERE id=? AND home_id=? AND token_hash=?)`,userId,item,home,digest)
    ]);
    if(!result[0].meta.changes)fail(404,'Perfil familiar no encontrado.');
    return json({id:item,code,expiresIn:FAMILY_INVITE_TTL});
  }
  fail(405,'Método no permitido.');
}
async function api(req,env,path){
  const method=req.method;
  if(path==='/api/health'&&method==='GET')return json({ok:true,version:VERSION,accountsConfigured:configured(req,env),databaseBound:!!env.DB,aiEnabled:aiEnabled(env),aiGuestEnabled:guestEnabled(req,env),privateProfileConfigured:typeof env.HOME_PRIVATE_KEY==='string'&&env.HOME_PRIVATE_KEY.length===43});
  if(!['GET','POST','PATCH','DELETE'].includes(method))fail(405,'Método no permitido.');
  if(method!=='GET')requireSameOrigin(req);
  if(path==='/api/session'&&method==='GET'){
    const user=await session(req,env);
    return json({user,accountsConfigured:configured(req,env)&&!!env.DB,aiEnabled:aiEnabled(env),aiGuestEnabled:guestEnabled(req,env),homes:user?await homes(env,user):[]});
  }
  if(path==='/api/logout'&&method==='POST'){
    const token=cookie(req,'home_session');if(token&&env.DB)await run(env,'DELETE FROM sessions WHERE token_hash=?',await hash(token));
    return new Response(JSON.stringify({ok:true}),{headers:{...headers,'Content-Type':'application/json','Set-Cookie':setCookie(req,'home_session','',0)}});
  }
  const user=await session(req,env);
  if(['/api/family/status','/api/family/activate','/api/family/login'].includes(path)&&method==='POST')return familyEntry(req,env,path,user);
  if(path==='/api/assistant'&&method==='POST')return ai(req,env,user);
  if(!user)fail(401,'Inicia sesión con AtDev Accounts o con tu perfil familiar.');
  if(path==='/api/homes'&&method==='GET')return json(await homes(env,user));
  if(path==='/api/homes'&&method==='POST'){
    if(user.kind==='family')fail(403,'Los perfiles familiares no pueden crear hogares.');
    const {name}=await body(req),id=crypto.randomUUID();
    if((await homes(env,user)).length>=10)fail(409,'Límite de hogares alcanzado.');
    await env.DB.batch([query(env,'INSERT INTO homes VALUES(?,?,?)',id,homeName(name),now()),query(env,'INSERT INTO memberships VALUES(?,?,?,?)',id,user.id,'owner',now())]);return json({id},201);
  }
  if(path==='/api/join'&&method==='POST'){
    if(user.kind==='family')fail(403,'Los perfiles familiares solo pertenecen a su hogar invitado.');
    const {code}=await body(req);
    if(typeof code!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(code.trim()))fail(400,'Código de invitación no válido.');
    if((await homes(env,user)).length>=10)fail(409,'Límite de hogares alcanzado.');
    const digest=await hash(code.trim());
    const result=await env.DB.batch([
      query(env,'INSERT OR IGNORE INTO memberships SELECT home_id,?,?,? FROM invites WHERE hash=? AND used_at IS NULL AND expires_at>? AND (SELECT COUNT(*) FROM memberships WHERE home_id=invites.home_id)<30',user.id,'member',now(),digest,now()),
      query(env,'UPDATE invites SET used_at=? WHERE hash=? AND used_at IS NULL AND expires_at>? AND EXISTS(SELECT 1 FROM memberships WHERE home_id=invites.home_id AND user_id=?)',now(),digest,now(),user.id)
    ]);
    if(!result[1].meta.changes)fail(404,'Invitación no válida, vencida o sin cupo.');
    return json({ok:true});
  }
  const match=path.match(/^\/api\/homes\/([a-f0-9-]{36})(?:\/(items|members|invites|private|scan|family-access)(?:\/([^/]+))?)?$/);
  if(!match)fail(404,'No encontrado.');
  const [,home,resource,item]=match;
  await membership(env,user,home);
  if(resource==='family-access')return familyAdmin(req,env,user,home,item);
  if((resource==='private'||resource==='scan')&&!item)return privateProfile(req,env,user,home,resource==='scan');
  if(!resource&&method==='PATCH'){
    await membership(env,user,home,true);const {name}=await body(req);
    const changed=await run(env,`UPDATE homes SET name=? WHERE id=? AND EXISTS(SELECT 1 FROM memberships WHERE home_id=? AND user_id=? AND role='owner')`,homeName(name),home,home,user.id);if(!changed.meta.changes)await membership(env,user,home,true);return json({ok:true});
  }
  if(resource==='members'&&!item&&method==='GET'){
    return json(await all(env,'SELECT u.id,u.name,m.role FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.home_id=? ORDER BY m.joined_at',home));
  }
  if(resource==='members'&&item&&method==='PATCH'){
    await membership(env,user,home,true);
    if(user.kind!=='account')fail(403,'Se necesita una cuenta de AtDev Accounts para transferir la administración.');
    const target=decodeURIComponent(item),{action,confirm}=await body(req);
    if(action!=='transfer-admin'||confirm!==true)fail(400,'Confirma el cambio de administrador.');
    if(!target||target.length>500||target===user.id||target.startsWith('family:'))fail(400,'Elige otro miembro que use AtDev Accounts.');
    // One atomic statement with a materialized snapshot. Both memberships must
    // still match; simultaneous requests cannot leave a home without an owner
    // or give it two owners. A PIN profile can never become administrator.
    const result=await run(env,`WITH eligible AS MATERIALIZED (
      SELECT 1 WHERE
        EXISTS(SELECT 1 FROM memberships WHERE home_id=? AND user_id=? AND role='owner')
        AND EXISTS(SELECT 1 FROM memberships WHERE home_id=? AND user_id=? AND role='member')
        AND (SELECT COUNT(*) FROM memberships WHERE home_id=? AND role='owner')=1
    )
    UPDATE memberships SET role=CASE WHEN user_id=? THEN 'owner' ELSE 'member' END
    WHERE home_id=? AND user_id IN (?,?) AND EXISTS(SELECT 1 FROM eligible)`,
      home,user.id,home,target,home,target,home,user.id,target);
    if(result.meta.changes!==2)fail(409,'El miembro o la administración cambiaron. Actualiza la página e inténtalo de nuevo.');
    return json({ok:true,administrator:target});
  }
  if(resource==='members'&&item&&method==='DELETE'){
    await membership(env,user,home,true);
    const id=decodeURIComponent(item);
    if(id.startsWith('family:')){if(!await revokeFamily(env,home,id.slice(7),user.id))fail(404,'Acceso no encontrado.');return json({ok:true});}
    await run(env,`DELETE FROM memberships WHERE home_id=? AND user_id=? AND role='member' AND EXISTS(SELECT 1 FROM memberships WHERE home_id=? AND user_id=? AND role='owner')`,home,id,home,user.id);await membership(env,user,home,true);return json({ok:true});
  }
  if(resource==='invites'&&!item&&method==='POST'){
    await membership(env,user,home,true);
    const active=await one(env,'SELECT COUNT(*) AS n FROM invites WHERE home_id=? AND used_at IS NULL AND expires_at>?',home,now());
    if(active.n>=10)fail(429,'Hay demasiadas invitaciones activas. Espera a que se usen o venzan.');
    const code=random();const result=await run(env,`INSERT INTO invites(hash,home_id,expires_at) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM memberships WHERE home_id=? AND user_id=? AND role='owner')`,await hash(code),home,now()+86400,home,user.id);if(!result.meta.changes)fail(403,'Ya no administras este hogar.');return json({code,expiresIn:86400},201);
  }
  if(resource==='items'&&!item&&method==='GET'){
    const items=await all(env,'SELECT id,kind,data,created_at,updated_at FROM items WHERE home_id=? ORDER BY updated_at DESC LIMIT 2000',home);
    return json(items.map(i=>({...i,data:JSON.parse(i.data)})));
  }
  if(resource==='items'&&!item&&method==='POST'){
    const {kind,data}=await body(req);
    let valid;try{valid=validateItem(kind,data);}catch(e){fail(400,e.message);}
    const id=crypto.randomUUID();
    const cap=await one(env,'SELECT COUNT(*) AS n FROM items WHERE home_id=?',home);if(cap.n>=2000)fail(409,'Límite de 2.000 registros del hogar alcanzado.');
    await run(env,'INSERT INTO items VALUES(?,?,?,?,?,?,?)',id,home,kind,JSON.stringify(valid),now(),now(),user.id);return json({id},201);
  }
  if(resource==='items'&&item==='bulk'&&method==='POST'){
    const {entries}=await body(req);
    if(!Array.isArray(entries)||entries.length<1||entries.length>40)fail(400,'Envía entre 1 y 40 registros.');
    let valid;
    try{valid=entries.map(i=>({id:crypto.randomUUID(),kind:i?.kind,data:validateItem(i?.kind,i?.data)}));}catch(e){fail(400,e.message);}
    const stamp=now();
    // Single bounded insert: no partially imported batch, even when the household is near its cap.
    const result=await run(env,`INSERT INTO items
      SELECT json_extract(value,'$.id'),?,json_extract(value,'$.kind'),json_extract(value,'$.data'),?,?,?
      FROM json_each(?) WHERE (SELECT COUNT(*) FROM items WHERE home_id=?)+?<=2000`,
      home,stamp,stamp,user.id,JSON.stringify(valid),home,valid.length);
    if(result.meta.changes!==valid.length)fail(409,'No hay espacio para todos los registros del lote (límite de 2.000).');
    return json({count:valid.length},201);
  }
  if(resource==='items'&&item&&method==='PATCH'){
    const row=await one(env,'SELECT kind,updated_at FROM items WHERE id=? AND home_id=?',item,home);if(!row)fail(404,'Registro no encontrado.');
    const {data,version}=await body(req);let valid;
    try{valid=validateItem(row.kind,data);}catch(e){fail(400,e.message);}
    if(version!==row.updated_at)fail(409,'Otra persona modificó este registro. Actualiza e intenta nuevamente.');
    const result=await run(env,'UPDATE items SET data=?,updated_at=? WHERE id=? AND home_id=? AND updated_at=?',JSON.stringify(valid),Math.max(now(),row.updated_at+1),item,home,version);
    if(!result.meta.changes)fail(409,'El registro cambió. Actualiza e intenta nuevamente.');return json({ok:true});
  }
  if(resource==='items'&&item&&method==='DELETE'){
    const r=await run(env,'DELETE FROM items WHERE id=? AND home_id=?',item,home);if(!r.meta.changes)fail(404,'Registro no encontrado.');return json({ok:true});
  }
  fail(404,'No encontrado.');
}
export default {async fetch(req,env){
  const path=new URL(req.url).pathname;
  try{
    if(path==='/auth/login'&&req.method==='GET')return await login(req,env);
    if(path==='/auth/callback'&&req.method==='GET')return await callback(req,env);
    if(path.startsWith('/api/'))return await api(req,env,path);
    if(path.startsWith('/auth/'))return json({error:'No encontrado.'},404);
    return env.ASSETS.fetch(req);
  }catch(e){
    if(e instanceof HTTPError)return json({error:e.message},e.status);
    console.error(JSON.stringify({event:'home_request_failed',name:e?.name||'Error'}));
    return json({error:'El servicio no está disponible en este momento.'},503);
  }
}};
