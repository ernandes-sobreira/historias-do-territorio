// Testes de isolamento e privilégios das regras do Firestore (emulador local).
// Execução: npx firebase emulators:exec --only firestore --project demo-historias "node rules.test.mjs"
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, collection, collectionGroup, getDocs, query, where,
  writeBatch, serverTimestamp, Timestamp, Bytes } from 'firebase/firestore';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const env = await initializeTestEnvironment({
  projectId: 'demo-historias',
  firestore: { rules: readFileSync(new URL('./firestore.rules', import.meta.url), 'utf8'), host: '127.0.0.1', port: 8085 },
});
await env.clearFirestore();

const hash = s => createHash('sha256').update(s).digest('hex');
const db = uid => env.authenticatedContext(uid).firestore();
const anon = env.unauthenticatedContext().firestore();
const soon = () => Timestamp.fromMillis(Date.now() + 86400000);
const past = () => Timestamp.fromMillis(Date.now() - 60000);
let pass = 0, fail = 0; const failures = [];
async function t(name, p) { try { await p; pass++; console.log('PASS  ' + name); } catch (e) { fail++; failures.push(name); console.log('FAIL  ' + name + ' :: ' + (e.message || e).split('\n')[0]); } }
const ok = assertSucceeds, no = assertFails;

const invite = (role, by, expiresAt = soon()) => ({ role, createdBy: by, createdAt: serverTimestamp(), expiresAt, usedBy: null, usedAt: null });
function join(uid, cid, code, role, name = uid) {
  const d = db(uid), b = writeBatch(d), iid = hash(code);
  b.set(doc(d, `communities/${cid}/members/${uid}`), { uid, role, displayName: name, inviteId: iid, joinedAt: serverTimestamp() });
  b.update(doc(d, `communities/${cid}/invites/${iid}`), { usedBy: uid, usedAt: serverTimestamp() });
  return b.commit();
}
const post = (uid, extra = {}) => ({ authorId: uid, authorName: uid, title: 'História', description: 'texto', category: 'Roça',
  privacy: 'hidden', location: null, photoCount: 0, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), ...extra });
const community = (by, name) => ({ name, description: '', categories: ['Roça', 'Pesca'], createdBy: by, createdAt: serverTimestamp(), bootstrapOpen: true });

// Único dado semeado fora das regras: o administrador da plataforma (no console, em produção).
await env.withSecurityRulesDisabled(async c => { await setDoc(doc(c.firestore(), 'platformAdmins/prof'), { note: 'seed' }); });

console.log('\n== 1. Usuários não autenticados ==');
await t('anon não lê comunidade', no(getDoc(doc(anon, 'communities/A'))));
await t('anon não lista comunidades', no(getDocs(collection(anon, 'communities'))));
await t('anon não lê perfil', no(getDoc(doc(anon, 'users/alice'))));
await t('anon não escreve perfil', no(setDoc(doc(anon, 'users/x'), { displayName: 'x' })));
await t('anon não lê platformAdmins', no(getDoc(doc(anon, 'platformAdmins/prof'))));

