// refine.mjs — pure multi-turn filter refinement + no-result suggestions.
// No network / credentials / platform imports. The handler persists the merged
// result per visitor+store; retrieval consumes it as `override`.
//
// Semantics: a follow-up refines the previous turn. A dimension mentioned in the
// new message overrides that dimension; dimensions NOT mentioned carry over.
// Explicit reset / "不限X" intents clear dimensions. IP is never silently dropped
// by relaxation (that lives in retrieval), only by an explicit shopper intent.

export const emptyFilters = () => ({
  ip: [], category: null,
  price: { max: null, min: null, target: null, cheap: false, pricey: false },
  gift: false, spot: false, keywords: [],
});

const priceActive = p => p && (p.max != null || p.min != null || p.target != null);

export function mergeFilters(prev, parsed, text) {
  const raw = String(text ?? '');
  const reset = /重置|清空|清除条件|重新找|重新开始|换个话题|不要了|算了/.test(raw);
  const base = reset || !prev ? emptyFilters() : { ...emptyFilters(), ...prev };

  const cheaper = /便宜点|再便宜|便宜些|更便宜|降一点|降价|少一点|平价点/.test(raw);
  const pricier = /贵一点|贵些|提高预算|预算加点|高端点|更好一点/.test(raw);
  const clearIp = /不限ip|ip不限|随便什么ip|不要限定ip/.test(raw.toLowerCase());
  const clearCat = /不限品类|品类不限|随便什么品类|什么都行/.test(raw);
  const clearSpot = /不要现货|无所谓现货|预售也行/.test(raw);

  const ip = parsed.ips.length ? parsed.ips : (clearIp ? [] : base.ip);
  const category = parsed.category != null ? parsed.category : (clearCat ? null : base.category);

  let price = base.price;
  if (priceActive(parsed.price) || parsed.price.cheap || parsed.price.pricey) price = parsed.price;
  else if (cheaper) price = { ...base.price, cheap: true, pricey: false, max: base.price.max != null ? Math.max(1, Math.round(base.price.max * 0.7)) : 30 };
  else if (pricier) price = { ...base.price, cheap: false, pricey: true, max: base.price.max != null ? Math.round(base.price.max * 1.5) : null };

  const gift = parsed.gift ? true : base.gift;
  const spot = parsed.spot ? true : (clearSpot ? false : base.spot);
  // Free-text keywords are turn-specific phrasing, not stable intent: they carry
  // over only for pure refinements ("要现货 / 便宜点"). A turn that introduces a
  // new IP / category / price band starts a fresh topic and must not inherit the
  // previous turn's leftover words.
  const newScope = parsed.ips.length > 0 || parsed.category != null || priceActive(parsed.price);
  const keywords = parsed.keywords.length ? parsed.keywords : (newScope ? [] : base.keywords);

  return { ip, category, price, gift, spot, keywords };
}

// Grounded, actionable suggestions when there is no EXACT match: either the
// candidate set is empty, or the relaxation ladder had to drop a constraint.
// Each maps to an `adjust` patch (or reset) the client can send as a follow-up.
export function buildSuggestions(filters, matched, relaxed = []) {
  if (matched > 0 && !relaxed.length) return [];
  const out = [];
  if (priceActive(filters.price) || filters.price.cheap) out.push({ label: '放宽预算', adjust: { price: emptyFilters().price } });
  if (filters.category) out.push({ label: '不限品类', adjust: { category: null } });
  if (filters.spot) out.push({ label: '接受预售', adjust: { spot: false } });
  if (filters.ip.length) out.push({ label: '不限 IP', adjust: { ip: [] } });
  out.push({ label: '重置全部条件', reset: true });
  return out.slice(0, 4);
}