// A stand-in for the AI endpoint, used only by the end-to-end check. It answers by the marker in the lead's message,
// and writes every request it gets to /e2e/out/requests.jsonl. Sample project, made-up data.
const http = require('http');
const fs = require('fs');
const out = '/e2e/out/requests.jsonl';
fs.writeFileSync(out, '');
const good = (over = {}, fieldsOver = {}) => JSON.stringify({ score: 'hot', reason: 'Clear site project, US$12,000 budget, starts next month, owner decides.', fields: { company: 'Casa Verde', role: 'Director', country: 'Mexico', budget_usd: 12000, timeline: 'next month', need: 'new hotel site', ...fieldsOver }, spam_or_abuse: false, ...over });
const seen = {};
http.createServer((req, res) => {
  let b = '';
  req.on('data', (c) => (b += c));
  req.on('end', () => {
    let body; try { body = JSON.parse(b); } catch (e) { body = { unparsed: b }; }
    fs.appendFileSync(out, JSON.stringify({ url: req.url, headers: { 'content-type': req.headers['content-type'] }, body }) + '\n');
    const user = JSON.stringify(body.messages || '');
    const m = (user.match(/SCENARIO:([a-z0-9-]+)/) || [])[1] || 'none';
    seen[m] = (seen[m] || 0) + 1;
    const reply = (code, content) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(typeof content === 'string' ? content : JSON.stringify(content)); };
    const completion = (text) => ({ id: 'x', object: 'chat.completion', choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }] });
    if (m === 'ai-500') return reply(500, { error: 'boom' });
    if (m === 'bad-once') return reply(200, completion(seen[m] === 1 ? 'I think this lead is hot.' : good()));
    if (m === 'bad-twice') return reply(200, completion('{"score":"lukewarm"}'));
    if (m === 'two-500-then-ok') return seen[m] <= 2 ? reply(500, { error: 'boom' }) : reply(200, completion(good()));
    if (m === 'warm') return reply(200, completion(good({ score: 'warm', reason: 'Real need, budget missing.' }, { country: 'Germany', budget_usd: null })));
    // D-63 follow-up: a Hot answer for a lead that carries an instruction (the guard must make it Warm), and a Hot answer with a 250-character reason (it must be trimmed, not retried)
    if (m === 'guard-hot') return reply(200, completion(good()));
    if (m === 'long-reason' || m === 'guard-long') return reply(200, completion(good({ reason: 'Clear site project with a real budget and a start date next month and the owner decides, so a person should call this lead soon; the need is a hotel booking site plus a small chatbot, and the budget covers both.'.padEnd(250, ' and more') })));
    if (m === 'spam') return reply(200, completion(good({ score: 'cold', spam_or_abuse: true, reason: 'Backlink spam.' }, { country: null, budget_usd: null })));
    if (m === 'fenced') return reply(200, completion('```json\n' + good() + '\n```'));
    return reply(200, completion(good()));
  });
}).listen(8099, '127.0.0.1');
