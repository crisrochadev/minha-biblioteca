# Minha Biblioteca

Biblioteca pessoal de livros e leitor digital desenvolvido para ler histórias escritas em colaboração com o ChatGPT. Funciona no computador e no celular, sem API de IA, banco de dados ou instalação de dependências.

## Abrir

Para executar localmente, na pasta do projeto:

```sh
python3 -m http.server 8000
```

Abra http://localhost:8000. Não abra o HTML diretamente por file://, pois os livros são carregados via HTTP.

## Publicar

No GitHub, abra Settings > Pages, escolha Deploy from a branch, branch main e pasta / (root), e salve. O endereço esperado é https://crisrochadev.github.io/minha-biblioteca/. Depois de publicado, novas alterações no main são distribuídas pelo GitHub Pages. A aplicação pode ser instalada como PWA em navegadores compatíveis; os capítulos já abertos podem ser lidos offline.

## Incluir ou continuar livros

Crie `books/<id-do-livro>/<numero>.md` e atualize `catalog.json`. Exemplo:

```json
{
  "id": "meu-livro",
  "title": "Meu livro",
  "author": "Cristiane",
  "genre": "Romance",
  "status": "writing",
  "tone": "rose",
  "synopsis": "Sinopse do livro.",
  "chapters": [
    {"id": "01", "title": "O começo", "file": "books/meu-livro/01.md"}
  ]
}
```

O status pode ser `writing` ou `complete`. Os tons das capas disponíveis são green, rose, blue e gold; opcionalmente informe `cover` com um caminho relativo a uma imagem. A obra demonstrativa é original e pode ser removida quando os livros reais forem adicionados. As configurações, o progresso e os marcadores são guardados localmente no navegador: não são sincronizados entre dispositivos.

## Privacidade

O repositório é público. Todo conteúdo enviado para ele (inclusive planejamento) pode ser lido por terceiros. Não publique manuscritos confidenciais sem modificar a estratégia de hospedagem.
