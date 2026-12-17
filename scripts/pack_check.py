#!/usr/bin/env python3
"""Pack check (SPEC 6.8, runs on every commit): the n8n workflow files in pack/.

    python3 scripts/pack_check.py            # exit 0 = every rule holds

Rules, each with its own function so a test can break it:
  files       the four workflows exist and parse
  secrets     no token, key or credential value anywhere; credentials hold only an id and a name
  retries     every HubSpot, Slack, SMTP and HTTP node has Retry On Fail with 3 or more tries. A Google Sheets node that has an
              error output is different: n8n's Retry On Fail never fires for it (the Sheets node returns the error on the item, not in its
              data), so it must sit in a loop: error output -> an If on "$runIndex < N" (N 2 or more) -> a Wait -> the same node again, and the
              If's other output is where the item goes after the last try
  wiring      (Lead intake) error outputs go where SPEC section 4 says (a Sheets node: after its retries); the error branch ends in Stop And Error.
              "Find contact" is the exception: it has Always Output Data, so it must NOT have an error output (see always-output below); it uses
              "Continue (regular output)" and its one output goes to the If "Search failed?" (an error item takes the true output, to "Error branch";
              everything else, a found contact or an empty search, takes the false output, to "Contact found?")
  replay      (Replay failed leads) every HubSpot node has an error output that leads, through a Google Sheets write of the row's `error` (status kept
              `open`), back to "Loop over leads": a row HubSpot refuses for good must not stop the loop, or it blocks every row after it. Create and
              Update contact use their error output; "Find contact" its "Search failed?" If (as in wiring)
  always-output  no node has Always Output Data together with "Continue (using error output)": on n8n 2.50.10 (workflow-execute.js, ensureAlwaysOutputData)
              a failed run of such a node sends an extra empty item down its NORMAL output as well as the error to the error output, so the flow goes on as if
              the node had worked (a failed contact search went on to "Create contact"); n8n 3.5.6 no longer does this, but the pack must hold on both
  main path   (Lead intake) the links that carry a lead from the form to the sheet are all there (Needs review, Respond 400, Saved to CRM -> Add to sheet ...)
  webhook     the Webhook node has header auth, or a "Check secret" node follows it
  settings    each workflow has a "Settings" node after its trigger, and no instance value is typed anywhere else (ids, URLs, email
              addresses, #channel names); a Slack channel and an email address in a node are expressions that read Settings
  prompt      the scoring request carries the system prompt exactly, and its user message is built with JSON.stringify from exactly the
              pieces of prompts/score.user.txt (company falls back to "(not given)")

Node naming the pack must follow (the check reads names, so a client's edit that renames them is caught):
  Webhook, Settings, Score lead (the AI HTTP request), Needs review, Error branch, Mark alert failed,
  Mark email failed, Alert team (Slack), Email lead (SMTP).
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PACK_FILES = ("lead-intake.json", "errors.json", "replay-failed-leads.json", "follow-up-nudge.json")
TYPE_PREFIX = "n8n-nodes-base."
RETRY_TYPES = {"hubspot", "googleSheets", "slack", "emailSend", "httpRequest"}
SECRET_PATTERNS = [
    (re.compile(r"xox[abprs]-[A-Za-z0-9-]{10,}"), "Slack token"),
    (re.compile(r"pat-(na|eu)\d-[0-9a-f-]{20,}"), "HubSpot token"),
    (re.compile(r"sk-[A-Za-z0-9_-]{20,}"), "API key (sk-)"),
    (re.compile(r"AIza[0-9A-Za-z_-]{30,}"), "Google API key"),
    (re.compile(r"ya29\.[0-9A-Za-z_-]{20,}"), "Google OAuth token"),
    (re.compile(r"Bearer\s+[A-Za-z0-9._-]{16,}"), "Bearer token"),
    (re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----"), "private key"),
    (re.compile(r"\bcfut_[A-Za-z0-9]{20,}"), "Cloudflare token"),
    (re.compile(r"\bghp_[A-Za-z0-9]{20,}|\bgithub_pat_[A-Za-z0-9_]{20,}"), "GitHub token"),
]
LITERAL_INSTANCE_VALUES = [
    (re.compile(r"\bC[A-Z0-9]{8,}\b"), "a Slack channel id"),
    (re.compile(r"\b[0-9A-Za-z_-]{44}\b"), "a Google Sheet id"),
    (re.compile(r"https?://(?!n8n\.|localhost|127\.0\.0\.1)[^\s\"']+", re.I), "a typed URL"),
    (re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}"), "an email address"),
    (re.compile(r"(?<![\w&/#])#[a-z0-9][a-z0-9_-]{1,}"), "a #channel name"),
]
SHEETS_MAX_TRIES = 5  # n8n caps Retry On Fail at 5; a loop longer than this is a mistake


def short(node):
    return node["type"].replace(TYPE_PREFIX, "")


def nodes_by_name(wf):
    return {n["name"]: n for n in wf.get("nodes", [])}


def outputs(wf, name, index=None):
    """Target node names of a node's main outputs (all, or one output index)."""
    mains = wf.get("connections", {}).get(name, {}).get("main", [])
    if index is not None:
        mains = [mains[index]] if index < len(mains) else []
    return [c["node"] for out in mains for c in (out or [])]


