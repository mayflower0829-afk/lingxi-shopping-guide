// intent.mjs — decides whether a message is a shopping request or smalltalk.
// Pure module (no network, no platform imports). Shared by the Function handler,
// the local fixture answerer and the checks.
//
// Why it exists: the retrieval parser extracts residual keywords, and greetings
// like "你好" / "你能干嘛" used to survive as keywords, which flipped the whole
// turn into "shopping" and dumped a card list at the customer. Chat detection
// must therefore be explicit, not inferred from keyword presence alone.

const GREETING = /^(你好|您好|你好呀|嗨|哈喽|喂|在吗|在么|在不在|早上好|下午好|晚上好|早啊|早安|晚安|hi|hello|hey|yo|hola)/i;
const IDENTITY = /(你是谁|你叫什么|你叫啥|你能干嘛|你能干什么|你会什么|你能做什么|你能帮我什么|怎么用|如何使用|帮助|help|介绍一下你|介绍下你|自我介绍|是机器人吗|是ai吗|是真人吗)/i;
const THANKS = /(谢谢|感谢|多谢|辛苦了|好的谢谢|不用了|不需要了|先这样|拜拜|再见|辛苦了|够用了)/;
const CHITCHAT = /(我喜欢你|我爱你|你好厉害|你真棒|你真好|你好聪明|陪我聊|聊聊天|讲个笑话|你无聊吗|你在干嘛|回家了吗|吃饭了吗|睡了吗|在干嘛|干嘛呢|累不累|开心吗|难过吗|我是你的主人|我是你主人|主人|认得我|认识我|你知道我是谁)/;
// Questions about the shop pets themselves ("你回家了吗") are chat, not shopping.
const ABOUT_SELF = /^(你|小花|小草)/;
const QUESTION_END = /(吗|嘛|呢|呀|啊|？|\?)\s*$/;
// Refinement signals: with carried session scope, only these keep a turn shopping.
const REFINE = /(便宜|贵|更多|还有|换个|换一|其它|其他|不要|去掉|再看看|放宽|紧一点|松一点)/;
// Shopping verbs: an unknown term combined with a shopping verb is a real
// request we cannot fulfil (so: honest empty state), not chit-chat.
const SHOPPING_VERB = /(有没有|有没有什么|有木有|想(?:买|要|看|找|来|淘)|我要(?:买|来)|要(?:一个|一只|一款|点)|买|来(?:一|个|点)|帮我(?:挑|找|看|选)|哪(?:个|些|款|种)|多少钱|推荐|挑|选|入手|来个)/;

/** @param {string} text @returns {boolean} true when the message is pure chit-chat. */
export function isChat(text) {
  const t = String(text ?? '');
  if (!t.trim()) return false;
  return GREETING.test(t) || IDENTITY.test(t) || THANKS.test(t) || CHITCHAT.test(t)
    || (ABOUT_SELF.test(t) && QUESTION_END.test(t) && !hasShoppingVerb(t));
}

/** @param {string} text @returns {boolean} true when the message asks for products. */
export function hasShoppingVerb(text) {
  return SHOPPING_VERB.test(String(text ?? ''));
}

/**
 * Intent decision for ONE turn. Session context (carried filters) never turns a
 * greeting back into a shopping turn — the customer must ask again.
 * @param {{ text?: string, parsed?: { ips?: string[], category?: string|null, price?: object, gift?: boolean, spot?: boolean, nameKeywords?: string[], unknownKeywords?: string[] },
 *           merged?: object, browse?: boolean, adjust?: boolean, reset?: boolean }} input
 */
export function decideIntent({ text = '', parsed = {}, merged = {}, browse = false, adjust = false, reset = false } = {}) {
  const priceOn = p => !!(p && (p.max != null || p.min != null || p.target != null || p.cheap));
  const own = !!(parsed.ips?.length || parsed.category || priceOn(parsed.price) || parsed.gift || parsed.spot
    || browse || adjust || reset);
  const nameHit = (parsed.nameKeywords?.length || 0) > 0;
  const unknownHit = (parsed.unknownKeywords?.length || 0) > 0 && hasShoppingVerb(text);
  const chat = isChat(text);
  // Scope carried from earlier turns keeps a refinement turn ("便宜点的") a
  // shopping turn, but a greeting in the middle of that conversation stays chat.
  const sessionScope = !!(merged.ip?.length || merged.category || priceOn(merged.price) || merged.gift || merged.spot);
  // Carried scope only keeps a turn shopping when the turn actually refines the
  // search; arbitrary off-topic chat ("今天天气不错") must not dump cards again.
  const refinement = own || nameHit || unknownHit || browse || adjust || reset
    || hasShoppingVerb(text) || REFINE.test(text);
  const shopping = ((own || nameHit || unknownHit) || (sessionScope && refinement && !chat))
    && !(chat && !own && !unknownHit && !hasShoppingVerb(text));
  return { shopping, chat, own, nameHit, unknownHit, sessionScope, refinement };
}
