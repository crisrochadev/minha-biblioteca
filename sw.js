importScripts('./catalog-api.js','./book-updates.js');
const CACHE = 'minha-biblioteca-v4-push';
const BASE = ['./', './index.html', './styles.css', './install.js', './app.js', './catalog-api.js', './saas.js', './saas-ui.js', './book-updates.js', './notifications.js', './catalog.json', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png'];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(BASE)));
  self.skipWaiting();
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('minha-biblioteca-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin || !url.href.startsWith(self.registration.scope)) return;
  // Update checks must use the network, never an older offline catalog.
  if (url.pathname.endsWith('/catalog.json') && url.searchParams.get('updates')==='1') {
    event.respondWith(fetch(request,{cache:'no-store'}));
    return;
  }
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const response = await fetch(request);
      if (response.ok) await cache.put(request, response.clone());
      return response;
    } catch (err) {
      return (await cache.match(request)) || (request.mode === 'navigate' ? await cache.match('./index.html') : undefined) || new Response('Conteúdo indisponível offline', {status:503});
    }
  })());
});

self.addEventListener('periodicsync', event=>{
  if(event.tag!=='library-updates')return;
  event.waitUntil((async()=>{
    try{
      const result=await BookUpdates.checkCatalog(self.registration.scope);
      await BookUpdates.badge(result.state);
      await BookUpdates.notify(result.events,result.state,self.registration);
      const clients=await self.clients.matchAll({type:'window',includeUncontrolled:true});
      for(const client of clients)client.postMessage({type:'library-updates'});
    }catch{}
  })());
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const target=event.notification.data?.url;
  if(typeof target!=='string'||!target.startsWith(self.registration.scope))return;
  event.waitUntil((async()=>{
    const clients=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    const client=clients.find(c=>c.url.startsWith(self.registration.scope));
    if(client){await client.navigate(target);return client.focus();}
    return self.clients.openWindow(target);
  })());
});


self.addEventListener('push',event=>{
  event.waitUntil((async()=>{
    let payload={};
    try{payload=event.data?.json()||{};}catch{}
    const route=typeof payload.route==='string'&&/^#\/(livro|sugestao|admin\/sugestao)\/[a-zA-Z0-9_-]{1,80}$/.test(payload.route)?payload.route:'#/';
    const title=typeof payload.title==='string'?payload.title.slice(0,200):'Minha Biblioteca';
    const body=typeof payload.body==='string'?payload.body.slice(0,300):'Há novidades na biblioteca.';
    const tag=typeof payload.tag==='string'?payload.tag.slice(0,180):'library-push';
    await self.registration.showNotification(title,{
      body,tag,icon:new URL('icons/icon-192.png',self.registration.scope).href,
      badge:new URL('icons/icon-192.png',self.registration.scope).href,
      data:{url:new URL('./'+route,self.registration.scope).href}
    });
    for(const client of await self.clients.matchAll({type:'window',includeUncontrolled:true}))client.postMessage({type:'library-updates'});
  })());
});
