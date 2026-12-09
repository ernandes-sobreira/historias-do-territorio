import {chromium} from 'playwright';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import assert from 'node:assert/strict';
const root=process.cwd(), prefix='/historias-do-territorio/';
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
const server=createServer(async(req,res)=>{try{const path=new URL(req.url,'http://localhost').pathname;if(!path.startsWith(prefix)){res.writeHead(404).end();return;}const file=resolve(root,path.slice(prefix.length)||'index.html');if(!file.startsWith(root+'/')){res.writeHead(403).end();return;}res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream'}).end(await readFile(file));}catch{res.writeHead(404).end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const url='http://127.0.0.1:'+server.address().port+prefix;
const browser=await chromium.launch({headless:true,args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
const context=await browser.newContext({viewport:{width:430,height:850},permissions:['camera','geolocation'],geolocation:{latitude:.003,longitude:.004,accuracy:42}});
const errors=[];
// Login Google habilitado em firebase-config.js: aqui o SDK remoto é bloqueado para manter o teste local e determinístico.
await context.route('https://www.gstatic.com/**',r=>r.abort());
function hooks(p){p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.type()==='prompt'?d.accept('Área fictícia B'):d.accept());}
async function snapshot(p){return p.evaluate(()=>new Promise((resolve,reject)=>{const request=indexedDB.open('historias-do-territorio-local-v1',1);request.onerror=()=>reject(request.error);request.onsuccess=()=>{const db=request.result;const q=db.transaction('records').objectStore('records').getAll();q.onsuccess=()=>{const value=q.result.map(r=>({id:r.id,areaId:r.areaId,title:r.title,geometry:r.geometry,accuracy:r.accuracy,status:r.status,isDraft:r.isDraft,photos:r.photos.map(p=>({id:p.id,size:p.blob.size,source:p.source,type:p.blob.type}))})).sort((a,b)=>a.id.localeCompare(b.id));db.close();resolve(value);};q.onerror=()=>reject(q.error);};}));}
async function attach(p){const data=await p.evaluate(()=>{const c=document.createElement('canvas');c.width=40;c.height=30;const ctx=c.getContext('2d');ctx.fillStyle='#33aa55';ctx.fillRect(0,0,40,30);return c.toDataURL('image/png').split(',')[1];});await p.locator('#import-photo').setInputFiles({name:'sintetica.png',mimeType:'image/png',buffer:Buffer.from(data,'base64')});await p.waitForFunction(()=>document.querySelectorAll('#photos img').length===1);}
async function mapTab(p){await p.locator('[data-tab=map]').click();}
try{
 let p=await context.newPage();hooks(p);await p.goto(url);
 await p.waitForFunction(()=>document.querySelector('#area').options.length>=1);
 assert.equal(await p.locator('#google-login').isDisabled(),true);
 await p.locator('#local-enter').click();
 await p.waitForFunction(()=>window.L&&navigator.serviceWorker.controller&&document.querySelector('#offline').textContent.includes('pronta'),{},{timeout:60000});
 await context.setOffline(true);await p.waitForFunction(()=>!navigator.onLine);
 await p.locator('#photo').click();await p.waitForFunction(()=>document.querySelector('#video').videoWidth>0);
 await p.locator('#shutter').click();await p.waitForFunction(()=>document.querySelector('#location-info').textContent.includes('GPS da captura'));
 await p.locator('#title').fill('Teste A — GPS');await p.locator('#queue').click();await p.waitForFunction(()=>document.querySelector('#outbox-list').textContent.includes('Teste A'));
 await mapTab(p);await p.locator('#polygon').click();
 const map=p.locator('#map');
 for(const pos of [{x:100,y:95},{x:170,y:125},{x:130,y:190}])await map.click({position:pos});
 await p.locator('#finish-polygon').click();await p.waitForFunction(()=>document.querySelector('#location-info').textContent.includes('Área desenhada'));
 await p.locator('#title').fill('Teste B — área');await attach(p);await p.locator('#save').click();await p.waitForFunction(()=>document.querySelector('#stories-list').textContent.includes('Teste B'));
 await mapTab(p);await p.locator('#new-story').click();await p.locator('#title').fill('Teste C — sem coordenadas');await attach(p);await p.locator('#save').click();await p.waitForFunction(()=>document.querySelector('#stories-list').textContent.includes('Teste C'));
 await mapTab(p);await p.locator('#new-story').click();await p.locator('#title').fill('Rascunho extra');await attach(p);await p.locator('#new-area').click();await p.waitForFunction(()=>document.querySelector('#area-title').textContent==='Área fictícia B');
 const before=await snapshot(p);assert.equal(before.length,4);assert.equal(before.filter(r=>!r.isDraft).length,3);assert.ok(before.every(r=>r.photos.length===1&&r.photos[0].size>0&&r.photos[0].type==='image/jpeg'));const a=before.find(r=>r.title.startsWith('Teste A')),b=before.find(r=>r.title.startsWith('Teste B')),c=before.find(r=>r.title.startsWith('Teste C'));assert.deepEqual(a.geometry,{type:'Point',coordinates:[.004,.003]});assert.equal(a.accuracy,42);assert.equal(b.geometry.type,'Polygon');assert.equal(c.geometry,null);assert.equal(a.status,'pending');
 await p.close();p=await context.newPage();hooks(p);await p.goto(url);await p.waitForFunction(()=>window.L&&document.querySelector('#area').options.length===2);await p.locator('[data-tab=outbox]').click();await p.waitForFunction(()=>document.querySelector('#outbox-list').textContent.includes('Rascunho extra'));
 assert.deepEqual(await snapshot(p),before);
 await context.setOffline(false);await p.waitForFunction(()=>navigator.onLine);await p.reload();await p.waitForFunction(()=>document.querySelector('#area').options.length===2);assert.deepEqual(await snapshot(p),before);
 assert.equal(new Set(before.map(x=>x.id)).size,4);assert.deepEqual(errors,[]);
 await mapTab(p);await p.locator('#public-map').click();
 await p.waitForFunction(()=>document.querySelector('#area-title').textContent==='Mapa público de referência');
 await p.waitForFunction(()=>Array.from(document.querySelectorAll('img.leaflet-tile')).some(img=>img.src.startsWith('https://tile.openstreetmap.org/')));
 await p.locator('#toggle-basemap').click();
 await p.waitForFunction(()=>!document.querySelector('img.leaflet-tile'));
 console.log('PASS: tela de entrada, mapa real sob consentimento, solicitações OSM e remoção da camada.');
 console.log('PASS: 3 histórias com fotos, GPS fictício, polígono, sem coordenada, rascunho, troca de área, reabertura offline, reconexão sem duplicatas locais. Nenhum teste de servidor ou celular real.');
}finally{await browser.close();server.close();}
