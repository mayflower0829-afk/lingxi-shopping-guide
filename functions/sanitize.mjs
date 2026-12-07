// sanitize.mjs — deterministic output guard for the live reply stream.
//
// The card shows the authoritative price/stock, so the model must never claim
// scarcity ("库存不多", "仅剩最后一件") or contradict it. The model sometimes
// slips into that habit, and a streaming reply cannot be re-edited afterwards,
// so the phrases are removed server-side while the text streams out.
//
// Pure module: no network, no platform imports. The holdback keeps a phrase
// that is split across two stream chunks from leaking half of itself.

const DEFAULT_BANNED = [
  '库存不多', '库存告急', '库存紧张', '库存有限', '库存很少', '快没货了',
  '仅剩', '只剩', '还剩', '手慢无', '抢手', '秒没', '要抢', '赶紧买', '抓紧',
  '库存有限时', '售罄', '已被抢光', '即将售罄',
];

/**
 * @param {{ banned?: string[] }} [options]
 * @returns {{ push: (text: string) => string, flush: () => string, banned: string[] }}
 */
export function createSanitizer({ banned = DEFAULT_BANNED } = {}) {
  const phrases = banned.filter(Boolean).sort((a, b) => b.length - a.length);
  let held = '';
  const longest = phrases.reduce((m, p) => Math.max(m, p.length), 0);

  // Longest suffix of `text` that is a prefix of some banned phrase.
  const partialTail = text => {
    const max = Math.min(longest - 1, text.length);
    for (let len = max; len > 0; len--) {
      const tail = text.slice(-len);
      if (phrases.some(p => p.length > len && p.startsWith(tail))) return tail;
    }
    return '';
  };

  const strip = text => {
    let out = text;
    for (const p of phrases) out = out.split(p).join('');
    // A shopkeeper reply is one short paragraph: drop hard line breaks so the
    // model can never split the answer into a mini essay.
    out = out.replace(/[\r\n]+/g, '');
    // Clean up the punctuation a removed phrase leaves behind. Sentence-final
    // marks (? ! 。) are kept — a reply must not lose its question mark.
    out = out.replace(/[，,、；;]\s*(?=[，,、；;])/g, '');
    out = out.replace(/[，,、；;]\s*(?=[～。！!？?])/g, '');
    out = out.replace(/^[，,、；;。\s]+/, '');
    out = out.replace(/[，,、；;\s]+$/, '');
    return out;
  };

  return {
    banned: phrases,
    /** @param {string} text @returns {string} text that is safe to emit now. */
    push(text) {
      const combined = held + String(text ?? '');
      const tail = partialTail(combined);
      const emit = tail ? combined.slice(0, combined.length - tail.length) : combined;
      held = tail;
      return strip(emit);
    },
    /** @returns {string} the remaining held text, safe to emit at end of stream. */
    flush() {
      const rest = held;
      held = '';
      return strip(rest);
    },
  };
}
