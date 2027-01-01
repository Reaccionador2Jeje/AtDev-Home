import {sections,validateItem,today,dateValid} from './model.js';

const fold=s=>String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
const addDays=(date,n)=>{const d=new Date(date+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
const record=(kind,data)=>({kind,data:validateItem(kind,data)});
const category=title=>{
  const name=fold(title);
  for(const [pattern,label] of [
    [/supermercado|feria|almacen|panaderia|comida|verdura|fruta|leche|pan\b/,'Alimentación'],
    [/bencina|gasolina|pasaje|bus\b|micro\b|metro\b|taxi|transporte/,'Transporte'],
    [/internet|electricidad|luz\b|agua\b|gas\b|telefono|arriendo/,'Servicios'],
    [/colegio|escuela|cuaderno|libro|matricula/,'Educación'],
    [/farmacia|consulta medica|dentista/,'Salud'],
    [/cine|juego|entrada|paseo/,'Ocio']
  ])if(pattern.test(name))return label;
  return 'Otros';
};
export function quickEntries(text,reference=today()){
  if(!dateValid(reference))throw Error('Fecha de referencia no válida.');
  if(typeof text!=='string'||text.length>9000)throw Error('El texto es demasiado largo.');
  const lines=text.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  if(lines.length>40)throw Error('Puedes preparar hasta 40 registros a la vez.');
  const entries=[],errors=[];
  for(const [i,line] of lines.entries()){
    try{
      let m,kind,data;
      if((m=line.match(/^(comprar|compra|despensa)\s+(.+)$/i))){
        kind=fold(m[1])==='despensa'?'pantry':'shopping';
        const [title,quantity='']=m[2].split(/\s*;\s*/,2);
        data={title,quantity};
      }else if((m=line.match(/^tarea\s+(.+)$/i))){
        kind='tasks';const [title,person='',date='']=m[1].split(/\s*;\s*/,3);data={title,person,date};
      }else if((m=line.match(/^(gasto|gast[ée]|ingreso|recib[íi])\s+\$?\s*([0-9][0-9.]*)\s+(?:en\s+|por\s+)?(.+)$/i))){
        kind='expenses';const amount=Number(m[2].replace(/\./g,'')),type=['ingreso','recibi'].includes(fold(m[1]))?'Ingreso':'Gasto';
        if(!/^\d+$|^\d{1,3}(\.\d{3})+$/.test(m[2]))throw Error('Usa un monto entero en CLP, por ejemplo $4.500.');
        data={title:m[3],type,amount,date:reference,category:type==='Ingreso'?'Otros':category(m[3])};
      }else if((m=line.match(/^evento\s+(\d{4}-\d{2}-\d{2}|hoy|ma[ñn]ana)\s+(?:(\d{2}:\d{2})\s+)?(.+)$/i))){
        kind='events';const date=fold(m[1])==='hoy'?reference:fold(m[1])==='manana'?addDays(reference,1):m[1];
        data={title:m[3],date,time:m[2]||''};
      }else if((m=line.match(/^(desayuno|almuerzo|once|cena)\s+(\d{4}-\d{2}-\d{2}|hoy|ma[ñn]ana)\s+(.+)$/i))){
        kind='meals';const date=fold(m[2])==='hoy'?reference:fold(m[2])==='manana'?addDays(reference,1):m[2];data={title:m[3],date,type:fold(m[1])[0].toUpperCase()+fold(m[1]).slice(1)};
      }else if((m=line.match(/^nota\s+([^;]+);\s*(.+)$/i))){
        kind='notes';data={title:m[1],details:m[2]};
      }else if((m=line.match(/^receta\s+([^;]+);\s*([^;]+);\s*(.+)$/i))){
        kind='recipes';data={title:m[1],ingredients:m[2],details:m[3]};
      }else if((m=line.match(/^aparato\s+([^;]+);\s*(.+)$/i))){
        kind='devices';data={title:m[1],room:m[2],type:'Desconocido'};
      }else throw Error('No pude identificar este registro. Usa los ejemplos de abajo.');
      entries.push(record(kind,data));
    }catch(error){errors.push('Línea '+(i+1)+': '+error.message);}
  }
  return {entries,errors};
}
const chores=['Barrer y ordenar','Sacar la basura','Limpiar el baño','Lavar los platos','Ordenar las habitaciones','Revisar la despensa','Lavar la ropa'];
const staples=['Pan','Leche','Arroz','Huevos','Frutas','Verduras','Papel higiénico','Jabón'];
const menuIdeas=['Arroz con verduras','Lentejas','Pasta con salsa de tomate','Tortilla de verduras','Pollo con papas','Guiso de verduras','Sopa casera'];
export const suggestionGroups={
  chores:{label:'Tareas de la casa',description:'Una lista de tareas comunes, sin asignar responsables.'},
  groceries:{label:'Compras básicas',description:'Una lista inicial de productos para revisar.'},
  repeat:{label:'Repetir compras anteriores',description:'Productos que ya marcaste como comprados.'},
  menu:{label:'Preparar 7 almuerzos',description:'Usa tus recetas guardadas o propone platos para los próximos 7 días.'},
  ingredients:{label:'Compras para el menú',description:'Extrae ingredientes escritos en tus recetas de los próximos 7 días.'},
  pantry:{label:'Revisar vencimientos',description:'Crea tareas para revisar productos de despensa próximos a vencer.'}
};
const same=(a,b)=>{
  if(a.kind!==b.kind||fold(a.data.title)!==fold(b.data.title))return false;
  if(a.kind==='meals')return a.data.date===b.data.date&&a.data.type===b.data.type;
  if(a.kind==='shopping'||a.kind==='tasks')return !b.data.done;
  return true;
};
export function suggestions(group,items,reference=today()){
  if(!dateValid(reference))throw Error('Fecha no válida.');
  let proposed=[];
  if(group==='chores')proposed=chores.map(title=>record('tasks',{title}));
  if(group==='groceries')proposed=staples.map(title=>record('shopping',{title}));
  if(group==='repeat')proposed=items.filter(i=>i.kind==='shopping'&&i.data.done).map(i=>record('shopping',{...i.data,done:false}));
  if(group==='menu'){
    const recipes=items.filter(i=>i.kind==='recipes').map(i=>i.data.title);
    const choices=recipes.length?recipes:menuIdeas;
    proposed=Array.from({length:7},(_,i)=>record('meals',{title:choices[i%choices.length],date:addDays(reference,i),type:'Almuerzo'})).filter(p=>!items.some(i=>i.kind==='meals'&&i.data.date===p.data.date&&i.data.type===p.data.type));
  }
  if(group==='ingredients'){
    const until=addDays(reference,6),titles=new Set(items.filter(i=>i.kind==='meals'&&i.data.date>=reference&&i.data.date<=until).map(i=>fold(i.data.title)));
    for(const i of items.filter(i=>i.kind==='recipes'&&titles.has(fold(i.data.title)))){
      for(const line of i.data.ingredients.split(/[\n,;]/).map(s=>s.replace(/^\s*[-•]\s*/,'').trim()).filter(Boolean)){
        if(line.length<=180)proposed.push(record('shopping',{title:line}));
      }
    }
  }
  if(group==='pantry'){
    const until=addDays(reference,7);
    proposed=items.filter(i=>i.kind==='pantry'&&i.data.date&&i.data.date<=until).map(i=>record('tasks',{title:'Revisar vencimiento: '+i.data.title.slice(0,150),date:reference}));
  }
  const clean=[];
  for(const p of proposed)if(!items.some(i=>same(p,i))&&!clean.some(i=>same(p,i)))clean.push(p);
  return clean.slice(0,40);
}
export function parseImport(text){
  if(typeof text!=='string'||text.length>2000000)throw Error('Archivo demasiado grande.');
  let input;try{input=JSON.parse(text);}catch{throw Error('El archivo JSON no es válido.');}
  if(!input||input.version!==1||!Array.isArray(input.items)||input.items.length>2000)throw Error('Usa una exportación de AtDev Home (hasta 2.000 registros).');
  return input.items.map((i,n)=>{try{return record(i?.kind,i?.data);}catch{throw Error('Registro '+(n+1)+' no válido.');}});
}
export function excludeIdentical(proposals,existing){
  const keys=new Map();
  for(const i of existing){const k=JSON.stringify(record(i.kind,i.data));keys.set(k,(keys.get(k)||0)+1);}
  const selected=[];
  for(const p of proposals){const key=JSON.stringify(p),count=keys.get(key)||0;if(count)keys.set(key,count-1);else selected.push(p);}
  return selected;
}
