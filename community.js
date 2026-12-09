// Comunidades privadas no Cloud Firestore.
// Nada daqui roda sem login. Nenhum registro local é enviado sozinho: cada história
// só sai do aparelho quando a pessoa aperta "Enviar" e confirma.
import {enableCommunityPublishing} from './firebase-config.js';
import {sharedLocation,describeShared,fitPhoto,uuid} from './store.js';

const SDK='https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js';
// O aplicativo inteiro é uma comunidade só: quem entra com a conta já participa.
const OPEN='geral';
const $=id=>document.getElementById(id);
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
function button(text,fn,cls='secondary'){const b=el('button',text,cls);b.type='button';b.addEventListener('click',()=>Promise.resolve().then(fn).catch(fail));return b;}

let api={say(){},refresh(){},sessionReady(){}};
let fs=null,db=null,user=null;
let loading=false,memberships=[],chosen=null,posts=[],feedError='';
const extras=new Map();

function fail(e){console.error(e);api.say(message(e));render();}
function message(e){
 const code=e?.code||'';
 if(code==='permission-denied')return 'Sem permissão. Confira se você ainda faz parte desta comunidade ou se o convite é válido.';
 if(code==='unavailable'||code==='failed-precondition')return 'Sem conexão com o servidor. Tente de novo com internet.';
 return 'Não foi possível concluir: '+(e?.message||String(e));
}
const ready=()=>enableCommunityPublishing&&!!db&&!!user;
export function currentCommunity(){return ready()?chosen:null;}
export function getPosts(){return ready()&&chosen?posts:[];}
export function isMember(cid){return ready()&&memberships.some(m=>m.id===cid);}
export function categories(){return chosen?.categories?.length?chosen.categories:null;}
export function currentUser(){return user;}
export const OPEN_ID='geral';
// Com conta, a pessoa sempre pode mandar publicar; se o servidor ainda não respondeu, a história espera na fila.
// Ao abrir o app (ainda mais sem internet) a conta leva um instante para ser reconhecida.
// Enquanto isso vale a última conta usada neste aparelho, para a história não ficar presa como "só neste celular".
const LAST_KEY='ht-last-uid-v1';let authKnown=false;
function lastUid(){try{return localStorage.getItem(LAST_KEY)||null;}catch{return null;}}
export function publishUid(){return user?user.uid:(authKnown?null:lastUid());}
export function canPublish(){return enableCommunityPublishing&&!!publishUid();}

export function initCommunity(hooks){
 api={...api,...hooks};
 render();
}

export async function setSession(nextUser,app,options={}){
 authKnown=true;try{if(nextUser)localStorage.setItem(LAST_KEY,nextUser.uid);else localStorage.removeItem(LAST_KEY);}catch{}
 if(!enableCommunityPublishing){user=nextUser;render();return;}
 if(!nextUser){await closeSession();render();api.refresh();return;}
 if(user&&user.uid===nextUser.uid&&db){return;}
 user=nextUser;loading=true;render();
 try{
  fs=await import(SDK);
  if(!db){
   try{db=fs.initializeFirestore(app,{localCache:fs.persistentLocalCache({tabManager:fs.persistentMultipleTabManager()})});}
   catch{db=fs.getFirestore(app);}
   if(options.emulator){fs.connectFirestoreEmulator(db,'127.0.0.1',8085);window.__htTest={fs,db};}
  }
  await connect();
 }catch(e){feedError=message(e);}
 // Só agora a tela aparece: nada redesenha depois enquanto a pessoa digita um convite.
 loading=false;render();api.refresh();api.sessionReady();
}

async function closeSession(){
 const old=db;user=null;memberships=[];chosen=null;posts=[];dropExtras();
 // Ao sair, apaga a cópia local dos dados da comunidade (cache do Firestore).
 if(old&&fs){db=null;try{await fs.terminate(old);await fs.clearIndexedDbPersistence(old);}catch(e){console.warn(e);}}
}

const displayName=()=>(user?.displayName||'Participante').trim().slice(0,80)||'Participante';

async function readProfile(){
 const snap=await fs.getDoc(fs.doc(db,'users',user.uid));
 return snap.exists()?(snap.data().communities||[]).filter(x=>typeof x==='string'):[];
}
async function writeProfile(list){
 await fs.setDoc(fs.doc(db,'users',user.uid),{displayName:displayName(),communities:[...new Set(list)].slice(0,20),updatedAt:fs.serverTimestamp()});
}

