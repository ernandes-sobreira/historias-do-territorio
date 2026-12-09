// Firebase is the selected backend; no access to a dedicated project has been configured.
// Keep all community reads and writes disabled until authorization and privacy tests pass.
export const collaboration={provider:'firebase',enabled:false};
export async function syncPending(){return {enabled:false,reason:'Servidor Firebase privado não configurado; registros permanecem no aparelho.'};}
