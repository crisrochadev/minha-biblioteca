import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve, dirname, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const path=resolve(root,'catalog.json');
const catalog=JSON.parse(await readFile(path,'utf8'));
const isInside=p=>{const r=relative(root,p);return !!r&&!r.startsWith('..')&&!isAbsolute(r);};
let changed=false;
for(const book of catalog.books){
  const hash=createHash('sha256');
  const {revision,updatedAt,...metadata}=book;
  // Stable fields from the catalog, with chapter text and any local cover.
  hash.update(JSON.stringify(metadata));
  for(const file of [...book.chapters.map(ch=>ch.file),...(book.cover?[book.cover]:[])]){
    const p=resolve(root,file);
    if(!isInside(p))throw new Error('Caminho inválido: '+file);
    hash.update('\0'+file+'\0');hash.update(await readFile(p));
  }
  const next=hash.digest('hex');
  if(revision!==next){
    book.revision=next;book.updatedAt=new Date().toISOString();changed=true;
  }
}
if(changed){
  catalog.updatedAt=new Date().toISOString();
  await writeFile(path,JSON.stringify(catalog,null,2)+'\n','utf8');
  console.log('Revisões dos livros atualizadas.');
}else console.log('Nenhuma revisão alterada.');
