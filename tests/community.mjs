// Teste de ponta a ponta da comunidade, com o cliente real do aplicativo contra os
// emuladores locais de Authentication e Firestore (regras de firestore/firestore.rules).
// Contas fictícias no espaço único do aplicativo. Nada toca a produção.
// Execução (pasta firestore): npx firebase emulators:exec --only auth,firestore --project historias-do-territorio "node ../tests/community.mjs"
import {chromium} from 'playwright';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),prefix='/historias-do-territorio/';
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
const server=createServer(async(req,res)=>{try{const path=new URL(req.url,'http://localhost').pathname;if(!path.startsWith(prefix)){res.writeHead(404).end();return;}const file=resolve(root,path.slice(prefix.length)||'index.html');if(!file.startsWith(root+'/')){res.writeHead(403).end();return;}let body=await readFile(file);
 // Só neste teste: liga a publicação comunitária. O arquivo do repositório não muda.
 if(file.endsWith('firebase-config.js'))body=Buffer.from(body.toString('utf8').replace('enableCommunityPublishing = false','enableCommunityPublishing = true'));
 if(file.endsWith('firebase-config.js')&&!body.toString('utf8').includes('enableCommunityPublishing = true'))throw Error('chave da comunidade desligada');
 res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream'}).end(body);}catch{res.writeHead(404).end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port+prefix,url=base+'?emulator=1';
const REST='http://127.0.0.1:8085/v1/projects/historias-do-territorio/databases/(default)/documents/';
const owner={Authorization:'Bearer owner','Content-Type':'application/json'};
const adminGet=async path=>{const r=await fetch(REST+path,{headers:owner});return r.status===200?r.json():null;};
const adminList=async path=>((await (await fetch(REST+path+'?pageSize=100',{headers:owner})).json()).documents)||[];
const browser=await chromium.launch({headless:true});
const errors=[],logs=[],pages=[];let passed=0;
const ok=name=>{passed++;console.log('PASS  '+name);};
async function until(fn,ms=40000){const end=Date.now()+ms;for(;;){const v=await fn();if(v)return v;if(Date.now()>end)throw Error('Tempo esgotado: '+fn);await new Promise(r=>setTimeout(r,300));}}
const openDlg=async u=>{if(await u.p.evaluate(()=>document.getElementById('account-dialog').open))return;await u.p.waitForFunction(()=>document.getElementById('account').textContent!=='Entrar');await u.p.locator('#account').click();};
const closeDlg=u=>u.p.evaluate(()=>document.getElementById('account-dialog').close());
async function open(name,hash=''){
 const context=await browser.newContext({viewport:{width:430,height:850}});
 const p=await context.newPage();
 p.on('pageerror',e=>errors.push(name+': '+e.message));
 p.on('console',m=>{if(['error','warning'].includes(m.type()))logs.push(name+' ['+m.type()+'] '+m.text().slice(0,400));});pages.push([name,p]);
 p.on('dialog',d=>d.accept());
 await p.goto(url+hash);
 await p.waitForFunction(()=>typeof window.__htTestLogin==='function');
 const uid=await p.evaluate(n=>window.__htTestLogin(n.toLowerCase(),n),name);
 const u={p,context,uid,name};await openDlg(u);
 await p.waitForFunction(()=>document.querySelector('#community-root').textContent.includes('Conectado como'));
 return u;
}
const tab=async(u,t)=>{await closeDlg(u);await u.p.locator('[data-tab='+t+']').click();};
const denied=(u,body,arg)=>u.p.evaluate(async([src,a])=>{const {fs,db}=window.__htTest;try{await (new Function('fs','db','a','return ('+src+')(fs,db,a)'))(fs,db,a);return 'allowed';}catch(e){return e.code||String(e);}},[body.toString(),arg]);
async function jpegWithExif(p){
 const b64=await p.evaluate(()=>{const c=document.createElement('canvas');c.width=320;c.height=240;const x=c.getContext('2d');x.fillStyle='#f26a1b';x.fillRect(0,0,320,240);return c.toDataURL('image/jpeg',.9).split(',')[1];});
 const jpg=Buffer.from(b64,'base64');
 const payload=Buffer.concat([Buffer.from('Exif\0\0','latin1'),Buffer.from([0x49,0x49,0x2A,0,8,0,0,0,0,0,0,0,0,0]),Buffer.from('GPS-TESTE lat=-16.0712 lng=-57.6834','latin1')]);
 const len=payload.length+2;
 return Buffer.concat([Buffer.from([0xFF,0xD8,0xFF,0xE1,len>>8,len&255]),payload,jpg.subarray(2)]);
}
const local=u=>u.p.evaluate(()=>new Promise((res,rej)=>{const q=indexedDB.open('historias-do-territorio-local-v1',1);q.onerror=()=>rej(q.error);q.onsuccess=()=>{const db=q.result;const g=db.transaction('records').objectStore('records').getAll();g.onsuccess=()=>{db.close();res(g.result.filter(r=>!r.isDraft).map(r=>({id:r.id,title:r.title,geometry:r.geometry,privacy:r.privacy,status:r.status,photos:r.photos.length})).sort((a,b)=>a.id.localeCompare(b.id)));};};}));
const statusOf=async(u,title)=>(await local(u)).find(r=>r.title===title)?.status;
// Postar como no aplicativo: foto, o que é, onde é, publicar.
async function story(u,{title,privacy,pos,expect='confirmed',label}){
 const p=u.p;await tab(u,'post');
 await p.locator('#photo-input').setInputFiles({name:'com-gps.jpg',mimeType:'image/jpeg',buffer:await jpegWithExif(p)});
 await p.waitForFunction(()=>document.querySelectorAll('#photos img').length===1);
 await p.locator('#caption').fill(title);await p.locator('#privacy').selectOption(privacy);
 await p.locator('#pick-map').click({position:pos});await p.waitForFunction(()=>document.querySelector('#location-info').textContent.includes('no mapa'));
 if(label)assert.equal(await p.locator('#publish').textContent(),label);
 await p.locator('#publish').click();
 await until(async()=>(await statusOf(u,title))===expect);
}
const cell=v=>Math.floor(Math.round(v*1e6)/10000);

const G='communities/geral';
try{
 // O espaço único existe em produção; aqui é semeado no emulador.
 await fetch(REST+G,{method:'PATCH',headers:owner,body:JSON.stringify({fields:{name:{stringValue:'Histórias do Território'},description:{stringValue:''},categories:{arrayValue:{values:['Roça','Água','Caminho','Plantas','Memória','Outros'].map(v=>({stringValue:v}))}},createdBy:{stringValue:'seed'},bootstrapOpen:{booleanValue:false}}})});
 assert.equal((await fetch(REST+G+'/posts')).status,403);ok('sem login, ninguém lê as histórias');

 // ---- Entrar com a conta já coloca a pessoa dentro, como membro comum ----
 const bob=await open('Bob');
 await until(async()=>!!(await adminGet(G+'/members/'+bob.uid)));
 assert.equal((await adminGet(G+'/members/'+bob.uid)).fields.role.stringValue,'member');
 const panel=await bob.p.locator('#community-root').textContent();assert.ok(panel.includes('todas as pessoas'));assert.equal(await bob.p.locator('#invite-input').count(),0);
 assert.equal(await bob.p.locator('#account').textContent(),'Bob');
 ok('Bob entra com a conta e já participa, sem convite e sem criar nada; o botão do alto mostra o nome dele');
 const alice=await open('Alice');await until(async()=>!!(await adminGet(G+'/members/'+alice.uid)));
 assert.equal(await denied(bob,(fs,db,a)=>fs.updateDoc(fs.doc(db,'communities','geral','members',a.u),{role:'admin'}),{u:bob.uid}),'permission-denied');
 assert.equal(await denied(bob,(fs,db)=>fs.updateDoc(fs.doc(db,'communities','geral'),{name:'hack'})),'permission-denied');
 assert.equal(await denied(bob,(fs,db,a)=>fs.deleteDoc(fs.doc(db,'communities','geral','members',a.u)),{u:alice.uid}),'permission-denied');
 assert.equal(await denied(bob,(fs,db,a)=>fs.setDoc(fs.doc(db,'platformAdmins',a.u),{a:1}),{u:bob.uid}),'permission-denied');
 ok('membro comum não vira administrador, não edita o espaço e não remove ninguém');

 // ---- Postar com os três níveis de localização ----
 await story(bob,{title:'História aproximada',privacy:'approx',pos:{x:210,y:120},label:'Publicar'});
 assert.ok((await bob.p.locator('#publish-note').textContent()).includes('Todas as pessoas'));
 await story(bob,{title:'História oculta',privacy:'hidden',pos:{x:120,y:170}});
 await story(bob,{title:'História exata',privacy:'exact',pos:{x:260,y:90}});
 const mine=await local(bob);const rec=t=>mine.find(r=>r.title===t);
 assert.equal((await adminList(G+'/posts')).length,3);ok('Bob posta três histórias em um passo cada: foto, o que é, onde é, publicar');

 const a=rec('História aproximada'),[lng,lat]=a.geometry.coordinates;
 const docA=await adminGet(G+'/posts/'+a.id),locA=docA.fields.location.mapValue.fields;
 assert.deepEqual(Object.keys(locA).sort(),['x0','x1','y0','y1']);
 for(const k of ['x0','y0','x1','y1'])assert.ok('integerValue' in locA[k],k+' deve ser inteiro');
 assert.deepEqual([locA.x0,locA.y0,locA.x1,locA.y1].map(v=>Number(v.integerValue)),[cell(lng),cell(lat),cell(lng)+1,cell(lat)+1]);
 const rawA=JSON.stringify(docA);assert.ok(!rawA.includes('doubleValue'));assert.ok(!rawA.includes(String(lng).slice(0,8))&&!rawA.includes(String(lat).slice(0,8)));
 ok('aproximada: servidor recebe só índices inteiros da célula de 0,01 grau que contém o ponto; coordenada exata ausente');
 const h=rec('História oculta');assert.equal(h.geometry.type,'Point');
 const docH=await adminGet(G+'/posts/'+h.id);assert.ok('nullValue' in docH.fields.location);assert.ok(!JSON.stringify(docH).includes('doubleValue'));
 ok('oculta: o ponto marcado no aparelho não vai ao servidor');
 const e=rec('História exata'),locE=(await adminGet(G+'/posts/'+e.id)).fields.location.mapValue.fields;
 assert.equal(locE.kind.stringValue,'point');assert.ok(Math.abs(Number(locE.lat.doubleValue??locE.lat.integerValue)-e.geometry.coordinates[1])<1e-9);ok('exata: servidor recebe o ponto escolhido');
 const photos=await adminList(G+'/posts/'+a.id+'/photos');assert.equal(photos.length,1);
 const bytes=Buffer.from(photos[0].fields.data.bytesValue,'base64'),txt=bytes.toString('latin1');
 assert.equal(bytes[0],0xFF);assert.equal(bytes[1],0xD8);assert.ok(!txt.includes('Exif')&&!txt.includes('GPS-TESTE'));assert.ok(!JSON.stringify(photos[0]).includes('http'));
 ok('foto enviada como bytes JPEG, sem EXIF/GPS e sem URL');

 // ---- Só a foto, sem texto e sem lugar ----
 await tab(bob,'post');await bob.p.locator('#photo-input').setInputFiles({name:'so-foto.jpg',mimeType:'image/jpeg',buffer:await jpegWithExif(bob.p)});
 await bob.p.waitForFunction(()=>document.querySelectorAll('#photos img').length===1);await bob.p.locator('#publish').click();
 await until(async()=>(await adminList(G+'/posts')).length===4);
 const only=(await adminList(G+'/posts')).find(d=>d.fields.description.stringValue==='');
 assert.equal(only.fields.photoCount.integerValue,'1');assert.ok('nullValue' in only.fields.location);
 await until(async()=>(await adminList(G+'/posts/'+only.name.split('/').pop()+'/photos')).length===1);
 await until(()=>bob.p.evaluate(id=>!!document.querySelector('#feed article[data-id="'+id+'"] img'),only.name.split('/').pop()));
 await fetch(REST+G+'/posts/'+only.name.split('/').pop()+'/photos/'+(await adminList(G+'/posts/'+only.name.split('/').pop()+'/photos'))[0].name.split('/').pop(),{method:'DELETE',headers:owner});
 await fetch(REST+G+'/posts/'+only.name.split('/').pop(),{method:'DELETE',headers:owner});
 await bob.p.evaluate(()=>new Promise(res=>{const q=indexedDB.open('historias-do-territorio-local-v1',1);q.onsuccess=()=>{const t=q.result.transaction('records','readwrite'),st=t.objectStore('records'),g=st.getAll();g.onsuccess=()=>{for(const r of g.result)if(!r.isDraft&&!r.description)st.delete(r.id);};t.oncomplete=()=>res();};}));await bob.p.reload();await bob.p.waitForFunction(()=>!document.querySelector('#workspace-main').hidden);
 ok('dá para publicar só a foto, sem texto e sem lugar, e ela aparece na história logo depois de publicar');

 // ---- Sem internet: fila, envio ao voltar, sem duplicar ----
 await bob.context.setOffline(true);await bob.p.waitForFunction(()=>!navigator.onLine);
 await story(bob,{title:'História sem internet',privacy:'approx',pos:{x:180,y:150},expect:'pending'});
 await bob.p.waitForFunction(()=>document.querySelector('#feed').textContent.includes('Aguardando envio'));
 assert.equal((await adminList(G+'/posts')).length,3);
 await bob.context.setOffline(false);await until(async()=>(await statusOf(bob,'História sem internet'))==='confirmed',90000);
 const off=(await local(bob)).find(r=>r.title==='História sem internet');
 assert.equal((await adminList(G+'/posts')).length,4);ok('história feita sem internet fica na fila e é publicada quando a rede volta');
 await bob.p.evaluate(id=>new Promise((res,rej)=>{const q=indexedDB.open('historias-do-territorio-local-v1',1);q.onsuccess=()=>{const db=q.result,t=db.transaction('records','readwrite'),st=t.objectStore('records'),g=st.get(id);g.onsuccess=()=>{const r=g.result;r.status='pending';delete r.sentPhotos;st.put(r);};t.oncomplete=()=>{db.close();res();};t.onerror=()=>rej(t.error);};}),off.id);
 await bob.p.reload();await until(async()=>(await statusOf(bob,'História sem internet'))==='confirmed',90000);
 assert.equal((await adminList(G+'/posts')).length,4);assert.equal((await adminList(G+'/posts/'+off.id+'/photos')).length,1);ok('reenvio depois de uma queda não duplica história nem foto');

 // ---- Outra pessoa vê, comenta, dá joinha; mapa de calor ----
 await tab(alice,'feed');await alice.p.getByRole('button',{name:'Atualizar'}).click();
 await alice.p.waitForFunction(()=>['História aproximada','História oculta','História exata','História sem internet'].every(t=>document.querySelector('#feed').textContent.includes(t)));
 const post=alice.p.locator('#feed article',{hasText:'História aproximada'});await post.scrollIntoViewIfNeeded();
 assert.ok((await post.textContent()).includes('Região aproximada'));assert.ok((await alice.p.locator('#feed article',{hasText:'História oculta'}).textContent()).includes('Lugar não mostrado'));
 await post.locator('img').first().waitFor();
 await post.getByRole('button',{name:'Comentar'}).click();await post.locator('input').fill('Que bonito');await post.getByRole('button',{name:'Enviar'}).click();await post.locator('.comment',{hasText:'Alice: Que bonito'}).waitFor();
 await post.getByRole('button',{name:'Que bonito, 0'}).click();await post.getByRole('button',{name:'Que bonito, 1'}).waitFor();
 assert.ok(await alice.p.evaluate(()=>document.querySelectorAll('.burst.up i').length)>=10);
 await post.getByRole('button',{name:'Preocupa, 0'}).click();await post.getByRole('button',{name:'Preocupa, 1'}).waitFor();await post.getByRole('button',{name:'Que bonito, 0'}).waitFor();
 assert.ok(await alice.p.evaluate(()=>document.querySelectorAll('.burst.down i').length)>=10);
 const liked=await adminList(G+'/posts/'+a.id+'/likes');assert.equal(liked.length,1);assert.equal(liked[0].fields.kind.stringValue,'preocupa');
 assert.equal(await post.getByRole('button',{name:'Apagar'}).count(),0);
 ok('Alice vê a foto de Bob, comenta e reage; a tela se enche da reação (boas sobem, não tão boas descem) e vale uma reação por pessoa');
 await tab(alice,'map');await alice.p.waitForFunction(()=>Array.from(document.querySelectorAll('#map img.leaflet-tile')).some(i=>i.src.startsWith('https://tile.openstreetmap.org/')));
 assert.equal(await alice.p.evaluate(()=>document.querySelectorAll('.leaflet-heat-pane path').length),3);
 assert.equal(await alice.p.locator('#hello').textContent(),'Olá, Alice!');await alice.p.waitForFunction(()=>document.querySelectorAll('#recent .tile img[src]').length===4);assert.ok((await alice.p.locator('#stats').textContent()).includes('4histórias'));
 ok('mapa real com três manchas: a história com lugar oculto não aparece no mapa');
 const arg={p:a.id};
 assert.equal(await denied(alice,(fs,db,a)=>fs.updateDoc(fs.doc(db,'communities','geral','posts',a.p),{title:'x',updatedAt:fs.serverTimestamp()}),arg),'permission-denied');
 assert.equal(await denied(alice,(fs,db,a)=>fs.deleteDoc(fs.doc(db,'communities','geral','posts',a.p)),arg),'permission-denied');
 assert.equal(await denied(alice,(fs,db,a)=>fs.setDoc(fs.doc(db,'communities','geral','posts',a.p,'photos','z'),{authorId:'z',mime:'image/jpeg',data:fs.Bytes.fromUint8Array(new Uint8Array(4)),createdAt:fs.serverTimestamp()}),arg),'permission-denied');
 ok('uma pessoa não altera, não apaga e não troca a foto da história de outra');

 // ---- Offline: registros locais preservados ----
 await bob.p.waitForFunction(()=>navigator.serviceWorker.controller&&document.querySelector('#offline').textContent.includes('Pronto'),{},{timeout:60000});
 const before=await local(bob);await bob.context.setOffline(true);await bob.p.reload();await bob.p.waitForFunction(()=>!document.querySelector('#workspace-main').hidden&&document.querySelector('#feed-title').textContent.length>0);
 assert.deepEqual(await local(bob),before);assert.equal(before.length,4);await tab(bob,'feed');await bob.p.waitForFunction(()=>document.querySelector('#feed').textContent.includes('História aproximada'));await bob.context.setOffline(false);await bob.p.reload();await bob.p.waitForFunction(()=>!document.querySelector('#workspace-main').hidden);assert.deepEqual(await local(bob),before);
 ok('recarregar sem internet e voltar: as 4 histórias locais continuam intactas e visíveis');

 // ---- Moderação: quem administra apaga uma história ----
 await fetch(REST+G+'/members/'+alice.uid+'?updateMask.fieldPaths=role',{method:'PATCH',headers:owner,body:JSON.stringify({fields:{role:{stringValue:'admin'}}})});
 await alice.p.reload();await alice.p.waitForFunction(()=>!document.querySelector('#workspace-main').hidden);await tab(alice,'feed');
 const bad=alice.p.locator('#feed article',{hasText:'História exata'});await bad.getByRole('button',{name:'Apagar'}).click();
 await until(async()=>(await adminList(G+'/posts')).length===3);ok('administração apaga uma história de outra pessoa');

 assert.deepEqual(errors,[]);ok('nenhum erro de página');
 console.log('\nRESULTADO: '+passed+' verificações aprovadas, 0 reprovadas');
}catch(e){for(const [n,p] of pages){try{console.log('ESTADO '+n+': '+await p.evaluate(()=>document.querySelector('#status').textContent+' | '+document.querySelector('#community-root').textContent.slice(0,200)+' | '+document.querySelector('#feed').textContent.slice(0,300)));}catch{}}console.log(logs.slice(-25).join('\n'));throw e;}finally{await browser.close();server.close();}
