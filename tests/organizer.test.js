import {test} from 'node:test';
import assert from 'node:assert/strict';
import {quickEntries,suggestions,parseImport,excludeIdentical} from '../public/organizer.js';
const date='2027-01-01';
test('quick entry parses each supported household section, rejects invalid entries and never guesses amounts',()=>{
  const {entries,errors}=quickEntries('Comprar leche; 2 litros\nTarea barrer\nGasté $4.500 en supermercado\nEvento mañana 18:00 Reunión\nDespensa arroz; 1 kg\nAlmuerzo hoy lentejas\nNota Aviso; Llamar\nReceta Ensalada; Tomate, lechuga; Mezclar\nAparato TV; living\nGasto ningún monto\nEvento 2027-02-30 Fiesta',date);
  assert.deepEqual(entries.map(e=>e.kind),['shopping','tasks','expenses','events','pantry','meals','notes','recipes','devices']);
  assert.deepEqual(entries[2].data,{title:'supermercado',type:'Gasto',amount:4500,date,category:'Alimentación',details:''});
  assert.equal(entries[3].data.date,'2027-01-02');
  assert.equal(entries[8].data.type,'Desconocido');
  assert.equal(errors.length,2);
});
test('suggestions reuse real records, avoid pending duplicates, never fabricate inventory or expenses',()=>{
  const {entries}=quickEntries('Comprar Pan\nReceta Ensalada; Tomate, lechuga; Mezclar\nDespensa arroz; 1 kg\nAlmuerzo hoy Ensalada',date);
  entries.push({kind:'pantry',data:{title:'Leche',date:'2027-01-03'}});
  const menus=suggestions('menu',entries,date);
  assert.equal(menus.length,6);assert.ok(menus.every(e=>e.data.title==='Ensalada'));
  assert.equal(suggestions('groceries',entries,date).some(e=>e.data.title==='Pan'),false);
  assert.deepEqual(suggestions('ingredients',entries,date).map(e=>e.data.title),['Tomate','lechuga']);
  assert.deepEqual(suggestions('pantry',entries,date).map(e=>e.data.title),['Revisar vencimiento: Leche']);
  assert.ok(suggestions('chores',entries,date).every(e=>e.kind==='tasks'));
});
test('import validates all exported records and preserves genuine repeated identical expenses',()=>{
  const {entries}=quickEntries('Gasto $4.500 supermercado',date);
  const restored=parseImport(JSON.stringify({version:1,items:[{...entries[0],id:'old-id'},entries[0]]}));
  assert.equal(restored.length,2);assert.equal(restored[0].id,undefined);
  assert.deepEqual(excludeIdentical(restored,entries),entries);
  assert.throws(()=>parseImport(JSON.stringify({version:1,items:[{kind:'private',data:{}}]})));
});
