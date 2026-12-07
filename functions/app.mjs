// app.mjs — DEPLOYED wiring. Builds the guide handler over durable DB dependencies
// and the live QCA generator. index.ts supplies the platform DB client; local dev
// uses dev/server.mjs (credential-free) or dev/live-smoke.mjs (fake DB + local PAT).
import { createRetriever } from './retrieval.mjs';
import { createGuideHandler } from './handler.mjs';
import { createDbStore } from './store-db.mjs';
import { createDbCoordinator } from './coordinator-db.mjs';
import { createQcaAnswer } from './answer-qca.mjs';
import sampleCatalog from './catalog-sample.json' with { type: 'json' };
// catalog.json 为真实店铺目录，不随仓库发布；缺失时回落到示例目录，保证 clone 即可运行。
const catalog = await import('./catalog.json', { with: { type: 'json' } })
  .then(m => m.default)
  .catch(() => sampleCatalog);

// Server-only configuration. Origin copied from sites get_context.runtime.cloudAgents.apiOrigin.
const ORIGIN = 'https://api.qoder.com';
// Stable across redeploys; never derived from Host header or visitor input.
const SCOPE = 'lingxi-daogou.global.prod.lingxi-site';

const examples = [
  '想给喜欢原神的朋友送生日礼物，预算30以内',
  '有没有10块左右的盲盒',
  '我喜欢人鱼陷落，有什么周边',
  '有没有钟离的周边',
  '重返未来1999的立牌',
  '便宜点的吧唧徽章',
];
const product = { name: '灵犀导购', tagline: '智能 AI 导购 · 只推真实在售' };
const connection = { storeName: '万事屋', dataSource: '真实在售数据', note: '导购引擎与店铺数据解耦，换一份商品目录即可接入另一家店。' };
// Second, clearly-labelled SAMPLE catalog proves the engine is store-agnostic:
// same retrieval / grounding / refinement code, different shop data.
const sampleExamples = [
  '有没有星空猫的立牌',
  '10块以内的像素恐龙小卡',
  '月球兔的盲盒',
  '便宜点的吧唧徽章',
  '要现货的挂件',
];
const stores = [
  { id: 'wanwu', name: '万事屋', dataSource: '真实在售数据', sample: false, examples },
  { id: 'sample', name: '示例·次元杂货铺', dataSource: '样例数据', sample: true, examples: sampleExamples },
];

export function application({ db, getToken }) {
  const retrievers = { wanwu: createRetriever(catalog), sample: createRetriever(sampleCatalog) };
  const coordinator = createDbCoordinator({ db });
  const store = createDbStore({ db, quota: 60 });
  const answer = createQcaAnswer({ db, coordinator, origin: ORIGIN, scope: SCOPE, getToken });
  const handler = createGuideHandler({
    retrievers, stores, defaultStore: 'wanwu', answer, store, mode: 'live', product, connection,
    describeRuntime: () => ({ model: answer.modelId?.() ?? null, modelLabel: answer.modelLabel?.() ?? null }),
  });
  // Resolve the live model id early so the UI can name it truthfully.
  void answer.warm?.();
  return async ctx => handler(ctx.request);
}