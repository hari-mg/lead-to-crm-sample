-- Rows this twin has written today (D1 meta.rows_written, indexes included), counted per UTC day in the usage table.
-- The twin shares its Cloudflare account's 100,000 rows-written a day with other apps, so POST /api/leads reads this
-- counter before any write and turns the call away once DAILY_WRITE_CEILING is reached.
ALTER TABLE usage ADD COLUMN writes INTEGER NOT NULL DEFAULT 0;
