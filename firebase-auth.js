import {firebaseConfig,enableFirebaseAuth} from './firebase-config.js';
const el=id=>document.getElementById(id);
export function initEntry(onLocal,onExit){
 const key='ht-local-entry-v2';
 const status=s=>el('auth-status').textContent=s;
 function showLocal(){el('entry').hidden=true;el('workspace-main').hidden=false;try{localStorage.setItem(key,'1');}catch{}onLocal?.();}
 function showEntry(){onExit?.();el('workspace-main').hidden=true;el('entry').hidden=false;try{localStorage.removeItem(key);}catch{}}
 el('local-enter').addEventListener('click',showLocal);el('back-entry').addEventListener('click',showEntry);
 try{if(localStorage.getItem(key)==='1')showLocal();}catch{}
 if(!enableFirebaseAuth||!firebaseConfig?.projectId||!firebaseConfig?.apiKey||!firebaseConfig?.authDomain){status('Login comunitário aguardando configuração segura do Firebase. Experimente o modo local.');return;}
 // Load the SDK only when a dedicated project is configured; never send local training data.
 (async()=>{try{
 const [{initializeApp},{getAuth,GoogleAuthProvider,signInWithPopup,onAuthStateChanged,setPersistence,browserLocalPersistence,signOut}]=await Promise.all([
 import('https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js'),
 import('https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js')
 ]);
 const auth=getAuth(initializeApp(firebaseConfig,'historias-do-territorio'));
 await setPersistence(auth,browserLocalPersistence);
 el('google-login').disabled=false;
 el('google-login').addEventListener('click',async()=>{try{el('google-login').disabled=true;await signInWithPopup(auth,new GoogleAuthProvider());}catch(e){status(e.code==='auth/unauthorized-domain'?'Autorize o domínio deste app no Firebase.':'Não foi possível entrar. Confira a conexão e tente novamente.');}finally{el('google-login').disabled=false;}});
 el('logout').addEventListener('click',()=>signOut(auth).catch(()=>status('Não foi possível sair.')));
 onAuthStateChanged(auth,user=>{el('logout').hidden=!user;el('google-login').hidden=!!user;status(user?'Conta autenticada: '+(user.displayName||'usuário')+'. O acesso comunitário ainda está bloqueado até validação do servidor.':'Entre com sua conta Google. A publicação comunitária ainda está bloqueada.');});
 }catch(e){status('Firebase indisponível. O modo de treino local continua disponível.');console.warn(e);}})();
}
