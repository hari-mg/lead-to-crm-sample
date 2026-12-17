#!/usr/bin/env python3
"""Run the labelled lead set against a model, by hand, inside the daily Neuron cap.

    python3 eval/run_eval.py --model-id workers-ai:... --base-url URL --model NAME \
        --key-env CF_API_TOKEN --subset 48 --runs 1 --out eval/results/screen-granite

Everyday tests use a fake model (tests/test_eval.py) and spend nothing. A real run
needs a model address and a key in the environment; no key is ever written to disk.
Retry rules (SPEC section 4, step 3): network or 5xx errors, up to 3 tries; an
answer that is not valid JSON or fails validation, 1 more try. HTTP 410 (model
gone) and quota errors are not retried. When the day's cap would be passed, the
run stops and saves its progress; run the same command the next UTC day to resume.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import lib  # noqa: E402


class ModelError(Exception):
    """kind: 'gone' (410), 'quota', 'timeout', 'network' (includes 5xx)."""

    def __init__(self, kind, message=""):
        super().__init__(f"{kind}: {message}")
        self.kind = kind


class OpenAICompatible:
    """One HTTP call to any OpenAI-compatible chat endpoint (the same request the n8n pack makes)."""

    def __init__(self, base_url, model, key=None, timeout=60, reasoning_effort=None):
        self.url = base_url.rstrip("/") + "/chat/completions" if not base_url.rstrip("/").endswith("/chat/completions") else base_url
        self.model, self.key, self.timeout = model, key, timeout
        self.reasoning_effort = reasoning_effort  # "low", "medium" or "high"; sent as reasoning_effort, only when set
        self.id = model

    def chat(self, system, user, max_output_tokens=400, temperature=0):
        payload = {
            "model": self.model,
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
            "max_tokens": max_output_tokens,
            "temperature": temperature,
        }
        if self.reasoning_effort:
            payload["reasoning_effort"] = self.reasoning_effort
        body = json.dumps(payload).encode()
        req = urllib.request.Request(self.url, data=body, headers={"Content-Type": "application/json"})
        if self.key:
            req.add_header("Authorization", f"Bearer {self.key}")
        t0 = time.time()
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as r:
                data = json.load(r)
        except urllib.error.HTTPError as e:
            if e.code == 410:
                raise ModelError("gone", str(e)) from e
            if e.code == 429:
                raise ModelError("quota", str(e)) from e
            raise ModelError("network", f"HTTP {e.code}") from e
        except TimeoutError as e:
            raise ModelError("timeout", "timed out") from e
        except (urllib.error.URLError, OSError) as e:
            raise ModelError("network", str(e)) from e
        usage = data.get("usage") or {}
        return {
            "text": (data.get("choices") or [{}])[0].get("message", {}).get("content") or "",
            "usage": {"inputTokens": usage.get("prompt_tokens", 0), "outputTokens": usage.get("completion_tokens", 0)},
            "latencyMs": int((time.time() - t0) * 1000),
        }


class ClaudeCode:
    """The working model for the eval runs: Claude Sonnet through Hari's own Claude Code on his plan, on this Mac only (control room 2026-12-15, Hari:
    the harness is judged on the best model; Cloudflare's model is the demo). Same pattern as sample 1's `claude-code` adapter (doc-qa SPEC 7.4).
    Never used by the Worker or the pack. `claude -p` with no tools, no settings files, no session and an empty working directory, so nothing from
    this project's files or Hari's own CLAUDE.md reach the model (checked 2026-12-15 by asking the model what it was given: no CLAUDE.md, memory or rules; but Claude Code still adds its standard context block with the signed-in user's email address, the working directory and platform, which cannot be switched off without an API key); the system prompt and the lead go in as given. The child process gets no API key, so
    the plan is used and nothing can bill (extra usage is off on the plan). Cost per call is `total_cost_usd` as Claude Code reports it (list price)."""

    def __init__(self, model="sonnet", runner=subprocess.run, timeout=180, effort=None):
        self.model, self.runner, self.timeout, self.effort = model, runner, timeout, effort
        self.id = f"claude-code:{model}"
        self.cwd = tempfile.mkdtemp(prefix="claude-code-eval-")  # empty on purpose: no CLAUDE.md, no project files

    def command(self, system):
        cmd = ["claude", "-p", "--model", self.model, "--system-prompt", system, "--tools", "", "--setting-sources", "",
               "--output-format", "json", "--no-session-persistence", "--disable-slash-commands"]
        if self.effort:
            cmd += ["--effort", self.effort]
        return cmd

    def chat(self, system, user, max_output_tokens=None, temperature=0):
        # No API key and no cloud-provider switch reaches the child, so Claude Code can only use Hari's plan sign-in and nothing can bill.
        env = {k: v for k, v in os.environ.items() if not (k.startswith(("ANTHROPIC_", "CLAUDE_CODE_USE_", "AWS_BEARER_TOKEN")))}
        t0 = time.time()
        try:
            proc = self.runner(self.command(system), input=user, capture_output=True, text=True, timeout=self.timeout, cwd=self.cwd, env=env)
        except subprocess.TimeoutExpired as e:
            raise ModelError("timeout", "claude timed out") from e
        except OSError as e:
            raise ModelError("network", f"could not run claude: {e}") from e
        try:
            data = json.loads(proc.stdout)
        except (json.JSONDecodeError, TypeError) as e:
            raise ModelError("network", f"claude returned no JSON (exit {proc.returncode}): {(proc.stderr or '')[:200]}") from e
        if data.get("is_error"):
            text = str(data.get("result") or "")
            if data.get("api_error_status") == 429 or any(w in text.lower() for w in ("usage limit", "rate limit", "quota", "limit reached")):
                raise ModelError("quota", text[:200])
            raise ModelError("network", f"claude error {data.get('api_error_status')}: {text[:200]}")
        usage = data.get("usage") or {}
        models = list((data.get("modelUsage") or {}).keys())
        return {
            "text": data.get("result") or "",
            "usage": {"inputTokens": usage.get("input_tokens", 0) + usage.get("cache_creation_input_tokens", 0) + usage.get("cache_read_input_tokens", 0),
                      "outputTokens": usage.get("output_tokens", 0)},
            "cost_usd": data.get("total_cost_usd"),
            "model": models[0] if models else None,
            "latencyMs": int((time.time() - t0) * 1000),
        }


# The live twin asks for this many output tokens (twin/wrangler.jsonc SCORE_MAX_OUTPUT_TOKENS; a test keeps the two equal).
# A model that reasons first (gpt-oss, glm) spends part of it on hidden reasoning, so a smaller number here would fail it in the
# eval but not in production, or the other way round.
MAX_OUTPUT_TOKENS = 1024
# Reasoning effort sent to a gpt-oss model (twin/wrangler.jsonc CHAT_REASONING_EFFORT; a test keeps the two equal). Measured 2026-12-14 on Workers AI:
# gpt-oss-20b at the default "medium" returned no answer for 3 of 48 leads (valid JSON 0.938, bar 0.99); at "low" all 48 were valid.
REASONING_EFFORT = "low"
EFFORT_MODELS = ("gpt-oss",)  # the only family this was tested on; other models get no reasoning_effort unless --reasoning-effort says so


def effort_for(model_name, override=None):
    if override:
        return None if override == "off" else override
    return REASONING_EFFORT if any(m in model_name for m in EFFORT_MODELS) else None


def score_one(model, lead, prompt, price, sleep=time.sleep):
    """Score one lead with the retry rules. Returns a result row (never raises except gone/quota)."""
    user = lib.render_user(prompt["user_template"], lead)
    usage = {"inputTokens": 0, "outputTokens": 0}
    cost, answered_by = None, None
    net_tries, bad_tries, last_error, answer = 0, 0, None, None
    while True:
        try:
            out = model.chat(prompt["system"], user, MAX_OUTPUT_TOKENS, 0)
        except ModelError as e:
            if e.kind in ("gone", "quota"):
                raise
            net_tries += 1
            last_error = str(e)
            if net_tries >= 3:
                break
            sleep(1.0)
            continue
        usage["inputTokens"] += out["usage"]["inputTokens"]
        usage["outputTokens"] += out["usage"]["outputTokens"]
        if out.get("cost_usd") is not None:
            cost = (cost or 0.0) + out["cost_usd"]
        answered_by = out.get("model") or answered_by
        answer, err = lib.parse_answer(out["text"])
        if answer is not None:
            answer = lib.apply_guard(answer, lead)  # the rule outside the model: never Hot for an instruction or spam
            return with_cost({"lead_id": lead["id"], "valid": True, "answer": answer, "usage": usage,
                              "retried": net_tries + bad_tries > 0, "error": None}, cost, answered_by)
        bad_tries += 1
        last_error = err
        if bad_tries >= 2:  # the first answer plus 1 more try
            break
    return with_cost({"lead_id": lead["id"], "valid": False, "answer": None, "usage": usage,
                      "retried": True, "error": last_error}, cost, answered_by)


def with_cost(row, cost, answered_by):
    if cost is not None:
        row["cost_usd"] = cost
    if answered_by:
        row["answered_by"] = answered_by
    return row


def estimate_neurons(prompt, lead, price):
    tokens_in = (len(prompt["system"]) + len(lib.render_user(prompt["user_template"], lead))) / 3.5
    return lib.neurons({"inputTokens": tokens_in, "outputTokens": 250}, price)


def run_eval(model, leads, prompt, runs, ledger, results_path, price, sleep=time.sleep, now=None):
    """Resumable. Returns (results, stopped) where stopped is 'cap', 'gone', 'quota' or None."""
    results_path = Path(results_path)
    results = lib.load_jsonl(results_path) if results_path.exists() else []
    done = {(r["lead_id"], r["run"]) for r in results}
    stopped = None
    for run in range(1, runs + 1):
        for lead in leads:
            if (lead["id"], run) in done:
                continue
            if not ledger.allows(estimate_neurons(prompt, lead, price), now):
                return results, "cap"
            try:
                row = score_one(model, lead, prompt, price, sleep)
            except ModelError as e:
                return results, e.kind
            row["run"] = run
            ledger.add(lib.neurons(row["usage"], price), now)
            results.append(row)
            with open(results_path, "a", encoding="utf-8") as f:
                f.write(json.dumps(row, ensure_ascii=False) + "\n")
    return results, stopped


def pick_subset(leads, n):
    """Deterministic stratified subset of the scored leads: n/3 per label, chosen by a hash of the id."""
    per = n // 3
    chosen = []
    for label in lib.LABELS:
        pool = sorted((l for l in leads if l["kind"] == "scored" and l["label"] == label),
                      key=lambda l: hashlib.sha1(l["id"].encode()).hexdigest())
        chosen += pool[:per]
    return sorted(chosen, key=lambda l: l["id"])


def render_markdown(report, marks_rows):
    lines = [f"# Eval report: {report['model']}, prompt {report['prompt_version']}", "",
             f"Sample project, made-up data. {report['calls']} calls, {report['runs']} run(s), {report['scored_n']} scored answers.", "",
             "| Mark | Value | Bar | Result |", "| --- | --- | --- | --- |"]
    for name, value, bar, ok in marks_rows:
        lines.append(f"| {name} | {value:.3f} | {bar} | {'pass' if ok else 'FAIL'} |")
    lo, hi = report["accuracy_ci95"]
    lines += ["", f"Accuracy {report['accuracy']:.1%} (95% interval {lo:.1%} to {hi:.1%}).", "", "| Intended \\ Got | hot | warm | cold | invalid |", "| --- | --- | --- | --- | --- |"]
    for e in lib.LABELS:
        row = report["confusion"][e]
        lines.append(f"| {e} | {row['hot']} | {row['warm']} | {row['cold']} | {row['invalid']} |")
    if report.get("guard_changed"):
        lines += ["", f"The rule outside the model changed {len(report['guard_changed'])} answer(s) from the model's own score (never Hot for an instruction or spam; a person sees them as Warm with a flag): " +
                  ", ".join(f"{g['lead_id']} run {g['run']} ({g['model_score']} to {g['final_score']}, {'/'.join(g['flags'])})" for g in report["guard_changed"]) + "."]
    elif "guard_changed" in report:
        lines += ["", "The rule outside the model changed no answer."]
    if report.get("guarantees"):
        lines += ["", "Guarantee lines (each holds at exactly 100% on this run; the counts are the report's own):", ""]
        lines += [f"- {g['claim']}: {g['count']} of {g['of']}." for g in report["guarantees"]]
    if report.get("reasons_trimmed"):
        lines += ["", f"{report['reasons_trimmed']} of {report['calls']} reasons were over 200 characters and were cut at a word boundary with an ellipsis (answers stay valid)."]
    if report.get("usd_total") is not None and report["neurons_per_1000_leads"] is None:
        lines += ["", f"Cost: US${report['usd_total']:.2f} at Anthropic's list price for {report['calls']} calls (US${report['usd_per_1000_leads']:.2f} per 1,000 leads); run through Claude Code on a Claude plan, so nothing was billed. Output tokens {report['output_tokens_total']:,}. Claude Code has no temperature setting, so label flips here are measured without temperature 0."]
    elif report["neurons_per_1000_leads"] is not None:
        lines += ["", f"Cost: {report['neurons_per_1000_leads']:,.0f} Neurons per 1,000 leads (US${report['usd_per_1000_leads']:.3f}); output tokens {report['output_tokens_total']:,} (includes hidden reasoning tokens where the model reports them in completion tokens)."]
    return "\n".join(lines) + "\n"


def resolve_cap(budget, cap_arg=None, build_allowance=False):
    """The Neurons one UTC day of runs may spend. The demo ceiling is the default; the build allowance (a higher number while no other demo
    makes live calls) applies only when asked for and only while the config says it is active. A --cap above the ceiling is clamped."""
    ceiling = budget["daily_cap_neurons"]
    if build_allowance:
        allowance = budget.get("build_allowance") or {}
        if not allowance.get("active"):
            sys.exit("--build-allowance: the build allowance in config/eval-budget.json is not active; the demo ceiling applies")
        ceiling = allowance["neurons_per_utc_day"]
    return min(cap_arg, ceiling) if cap_arg is not None else ceiling


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--claude-code", action="store_true", help="the working model: run --model (default sonnet) through Claude Code on Hari's plan, this Mac only; needs no --base-url, key or Neurons; each call's cost is Claude Code's own total_cost_usd")
    ap.add_argument("--claude-effort", choices=["low", "medium", "high", "xhigh", "max"], help="effort passed to claude -p (default: Claude Code's own); written to settings.json")
    ap.add_argument("--model-id", help="id for the report and the price table, e.g. workers-ai:@cf/... (default for --claude-code: claude-code:<model>)")
    ap.add_argument("--base-url")
    ap.add_argument("--model", help="model name (--claude-code: an alias such as sonnet)")
    ap.add_argument("--key-env", help="name of the environment variable holding the key")
    ap.add_argument("--subset", type=int, help="screening subset size (stratified), e.g. 48")
    ap.add_argument("--runs", type=int, default=3)
    ap.add_argument("--cap", type=float, help="Neurons this run may spend per UTC day (default: config/eval-budget.json)")
    ap.add_argument("--others-used", type=float, default=None, help="Neurons the other demos have already used today from the shared pool (read it from the Cloudflare dashboard; the Mac cannot)")
    ap.add_argument("--build-allowance", action="store_true", help="use the build-time allowance in config/eval-budget.json (a higher daily cap while no other demo makes live calls) instead of the demo ceiling")
    ap.add_argument("--kind", choices=["scored", "duplicate", "edge"], help="run only leads of this kind (for example the 12 edge leads first); the results join the same results file, nothing is reported until the full set is done")
    ap.add_argument("--reasoning-effort", choices=["low", "medium", "high", "off"], help=f"reasoning_effort sent to the endpoint; default {REASONING_EFFORT} for gpt-oss models, nothing for others; off sends nothing; the setting is written to settings.json beside the results")
    ap.add_argument("--max-output-tokens", type=int, help="development experiment only: override MAX_OUTPUT_TOKENS (the live twin's limit); written to settings.json beside the results")
    ap.add_argument("--limit", type=int, help="only the first N leads in file order (a timing and price probe); the results join the same file and nothing is reported")
    ap.add_argument("--out", required=True)
    args = ap.parse_args(argv)

    if args.claude_code:
        args.model = args.model or "sonnet"
        args.model_id = args.model_id or f"claude-code:{args.model}"
        args.base_url = "http://localhost"  # no network address: the run is local to this Mac and costs no Neurons
        price = {"in": 0, "out": 0}  # no Neurons; the cost is each call's total_cost_usd
    else:
        if not (args.model_id and args.base_url and args.model):
            sys.exit("--model-id, --base-url and --model are required (or use --claude-code)")
        prices = json.loads((lib.ROOT / "config" / "prices.json").read_text())
        price = prices["models"].get(args.model_id)
        if price is None:
            sys.exit(f"{args.model_id} is not in config/prices.json; add its price first so the cap can be enforced")
    marks = json.loads((lib.ROOT / "config" / "pass-marks.json").read_text())
    key = os.environ.get(args.key_env) if args.key_env else None
    if args.key_env and not key:
        sys.exit(f"environment variable {args.key_env} is empty")
    leads = lib.load_leads()
    if args.subset:
        leads = pick_subset(leads, args.subset)
    if args.kind:
        leads = [l for l in leads if l["kind"] == args.kind]
    if args.limit:
        leads = leads[:args.limit]
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    budget = json.loads((lib.ROOT / "config" / "eval-budget.json").read_text())
    # the config's daily cap is a ceiling: a lower --cap is allowed, a higher one is clamped (control room, 2026-12-13)
    cap = resolve_cap(budget, args.cap, args.build_allowance)
    local = args.base_url.startswith(("http://localhost", "http://127.0.0.1"))
    if args.others_used is None:
        if not local:
            sys.exit("--others-used is required for a live run: enter the Neurons the other demos have used today (Cloudflare dashboard), 0 if none")
        args.others_used = 0.0
    ledger = lib.Ledger(lib.ROOT / "eval" / "ledger.json", cap, pool=budget["pool_neurons"], reserve=budget["reserve_neurons"], others_used=args.others_used)
    global MAX_OUTPUT_TOKENS
    if args.max_output_tokens:
        MAX_OUTPUT_TOKENS = args.max_output_tokens
    if args.claude_code:
        model = ClaudeCode(args.model, effort=args.claude_effort)
        settings = {"model_id": args.model_id, "provider": "claude-code", "claude_effort": args.claude_effort or "claude code default", "command": [c for c in model.command("<system prompt>")],
                    "plan_usage_only": True, "local_development_run": False, "subset": args.subset, "runs": args.runs, "kind": args.kind}
    else:
        effort = effort_for(args.model, args.reasoning_effort)
        model = OpenAICompatible(args.base_url, args.model, key, reasoning_effort=effort)
        settings = {"model_id": args.model_id, "max_output_tokens": MAX_OUTPUT_TOKENS, "reasoning_effort": effort, "local_development_run": local, "subset": args.subset, "runs": args.runs}
    (out / "settings.json").write_text(json.dumps(settings, indent=1))
    prompt = lib.load_prompt()
    results, stopped = run_eval(model, leads, prompt, args.runs, ledger, out / "results.jsonl", price)
    if stopped:
        print(f"Stopped ({stopped}) after {len(results)} calls; spent {ledger.spent():.0f} of {cap:.0f} Neurons today (shared-pool leftover {ledger.leftover():.0f}). Run the same command to resume after the next 00:00 UTC.")
        return 2
    if args.limit:
        print(f"Done: {len(results)} calls for the first {args.limit} leads. No report written.")
        return 0
    if args.kind:
        print(f"Done: {len(results)} calls for the {args.kind} leads, spent {ledger.spent():.0f} Neurons today. No report written: the marks are read on the full set.")
        return 0
    report = lib.build_report(leads, results, args.runs, args.model_id, prompt["version"], None if args.claude_code else price)
    marks_rows = lib.check_marks(report, marks)
    (out / "report.json").write_text(json.dumps(report, indent=1))
    (out / "REPORT.md").write_text(render_markdown(report, marks_rows))
    print(render_markdown(report, marks_rows))
    return 0 if all(r[3] for r in marks_rows) else 1


if __name__ == "__main__":
    sys.exit(main())
