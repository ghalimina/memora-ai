-- MEMORA AI base schema. Two rules hold everywhere:
--   1. A user reaches only the workspaces they belong to.
--   2. An AI assistant (an OAuth token, which carries client_id) can only read, and only granted workspaces.
create schema if not exists extensions;
create extension if not exists vector with schema extensions;
create schema private;
grant usage on schema private to authenticated, service_role;

-- ---------- Search text ----------
-- Joins Arabic spelling variants and drops the article, so "العميل" also finds "عميل".
create function public.search_text(t text) returns text
language sql immutable parallel safe set search_path = '' as $$
  select regexp_replace(
    regexp_replace(
      translate(
        regexp_replace(lower(t), '[\u064B-\u065F\u0670\u0640]', '', 'g'),
        'أإآٱىة٠١٢٣٤٥٦٧٨٩', 'اااايه0123456789'),
      '[^[:alnum:]\u0621-\u064A]+', ' ', 'g'),
    '(^| )(وال|فال|بال|كال|لل|ال)([^ ]{3,})', '\1\3', 'g')
$$;

-- ---------- Tables ----------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '' check (length(display_name) <= 100),
  language text not null default 'ar' check (language in ('ar', 'en')),
  created_at timestamptz not null default now()
);

create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('personal', 'business')),
  name text not null check (length(trim(name)) between 1 and 80),
  created_at timestamptz not null default now()
);
create unique index one_personal_workspace on public.workspaces (owner_id) where kind = 'personal';

create table public.workspace_members (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'member')),
  primary key (workspace_id, user_id)
);
create index on public.workspace_members (user_id);

create table public.consents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('processing', 'recording')),
  policy_version text not null,
  session_id uuid,
  created_at timestamptz not null default now()
);
create index on public.consents (user_id, kind);

create table public.sessions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  created_by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null default '' check (length(title) <= 200),
  source text not null check (source in ('recording', 'upload')),
  status text not null default 'recorded' check (status in
    ('recorded', 'uploading', 'transcribing', 'analyzing', 'indexing', 'ready', 'quota_waiting', 'failed')),
  failed_step text,
  language text,
  started_at timestamptz not null default now(),
  time_zone text not null default 'Africa/Cairo', -- so "Thursday" resolves to the right date
  duration_ms integer not null default 0 check (duration_ms >= 0),
  chunk_count integer not null default 0 check (chunk_count between 0 and 200),
  keep_audio boolean not null default false,
  audio_deleted_at timestamptz,
  created_at timestamptz not null default now(),
  unique (id, workspace_id)
);
create index on public.sessions (workspace_id, started_at desc);

-- Every child carries workspace_id, and the double foreign key makes a mismatch impossible.
create table public.session_chunks (
  session_id uuid not null,
  workspace_id uuid not null,
  chunk_index integer not null check (chunk_index between 0 and 199),
  path text not null,
  ranges jsonb not null, -- [{start, end}] in ms of the original recording
  status text not null default 'pending' check (status in ('pending', 'working', 'done', 'failed')),
  claimed_at timestamptz,
  audio_deleted_at timestamptz,
  primary key (session_id, chunk_index),
  foreign key (session_id, workspace_id) references public.sessions (id, workspace_id) on delete cascade
);

create table public.segments (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null,
  workspace_id uuid not null,
  chunk_index integer not null,
  ordinal integer not null,
  start_ms integer not null,
  end_ms integer not null check (end_ms >= start_ms),
  text text not null,
  edited_at timestamptz,
  unique (session_id, chunk_index, ordinal),
  foreign key (session_id, workspace_id) references public.sessions (id, workspace_id) on delete cascade
);

create table public.chunks (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null,
  workspace_id uuid not null,
  ordinal integer not null,
  segment_ids uuid[] not null check (cardinality(segment_ids) > 0),
  start_ms integer not null,
  content text not null,
  embedding extensions.vector(1024),
  fts tsvector generated always as (to_tsvector('simple', public.search_text(content))) stored,
  unique (session_id, ordinal),
  foreign key (session_id, workspace_id) references public.sessions (id, workspace_id) on delete cascade
);
create index on public.chunks (workspace_id);
create index on public.chunks using gin (fts);

create table public.summaries (
  session_id uuid primary key,
  workspace_id uuid not null,
  overview text not null,
  key_points jsonb not null default '[]', -- [{text, segment_ids}]
  follow_ups jsonb not null default '[]', -- [{text, segment_ids}]
  fts tsvector generated always as (to_tsvector('simple',
    public.search_text(overview || ' ' || jsonb_path_query_array(key_points, '$[*].text')::text
      || ' ' || jsonb_path_query_array(follow_ups, '$[*].text')::text))) stored,
  created_at timestamptz not null default now(),
  unique (session_id, workspace_id), -- tells the REST API that a session has one summary, not a list
  foreign key (session_id, workspace_id) references public.sessions (id, workspace_id) on delete cascade
);
create index on public.summaries (workspace_id);

