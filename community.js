// Comunidades privadas no Cloud Firestore.
// Nada daqui roda sem login. Nenhum registro local é enviado sozinho: cada história
// só sai do aparelho quando a pessoa aperta "Enviar" e confirma.
import {enableCommunityPublishing} from './firebase-config.js';
import {sharedLocation,describeShared,fitPhoto,uuid} from './store.js';

const SDK='https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js';
const CREATED_KEY='ht-created-communities-v1',CHOSEN_KEY='ht-chosen-community-v1',INVITE_KEY='ht-pending-invite-v1';
const $=id=>document.getElementById(id);
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
function button(text,fn,cls='secondary'){const b=el('button',text,cls);b.type='button';b.addEventListener('click',()=>Promise.resolve().then(fn).catch(fail));return b;}

let api={say(){},refresh(){},sessionReady(){}};
let fs=null,db=null,user=null,isPlatformAdmin=false;
let loading=false,memberships=[],chosen=null,posts=[],feedError='',busy=false,lastInvite=null;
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

export function initCommunity(hooks){
 api={...api,...hooks};
 // Convite recebido por link: guardado só nesta sessão até a pessoa entrar com a conta.
 const m=/^#convite=([A-Za-z0-9-]{8,64})\.([A-Za-z0-9]{12,64})$/.exec(location.hash);
 if(m){try{sessionStorage.setItem(INVITE_KEY,m[1]+'.'+m[2]);}catch{}history.replaceState(null,'',location.pathname+location.search);}
 render();
}

export async function setSession(nextUser,app,options={}){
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
  await loadMemberships();
  if(chosen)await loadFeed(false);
 }catch(e){feedError=message(e);}
 // Só agora a tela aparece: nada redesenha depois enquanto a pessoa digita um convite.
 loading=false;render();api.refresh();api.sessionReady();
}

async function closeSession(){
 const old=db;user=null;memberships=[];chosen=null;posts=[];isPlatformAdmin=false;lastInvite=null;dropExtras();
 // Ao sair, apaga a cópia local dos dados da comunidade (cache do Firestore).
 if(old&&fs){db=null;try{await fs.terminate(old);await fs.clearIndexedDbPersistence(old);}catch(e){console.warn(e);}}
}

async function sha256(text){const d=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));return Array.from(new Uint8Array(d),b=>b.toString(16).padStart(2,'0')).join('');}
function newCode(){const abc='ABCDEFGHJKMNPQRSTUVWXYZ23456789';const r=crypto.getRandomValues(new Uint8Array(20));return Array.from(r,b=>abc[b%abc.length]).join('');}
const displayName=()=>(user?.displayName||'Participante').trim().slice(0,80)||'Participante';
const inviteLink=(cid,code)=>location.origin+location.pathname+'#convite='+cid+'.'+code;

async function readProfile(){
 const snap=await fs.getDoc(fs.doc(db,'users',user.uid));
 return snap.exists()?(snap.data().communities||[]).filter(x=>typeof x==='string'):[];
}
async function writeProfile(list){
 await fs.setDoc(fs.doc(db,'users',user.uid),{displayName:displayName(),communities:[...new Set(list)].slice(0,20),updatedAt:fs.serverTimestamp()});
}

async function loadMemberships(){
 isPlatformAdmin=(await fs.getDoc(fs.doc(db,'platformAdmins',user.uid)).catch(()=>null))?.exists()||false;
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
 let want=null;try{want=localStorage.getItem(CHOSEN_KEY);}catch{}
 chosen=memberships.find(m=>m.id===want)||memberships[0]||null;
}

async function join(raw){
 const m=/([A-Za-z0-9-]{8,64})\.([A-Za-z0-9]{12,64})\s*$/.exec((raw||'').trim());
 if(!m)throw Error('Convite inválido. Cole o link completo que você recebeu.');
 if(!navigator.onLine)throw Error('Entrar em uma comunidade precisa de internet.');
 const [,cid,code]=m,iid=await sha256(code);
 const mine=fs.doc(db,'communities',cid,'members',user.uid);
 const already=await fs.getDoc(mine).catch(()=>null);
 if(!already?.exists()){
  let done=false;
  // O papel vem do convite. O cliente não lê o convite, então tenta 'member' e depois 'admin';
  // as regras recusam o papel que não for exatamente o do convite.
  for(const role of ['member','admin']){
   const b=fs.writeBatch(db);
   b.set(mine,{uid:user.uid,role,displayName:displayName(),inviteId:iid,joinedAt:fs.serverTimestamp()});
   b.update(fs.doc(db,'communities',cid,'invites',iid),{usedBy:user.uid,usedAt:fs.serverTimestamp()});
   try{await b.commit();done=true;break;}catch(e){if(e?.code!=='permission-denied')throw e;}
  }
  if(!done)throw Error('Este convite não vale mais. Ele pode ter sido usado, ter vencido ou estar incompleto.');
 }
 await writeProfile([...(await readProfile()),cid]);
 try{sessionStorage.removeItem(INVITE_KEY);localStorage.setItem(CHOSEN_KEY,cid);}catch{}
 await loadMemberships();await loadFeed(false).catch(()=>{});
 api.say('Você entrou na comunidade '+(chosen?.name||'')+'.');
}

