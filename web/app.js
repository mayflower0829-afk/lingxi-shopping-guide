import { createConversationStream } from '/helpers/conversation-stream.mjs';
import * as pet from '/helpers/pet.mjs';
import { createOffline } from '/helpers/offline.mjs';

const $ = id => document.getElementById(id);
const base = '/functions/v1/app/api/guide';
const errorText = {
  invalid_request: '消息格式有误，换个说法再试试。',
  payload_too_large: '消息太长了，缩短一点再发。',
  rate_limited: '问得有点快，稍等一下再试。',
  not_configured: 'AI 导购还没接入实时服务，当前为本地演示。',
  service_unavailable: '服务暂时不可用，输入已保留，稍后再试。',
  not_found: '接口不存在。',
  stream_unavailable: '连接中断了，内容已保留，可以重新问一次。',
};
let mode = 'local-demo', sending = false, active = null, currentStore = 'wanwu';
let offline = false, offlineEngine = null;

// Per-store conversation memory. A refresh should not wipe the conversation:
// the shopkeeper already knows what you asked, so we keep the last turns in
// this browser only (no account, no server-side transcript for the visitor).
const HISTORY_KEY = 'ww-thread-v1';
let history = [];

function loadHistory(storeId) {
  history = [];
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    const data = raw ? JSON.parse(raw) : null;
    if (data && data.store === storeId && Array.isArray(data.turns)) history = data.turns.slice(-12);
  } catch { history = []; }
}

function persistHistory() {
  try { localStorage.setItem(HISTORY_KEY, JSON.stringify({ store: currentStore, turns: history.slice(-12) })); }
  catch { /* storage full or blocked: conversation memory is best-effort */ }
}

const notice = text => { $('notice').textContent = text || ''; $('notice').hidden = !text; if (text) clearTimeout(notice._t), notice._t = setTimeout(() => notice(''), 4200); };
const setTheme = theme => { document.documentElement.dataset.theme = theme; try { localStorage.setItem('ww-theme', theme); } catch {} };

function el(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }

function renderExamples(examples) {
  const box = $('examples'); box.replaceChildren();
  for (const q of (examples || []).slice(0, 4)) {
    const chip = el('button', 'example-chip', q); chip.type = 'button';
    chip.onclick = () => { $('prompt').value = q; autoGrow(); ask(q); };
    box.append(chip);
  }
}

function priceLabel(price) {
  if (price.max != null && price.min != null) return `¥${price.min}–${price.max}`;
  if (price.max != null) return `≤ ¥${price.max}`;
  if (price.min != null) return `≥ ¥${price.min}`;
  if (price.target != null) return `约 ¥${price.target}`;
  if (price.cheap) return '平价优先';
  return null;
}

function renderGrounding(turn) {
  const g = turn.grounding, f = turn.filters; if (!g) return;
  const box = turn.groundingEl; box.replaceChildren(); box.hidden = false;
  const head = el('div', 'grounding-head');
  head.append(el('b', null, String(g.matched)), ' / ', el('b', null, String(g.total)), ' 件');
  box.title = `基于 ${g.total} 件真实在售商品，命中 ${g.matched} 件`;
  box.append(head);
  const chips = el('div', 'filters');
  for (const ip of f.ip || []) chips.append(el('span', 'filter-chip', ip));
  if (f.category) chips.append(el('span', 'filter-chip', f.category));
  const pl = priceLabel(f.price || {}); if (pl) chips.append(el('span', 'filter-chip', pl));
  if (f.gift) chips.append(el('span', 'filter-chip', '送礼'));
  if (f.spot) chips.append(el('span', 'filter-chip', '现货'));
  for (const kw of f.keywords || []) chips.append(el('span', 'filter-chip', kw));
  if (chips.childElementCount) box.append(chips);
  if (turn.relaxed?.length) {
    const map = { price: '价格', category: '品类', spot: '现货', keyword: '关键词' };
    box.append(el('div', 'relax-note', `已放宽：${turn.relaxed.map(k => map[k] || k).join('、')}`));
  }
  // Relaxation actions live in the same strip as the conditions they relax.
  // When there are no cards, the empty-state box owns these actions instead.
  if (g.matched > 0) for (const s of turn.suggestions || []) {
    if (s.reset) continue;
    const b = el('button', 'filter-chip is-btn', s.label); b.type = 'button';
    b.onclick = () => send({ adjust: s.adjust }, '调整条件：' + s.label);
    box.append(b);
  }
  const reset = el('button', 'grounding-reset', '清空条件'); reset.type = 'button';
  reset.title = '清除跨轮累积的筛选条件，重新开始';
  reset.onclick = () => send({ reset: true }, '重置全部条件');
  box.append(reset);
}

