create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;
-- Private worker configuration; secrets are generated in the database/Edge runtime, not versioned.
create table private.push_config (
  singleton boolean primary key default true check(singleton),
  worker_token text not null default encode(extensions.gen_random_bytes(32),'hex'),
  vapid_public text, vapid_private text
);
alter table private.push_config enable row level security;
revoke all on private.push_config from public,anon,authenticated;
insert into private.push_config(singleton) values(true);
create table public.push_public_key (
  singleton boolean primary key default true check(singleton),
  public_key text not null check(length(public_key)=87)
);
alter table public.push_public_key enable row level security;
revoke all on public.push_public_key from public,anon,authenticated;
grant select on public.push_public_key to anon,authenticated;
create policy push_public_key_read on public.push_public_key for select to anon,authenticated using(true);

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  endpoint text not null unique check(length(endpoint)<=2048 and endpoint ~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)/[!-~]+$'),
  p256dh text not null check(p256dh ~ '^[A-Za-z0-9_-]{87}$'),
  auth_key text not null check(auth_key ~ '^[A-Za-z0-9_-]{22}$'),
  created_at timestamptz not null default now()
);
create index push_subscriptions_owner on public.push_subscriptions(user_id);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from public,anon,authenticated;
grant select,insert,delete on public.push_subscriptions to authenticated;
grant update(p256dh,auth_key) on public.push_subscriptions to authenticated;
create policy own_push_select on public.push_subscriptions for select to authenticated using(user_id=(select auth.uid()));
create policy own_push_insert on public.push_subscriptions for insert to authenticated with check(user_id=(select auth.uid()));
create policy own_push_update on public.push_subscriptions for update to authenticated using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));
create policy own_push_delete on public.push_subscriptions for delete to authenticated using(user_id=(select auth.uid()));
create function private.limit_push_subscriptions() returns trigger language plpgsql set search_path='' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.user_id::text,0));
  if (select count(*) from public.push_subscriptions where user_id=new.user_id)>=10 and not exists(select 1 from public.push_subscriptions where endpoint=new.endpoint and user_id=new.user_id) then raise exception 'Limite de dispositivos atingido'; end if;
  return new;
end $$;
revoke all on function private.limit_push_subscriptions() from public,anon,authenticated;
create trigger limit_push_subscriptions before insert on public.push_subscriptions for each row execute function private.limit_push_subscriptions();

create table private.push_jobs (
  id bigint generated always as identity primary key,
  subscription_id uuid not null references public.push_subscriptions(id) on delete cascade,
  event_key text not null,
  title text not null,
  body text not null,
  route text not null,
  status text not null default 'pending' check(status in ('pending','processing','sent','failed')),
  attempts integer not null default 0,
  available_at timestamptz not null default now(),
  locked_until timestamptz,
  created_at timestamptz not null default now(),
  unique (subscription_id,event_key)
);
alter table private.push_jobs enable row level security;
revoke all on private.push_jobs from public,anon,authenticated;
create index push_jobs_pending on private.push_jobs(available_at,id) where status in ('pending','processing');

-- Service functions are INVOKER; only service_role can access them or the private tables.
grant usage on schema private to service_role;
grant select,update on private.push_config to service_role;
grant select,update,delete on private.push_jobs to service_role;
grant select,delete on public.push_subscriptions to service_role;
grant select,insert,update on public.push_public_key to service_role;
create function public.push_worker_authorize(p_token text) returns boolean language sql stable security invoker set search_path='' as $$
select exists(select 1 from private.push_config where worker_token=p_token);
$$;
create function public.push_worker_config(p_public text,p_private text) returns table(public_key text,private_key text)
language plpgsql security invoker set search_path='' as $$
begin
  update private.push_config set vapid_public=p_public,vapid_private=p_private where singleton and vapid_public is null and length(p_public)=87 and length(p_private)=43;
  insert into public.push_public_key(singleton,public_key) select true,vapid_public from private.push_config where singleton and vapid_public is not null on conflict(singleton) do nothing;
  return query select vapid_public,vapid_private from private.push_config where singleton;
