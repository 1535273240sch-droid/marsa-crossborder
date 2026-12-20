import { candidate } from './advisor.mjs'
import { digits } from './domain.mjs'

export const insightCategories = [
  'electronics',
  'home',
  'auto',
  'beauty',
  'baby',
  'fashion',
  'outdoor',
  'kitchen',
  'pets',
  'office',
  'other',
]

// The first entry is the label. Keep unrelated accessories in separate groups.
const names = {
  electronics: [
    '便携风扇|手持风扇|迷你风扇|portable fan|handheld fan|hand held fan|mini fan|مروحة محمولة|مروحة يد|مروحة صغيرة',
    '耳机|耳麦|magnetic neckband bluetooth|耳塞式耳机|headphone|headset|earphone|earbud|airpods|سماعات رأس|سماعة رأس|سماعات بلوتوث|سماعات اذن|سماعات لاسلكية|سماعات|ايربودز|اير بودز|سماعه بلوتوث',
    '充电宝|移动电源|power bank|powerbank|بنك طاقة|باور بانك|باور بنك|شاحن متنقل|بطارية متنقلة|باوربانك|بور بنك',
    '手机壳|手机套|保护壳|phone case|phone cover|mobile cover|iphone case|iphone cover|كفر جوال|غطاء هاتف|كفر ايفون|جراب موبايل|جراب ايفون',
    '手机贴膜|钢化膜|screen protector|واقي شاشة|حماية شاشة',
    '手机支架|phone stand|phone holder|phone mount|حامل جوال|حامل هاتف',
    '手机充电器|充电头|phone charger|iphone charger|wall charger|fast charger|شاحن جوال|شاحن سريع|شاحن ايفون|راس شاحن|شاحن حائط|wall cahrger',
    '数据线|充电线|usb a to usb c cable|usb a to l cable|usb c to usb c cable|charging cable|usb cable|كابل شحن|سلك شاحن|usb c to lightning cable|سلك شحن|كيبل شحن',
    '无线充电器|wireless charger|شاحن لاسلكي',
    '智能手表|智能腕表|smartwatch|smart watch|ساعة ذكية',
    '蓝牙音箱|蓝牙音响|bluetooth speaker|مكبر صوت بلوتوث',
    '平板电脑|tablet|ipad|تابلت|ايباد',
    '笔记本电脑|laptop|لابتوب|لاب توب',
    '手机|智能手机|smartphone|mobile phone|جوال|هاتف ذكي',
    '苹果手机|iphone|ايفون',
    '相机镜头|camera lens|camera lenses|autofocus lens|macro lens|zoom lens|عدسة كاميرا',
    '相机三脚架|camera tripod|tripod|حامل ثلاثي',
    '存储卡|相机内存卡|存储卡片|memory card|sd card|sdxc|sdhc|cfexpress|بطاقة ذاكرة|كارت ميموري',
    '摄影布光设备|摄影灯|柔光箱|studio light|softbox|monolight|outdoor flash|إضاءة تصوير|إضاءة استوديو',
    '相机热靴配件|camera hot shoe|shoe adapter|ملحقات فلاش الكاميرا',
    '对讲耳机|intercom headset|سماعة اتصال',
    '镜头滤镜|lens filter|nd filter|مرشح عدسة',
    '摄影监视器|camera monitor|شاشة تصوير',
    'HDMI线|hdmi cable|كابل hdmi',
    '相机电池|camera battery|بطارية كاميرا',
    '相机包|camera bag|حقيبة كاميرا',
    '相机|digital camera|mirrorless camera|كاميرا رقمية',
    '麦克风|microphone|ميكروفون',
    '投影仪|投影机|projector|بروجكتر',
    '游戏机|game console|playstation|بلايستيشن',
    '旅行转换插头|travel adapter|travel adaptor|محول سفر',
    '摄影稳定器|gimbal stabilizer|مثبت الكاميرا',
    '手电筒|flashlight|مصباح يدوي|كشاف يدوي',
    '智能音箱|smart speaker|مكبر صوت ذكي',
    '电源插排|power strip|مشترك كهربائي',
    '平板支架|tablet holder|tablet stand|حامل تابلت',
    'USB扩展坞|usb hub|usb c hub|موزع يو اس بي',
    '读卡器|card reader|قارئ بطاقات',
    '旅行充电器|travel charger|شاحن سفر',
    '电动牙刷|electric toothbrush|فرشاة اسنان كهربائية',
    '摄像头检测器|hidden camera detector|كاشف كاميرات',
    '按摩器|massager|جهاز مساج',
  ],
  home: [
    '台式风扇|桌面风扇|desk fan|table fan|مروحة مكتب',
    '落地风扇|落地扇|standing fan|pedestal fan|مروحة عمودية',
    '电风扇|电扇|electric fan|مروحة كهربائية',
    '马克杯|陶瓷杯|陶瓷马克杯|ceramic mug|coffee mug|mug|كوب خزفي|كوب سيراميك|مج قهوة',
    '收纳盒|储物盒|储物箱|收纳箱|storage box|storage bin|صندوق تخزين|علبة تخزين',
    '衣柜收纳架|衣柜收纳盒|closet organizer|wardrobe organizer|منظم دولاب|منظم خزانة',
    '吸尘器|vacuum cleaner|مكنسة كهربائية',
    '扫地机器人|robot vacuum|مكنسة روبوت',
    '加湿器|humidifier|مرطب جو|جهاز ترطيب الهواء',
    '空气净化器|air purifier|منقي هواء',
    '抱枕|靠垫|cushion|وسادة أريكة',
    '枕头|pillow|وسادة',
    '床单|bed sheet|bedsheet|شرشف سرير',
    '椅子|休闲椅|chair|كرسي',
    '地毯|rug|carpet|سجادة',
    '祈祷毯|礼拜毯|prayer mat|prayer rug|سجادة صلاة',
    '斋月灯笼|ramadan lantern|فانوس رمضان',
    '香薰机|香薰扩散器|aroma diffuser|oil diffuser|فواحة عطرية',
    '空调|air conditioner|مكيف',
  ],
  auto: [
    '汽车遮阳挡|汽车遮阳帘|车用遮阳挡|汽车遮阳伞|car sun shade|car sunshade|windshield sun shade|car window shade|ظلة سيارة|مظلة سيارة|شماسة سيارة|واقي شمس للسيارة|ستارة سيارة',
    '车载手机支架|车载支架|car phone holder|car phone mount|phone holder for car|حامل جوال للسيارة|حامل هاتف للسيارة|حامل جوال سيارة',
    '车载充电器|车充|car charger|شاحن سيارة',
    '车载吸尘器|car vacuum|مكنسة سيارة',
    '行车记录仪|dash cam|dashcam|كاميرا سيارة|داش كام',
    '汽车脚垫|car mat|فرش سيارة',
    '汽车座套|car seat cover|غطاء مقعد السيارة',
    '汽车香薰|车载香薰|car air freshener|معطر سيارة',
    '轮胎充气泵|tire inflator|tyre inflator|منفاخ هواء|air compressor|منفاخ إطارات',
  ],
  beauty: [
    '防晒霜|防晒乳|防晒喷雾|sun screen|sunscreen|sunblock|sun cream|واقي شمس|كريم واقي شمس',
    '香水|perfume|fragrance|عطر|عطور',
    '沉香|عود بخور|بخور|oud incense|bakhoor',
    '面部精华|精华液|serum|سيروم',
    '面霜|保湿霜|moisturizer|face cream|مرطب وجه',
    '口红|唇膏|lipstick|أحمر شفاه',
    '化妆刷|makeup brush|فرشاة مكياج',
    '吹风机|电吹风|hair dryer|hairdryer|مجفف شعر|استشوار',
    '直发器|hair straightener|مكواة شعر',
    '洗发水|shampoo|شامبو',
    '剃须刀|shaver|razor|ماكينة حلاقة',
    '散粉|定妆散粉|loose powder|بودرة سائبة|بودرة تثبيت',
    '眉笔|eyebrow pencil|brow pencil|قلم حواجب|قلم محدد الحواجب',
    '唇彩|唇蜜|lip gloss|ملمع شفايف|ملمع شفاه|ملمع الشفاة',
    '唇线笔|lip liner|محدد شفاه|قلم تحديد الشفاه',
    '牙膏|toothpaste|معجون أسنان',
    '美妆蛋|粉扑|beauty sponge|makeup sponge|اسفنج بيوتي|اسفنجة مكياج',
    '指甲油|nail polish|طلاء أظافر|مناكير',
    '爽肤水|facial toner|face toner|تونر',
    '身体乳|body lotion|لوشن للجسم|لوشن لإشراقة الجسم',
    '眼线笔|eyeliner|قلم كحل|ختم كحل|آيلاينر',
  ],
  baby: [
    '婴儿出行套装|stroller travel system|نظام سفر للأطفال',
    '婴儿护理套装|baby grooming set|طقم عناية بالطفل',
    '婴儿梳|baby brush|فرشاة اطفال',
    '婴儿袜|baby socks|جوارب أطفال',
    '婴儿洗浴套装|baby bath set|طقم استحمام الطفل',
    '婴儿餐椅|baby feeding chair|baby high chair|كرسي طعام للاطفال',
    '婴儿学步车|baby walker|مشاية أطفال',
    '婴儿出行套装|travel system stroller|travel system pram|stroller travel system|نظام سفر للطفل',
    '婴儿推车|婴儿车|儿童推车|baby stroller|stroller|pram|عربة أطفال|عربة طفل|عربية أطفال',
    '纸尿裤|尿不湿|diaper|حفاضات',
    '奶瓶|baby bottle|رضاعة أطفال',
    '儿童安全座椅|baby car seat|child car seat|كرسي سيارة للاطفال',
    '婴儿背带|baby carrier|حمالة أطفال',
    '婴儿床|baby crib|baby cot|سرير أطفال',
    '婴儿湿巾|baby wipes|مناديل أطفال',
  ],
  fashion: [
    '腕表|手表|wristwatch|wrist watch|watch|ساعة يد',
    '阿巴亚|阿拉伯长袍|abaya|عباية|عبايات',
    '头巾|hijab|حجاب',
    '鞋子|休闲鞋|运动鞋|跑鞋|shoe|sneaker|حذاء|أحذية',
    '凉鞋|sandal|صندل',
    '太阳镜|墨镜|sunglasses|نظارة شمسية|نظارات شمسية',
    '连衣裙|dress|فستان',
    '购物袋|shopping bag|حقيبة تسوق',
    '手提包|手袋|handbag|حقيبة يد',
    '双肩包|背包|backpack|حقيبة ظهر',
    '钱包|wallet|محفظة',
    '项链|necklace|قلادة',
    '戒指|ring|خاتم',
    'T恤|短袖衫|t shirt|tshirt|تي شيرت',
  ],
  outdoor: [
    '水杯|水壶|运动水瓶|随行杯|保温杯|water bottle|travel cup|travel mug|tumbler|قارورة مياه|قارورة ماء|زجاجة ماء|مطارة ماء|كوب سفر',
    '露营帐篷|帐篷|tent|خيمة',
    '露营椅|折叠椅|camping chair|folding chair|كرسي تخييم',
    '野餐垫|picnic mat|حصيرة رحلات',
    '瑜伽垫|yoga mat|سجادة يوغا',
    '健身哑铃|哑铃|dumbbell|دمبل',
    '自行车|bicycle|دراجة هوائية',
    '旅行箱|行李箱|suitcase|luggage|حقيبة سفر',
    '手电筒|flashlight|مصباح يدوي',
  ],
  kitchen: [
    '厨房收纳架|厨房收纳|厨房置物架|kitchen organizer|kitchen organiser|kitchen rack|منظم مطبخ|رف مطبخ',
    '空气炸锅|air fryer|airfryer|قلاية هوائية|مقلاة هوائية',
    '咖啡机|coffee maker|coffee machine|آلة قهوة|ماكينة قهوة',
    '咖啡磨豆机|coffee grinder|مطحنة قهوة',
    '电热水壶|电水壶|kettle|غلاية ماء',
    '榨汁机|juicer|عصارة',
    '搅拌机|blender|خلاط',
    '饭盒|便当盒|lunch box|lunchbox|صندوق غداء',
    '保鲜盒|food container|food storage container|علبة طعام',
    '厨房秤|kitchen scale|ميزان مطبخ',
    '平底锅|frying pan|مقلاة',
    '锅具|cookware|أواني طبخ',
  ],
  pets: [
    '宠物梳|宠物刷|猫梳|pet brush|cat brush|dog brush|pet comb|فرشاة حيوانات|فرشاة قطط|مشط قطط',
    '猫砂盆|litter box|صندوق رمل القطط',
    '猫砂|cat litter|رمل قطط',
    '猫粮|cat food|طعام قطط|اكل قطط',
    '狗粮|dog food|طعام كلاب',
    '宠物饮水机|cat fountain|pet water fountain|نافورة مياه للقطط',
    '宠物窝|pet bed|cat bed|dog bed|سرير قطط',
    '狗绳|dog leash|مقود كلب',
    '猫玩具|cat toy|لعبة قطط',
  ],
  office: [
    '阅读灯|台灯|reading lamp|desk lamp|مصباح قراءة|مصباح مكتب',
    '笔记本电脑支架|电脑支架|laptop stand|حامل لابتوب',
    '办公椅|电脑椅|office chair|كرسي مكتب',
    '办公桌|office desk|مكتب كمبيوتر',
    '桌面收纳架|桌面收纳|desk organizer|desk organiser|منظم مكتب',
    '键盘|keyboard|لوحة مفاتيح',
    '鼠标|mouse|ماوس|فأرة كمبيوتر',
    '打印机|printer|طابعة',
    '笔记本|notebook|دفتر',
    '文具盒|pencil case|مقلمة',
  ],
}