function renderCards(turn) {
  const grid = turn.cardsEl; grid.replaceChildren(); grid.hidden = false;
  if (!turn.products.length) {
    const empty = el('div', 'empty-state');
    empty.append(el('div', 'empty-title', '没有匹配的商品'));
    const chips = el('div', 'empty-chips');
    for (const s of turn.suggestions || []) {
      const b = el('button', 'example-chip', s.label); b.type = 'button';
      b.onclick = () => s.reset ? send({ reset: true }, '重置全部条件') : send({ adjust: s.adjust }, '调整条件：' + s.label);
      chips.append(b);
    }
    empty.append(chips); grid.append(empty); return;
  }
  for (const p of turn.products) {
    const card = el('article', 'card');
    // One tag, only when it adds information the name doesn't already carry.
    if (p.ip && p.ip !== '待分类' && !p.name.includes(p.ip)) card.append(el('span', 'tag', p.ip));
    const nameEl = el('div', 'card-name', p.name); nameEl.title = p.name; card.append(nameEl);
    const price = el('div', 'card-price'); price.append(el('small', null, '¥'), String(p.price));
    card.append(price);
    const meta = el('div', 'card-meta');
    const stockCls = p.stock <= 2 ? 'stock low' : p.stock >= 5 ? 'stock ok' : 'stock';
    meta.append(el('span', stockCls, `库存 ${p.stock}`), el('span', null, p.saleType || '现货'));
    card.append(meta);
    grid.append(card);
  }
}

function setState(turn, state) {
  turn.state = state;
  turn.bubbleEl.classList.toggle('typing', state === 'running');
  const s = turn.stateEl;
  if (state === 'failed') {
    s.className = 'turn-state failed'; s.replaceChildren();
    s.append('已中断 ');
    if (turn.payload) {
      const retry = el('button', 'grounding-reset', '重试'); retry.type = 'button';
      retry.onclick = () => { if (!sending) send(turn.payload, turn.display); };
      s.append(retry);
    }
    s.hidden = false;
  }
  else if (state === 'interrupted') { s.className = 'turn-state'; s.textContent = '已停止'; s.hidden = false; }
  else { s.hidden = true; }
  // Screen readers should wait for the whole reply, not read every streamed chunk.
  turn.rootEl?.setAttribute('aria-busy', state === 'running' ? 'true' : 'false');
}

