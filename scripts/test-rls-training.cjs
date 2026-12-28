// Training and the coach's allowance: who can see and change what. Kept apart from
// test-rls.cjs so it is quick enough to run with --pending (see rls-kit.cjs).
const { main } = require("./rls-kit.cjs");
const U1 = "44444444-4444-4444-8444-444444444444", U2 = "55555555-5555-4555-8555-555555555555", U3 = "66666666-6666-4666-8666-666666666666";
const P1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4", P3 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa6";

main([U1, U2, U3], async ({ c, as, run, expect, player }) => {
  let r, k;
  for (const [id, owner, name] of [[P1, U1, "Trainee"], [P3, U3, "Other"]]) {
    await as(owner);
    r = await run(...player(id, owner, name));
    expect(`${name} creates a profile`, r.ok, r);
  }
  const prefs = (pid, days = 3) => run(`insert into training_prefs (player_id, days, minutes, place) values ($1,$2,30,'park') on conflict (player_id) do update set days = excluded.days`, [pid, days]);
  const session = (pid, week = "2026-12-28", slot = 0, blocks = '[{"id":"cone-weave","minutes":8}]') => run(`insert into training_sessions (player_id, week, slot, title, minutes, blocks) values ($1,$2,$3,'Dribbling',30,$4)`, [pid, week, slot, blocks]);
  await as(U1);
  r = await prefs(P1);
  expect("a player saves their training setup", r.ok, r);
  r = await prefs(P1, 4);
  expect("and changes it", r.ok, r);
  r = await session(P1);
  expect("a player marks a session done", r.ok, r);
  r = await session(P1);
  expect("the same session can't be done twice", !r.ok, r);
  r = await session(P1, "2026-12-29", 1);
  expect("a week has to start on a Monday", !r.ok, r);
  r = await session(P1, "2026-12-28", 2, '{"id":"x"}');
  expect("a session's drills have to be a list", !r.ok, r);
  r = await prefs(P3);
  expect("nobody saves a setup for another player", !r.ok, r);
  r = await session(P3);
  expect("or marks a session done for them", !r.ok, r);
  await as(U3);
  r = await run(`select (select count(*) from training_prefs)::int p, (select count(*) from training_sessions)::int s`);
  expect("another player sees none of it", r.ok && r.rows[0].p === 0 && r.rows[0].s === 0, r);
  r = await run(`delete from training_sessions where player_id=$1`, [P1]);
  expect("or can undo it", r.ok && r.count === 0, r);
  await as(null);
  r = await run(`select * from training_sessions`);
  expect("signed-out visitors can't read training", !r.ok, r);
  r = await run(`select use_coach()`);
  expect("signed-out visitors can't use the coach", !r.ok, r);
  await as(U1);
  r = await run(`delete from training_sessions where player_id=$1`, [P1]);
  expect("a player can undo their own", r.ok && r.count === 1, r);

  const ask = async () => { const x = await run(`select use_coach() u`); return x.ok ? x.rows[0].u : x; };
  k = await ask();
  expect("the first message leaves 19", k.ok === true && k.left === 19, k);
  await run(`select use_coach() from generate_series(1, 18)`);
  k = await ask();
  expect("message 20 is the last", k.ok === true && k.left === 0, k);
  k = await ask();
  expect("message 21 is refused", k.ok === false && k.why === "player", k);
  r = await run(`select * from coach_usage`);
  expect("players can't read the counts", !r.ok, r);
  r = await run(`update coach_usage set used = 0`);
  expect("or reset them", !r.ok, r);
  await c.query("reset role");
  r = await run(`select used from coach_usage where user_id=$1`, [U1]);
  expect("a refused message isn't counted", r.rows?.[0]?.used === 20, r);
  await run(`insert into coach_usage (user_id, day, used) values ($1, (now() at time zone 'utc')::date, 280)`, [U2]);
  await as(U3);
  k = await ask();
  expect("everyone is refused once the site has had its 300", k.ok === false && k.why === "site", k);
});
