import {firebaseConfig,enableFirebaseAuth,enableCommunityPublishing} from './firebase-config.js';
const SDK='https://www.gstatic.com/firebasejs/10.12.0/';
const el=id=>document.getElementById(id);
// Modo de teste automatizado: só existe em 127.0.0.1/localhost com ?emulator=1 e fala com emuladores locais.
export const emulator=['127.0.0.1','localhost'].includes(location.hostname)&&new URLSearchParams(location.search).get('emulator')==='1';
export function initEntry(onLocal,onExit,onSession){
 const key='ht-local-entry-v2';
 const status=s=>el('auth-status').textContent=s;
 function showLocal(){el('entry').hidden=true;el('workspace-main').hidden=false;try{localStorage.setItem(key,'1');}catch{}onLocal?.();}
 function showEntry(){onExit?.();el('workspace-main').hidden=true;el('entry').hidden=false;try{localStorage.removeItem(key);}catch{}}
 el('local-enter').addEventListener('click',showLocal);el('back-entry').addEventListener('click',showEntry);
 try{if(localStorage.getItem(key)==='1')showLocal();}catch{}
 if(!enableFirebaseAuth||!firebaseConfig?.projectId||!firebaseConfig?.apiKey||!firebaseConfig?.authDomain){status('Login comunitário aguardando configuração segura do Firebase. Experimente o modo local.');return;}
 // Load the SDK only when a dedicated project is configured; never send local training data.
 (async()=>{try{
 const [{initializeApp},authSDK]=await Promise.all([import(SDK+'firebase-app.js'),import(SDK+'firebase-auth.js')]);
 const {getAuth,GoogleAuthProvider,signInWithPopup,onAuthStateChanged,setPersistence,browserLocalPersistence,signOut}=authSDK;
 const app=initializeApp(firebaseConfig,'historias-do-territorio');
 const auth=getAuth(app);
 if(emulator){authSDK.connectAuthEmulator(auth,'http://127.0.0.1:9099',{disableWarnings:true});window.__htTestLogin=async(sub,name)=>{const c=await authSDK.signInWithCredential(auth,GoogleAuthProvider.credential(JSON.stringify({sub,name,email:sub+'@teste.invalid',email_verified:true})));showLocal();return c.user.uid;};}
 await setPersistence(auth,browserLocalPersistence);
 el('google-login').disabled=false;
 el('google-login').addEventListener('click',async()=>{try{el('google-login').disabled=true;await signInWithPopup(auth,new GoogleAuthProvider());showLocal();}catch(e){status(e.code==='auth/unauthorized-domain'?'Autorize o domínio deste app no Firebase.':'Não foi possível entrar. Confira a conexão e tente novamente.');}finally{el('google-login').disabled=false;}});
 el('logout').addEventListener('click',()=>signOut(auth).catch(()=>status('Não foi possível sair.')));
 onAuthStateChanged(auth,user=>{el('logout').hidden=!user;el('google-login').hidden=!!user;el('local-enter').textContent=user?'Abrir o aplicativo':'Experimentar sem conta';
  status(user?'Conta autenticada: '+(user.displayName||'usuário')+'. '+(enableCommunityPublishing?'Abra o aplicativo e use a aba Comunidade.':'O acesso comunitário ainda está bloqueado.'):'Entre com sua conta Google para acessar sua comunidade.'+(enableCommunityPublishing?'':' A publicação comunitária ainda está bloqueada.'));
  Promise.resolve(onSession?.(user,app,{emulator})).catch(e=>console.warn(e));});
 }catch(e){status('Firebase indisponível. O modo de treino local continua disponível.');console.warn(e);}})();
}