async function createInvite(cid,role){
 if(!navigator.onLine)throw Error('Criar convite precisa de internet.');
 const code=newCode(),iid=await sha256(code);
 await fs.setDoc(fs.doc(db,'communities',cid,'invites',iid),{role,createdBy:user.uid,createdAt:fs.serverTimestamp(),expiresAt:fs.Timestamp.fromMillis(Date.now()+7*86400000),usedBy:null,usedAt:null});
 return inviteLink(cid,code);
}

async function createCommunity(name){
 name=(name||'').trim().slice(0,80);if(!name)throw Error('Escreva o nome da comunidade.');
 const cid=uuid();
 await fs.setDoc(fs.doc(db,'communities',cid),{name,description:'',categories:['Roça','Água','Caminho','Plantas','Memória','Outros'],createdBy:user.uid,createdAt:fs.serverTimestamp(),bootstrapOpen:true});
 const link=await createInvite(cid,'admin');
 try{const list=JSON.parse(localStorage.getItem(CREATED_KEY)||'[]');list.push({id:cid,name});localStorage.setItem(CREATED_KEY,JSON.stringify(list.slice(-50)));}catch{}
 lastInvite={label:'Convite de administrador para '+name+' (uso único, vale 7 dias)',link};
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
 return 'Enviar "'+(record.title||'Sem título')+'" para a comunidade '+chosen.name+'?\n\nLocalização que será enviada: '+describeShared(record)+'.\nFotos: '+Math.min(12,(record.photos||[]).length)+'.\n\nTodos os membros desta comunidade poderão ver.';
}

