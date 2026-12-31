export const sections = {
  tasks: {name:'Tareas',singular:'tarea',description:'Organicen las responsabilidades de la casa.',fields:[
    ['title','Tarea','text',true],['person','Responsable','text'],['date','Fecha límite','date'],['done','Completada','checkbox']]},
  shopping: {name:'Compras',singular:'compra',description:'Una lista para todos, sin olvidar nada.',fields:[
    ['title','Producto','text',true],['quantity','Cantidad','text'],['done','Comprado','checkbox']]},
  events: {name:'Calendario',singular:'evento',description:'Reuniones, cumpleaños y fechas importantes.',fields:[
    ['title','Evento','text',true],['date','Fecha','date',true],['time','Hora','time'],['details','Detalles','textarea']]},
  expenses: {name:'Economía',singular:'movimiento',description:'Registra los ingresos y gastos de tu hogar en pesos chilenos.',fields:[
    ['title','Concepto','text',true],['type','Tipo','select',true,['Gasto','Ingreso']],['amount','Monto (CLP)','number',true],['date','Fecha','date',true],['category','Categoría','select',true,['Alimentación','Transporte','Servicios','Educación','Salud','Ocio','Otros']],['details','Detalles','textarea']]},
  recipes: {name:'Recetas',singular:'receta',description:'Conserva las recetas favoritas de la familia.',fields:[
    ['title','Nombre','text',true],['ingredients','Ingredientes','textarea',true],['details','Preparación','textarea',true]]},
  meals: {name:'Menú semanal',singular:'comida',description:'Decidan qué cocinar durante la semana.',fields:[
    ['title','Plato','text',true],['date','Fecha','date',true],['type','Comida','select',true,['Desayuno','Almuerzo','Once','Cena']],['details','Notas','textarea']]},
  notes: {name:'Notas',singular:'nota',description:'Ideas, teléfonos de servicio y recordatorios compartidos.',fields:[
    ['title','Título','text',true],['details','Contenido','textarea',true]]},
  pantry: {name:'Despensa',singular:'producto',description:'Revisa los alimentos y sus fechas de vencimiento.',fields:[
    ['title','Producto','text',true],['quantity','Cantidad','text'],['date','Vencimiento','date'],['details','Ubicación o notas','textarea']]},
  devices: {name:'Mi casa',singular:'dispositivo',description:'Inventario manual de habitaciones y aparatos. No controla dispositivos.',fields:[
    ['title','Dispositivo','text',true],['room','Habitación','text',true],['type','Estado anotado','select',true,['Funciona','Revisar','Apagado','Desconocido']],['details','Notas','textarea']]}
};
export function dateValid(v) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  let d=new Date(v+'T00:00:00Z');
  return !isNaN(+d) && d.toISOString().slice(0,10)===v;
}
export function validateItem(kind,input) {
  if (!Object.hasOwn(sections,kind) || !input || typeof input !== 'object' || Array.isArray(input)) throw Error('Datos no válidos.');
  const data={};
  for (const [key,label,type,required,options] of sections[kind].fields) {
    let value=input[key];
    if(type==='checkbox') {if(typeof value!=='boolean' && value!==undefined) throw Error(label+' no válido.');data[key]=value===true;continue;}
    if(type==='number') {
      if(!Number.isSafeInteger(value)||value<1||value>1000000000)throw Error('El monto debe ser un número entero positivo.');
      data[key]=value;continue;
    }
    if(value==null)value='';
    if(typeof value!=='string')throw Error(label+' no válido.');
    value=value.trim();
    if(required&&!value)throw Error('Completa: '+label+'.');
    if(value.length>(type==='textarea'?4000:180))throw Error(label+' es demasiado largo.');
    if(value&&type==='date'&&!dateValid(value))throw Error('Fecha no válida.');
    if(value&&type==='time'&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(value))throw Error('Hora no válida.');
    if(type==='select'&&!options.includes(value))throw Error(label+' no válido.');
    data[key]=value;
  }
  return data;
}
export function balance(items,month){
  return items.filter(i=>i.kind==='expenses' && i.data.date.startsWith(month)).reduce((a,{data:d})=>{
    if(d.type==='Ingreso')a.income+=d.amount;else a.expense+=d.amount;return a;
  },{income:0,expense:0});
}
export const money = n => new Intl.NumberFormat('es-CL',{style:'currency',currency:'CLP',maximumFractionDigits:0}).format(n);
export const today = () => {const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');};

// Router links are deliberately limited to an explicitly entered RFC1918 IPv4.
// No hostnames, public IPs, ports, paths, credentials or automatic probing.
export function privateGateway(value){
  if(typeof value!=='string'||!/^\d{1,3}(\.\d{1,3}){3}$/.test(value))return false;
  const a=value.split('.').map(Number);
  if(a.some((n,i)=>n>255||String(n)!==value.split('.')[i]))return false;
  return a[0]===10||(a[0]===172&&a[1]>=16&&a[1]<=31)||(a[0]===192&&a[1]===168);
}
export const privateFields=[
  ['street','Dirección de la casa (opcional)','text'],
  ['city','Comuna o ciudad','text'],
  ['region','Región','text'],
  ['country','País','text'],
  ['postal','Código postal','text'],
  ['isp','Proveedor de Internet','text'],
  ['router','Marca y modelo del router','text'],
  ['gateway','Dirección IP privada del router','text'],
  ['protocol','Protocolo de administración','select',false,['https','http']],
  ['ssid','Nombre de la red Wi-Fi (sin contraseña)','text'],
  ['plan','Velocidad contratada (Mbps)','number'],
  ['download','Última descarga medida (Mbps)','number'],
  ['upload','Última subida medida (Mbps)','number'],
  ['latency','Última latencia medida (ms)','number'],
  ['checked','Fecha de la medición','date'],
  ['security','Configuración Wi-Fi','select',false,['Desconocida','WPA3','WPA2','WPA2/WPA3','Otra']],
  ['guest','Red de invitados','select',false,['Desconocida','Activada','Desactivada']],
  ['firmware','Última revisión de firmware','date'],
  ['notes','Notas privadas (no incluyas claves)','textarea']
];
export function validatePrivate(input){
  if(!input||typeof input!=='object'||Array.isArray(input))throw Error('Datos no válidos.');
  const result={};
  for(const [key,label,type,,options] of privateFields){
    let value=input[key];
    if(type==='number'){
      if(value===null||value===undefined||value===''){result[key]=null;continue;}
      if(typeof value!=='number'||!Number.isFinite(value)||value<0||value>100000)throw Error(label+' no válido.');
      result[key]=Math.round(value*100)/100;continue;
    }
    if(value==null)value='';
    if(typeof value!=='string')throw Error(label+' no válido.');
    value=value.trim();
    if(value.length>(type==='textarea'?2000:200))throw Error(label+' demasiado largo.');
    if(type==='date'&&value&&!dateValid(value))throw Error(label+' no válida.');
    if(type==='select'){value=value||options[0];if(!options.includes(value))throw Error(label+' no válido.');}
    if(key==='gateway'&&value&&!privateGateway(value))throw Error('Usa una IP privada IPv4 de tu propia red, sin puerto ni URL.');
    result[key]=value;
  }
  return result;
}
export function routerURL(profile){
  if(!privateGateway(profile?.gateway))return null;
  return (profile.protocol==='http'?'http':'https')+'://'+profile.gateway+'/';
}

// Imported reports contain only private IPv4 addresses and neighbor states.
// They are observations, not an authoritative list of router clients.
export function validateScan(input){
  const invalid=()=>{throw Error('Informe de red no válido. Usa el detector local de AtDev Home.');};
  if(!input||typeof input!=='object'||input.schema!==1||!['passive','refresh'].includes(input.mode))invalid();
  const number=ip=>ip.split('.').reduce((n,o)=>n*256+Number(o),0);
  const [base,prefix,...rest]=typeof input.network==='string'?input.network.split('/'):[];
  const bits=Number(prefix);
  if(rest.length||!privateGateway(base)||!Number.isInteger(bits)||String(bits)!==prefix||bits<8||bits>30)invalid();
  const size=2**(32-bits),start=number(base);
  const end=start+size-1;
  const last=[24,16,8,0].map(s=>(end>>>s)&255).join('.');
  if(start%size||!privateGateway(last)||base.split('.')[0]!==last.split('.')[0])invalid();
  if(input.mode==='refresh'&&bits<24)invalid();
  const inside=ip=>privateGateway(ip)&&number(ip)>start&&number(ip)<end;
  if(!inside(input.gateway)||!inside(input.local)||input.gateway===input.local)invalid();
  if(!Number.isSafeInteger(input.observedAt)||input.observedAt<946684800||input.observedAt>Math.floor(Date.now()/1000)+600)invalid();
  if(!Array.isArray(input.devices)||input.devices.length>254)invalid();
  const seen=new Set(),devices=[];
  const states=['REACHABLE','STALE','DELAY','PROBE','PERMANENT','NOARP','LOCAL'];
  for(const row of input.devices){
    if(!row||!inside(row.ip)||seen.has(row.ip)||!states.includes(row.state)||(row.state==='LOCAL')!==(row.ip===input.local))invalid();
    seen.add(row.ip);devices.push({ip:row.ip,state:row.state});
  }
  if(!seen.has(input.local))invalid();
  devices.sort((a,b)=>number(a.ip)-number(b.ip));
  return {schema:1,mode:input.mode,network:input.network,gateway:input.gateway,local:input.local,observedAt:input.observedAt,devices};
}
