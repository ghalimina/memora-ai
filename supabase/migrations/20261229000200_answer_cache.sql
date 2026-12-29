-- Reuse answers to repeated questions. Needs the base schema (20261229000100).
alter table public.workspaces add column content_version bigint not null default 0;

create table public.answer_cache (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  key text not null,
  answer jsonb not null,
  created_at timestamptz not null default now(),
  primary key (workspace_id, key)
);

-- Server only: no policies, so neither the app nor an AI assistant can read it.
alter table public.answer_cache enable row level security;
revoke all on public.answer_cache from public, anon, authenticated;

-- Any change to content removes the workspace's saved answers, which may quote what was just deleted.
create function public.content_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
declare ids uuid[];
begin
  if tg_op = 'INSERT' then
    select array_agg(distinct workspace_id) into ids from new_rows;
  elsif tg_op = 'DELETE' then
    select array_agg(distinct workspace_id) into ids from old_rows;
  else
    select array_agg(distinct workspace_id) into ids
    from (select workspace_id from new_rows union select workspace_id from old_rows) c;
  end if;
  if ids is not null then
    update public.workspaces set content_version = content_version + 1 where id = any (ids);
    delete from public.answer_cache where workspace_id = any (ids);
  end if;
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array['sessions', 'segments', 'summaries', 'decisions', 'tasks'] loop
    execute format('create trigger content_inserted after insert on public.%I referencing new table as new_rows for each statement execute function public.content_changed()', t);
    execute format('create trigger content_updated after update on public.%I referencing new table as new_rows old table as old_rows for each statement execute function public.content_changed()', t);
    execute format('create trigger content_deleted after delete on public.%I referencing old table as old_rows for each statement execute function public.content_changed()', t);
  end loop;
end $$;

create function public.get_cached_answer(p_workspace uuid, p_key text)
returns table (version bigint, answer jsonb)
language sql stable security definer set search_path = '' as $$
  select w.content_version, c.answer
  from public.workspaces w
  left join public.answer_cache c on c.workspace_id = w.id and c.key = p_key
  where w.id = p_workspace
$$;

-- Saves only if nothing changed since the search started. The lock makes a concurrent change wait.
create function public.save_cached_answer(p_workspace uuid, p_key text, p_version bigint, p_answer jsonb)
returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.workspaces where id = p_workspace and content_version = p_version for share;
  if not found then return false; end if;
  insert into public.answer_cache (workspace_id, key, answer) values (p_workspace, p_key, p_answer)
  on conflict (workspace_id, key) do update set answer = excluded.answer, created_at = now();
  return true;
end $$;

revoke all on function public.content_changed() from public, anon, authenticated;
revoke all on function public.get_cached_answer(uuid, text) from public, anon, authenticated;
revoke all on function public.save_cached_answer(uuid, text, bigint, jsonb) from public, anon, authenticated;
grant execute on function public.get_cached_answer(uuid, text) to service_role;
grant execute on function public.save_cached_answer(uuid, text, bigint, jsonb) to service_role;
