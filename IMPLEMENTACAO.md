# Histórias do Território — versão local de avaliação 0.1

Disciplina de Biologia Intercultural, Prof. Manoel dos Santos Filho, 3 a 5 de fevereiro de 2027.

## Publicação
A raiz de main contém a interface estática. GitHub Pages, main / (root), HTTPS, caminhos relativos. O README original é preservado. Nenhum dado real de alunos ou comunidades integra o Git. O Leaflet 1.9.4 é carregado via CDN com integridade SRI e pré-armazenado pelo service worker no primeiro acesso online. Aguarde a indicação “Interface offline pronta” antes de desligar a rede.

## Fluxo local
- Mapa de treino com coordenadas fictícias e exemplos didáticos. Áreas locais novas, categorias editáveis e bases GeoJSON WGS84 importadas. Não são utilizados tiles externos.
- IndexedDB: rascunhos, blobs JPEG recodificados, coordenadas escolhidas, geometria, áreas, comentários e likes locais; não usar para informações sensíveis nesta avaliação. As fotos importadas não têm extração EXIF nesta versão; nunca recebem GPS automático. GPS solicitado uma única vez no obturador da câmera, com janela temporal, círculo de precisão e confirmação. Não há GPS no retorno da rede.
- IDs UUID gerados no aparelho; status local/pending/sending/confirmed definidos. Pendente não muda para Confirmada sem servidor. Trocar área/fechar editor conserva o rascunho em Meus envios.
- IndexedDB é armazenamento local não criptografado e pode ser descartado pelo navegador; não é backup. Todos os apps do mesmo domínio github.io compartilham a origem de segurança. Antes de registrar informações reais, avaliar domínio isolado, dispositivos compartilhados, criptografia e exportação/backup sob controle comunitário.

## Colaboração: bloqueada
O arquivo backend.js permanece desativado. supabase/schema-draft.sql é uma proposta de esquema RLS não aplicada nem auditada. Não reutilizar o banco de outro aplicativo sem autorização.
1. Provisionar um projeto Supabase dedicado, configurar Auth, URL de redirecionamento do app e somente chave publishable para o frontend. Não usar service_role ou secrets no Git. Validar configurações de Data API, RLS e Storage e manter bucket privado.
2. Implementar servidor autenticado para criar comunidade, designar administradores e moderadores, convidar e consumir convite de uso único com expiração e hash; verificar associação do usuário a cada operação. Definir governança e consentimento da comunidade.
3. Endpoint de publicação recebe apenas shared_geometry (nunca original para approx/hidden), título/descrição/categoria, IDs estáveis do registro e fotos JPEG. Calcular/validar no servidor o retângulo de células de 0,05° para approx, remover precisão e impedir coordenadas para hidden; impedir contorno exato em modo approx. Recodificar JPEG no servidor para remover EXIF/GPS; não aceitar uploads diretos. Revisar conteúdo de texto/foto que possa revelar locais. Usar caminhos de objeto baseados em UUID de comunidade/história/foto; conferir associação antes de cada operação e restringir privilégios do serviço. Não devolver localização bruta nem URLs públicas. Fotos acessíveis só após confirmação e RLS. Usar transações e operação idempotente por (community_id,id) e por foto; confirmar após todos os arquivos estarem disponíveis, manter cópia local se houver falha/reinício. Não publicar automaticamente rascunhos locais de teste.
4. Implementar login/convites, leitura de mapas compartilhados, comentários/likes reais, moderação, exportação filtrada e syncPending com filas vinculadas ao usuário e comunidade autenticados. Logout limpa caches privados, nunca compartilha automaticamente rascunhos entre contas. O SW só armazena arquivos estáticos.
5. Testar com duas contas e duas comunidades fictícias; validar REST, Storage autenticado, revogação de acesso e ausência de dados exatos/EXIF. Testar perda de rede e reenvio idempotente. Não liberar colaboração até aprovação dos testes.
6. Definir com a comunidade custódia, retirada de consentimento, retenção, backups, custos, acesso após aula e responsáveis.

