// The twin's API. Returns { ok, status, json }; a network failure throws (the caller shows "could not reach").
async function request(path, opts = {}) {
  const res = await fetch(path, { credentials: "same-origin", ...opts });
  let json = null;
  try { json = await res.json(); } catch { /* not JSON (an error page): treat as empty */ }
  return { ok: res.ok, status: res.status, json: json ?? {} };
}
export const getConfig = () => request("/api/config");
export const getLeads = () => request("/api/leads");
export const getLead = (id) => request(`/api/leads/${encodeURIComponent(id)}`);
export const postLead = (body) => request("/api/leads", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
