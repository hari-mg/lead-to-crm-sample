-- Tallpine lead twin: the five tables of SPEC 6.5 (leads, steps, usage, visitors, model_events).
-- Sample project, made-up data. Visitor rows are deleted at the first request of a new UTC day.
CREATE TABLE leads (
  id          TEXT PRIMARY KEY,
  sid         TEXT,                      -- anonymous session id; NULL for the read-only seeded leads
  seeded      INTEGER NOT NULL DEFAULT 0,
  name        TEXT NOT NULL,
  email       TEXT NOT NULL,
  email_key   TEXT NOT NULL,             -- trimmed, lowercased (SPEC 6.3)
  company     TEXT NOT NULL DEFAULT '',
  message     TEXT NOT NULL,
  source      TEXT NOT NULL DEFAULT 'website form',
  status      TEXT NOT NULL,             -- scored | spam | needs_review
  score       TEXT,                      -- hot | warm | cold | NULL when needs_review
  reason      TEXT,
  owner       TEXT,
  fields_json TEXT,
  model_id    TEXT,
  hidden      INTEGER NOT NULL DEFAULT 0, -- 1 = the daily check's lead: never on the board or the meter
  day         TEXT NOT NULL,              -- UTC day it was created
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE UNIQUE INDEX leads_one_per_visitor_email ON leads (sid, email_key) WHERE sid IS NOT NULL;
CREATE INDEX leads_by_sid ON leads (sid, created_at);

CREATE TABLE steps (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id TEXT NOT NULL,
  seq     INTEGER NOT NULL,
  step    TEXT NOT NULL,                  -- Received, Checked, Scored, Spam check, Duplicate check, Saved to CRM, Added to sheet, Team alerted, Lead emailed
  status  TEXT NOT NULL,                  -- done | skipped | failed
  detail  TEXT NOT NULL DEFAULT '',
  at      TEXT NOT NULL
);
CREATE INDEX steps_by_lead ON steps (lead_id, seq);

CREATE TABLE usage (
  day           TEXT PRIMARY KEY,
  neurons       REAL NOT NULL DEFAULT 0,  -- visitors' spend, counted from each call's token usage
  check_neurons REAL NOT NULL DEFAULT 0,  -- the daily check's own reserve
  calls         INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE visitors (
  key   TEXT NOT NULL,                    -- keyed hash of IP address and browser, key changes daily; the IP is never stored
  day   TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (key, day)
);

CREATE TABLE model_events (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  at     TEXT NOT NULL,
  model  TEXT NOT NULL,
  kind   TEXT NOT NULL,                   -- success | gone | timeout | bad_output | quota | fallback
  detail TEXT NOT NULL DEFAULT ''
);
