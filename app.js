// Histórias do Território: postar uma foto, dizer o que é e onde é.
// Tudo é gravado primeiro no aparelho (IndexedDB). Só vai para a comunidade o que a
// pessoa publicou estando conectada a ela, e a localização sai no nível escolhido.
import {readAll,write,remove,uuid,cleanPhoto,locationToGeoJSON} from './store.js';
import {initEntry} from './firebase-auth.js';
import * as com from './community.js';

const $=id=>document.getElementById(id);
const DEFAULTS=['Roça','Água','Caminho','Plantas','Memória','Outros'];
const VIEW_KEY='ht-map-view-v1',BRAZIL={center:[-14.2,-53.5],zoom:4};
let records=[],draft=null,map=null,pickMap=null,heat=null,dots=null,heatRenderer=null,pin=null,tab='map',busy=false,sending=false,writes=Promise.resolve(),localUrls={draft:[],feed:[],home:[]},observer=null,fitted=false;

const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
function button(text,fn,cls='secondary small'){const b=el('button',text,cls);b.type='button';b.addEventListener('click',()=>Promise.resolve().then(fn).catch(fail));return b;}
let sayTimer=null;
const say=s=>{$('status').textContent=s;clearTimeout(sayTimer);if(s)sayTimer=setTimeout(()=>{$('status').textContent='';},7000);};
function fail(e){console.error(e);say('Não foi possível concluir: '+(e?.message||String(e)));}
function persist(r){const snapshot=structuredClone(r);const next=writes.catch(()=>{}).then(()=>write('records',snapshot));writes=next;return next;}
const visible=()=>records.filter(r=>!r.isDraft&&r.areaId!=='practice');
const cats=()=>com.categories()||DEFAULTS;

// ---------- Rascunho único, guardado no aparelho ----------
function newDraft(){return {id:uuid(),v:2,isDraft:true,title:'',description:'',category:'',photos:[],geometry:null,accuracy:null,locationSource:null,privacy:'approx',status:'local',target:null,createdAt:new Date().toISOString()};}
function saveDraft(){if(!records.includes(draft))records.push(draft);return persist(draft);}

