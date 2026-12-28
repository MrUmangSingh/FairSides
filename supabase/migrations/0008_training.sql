-- Training: each player's setup and the sessions they have done, plus a daily allowance for
-- the coach chat. Only the player can see their own; hosts and other players can't.
--
-- The app works without these tables (the plan is worked out in the browser), so it can be
-- deployed before or after this is applied. Until then nothing about training is saved.

-- ---------------------------------------------------------------- tables

create table public.training_prefs (
  player_id uuid primary key references public.players on delete cascade,
  days smallint not null check (days between 2 and 5),
  minutes smallint not null check (minutes in (20, 30, 45, 60)),
  place text not null check (place in ('home', 'park', 'pitch')),
  partner boolean not null default false,
  updated_at timestamptz not null default now()
);

-- One row per session done. The drills are kept with it, because the plan they came from
-- changes with the player's card.
create table public.training_sessions (
  player_id uuid not null references public.players on delete cascade,
  week date not null check (extract(isodow from week) = 1),   -- its Monday
  slot smallint not null check (slot between 0 and 6),
  title text not null check (char_length(title) between 1 and 40),
  minutes smallint not null check (minutes between 1 and 120),
  blocks jsonb not null                                       -- [{ id, minutes }]
    check (case when jsonb_typeof(blocks) = 'array' then jsonb_array_length(blocks) <= 12 else false end),
  done_at timestamptz not null default now(),
  primary key (player_id, week, slot)
);

-- Messages sent to the coach. Counted per sign-in, not per player, and never handed out.
create table public.coach_usage (
  user_id uuid not null references auth.users on delete cascade,
  day date not null,
  used integer not null default 0,
  primary key (user_id, day)
);
create index coach_usage_day on public.coach_usage (day);

-- ---------------------------------------------------------------- the coach's allowance

-- Counts one message, unless the player or the whole site has had enough for today (UTC).
-- Returns { ok, left } or { ok: false, why: 'player' | 'site' }. A refused message isn't
-- counted, so nobody can use up everyone's allowance by calling this over and over.
create function public.use_coach() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  per_player constant integer := 20;
  per_site constant integer := 300;
  today constant date := (now() at time zone 'utc')::date;
  mine integer;
begin
  if my_player_id() is null then raise exception 'Create a profile first'; end if;
  -- One at a time, or two messages sent together could both take the last place.
  perform pg_advisory_xact_lock(hashtext('use_coach'));
  select used into mine from coach_usage where user_id = auth.uid() and day = today;
  mine := coalesce(mine, 0);
  if mine >= per_player then return jsonb_build_object('ok', false, 'why', 'player'); end if;
  if (select coalesce(sum(used), 0) from coach_usage where day = today) >= per_site then
    return jsonb_build_object('ok', false, 'why', 'site');
  end if;
  insert into coach_usage (user_id, day, used) values (auth.uid(), today, 1)
    on conflict (user_id, day) do update set used = coach_usage.used + 1;
  return jsonb_build_object('ok', true, 'left', per_player - mine - 1);
end $$;
revoke execute on function public.use_coach() from public, anon;
grant execute on function public.use_coach() to authenticated;

-- ---------------------------------------------------------------- row level security

alter table public.training_prefs enable row level security;
alter table public.training_sessions enable row level security;
alter table public.coach_usage enable row level security;

revoke all on public.training_prefs, public.training_sessions, public.coach_usage from anon, authenticated;
grant select, insert, update, delete on public.training_prefs, public.training_sessions to authenticated;

create policy "your own training setup" on public.training_prefs for all to authenticated
  using (player_id = (select my_player_id())) with check (player_id = (select my_player_id()));
create policy "your own training sessions" on public.training_sessions for all to authenticated
  using (player_id = (select my_player_id())) with check (player_id = (select my_player_id()));
-- coach_usage has no policy and no grants: only use_coach() touches it.