end $$;
create function public.push_worker_claim(p_limit integer) returns table(job_id bigint,endpoint text,p256dh text,auth_key text,title text,body text,route text,event_key text)
language sql security invoker set search_path='' as $$
with picked as (
  select j.id from private.push_jobs j
  where j.attempts<5 and j.created_at>now()-interval '1 day' and ((j.status='pending' and j.available_at<=now()) or (j.status='processing' and j.locked_until<now()))
  order by j.id for update skip locked limit least(greatest(coalesce(p_limit,1),1),30)
), claimed as (
  update private.push_jobs j set status='processing',attempts=j.attempts+1,locked_until=now()+interval '2 minutes'
  from picked p where j.id=p.id returning j.*
)
select j.id,s.endpoint,s.p256dh,s.auth_key,j.title,j.body,j.route,j.event_key
from claimed j join public.push_subscriptions s on s.id=j.subscription_id;
$$;
create function public.push_worker_finish(p_job_id bigint,p_result text) returns void language plpgsql security invoker set search_path='' as $$
begin
  if p_result='expired' then
    delete from public.push_subscriptions where id=(select subscription_id from private.push_jobs where id=p_job_id and status='processing');
  elsif p_result='sent' then
    update private.push_jobs set status='sent',locked_until=null where id=p_job_id and status='processing';
  else
    update private.push_jobs set status=case when p_result='retry' and attempts<5 then 'pending' else 'failed' end,
      available_at=now()+make_interval(secs=>least(3600,30*power(2,attempts)::int)),locked_until=null where id=p_job_id and status='processing';
  end if;
end $$;
revoke all on function public.push_worker_authorize(text),public.push_worker_config(text,text),public.push_worker_claim(integer),public.push_worker_finish(bigint,text) from public,anon,authenticated;
grant execute on function public.push_worker_authorize(text),public.push_worker_config(text,text),public.push_worker_claim(integer),public.push_worker_finish(bigint,text) to service_role;

create function private.enqueue_book_push() returns trigger language plpgsql security definer set search_path='' as $$
declare b public.books%rowtype; event text; heading text;
begin
  if tg_table_name='books' then
    if not new.published then return new; end if;
    b := new;
    if tg_op='INSERT' then heading='Novo livro disponível!';
    elsif not old.published then heading='Novo livro disponível!';
    elsif old.status is distinct from new.status and new.status='complete' then heading='Livro concluído!';
    else heading='Livro atualizado'; end if;
  else
    if not new.published then return new; end if;
    select * into b from public.books where id=new.book_id and published;
    if not found then return new; end if;
    if tg_op='INSERT' then heading='Novo capítulo disponível';
    elsif not old.published then heading='Novo capítulo disponível';
    else heading='Capítulo atualizado'; end if;
  end if;
  event='book:'||b.id||':'||txid_current()::text;
  insert into private.push_jobs(subscription_id,event_key,title,body,route)
  select s.id,event,heading,left(b.title,200),'#/livro/'||b.id from public.push_subscriptions s
  on conflict(subscription_id,event_key) do nothing;
  return new;
end $$;
revoke all on function private.enqueue_book_push() from public,anon,authenticated;
create trigger queue_book_push after insert or update of title,author,genre,synopsis,status,tone,cover_path,published on public.books for each row execute function private.enqueue_book_push();
create trigger queue_chapter_push after insert or update of title,position,body,published on public.chapters for each row execute function private.enqueue_book_push();

create function private.enqueue_account_push() returns trigger language plpgsql security definer set search_path='' as $$
declare dest text;
begin
  dest=case when exists(select 1 from auth.users u join private.admin_emails a on a.email=lower(u.email) where u.id=new.user_id and u.email_confirmed_at is not null) then '#/admin/sugestao/' else '#/sugestao/' end;
  dest=dest||new.suggestion_id::text;
  insert into private.push_jobs(subscription_id,event_key,title,body,route)
  select s.id,'account:'||new.id,'Minha Biblioteca','Você tem uma novidade na sua conta.',dest from public.push_subscriptions s where s.user_id=new.user_id
  on conflict(subscription_id,event_key) do nothing;
  return new;
end $$;
revoke all on function private.enqueue_account_push() from public,anon,authenticated;
create trigger queue_account_push after insert on public.account_notifications for each row execute function private.enqueue_account_push();

create function private.dispatch_push_worker() returns bigint language plpgsql security definer set search_path='' as $$
declare v_token text; req bigint;
begin
  delete from private.push_jobs where created_at<now()-interval '2 days';
  if exists(select 1 from private.push_config where vapid_public is null)
  or exists(select 1 from private.push_jobs where attempts<5 and ((status='pending' and available_at<=now()) or (status='processing' and locked_until<now()))) then
    select worker_token into v_token from private.push_config where singleton;
    select net.http_post(url:='https://izzssxqnqxyhbzjwmxsp.supabase.co/functions/v1/push-worker',
      headers:=jsonb_build_object('Content-Type','application/json','X-Library-Worker',v_token),
      body:='{}'::jsonb,timeout_milliseconds:=10000) into req;
  end if;
  return req;
end $$;
revoke all on function private.dispatch_push_worker() from public,anon,authenticated;
