import {test} from 'node:test';
import assert from 'node:assert/strict';

// A tiny DOM fixture executes the real browser module without a real login.
class FakeNode {
  constructor(tag='',text=''){this.tagName=tag.toUpperCase();this.text=text;this.children=[];this.attrs={};this.events={};this.value='';this.classList={toggle(){}};}
  append(...nodes){this.children.push(...nodes);}
  replaceChildren(...nodes){this.children=nodes;}
  setAttribute(k,v){this.attrs[k]=v;}
  getAttribute(k){return this.attrs[k]??null;}
  removeAttribute(k){delete this.attrs[k];}
  addEventListener(k,v){this.events[k]=v;}
  get textContent(){return this.text+this.children.map(n=>n.textContent??String(n)).join('');}
  all(test){return [...(test(this)?[this]:[]),...this.children.flatMap(c=>c instanceof FakeNode?c.all(test):[])];}
  get elements(){return {namedItem:n=>this.all(x=>x.attrs.name===n)[0]};}
}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(predicate,description){for(let i=0;i<100;i++){const v=predicate();if(v)return v;await sleep(5);}assert.fail('Not rendered: '+description);}
test('authenticated family forms create, rename and join households; AI form renders required fields',async()=>{
  const nodes=Object.fromEntries(['#view','#notices','#account','#tools'].map(id=>[id,new FakeNode('div')]));
  const events={};
  const original={document:globalThis.document,Node:globalThis.Node,window:globalThis.window,location:globalThis.location,fetch:globalThis.fetch};
  let homes=[],requests=[];
  const owner={id:'test-user',name:'Usuario de prueba'};
  const home={id:'home-1',name:'Casa de prueba',role:'owner'};
  globalThis.Node=FakeNode;
  globalThis.document={querySelector:s=>nodes[s],querySelectorAll:()=>[],createElement:t=>new FakeNode(t),createTextNode:t=>new FakeNode('',t)};
  globalThis.window={addEventListener:(k,v)=>{events[k]=v;}};
  globalThis.location={hash:'#family',search:'',pathname:'/',origin:'https://home.example.test'};
  globalThis.fetch=async(path,opt={})=>{
    const method=opt.method||'GET';
    const data=opt.body?JSON.parse(opt.body):null;
    requests.push({path,method,data});
    if(path==='/api/session')return Response.json({user:owner,accountsConfigured:true,aiEnabled:true,homes});
    if(path==='/api/homes'&&method==='GET')return Response.json(homes);
    if(path==='/api/homes'&&method==='POST'){homes=[{...home,name:data.name}];return Response.json({id:home.id},{status:201});}
    if(path==='/api/homes/home-1/members')return Response.json([{id:owner.id,name:owner.name,role:'owner'}]);
    if(path==='/api/homes/home-1/family-access'&&method==='GET')return Response.json([]);
    if(path==='/api/homes/home-1/family-access'&&method==='POST')return Response.json({id:'invite-test',code:'A'.repeat(43)});
    if(path==='/api/homes/home-1/private')return Response.json({profile:null,version:null});
    if(path==='/api/homes/home-1/scan')return Response.json({profile:{schema:1,mode:'passive',network:'192.168.1.0/24',gateway:'192.168.1.1',local:'192.168.1.20',observedAt:Math.floor(Date.now()/1000),devices:[{ip:'192.168.1.20',state:'LOCAL'}]},version:1});
    if(path==='/api/homes/home-1/items')return Response.json([]);
    if(path==='/api/homes/home-1/items/bulk'&&method==='POST')return Response.json({count:data.entries.length},{status:201});
    if(path==='/api/homes/home-1'&&method==='PATCH'){homes=[{...homes[0],name:data.name}];return Response.json({ok:true});}
    if(path==='/api/join'&&method==='POST')return Response.json({ok:true});
    if(path==='/api/assistant'&&method==='POST')return Response.json({answer:'Respuesta de prueba'});
    throw Error('Unexpected request '+method+' '+path);
  };
  const view=nodes['#view'];
  const findForm=label=>view.all(n=>n.tagName==='FORM'&&n.textContent.includes(label))[0];
  const submit=(form,value)=>{form.elements.namedItem('value').value=value;form.events.submit({preventDefault(){},currentTarget:form});};
  try{
    await import('../public/app.js?frontend-regression');
    const create=await until(()=>findForm('Crear hogar'),'create household');
    assert.equal(create.elements.namedItem('value').attrs.required,'');
    submit(create,'Casa de prueba');
    const rename=await until(()=>findForm('Renombrar'),'rename household');
    assert.ok(view.textContent.includes('Miembros de Casa de prueba'));
    assert.equal(rename.elements.namedItem('value').attrs.required,'');
    const generate=await until(()=>view.all(n=>n.tagName==='BUTTON'&&n.textContent==='Generar enlace familiar')[0],'family invite');
    await generate.events.click();
    const share=await until(()=>view.all(n=>n.attrs.id==='family-share-link')[0],'family link');
    assert.equal(share.value,'https://home.example.test/#family-access/'+'A'.repeat(43));
    await until(()=>nodes['#notices'].textContent.includes('Invitación familiar creada.'),'invite created');

    submit(rename,'Casa renombrada');
    await until(()=>view.textContent.includes('Miembros de Casa renombrada'),'renamed household');
    const join=findForm('Unirme');
    assert.equal(join.elements.namedItem('value').attrs.required,'');
    submit(join,'codigo-de-prueba');
    await until(()=>requests.some(r=>r.path==='/api/join'&&r.data.code==='codigo-de-prueba'),'join request');
    await until(()=>nodes['#notices'].textContent.includes('Cambios guardados.'),'join completed');
    globalThis.location.hash='#assistant';events.hashchange();
    const ask=await until(()=>view.all(n=>n.tagName==='FORM'&&n.textContent.includes('Enviar pregunta'))[0],'assistant form');
    assert.equal(ask.elements.namedItem('prompt').attrs.required,'');
    assert.equal(ask.elements.namedItem('consent').attrs.required,'');
    assert.ok(!view.textContent.includes('required is not defined'));
    ask.elements.namedItem('prompt').value='Hola';ask.elements.namedItem('consent').checked=true;
    await ask.events.submit({preventDefault(){},currentTarget:ask});
    await until(()=>view.textContent.includes('Respuesta de prueba'),'reply rendered');
    globalThis.location.hash='#network';events.hashchange();
    const scan=await until(()=>findForm('Importar lista'),'device import');
    assert.equal(scan.elements.namedItem('scan').attrs.required,'');
    assert.ok(view.textContent.includes('192.168.1.20'));
    assert.ok(view.textContent.includes('Descargar detector para Linux'));
    assert.ok(view.textContent.includes('Descargar detector para Windows'));
    globalThis.location.hash='#organizer';events.hashchange();
    const prep=await until(()=>view.all(n=>n.tagName==='BUTTON'&&n.textContent==='Preparar tareas de la casa')[0],'organizer');
    prep.events.click();
    const save=await until(()=>view.all(n=>n.tagName==='BUTTON'&&n.textContent==='Guardar registros seleccionados')[0],'preview');
    assert.ok(view.textContent.includes('Barrer y ordenar'));
    assert.equal(requests.filter(r=>r.path.endsWith('/bulk')).length,0);
    await save.events.click();
    await until(()=>nodes['#notices'].textContent.includes('7 registros guardados.'),'organizer saved');
    assert.equal(requests.find(r=>r.path.endsWith('/bulk')).data.entries.length,7);

  }finally{
    for(const [k,v] of Object.entries(original)){if(v===undefined)delete globalThis[k];else globalThis[k]=v;}
  }
});

