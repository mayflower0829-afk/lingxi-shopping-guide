// answer-local.mjs — credential-free LOCAL fixture. NOT for deployment, never calls AI.
// Intent-aware, conversational 店员 reply grounded ONLY in the retrieval result.
// Greetings / smalltalk get a natural human response (no product dump); product
// queries get a spoken-style recommendation. Retrieval stats live in the UI
// grounding strip, never recited in the reply. The live phase swaps in QCA.
import { isChat } from './intent.mjs';

export async function* localAnswer({ retrieval, signal }) {
  const { filters, grounding, relaxed, products } = retrieval;
  const q = String(retrieval.query || '').trim();
  const ip = filters.ip[0];
  const cat = filters.category;
  const parts = [];

  if (retrieval.intent === 'smalltalk' || (isChat(q) && !ip && !cat)) {
    if (/你是谁|你叫什么|你能|你会|怎么用|如何使用|帮助|help/i.test(q)) {
      parts.push('我是灵犀导购，只推真实在售商品。说 IP / 品类 / 预算 / 送谁，我来挑。');
    } else if (/(谢谢|感谢|多谢|辛苦了)/.test(q)) {
      parts.push('不客气～想再挑随时叫我。');
    } else {
      parts.push('你好呀～我是灵犀导购。说个 IP、品类或预算，我帮你在真实在售里挑。');
    }
  } else if (grounding.matched === 0 || products.length === 0) {
    parts.push('没找到完全符合的。换个 IP、放宽预算或只说品类，我再帮你找。');
  } else {
    if (relaxed.includes('price') && ip) parts.push(`「${ip}」这价位暂时没有，看看它其他的：`);
    else if (relaxed.includes('category') && ip) parts.push(`「${ip}」没${cat || '这品类'}，看它其他周边：`);
    else if (relaxed.includes('keyword')) parts.push('没找到完全符合的，先看看这些：');
    const t = products[0];
    parts.push(`最推荐「${t.name}」，¥${t.price}${filters.gift ? '，送人合适' : ''}。`);
    if (products.length > 1) parts.push(`其余 ${products.length - 1} 件在下面卡片里，看中跟我说。`);
  }

  const reply = parts.join('');
  for (const chunk of reply.match(/[\s\S]{1,6}/g) || []) {
    if (signal?.aborted) return;
    yield chunk;
    await new Promise(r => setTimeout(r, 12));
  }
}
