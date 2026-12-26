-- Full time: the referee or the host ends a match and its final score is kept with it.
--
-- Apply this before deploying the app that uses it. Older versions of the app never end a
-- match, so nothing changes for them.

-- ---------------------------------------------------------------- the result

alter table public.matches
  add column score_a smallint check (score_a between 0 and 99),
  add column score_b smallint check (score_b between 0 and 99);

-- A match is completed exactly when it has a final score. Hosts can write `status` but not the
-- score (columns added after 0003 aren't writable by default), so this also means nobody can
-- end or reopen a match except through the functions below.
alter table public.matches add constraint matches_completed_with_score check (
  (status = 'completed') = (score_a is not null)
  and (score_a is null) = (score_b is null)
);

-- ---------------------------------------------------------------- functions

-- Ends the match with this score, or corrects the score of one that has ended.
create function public.finish_match(m uuid, a integer, b integer) returns void
language plpgsql security definer set search_path = public as $$
declare
  me uuid := my_player_id();
  mt matches;
  by_ref boolean;
  goals_a integer;
  goals_b integer;
  score text := format('Yellow bibs %s, Pink bibs %s', a, b);
begin
  select * into mt from matches where id = m for update;
  if not found or me is null or (me is distinct from mt.host_id and me is distinct from mt.referee_id) then
    raise exception 'Only the referee or the host can end the match';
  end if;
  if mt.status not in ('locked', 'completed') then
    raise exception 'The teams have to be locked before the match can end';
  end if;
  if a is null or b is null or a not between 0 and 99 or b not between 0 and 99 then
    raise exception 'Each side''s score is a number from 0 to 99';
  end if;
  -- More goals than were recorded is fine (the referee may have missed some); fewer would
  -- contradict the list of scorers.
  select count(*) filter (where side = 'a'), count(*) filter (where side = 'b')
    into goals_a, goals_b
    from match_events where match_id = m and kind = 'goal';
  if a < goals_a or b < goals_b then
    raise exception 'The goals recorded so far make it %–%, so the score can''t be lower than that', goals_a, goals_b;
  end if;
  if mt.status = 'completed' and mt.score_a = a and mt.score_b = b then return; end if;

  update matches
     set status = 'completed', score_a = a, score_b = b,
         clock = jsonb_build_object(
           'running', false,
           'elapsed', (mt.clock->>'elapsed')::numeric
                      + case when (mt.clock->>'running')::boolean and mt.clock->>'since' is not null
                             then greatest(0, floor(extract(epoch from clock_timestamp()) * 1000) - (mt.clock->>'since')::numeric)
                             else 0 end,
           'since', null)
   where id = m;

  by_ref := me is not distinct from mt.referee_id;
  insert into match_log (match_id, action, detail) values (m, 'result',
    case when mt.status = 'completed'
         then case when by_ref then 'The referee changed the final score to ' else 'Changed the final score to ' end
         else case when by_ref then 'The referee called full time: ' else 'Called full time: ' end
    end || score);
end $$;

-- Undoes full time: the teams are locked again and the score is open.
create function public.reopen_match(m uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  me uuid := my_player_id();
  mt matches;
begin
  select * into mt from matches where id = m for update;
  if not found or me is null or (me is distinct from mt.host_id and me is distinct from mt.referee_id) then
    raise exception 'Only the referee or the host can reopen the match';
  end if;
  if mt.status <> 'completed' then return; end if;
  update matches set status = 'locked', score_a = null, score_b = null where id = m;
  insert into match_log (match_id, action, detail) values (m, 'result',
    case when me is not distinct from mt.referee_id then 'The referee reopened the match' else 'Reopened the match' end);
end $$;

-- Same as 0003, except the clock stays stopped once the match has ended.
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
  update matches
     set clock = jsonb_build_object('running', c->'running', 'elapsed', c->'elapsed',
                                    'since', coalesce(c->'since', 'null'::jsonb))
   where id = m and status <> 'completed';
  if not found then raise exception 'The match has ended. Reopen it to use the clock'; end if;
end $$;

revoke execute on function public.finish_match(uuid, integer, integer), public.reopen_match(uuid) from public, anon;
grant execute on function public.finish_match(uuid, integer, integer), public.reopen_match(uuid) to authenticated;

-- ---------------------------------------------------------------- goals and cards

-- Goals and cards are fixed at full time, so the score and the scorers can't drift apart.
-- Taking the lock makes a goal sent at the same moment wait for finish_match, then see its result.
create function public.events_until_full_time() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  st text;
begin
  select status into st from matches where id = coalesce(new.match_id, old.match_id) for share;
  if st = 'completed' then
    raise exception 'The match has ended. Reopen it to change the goals and cards';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
revoke execute on function public.events_until_full_time() from public, anon, authenticated;

create trigger events_until_full_time before insert or delete on public.match_events
  for each row execute function public.events_until_full_time();
