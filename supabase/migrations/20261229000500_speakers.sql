-- Who said each sentence. The phone compares the voices and saves only these numbers, never anything about a voice.
alter table public.segments add column speaker smallint check (speaker between 1 and 100);
-- {"1": "Salma"}: the names the user gave
alter table public.sessions add column speaker_names jsonb not null default '{}'
  check (jsonb_typeof(speaker_names) = 'object' and length(speaker_names::text) <= 5000);
grant update (speaker) on public.segments to authenticated;
grant update (speaker_names) on public.sessions to authenticated;

-- Runs with the user's own rights, so row security decides, and an AI assistant can change nothing.
create function public.set_speakers(p_session uuid, p_segments uuid[], p_speakers smallint[]) returns void
language sql security invoker set search_path = '' as $$
  update public.segments g set speaker = x.speaker
  from unnest(p_segments, p_speakers) x (id, speaker) where g.id = x.id and g.session_id = p_session
$$;
revoke all on function public.set_speakers(uuid, uuid[], smallint[]) from public, anon;
grant execute on function public.set_speakers(uuid, uuid[], smallint[]) to authenticated;

-- The same as before, with the speaker of each sentence.
create or replace function public.fetch_session(p_session uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object('session_id', s.id, 'workspace_id', s.workspace_id, 'title', s.title, 'started_at', s.started_at, 'time_zone', s.time_zone,
    'duration_ms', s.duration_ms, 'status', s.status, 'audio_deleted_at', s.audio_deleted_at,
    'summary', (select jsonb_build_object('overview', u.overview, 'key_points', jsonb_path_query_array(u.key_points, '$[*].text'),
      'follow_ups', jsonb_path_query_array(u.follow_ups, '$[*].text')) from public.summaries u where u.session_id = s.id),
    'decisions', coalesce((select jsonb_agg(d.text order by d.created_at) from public.decisions d where d.session_id = s.id), '[]'),
    'tasks', coalesce((select jsonb_agg(jsonb_build_object('title', t.title, 'owner', t.owner_name, 'due_on', t.due_on, 'status', t.status)
      order by t.due_on nulls last) from public.tasks t where t.session_id = s.id), '[]'),
    'transcript', coalesce((select jsonb_agg(jsonb_build_object('start_ms', g.start_ms, 'text', g.text,
      'speaker', coalesce(s.speaker_names ->> g.speaker::text, 'Speaker ' || g.speaker)) order by g.chunk_index, g.ordinal)
      from public.segments g where g.session_id = s.id), '[]'))
  from public.sessions s where s.id = p_session
$$;