function normalize(text) {
  return digits(String(text ?? '').normalize('NFKC'))
    .toLowerCase()
    .replace(/[\p{M}ـ]/gu, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/(^| )ال(?=\p{Script=Arabic}{2})/gu, '$1')
}

const aliases = new Map()
const arabicNames = new Map()
const han = /\p{Script=Han}/u
let maxWords = 1
for (const [category, entries] of Object.entries(names)) {
  for (const entry of entries) {
    const [label] = entry.split('|')
    arabicNames.set(label, entry.split('|').find((v) => /\p{Script=Arabic}/u.test(v)) || label)
    for (const name of entry.split('|')) {
      const value = normalize(name)
      const ref = { label, category }
      aliases.set(value, ref)
      maxWords = Math.max(maxWords, value.split(' ').length)
      if (/^[a-z ]+$/.test(value)) aliases.set(value + (/(ch|sh|ss|x)$/.test(value) ? 'es' : 's'), ref)
    }
  }
}
const firstWords = new Set([...aliases.keys()].map((name) => name.split(' ')[0]))
const hanAliases = [...aliases.keys()].filter((name) => han.test(name)).sort((a, b) => b.length - a.length)
function identify(value) {
  if (han.test(value)) {
    const key = hanAliases.find((alias) => value.includes(alias))
    if (key) return aliases.get(key)
  }
  const words = value.split(' ')
  let best,
    longest = 0
  for (let i = 0; i < words.length - longest; i++) {
    if (!firstWords.has(words[i])) continue
    for (let size = Math.min(maxWords, words.length - i); size > longest; size--) {
      const match = aliases.get(words.slice(i, i + size).join(' '))
      if (match) {
        best = match
        longest = size
        break
      }
    }
  }
  return best
}

