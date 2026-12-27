-- Three fixes to matches that change while they're being organised or played:
-- 1. Someone leaving the waitlist no longer clears the host's draft teams.
-- 2. The clock stops when nobody is left to run it, or the match is cancelled.
-- 3. When the teams change after goals were scored, the host can move the goals with their scorers.
--
-- Apply this before deploying the app that uses it. Older versions keep working with it.

-- ---------------------------------------------------------------- leaving

-- Same as 0001, except only a player with a place changes the squad the teams were made from.
create or replace function public.leave_match(m uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  me uuid := my_player_id();
  mt matches;
  was text;
begin
  select * into mt from matches where id = m for update;
  if not found or mt.status <> 'open' then raise exception 'This match is not open'; end if;
  if mt.host_id = me then raise exception 'The host cannot leave their own match'; end if;
  delete from match_participants where match_id = m and player_id = me returning status into was;
  if not found then return; end if;
  update matches set adjustments = adjustments - me::text where id = m;
  if was = 'joined' then
    perform promote_waitlist(m);
    perform squad_changed(m);
  end if;
end $$;

-- ---------------------------------------------------------------- the clock

-- However the referee goes (stepping down, removed by the host, or their profile deleted), and
-- whoever cancels, a running clock stops with its time kept. The next referee can resume it.
create function public.clock_needs_a_referee() returns trigger
language plpgsql set search_path = public as $$
begin
  if (new.clock->>'running')::boolean and (new.referee_id is null or new.status = 'cancelled') then
    new.clock := jsonb_build_object(
      'running', false,
      'elapsed', (new.clock->>'elapsed')::numeric
                 + greatest(0, floor(extract(epoch from clock_timestamp()) * 1000)
                               - coalesce((new.clock->>'since')::numeric, extract(epoch from clock_timestamp()) * 1000)),
      'since', null);
  end if;
  return new;
end $$;
revoke execute on function public.clock_needs_a_referee() from public, anon, authenticated;

create trigger clock_needs_a_referee before update of status, referee_id, clock on public.matches
  for each row execute function public.clock_needs_a_referee();

-- Same as 0006, except a cancelled match has no clock to run either.
create or replace function public.set_match_clock(m uuid, c jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_referee(m) then raise exception 'Only the referee runs the clock'; end if;
  if jsonb_typeof(c->'running') is distinct from 'boolean'
     or jsonb_typeof(c->'elapsed') is distinct from 'number'
     or (c->>'elapsed')::numeric < 0
     or coalesce(jsonb_typeof(c->'since'), 'null') not in ('number', 'null') then
    raise exception 'That clock value is not valid';
  end if;
  if exists (select 1 from matches where id = m and status = 'cancelled') then
    raise exception 'This match was cancelled';
  end if;
  update matches
     set clock = jsonb_build_object('running', c->'running', 'elapsed', c->'elapsed',
                                    'since', coalesce(c->'since', 'null'::jsonb))
   where id = m and status <> 'completed';
  if not found then raise exception 'The match has ended. Reopen it to use the clock'; end if;
end $$;

-- ---------------------------------------------------------------- goals

-- Moves each goal to the side its scorer is on now, for when the teams were wrong as it was
-- recorded. Goals with no scorer named, or by a sub or the joker, stay where they are.
create function public.move_goals(m uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  me uuid := my_player_id();
  mt matches;
  t jsonb;
  moved integer;
  score text;
begin
  select * into mt from matches where id = m for update;
  if not found or me is null or me is distinct from mt.host_id then
    raise exception 'Only the host can move goals';
  end if;
  if mt.status not in ('open', 'locked') then
    raise exception 'Goals can only be moved while the match is on';
  end if;
  select teams into t from match_teams where match_id = m;
  update match_events e
     set side = case when t->'a' ? e.player_id::text then 'a' else 'b' end
   where e.match_id = m and e.kind = 'goal' and e.player_id is not null
     and ((e.side = 'b' and t->'a' ? e.player_id::text) or (e.side = 'a' and t->'b' ? e.player_id::text));
  get diagnostics moved = row_count;
  if moved = 0 then return; end if;
  select format('%s–%s', count(*) filter (where side = 'a'), count(*) filter (where side = 'b'))
    into score from match_events where match_id = m and kind = 'goal';
  insert into match_log (match_id, action, detail) values (m, 'result',
    format('Moved %s with %s, making it %s',
           case when moved = 1 then '1 goal' else moved || ' goals' end,
           case when moved = 1 then 'its scorer' else 'their scorers' end, score));
end $$;
revoke execute on function public.move_goals(uuid) from public, anon;
grant execute on function public.move_goals(uuid) to authenticated;