function appendTurns(text) {
  $('welcome').hidden = true;
  const thread = $('thread');
  const user = el('div', 'turn user');
  user.append(el('div', 'turn-avatar', '你'));
  const ub = el('div', 'turn-body'); ub.append(el('div', 'bubble', text)); user.append(ub);
  const asst = el('div', 'turn assistant');
  asst.setAttribute('aria-busy', 'true');
  const ava = el('img', 'turn-avatar cat-ava'); ava.src = '/assets/pet-hua.png'; ava.alt = '小花'; asst.append(ava);
  const ab = el('div', 'turn-body');
  const bubble = el('div', 'bubble typing'); const reply = el('div', 'reply'); bubble.append(reply);
  const skRow = el('div', 'duo-cao'); skRow.hidden = true;
  const skAva = el('img', 'turn-avatar cat-ava'); skAva.src = '/assets/pet-cao.png'; skAva.alt = '小草';
  const skBubble = el('div', 'bubble bubble-cao'); const skText = el('div', 'reply'); skBubble.append(skText);
  skRow.append(skAva, skBubble);
  const cards = el('div', 'cards'); cards.hidden = true;
  const grounding = el('div', 'grounding'); grounding.hidden = true;
  const state = el('div', 'turn-state'); state.hidden = true;
  ab.append(bubble, skRow, cards, grounding, state); asst.append(ab);
  thread.append(user, asst);
  const turn = { rootEl: asst, replyEl: reply, bubbleEl: bubble, sidekickEl: skRow, sidekickTextEl: skText, sidekick: '', cardsEl: cards, groundingEl: grounding, stateEl: state, reply: '', products: [], state: 'running' };
  requestAnimationFrame(() => { asst.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
  return turn;
}

function renderSidekick(turn) {
  if (turn.sidekick) { turn.sidekickTextEl.textContent = turn.sidekick; turn.sidekickEl.hidden = false; }
  else turn.sidekickEl.hidden = true;
}

// Remember a finished turn so a refresh can restore the conversation.
function recordTurn(turn) {
  if (!turn) return;
  history.push({
    display: turn.display || '',
    reply: turn.reply || '',
    sidekick: turn.sidekick || '',
    showCards: turn.showCards !== false,
    grounding: turn.grounding || null,
    filters: turn.filters || null,
    relaxed: turn.relaxed || [],
    suggestions: turn.suggestions || [],
    products: turn.products || [],
  });
  persistHistory();
}

// Re-render the remembered conversation without asking the model again.
function restoreThread() {
  for (const item of history) {
    const turn = appendTurns(item.display);
    turn.reply = item.reply || '';
    turn.replyEl.textContent = turn.reply;
    turn.sidekick = item.sidekick || '';
    renderSidekick(turn);
    turn.showCards = item.showCards !== false;
    turn.grounding = item.grounding;
    turn.filters = item.filters;
    turn.relaxed = item.relaxed;
    turn.suggestions = item.suggestions || [];
    turn.products = item.products || [];
    if (turn.showCards) { renderGrounding(turn); renderCards(turn); }
    else turn.groundingEl.hidden = true;
    setState(turn, 'completed');
  }
}

const stream = createConversationStream(frame => {
  if (!active) return true;
  if (frame.event === 'stream-error') throw Error('stream_unavailable');
  let data; try { data = JSON.parse(frame.data); } catch { return false; }
  switch (frame.event) {
    case 'ready':
      active.grounding = data.grounding; active.filters = data.filters; active.relaxed = data.relaxed;
      active.suggestions = data.suggestions || [];
      active.sidekick = data.sidekick || '';
      active.showCards = data.showCards !== false;
      if (active.showCards) renderGrounding(active); else active.groundingEl.hidden = true;
      return false;
    case 'cards':
      if (active.showCards) { active.products = data.products || []; renderCards(active); }
      return false;
    case 'delta':
      active.reply += data.text || ''; active.replyEl.textContent = active.reply; return false;
    case 'done':
      active.reply = data.text || active.reply; active.replyEl.textContent = active.reply;
      active.sidekick = data.sidekick || active.sidekick; renderSidekick(active);
      setState(active, 'completed'); recordTurn(active); return true;
    case 'error':
      setState(active, 'failed'); notice(errorText[data.code] || errorText.service_unavailable); return true;
    default: return false;
  }
});

function finish() {
  sending = false; $('send').disabled = !$('prompt').value.trim(); $('stop').hidden = true;
  petBusy = false; petSay(petSleep ? pet.SLEEP_LINE : pet.summary(petState, petSel)); petRender();
  if (active && active.state === 'running') { setState(active, 'completed'); if (active.reply) recordTurn(active); }
  active = null;
}

async function send(payload, display) {
  if (sending) return;
  sending = true; $('send').disabled = true; $('stop').hidden = false; notice('');
  petBusy = true; petSay(pet.BUSY_LINE); petRender();
  $('prompt').value = ''; autoGrow();
  active = appendTurns(display);
  active.payload = payload; active.display = display;
  if (offline && offlineEngine) {
    let res;
    try { res = offlineEngine.ask({ store: currentStore, ...payload }); }
    catch { setState(active, 'failed'); notice(errorText.service_unavailable); finish(); return; }
    active.reply = res.reply; active.replyEl.textContent = res.reply;
    active.sidekick = res.sidekick; renderSidekick(active);
    active.showCards = res.showCards !== false;
    active.grounding = res.grounding; active.filters = res.filters; active.relaxed = res.relaxed;
    active.suggestions = res.suggestions || []; active.products = res.products || [];
    if (active.showCards) { renderGrounding(active); renderCards(active); } else active.groundingEl.hidden = true;
    setState(active, 'completed'); recordTurn(active); finish(); return;
  }
  const requestId = crypto.randomUUID();
  try {
    await stream.read(async signal => {
      const res = await fetch(`${base}/ask`, {
        method: 'POST', credentials: 'same-origin', signal,
        headers: { 'content-type': 'application/json', 'idempotency-key': requestId },
        body: JSON.stringify({ store: currentStore, ...payload }),
      });
      if (!res.ok || !res.headers.get('content-type')?.includes('text/event-stream')) {
        let code = 'service_unavailable';
        try { code = (await res.json()).error?.code || code; } catch {}
        throw Object.assign(Error(code), { code });
      }
      return res;
    });
  } catch (error) {
    if (active) { setState(active, 'failed'); notice(errorText[error.code] || errorText.stream_unavailable); }
  } finally { finish(); }
}

function ask(text) {
  text = (text || $('prompt').value).trim();
  if (!text) return;
  send({ text }, text);
}

function stop() {
  stream.cancel();
  if (active) { setState(active, 'interrupted'); }
  finish();
}

function autoGrow() { const p = $('prompt'); p.style.height = 'auto'; p.style.height = Math.min(p.scrollHeight, 132) + 'px'; $('send').disabled = sending || !p.value.trim(); }

$('composer').onsubmit = e => { e.preventDefault(); ask(); };
$('stop').onclick = stop;
$('prompt').oninput = autoGrow;
$('prompt').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); ask(); } };
$('theme').onclick = () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
$('clear').onclick = () => {
  stream.cancel(); active = null; sending = false;
  $('thread').replaceChildren(); $('welcome').hidden = false;
  $('stop').hidden = true; $('send').disabled = !$('prompt').value.trim();
  history = []; persistHistory();
  notice('已清空对话');
};
addEventListener('pagehide', () => stream.cancel());

