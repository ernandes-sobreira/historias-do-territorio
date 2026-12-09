// Uso sem conta e sem internet: postar, guardar rascunho, reabrir, mapa real e cache do mapa.
import {chromium} from 'playwright';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import assert from 'node:assert/strict';
const root=process.cwd(),prefix='/historias-do-territorio/';
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
const server=createServer(async(req,res)=>{try{const path=new URL(req.url,'http://localhost').pathname;if(!path.startsWith(prefix)){res.writeHead(404).end();return;}const file=resolve(root,path.slice(prefix.length)||'index.html');if(!file.startsWith(root+'/')){res.writeHead(403).end();return;}res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream'}).end(await readFile(file));}catch{res.writeHead(404).end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const url='http://127.0.0.1:'+server.address().port+prefix;
const GPS={latitude:-16.0712,longitude:-57.6834,accuracy:42};
const browser=await chromium.launch({headless:true,args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
const context=await browser.newContext({viewport:{width:430,height:850},permissions:['geolocation','camera'],geolocation:GPS});
const errors=[];
// O SDK de contas é bloqueado aqui para o teste ficar local e determinístico.
await context.route('https://www.gstatic.com/**',r=>r.abort());
const hooks=p=>{p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());};
const snapshot=p=>p.evaluate(()=>new Promise((resolve,reject)=>{const q=indexedDB.open('historias-do-territorio-local-v1',1);q.onerror=()=>reject(q.error);q.onsuccess=()=>{const db=q.result;const g=db.transaction('records').objectStore('records').getAll();g.onerror=()=>reject(g.error);g.onsuccess=()=>{db.close();resolve(g.result.map(r=>({id:r.id,isDraft:r.isDraft,title:r.title,description:r.description,category:r.category,privacy:r.privacy,status:r.status,geometry:r.geometry,accuracy:r.accuracy,locationSource:r.locationSource,photos:r.photos.map(x=>({size:x.blob.size,type:x.blob.type}))})).sort((a,b)=>a.id.localeCompare(b.id)));};};}));
async function until(fn,ms=30000){const end=Date.now()+ms;for(;;){const v=await fn();if(v)return v;if(Date.now()>end)throw Error('Tempo esgotado: '+fn);await new Promise(r=>setTimeout(r,250));}}
async function photo(p,n){const data=await p.evaluate(()=>{const c=document.createElement('canvas');c.width=40;c.height=30;const x=c.getContext('2d');x.fillStyle='#f26a1b';x.fillRect(0,0,40,30);return c.toDataURL('image/png').split(',')[1];});await p.locator('#photo-input').setInputFiles({name:'sintetica.png',mimeType:'image/png',buffer:Buffer.from(data,'base64')});await p.waitForFunction(k=>document.querySelectorAll('#photos img').length===k,n);}
const tab=(p,t)=>p.locator('[data-tab='+t+']').click();
const gpsReady=p=>p.waitForFunction(()=>document.querySelector('#location-info').textContent.includes('pelo GPS'));
try{
 let p=await context.newPage();hooks(p);await p.goto(url);
 await p.waitForFunction(()=>window.L&&!document.querySelector('#entry').hidden);
 assert.equal(await p.locator('#google-login').isDisabled(),true);
 await p.locator('#local-enter').click();
 await p.waitForFunction(()=>Array.from(document.querySelectorAll('#map img.leaflet-tile')).some(i=>i.src.startsWith('https://tile.openstreetmap.org/')));
 console.log('PASS: o mapa real aparece ao abrir, sem nenhum botão.');
 assert.equal(await p.locator('nav.bottom button').count(),3);
 assert.equal(await p.locator('#account').textContent(),'Entrar');await p.locator('#account').click();await p.waitForFunction(()=>!document.querySelector('#entry').hidden&&!!document.querySelector('#google-login'));await p.locator('#local-enter').click();
 console.log('PASS: sem conta, o botão Entrar do alto leva à tela com o botão do Google.');
 await p.waitForFunction(()=>navigator.serviceWorker.controller&&document.querySelector('#offline').textContent.includes('Pronto'),{},{timeout:60000});
 await p.reload();await p.waitForFunction(()=>window.L&&Array.from(document.querySelectorAll('#map img.leaflet-tile')).some(i=>i.complete&&i.naturalWidth>0));
 await until(()=>p.evaluate(async()=>(await (await caches.open('historias-territorio-tiles-v1')).keys()).length>0));
 await context.setOffline(true);await p.waitForFunction(()=>!navigator.onLine);
 assert.equal(await p.evaluate(async()=>{const k=(await (await caches.open('historias-territorio-tiles-v1')).keys())[0];const r=await fetch(k.url);return r.ok;}),true);
 console.log('PASS: pedaços do mapa vistos com internet continuam disponíveis sem internet.');

 await tab(p,'post');await gpsReady(p);await photo(p,1);await p.locator('#caption').fill('Teste A com GPS');await p.locator('#publish').click();
 await p.waitForFunction(()=>document.querySelector('#feed').textContent.includes('Teste A com GPS')&&document.querySelector('#feed').textContent.includes('Só neste celular'));
 await tab(p,'post');await gpsReady(p);await p.locator('#pick-map').click({position:{x:120,y:70}});await p.waitForFunction(()=>document.querySelector('#location-info').textContent.includes('no mapa'));
 await photo(p,1);await p.locator('#caption').fill('Teste B marcado no mapa');await p.locator('#privacy').selectOption('exact');await p.getByRole('button',{name:'Água'}).click();await p.locator('#publish').click();
 await p.waitForFunction(()=>document.querySelector('#feed').textContent.includes('Teste B marcado no mapa'));
 await tab(p,'post');await p.locator('#caption').fill('Teste C só texto');await p.locator('#privacy').selectOption('hidden');await p.locator('#publish').click();
 await p.waitForFunction(()=>document.querySelector('#feed').textContent.includes('Teste C só texto'));
 await tab(p,'post');await p.locator('#take-photo').click();await p.waitForFunction(()=>document.getElementById('camera-dialog').open&&document.getElementById('camera-video').videoWidth>0);await p.locator('#camera-shot').click();
 await p.waitForFunction(()=>document.querySelectorAll('#photos img').length===1&&!document.getElementById('camera-dialog').open);
 assert.equal(await p.evaluate(()=>document.getElementById('camera-video').srcObject),null);
 console.log('PASS: Tirar foto abre a câmera do computador, a foto entra na história e a câmera é desligada.');
 assert.equal(await p.locator('#photos button').textContent(),'Remover');assert.equal(await p.locator('#photo-count').textContent(),'1 foto pronta para publicar.');await p.locator('#caption').fill('Rascunho guardado');
 const before=await until(async()=>{const s=await snapshot(p);return s.some(r=>r.isDraft&&r.description==='Rascunho guardado'&&r.photos.length===1)&&s;});
 const done=before.filter(r=>!r.isDraft);assert.equal(done.length,3);
 const a=done.find(r=>r.title.startsWith('Teste A')),b=done.find(r=>r.title.startsWith('Teste B')),c=done.find(r=>r.title.startsWith('Teste C'));
 assert.deepEqual(a.geometry,{type:'Point',coordinates:[GPS.longitude,GPS.latitude]});assert.equal(a.accuracy,42);assert.equal(a.privacy,'approx');assert.equal(a.locationSource,'gps');
 assert.equal(b.locationSource,'manual');assert.notDeepEqual(b.geometry,a.geometry);assert.equal(b.privacy,'exact');assert.equal(b.category,'Água');
 assert.equal(c.photos.length,0);assert.equal(c.privacy,'hidden');
 assert.ok(done.every(r=>r.status==='local'));assert.ok([a,b].every(r=>r.photos.length===1&&r.photos[0].size>0&&r.photos[0].type==='image/jpeg'));
 await tab(p,'map');assert.equal(await p.evaluate(()=>document.querySelectorAll('.leaflet-heat-pane path').length),2);
 assert.equal(await p.locator('#recent .tile img').count(),2);assert.ok((await p.locator('#stats').textContent()).includes('3histórias'));assert.ok((await p.locator('#hello').textContent()).startsWith('Olá'));
 console.log('PASS: sem internet, três histórias (GPS, ponto no mapa, só texto). A mancha no mapa ignora a história com lugar não mostrado.');

 await p.close();p=await context.newPage();hooks(p);await p.goto(url);await p.waitForFunction(()=>window.L&&!document.querySelector('#workspace-main').hidden);
 await tab(p,'feed');await p.waitForFunction(()=>['Teste A','Teste B','Teste C'].every(t=>document.querySelector('#feed').textContent.includes(t)));
 await tab(p,'post');assert.equal(await p.locator('#caption').inputValue(),'Rascunho guardado');assert.equal(await p.locator('#photos img').count(),1);
 assert.deepEqual(await snapshot(p),before);
 await context.setOffline(false);await p.waitForFunction(()=>navigator.onLine);await p.reload();await p.waitForFunction(()=>window.L&&!document.querySelector('#workspace-main').hidden);
 assert.deepEqual(await snapshot(p),before);assert.equal(new Set(before.map(x=>x.id)).size,before.length);assert.deepEqual(errors,[]);
 console.log('PASS: fechar e reabrir sem internet preserva histórias, fotos e rascunho; voltar a ter internet não duplica nada. Nenhum teste em celular real.');
}finally{await browser.close();server.close();}
