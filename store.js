// IndexedDB: records (including clean photo blobs), local areas and their reference bases.
const NAME='historias-do-territorio-local-v1';
export const dbReady=new Promise((resolve,reject)=>{const req=indexedDB.open(NAME,1);req.onupgradeneeded=()=>{const db=req.result;for(const name of ['records','areas'])if(!db.objectStoreNames.contains(name))db.createObjectStore(name,{keyPath:'id'});};req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);req.onblocked=()=>reject(Error('Feche outras abas do aplicativo.'));});
export async function readAll(store){const db=await dbReady;return new Promise((res,rej)=>{const t=db.transaction(store,'readonly');const q=t.objectStore(store).getAll();q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error);});}
export async function write(store,value){const db=await dbReady;return new Promise((res,rej)=>{const t=db.transaction(store,'readwrite');t.objectStore(store).put(value);t.oncomplete=()=>res(value);t.onerror=t.onabort=()=>rej(t.error||Error('Gravação interrompida'));});}
export async function remove(store,id){const db=await dbReady;return new Promise((res,rej)=>{const t=db.transaction(store,'readwrite');t.objectStore(store).delete(id);t.oncomplete=()=>res();t.onerror=t.onabort=()=>rej(t.error||Error('Exclusão interrompida'));});}
export function uuid(){return crypto.randomUUID();}
export async function cleanPhoto(file){if(file.size>35*1024*1024)throw Error('Imagem maior que 35 MB');let image;let objectURL;try{if('createImageBitmap'in window){image=await createImageBitmap(file);}else{objectURL=URL.createObjectURL(file);image=new Image();image.src=objectURL;await image.decode();}const w=image.width,h=image.height;if(!w||!h)throw Error('Imagem inválida');const f=Math.min(1,1600/Math.max(w,h));const c=document.createElement('canvas');c.width=Math.max(1,Math.round(w*f));c.height=Math.max(1,Math.round(h*f));const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(image,0,0,c.width,c.height);return await new Promise((resolve,reject)=>c.toBlob(b=>b?resolve(b):reject(Error('Não foi possível limpar a foto')),'image/jpeg',.82));}finally{image?.close?.();if(objectURL)URL.revokeObjectURL(objectURL);}}
// ---------- Localização compartilhada ----------
// Tamanho da célula do nível "aproximado": 0,01 grau, cerca de 1,1 km.
// As regras do Firestore só aceitam ÍNDICES INTEIROS de célula, nunca coordenadas.
export const CELL_DEG=0.01;
const UNITS=1e6,CELL_UNITS=Math.round(CELL_DEG*UNITS);
// Aritmética em inteiros (milionésimos de grau) para não errar a célula por arredondamento.
const cellIndex=v=>Math.floor(Math.round(v*UNITS)/CELL_UNITS);
function outerRing(g){if(!g)return null;if(g.type==='Point')return [g.coordinates];if(g.type==='Polygon')return g.coordinates[0];return null;}
// Único formato que sai do aparelho. hidden -> null; approx -> células; exact -> ponto ou polígono.
export function sharedLocation(record){
 const ring=outerRing(record.geometry),privacy=record.privacy;
 if(!ring||!ring.length||privacy==='hidden'||!['approx','exact'].includes(privacy))return null;
 for(const c of ring)if(!Number.isFinite(c[0])||!Number.isFinite(c[1])||Math.abs(c[0])>180||Math.abs(c[1])>90)throw Error('Coordenada inválida');
 if(privacy==='approx'){
  const xs=ring.map(c=>c[0]),ys=ring.map(c=>c[1]);
  return {x0:cellIndex(Math.min(...xs)),y0:cellIndex(Math.min(...ys)),x1:cellIndex(Math.max(...xs))+1,y1:cellIndex(Math.max(...ys))+1};
 }
 if(record.geometry.type==='Point'){
  const out={kind:'point',lat:ring[0][1],lng:ring[0][0]};
  if(Number.isFinite(record.accuracy)&&record.accuracy>0)out.accuracy=Math.round(record.accuracy);
  return out;
 }
 const vertices=ring.slice(0,-1).map(c=>({lat:c[1],lng:c[0]}));
 if(vertices.length<3)return null;
 if(vertices.length>300)throw Error('Área com vértices demais para compartilhar (máximo 300)');
 return {kind:'polygon',vertices};
}
// Converte o que veio do servidor em GeoJSON para desenhar no mapa.
export function locationToGeoJSON(loc){
 if(!loc)return null;
 if(loc.kind==='point')return {type:'Point',coordinates:[loc.lng,loc.lat]};
 if(loc.kind==='polygon'){const r=loc.vertices.map(v=>[v.lng,v.lat]);r.push(r[0].slice());return {type:'Polygon',coordinates:[r]};}
 if(Number.isInteger(loc.x0)){const d=n=>Number((n*CELL_UNITS/UNITS).toFixed(6));const a=d(loc.x0),b=d(loc.y0),c=d(loc.x1),e=d(loc.y1);return {type:'Polygon',coordinates:[[[a,b],[c,b],[c,e],[a,e],[a,b]]]};}
 return null;
}
export function describeShared(record){
 const loc=sharedLocation(record);
 if(!loc)return 'nenhuma localização';
 if(loc.kind==='point')return 'o ponto exato';
 if(loc.kind==='polygon')return 'a área exata desenhada';
 const n=(loc.x1-loc.x0)*(loc.y1-loc.y0);
 return n===1?'apenas um quadrado de cerca de 1 km que contém o lugar':'apenas '+n+' quadrados de cerca de 1 km que contêm a área';
}
export function sharedGeometry(record){return locationToGeoJSON(sharedLocation(record));}
// Fotos seguem como bytes para o Firestore: precisam caber em 880 KB.
export async function fitPhoto(blob,limit=880*1024){
 if(blob.size<=limit&&blob.type==='image/jpeg')return blob;
 const image=await createImageBitmap(blob);
 try{for(const [side,q] of [[1600,.78],[1280,.75],[1024,.72],[800,.7],[640,.65]]){
  const f=Math.min(1,side/Math.max(image.width,image.height));const c=document.createElement('canvas');c.width=Math.max(1,Math.round(image.width*f));c.height=Math.max(1,Math.round(image.height*f));
  const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(image,0,0,c.width,c.height);
  const out=await new Promise((res,rej)=>c.toBlob(b=>b?res(b):rej(Error('Não foi possível reduzir a foto')),'image/jpeg',q));
  if(out.size<=limit)return out;
 }}finally{image.close?.();}
 throw Error('Foto grande demais para compartilhar');
}