async function loadConfig(storeId) {
  if (offline && offlineEngine) {
    const cfg = offlineEngine.config(storeId || currentStore);
    mode = 'offline'; currentStore = cfg.store || currentStore;
    const sel = $('store-select'); sel.replaceChildren();
    for (const s of cfg.stores) { const o = el('option', null, s.name + (s.sample ? '（样例）' : '')); o.value = s.id; sel.append(o); }
    sel.value = currentStore; sel.onchange = () => switchStore(sel.value);
    const badge = $('mode-badge');
    badge.textContent = '本地'; badge.className = 'badge live';
    badge.setAttribute('aria-label', '本地实时检索 · 店宠口吻');
    badge.title = '检索/意图/多轮在浏览器内对真实目录实时运行；回复为店宠口吻（未接入云端大模型）';
    renderExamples(cfg.examples);
    loadHistory(currentStore); restoreThread();
    return cfg;
  }
  const res = await fetch(`${base}/config${storeId ? `?store=${encodeURIComponent(storeId)}` : ''}`, { credentials: 'same-origin' });
  const cfg = await res.json();
  mode = cfg.mode; currentStore = cfg.store || currentStore;
  const sel = $('store-select'); sel.replaceChildren();
  for (const s of cfg.stores || []) {
    const o = el('option', null, s.name + (s.sample ? '（样例）' : '')); o.value = s.id; sel.append(o);
  }
  sel.value = currentStore;
  sel.onchange = () => switchStore(sel.value);
  const badge = $('mode-badge');
  if (mode === 'live') {
    const raw = cfg.runtime?.modelLabel;
    const label = raw === 'Auto' ? 'Auto 路由' : raw;
    badge.textContent = '';
    badge.className = 'badge live';
    badge.setAttribute('aria-label', `AI 在线 · ${label || 'Cloud Agents'}`);
    badge.title = `回复由 Qoder Cloud Agent（${label || 'Cloud Agents'}）实时生成`;
  }
  else {
    badge.textContent = '演示';
    badge.className = 'badge demo';
    badge.setAttribute('aria-label', '本地演示，不调用 AI');
    badge.title = '当前为本地受控回复，用于演示流程';
  }
  renderExamples(cfg.examples);
  // Restore this shop's remembered conversation (per store).
  loadHistory(currentStore);
  restoreThread();
  return cfg;
}

