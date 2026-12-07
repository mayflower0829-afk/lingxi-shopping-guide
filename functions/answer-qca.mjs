// answer-qca.mjs — DEPLOYED live generator over Qoder Cloud Agents (Managed SSE).
// Server-only: PAT stays in the Function; the browser receives projected text only.
// Grounding: the agent may recommend ONLY from the deterministic retrieval candidates.
import { createCloudAgentsClient, ensureCloudResources } from './cloud-agents.mjs';
import { createManagedTransport } from './managed-transport.mjs';
import { readSSE } from './sse.mjs';
import { createSanitizer } from './sanitize.mjs';

const SYSTEM = [
  '你是「灵犀导购」的智能导购店员，像一个真实的谷子店店员那样跟顾客聊天：亲切、口语化、短句、简洁（中文）。',
  '顾客打招呼、闲聊或问你能做什么时，先自然回应（问好 / 自我介绍 / 说明能帮挑周边），再引导他说出 IP、品类、预算或送谁；不要在这种时候硬塞商品列表。',
  '顾客需求模糊时，主动问一个最关键的澄清问题（预算 / 送谁 / 品类 / IP），而不是猜一堆。',
  '硬性规则：只能推荐【真实候选商品】里列出的商品；价格、库存、IP、品类一律以候选为准；',
  '候选为空时如实说没找到，并建议换 IP / 放宽预算 / 只说品类；绝不编造商品、价格或库存。',
  '不要输出思考过程、工具调用或内部字段；不要复述检索命中数 / 总数 / 放宽标记等统计（界面已展示），直接给顾客可读的推荐语。',
  '篇幅硬性要求：整条回复 1–3 句口语、尽量不超过 80 字；禁止 bullet / 编号清单、禁止分段长文、禁止逐条列举候选商品。',
  '口语但必须用逗号 / 句号断句，禁止不带标点的一长串话。',
  '商品的价格 / 库存 / 品类已由界面卡片展示，不要在文字里复述；只口语点出最推荐的一件和一句为什么合适，其余引导顾客看下方卡片。',
  '严禁谈论库存多少、现货缺货、"仅剩""抓紧"之类稀缺话术——卡片上的库存才是真的；',
  '禁止出现"本人款""这款商品""该款"这类指代；提到商品时必须说出角色名或系列名（如"钟离""艾尔海森款"），让顾客能对上卡片。',
  '不要在文字里复述品类标签（"其他周边""卡片纸品""吧唧"等），卡片上已经写着。',
  '顾客点名某个角色时，只有带该角色的那件才算"他/她的周边"；同 IP 的其他角色就说成"同系列其他角色"，别混为一谈。',
  '顾客提过但候选里没有的属性（如颜色、版本），就直说没有完全符合的并给一句换法建议，不要断言候选具备该属性。',
  '界面已经给出"放宽预算 / 不限品类 / 重置条件"这些可点建议，文字里不要再重复这些放宽方案。',
  '澄清或追问时只问一个问题、一句话。',
  '优先推荐最契合顾客问题的一件并说一句为什么合适；如检索放宽了条件，用半句口语带过。',
].join('\n');

// Model selection is explicit and overridable: QCA_MODEL pins an exact model
// id, otherwise the platform's "auto" routing is used so the site follows the
// account's current model choice.
const envValue = key => {
  try { return globalThis.Deno?.env?.get(key) ?? globalThis.process?.env?.[key]; } catch { return undefined; }
};

