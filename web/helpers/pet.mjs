// pet.mjs — 店宠状态机（web 版，localStorage 持久化），与小程序 utils/pet.js 同逻辑。
// 店主真猫「小花」(狸花·鼻嘎) 与「小草」(奶牛)。bond 亲密度 / full 饱腹 / mood 心情，均 0-100。
const KEY = 'ww-pet-v2';
const SLEEP_MS = 45000;
const CATS = ['hua', 'cao'];
const NAMES = { hua: '小花', cao: '小草' };
const SLEEP_LINE = '小花和小草睡着了，摸摸叫醒';
const BUSY_LINE = '小花小草翻货架中…';

const LINES = {
  pet: {
    hua: ['（小花凑过来）这个我可以吃吗？', '喵呜！翻到好货了！', '（蹭蹭）再问一句嘛', '小花鼻嘎一亮：有货！'],
    cao: ['（小草打哈欠）慢慢挑，不急', '喵…（尾巴扫了扫）', '（小草趴下）陪你挑', '嗯。（高冷点头）'],
  },
  feed: {
    hua: ['（小花啃小鱼干）咔哧咔哧', '这个我可以吃吗？…真的可以！', '（鼻嘎满足地一亮）好吃！'],
    cao: ['（小草叼走小鱼干）嗯，还行', '喵。（尾巴竖起来）', '（慢慢嚼）不错，继续挑你的'],
  },
  play: {
    hua: ['（小花扑逗猫棒）喵呜！', '（原地起跳）再来再来！', '（追着羽毛转圈）这个我可以吃吗？'],
    cao: ['（小草懒懒抬爪）敷衍一下', '（尾巴扫了扫）逗完了？', '（突然认真）抓到你了'],
  },
  refuse: {
    hua: ['（小花摆爪）吃不下了啦', '（拍拍肚子）已经圆了'],
    cao: ['（小草推开）饱了，高冷拒绝', '喵…（翻身露肚皮）不吃'],
  },
};

const clamp = v => Math.max(0, Math.min(100, Math.round(v)));
const fresh = now => ({ bond: 0, full: 70, mood: 70, ts: now });

export function initial(now = Date.now()) { return { hua: fresh(now), cao: fresh(now) }; }

export function decay(cat, now) {
  const mins = Math.max(0, (now - (cat.ts == null ? now : cat.ts)) / 60000);
  return { bond: clamp(cat.bond), full: clamp(cat.full - mins / 10), mood: clamp(cat.mood - mins / 20), ts: now };
}

export function load(now = Date.now()) {
  let raw = {};
  try { raw = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { raw = {}; }
  const state = {};
  for (const c of CATS) {
    const d = raw[c];
    state[c] = d && typeof d.bond === 'number'
      ? decay({ bond: d.bond, full: d.full, mood: d.mood, ts: d.ts }, now)
      : fresh(now);
  }
  return state;
}

export function save(state) {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* best-effort */ }
}

export function act(state, cat, kind, now = Date.now()) {
  const next = Object.assign({}, state);
  const c = decay(next[cat], now);
  let refused = false;
  if (kind === 'pet') { c.bond = clamp(c.bond + 2); c.mood = clamp(c.mood + 4); }
  else if (kind === 'feed') {
    if (c.full >= 95) refused = true;
    else { c.full = clamp(c.full + 30); c.mood = clamp(c.mood + 6); c.bond = clamp(c.bond + 1); }
  } else if (kind === 'play') { c.mood = clamp(c.mood + 20); c.full = clamp(c.full - 8); c.bond = clamp(c.bond + 2); }
  next[cat] = c;
  return { state: next, refused };
}

export const moodLabel = v => (v >= 70 ? '心情好' : v >= 40 ? '心情一般' : '蔫蔫的');
export const fullLabel = v => (v >= 70 ? '饱饱的' : v >= 40 ? '半饱' : '肚子咕咕叫');
export const summary = (state, cat) => `${NAMES[cat]}：${moodLabel(state[cat].mood)} · ${fullLabel(state[cat].full)} · 亲密 ${state[cat].bond}`;
export function line(cat, kind, refused) {
  const pool = LINES[kind === 'feed' && refused ? 'refuse' : kind][cat];
  return pool[Math.floor(Math.random() * pool.length)];
}
export { KEY, SLEEP_MS, CATS, NAMES, SLEEP_LINE, BUSY_LINE, LINES };