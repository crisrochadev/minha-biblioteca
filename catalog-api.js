'use strict';
// Shared public catalog API. The key is intentionally publishable, never a service-role key.
(function(root){
  const projectUrl='https://izzssxqnqxyhbzjwmxsp.supabase.co';
  const publishableKey='sb_publishable_8cj6Wka_NG7UpsvOmGFpTA_7bgcC6R3';
  const cacheName='library-public-data-v1';
  const headers={apikey:publishableKey,Accept:'application/json'};
  async function query(table,params,offline=false){
    const url=new URL(projectUrl+'/rest/v1/'+table);
    Object.entries(params).forEach(([k,v])=>url.searchParams.set(k,v));
    const request=new Request(url,{headers,credentials:'omit',cache:'no-store'});
    try{
      const res=await fetch(request,{signal:AbortSignal.timeout(12000)});if(!res.ok)throw Error('Conteúdo indisponível');
      if(typeof caches!=='undefined')try{await (await caches.open(cacheName)).put(request,res.clone());}catch{}
      return await res.json();
    }catch(err){
      if(offline&&typeof caches!=='undefined')try{const cached=await (await caches.open(cacheName)).match(request);if(cached)return await cached.json();}catch{}
      throw err;
    }
  }
  function mapCatalog(rows){
    return {version:2,updatedAt:new Date().toISOString(),books:rows.map(b=>({
      id:b.id,title:b.title,author:b.author,genre:b.genre,synopsis:b.synopsis,status:b.status,tone:b.tone,sample:b.sample,
      coverPath:b.cover_path,revision:b.updated_at,
      chapters:(b.chapters||[]).sort((a,b)=>a.position-b.position).map(c=>({id:c.id,title:c.title,revision:c.updated_at,file:'books/'+b.id+'/'+c.id+'.md'}))
    }))};
  }
  async function catalog({offline=false}={}){
    const rows=await query('books',{select:'id,title,author,genre,synopsis,status,tone,sample,cover_path,updated_at,chapters(id,title,position,updated_at)',published:'eq.true','chapters.published':'eq.true',order:'created_at.desc','chapters.order':'position.asc'},offline);
    return mapCatalog(rows);
  }
  async function chapter(bookId,id){
    const rows=await query('chapters',{select:'body',book_id:'eq.'+bookId,id:'eq.'+id,published:'eq.true'},true);
    if(!rows.length)throw Error('Capítulo indisponível');return rows[0].body;
  }
  function cover(path){
    if(!/^[a-zA-Z0-9_-]+\/[a-zA-Z0-9_.-]+$/.test(path||'')||path.includes('..'))return null;
    return projectUrl+'/storage/v1/object/public/book-covers/'+path.split('/').map(encodeURIComponent).join('/');
  }
  root.CatalogAPI={projectUrl,publishableKey,catalog,chapter,cover,mapCatalog};
  if(typeof module!=='undefined')module.exports=root.CatalogAPI;
})(globalThis);
