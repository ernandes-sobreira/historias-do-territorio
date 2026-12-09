// Deliberately disabled until a dedicated private project and access tests are approved.
// The client never attempts network calls or exposes exact coordinates without that gate.
export const collaboration={enabled:false,projectUrl:'',publishableKey:''};
export async function syncPending(){return {enabled:false,reason:'Servidor privado não configurado; registros permanecem no aparelho.'};}
