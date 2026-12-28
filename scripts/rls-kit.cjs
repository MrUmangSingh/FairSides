// Shared by the database tests: pretend users inside one transaction that is always rolled back.
const fs = require("fs");
const root = require("path").join(__dirname, "..");
const pg = require(root + "/node_modules/pg");

const env = Object.fromEntries(
  fs.readFileSync(root + "/.env.local", "utf8").split(/\r?\n/).filter((l) => l && !l.startsWith("#") && l.includes("="))
    .map((l) => { const i = l.indexOf("="); return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^(['"])(.*)\1$/, "$2")]; }),
);
const ref = new URL(env.NEXT_PUBLIC_SUPABASE_URL).hostname.split(".")[0];
const stats = JSON.stringify({ pace: 60, stamina: 60, shooting: 60, passing: 60, dribbling: 60, defending: 60 });

/**
 * Runs `body` inside a transaction, rolls it back and reports. `users` are the pretend
 * sign-ins to create. With --pending on the command line, migrations that aren't applied yet
 * are run inside the transaction first. Creating tables locks the ones they refer to until the
 * rollback, so keep a test that is run with --pending short: the live app waits meanwhile.
 */
exports.testDatabase = async (users, body) => {
  let pass = 0, failN = 0;
  const c = new pg.Client({ host: env.SUPABASE_DB_HOST, user: `postgres.${ref}`, password: env.SUPABASE_DB_PASSWORD, database: "postgres", port: 5432, ssl: { rejectUnauthorized: false } });
  await c.connect();
  // Every query is a trip to the server, so things that go together are sent together.
  const as = (uid) => {
    const claims = JSON.stringify(uid ? { sub: uid, role: "authenticated" } : { role: "anon" });
    return c.query(`reset role; set local role ${uid ? "authenticated" : "anon"}; select set_config('request.jwt.claims', ${c.escapeLiteral(claims)}, true)`);
  };
  let n = 0, open = "";
  // Runs a statement behind a savepoint so a refused one doesn't end the test.
  const run = async (sql, params) => {
    const sp = "s" + ++n;
    const mark = `${open ? `release savepoint ${open}; ` : ""}savepoint ${sp}`;
    open = sp;
    try {
      if (params) await c.query(mark);
      const res = await (params ? c.query(sql, params) : c.query(`${mark}; ${sql}`));
      const r = Array.isArray(res) ? res[res.length - 1] : res;
      return { ok: true, rows: r.rows, count: r.rowCount };
    } catch (e) { await c.query("rollback to savepoint " + sp); return { ok: false, error: e.message }; }
  };
  const expect = (label, cond, detail) => { cond ? pass++ : failN++; console.log(`${cond ? "ok  " : "FAIL"} ${label}${cond ? "" : "  -> " + JSON.stringify(detail)}`); };
  const player = (id, owner, name) => [`insert into players (id, owner, name, stats, primary_pos, foot, playstyle) values ($1,$2,$3,$4,'MID','right','balanced')`, [id, owner, name, stats]];

  const emails = users.map((id) => `rls-${id.slice(0, 8)}@example.invalid`);
  const began = Date.now();
  await c.query("begin");
  try {
    if (process.argv.includes("--pending")) {
      // Give up rather than queue for a lock with the live app waiting behind.
      await c.query("set local lock_timeout = '5s'");
      const dir = root + "/supabase/migrations";
      const done = new Set((await c.query("select name from public._migrations")).rows.map((x) => x.name));
      for (const name of fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
        if (done.has(name)) continue;
        await c.query(fs.readFileSync(dir + "/" + name, "utf8"));
        console.log(`(trying ${name} inside the test; it is rolled back with everything else)`);
      }
    }
    await c.query(`insert into auth.users (id, aud, role, email) select id, 'authenticated', 'authenticated', email from unnest($1::uuid[], $2::text[]) t(id, email)`, [users, emails]);
    await body({ c, as, run, expect, player, stats });
  } finally {
    await c.query("rollback");
    const left = await c.query("select (select count(*) from auth.users where email like 'rls-%@example.invalid')::int u, (select count(*) from public.players where owner = any($1::uuid[]))::int p", [users]);
    console.log(`\n${pass} passed, ${failN} failed in ${Math.round((Date.now() - began) / 1000)}s. Left behind: ${left.rows[0].u} test users, ${left.rows[0].p} test players.`);
    await c.end();
  }
  if (failN) process.exitCode = 1;
};
exports.main = (users, body) => exports.testDatabase(users, body).catch((e) => { console.error("crashed:", e.message); process.exit(1); });
