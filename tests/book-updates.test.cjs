'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {reduce,bookURL}=require('../book-updates.js');
const book={id:'livro',title:'Meu Livro',status:'writing',synopsis:'Resumo',revision:'v1',chapters:[{id:'01',title:'Começo',file:'books/livro/01.md'}]};
const init=()=>reduce(null,{books:[book]},100).state;

test('primeira abertura cria referência sem alertas antigos',()=>{
  const r=reduce(null,{books:[book]},100);assert.equal(r.events.length,0);assert.equal(r.state.inbox.length,0);
});
test('novo capítulo avisa exatamente uma vez',()=>{
  const catalog={books:[{...book,chapters:[...book.chapters,{id:'02',title:'Encontro',file:'books/livro/02.md'}]}]};
  const r=reduce(init(),catalog,200);assert.equal(r.events[0].kind,'new-chapter');assert.equal(r.events[0].body,'Encontro');
  assert.equal(reduce(r.state,catalog,300).events.length,0);
});
test('novo livro tem aviso único',()=>{
  const r=reduce(init(),{books:[book,{...book,id:'livro2',title:'Outro'}]},200);
  assert.equal(r.events.length,1);assert.equal(r.events[0].kind,'new-book');
});
test('revisão de conteúdo detecta correções sem novos capítulos',()=>{
  const r=reduce(init(),{books:[{...book,revision:'v2'}]},200);
  assert.equal(r.events[0].kind,'updated');
});
test('publicação do último capítulo e conclusão geram um único aviso',()=>{
  const r=reduce(init(),{books:[{...book,status:'complete',chapters:[...book.chapters,{id:'02',title:'Fim'}]}]},200);
  assert.equal(r.events.length,1);assert.equal(r.events[0].kind,'complete');
});
test('catálogo antigo não reverte a referência nem gera alerta',()=>{
  const initial=reduce(null,{updatedAt:'2027-01-01T01:00:00Z',books:[book]},100).state;
  const r=reduce(initial,{updatedAt:'2026-12-31T01:00:00Z',books:[{...book,title:'antigo'}]},200);
  assert.equal(r.ignored,true);assert.equal(r.events.length,0);
});
test('histórico mantém preferência e eventos não lidos',()=>{
  const existing={...init(),deviceEnabled:true};
  const r=reduce(existing,{books:[{...book,revision:'v2'}]},200);
  assert.equal(r.state.deviceEnabled,true);assert.equal(r.state.inbox[0].read,false);
  const q=reduce(r.state,{books:[{...book,revision:'v3'}]},300);
  assert.equal(q.state.inbox.length,2);
});
test('deep link mantém a subpasta do github pages',()=>{
  assert.equal(bookURL('https://example.org/minha-biblioteca/','livro'),'https://example.org/minha-biblioteca/#/livro/livro');
});
