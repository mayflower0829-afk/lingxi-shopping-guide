// retrieval.mjs — deterministic, application-owned product retrieval.
// This is the anti-hallucination backbone: the agent may ONLY reference products
// returned here, and every card renders from these real catalog rows (authoritative
// price/stock). Statistics-as-foundation shows in HOW: a transparent candidate set,
// explicit parsed filters, and grounding counts — not in the product's theme.
//
// Pure module: no network, no credentials, no platform imports. Shared by the
// Function (server retrieval) and usable in tests.

const NORM = s => String(s ?? '')
  .toLowerCase()
  .replace(/[\s：:·・\-—_/／|｜,，.。!！?？'"""''()（）[\]【】×*#]/g, '');

// Curated aliases for popular IPs. Every catalog IP name is also auto-indexed,
// so exact names always match; these add nicknames / abbreviations / characters.
const IP_ALIASES = {
  '原神': ['原神', 'genshin', '提瓦特', '钟离', '魈', '枫原万叶', '万叶', '雷电将军', '雷神', '神里绫华', '绫华', '甘雨', '宵宫', '优菈', '那维莱特', '卡维', '莫娜', '艾尔海森', '可莉', '派蒙', '琳妮特', '迪卢克', '达达利亚', '公子', '胡桃', '刻晴', '温迪', '纳西妲', '草神', '芙宁娜', '水神', '流浪者', '散兵', '珐露珊', '闲云', '申鹤', '夜兰', '行秋', '香菱', '班尼特', '菲谢尔', '皇女', '北斗', '凝光', '云堇', '烟绯', '罗莎莉亚', '芭芭拉', '琴', '丽莎', '安柏', '凯亚', '诺艾尔', '女仆', '砂糖', '迪奥娜', '早柚', '五郎', '九条裟罗', '八重神子', '神子', '荒泷一斗', '一斗', '托马', '珊瑚宫心海', '心海', '鹿野院平藏', '平藏', '赛诺', '妮露', '多莉', '莱依拉', '绮良良', '林尼', '菲米尼', '夏洛蒂', '娜维娅', '千织', '阿蕾奇诺', '仆人', '克洛琳德', '希格雯', '艾梅莉埃', '卡齐娜', '玛拉妮', '基尼奇', '希诺宁', '恰斯卡', '欧洛伦', '茜特菈莉', '玛薇卡', '火神', '瓦雷莎', '爱可菲', '丝柯克', '梦见月瑞希', '蓝砚', '嘉明', '留云'],
  '崩坏：星穹铁道': ['崩坏星穹铁道', '崩铁', '星穹铁道', '星铁', 'hsr', '开拓者', '丹恒', '三月七', '姬子', '瓦尔特', '黑天鹅', '黄泉', '流萤', '砂金', '真理医生', '卡芙卡', '银狼', '刃', '罗刹', '镜流', '彦卿', '景元', '符玄', '青雀', '停云', '驭空', '素裳', '克拉拉', '希儿', '布洛妮娅', '杰帕德', '白露', '藿藿', '花火', '知更鸟', '波提欧', '翡翠', '云璃', '椒丘', '灵砂', '飞霄', '貊泽', '阿哈', '药师'],
  '重返未来：1999': ['重返未来', '1999', 're1999', 'reverse1999', '维尔汀', '十四行诗', '星锑', '槲寄生', '苏芙比', '未锈铠', '红弩箭', '柏林以东', '狼群', '莉拉妮', '小春雀儿', '约翰提托', '玛丽莲', '百夫长', '夏利', '雾行者', '新巴别塔', '洁西卡', '金蜜儿', '恐怖通', '蓝手帕', '牙仙', '曲娘', '葛天', '伊索尔德', '可燃点', '爱兹拉', '马库斯', '维拉', '北方哨歌', '露西', '卡卡尼亚', '塞梅尔维斯', '笃笃骨', '纸信圈儿', '诺谛卡', '阿尔古斯', '环状水星', '洛佩拉', '图图石子', '芭卡洛儿', '梁月', '冷周六', '无名者'],
  '光与夜之恋': ['光与夜', '光夜', '萧逸', '陆沉', '齐司礼', '夏鸣星', '查理苏'],
  '恋与深空': ['恋与深空', '深空', '沈星回', '黎深', '祁煜', '秦彻', '夏以昼'],
  '未定事件簿': ['未定事件簿', '未定', '夏彦', '左然', '莫弈', '陆景和'],
  '人鱼陷落': ['人鱼陷落', '人鱼', '白楚年', '兰波'],
  '小蘑菇': ['小蘑菇', '安折', '陆沨'],
  '诡秘之主': ['诡秘之主', '诡秘', '克莱恩', '周明瑞', '愚者'],
  '某某': ['某某', '江添', '盛望'],
  '我喜欢你的信息素': ['我喜欢你的信息素', '信息素', '段嘉衍', '路星辞'],
  '葬送的芙莉莲': ['葬送的芙莉莲', '芙莉莲', '葬送', '辛美尔', '菲伦', '休塔尔克'],
  '间谍过家家': ['间谍过家家', '间谍', 'spyfamily', '阿尼亚', '约尔', '黄昏', '洛伊德', '邦德'],
  '鬼灭之刃': ['鬼灭之刃', '鬼灭', '炭治郎', '祢豆子', '善逸', '伊之助', '富冈义勇', '炼狱杏寿郎'],
  '咒术回战': ['咒术回战', '咒术', '五条悟', '虎杖悠仁', '伏黑惠', '钉崎野蔷薇', '夏油杰'],
  '名侦探柯南': ['名侦探柯南', '柯南', '工藤新一', '毛利兰', '灰原哀', '怪盗基德'],
  '火影忍者': ['火影忍者', '火影', '鸣人', '佐助', '卡卡西', '鼬', 'naruto'],
  '海贼王': ['海贼王', '海贼', '路飞', '索隆', 'onepiece', '航海王'],
  '蓝色监狱': ['蓝色监狱', '蓝锁', 'bluelock', '洁世一', '蜂乐回', '凪诚士郎'],
  '排球少年': ['排球少年', '排球', '日向翔阳', '影山飞雄', '及川彻', '孤爪研磨'],
  '魔道祖师': ['魔道祖师', '魔道', '魏无羡', '蓝忘机', '蓝湛'],
  '天官赐福': ['天官赐福', '天官', '谢怜', '花城'],
  '撒野': ['撒野', '蒋丞', '顾飞'],
  '伪装学渣': ['伪装学渣', '伪装', '贺朝', '谢俞'],
  '全球高考': ['全球高考', '全高', '游惑', '秦究'],
  '将进酒': ['将进酒', '沈泽川', '萧驰野'],
  '判官': ['判官', '闻时', '尘不到'],
  '可爱过敏原': ['可爱过敏原', '过敏原', '宋煜', '乐知时'],
  '我行让我上': ['我行让我上', '我行', '简茸', '路柏沅'],
  '188男团': ['188男团', '188', '邵群', '李程秀', '李玉', '简隋英'],
  '奇洛李维斯回信': ['奇洛李维斯回信', '奇洛李维斯', '李维斯', '陈挽', '赵声阁'],
  '新世纪福音战士': ['新世纪福音战士', 'eva', '福音战士', '碇真嗣', '绫波丽', '明日香', '渚薰'],
  '从零开始的异世界生活': ['从零开始的异世界生活', '从零开始', 're0', '雷姆', '拉姆', '爱蜜莉雅', '菜月昴'],
  '第五人格': ['第五人格', '第五', 'identityv'],
  '盗墓笔记': ['盗墓笔记', '盗墓', '吴邪', '张起灵', '小哥', '王胖子'],
  '龙族': ['龙族', '路明非', '楚子航', '恺撒', '诺诺', '绘梨衣'],
  '时光代理人': ['时光代理人', '时光', '程小时', '陆光', '乔苓'],
  '文豪野犬': ['文豪野犬', '文豪', '太宰治', '中原中也', '中岛敦', '芥川龙之介'],
  '链锯人': ['链锯人', '电锯人', 'chainsawman', '电次', '玛奇玛', '帕瓦', '早川秋'],
  '银魂': ['银魂', '坂田银时', '神乐', '土方十四郎', '冲田总悟'],
  '夏目友人帐': ['夏目友人帐', '夏目', '猫咪老师', '斑'],
  '哈尔的移动城堡': ['哈尔的移动城堡', '哈尔', '苏菲', '卡西法'],
  '魔卡少女樱': ['魔卡少女樱', '百变小樱', '小樱', '木之本樱', '李小狼'],
  '魔法少女小圆': ['魔法少女小圆', '小圆', '晓美焰', '鹿目圆', '巴麻美'],
  '初音未来': ['初音未来', '初音', 'miku', 'vocaloid', '镜音铃', '镜音连', '巡音流歌'],
  '三丽鸥': ['三丽鸥', 'sanrio', 'hellokitty', '库洛米', '玉桂狗', '美乐蒂', '帕恰狗', '布丁狗', '大耳狗'],
  '凹凸世界': ['凹凸世界', '凹凸', '金', '格瑞', '雷狮', '安迷修'],
  '非人哉': ['非人哉', '九月', '敖烈', '哪吒'],
  '有兽焉': ['有兽焉', '皮皮', '天禄', '辟邪'],
  '狐妖小红娘': ['狐妖小红娘', '狐妖', '涂山苏苏', '涂山红红', '白月初', '东方月初'],
  '死亡笔记': ['死亡笔记', '夜神月', 'deathnote'],
  '东京喰种': ['东京喰种', '喰种', '金木研', 'tokyoghoul'],
  '东京复仇者': ['东京复仇者', '东复', '武道', '佐野万次郎', 'mikey'],
  '反叛的鲁鲁修': ['反叛的鲁鲁修', '鲁鲁修', 'codegeass', 'c.c'],
  '五等分的花嫁': ['五等分的花嫁', '五等分', '中野三玖', '中野五月', '中野二乃'],
  '四月是你的谎言': ['四月是你的谎言', '四月', '有马公生', '宫园薰'],
  '樱兰高校男公关部': ['樱兰高校男公关部', '樱兰', '男公关部', '须王环', '藤冈春绯'],
  '元气少女结缘神': ['元气少女结缘神', '结缘神', '巴卫', '奈奈生'],
  '约会大作战': ['约会大作战', '约战', '时崎狂三', '狂三', '夜刀神十香'],
  '偶像梦幻祭': ['偶像梦幻祭', 'ensemblestars', 'es', '天祥院英智', '日日树涉'],
  '世界计划': ['世界计划', 'pjsk', 'projectsekai', '啤酒烧烤', '星乃一歌', '天马咲希'],
  '美妙天堂': ['美妙天堂', 'pripara', '真中啦啦'],
  '偶像活动': ['偶像活动', 'aikatsu', '星宫莓'],
  'Free!男子游泳部': ['free', '男子游泳部', '七濑遥', '橘真琴', '松冈凛', '叶月渚'],
  '二哈和他的白猫师尊': ['二哈和他的白猫师尊', '二哈', '墨燃', '楚晚宁'],
  '我家大师兄脑子有坑': ['我家大师兄脑子有坑', '大师兄', '东方纤云', '印飞星'],
  '斩神': ['斩神', '林七夜', '安卿鱼'],
  '道诡异仙': ['道诡异仙', '道诡', '李火旺', '诸葛渊'],
  '沧元图': ['沧元图', '孟川', '柳七月'],
  '我不是戏神': ['我不是戏神', '戏神', '陈伶'],
  '十日终焉': ['十日终焉', '终焉', '齐夏', '楚天秋'],
  '我在无限游戏里封神': ['我在无限游戏里封神', '无限游戏', '白柳', '塔维尔'],
  '苏丹的游戏': ['苏丹的游戏', '苏丹', '阿尔图', '奈费勒'],
  '偷星9月天': ['偷星9月天', '偷星', '九月天', '琉星', '沧月'],
  '凸变英雄': ['凸变英雄', 'to be hero'],
  '暗河长明': ['暗河长明'],
  '囚于永夜': ['囚于永夜'],
  '悬日': ['悬日'],
  '台风眼': ['台风眼'],
  '四面佛': ['四面佛'],
  '袭夺': ['袭夺'],
  '欲言难止': ['欲言难止'],
  '营业悖论': ['营业悖论'],
  '不健全关系': ['不健全关系'],
  '女寝皆是修罗场': ['女寝皆是修罗场', '女寝'],
  '放学等我': ['放学等我'],
  '从万米高空降临': ['从万米高空降临', '万米高空'],
  'BE狂魔求生系统': ['be狂魔求生系统', 'be狂魔'],
  '19天': ['19天', 'old先', '贺天', '莫关山'],
  '哑舍': ['哑舍', '甘罗', '老板', '扶苏'],
  '哭泣少女乐队': ['哭泣少女乐队', 'gbc', 'girlsbandcry', '井芹仁菜'],
  '防风铃': ['防风铃', 'windbreaker', '樱遥'],
  '黑执事': ['黑执事', '塞巴斯蒂安', '夏尔', 'blackbutler'],
};

const CATEGORY_ALIASES = {
  '盲盒': ['盲盒', '盒蛋', '盒玩', '盲盒娃娃', '随机款', '扭蛋'],
  '立牌': ['立牌', '亚克力立牌', '站牌', '立绘牌', '人形立牌'],
  '挂件': ['挂件', '挂饰', '钥匙扣', '挂坠', '吊坠', '亚克力挂件', '挂链'],
  '吧唧': ['吧唧', '徽章', '胸针', 'badge', '马口铁', '摇摇乐', '缶徽章'],
  '卡片纸品': ['卡片', '纸品', '相卡', '镭射票', '收藏卡', '明信片', '票夹', '卡牌', '小卡', '拍立得', '色纸', '纪念票', '纸片'],
  '其他周边': ['毛巾', '摆件', '流沙', '娃娃', '玩偶', '毛绒', '公仔', '手办', '模型', '文具', '贴纸', '海报', '抱枕', '杯子', '马克杯', '亚克力摆件', '挂式毛巾'],
};
// Generic merch words mean "any category", not a hard filter to 其他周边.
const GENERIC_MERCH = ['周边', '谷子', 'goods', ' merchandise', '商品', '东西', '货'];

const STOPWORDS = ['有没有', '有没有什么', '有什么', '我想', '想要', '想', '我要', '要', '我', '想找', '找', '推荐', '给我', '帮我', '帮', '看看', '看', '什么', '哪些', '哪个', '哪种', '吗', '呢', '啊', '吧', '的', '了', '适合', '送', '送给', '朋友', '闺蜜', '男友', '女友', '男朋友', '女朋友', '同学', '同事', '生日', '礼物', '礼品', '伴手礼', '预算', '左右', '以内', '以下', '以上', '之内', '之上', '封顶', '不超过', '低于', '高于', '大于', '小于', '最多', '至少', '控制在', '便宜', '平价', '实惠', '现货', '大概', '大约', '上下', '块', '元', '钱', '价位', '价格', '多少', '一些', '点', '个', '件', '款', '种', '类', '比较', '稍微', '贵', '高端', '学生党', '学生', '可以', '能', '请问', '一下', '之类', '等等', '还有', '或者', '以及', '喜欢', '爱', '入坑', '坑', '新手', '老粉', '粉丝', '随便', '好玩', '有趣', '好看', '可爱', '起',
  // Conversational fillers: these must never become product search terms.
  '你好呀', '你好', '您好', '哈喽', '嗨', '喂', '在吗', '在么', '在不在', '早上好', '下午好', '晚上好', '早啊', '早安', '晚安', 'hello', 'hi', 'hey', 'yo',
  '谢谢', '感谢', '多谢', '辛苦了', '不用了', '不需要了', '先这样', '拜拜', '再见', '够用了',
  '你是谁', '你叫什么', '你叫啥', '你能干嘛', '你能干什么', '你会什么', '你能做什么', '你能帮我什么', '怎么用', '如何使用', '帮助', 'help', '介绍一下你', '介绍下你', '自我介绍', '是机器人吗', '是ai吗', '是真人吗',
  '干嘛', '干什么', '怎么样', '如何', '为什么', '天气', '我爱你', '你真棒', '你真好', '你好厉害', '你好聪明', '陪我聊', '聊聊天', '讲个笑话', '你无聊吗', '你在干嘛'];

function parsePrice(raw) {
  const t = String(raw).replace(/[,，]/g, '');
  let max = null, min = null, target = null;
  const within = t.match(/([0-9]+(?:\.[0-9]+)?)\s*(?:块|元|钱)?\s*(?:以内|以下|之内|封顶)/)
    || t.match(/(?:预算|不超过|低于|最多|控制在|不超过预算)\s*([0-9]+(?:\.[0-9]+)?)/);
  if (within) max = parseFloat(within[1]);
  const around = t.match(/([0-9]+(?:\.[0-9]+)?)\s*(?:块|元|钱)?\s*(?:左右|上下)/)
    || t.match(/(?:大约|大概|约)\s*([0-9]+(?:\.[0-9]+)?)/);
  if (around) target = parseFloat(around[1]);
  const above = t.match(/([0-9]+(?:\.[0-9]+)?)\s*(?:块|元|钱)?\s*(?:以上|起|之上)/)
    || t.match(/(?:高于|超过|大于|至少)\s*([0-9]+(?:\.[0-9]+)?)/);
  if (above) min = parseFloat(above[1]);
  if (target != null && max == null && min == null) { max = Math.round(target * 1.3); min = Math.floor(target * 0.7); }
  const cheap = /便宜|平价|实惠|低价|学生党|省钱|经济|穷/.test(t);
  const pricey = /贵一点|高端|高档|精致|贵些/.test(t);
  return { max, min, target, cheap, pricey };
}

const toCard = r => ({
  id: r['商品ID'], name: r['商品名称'], ip: r['IP'], category: r['品类'],
  price: r['单价(元)'], stock: r['库存'], sku: r['SKU名称'], saleType: r['售卖类型'],
});

export function createRetriever(rows) {
  const ipNames = [...new Set(rows.map(r => r.IP).filter(Boolean))];
  const ipIndex = [];
  for (const ip of ipNames) {
    const aliases = new Set([NORM(ip), ...(IP_ALIASES[ip] || []).map(NORM)]);
    for (const a of aliases) if (a && a.length >= 2) ipIndex.push({ alias: a, ip });
  }
  ipIndex.sort((a, b) => b.alias.length - a.alias.length);
  // Normalized IP names: an alias that equals an IP name ("原神") is an IP-level
  // match, not a character-level one ("钟离"). Used to label card reasons
  // honestly instead of claiming every same-IP item answers the question.
  const ipTokens = new Set(ipNames.map(NORM));
  const catIndex = [];
  for (const [cat, aliases] of Object.entries(CATEGORY_ALIASES))
    for (const a of aliases) { const n = NORM(a); if (n.length >= 2) catIndex.push({ alias: n, cat }); }
  catIndex.sort((a, b) => b.alias.length - a.alias.length);
  const stopIndex = STOPWORDS.map(NORM).filter(s => s.length >= 1).sort((a, b) => b.length - a.length);
  const inStock = rows.filter(r => r['在售'] === '是' && Number(r['库存']) > 0);
  // Knowledge corpus for term grounding: real product names + every known IP
  // alias (character names included). A residual token that appears here is a
  // term we can actually serve; anything else is an unknown request.
  const names = inStock.map(r => NORM(r['商品名称']));
  const aliasTokens = new Set(ipIndex.map(i => i.alias));
  const corpus = [...new Set([...names, ...ipIndex.map(i => i.alias)])].join('\n');

  // Classify residual tokens:
  //  aliasKeywords — known IP / character aliases (the IP filter already owns
  //                  them) → soft ranking only, never a hard filter
  //  nameKeywords  — appear in a real product name  → usable as a hard filter
  //  unknownKeywords — unknown to the catalog → the request cannot be served
  const classify = kws => {
    const list = Array.isArray(kws) ? kws.map(String) : [];
    const nameKeywords = [], aliasKeywords = [], unknownKeywords = [];
    for (const kw of list) {
      if (aliasTokens.has(kw)) aliasKeywords.push(kw);
      else if (names.some(n => n.includes(kw))) nameKeywords.push(kw);
      else if (corpus.includes(kw)) aliasKeywords.push(kw);
      else unknownKeywords.push(kw);
    }
    return { nameKeywords, aliasKeywords, unknownKeywords };
  };

  function parse(text) {
    const raw = String(text ?? '').slice(0, 200);
    const q = NORM(raw);
    const ips = new Set();
    for (const { alias, ip } of ipIndex) if (q.includes(alias)) ips.add(ip);
    let category = null;
    for (const { alias, cat } of catIndex) if (q.includes(alias)) { category = cat; break; }
    const generic = GENERIC_MERCH.some(g => q.includes(NORM(g)));
    if (generic && !category) category = null;
    const price = parsePrice(raw);
    const gift = /送|礼物|礼品|生日|朋友|闺蜜|男友|女友|男朋友|女朋友|同学|同事|伴手礼|交换礼物/.test(raw);
    const spot = /现货/.test(raw);
    // Residual content keywords. IP/character aliases are deliberately NOT masked:
    // a character name (e.g. 钟离) must survive to rank that character's own products
    // above other items sharing the same IP. Only category/generic/price/stopwords go.
    let masked = q;
    for (const { alias } of catIndex) masked = masked.split(alias).join(' ');
    for (const g of GENERIC_MERCH) masked = masked.split(NORM(g)).join(' ');
    masked = masked.replace(/[0-9]+(?:\.[0-9]+)?/g, ' ');
    for (const sw of stopIndex) masked = masked.split(sw).join(' ');
    const keywords = [...new Set(masked.match(/[\u4e00-\u9fa5a-z]{2,}/g) || [])];
    const { nameKeywords, aliasKeywords, unknownKeywords } = classify(keywords);
    return { ips: [...ips], category, price, gift, spot, keywords, nameKeywords, aliasKeywords, unknownKeywords, raw };
  }

  // search(text, { override }) \u2014 override carries the merged multi-turn session
  // filters (see refine.mjs). When present it wins over the freshly parsed values
  // for the dimensions it defines, so follow-ups like "\u4fbf\u5b9c\u70b9 / \u8981\u73b0\u8d27 / \u6362\u706b\u5f71"
  // refine the previous turn instead of restarting from scratch.
  function search(text, { limit = 6, override = null } = {}) {
    const p = parse(text);
    if (override) {
      if (override.ip !== undefined) p.ips = override.ip;
      if (override.category !== undefined) p.category = override.category;
      if (override.price !== undefined) p.price = override.price;
      if (override.gift !== undefined) p.gift = override.gift;
      if (override.spot !== undefined) p.spot = override.spot;
      if (override.keywords !== undefined) p.keywords = override.keywords;
    }
    const priceActive = p.price.max != null || p.price.min != null || p.price.target != null;
    // Keyword grounding: residual terms are classified against the real catalog.
    // A term that appears in a product name filters the pool; an unknown term
    // means the request cannot be served (honest empty state, never a random pick).
    const kw = classify(p.keywords);
    const applyPrice = pool => {
      let out = pool;
      if (p.price.max != null) out = out.filter(r => r['单价(元)'] <= p.price.max);
      if (p.price.min != null) out = out.filter(r => r['单价(元)'] >= p.price.min);
      return out;
    };
    // IP is the shopper's core intent: a HARD filter, never padded with other IPs.
    let base = inStock;
    if (p.ips.length) base = base.filter(r => p.ips.includes(r.IP));
    const constraints = [];
    if (p.category) constraints.push({ key: 'category', fn: pool => pool.filter(r => r['品类'] === p.category) });
    if (priceActive) constraints.push({ key: 'price', fn: applyPrice });
    if (p.spot) constraints.push({ key: 'spot', fn: pool => pool.filter(r => r['售卖类型'] === '现货') });
    if (kw.nameKeywords.length) {
      constraints.push({ key: 'keyword', fn: pool => pool.filter(r => kw.nameKeywords.some(k => NORM(r['商品名称']).includes(k))) });
    }
    const applied = constraints.map(c => c.key);
    const run = keys => { let pool = base; for (const k of keys) pool = constraints.find(c => c.key === k).fn(pool); return pool; };
    let pool = run(applied);
    const relaxed = [];
    // Honest relaxation ladder: drop price first, then category, then spot, then
    // a keyword term. IP is never dropped. An unknown term is never dropped —
    // it means the customer asked for something the shop does not carry.
    for (const drop of ['price', 'category', 'spot', 'keyword']) {
      if (pool.length) break;
      const i = applied.indexOf(drop);
      if (i < 0) continue;
      applied.splice(i, 1); relaxed.push(drop); pool = run(applied);
    }
    // Unknown terms with no other scope: we simply do not carry that product.
    const unknownAlone = kw.unknownKeywords.length && !p.ips.length && !p.category && !priceActive && !p.spot;
    if (unknownAlone) { pool = []; relaxed.push('keyword'); }
    const matched = pool.length;
    const hasSignal = p.ips.length || p.category || priceActive || p.price.cheap || p.spot;
    // Deterministic, grounded "why this card" reasons — derived only from real
    // catalog fields + the effective filters, never invented by the model.
    const reasonsFor = r => {
      const out = [];
      const name = NORM(r['商品名称']);
      // Character-level requests are answered honestly: an item that carries the
      // requested character is marked as such, while other items of the same IP
      // are explicitly labelled "同 IP 其他" instead of pretending to match.
      const charAlias = kw.aliasKeywords.find(k => !ipTokens.has(k) && name.includes(k));
      if (kw.nameKeywords.some(k => name.includes(k))) out.push('款式匹配');
      else if (charAlias) out.push('角色匹配');
      else if (p.ips.length && p.ips.includes(r.IP)) out.push(kw.aliasKeywords.some(k => !ipTokens.has(k)) ? '同 IP 其他' : 'IP 匹配');
      if (p.category && r['品类'] === p.category) out.push('品类相符');
      if (p.price.max != null && r['单价(元)'] <= p.price.max) out.push('符合预算');
      if (p.price.cheap && r['单价(元)'] <= 30) out.push('平价');
      if (p.spot && r['售卖类型'] === '现货') out.push('现货');
      if (r['库存'] >= 5) out.push('库存充足');
      else if (r['库存'] <= 2) out.push('仅剩少量');
      return out.slice(0, 3);
    };
    const scored = pool.map(r => {
      let s = 0;
      if (p.ips.length && p.ips.includes(r.IP)) s += 5;
      for (const k of kw.nameKeywords) if (NORM(r['商品名称']).includes(k)) s += 3;
      for (const k of kw.aliasKeywords) if (NORM(r['商品名称']).includes(k)) s += 2;
      if (p.category && r['品类'] === p.category) s += 1;
      if (p.gift && r['库存'] >= 3) s += 0.5;
      if (p.spot && r['售卖类型'] === '现货') s += 0.5;
      if (p.price.cheap) s += Math.max(0, (30 - r['单价(元)']) / 30);
      if (p.price.target != null) s += Math.max(0, 1 - Math.abs(r['单价(元)'] - p.price.target) / p.price.target);
      if (!hasSignal) s += r['库存'] / 12; // open query: popular, well-stocked picks
      return { r, s };
    });
    scored.sort((a, b) => (b.s - a.s) || (b.r['库存'] - a.r['库存']) || (a.r['单价(元)'] - b.r['单价(元)']));
    const products = [], used = new Set();
    for (const { r } of scored) { // prefer variety of names first
      if (used.has(r['商品名称'])) continue;
      used.add(r['商品名称']); products.push({ ...toCard(r), reasons: reasonsFor(r) });
      if (products.length >= limit) break;
    }
    if (products.length < limit) for (const { r } of scored) { // then fill duplicates
      if (products.length >= limit) break;
      if (products.some(x => x.id === r['商品ID'])) continue;
      products.push({ ...toCard(r), reasons: reasonsFor(r) });
    }
    return {
      products,
      filters: { ip: p.ips, category: p.category, price: p.price, gift: p.gift, spot: p.spot, keywords: p.keywords },
      grounding: { total: rows.length, inStock: inStock.length, matched, returned: products.length },
      relaxed, parsed: p,
      keywords: { used: kw.nameKeywords, alias: kw.aliasKeywords, unknown: kw.unknownKeywords },
    };
  }

  return { search, parse, classify, stats: { total: rows.length, inStock: inStock.length, ips: ipNames.length } };
}