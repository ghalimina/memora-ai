-- What an AI assistant can call. All of it runs with the assistant's own token, so row security decides what it sees.
create function public.shared_workspaces() returns table (id uuid, name text, kind text)
language sql stable security invoker set search_path = '' as $$
  select id, name, kind from public.workspaces order by kind desc, name
$$;

create function public.search_summaries(p_query text, p_embedding extensions.vector(1024) default null, p_workspace uuid default null,
  p_from date default null, p_to date default null, p_limit integer default 10)
returns table (session_id uuid, workspace_id uuid, title text, started_at timestamptz, overview text, key_points jsonb, follow_ups jsonb, decisions jsonb, time_zone text)
language sql stable security invoker set search_path = '' as $$
  with q as (select public.search_query(p_query) as words),
  similar_ones as (
    select m.session_id, max(m.similarity) as sim from public.search_memories(p_query, p_embedding, p_workspace, p_from, p_to, 30) m
    where m.similarity >= 0.45 group by 1
  )
  select s.id, s.workspace_id, s.title, s.started_at, u.overview,
    jsonb_path_query_array(u.key_points, '$[*].text'), jsonb_path_query_array(u.follow_ups, '$[*].text'),
    coalesce((select jsonb_agg(d.text order by d.created_at) from public.decisions d where d.session_id = s.id), '[]'), s.time_zone
  from public.summaries u join public.sessions s on s.id = u.session_id cross join q left join similar_ones n on n.session_id = s.id
  where (p_workspace is null or s.workspace_id = p_workspace)
    and (p_from is null or private.local_day(s.started_at, s.time_zone) >= p_from) and (p_to is null or private.local_day(s.started_at, s.time_zone) <= p_to)
    and (trim(p_query) = '' or u.fts @@ q.words or n.sim is not null
      or to_tsvector('simple', public.search_text(s.title)) @@ q.words
      or exists (select 1 from public.decisions d where d.session_id = s.id and d.fts @@ q.words))
  order by case when trim(p_query) = '' then 0 else ts_rank_cd(u.fts, q.words, 1) + coalesce(n.sim, 0) end desc, s.started_at desc
  limit least(greatest(p_limit, 1), 25)
$$;

create function public.search_todos(p_query text default '', p_status text default 'open', p_assignee text default '', p_workspace uuid default null,
  p_due_before date default null, p_limit integer default 20)
returns table (task_id uuid, workspace_id uuid, title text, owner_name text, due_on date, status text, session_id uuid, session_title text,
  started_at timestamptz, quote text, time_zone text)
language sql stable security invoker set search_path = '' as $$
  select t.id, t.workspace_id, t.title, t.owner_name, t.due_on, t.status, t.session_id, s.title, s.started_at,
    (select string_agg(g.text, ' ' order by g.start_ms) from public.segments g where g.id = any (t.segment_ids)), s.time_zone
  from public.tasks t left join public.sessions s on s.id = t.session_id
  where (p_status = 'all' or t.status = p_status) and (p_workspace is null or t.workspace_id = p_workspace)
    and (trim(p_query) = '' or t.fts @@ public.search_query(p_query))
    and (trim(p_assignee) = '' or strpos(public.search_text(t.owner_name), trim(public.search_text(p_assignee))) > 0)
    and (p_due_before is null or t.due_on < p_due_before)
  order by t.due_on nulls last, t.created_at desc limit least(greatest(p_limit, 1), 50)
$$;

create function public.fetch_session(p_session uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object('session_id', s.id, 'workspace_id', s.workspace_id, 'title', s.title, 'started_at', s.started_at, 'time_zone', s.time_zone,
    'duration_ms', s.duration_ms, 'status', s.status, 'audio_deleted_at', s.audio_deleted_at,
    'summary', (select jsonb_build_object('overview', u.overview, 'key_points', jsonb_path_query_array(u.key_points, '$[*].text'),
      'follow_ups', jsonb_path_query_array(u.follow_ups, '$[*].text')) from public.summaries u where u.session_id = s.id),
    'decisions', coalesce((select jsonb_agg(d.text order by d.created_at) from public.decisions d where d.session_id = s.id), '[]'),
    'tasks', coalesce((select jsonb_agg(jsonb_build_object('title', t.title, 'owner', t.owner_name, 'due_on', t.due_on, 'status', t.status)
      order by t.due_on nulls last) from public.tasks t where t.session_id = s.id), '[]'),
    'transcript', coalesce((select jsonb_agg(jsonb_build_object('start_ms', g.start_ms, 'text', g.text) order by g.chunk_index, g.ordinal)
      from public.segments g where g.session_id = s.id), '[]'))
  from public.sessions s where s.id = p_session
$$;

-- Written by the server, because an assistant cannot write anything itself.
create function public.log_ai_access(p_user uuid, p_client text, p_action text, p_workspaces uuid[]) returns void
language sql security definer set search_path = '' as $$
  insert into public.audit_log (user_id, client_id, client_name, action, workspace_ids)
  values (p_user, p_client, (select max(client_name) from public.mcp_grants where user_id = p_user and client_id = p_client), p_action, p_workspaces)
$$;

do $$
declare f regprocedure;
begin
  for f in select oid::regprocedure from pg_proc where pronamespace = 'public'::regnamespace
    and proname in ('shared_workspaces', 'search_summaries', 'search_todos', 'fetch_session', 'log_ai_access') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to %s', f, case when f::text like '%log_ai_access%' then 'service_role' else 'authenticated' end);
  end loop;
end $$;

-- The consent page and the app set an assistant's access in one step: exactly these workspaces, nothing else.
create function public.set_ai_access(p_client text, p_name text, p_workspaces uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_app() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if length(p_client) not between 1 and 200 then raise exception 'bad_request' using errcode = '22023'; end if;
  if exists (select 1 from unnest(p_workspaces) w where w not in (select private.my_workspaces())) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  update public.mcp_grants set revoked_at = now()
  where user_id = auth.uid() and client_id = p_client and revoked_at is null and workspace_id <> all (p_workspaces);
  insert into public.mcp_grants (user_id, client_id, workspace_id, client_name)
  select auth.uid(), p_client, w, left(coalesce(p_name, ''), 100) from unnest(p_workspaces) w
  on conflict (user_id, client_id, workspace_id) do update set revoked_at = null, client_name = excluded.client_name,
    granted_at = case when mcp_grants.revoked_at is null then mcp_grants.granted_at else now() end;
end $$;
revoke all on function public.set_ai_access(text, text, uuid[]) from public, anon;
grant execute on function public.set_ai_access(text, text, uuid[]) to authenticated;