test('guest assistant renders form and sends a question without account',async()=>{
  const nodes=Object.fromEntries(['#view','#notices','#account','#tools'].map(id=>[id,new FakeNode('div')]));
  const original={document:globalThis.document,Node:globalThis.Node,window:globalThis.window,location:globalThis.location,fetch:globalThis.fetch};
  globalThis.Node=FakeNode;
  globalThis.document={querySelector:s=>nodes[s],querySelectorAll:()=>[],createElement:t=>new FakeNode(t),createTextNode:t=>new FakeNode('',t)};
  globalThis.window={addEventListener(){}};
  globalThis.location={hash:'#assistant',search:'',pathname:'/'};
  globalThis.fetch=async(path,opt={})=>{
    if(path==='/api/session')return Response.json({user:null,accountsConfigured:true,aiEnabled:true,aiGuestEnabled:true,homes:[]});
    if(path==='/api/assistant'){
      const data=JSON.parse(opt.body);assert.equal(data.prompt,'Organiza mis tareas');assert.equal(data.consent,true);
      return Response.json({answer:'Prueba una lista.',mode:'guest'});
    }
    throw Error('Unexpected request '+path);
  };
  try{
    await import('../public/app.js?guest-regression');
    const view=nodes['#view'];
    const ask=await until(()=>view.all(n=>n.tagName==='FORM'&&n.textContent.includes('Enviar pregunta'))[0],'guest assistant form');
    assert.ok(view.textContent.includes('modo invitado'));
    ask.elements.namedItem('prompt').value='Organiza mis tareas';ask.elements.namedItem('consent').checked=true;
    await ask.events.submit({preventDefault(){},currentTarget:ask});
    assert.ok(view.textContent.includes('Prueba una lista.'));
    assert.ok(!view.textContent.includes('no está disponible'));
  }finally{for(const [k,v] of Object.entries(original)){if(v===undefined)delete globalThis[k];else globalThis[k]=v;}}
});