// ---------- Mapas (sempre o mapa real) ----------
function tiles(){return L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxNativeZoom:19,maxZoom:20,crossOrigin:true,attribution:'© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'});}
function savedView(){try{const v=JSON.parse(localStorage.getItem(VIEW_KEY));if(Array.isArray(v?.center)&&Number.isFinite(v.zoom)){fitted=true;return v;}}catch{}return BRAZIL;}
function initMaps(){
 if(!window.L){$('map').hidden=true;$('pick-map').hidden=true;$('map-unavailable').hidden=false;$('locate').hidden=true;return;}
 const v=savedView();
 map=L.map('map',{maxZoom:20,minZoom:3}).setView(v.center,v.zoom);tiles().addTo(map);L.control.scale({imperial:false}).addTo(map);
 const pane=map.createPane('heat');pane.style.zIndex=350;pane.style.filter='blur(14px)';pane.style.pointerEvents='none';
 heatRenderer=L.svg({pane:'heat'});heat=L.layerGroup().addTo(map);dots=L.layerGroup().addTo(map);
 map.on('moveend',()=>{try{const c=map.getCenter();localStorage.setItem(VIEW_KEY,JSON.stringify({center:[c.lat,c.lng],zoom:map.getZoom()}));}catch{}});
 pickMap=L.map('pick-map',{maxZoom:20,minZoom:3,scrollWheelZoom:false}).setView(v.center,v.zoom);tiles().addTo(pickMap);
 pickMap.on('click',e=>setPoint([e.latlng.lng,e.latlng.lat],null,'manual').catch(fail));
}
function centerOf(g){if(!g)return null;if(g.type==='Point')return g.coordinates;if(g.type!=='Polygon')return null;const r=g.coordinates[0].slice(0,-1);return [r.reduce((a,c)=>a+c[0],0)/r.length,r.reduce((a,c)=>a+c[1],0)/r.length];}
// Pontos do mapa: só o que cada pessoa escolheu mostrar. "Não mostrar o lugar" fica fora.
function mapPoints(){
 const out=[],server=new Set();
 for(const p of com.getPosts()){server.add(p.id);const c=centerOf(locationToGeoJSON(p.location));if(c)out.push({c,w:Math.max(1,p.photoCount||1),title:p.title,id:p.id,approx:p.privacy==='approx'});}
 for(const r of visible()){if(server.has(r.id)||!r.geometry||r.privacy==='hidden')continue;const c=centerOf(r.geometry);if(c)out.push({c,w:Math.max(1,r.photos.length),title:r.title,id:r.id,approx:false});}
 return out;
}
function renderMap(){
 const pts=map?mapPoints():[];
 $('map-note').textContent=(pts.length?pts.length+(pts.length===1?' história no mapa.':' histórias no mapa. As manchas mostram onde há mais fotos.'):'Toque no + para postar a primeira foto.')+(navigator.onLine?'':' Sem internet: o mapa mostra só as regiões já vistas.');
 if(!map)return;heat.clearLayers();dots.clearLayers();
 for(const p of pts){
  const ll=[p.c[1],p.c[0]];
  L.circleMarker(ll,{renderer:heatRenderer,pane:'heat',radius:(p.approx?30:22)+5*Math.min(p.w,5),stroke:false,fillColor:p.w>=3?'#d7261e':p.w===2?'#f26a1b':'#f9b31c',fillOpacity:.6,interactive:false}).addTo(heat);
  const box=el('div');box.append(el('strong',p.title),el('p',p.approx?'Região aproximada':'Lugar marcado'),button('Ver história',()=>openStory(p.id)));
  L.circleMarker(ll,{radius:7,color:'#fff',weight:2,fillColor:'#d7261e',fillOpacity:1}).bindPopup(box).addTo(dots);
 }
 if(!fitted&&pts.length){fitted=true;map.fitBounds(L.latLngBounds(pts.map(p=>[p.c[1],p.c[0]])).pad(.4),{maxZoom:14});}
}
function gps(){return new Promise(resolve=>{if(!navigator.geolocation)return resolve(null);navigator.geolocation.getCurrentPosition(p=>resolve(Number.isFinite(p.coords.latitude)&&Number.isFinite(p.coords.longitude)?p.coords:null),()=>resolve(null),{enableHighAccuracy:true,maximumAge:30000,timeout:12000});});}
async function locate(){const c=await gps();if(!c){say('Não foi possível obter sua posição.');return;}if(map)map.setView([c.latitude,c.longitude],15);}

