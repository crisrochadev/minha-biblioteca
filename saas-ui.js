'use strict';
/* UI uses textContent and form controls; manuscripts and suggestions are never HTML. */
(function(root){
 const api=()=>root.SaaS;
 const statuses={pending:'Aguardando análise',needs_info:'Aguardando informações',approved:'Aprovada',writing:'Em produção',published:'Publicada',rejected:'Recusada'};
 const date=v=>v?new Date(v).toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'}):'';
 const page=(title,description)=>{const w=el('div','wrapper saas-page');add(w,el('h1',null,title));if(description)w.append(el('p','byline',description));app.replaceChildren(w);return w;};
 const valid=token=>token===routeToken;
 function field(form,label,type,options={}){
   const wrap=el('label','saas-field',label), input=el(type==='textarea'?'textarea':type==='select'?'select':'input');
   if(!['textarea','select'].includes(type))input.type=type;
   if(options.value!==undefined)input.value=options.value;
   if(options.required)input.required=true;
   if(options.max)input.maxLength=options.max;
   if(options.min)input.minLength=options.min;
   if(options.placeholder)input.placeholder=options.placeholder;
   if(options.rows)input.rows=options.rows;
   if(options.autocomplete)input.autocomplete=options.autocomplete;
   if(options.disabled)input.disabled=true;
   if(type==='select'){for(const [v,label] of options.choices||[]){const o=el('option',null,label);o.value=v;input.append(o);}input.value=options.value||'';}
   wrap.append(input);form.append(wrap);return input;
 }
 function form(parent){const f=el('form','saas-form');parent.append(f);return f;}
 function submit(f,label,handler){
   const status=el('p','form-status');status.setAttribute('role','status');const b=el('button','primary',label);b.type='submit';f.append(status,b);
   f.addEventListener('submit',async e=>{e.preventDefault();if(b.disabled)return;b.disabled=true;status.textContent='Aguarde…';try{await handler(status);if(status.textContent==='Aguarde…')status.textContent='Salvo com sucesso.';}catch(err){status.textContent=errorMessage(err);}finally{b.disabled=false;}});
   return status;
 }
 function errorMessage(e){
   const m=String(e?.message||e||'Não foi possível concluir.');
   if(/invalid login/i.test(m))return 'E-mail ou senha incorretos.';
   if(/email not confirmed/i.test(m))return 'Confirme o e-mail recebido antes de entrar.';
   if(/rate limit|over_email_send_rate_limit/i.test(m))return 'Limite de envio de mensagens atingido. Tente novamente mais tarde.';
   if(/email address.*not authorized|email.*not allowed|email.*not authorized/i.test(m))return 'O cadastro público ainda está aguardando a configuração do serviço de e-mail.';
   if(/Failed to fetch|network/i.test(m))return 'Falha de conexão. Tente novamente quando estiver online.';
   return m;
 }
 function loading(parent,text='Carregando…'){const n=el('p','loading',text);parent.append(n);return n;}
 function locked(title){const w=page(title,'Entre ou crie uma conta para ter uma experiência personalizada.');w.append(link('Entrar ou cadastrar','primary','#/conta'));return w;}
 function authPage(){
   if(api().user){const w=page('Minha conta',api().user.email||'Sua conta');const box=el('div','saas-panel');add(box,link('Minha estante','outline','#/estante'),link('Minhas sugestões','outline','#/sugestoes'));if(api().isAdmin)box.append(link('Administração','primary','#/admin'));box.append(button('Sair da conta','outline',async()=>{try{await api().logout();location.hash='#/';}catch(e){toast(errorMessage(e));}}));w.append(box);return;}
   const w=page('Sua conta','Salve seus livros, continue de onde parou e compartilhe ideias.');
   const shell=el('div','saas-panel auth-panel'), tabs=el('div','chips'), content=el('div');w.append(shell);add(shell,tabs,content);
   const show=mode=>{
     content.replaceChildren();tabs.replaceChildren();
     for(const [v,t] of [['login','Entrar'],['signup','Criar conta'],['reset','Recuperar senha']])tabs.append(button(t,'chip'+(mode===v?' active':''),()=>show(v)));
     const f=form(content),email=field(f,'E-mail','email',{required:true,max:254,autocomplete:'email'});
     const password=mode==='reset'?null:field(f,'Senha','password',{required:true,min:8,max:128,autocomplete:mode==='signup'?'new-password':'current-password'});
     if(mode==='signup')f.append(el('p','byline','Use ao menos 8 caracteres. Será necessário confirmar seu e-mail.'));
     submit(f,mode==='signup'?'Criar minha conta':mode==='reset'?'Enviar link de recuperação':'Entrar',async status=>{
       if(mode==='login'){await api().login(email.value.trim(),password.value);location.hash='#/estante';}
       else if(mode==='signup'){const active=await api().signup(email.value.trim(),password.value);if(active)location.hash='#/estante';else status.textContent='Confira sua caixa de entrada para confirmar o cadastro. Depois, volte e entre com sua senha.';}
       else{await api().resetPassword(email.value.trim());status.textContent='Se o endereço estiver cadastrado, você receberá um link para recuperar a senha.';}
     });
   };show('login');
   const google=button('Continuar com Google','outline google-login',async()=>{try{await api().loginGoogle();}catch(e){toast(errorMessage(e));}});
   const googleHint=el('p','byline','Login com Google em configuração.');
   const syncGoogle=()=>{google.disabled=!api().googleEnabled;googleHint.hidden=api().googleEnabled;};
   syncGoogle();shell.append(google,googleHint);
   const off=api().on(kind=>{if(!google.isConnected){off();return;}if(kind==='providers')syncGoogle();});
   if(api().ready&&!api().available)w.append(el('p','form-status','O serviço de contas não foi carregado. Verifique sua conexão e recarregue.'));
 }
 function recoveryPage(){
   const w=page('Redefinir senha','Escolha uma nova senha para sua conta.');const f=form(w),pw=field(f,'Nova senha','password',{required:true,min:8,max:128,autocomplete:'new-password'});
   submit(f,'Salvar nova senha',async()=>{await api().changePassword(pw.value);location.hash='#/conta';});
 }
 function statusBadge(status){return el('span','status suggestion-status',statuses[status]||status);}
 async function suggestionsPage(token,admin=false){
   if(!api().user)return locked('Sugestões de livros');
   if(admin&&!api().isAdmin){page('Acesso restrito','Esta área pertence à administração.');return;}
   const w=page(admin?'Sugestões recebidas':'Minhas sugestões',admin?'Acompanhe pedidos e converse com os leitores.':'Envie uma ideia. Você poderá conversar diretamente com a administração.');
   if(admin)w.prepend(link('← Administração','back','#/admin'));
   else{
     const panel=el('section','saas-panel');panel.append(el('h2',null,'Sugira um livro'));
     const f=form(panel),title=field(f,'Título (opcional)','text',{max:200,placeholder:'Se preferir, deixe em branco'}),idea=field(f,'Conte sua ideia','textarea',{required:true,max:50000,rows:8,placeholder:'Personagens, época, gênero, conflitos, acontecimentos…'});
     f.append(el('p','byline','Sua sugestão e as mensagens ficam privadas entre você e a administração.'));
     submit(f,'Enviar sugestão',async()=>{const row=await api().createSuggestion(title.value,idea.value);location.hash='#/sugestao/'+row.id;toast('Sugestão enviada!');});
     w.append(panel);
   }
   const headings=el('div','library-heading');headings.append(el('h2',null,admin?'Pedidos recebidos':'Histórico'));w.append(headings);
   const list=el('div','saas-list'), wait=loading(list);w.append(list);
   try{
     const rows=await api().suggestions();if(!valid(token))return;wait.remove();
     if(!rows.length)list.append(el('p','empty',admin?'Nenhuma sugestão recebida ainda.':'Você ainda não enviou sugestões.'));
     for(const s of rows){const item=link('','saas-list-row', '#/'+(admin?'admin/sugestao':'sugestao')+'/'+s.id),info=el('div');
       add(info,el('strong',null,s.title||'Sugestão sem título'),el('p','byline',s.idea.slice(0,140)+(s.idea.length>140?'…':'')),el('small',null,date(s.updated_at)));
       add(item,info,statusBadge(s.status));list.append(item);}
   }catch(e){if(valid(token))wait.textContent=errorMessage(e);}
 }
 async function threadPage(id,token,admin=false){
   if(!api().user)return locked('Sugestão');
   if(admin&&!api().isAdmin){page('Acesso restrito');return;}
   const w=page('Sugestão de livro'),wait=loading(w);
   w.prepend(link('← Sugestões','back',admin?'#/admin/sugestoes':'#/sugestoes'));
   if(!/^[0-9a-f-]{36}$/i.test(id||'')){wait.textContent='Sugestão não encontrada.';return;}
   try{
     const result=await api().suggestion(id);if(!valid(token))return;wait.remove();
     const s=result.suggestion,heading=el('div','library-heading');add(heading,el('h2',null,s.title||'Sugestão sem título'),statusBadge(s.status));
     const original=el('section','saas-panel');add(original,heading,el('p','message-body',s.idea),el('small','byline','Enviada em '+date(s.created_at)));
     if(s.assigned_book_id&&s.status==='published')original.append(link('Ler livro publicado →','primary','#/livro/'+encodeURIComponent(s.assigned_book_id)));
     w.append(original);
     if(admin){
       const panel=el('section','saas-panel');panel.append(el('h2',null,'Analisar sugestão'));
       const f=form(panel),status=field(f,'Situação','select',{value:s.status,choices:Object.entries(statuses)});
       const rows=await api().adminBooks();if(!valid(token))return;
       const assigned=field(f,'Vincular livro','select',{value:s.assigned_book_id||'',choices:[['','Nenhum livro'],...rows.map(b=>[b.id,b.title])]});
       submit(f,'Salvar situação',async()=>{await api().updateSuggestion(id,status.value,assigned.value);toast('Situação atualizada.');route();});
       panel.append(button('Copiar ideia para produção','outline',async()=>{try{await navigator.clipboard.writeText((s.title?'Título: '+s.title+'\n':'')+'Ideia:\n'+s.idea+'\n\n'+result.messages.map(m=>(m.from_admin?'Administração':'Leitor')+': '+m.body).join('\n'));toast('Ideia e conversa copiadas.');}catch(e){toast('Não foi possível copiar.');}}));w.append(panel);
     }
     const conversation=el('section','saas-panel');conversation.append(el('h2',null,'Conversa privada'));
     const messages=el('div','conversation');
     function draw(rows){messages.replaceChildren();if(!rows.length)messages.append(el('p','empty','Nenhuma mensagem ainda.'));for(const m of rows){const bubble=el('div','message'+(m.sender_id===api().user?.id?' mine':''));add(bubble,el('strong',null,m.from_admin?'Administração':'Leitor'),el('p','message-body',m.body),el('small',null,date(m.created_at)));messages.append(bubble);}}
     draw(result.messages);conversation.append(messages);
     const f=form(conversation),body=field(f,admin?'Responder ao leitor':'Sua mensagem','textarea',{required:true,max:20000,rows:4});
     submit(f,'Enviar mensagem',async status=>{await api().reply(id,body.value);body.value='';const next=await api().suggestion(id);if(valid(token))draw(next.messages);status.textContent='Mensagem enviada.';});
     conversation.append(button('Atualizar conversa','text-button',async()=>{try{const next=await api().suggestion(id);if(valid(token))draw(next.messages);}catch(e){toast(errorMessage(e));}}));w.append(conversation);
     function onUpdate(){if(!valid(token)){root.removeEventListener('library:suggestion-updated',onUpdate);return;}api().suggestion(id).then(next=>{if(valid(token))draw(next.messages);}).catch(()=>{});}
     root.addEventListener('library:suggestion-updated',onUpdate);
   }catch(e){if(valid(token)){wait.textContent=errorMessage(e);if(!wait.isConnected)w.append(wait);}}
 }
 async function adminPage(token){
   if(!api().user)return locked('Administração');if(!api().isAdmin){page('Acesso restrito','Apenas a conta administradora pode acessar esta área.');return;}
   const w=page('Administração','Gerencie o catálogo e as ideias dos leitores.');
   const actions=el('div','detail-actions');add(actions,link('Sugestões recebidas','primary','#/admin/sugestoes'),link('Novo livro','outline','#/admin/livro/novo'));w.append(actions,el('h2',null,'Livros e publicações'));
   const wait=loading(w);
   try{const rows=await api().adminBooks();if(!valid(token))return;wait.remove();const list=el('div','saas-list');
     for(const b of rows){const a=link('','saas-list-row','#/admin/livro/'+b.id),info=el('div');add(info,el('strong',null,b.title),el('p','byline',b.genre||'Sem gênero'));add(a,info,el('span','status',b.published?'Publicado':'Rascunho'));list.append(a);}w.append(list);
   }catch(e){if(valid(token))wait.textContent=errorMessage(e);}
 }
 async function adminBook(id,token){
   if(!api().isAdmin)return page('Acesso restrito');
   const w=page(id==='novo'?'Criar livro':'Editar livro');w.prepend(link('← Administração','back','#/admin'));const wait=loading(w);
   try{
     const isNew=id==='novo',book=isNew?{}:(await api().adminBooks()).find(v=>v.id===id);if(!valid(token))return;if(!book)throw Error('Livro não encontrado.');
     wait.remove();
     const panel=el('section','saas-panel'),f=form(panel);
     const slug=field(f,'Identificador do livro','text',{value:book.id||'',required:true,max:80,disabled:!isNew,placeholder:'ex.: a-juliana'});
     slug.pattern='[a-z0-9][a-z0-9-]{0,79}';
     const title=field(f,'Título','text',{value:book.title||'',required:true,max:200}),author=field(f,'Autor','text',{value:book.author||'Minha Biblioteca',max:150}),genre=field(f,'Gênero','text',{value:book.genre||'',max:100}),synopsis=field(f,'Sinopse','textarea',{value:book.synopsis||'',max:20000,rows:5});
     const status=field(f,'Status','select',{value:book.status||'writing',choices:[['writing','Em escrita'],['complete','Concluído']]}),tone=field(f,'Cor da capa padrão','select',{value:book.tone||'green',choices:[['green','Verde'],['rose','Rosa'],['blue','Azul'],['gold','Dourado']]});
     const file=field(f,'Imagem de capa (opcional)','file');file.accept='image/png,image/jpeg,image/webp';
     if(book.cover_path){const img=el('img','admin-cover');img.src=CatalogAPI.cover(book.cover_path);img.alt='Capa atual';f.append(img);}
     const published=field(f,'Visível no catálogo','select',{value:String(!!book.published),choices:[['false','Rascunho'],['true','Publicado']]});
     submit(f,'Salvar livro',async()=>{let cover=book.cover_path||null;const bookId=slug.value.trim();if(file.files[0])cover=await api().uploadCover(bookId,file.files[0]);await api().saveBook({id:bookId,title:title.value.trim(),author:author.value.trim(),genre:genre.value.trim(),synopsis:synopsis.value.trim(),status:status.value,tone:tone.value,cover_path:cover,published:published.value==='true'},isNew);toast('Livro salvo.');root.dispatchEvent(new CustomEvent('library:refresh-catalog'));if(isNew)location.hash='#/admin/livro/'+bookId;else route();});
     w.append(panel);
     if(!isNew){
       const heading=el('div','library-heading');add(heading,el('h2',null,'Capítulos'),link('Novo capítulo','primary','#/admin/capitulo/'+id+'/novo'));w.append(heading);
       const chapters=await api().adminChapters(id);if(!valid(token))return;const list=el('div','saas-list');
       for(const c of chapters){const a=link('','saas-list-row','#/admin/capitulo/'+id+'/'+c.id);add(a,el('strong',null,c.position+'. '+c.title),el('span','status',c.published?'Publicado':'Rascunho'));list.append(a);}w.append(list);
     }
   }catch(e){if(valid(token)){wait.textContent=errorMessage(e);if(!wait.isConnected)w.append(wait);}}
 }
 async function adminChapter(book,id,token){
   if(!api().isAdmin)return page('Acesso restrito');
   const w=page(id==='novo'?'Novo capítulo':'Editar capítulo');w.prepend(link('← Livro','back','#/admin/livro/'+book));const wait=loading(w);
   try{
     const isNew=id==='novo',existing=isNew?await api().adminChapters(book):[],row=isNew?{position:Math.max(0,...existing.map(c=>c.position))+1}:await api().adminChapter(book,id);if(!valid(token))return;wait.remove();
     const f=form(w),chapterId=field(f,'Identificador','text',{value:row.id||String(row.position).padStart(2,'0'),required:true,max:40,disabled:!isNew});chapterId.pattern='[a-zA-Z0-9_-]+';
     const position=field(f,'Ordem','number',{value:row.position,required:true});position.min=1;position.step=1;
     const title=field(f,'Título','text',{value:row.title||'',required:true,max:250}),body=field(f,'Texto do capítulo (Markdown)','textarea',{value:row.body||'',required:true,max:500000,rows:20}),published=field(f,'Visibilidade','select',{value:String(!!row.published),choices:[['false','Rascunho'],['true','Publicado']]});
     submit(f,'Salvar capítulo',async()=>{await api().saveChapter({book_id:book,id:chapterId.value,title:title.value.trim(),position:Number(position.value),body:body.value,published:published.value==='true'},isNew);toast('Capítulo salvo.');root.dispatchEvent(new CustomEvent('library:refresh-catalog'));location.hash='#/admin/livro/'+book;});
   }catch(e){if(valid(token))wait.textContent=errorMessage(e);}
 }
 function render(parts,token){
   const [first,second,third,fourth]=parts;
   if(first==='conta'){authPage();return true;}
   if(first==='recuperar'){recoveryPage();return true;}
   if(first==='sugestoes'){suggestionsPage(token);return true;}
   if(first==='sugestao'){threadPage(second,token);return true;}
   if(first==='admin'){
     if(second==='sugestoes')suggestionsPage(token,true);
     else if(second==='sugestao')threadPage(third,token,true);
     else if(second==='livro')adminBook(third,token);
     else if(second==='capitulo')adminChapter(third,fourth,token);
     else adminPage(token);
     return true;
   }
   return false;
 }
 root.SaaSUI={render,locked,errorMessage,statuses};
 root.addEventListener('library:password-recovery',()=>{location.hash='#/recuperar';});
})(globalThis);