// A category hint alone is not proof of a product-specific search.
const hints = [
  ['baby', /\b(baby|infant|toddler|maternity|kids)\b|رضع|اطفال|母婴|宝宝|婴儿|儿童/],
  ['pets', /\b(pets?|cat|dog|puppy|kitten)\b|حيوانات|قطط|كلاب|宠物|猫咪|狗狗/],
  ['auto', /\b(car|auto|automotive|vehicle)\b|سيار|汽车|车载|车用/],
  ['kitchen', /\b(kitchen|cooking|baking)\b|مطبخ|厨房|厨具|烘焙/],
  ['office', /\b(office|stationery|desk)\b|مكتب|办公|文具/],
  ['outdoor', /\b(outdoors?|sports?|camping|hiking|fitness)\b|تخييم|رحلات|رياضه|户外|健身|露营/],
  [
    'beauty',
    /\b(beauty|makeup|cosmetics|skincare|skin care|hair care)\b|تجميل|مكياج|بشره|美妆|美容|化妆|护肤/,
  ],
  ['fashion', /\b(fashion|clothes|apparel|clothing|jewelry|footwear)\b|ازياء|ملابس|时尚|服装|服饰|鞋包/],
  [
    'electronics',
    /\b(electronics|mobile|usb|bluetooth|gaming|computer)\b|الكترونيات|كمبيوتر|电子|数码|蓝牙/,
  ],
  ['home', /\b(home|furniture|bedroom|bathroom)\b|منزل|اثاث|家居|家具|家纺/],
]
const news =
  /\b(vs|versus|news|weather|forecast|scores?|match|live stream|election|earthquake|results?|prayer times?|exchange rate|gold price|stock price|movie|league|highlights|world cup|how to|who is|release date)\b|^watch (?:online|now|live|football|movies?|tv|series|cricket|soccer|video)\b|اخبار|مباراه|مباريات|طقس|نتائج|سعر ذهب|اسعار ذهب|مواقيت صلاه|بث مباشر|دوري|زلزال|كاس عالم|比赛|天气|赛程|直播|比分|新闻|汇率|金价|地震|世界杯/
