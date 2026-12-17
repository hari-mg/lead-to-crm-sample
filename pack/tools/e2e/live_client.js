// Sends test calls to the active Lead intake in the throwaway n8n (used by the live check). Prints status and body of each.
const http = require('http');
const SECRET = 'test-value-not-real';
const QUERY = process.argv.includes('--query');
function post(label, payload, secret) {
  return new Promise((resolve) => {
    const data = JSON.stringify(payload);
    const headers = { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) };
    if (secret && !QUERY) headers['X-Webhook-Secret'] = secret;
    const t0 = Date.now();
    const req = http.request({ host: '127.0.0.1', port: 5678, path: QUERY ? '/webhook/lead-intake' + (secret ? '?secret=' + encodeURIComponent(secret) : '') : '/webhook/lead-intake', method: 'POST', headers }, (res) => {
      let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => { console.log(`${label}: HTTP ${res.statusCode} after ${Date.now() - t0} ms ${b.slice(0, 300)}`); resolve(res.statusCode); });
    });
    req.on('error', (e) => { console.log(`${label}: ERROR ${e.message}`); resolve(0); });
    req.write(data); req.end();
  });
}
const lead = (m, o = {}) => ({ name: 'Lucia Fernandez', email: 'lucia@casaverde.example', company: 'Casa Verde', message: `SCENARIO:${m} We need a new website with bookings. Budget 12,000 dollars, start next month, I decide.`, ...o });
(async () => {
  await post('no secret', lead('x'), null);
  await post('wrong secret', lead('x'), 'wrong');
  await post('missing email', (({ email, ...r }) => r)(lead('missing-email')), SECRET);
  await post('short message', lead('short', { message: 'too short' }), SECRET);
  await post('good lead (real HubSpot node, no network)', lead('hot-new'), SECRET);
})();
