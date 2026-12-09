-- FIX: permission denied for table public.peach_chat_messages
-- Run in Supabase Dashboard -> SQL Editor as the project owner.
-- Safe to re-run. Does not delete or modify existing chat messages.

begin;

-- The authenticated role needs access to the public schema and table-level
-- SELECT/DELETE privileges. RLS below still limits rows to the current user.
grant usage on schema public to authenticated;
grant select, delete on table public.peach_chat_messages to authenticated;

alter table public.peach_chat_messages enable row level security;

-- Recreate only this chat's own-row policies. This does not expose other users' rows.
drop policy if exists peach_chat_read_own on public.peach_chat_messages;
create policy peach_chat_read_own
  on public.peach_chat_messages
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists peach_chat_delete_own on public.peach_chat_messages;
create policy peach_chat_delete_own
  on public.peach_chat_messages
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);

commit;

-- Ask PostgREST to refresh its schema/privilege cache.
notify pgrst, 'reload schema';