// ---------- Postar ----------
async function setPoint(coords,accuracy,source){draft.geometry={type:'Point',coordinates:coords};draft.accuracy=accuracy;draft.locationSource=source;await saveDraft();renderPin();}
function renderPin(){
 const g=draft.geometry;
 $('location-info').textContent=g?'Lugar marcado '+(draft.locationSource==='gps'?'pelo GPS'+(draft.accuracy?' (± '+Math.round(draft.accuracy)+' m)':''):'no mapa')+'.':'Nenhum lugar marcado.';
 if(!pickMap)return;if(pin){pickMap.removeLayer(pin);pin=null;}
 if(g)pin=L.circleMarker([g.coordinates[1],g.coordinates[0]],{radius:10,color:'#fff',weight:3,fillColor:'#d7261e',fillOpacity:1,interactive:false}).addTo(pickMap);
}
async function useGPS(asked){
 const target=draft,c=await gps();
 if(!c){if(asked)say('Não foi possível obter sua posição. Toque no mapa para marcar o lugar.');return;}
 if(target!==draft||(!asked&&draft.geometry))return;
 await setPoint([c.longitude,c.latitude],Number.isFinite(c.accuracy)?c.accuracy:null,'gps');if(pickMap)pickMap.setView([c.latitude,c.longitude],16);
}
async function addPhotos(files){
 if(busy||!files.length)return;busy=true;$('publish').disabled=true;
 try{for(const f of files){if(draft.photos.length>=12){say('Máximo de 12 fotos por história.');break;}try{draft.photos.push({id:uuid(),blob:await cleanPhoto(f)});await saveDraft();}catch(e){fail(e);}}}
 finally{busy=false;$('publish').disabled=false;$('photo-input').value='';$('camera-input').value='';renderDraft();if(draft.photos.length)$('photo-count').textContent=draft.photos.length===1?'1 foto pronta para publicar.':draft.photos.length+' fotos prontas para publicar.';}
}
// Tirar foto: no celular abre a câmera do aparelho; no computador abre a webcam dentro do app.
const isPhone=()=>navigator.userAgentData?.mobile===true||/Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
let stream=null;
function stopCamera(){for(const t of stream?.getTracks?.()||[])t.stop();stream=null;$('camera-video').srcObject=null;}
async function takePhoto(){
 if(draft.photos.length>=12){say('Máximo de 12 fotos por história.');return;}
 if(isPhone()||!navigator.mediaDevices?.getUserMedia){$('camera-input').click();return;}
 try{stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1080}},audio:false});}
 catch(e){console.warn(e);say('Não foi possível abrir a câmera. Confira a permissão do navegador ou use Escolher foto.');return;}
 $('camera-video').srcObject=stream;$('camera-dialog').showModal();
 if(!draft.geometry)useGPS(false).catch(()=>{});
}
async function shoot(){
 const v=$('camera-video');if(!v.videoWidth){say('A câmera ainda está abrindo. Tente de novo.');return;}
 const c=document.createElement('canvas');c.width=v.videoWidth;c.height=v.videoHeight;c.getContext('2d').drawImage(v,0,0);
 const blob=await new Promise((res,rej)=>c.toBlob(b=>b?res(b):rej(Error('Não foi possível tirar a foto')),'image/jpeg',.9));
 $('camera-dialog').close();await addPhotos([new File([blob],'camera.jpg',{type:'image/jpeg'})]);
}
function renderDraft(){
 for(const u of localUrls.draft)URL.revokeObjectURL(u);localUrls.draft=[];
 const strip=$('photos');strip.replaceChildren();$('photo-count').textContent=draft.photos.length?(draft.photos.length===1?'1 foto pronta para publicar.':draft.photos.length+' fotos prontas para publicar.'):'';
 for(const p of draft.photos){const box=el('div');const img=el('img');const u=URL.createObjectURL(p.blob);localUrls.draft.push(u);img.src=u;img.alt='Foto escolhida';const x=button('Remover',async()=>{draft.photos=draft.photos.filter(q=>q.id!==p.id);await saveDraft();renderDraft();say('Foto removida desta história.');},'');x.setAttribute('aria-label','Remover esta foto');box.append(img,x);strip.append(box);}
 if($('caption').value!==draft.description)$('caption').value=draft.description;$('privacy').value=draft.privacy;
 const chips=$('categories');chips.replaceChildren();
 for(const c of cats()){const b=button(c,async()=>{draft.category=draft.category===c?'':c;await saveDraft();renderDraft();},'');b.setAttribute('aria-pressed',String(draft.category===c));chips.append(b);}
 const c=com.canPublish();$('publish').textContent=c?'Publicar':'Guardar neste celular';$('publish-note').textContent=c?'Todas as pessoas que entram no aplicativo com uma conta veem o que você publica.':'Sem conta, a história fica só neste celular.';
 renderPin();
}
async function publish(){
 if(busy)return;await writes;
 const r=draft,text=$('caption').value.trim();
 if(!r.photos.length&&!text){say('Escolha uma foto ou escreva o que é.');return;}
 r.description=text.slice(0,2000);r.category=r.category||'Outros';r.title=(text.split(/\r?\n/)[0]||r.category).slice(0,120);r.privacy=$('privacy').value;
 r.isDraft=false;r.createdAt=new Date().toISOString();
 if(com.canPublish()){r.status='pending';r.target={cid:com.OPEN_ID,uid:com.publishUid()};}else{r.status='local';r.target=null;}
 if(!records.includes(r))records.push(r);await persist(r);
 draft=newDraft();renderDraft();selectTab('feed');
 say(r.target?(navigator.onLine?'Publicando…':'Guardada no celular. Será publicada quando a internet voltar.'):'História guardada neste celular.');
 sendPending();
}
// Envia o que a pessoa mandou publicar. Só para a comunidade e a conta escolhidas na hora.
async function sendPending(){
 const u=com.currentUser();if(sending||!u||!navigator.onLine)return;sending=true;
 try{if(!com.currentCommunity())await com.reconnect(true);
  for(const r of visible().filter(r=>r.status==='pending'&&r.target?.uid===u.uid&&com.isMember(r.target.cid))){
  r.status='sending';await persist(r);renderFeed();
  try{const out=await com.publishRecord(r,r.target.cid);r.status='confirmed';r.communityId=out.communityId;r.communityName=out.communityName;await persist(r);say('História publicada.');}
  catch(e){r.status='pending';await persist(r);throw e;}
 }}catch(e){fail(e);if(navigator.onLine)setTimeout(sendPending,15000);}finally{sending=false;render();}
}

