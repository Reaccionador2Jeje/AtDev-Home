// Runs with a static server. Intentionally tests the no-account local experience.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
  const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
  try{
    const page=await browser.newPage({viewport:{width:1280,height:900}});
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto('http://127.0.0.1:8765');
    await page.getByRole('heading',{name:'Tu hogar, en un solo lugar'}).waitFor();
    await page.screenshot({path:'desktop.png',fullPage:true});
    await page.getByRole('button',{name:'Probar sin cuenta'}).click();
    await page.getByRole('heading',{name:'Vista general del hogar'}).waitFor();
    await page.locator('#tools').getByText('Compras',{exact:true}).click();
    await page.getByRole('button',{name:'Añadir compra'}).click();
    await page.getByLabel('Producto').fill('Pan');
    await page.getByLabel('Cantidad').fill('2');
    await page.getByRole('button',{name:'Guardar'}).click();
    await page.getByRole('heading',{name:'Pan',exact:true}).waitFor();
    await page.getByRole('button',{name:'Completar',exact:true}).click();
    await page.getByRole('button',{name:'Desmarcar'}).waitFor();
    await page.locator('#tools').getByText('Economía',{exact:true}).click();
    await page.getByRole('button',{name:'Añadir movimiento'}).click();
    await page.getByLabel('Concepto').fill('Supermercado');
    await page.getByLabel('Monto (CLP)').fill('5000');
    await page.getByRole('button',{name:'Guardar'}).click();
    await page.getByRole('heading',{name:'Supermercado'}).waitFor();
    await page.locator('#tools').getByText('Calendario',{exact:true}).click();
    await page.getByRole('button',{name:'Añadir evento',exact:true}).click();
    await page.locator('#f-title').fill('Cumpleaños');
    await page.getByRole('button',{name:'Guardar'}).click();
    await page.getByRole('heading',{name:'Cumpleaños'}).waitFor();
    await page.setViewportSize({width:390,height:844});
    await page.screenshot({path:'mobile.png',fullPage:true});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Mobile overflow');
    await page.locator('#tools').getByText('Notas',{exact:true}).click();
    await page.getByRole('button',{name:'Añadir nota'}).click();
    await page.getByLabel('Título').fill('<script>alert(1)</script>');
    await page.getByLabel('Contenido').fill('Prueba de texto seguro');
    await page.getByRole('button',{name:'Guardar'}).click();
    await page.getByRole('heading',{name:'<script>alert(1)</script>',exact:true}).waitFor();
    assert.deepEqual(errors,[]);
    console.log('Browser smoke passed');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