function switchStore(id) {
  if (id === currentStore) return;
  stream.cancel(); active = null;
  $('thread').replaceChildren(); $('welcome').hidden = false;
  loadConfig(id).then(cfg => notice('已切换接入店铺：' + (cfg.connection?.storeName || id))).catch(() => notice(errorText.service_unavailable));
}

async function start() {
  try { setTheme(localStorage.getItem('ww-theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')); } catch {}
  autoGrow();
  petInit();
  try {
    const h = await fetch(`${base}/health`, { credentials: 'same-origin' });
    if (!h.ok) throw Error('no-backend');
  } catch {
    offline = true;
    try { offlineEngine = await createOffline(); } catch { offline = false; }
  }
  try { await loadConfig(); }
  catch { const b = $('mode-badge'); b.textContent = '未就绪'; b.className = 'badge demo'; b.setAttribute('aria-label', '服务未就绪'); notice(errorText.service_unavailable); }
}
// ---- 店宠活体层：小花/小草 呼吸/打盹/互动，与小程序同款状态机 ----
let petState = pet.initial(), petSel = 'hua', petSleep = false, petBusy = false;
let petSayT = null, petSleepT = null; const petSeq = {}, petAnimT = {};

function petRender() {
  for (const c of pet.CATS) {
    const btn = $('pet-' + c);
    btn.classList.toggle('is-on', petSel === c);
    btn.classList.toggle('is-sleep', petSleep);
    btn.classList.toggle('is-busy', petBusy);
    btn.classList.toggle('is-low', petState[c].mood < 40 && !petSleep);
    btn.querySelector('.pet-zzz').hidden = !petSleep;
  }
  $('pet-feed').setAttribute('aria-label', '喂' + pet.NAMES[petSel]);
  $('pet-play').setAttribute('aria-label', '逗' + pet.NAMES[petSel]);
}
function petSay(text) {
  clearTimeout(petSayT);
  const say = $('pet-say'); say.textContent = text; say.hidden = !text;
  say.classList.toggle('is-cao', petSel === 'cao');
  say.classList.toggle('is-sleep', petSleep);
  petSayT = setTimeout(() => {
    if (!petBusy && !petSleep) { const t = pet.summary(petState, petSel); say.textContent = t; }
  }, 2600);
}
function petArm() { clearTimeout(petSleepT); petSleepT = setTimeout(petDoze, pet.SLEEP_MS); }
function petDoze() { if (petBusy) { petArm(); return; } petSleep = true; petSay(pet.SLEEP_LINE); petRender(); }
function petWake() { if (petSleep) { petSleep = false; petRender(); } petArm(); }
function petAnim(cat, name) {
  const seq = (petSeq[cat] = (petSeq[cat] || 0) + 1);
  const btn = $('pet-' + cat);
  btn.classList.remove(name + '-a', name + '-b');
  void btn.offsetWidth;
  btn.classList.add(name + '-' + (seq % 2 ? 'a' : 'b'));
  clearTimeout(petAnimT[cat]);
  petAnimT[cat] = setTimeout(() => btn.classList.remove(name + '-a', name + '-b'), 700);
}
function petTap(cat) {
  if (!pet.NAMES[cat]) return;
  petWake();
  const r = pet.act(petState, cat, 'pet'); petState = r.state; pet.save(petState);
  petSel = cat; petAnim(cat, 'anim-jump'); petSay(pet.line(cat, 'pet')); petRender();
}
function petInteract(kind, anim) {
  const cat = petSel; petWake();
  const r = pet.act(petState, cat, kind); petState = r.state; pet.save(petState);
  petAnim(cat, anim); petSay(pet.line(cat, kind, r.refused)); petRender();
}
function petInit() {
  petState = pet.load(); petSleep = false;
  petSay(pet.summary(petState, petSel)); petRender(); petArm();
  $('pet-hua').onclick = () => petTap('hua');
  $('pet-cao').onclick = () => petTap('cao');
  $('pet-feed').onclick = () => petInteract('feed', 'anim-nom');
  $('pet-play').onclick = () => petInteract('play', 'anim-pounce');
  addEventListener('pagehide', () => { clearTimeout(petSleepT); clearTimeout(petSayT); });
}

void start();