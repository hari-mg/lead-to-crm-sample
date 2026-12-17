// Replay: HubSpot still refuses this lead after its tries (a bad address, a limit, an outage). Do not stop the loop: write the new error text
// into this row's `error` column, keep the row open, and let the loop go on to the next row. The next Replay tries this row again.
const row = $('Loop over leads').item.json;
const err = $json.error;
const why = typeof err === 'string' ? err : err && (err.message || err.description) ? (err.message || err.description) : err ? JSON.stringify(err) : 'HubSpot refused the lead';
return { json: { failedEmail: row.failedEmail, error: ('Replay ' + new Date().toISOString() + ': HubSpot still fails: ' + why).slice(0, 500) } };