// ---------- Histórias ----------
const LABEL={local:'Só neste celular',pending:'Aguardando envio',sending:'Enviando',confirmed:'Publicada'};
const where=(privacy,has)=>!has||privacy==='hidden'?'Lugar não mostrado':privacy==='approx'?'Região aproximada':'Ponto exato';
function head(name,pill){const h=el('div',undefined,'story-head');h.append(el('span',(name||'?').slice(0,1).toUpperCase(),'avatar'),el('strong',name));if(pill)h.append(el('span',pill,'pill'));return h;}
function localCard(r){
 const c=el('article',undefined,'story');c.dataset.id=r.id;
 const strip=el('div',undefined,'photos');for(const p of r.photos){const img=el('img');const u=URL.createObjectURL(p.blob);localUrls.feed.push(u);img.src=u;img.alt='Foto da história';img.loading='lazy';strip.append(img);}
 const body=el('div',undefined,'story-body');if(r.description)body.append(el('p',r.description));body.append(el('small',r.category+' · '+where(r.privacy,!!r.geometry)));
 const actions=el('div',undefined,'story-actions');
 if(r.status==='local'&&com.canPublish())actions.append(button('Publicar',async()=>{if(!confirm(com.publishSummary(r)))return;r.status='pending';r.target={cid:com.OPEN_ID,uid:com.publishUid()};await persist(r);renderFeed();await sendPending();},'primary small'));
 actions.append(button('Apagar',async()=>{if(!confirm(r.status==='confirmed'?'Apagar a cópia deste celular? A história continua publicada.':'Apagar esta história e suas fotos deste celular?'))return;await writes;await remove('records',r.id);records=records.filter(x=>x.id!==r.id);render();},'danger small'));
 body.append(actions);c.append(head('Você',LABEL[r.status]),strip,body);return c;
}
// Reações: nomes e desenhos são uma primeira proposta, para a turma trocar pelos dela.
const ICON={
 gostei:['Gostei','#d7261e','<path d="M12 21s-8-5.2-8-11a4.6 4.6 0 0 1 8-3 4.6 4.6 0 0 1 8 3c0 5.8-8 11-8 11z"/>',true],
 bonito:['Que bonito','#f9a11b','<circle cx="12" cy="12" r="5"/><path d="M12 1v4M12 19v4M1 12h4M19 12h4M4.2 4.2l2.8 2.8M17 17l2.8 2.8M19.8 4.2 17 7M7 17l-2.8 2.8" stroke="#f9a11b" stroke-width="2.2" stroke-linecap="round" fill="none"/>',true],
 aprendi:['Aprendi','#2e8b57','<path d="M12 22v-9M12 13C12 8 8 6 3 6c0 5 3 8 9 7zM12 11c0-4 3-7 9-7 0 5-3 8-9 7z"/>',true],
 preocupa:['Preocupa','#b5651d','<path d="M12 3 1.5 21h21z"/><path d="M12 10v5M12 17.5v.5" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/>',false],
 triste:['Triste','#5b7c99','<path d="M12 2s7 8 7 13a7 7 0 0 1-14 0c0-5 7-13 7-13z"/>',false]};