console.log('\n== 2. Criação de comunidade e bootstrap ==');
await t('usuário comum não cria comunidade', no(setDoc(doc(db('bob'), 'communities/X'), community('bob', 'X'))));
await t('usuário comum não se inscreve em platformAdmins', no(setDoc(doc(db('bob'), 'platformAdmins/bob'), { a: 1 })));
await t('prof cria comunidade A', ok(setDoc(doc(db('prof'), 'communities/A'), community('prof', 'Aldeia A'))));
await t('prof cria comunidade B', ok(setDoc(doc(db('prof'), 'communities/B'), community('prof', 'Aldeia B'))));
await t('prof não cria comunidade em nome de outro', no(setDoc(doc(db('prof'), 'communities/C'), community('alice', 'C'))));
await t('prof não emite convite de membro no bootstrap', no(setDoc(doc(db('prof'), `communities/A/invites/${hash('m0')}`), invite('member', 'prof'))));
await t('prof emite convite de admin para A', ok(setDoc(doc(db('prof'), `communities/A/invites/${hash('adminA')}`), invite('admin', 'prof'))));
await t('prof emite convite de admin para B', ok(setDoc(doc(db('prof'), `communities/B/invites/${hash('adminB')}`), invite('admin', 'prof'))));
await t('convite com ID fora do padrão é recusado', no(setDoc(doc(db('prof'), 'communities/A/invites/codigo-claro'), invite('admin', 'prof'))));
await t('prof (criador, não membro) não lê publicações de A', no(getDocs(collection(db('prof'), 'communities/A/posts'))));
await t('alice entra em A como admin pelo convite', ok(join('alice', 'A', 'adminA', 'admin')));
await t('dave entra em B como admin pelo convite', ok(join('dave', 'B', 'adminB', 'admin')));
await t('alice fecha o bootstrap de A', ok(updateDoc(doc(db('alice'), 'communities/A'), { bootstrapOpen: false })));
await t('alice não reabre o bootstrap', no(updateDoc(doc(db('alice'), 'communities/A'), { bootstrapOpen: true })));
await t('prof não emite novo convite após bootstrap fechado', no(setDoc(doc(db('prof'), `communities/A/invites/${hash('again')}`), invite('admin', 'prof'))));
await t('alice não altera createdBy da comunidade', no(updateDoc(doc(db('alice'), 'communities/A'), { createdBy: 'alice' })));

console.log('\n== 3. Convites e elevação de privilégio ==');
await t('alice (admin) cria convite de membro', ok(setDoc(doc(db('alice'), `communities/A/invites/${hash('m1')}`), invite('member', 'alice'))));
await t('alice cria convite expirado? recusado na criação', no(setDoc(doc(db('alice'), `communities/A/invites/${hash('old')}`), invite('member', 'alice', past()))));
await t('bob não entra sem convite', no(setDoc(doc(db('bob'), 'communities/A/members/bob'), { uid: 'bob', role: 'member', displayName: 'bob', inviteId: hash('nada'), joinedAt: serverTimestamp() })));
await t('bob não entra como admin usando convite de membro', no(join('bob', 'A', 'm1', 'admin')));
await t('bob não entra sem marcar o convite como usado', no(setDoc(doc(db('bob'), 'communities/A/members/bob'), { uid: 'bob', role: 'member', displayName: 'bob', inviteId: hash('m1'), joinedAt: serverTimestamp() })));
await t('bob não queima o convite sem entrar', no(updateDoc(doc(db('bob'), `communities/A/invites/${hash('m1')}`), { usedBy: 'bob', usedAt: serverTimestamp() })));
await t('bob não cria membro para outra pessoa', no(setDoc(doc(db('bob'), 'communities/A/members/carol'), { uid: 'carol', role: 'member', displayName: 'c', inviteId: hash('m1'), joinedAt: serverTimestamp() })));
await t('bob entra em A como membro pelo convite', ok(join('bob', 'A', 'm1', 'member')));
await t('carol não reutiliza o convite já usado', no(join('carol', 'A', 'm1', 'member')));
await t('bob não promove a si mesmo', no(updateDoc(doc(db('bob'), 'communities/A/members/bob'), { role: 'admin' })));
await t('bob não troca o próprio uid/convite', no(updateDoc(doc(db('bob'), 'communities/A/members/bob'), { inviteId: 'x' })));
await t('bob altera apenas o próprio nome exibido', ok(updateDoc(doc(db('bob'), 'communities/A/members/bob'), { displayName: 'Bob' })));
await t('bob não cria convites', no(setDoc(doc(db('bob'), `communities/A/invites/${hash('b1')}`), invite('member', 'bob'))));
await t('bob não lê convites', no(getDocs(collection(db('bob'), 'communities/A/invites'))));
await t('bob não rebaixa a admin alice', no(updateDoc(doc(db('bob'), 'communities/A/members/alice'), { role: 'member' })));
await t('bob não remove alice', no(deleteDoc(doc(db('bob'), 'communities/A/members/alice'))));
await t('bob não edita a comunidade', no(updateDoc(doc(db('bob'), 'communities/A'), { name: 'hack' })));
await t('alice não se autopromove/rebaixa por update de papel próprio', no(updateDoc(doc(db('alice'), 'communities/A/members/alice'), { role: 'member' })));
await env.withSecurityRulesDisabled(async c => { await setDoc(doc(c.firestore(), `communities/A/invites/${hash('exp')}`), { role: 'member', createdBy: 'alice', createdAt: past(), expiresAt: past(), usedBy: null, usedAt: null }); });
await t('carol não entra com convite vencido', no(join('carol', 'A', 'exp', 'member')));
await t('listar uma comunidade no perfil não dá acesso a ela', (async () => { await assertSucceeds(setDoc(doc(db('carol'), 'users/carol'), { displayName: 'Carol', communities: ['A', 'B'], updatedAt: serverTimestamp() })); await assertFails(getDoc(doc(db('carol'), 'communities/A'))); await assertFails(getDocs(collection(db('carol'), 'communities/A/posts'))); })());
await t('bob não grava campo de papel no próprio perfil', no(setDoc(doc(db('bob'), 'users/bob'), { displayName: 'Bob', role: 'admin' })));
await t('bob grava o próprio perfil', ok(setDoc(doc(db('bob'), 'users/bob'), { displayName: 'Bob', communities: ['A'], updatedAt: serverTimestamp() })));
await t('alice não lê o perfil de bob', no(getDoc(doc(db('alice'), 'users/bob'))));
await t('alice não escreve o perfil de bob', no(setDoc(doc(db('alice'), 'users/bob'), { displayName: 'x' })));

