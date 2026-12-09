# Firebase — configuração pendente (não usa o banco FishBook)

A tela de entrada foi implementada, mas o login Google e a publicação permanecem desativados enquanto o ambiente privado não estiver configurado. Nenhum dado é enviado pelo modo local.

1. No console https://console.firebase.google.com/, crie um projeto dedicado Histórias do Território na mesma conta Google (não reutilize o projeto do FishBook). Analytics é opcional e não é necessário.
2. Cadastre um aplicativo Web. Copie somente o objeto de configuração público (firebaseConfig); nunca envie chave de serviço, senha ou arquivo JSON da conta de serviço.
3. Authentication > Sign-in method > Google: habilite o provedor e selecione o e-mail de suporte. Authentication > Settings > Authorized domains: adicione ernandes-sobreira.github.io.
4. Defina banco privado (Cloud Firestore) e políticas estritas; não inicialize com acesso público. Login por si só não autoriza acesso a uma comunidade.
5. Cloud Storage para fotos exige plano Blaze atualmente. Não vincule faturamento nem mude plano sem autorização expressa. Caso já exista plano dedicado, verifique os limites e custos. Não use URLs públicas nem links de download com token para fotos privadas.
6. Implementar API autenticada/servidor com convites de uso único, associação e papéis definidos pelo administrador comunitário, recodificação das fotos, generalização e remoção de coordenadas não compartilhadas, publicação idempotente por ID. Não conceder acesso direto de cliente à criação de comunidades/associações ou à escrita de mídia. Nenhum envio automático antes da revisão de consentimento e teste de duas contas. Configurar regras em projeto dedicado e executar testes de isolamento antes de liberar.
7. Atualizar firebase-config.js com configuração Web e, somente após configuração do provedor, habilitar login. Separar o fluxo de treino local do acesso autenticado. Implementar sincronização, mural compartilhado e desligamento da sessão. Não compartilhar rascunhos de contas diferentes. Até lá o botão Google fica desativado intencionalmente.

Referências oficiais:
- https://firebase.google.com/docs/auth/web/google-signin
- https://firebase.google.com/docs/storage/web/start

O código de integração de login está em firebase-auth.js; backend.js não faz chamadas ao servidor. O schema Supabase anterior não deve ser aplicado.
