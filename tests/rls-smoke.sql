-- Rollback-only verification. No fixture remains in production.
begin;
insert into auth.users(id,email,email_confirmed_at,aud,role) values
('31000000-0000-4000-8000-000000000001','library-reader-a@example.invalid',now(),'authenticated','authenticated'),
('31000000-0000-4000-8000-000000000002','library-reader-b@example.invalid',now(),'authenticated','authenticated'),
('31000000-0000-4000-8000-000000000003','library-admin-test@example.invalid',now(),'authenticated','authenticated'),
('31000000-0000-4000-8000-000000000004','library-unconfirmed-admin@example.invalid',null,'authenticated','authenticated');
insert into private.admin_emails(email) values ('library-admin-test@example.invalid'),('library-unconfirmed-admin@example.invalid');
insert into public.books(id,title,published) values('rls-draft-test','Draft',false);
set local role anon;
do $$ begin
 if (select count(*) from public.books where id='rls-draft-test')<>0 then raise exception 'Anonymous reader saw draft'; end if;
 if (select count(*) from public.books where id='o-jardim-das-cartas')<>1 then raise exception 'Published catalog not visible'; end if;
 if has_table_privilege('anon','public.suggestions','select') then raise exception 'Anonymous suggestions grant'; end if;
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','31000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"sub":"31000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
insert into public.suggestions(title,idea) values(null,'Temporary suggestion from reader A');
insert into public.library_items(book_id) values('o-jardim-das-cartas');
insert into public.reading_state(book_id,progress,bookmarks) values('o-jardim-das-cartas','{"chapter":"01","position":0.2}','[]');
do $$ begin
 if public.is_admin() then raise exception 'Reader can act as admin'; end if;
 if (select count(*) from public.suggestions where idea='Temporary suggestion from reader A')<>1 then raise exception 'Reader cannot view own suggestion'; end if;
 if (select count(*) from public.library_items)<>1 then raise exception 'Reader shelf failed'; end if;
 update public.suggestions set status='approved' where idea='Temporary suggestion from reader A';
 if found then raise exception 'Reader altered own status'; end if;
 begin
  insert into public.books(id,title,published) values('rls-forbidden','Not allowed',true);
  raise exception 'Reader published a book';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','31000000-0000-4000-8000-000000000002',true);
select set_config('request.jwt.claims','{"sub":"31000000-0000-4000-8000-000000000002","role":"authenticated"}',true);
do $$ begin
 if (select count(*) from public.suggestions where idea='Temporary suggestion from reader A')<>0 then raise exception 'Cross-account suggestion leakage'; end if;
 if (select count(*) from public.library_items)<>0 then raise exception 'Cross-account shelf leakage'; end if;
 if (select count(*) from public.reading_state)<>0 then raise exception 'Cross-account reading leakage'; end if;
 if (select count(*) from public.account_notifications)<>0 then raise exception 'Cross-account notification leakage'; end if;
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','31000000-0000-4000-8000-000000000004',true);
select set_config('request.jwt.claims','{"sub":"31000000-0000-4000-8000-000000000004","role":"authenticated"}',true);
do $$ begin if public.is_admin() then raise exception 'Unconfirmed administrator passed'; end if; end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','31000000-0000-4000-8000-000000000003',true);
select set_config('request.jwt.claims','{"sub":"31000000-0000-4000-8000-000000000003","role":"authenticated"}',true);
do $$ begin
 if not public.is_admin() then raise exception 'Confirmed admin denied'; end if;
 if (select count(*) from public.books where id='rls-draft-test')<>1 then raise exception 'Admin cannot view draft'; end if;
 if (select count(*) from public.account_notifications where title='Nova sugestão de livro')<>1 then raise exception 'Admin alert missing'; end if;
 update public.suggestions set status='needs_info' where idea='Temporary suggestion from reader A';
 insert into public.suggestion_messages(suggestion_id,body) select id,'Temporary admin response' from public.suggestions where idea='Temporary suggestion from reader A';
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','31000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"sub":"31000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
do $$ begin
 if (select count(*) from public.suggestion_messages where body='Temporary admin response' and from_admin)<>1 then raise exception 'Admin reply not visible'; end if;
 if (select count(*) from public.account_notifications where title in ('Sua sugestão foi atualizada','Nova resposta da administração'))<>2 then raise exception 'Reader notification missing'; end if;
 insert into public.suggestion_messages(suggestion_id,body) select id,'Temporary reader response' from public.suggestions where idea='Temporary suggestion from reader A';
end $$;
reset role;
rollback;
select 'RLS, reader/admin permissions and notification triggers passed' as result;
