-- Verify push permissions, deduplication, privacy and queue claims. Every fixture rolls back.
begin;
insert into auth.users(id,email,email_confirmed_at,aud,role) values
('32000000-0000-4000-8000-000000000001','push-a@example.invalid',now(),'authenticated','authenticated'),
('32000000-0000-4000-8000-000000000002','push-b@example.invalid',now(),'authenticated','authenticated');
set local role anon;
do $$ begin
 if has_table_privilege('anon','public.push_subscriptions','select') then raise exception 'Anonymous push access'; end if;
 if has_function_privilege('anon','public.push_worker_config(text,text)','execute') then raise exception 'Anonymous worker access'; end if;
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','32000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"sub":"32000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
insert into public.push_subscriptions(endpoint,p256dh,auth_key)
values('https://fcm.googleapis.com/fcm/send/synthetic-test-a',repeat('A',87),repeat('B',22));
do $$ begin
 if (select count(*) from public.push_subscriptions)<>1 then raise exception 'Own subscription not visible'; end if;
 if has_function_privilege('authenticated','public.push_worker_config(text,text)','execute') then raise exception 'Reader worker access'; end if;
 begin
   insert into public.push_subscriptions(endpoint,p256dh,auth_key)
   values('https://example.invalid/synthetic-test',repeat('A',87),repeat('B',22));
   raise exception 'Arbitrary push endpoint accepted';
 exception when check_violation then null; end;
end $$;
select set_config('request.jwt.claim.sub','32000000-0000-4000-8000-000000000002',true);
select set_config('request.jwt.claims','{"sub":"32000000-0000-4000-8000-000000000002","role":"authenticated"}',true);
do $$ begin
 if (select count(*) from public.push_subscriptions)<>0 then raise exception 'Cross-account push leakage'; end if;
 delete from public.push_subscriptions where endpoint='https://fcm.googleapis.com/fcm/send/synthetic-test-a';
 if found then raise exception 'Cross-account deletion'; end if;
end $$;
reset role;
insert into public.books(id,title,published) values('push-test-book','Temporary push test',false);
insert into public.chapters(book_id,id,title,position,body,published) values('push-test-book','01','Temporary',1,'Temporary',true);
do $$ begin
 if exists(select 1 from private.push_jobs where route='#/livro/push-test-book') then raise exception 'Draft queued'; end if;
end $$;
update public.books set published=true where id='push-test-book';
update public.chapters set body='Temporary revision' where book_id='push-test-book';
insert into public.chapters(book_id,id,title,position,body,published) values('push-test-book','02','Temporary',2,'Temporary',true);
insert into public.suggestions(id,user_id,idea) values('32000000-0000-4000-8000-000000000003','32000000-0000-4000-8000-000000000001','Synthetic suggestion');
insert into public.account_notifications(user_id,suggestion_id,title,body) values('32000000-0000-4000-8000-000000000001','32000000-0000-4000-8000-000000000003','Private title','Private body');
do $$ begin
 if (select count(*) from private.push_jobs j join public.push_subscriptions s on s.id=j.subscription_id where s.endpoint='https://fcm.googleapis.com/fcm/send/synthetic-test-a' and j.route='#/livro/push-test-book')<>1 then raise exception 'Book push missing or duplicated'; end if;
 if (select count(*) from private.push_jobs j join public.push_subscriptions s on s.id=j.subscription_id where s.endpoint='https://fcm.googleapis.com/fcm/send/synthetic-test-a' and j.route='#/sugestao/32000000-0000-4000-8000-000000000003' and j.body='Você tem uma novidade na sua conta.')<>1 then raise exception 'Private push missing or content leaked'; end if;
end $$;
rollback;
select 'Push RLS, queue deduplication and private payload passed' as result;