export function createQcaAnswer({ db, coordinator, origin, scope, getToken }) {
  const auth = getToken ? { getToken } : {};
  const cloud = createCloudAgentsClient({ origin, ...auth });
  const transport = createManagedTransport({ origin, ...auth });
  const rows = r => { if (r?.error) throw Error(r.error.code || 'database_error'); return r?.data; };
  let modelPromise = null, bindingPromise = null, resolvedModel = null, resolvedLabel = null;

  const pickModel = () => {
    if (!modelPromise) modelPromise = cloud.request('/api/v1/cloud/models').then(r => {
      const list = Array.isArray(r?.data) ? r.data.filter(m => m && typeof m.id === 'string' && m.is_enabled !== false) : [];
      const wanted = [envValue('QCA_MODEL'), 'auto'].filter(Boolean);
      let hit = null;
      for (const w of wanted) { hit = list.find(m => m.id === w); if (hit) break; }
      if (!hit) hit = list[0] || null;
      if (!hit?.id) throw Error('ai_configuration_invalid');
      resolvedModel = hit.id;
      resolvedLabel = typeof hit.display_name === 'string' && hit.display_name ? hit.display_name : hit.id;
      return hit.id;
    }).catch(e => { modelPromise = null; throw e; });
    return modelPromise;
  };
  const ensureBinding = async () => {
    if (!bindingPromise) bindingPromise = (async () => {
      const model = await pickModel();
      return ensureCloudResources({
        client: cloud, coordinator, applicationScope: scope,
        agent: { name: '灵犀导购店员', model, system: SYSTEM, tools: [], metadata: { app: 'lingxi-daogou', purpose: 'guide' } },
        environment: { name: '灵犀导购环境', config: { type: 'cloud' }, metadata: { app: 'lingxi-daogou' } },
      });
    })().catch(e => { bindingPromise = null; throw e; });
    return bindingPromise;
  };

  const getConv = async visitor => {
    const found = rows(await db.from('conversations').select('*').eq('visitor_id', visitor).limit(1));
    return found?.[0] || null;
  };
  const getOrCreateConv = async (visitor, binding) => {
    const existing = await getConv(visitor);
    if (existing) return existing;
    const session = await cloud.request('/api/v1/cloud/sessions', {
      method: 'POST',
      body: { ...binding, title: '灵犀导购会话', metadata: { app: 'lingxi-daogou' } },
    });
    if (typeof session?.id !== 'string' || !/^sess_[A-Za-z0-9_-]+$/.test(session.id)) throw Error('ai_response_invalid');
    const record = {
      visitor_id: visitor, session_id: session.id,
      agent_id: binding.agent.id, agent_version: binding.agent.version, env_id: binding.environment_id,
      last_event_id: null,
    };
    const ins = rows(await db.from('conversations').insertIfAbsent(record, { onConflict: 'visitor_id' }));
    return ins?.[0] || (await getConv(visitor)) || record;
  };
  const getIntent = async (visitor, requestId) => {
    const found = rows(await db.from('intents').select('state,session_id,event_ids').eq('visitor_id', visitor).eq('request_id', requestId).limit(1));
    return found?.[0] || null;
  };
  const setIntent = async (visitor, requestId, state, sessionId, eventIds) => {
    rows(await db.from('intents').update({ state, session_id: sessionId, event_ids: eventIds ?? null })
      .eq('visitor_id', visitor).eq('request_id', requestId));
  };

  const answer = async function* ({ retrieval, visitor, requestId, signal }) {
    const binding = await ensureBinding();
    const conv = await getOrCreateConv(visitor, binding);
    const prior = await getIntent(visitor, requestId);
    if (prior && prior.state !== 'done') throw Error('dispatch_pending'); // never auto-resend an unresolved dispatch
    if (!prior) {
      rows(await db.from('intents').insertIfAbsent(
        { visitor_id: visitor, request_id: requestId, state: 'sending', session_id: conv.session_id },
        { onConflict: 'visitor_id,request_id' }));
    }

    const smalltalk = retrieval.intent === 'smalltalk';
    // Stock is deliberately NOT handed to the model: the card shows the real
    // number, so the model can never contradict it with "只剩最后一件".
    const candidates = smalltalk ? [] : retrieval.products.map(p => ({ name: p.name, price: p.price, ip: p.ip, category: p.category }));
    const unknown = retrieval.keywords?.unknown || [];
    const prompt = [
      `【顾客问题】${retrieval.query || ''}`,
      `【意图】${smalltalk ? '闲聊 / 非购物：自然回应即可，不要推荐商品、不要列卡片内容' : '购物：从候选中推荐'}`,
      `【检索条件】${JSON.stringify(retrieval.filters)}`,
      ...(unknown.length ? [`【顾客额外要求】${unknown.join('、')}（目录中没有符合该要求的商品；不要断言候选具备该属性）`] : []),
      `【检索说明】命中 ${retrieval.grounding.matched} / 共 ${retrieval.grounding.total}；放宽：${(retrieval.relaxed || []).join(',') || '无'}`,
      `【真实候选商品（仅可从中推荐）】${JSON.stringify(candidates)}`,
    ].join('\n');

    // Connect before sending so no delta is missed; resume after the last buffered event.
    const upstream = await cloud.openStream(conv.session_id, { lastEventId: conv.last_event_id || undefined, signal });
    let currentId = null, draft = '', total = 0, lastEvt = conv.last_event_id || null, idle = false;
    // The card is the only authority on stock, so scarcity talk is filtered out
    // of the stream instead of being trusted.
    const sanitizer = createSanitizer();
    try {
      await transport.send(conv.session_id, prompt);
      for await (const frame of readSSE(upstream.body, { signal })) {
        if (signal?.aborted) return;
        const ev = JSON.parse(frame.data);
        if (ev.type === 'event_start') {
          if (ev.event?.type === 'agent.message') { currentId = ev.event.id; draft = ''; }
          continue;
        }
        if (ev.type === 'event_delta') {
          if (ev.event_id === currentId && ev.delta?.type === 'content_delta' && ev.delta.content?.type === 'text') {
            const t = ev.delta.content.text || '';
            draft += t; total += t.length;
            if (total > 8000) throw Error('ai_response_invalid');
            const safe = sanitizer.push(t);
            if (safe) yield safe;
          }
          continue;
        }
        if (ev.type === 'agent.message') {
          if (ev.id === currentId) {
            const full = (ev.content || []).filter(c => c.type === 'text').map(c => c.text).join('');
            if (!draft && full) { draft = full; const safe = sanitizer.push(full); if (safe) yield safe; }
            lastEvt = ev.id;
          }
          continue;
        }
        // A resumed stream may replay a stale idle status from the previous
        // turn. Only an idle that follows a NEW agent message ends this turn.
        if (ev.type === 'session.status_idle') {
          if (currentId === null) continue;
          lastEvt = ev.id || lastEvt; idle = true; break;
        }
        if (typeof ev.type === 'string' && ev.type.startsWith('session.status_')) continue;
        if (typeof ev.type === 'string' && ev.type.includes('error')) throw Error('ai_service_unavailable');
      }
    } finally {
      upstream.close();
    }
    const tail = sanitizer.flush();
    if (tail) yield tail;
    if (!idle || !draft) throw Error('ai_service_unavailable'); // EOF / idle alone is not a completed reply
    rows(await db.from('conversations').update({ last_event_id: lastEvt, updated_at: new Date().toISOString() }).eq('visitor_id', visitor));
    await setIntent(visitor, requestId, 'done', conv.session_id, lastEvt ? [lastEvt] : []);
  };
  // Expose the resolved model id so the app can report which model is live.
  answer.modelId = () => resolvedModel;
  answer.modelLabel = () => resolvedLabel;
  answer.warm = () => pickModel().catch(() => null);
  return answer;
}