console.log('\n== 4. Publicações e privacidade das coordenadas ==');
const pA = 'communities/A/posts';
await t('bob publica história sem localização (hidden)', ok(setDoc(doc(db('bob'), `${pA}/p1`), post('bob'))));
await t('hidden com coordenadas é recusado', no(setDoc(doc(db('bob'), `${pA}/p2`), post('bob', { location: { kind: 'point', lat: -16.07, lng: -57.68 } }))));
await t('hidden com célula aproximada é recusado', no(setDoc(doc(db('bob'), `${pA}/p2`), post('bob', { location: { x0: 1, y0: 1, x1: 2, y1: 2 } }))));
await t('approx com índices inteiros de célula é aceito', ok(setDoc(doc(db('bob'), `${pA}/p3`), post('bob', { privacy: 'approx', location: { x0: -5769, y0: -1608, x1: -5768, y1: -1607 } }))));
await t('approx com coordenada decimal é recusado', no(setDoc(doc(db('bob'), `${pA}/p4`), post('bob', { privacy: 'approx', location: { x0: -57.6834, y0: -16.0712, x1: -57.6, y1: -16.0 } }))));
await t('approx com lat/lng exatos embutidos é recusado', no(setDoc(doc(db('bob'), `${pA}/p4`), post('bob', { privacy: 'approx', location: { x0: -5769, y0: -1608, x1: -5768, y1: -1607, lat: -16.0712, lng: -57.6834 } }))));
await t('approx com ponto exato é recusado', no(setDoc(doc(db('bob'), `${pA}/p4`), post('bob', { privacy: 'approx', location: { kind: 'point', lat: -16.0712, lng: -57.6834 } }))));
await t('campo extra com geometria original é recusado', no(setDoc(doc(db('bob'), `${pA}/p4`), post('bob', { privacy: 'approx', location: { x0: -5769, y0: -1608, x1: -5768, y1: -1607 }, originalGeometry: { lat: -16.0712, lng: -57.6834 } }))));
await t('exact com ponto é aceito', ok(setDoc(doc(db('bob'), `${pA}/p5`), post('bob', { privacy: 'exact', location: { kind: 'point', lat: -16.0712, lng: -57.6834, accuracy: 12 } }))));
await t('exact com polígono é aceito', ok(setDoc(doc(db('bob'), `${pA}/p6`), post('bob', { privacy: 'exact', location: { kind: 'polygon', vertices: [{ lat: 0, lng: 0 }, { lat: 0, lng: 1 }, { lat: 1, lng: 1 }] } }))));
await t('trocar approx por hidden mantendo a célula é recusado', no(updateDoc(doc(db('bob'), `${pA}/p3`), { privacy: 'hidden', updatedAt: serverTimestamp() })));
await t('bob não publica em nome de alice', no(setDoc(doc(db('bob'), `${pA}/p7`), post('alice'))));
await t('alice lê a história de bob (mesma comunidade)', ok(getDoc(doc(db('alice'), `${pA}/p1`))));
await t('alice não edita a história de bob', no(updateDoc(doc(db('alice'), `${pA}/p1`), { title: 'x', updatedAt: serverTimestamp() })));
await t('bob edita a própria história', ok(updateDoc(doc(db('bob'), `${pA}/p1`), { title: 'Novo título', updatedAt: serverTimestamp() })));
await t('bob não transfere a autoria', no(updateDoc(doc(db('bob'), `${pA}/p1`), { authorId: 'alice', updatedAt: serverTimestamp() })));

