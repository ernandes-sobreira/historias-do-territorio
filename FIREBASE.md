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
| Regras publicadas | tudo bloqueado (`firestore/firestore.production.rules`) |
| Cloud Storage | NÃO ativado, exige plano Blaze. Pendência registrada, nenhum upgrade feito |
| Backups do Firestore | NÃO ativados, exigem plano Blaze |

O nome do projeto ficou sem acentos porque o console do Firebase não aceita acentos no nome. O nome público mostrado na tela de login do Google é "Histórias do Território".

## O que o aplicativo faz hoje

- `firebase-config.js` tem a configuração Web pública e `enableFirebaseAuth = true`. O botão "Entrar com Google" funciona.
- `enableCommunityPublishing = false` e `backend.js` continuam desativados. Depois do login, nenhum dado sai do aparelho e nenhuma leitura do banco é possível, porque as regras publicadas negam tudo.
- O IndexedDB local (`store.js`) não foi alterado.

## Arquitetura de dados proposta (`firestore/firestore.rules`)

Estas regras NÃO estão publicadas. Elas foram testadas no emulador (`firestore/rules.test.mjs`, 140 casos, workflow "Teste das regras do Firestore").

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
4. Localização em três níveis. `hidden` exige `location == null`. `approx` aceita somente quatro índices inteiros de células de 0,05 grau (`x0, y0, x1, y1`), e qualquer número decimal é recusado. `exact` aceita ponto ou polígono. Campos extras são recusados, então a geometria original não tem onde viajar.
5. Fotos ficam como bytes dentro do Firestore, sob as mesmas regras de associação. Não há link público nem token de download.

Conversão de `approx` no aparelho, antes de qualquer envio: `x0 = Math.floor(minLon / 0.05)`, `y0 = Math.floor(minLat / 0.05)`, `x1 = Math.floor(maxLon / 0.05) + 1`, `y1 = Math.floor(maxLat / 0.05) + 1`.

## Limites que as regras não resolvem

- O dono do projeto Firebase sempre consegue ler todos os dados pelo console. O isolamento vale entre comunidades e usuários do app, não contra o administrador da conta Google. Isso precisa ser dito às comunidades.
- As regras não inspecionam o conteúdo do JPEG. A remoção de EXIF e GPS depende da recodificação em canvas feita em `store.js` (`cleanPhoto`).
- Texto livre (título, descrição, comentário) pode revelar um lugar. Nenhuma regra impede isso.
- Sem Cloud Functions (plano Blaze) não há recodificação de fotos nem validação no servidor além das regras.
- As regras não garantem que sempre reste um admin na comunidade.

## Próximos passos, nesta ordem

1. Implementar no cliente: escolha de comunidade, convite, sincronização por usuário e comunidade, conversão de `approx`, envio de fotos em bytes (reduzir para caber em 900 KB).
2. No console, criar `platformAdmins/{uid}` para os professores responsáveis.
3. Publicar `firestore/firestore.rules` e repetir os testes de isolamento com duas contas Google reais e duas comunidades fictícias.
4. Só então mudar `enableCommunityPublishing` para `true`.

## Limites do plano gratuito (Spark)

Firestore: 1 GiB armazenado, 50 mil leituras, 20 mil gravações e 20 mil exclusões por dia. Com fotos de até 900 KB dentro do banco, 1 GiB comporta na ordem de mil a três mil fotos somando todas as comunidades. Cada documento do Firestore tem teto de 1 MiB. Authentication com Google não tem custo no Spark.

Nunca colocar no repositório chave de conta de serviço, senha ou JSON administrativo.
