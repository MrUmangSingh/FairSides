# Fairsides

Fair teams for pickup football. Players rate themselves, a host creates a match of any size,
and the app splits the squad into two balanced teams.

Built in phases from `docs/football_team_balancer_plan.md`.

## Run it

```bash
npm install
npm run dev         # http://localhost:3000
npm test            # balancing, odd-player modes, pins, rotation, formation, training and coach tests
npm run db:migrate  # apply supabase/migrations to the database
npm run db:test     # check the database's access rules (runs in a rolled-back transaction, about 3 minutes)
npm run db:test:training  # the same for training and the coach (about 20 seconds)
```

## Accounts and shared matches (Supabase)

`.env.local` (not committed) holds:

```
NEXT_PUBLIC_SUPABASE_URL=...
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=...
SUPABASE_DB_PASSWORD=...     # only used by the two db scripts
SUPABASE_DB_HOST=...         # session pooler host, e.g. aws-1-ap-southeast-2.pooler.supabase.com
```

With the first two set, profiles and matches live in Supabase and update live for everyone.
Without them (or with `NEXT_PUBLIC_FAIRSIDES_LOCAL=1`) the app keeps everything in the
browser's localStorage, which is handy for demos.

Sign-in methods are read from the Supabase project. Turn them on in the dashboard under
Authentication → Sign In / Providers:

- **Anonymous sign-ins**: one switch; gives the "Continue as a guest" button.
- **Google**: needs an OAuth client ID and secret from Google Cloud; add
  `http://localhost:3000` and the deployed URL under Authentication → URL Configuration.
- **Email link** is on by default, but Supabase's built-in mail only delivers to the project's
  own team members and is rate-limited, so it is for testing only.

## The coach's chat (GPT-4.1 on Azure)

The training plan at `/coach` needs no settings. The chat under it needs three more, in
`.env.local` and on Vercel. Without all three, or in local mode, the chat isn't shown.

```
AZURE_OPENAI_ENDPOINT=https://<your-resource>.openai.azure.com
AZURE_OPENAI_API_KEY=...       # server only; never sent to the browser
AZURE_OPENAI_DEPLOYMENT=...    # the deployment's name, not the model's
```

They are read when the site is built, so redeploy after changing them. GPT-4.1 mini works too, for
less money and with rougher answers. Azure retires both on 14 April 2027. Before then, deploy another model and change `AZURE_OPENAI_DEPLOYMENT`.

## Where things are

| Path | What |
|---|---|
| `src/lib/domain/` | Pure logic: ratings, the balancing algorithm, odd-player modes, best swap, sub rotation, formations |
| `src/lib/store.ts` | The data layer the screens use: state, actions, and background saving |
| `src/lib/cloud.ts` | Profiles, matches and sign-in through Supabase |
| `src/lib/training-store.ts` | Training setup and finished sessions, kept apart from the main store |
| `src/lib/coach-prompt.ts` | What the coach is told, what it accepts, and how its replies are read |
| `src/app/api/coach/` | The chat endpoint: checks the sign-in and the daily limit, then streams from Azure |
| `src/components/` | 3D pitch, team editor (drag and drop), rating panel, balance meter, player card |
| `src/app/` | Screens: landing, profile, matches, create match, match page |
| `supabase/migrations/` | Database schema, access rules and the sample players |
| `scripts/` | `migrate.mjs` and the database tests |

## Phase status

- **Phase 1 (done):** profile, create/join/leave with any team size, waitlist with auto-promotion,
  live place counter, balancing (hill climbing, 200 restarts), host Generate / Shuffle / Lock,
  accounts and shared matches through Supabase.
- **Phase 2 (done):** host rating adjustments (logged for the host; players see which ratings the host changed),
  drag-and-drop and tap-to-swap team editing, pins that survive a shuffle, suggest-best-swap,
  the list of host changes, odd-player modes (rolling sub, uneven teams, joker), sub rotation
  schedule, remove a player.
- **Brought forward from Phase 3 (done):** dark cinematic design, 3D hero with a scroll-driven
  camera, 3D ground for the team view (joker on the centre spot, subs on the touchline), player
  card with a radar chart and a PNG export from the profile page.
- **Referee (added on request, not in the plan):** one player per match can volunteer to referee
  instead of playing (a squad member gives up their place; the host always plays). The referee
  view at `/matches/<id>/referee` has a match clock, the score, goals with or without a named
  scorer, yellow and red cards (a second yellow sends the player off), and a list of events to
  correct mistakes. Everyone sees the live score, scorers and cards on the match page. Only the
  referee can record or remove them; see `supabase/migrations/0003_referee.sql`.