console.log('\n== 5. Fotografias ==');
const small = Bytes.fromUint8Array(new Uint8Array(50 * 1024)), big = Bytes.fromUint8Array(new Uint8Array(950 * 1024));
const photo = (uid, data = small, extra = {}) => ({ authorId: uid, mime: 'image/jpeg', width: 1280, height: 960, data, createdAt: serverTimestamp(), ...extra });
await t('bob anexa foto à própria história', ok(setDoc(doc(db('bob'), `${pA}/p1/photos/f1`), photo('bob'))));
await t('alice não anexa foto à história de bob', no(setDoc(doc(db('alice'), `${pA}/p1/photos/f2`), photo('alice'))));
await t('foto acima de 900 KB é recusada', no(setDoc(doc(db('bob'), `${pA}/p1/photos/f3`), photo('bob', big))));
await t('foto com campo extra (ex.: gps) é recusada', no(setDoc(doc(db('bob'), `${pA}/p1/photos/f3`), photo('bob', small, { gps: { lat: 1, lng: 2 } }))));
await t('foto com URL pública no lugar dos bytes é recusada', no(setDoc(doc(db('bob'), `${pA}/p1/photos/f3`), { authorId: 'bob', mime: 'image/jpeg', url: 'https://exemplo/f.jpg', createdAt: serverTimestamp() })));
await t('foto não pode ser alterada depois', no(updateDoc(doc(db('bob'), `${pA}/p1/photos/f1`), { mime: 'image/png' })));
await t('alice (mesma comunidade) vê a foto', ok(getDoc(doc(db('alice'), `${pA}/p1/photos/f1`))));
await t('anon não vê a foto', no(getDoc(doc(anon, `${pA}/p1/photos/f1`))));
await t('carol (sem comunidade) não vê a foto', no(getDoc(doc(db('carol'), `${pA}/p1/photos/f1`))));

console.log('\n== 6. Comentários e curtidas ==');
await t('alice comenta', ok(setDoc(doc(db('alice'), `${pA}/p1/comments/c1`), { authorId: 'alice', authorName: 'Alice', text: 'Bonito', createdAt: serverTimestamp() })));
await t('alice não comenta em nome de bob', no(setDoc(doc(db('alice'), `${pA}/p1/comments/c2`), { authorId: 'bob', authorName: 'Bob', text: 'x', createdAt: serverTimestamp() })));
await t('alice curte', ok(setDoc(doc(db('alice'), `${pA}/p1/likes/alice`), { createdAt: serverTimestamp() })));
await t('alice troca a reação para preocupa', ok(updateDoc(doc(db('alice'), `${pA}/p1/likes/alice`), { kind: 'preocupa' })));
await t('reação com tipo inventado é recusada', no(updateDoc(doc(db('alice'), `${pA}/p1/likes/alice`), { kind: 'odio' })));
await t('bob reage com tipo válido', ok(setDoc(doc(db('bob'), `${pA}/p1/likes/bob`), { createdAt: serverTimestamp(), kind: 'bonito' })));
await t('bob não muda a reação de alice', no(updateDoc(doc(db('bob'), `${pA}/p1/likes/alice`), { kind: 'triste' })));
await t('reação com campo extra é recusada', no(setDoc(doc(db('alice'), `${pA}/p3/likes/alice`), { createdAt: serverTimestamp(), kind: 'gostei', peso: 10 })));
await t('alice não curte em nome de bob', no(setDoc(doc(db('alice'), `${pA}/p1/likes/bob`), { createdAt: serverTimestamp() })));
await t('bob não apaga o comentário de alice', no(deleteDoc(doc(db('bob'), `${pA}/p1/comments/c1`))));

