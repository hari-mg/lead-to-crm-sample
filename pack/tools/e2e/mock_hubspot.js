// A stand-in for api.hubapi.com, used only by hubspot_retry_check.py INSIDE a throwaway n8n container that has no network (the host name is mapped
// to 127.0.0.1 there). It counts what the real HubSpot node asks for. The email in the request decides the answer:
// "bad-find@..." is refused (HTTP 400, "Email address ... is invalid") when searched; "bad-create@..." is found nothing on search but refused when written;
// any other address works (search finds nothing, a write answers vid 4242, isNew true). Every request is logged to /e2e/out/hubspot-requests.jsonl.
// Sample project, made-up data.
const https = require('https');
const fs = require('fs');
const log = '/e2e/out/hubspot-requests.jsonl';
fs.writeFileSync(log, '');
const send = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
https.createServer({ key: fs.readFileSync('/e2e/out/key.pem'), cert: fs.readFileSync('/e2e/out/cert.pem') }, (req, res) => {
  let b = '';
  req.on('data', (c) => (b += c));
  req.on('end', () => {
    const text = decodeURIComponent(req.url) + ' ' + b;
    const isSearch = /\/search/.test(req.url);
    const m = text.match(/(bad-find|bad-create|good)@[a-z.]+/i);
    const email = m ? m[0].toLowerCase() : 'unknown';
    const refuse = (email.startsWith('bad-find') && isSearch) || (email.startsWith('bad-create') && !isSearch);
    fs.appendFileSync(log, JSON.stringify({ method: req.method, path: req.url.split('?')[0], search: isSearch, email, status: refuse ? 400 : 200 }) + '\n');
    if (refuse) return send(res, 400, { status: 'error', message: 'Email address ' + email + ' is invalid', correlationId: 'test', category: 'VALIDATION_ERROR' });
    if (isSearch) return send(res, 200, { total: 0, results: [] });
    return send(res, 200, { vid: 4242, isNew: true, properties: {} , id: '4242' });
  });
}).listen(443, '127.0.0.1');