// Entra sozinho no espaço único (como membro comum) e carrega as histórias.
async function connect(){
 const mine=fs.doc(db,'communities',OPEN,'members',user.uid);
 const snap=await fs.getDoc(mine).catch(()=>null);
 if(!snap?.exists())await fs.setDoc(mine,{uid:user.uid,role:'member',displayName:displayName(),joinedAt:fs.serverTimestamp()});
 const ids=await readProfile();if(!ids.includes(OPEN))await writeProfile([...ids,OPEN]);
 await loadMemberships();
 if(chosen)await loadFeed(false);
}
export async function reconnect(quiet=false){
 if(!enableCommunityPublishing||!user||!db||!fs||chosen||loading||!navigator.onLine)return;
 try{await connect();}catch(e){console.warn(e);}
 render();api.refresh();if(!quiet)api.sessionReady();
}
async function loadMemberships(){
 const ids=await readProfile();const found=[],kept=[];
 for(const cid of ids){
  try{
   const me=await fs.getDoc(fs.doc(db,'communities',cid,'members',user.uid));
   if(!me.exists())continue;
   const c=await fs.getDoc(fs.doc(db,'communities',cid));
   found.push({id:cid,name:c.data()?.name||'Comunidade',role:me.data().role,bootstrapOpen:c.data()?.bootstrapOpen===true,categories:c.data()?.categories||[]});kept.push(cid);
  }catch(e){if(e?.code!=='permission-denied'){kept.push(cid);console.warn(e);}}
 }
 if(navigator.onLine&&kept.length!==ids.length)await writeProfile(kept).catch(()=>{});
 memberships=found;
 chosen=memberships.find(m=>m.id===OPEN)||null;
}

function postsRef(cid){return fs.collection(db,'communities',cid,'posts');}
async function loadFeed(draw=true){
 if(!chosen){posts=[];return;}
 feedError='';
 try{
  const snap=await fs.getDocs(fs.query(postsRef(chosen.id),fs.orderBy('createdAt','desc'),fs.limit(60)));
  posts=snap.docs.map(d=>({id:d.id,...d.data(),cached:snap.metadata.fromCache}));
 }catch(e){posts=[];feedError=message(e);if(e?.code==='permission-denied'){await loadMemberships().catch(()=>{});}}
 if(draw){render();api.refresh();}
}
function dropExtras(){for(const x of extras.values())for(const u of x.urls||[])URL.revokeObjectURL(u);extras.clear();}

// ---------- Envio explícito de UMA história ----------
export async function publishRecord(record,cid){
 const target=memberships.find(m=>m.id===cid);
 if(!ready()||!target)throw Error('Entre com sua conta e escolha uma comunidade.');
 if(!navigator.onLine)throw Error('Sem internet. A história continua guardada no celular.');
 if(record.isDraft||!record.title?.trim())throw Error('Salve a história com um título antes de enviar.');
 const ref=fs.doc(db,'communities',cid,'posts',record.id);
 // A geometria original nunca entra neste objeto: só o resultado de sharedLocation().
 const location=sharedLocation(record);
 const privacy=location?record.privacy:'hidden';
 const photos=(record.photos||[]).slice(0,12);
 const body={authorName:displayName(),title:record.title.trim().slice(0,120),description:(record.description||'').slice(0,5000),category:(record.category||'Outros').slice(0,60),privacy,location,photoCount:photos.length,updatedAt:fs.serverTimestamp()};
 const existing=await fs.getDoc(ref);
 if(existing.exists()){
  if(existing.data().authorId!==user.uid)throw Error('Já existe uma história com este identificador, de outra pessoa.');
  await fs.updateDoc(ref,body);
 }else await fs.setDoc(ref,{...body,authorId:user.uid,createdAt:fs.serverTimestamp()});
 const sent=new Set(record.sentPhotos?.[cid]||[]);
 for(const p of photos){
  if(sent.has(p.id))continue;
  const blob=await fitPhoto(p.blob);
  const pref=fs.doc(db,'communities',cid,'posts',record.id,'photos',p.id);
  try{
   await fs.setDoc(pref,{authorId:user.uid,mime:'image/jpeg',data:fs.Bytes.fromUint8Array(new Uint8Array(await blob.arrayBuffer())),createdAt:fs.serverTimestamp()});
  }catch(e){
   // Reenvio depois de uma queda: a foto pode já estar lá (fotos não aceitam alteração).
   if(e?.code!=='permission-denied'||!(await fs.getDoc(pref)).exists())throw e;
  }
  sent.add(p.id);
 }
 record.sentPhotos={...(record.sentPhotos||{}),[cid]:[...sent]};
 if(chosen?.id===cid)await loadFeed().catch(()=>{});
 return {communityId:cid,communityName:target.name,privacy};
}
export function publishSummary(record){
 return 'Publicar "'+(record.title||'Sem título')+'"?\n\nLocalização que será mostrada: '+describeShared(record)+'.\nFotos: '+Math.min(12,(record.photos||[]).length)+'.\n\nTodas as pessoas que entram no aplicativo poderão ver.';
}