const icon=(k,size=20)=>'<svg viewBox="0 0 24 24" width="'+size+'" height="'+size+'" fill="'+ICON[k][1]+'" aria-hidden="true">'+ICON[k][2]+'</svg>';
// Ao reagir, a tela se enche da reação: as boas sobem, as não tão boas descem devagar.
function burst(k){
 if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
 const good=ICON[k][3],layer=el('div',undefined,'burst '+(good?'up':'down'));
 for(let i=0;i<18;i++){const s=el('i');s.innerHTML=icon(k,22+Math.round(Math.random()*26));s.style.left=(4+Math.random()*92)+'%';s.style.animationDelay=(Math.random()*.5)+'s';s.style.animationDuration=(1.6+Math.random()*1.2)+'s';layer.append(s);}
 document.body.append(layer);setTimeout(()=>layer.remove(),3600);
}
function serverCard(p){
 const c=el('article',undefined,'story');c.dataset.id=p.id;
 const strip=el('div',undefined,'photos'),body=el('div',undefined,'story-body'),reactions=el('div',undefined,'reactions'),actions=el('div',undefined,'story-actions'),zone=el('div',undefined,'comments');
 const paint=x=>{reactions.replaceChildren(...com.REACTIONS.map(k=>{const b=el('button',undefined,'react'+(x.mine===k?' on':''));b.type='button';b.innerHTML=icon(k);b.append(el('span',ICON[k][0]),el('b',String(x.counts[k]||0)));b.setAttribute('aria-label',ICON[k][0]+', '+(x.counts[k]||0));b.setAttribute('aria-pressed',String(x.mine===k));b.addEventListener('click',()=>com.react(p,k).then(on=>{if(on)burst(k);return com.postExtras(p);}).then(paint).catch(fail));return b;}));};
 const showComments=async()=>{zone.replaceChildren();for(const m of await com.listComments(p))zone.append(el('p',m.author+': '+m.text,'comment'));const form=el('div',undefined,'comment-form'),input=el('input');input.placeholder='Escrever comentário';input.maxLength=2000;form.append(input,button('Enviar',async()=>{await com.addComment(p,input.value);await showComments();},'primary small'));zone.append(form);};
 actions.append(button('Comentar',showComments));
 if(com.canRemove(p))actions.append(button('Apagar',async()=>{if(confirm('Apagar esta história para todos?'))await com.removePost(p);},'danger small'));
 if(p.description)body.append(el('p',p.description));
 body.append(el('small',p.category+' · '+where(p.privacy,!!p.location)),reactions,actions,zone);
 c.append(head(p.authorName||'Participante'),strip,body);
 paint({counts:{},mine:null});
 c.load=(n=0)=>com.postExtras(p).then(x=>{strip.replaceChildren(...x.urls.map(u=>{const img=el('img');img.src=u;img.alt='Foto da história';return img;}));paint(x);if(x.urls.length<(p.photoCount||0)&&n<8)setTimeout(()=>{if(c.isConnected)c.load(n+1);},2500);}).catch(e=>{console.warn(e);if(n<8)setTimeout(()=>{if(c.isConnected)c.load(n+1);},4000);});
 return c;
}
function renderFeed(){
 for(const u of localUrls.feed)URL.revokeObjectURL(u);localUrls.feed=[];observer?.disconnect();
 const feed=$('feed'),com_=com.currentCommunity(),posts=com.getPosts(),server=new Set(posts.map(p=>p.id));
 $('feed-title').textContent=com_?'Histórias':'Histórias neste celular';
 const items=[...visible().filter(r=>!server.has(r.id)).map(r=>({t:Date.parse(r.createdAt)||0,node:()=>localCard(r)})),...posts.map(p=>({t:p.createdAt?.toMillis?.()||Date.now(),node:()=>serverCard(p)}))].sort((a,b)=>b.t-a.t);
 feed.replaceChildren();
 if(com_)feed.append(button('Atualizar',()=>com.refreshCommunity()));
 if(!items.length)feed.append(el('p','Ainda não há histórias. Toque no + para postar a primeira foto.','muted'));
 observer=new IntersectionObserver(es=>{for(const e of es)if(e.isIntersecting){observer.unobserve(e.target);e.target.load?.();}},{rootMargin:'300px'});
 let eager=0;for(const it of items){const n=it.node();feed.append(n);if(!n.load)continue;if(eager++<5)n.load();else observer.observe(n);}
}