## Aceitação obrigatória — ainda não executada em celular
1. Online, esperar cache offline pronto. Abrir mapa de treino.
2. Em modo avião, registrar três histórias com fotos sintéticas: ponto manual A, área B, C sem coordenadas. Anotar IDs e posições. Criar rascunho extra, trocar de área, fechar navegador e reabrir offline.
3. Conferir fotos e rascunhos em Meus envios, pinos e área, sem alteração indevida da geometria. Voltar online e verificar nenhum registro local duplicado. Na versão local, a fila permanece Pendente; não é confirmação remota.
4. Em ambiente privado configurado: enviar os mesmos IDs duas vezes, interromper envio, retomar, garantir uma história por ID e todas as fotos, sem troca de comunidade. Com duas contas, testar tentativas de listar, ler por ID, baixar foto e alterar publicações/likes/comentários de comunidade alheia. Confirmar ausência de coordenadas originais e metadados GPS em exports e objetos para approx/hidden.

## Atualização 0.2 — Firebase e mapa real
O projeto FishBook usa Firebase Authentication com Google e Realtime Database, mas seu projeto e regras não são reutilizados. O Histórias do Território terá projeto dedicado na mesma conta. A entrada agora é explícita, e a opção de treino local não é autenticação. firebase-config.js está desativado; firebase-auth.js contém a implementação real de login quando configurada, não um login de demonstração. A publicação permanece bloqueada. O esquema Supabase anterior é histórico, não será aplicado.
O mapa de treino tem uma base vetorial fictícia local; "Explorar mapa real (online)" abre uma área independente em escala do Brasil com tiles OSM, mediante aviso. Ativação de tiles em área local é opcional, não persistente e não deve ser usada em regiões sensíveis. O service worker não pré-baixa nem armazena tiles. Para uso comunitário, importar GeoJSON autorizado é a alternativa offline.

## Atualização 0.3: projeto Firebase dedicado (9 dez 2026)
O projeto `historias-do-territorio` foi criado e `firebase-config.js` recebeu a configuração Web pública. O login Google está habilitado. A publicação comunitária segue bloqueada: as regras publicadas do Firestore negam tudo e `backend.js` continua desativado. As regras propostas e seus testes estão em `firestore/`. O estado completo e os próximos passos estão em FIREBASE.md. O cache do service worker passou para v3 para entregar a nova configuração.

## Atualização 0.4: comunidade (9 dez 2026)
`store.js` ganhou `sharedLocation()`, a conversão única de localização para envio (oculta, quadrado de cerca de 1 km, ou exata). `community.js` implementa comunidades privadas, convites de uso único, mural, comentários, joinhas e o envio manual de cada história, com fotos em bytes no Firestore. O modo local e o IndexedDB não mudaram, e nada é enviado sem o botão Enviar. Tudo fica atrás de `enableCommunityPublishing`. Detalhes em FIREBASE.md.

## Atualização 0.5: postar em um passo (9 dez 2026)
A interface foi refeita. Três botões embaixo: Mapa, + e Histórias. Postar é escolher a foto, escrever o que é, marcar onde é e publicar. O mapa é sempre o mapa real (OpenStreetMap), e os pedaços vistos com internet ficam guardados no aparelho para uso sem rede. O mapa mostra manchas de calor onde há mais fotos, usando só o que cada pessoa escolheu mostrar. Saíram o mapa de treino, as áreas locais, o desenho de polígonos, a legenda editável e a câmera própria (o celular oferece câmera ou galeria pelo seletor de foto). Com comunidade escolhida, Publicar envia na hora; sem internet, a história fica na fila e sobe quando a rede volta. As seções anteriores deste arquivo descrevem a interface antiga.

## Atualização 0.6: espaço único (9 dez 2026)
O aplicativo passou a ser uma comunidade só, aberta a qualquer conta Google. Entrar com a conta já coloca a pessoa dentro. Saíram da tela os convites, a criação de comunidades e a administração de membros. A tela de postar avisa que todos veem o que é publicado. Detalhes e consequências em FIREBASE.md.

## Atualização 0.7: início, reações e correções de foto (9 dez 2026)
A primeira aba virou Início: saudação, números (histórias, fotos, lugares), últimas fotos e o mapa ao lado em telas largas. As histórias ganharam cinco reações (Gostei, Que bonito, Aprendi, Preocupa, Triste), definidas em `ICON` no `app.js` e em `REACTIONS` no `community.js`, com a lista espelhada nas regras do Firestore. Correções: o botão que retira a foto do rascunho dizia "Tirar" e passou a dizer "Remover"; o cartão insiste até as fotos chegarem; com conta, publicar sempre entra na fila, mesmo antes de o servidor responder.