// ---------- Mural: fotos, joinhas e comentários de uma história ----------
const base=p=>['communities',chosen.id,'posts',p.id];
export const canRemove=p=>ready()&&!!chosen&&(p.authorId===user.uid||chosen.role==='admin');
export async function postExtras(p){
 if(extras.has(p.id))return extras.get(p.id);
 const [photos,likes]=await Promise.all([p.photoCount?fs.getDocs(fs.collection(db,...base(p),'photos')):Promise.resolve({docs:[]}),fs.getDocs(fs.collection(db,...base(p),'likes'))]);
 const x={urls:photos.docs.map(d=>URL.createObjectURL(new Blob([d.data().data.toUint8Array()],{type:'image/jpeg'}))),likes:likes.docs.length,liked:likes.docs.some(d=>d.id===user.uid)};
 extras.set(p.id,x);return x;
}
export async function toggleLike(p){
 const x=await postExtras(p),r=fs.doc(db,...base(p),'likes',user.uid);
 if(x.liked){await fs.deleteDoc(r);x.liked=false;x.likes--;}else{await fs.setDoc(r,{createdAt:fs.serverTimestamp()});x.liked=true;x.likes++;}
 return x;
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
function linkBox(info){const box=el('div',undefined,'notice');box.append(el('strong',info.label));const input=el('input');input.readOnly=true;input.value=info.link;input.className='invite-link';box.append(input,button('Copiar link',async()=>{try{await navigator.clipboard.writeText(info.link);api.say('Link copiado.');}catch{input.select();api.say('Selecione e copie o link.');}}),el('small','Envie este link só para a pessoa convidada. Ele funciona uma única vez.'));return box;}

async function membersBox(){
 const box=$('community-members');box.replaceChildren(el('p','Carregando…','muted'));
 const snap=await fs.getDocs(fs.collection(db,'communities',chosen.id,'members'));box.replaceChildren();
 for(const d of snap.docs){const m=d.data();const row=el('div',undefined,'row member');row.append(el('span',m.displayName+' · '+(m.role==='admin'?'administrador(a)':'membro')));
  if(d.id!==user.uid){row.append(button(m.role==='admin'?'Tornar membro':'Tornar administrador(a)',async()=>{await fs.updateDoc(d.ref,{role:m.role==='admin'?'member':'admin'});await membersBox();}),button('Remover',async()=>{if(!confirm('Remover '+m.displayName+' desta comunidade?'))return;await fs.deleteDoc(d.ref);await membersBox();},'danger'));}
  box.append(row);}
}

function render(){
 const root=$('community-root');if(!root)return;root.replaceChildren();
 if(!enableCommunityPublishing){root.append(el('p','O compartilhamento com a comunidade ainda está desativado nesta versão. Suas histórias ficam somente neste aparelho.','notice'));return;}
 if(loading){root.append(el('p','Carregando sua comunidade…','muted'));return;}
 if(!user||!db){root.append(el('p','Para ver e publicar na sua comunidade, entre com a conta Google no botão abaixo. Sem conta, o aplicativo continua funcionando só neste aparelho.','notice'));return;}
 root.append(el('p','Conectado como '+displayName()+'.','muted'));
 if(lastInvite)root.append(linkBox(lastInvite));
 let pending=null;try{pending=sessionStorage.getItem(INVITE_KEY);}catch{}

 if(memberships.length){
  const pick=el('label','Comunidade ');const sel=el('select');sel.id='community-select';
  for(const m of memberships){const o=el('option',m.name+(m.role==='admin'?' (administração)':''));o.value=m.id;sel.append(o);}
  sel.value=chosen?.id||'';sel.addEventListener('change',()=>{chosen=memberships.find(m=>m.id===sel.value)||null;try{localStorage.setItem(CHOSEN_KEY,sel.value);}catch{}dropExtras();api.refresh();loadFeed().catch(fail);});
  pick.append(sel);root.append(pick);
 }

 const joinBox=el('details');joinBox.id='community-join';joinBox.open=!memberships.length||!!pending;
 joinBox.append(el('summary',memberships.length?'Entrar em outra comunidade com convite':'Entrar em uma comunidade com convite'));
 const code=el('input');code.id='invite-input';code.placeholder='Cole aqui o link do convite';if(pending)code.value=pending;
 joinBox.append(el('p','Cada comunidade é privada. Para entrar, você precisa de um convite enviado por quem administra a comunidade.','muted'),code,button('Entrar na comunidade',async()=>{if(busy)return;busy=true;try{await join(code.value);}finally{busy=false;render();api.refresh();}},''));
 root.append(joinBox);

 if(isPlatformAdmin){
  const box=el('details');box.id='community-create';box.append(el('summary','Criar nova comunidade (coordenação)'));
  const name=el('input');name.id='community-name';name.placeholder='Nome da comunidade';name.maxLength=80;
  box.append(el('p','Você cria a comunidade e recebe um convite de administrador para entregar a ela. Você não vira membro e não vê as histórias.','muted'),name,button('Criar comunidade e gerar convite',async()=>{await createCommunity(name.value);render();},''));
  root.append(box);
 }
 if(!chosen)return;

 if(chosen.role==='admin'){
  const adm=el('details');adm.id='community-admin';adm.append(el('summary','Administração de '+chosen.name));
  adm.append(button('Criar convite de membro',async()=>{lastInvite={label:'Convite de membro para '+chosen.name+' (uso único, vale 7 dias)',link:await createInvite(chosen.id,'member')};render();}),
   button('Criar convite de administrador(a)',async()=>{lastInvite={label:'Convite de administrador para '+chosen.name+' (uso único, vale 7 dias)',link:await createInvite(chosen.id,'admin')};render();}),
   button('Ver membros',membersBox));
  if(chosen.bootstrapOpen)adm.append(el('p','Quem criou esta comunidade ainda pode emitir convites de administrador. Quando a equipe de administração estiver completa, encerre esse acesso.','muted'),button('Encerrar o acesso de quem criou',async()=>{if(!confirm('Depois disso, só administradores da comunidade criam convites. Não dá para desfazer. Continuar?'))return;await fs.updateDoc(fs.doc(db,'communities',chosen.id),{bootstrapOpen:false});await loadMemberships();render();}));
  const list=el('div');list.id='community-members';adm.append(list);root.append(adm);
 }

 root.append(button('Sair desta comunidade',async()=>{if(!confirm('Sair de '+chosen.name+'? Você precisará de um novo convite para voltar.'))return;await fs.deleteDoc(fs.doc(db,'communities',chosen.id,'members',user.uid));await loadMemberships();posts=[];dropExtras();render();api.refresh();},'danger'));
}
export function renderCommunity(){render();}
export function refreshCommunity(){if(loading)return;if(ready()&&chosen)return loadFeed();render();}
export function communityLabel(){if(!enableCommunityPublishing)return '';if(!user)return 'Entrar';return chosen?chosen.name:'Comunidade';}
