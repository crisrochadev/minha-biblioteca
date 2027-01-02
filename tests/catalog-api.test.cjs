const test=require('node:test'), assert=require('node:assert/strict');
const api=require('../catalog-api.js');
test('catalog maps ordered chapter metadata without the manuscript',()=>{
 const result=api.mapCatalog([{id:'a',title:'Livro',updated_at:'2027-01-01T00:00:00Z',chapters:[{id:'2',title:'Segundo',position:2,body:'não deve vazar',updated_at:'b'},{id:'1',title:'Primeiro',position:1,updated_at:'a'}]}]);
 assert.equal(result.version,2);assert.deepEqual(result.books[0].chapters.map(c=>c.id),['1','2']);assert.equal(result.books[0].chapters[0].revision,'a');assert.equal(result.books[0].chapters[1].body,undefined);
});
test('cover URLs reject arbitrary sources and traversal',()=>{
 assert.equal(api.cover('https://evil.invalid/img.png'),null);assert.equal(api.cover('book/../secret'),null);
 assert.match(api.cover('book/cover.png'),/\/book-covers\/book\/cover.png$/);
});
