// O envio para a comunidade é sempre manual e por história (community.js, botão Enviar em Meus envios).
// Não existe sincronização automática: registros locais e de treino nunca saem do aparelho sozinhos.
export const collaboration={provider:'firebase',enabled:false,mode:'manual'};
export async function syncPending(){return {enabled:false,reason:'Envio manual por história; nada é enviado automaticamente.'};}
