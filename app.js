'use strict';
const $ = (s, root = document) => root.querySelector(s);
const app = $('#app'), root = document.documentElement;
const STORE = 'minha-biblioteca:v1:';
const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(STORE + key)) ?? fallback; } catch { return fallback; } };
const write = (key, value) => { try { localStorage.setItem(STORE + key, JSON.stringify(value)); } catch {} };
const settings = Object.assign({theme:'light', size:20, font:'serif', line:'1.8'}, read('settings', {}));
let accountId = null, histories = read('progress', {}), marks = read('bookmarks', {});
const scopedKey=key=>accountId?'account:'+accountId+':'+key:key;
function saveReading(bookId){write(scopedKey('progress'),histories);write(scopedKey('bookmarks'),marks);if(accountId&&SaaS.user?.id===accountId)SaaS.queueReading(bookId,histories[bookId]||{},marks[bookId]||[]);}
let books = [], filter = 'all', search = '', current = null, routeToken = 0, saveTimer, toastTimer;
const safe = x => typeof x === 'string' ? x : '';
function el(tag, cls, value) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (value !== undefined) node.textContent = value;
  return node;
}
function add(parent, ...children) { parent.append(...children); return parent; }
function button(text, cls, click, label) {
  const node = el('button', cls, text); node.type = 'button'; node.addEventListener('click', click);
  if (label) node.setAttribute('aria-label', label); return node;
}
function link(text, cls, href) { const node = el('a', cls, text); node.href = href; return node; }
function toast(text) {
  clearTimeout(toastTimer); const node = $('#toast'); node.textContent = text; node.classList.add('show');
  toastTimer = setTimeout(() => node.classList.remove('show'), 2200);
}
function applySettings() {
  if (!['light','sepia','dark'].includes(settings.theme)) settings.theme = 'light';
  settings.size = Math.max(15, Math.min(34, Number(settings.size) || 20));
  root.dataset.theme = settings.theme;
  root.style.setProperty('--reader-size', settings.size + 'px');
  root.style.setProperty('--reader-font', settings.font === 'sans' ? 'system-ui,-apple-system,sans-serif' : "Georgia,'Times New Roman',serif");
  root.style.setProperty('--reader-line', ['1.5','1.8','2.1'].includes(String(settings.line)) ? settings.line : '1.8');
  $('#theme-button').textContent = settings.theme === 'dark' ? '☀' : '☾';
  $('#font-size').value = settings.size + ' px';
  $('#font-family').value = settings.font; $('#line-height').value = settings.line;
  document.querySelectorAll('[data-theme]').forEach(n => { if (n.tagName === 'BUTTON') n.setAttribute('aria-pressed', String(n.dataset.theme === settings.theme)); });
  write('settings', settings);
}
function updateSettings(next) {
  const y = current ? fraction() : 0; Object.assign(settings, next); applySettings();
  if (current) requestAnimationFrame(() => { window.scrollTo(0, y * maxScroll()); syncProgress(); });
}
$('#theme-button').addEventListener('click', () => $('#settings-dialog').showModal());
$('#theme-options').addEventListener('click', e => { const b = e.target.closest('button[data-theme]'); if(b) updateSettings({theme:b.dataset.theme}); });
$('#font-smaller').addEventListener('click', () => updateSettings({size:settings.size-1}));
$('#font-larger').addEventListener('click', () => updateSettings({size:settings.size+1}));
$('#font-family').addEventListener('change', e => updateSettings({font:e.target.value}));
$('#line-height').addEventListener('change', e => updateSettings({line:e.target.value}));
applySettings();
const bookHash = b => '#/livro/' + encodeURIComponent(b.id);
const readHash = (b,c,position) => '#/ler/' + encodeURIComponent(b.id) + '/' + encodeURIComponent(c.id) + (position !== undefined ? '?p=' + Math.max(0,Math.min(1,position)).toFixed(5) : '');
function bookProgress(b) {
  const h = histories[b.id]; if (!h || !b.chapters.length) return 0;
  const done = b.chapters.filter(c => h.completed?.includes(c.id)).length;
  const partial = b.chapters.find(c => c.id === h.chapter && !h.completed?.includes(c.id)) ? Math.min(1,Math.max(0,Number(h.position)||0)) : 0;
  return Math.min(100,Math.round((done + partial) / b.chapters.length * 100));
}
function cover(b) {
  const n = el('div','cover'); n.dataset.tone = ['green','rose','blue','gold'].includes(b.tone) ? b.tone : 'green';
  add(n, el('span','cover-ornament','❦'), el('span','cover-title',b.title), el('span','cover-author',b.author || ''));
  const cloudCover=globalThis.CatalogAPI?.cover(b.coverPath);
  if (cloudCover) {const img=el('img');img.src=cloudCover;img.alt='';img.loading='lazy';img.addEventListener('error',()=>img.remove());n.append(img);}
  else if (b.cover && /^(?:books|covers)\/[a-zA-Z0-9._/-]+$/.test(b.cover) && !b.cover.split('/').includes('..')) {
    const img=el('img'); img.src='./'+b.cover; img.alt=''; img.loading='lazy'; img.addEventListener('error',()=>img.remove()); n.append(img);
  }
  return n;
}
function progressBar(p) {
  const track = el('div','progress-track'), fill=el('div','progress-fill'); fill.style.width = p+'%';
  track.setAttribute('role','progressbar'); track.setAttribute('aria-valuenow',String(p)); track.setAttribute('aria-label','Progresso de leitura'); track.append(fill); return track;
}
function resumeChapter(b) { return b.chapters.find(c=>c.id===histories[b.id]?.chapter) || b.chapters[0]; }
function renderLibrary(mode='catalog') {
  const isShelf=mode==='shelf';
  if(isShelf&&!SaaS.user){SaaSUI.locked('Minha biblioteca');return;}
  const collection=isShelf?books.filter(b=>SaaS.shelf.has(b.id)):books;
  const w=el('div','wrapper'), hero=el('section','hero'), intro=el('div');
  add(intro,el('div','eyebrow',isShelf?'Sua estante pessoal':'Histórias para descobrir'),el('h1',null,isShelf?'Minha biblioteca':'Um mundo de histórias.'),el('p',null,isShelf?'Seus livros escolhidos, disponíveis quando quiser.':'Explore o catálogo, escolha suas histórias favoritas e acompanhe novos capítulos.'));
  const count=el('div','library-stats'); add(count,el('strong',null,String(collection.length)),el('span',null,collection.length===1?'livro disponível':'livros disponíveis'));add(hero,intro,count);w.append(hero);
  const latest=collection.filter(b=>histories[b.id] && bookProgress(b)<100 && resumeChapter(b)).sort((a,b)=>(histories[b.id].updated||0)-(histories[a.id].updated||0))[0];
  if(latest){
    const section=el('section','continue'), info=el('div','continue-info'), chapter=resumeChapter(latest);
    add(info,el('div','eyebrow','Continue lendo'),el('h3',null,latest.title),el('p',null,chapter.title),progressBar(bookProgress(latest)),el('p',null,bookProgress(latest)+'% lido'));
    add(section,cover(latest),info,link('Continuar →','primary',readHash(latest,chapter)));w.append(section);
  }
  const heading=el('div','library-heading'), query=el('input','search');
  query.type='search';query.placeholder='Buscar livros…';query.setAttribute('aria-label','Buscar livros');query.value=search;
  add(heading,el('h2',null,isShelf?'Meus livros':'Catálogo de livros'),query);w.append(heading);
  const chips=el('div','chips'), grid=el('div','books');
  const options=[['all','Todos'],['reading','Lendo'],['unread','Não lidos'],['finished','Lidos'],['writing','Em escrita']];
  function showBooks(){
    const term=search.trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
    const normalize=t=>safe(t).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
    const visible=collection.filter(b=>{
      const p=bookProgress(b), started=!!histories[b.id];
      return normalize([b.title,b.author,b.genre].join(' ')).includes(term) && (filter==='all'||filter==='reading'&&started&&p<100||filter==='unread'&&!started||filter==='finished'&&p===100||filter==='writing'&&b.status==='writing');
    });
    grid.replaceChildren();
    if(!visible.length){grid.append(el('p','empty',collection.length?'Nenhum livro neste filtro.':isShelf?'Sua estante está vazia. Explore o catálogo e adicione um livro.':'Os livros publicados aparecerão aqui.'));return;}
    for(const b of visible){
      const card=link('','book-card',bookHash(b));
      add(card,cover(b),el('h3',null,b.title),el('p',null,b.genre || b.author || 'Livro'));
      const p=bookProgress(b);
      card.append(el('span','status',b.sample?'Livro demonstrativo':b.status==='writing'?'Em escrita':'Concluído'));
      if(histories[b.id]){card.append(progressBar(p),el('p',null,p+'% lido'));}
      grid.append(card);
    }
  }
  for(const [value,text] of options){const c=button(text,'chip'+(filter===value?' active':''),()=>{filter=value;for(const n of chips.children){n.classList.toggle('active',n.dataset.filter===value);n.setAttribute('aria-pressed',String(n.dataset.filter===value));}showBooks();});c.dataset.filter=value;c.setAttribute('aria-pressed',String(filter===value));chips.append(c);}
  query.addEventListener('input',()=>{search=query.value;showBooks();});
  add(w,chips,grid);if(isShelf&&!collection.length)w.append(link('Explorar catálogo','primary','#/'));app.replaceChildren(w);showBooks();
}
function renderDetail(b){
  const w=el('div','wrapper'), section=el('div','book-detail'), details=el('div');
  w.append(link('← Catálogo','back','#/'));
  add(details,el('div','eyebrow',b.sample?'DEMONSTRAÇÃO':b.status==='writing'?'EM ESCRITA':'OBRA CONCLUÍDA'),el('h1',null,b.title),el('p','byline',[b.author,b.genre,b.chapters.length+' capítulo(s)'].filter(Boolean).join(' · ')),el('p','synopsis',b.synopsis || ''));
  const actions=el('div','detail-actions'), chapter=resumeChapter(b);
  if(SaaS.user){const saved=SaaS.shelf.has(b.id);const shelfButton=button(saved?'✓ Na minha biblioteca':'+ Adicionar à biblioteca',saved?'outline':'primary',async()=>{shelfButton.disabled=true;try{const added=await SaaS.toggleBook(b.id);toast(added?'Livro adicionado à sua biblioteca.':'Livro removido da biblioteca.');if(!current)route();}catch(e){toast(SaaSUI.errorMessage(e));}finally{shelfButton.disabled=false;}});actions.append(shelfButton);}else actions.append(link('+ Adicionar à biblioteca','outline','#/conta'));
  if(chapter) actions.append(link(histories[b.id]?'Continuar leitura →':'Começar leitura →','primary',readHash(b,chapter)));
  if(chapter && histories[b.id]) actions.append(link('Ler do início','outline',readHash(b,b.chapters[0],0)));
  details.append(actions);
  if(histories[b.id])add(details,progressBar(bookProgress(b)),el('p','byline',bookProgress(b)+'% lido'));
  add(section,cover(b),details);w.append(section);
  const chapters=el('section','section'), list=el('div','chapter-list'); chapters.append(el('h2',null,'Capítulos'));
  if(!b.chapters.length)list.append(el('p','empty','O primeiro capítulo ainda não foi publicado.'));
  b.chapters.forEach((c,index)=>{
    const row=link('','chapter-row',readHash(b,c,0)), text=el('div');
    add(text,el('small',null,'Capítulo '+(index+1)),el('strong',null,c.title));
    add(row,text,el('span','right',histories[b.id]?.completed?.includes(c.id)?'✓ Lido':'Ler →'));list.append(row);
  });
  chapters.append(list);w.append(chapters);
  const saved=marks[b.id]||[], markSection=el('section','section');markSection.append(el('h2',null,'Marcadores'));
  if(!saved.length)markSection.append(el('p','byline','Nenhum marcador ainda.'));
  saved.forEach(m=>{
    const c=b.chapters.find(ch=>ch.id===m.chapter);if(!c)return;
    const row=el('div','bookmark-row'), a=link(c.title,'',readHash(b,c,m.position));a.append(el('small',null,Math.round(m.position*100)+'% do capítulo'));
    const remove=button('✕','icon-button',()=>{marks[b.id]=saved.filter(x=>x.id!==m.id);saveReading(b.id);renderDetail(b);toast('Marcador removido.');},'Remover marcador');
    add(row,a,remove);markSection.append(row);
  });
  w.append(markSection);app.replaceChildren(w);
}
function maxScroll(){return Math.max(0,document.documentElement.scrollHeight-window.innerHeight);}
function fraction(){const max=maxScroll();return max ? Math.min(1,Math.max(0,window.scrollY/max)) : 0;}
function saveProgress(){
  if(!current||!current.ready)return;
  const prior=histories[current.book.id]||{}, completed=Array.isArray(prior.completed)?prior.completed:[];
  histories[current.book.id]={chapter:current.chapter.id,position:fraction(),completed,updated:Date.now()};
  saveReading(current.book.id);
}
function syncProgress(){
  if(!current?.ready)return;const p=Math.round(fraction()*100);
  current.fill.style.width=p+'%';current.track.setAttribute('aria-valuenow',String(p));
  current.footer.textContent='Capítulo '+(current.index+1)+' de '+current.book.chapters.length+' · '+p+'% do capítulo';
  clearTimeout(saveTimer);saveTimer=setTimeout(saveProgress,180);
}
window.addEventListener('scroll',syncProgress,{passive:true});
window.addEventListener('pagehide',saveProgress);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')saveProgress();});
function markComplete(){
  saveProgress();
  const h=histories[current.book.id]||{chapter:current.chapter.id,position:1,completed:[]};
  h.completed=[...new Set([...(h.completed||[]),current.chapter.id])];h.position=1;
  histories[current.book.id]=h;saveReading(current.book.id);
}
function toggleBookmark(){
  if(!current?.ready)return;
  const b=current.book,c=current.chapter,p=fraction();
  const saved=marks[b.id]||[], found=saved.find(m=>m.chapter===c.id&&Math.abs(m.position-p)<.025);
  marks[b.id]=found?saved.filter(m=>m.id!==found.id):[...saved,{id:Date.now()+'-'+Math.random().toString(36).slice(2,6),chapter:c.id,position:p}].sort((a,b)=>a.chapter.localeCompare(b.chapter)||a.position-b.position);
  saveReading(b.id);toast(found?'Marcador removido.':'Marcador salvo.');
}
function inlineMd(node,text){
  // Render inline emphasis safely, without injecting manuscript text as HTML.
  const rx=/(\*\*[^*\n]+\*\*|\*[^*\n]+\*)/g;let last=0;
  for(const m of text.matchAll(rx)){node.append(document.createTextNode(text.slice(last,m.index)));const strong=m[0].startsWith('**');node.append(el(strong?'strong':'em',null,m[0].slice(strong?2:1,strong?-2:-1)));last=m.index+m[0].length;}
  node.append(document.createTextNode(text.slice(last)));
}
function renderMarkdown(article, markdown){
  const text=markdown.replace(/^\uFEFF/,'').replace(/\r\n/g,'\n').replace(/^\s*#\s+[^\n]+\n?/, '').trim();
  for(const block of text.split(/\n\s*\n/)){
    const b=block.trim();if(!b)continue;
    if(/^(?:\*\s*\*\s*\*|---)$/.test(b)){article.append(el('hr'));continue;}
    const heading=b.match(/^(#{1,3})\s+(.+)$/);
    const n=heading?el(heading[1].length===3?'h3':'h2'):el(b.startsWith('> ')?'blockquote':'p');
    inlineMd(n,heading?heading[2]:b.replace(/^>\s?/gm,''));article.append(n);
  }
}
async function renderReader(b,c,position,token){
  const index=b.chapters.findIndex(ch=>ch.id===c.id), header=el('div','reader-header'), top=el('div','reader-top'), label=el('div','reader-label');
  add(label,el('strong',null,b.title),el('span',null,c.title));
  const bm=button('♧','icon-button',toggleBookmark,'Adicionar ou remover marcador');
  add(top,link('←','icon-button reader-back',bookHash(b)),label,bm,button('Aa','icon-button',()=>$('#settings-dialog').showModal(),'Configurações de leitura'));
  const track=progressBar(0),fill=track.firstChild;add(header,top,track);
  const article=el('article','reader-content');add(article,el('p','chapter-kicker','Capítulo '+(index+1)),el('h1',null,c.title),el('p','loading','Carregando capítulo…'));
  const footer=el('div','reader-footer','Capítulo '+(index+1)+' de '+b.chapters.length);
  app.replaceChildren(header,article,footer);
  current={book:b,chapter:c,index,track,fill,footer,ready:false};
  try{
    let md; if(b.cloud){md=await CatalogAPI.chapter(b.id,c.id);}else{const response=await fetch('./'+c.file);if(!response.ok)throw new Error('Capítulo indisponível.');md=await response.text();}if(token!==routeToken)return;
    $('.loading',article).remove();renderMarkdown(article,md);
    const nav=el('nav','chapter-navigation');
    if(index>0)nav.append(button('← Anterior','outline',()=>{saveProgress();location.hash=readHash(b,b.chapters[index-1],0);}));
    else nav.append(el('span'));
    const next=button(index+1<b.chapters.length?'Próximo →':'Concluir capítulo ✓','primary',()=>{
      markComplete();if(index+1<b.chapters.length){location.hash=readHash(b,b.chapters[index+1],0);}
      else{toast(b.status==='complete'?'Leitura concluída!':'Capítulo concluído!');location.hash=bookHash(b);}
    });
    nav.append(next);app.insertBefore(nav,footer);
    const saved=histories[b.id];
    const start=position!==null?position:saved?.chapter===c.id?Number(saved.position)||0:0;
    current.ready=true;
    requestAnimationFrame(()=>{if(token!==routeToken)return;window.scrollTo(0,Math.max(0,Math.min(1,start))*maxScroll());syncProgress();saveProgress();});
  }catch(err){if(token!==routeToken)return;article.replaceChildren(el('h1',null,'Capítulo indisponível'),el('p',null,'Não foi possível carregar o texto. Verifique sua conexão e tente novamente.'),button('Tentar novamente','primary',()=>route()));}
}
function route(){
  if(current?.ready){saveProgress();}clearTimeout(saveTimer);current=null;const token=++routeToken;
  const [path,query='']=location.hash.slice(1).split('?');let parts;
  try{parts=path.split('/').filter(Boolean).map(decodeURIComponent);}catch{parts=[];}
  const b=books.find(b=>b.id===parts[1]);document.body.classList.toggle('reader-mode',parts[0]==='ler'&&!!b);
  window.scrollTo(0,0);
  const navRoute=parts[0]==='estante'?'estante':parts[0]?.startsWith('sugest')?'sugestoes':parts[0]==='admin'?'admin':parts[0]==='conta'?'conta':'catalogo';
  document.querySelectorAll('[data-nav]').forEach(n=>{if(n.dataset.nav===navRoute)n.setAttribute('aria-current','page');else n.removeAttribute('aria-current');});
  if(SaaSUI.render(parts,token))return;
  if(parts[0]==='estante'){renderLibrary('shelf');return;}
  if(parts[0]==='livro'&&b){document.title=b.title+' — Minha Biblioteca';renderDetail(b);}
  else if(parts[0]==='ler'&&b){
    const c=b.chapters.find(c=>c.id===parts[2]);if(!c){location.hash=bookHash(b);return;}
    const p=new URLSearchParams(query).get('p');document.title=c.title+' — '+b.title;
    renderReader(b,c,p!==null&&Number.isFinite(Number(p))?Number(p):null,token);
  }else{document.title='Minha Biblioteca';renderLibrary();}
}
function validCatalog(data){
  return Array.isArray(data.books)?data.books.filter(b=>b&&typeof b.id==='string'&&typeof b.title==='string'&&Array.isArray(b.chapters)).map(b=>({...b,cloud:data.version===2,chapters:b.chapters.filter(c=>c&&typeof c.id==='string'&&typeof c.title==='string'&&typeof c.file==='string'&&/^books\/[a-zA-Z0-9._/-]+\.md$/.test(c.file)&&!c.file.split('/').includes('..'))})):[];
}
let catalogLoaded = false;
window.addEventListener("library:catalog-updated", event => {
  if (!catalogLoaded || !event.detail?.catalog) return;
  const next = validCatalog(event.detail.catalog);
  if (JSON.stringify(next) === JSON.stringify(books)) return;
  books = next;
  // Do not interrupt someone reading or reset their scroll position.
  if (!current&&!/^#\/(admin|sugest|conta|recuperar)/.test(location.hash)) route();
});
async function loadPublicCatalog(){
  try{return await CatalogAPI.catalog({offline:true});}
  catch{const r=await fetch('./catalog.json',{cache:'no-cache'});if(!r.ok)throw Error('catalog');return r.json();}
}
let booted=false;
window.addEventListener('library:account-reading',e=>{
  const {userId,states}=e.detail;
  const changed=accountId!==userId;
  if(changed){current=null;clearTimeout(saveTimer);accountId=userId;histories=read(scopedKey('progress'),{});marks=read(scopedKey('bookmarks'),{});}
  for(const row of states){if(row.progress&&Object.keys(row.progress).length)histories[row.book_id]=row.progress;marks[row.book_id]=row.bookmarks||[];}
  write(scopedKey('progress'),histories);write(scopedKey('bookmarks'),marks);
  if(booted&&!current&&!/^#\/(admin|sugest|conta|recuperar)/.test(location.hash)) route();
});
SaaS.on(kind=>{
  $('#account-link').textContent=SaaS.user?'Minha conta':'Entrar';
  $('[data-nav="admin"]').hidden=!SaaS.isAdmin;
  if(booted&&kind==='shelf-refresh'&&location.hash==='#/estante'&&!current)route();
  if(booted&&(kind==='session'||kind==='account')&&!current){
    // Do not replace unsent suggestion or editor fields on a background refresh.
    if(kind==='session'||/^#\/(conta|estante|admin)$/.test(location.hash))route();
  }
});
window.addEventListener('library:refresh-catalog',async()=>{try{const catalog=await CatalogAPI.catalog();window.dispatchEvent(new CustomEvent('library:catalog-updated',{detail:{catalog}}));}catch{}});
async function boot(){
  try{
    const catalog=await loadPublicCatalog();books=validCatalog(catalog);catalogLoaded=true;
    booted=true;route();window.addEventListener('hashchange',route);
    SaaS.init().catch(()=>{});
  }catch{app.replaceChildren(el('p','loading','Não foi possível carregar a biblioteca.'),button('Tentar novamente','primary',()=>location.reload()));}
}
boot();
if('serviceWorker' in navigator&&window.isSecureContext) navigator.serviceWorker.register('./sw.js').catch(()=>{});