test('family invite activation accepts name and matching PIN without routing to AtDev Accounts',async()=>{
  const nodes=Object.fromEntries(['#view','#notices','#account','#tools'].map(id=>[id,new FakeNode('div')]));
  const original={document:globalThis.document,Node:globalThis.Node,window:globalThis.window,location:globalThis.location,fetch:globalThis.fetch};
  const events={},code='C'.repeat(43),home={id:'home-1',name:'Casa familiar',role:'member'};let activated=false;
  globalThis.Node=FakeNode;
  globalThis.document={querySelector:s=>nodes[s],querySelectorAll:()=>[],createElement:t=>new FakeNode(t),createTextNode:t=>new FakeNode('',t)};
  globalThis.window={addEventListener:(key,fn)=>{events[key]=fn;}};
  globalThis.location={hash:'#family-access/'+code,search:'',pathname:'/',origin:'https://home.example.test',replace(hash){this.hash=hash;events.hashchange();}};
  globalThis.fetch=async(path,opt={})=>{
    const data=opt.body?JSON.parse(opt.body):null;
    if(path==='/api/session')return Response.json({user:activated?{name:'Mamá',id:'family:1',kind:'family'}:null,accountsConfigured:true,aiEnabled:true,aiGuestEnabled:true,homes:activated?[home]:[]});
    if(path==='/api/family/status'){assert.equal(data.code,code);return Response.json({state:'pending'});}
    if(path==='/api/family/activate'){assert.deepEqual(data,{code,pin:'582941',name:'Mamá'});activated=true;return Response.json({ok:true},{status:201});}
    if(path==='/api/homes/home-1/items')return Response.json([]);
    throw Error('Unexpected request '+path);
  };
  try{
    await import('../public/app.js?family-profile-regression');
    const view=nodes['#view'],form=await until(()=>view.all(n=>n.tagName==='FORM'&&n.textContent.includes('Activar y entrar'))[0],'PIN activation form');
    assert.equal(form.elements.namedItem('family-pin').attrs.type,'password');
    form.elements.namedItem('family-name').value='Mamá';
    form.elements.namedItem('family-pin').value='582941';form.elements.namedItem('family-pin-confirm').value='582940';
    form.events.submit({preventDefault(){},currentTarget:form});
    assert.ok(nodes['#notices'].textContent.includes('Los PIN no coinciden'));assert.equal(activated,false);
    form.elements.namedItem('family-pin-confirm').value='582941';
    form.events.submit({preventDefault(){},currentTarget:form});
    await until(()=>view.textContent.includes('Vista general del hogar'),'family profile home');
    assert.equal(activated,true);assert.equal(globalThis.location.hash,'#panel');assert.ok(nodes['#account'].textContent.includes('Mamá'));
    assert.ok(!nodes['#tools'].textContent.includes('Dirección y red del hogar'));
  }finally{for(const [k,v] of Object.entries(original)){if(v===undefined)delete globalThis[k];else globalThis[k]=v;}}
});

