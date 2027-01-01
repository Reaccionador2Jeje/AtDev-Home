import {quickEntries,suggestions,suggestionGroups,parseImport,excludeIdentical} from './organizer.js';
import {sections,validateItem,balance,money,today,privateFields,validatePrivate,routerURL,validateScan} from './model.js';
const $=s=>document.querySelector(s), view=$('#view'), notices=$('#notices');
function h(tag,attrs={},...children){
  const el=document.createElement(tag);
  for(const [k,v] of Object.entries(attrs)){
    if(v===undefined||v===null||v===false)continue;
    if(k.startsWith('on')&&typeof v==='function')el.addEventListener(k.slice(2),v);
    else if(k==='class')el.className=v;
    else if(k==='value')el.value=v;
    else el.setAttribute(k,v===true?'':String(v));
  }
  for(const c of children.flat(Infinity))if(c!==null&&c!==undefined)el.append(c instanceof Node?c:document.createTextNode(String(c)));
  return el;
}
const link=(label,route,cls)=>h('a',{href:'#'+route,class:cls},label);
const button=(label,action,cls)=>h('button',{type:'button',class:cls,onclick:action},label);
const p=(text,cls)=>h('p',{class:cls},text);
const title=(text,subtitle)=>[h('h1',{},text),subtitle?p(subtitle):null];
const empty=text=>h('div',{class:'empty'},text);
const toolbar=(...children)=>h('div',{class:'toolbar'},children);
const links=(...children)=>h('div',{class:'links'},children);
const todayMonth=()=>today().slice(0,7);
const localKey='atdev-home-demo-v1';
let user=null, homes=[], active='', items=[], demo=false, available=false, aiEnabled=false, aiGuestEnabled=false, online=false;
let current='', busy=false, editor=null, search='', month=todayMonth(), chat=[], rendered=0, lastNotice='';
let organizerRows=[],organizerErrors=[],organizerText='',organizerLabel='';
function clearOrganizer(){organizerRows=[];organizerErrors=[];organizerText='';organizerLabel='';}
let familyShare=null;
const familyProfile=()=>user?.kind==='family';
function familyURL(code){return location.origin+'/#family-access/'+code;}
function shareFamily(result){familyShare={id:result.id,url:familyURL(result.code)};}
let assistantBusy=false,assistantDraft='',assistantConsent=false,assistantError='';
function message(text,error=false){notices.replaceChildren(h('div',{class:error?'error':'status',role:error?'alert':'status'},text));}
function clearMessage(){notices.replaceChildren();}
async function api(path,method='GET',data){
  let response;
  try{response=await fetch('/api'+path,{method,credentials:'same-origin',headers:data!==undefined?{'Content-Type':'application/json'}:{},body:data===undefined?undefined:JSON.stringify(data)});}catch{throw Error('No se pudo conectar al servicio.');}
  let result;try{result=await response.json();}catch{throw Error('El servicio todavía no está disponible.');}
  if(!response.ok){const e=Error(result.error||'No se pudo completar la operación.');e.status=response.status;throw e;}
  return result;
}
const demoId=()=>crypto.randomUUID();
function loadDemo(){
  try{const a=JSON.parse(localStorage.getItem(localKey)||'[]');return Array.isArray(a)?a.filter(i=>Object.hasOwn(sections,i.kind)&&i.data&&typeof i.id==='string').map(i=>({...i,data:validateItem(i.kind,i.data)})):[];}catch{return [];}
}
function saveDemo(){localStorage.setItem(localKey,JSON.stringify(items));}
function account(){
  const bar=$('#account');bar.replaceChildren();
  if(user){bar.append(h('span',{},user.name),button('Cerrar sesión',()=>perform(async()=>{await api('/logout','POST',{});user=null;homes=[];active='';items=[];chat=[];familyShare=null;assistantDraft='';assistantConsent=false;assistantError='';location.hash='inicio';},'Sesión cerrada.')));}
  else if(demo){bar.append(h('span',{},'Modo de prueba'),button('Salir',()=>{demo=false;items=[];active='';location.hash='inicio';account();render();}));}
  else bar.append(h('a',{href:'/auth/login'},'Entrar con AtDev Accounts'),link('Entrar con PIN','family-access'));
}
function tools(){
  const rows=[['panel','Vista general'],['organizer','Organizador rápido'],...Object.entries(sections).map(([k,v])=>[k,v.name]),...(!familyProfile()?[['network','Dirección y red del hogar']]:[]),['assistant','Asistente IA']];
  $('#tools').replaceChildren(...rows.map(([key,label])=>link(label,key,current===key?'active':'')));
  document.querySelectorAll('nav a').forEach(a=>{const on=a.getAttribute('href')==='#'+current;a.classList.toggle('active',on);if(on)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');});
}
async function reload(){
  if(demo)return;
  if(!user||!active){items=[];return;}
  const data=await api('/homes/'+active+'/items');items=data;
}
async function refreshHomes(){
  homes=await api('/homes');
  if(!homes.some(h=>h.id===active))active=homes[0]?.id||'';
  await reload();
}
async function perform(fn,success){
  if(busy)return;
  busy=true;clearMessage();
  try{await fn();await render();if(success)message(success);}
  catch(e){message(e.message||'Ocurrió un error.',true);}
  finally{busy=false;}
}
function startDemo(){
  if(user)return;
  demo=true;items=loadDemo();active='demo';chat=[];location.hash='panel';account();render();
}
const canUse=()=>demo||Boolean(user&&active);
const enter=()=>h('a',{class:'button primary',href:'/auth/login'},'Entrar con AtDev Accounts');
const demoButton=()=>button('Probar sin cuenta',startDemo);
function intro(){
  return [
    h('section',{class:'intro'},h('h1',{},'Tu hogar, en un solo lugar'),p('Una forma sencilla de organizar la vida familiar: compras, calendario, gastos, tareas y mucho más.','lead'),links(user||demo?link('Abrir mi hogar','panel','button primary'):enter(),!user&&!demo?link('Entrar como familiar (PIN)','family-access','button'):null,!user&&!demo?demoButton():null,link('Cómo funciona','help','button'))),
    !online?h('div',{class:'notice'},'La sincronización no está disponible en esta instalación. Puedes probar las herramientas en modo local.'):!available&&!user?h('div',{class:'notice'},'El acceso con AtDev Accounts necesita que se registre este sitio. Mientras tanto, puedes utilizar el modo de prueba.'):null,
    h('h2',{},'Herramientas para el día a día'),
    h('div',{class:'section-grid'},Object.entries(sections).map(([key,s])=>h('article',{},h('h3',{},link(s.name,key)),p(s.description))),
    ),
    h('h2',{},'Una cuenta, varios servicios'),p('Una persona administra el hogar con AtDev Accounts. Los demás pueden entrar con un enlace privado y un PIN, sin crear una cuenta nueva.'),
    h('a',{href:'https://atdev-accounts.cristopheriguaran-7.workers.dev/',target:'_blank',rel:'noopener noreferrer'},'Conocer AtDev Accounts ↗')
  ];
}
function gate(){
  return [ ...title('Accede a tu hogar','Entra con AtDev Accounts o con el enlace privado y PIN que te asignó tu familia. El modo de prueba no sincroniza.'),links(enter(),link('Entrar con PIN','family-access','button'),demoButton()),user?link('Crear o unirse a un hogar','family','button primary'):null ];
}
const currency=(n)=>money(n);
const stat=(label,value)=>h('div',{},h('span',{class:'muted'},label),h('strong',{},value));
const stats=(...stats)=>h('div',{class:'stats'},stats);
function homePicker(){
  if(demo)return p('Modo de prueba: los datos se guardan únicamente en este navegador. No introduzcas datos privados.','notice');
  const select=h('select',{id:'home-picker','aria-label':'Hogar activo',onchange:e=>perform(async()=>{active=e.target.value;editor=null;lastNotice='';familyShare=null;clearOrganizer();await reload();})});
  for(const home of homes)select.append(h('option',{value:home.id,selected:home.id===active},home.name));
  return toolbar(h('label',{for:'home-picker'},'Hogar:'),select,button('Actualizar',()=>perform(reload,'Datos actualizados.')),link('Administrar','family','button'));
}
function panel(){
  const pending=items.filter(i=>i.kind==='tasks'&&!i.data.done);
  const shopping=items.filter(i=>i.kind==='shopping'&&!i.data.done);
  const upcoming=items.filter(i=>i.kind==='events'&&i.data.date>=today()).sort((a,b)=>a.data.date.localeCompare(b.data.date)).slice(0,5);
  const {income,expense}=balance(items,todayMonth());
  const near=items.filter(i=>i.kind==='pantry'&&i.data.date&&i.data.date<=new Date(Date.now()+86400000*7).toISOString().slice(0,10));
  return [...title('Vista general del hogar','Toda la información importante, en un mismo lugar.'),homePicker(),
    stats(stat('Tareas pendientes',pending.length),stat('Compras pendientes',shopping.length),stat('Saldo del mes',currency(income-expense))),
    h('section',{class:'notice'},h('strong',{},'Menos formularios, más tiempo para la familia'),p('Prepara listas, un menú semanal o varios registros en un solo paso.'),link('Abrir organizador rápido','organizer','button primary')),
    h('div',{class:'section-grid'},
      h('article',{},h('h3',{},link('Próximos eventos','events')),upcoming.length?h('ul',{class:'summary-list'},upcoming.map(i=>h('li',{},i.data.date+' · '+i.data.title))):p('No hay eventos próximos.')),
      h('article',{},h('h3',{},link('Despensa','pantry')),near.length?h('ul',{class:'summary-list'},near.slice(0,5).map(i=>h('li',{},i.data.title+' · '+i.data.date))):p('No hay vencimientos próximos.')),
      h('article',{},h('h3',{},link('Menú semanal','meals')),p('Organiza las comidas y guarda tus platos favoritos.')),
      h('article',{},h('h3',{},link('Asistente','assistant')),p('Preguntas cotidianas y ayuda para organizarte.')),
      !familyProfile()?h('article',{},h('h3',{},link('Dirección y red del hogar','network')),p('Ficha privada, mediciones y acceso local al router para el administrador.')):null
    ),
    h('h2',{},'Todas las herramientas'),
    h('div',{class:'section-grid'},Object.entries(sections).map(([key,s])=>h('article',{},h('h3',{},link(s.name,key)),p(s.description))))
  ];
}
function field(key,label,type,required,options,value){
  const id='f-'+key;let control;
  if(type==='checkbox')return h('label',{class:'check-label'},h('input',{type:'checkbox',name:key,checked:value===true}),label);
  if(type==='textarea')control=h('textarea',{name:key,id,required,maxlength:4000},value||'');
  else if(type==='select'){control=h('select',{name:key,id,required},options.map(o=>h('option',{value:o,selected:o===value},o)));}
  else control=h('input',{name:key,id,type,required,maxlength:type==='text'?180:undefined,min:type==='number'?1:undefined,max:type==='number'?1000000000:undefined,step:type==='number'?1:undefined,value:value??''});
  return h('div',{class:'field'},h('label',{for:id},label+(required?' *':'')),control);
}
function formFor(kind,existing){
  const section=sections[kind], initial=existing?.data||{date:editor?.date||today()};
  return h('form',{class:'form',onsubmit:e=>{e.preventDefault();const form=e.currentTarget,raw={};
    for(const [key,,type] of section.fields){let c=form.elements.namedItem(key);raw[key]=type==='checkbox'?c.checked:type==='number'?Number(c.value):c.value;}
    perform(async()=>{const data=validateItem(kind,raw);await saveItem(kind,data,existing);editor=null;},existing?'Cambios guardados.':'Registro añadido.');
  }},
  h('h3',{},existing?'Editar '+section.singular:'Añadir '+section.singular),
  section.fields.map(([key,label,type,required,options])=>field(key,label,type,required,options,initial[key])),
  h('div',{class:'form-actions'},h('button',{class:'primary',type:'submit'},'Guardar'),button('Cancelar',()=>{editor=null;render();})));
}
async function saveItem(kind,data,existing){
  if(demo){
    const stamp=Date.now();if(existing)items=items.map(i=>i.id===existing.id?{...i,data,updated_at:stamp}:i);
    else items.unshift({id:demoId(),kind,data,created_at:stamp,updated_at:stamp});saveDemo();
  }else {await api('/homes/'+active+'/items'+(existing?'/'+existing.id:''),existing?'PATCH':'POST',existing?{data,version:existing.updated_at}:{kind,data});await reload();}
}
async function deleteItem(item){
  if(!confirm('¿Eliminar «'+item.data.title+'»?'))return;
  await perform(async()=>{if(demo){items=items.filter(i=>i.id!==item.id);saveDemo();}else{await api('/homes/'+active+'/items/'+item.id,'DELETE');await reload();}editor=null;},'Registro eliminado.');
}
function itemRow(item){
  const {data:d,kind}=item, extra=[];
  for(const [key,label,type] of sections[kind].fields){
    if(key==='title'||type==='checkbox'||!d[key])continue;
    if(type==='textarea')extra.push(h('p',{},h('strong',{},label+': '),d[key]));
    else extra.push(h('span',{},(key==='amount'?currency(d[key]):label+': '+d[key])));
  }
  const metadata=extra.filter(x=>x.tagName==='SPAN');
  return h('article',{class:'entry'+(d.done?' done':'')},h('div',{},h('h3',{},d.title),metadata.length?p(metadata.map(x=>x.textContent).join(' · '),'muted'):null,extra.filter(x=>x.tagName==='P')),h('div',{class:'entry-actions'},
    Object.hasOwn(d,'done')?button(d.done?'Desmarcar':'Completar',()=>perform(()=>saveItem(kind,{...d,done:!d.done},item),'Registro actualizado.')):null,
    button('Editar',()=>{editor={id:item.id};render();}),button('Eliminar',()=>deleteItem(item),'danger')));
}
function changeMonth(delta){const [year,m]=month.split('-').map(Number),d=new Date(year,m-1+delta,1);month=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');editor=null;render();}
function monthBar(){
  const d=new Date(month+'-01T12:00:00');
  return toolbar(button('‹ Anterior',()=>changeMonth(-1)),h('strong',{},d.toLocaleDateString('es-CL',{month:'long',year:'numeric'})),button('Siguiente ›',()=>changeMonth(1)),button('Este mes',()=>{month=todayMonth();render();}));
}
function calendar(){
  const [y,m]=month.split('-').map(Number),offset=(new Date(y,m-1,1).getDay()+6)%7,days=new Date(y,m,0).getDate(),rows=[];
  for(let i=0;i<Math.ceil((offset+days)/7);i++){
    const cells=[];
    for(let j=0;j<7;j++){let day=i*7+j-offset+1;
      if(day<1||day>days){cells.push(h('td',{class:'blank'}));continue;}
      const date=month+'-'+String(day).padStart(2,'0'),events=items.filter(i=>i.kind==='events'&&i.data.date===date);
      cells.push(h('td',{class:date===today()?'today':''},h('button',{type:'button','aria-label':'Añadir evento el '+date,onclick:()=>{editor={date};render();}},String(day)),events.map(e=>button(e.data.title,()=>{editor={id:e.id};render();}))));
    }rows.push(h('tr',{},cells));
  }
  return h('table',{class:'cal','aria-label':'Calendario mensual'},h('thead',{},h('tr',{},['Lun','Mar','Mié','Jue','Vie','Sáb','Dom'].map(d=>h('th',{scope:'col'},d)))),h('tbody',{},rows));
}
function sectionPage(kind){
  const s=sections[kind],monthly=['events','expenses','meals'].includes(kind);
  const source=items.filter(i=>i.kind===kind&&(!monthly||i.data.date.startsWith(month)));
  const currentItems=()=>source.filter(i=>Object.values(i.data).join(' ').toLowerCase().includes(search.toLowerCase())).sort((a,b)=>((a.data.date||'').localeCompare(b.data.date||'')||b.updated_at-a.updated_at));
  const list=h('div',{id:'entries'}),fillList=()=>{const rows=currentItems();list.replaceChildren(...(rows.length?rows.map(itemRow):[empty('No hay registros para mostrar.')]));};
  fillList();
  const summary=kind==='expenses'?balance(items,month):null;
  const editing=editor?items.find(i=>i.id===editor.id):null;
  return [...title(s.name,s.description),demo?p('Modo de prueba local.','notice'):homePicker(),
    monthly?monthBar():null,
    summary?stats(stat('Ingresos',currency(summary.income)),stat('Gastos',currency(summary.expense)),stat('Saldo',currency(summary.income-summary.expense))):null,
    kind==='events'?calendar():null,
    toolbar(link('Añadir varios / sugerencias','organizer','button'),button('Añadir '+s.singular,()=>{editor={};render();},'primary'),h('input',{type:'search','aria-label':'Buscar '+s.name,placeholder:'Buscar…',value:search,oninput:e=>{search=e.target.value;fillList();}})),
    editor?formFor(kind,editing):null,list];
}
function setOrganizerPreview(entries,label,errors=[]){
  organizerRows=entries.map(entry=>({entry,selected:true}));
  organizerLabel=label;organizerErrors=errors;render().then(()=>document.querySelector('#organizer-preview')?.scrollIntoView?.({block:'start'}));
}
function entrySummary({kind,data}){
  const parts=[sections[kind].name,data.title];
  for(const [key,label,type] of sections[kind].fields){
    if(key==='title'||type==='checkbox'||!data[key])continue;
    if(type==='textarea')parts.push(label+': '+data[key].slice(0,100)+(data[key].length>100?'…':''));
    else parts.push(key==='amount'?currency(data[key]):label+': '+data[key]);
  }
  return parts.join(' · ');
}
async function saveOrganizer(){
  const selected=organizerRows.filter(r=>r.selected).map(r=>r.entry);
  if(!selected.length){message('Selecciona al menos un registro.',true);return;}
  if(selected.length>40){message('Selecciona hasta 40 registros por vez.',true);return;}
  if(new TextEncoder().encode(JSON.stringify({entries:selected})).length>19500){message('El lote es demasiado largo. Desmarca algunos registros y guarda por partes.',true);return;}
  const home=active;
  await perform(async()=>{
    if(demo){
      if(items.length+selected.length>2000)throw Error('Límite de 2.000 registros alcanzado.');
      const stamp=Date.now();items=[...selected.map(entry=>({...entry,id:demoId(),created_at:stamp,updated_at:stamp})),...items];saveDemo();
    }else{await api('/homes/'+home+'/items/bulk','POST',{entries:selected});await reload();}
    organizerRows=organizerRows.filter(r=>!r.selected);organizerErrors=[];organizerLabel=organizerRows.length?'Registros que todavía no has guardado':'';
  },selected.length+' registros guardados.');
}
function organizerPage(){
  const preview=organizerLabel?h('section',{class:'form organizer-preview',id:'organizer-preview'},
    h('h2',{},organizerLabel),
    organizerErrors.length?h('ul',{class:'notice'},organizerErrors.map(e=>h('li',{},e))):null,
    organizerRows.length?h('div',{class:'toolbar'},button('Seleccionar todos',()=>{organizerRows.forEach(r=>r.selected=true);render();}),button('Desmarcar todos',()=>{organizerRows.forEach(r=>r.selected=false);render();})):empty('No hay registros nuevos para sugerir.'),
    organizerRows.map((row,i)=>h('label',{class:'check-label organizer-row'},h('input',{type:'checkbox',checked:row.selected,'aria-label':'Guardar '+row.entry.data.title,onchange:e=>{row.selected=e.target.checked;}}),h('span',{},entrySummary(row.entry)))),
    organizerRows.length?toolbar(button('Guardar registros seleccionados',saveOrganizer,'primary'),button('Descartar vista previa',()=>{organizerRows=[];organizerErrors=[];organizerLabel='';render();})):null,
    organizerRows.length?p('Revisa la lista antes de guardar. Puedes editar cada registro después desde su sección.','muted'):null
  ):null;
  return [...title('Organizador rápido','Genera listas, reutiliza datos y registra varias cosas de una vez.'),homePicker(),
    preview,
    h('h2',{},'Preparar automáticamente'),
    h('div',{class:'section-grid'},Object.entries(suggestionGroups).map(([key,group])=>h('article',{},h('h3',{},group.label),p(group.description),button('Preparar '+group.label.toLowerCase(),()=>{try{setOrganizerPreview(suggestions(key,items),group.label);}catch(e){message(e.message,true);}})))),
    h('form',{class:'form',onsubmit:e=>{e.preventDefault();organizerText=e.currentTarget.elements.namedItem('quick').value;try{const result=quickEntries(organizerText);setOrganizerPreview(result.entries,'Vista previa de tus registros',result.errors);}catch(error){message(error.message,true);}}},
      h('h2',{},'Escribe varias cosas a la vez'),
      p('Una frase por línea. Las fechas «hoy» y «mañana» usan el día de tu dispositivo; los gastos e ingresos se anotan para hoy.'),
      h('label',{for:'quick-lines'},'¿Qué quieres registrar?'),
      h('textarea',{id:'quick-lines',name:'quick',rows:6,required:true,maxlength:9000,placeholder:'Comprar leche; 2 litros\nTarea sacar la basura\nGasto $4.500 supermercado\nEvento mañana 18:00 Reunión',oninput:e=>{organizerText=e.target.value;}},organizerText),
      h('details',{},h('summary',{},'Más ejemplos'),h('ul',{},['Despensa arroz; 1 kg','Tarea barrer; Ana; 2027-01-03','Ingreso $10.000 venta','Almuerzo mañana lentejas','Nota Recados; Llamar al servicio técnico','Receta Ensalada; tomate, lechuga; Lavar y mezclar','Aparato televisor; living'].map(t=>h('li',{},t)))),
      h('button',{type:'submit',class:'primary'},'Preparar registros')),
    h('h2',{},'Recuperar registros existentes'),
    p('Importa una copia JSON exportada por AtDev Home. Solo se muestran hasta 40 registros nuevos por lote. No incluye la ficha privada ni el informe de red.'),
    h('label',{for:'organizer-import'},'Elegir archivo JSON'),
    h('input',{id:'organizer-import',type:'file',accept:'.json,application/json',onchange:async e=>{
      const file=e.target.files?.[0],home=active;if(!file)return;
      try{if(file.size>2000000)throw Error('El archivo supera 2 MB.');const entries=excludeIdentical(parseImport(await file.text()),items);if(home!==active||current!=='organizer')return;setOrganizerPreview(entries.slice(0,40),'Importar registros'+(entries.length>40?' (primeros 40 de '+entries.length+')':''));}
      catch(error){message(error.message,true);}
    }}),
    h('h2',{},'Dispositivos reales'),p('La aplicación web no puede ver los equipos conectados a tu router por sí sola. Puedes importar el informe del detector local para Windows o Linux, sin publicar tu red.'),link('Abrir dirección y red','network','button')];
}
function simpleForm(label,buttonLabel,fn){
  return h('form',{class:'form',onsubmit:e=>{e.preventDefault();const value=e.currentTarget.elements.namedItem('value').value;perform(()=>fn(value),'Cambios guardados.');}},h('label',{for:'field-value-'+buttonLabel.replace(/\s+/g,'-')},label),h('input',{name:'value',id:'field-value-'+buttonLabel.replace(/\s+/g,'-'),required:true,maxlength:80}),h('div',{},h('button',{type:'submit',class:'primary'},buttonLabel)));
}
function familyCodeFromInput(value){
  const raw=String(value||'').trim();
  if(/^[A-Za-z0-9_-]{43}$/.test(raw))return raw;
  try{const u=new URL(raw);if(u.origin===location.origin&&/^#family-access\/[A-Za-z0-9_-]{43}$/.test(u.hash))return u.hash.split('/')[1];}catch{}
  throw Error('Pega el enlace privado de AtDev Home o su código de acceso.');
}
function familySharePanel(){
  if(!familyShare)return null;
  return h('div',{class:'notice'},
    h('strong',{},'Enlace privado listo para compartir'),
    p('Envíaselo solo a la persona invitada. Caduca en 24 horas si no se activa. Después podrá usar ese mismo enlace con su PIN.'),
    h('input',{id:'family-share-link',type:'text',readOnly:true,value:familyShare.url,'aria-label':'Enlace privado familiar'}),
    links(button('Copiar enlace',async()=>{try{await navigator.clipboard.writeText(familyShare.url);message('Enlace copiado.');}catch{message('Selecciona y copia el enlace manualmente.');}}),button('Ocultar enlace',()=>{familyShare=null;render();})));
}
async function familyPage(){
  if(demo)return [...title('Mi familia','Inicia sesión para invitar a personas reales. No hay datos compartidos en el modo de prueba.'),enter()];
  if(!user)return gate();
  const selected=homes.find(x=>x.id===active),homeId=active;
  let memberRows=[],accessRows=[];
  if(selected){
    const members=await api('/homes/'+homeId+'/members');
    memberRows=members.filter(m=>selected.role!=='owner'||!m.id.startsWith('family:')).map(m=>h('article',{class:'entry'},
      h('div',{},h('h3',{},m.name),p(m.role==='owner'?'Administrador':m.id.startsWith('family:')?'Perfil familiar con PIN':'Familiar con AtDev Accounts','muted')),
      selected.role==='owner'&&m.role!=='owner'?h('div',{class:'entry-actions'},
        !m.id.startsWith('family:')?button('Hacer administrador',()=>{
          if(!confirm('¿Transferir la administración de «'+selected.name+'» a '+m.name+'? Podrá administrar los miembros y ver la ficha privada de dirección y red. Tú conservarás los registros compartidos como familiar, pero perderás los permisos de administrador. Solo la nueva persona administradora podrá devolverte el cargo.'))return;
          perform(async()=>{
            await api('/homes/'+homeId+'/members/'+encodeURIComponent(m.id),'PATCH',{action:'transfer-admin',confirm:true});
            lastNotice='';familyShare=null;await refreshHomes();
          },m.name+' ahora administra este hogar.');
        }):null,
        button('Quitar acceso',()=>{if(confirm('¿Quitar acceso a '+m.name+'?'))perform(()=>api('/homes/'+homeId+'/members/'+encodeURIComponent(m.id),'DELETE'),'Acceso eliminado.');},'danger')):null));
    if(selected.role==='owner'){
      const profiles=await api('/homes/'+homeId+'/family-access');
      accessRows=profiles.map(profile=>h('article',{class:'entry'},
        h('div',{},h('h3',{},profile.name||'Invitación familiar'),p(profile.state==='active'?'Perfil activo · PIN personal':profile.state==='pending'?'Pendiente de activar':'Invitación caducada','muted')),
        h('div',{class:'entry-actions'},
          profile.name?button('Restablecer PIN',()=>{if(confirm('¿Cerrar las sesiones de este perfil y generar un enlace nuevo para elegir otro PIN?'))perform(async()=>{shareFamily(await api('/homes/'+homeId+'/family-access/'+profile.id,'PATCH',{action:'reset'}));},'Nuevo enlace generado.');}):null,
          button('Quitar acceso',()=>{if(confirm('¿Invalidar este enlace y cerrar el acceso familiar? Los registros del hogar se conservan.'))perform(async()=>{await api('/homes/'+homeId+'/family-access/'+profile.id,'DELETE');if(familyShare?.id===profile.id)familyShare=null;},'Acceso familiar eliminado.');},'danger'))));
    }
  }
  return [...title('Mi familia',familyProfile()?'Tu perfil pertenece a este hogar.':'Invita a tu familia sin obligarla a crear una cuenta.'),selected?homePicker():null,
    selected?h('h2',{},'Miembros de '+selected.name):null,memberRows,
    selected?.role==='owner'?h('section',{},
      h('h2',{},'Invitar sin AtDev Account'),
      p('Tu familiar podrá ver y editar los registros compartidos. No podrá administrar el hogar ni acceder a la ficha privada de dirección y red. Elegirá su propio PIN.'),
      button('Generar enlace familiar',()=>perform(async()=>{shareFamily(await api('/homes/'+homeId+'/family-access','POST',{}));},'Invitación familiar creada.'),'primary'),
      familySharePanel(),accessRows.length?h('h3',{},'Perfiles e invitaciones con PIN'):null,accessRows,
      h('h2',{},'Cambiar administrador'),p('Para entregar la administración, invita a la otra persona con su propia AtDev Account. Cuando se una, pulsa Hacer administrador junto a su nombre. Los perfiles que entran solo con PIN no pueden administrar.'),
      h('h2',{},'Invitar con AtDev Accounts'),p('Este código de un solo uso caduca en 24 horas.'),
      button('Generar código',()=>perform(async()=>{const res=await api('/homes/'+homeId+'/invites','POST',{});lastNotice=res.code;})),
      lastNotice?h('section',{},h('code',{class:'invite-code'},lastNotice),button('Copiar código',async()=>{try{await navigator.clipboard.writeText(lastNotice);message('Código copiado.');}catch{message('Selecciona y copia el código manualmente.');}})):null,
      h('h2',{},'Cambiar nombre'),simpleForm('Nuevo nombre','Renombrar',async value=>{await api('/homes/'+homeId,'PATCH',{name:value});await refreshHomes();})):null,
    !familyProfile()?h('section',{},h('h2',{},'Crear otro hogar'),simpleForm('Nombre del hogar','Crear hogar',async value=>{const result=await api('/homes','POST',{name:value});active=result.id;lastNotice='';familyShare=null;await refreshHomes();}),
      h('h2',{},'Unirse a un hogar'),simpleForm('Código de invitación','Unirme',async value=>{await api('/join','POST',{code:value.trim()});lastNotice='';familyShare=null;await refreshHomes();})):null
  ];
}
async function familyAccessPage(route){
  if(user)return [...title('Acceso familiar'),p('Ya tienes una sesión abierta. Si quieres entrar como otra persona, cierra la sesión primero.','notice'),link('Ir a mi hogar','panel','button primary')];
  const code=route.split('/')[1]||'';
  if(!code)return [...title('Entrar con PIN','Abre el enlace que te compartió quien administra tu hogar, o pégalo aquí.'),
    h('form',{class:'form',onsubmit:e=>{e.preventDefault();try{location.hash='family-access/'+familyCodeFromInput(e.currentTarget.elements.namedItem('code').value);}catch(error){message(error.message,true);}}},
      h('label',{for:'family-code'},'Enlace o código privado'),h('input',{id:'family-code',name:'code',required:true,maxlength:300,autocomplete:'off',spellcheck:'false'}),h('button',{type:'submit',class:'primary'},'Continuar')),link('Volver al inicio','inicio')];
  if(!/^[A-Za-z0-9_-]{43}$/.test(code))return [...title('Enlace familiar no válido'),link('Introducir otro enlace','family-access','button')];
  let state;try{state=(await api('/family/status','POST',{code})).state;}catch(e){return [...title('Acceso familiar'),p(e.message,'error'),link('Introducir otro enlace','family-access','button')];}
  const pending=state==='pending';
  if(!pending&&state!=='active')return [...title('Acceso familiar no disponible'),link('Volver al inicio','inicio')];
  const pinField=(id,label)=>h('div',{class:'field'},h('label',{for:id},label),h('input',{id,name:id,type:'password',inputmode:'numeric',pattern:'[0-9]{6,8}',minlength:6,maxlength:8,required:true,autocomplete:pending?'new-password':'current-password'}));
  return [...title(pending?'Activa tu perfil familiar':'¡Bienvenido a tu hogar!',pending?'No necesitas crear una cuenta. Elige tu nombre y un PIN privado.':'Escribe tu PIN personal para abrir el hogar compartido.'),
    h('form',{class:'form',onsubmit:e=>{
      e.preventDefault();const form=e.currentTarget,pin=form.elements.namedItem('family-pin').value;
      if(pending&&pin!==form.elements.namedItem('family-pin-confirm').value){message('Los PIN no coinciden.',true);return;}
      perform(async()=>{
        const payload=pending?{code,pin,name:form.elements.namedItem('family-name').value}:{code,pin};
        await api(pending?'/family/activate':'/family/login','POST',payload);
        const data=await api('/session');if(!data.user)throw Error('No se pudo abrir la sesión. Comprueba las cookies del navegador.');
        demo=false;user=data.user;homes=data.homes;active=homes[0]?.id||'';online=true;available=data.accountsConfigured;aiEnabled=data.aiEnabled;aiGuestEnabled=data.aiGuestEnabled===true;await reload();
        // Keep secrets out of the current address and shared history after entry.
        location.replace?location.replace('#panel'):(location.hash='panel');
      },'¡Bienvenido a AtDev Home!');
    }},
    pending?h('div',{class:'field'},h('label',{for:'family-name'},'Tu nombre'),h('input',{id:'family-name',name:'family-name',maxlength:80,required:true,autocomplete:'given-name'})):null,
    pinField('family-pin',pending?'Elige un PIN (6 a 8 números)':'Tu PIN'),
    pending?pinField('family-pin-confirm','Repite tu PIN'):null,
    pending?p('Evita PIN fáciles de adivinar. Conserva el enlace privado para volver a entrar.','muted'):p('Si olvidaste el PIN, pide a quien administra tu hogar que lo restablezca.','muted'),
    h('button',{type:'submit',class:'primary'},pending?'Activar y entrar':'Entrar al hogar')),
    link('Usar otro enlace','family-access')];
}
function networkField(fieldData,profile){
  const [key,label,type,required,options]=fieldData;
  if(type==='number')return h('div',{class:'field'},h('label',{for:'f-'+key},label),h('input',{name:key,id:'f-'+key,type:'number',min:0,max:100000,step:'0.01',value:profile[key]??''}));
  return field(key,label,type,required,options,profile[key]);
}
function detectionSection(record,home,profile){
  const report=record?.profile;
  const states={LOCAL:'Este computador',REACHABLE:'Alcanzable',STALE:'Visto anteriormente',DELAY:'Pendiente de confirmar',PROBE:'Verificando',PERMANENT:'Entrada permanente',NOARP:'Sin ARP'};
  return [
    h('h2',{},'Dispositivos detectados'),
    p('El detector local de Windows o Linux observa los vecinos IPv4 de tu red. Solo úsalo en tu hogar con autorización. Puede omitir equipos dormidos, conectados a una red de invitados o aislados por el router.'),
    links(h('a',{href:'/downloads/atdev-home-windows.cmd',download:'atdev-home-windows.cmd',class:'button primary'},'Descargar detector para Windows'),h('a',{href:'/downloads/atdev-home-local.py',download:'atdev-home-local.py',class:'button'},'Descargar detector para Linux')),
    h('details',{},h('summary',{},'Windows 10 y 11'),h('ol',{class:'summary-list'},h('li',{},'Descarga el archivo atdev-home-windows.cmd y ábrelo con doble clic.'),h('li',{},'La ventana del detector te permite leer los dispositivos conocidos o buscar equipos con tu autorización. No requiere Python ni permisos de administrador.'),h('li',{},'Pulsa Guardar informe JSON y después impórtalo aquí.'))),
    h('details',{},h('summary',{},'Linux'),h('ol',{class:'summary-list'},h('li',{},'Descarga el detector en tu Linux conectado al router.'),h('li',{},'Abre una terminal en la carpeta de descarga y ejecuta ',h('code',{},'python3 atdev-home-local.py'),'. No necesita permisos de administrador.'),h('li',{},'Se abrirá una página local con botones para consultar la lista o actualizarla. Descarga el informe JSON.'),h('li',{},'Importa el informe aquí y confirma si quieres guardarlo. Puedes cerrar el detector cuando termines.'))),
    !record?p('El historial de detección no está disponible.','notice'):null,
    record?h('form',{class:'form',onsubmit:e=>{
      e.preventDefault();const file=e.currentTarget.elements.namedItem('scan').files?.[0];
      perform(async()=>{
        if(!file||file.size>19000)throw Error('Elige un informe JSON válido (hasta 19 KB).');
        let value;try{value=validateScan(JSON.parse(await file.text()));}catch{throw Error('Informe no válido. Descárgalo desde el detector local.');}
        if(profile.gateway&&value.gateway!==profile.gateway)throw Error('El router del informe no coincide con la IP guardada. Comprueba que estás en tu red doméstica.');
        if(!confirm('Se guardará un informe cifrado con '+value.devices.length+' direcciones IP privadas. ¿Confirmas que pertenece a tu hogar?'))return;
        await api('/homes/'+home+'/scan','PATCH',{profile:value,version:record.version});
        message('Informe de dispositivos guardado.');
      },null);
    }},h('label',{for:'scan-file'},'Informe de dispositivos (JSON)'),h('input',{id:'scan-file',type:'file',name:'scan',accept:'.json,application/json',required:true}),h('button',{type:'submit',class:'primary'},'Importar lista')):null,
    report?[
      stats(stat('Equipos observados',report.devices.length),stat('Router detectado',report.gateway),stat('Red local',report.network)),
      p('Observación: '+new Date(report.observedAt*1000).toLocaleString('es-CL')+' · '+(report.mode==='refresh'?'Búsqueda local':'Lectura pasiva')+'. No equivale a una lista en tiempo real.','muted'),
      h('div',{class:'table-wrap'},h('table',{},h('thead',{},h('tr',{},h('th',{},'Dirección IPv4'),h('th',{},'Identificación'),h('th',{},'Estado observado'))),h('tbody',{},report.devices.map(d=>h('tr',{},h('td',{},d.ip),h('td',{},d.ip===report.local?'Tu computador':d.ip===report.gateway?'Router':'Equipo de la red'),h('td',{},states[d.state])))))),
      h('a',{href:routerURL({gateway:report.gateway,protocol:profile.protocol}),target:'_blank',rel:'noopener noreferrer',class:'button'},'Abrir router detectado'),
      button('Eliminar informe de red',()=>{if(confirm('¿Eliminar el informe de dispositivos?'))perform(()=>api('/homes/'+home+'/scan','DELETE'),'Informe eliminado.');},'danger')
    ]:p('Todavía no hay un informe importado.','empty')
  ];
}
async function networkPage(){
  if(demo)return [...title('Dirección y red del hogar','Esta ficha contiene información privada. No se guarda en el modo de prueba.'),p('En la versión con cuenta, solo el administrador del hogar puede ver, modificar y borrar esta ficha.'),enter()];
  if(!canUse())return gate();
  const selected=homes.find(x=>x.id===active);
  if(selected?.role!=='owner')return [...title('Dirección y red del hogar'),homePicker(),p('Solo el administrador puede administrar la información privada y el router de este hogar.','notice')];
  const home=active;let record;
  try{record=await api('/homes/'+home+'/private');}catch(e){return [...title('Dirección y red del hogar'),homePicker(),p(e.message,'error')];}
  const profile=record.profile||validatePrivate({}),uri=routerURL(profile);
  let scan;try{scan=await api('/homes/'+home+'/scan');}catch{scan=null;}
  const status=h('div',{class:'notice',role:'status'},'Pulsa Comprobar conexión para consultar la información disponible en tu navegador.');
  const check=()=>{
    const c=navigator.connection;
    const detail=[navigator.onLine?'El navegador indica que hay conexión.':'El navegador indica que está sin conexión.'];
    if(c?.effectiveType)detail.push('Tipo de conexión estimado: '+c.effectiveType+'.');
    if(Number.isFinite(c?.downlink))detail.push('Descarga estimada por el navegador: '+c.downlink+' Mbps.');
    if(Number.isFinite(c?.rtt))detail.push('Latencia estimada por el navegador: '+c.rtt+' ms.');
    detail.push('Esto no comprueba el router ni mide la velocidad real.');
    status.replaceChildren(...detail.map(x=>p(x)));
  };
  const form=h('form',{class:'form',onsubmit:e=>{
    e.preventDefault();const data={};
    for(const [key,,type] of privateFields){const value=e.currentTarget.elements.namedItem(key).value;data[key]=type==='number'?(value===''?null:Number(value)):value;}
    perform(async()=>{await api('/homes/'+home+'/private','PATCH',{profile:validatePrivate(data),version:record.version});},'Ficha privada guardada.');
  }},
  h('h3',{},'Ubicación del hogar'),
  p('La dirección exacta es opcional. Guárdala únicamente con el permiso de tu familia. No se comparte con miembros, con la IA ni en la exportación general.','muted'),
  privateFields.slice(0,5).map(f=>networkField(f,profile)),
  h('h3',{},'Conexión y router'),
  p('Escribe la dirección IP privada que aparece como puerta de enlace en los ajustes de Wi-Fi. Nunca introduzcas una contraseña del router.','muted'),
  privateFields.slice(5,10).map(f=>networkField(f,profile)),
  h('h3',{},'Mediciones y mantenimiento'),
  p('Registra manualmente resultados de una prueba de velocidad que hayas realizado en tu red.','muted'),
  privateFields.slice(10).map(f=>networkField(f,profile)),
  h('div',{class:'form-actions'},h('button',{type:'submit',class:'primary'},'Guardar ficha privada')));
  const percent=profile.plan>0&&profile.download!==null?Math.round(profile.download/profile.plan*100):null;
  return [...title('Dirección y red del hogar','Administra la información del hogar y consulta la red doméstica.'),homePicker(),
    p('Ficha exclusiva del administrador. El servidor guarda los datos cifrados; no los utiliza para controlar el router ni se envían a la IA.','notice'),
    h('h2',{},'Estado de la conexión'),status,button('Comprobar conexión',check),
    stats(stat('Plan contratado',profile.plan!==null?profile.plan+' Mbps':'Sin datos'),stat('Última descarga medida',profile.download!==null?profile.download+' Mbps':'Sin datos'),stat('Relación con el plan',percent!==null?percent+' %':'Sin datos')),
    h('h2',{},'Administración local del router'),p('Conéctate a tu propia red Wi-Fi y, si tienes autorización, abre la interfaz del fabricante. Home no envía comandos ni abre puertos. El router pedirá sus propias credenciales.'),
    uri?h('a',{href:uri,target:'_blank',rel:'noopener noreferrer',class:'button primary'},'Abrir panel local del router ↗'):p('Guarda primero una dirección IP privada del router.','muted'),
    uri&&profile.protocol==='http'?p('La interfaz utiliza HTTP sin cifrar; úsala solo dentro de tu propia red y consulta al proveedor si ofrece HTTPS.','notice'):null,
    p('TP-Link: en el panel local, consulta la lista de clientes conectados o DHCP. El nombre del menú depende del modelo.','muted'),
    detectionSection(scan,home,profile),
    h('h2',{},'Ficha privada'),form,
    record.profile?button('Eliminar ficha privada',()=>{if(confirm('¿Eliminar la dirección y toda la ficha privada de red?'))perform(()=>api('/homes/'+home+'/private','DELETE'),'Ficha privada eliminada.');},'danger'):null,
    h('h2',{},'Revisión de seguridad'),h('ul',{class:'summary-list'},h('li',{},'Comprueba que el router utilice WPA2 o WPA3.'),h('li',{},'Mantén actualizado su firmware mediante el fabricante o proveedor.'),h('li',{},'No actives administración remota desde Internet ni compartas credenciales.'),h('li',{},'Consulta los cambios de configuración con el propietario de la red.'))
  ];
}
async function refreshAssistant(){
  try{
    const state=await api('/session');online=true;available=state.accountsConfigured;aiEnabled=state.aiEnabled;aiGuestEnabled=state.aiGuestEnabled===true;
    if(!demo){
      if(user&&!state.user){items=[];active='';homes=[];chat=[];}
      user=state.user;homes=state.homes;
      if(!homes.some(h=>h.id===active))active=homes[0]?.id||'';
    }
    assistantError='';
  }catch{online=false;assistantError='No se pudo consultar el estado de la IA. Comprueba la conexión.';}
  await render();
}
function assistantPage(){
  const ready=online&&aiEnabled&&Boolean(user||aiGuestEnabled),guest=!user;
  const conversation=h('div',{class:'conversation','aria-live':'polite'},chat.length?chat.map(m=>h('div',{class:'message'},h('b',{},m.role),p(m.text))):p('Escribe una pregunta para comenzar.','muted'));
  const loginLink=h('a',{class:'button'+(!ready?' primary':''),href:'/auth/login?next=assistant'},'Entrar con AtDev Accounts');
  const status=!online?'No se pudo conectar con el servicio de IA.':!aiEnabled?'El servidor informa que la IA está desactivada.':!ready?'IA activa. Inicia sesión con AtDev Accounts para utilizarla.':guest?'IA activa · modo invitado (2 preguntas diarias por conexión; cupo de invitados compartido).':'IA activa · AtDev Accounts (10 preguntas diarias por cuenta).';
  return [...title('Asistente de AtDev Home','Pregúntale sobre organización, cocina, tareas escolares y temas cotidianos.'),
    p(status,ready?'status':'notice'),
    links(guest&&available?loginLink:null,button('Comprobar conexión',refreshAssistant)),
    assistantError?p(assistantError,'error'):null,
    conversation,ready?h('form',{class:'form',onsubmit:async e=>{
      e.preventDefault();if(assistantBusy)return;
      const form=e.currentTarget,question=form.elements.namedItem('prompt').value.trim(),consent=form.elements.namedItem('consent').checked;
      if(!question||!consent)return;
      assistantDraft=question;assistantConsent=true;assistantBusy=true;assistantError='';await render();
      try{
        const res=await api('/assistant','POST',{prompt:question,consent});
        chat.push({role:'Tú',text:question},{role:'Asistente',text:res.answer});assistantDraft='';assistantConsent=false;
        if(res.mode==='guest'&&user){user=null;homes=[];active='';items=[];}
      }catch(e){
        if(e.status===401){await refreshAssistant();assistantError='Tu sesión caducó. Inicia sesión o utiliza el modo invitado.';}
        else assistantError=e.message||'No se pudo responder.';
      }finally{assistantBusy=false;await render();}
    }},h('label',{for:'question'},'Tu pregunta'),
    h('textarea',{id:'question',name:'prompt',value:assistantDraft,required:true,maxlength:guest?1500:2000,disabled:assistantBusy,placeholder:'¿Cómo organizamos los deberes de esta semana?',oninput:e=>{assistantDraft=e.target.value;}}),
    h('label',{class:'check-label'},h('input',{type:'checkbox',name:'consent',required:true,checked:assistantConsent,disabled:assistantBusy,onchange:e=>{assistantConsent=e.target.checked;}}),'Acepto enviar esta pregunta a Workers AI (Cloudflare).'),
    p('No incluyas contraseñas, datos de salud, información bancaria ni información privada de tu familia. La IA puede equivocarse.','muted'),
    h('div',{class:'form-actions'},h('button',{type:'submit',class:'primary',disabled:assistantBusy},assistantBusy?'Consultando IA…':'Enviar pregunta'),h('button',{type:'button',disabled:assistantBusy,onclick:()=>{chat=[];assistantDraft='';assistantConsent=false;assistantError='';render();}},'Borrar conversación'))):null];
}
function settings(){
  return [...title('Configuración','Controla tus datos y tu sesión.'),
    h('h2',{},'Mis datos'),p(demo?'Los registros de prueba están guardados en este navegador.':'Puedes guardar una copia de los registros del hogar al que tienes acceso.'),
    canUse()?button('Exportar registros (JSON)',()=>{
      const blob=new Blob([JSON.stringify({version:1,exported:new Date().toISOString(),items},null,2)],{type:'application/json'});const a=h('a',{href:URL.createObjectURL(blob),download:'atdev-home.json'});a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
    }):null,
    demo?button('Borrar datos de prueba',()=>{if(confirm('¿Eliminar todos los datos de prueba de este navegador?')){items=[];localStorage.removeItem(localKey);render();message('Datos borrados.');}},'danger'):null,
    h('h2',{},'Identidad'),familyProfile()?p('Usas un perfil familiar. Si olvidaste tu PIN o perdiste el enlace, pide al administrador que restablezca el acceso.'):[p('AtDev Accounts administra tus credenciales. Home no almacena contraseñas.'),h('a',{href:'https://atdev-accounts.cristopheriguaran-7.workers.dev/',target:'_blank',rel:'noopener'},'Abrir AtDev Accounts')],h('h2',{},'Privacidad'),link('Cómo se utilizan los datos','privacy')];
}
function information(page){
  if(page==='help')return [...title('Guía de uso'),h('ol',{class:'summary-list'},h('li',{},'Inicia sesión con AtDev Accounts, un enlace familiar y PIN, o prueba sin cuenta.'),h('li',{},'En Mi familia, crea un hogar o copia un código de invitación.'),h('li',{},'En Mi familia, genera un enlace familiar privado. Tu invitado podrá elegir su nombre y PIN, sin correo ni cuenta de AtDev.'),h('li',{},'Usa el Organizador rápido para preparar listas, menús o muchos registros a la vez. En cada herramienta puedes editar y eliminar los registros.'),h('li',{},'El asistente necesita tu permiso y conexión. Puedes usarlo como invitado con cupo reducido o iniciar sesión con AtDev Accounts.')),
    h('h2',{},'Preguntas frecuentes'),h('h3',{},'¿Necesito instalar algo?'),p('No. Utiliza el navegador de tu celular o computador.'),h('h3',{},'¿Puedo administrar el router?'),p('La ficha privada permite anotar la dirección, el proveedor, la IP privada y mediciones de red; puede abrir el panel del router desde tu propia Wi-Fi. Puedes consultar los vecinos de tu red con el detector local opcional para Windows o Linux; no modifica equipos.'),h('h3',{},'¿Se pueden controlar luces?'),p('No todavía. Mi casa permite anotar aparatos, habitaciones y estados manuales.'),h('h3',{},'¿Puedo usarlo sin cuenta?'),p('Sí, en modo de prueba. Los datos quedan en el navegador, no se comparten.'),links(link('Mi familia','family','button'),link('Inicio','inicio','button'))];
  if(page==='privacy')return [...title('Privacidad'),p('En modo de prueba los datos se almacenan localmente en el navegador. En modo con cuenta, los registros se guardan en el servicio Home y se comparten con los miembros autorizados del hogar.'),p('AtDev Accounts proporciona la identidad y el nombre de usuario mediante OAuth. Home conserva una sesión temporal y no guarda contraseñas ni tokens de acceso del proveedor.'),p('El asistente envía solo la consulta que escribes a Workers AI con tu autorización; no adjunta tus registros del hogar. No escribas datos privados. Las respuestas no se guardan en el servidor de Home. Los perfiles familiares usan un enlace privado y un PIN protegido, con sesiones de hasta siete días. Quien administra puede revocar o restablecer el acceso. Los invitados tienen un contador diario con un identificador derivado de su conexión, no la IP original, para limitar el uso.'),p('La ficha de dirección y red es opcional y exclusiva del administrador. Se cifra en el servidor, no se adjunta a consultas de IA y no aparece en la exportación general. No se almacenan contraseñas Wi-Fi. Puedes borrar esa ficha y el informe de detección desde su página. El informe contiene solo IP privadas y estados observados, cifrados y visibles al administrador; nunca se adjunta a la IA.'),p('Evita guardar información sensible. La exportación crea un archivo en tu dispositivo. Un administrador puede quitar acceso a otros miembros. El borrado completo de datos de una cuenta requiere una operación administrativa; esta versión no tiene borrado automático de cuenta.')];
  return [...title('Acerca de AtDev Home'),p('AtDev Home es un proyecto de AtDev Dev para llevar herramientas digitales fáciles de usar a las familias.'),h('h2',{},'Diseñado para el día a día'),p('Interfaz clásica, en español, sin instalaciones, sin comandos y con acceso desde celulares y computadores.'),h('h2',{},'Edición local PHP'),p('También puedes instalar una edición local con PHP y SQLite para usarla sin Internet. Mantiene registros independientes; la versión en línea conserva tus AtDev Accounts, familias e IA.'),h('a',{href:'https://github.com/Reaccionador2Jeje/AtDev-Home/tree/feat/home-0.1.0/php',target:'_blank',rel:'noopener noreferrer'},'Guía de instalación PHP'),h('h2',{},'Código abierto'),p('Versión 0.6.2. HTML, CSS y JavaScript sin frameworks de interfaz.'),h('a',{href:'https://github.com/Reaccionador2Jeje/AtDev-Home',target:'_blank',rel:'noopener'},'Repositorio en GitHub')];
}
async function render(){
  const ticket=++rendered;
  account();tools();
  let content;
  if(current==='inicio'||!current)content=intro();
  else if(['help','privacy','about'].includes(current))content=information(current);
  else if(current==='family-access'||current.startsWith('family-access/')){try{content=await familyAccessPage(current);}catch(e){content=[...title('Acceso familiar'),p(e.message,'error')];}}
  else if(current==='family'){
    try{content=await familyPage();}catch(e){content=[...title('Mi familia'),p(e.message,'error')];}
  }else if(current==='settings')content=settings();
  else if(current==='assistant')content=assistantPage();
  else if(current==='network'){try{content=await networkPage();}catch(e){content=[...title('Dirección y red del hogar'),p(e.message,'error')];}}
  else if(current==='panel'||current==='organizer'||Object.hasOwn(sections,current)){
    if(!canUse())content=user?[...title('Configura tu hogar'),p('Crea un hogar privado o únete a uno para empezar.'),link('Ir a Mi familia','family','button primary')]:gate();
    else content=current==='panel'?panel():current==='organizer'?organizerPage():sectionPage(current);
  }else content=[...title('Página no encontrada'),link('Volver al inicio','inicio')];
  if(ticket===rendered)view.replaceChildren(...content.flat(Infinity).filter(x=>x!==null&&x!==undefined));
}
function navigate(){
  const route=location.hash.slice(1)||'inicio';
  if(route!==current){clearOrganizer();editor=null;search='';month=todayMonth();lastNotice='';familyShare=null;clearMessage();}
  current=route;render();
}
window.addEventListener('hashchange',navigate);
(async()=>{
  try{const data=await api('/session');online=true;user=data.user;available=data.accountsConfigured;aiEnabled=data.aiEnabled;aiGuestEnabled=data.aiGuestEnabled===true;homes=data.homes;active=homes[0]?.id||'';}catch{online=false;user=null;items=[];}
  // A failure loading household records must not disable the independent assistant.
  if(online&&user&&active){try{await reload();}catch{items=[];}}
  navigate();
  const err=new URLSearchParams(location.search).get('auth_error');
  if(err){
    const errors={
      configuration:'El servicio de cuentas todavía no está configurado para esta dirección.',
      browser:'No se recibió la sesión del navegador. Abre AtDev Home directamente en Chrome, no desde una vista previa de otra aplicación, e inténtalo de nuevo.',
      expired:'La solicitud ya se utilizó o caducó. Vuelve a pulsar Iniciar sesión en AtDev Home.',
      denied:'Se canceló el acceso a AtDev Home. Puedes volver a intentarlo.',
      response:'La respuesta de Accounts no es válida. Vuelve a iniciar sesión desde AtDev Home.',
      token:'No se pudo intercambiar el código con Accounts. Inténtalo nuevamente.',
      token_invalid_grant:'El código de acceso caducó, ya fue utilizado o no es válido. Vuelve a iniciar sesión desde Home.',
      jwks:'No se pudieron obtener las claves de seguridad de Accounts.',
      identity:'No se pudo verificar la identidad de Accounts. Vuelve a intentarlo.',
      userinfo:'No se pudo consultar el perfil de Accounts.',
      session:'No se pudo guardar la sesión de AtDev Home. Vuelve a intentarlo.'
    };
    message(Object.hasOwn(errors,err)?errors[err]+' (OAuth: '+err+')':'No se pudo iniciar sesión. Vuelve a intentarlo desde AtDev Home.',true);
    history.replaceState(null,'',location.pathname+location.hash);
  }
})();
