// The daily check (SPEC 6.9): ask the live twin's health report, with the check key, which also scores one fixed sample lead from the
// check reserve. Exit 0 only when everything is fine; any problem exits 1 with the reasons, which makes GitHub email Hari.
// Reads DEMO_URL and CHECK_KEY from the environment. Prints named fields only: never the key, never the raw response.
// `--fail-on-purpose` fails at once without calling the demo (to prove GitHub's failure email arrives, SPEC 6.9).
const fail = (lines) => { for (const l of lines) console.error(`daily check: ${l}`); process.exit(1); };

if (process.argv.includes("--fail-on-purpose")) fail(["failing on purpose, to prove the failure email arrives. Nothing is wrong."]);

const base = (process.env.DEMO_URL ?? "").replace(/\/+$/, "");
const key = process.env.CHECK_KEY ?? "";
if (!base || !key) fail(["DEMO_URL or CHECK_KEY is not set, so nothing was checked."]);

let res, report;
try {
  res = await fetch(`${base}/api/health`, { headers: { "x-check-key": key }, signal: AbortSignal.timeout(45_000) });
  report = await res.json().catch(() => null);
} catch (e) {
  fail([`could not reach ${base}/api/health (${e?.cause?.code ?? e?.name ?? "error"}).`]);
}
if (!res.ok) fail([`the health report answered HTTP ${res.status}${report?.database === false ? " (database not reachable)" : ""}.`]);
if (report === null || typeof report !== "object") fail(["the health report was not JSON."]);

const problems = [];
const err = report.last_model_error;
if (report.status !== "ok") problems.push(`status is "${report.status}"${err ? `; last model error: ${err.kind} at ${err.at} on ${err.model}` : ""}.`);
if (report.database === false) problems.push("the database is not reachable.");
if (report.fallback_in_use) problems.push("the standby model is answering instead of the main one.");
if (report.write_ceiling_reached) problems.push(`the write ceiling is reached (${report.writes_today} of ${report.write_ceiling} writes today).`);
const check = report.check;
if (!check) problems.push("the report carries no check result: the check key was not accepted, or the Worker has no CHECK_KEY.");
else if (!check.ok) problems.push(`the sample lead did not score: ${check.error ?? "unknown reason"}.`);

if (problems.length) fail(problems);
console.log(`daily check: ok. Sample lead scored ${check.score} by ${check.model_id}; budget ${report.budget_used} of ${report.budget_cap}; writes ${report.writes_today} of ${report.write_ceiling}; last success ${report.last_success_at}.`);