def reachable(wf, start):
    seen, stack = set(), [start]
    while stack:
        cur = stack.pop()
        for nxt in outputs(wf, cur):
            if nxt not in seen:
                seen.add(nxt)
                stack.append(nxt)
    return seen


def check_secrets(wf, label):
    out = []
    text = json.dumps(wf)
    for pat, what in SECRET_PATTERNS:
        if pat.search(text):
            out.append(f"{label}: contains {what}")
    for n in wf.get("nodes", []):
        for cred_type, cred in (n.get("credentials") or {}).items():
            extra = set(cred) - {"id", "name"}
            if extra:
                out.append(f"{label}: node {n['name']} credential {cred_type} holds {sorted(extra)}; only id and name are allowed")
        for key in ("password", "apiKey", "token", "secret", "accessToken"):
            val = (n.get("parameters") or {}).get(key)
            if isinstance(val, str) and val and not val.startswith("="):
                out.append(f"{label}: node {n['name']} parameter {key} holds a typed value")
    return out


def has_error_output(n):
    return n.get("onError") == "continueErrorOutput"


def sheets_loop(wf, name):
    """The retry loop of a Google Sheets node that has an error output. Returns (problems, where the item goes after the last try)."""
    names = nodes_by_name(wf)
    errs = outputs(wf, name, 1)
    if len(errs) != 1 or errs[0] not in names or short(names[errs[0]]) != "if":
        return [f"{name} has an error output but it does not lead to one If node (the retry gate), so n8n never retries it"], errs
    gate = errs[0]
    out = []
    m = re.search(r"\$runIndex\s*<\s*(\d+)", json.dumps(names[gate].get("parameters") or {}))
    if not m or not 2 <= int(m.group(1)) <= SHEETS_MAX_TRIES - 1:
        out.append(f"{name}: the retry gate {gate} must test '$runIndex < N' with N from 2 to {SHEETS_MAX_TRIES - 1} (3 or more tries in all)")
    yes = outputs(wf, gate, 0)
    if len(yes) != 1 or yes[0] not in names or short(names[yes[0]]) != "wait":
        out.append(f"{name}: the 'try again' output of {gate} must lead to one Wait node")
    else:
        wait = names[yes[0]]
        p = wait.get("parameters") or {}
        amount = p.get("amount")
        if p.get("resume", "timeInterval") != "timeInterval" or p.get("unit", "hours") != "seconds" or not isinstance(amount, (int, float)) or not 1 <= amount <= 60:
            out.append(f"{name}: the Wait node {wait['name']} must wait 1 to 60 seconds (a longer wait is saved and resumed, not held)")
        if outputs(wf, wait["name"]) != [name]:
            out.append(f"{name}: the Wait node {wait['name']} must lead straight back to {name}")
    after = outputs(wf, gate, 1)
    if not after:
        out.append(f"{name}: the retry gate {gate} has no output for 'no more tries'")
    return out, after