- **Editing a match (done):** the host's Edit match panel changes the size (players per side and
  total places) while the teams are open, and the name, venue, kick-off, length, fee and who can
  join at any time. Fewer places send the latest to join to the front of the waitlist (never the host);
  more places move the waitlist up. Each change is listed in the host changes.
- **Host ratings (added on request):** a rating the host sets in a match is saved as that host's
  rating for the player. When the player joins another match the same host runs, they start on
  it instead of their profile rating. Only that host can see or change it (`host_ratings`,
  `supabase/migrations/0004_host_ratings.sql`), so other hosts' matches are unaffected and the
  player can't undo it. "Only this match" keeps a change to one match; "Use their own" forgets
  the saved rating. After locking the teams the host can still rate how people played; that only
  sets how they start next time, and the match keeps the ratings its teams were picked on.
  `npm run db:test -- --pending` tries unapplied migrations inside the rolled-back test. The live app
  can be kept waiting while that runs, so use the shorter `db:test:training` where it covers the change.
- **Full time (done):** the referee or the host ends a match once its teams are locked and it has
  kicked off. The score starts from the goals recorded and can go up for any that were missed, but
  not below them. Ending stops the clock and fixes the goals and cards; the match page then shows
  the result, and the match list shows the score. Either of them can correct the score or reopen
  the match, and both are listed in the host changes. The database only allows this through
  `finish_match` and `reopen_match` (`supabase/migrations/0006_full_time.sql`).
- **Changing teams after goals (done):** a goal counts for the side it was recorded for. If the host
  unlocks the teams and someone who has scored ends up on the other side, locking asks whether to
  keep the score (they switched during the match) or move the goals with their scorers (the teams
  were wrong). Moving goes through `move_goals` and is listed in the host changes
  (`supabase/migrations/0007_teams_goals_and_clock.sql`).
- **The clock needs a referee:** it stops, keeping its time, when the referee steps down, the host
  removes them, or the match is cancelled. The next referee can resume it.
- **Cancelled matches:** they stay in the match list, marked as cancelled, for the people who were in
  them until the match's time has passed.
- **Coach (added on request):** `/coach` turns a player's card into a weekly training plan. It ranks
  skills by how much they count for the position and how much room is left, then fills each session
  with a warm-up, drills, strength work and a cool-down that suit the time, place and company the
  player picked (`src/lib/domain/training.ts`, `drills.ts`). Drills play in 3D
  (`drill-scenes.ts` holds who runs where). Finished sessions are saved to the account and keep the
  drills they were done with. The chat allows 20 messages a day for each player and 300 for the whole
  site, counted by `use_coach` in the database (`supabase/migrations/0008_training.sql`). The
  player's name, email and id are never sent to Azure.
- **Host changes are for the host:** the app shows the list to the host only. The plan had players
  seeing it too.
- **Not done from the plan's Phase 2 list:** dragging players in the 3D view (the editor below it
  does the moving), transferring the host role.
- **Next, Phase 4:** advanced mode, peer ratings, Verified badge, reliability score.

## Where the code departs from the plan

- **Uneven teams (plan §6.3).** The plan says "bigger team's total + bonus = smaller team's
  total". A normal squad can't satisfy that: it needs the best six to outscore the other seven.
  The code keeps the plan's idea that an extra body is worth about 60% of an average player
  (scaled by team size) and marks the bigger team's totals down by the other 40%, which gives
  the intended result: the bigger team is weaker per player. See `EXTRA_PLAYER_FACTOR` in
  `src/lib/domain/balance.ts`.
- **Rolling subs (plan §7.5).** Each sub is attached to one team's bench so nobody changes
  sides mid-match; with an odd number of subs the spare goes to the team with less stamina.
- **Balancing runs in the host's browser**, not on the server. The database only accepts team
  changes from the host, so players can't tamper, but a host could bypass the algorithm (they
  are allowed to edit teams by hand anyway).
- **Private matches** are only listed to the host, the squad and the referee; the database hides
  them from everyone else (`supabase/migrations/0005_private_matches_and_stats.sql`). Anyone with
  the link can still open one, through the `match_by_link` function. They get no live updates until
  they join, so their page asks again every 30 seconds.
- **Played matches** move to the "Past" filter at full time. If nobody ends one, it moves there two
  hours after its last minute, going by the kick-off time and length, and the host can still add
  the final score.
