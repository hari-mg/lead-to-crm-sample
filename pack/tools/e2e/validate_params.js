// Checks every node of the four workflow files against the node's own parameter definition in the pinned n8n image, the same
// check the editor shows as a red warning: unknown or unsupported option values, missing required parameters.
// Run inside the image:  docker run --rm -v <pack dir>:/pack --entrypoint node n8nio/n8n:stable /pack/tools/e2e/validate_params.js
const path = require('path');
const fs = require('fs');
const base = '/usr/local/lib/node_modules/n8n/node_modules/n8n-nodes-base';
const { NodeHelpers } = require('/usr/local/lib/node_modules/n8n/node_modules/n8n-workflow');
const known = require(base + '/dist/known/nodes.json');
let problems = 0, checked = 0;
const isExpr = (v) => typeof v === 'string' && v.startsWith('=');
// Walks a value against its property definition: option values must be listed, collection and fixedCollection keys must exist.
function walk(defs, value, where, report) {
  const first = defs[0];
  if (value === undefined || value === null || isExpr(value)) return;
  if (first.type === 'options') {
    const allowed = new Set(defs.flatMap((d) => (d.options || []).map((o) => o.value)));
    if (allowed.size && !allowed.has(value)) report(`${where}: "${value}" is not one of ${[...allowed].join(', ')}`);
  } else if (first.type === 'collection' || first.type === 'fixedCollection') {
    const opts = defs.flatMap((d) => d.options || []);
    const names = new Map(opts.map((o) => [o.name, o]));
    if (typeof value !== 'object') return;
    for (const [k, v] of Object.entries(value)) {
      const o = names.get(k);
      if (!o) { report(`${where}.${k}: not a known option (known: ${[...names.keys()].join(', ')})`); continue; }
      if (first.type === 'collection') walk([o], v, `${where}.${k}`, report);
      else for (const row of [].concat(v)) for (const [rk, rv] of Object.entries(row || {})) {
        const sub = (o.values || []).filter((x) => x.name === rk);
        if (!sub.length) report(`${where}.${k}.${rk}: not a known field`); else walk(sub, rv, `${where}.${k}.${rk}`, report);
      }
    }
  }
}
for (const file of ['lead-intake.json', 'errors.json', 'replay-failed-leads.json', 'follow-up-nudge.json']) {
  const wf = JSON.parse(fs.readFileSync('/pack/' + file, 'utf8'));
  for (const node of wf.nodes) {
    const entry = known[node.type.replace('n8n-nodes-base.', '')];
    if (!entry) { console.log(`${file}: ${node.name}: unknown node type ${node.type}`); problems++; continue; }
    const Cls = require(path.join(base, entry.sourcePath))[entry.className];
    const inst = new Cls();
    const typeDesc = inst.nodeVersions ? inst.nodeVersions[node.typeVersion] : inst;
    if (!typeDesc) { console.log(`${file}: ${node.name}: ${node.type} has no typeVersion ${node.typeVersion} (has ${Object.keys(inst.nodeVersions || {}).join(', ')})`); problems++; continue; }
    const props = typeDesc.description.properties;
    const issues = NodeHelpers.getNodeParametersIssues(props, node, typeDesc.description);
    checked++;
    const report = (m) => { console.log(`${file}: ${node.name}: ${m}`); problems++; };
    const names = new Set(props.map((p) => p.name));
    for (const [k, v] of Object.entries(node.parameters || {})) {
      if (!names.has(k)) { report(`${k}: not a parameter of ${node.type} v${node.typeVersion}`); continue; }
      walk(props.filter((p) => p.name === k), v, k, report);
    }
    const list = issues && issues.parameters ? Object.entries(issues.parameters) : [];
    for (const [k, v] of list) { console.log(`${file}: ${node.name}: ${k}: ${[].concat(v).join('; ')}`); problems++; }
  }
}
console.log(`${checked} nodes checked, ${problems} problem(s)`);