def check_always_output(wf, label):
    out = []
    for n in wf.get("nodes", []):
        if n.get("alwaysOutputData") is True and has_error_output(n):
            out.append(f"{label}: {n['name']} has Always Output Data and 'Continue (using error output)' together; on n8n 2.50.10 (ensureAlwaysOutputData) a failure then also "
                       f"sends an empty item down its normal output, so the flow carries on as if it had worked. Use 'Continue (regular output)' and an If on the item's `error`")
    return out


def find_contact_gate(wf, name="Find contact", gate_true_target=None):
    """The "Find contact" search: Always Output Data on, 'Continue (regular output)', one output into an If on `$json.error` ("Search failed?"). Returns
    (problems, targets of the If's true output = where a failed search goes). The If's false output must be "Contact found?"."""
    names = nodes_by_name(wf)
    n = names[name]
    out = []
    if n.get("onError") != "continueRegularOutput":
        out.append(f"{name} must use 'Continue (regular output)' (it has Always Output Data, so an error output would also send an empty item on, n8n 2.50.10)")
    if n.get("alwaysOutputData") is not True:
        out.append(f"{name} must have Always Output Data on (an empty search must still send one empty item on, or a new lead is never created)")
    mains = wf.get("connections", {}).get(name, {}).get("main", [])
    if any(mains[1:]):
        out.append(f"{name} has a second output connected; with 'Continue (regular output)' it has one output, and a failure arrives on it as an item with `error`")
    nxt = outputs(wf, name, 0)
    gate = names.get(nxt[0]) if len(nxt) == 1 else None
    params = json.dumps((gate or {}).get("parameters") or {})
    if gate is None or short(gate) != "if" or "$json.error" not in params or "exists" not in params:
        out.append(f"{name} must lead to one If node that tests whether `$json.error` exists (\"Search failed?\"), or a failed search goes on as if no contact was found")
        return out, []
    if outputs(wf, gate["name"], 1) != ["Contact found?"]:
        out.append(f"{name}: the false output of {gate['name']} (no error) must lead to 'Contact found?' only")
    errs = outputs(wf, gate["name"], 0)
    if not errs:
        out.append(f"{name}: the true output of {gate['name']} (the search failed) is not connected")
    elif gate_true_target and gate_true_target not in errs:
        out.append(f"{name}: the true output of {gate['name']} (the search failed) must lead to {gate_true_target}")
    return out, errs


def check_retries(wf, label):
    out = []
    for n in wf.get("nodes", []):
        kind = short(n)
        if kind == "googleSheets" and has_error_output(n):
            out += [f"{label}: {p}" for p in sheets_loop(wf, n["name"])[0]]
        elif kind in RETRY_TYPES:
            if n.get("retryOnFail") is not True:
                out.append(f"{label}: {n['name']} has no Retry On Fail")
            elif int(n.get("maxTries", 0)) < 3:
                out.append(f"{label}: {n['name']} has maxTries {n.get('maxTries')} (need 3 or more)")
    return out


def check_wiring(wf, label):
    """Lead intake only. SPEC 4: HubSpot and Sheets errors go to the error branch, the AI request to Needs review,
    Slack and SMTP to a step that marks the sheet row and carries on. The error branch ends in Stop And Error."""
    out = []
    names = nodes_by_name(wf)
    if "Error branch" not in names:
        return [f"{label}: no node named 'Error branch'"]
    in_branch = reachable(wf, "Error branch") | {"Error branch"}
    for name in in_branch:
        if outputs(wf, name):
            continue
        if short(names[name]) != "stopAndError":
            out.append(f"{label}: error branch path ends at {name}, not Stop And Error")
    if not any(short(names[n]) == "stopAndError" for n in in_branch):
        out.append(f"{label}: error branch has no Stop And Error")
    expected = {"hubspot": "Error branch", "googleSheets": "Error branch", "httpRequest": "Needs review"}
    for name, n in names.items():
        if name in in_branch:
            continue
        kind = short(n)
        if name == "Find contact" and kind == "hubspot":
            out += [f"{label}: {p}" for p in find_contact_gate(wf, name, "Error branch")[0]]
            continue
        if kind in ("hubspot", "googleSheets", "httpRequest"):
            target = expected[kind]
        elif kind == "slack":
            target = "Mark alert failed"
        elif kind == "emailSend":
            target = "Mark email failed"
        else:
            continue
        if n.get("onError") != "continueErrorOutput":
            out.append(f"{label}: {name} must use 'Continue (using error output)'")
            continue
        errs = sheets_loop(wf, name)[1] if kind == "googleSheets" else outputs(wf, name, 1)
        if not errs:
            out.append(f"{label}: {name} error output is not connected")
        elif target not in errs:
            out.append(f"{label}: {name} error output must lead to {target}")
    return out


