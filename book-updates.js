'use strict';
/* Shared catalog diff engine and IndexedDB inbox, used by the page and service worker. */
(function (root) {
  const DB = 'minha-biblioteca-updates-v1';
  const STORE = 'state';
  const KEY = 'main';
  const LIMIT = 150;
  const safeString = v => typeof v === 'string' ? v : '';
  const empty = () => ({ snapshot: null, inbox: [], deviceEnabled: false });
  const cleanId = id => typeof id === 'string' && /^[a-zA-Z0-9_-]+$/.test(id);
  function snapshot(catalog) {
    if (!catalog || !Array.isArray(catalog.books)) throw new Error('Catálogo inválido');
    const books = catalog.books.filter(b => b && cleanId(b.id) && typeof b.title === 'string' && Array.isArray(b.chapters)).map(b => {
      const chapters = b.chapters.filter(c => c && cleanId(c.id)).map(c => ({
        id:c.id, title:safeString(c.title), file:safeString(c.file), revision:safeString(c.revision)
      }));
      return {
        id:b.id,title:b.title,status:safeString(b.status),revision:safeString(b.revision),
        chapters,
        fingerprint:JSON.stringify([b.title,b.author,b.genre,b.status,b.tone,b.cover,b.synopsis,b.revision,chapters])
      };
    });
    return { updatedAt:safeString(catalog.updatedAt), books };
  }
  function reduce(state, catalog, now = Date.now()) {
    const prior = state || empty(), next = snapshot(catalog);
    const previousTime = Date.parse(prior.snapshot?.updatedAt), nextTime = Date.parse(next.updatedAt);
    if (Number.isFinite(previousTime) && Number.isFinite(nextTime) && nextTime < previousTime) {
      return {state:prior,events:[],ignored:true};
    }
    if (!prior.snapshot) return {state:{...prior,snapshot:next},events:[]};
    const map = new Map(prior.snapshot.books.map(b=>[b.id,b]));
    const events = [];
    for (const book of next.books) {
      const before = map.get(book.id);
      if (before?.fingerprint === book.fingerprint) continue;
      let title, body, kind;
      if (!before) {
        kind='new-book'; title='Novo livro: '+book.title;
        body=book.chapters.length ? book.chapters.length+' capítulo(s) disponível(is) para leitura.' : 'O livro chegou à biblioteca.';
      } else {
        const previousIds = new Set(before.chapters.map(c=>c.id));
        const added=book.chapters.filter(c=>!previousIds.has(c.id));
        const completed=before.status!=='complete' && book.status==='complete';
        if (completed) {
          kind='complete';title=book.title+' foi concluído!';body=added.length?added.length+' novo(s) capítulo(s). A história está completa.':'A história completa já está disponível.';
        } else if (added.length) {
          kind='new-chapter';title=added.length===1?'Novo capítulo de '+book.title:added.length+' novos capítulos de '+book.title;
          body=added.length===1?added[0].title:'Abra o livro para continuar a leitura.';
        } else {
          kind='updated';title=book.title+' foi atualizado';body='Confira as novidades e correções do livro.';
        }
      }
      events.push({id:book.id+'-'+now+'-'+events.length,bookId:book.id,title,body,kind,createdAt:now,read:false});
    }
    return {state:{...prior,snapshot:next,inbox:[...events,...prior.inbox].slice(0,LIMIT)},events};
  }
  let dbPromise;
  function open() {
    if (!dbPromise) dbPromise = new Promise((resolve,reject) => {
      const req=indexedDB.open(DB,1);
      req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains(STORE))req.result.createObjectStore(STORE);};
      req.onsuccess=()=>resolve(req.result);
      req.onerror=()=>{dbPromise=null;reject(req.error);};
    });
    return dbPromise;
  }
  // Atomic read-modify-write means simultaneous tabs/worker checks cannot duplicate alerts.
  async function transaction(change) {
    const db=await open();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction(STORE,'readwrite'), store=tx.objectStore(STORE), request=store.get(KEY);
      let result;
      request.onsuccess=()=>{
        try {
          const state=request.result||empty();
          result=change(state);
          store.put(result.state,KEY);
        } catch(error) { tx.abort();reject(error); }
      };
      tx.oncomplete=()=>resolve(result);
      tx.onerror=()=>reject(tx.error);
      tx.onabort=()=>reject(tx.error||new Error('Transação cancelada'));
    });
  }
  async function getState() {
    const db=await open(),tx=db.transaction(STORE,'readonly');
    return new Promise((resolve,reject)=>{
      const req=tx.objectStore(STORE).get(KEY);
      req.onsuccess=()=>resolve(req.result||empty());req.onerror=()=>reject(req.error);
    });
  }
  async function setEnabled(value) {
    return (await transaction(state=>({state:{...state,deviceEnabled:!!value}}))).state;
  }
  async function markRead(id) {
    return (await transaction(state=>({state:{...state,inbox:state.inbox.map(n=>!id||n.id===id?{...n,read:true}:n)}}))).state;
  }
  async function checkCatalog(base) {
    const url=new URL('catalog.json',base);
    url.searchParams.set('updates','1');
    const response=await fetch(url.href,{cache:'no-store'});
    if(!response.ok)throw new Error('Catálogo indisponível');
    const catalog=await response.json();
    const result=await transaction(state=>reduce(state,catalog));
    return {...result,catalog};
  }
  async function badge(state) {
    try {
      const count=state.inbox.filter(n=>!n.read).length;
      if(count && navigator.setAppBadge) await navigator.setAppBadge(count);
      else if(!count && navigator.clearAppBadge) await navigator.clearAppBadge();
    } catch {}
  }
  function bookURL(base, bookId) {
    return new URL('./#/livro/'+encodeURIComponent(bookId),base).href;
  }
  async function notify(events,state,registration) {
    if(!state.deviceEnabled || typeof Notification==='undefined' || Notification.permission!=='granted' || !registration?.showNotification) return;
    for(const item of events) {
      try {
        await registration.showNotification(item.title,{
          body:item.body,icon:new URL('icons/icon-192.png',registration.scope).href,
          badge:new URL('icons/icon-192.png',registration.scope).href,
          tag:'book-update-'+item.bookId,renotify:true,
          data:{url:bookURL(registration.scope,item.bookId)}
        });
      } catch {}
    }
  }
  const api={snapshot,reduce,getState,setEnabled,markRead,checkCatalog,badge,notify,bookURL};
  root.BookUpdates=api;
  if(typeof module!=='undefined' && module.exports) module.exports=api;
})(globalThis);
