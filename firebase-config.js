// Public WEB app configuration of the dedicated Firebase project "historias-do-territorio".
// These values are public identifiers, not secrets: access is controlled by Firestore rules.
// Never put service-account JSON, admin credentials or private keys here.
export const firebaseConfig = {
  apiKey: "AIzaSyDPcBmfmANOy6b1o3vX_CdJtg0B5GOc_1I",
  authDomain: "historias-do-territorio.firebaseapp.com",
  projectId: "historias-do-territorio",
  storageBucket: "historias-do-territorio.firebasestorage.app",
  messagingSenderId: "620213657606",
  appId: "1:620213657606:web:dd428dc15e665594886387"
};
// Google provider enabled and ernandes-sobreira.github.io authorized on 2026-12-09.
export const enableFirebaseAuth = true;
// Community publication remains blocked: production Firestore rules deny everything
// until the client sync is implemented and the two-account test passes.
export const enableCommunityPublishing = false;