// ---------- Início: saudação, números e últimas fotos ----------
function openStory(id){selectTab('feed');requestAnimationFrame(()=>document.querySelector('#feed [data-id="'+id+'"]')?.scrollIntoView({behavior:'smooth'}));}
function renderHome(){
 for(const u of localUrls.home)URL.revokeObjectURL(u);localUrls.home=[];
 const user=com.currentUser(),posts=com.getPosts(),server=new Set(posts.map(p=>p.id)),mine=visible().filter(r=>!server.has(r.id));
 $('hello').textContent=user?'Olá, '+((user.displayName||'').trim().split(' ')[0]||'bem-vindo')+'!':'Olá!';
 const stories=posts.length+mine.length,photos=posts.reduce((a,p)=>a+(p.photoCount||0),0)+mine.reduce((a,r)=>a+r.photos.length,0),places=map?mapPoints().length:0;
 const stat=(n,one,many,cls)=>{const d=el('div',undefined,'stat '+cls);d.append(el('b',String(n)),el('span',n===1?one:many));return d;};
 $('stats').replaceChildren(stat(stories,'história','histórias','s1'),stat(photos,'foto','fotos','s2'),stat(places,'lugar no mapa','lugares no mapa','s3'));
 const items=[...mine.filter(r=>r.photos.length).map(r=>({t:Date.parse(r.createdAt)||0,id:r.id,label:r.description||r.category,local:r})),...posts.filter(p=>p.photoCount).map(p=>({t:p.createdAt?.toMillis?.()||Date.now(),id:p.id,label:p.description||p.category,post:p}))].sort((a,b)=>b.t-a.t).slice(0,6);
 const box=$('recent');box.replaceChildren();
 if(!items.length){const e=el('div',undefined,'empty');e.append(el('span',undefined,'c c1'),el('span',undefined,'c c2'),el('span',undefined,'c c3'),el('p','Ainda não há fotos por aqui. Poste a primeira e ela aparece neste espaço.'));box.append(e);return;}
 for(const it of items){
  const b=el('button',undefined,'tile');b.type='button';b.title=it.label;b.setAttribute('aria-label','Abrir história: '+it.label);b.addEventListener('click',()=>openStory(it.id));
  const img=el('img');img.alt='';b.append(img,el('span',it.label.slice(0,40)));box.append(b);
  if(it.local){const u=URL.createObjectURL(it.local.photos[0].blob);localUrls.home.push(u);img.src=u;}
  else{const get=(n=0)=>com.postExtras(it.post).then(x=>{if(x.urls[0])img.src=x.urls[0];else if(n<8)setTimeout(()=>{if(b.isConnected)get(n+1);},2500);}).catch(e=>console.warn(e));get();}
 }
}

