'use strict';
(() => {
  const api=globalThis.BookUpdates;
  const bell=document.getElementById('notifications-button'), dialog=document.getElementById('notifications-dialog');
  const count=document.getElementById('notification-count'), list=document.getElementById('notification-list');
  const toggle=document.getElementById('notifications-toggle'), status=document.getElementById('notifications-status'), allRead=document.getElementById('notifications-read');
  if(!api || !bell || !dialog) return;
  const base=new URL('./',location.href).href;
  let state=null, running=false,pushBusy=false;
  const pushToggle=document.getElementById('push-toggle'),pushStatus=document.getElementById('push-status');
  const pushOwnerKey='minha-biblioteca:push-owner';
  const pushSupported=()=>canNotify()&&'PushManager' in window;
  function owner(){try{return localStorage.getItem(pushOwnerKey);}catch{return null;}}
  function rememberOwner(uid){try{if(uid)localStorage.setItem(pushOwnerKey,uid);else localStorage.removeItem(pushOwnerKey);}catch{}}
  async function subscription(){const reg=await registration();return reg?.pushManager?reg.pushManager.getSubscription():null;}
  function keyBytes(key){
    const raw=atob(key.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-key.length%4)%4));
    return Uint8Array.from(raw,c=>c.charCodeAt(0));
  }
  async function disablePush(){
    const sub=await subscription();
    if(!sub){rememberOwner(null);return;}
    let removed=false,unsubscribed=false;
    if(globalThis.SaaS?.user){try{await SaaS.unregisterPush(sub.endpoint);removed=true;}catch{}}
    try{unsubscribed=await sub.unsubscribe();}catch{}
    if(!removed&&!unsubscribed)throw Error('Não foi possível desativar os avisos. Verifique a conexão.');
    rememberOwner(null);
  }
  async function enablePush(){
    const uid=globalThis.SaaS?.user?.id;
    if(!uid)throw Error('Entre na sua conta para ativar os avisos.');
    const permission=Notification.permission==='granted'?'granted':await Notification.requestPermission();
    if(permission!=='granted')throw Error('Permita notificações nas configurações do navegador.');
    const reg=await registration();
    if(!reg?.active||!reg.pushManager)throw Error('Aguarde a instalação do aplicativo e tente novamente.');
    let sub=await reg.pushManager.getSubscription();
    if(sub&&owner()!==uid){await disablePush();sub=null;}
    if(!sub){
      const key=await SaaS.pushKey();
      sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:keyBytes(key)});
    }
    try{
      if(SaaS.user?.id!==uid)throw Error('Sua sessão mudou.');
      await SaaS.registerPush(sub);rememberOwner(uid);
    }catch(error){await sub.unsubscribe().catch(()=>{});rememberOwner(null);throw error;}
    state=await api.setEnabled(true);await configureBackground(false);
  }
  async function renderPush(){
    if(!pushToggle||!pushStatus||pushBusy)return;
    const uid=globalThis.SaaS?.user?.id;
    pushToggle.hidden=!pushSupported()||!uid||Notification.permission==='denied';
    pushStatus.hidden=pushToggle.hidden;
    if(pushToggle.hidden)return;
    try{
      const sub=await subscription();
      if(globalThis.SaaS?.user?.id!==uid||pushBusy)return;
      const enabled=!!sub&&owner()===uid;
      pushToggle.textContent=enabled?'Desativar avisos com o app fechado':'Ativar avisos com o app fechado';
      pushStatus.textContent=enabled?'Avisos por push ativados neste dispositivo.':'Receba novidades de livros e mensagens mesmo quando o aplicativo estiver fechado.';
    }catch{pushStatus.textContent='Não foi possível consultar os avisos por push.';}
  }
  globalThis.LibraryPush={disable:disablePush};
  pushToggle?.addEventListener('click',async()=>{
    if(pushBusy)return;
    pushBusy=true;pushToggle.disabled=true;
    try{
      if(await subscription()&&owner()===globalThis.SaaS?.user?.id){
        await disablePush();await configureBackground(!!state?.deviceEnabled);
      }else await enablePush();
      pushBusy=false;render();
    }catch(error){pushStatus.textContent=error?.message||'Não foi possível configurar o push.';}
    finally{pushBusy=false;pushToggle.disabled=false;}
  });
  const canNotify=()=>typeof Notification!=='undefined' && 'serviceWorker' in navigator;
  const registration=async()=>{try{return await navigator.serviceWorker.getRegistration();}catch{return null;}};
  function el(tag,cls,text) {
    const node=document.createElement(tag);if(cls)node.className=cls;if(text!==undefined)node.textContent=text;return node;
  }
  function render() {
    renderPush();
    if(!state)return;
    const account=globalThis.SaaS?.alerts||[];
    const unread=state.inbox.filter(n=>!n.read).length+account.filter(n=>!n.read_at).length;
    count.hidden=!unread;count.textContent=unread>99?'99+':String(unread);
    bell.setAttribute('aria-label',unread?'Notificações, '+unread+' não lida(s)':'Notificações');
    allRead.hidden=!unread;list.replaceChildren();
    if(!state.inbox.length&&!account.length)list.append(el('p','empty','Nenhuma atualização por enquanto.'));
    for(const item of account){
      const row=el('a','notification-item'+(!item.read_at?' unread':''));
      row.href='#/'+(SaaS.isAdmin?'admin/sugestao/':'sugestao/')+encodeURIComponent(item.suggestion_id);
      row.addEventListener('click',async e=>{e.preventDefault();try{await SaaS.markAlert(item.id);}catch{}if(dialog.open)dialog.close();location.hash=row.hash;});
      const date=el('time','',new Date(item.created_at).toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'}));
      row.append(el('strong','',item.title),el('p','',item.body),date);list.append(row);
    }
    for(const item of state.inbox){
      const row=el('a','notification-item'+(!item.read?' unread':''));
      row.href='#/livro/'+encodeURIComponent(item.bookId);
      row.addEventListener('click',async event=>{
        // Keep navigation working even if IndexedDB becomes unavailable.
        event.preventDefault();try{state=await api.markRead(item.id);render();}catch{}
        if(dialog.open)dialog.close();location.hash=row.hash;
      });
      const date=el('time','',new Date(item.createdAt).toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'}));
      date.dateTime=new Date(item.createdAt).toISOString();
      row.append(el('strong','',item.title),el('p','',item.body),date);list.append(row);
    }
    api.badge({...state,inbox:[...state.inbox,...account.map(n=>({read:!!n.read_at}))]});
    if(!canNotify()){
      toggle.hidden=true;status.textContent='Os avisos ficam disponíveis nesta central. Seu navegador não oferece alertas de dispositivo.';return;
    }
    if(Notification.permission==='denied'){
      toggle.hidden=true;status.textContent='Os avisos do dispositivo estão bloqueados. Você pode permiti-los nas configurações do navegador.';return;
    }
    toggle.hidden=false;
    toggle.textContent=state.deviceEnabled&&Notification.permission==='granted'?'Desativar avisos no dispositivo':'Ativar avisos no dispositivo';
    status.textContent=state.deviceEnabled&&Notification.permission==='granted'
      ? 'Você receberá alertas ao detectar novidades. As verificações em segundo plano dependem do navegador.'
      : 'Ative para receber avisos do dispositivo quando chegarem novidades. A central funciona sem permissões.';
  }
  async function configureBackground(enabled) {
    const reg=await registration();
    try{
      if(!reg?.periodicSync)return;
      if(enabled&&!(await subscription()))await reg.periodicSync.register('library-updates',{minInterval:60*60*1000});
      else await reg.periodicSync.unregister('library-updates');
    }catch{}
  }
  async function check() {
    if(running)return;running=true;
    try{
      const result=await api.checkCatalog(base);
      state=result.state;render();
      if(!result.ignored)window.dispatchEvent(new CustomEvent('library:catalog-updated',{detail:{catalog:result.catalog}}));
      if(result.events.length){
        if(typeof window.toast==='function')window.toast(result.events.length===1?result.events[0].title:result.events.length+' novidades na biblioteca');
        await api.notify(result.events,state,await registration());
      }
    }catch{try{state=await api.getState();render();}catch{}}
    finally{running=false;}
  }
  bell.addEventListener('click',async()=>{
    try{state=await api.getState();render();}catch{list.replaceChildren(el('p','empty','Não foi possível abrir as notificações.'));}
    if(!dialog.open)dialog.showModal();
    check();
    if(globalThis.SaaS?.user)SaaS.refreshAlerts().catch(()=>{});
  });
  allRead.addEventListener('click',async()=>{try{state=await api.markRead();if(globalThis.SaaS?.user)await SaaS.markAlert();render();}catch{}});
  toggle.addEventListener('click',async()=>{
    if(!canNotify())return;
    toggle.disabled=true;
    try {
      if(state?.deviceEnabled && Notification.permission==='granted'){
        await disablePush();state=await api.setEnabled(false);await configureBackground(false);
      }else{
        const permission=Notification.permission==='granted'?'granted':await Notification.requestPermission();
        state=await api.setEnabled(permission==='granted');
        await configureBackground(permission==='granted');
      }
      render();
    }catch{status.textContent='Não foi possível configurar os avisos. Tente novamente.';}
    finally{toggle.disabled=false;}
  });
  if('serviceWorker' in navigator){
    navigator.serviceWorker.addEventListener('message',event=>{if(event.data?.type==='library-updates'){check();globalThis.SaaS?.refreshAlerts().catch(()=>{});}});
    navigator.serviceWorker.ready.then(()=>api.getState()).then(s=>{if(s.deviceEnabled && canNotify() && Notification.permission==='granted')configureBackground(true);}).catch(()=>{});
  }
  globalThis.SaaS?.on(kind=>{
    if(kind==='session'&&owner()&&owner()!==globalThis.SaaS?.user?.id)disablePush().catch(()=>{});
    render();
  });
  window.addEventListener('library:account-alerts',async e=>{
    if(!state?.deviceEnabled||!canNotify()||Notification.permission!=='granted')return;
    const reg=await registration();if(!reg||await subscription())return;
    for(const item of e.detail.alerts||[]){try{await reg.showNotification(item.title,{body:item.body,tag:'account-alert-'+item.id,icon:new URL('icons/icon-192.png',reg.scope).href,data:{url:new URL('./#/'+(SaaS.isAdmin?'admin/sugestao/':'sugestao/')+encodeURIComponent(item.suggestion_id),reg.scope).href}});}catch{}}
  });
  window.addEventListener('online',check);
  window.addEventListener('focus',check);
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')check();});
  setInterval(()=>{if(document.visibilityState==='visible')check();},60*1000);
  // Show saved history immediately, then check the server without blocking the reader.
  api.getState().then(s=>{state=s;render();}).catch(()=>{});
  check();
})();

