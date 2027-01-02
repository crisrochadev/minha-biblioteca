# Minha Biblioteca — orientações para agentes

Micro-SaaS de livros originais, com PWA estático no GitHub Pages e Supabase como fonte de dados. A interface não chama uma IA paga. Os livros são produzidos com a usuária no ChatGPT e publicados no Supabase.

- Antes de continuar uma obra, leia os capítulos relevantes, sinopse e planejamento; nunca substitua texto existente sem autorização.
- O projeto Supabase dedicado é `minha-biblioteca` (ref `izzssxqnqxyhbzjwmxsp`). O catálogo publicado vem de `public.books` e `public.chapters`, não de `catalog.json`, que é somente fallback legado.
- Use IDs de livro estáveis (slug minúsculo) e IDs de capítulo estáveis. Grave capítulos em Markdown UTF-8 em `chapters.body` e mantenha `position` em ordem. Não inclua capítulos que ainda não foram escritos.
- Trabalhe com `published=false` até a aprovação/publicação pedida pela usuária. Para publicar, confirme a intenção, insira/atualize livro e capítulos via Supabase; use transação ao publicar vários capítulos conjuntamente. As revisões usam updated_at gerado pelo banco. O app detecta as alterações automaticamente.
- Para capas, use o bucket público `book-covers`, caminho estável/versionado do livro; não envie imagens ou material ainda confidencial ao bucket público. Atualize `books.cover_path` no banco. 
- Sugestões são **privadas**. Leia apenas a sugestão aprovada pela administradora, quando solicitado. Não coloque textos privados de usuários no GitHub público, em prompts de outros leitores ou em documentos públicos. Associe o livro publicado a `suggestions.assigned_book_id` e só marque a sugestão como published quando a administradora autorizar; os gatilhos notificam o leitor.
- O GitHub é público. Nunca coloque dados pessoais, e-mails de administradores, senhas, chave service_role ou credenciais no repositório. Apenas a chave publishable pode ficar no frontend, e todos os dados privados ficam protegidos por RLS.
- Preserve RLS em todas as tabelas; execute os testes SQL de isolamento com rollback e os testes JS após alterações relevantes. Nunca faça admin por user_metadata. A permissão de admin é definida no schema privado por e-mail confirmado.
- O PWA mantém leitura offline para conteúdo público já aberto, notificações periódicas e central de mensagens. Web Push com o app fechado usa o worker Supabase e fila privada, mediante consentimento no dispositivo. Não exponha chaves privadas nem conteúdo de mensagens de sugestões em alertas externos.
