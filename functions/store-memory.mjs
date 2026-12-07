// store-memory.mjs — credential-free LOCAL store. NOT for deployment.
// Application-owned anonymous visitor identity (cookie), quota and idempotent replay.
// The live phase swaps this for a database-backed store with the same interface.
const uuid = v => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const COOKIE = 'ww_visitor';

function readCookie(request, name) {
  const raw = request.headers.get('cookie') || '';
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

export function createMemoryStore({ quota = 40 } = {}) {
  const visitors = new Map();
  const get = id => { let s = visitors.get(id); if (!s) { s = { count: 0, last: null }; visitors.set(id, s); } return s; };
  return {
    cookieName: COOKIE,
    identify(request) {
      let visitor = readCookie(request, COOKIE);
      const minted = !uuid(visitor);
      if (minted) visitor = crypto.randomUUID();
      get(visitor);
      return { visitor, minted };
    },
    cookieHeader(visitor) { return `${COOKIE}=${visitor}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000`; },
    checkQuota(visitor) { return get(visitor).count < quota; },
    consume(visitor) { get(visitor).count++; },
    getReplay(visitor, requestId) { const s = get(visitor); return s.last && s.last.requestId === requestId ? s.last.data : null; },
    setReplay(visitor, requestId, data) { get(visitor).last = { requestId, data }; },
    getSession(visitor, store) { const v = get(visitor).sessions?.get(store); return v ? { filters: v.filters, query: v.query } : null; },
    setSession(visitor, store, data) { const s = get(visitor); (s.sessions ||= new Map()).set(store, { filters: data.filters, query: data.query }); },
  };
}