// ---------- Mural: fotos, joinhas e comentários de uma história ----------
const base=p=>['communities',chosen.id,'posts',p.id];
export const canRemove=p=>ready()&&!!chosen&&(p.authorId===user.uid||chosen.role==='admin');
export const REACTIONS=['gostei','bonito','aprendi','preocupa','triste'];
export async function postExtras(p){
 if(extras.has(p.id))return extras.get(p.id);
 const [photos,likes]=await Promise.all([p.photoCount?fs.getDocs(fs.collection(db,...base(p),'photos')):Promise.resolve({docs:[]}),fs.getDocs(fs.collection(db,...base(p),'likes'))]);
 const counts={};let mine=null;
 for(const d of likes.docs){const k=REACTIONS.includes(d.data().kind)?d.data().kind:'gostei';counts[k]=(counts[k]||0)+1;if(d.id===user.uid)mine=k;}
 const x={urls:photos.docs.map(d=>URL.createObjectURL(new Blob([d.data().data.toUint8Array()],{type:'image/jpeg'}))),counts,mine};
 // Só guarda em memória quando as fotos esperadas já chegaram.
 if(x.urls.length>=(p.photoCount||0))extras.set(p.id,x);
 return x;
}
// Reage, troca de reação ou retira (tocando de novo na mesma). Devolve true se passou a valer.
export async function react(p,kind){
 if(!REACTIONS.includes(kind))return false;
 const x=await postExtras(p),r=fs.doc(db,...base(p),'likes',user.uid),old=x.mine;
 if(old===kind){await fs.deleteDoc(r);x.counts[kind]=Math.max(0,(x.counts[kind]||1)-1);x.mine=null;return false;}
 if(old){await fs.updateDoc(r,{kind});x.counts[old]=Math.max(0,(x.counts[old]||1)-1);}
 else await fs.setDoc(r,{createdAt:fs.serverTimestamp(),kind});
 x.counts[kind]=(x.counts[kind]||0)+1;x.mine=kind;return true;
}
export async function listComments(p){
 const snap=await fs.getDocs(fs.query(fs.collection(db,...base(p),'comments'),fs.orderBy('createdAt','asc'),fs.limit(100)));
 return snap.docs.map(d=>({author:d.data().authorName||'',text:d.data().text}));
}
export async function addComment(p,text){
 text=(text||'').trim().slice(0,2000);if(!text)return;
 await fs.setDoc(fs.doc(db,...base(p),'comments',uuid()),{authorId:user.uid,authorName:displayName(),text,createdAt:fs.serverTimestamp()});
}
export async function removePost(p){
 const photos=await fs.getDocs(fs.collection(db,...base(p),'photos'));
 for(const d of photos.docs)await fs.deleteDoc(d.ref);
 await fs.deleteDoc(fs.doc(db,...base(p)));await loadFeed();
}

// ---------- Interface ----------
function render(){
 const root=$('community-root');if(!root)return;root.replaceChildren();
 if(!enableCommunityPublishing){root.append(el('p','O compartilhamento com a comunidade ainda está desativado nesta versão. Suas histórias ficam somente neste aparelho.','notice'));return;}
 if(loading){root.append(el('p','Carregando sua comunidade…','muted'));return;}
 if(!user||!db){root.append(el('p','Para ver e publicar na sua comunidade, entre com a conta Google no botão abaixo. Sem conta, o aplicativo continua funcionando só neste aparelho.','notice'));return;}
 root.append(el('p','Conectado como '+displayName()+'.','muted'));
 root.append(el('p',chosen?'Tudo o que você publica aparece para todas as pessoas que entram no aplicativo com uma conta.':'Ainda sem conexão com o servidor. Suas histórias ficam guardadas neste celular e você pode publicar depois.','notice'));
 if(feedError)root.append(el('p',feedError,'muted'));
}
export function renderCommunity(){render();}
export function refreshCommunity(){if(loading)return;if(ready()&&chosen)return loadFeed();render();}
export function communityLabel(){return user?displayName().split(' ')[0].slice(0,14):'Entrar';}