function categoryOf(text) {
  return hints.find(([, pattern]) => pattern.test(text))?.[0]
}
function concept(value) {
  // Keep incompatible numbered models separate, e.g. iPhone 15 and iPhone 16 cases.
  value = value.replace(/(iphone|ايفون)(?=\d)/g, '$1 ')
  const phoneCase = /(?:iphone|ايفون|苹果)\s*\d+(?: pro| max| plus| mini)*\s*(?:case|cover|手机壳|壳)/.test(
    value,
  )
  const entry = phoneCase ? aliases.get('手机壳') : identify(value)
  if (!entry) return null
  const model = value.match(/[a-z]?\d+[a-z]*(?: pro| max| plus| mini)*/g)?.join(' ')
  const label = model ? entry.label + ' ' + model : entry.label
  return { category: entry.category, label }
}

// Only return catalog labels. Free text, names and arbitrary tokens must never become a discussion title.
export function discussionProduct(text) {
  const clean = normalize(text)
    .replace(
      /\b(?:headphones?|earphones?|headset) (?:jack|port|socket|connector)s?\b|منفذ (?:سماعات|سماعه)|耳机(?:孔|插口|接口)/g,
      ' ',
    )
    .replace(/\b(?:smartphone|phone) with (?:a |an )?(?= |$)/g, 'mobile phone ')
    .trim()
  if (news.test(clean)) return null
  const item = concept(clean)
  if (!item) return null
  const base = item.label.split(' ')[0]
  // Never copy prices, order identifiers or arbitrary alphanumeric suffixes from a post.
  const model =
    /(?:\biphone|ايفون|苹果)\s*((?:[1-2]\d|[6-9])(?: pro| max| plus| mini){0,2})(?![a-z0-9])/.exec(clean)
  const suffix = model && ['手机壳', '手机贴膜', '苹果手机', '手机'].includes(base) ? ' ' + model[1] : ''
  return { category: item.category, label: base + suffix, ar: (arabicNames.get(base) || base) + suffix }
}
const dayMs = 86400000
const skuKey = (id) =>
  String(id ?? '')
    .trim()
    .toLowerCase()
