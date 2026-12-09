-- Додзикко: приватная история ИИ-диалогов для анонимных Supabase Auth-пользователей.
-- Запускайте в отдельном Supabase-проекте или в существующем проекте сайта.

create table if not exists public.dojikko_threads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'Новый разговор' check (char_length(title) between 1 and 90),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.dojikko_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.dojikko_threads(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null check (char_length(content) between 1 and 12000),
  model text,
  created_at timestamptz not null default now()
);

create index if not exists dojikko_threads_owner_updated_idx
  on public.dojikko_threads(user_id, updated_at desc);
create index if not exists dojikko_messages_thread_created_idx
  on public.dojikko_messages(thread_id, created_at asc);
create index if not exists dojikko_messages_owner_idx
  on public.dojikko_messages(user_id, created_at desc);

alter table public.dojikko_threads enable row level security;
alter table public.dojikko_messages enable row level security;

revoke all on table public.dojikko_threads from anon;
revoke all on table public.dojikko_messages from anon, authenticated;
grant select, insert, update, delete on table public.dojikko_threads to authenticated;
grant select on table public.dojikko_messages to authenticated;
grant all on table public.dojikko_threads to service_role;
grant all on table public.dojikko_messages to service_role;

-- Anonymous Auth users are in the authenticated role, but can see only their own threads.
drop policy if exists dojikko_threads_select_own on public.dojikko_threads;
create policy dojikko_threads_select_own on public.dojikko_threads
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists dojikko_threads_insert_own on public.dojikko_threads;
create policy dojikko_threads_insert_own on public.dojikko_threads
  for insert to authenticated with check (user_id = (select auth.uid()));

drop policy if exists dojikko_threads_update_own on public.dojikko_threads;
create policy dojikko_threads_update_own on public.dojikko_threads
  for update to authenticated using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists dojikko_threads_delete_own on public.dojikko_threads;
create policy dojikko_threads_delete_own on public.dojikko_threads
  for delete to authenticated using (user_id = (select auth.uid()));

-- Сообщения читает только владелец диалога. Добавлять ответы assistant можно только Edge Function
-- с серверным service_role; браузер не получает INSERT/UPDATE/DELETE для этой таблицы.
drop policy if exists dojikko_messages_select_own on public.dojikko_messages;
create policy dojikko_messages_select_own on public.dojikko_messages
  for select to authenticated using (user_id = (select auth.uid()));

-- Rate limit per anonymous account: up to 12 requests per rolling minute bucket.
create table if not exists public.dojikko_rate_limits (
  user_id uuid primary key references auth.users(id) on delete cascade,
  window_start timestamptz not null,
  request_count integer not null default 0 check (request_count >= 0)
);
alter table public.dojikko_rate_limits enable row level security;
revoke all on table public.dojikko_rate_limits from anon, authenticated;
grant all on table public.dojikko_rate_limits to service_role;

create or replace function public.dojikko_consume_rate_limit(p_user_id uuid, p_limit integer default 12)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_window timestamptz := pg_catalog.date_trunc('minute', pg_catalog.now());
  v_count integer;
begin
  insert into public.dojikko_rate_limits (user_id, window_start, request_count)
  values (p_user_id, v_window, 1)
  on conflict (user_id) do update
    set request_count = case
          when public.dojikko_rate_limits.window_start = excluded.window_start
            then public.dojikko_rate_limits.request_count + 1
          else 1
        end,
        window_start = excluded.window_start
  returning request_count into v_count;
  return v_count <= greatest(1, least(coalesce(p_limit, 12), 30));
end;
$$;
revoke all on function public.dojikko_consume_rate_limit(uuid, integer) from public, anon, authenticated;
grant execute on function public.dojikko_consume_rate_limit(uuid, integer) to service_role;

-- Add new assistant messages to Realtime if the default publication is present.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'dojikko_messages'
     ) then
    execute 'alter publication supabase_realtime add table public.dojikko_messages';
  end if;
end;
$$;