def check_replay_hubspot(wf, label):
    """Replay only. A HubSpot step that still fails after its tries must not abort the run (one permanently refused row would block every row after it).
    Each HubSpot node uses 'Continue (using error output)' (it keeps its Retry On Fail: see check_retries), and its error output must reach a Google Sheets
    write that sets the row's `error` (and keeps `status` open) and then lead back to "Loop over leads". "Find contact" is the exception (find_contact_gate):
    it uses 'Continue (regular output)' and the true output of its "Search failed?" If takes the place of the error output."""
    names = nodes_by_name(wf)
    out = []
    if "Loop over leads" not in names:
        return [f"{label}: no node named 'Loop over leads'"]
    for name, n in names.items():
        if short(n) != "hubspot":
            continue
        if name == "Find contact":
            problems, errs = find_contact_gate(wf, name)
            out += [f"{label}: {p}" for p in problems]
        elif not has_error_output(n):
            out.append(f"{label}: {name} must use 'Continue (using error output)', or a lead HubSpot refuses for good stops the whole run and blocks every row after it")
            continue
        else:
            errs = outputs(wf, name, 1)
        if not errs and name != "Find contact":
            out.append(f"{label}: {name} error output is not connected")
            continue
        for target in errs:
            if "Loop over leads" not in reachable(wf, target) | {target}:
                out.append(f"{label}: {name} error output ({target}) does not lead back to 'Loop over leads'")
                continue
            # the first Google Sheets node on the way back is the one that records the new error
            seen, stack, writer = set(), [target], None
            while stack and writer is None:
                cur = stack.pop(0)
                if cur in seen or cur == "Loop over leads" or cur not in names:
                    continue
                seen.add(cur)
                if short(names[cur]) == "googleSheets":
                    writer = names[cur]
                stack += outputs(wf, cur, 0)
            cols = ((writer or {}).get("parameters") or {}).get("columns", {}).get("value", {}) if writer else {}
            if writer is None or (writer.get("parameters") or {}).get("operation") not in ("appendOrUpdate", "update"):
                out.append(f"{label}: {name} error output ({target}) does not reach a Google Sheets write before 'Loop over leads'")
            elif "error" not in cols or "email" not in cols:
                out.append(f"{label}: {writer['name']} (after the {name} error output) must write the row's `email` (to find it) and `error` columns")
            elif "status" in cols and "open" not in str(cols["status"]):
                out.append(f"{label}: {writer['name']} (after the {name} error output) must keep the row's status `open`")
    return out