console.log('\n== 7. Áreas e categorias ==');
const area = uid => ({ name: 'Território', description: '', vertices: [{ lat: 0, lng: 0 }, { lat: 0, lng: 1 }, { lat: 1, lng: 1 }], createdBy: uid, updatedAt: serverTimestamp() });
await t('alice (admin) cria área', ok(setDoc(doc(db('alice'), 'communities/A/areas/a1'), area('alice'))));
await t('bob (membro) não cria área', no(setDoc(doc(db('bob'), 'communities/A/areas/a2'), area('bob'))));
await t('bob lê a área da própria comunidade', ok(getDoc(doc(db('bob'), 'communities/A/areas/a1'))));
await t('alice edita as categorias', ok(updateDoc(doc(db('alice'), 'communities/A'), { categories: ['Roça', 'Pesca', 'Nascente'] })));

console.log('\n== 8. Isolamento entre as comunidades A e B ==');
const pB = 'communities/B/posts';
await t('dave publica em B', ok(setDoc(doc(db('dave'), `${pB}/q1`), post('dave', { privacy: 'exact', location: { kind: 'point', lat: -15.5, lng: -56.1 } }))));
await t('dave anexa foto em B', ok(setDoc(doc(db('dave'), `${pB}/q1/photos/g1`), photo('dave'))));
await t('dave cria área em B', ok(setDoc(doc(db('dave'), 'communities/B/areas/b1'), area('dave'))));
for (const [who, label] of [['bob', 'bob (membro de A)'], ['alice', 'alice (admin de A)'], ['carol', 'carol (sem comunidade)'], ['prof', 'prof (criador)']]) {
  const d = db(who);
  if (who !== 'prof') await t(`${label} não lê o documento da comunidade B`, no(getDoc(doc(d, 'communities/B'))));
  await t(`${label} não lista publicações de B`, no(getDocs(collection(d, pB))));
  await t(`${label} não lê publicação de B pelo ID`, no(getDoc(doc(d, `${pB}/q1`))));
  await t(`${label} não baixa foto de B`, no(getDoc(doc(d, `${pB}/q1/photos/g1`))));
  await t(`${label} não lista membros de B`, no(getDocs(collection(d, 'communities/B/members'))));
  await t(`${label} não lê áreas de B`, no(getDoc(doc(d, 'communities/B/areas/b1'))));
  await t(`${label} não publica em B`, no(setDoc(doc(d, `${pB}/x-${who}`), post(who))));
  await t(`${label} não altera publicação de B`, no(updateDoc(doc(d, `${pB}/q1`), { title: 'x', updatedAt: serverTimestamp() })));
  await t(`${label} não apaga publicação de B`, no(deleteDoc(doc(d, `${pB}/q1`))));
  await t(`${label} não comenta em B`, no(setDoc(doc(d, `${pB}/q1/comments/x-${who}`), { authorId: who, authorName: who, text: 'x', createdAt: serverTimestamp() })));
  await t(`${label} não curte em B`, no(setDoc(doc(d, `${pB}/q1/likes/${who}`), { createdAt: serverTimestamp() })));
  await t(`${label} não lê convites de B`, no(getDocs(collection(d, 'communities/B/invites'))));
}
await t('alice (admin de A) não cria convite em B', no(setDoc(doc(db('alice'), `communities/B/invites/${hash('zz')}`), invite('admin', 'alice'))));
await t('alice (admin de A) não promove ninguém em B', no(updateDoc(doc(db('alice'), 'communities/B/members/dave'), { role: 'member' })));
await t('consulta collectionGroup de todas as publicações é negada', no(getDocs(collectionGroup(db('bob'), 'posts'))));
await t('consulta collectionGroup de todas as fotos é negada', no(getDocs(collectionGroup(db('bob'), 'photos'))));
await t('bob lista as próprias associações', ok(getDocs(query(collectionGroup(db('bob'), 'members'), where('uid', '==', 'bob')))));
await t('bob não lista as associações de dave', no(getDocs(query(collectionGroup(db('bob'), 'members'), where('uid', '==', 'dave')))));
await t('bob não lista todas as associações', no(getDocs(collectionGroup(db('bob'), 'members'))));

