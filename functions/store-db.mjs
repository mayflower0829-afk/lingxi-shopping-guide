// store-db.mjs — DEPLOYED durable store (Function backend DB). Same interface as
// store-memory.mjs but async. Application-owned anonymous visitor identity via
// same-origin HttpOnly cookie; quota / idempotent replay persisted per visitor.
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

export function createDbStore({ db, quota = 60 }) {
  const rows = r => { if (r?.error) throw Error(r.error.code || 'database_error'); return r?.data; };
  const one = async (table, filters, cols) => {
    let q = db.from(table).select(cols || '*');
    for (const [k, v] of Object.entries(filters)) q = q.eq(k, v);
    const found = rows(await q.limit(1));
    return found?.[0] || null;
  };
  return {
    cookieName: COOKIE,
    async identify(request) {
      let visitor = readCookie(request, COOKIE);
      const minted = !uuid(visitor);
      if (minted) visitor = crypto.randomUUID();
      rows(await db.from('visitors').insertIfAbsent({ visitor_id: visitor, count: 0 }, { onConflict: 'visitor_id' }));
      return { visitor, minted };
    },
    cookieHeader(visitor) { return `${COOKIE}=${visitor}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000`; },
    async checkQuota(visitor) {
      const row = await one('visitors', { visitor_id: visitor }, 'count');
      return (row?.count ?? 0) < quota;
    },
    async consume(visitor) {
      for (let attempt = 0; attempt < 3; attempt++) {
        const row = await one('visitors', { visitor_id: visitor }, 'count');
        const cur = row?.count ?? 0;
        const updated = rows(await db.from('visitors').update({ count: cur + 1 }).eq('visitor_id', visitor).eq('count', cur).select('count'));
        if (updated?.length) return;
      }
      throw Error('quota_write_conflict');
    },
    async getReplay(visitor, requestId) {
      // 列名 answer_full/usage_json（full/usage 是 PG 保留字，受限 DDL 拒绝）；对外仍是 {retrieval, full, usage}。
      const row = await one('replays', { visitor_id: visitor, request_id: requestId }, 'retrieval,answer_full,usage_json');
      return row ? { retrieval: row.retrieval, full: row.answer_full, usage: row.usage_json } : null;
    },
    async setReplay(visitor, requestId, data) {
      rows(await db.from('replays').insertIfAbsent({
        visitor_id: visitor, request_id: requestId,
        retrieval: data.retrieval, answer_full: data.full, usage_json: data.usage,
      }, { onConflict: 'visitor_id,request_id' }));
    },
    // Multi-turn session state (merged filters + last query), per visitor+store.
    async getSession(visitor, store) {
      const row = await one('sessions', { visitor_id: visitor, store }, 'filters,query');
      return row ? { filters: row.filters, query: row.query } : null;
    },
    async setSession(visitor, store, data) {
      const updated = rows(await db.from('sessions')
        .update({ filters: data.filters, query: data.query })
        .eq('visitor_id', visitor).eq('store', store).select('visitor_id'));
      if (!updated?.length) {
        rows(await db.from('sessions').insertIfAbsent({
          visitor_id: visitor, store, filters: data.filters, query: data.query,
        }, { onConflict: 'visitor_id,store' }));
      }
    },
  };
}