# The links that carry a lead through the full Lead intake: (node, output index, the node it must reach). They apply once the workflow has
# a "Check lead" node (a client who rebuilds the front of the flow must keep these names or update this list).
MAIN_PATH = [
    ("Webhook", 0, "Settings"), ("Settings", 0, "Check lead"), ("Check lead", 0, "Lead valid?"), ("Lead valid?", 0, "Score lead"), ("Lead valid?", 1, "Respond 400"),
    ("Score lead", 0, "Read answer"), ("Score lead", 1, "Needs review"), ("Read answer", 0, "Answer ok?"), ("Answer ok?", 0, "Pick owner"),
    ("Answer ok?", 1, "Try again?"), ("Try again?", 0, "Score lead"), ("Try again?", 1, "Needs review"), ("Needs review", 0, "Pick owner"),
    ("Pick owner", 0, "Is spam?"), ("Is spam?", 0, "Spam row"), ("Is spam?", 1, "Find contact"), ("Spam row", 0, "Add spam row"),
    ("Find contact", 0, "Search failed?"), ("Search failed?", 0, "Error branch"), ("Search failed?", 1, "Contact found?"), ("Contact found?", 0, "Update contact"), ("Contact found?", 1, "Create contact"),
    ("Update contact", 0, "Saved to CRM"), ("Create contact", 0, "Saved to CRM"), ("Saved to CRM", 0, "Add to sheet"),
    ("Alert needed?", 0, "Alert team"), ("Alert needed?", 1, "Email lead"), ("Alert team", 0, "Email lead"), ("Email lead", 0, "Final statuses"),
    ("Final statuses", 0, "Finish row"), ("Error branch", 0, "Write failed lead"),
    ("Add spam row", 0, "Respond spam"), ("Add to sheet", 0, "Alert needed?"), ("Finish row", 0, "Respond saved"), ("Mark alert failed", 0, "Email lead"),
    ("Mark email failed", 0, "Final statuses"), ("Write failed lead", 0, "Respond held"), ("Respond held", 0, "Post to lead-alerts"),
    ("Respond not saved", 0, "Post to lead-alerts"), ("Post to lead-alerts", 0, "Fail the run"),
]


def check_main_path(wf, label):
    """Lead intake only. A link that was cut leaves a lead stuck without any error, so each one is asserted."""
    names = nodes_by_name(wf)
    out = []
    if "Needs review" in names and not outputs(wf, "Needs review"):
        out.append(f"{label}: 'Needs review' leads nowhere, so a lead the AI could not score would be dropped")
    if "Check lead" in names:
        for src, idx, dst in MAIN_PATH:
            if src not in names or dst not in names:
                out.append(f"{label}: no node named '{src if src not in names else dst}'")
            elif dst not in outputs(wf, src, idx):
                out.append(f"{label}: '{src}' output {idx} must lead to '{dst}'")
    return out


def check_webhook(wf, label):
    hooks = [n for n in wf.get("nodes", []) if short(n) == "webhook"]
    out = []
    for h in hooks:
        auth = (h.get("parameters") or {}).get("authentication", "none")
        if auth == "none" and "Check secret" not in outputs(wf, h["name"]):
            out.append(f"{label}: {h['name']} has no header auth and no 'Check secret' step")
    return out


def check_settings(wf, label):
    out = []
    names = nodes_by_name(wf)
    if "Settings" not in names:
        return [f"{label}: no 'Settings' node"]
    triggers = [n for n in wf["nodes"] if short(n) in ("webhook", "scheduleTrigger", "manualTrigger", "errorTrigger", "executeWorkflowTrigger")]
    if not triggers or not any("Settings" in outputs(wf, t["name"]) for t in triggers):
        out.append(f"{label}: 'Settings' must come straight after the trigger")
    for n in wf["nodes"]:
        if n["name"] == "Settings" or short(n) == "stickyNote":
            continue
        p = n.get("parameters") or {}
        reads_settings = lambda v: isinstance(v, str) and v.startswith("=") and "Settings" in v or isinstance(v, str) and v.startswith("={{ $json.")  # noqa: E731
        if short(n) == "slack" and "channelId" in p:
            v = p["channelId"].get("value") if isinstance(p["channelId"], dict) else p["channelId"]
            if not reads_settings(v):
                out.append(f"{label}: {n['name']} has its Slack channel typed in; it must be an expression that reads Settings")
        if short(n) == "emailSend":
            for k in ("fromEmail", "toEmail"):
                if k in p and not reads_settings(p[k]):
                    out.append(f"{label}: {n['name']} has {k} typed in; it must be an expression that reads Settings")
        text = json.dumps(p)
        for pat, what in LITERAL_INSTANCE_VALUES:
            m = pat.search(text)
            if m:
                out.append(f"{label}: {n['name']} has {what} typed in ({m.group(0)[:30]}); put it in Settings")
    return out


USER_CONTENT = re.compile(r'"role":\s*"user",\s*"content":\s*\{\{\s*JSON\.stringify\((?P<e>.*)\)\s*\}\}\s*\}', re.S)
_REF = r'(?:\$\("Check lead"\)\.first\(\)\.json\.lead|\$json(?:\.lead)?)'
USER_TERM = re.compile(r'\s*(?:(?P<lit>"(?:[^"\\]|\\.)*")|\(\s*' + _REF + r'\.(?P<k1>company)\s*\|\|\s*"\(not given\)"\s*\)|' + _REF + r'\.(?P<k2>name|email|message))')


