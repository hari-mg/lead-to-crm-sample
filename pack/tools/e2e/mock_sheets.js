// A stand-in for sheets.googleapis.com and oauth2.googleapis.com, used only by sheets_retry_check.py INSIDE a throwaway n8n container
// that has no network (the two host names are mapped to 127.0.0.1 there). It counts what the real Google Sheets node asks for.
// The spreadsheet id carries the behaviour: "ok-..." always works, "fail-..." answers 503 to everything, "flaky-..." answers 503 to its
// first two metadata requests (the first request every Sheets operation makes) and then works. Every request is logged to
// /e2e/out/sheets-requests.jsonl. Sample project, made-up data.
const https = require('https');
const fs = require('fs');
const cols = JSON.parse(fs.readFileSync('/e2e/out/cols.json', 'utf8'));
const log = '/e2e/out/sheets-requests.jsonl';
fs.writeFileSync(log, '');
const metaSeen = {};
const send = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
https.createServer({ key: fs.readFileSync('/e2e/out/key.pem'), cert: fs.readFileSync('/e2e/out/cert.pem') }, (req, res) => {
  let b = '';
  req.on('data', (c) => (b += c));
  req.on('end', () => {
    const u = new URL(req.url, 'https://x');
    const path = decodeURIComponent(u.pathname);
    if (path === '/token') return send(res, 200, { access_token: 'test-value-not-real', expires_in: 3600, token_type: 'Bearer' });
    const m = path.match(/^\/v4\/spreadsheets\/([^/:]+)/);
    const id = m ? m[1] : 'none';
    const mode = id.split('-')[0];
    const meta = !!m && !/\/values/.test(path);
    if (meta && req.method === 'GET') metaSeen[id] = (metaSeen[id] || 0) + 1;
    const failing = mode === 'fail' || (mode === 'flaky' && meta && req.method === 'GET' && metaSeen[id] <= 2);
    fs.appendFileSync(log, JSON.stringify({ method: req.method, path, id, meta: meta && req.method === 'GET', nth: metaSeen[id] || 0, status: failing ? 503 : 200 }) + '\n');
    if (failing) return send(res, 503, { error: { code: 503, message: 'The service is currently unavailable.', status: 'UNAVAILABLE' } });
    if (meta) return send(res, 200, { spreadsheetId: id, sheets: [{ properties: { sheetId: 0, title: 'Leads', index: 0 } }, { properties: { sheetId: 1, title: 'Failed leads', index: 1 } }] });
    if (req.method === 'GET' && /\/values\//.test(path)) return send(res, 200, { range: 'x', majorDimension: 'ROWS', values: [/Failed leads/.test(path) ? cols.failed : cols.leads] });
    if (/:append$/.test(path)) return send(res, 200, { spreadsheetId: id, updates: { updatedRange: 'Leads!A2', updatedRows: 1, updatedColumns: 1, updatedCells: 1 } });
    return send(res, 200, { spreadsheetId: id, totalUpdatedRows: 1, responses: [] });
  });
}).listen(443, '127.0.0.1');
