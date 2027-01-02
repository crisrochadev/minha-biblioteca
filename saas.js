'use strict';
/* Accounts, private shelves, saved reading state and live suggestion notifications. */
(function(root){
  let client=null, session=null, role=false, shelf=new Set(), alerts=[], channel=null, generation=0, initPromise, ready=false, googleEnabled=false;
  let pending=new Map(), saveTimer, flushRunning=false;
  const listeners=new Set();
  const emit=(kind='state')=>{for(const fn of listeners)try{fn(kind);}catch(e){console.error(e);} };
  function unwrap(res){if(res.error)throw res.error;return res.data;}
  function requireClient(){if(!client)throw Error('O serviço de conta não está disponível. Verifique a conexão.');return client;}
  function requireUser(){if(!session?.user)throw Error('Entre na sua conta para continuar.');return session.user.id;}
  const key=id=>'minha-biblioteca:account:'+id+':pending';
  const getPending=id=>{try{return new Map(Object.entries(JSON.parse(localStorage.getItem(key(id))||'{}')))}catch{return new Map();}};
  function savePending(){if(!session)return;try{localStorage.setItem(key(session.user.id),JSON.stringify(Object.fromEntries(pending)));}catch{}}
  async function loadAccount(){
    const id=requireUser(), revision=generation;
    const [admin,items,states,notifications]=await Promise.all([
      client.rpc('is_admin'),client.from('library_items').select('book_id').eq('user_id',id),
      client.from('reading_state').select('book_id,progress,bookmarks,updated_at').eq('user_id',id),
      client.from('account_notifications').select('id,suggestion_id,title,body,created_at,read_at').eq('user_id',id).order('created_at',{ascending:false}).limit(100)
    ]);
    if(revision!==generation)return;
    role=!!unwrap(admin);shelf=new Set(unwrap(items).map(x=>x.book_id));alerts=unwrap(notifications);
    const values=unwrap(states);for(const [bookId,state] of pending) {
      const i=values.findIndex(v=>v.book_id===bookId);
      if(i<0)values.push({book_id:bookId,...state});else values[i]={...values[i],...state};
    }
    root.dispatchEvent(new CustomEvent('library:account-reading',{detail:{userId:id,states:values}}));
    emit('account');flush();
  }
  async function setSession(next){
    if(next?.user?.id===session?.user?.id&&ready){session=next;return;}
    const old=session?.user?.id;generation++;clearTimeout(saveTimer);
    if(old)savePending();
    if(channel&&client){client.removeChannel(channel);channel=null;}
    session=next;role=false;shelf=new Set();alerts=[];pending=next?.user?getPending(next.user.id):new Map();
    ready=true;root.dispatchEvent(new CustomEvent('library:account-reading',{detail:{userId:session?.user?.id||null,states:[]}}));emit('session');
    if(session){
      const rev=generation,id=session.user.id;
      try{await loadAccount();}catch(e){console.warn('Conta: falha ao sincronizar',e.message);}
      if(rev!==generation)return;
      channel=client.channel('account-notifications-'+id).on('postgres_changes',{event:'INSERT',schema:'public',table:'account_notifications',filter:'user_id=eq.'+id},()=>{
        refreshAlerts().catch(()=>{});
        root.dispatchEvent(new CustomEvent('library:suggestion-updated'));
      }).subscribe();
    }
  }
  async function loadSdk(){
    if(root.supabase?.createClient)return;
    await new Promise((resolve,reject)=>{const script=document.createElement('script');script.src='https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.121.0';script.async=true;script.onload=resolve;script.onerror=()=>reject(Error('SDK indisponível'));document.head.append(script);});
  }
  async function init(){
    if(initPromise)return initPromise;
    initPromise=(async()=>{
      try{await loadSdk();}catch{ready=true;initPromise=null;emit('session');return;}
      if(!root.supabase?.createClient){ready=true;initPromise=null;emit('session');return;}
      client=root.supabase.createClient(root.CatalogAPI.projectUrl,root.CatalogAPI.publishableKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,storageKey:'minha-biblioteca-auth-v1'}});
      fetch(root.CatalogAPI.projectUrl+'/auth/v1/settings',{headers:{apikey:root.CatalogAPI.publishableKey},signal:AbortSignal.timeout(10000),cache:'no-store'}).then(r=>r.ok?r.json():null).then(data=>{googleEnabled=!!data?.external?.google;emit('providers');}).catch(()=>{});
      client.auth.onAuthStateChange((event,next)=>{if(event==='PASSWORD_RECOVERY'){root.dispatchEvent(new CustomEvent('library:password-recovery'));}setTimeout(()=>setSession(next),0);});
      try{const value=unwrap(await client.auth.getSession());await setSession(value.session);}catch(e){ready=true;emit('session');console.warn(e.message);}
    })();
    return initPromise;
  }
  async function signup(email,password){
    const data=unwrap(await requireClient().auth.signUp({email,password,options:{emailRedirectTo:new URL('./',location.href).href}}));
    if(data.session)await setSession(data.session);
    return !!data.session;
  }
  async function login(email,password){
    const data=unwrap(await requireClient().auth.signInWithPassword({email,password}));await setSession(data.session);
  }
  async function loginGoogle(){
    if(!googleEnabled)throw Error('O login com Google ainda está em configuração.');
    unwrap(await requireClient().auth.signInWithOAuth({provider:'google',options:{redirectTo:new URL('./',location.href).href}}));
  }
  async function logout(){await flush();await root.LibraryPush?.disable();unwrap(await requireClient().auth.signOut());await setSession(null);}
  async function pushKey(){
    requireUser();return unwrap(await requireClient().from('push_public_key').select('public_key').single()).public_key;
  }
  async function registerPush(sub){
    requireUser();
    const {endpoint,keys}=sub.toJSON();
    if(!endpoint||!keys?.p256dh||!keys?.auth)throw Error('Inscrição de notificações inválida.');
    const existing=unwrap(await client.from('push_subscriptions').select('id').eq('endpoint',endpoint).maybeSingle());
    if(existing)unwrap(await client.from('push_subscriptions').update({p256dh:keys.p256dh,auth_key:keys.auth}).eq('id',existing.id));
    else unwrap(await client.from('push_subscriptions').insert({endpoint,p256dh:keys.p256dh,auth_key:keys.auth}));
  }
  async function unregisterPush(endpoint){
    requireUser();unwrap(await client.from('push_subscriptions').delete().eq('endpoint',endpoint));
  }
  async function resetPassword(email){unwrap(await requireClient().auth.resetPasswordForEmail(email,{redirectTo:new URL('./',location.href).href}));}
  async function changePassword(password){unwrap(await requireClient().auth.updateUser({password}));}
  async function toggleBook(id){
    const userId=requireUser(),rev=generation;
    if(shelf.has(id)){unwrap(await client.from('library_items').delete().eq('book_id',id).eq('user_id',userId));if(rev===generation)shelf.delete(id);}
    else{unwrap(await client.from('library_items').insert({book_id:id,user_id:userId}));if(rev===generation)shelf.add(id);}
    if(rev===generation)emit('shelf');return shelf.has(id);
  }
  function queueReading(bookId,progress,bookmarks){
    if(!session||!bookId)return;
    pending.set(bookId,{progress:progress||{},bookmarks:bookmarks||[]});savePending();
    clearTimeout(saveTimer);saveTimer=setTimeout(flush,1800);
  }
  async function flush(){
    if(!session||!client||!pending.size||flushRunning||!navigator.onLine)return;
    flushRunning=true;const uid=session.user.id,rev=generation;
    try{
      for(const [bookId,state] of [...pending]){
        if(rev!==generation)break;
        const result=await client.from('reading_state').upsert({user_id:uid,book_id:bookId,...state},{onConflict:'user_id,book_id'});
        if(result.error){console.warn('Progresso não sincronizado',result.error.message);break;}
        if(rev===generation&&pending.get(bookId)===state){pending.delete(bookId);savePending();}
      }
    }finally{flushRunning=false;if(rev===generation&&pending.size){clearTimeout(saveTimer);saveTimer=setTimeout(flush,10000);}}
  }
  async function refreshAlerts(){
    if(!session)return [];
    const id=session.user.id,rev=generation;
    const data=unwrap(await client.from('account_notifications').select('id,suggestion_id,title,body,created_at,read_at').eq('user_id',id).order('created_at',{ascending:false}).limit(100));
    if(rev!==generation)return [];
    const old=new Set(alerts.map(a=>a.id));alerts=data;emit('alerts');
    const fresh=data.filter(a=>!a.read_at&&!old.has(a.id));
    if(fresh.length)root.dispatchEvent(new CustomEvent('library:account-alerts',{detail:{alerts:fresh}}));
    return data;
  }
  async function markAlert(id){
    const uid=requireUser(),rev=generation;let q=client.from('account_notifications').update({read_at:new Date().toISOString()}).eq('user_id',uid).is('read_at',null);
    if(id!==undefined)q=q.eq('id',id);unwrap(await q);
    if(rev===generation){alerts=alerts.map(a=>id===undefined||a.id===id?{...a,read_at:a.read_at||new Date().toISOString()}:a);emit('alerts');}
  }
  async function suggestions(){
    requireUser();
    return unwrap(await client.from('suggestions').select('id,user_id,title,idea,status,assigned_book_id,created_at,updated_at').order('updated_at',{ascending:false}).limit(200));
  }
  async function createSuggestion(title,idea){
    requireUser();
    return unwrap(await client.from('suggestions').insert({title:title.trim()||null,idea:idea.trim()}).select('id').single());
  }
  async function suggestion(id){
    requireUser();
    const [s,m]=await Promise.all([client.from('suggestions').select('*').eq('id',id).single(),client.from('suggestion_messages').select('id,sender_id,from_admin,body,created_at').eq('suggestion_id',id).order('created_at',{ascending:true}).limit(500)]);
    return {suggestion:unwrap(s),messages:unwrap(m)};
  }
  async function reply(id,body){
    requireUser();unwrap(await client.from('suggestion_messages').insert({suggestion_id:id,body:body.trim()}));
  }
  async function updateSuggestion(id,status,assignedBookId){
    requireUser();if(!role)throw Error('Acesso restrito.');
    unwrap(await client.from('suggestions').update({status,assigned_book_id:assignedBookId||null}).eq('id',id));
  }
  async function adminBooks(){requireUser();return unwrap(await client.from('books').select('*').order('updated_at',{ascending:false}).limit(200));}
  async function adminChapters(id){requireUser();return unwrap(await client.from('chapters').select('id,title,position,published,updated_at').eq('book_id',id).order('position'));}
  async function adminChapter(book,id){requireUser();return unwrap(await client.from('chapters').select('*').eq('book_id',book).eq('id',id).single());}
  async function saveBook(data,isNew){requireUser();if(!role)throw Error('Acesso restrito.');return unwrap(await (isNew?client.from('books').insert(data):client.from('books').update(data).eq('id',data.id)).select('id').single());}
  async function saveChapter(data,isNew){requireUser();if(!role)throw Error('Acesso restrito.');return unwrap(await (isNew?client.from('chapters').insert(data):client.from('chapters').update(data).eq('book_id',data.book_id).eq('id',data.id)).select('id').single());}
  async function uploadCover(bookId,file){
    requireUser();if(!role)throw Error('Acesso restrito.');
    const ext={'image/png':'png','image/jpeg':'jpg','image/webp':'webp'}[file.type];
    if(!ext||file.size>5242880)throw Error('Use uma imagem PNG, JPG ou WebP de até 5 MB.');
    const path=bookId+'/'+crypto.randomUUID()+'.'+ext;
    unwrap(await client.storage.from('book-covers').upload(path,file,{contentType:file.type,upsert:false}));return path;
  }
  root.SaaS={init,signup,login,loginGoogle,logout,pushKey,registerPush,unregisterPush,resetPassword,changePassword,toggleBook,queueReading,flush,refreshAlerts,markAlert,suggestions,createSuggestion,suggestion,reply,updateSuggestion,adminBooks,adminChapters,adminChapter,saveBook,saveChapter,uploadCover,
    get user(){return session?.user||null;},get isAdmin(){return role;},get ready(){return ready;},get available(){return !!client;},get googleEnabled(){return googleEnabled;},get shelf(){return shelf;},get alerts(){return alerts;},on(fn){listeners.add(fn);return()=>listeners.delete(fn);}};
  root.addEventListener('online',()=>{init().then(()=>{if(session)loadAccount().catch(()=>{});});flush();});
  root.addEventListener('focus',()=>{if(session){const rev=generation;refreshAlerts().catch(()=>{});client.from('library_items').select('book_id').eq('user_id',session.user.id).then(result=>{if(!result.error&&rev===generation){shelf=new Set(result.data.map(x=>x.book_id));emit('shelf-refresh');}}).catch(()=>{});}});
  setInterval(()=>{if(session&&document.visibilityState==='visible')refreshAlerts().catch(()=>{});},60000);
})(globalThis);
