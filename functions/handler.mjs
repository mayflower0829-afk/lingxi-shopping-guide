// handler.mjs — same-origin SSE guide handler. Transport/persistence agnostic:
// inject retriever (deterministic), answer (async generator of text chunks), store
// (visitor identity/quota/replay). Reuses the platform's sse.mjs framing.
// Public projection only: no credentials, cloud IDs or raw provider errors escape.
import { encodeSSE } from './sse.mjs';
import { mergeFilters, buildSuggestions, emptyFilters } from './refine.mjs';
import { decideIntent } from './intent.mjs';
import { fallbackReply, sidekickLine } from './persona.mjs';

const codes = {
  invalid_request: [400, '消息格式有误，请检查后再发送。'],
  payload_too_large: [413, '消息太长了，请缩短后发送。'],
  rate_limited: [429, '问得有点快，稍等一下再试。'],
  not_configured: [503, 'AI 导购尚未接入实时服务。'],
  service_unavailable: [503, '服务暂时不可用，请稍后再试。'],
  not_found: [404, '接口不存在。'],
};
class GuideError extends Error { constructor(code) { super(code); this.code = code; } }
const fail = code => { throw new GuideError(code); };
const uuid = v => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

async function input(request) {
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') fail('invalid_request');
  const reader = request.body?.getReader(); if (!reader) fail('invalid_request');
  const chunks = []; let length = 0;
  try {
    while (true) {
      const { value, done } = await reader.read(); if (done) break;
      length += value.byteLength; if (length > 4096) { await reader.cancel(); fail('payload_too_large'); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(length); let off = 0;
  for (const c of chunks) { bytes.set(c, off); off += c.length; }
  try {
    const p = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    if (!p || typeof p !== 'object' || Array.isArray(p)) fail('invalid_request');
    return p;
  } catch { fail('invalid_request'); }
}

export function createGuideHandler({ retriever, retrievers, defaultStore, stores, answer, store, mode = 'local-demo', examples = [], product = null, connection = null, streamLifetimeMs = 45000, describeRuntime = null } = {}) {
  // Multi-store: the engine is catalog-agnostic. `retrievers` maps store id ->
  // retriever; swapping the catalog plugs in another shop. Single-`retriever`
  // callers (local demos) are wrapped as one store for backward compatibility.
  const RETRIEVERS = retrievers || { wanwu: retriever };
  const STORES = stores || [{
    id: 'wanwu', name: connection?.storeName || '万事屋',
    dataSource: connection?.dataSource || '真实在售数据', sample: false, examples,
  }];
  const DEFAULT_STORE = defaultStore || STORES[0].id;
  if (!RETRIEVERS[DEFAULT_STORE]) throw Error('guide_configuration_invalid');
  for (const s of STORES) if (typeof RETRIEVERS[s.id]?.search !== 'function') throw Error('guide_configuration_invalid');
  if (typeof answer !== 'function' || typeof store?.identify !== 'function')
    throw Error('guide_configuration_invalid');
  if (!Number.isSafeInteger(streamLifetimeMs) || streamLifetimeMs < 1 || streamLifetimeMs > 60000) throw Error('guide_configuration_invalid');
  const meta = id => STORES.find(s => s.id === id) || STORES[0];

  function stream({ retrieval, suggestions = [], storeId, full, usage, live, visitor, minted, requestId, requestSignal }) {
    const lifetime = new AbortController();
    const sidekick = sidekickLine(retrieval, retrieval.filters || {}, retrieval.query || '');
    let timer, heartbeat, output, iterator, closed = false, accumulated = full || '';
    const cleanup = () => {
      if (closed) return; closed = true; clearTimeout(timer); clearInterval(heartbeat); lifetime.abort();
      requestSignal.removeEventListener('abort', abort);
      try { void Promise.resolve(iterator?.return?.()).catch(() => {}); } catch {}
    };
    const abort = () => { cleanup(); try { output?.close(); } catch {} };
    if (requestSignal.aborted) abort(); else requestSignal.addEventListener('abort', abort, { once: true });
    const headers = { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store, no-transform' };
    if (minted) headers['set-cookie'] = store.cookieHeader(visitor);
    const body = new ReadableStream({
      start(controller) {
        output = controller;
        if (closed) { controller.close(); return; }
        controller.enqueue(encodeSSE('ready', { mode, store: storeId, showCards: retrieval.showCards !== false, grounding: retrieval.grounding, filters: retrieval.filters, relaxed: retrieval.relaxed, suggestions, sidekick }));
        if (retrieval.showCards !== false) controller.enqueue(encodeSSE('cards', { products: retrieval.products }));
        if (!live) { // idempotent replay: re-emit the stored answer, never re-dispatch
          if (accumulated) controller.enqueue(encodeSSE('delta', { text: accumulated }));
          controller.enqueue(encodeSSE('done', { text: accumulated, usage, replay: true, sidekick }));
          cleanup(); controller.close(); return;
        }
        timer = setTimeout(abort, streamLifetimeMs);
        heartbeat = setInterval(() => { if (!closed && controller.desiredSize > 0) controller.enqueue(new TextEncoder().encode(': keepalive\n\n')); }, 10000);
        iterator = answer({ retrieval, visitor, requestId, signal: lifetime.signal })[Symbol.asyncIterator]();
      },
      async pull(controller) {
        try {
          const next = await iterator.next();
          if (closed) return;
          if (next.done) {
            const usage = { matched: retrieval.grounding.matched, returned: retrieval.grounding.returned };
            await store.setReplay(visitor, requestId, { retrieval, full: accumulated, usage });
            controller.enqueue(encodeSSE('done', { text: accumulated, usage, sidekick }));
            cleanup(); controller.close(); return;
          }
          const chunk = next.value;
          if (typeof chunk === 'string' && chunk) { accumulated += chunk; controller.enqueue(encodeSSE('delta', { text: chunk })); }
        } catch (error) {
          if (!closed) {
            // QCA 不可用（额度/限流/故障）时以店宠口吻兜底，不整页报错。
            const fallback = fallbackReply(retrieval, retrieval.filters || {}, retrieval.query || '');
            accumulated = fallback;
            controller.enqueue(encodeSSE('done', { text: fallback, usage: { matched: retrieval.grounding.matched, returned: retrieval.grounding.returned }, degraded: true, sidekick }));
            cleanup(); controller.close();
          }
        }
      },
      cancel: cleanup,
    });
    return new Response(body, { headers });
  }

  return async request => {
    const diagnosticId = crypto.randomUUID();
    const path = new URL(request.url).pathname.replace(/^\/(?:functions\/v1\/)?(?:app|app-d[0-9a-f]{32})(?=\/|$)/, '');
    const json = (v, s = 200) => Response.json(v, { status: s, headers: { 'cache-control': 'no-store' } });
    try {
      if (path === '/api/health' && request.method === 'GET') return json({ ok: true });
      if (path === '/api/guide/config' && request.method === 'GET') {
        const wanted = new URL(request.url).searchParams.get('store');
        const storeId = RETRIEVERS[wanted] ? wanted : DEFAULT_STORE;
        const m = meta(storeId);
        return json({
          mode, product, store: storeId,
          stores: STORES.map(s => ({ id: s.id, name: s.name, dataSource: s.dataSource, sample: !!s.sample })),
          connection: { storeName: m.name, dataSource: m.dataSource, sample: !!m.sample, note: connection?.note || '导购引擎与店铺数据解耦，换一份商品目录即可接入另一家店。' },
          catalog: RETRIEVERS[storeId].stats, examples: m.examples || [],
          runtime: typeof describeRuntime === 'function' ? describeRuntime() : null,
        });
      }
      if (path === '/api/guide/ask' && request.method === 'POST') {
        const { visitor, minted } = await store.identify(request);
        const body = await input(request);
        const storeId = RETRIEVERS[body.store] ? body.store : DEFAULT_STORE;
        const R = RETRIEVERS[storeId];
        const text = typeof body.text === 'string' ? body.text.trim() : '';
        const adjust = body.adjust && typeof body.adjust === 'object' && !Array.isArray(body.adjust) ? body.adjust : null;
        const reset = body.reset === true;
        if ((!text && !adjust && !reset) || text.length > 200) fail('invalid_request');
        const requestId = request.headers.get('idempotency-key');
        if (!uuid(requestId)) fail('invalid_request');
        const replay = await store.getReplay(visitor, requestId);
        if (replay) return stream({ retrieval: replay.retrieval, suggestions: buildSuggestions(replay.retrieval.filters, replay.retrieval.grounding.matched, replay.retrieval.relaxed), storeId, full: replay.full, usage: replay.usage, live: false, visitor, minted, requestId, requestSignal: request.signal });
        if (!(await store.checkQuota(visitor))) fail('rate_limited');
        await store.consume(visitor);
        const session = await store.getSession(visitor, storeId);
        const parsed = R.parse(text);
        let merged, query;
        if (reset) { merged = mergeFilters(null, parsed, text); query = text; }
        else if (adjust) {
          merged = { ...emptyFilters(), ...(session?.filters || {}), ...adjust };
          query = session?.query || text;
          if (!query) fail('invalid_request');
        } else { merged = mergeFilters(session?.filters, parsed, text); query = text; }
        const browse = /推荐|随便|热门|逛逛|看看|有什么|有哪些/.test(query);
        // Intent gate: only shopping turns surface product cards / grounding.
        // Smalltalk ("我喜欢你" / "你好" / "你能干嘛") gets a text-only reply.
        // The decision uses THIS turn's signals, so a greeting in the middle of a
        // shopping conversation stays smalltalk instead of re-dumping a card list.
        const intent = decideIntent({ text, parsed, merged, browse, adjust, reset });
        const scoped = (merged.ip?.length || 0) > 0 || !!merged.category
          || merged.price.max != null || merged.price.min != null || merged.price.target != null || merged.price.cheap === true;
        // A vague request ("送人个礼物") gets fewer, more readable cards than a
        // precise one ("原神的立牌，50 以内").
        const limit = scoped ? 6 : 3;
        const retrieval = R.search(query, {
          limit,
          override: intent.shopping ? merged : { ...merged, keywords: [] },
        });
        retrieval.query = query;
        retrieval.showCards = intent.shopping;
        retrieval.intent = intent.shopping ? 'shopping' : 'smalltalk';
        const suggestions = intent.shopping ? buildSuggestions(merged, retrieval.grounding.matched, retrieval.relaxed) : [];
        await store.setSession(visitor, storeId, { filters: merged, query });
        return stream({ retrieval, suggestions, storeId, live: true, visitor, minted, requestId, requestSignal: request.signal });
      }
      return json({ error: { code: 'not_found' } }, 404);
    } catch (error) {
      const code = error instanceof GuideError && codes[error.code] ? error.code : 'service_unavailable';
      const [status, message] = codes[code];
      return json({ error: { code, message, diagnosticId } }, status);
    }
  };
}