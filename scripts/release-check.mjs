// Release check (D-45). The only thing that writes .release-check/passed.json, which the release gate hook
// (~/.claude/hooks/release_gate.py) requires before any deploy or remote migration. Model: Agam's scripts/release-check.mjs.
// It runs every suite in this repo in order and stops at the first failure: the twin's Workers tests, typecheck, the
// Python suites (which read the twin test report just written), the pack's own checks (Code-node tests, pack check, the
// end-to-end run in a throwaway n8n, which needs Docker), the features check, then the twin's screen tests (design
// tokens, and the browser tests with axe, which are the checks on what a visitor would notice) against a local
// `wrangler dev` this script starts and stops. The tree must be clean before and after, so the proof names the commit that passed.
// Run from the repo root:  npm run check:release
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";

const run = (cmd, args, opts = {}) => spawnSync(cmd, args, { stdio: "inherit", shell: false, ...opts });
const out = (cmd, args) => spawnSync(cmd, args, { encoding: "utf8" }).stdout.trim();
const fail = (msg) => { console.error(`\nRelease check FAILED: ${msg} Nothing may be released.`); process.exit(1); };

rmSync(".release-check", { recursive: true, force: true });
if (out("git", ["status", "--porcelain"])) {
  console.error("Release check: commit or stash your changes first; the proof must name a clean commit.");
  process.exit(1);
}
const head = out("git", ["rev-parse", "HEAD"]);

const steps = [
  ["twin Workers tests (writes reports/twin-tests.json)", "npm", ["--prefix", "twin", "run", "test:report"]],
  ["twin typecheck", "npm", ["--prefix", "twin", "run", "typecheck"]],
  ["pack check", "python3", ["scripts/pack_check.py"]],
  ["pack Code-node tests", "node", ["pack/tools/test_code.mjs"]],
  ["pack end to end, throwaway n8n (needs Docker)", "python3", ["pack/tools/e2e/e2e_check.py"]],
  ["Python suites", "python3", ["-m", "unittest", "discover", "-s", "tests"]],
  ["features check", "python3", ["scripts/features_check.py"]],
];
for (const [label, cmd, args] of steps) {
  console.log(`\nRelease check: ${label}: ${cmd} ${args.join(" ")}`);
  if (run(cmd, args).status !== 0) fail(`${label}.`);
}

// Screen tests: a local twin with the fake model and fake bot check (local development flags only; never in the deployed config).
// --infer-origin-from-routes false: with the pinned custom-domain route, wrangler dev would otherwise show the Worker the route's host, and the fake bot check (localhost only) would refuse every lead.
const PORT = "8787";
if (spawnSync("lsof", ["-ti", `tcp:${PORT}`], { encoding: "utf8" }).stdout.trim()) fail(`port ${PORT} is already in use; stop that program first.`);
console.log("\nRelease check: twin screen tests: starting a local twin");
if (run("npx", ["wrangler", "d1", "migrations", "apply", "tallpine-lead-twin", "--local"], { cwd: "twin" }).status !== 0) fail("local migrations.");
const dev = spawn("npx", ["wrangler", "dev", "--port", PORT, "--infer-origin-from-routes", "false",
  "--var", "CHAT_PROVIDER:fake", "--var", "CHAT_MODEL:fake:primary", "--var", "CHAT_STANDBY_MODEL:fake:standby",
  "--var", "TURNSTILE_MODE:fake", "--var", "VISITOR_KEY_SECRET:dev-secret", "--var", "VISITOR_DAILY_LIMIT:1000"],
  { cwd: "twin", stdio: "ignore", detached: true });
const stop = () => { try { process.kill(-dev.pid, "SIGTERM"); } catch { /* already gone */ } };
process.on("exit", stop);
let up = false;
for (let i = 0; i < 60 && !up; i++) {
  await new Promise((r) => setTimeout(r, 1000));
  try { up = (await fetch(`http://localhost:${PORT}/`)).ok; } catch { /* not yet */ }
}
if (!up) { stop(); fail("the local twin did not start within 60 seconds."); }
const screens = run("node", ["--test", "e2e/"], { cwd: "twin" });
stop();
if (screens.status !== 0) fail("twin screen tests (design tokens and browser tests).");

if (out("git", ["status", "--porcelain"]) || out("git", ["rev-parse", "HEAD"]) !== head) {
  console.error("Release check: the tree or commit changed while checking. Run it again.");
  process.exit(1);
}
mkdirSync(".release-check", { recursive: true });
writeFileSync(".release-check/passed.json", JSON.stringify({ head, at: new Date().toISOString() }, null, 2) + "\n");
console.log(`\nRelease check passed on ${head.slice(0, 7)}. Release commands are open for 12 hours on this commit.`);
