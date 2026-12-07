// persona.mjs — 店宠口吻兜底与小草副答，与小程序 guide/core.js 保持一致。
// 人设硬约束：1-3 句口语≤80字、禁 bullet、不复述卡片价格库存与检索统计。
export function fallbackReply(retrieval, merged, query) {
  if (retrieval.intent !== 'shopping') {
    if (/主人|认得我|认识我|你知道我是谁/.test(query)) return '喵！主人你来啦～我和小草都想你了，想挑点什么还是陪我们玩？';
    if (/你好|您好|嗨|hi|hello/i.test(query)) return '你好呀，我是小花，边上的是小草～想挑点什么周边？';
    if (/回家|在哪|哪里/.test(query)) return '喵～我一直守在店里呀，货架就是我的家～想挑点什么跟我说。';
    if (/吃饭|饿|吃/.test(query)) return '刚吃过小鱼干，饱饱的～你要不要也看看货？';
    if (/睡|困/.test(query)) return '有点困了，不过你一来我就精神啦～想挑点什么？';
    return '喵～我在呢。说个 IP、品类或预算，我帮你翻货架。';
  }
  if (!retrieval.products.length) return '唔…这个条件暂时没翻到货，放宽一点试试？下面有几个调整方向。';
  if (merged.ip && merged.ip.length) return `「${merged.ip[0]}」的货翻出来啦，都在卡片里，点开看看喜欢哪个～`;
  if (merged.price && (merged.price.cheap || merged.price.max != null)) return '平价好货挑出来啦，卡片里这几件都对得上预算，点开看看～';
  return '喵呜，翻到好货了！卡片里这几件都符合你的条件，点开看看～';
}

export function sidekickLine(retrieval, merged, query) {
  if (retrieval.intent !== 'shopping') {
    if (/主人|认得我|认识我|你知道我是谁/.test(query)) return '主人！我蹭蹭你～尾巴都竖起来啦，今天想看点什么？';
    if (/你好|您好|嗨|hi|hello/i.test(query)) return '还有我还有我～我是小草，想挑什么尽管说。';
    if (/回家|在哪|哪里/.test(query)) return '我也没乱跑，就蹲在小花边上守货架呢～';
    if (/吃饭|饿|吃/.test(query)) return '我那份小鱼干也吃完啦，饱饱的～';
    if (/睡|困/.test(query)) return '呼…我有点困了，你一来又精神了～';
    return '我在旁边听着呢～说个 IP 或预算，我和小花一起帮你翻。';
  }
  if (!retrieval.products.length) return '没翻到不着急，换个说法我和小花再找找～';
  if (merged.ip && merged.ip.length) return `「${merged.ip[0]}」的货我也帮你盯着呢，点开卡片慢慢挑～`;
  return '我蹲旁边帮你看着呢，看中哪件点开来瞧～';
}