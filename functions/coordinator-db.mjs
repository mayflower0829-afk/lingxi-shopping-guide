// coordinator-db.mjs — DEPLOYED durable coordinator (cross-Function-instance).
// withLock(key, cb) serializes callers via a DB lease; cb gets durable read/write
// and assertHeld. Atomic fencing uses only verified SDK primitives:
// insertIfAbsent(onConflict) for acquire and conditional update().eq(holder).eq(seq)
// (fencing token) for steal / protected write / release. A stale worker whose seq
// or holder no longer matches cannot overwrite its successor.
const TTL_MS = 60000;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const iso = offset => new Date(Date.now() + offset).toISOString();

export function createDbCoordinator({ db }) {
  const rows = r => { if (r?.error) throw Error(r.error.code || 'database_error'); return r?.data; };
  const readRow = async key => {
    const found = rows(await db.from('coord').select('key,holder,seq,expires_at,record').eq('key', key).limit(1));
    return found?.[0] || null;
  };
  const expired = row => !row.expires_at || Date.parse(row.expires_at) <= Date.now();

  async function withLock(key, callback) {
    const holder = crypto.randomUUID();
    let cur = null;
    for (let attempt = 0; attempt < 40 && cur === null; attempt++) {
      const row = await readRow(key);
      if (!row) {
        const ins = rows(await db.from('coord').insertIfAbsent(
          { key, holder, seq: 1, expires_at: iso(TTL_MS), record: null }, { onConflict: 'key' }));
        if (ins?.length) cur = 1;
      } else if (expired(row)) {
        const steal = rows(await db.from('coord').update({ holder, seq: row.seq + 1, expires_at: iso(TTL_MS) })
          .eq('key', key).eq('seq', row.seq).select('seq'));
        if (steal?.length) cur = row.seq + 1;
      } else {
        await sleep(200);
      }
    }
    if (cur === null) throw Error('ai_initialization_pending');

    const lease = {
      async read() { const row = await readRow(key); return row?.record ?? null; },
      async write(value) {
        const next = cur + 1;
        const upd = rows(await db.from('coord').update({ record: value, seq: next, expires_at: iso(TTL_MS) })
          .eq('key', key).eq('holder', holder).eq('seq', cur).select('seq'));
        if (!upd?.length) throw Error('lease_lost');
        cur = next;
      },
      async assertHeld() {
        const row = await readRow(key);
        if (!row || row.holder !== holder || row.seq !== cur || expired(row)) throw Error('lease_lost');
      },
    };
    try {
      return await callback(lease);
    } finally {
      try {
        await db.from('coord').update({ holder: null, seq: cur + 1, expires_at: iso(0) })
          .eq('key', key).eq('holder', holder).eq('seq', cur);
      } catch { /* best-effort release; expiry fences any leftover holder */ }
    }
  }
  return { withLock };
}