# Minha Biblioteca

Micro-SaaS gratuito para publicação e leitura de histórias originais. PWA responsivo hospedado no GitHub Pages, com Supabase Auth, PostgreSQL, Storage e Realtime.

## Acessar
https://crisrochadev.github.io/minha-biblioteca/

Localmente: `python3 -m http.server 8000`, depois http://localhost:8000. Para autenticação, configure também URLs locais autorizadas no Supabase; a publicação usa o GitHub Pages.

## Funcionalidades
- Catálogo público de livros e capítulos publicados.
- Cadastro/entrada por e-mail e senha, estante pessoal, progresso e marcadores sincronizados.
- Sugestões privadas com título opcional, texto longo, status e conversa entre leitor e administração.
- Painel de administração para livros, capas, capítulos, rascunhos, publicação e pedidos.
- Notificações da conta persistidas no banco (Realtime enquanto conectado + verificação periódica); avisos de livros novos/atualizados pelo catálogo. Alertas no dispositivo dependem de permissão. Leitores autenticados podem ativar Web Push para receber avisos com o app fechado; o serviço do Supabase processa a fila periodicamente. As mensagens privadas têm conteúdo genérico no alerta, sem revelar a sugestão.
- Leitura offline de capítulos públicos previamente acessados. Conteúdo privado não é armazenado no cache público do service worker.

## Supabase
Projeto `minha-biblioteca`: https://supabase.com/dashboard/project/izzssxqnqxyhbzjwmxsp
As migrações estão em `supabase/migrations`. Configure Authentication > URL Configuration:
- Site URL: https://crisrochadev.github.io/minha-biblioteca/
- Redirect URL: https://crisrochadev.github.io/minha-biblioteca/

Mantenha confirmação de e-mail ativada. Para cadastro público por e-mail, configure um SMTP autorizado; o serviço padrão do Supabase limita destinatários aos membros da organização. O botão Google detecta automaticamente quando o provedor é configurado. Habilite Google em Authentication > Providers com o Client ID e Client Secret do Google Cloud. Cadastre a URL de callback fornecida pelo painel no cliente OAuth. O app usa exclusivamente a chave publishable. Não desative a verificação de e-mail para contornar o problema de entrega: a conta administrativa depende de identidade confirmada.

A administração é concedida no banco via `private.admin_emails` apenas para e-mails confirmados; o e-mail real não é versionado. Somente a chave publishable fica no frontend. Nunca use service_role no navegador.

## Web Push
O worker `supabase/functions/push-worker/index.ts` é acionado a cada minuto pelo pg_cron, apenas quando há avisos pendentes. O token e as chaves privadas são gerados e mantidos no banco; a chave pública fica em uma tabela somente de leitura. O usuário precisa ativar avisos no dispositivo e permitir notificações no navegador. No iOS, em navegadores compatíveis, instale o PWA na tela inicial antes de ativar. Entrega depende da conexão e do sistema operacional. Execute `tests/push-smoke.sql` para testar permissões e fila sem enviar avisos reais.

## Publicação de livros
O catálogo canônico agora vem de `public.books` e `public.chapters`. O arquivo `catalog.json` e o livro demonstrativo do GitHub são fallback legado; não adicione novos livros apenas ao JSON.
A administradora pode criar o livro, enviar capa, editar capítulos e alternar rascunho/publicação no painel. Para produção pelo ChatGPT, use o conector Supabase para gravar conteúdo em Markdown nos capítulos e atualizar metadados. Leia AGENTS.md. Revise o conteúdo antes de publicar. O banco atualiza os timestamps para detecção de alterações.

## Validação
`node --test tests/*.test.cjs` e `node --check` dos scripts.
Execute `tests/rls-smoke.sql` pelo conector SQL em um projeto de teste ou no banco com os dados de demonstração já instalados. O script usa fixtures temporárias e rollback, verificando isolamento entre usuários, acesso de administrador confirmado, rascunhos e notificações.
