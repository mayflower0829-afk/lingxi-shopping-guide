// offline.mjs — 纯浏览器引擎：检索/意图/多轮/建议/双猫口吻全在客户端跑，
// 无需 Function、数据库或 QCA。回复用店宠口吻（persona），真实目录命中真实在售商品。
import { createRetriever } from '/helpers/engine/retrieval.mjs';
import { mergeFilters, buildSuggestions, emptyFilters } from '/helpers/engine/refine.mjs';
import { decideIntent } from '/helpers/engine/intent.mjs';
import { fallbackReply, sidekickLine } from '/helpers/engine/persona.mjs';

const SESSION_KEY = 'ww-offline-session-v1';
const stores = [
  { id: 'wanwu', name: '万事屋', dataSource: '真实在售数据', sample: false,
    examples: ['想给喜欢原神的朋友送生日礼物，预算30以内', '有没有10块左右的盲盒', '我喜欢人鱼陷落，有什么周边', '有没有钟离的周边'] },
  { id: 'sample', name: '示例·次元杂货铺', dataSource: '样例数据', sample: true,
    examples: ['有没有星空猫的立牌', '10块以内的像素恐龙小卡', '月球兔的盲盒', '要现货的挂件'] },
];

const loadSession = () => { try { return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null'); } catch { return null; } };
const saveSession = s => { try { localStorage.setItem(SESSION_KEY, JSON.stringify(s)); } catch {} };

export async function createOffline() {
  // catalog.json 是真实店铺目录，不随仓库发布；缺失时回落示例目录，保证 clone 即可运行。
  const [real, sample] = await Promise.all([
    fetch('/data/catalog.json').then(r => r.ok ? r.json() : null).catch(() => null),
    fetch('/data/catalog-sample.json').then(r => r.json()),
  ]);
  const wanwu = real || sample;
  const retrievers = { wanwu: createRetriever(wanwu), sample: createRetriever(sample) };
  const sourceOf = id =>
    id === 'wanwu' && !real ? '样例数据（真实目录未随仓库发布）' : (stores.find(s => s.id === id) || stores[0]).dataSource;

  function config(storeId) {
    const m = stores.find(s => s.id === storeId) || stores[0];
    return {
      mode: 'offline', store: m.id,
      stores: stores.map(s => ({ id: s.id, name: s.name, dataSource: sourceOf(s.id), sample: !!s.sample })),
      connection: { storeName: m.name, dataSource: sourceOf(m.id), sample: !!m.sample, note: '导购引擎与店铺数据解耦，换一份商品目录即可接入另一家店。' },
      catalog: retrievers[m.id].stats, examples: m.examples,
    };
  }

  function ask({ store = 'wanwu', text = '', adjust = null, reset = false }) {
    const R = retrievers[store] || retrievers.wanwu;
    const parsed = R.parse(text);
    const session = loadSession();
    let merged, query;
    if (reset) { merged = mergeFilters(null, parsed, text); query = text; }
    else if (adjust) {
      merged = { ...emptyFilters(), ...(session ? session.filters : {}), ...adjust };
      query = (session && session.query) || text;
    } else { merged = mergeFilters(session ? session.filters : null, parsed, text); query = text; }
    const browse = /推荐|随便|热门|逛逛|看看|有什么|有哪些/.test(query);
    const intent = decideIntent({ text, parsed, merged, browse, adjust: !!adjust, reset });
    const scoped = (merged.ip?.length || 0) > 0 || !!merged.category
      || merged.price.max != null || merged.price.min != null || merged.price.target != null || merged.price.cheap === true;
    const limit = scoped ? 6 : 3;
    const retrieval = R.search(query, { limit, override: intent.shopping ? merged : { ...merged, keywords: [] } });
    retrieval.query = query;
    retrieval.showCards = intent.shopping;
    retrieval.intent = intent.shopping ? 'shopping' : 'smalltalk';
    const suggestions = intent.shopping ? buildSuggestions(merged, retrieval.grounding.matched, retrieval.relaxed) : [];
    saveSession({ store, filters: merged, query });
    return {
      reply: fallbackReply(retrieval, merged, query),
      sidekick: sidekickLine(retrieval, merged, query),
      showCards: retrieval.showCards,
      products: retrieval.products,
      grounding: retrieval.grounding,
      filters: retrieval.filters,
      relaxed: retrieval.relaxed,
      suggestions,
    };
  }

  return { config, ask };
}
