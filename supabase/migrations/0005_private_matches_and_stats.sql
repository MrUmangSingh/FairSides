-- 1. Private matches are only listed to the people in them. Until now the app hid them but
--    the database handed them to anyone who asked. The link still opens one for anybody.
-- 2. Player stats are checked, so one broken profile can't upset everyone's teams.
--
-- Deploy the app before applying this: older versions can't open a private match by link
-- once these rules are in place.

-- ---------------------------------------------------------------- who sees a match

-- Reads the squad without its own access rules, which would otherwise ask this question again.
create function public.in_squad(m uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from match_participants where match_id = m and player_id = my_player_id())
$$;
grant execute on function public.in_squad(uuid) to anon, authenticated;

drop policy "matches are readable" on public.matches;
create policy "public matches, and private ones you are in" on public.matches for select
  using (visibility = 'public'
         or host_id = (select my_player_id())
         or referee_id = (select my_player_id())
         or in_squad(id));

-- Everything hanging off a match is as visible as the match: the inner select follows the
-- policy above. Left open, these tables would give away the ids of private matches, and an
-- id is all the link has. (match_teams already asks the matches table.)
drop policy "squads are readable" on public.match_participants;
create policy "squads are as visible as their match" on public.match_participants for select
  using (match_id in (select id from public.matches));

drop policy "the log is public" on public.match_log;
create policy "the log is as visible as its match" on public.match_log for select
  using (match_id in (select id from public.matches));

drop policy "events are public" on public.match_events;
create policy "events are as visible as their match" on public.match_events for select
  using (match_id in (select id from public.matches));

-- What the link opens: one match for whoever knows its id, member or not, signed in or not.
-- Draft teams stay with the host, and the invite code and host's log are left out.
create function public.match_by_link(m uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'match', to_jsonb(mt) - 'invite_code',
    'participants', coalesce((select jsonb_agg(to_jsonb(p)) from match_participants p where p.match_id = m), '[]'::jsonb),
    'teams', case when mt.status in ('locked', 'completed')
                  then (select to_jsonb(t) from match_teams t where t.match_id = m) end,
    'events', coalesce((select jsonb_agg(to_jsonb(e) order by e.at) from match_events e where e.match_id = m), '[]'::jsonb))
    from matches mt
   where mt.id = m
$$;
revoke execute on function public.match_by_link(uuid) from public;
grant execute on function public.match_by_link(uuid) to anon, authenticated;

-- ---------------------------------------------------------------- live updates

-- Live updates skip the access rules for deleted rows and send their primary key to every
-- listener. For the squad that key includes the match id, so somebody leaving a private
-- match would announce it. Squad changes now show up as a change to the match instead,
-- which does follow the rules.
alter table public.matches add column touched_at timestamptz not null default now();

create function public.touch_match() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update matches set touched_at = clock_timestamp() where id = coalesce(new.match_id, old.match_id);
  return null;
end $$;
revoke execute on function public.touch_match() from public, anon, authenticated;

create trigger squad_touches_match after insert or update or delete on public.match_participants
  for each row execute function public.touch_match();

alter publication supabase_realtime drop table public.match_participants;

-- ---------------------------------------------------------------- stats

-- All six stats present, each a number from 1 to 99.
create function public.valid_stats(s jsonb) returns boolean
language sql immutable as $$
  select coalesce(bool_and(case when jsonb_typeof(s->k) = 'number' then (s->>k)::numeric between 1 and 99 else false end), false)
    from unnest(array['pace', 'stamina', 'shooting', 'passing', 'dribbling', 'defending']) k
$$;

-- If a stored row breaks the rule this stops here, and the whole migration is rolled back.
alter table public.players add constraint players_stats_valid check (valid_stats(stats));
alter table public.host_ratings add constraint host_ratings_stats_valid check (valid_stats(stats));