// ---------- Navegação ----------
function render(){$('account').textContent=com.communityLabel();$('account').title=com.currentUser()?'Sua conta':'Entrar com Google';$('account').hidden=false;renderDraft();renderFeed();renderMap();renderHome();}
function selectTab(next){
 tab=next;for(const t of ['map','post','feed']){$(t+'-panel').hidden=t!==next;const b=document.querySelector('[data-tab="'+t+'"]');if(t===next)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');}
 if(next==='map'){renderMap();renderHome();if(map)requestAnimationFrame(()=>map.invalidateSize());}
 if(next==='post'){renderDraft();if(pickMap)requestAnimationFrame(()=>{pickMap.invalidateSize();const g=draft.geometry;if(g)pickMap.setView([g.coordinates[1],g.coordinates[0]],Math.max(pickMap.getZoom(),15));else if(map)pickMap.setView(map.getCenter(),map.getZoom());});
  if(!draft.geometry)navigator.permissions?.query({name:'geolocation'}).then(s=>{if(s.state==='granted')useGPS(false).catch(fail);}).catch(()=>{});}
 if(next==='feed')renderFeed();
}
function updateNetwork(){$('network').hidden=navigator.onLine;$('network').textContent='Sem internet';}
async function registerSW(){if(!('serviceWorker'in navigator)){$('offline').textContent='Uso sem internet indisponível neste navegador.';return;}try{await navigator.serviceWorker.register('./sw.js',{scope:'./'});const mark=()=>{$('offline').textContent='Pronto para usar sem internet.';};navigator.serviceWorker.addEventListener('controllerchange',mark);if(navigator.serviceWorker.controller)mark();const timeout=new Promise((_,reject)=>setTimeout(()=>reject(Error('Cache offline não instalado')),25000));await Promise.race([navigator.serviceWorker.ready,timeout]);mark();}catch(e){$('offline').textContent='Não foi possível preparar o uso sem internet.';console.warn(e);}}

async function boot(){
 records=await readAll('records');
 for(const r of records)if(r.status==='sending'){r.status='pending';await persist(r);}
 draft=records.filter(r=>r.isDraft&&r.v===2).sort((a,b)=>b.createdAt.localeCompare(a.createdAt))[0]||newDraft();
 com.initCommunity({say,refresh:render,sessionReady:sendPending});
 initMaps();
 initEntry(()=>{if(map)requestAnimationFrame(()=>map.invalidateSize());},()=>{$('account-dialog').close();},(user,app,options)=>com.setSession(user,app,options));
 render();updateNetwork();registerSW();
}
for(const n of document.querySelectorAll('[data-tab]'))n.addEventListener('click',()=>selectTab(n.dataset.tab));
$('photo-input').addEventListener('change',()=>addPhotos(Array.from($('photo-input').files)).catch(fail));
$('camera-input').addEventListener('change',()=>addPhotos(Array.from($('camera-input').files)).catch(fail));
$('take-photo').addEventListener('click',()=>takePhoto().catch(fail));
$('camera-shot').addEventListener('click',()=>shoot().catch(fail));
$('camera-close').addEventListener('click',()=>$('camera-dialog').close());
$('camera-dialog').addEventListener('close',stopCamera);
$('caption').addEventListener('input',()=>{draft.description=$('caption').value;saveDraft().catch(fail);});
$('privacy').addEventListener('change',()=>{draft.privacy=$('privacy').value;saveDraft().catch(fail);});
$('use-gps').addEventListener('click',()=>useGPS(true).catch(fail));
$('locate').addEventListener('click',()=>locate().catch(fail));
$('publish').addEventListener('click',()=>publish().catch(fail));
$('hero-post').addEventListener('click',()=>selectTab('post'));
$('hero-feed').addEventListener('click',()=>selectTab('feed'));
$('account').addEventListener('click',()=>{if(!com.currentUser()){$('back-entry').click();return;}com.renderCommunity();$('account-dialog').showModal();});
$('sign-out').addEventListener('click',()=>{$('logout').click();$('back-entry').click();});
window.addEventListener('online',()=>{updateNetwork();renderMap();com.reconnect().then(sendPending);});
window.addEventListener('offline',()=>{updateNetwork();renderMap();});
boot().catch(e=>{fail(e);$('offline').textContent='Armazenamento indisponível.';});
