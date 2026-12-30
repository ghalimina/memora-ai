-- Optional second transcript by email. The user turns it on, and a small script in the user's own Gmail sends each part of a
-- recording to the assistant's address and brings the reply back. Nothing waits for it: the normal transcript is saved first.
alter table public.consents drop constraint consents_kind_check;
alter table public.consents add constraint consents_kind_check check (kind in ('processing', 'recording', 'instinct'));

create table public.instinct_links (
  user_id uuid primary key references auth.users (id) on delete cascade,
  key_hash text not null unique, -- the key itself is shown once and never stored
  created_at timestamptz not null default now(),
  last_seen_at timestamptz -- when the Gmail script last called
);

-- waiting: to be sent. sent: a reply may come. saved: the text was replaced, notes still to be written again.
-- answered: finished. unused: a reply came but was not used. expired: never sent.
create table public.instinct_mail (
  session_id uuid not null,
  chunk_index integer not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  state text not null default 'waiting' check (state in ('waiting', 'sent', 'saved', 'answered', 'unused', 'expired')),
  reason text,
  created_at timestamptz not null default now(),
  changed_at timestamptz not null default now(),
  primary key (session_id, chunk_index),
  foreign key (session_id, chunk_index) references public.session_chunks (session_id, chunk_index) on delete cascade
);
create index on public.instinct_mail (user_id, state);

alter table public.instinct_links enable row level security;
alter table public.instinct_mail enable row level security;
revoke all on public.instinct_links, public.instinct_mail from public, anon, authenticated;
grant all on public.instinct_links, public.instinct_mail to service_role;
grant select (user_id, created_at, last_seen_at) on public.instinct_links to authenticated;
grant select on public.instinct_mail to authenticated;
create policy read on public.instinct_links for select to authenticated using ((select private.is_app()) and user_id = (select auth.uid()));
create policy read on public.instinct_mail for select to authenticated using ((select private.is_app()) and user_id = (select auth.uid()));

-- Turns it on, records the agreement, and gives a new key. An older key stops working.
create function public.instinct_connect(p_policy_version text) returns text
language plpgsql security definer set search_path = '' as $$
declare k text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if not private.is_app() then raise exception 'not_allowed' using errcode = '42501'; end if;
  insert into public.consents (user_id, kind, policy_version) values (auth.uid(), 'instinct', p_policy_version);
  insert into public.instinct_links (user_id, key_hash) values (auth.uid(), encode(sha256(convert_to(k, 'UTF8')), 'hex'))
  on conflict (user_id) do update set key_hash = excluded.key_hash, created_at = now(), last_seen_at = null;
  return k;
end $$;

create function public.instinct_disconnect() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_app() then raise exception 'not_allowed' using errcode = '42501'; end if;
  delete from public.instinct_links where user_id = auth.uid();
end $$;

-- Whose key this is. Null for a wrong key.
create function public.instinct_user(p_key_hash text) returns uuid
language sql security definer set search_path = '' as $$
  update public.instinct_links set last_seen_at = now() where key_hash = p_key_hash returning user_id
$$;

-- True when this part's audio has to stay a little longer, until the script has sent it.
-- A script that has not called for 20 minutes is treated as gone, so the audio is deleted as usual.
create function public.instinct_queue(p_user uuid, p_session uuid, p_chunk integer) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.instinct_mail (session_id, chunk_index, user_id)
  select p_session, p_chunk, l.user_id from public.instinct_links l where l.user_id = p_user and l.last_seen_at > now() - interval '20 minutes'
  on conflict do nothing;
  return found;
end $$;

-- p_old: only parts that waited too long, or whose owner turned this off.
create function public.instinct_waiting(p_user uuid, p_old boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('session_id', m.session_id, 'chunk', m.chunk_index, 'path', c.path, 'keep_audio', s.keep_audio) order by m.created_at, m.chunk_index), '[]')
  from public.instinct_mail m join public.session_chunks c using (session_id, chunk_index) join public.sessions s on s.id = m.session_id
  where m.user_id = p_user and m.state = 'waiting' and p_old = (m.created_at < now() - interval '6 hours'
    or not exists (select 1 from public.instinct_links l where l.user_id = p_user))
$$;

create function public.instinct_mark(p_user uuid, p_session uuid, p_chunk integer, p_from text, p_to text, p_reason text default null) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update public.instinct_mail set state = p_to, reason = p_reason, changed_at = now()
  where user_id = p_user and session_id = p_session and chunk_index = p_chunk and state = p_from;
  return found;
end $$;

-- What a reply is compared with. Null when this part is not the user's.
create function public.instinct_part(p_user uuid, p_session uuid, p_chunk integer) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('state', m.state, 'path', c.path, 'ranges', c.ranges, 'keep_audio', s.keep_audio, 'status', s.status, 'segments',
    coalesce((select jsonb_agg(jsonb_build_object('start_ms', g.start_ms, 'end_ms', g.end_ms, 'text', g.text, 'speaker', g.speaker) order by g.ordinal)
      from public.segments g where g.session_id = p_session and g.chunk_index = p_chunk), '[]'))
  from public.instinct_mail m join public.session_chunks c using (session_id, chunk_index) join public.sessions s on s.id = m.session_id
  where m.user_id = p_user and m.session_id = p_session and m.chunk_index = p_chunk
$$;

-- Replaces one part's text. Answers saved, busy (the session is still being processed) or edited (the user already worked on it).
create function public.instinct_save(p_user uuid, p_session uuid, p_chunk integer, p_segments jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare s public.sessions;
begin
  select * into s from public.sessions where id = p_session for update;
  if s.status is distinct from 'ready' or not exists (select 1 from public.instinct_mail
    where user_id = p_user and session_id = p_session and chunk_index = p_chunk and state = 'sent') then return 'busy'; end if;
  -- Writing the notes again would undo what the user corrected or finished.
  if exists (select 1 from public.segments where session_id = p_session and edited_at is not null)
    or exists (select 1 from public.tasks where session_id = p_session and status = 'done') then
    update public.instinct_mail set state = 'unused', reason = 'edited', changed_at = now() where session_id = p_session and chunk_index = p_chunk;
    return 'edited';
  end if;
  delete from public.segments where session_id = p_session and chunk_index = p_chunk;
  insert into public.segments (session_id, workspace_id, chunk_index, ordinal, start_ms, end_ms, text, speaker)
  select p_session, s.workspace_id, p_chunk, x.n - 1, (x.v ->> 'start_ms')::integer, (x.v ->> 'end_ms')::integer, x.v ->> 'text', (x.v ->> 'speaker')::smallint
  from jsonb_array_elements(p_segments) with ordinality x (v, n);
  update public.sessions set status = 'analyzing' where id = p_session;
  update public.instinct_mail set state = 'saved', changed_at = now() where session_id = p_session and chunk_index = p_chunk;
  return 'saved';
end $$;

-- Sessions whose new text has no notes yet, because the last try stopped in the middle.
create function public.instinct_unfinished(p_user uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('session_id', session_id, 'chunk', chunk_index)), '[]') from public.instinct_mail
  where user_id = p_user and state = 'saved' and changed_at < now() - interval '4 minutes'
$$;

do $$
declare f regprocedure;
begin
  for f in select oid::regprocedure from pg_proc where pronamespace = 'public'::regnamespace and proname like 'instinct\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to %s', f, case when f::text ~ 'instinct_(dis)?connect\(' then 'authenticated' else 'service_role' end);
  end loop;
end $$;