function productIndex(products, options) {
  const { at, days, country, demo, white, minMargin, maxCost } = options
  const index = new Map()
  const add = (method, key, item) => {
    if (!key) return
    const ref = method + ':' + key
    const old = index.get(ref)
    if (!old || compareProducts(item, old) < 0) index.set(ref, item)
  }
  for (const p of products) {
    const date = Date.parse(p.sourceTime)
    if (
      !!p.sample !== demo ||
      p.takenDown ||
      !(date <= at && date >= at - days * dayMs) ||
      (p.expiresAt && !(Date.parse(p.expiresAt) > at)) ||
      (p.market?.country && p.market.country !== country)
    )
      continue
    let item = candidate(p, country, demo)
    if (!item) {
      // Captured listings can have neither market growth nor a heat score. Reuse
      // the margin calculation without assigning a synthetic score to the listing.
      const projected = candidate({ ...p, score: 0 }, country, demo)
      item = { ...projected, score: null, heat: null, evidence: projected.evidence - 40 }
    }
    if (
      (white && item.white !== 'yes') ||
      (maxCost != null && !(item.buyCNY != null && item.buyCNY <= maxCost)) ||
      (minMargin != null && !(item.margin != null && item.margin >= minMargin))
    )
      continue
    for (const id of [p.id, p.sourceId, p.sku]) add('sku', skuKey(id), item)
    for (const name of [p.name, p.arabic]) {
      if (!name) continue
      const value = normalize(name)
      add('name', value, item)
      add('alias', concept(value)?.label, item)
    }
  }
  return index
}

function compareProducts(a, b) {
  const loss = (p) => Number(p.profit != null && p.profit <= 0)
  return (
    loss(a) - loss(b) ||
    (b.score ?? -1) - (a.score ?? -1) ||
    b.evidence - a.evidence ||
    b.sourceTime.localeCompare(a.sourceTime) ||
    String(a.id).localeCompare(String(b.id))
  )
}

function matchProduct(bucket, index) {
  if (!bucket.news) {
    for (const method of ['sku', 'name', 'alias']) {
      const keys = method === 'alias' ? [bucket.concept?.label] : bucket[method]
      let best
      for (const key of keys) {
        const value = key && index.get(method + ':' + key)
        if (value && (!best || compareProducts(value, best) < 0)) best = value
      }
      if (best) return { product: best, matchBy: method }
    }
  }
  return { product: null, matchBy: null }
}