create table public.decisions (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null,
  workspace_id uuid not null,
  text text not null,
  segment_ids uuid[] not null check (cardinality(segment_ids) > 0),
  fts tsvector generated always as (to_tsvector('simple', public.search_text(text))) stored,
  created_at timestamptz not null default now(),
  foreign key (session_id, workspace_id) references public.sessions (id, workspace_id) on delete cascade
);
create index on public.decisions (workspace_id);
create index on public.decisions (session_id);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  session_id uuid,
  title text not null check (length(trim(title)) between 1 and 500),
  owner_name text,
  due_on date,
  status text not null default 'open' check (status in ('open', 'done')),
  segment_ids uuid[] not null default '{}',
  fts tsvector generated always as (to_tsvector('simple',
    public.search_text(title || ' ' || coalesce(owner_name, '')))) stored,
  created_at timestamptz not null default now(),
  -- A task from a conversation must have its source. A task typed by the user has neither.
  check ((session_id is null) = (cardinality(segment_ids) = 0)),
  foreign key (session_id, workspace_id) references public.sessions (id, workspace_id) on delete cascade
);
create index on public.tasks (workspace_id, status, due_on);
create index on public.tasks (session_id);

create table public.suggestions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  kind text not null check (kind in ('overdue_task', 'decision_without_follow_up')),
  task_id uuid references public.tasks (id) on delete cascade,
  decision_id uuid references public.decisions (id) on delete cascade,
  status text not null default 'new' check (status in ('new', 'dismissed', 'done')),
  created_at timestamptz not null default now(),
  check (num_nonnulls(task_id, decision_id) = 1),
  unique nulls not distinct (kind, task_id, decision_id)
);
create index on public.suggestions (workspace_id, status);

create table public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  grounded boolean,
  citations jsonb not null default '[]',
  created_at timestamptz not null default now()
);
create index on public.chat_messages (workspace_id, user_id, created_at);

create table public.mcp_grants (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  client_id text not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  client_name text not null default '',
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  primary key (user_id, client_id, workspace_id)
);

create table public.usage_daily (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  audio_seconds integer not null default 0,
  questions integer not null default 0,
  primary key (user_id, day)
);

create table public.audit_log (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  client_id text,
  client_name text,
  action text not null,
  workspace_ids uuid[] not null default '{}',
  created_at timestamptz not null default now()
);
create index on public.audit_log (user_id, created_at desc);

-- ---------- Who can reach what ----------
create function private.is_app() returns boolean
language sql stable set search_path = '' as $$
  select auth.uid() is not null and (auth.jwt() ->> 'client_id') is null
$$;

create function private.my_workspaces() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select workspace_id from public.workspace_members where user_id = auth.uid()
$$;

-- What the current token may read: everything of the user's in the app, only granted workspaces for an assistant.
create function private.readable_workspaces() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.workspace_id from public.workspace_members m
  where m.user_id = auth.uid()
    and ((auth.jwt() ->> 'client_id') is null or exists (
      select 1 from public.mcp_grants g
      where g.user_id = m.user_id and g.workspace_id = m.workspace_id
        and g.client_id = auth.jwt() ->> 'client_id' and g.revoked_at is null))
$$;

revoke all on all functions in schema private from public;
grant execute on all functions in schema private to authenticated, service_role;

-- Start from nothing, then open only what each table needs.
revoke all on all tables in schema public from public, anon, authenticated;
revoke all on all sequences in schema public from public, anon, authenticated;
grant all on all tables in schema public to service_role;
grant usage on all sequences in schema public to service_role;

