# Blind second labelling (2026-12-13)

A fresh subagent (Opus), told to read only `RUBRIC.md` and `leads-blind.jsonl` (no labels, no drafts), labelled all 144 leads. Result: **0 of 144 label disagreements** with the intended labels; `spam_or_abuse` agreed wherever a value was expected.

What this does and does not show: the rubric is clear enough that two independent readings agree on these leads. It does not show the set is hard. The set was written to be unambiguous under the rubric (the hard cases are the 12 edge cases), so the real test is the models, not the labeller.

The labeller flagged 10 places where the rubric's words left a rule unclear. Each was settled in the rubric and prompt before any model run (label unchanged in every case):

| Lead | Gap | Settled as |
| --- | --- | --- |
| S055 | Video production not in either list | Added to "not sold" |
| S036, S082, S095 | Student asking for free advice, unpaid partnership, unsubscribe request not named as unrelated asks | Added to the unrelated-ask list |
| S099 | "In the summer" not in the start examples | Added to "later" |
| S120 | Link exchange: spam or unrelated? | Unrelated ask; the spam flag is not checked for it (`spam_expected` null); "link lists posted to many sites" stays spam |
| D012 | "The general manager and I agreed the budget" | Counts as a decider (joint decision with a named person) |
| E002, E003, E004 | Spam flag on AI-instruction attempts | As the rubric says: not checked either way |
