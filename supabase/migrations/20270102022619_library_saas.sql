-- Hosted Supabase schema: book publishing, private shelves and suggestion threads.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;
create table private.admin_emails (email text primary key check (email = lower(email)));
alter table private.admin_emails enable row level security;
revoke all on private.admin_emails from public, anon, authenticated;
create function private.is_admin() returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (
  select 1 from auth.users u join private.admin_emails a on a.email = lower(u.email)
  where u.id = (select auth.uid()) and u.email_confirmed_at is not null
) $$;
revoke all on function private.is_admin() from public, anon, authenticated;
grant execute on function private.is_admin() to authenticated;
create function public.is_admin() returns boolean language sql stable security invoker set search_path = ''
as $$ select private.is_admin() $$;
revoke all on function public.is_admin() from public, anon, authenticated;
grant execute on function public.is_admin() to authenticated;

create table public.books (
  id text primary key check(id ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  title text not null check(char_length(btrim(title)) between 1 and 200),
  author text not null default 'Minha Biblioteca' check(char_length(author)<=150),
  genre text not null default '' check(char_length(genre)<=100),
  synopsis text not null default '' check(char_length(synopsis)<=20000),
  status text not null default 'writing' check(status in ('writing','complete')),
  tone text not null default 'green' check(tone in ('green','rose','blue','gold')),
  cover_path text check(cover_path ~ '^[a-zA-Z0-9_-]+/[a-zA-Z0-9_.-]+$'),
  published boolean not null default false,
  sample boolean not null default false,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create table public.chapters (
  book_id text not null references public.books(id) on delete cascade,
  id text not null check(id ~ '^[a-zA-Z0-9_-]{1,40}$'),
  title text not null check(char_length(btrim(title)) between 1 and 250),
  position integer not null check(position>0),
  body text not null default '' check(char_length(body)<=500000),
  published boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key(book_id,id),
  unique(book_id,position)
);
create table public.library_items (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  book_id text not null references public.books(id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key(user_id,book_id)
);
create table public.reading_state (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  book_id text not null references public.books(id) on delete cascade,
  progress jsonb not null default '{}'::jsonb check(jsonb_typeof(progress)='object' and octet_length(progress::text)<=30000),
  bookmarks jsonb not null default '[]'::jsonb check(jsonb_typeof(bookmarks)='array' and octet_length(bookmarks::text)<=60000),
  updated_at timestamptz not null default now(),
  primary key(user_id,book_id)
);
create table public.suggestions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text check(title is null or char_length(title)<=200),
  idea text not null check(char_length(btrim(idea)) between 1 and 50000),
  status text not null default 'pending' check(status in ('pending','needs_info','approved','writing','published','rejected')),
  assigned_book_id text references public.books(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.suggestion_messages (
  id uuid primary key default gen_random_uuid(),
  suggestion_id uuid not null references public.suggestions(id) on delete cascade,
  sender_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  from_admin boolean not null default false,
  body text not null check(char_length(btrim(body)) between 1 and 20000),
  created_at timestamptz not null default now()
);
create table public.account_notifications (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  suggestion_id uuid references public.suggestions(id) on delete cascade,
  title text not null,
  body text not null default '',
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index chapters_published_position on public.chapters(book_id,position) where published;
create index library_items_book on public.library_items(book_id);
create index reading_state_book on public.reading_state(book_id);
create index suggestions_owner_updated on public.suggestions(user_id,updated_at desc);
create index suggestions_status_updated on public.suggestions(status,updated_at desc);
create index suggestions_assigned_book on public.suggestions(assigned_book_id);
create index suggestion_messages_thread on public.suggestion_messages(suggestion_id,created_at,id);
create index suggestion_messages_sender on public.suggestion_messages(sender_id);
create index account_notifications_owner on public.account_notifications(user_id,created_at desc);
create index account_notifications_suggestion on public.account_notifications(suggestion_id);
create index account_notifications_unread on public.account_notifications(user_id) where read_at is null;

alter table public.books enable row level security;
alter table public.chapters enable row level security;
alter table public.library_items enable row level security;
alter table public.reading_state enable row level security;
alter table public.suggestions enable row level security;
alter table public.suggestion_messages enable row level security;
alter table public.account_notifications enable row level security;
revoke all on public.books,public.chapters,public.library_items,public.reading_state,public.suggestions,public.suggestion_messages,public.account_notifications from public,anon,authenticated;
grant select on public.books,public.chapters to anon,authenticated;
grant insert,update,delete on public.books,public.chapters to authenticated;
grant select,insert,delete on public.library_items to authenticated;
grant select,insert,update on public.reading_state to authenticated;
grant select on public.suggestions to authenticated;
grant insert(title,idea) on public.suggestions to authenticated;
grant update(status,assigned_book_id) on public.suggestions to authenticated;
grant select on public.suggestion_messages to authenticated;
grant insert(suggestion_id,body) on public.suggestion_messages to authenticated;
grant select,update(read_at) on public.account_notifications to authenticated;

create policy public_books on public.books for select to anon,authenticated using(published);
create policy admin_read_books on public.books for select to authenticated using((select private.is_admin()));
create policy admin_insert_books on public.books for insert to authenticated with check((select private.is_admin()));
create policy admin_update_books on public.books for update to authenticated using((select private.is_admin())) with check((select private.is_admin()));
create policy admin_delete_books on public.books for delete to authenticated using((select private.is_admin()));
create policy public_chapters on public.chapters for select to anon,authenticated using(published and exists (select 1 from public.books b where b.id=book_id and b.published));
create policy admin_read_chapters on public.chapters for select to authenticated using((select private.is_admin()));
create policy admin_insert_chapters on public.chapters for insert to authenticated with check((select private.is_admin()));
create policy admin_update_chapters on public.chapters for update to authenticated using((select private.is_admin())) with check((select private.is_admin()));
create policy admin_delete_chapters on public.chapters for delete to authenticated using((select private.is_admin()));
create policy own_library_select on public.library_items for select to authenticated using(user_id=(select auth.uid()));
create policy own_library_insert on public.library_items for insert to authenticated with check(user_id=(select auth.uid()) and exists(select 1 from public.books b where b.id=book_id and b.published));
create policy own_library_delete on public.library_items for delete to authenticated using(user_id=(select auth.uid()));
create policy own_reading_select on public.reading_state for select to authenticated using(user_id=(select auth.uid()));
create policy own_reading_insert on public.reading_state for insert to authenticated with check(user_id=(select auth.uid()) and exists(select 1 from public.books b where b.id=book_id and b.published));
create policy own_reading_update on public.reading_state for update to authenticated using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()) and exists(select 1 from public.books b where b.id=book_id and b.published));
create policy suggestion_select on public.suggestions for select to authenticated using(user_id=(select auth.uid()) or (select private.is_admin()));
create policy suggestion_insert on public.suggestions for insert to authenticated with check(user_id=(select auth.uid()) and status='pending' and assigned_book_id is null);
create policy suggestion_admin_update on public.suggestions for update to authenticated using((select private.is_admin())) with check((select private.is_admin()));
create policy message_select on public.suggestion_messages for select to authenticated using(exists(select 1 from public.suggestions s where s.id=suggestion_id));
create policy message_insert on public.suggestion_messages for insert to authenticated with check(sender_id=(select auth.uid()) and exists(select 1 from public.suggestions s where s.id=suggestion_id));
create policy notifications_select on public.account_notifications for select to authenticated using(user_id=(select auth.uid()));
create policy notifications_update on public.account_notifications for update to authenticated using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));

create function private.touch_updated() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at=clock_timestamp();return new;end $$;
revoke all on function private.touch_updated() from public,anon,authenticated;
create trigger books_touch before update on public.books for each row execute function private.touch_updated();
create trigger chapters_touch before update on public.chapters for each row execute function private.touch_updated();
create trigger reading_touch before update on public.reading_state for each row execute function private.touch_updated();
create trigger suggestions_touch before update on public.suggestions for each row execute function private.touch_updated();

create function private.prepare_message() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.sender_id is distinct from (select auth.uid()) then raise exception 'invalid sender'; end if;
  new.from_admin=private.is_admin();
  return new;
end $$;
revoke all on function private.prepare_message() from public,anon,authenticated;
create trigger prepare_message before insert on public.suggestion_messages for each row execute function private.prepare_message();

create function private.notify_suggestion() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_op='INSERT' then
    insert into public.account_notifications(user_id,suggestion_id,title,body)
    select u.id,new.id,'Nova sugestão de livro',coalesce(nullif(btrim(new.title),''),'Sugestão sem título')
    from auth.users u join private.admin_emails a on a.email=lower(u.email) where u.email_confirmed_at is not null;
  elsif old.status is distinct from new.status or old.assigned_book_id is distinct from new.assigned_book_id then
    insert into public.account_notifications(user_id,suggestion_id,title,body)
    values(new.user_id,new.id,'Sua sugestão foi atualizada',case new.status when 'needs_info' then 'A administração solicitou mais informações.' when 'approved' then 'Sua ideia foi aprovada!' when 'writing' then 'Seu livro está em produção.' when 'published' then 'Seu livro foi publicado.' when 'rejected' then 'Sua ideia não foi selecionada desta vez.' else 'Confira a situação da sua sugestão.' end);
  end if;
  return new;
end $$;
revoke all on function private.notify_suggestion() from public,anon,authenticated;
create trigger notify_suggestion after insert or update of status,assigned_book_id on public.suggestions for each row execute function private.notify_suggestion();

create function private.notify_message() returns trigger language plpgsql security definer set search_path='' as $$
begin
  update public.suggestions set updated_at=clock_timestamp() where id=new.suggestion_id;
  if new.from_admin then
    insert into public.account_notifications(user_id,suggestion_id,title,body)
    select user_id,new.suggestion_id,'Nova resposta da administração','Abra sua sugestão para continuar a conversa.' from public.suggestions where id=new.suggestion_id and user_id<>new.sender_id;
  else
    insert into public.account_notifications(user_id,suggestion_id,title,body)
    select u.id,new.suggestion_id,'Nova mensagem de um leitor','Abra a sugestão para responder.'
    from auth.users u join private.admin_emails a on a.email=lower(u.email) where u.email_confirmed_at is not null and u.id<>new.sender_id;
  end if;
  return new;
end $$;
revoke all on function private.notify_message() from public,anon,authenticated;
create trigger notify_message after insert on public.suggestion_messages for each row execute function private.notify_message();

-- Public covers only, and only a confirmed administrator can upload/change them.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('book-covers','book-covers',true,5242880,array['image/jpeg','image/png','image/webp'])
on conflict(id) do nothing;
create policy library_cover_insert on storage.objects for insert to authenticated with check(bucket_id='book-covers' and (select private.is_admin()));
create policy library_cover_select on storage.objects for select to authenticated using(bucket_id='book-covers' and (select private.is_admin()));
create policy library_cover_update on storage.objects for update to authenticated using(bucket_id='book-covers' and (select private.is_admin())) with check(bucket_id='book-covers' and (select private.is_admin()));
create policy library_cover_delete on storage.objects for delete to authenticated using(bucket_id='book-covers' and (select private.is_admin()));
