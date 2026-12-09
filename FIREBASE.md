# Firebase: estado da configuração (9 dez 2026)

Projeto dedicado, separado do FishBook e de qualquer outro projeto da conta.

| Item | Estado |
| --- | --- |
| Projeto | Historias do Territorio, ID `historias-do-territorio`, número 620213657606 |
| Plano | Spark (gratuito), sem conta de faturamento |
| Google Analytics e Gemini no Firebase | desativados |
| App Web | `1:620213657606:web:dd428dc15e665594886387` |
| Authentication | ativado, provedor Google ativado |
| Domínios autorizados | localhost, historias-do-territorio.firebaseapp.com, historias-do-territorio.web.app, ernandes-sobreira.github.io |
| Cloud Firestore | banco `(default)`, edição Standard, São Paulo (`southamerica-east1`), modo de produção |
| Regras publicadas | `firestore/firestore.rules`, desde 9 dez 2026 (o bloqueio total anterior está em `firestore/firestore.production.rules`) |
| Cloud Storage | NÃO ativado, exige plano Blaze. Pendência registrada, nenhum upgrade feito |
| Backups do Firestore | NÃO ativados, exigem plano Blaze |

O nome do projeto ficou sem acentos porque o console do Firebase não aceita acentos no nome. O nome público mostrado na tela de login do Google é "Histórias do Território".

## O que o aplicativo faz hoje

- `firebase-config.js` tem a configuração Web pública e `enableFirebaseAuth = true`. O botão "Entrar com Google" funciona.
- `enableCommunityPublishing` é a chave geral da comunidade. Com ela em `false`, a aba Comunidade só mostra um aviso e nada sai do aparelho.
- Com ela em `true` e as regras publicadas, `community.js` cuida de convites, mural, comentários, joinhas e do envio manual de cada história. Nada é enviado sem a pessoa ter apertado Publicar.
- O botão Publicar envia para a comunidade escolhida naquele momento. Sem internet, a história fica na fila ligada àquela conta e àquela comunidade, e sobe quando a rede volta. Histórias guardadas sem comunidade só saem do aparelho por um botão próprio, com confirmação.
- O IndexedDB local (`store.js`) não foi alterado.

## Arquitetura de dados proposta (`firestore/firestore.rules`)

Estas regras estão publicadas em produção. Elas foram testadas no emulador (`firestore/rules.test.mjs`, 140 casos, workflow "Teste das regras do Firestore").

```
/platformAdmins/{uid}                 criado só pelo console; autoriza criar comunidades
/users/{uid}                          perfil individual, só o dono lê e escreve
/communities/{cid}                    nome, descrição, categorias (até 12), createdBy, bootstrapOpen
  /members/{uid}                      uid, role ('admin' | 'member'), displayName, inviteId, joinedAt
  /invites/{sha256 do código}         role, createdBy, expiresAt (até 30 dias), usedBy, usedAt
  /areas/{areaId}                     áreas e territórios, escrita só de admin
  /posts/{postId}                     autor, título, descrição, categoria, privacy, location
    /photos/{photoId}                 JPEG em bytes (até 900 KB), sem Storage e sem URL
    /comments/{commentId}
    /likes/{uid}
```

Pontos centrais:

1. Toda leitura dentro de uma comunidade exige documento em `members/{uid}` daquela comunidade. Não existe consulta que atravesse comunidades.
2. A entrada só acontece por convite de uso único. O papel vem do convite, nunca do cliente. Membro comum não altera o próprio papel, não cria convites e não edita a comunidade.
3. Quem cria a comunidade (professor em `platformAdmins`) não vira membro. Emite o primeiro convite de admin e perde esse poder quando a comunidade grava `bootstrapOpen = false`. Isso sustenta a autonomia depois da disciplina.
4. Localização em três níveis. `hidden` exige `location == null`. `approx` aceita somente quatro índices inteiros de células de 0,01 grau, cerca de 1,1 km (`x0, y0, x1, y1`), e qualquer número decimal é recusado. `exact` aceita ponto ou polígono. Campos extras são recusados, então a geometria original não tem onde viajar.
5. Fotos ficam como bytes dentro do Firestore, sob as mesmas regras de associação. Não há link público nem token de download.

A conversão é feita no aparelho por `sharedLocation()` em `store.js`, e é o único caminho pelo qual uma localização entra no envio. Para `approx`, o resultado é o conjunto de células de 0,01 grau que contém o ponto ou a área. A grade é fixa, então o lugar real não fica no centro do quadrado e não pode ser deduzido dele. O tamanho da célula é a constante `CELL_DEG`; se mudar, mude também os limites em `validApprox` nas regras.

## Limites que as regras não resolvem

- O dono do projeto Firebase sempre consegue ler todos os dados pelo console. O isolamento vale entre comunidades e usuários do app, não contra o administrador da conta Google. Isso precisa ser dito às comunidades.
- As regras não inspecionam o conteúdo do JPEG. A remoção de EXIF e GPS depende da recodificação em canvas feita em `store.js` (`cleanPhoto`).
- Texto livre (título, descrição, comentário) pode revelar um lugar. Nenhuma regra impede isso.
- Sem Cloud Functions (plano Blaze) não há recodificação de fotos nem validação no servidor além das regras.
- As regras não garantem que sempre reste um admin na comunidade.

## Testes automatizados

- `firestore/rules.test.mjs`: regras no emulador (workflow "Teste das regras do Firestore").
- `tests/community.mjs`: o aplicativo real em cinco sessões de navegador contra os emuladores de Authentication e Firestore, com duas comunidades (workflow "Teste de ponta a ponta da comunidade"). Cobre convites, papéis, os três níveis de localização, fotos sem EXIF, reenvio sem duplicar, isolamento, revogação e preservação dos registros offline.
- `tests/offline.mjs`: modo local sem rede.

Nenhum deles usa contas Google reais nem celular real.

## Em uso desde 9 dez 2026: espaço único e aberto

Por decisão do responsável, o aplicativo é uma comunidade só. Não há convites nem criação de comunidades na tela.

- O espaço único é o documento `communities/geral`. Quem entra com qualquer conta Google vira membro comum dele automaticamente (regra de `members` para `cid == 'geral'`).
- Consequência: qualquer pessoa com conta Google que abrir o endereço do app lê todas as histórias, fotos e lugares publicados. Sem login, nada é lido.
- Cada pessoa só altera ou apaga o que ela mesma publicou. Quem tem `role: 'admin'` em `communities/geral/members` pode apagar histórias e comentários de outras pessoas. Hoje só a conta de Ernandes é admin; para nomear outra pessoa, troque o campo `role` dela no console.
- Remover um membro não impede a volta, porque a entrada é aberta. A moderação possível é apagar conteúdo.
- As regras de comunidades separadas com convite continuam no arquivo e nos testes, mas o app não as usa.
- Para voltar ao bloqueio total em uma emergência, publique `firestore/firestore.production.rules` no console.

## Limites do plano gratuito (Spark)

Firestore: 1 GiB armazenado, 50 mil leituras, 20 mil gravações e 20 mil exclusões por dia. Com fotos de até 900 KB dentro do banco, 1 GiB comporta na ordem de mil a três mil fotos somando todas as comunidades. Cada documento do Firestore tem teto de 1 MiB. Authentication com Google não tem custo no Spark.

Nunca colocar no repositório chave de conta de serviço, senha ou JSON administrativo.
