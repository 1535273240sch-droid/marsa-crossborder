// Browser-native, local drawing. The card contains no remote images, fonts or live links.
export function drawBrief(canvas, model) {
  const { rtl, details } = model
  const width = 700,
    height = 594 + Math.max(2, details.length) * 70
  canvas.width = width * 2
  canvas.height = height * 2
  const ctx = canvas.getContext('2d')
  if (!ctx) throw Error('canvas')
  ctx.scale(2, 2)
  ctx.direction = rtl ? 'rtl' : 'ltr'
  const deep = '#103e35',
    ink = '#142f2d',
    muted = '#516b66',
    mint = '#187260',
    stone = '#e3ecea',
    amber = '#8c4418'
  const x = (left, w = 0) => (rtl ? width - left - w : left)
  const rect = (left, y, w, h, color, radius = 0) => {
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.roundRect(x(left, w), y, w, h, radius)
    ctx.fill()
  }
  const font = (px, weight) =>
    weight + ' ' + px + 'px "Segoe UI", "Microsoft YaHei", Tahoma, Arial, sans-serif'
  function write(
    text,
    left,
    y,
    max,
    size = 18,
    weight = 400,
    color = ink,
    align = 'start',
    floor = size - 2,
  ) {
    ctx.textAlign = align
    ctx.textBaseline = 'middle'
    ctx.fillStyle = color
    let px = size
    ctx.font = font(px, weight)
    let line = String(text)
    while (px > floor && ctx.measureText(line).width > max) ctx.font = font(--px, weight)
    if (ctx.measureText(line).width > max) {
      const letters = Array.from(line)
      do {
        letters.pop()
        line = letters.join('') + '…'
      } while (letters.length && ctx.measureText(line).width > max)
    }
    ctx.fillText(line, x(left), y)
  }
  rect(0, 0, width, height, '#ffffff')
  const wash = ctx.createLinearGradient(0, 0, width, 216)
  wash.addColorStop(0, '#e1f1e9')
  wash.addColorStop(1, '#f2f5f5')
  rect(0, 0, width, 222, wash)
  rect(32, 32, 7, 18, mint, 3)
  write('M A R S A', 48, 41, 112, 17, 700, deep)
  write(model.day, 173, 41, 143, 18, 500, muted)
  rect(468, 22, 200, 38, model.demo ? '#fff1df' : '#ffffff', 19)
  write(model.mode, 568, 41, 180, 16, 600, model.demo ? amber : deep, 'center')
  write(model.title, 32, 104, 510, 37, 700, ink, 'start', 25)
  write(model.currency, 668, 106, 100, 21, 650, mint, 'end')
  write(model.scope, 32, 158, 294, 17, 500, muted)
  write(model.health, 668, 158, 328, 17, 500, model.partial ? amber : muted, 'end', 13)
  rect(24, 191, 652, 111, '#d3e2dd', 15)
  rect(25, 192, 650, 109, 'white', 14)
  model.metrics.forEach(([k, v], i) => {
    const center = 106 + i * 162
    if (i) rect(25 + i * 162, 214, 1, 64, stone)
    write(k, center, 221, 144, 16, 500, muted, 'center')
    write(
      v,
      center,
      263,
      144,
      31,
      700,
      i === 3 && !['0', '٠', '—'].includes(String(v)) ? amber : deep,
      'center',
    )
  })
  write(model.heading, 32, 349, 637, 26, 700, deep)
  write(model.advice, 32, 389, 637, 18, 450, ink, 'start', 14)
  rect(24, 427, 652, 43, '#f3f6f5', 8)
  const centers = [40, 281, 391, 499, 607]
  model.headings.forEach((h, j) =>
    write(h, centers[j], 448, j === 0 ? 165 : 102, 16, 600, muted, j === 0 ? 'start' : 'center'),
  )
  if (!details.length) write(model.empty, 350, 535, 620, 18, 500, muted, 'center')
  details.forEach((r, i) => {
    const y = 470 + i * 70
    write(r.label, 40, y + 22, 184, 20, 650, ink, 'start', 16)
    write(r.category, 40, y + 48, 184, 15, 400, muted)
    write(r.quotes, centers[1], y + 33, 96, 19, 500, ink, 'center')
    write(r.median, centers[2], y + 33, 114, 20, 650, ink, 'center', 14)
    write(r.orders, centers[3], y + 33, 84, 19, 500, ink, 'center')
    const risk = r.decision === 'risk'
    const attention = ['trial', 'cost', 'check'].includes(r.decision)
    rect(548, y + 15, 118, 37, risk ? '#fff2e5' : attention ? '#e3f3ea' : '#f0f4f3', 8)
    write(r.action, centers[4], y + 33, 104, 16, 600, risk ? amber : attention ? mint : muted, 'center', 13)
    rect(32, y + 69, 636, 1, stone)
  })
  rect(0, height - 102, 700, 102, '#f3f7f5')
  write(model.basis, 32, height - 65, 636, 17, 550, deep, 'start', 14)
  write(model.definition, 32, height - 32, 636, 16, 400, muted, 'start', 13)
}
