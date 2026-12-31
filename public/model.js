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
