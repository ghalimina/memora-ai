-- Steps of processing a session. Edge Functions call these with the service role, after verifying the user's token.
-- Each step checks membership itself, can be repeated safely, and changes everything or nothing.

create function private.require_member(p_user uuid, p_workspace uuid) returns void
language plpgsql stable set search_path = '' as $$
begin
  if not exists (select 1 from public.workspace_members where user_id = p_user and workspace_id = p_workspace) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
end $$;

-- Adds to today's usage only if it stays within the limits. Negative amounts give usage back.
create function public.use_quota(p_user uuid, p_audio_seconds integer, p_questions integer, p_max_audio integer, p_max_questions integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare today date := (now() at time zone 'utc')::date; -- the AI quota resets at 00:00 UTC
begin
  insert into public.usage_daily (user_id, day) values (p_user, today) on conflict do nothing;
  update public.usage_daily set
    audio_seconds = greatest(audio_seconds + p_audio_seconds, 0), questions = greatest(questions + p_questions, 0)
  where user_id = p_user and day = today
    and (p_audio_seconds <= 0 or audio_seconds + p_audio_seconds <= p_max_audio)
    and (p_questions <= 0 or questions + p_questions <= p_max_questions);
  return found;
end $$;

-- state: claimed (go ahead), done (already transcribed) or busy (another request is on it)
create function public.claim_chunk(p_user uuid, p_session uuid, p_chunk integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.sessions; c public.session_chunks;
begin
  select * into s from public.sessions where id = p_session;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  perform private.require_member(p_user, s.workspace_id);
  if not exists (select 1 from public.consents where user_id = p_user and kind = 'processing') then
    raise exception 'consent_required' using errcode = 'P0001';
  end if;
  select * into c from public.session_chunks where session_id = p_session and chunk_index = p_chunk for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  if c.status = 'done' then return jsonb_build_object('state', 'done'); end if;
  if c.status = 'working' and c.claimed_at > now() - interval '4 minutes' then return jsonb_build_object('state', 'busy'); end if;
  update public.session_chunks set status = 'working', claimed_at = now() where session_id = p_session and chunk_index = p_chunk;
  update public.sessions set status = 'transcribing', failed_step = null where id = p_session;
  return jsonb_build_object('state', 'claimed', 'path', c.path, 'ranges', c.ranges, 'language', s.language, 'keep_audio', s.keep_audio);
end $$;

create function public.save_transcript(p_session uuid, p_chunk integer, p_segments jsonb, p_language text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.segments where session_id = p_session and chunk_index = p_chunk;
  insert into public.segments (session_id, workspace_id, chunk_index, ordinal, start_ms, end_ms, text)
  select s.id, s.workspace_id, p_chunk, x.n - 1, (x.v ->> 'start_ms')::integer, (x.v ->> 'end_ms')::integer, x.v ->> 'text'
  from public.sessions s cross join jsonb_array_elements(p_segments) with ordinality x (v, n) where s.id = p_session;
  update public.session_chunks set status = 'done' where session_id = p_session and chunk_index = p_chunk;
  update public.sessions set language = coalesce(language, p_language) where id = p_session;
end $$;

create function public.mark_audio_deleted(p_session uuid, p_chunk integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.session_chunks set audio_deleted_at = now() where session_id = p_session and chunk_index = p_chunk;
  update public.sessions s set audio_deleted_at = now() where s.id = p_session
    and s.chunk_count = (select count(*) from public.session_chunks c where c.session_id = s.id and c.audio_deleted_at is not null);
end $$;

-- p_quota: the free allowance ran out, so the session waits. Otherwise the step failed and can be retried.
create function public.fail_step(p_session uuid, p_step text, p_quota boolean, p_chunk integer default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_chunk is not null then
    update public.session_chunks set status = 'pending', claimed_at = null
    where session_id = p_session and chunk_index = p_chunk and status = 'working';
  end if;
  update public.sessions set status = case when p_quota then 'quota_waiting' else 'failed' end, failed_step = p_step where id = p_session;
end $$;

-- p_status is null when only reading
create function public.load_session(p_user uuid, p_session uuid, p_status text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.sessions; done integer;
begin
  select * into s from public.sessions where id = p_session;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  perform private.require_member(p_user, s.workspace_id);
  select count(*) into done from public.session_chunks where session_id = p_session and status = 'done';
  if done < s.chunk_count or s.chunk_count = 0 then raise exception 'transcript_not_ready' using errcode = 'P0001'; end if;
  update public.sessions set status = p_status, failed_step = null where id = p_session;
  return jsonb_build_object('workspace_id', s.workspace_id, 'title', s.title, 'started_at', s.started_at, 'time_zone', s.time_zone,
    'language', s.language, 'analyzed', exists (select 1 from public.summaries where session_id = p_session),
    'segments', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'start_ms', g.start_ms, 'text', g.text) order by g.chunk_index, g.ordinal)
      from public.segments g where g.session_id = p_session), '[]'));
end $$;

create function private.ids(j jsonb) returns uuid[]
language sql immutable set search_path = '' as $$ select array(select jsonb_array_elements_text(j)::uuid) $$;

create function public.save_analysis(p_session uuid, p_result jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.sessions;
begin
  select * into strict s from public.sessions where id = p_session for update;
  -- The evidence must really be in this session, whatever the caller sent.
  if exists (
    select 1 from jsonb_path_query(p_result, '$.*[*].segment_ids[*]') e (v)
    where not exists (select 1 from public.segments g where g.id = (e.v #>> '{}')::uuid and g.session_id = p_session)
  ) then raise exception 'evidence_not_in_session'; end if;
  delete from public.tasks where session_id = p_session;
  delete from public.decisions where session_id = p_session;
  insert into public.summaries (session_id, workspace_id, overview, key_points, follow_ups)
  values (p_session, s.workspace_id, p_result ->> 'overview', p_result -> 'key_points', p_result -> 'follow_ups')
  on conflict (session_id) do update set overview = excluded.overview, key_points = excluded.key_points, follow_ups = excluded.follow_ups;
  insert into public.decisions (session_id, workspace_id, text, segment_ids)
  select p_session, s.workspace_id, d ->> 'text', private.ids(d -> 'segment_ids') from jsonb_array_elements(p_result -> 'decisions') d;
  insert into public.tasks (session_id, workspace_id, title, owner_name, due_on, segment_ids)
  select p_session, s.workspace_id, d ->> 'text', d ->> 'owner', (d ->> 'due_on')::date, private.ids(d -> 'segment_ids')
  from jsonb_array_elements(p_result -> 'tasks') d;
  update public.sessions set status = 'indexing', title = case when title = '' then left(p_result ->> 'title', 200) else title end where id = p_session;
end $$;

create function public.save_index(p_session uuid, p_chunks jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.sessions;
begin
  select * into strict s from public.sessions where id = p_session for update;
  delete from public.chunks where session_id = p_session;
  insert into public.chunks (session_id, workspace_id, ordinal, segment_ids, start_ms, content, embedding)
  select p_session, s.workspace_id, x.n - 1, private.ids(x.v -> 'segment_ids'), (x.v ->> 'start_ms')::integer, x.v ->> 'content',
    (x.v ->> 'embedding')::extensions.vector(1024)
  from jsonb_array_elements(p_chunks) with ordinality x (v, n);
  update public.sessions set status = 'ready', failed_step = null where id = p_session;
end $$;

-- Everything that may help answer a question, each item with the sentences behind it.
create function public.ask_context(p_user uuid, p_workspace uuid, p_query text, p_embedding extensions.vector(1024),
  p_tasks boolean, p_decisions boolean, p_latest boolean) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare q tsquery := public.search_query(p_query); items jsonb;
begin
  perform private.require_member(p_user, p_workspace);
  with found as (
    (select 'transcript' as kind, m.session_id, m.content as text, m.segment_ids, m.similarity, m.word_rank > 0 as words, 1 as grp, m.score::float8 as pos
     from public.search_memories(p_query, p_embedding, p_workspace, null, null, 8) m)
    union all
    (select 'task', t.session_id, t.title || coalesce(' | ' || t.owner_name, '') || coalesce(' | due ' || t.due_on, '') || ' | ' || t.status,
       t.segment_ids, null, true, 2, -extract(epoch from coalesce(t.due_on, 'infinity'::date - 1))::float8
     from public.tasks t where t.workspace_id = p_workspace and t.session_id is not null and (t.fts @@ q or (p_tasks and t.status = 'open'))
     order by (t.fts @@ q) desc, t.due_on nulls last limit 12)
    union all
    (select 'decision', d.session_id, d.text, d.segment_ids, null, true, 3, extract(epoch from d.created_at)::float8
     from public.decisions d where d.workspace_id = p_workspace and (d.fts @@ q or p_decisions)
     order by (d.fts @@ q) desc, d.created_at desc limit 8)
    union all
    (select 'key_point', l.session_id, k ->> 'text', private.ids(k -> 'segment_ids'), null, true, 4, 0
     from (select m.session_id, m.key_points from public.summaries m join public.sessions s on s.id = m.session_id
           where m.workspace_id = p_workspace and p_latest order by s.started_at desc limit 1) l, jsonb_array_elements(l.key_points) k)
  )
  select jsonb_agg(jsonb_build_object('kind', f.kind, 'session_id', f.session_id, 'session_title', s.title, 'started_at', s.started_at, 'time_zone', s.time_zone,
    'text', f.text, 'similarity', f.similarity, 'words', f.words, 'segments', (
      select jsonb_agg(jsonb_build_object('id', g.id, 'start_ms', g.start_ms, 'text', g.text) order by g.start_ms)
      from public.segments g where g.id = any (f.segment_ids) and g.workspace_id = p_workspace)) order by f.grp, f.pos desc)
  into items from found f join public.sessions s on s.id = f.session_id;
  return coalesce(items, '[]');
end $$;

create function public.save_chat(p_user uuid, p_workspace uuid, p_question text, p_answer text, p_grounded boolean, p_citations jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_member(p_user, p_workspace);
  insert into public.chat_messages (workspace_id, user_id, role, content, created_at) values (p_workspace, p_user, 'user', p_question, clock_timestamp());
  insert into public.chat_messages (workspace_id, user_id, role, content, grounded, citations, created_at)
  values (p_workspace, p_user, 'assistant', p_answer, p_grounded, p_citations, clock_timestamp());
end $$;

-- Proactive suggestions: plain rules, so nothing here can be invented. The app calls this when it opens.
create function public.refresh_suggestions(p_today date) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_app() then raise exception 'not_allowed' using errcode = '42501'; end if;
  delete from public.suggestions s using public.tasks t
  where s.task_id = t.id and s.status = 'new' and s.workspace_id in (select private.my_workspaces())
    and (t.status = 'done' or t.due_on is null or t.due_on >= p_today);
  insert into public.suggestions (workspace_id, kind, task_id)
  select workspace_id, 'overdue_task', id from public.tasks
  where status = 'open' and due_on < p_today and workspace_id in (select private.my_workspaces())
  on conflict do nothing;
  insert into public.suggestions (workspace_id, kind, decision_id)
  select d.workspace_id, 'decision_without_follow_up', d.id from public.decisions d join public.sessions s on s.id = d.session_id
  where s.started_at < p_today - 2 and d.workspace_id in (select private.my_workspaces())
    and not exists (select 1 from public.tasks t where t.session_id = d.session_id)
  on conflict do nothing;
end $$;

do $$
declare f regprocedure;
begin
  revoke all on function private.require_member(uuid, uuid), private.ids(jsonb) from public;
  grant execute on function private.require_member(uuid, uuid), private.ids(jsonb) to service_role;
  for f in select oid::regprocedure from pg_proc where pronamespace = 'public'::regnamespace and proname in
    ('use_quota', 'claim_chunk', 'save_transcript', 'mark_audio_deleted', 'fail_step', 'load_session', 'save_analysis', 'save_index', 'ask_context', 'save_chat')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
revoke all on function public.refresh_suggestions(date) from public, anon;
grant execute on function public.refresh_suggestions(date) to authenticated;
