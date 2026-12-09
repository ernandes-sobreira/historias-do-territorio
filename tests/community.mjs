// Teste de ponta a ponta da comunidade, com o cliente real do aplicativo contra os
// emuladores locais de Authentication e Firestore (regras de firestore/firestore.rules).
// Quatro contas fictícias, duas comunidades. Nada toca a produção.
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
async function open(name,hash=''){
 const context=await browser.newContext({viewport:{width:430,height:850}});
 const p=await context.newPage();
 p.on('pageerror',e=>errors.push(name+': '+e.message));
 p.on('console',m=>{if(['error','warning'].includes(m.type()))logs.push(name+' ['+m.type()+'] '+m.text().slice(0,400));});pages.push([name,p]);
 p.on('dialog',d=>d.type()==='prompt'?d.accept('Área real de teste'):d.accept());
 await p.goto(url+hash);
 await p.waitForFunction(()=>typeof window.__htTestLogin==='function');
 const uid=await p.evaluate(n=>window.__htTestLogin(n.toLowerCase(),n),name);
 await p.locator('[data-tab=community]').click();
 await p.waitForFunction(()=>document.querySelector('#community-root').textContent.includes('Conectado como'));
 return {p,context,uid,name};
}
const tab=(u,t)=>u.p.locator('[data-tab='+t+']').click();
async function joinWith(u,link){if(link)await u.p.locator('#invite-input').fill(link);await u.p.getByRole('button',{name:'Entrar na comunidade'}).click();await u.p.waitForFunction(()=>!!document.querySelector('#community-feed'));}
async function lastLink(u,previous){await u.p.waitForFunction(prev=>{const i=document.querySelector('.invite-link');return i&&i.value&&i.value!==prev;},previous||'');return u.p.locator('.invite-link').inputValue();}
const denied=(u,body,arg)=>u.p.evaluate(async([src,a])=>{const {fs,db}=window.__htTest;try{await (new Function('fs','db','a','return ('+src+')(fs,db,a)'))(fs,db,a);return 'allowed';}catch(e){return e.code||String(e);}},[body.toString(),arg]);
async function jpegWithExif(p){
 const b64=await p.evaluate(()=>{const c=document.createElement('canvas');c.width=320;c.height=240;const x=c.getContext('2d');x.fillStyle='#33aa55';x.fillRect(0,0,320,240);return c.toDataURL('image/jpeg',.9).split(',')[1];});
 const jpg=Buffer.from(b64,'base64');
 const payload=Buffer.concat([Buffer.from('Exif\0\0','latin1'),Buffer.from([0x49,0x49,0x2A,0,8,0,0,0,0,0,0,0,0,0]),Buffer.from('GPS-TESTE lat=-16.0712 lng=-57.6834','latin1')]);
 const len=payload.length+2;
 return Buffer.concat([Buffer.from([0xFF,0xD8,0xFF,0xE1,len>>8,len&255]),payload,jpg.subarray(2)]);
}
async function story(u,{title,privacy,pos}){
 const p=u.p;await tab(u,'map');
 if(pos){await p.locator('#point').click();await p.locator('#map').click({position:pos});await p.waitForFunction(()=>document.querySelector('#location-info').textContent.startsWith('Ponto:'));}
 else await p.locator('#new-story').click();
 await p.locator('#title').fill(title);await p.locator('#privacy').selectOption(privacy);
 const before=await p.locator('#photos img').count();
 await p.locator('#import-photo').setInputFiles({name:'com-gps.jpg',mimeType:'image/jpeg',buffer:await jpegWithExif(p)});
 await p.waitForFunction(n=>document.querySelectorAll('#photos img').length===n+1,before);
 await p.locator('#save').click();
 await p.waitForFunction(t=>document.querySelector('#stories-list').textContent.includes(t),title);
}
const card=(u,title)=>u.p.locator('#outbox-list article',{hasText:title});
async function send(u,title,community,again=false){
 await tab(u,'outbox');
 await card(u,title).getByRole('button',{name:(again?'Enviar atualização para ':'Enviar para ')+community}).click();
 await u.p.waitForFunction(([t,c])=>Array.from(document.querySelectorAll('#outbox-list article')).some(a=>a.textContent.includes(t)&&a.querySelector('.pill').textContent.includes('Confirmada · '+c))&&document.querySelector('#status').textContent.includes('enviada'),[title,community]);
}
const local=u=>u.p.evaluate(()=>new Promise((res,rej)=>{const q=indexedDB.open('historias-do-territorio-local-v1',1);q.onerror=()=>rej(q.error);q.onsuccess=()=>{const db=q.result;const g=db.transaction('records').objectStore('records').getAll();g.onsuccess=()=>{db.close();res(g.result.map(r=>({id:r.id,title:r.title,geometry:r.geometry,privacy:r.privacy,status:r.status,areaId:r.areaId,photos:r.photos.length})));};};}));
const cell=v=>Math.floor(Math.round(v*1e6)/10000);

