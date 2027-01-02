# Minha Biblioteca — orientações para agentes
Este repositório é a fonte dos livros escritos com o ChatGPT e do leitor web. A interface não precisa de API de IA.
- Antes de continuar um livro, leia a sinopse, todos os capítulos relevantes e seus arquivos de planejamento, quando existentes.
- O usuário decide o enredo, gênero e as alterações importantes. Não substitua capítulos existentes sem solicitação.
- Cada livro deve ter um ID estável em minúsculas e uma pasta em `books/<id>/`.
- Capítulos são Markdown UTF-8, um arquivo por capítulo, numerados com IDs estáveis (01, 02 etc.). O primeiro heading deve ser o título do capítulo.
- Mantenha `catalog.json` atualizado com título, autor, gênero, sinopse, status (writing ou complete), tom da capa e lista dos capítulos disponíveis na ordem de leitura. Não liste capítulos ainda não escritos.
- O leitor não depende de nomes de capítulos específicos: não altere IDs nem caminhos existentes, pois são usados para marcar o progresso.
- Planejamento, personagens e cronologia podem ficar separados em `books/<id>/planning/`. Não liste esses arquivos como capítulos.
- Este repositório é PÚBLICO: confirme a intenção de publicação antes de enviar manuscritos inéditos confidenciais. Não envie chaves, senhas nem dados pessoais.
- Mantenha a biblioteca estática, responsiva, sem dependência de serviços externos. Não adicione credenciais ou tokens ao código cliente.
- Verifique a integridade de catalog.json, caminhos dos capítulos e a leitura antes de confirmar a publicação.

- Sempre que publicar ou editar um livro, execute `node scripts/update-catalog-revisions.mjs` antes do commit. O script calcula uma revisão a partir dos metadados, conteúdo dos capítulos e capa, e atualiza `catalog.json`. Isso é necessário para avisos de correções de texto (a lista de capítulos novos é detectada mesmo sem a revisão). Não altere manualmente hashes de revisão.