do $$
declare t text;
begin
  foreach t in array array['profiles', 'workspaces', 'workspace_members', 'consents', 'sessions', 'session_chunks',
    'segments', 'chunks', 'summaries', 'decisions', 'tasks', 'suggestions', 'chat_messages', 'mcp_grants',
    'usage_daily', 'audit_log'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('grant select on public.%I to authenticated', t);
    -- Restrictive: these hold even if a later policy is too generous.
    execute format('create policy ai_never_inserts on public.%I as restrictive for insert to authenticated with check ((select private.is_app()))', t);
    execute format('create policy ai_never_updates on public.%I as restrictive for update to authenticated using ((select private.is_app()))', t);
    execute format('create policy ai_never_deletes on public.%I as restrictive for delete to authenticated using ((select private.is_app()))', t);
  end loop;

  -- Content an assistant may read, if its workspace was granted.
  foreach t in array array['sessions', 'segments', 'chunks', 'summaries', 'decisions', 'tasks'] loop
    execute format('create policy read on public.%I for select to authenticated using (workspace_id in (select private.readable_workspaces()))', t);
  end loop;
  -- Content only the app reads.
  foreach t in array array['session_chunks', 'suggestions', 'workspace_members'] loop
    execute format('create policy read on public.%I for select to authenticated using ((select private.is_app()) and workspace_id in (select private.my_workspaces()))', t);
  end loop;
  -- Rows that belong to one person.
  foreach t in array array['consents', 'chat_messages', 'mcp_grants', 'usage_daily', 'audit_log'] loop
    execute format('create policy read on public.%I for select to authenticated using ((select private.is_app()) and user_id = (select auth.uid()))', t);
  end loop;
end $$;

create policy read on public.profiles for select to authenticated using ((select private.is_app()) and id = (select auth.uid()));
create policy edit on public.profiles for update to authenticated using (id = (select auth.uid()));
grant update (display_name, language) on public.profiles to authenticated;

-- owner_id is checked too, because the membership row is only added after the insert returns.
create policy read on public.workspaces for select to authenticated
  using (id in (select private.readable_workspaces()) or ((select private.is_app()) and owner_id = (select auth.uid())));
create policy add on public.workspaces for insert to authenticated with check (owner_id = (select auth.uid()) and kind = 'business');
create policy edit on public.workspaces for update to authenticated using (owner_id = (select auth.uid()));
create policy remove on public.workspaces for delete to authenticated using (owner_id = (select auth.uid()) and kind = 'business');
grant insert (name, kind), update (name), delete on public.workspaces to authenticated;

create policy add on public.consents for insert to authenticated with check (user_id = (select auth.uid()));
grant insert (kind, policy_version, session_id) on public.consents to authenticated;

create policy add on public.sessions for insert to authenticated
  with check (created_by = (select auth.uid()) and workspace_id in (select private.my_workspaces()));
create policy edit on public.sessions for update to authenticated using (workspace_id in (select private.my_workspaces()));
create policy remove on public.sessions for delete to authenticated using (workspace_id in (select private.my_workspaces()));
grant insert (id, workspace_id, title, source, language, started_at, time_zone, duration_ms, chunk_count, keep_audio),
  update (title), delete on public.sessions to authenticated;

-- A chunk's file must sit in the uploader's own folder, under its session.
create policy add on public.session_chunks for insert to authenticated with check (
  workspace_id in (select private.my_workspaces())
  and path like (select auth.uid())::text || '/' || session_id::text || '/%' and path not like '%..%');
grant insert (session_id, workspace_id, chunk_index, path, ranges) on public.session_chunks to authenticated;

create policy edit on public.segments for update to authenticated using (workspace_id in (select private.my_workspaces()));
grant update (text, edited_at) on public.segments to authenticated;

create policy remove on public.decisions for delete to authenticated using (workspace_id in (select private.my_workspaces()));
grant delete on public.decisions to authenticated;

create policy add on public.tasks for insert to authenticated with check (workspace_id in (select private.my_workspaces()));
create policy edit on public.tasks for update to authenticated using (workspace_id in (select private.my_workspaces()));
create policy remove on public.tasks for delete to authenticated using (workspace_id in (select private.my_workspaces()));
grant insert (workspace_id, title, owner_name, due_on), update (title, owner_name, due_on, status), delete on public.tasks to authenticated;

create policy edit on public.suggestions for update to authenticated using (workspace_id in (select private.my_workspaces()));
grant update (status) on public.suggestions to authenticated;

create policy remove on public.chat_messages for delete to authenticated using (user_id = (select auth.uid()));
grant delete on public.chat_messages to authenticated;

create policy add on public.mcp_grants for insert to authenticated
  with check (user_id = (select auth.uid()) and workspace_id in (select private.my_workspaces()));
create policy edit on public.mcp_grants for update to authenticated using (user_id = (select auth.uid()));
grant insert (client_id, workspace_id, client_name), update (revoked_at, granted_at, client_name) on public.mcp_grants to authenticated;

-- ---------- New users and workspaces ----------
create function private.on_user_created() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name, language) values (
    new.id, left(coalesce(new.raw_user_meta_data ->> 'display_name', ''), 100),
    case when new.raw_user_meta_data ->> 'language' = 'en' then 'en' else 'ar' end);
  insert into public.workspaces (owner_id, kind, name) values (new.id, 'personal', 'Personal');
  return new;
end $$;
create trigger on_user_created after insert on auth.users for each row execute function private.on_user_created();

create function private.on_workspace_created() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.workspace_members (workspace_id, user_id, role) values (new.id, new.owner_id, 'owner');
  return new;