test('administrator sees transfer button for Accounts members, confirms, and refreshes permissions',async()=>{
  const nodes=Object.fromEntries(['#view','#notices','#account','#tools'].map(id=>[id,new FakeNode('div')]));
  const original={document:globalThis.document,Node:globalThis.Node,window:globalThis.window,location:globalThis.location,fetch:globalThis.fetch,confirm:globalThis.confirm};
  const owner={id:'owner',name:'Cris',kind:'account'},home={id:'home-1',name:'Casa',role:'owner'};
  let transfers=0,accept=false;
  globalThis.Node=FakeNode;
  globalThis.document={querySelector:s=>nodes[s],querySelectorAll:()=>[],createElement:t=>new FakeNode(t),createTextNode:t=>new FakeNode('',t)};
  globalThis.window={addEventListener(){}};
  globalThis.location={hash:'#family',search:'',pathname:'/',origin:'https://home.example.test'};
  globalThis.confirm=text=>{assert.match(text,/Mamá/);assert.match(text,/ficha privada/);return accept;};
  globalThis.fetch=async(path,opt={})=>{
    if(path==='/api/session')return Response.json({user:owner,accountsConfigured:true,homes:[home]});
    if(path==='/api/homes')return Response.json([home]);
    if(path==='/api/homes/home-1/items')return Response.json([]);
    if(path==='/api/homes/home-1/members')return Response.json([{id:owner.id,name:owner.name,role:home.role},{id:'mother',name:'Mamá',role:home.role==='owner'?'member':'owner'},{id:'family:pin',name:'Perfil PIN',role:'member'}]);
    if(path==='/api/homes/home-1/family-access')return Response.json([{id:'pin',name:'Perfil PIN',state:'active'}]);
    if(path==='/api/homes/home-1/members/mother'&&opt.method==='PATCH'){
      assert.deepEqual(JSON.parse(opt.body),{action:'transfer-admin',confirm:true});
      transfers++;home.role='member';return Response.json({ok:true});
    }
    throw Error('Unexpected request '+path);
  };
  try{
    await import('../public/app.js?transfer-regression');
    const view=nodes['#view'],buttons=()=>view.all(n=>n.tagName==='BUTTON'&&n.textContent==='Hacer administrador');
    const transfer=await until(()=>buttons()[0],'transfer member');
    assert.equal(buttons().length,1);
    transfer.events.click();assert.equal(transfers,0);
    accept=true;transfer.events.click();
    await until(()=>nodes['#notices'].textContent.includes('Mamá ahora administra este hogar.'),'transfer completed');
    assert.equal(transfers,1);assert.equal(buttons().length,0);assert.ok(!view.textContent.includes('Generar enlace familiar'));
  }finally{for(const [k,v] of Object.entries(original)){if(v===undefined)delete globalThis[k];else globalThis[k]=v;}}
});
