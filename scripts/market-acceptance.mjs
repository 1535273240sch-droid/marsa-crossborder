// Only anonymous public observations from the isolated live browser acceptance test.
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import { unzipSync, strFromU8 } from 'fflate'
import { publicRows, uniqueListings } from '../server/public-market.mjs'
const out = path.resolve(process.env.MARSA_RELEASE_DIR || 'release', 'market')
fs.mkdirSync(out, { recursive: true })
const escape = (x) =>
  String(x)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('"', '&quot;')
    .replaceAll('>', '&gt;')
const total = (a, k) => a.reduce((s, g) => s + g[k], 0)
const pages = []
for (const country of ['SA', 'AE']) {
  const title = country === 'SA' ? '沙特阿拉伯' : '阿联酋'
  const { parts } = JSON.parse(fs.readFileSync('qa/run/observations-' + country + '.json', 'utf8'))
  const snapshot = Object.values(parts)
  assert.ok(snapshot.every((p) => !p.error && !p.missing?.length && p.policy === 'published-this-year-v1'))
  const day = parts.offers.period.slice(-10)
  const year = day.slice(0, 4)
  const shops = snapshot.filter((s) => s.currency)
  assert.ok(
    shops.every((s) => new URL(s.sourceQuery).searchParams.get('after') === year + '-01-01T00:00:00'),
  )
  assert.ok(snapshot.every((p) => p.at.startsWith(day)))
  const groups = publicRows(parts, [])
  const priced = total(groups, 'priced')
  const products = uniqueListings(parts)
  assert.equal(products.length, total(groups, 'listings'))
  for (const suffix of ['xlsx', 'csv']) {
    const file = 'market-340-' + country + '.' + suffix
    const bytes = fs.readFileSync('qa/run/' + file)
    if (suffix === 'xlsx') {
      const book = unzipSync(bytes)
      const first = strFromU8(book['xl/worksheets/sheet1.xml'])
      assert.ok(first.includes(day) && first.includes(country))
      assert.equal(first.match(/<row /g).length, groups.length + 1)
      assert.equal(strFromU8(book['xl/worksheets/sheet2.xml']).match(/<row /g).length, products.length + 1)
      assert.doesNotMatch(
        Object.values(book).map(strFromU8Safe).join(''),
        /20(?:1\d|2[0-5])-\d\d-\d\d|<f>|已购评价|热度位置/,
      )
      function strFromU8Safe(x) {
        return strFromU8(x)
      }
    }
    fs.writeFileSync(path.join(out, file), bytes)
  }
  for (const file of [country + '-market-evidence.csv', 'selection-340-' + country + '.png'])
    fs.copyFileSync('qa/run/' + file, path.join(out, file))
  const evidence = parts.posts.received + parts.forum.received
  const groupsHtml = groups
    .map((g) => {
      const offers = products
        .filter((p) => (p.label || p.title) === g.label)
        .sort(
          (a, b) =>
            Number(b.available) - Number(a.available) || (a.price || Infinity) - (b.price || Infinity),
        )
      const price =
        g.low == null
          ? '暂无有效报价'
          : (g.low === g.high ? g.low : g.low + ' – ' + g.high) + ' ' + parts.offers.currency
      const action = {
        risk: '核查投诉',
        verify: '核对站内需求',
        observe: '继续观察',
        price: '仅供比价',
        unpriced: '缺少在售报价',
      }[g.action]
      return (
        '<details data-priced="' +
        Number(!!g.priced) +
        '"><summary><strong>' +
        escape(g.label) +
        '</strong><span>' +
        g.priced +
        ' / ' +
        g.listings +
        ' 款</span><b>' +
        price +
        '</b><span>' +
        action +
        '</span></summary>' +
        offers
          .map((p) => {
            assert.ok(shops.some((s) => p.url.startsWith(s.link)))
            return (
              '<a target="_blank" rel="noopener noreferrer" href="' +
              escape(p.url) +
              '">' +
              escape(p.title) +
              ' ↗<span>' +
              escape(p.shop) +
              ' · ' +
              (p.available ? p.price || '未定价' : '缺货') +
              '</span></a>'
            )
          })
          .join('') +
        '</details>'
      )
    })
    .join('')
  pages.push(
    '<section id="' +
      country +
      '" ' +
      (country === 'AE' ? 'hidden' : '') +
      '><div class="top"><div><small>' +
      day +
      '　·　' +
      shops.map((s) => s.name).join(' / ') +
      '</small><h1>' +
      title +
      '选品核对表</h1></div><a class="download" href="market-340-' +
      country +
      '.xlsx" download>下载 Excel ↓</a></div><div class="stats">' +
      [
        ['当年上新', products.length],
        ['有效在售报价', priced],
        ['当日热搜', parts.trends.accepted],
        ['地区话题样本', evidence],
        ['识别求购', total(groups, 'buy')],
      ]
        .map(([name, n]) => '<div>' + name + '<b>' + n + '</b></div>')
        .join('') +
      '</div><p>只看 ' +
      year +
      ' 年。每家按发布日期倒序最多取 30 款，热搜限近 24 小时，话题限近 14 天。' +
      (!total(groups, 'buy') ? '此次样本没有识别出商品求购。' : '') +
      '标价和上新顺序不能证明销量。</p><div class="line"><h2>商品分组 · ' +
      groups.length +
      '</h2><label><input type="checkbox"> 只看有效报价</label></div><small>展开分组查看原始商品和商户链接。数量为有效报价数 / 目录数。</small><div class="list">' +
      groupsHtml +
      '</div><footer><a href="' +
      country +
      '-market-evidence.csv" download>来源明细 CSV</a>　<a href="selection-340-' +
      country +
      '.png">工作台截图</a>　采集时间 ' +
      parts.offers.at.slice(11, 19) +
      ' UTC</footer></section>',
  )
  console.log(
    'PASS ' + country,
    day,
    products.length,
    'listings',
    priced,
    'priced',
    groups.length,
    'groups',
    evidence,
    'sampled',
    total(groups, 'buy'),
    'inquiries',
  )
}
const html =
  '<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; script-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'"><title>泊岸 · 公开市场实采</title><style>body{margin:0;background:#f4f7f6;color:#1b3838;font:15px/1.6 "Microsoft YaHei",sans-serif}main{max-width:990px;margin:auto;padding:28px 5vw}nav,.line,.top,details a{display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap}nav{margin-bottom:44px}nav strong{letter-spacing:2px}button,a{cursor:pointer;color:#12615a;text-decoration:none}button,.download{font:inherit;border:0;border-radius:9px;padding:9px 17px}button{background:transparent}button[aria-pressed=true],.download{background:#124e47;color:white}h1{font-size:clamp(23px,4vw,34px);margin:6px 0}small,footer,p{color:#55716d}h2{font-size:19px;margin-bottom:6px}.stats{display:flex;flex-wrap:wrap;border-radius:16px;background:linear-gradient(112deg,#dcefe8,#e8eeef);padding:16px;margin:20px 0}.stats div{flex:1 0 100px;padding:8px 14px;color:#45645d}.stats b{display:block;font-size:29px;color:#17473e}p{max-width:880px}.list{background:white;border-radius:14px;padding:4px 22px;margin:16px 0}details{border-bottom:1px solid #e8eeeb}summary{display:grid;grid-template-columns:2fr 1fr 1.6fr 1fr;padding:17px 0;cursor:pointer;gap:10px;align-items:center;overflow-wrap:anywhere}summary span{color:#617971;font-size:13px}summary strong:before{content:"＋ ";color:#16816c}details[open] strong:before{content:"− "}details a{padding:11px 18px;background:#f6faf9;font-size:14px;overflow-wrap:anywhere}details a span{color:#60736c}footer{font-size:13px}a:hover{text-decoration:underline}section:has(input:checked) details[data-priced="0"]{display:none}@media(max-width:620px){summary{grid-template-columns:1fr 1fr}nav{margin-bottom:20px}.list{padding:5px 12px}.stats div{padding:4px 8px}}</style><main><nav><strong>泊岸 MARSA　/　公开市场实采</strong><div><button aria-pressed="true" data-market="SA">沙特</button><button aria-pressed="false" data-market="AE">阿联酋</button></div></nav>' +
  pages.join('') +
  '</main><script>for(const b of document.querySelectorAll("button"))b.onclick=()=>{for(const x of document.querySelectorAll("button"))x.setAttribute("aria-pressed",String(x===b));for(const s of document.querySelectorAll("section"))s.hidden=s.id!==b.dataset.market}</script></html>'
fs.writeFileSync(path.join(out, 'index.html'), html)