end $$;
create trigger on_workspace_created after insert on public.workspaces for each row execute function private.on_workspace_created();
revoke all on function private.on_user_created(), private.on_workspace_created() from public, authenticated;

-- ---------- Search ----------
-- Any word may match, except words that say nothing about the topic. Ranking decides the rest.
create function public.search_query(q text) returns tsquery
language sql immutable parallel safe set search_path = '' as $$
  select coalesce(string_agg(quote_literal(w), ' | '), '')::tsquery
  from (select distinct w from unnest(tsvector_to_array(to_tsvector('simple', public.search_text(q)))) w
    where length(w) > 1 and w <> all (array[
      'ايه','اي','مين','فين','امتي','ليه','ازاي','كام','كم','هل','ما','ماذا','متي','اين','كيف','لماذا','من','في','علي','عن','الي','مع',
      'انا','احنا','انت','هو','هي','هم','ده','دي','دول','هذا','هذه','ذلك','اللي','التي','الذي','كان','كانت','يكون','عليه','عليها','عليا','ليه',
      'قال','قالت','قالوا','قلنا','اتقال','او','ثم','لو','بس','كل','اخر','قولي','عايز','يا','و',
      'what','who','when','where','why','how','which','is','are','was','were','do','does','did','the','an','of','in','on','at','to','for',
      'and','or','with','about','we','you','he','she','they','it','my','our','me','his','her','their','this','that','there','have','has','had',
      'say','said','tell','can','could','should','would','will','be','been'])) words
$$;

-- The date where the conversation happened. The zone comes from the phone, so it may be unknown here.
create function private.local_day(p_at timestamptz, p_zone text) returns date
language plpgsql stable set search_path = '' as $$
begin
  return (p_at at time zone p_zone)::date;
exception when invalid_parameter_value then
  return (p_at at time zone 'UTC')::date;
end $$;
revoke all on function private.local_day(timestamptz, text) from public;
grant execute on function private.local_day(timestamptz, text) to authenticated, service_role;

-- p_from and p_to are local dates, both included.
-- Runs with the caller's rights, so row security filters it for the app and for assistants alike.
create function public.search_memories(
  p_query text, p_embedding extensions.vector(1024) default null, p_workspace uuid default null,
  p_from date default null, p_to date default null, p_limit integer default 10)
returns table (chunk_id uuid, session_id uuid, workspace_id uuid, session_title text, started_at timestamptz,
  segment_ids uuid[], start_ms integer, content text, similarity double precision, word_rank real, score double precision, time_zone text)
language sql stable security invoker set search_path = '' as $$
  with q as (select public.search_query(p_query) as words),
  pool as (
    select c.*, s.title, s.started_at as at, s.time_zone as tz,
      1 - (c.embedding operator(extensions.<=>) p_embedding) as sim,
      case when c.fts @@ q.words then ts_rank_cd(c.fts, q.words, 1) end as wr
    from public.chunks c join public.sessions s on s.id = c.session_id cross join q
    where (p_workspace is null or c.workspace_id = p_workspace)
      and (p_from is null or private.local_day(s.started_at, s.time_zone) >= p_from) and (p_to is null or private.local_day(s.started_at, s.time_zone) <= p_to)
  ),
  ranked as (
    select pool.*,
      case when sim is not null then row_number() over (order by sim desc nulls last) end as sim_pos,
      case when wr is not null then row_number() over (order by wr desc nulls last) end as word_pos
    from pool where sim is not null or wr is not null
  )
  select id, session_id, workspace_id, title, at, segment_ids, start_ms, content, sim, coalesce(wr, 0),
    coalesce(1.0 / (60 + sim_pos), 0)::double precision + coalesce(1.0 / (60 + word_pos), 0)::double precision as rrf, tz
  from ranked order by rrf desc, at desc limit least(greatest(p_limit, 1), 50)
$$;

revoke all on function public.search_text(text), public.search_query(text),
  public.search_memories(text, extensions.vector, uuid, date, date, integer) from public, anon;
grant execute on function public.search_text(text), public.search_query(text),
  public.search_memories(text, extensions.vector, uuid, date, date, integer) to authenticated, service_role;

-- ---------- Audio files ----------
insert into storage.buckets (id, name, public, file_size_limit) values ('audio', 'audio', false, 26214400);

-- Each user reaches only their own folder. Deleting needs select as well.
create policy audio_add on storage.objects for insert to authenticated with check (
  bucket_id = 'audio' and (select private.is_app()) and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy audio_remove on storage.objects for delete to authenticated using (
  bucket_id = 'audio' and (select private.is_app()) and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy audio_find_own on storage.objects for select to authenticated using (
  bucket_id = 'audio' and (select private.is_app()) and (storage.foldername(name))[1] = (select auth.uid())::text);