function unitOf(row) {
  if (row.source === 'suggest') return 'suggestion'
  if (row.source === 'google_rss') return 'lower_bound'
  if (row.source === 'noon_ads') return 'ad'
  if (row.unit) return row.unit
  if (row.range) return 'range'
  if (row.volume == null && row.rank != null) return 'rank'
  if (row.source === 'google_trends') return 'index'
  return row.volume != null || row.rising != null || row.growthPct != null ? 'count' : 'ad'
}

function collect(rows, { country, demo, days, at }) {
  const offset = country === 'SA' ? 3 : 4
  const localDay = (ms) => Math.floor((ms + offset * 3600000) / dayMs)
  const today = localDay(at)
  const inWindow = []
  for (const row of rows) {
    if (row.country !== country || (row.source === 'demo') !== demo) continue
    const observed = row.observedAt ? Date.parse(row.observedAt) : null
    // Importers encode a date-only column as midnight UTC. At 00:30 in Dubai
    // that marker can still be in the future. RSS/planner times are instants.
    const calendarDate =
      observed != null &&
      observed % dayMs === 0 &&
      ['noon_ads', 'noon_search', 'google_trends', 'custom'].includes(row.source)
    if (observed != null && !(observed <= at || (calendarDate && localDay(observed) <= today))) continue
    const end = row.to ? Date.parse(row.to) / dayMs : observed != null ? localDay(observed) : NaN
    const start = row.from ? Date.parse(row.from) / dayMs : end
    if (!(start <= end && end <= today && end > today - days)) continue
    // Use the publication/daily observation, never the time an old report was re-imported.
    const date = observed != null ? Math.min(end, localDay(observed)) : end
    if (date <= today - days) continue
    const value = normalize(row.term) || row.term?.trim()
    if (value) {
      // A date column can identify distinct daily rows within one exported period.
      const period = observed != null ? { start: date, end: date } : { start, end }
      inWindow.push({ row, value, ...period, date, observed, unit: unitOf(row), age: today - date })
    }
  }
  inWindow.sort((a, b) => b.date - a.date || b.observed - a.observed || b.start - a.start)
  const retained = new Map(),
    buckets = new Map()
  for (const point of inWindow) {
    const { row, value, start, end, unit } = point
    const sku = skuKey(row.sku)
    const isNews = row.category === 'noncommercial' || news.test(value)
    // Google Trends can export the same query in TOP and RISING sections.
    // Keep the change row alongside its index instead of overwriting either.
    const series =
      row.volume == null &&
      !row.range &&
      !row.rank &&
      unit !== 'ad' &&
      (row.rising != null || row.growthPct != null)
        ? 'change'
        : unit
    const ref = JSON.stringify([row.source, value, sku, series, isNews])
    const newer = retained.get(ref)
    if (newer && end >= newer.start) {
      newer.bucket.overlap = true
      continue
    }
    const found = isNews ? null : concept(value)
    const key = isNews ? 'news:' + value : found ? 'item:' + found.label : 'term:' + value
    let bucket = buckets.get(key)
    if (!bucket) {
      bucket = {
        key,
        news: isNews,
        concept: found,
        points: [],
        current: [],
        name: new Set(),
        sku: new Set(),
      }
      buckets.set(key, bucket)
    }
    retained.set(ref, { start, bucket })
    bucket.points.push(point)
    // Older non-overlapping reports remain visible for provenance only.
    if (newer) continue
    bucket.current.push(point)
    if (sku) bucket.sku.add(sku)
    bucket.name.add(value)
    if (row.product) bucket.name.add(normalize(row.product))
    if (row.category && row.category !== 'other' && !bucket.hint)
      bucket.hint = insightCategories.includes(row.category)
        ? row.category
        : categoryOf(normalize(row.category))
  }
  return buckets
}

const logPoints = (value, weight, limit) => Math.min(limit, weight * Math.log10(1 + (value || 0)))
function searchPoints({ unit, row }) {
  const v = row.volume
  switch (unit) {
    case 'count':
      return logPoints(v, 12, 50)
    case 'index':
      return Math.min(35, (v || 0) * 0.35)
    case 'lower_bound':
      return logPoints(v, 7, 30)
    case 'rank':
      return row.rank > 0 ? Math.max(0, 40 - 12 * Math.log10(row.rank)) : 0
    case 'range':
      return row.range ? 10 : 0
    case 'suggestion':
      return 4
    default:
      return 0
  }
}
function adPoints({ row }) {
  return logPoints(row.views, 2, 8) + logPoints(row.clicks, 7, 14) + logPoints(row.orders, 18, 28)
}