try{
 // ---- Coordenação cria duas comunidades ----
 const prof=await open('Prof');
 assert.equal(await prof.p.locator('#community-create').count(),0);ok('conta comum não vê a criação de comunidades');
 assert.equal(await denied(prof,(fs,db)=>fs.setDoc(fs.doc(db,'communities','x1'),{name:'X',description:'',categories:[],createdBy:'x',createdAt:fs.serverTimestamp(),bootstrapOpen:true})),'permission-denied');ok('conta comum não cria comunidade direto no banco');
 await fetch(REST+'platformAdmins/'+prof.uid,{method:'PATCH',headers:owner,body:JSON.stringify({fields:{}})});
 await prof.p.reload();await tab(prof,'community');await prof.p.waitForFunction(()=>!!document.querySelector('#community-create'));
 await prof.p.locator('#community-create summary').click();await prof.p.locator('#community-name').fill('Aldeia A');await prof.p.getByRole('button',{name:'Criar comunidade e gerar convite'}).click();
 const linkA=await lastLink(prof);
 await prof.p.locator('#community-create summary').click();await prof.p.locator('#community-name').fill('Aldeia B');await prof.p.getByRole('button',{name:'Criar comunidade e gerar convite'}).click();
 const linkB=await lastLink(prof,linkA);
 const cidA=/#convite=([^.]+)\./.exec(linkA)[1],cidB=/#convite=([^.]+)\./.exec(linkB)[1];
 assert.notEqual(cidA,cidB);ok('coordenação cria duas comunidades e recebe convites de administrador');
 const stored=(await adminList('communities/'+cidA+'/invites'))[0];
 assert.match(stored.name.split('/').pop(),/^[0-9a-f]{64}$/);assert.ok(!JSON.stringify(stored).includes(linkA.split('.').pop()));ok('o banco guarda só o hash do convite, nunca o código');

 // ---- Alice administra A; Bob entra por link; Dave administra B ----
 const alice=await open('Alice');await joinWith(alice,linkA);
 await alice.p.waitForFunction(()=>!!document.querySelector('#community-admin'));ok('Alice entra em A como administradora pelo convite');
 await alice.p.locator('#community-admin summary').click();await alice.p.getByRole('button',{name:'Criar convite de membro'}).click();
 const linkBob=await lastLink(alice);
 const bob=await open('Bob','#'+linkBob.split('#')[1]);
 assert.ok((await bob.p.locator('#invite-input').inputValue()).length>20);
 await joinWith(bob);assert.equal(await bob.p.locator('#community-admin').count(),0);ok('Bob entra em A como membro pelo link e não vê a administração');
 const dave=await open('Dave');await joinWith(dave,linkB);ok('Dave entra em B como administrador');
 const carol=await open('Carol');await carol.p.locator('#invite-input').fill(linkBob);await carol.p.getByRole('button',{name:'Entrar na comunidade'}).click();
 await carol.p.waitForFunction(()=>document.querySelector('#status').textContent.includes('não vale mais'));
 assert.equal(await adminGet('communities/'+cidA+'/members/'+carol.uid),null);ok('convite já usado não serve para outra pessoa');

 // ---- Elevação de privilégio pelo cliente real ----
 assert.equal(await denied(bob,(fs,db,a)=>fs.updateDoc(fs.doc(db,'communities',a.c,'members',a.u),{role:'admin'}),{c:cidA,u:bob.uid}),'permission-denied');
 assert.equal(await denied(bob,(fs,db,a)=>fs.setDoc(fs.doc(db,'communities',a.c,'invites','a'.repeat(64)),{role:'admin',createdBy:a.u,createdAt:fs.serverTimestamp(),expiresAt:fs.Timestamp.fromMillis(Date.now()+3600000),usedBy:null,usedAt:null}),{c:cidA,u:bob.uid}),'permission-denied');
 assert.equal(await denied(bob,(fs,db,a)=>fs.updateDoc(fs.doc(db,'communities',a.c),{name:'hack'}),{c:cidA}),'permission-denied');
 assert.equal(await denied(bob,(fs,db,a)=>fs.setDoc(fs.doc(db,'platformAdmins',a.u),{a:1}),{u:bob.uid}),'permission-denied');ok('membro comum não se promove, não cria convite, não edita a comunidade');

 // ---- Registro de treino não é enviado ----
 await bob.p.waitForFunction(()=>window.L&&document.querySelector('#area').options.length>=1);
 await story(bob,{title:'Treino fictício',privacy:'exact',pos:{x:150,y:150}});
 await tab(bob,'outbox');assert.ok((await card(bob,'Treino fictício').textContent()).includes('não são enviados'));assert.equal(await card(bob,'Treino fictício').getByRole('button',{name:/Enviar/}).count(),0);ok('registro do mapa de treino não tem botão de envio');

 // ---- Três níveis de localização ----
 await bob.p.locator('#new-area').click();await bob.p.waitForFunction(()=>document.querySelector('#area-title').textContent==='Área real de teste');
 await story(bob,{title:'História aproximada',privacy:'approx',pos:{x:210,y:160}});
 await story(bob,{title:'História oculta',privacy:'hidden',pos:{x:120,y:210}});
 await story(bob,{title:'História exata',privacy:'exact',pos:{x:260,y:120}});
 const mine=await local(bob);const rec=t=>mine.find(r=>r.title===t);
 assert.equal((await adminList('communities/'+cidA+'/posts')).length,0);ok('salvar no celular não envia nada ao servidor');
 await send(bob,'História aproximada','Aldeia A');await send(bob,'História oculta','Aldeia A');await send(bob,'História exata','Aldeia A');

 const a=rec('História aproximada'),[lng,lat]=a.geometry.coordinates;
 const docA=await adminGet('communities/'+cidA+'/posts/'+a.id),locA=docA.fields.location.mapValue.fields;
 assert.deepEqual(Object.keys(locA).sort(),['x0','x1','y0','y1']);
 for(const k of ['x0','y0','x1','y1'])assert.ok('integerValue' in locA[k],k+' deve ser inteiro');
 assert.deepEqual([locA.x0,locA.y0,locA.x1,locA.y1].map(v=>Number(v.integerValue)),[cell(lng),cell(lat),cell(lng)+1,cell(lat)+1]);
 const rawA=JSON.stringify(docA);assert.ok(!rawA.includes('doubleValue'));assert.ok(!rawA.includes(String(lng).slice(0,8))&&!rawA.includes(String(lat).slice(0,8)));
 assert.deepEqual(Object.keys(docA.fields).sort(),['authorId','authorName','category','createdAt','description','location','photoCount','privacy','title','updatedAt']);
 ok('aproximada: servidor recebe só índices inteiros da célula de 0,01 grau que contém o ponto; coordenada exata ausente');
 const h=rec('História oculta');assert.equal(h.geometry.type,'Point');
 const docH=await adminGet('communities/'+cidA+'/posts/'+h.id);assert.ok('nullValue' in docH.fields.location);assert.equal(docH.fields.privacy.stringValue,'hidden');assert.ok(!JSON.stringify(docH).includes('doubleValue'));
 ok('oculta: o ponto marcado no aparelho não vai ao servidor (location nula)');
 const e=rec('História exata'),docE=await adminGet('communities/'+cidA+'/posts/'+e.id),locE=docE.fields.location.mapValue.fields;
 assert.equal(locE.kind.stringValue,'point');assert.ok(Math.abs(Number(locE.lat.doubleValue??locE.lat.integerValue)-e.geometry.coordinates[1])<1e-9);ok('exata: servidor recebe o ponto escolhido');

 // ---- Fotografias ----
 const photos=await adminList('communities/'+cidA+'/posts/'+a.id+'/photos');assert.equal(photos.length,1);
 const bytes=Buffer.from(photos[0].fields.data.bytesValue,'base64'),txt=bytes.toString('latin1');
 assert.equal(bytes[0],0xFF);assert.equal(bytes[1],0xD8);assert.ok(!txt.includes('Exif')&&!txt.includes('GPS-TESTE'));
 assert.deepEqual(Object.keys(photos[0].fields).sort(),['authorId','createdAt','data','mime']);assert.ok(!JSON.stringify(photos[0]).includes('http'));
 ok('foto enviada como bytes JPEG, sem EXIF/GPS e sem URL');

 // ---- Reenvio idempotente ----
 await send(bob,'História aproximada','Aldeia A',true);
 assert.equal((await adminList('communities/'+cidA+'/posts')).length,3);assert.equal((await adminList('communities/'+cidA+'/posts/'+a.id+'/photos')).length,1);ok('reenvio não duplica história nem foto');
 assert.equal((await adminList('communities/'+cidA+'/posts')).filter(d=>d.name.includes(rec('Treino fictício').id)).length,0);

 // ---- Mural, comentário e joinha na mesma comunidade ----
 await tab(alice,'community');await alice.p.getByRole('button',{name:'Atualizar'}).click();
 await alice.p.waitForFunction(()=>['História aproximada','História oculta','História exata'].every(t=>document.querySelector('#community-feed')?.textContent.includes(t)));
 const post=alice.p.locator('#community-feed article',{hasText:'História aproximada'});
 assert.ok((await post.textContent()).includes('Área aproximada'));
 await post.getByRole('button',{name:'Abrir fotos e comentários'}).click();await post.locator('img').first().waitFor();
 await post.locator('input').fill('Que bonito');await post.getByRole('button',{name:'Comentar'}).click();await post.locator('.comment',{hasText:'Alice: Que bonito'}).waitFor();
 await post.getByRole('button',{name:'Dar joinha · 0'}).click();await post.getByRole('button',{name:'Retirar joinha · 1'}).waitFor();
 ok('Alice vê as histórias de Bob, abre a foto, comenta e dá joinha');
 await alice.p.getByRole('button',{name:'Ver no mapa'}).click();await alice.p.waitForFunction(()=>!document.querySelector('#map-panel').hidden);ok('mural desenhado no mapa sem erro');

 // ---- Isolamento: Dave (B) e Carol (sem comunidade) não alcançam A ----
 await tab(dave,'community');await dave.p.getByRole('button',{name:'Atualizar'}).click();
 await dave.p.waitForFunction(()=>document.querySelector('#community-feed').textContent.includes('Ainda não há histórias'));
 assert.ok(!(await dave.p.locator('#community-root').textContent()).includes('História'));
 const arg={c:cidA,p:a.id,f:photos[0].name.split('/').pop()};
 for(const u of [dave,carol,prof]){
  assert.equal(await denied(u,(fs,db,a)=>fs.getDocs(fs.collection(db,'communities',a.c,'posts')),arg),'permission-denied');
  assert.equal(await denied(u,(fs,db,a)=>fs.getDoc(fs.doc(db,'communities',a.c,'posts',a.p)),arg),'permission-denied');
  assert.equal(await denied(u,(fs,db,a)=>fs.getDoc(fs.doc(db,'communities',a.c,'posts',a.p,'photos',a.f)),arg),'permission-denied');
  assert.equal(await denied(u,(fs,db,a)=>fs.getDocs(fs.collection(db,'communities',a.c,'members')),arg),'permission-denied');
  assert.equal(await denied(u,(fs,db,a)=>fs.getDocs(fs.collection(db,'communities',a.c,'posts',a.p,'comments')),arg),'permission-denied');
  assert.equal(await denied(u,(fs,db,a)=>fs.updateDoc(fs.doc(db,'communities',a.c,'posts',a.p),{title:'x',updatedAt:fs.serverTimestamp()}),arg),'permission-denied');
  assert.equal(await denied(u,(fs,db,a)=>fs.deleteDoc(fs.doc(db,'communities',a.c,'posts',a.p)),arg),'permission-denied');
  assert.equal(await denied(u,(fs,db,a)=>fs.setDoc(fs.doc(db,'communities',a.c,'posts',a.p,'comments','z'),{authorId:'z',authorName:'z',text:'z',createdAt:fs.serverTimestamp()}),arg),'permission-denied');
  assert.equal(await denied(u,(fs,db)=>fs.getDocs(fs.collectionGroup(db,'posts'))),'permission-denied');
 }
 ok('Dave (outra comunidade), Carol (sem comunidade) e a coordenação não leem nem alteram nada de A');
 assert.equal(await denied(dave,(fs,db,a)=>fs.getDocs(fs.collection(db,'communities',a.c,'posts')),{c:cidB}),'allowed');ok('Dave continua lendo a própria comunidade B');

 // ---- Offline: registros locais preservados com sessão ativa ----
 await bob.p.waitForFunction(()=>navigator.serviceWorker.controller&&document.querySelector('#offline').textContent.includes('pronta'),{},{timeout:60000});
 const before=await local(bob);await bob.context.setOffline(true);await bob.p.reload();await bob.p.waitForFunction(()=>document.querySelector('#area').options.length>=2);
 assert.deepEqual(await local(bob),before);assert.equal(before.length,4);await bob.context.setOffline(false);await bob.p.reload();await bob.p.waitForFunction(()=>document.querySelector('#area').options.length>=2);assert.deepEqual(await local(bob),before);
 ok('recarregar sem rede e voltar: os 4 registros locais e suas geometrias originais continuam intactos');

 // ---- Revogação ----
 await tab(alice,'community');await alice.p.locator('#community-admin summary').click();await alice.p.getByRole('button',{name:'Ver membros'}).click();
 await alice.p.locator('#community-members .member',{hasText:'Bob'}).getByRole('button',{name:'Remover'}).click();
 await alice.p.waitForFunction(()=>!document.querySelector('#community-members').textContent.includes('Bob'));
 await bob.p.waitForFunction(()=>!!window.__htTest);
 assert.equal(await denied(bob,(fs,db,a)=>fs.getDocFromServer(fs.doc(db,'communities',a.c,'posts',a.p)),arg),'permission-denied');
 assert.equal(await denied(bob,(fs,db,a)=>fs.getDocFromServer(fs.doc(db,'communities',a.c,'posts',a.p,'photos',a.f)),arg),'permission-denied');
 ok('Bob removido pela administração perde o acesso às histórias e às próprias fotos no servidor');

 assert.deepEqual(errors,[]);ok('nenhum erro de página nas cinco sessões');
 console.log('\nRESULTADO: '+passed+' verificações aprovadas, 0 reprovadas');
}catch(e){for(const [n,p] of pages){try{console.log('ESTADO '+n+': '+await p.evaluate(()=>document.querySelector('#status').textContent+' | '+document.querySelector('#community-root').textContent.slice(0,300)));}catch{}}console.log(logs.slice(-25).join('\n'));throw e;}finally{await browser.close();server.close();}