def user_message_pieces(body):
    """Read the user message expression (inside JSON.stringify) back into the prompt template it builds; None if it is not built from the template's pieces."""
    m = USER_CONTENT.search(body)
    if not m:
        return None
    e, pos, parts = m.group("e"), 0, []
    while True:
        t = USER_TERM.match(e, pos)
        if not t:
            return None
        parts.append(json.loads(t.group("lit")) if t.group("lit") else "{{" + (t.group("k1") or t.group("k2")) + "}}")
        pos = t.end()
        plus = re.compile(r"\s*\+").match(e, pos)
        if not plus:
            break
        pos = plus.end()
    return None if e[pos:].strip() else "".join(parts)


def check_prompt(wf, label, system, user_template):
    n = nodes_by_name(wf).get("Score lead")
    if n is None:
        return [f"{label}: no node named 'Score lead'"]
    body = json.dumps(n.get("parameters") or {}, ensure_ascii=False)
    # the prompt sits inside a JSON string inside JSON, so compare the doubly escaped form
    needle = json.dumps(json.dumps(system, ensure_ascii=False), ensure_ascii=False)[1:-1]
    out = []
    if needle not in body:
        out.append(f"{label}: 'Score lead' does not carry prompts/score.system.txt exactly")
    json_body = (n.get("parameters") or {}).get("jsonBody", "")
    json_body = json_body if isinstance(json_body, str) else ""
    if not re.search(r'"role":\s*"user",\s*"content":\s*\{\{\s*JSON\.stringify\(', json_body):
        out.append(f"{label}: 'Score lead' user message must be built inside JSON.stringify(...), or a quote or line break in a lead's message breaks the request")
    else:
        text = user_message_pieces(json_body)
        if text is None:
            out.append(f"{label}: 'Score lead' user message is not built from the pieces of prompts/score.user.txt (name, email, company with a '(not given)' fallback, message)")
        elif text != user_template:
            out.append(f"{label}: 'Score lead' user message differs from prompts/score.user.txt")
    return out


def check_workflow(wf, label, system, user_template, is_intake, is_replay=False):
    names = [n["name"] for n in wf.get("nodes", [])]
    out = []
    if len(set(names)) != len(names):
        out.append(f"{label}: node names are not unique")
    out += check_secrets(wf, label) + check_retries(wf, label) + check_always_output(wf, label) + check_webhook(wf, label) + check_settings(wf, label)
    if is_intake:
        out += check_wiring(wf, label) + check_main_path(wf, label) + check_prompt(wf, label, system, user_template)
    if is_replay:
        out += check_replay_hubspot(wf, label)
    return out


def check_pack(pack_dir=None, root=ROOT):
    pack_dir = Path(pack_dir or root / "pack")
    system = (root / "prompts" / "score.system.txt").read_text(encoding="utf-8").rstrip("\n")
    user_t = (root / "prompts" / "score.user.txt").read_text(encoding="utf-8").rstrip("\n")
    out = []
    for fname in PACK_FILES:
        path = pack_dir / fname
        if not path.exists():
            out.append(f"{fname}: missing from {pack_dir}")
            continue
        try:
            wf = json.loads(path.read_text(encoding="utf-8"))
        except json.JSONDecodeError as e:
            out.append(f"{fname}: not valid JSON ({e})")
            continue
        out += check_workflow(wf, fname, system, user_t, fname == "lead-intake.json", fname == "replay-failed-leads.json")
    return out


def main():
    bad = check_pack()
    if "--out" in sys.argv:  # the features check reads this report (reports/pack-check.json)
        out = Path(sys.argv[sys.argv.index("--out") + 1])
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps({"ok": not bad, "problems": bad}, indent=2) + "\n", encoding="utf-8")
    for b in bad:
        print("FAIL:", b)
    print("OK" if not bad else f"{len(bad)} problem(s)")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