console.log('\n== 8b. Espaço único aberto (geral) ==');
await t('prof cria o espaço geral', ok(setDoc(doc(db('prof'), 'communities/geral'), community('prof', 'Histórias do Território'))));
const openJoin = (uid, extra = {}) => ({ uid, role: 'member', displayName: uid, joinedAt: serverTimestamp(), ...extra });
await t('anon não lê histórias do espaço geral', no(getDocs(collection(anon, 'communities/geral/posts'))));
await t('erin (logada, ainda fora) não lê histórias do espaço geral', no(getDocs(collection(db('erin'), 'communities/geral/posts'))));
await t('erin não entra no geral como admin', no(setDoc(doc(db('erin'), 'communities/geral/members/erin'), openJoin('erin', { role: 'admin' }))));
await t('erin não inscreve outra pessoa no geral', no(setDoc(doc(db('erin'), 'communities/geral/members/zed'), openJoin('zed'))));
await t('erin entra sozinha no geral como membro', ok(setDoc(doc(db('erin'), 'communities/geral/members/erin'), openJoin('erin'))));
await t('erin não se promove no geral', no(updateDoc(doc(db('erin'), 'communities/geral/members/erin'), { role: 'admin' })));
await t('erin publica no geral', ok(setDoc(doc(db('erin'), 'communities/geral/posts/g1'), post('erin'))));
await t('erin lê histórias do geral', ok(getDocs(collection(db('erin'), 'communities/geral/posts'))));
await t('erin não edita o espaço geral', no(updateDoc(doc(db('erin'), 'communities/geral'), { name: 'x' })));
await t('entrada aberta não vale para outra comunidade', no(setDoc(doc(db('erin'), 'communities/B/members/erin'), openJoin('erin'))));
await t('erin (membro do geral) continua sem ler a comunidade B', no(getDocs(collection(db('erin'), 'communities/B/posts'))));
await t('frank entra no geral e não edita a história de erin', (async () => { await assertSucceeds(setDoc(doc(db('frank'), 'communities/geral/members/frank'), openJoin('frank'))); await assertFails(updateDoc(doc(db('frank'), 'communities/geral/posts/g1'), { title: 'x', updatedAt: serverTimestamp() })); await assertFails(deleteDoc(doc(db('frank'), 'communities/geral/posts/g1'))); })());

console.log('\n== 9. Revogação de acesso ==');
await t('alice remove bob de A', ok(deleteDoc(doc(db('alice'), 'communities/A/members/bob'))));
await t('bob removido não lê mais publicações de A', no(getDoc(doc(db('bob'), `${pA}/p1`))));
await t('bob removido não baixa mais a própria foto', no(getDoc(doc(db('bob'), `${pA}/p1/photos/f1`))));
await t('bob removido não publica mais em A', no(setDoc(doc(db('bob'), `${pA}/p9`), post('bob'))));
await t('alice (admin) modera: apaga história de bob', ok(deleteDoc(doc(db('alice'), `${pA}/p5`))));

console.log(`\nRESULTADO: ${pass} aprovados, ${fail} reprovados`);
if (fail) console.log('Reprovados:\n - ' + failures.join('\n - '));
await env.cleanup();
process.exit(fail ? 1 : 0);