function growthOf({ row, unit }) {
  if (['index', 'count'].includes(unit) && row.previous > 0 && row.volume != null)
    return Math.round((10000 * (row.volume - row.previous)) / row.previous) / 100
  return row.growthPct ?? null
}

function measure(bucket) {
  // Choose a single representative observation for each family. Never add
  // indexes, order counts, monthly averages and search counts across reports.
  let search,
    ad,
    searchScore = 0,
    adScore = 0
  const support = new Set()
  for (const point of bucket.current) {
    const { unit, row } = point
    const s = searchPoints(point)
    const a = adPoints(point)
    if (unit !== 'ad' && (!search || s > searchScore)) {
      search = point
      searchScore = s
    }
    if ((unit === 'ad' || a > 0 || row.orders != null) && (!ad || a > adScore)) {
      ad = point
      adScore = a
    }
    if (
      row.source !== 'google_rss' &&
      unit !== 'suggestion' &&
      (s >= 12 || row.orders > 0 || row.clicks >= 5)
    )
      support.add(row.source)
  }
  const lead = search ?? ad
  const { row, unit } = lead,
    metrics = ad?.row
  const companion = bucket.current.find(
    (point) =>
      point !== lead &&
      point.value === lead.value &&
      point.start === lead.start &&
      point.end === lead.end &&
      point.row.source === row.source &&
      point.row.sku === row.sku &&
      point.row.volume == null &&
      (point.row.growthPct != null || point.row.rising),
  )
  const growth = growthOf(lead) ?? companion?.row.growthPct ?? null
  const rising = growth > 0 || (growth == null && !!(row.rising || companion?.row.rising))
  const reasons = []
  const volume = ['index', 'count', 'lower_bound'].includes(unit) ? (row.volume ?? null) : null
  const rank = ['suggestion', 'ad'].includes(unit) ? null : (row.rank ?? null)
  const range = unit === 'range' ? (row.range ?? null) : null
  if (volume > 0 || range) reasons.push(['index', 'lower_bound'].includes(unit) ? 'trend' : 'search')
  if (rank) reasons.push('rank')
  if (rising) reasons.push('rising')
  if (growth < 0) reasons.push('falling')
  if (metrics?.orders > 0) reasons.push('orders')
  if (metrics?.clicks > 0) reasons.push('clicks')
  const noOrders = metrics?.orders === 0 && metrics.clicks >= 20
  if (noOrders) reasons.unshift('noOrders')
  if (support.size > 1) reasons.push('multi')
  if (bucket.current.some((p) => p.unit === 'suggestion')) reasons.push('suggestion')
  const confidence = !support.size ? 'low' : support.size > 1 || metrics?.orders >= 5 ? 'high' : 'medium'
  const change = growth != null ? Math.min(10, Math.max(-10, growth / 10)) : rising ? 5 : 0
  const score = searchScore + adScore + change + (support.size > 1 ? 10 : 0)
  const values = {
    volume,
    unit,
    searchSource: search?.row.source ?? null,
    metricSource: metrics?.source ?? null,
    metricFrom: metrics?.from ?? null,
    searchFrom: search?.row.from ?? null,
    searchTo: search?.row.to ?? null,
    searchDate: search?.row.observedAt ?? null,
    metricTo: metrics?.to ?? null,
    metricDate: metrics?.observedAt ?? null,
    metricTerm: metrics?.term ?? null,
    metricSku: metrics?.sku ?? null,
    rank,
    range,
    growth,
    rising,
    views: metrics?.views ?? null,
    clicks: metrics?.clicks ?? null,
    orders: metrics?.orders ?? null,
    spend: metrics?.spend ?? null,
    revenue: metrics?.revenue ?? null,
  }
  return { values, score, confidence, noOrders, lead, ad, companion, reasons }
}

function makeTopic(bucket, index, options) {
  const { product, matchBy } = matchProduct(bucket, index)
  if (!product && (options.white || options.minMargin != null || options.maxCost != null)) return
  const { values, score, confidence, noOrders, lead, ad, companion, reasons } = measure(bucket)
  const { term } = lead.row
  const label = bucket.concept?.label ?? term
  const category = bucket.news
    ? 'other'
    : bucket.hint || bucket.concept?.category || categoryOf(lead.value) || product?.category || 'other'
  const query = options.query
  if (
    query &&
    ![label, product?.name, ...bucket.name, ...bucket.sku].some((v) => v && normalize(v).includes(query))
  )
    return
  if (options.category !== 'all' && options.category !== category) return

  const unclear =
    !bucket.concept &&
    !product &&
    !bucket.hint &&
    !(values.orders > 0) &&
    !bucket.current.some((p) => p.row.product)
  const weak = confidence === 'low'
  const loss = product?.profit != null && product.profit <= 0
  const discussion = bucket.concept && options.discussions?.get(label)
  const risk = discussion?.verdict === 'risk'
  const watch = bucket.news || unclear || weak || noOrders || loss || risk
  if (weak) reasons.unshift('weak')
  if (loss) reasons.unshift('loss')
  if (bucket.news) reasons.unshift('news')
  else if (unclear) reasons.unshift('unclear')
  if (matchBy) {
    reasons.push(matchBy)
    if (product.margin == null) reasons.push('marginUnknown')
  } else if (!watch) reasons.push('sourcing')
  if (bucket.overlap) reasons.push('overlap')
  if (bucket.points.length > 1) reasons.push('snapshot')
  const age = Math.min(lead.age, ad?.age ?? Infinity)
  const points = Math.round(score * (1 - (0.25 * age) / options.days))
  // Discussion alone can never qualify a product or supply sales, volume, or margin.
  const eligible =
    !watch &&
    bucket.current.some(
      (p) =>
        ['noon_search', 'noon_ads', 'demo'].includes(p.row.source) &&
        (p.row.volume > 0 || p.row.rank > 0 || p.row.orders > 0),
    )
  const bonus = eligible && discussion?.verdict === 'interest' ? Math.min(6, discussion.buy) : 0
  if (risk) reasons.unshift('discussionRisk')
  if (bonus) reasons.unshift('discussionBuy')
  const total = Math.min(watch ? 19 : 100, Math.max(0, points + bonus))
  if (total < options.minScore) return
  const bySource = new Map()
  for (const point of bucket.current) {
    if (!bySource.has(point.row.source)) bySource.set(point.row.source, point)
  }
  const priority = [lead, ad, companion, ...bySource.values(), ...bucket.points].filter(Boolean)
  return {
    id: options.country + ':' + bucket.key,
    ...(discussion ? { discussion, discussionBonus: bonus } : {}),
    term,
    label,
    category,
    terms: [...new Set(priority.map((p) => p.row.term))].slice(0, 20),
    sources: [...new Set(priority.map((p) => p.row.source))],
    score: total,
    confidence: bucket.news || unclear ? 'low' : confidence,
    status: watch ? 'watch' : product ? 'matched' : 'opportunity',
    ...values,
    product,
    matchBy,
    signals: [...new Set(priority)].slice(0, 12).map((p) => p.row),
    signalCount: bucket.points.length,
    reasons,
  }
}

export function analyzeInsights(rows, products, options = {}) {
  const settings = {
    country: options.country ?? 'SA',
    discussions: options.discussions,
    demo: options.demo === true,
    days: Math.min(365, Math.max(1, options.days ?? 30)),
    at: options.at ?? Date.now(),
    category: options.category || 'all',
    perCategory: Math.min(20, Math.max(1, options.perCategory ?? 5)),
    query: normalize(options.query),
    minScore: options.minScore ?? 0,
    minMargin: options.minMargin,
    maxCost: options.maxCost,
    white: options.white,
  }
  const index = productIndex(products, settings)
  const topics = []
  let signals = 0
  for (const bucket of collect(rows, settings).values()) {
    const topic = makeTopic(bucket, index, settings)
    if (topic && (!options.categories || options.categories.includes(topic.category))) {
      topics.push(topic)
      signals += topic.signalCount
    }
  }
  topics.sort(
    (a, b) =>
      Number(a.status === 'watch') - Number(b.status === 'watch') ||
      b.score - a.score ||
      (b.orders ?? 0) - (a.orders ?? 0) ||
      a.id.localeCompare(b.id),
  )
  const groups = []
  const stats = { signals, topics: topics.length, recommended: 0, matched: 0 }
  for (const category of insightCategories) {
    const items = topics
      .filter((t) => t.category === category && t.status !== 'watch')
      .slice(0, settings.perCategory)
    if (items.length) groups.push({ category, items })
    stats.recommended += items.length
    stats.matched += items.filter((t) => t.status === 'matched').length
  }
  return { topics: topics.slice(0, 200), groups, stats }
}
