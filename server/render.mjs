import { createCanvas, loadImage, GlobalFonts } from '@napi-rs/canvas'
import sharp from 'sharp'
import * as ort from 'onnxruntime-node'
import path from 'node:path'
import fs from 'node:fs'
import { root } from './config.mjs'
import { fail } from './store.mjs'

let session
const fontDir = path.join(process.env.WINDIR || 'C:/Windows', 'Fonts')
for (const [file, name] of [
  ['msyhbd.ttc', 'MarsaZH'],
  ['tahomabd.ttf', 'MarsaAR'],
]) {
  if (fs.existsSync(path.join(fontDir, file))) GlobalFonts.registerFromPath(path.join(fontDir, file), name)
}
if (process.platform !== 'win32') {
  for (const [file, name] of [
    ['/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc', 'MarsaZH'],
    ['/usr/share/fonts/truetype/noto/NotoSansArabic-Bold.ttf', 'MarsaAR'],
  ])
    if (fs.existsSync(file)) GlobalFonts.registerFromPath(file, name)
}
// A uniform chromatic backdrop can show through handles or other openings.
// Compare hue independently of luminance, reserving deep shadows and neutrals.
function refineBackdrop(data, w, h, mask) {
  function hue(i) {
    const r = data[i * 4],
      g = data[i * 4 + 1],
      b = data[i * 4 + 2]
    const hi = Math.max(r, g, b),
      lo = Math.min(r, g, b)
    return hi - lo < 40 || hi < 88 ? null : Math.atan2(1.732 * (g - b), 2 * r - g - b)
  }
  let x = 0,
    y = 0,
    edges = 0
  for (let i = 0; i < w * h; i += 3) {
    if (i % w > w * 0.035 && i % w < w * 0.965 && i > w * h * 0.035 && i < w * h * 0.965) continue
    edges++
    const a = hue(i)
    if (a !== null) {
      x += Math.cos(a)
      y += Math.sin(a)
    }
  }
  if (Math.hypot(x, y) < edges * 0.92) return
  const color = Math.atan2(y, x)
  let kept = 0,
    total = 0
  const cleaned = Buffer.from(mask)
  for (let i = 0; i < w * h; i++) {
    const a = hue(i)
    if (a !== null) {
      const distance = Math.acos(Math.cos(a - color))
      const max = Math.max(data[4 * i], data[4 * i + 1], data[4 * i + 2])
      const fraction = Math.min(1, Math.max(0, (distance - 0.23) / 0.12, (186 - max) / 62))
      cleaned[i] = Math.round(mask[i] * fraction)
    }
    if (mask[i] > 128) total++
    if (cleaned[i] > 128) kept++
  }
  if (kept > total * 0.3) cleaned.copy(mask)
}
export async function cutout(buffer, mode, editor = false) {
  const file = sharp(buffer, { limitInputPixels: 24000000, failOn: 'error' })
  const meta = await file.metadata()
  if (!['jpeg', 'png', 'webp'].includes(meta.format) || meta.width < 48 || meta.height < 48)
    fail('invalidImage')
  const limit = editor ? 1600 : 2200
  const original = await file
    .rotate()
    .resize(limit, limit, { fit: 'inside', withoutEnlargement: true })
    .toColourspace('srgb')
    .ensureAlpha()
    .png()
    .toBuffer()
  if (mode === 'keep') return loadImage(original)
  const {
    data,
    info: { width: w, height: h },
  } = await sharp(original).raw().toBuffer({ resolveWithObject: true })
  let mask
  let transparent = 0
  if (meta.hasAlpha) for (let i = 3; i < data.length; i += 4) if (data[i] < 20) transparent++
  if (transparent < w * h * 0.005) {
    const side = 320,
      N = side * side
    const pixels = await sharp(original).removeAlpha().resize(side, side, { fit: 'fill' }).raw().toBuffer()
    const input = new Float32Array(3 * N)
    const mean = [0.485, 0.456, 0.406],
      std = [0.229, 0.224, 0.225]
    let peak = 1
    for (const v of pixels) if (v > peak) peak = v
    for (let i = 0; i < N; i++)
      for (let c = 0; c < 3; c++) input[c * N + i] = (pixels[i * 3 + c] / peak - mean[c]) / std[c]
    try {
      session ??= await ort.InferenceSession.create(path.join(root, 'models/u2netp.onnx'), {
        executionProviders: ['cpu'],
        intraOpNumThreads: 2,
        interOpNumThreads: 1,
      })
      const output = await session.run({
        [session.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, side, side]),
      })
      const pred = output[session.outputNames[0]].data
      let a = Infinity,
        b = -Infinity
      for (const p of pred) {
        a = Math.min(a, p)
        b = Math.max(b, p)
      }
      if (b - a < 0.05) fail('noSubject')
      const small = Buffer.from(pred.map((v) => Math.round((255 * (v - a)) / (b - a))))
      mask = await sharp(small, { raw: { width: side, height: side, channels: 1 } })
        .resize(w, h, { fit: 'fill' })
        .greyscale()
        .raw()
        .toBuffer()
      refineBackdrop(data, w, h, mask)
    } catch (e) {
      if (e.publicCode) throw e
      fail('modelError')
    }
  }
  let x1 = w,
    x2 = 0,
    y1 = h,
    y2 = 0,
    count = 0
  for (let i = 0; i < w * h; i++) {
    const j = 4 * i + 3
    if (mask) data[j] = Math.round(data[j] * Math.min(1, Math.max(0, (mask[i] - 85) / 100)))
    if (data[j] > 100) {
      const x = i % w,
        y = Math.floor(i / w)
      x1 = Math.min(x1, x)
      x2 = Math.max(x2, x)
      y1 = Math.min(y1, y)
      y2 = Math.max(y2, y)
      count++
    }
  }
  if (count < w * h * 0.003 || count > w * h * 0.995) fail('noSubject')
  if (editor)
    return sharp(data, { raw: { width: w, height: h, channels: 4 } })
      .png()
      .toBuffer()
  const margin = 4
  const left = Math.max(x1 - margin, 0),
    top = Math.max(y1 - margin, 0)
  const png = await sharp(data, { raw: { width: w, height: h, channels: 4 } })
    .extract({
      left,
      top,
      width: Math.min(w, x2 + 1 + margin) - left,
      height: Math.min(h, y2 + 1 + margin) - top,
    })
    .png()
    .toBuffer()
  return loadImage(png)
}
function place(ctx, image, x, y, w, h, shadow = false) {
  const ratio = Math.min(w / image.width, h / image.height),
    sw = image.width * ratio,
    sh = image.height * ratio
  const px = x + (w - sw) / 2,
    py = y + (h - sh) / 2
  if (shadow) {
    ctx.save()
    ctx.translate(px + sw * 0.51, py + sh * 0.98)
    ctx.scale(sw * 0.53, Math.min(sh * 0.08, sw * 0.12))
    const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, 1)
    grad.addColorStop(0, 'rgba(28,20,12,0.28)')
    grad.addColorStop(1, 'rgba(28,20,12,0)')
    ctx.fillStyle = grad
    ctx.fillRect(-1, -1, 2, 2)
    ctx.restore()
  }
  ctx.drawImage(image, px, py, sw, sh)
}
function label(ctx, text, x, y, width, size, color) {
  const arabic = /[\u0600-\u06ff]/.test(text)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = color
  ctx.direction = arabic ? 'rtl' : 'ltr'
  do {
    ctx.font = `bold ${size}px "${arabic ? 'MarsaAR' : 'MarsaZH'}", "Microsoft YaHei", "Tahoma", sans-serif`
    size--
  } while (ctx.measureText(text).width > width && size > 9)
  if (ctx.measureText(text).width > width) fail('textLong')
  ctx.fillText(text, x, y)
}
export async function render(job, buffers, progress = () => {}) {
  const n = job.size,
    ctx = createCanvas(n, n).getContext('2d')
  const images = []
  for (let i = 0; i < buffers.length; i++) {
    try {
      images.push(await cutout(buffers[i], job.mode))
    } catch (e) {
      if (e.publicCode) throw e
      fail('invalidImage')
    }
    progress(Math.round(15 + ((i + 1) / buffers.length) * 55))
  }
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, n, n)
  if (job.type === 'white') {
    place(ctx, images[0], n * 0.06, n * 0.06, n * 0.88, n * 0.88)
  } else if (job.type === 'scene') {
    const bg = await sharp(path.join(root, 'assets/scenes', job.scene + '.jpg'))
      .resize(n, n)
      .blur(n * 0.009)
      .png()
      .toBuffer()
    ctx.drawImage(await loadImage(bg), 0, 0)
    const top = job.scene === 'studio' ? '#ecebea' : '#ceb28a'
    const bottom = job.scene === 'studio' ? '#cfcbc6' : '#ad8356'
    const g = ctx.createLinearGradient(0, n * 0.67, 0, n)
    g.addColorStop(0, top)
    g.addColorStop(1, bottom)
    ctx.fillStyle = g
    ctx.fillRect(0, n * 0.67, n, n * 0.34)
    place(ctx, images[0], n * 0.13, n * 0.1, n * 0.74, n * 0.75, true)
  } else if (job.type === 'feature') {
    ctx.fillStyle = '#f2f5f3'
    ctx.fillRect(0, 0, n, n)
    ctx.fillStyle = '#103d38'
    ctx.fillRect(0, n * 0.72, n, n * 0.28)
    place(ctx, images[0], n * 0.15, n * 0.055, n * 0.7, n * 0.61, true)
    const texts = job.text.split('\n')
    texts.forEach((line, i) =>
      label(
        ctx,
        line,
        n * 0.5,
        n * (0.86 + (i - (texts.length - 1) / 2) * 0.077),
        n * 0.87,
        n * (texts.length > 2 ? 0.048 : 0.06),
        '#ffffff',
      ),
    )
  } else {
    const rows = Math.ceil(images.length / 2),
      width = n * 0.5,
      height = n / rows
    for (const [i, img] of images.entries()) {
      const x = (i % 2) * width,
        y = Math.floor(i / 2) * height
      ctx.fillStyle = '#f2f4f5'
      ctx.beginPath()
      ctx.roundRect(x + 0.016 * n, y + 0.016 * n, width - 0.032 * n, height - 0.032 * n, 0.018 * n)
      ctx.fill()
      place(ctx, img, x + width * 0.08, y + height * 0.075, width * 0.84, height * 0.69)
      label(ctx, job.labels[i], x + width * 0.5, y + height * 0.865, width * 0.84, n * 0.033, '#123d37')
    }
  }
  progress(88)
  const out = await ctx.canvas.encode('png')
  const result =
    job.format === 'jpg' ? await sharp(out).jpeg({ quality: 95, mozjpeg: true }).toBuffer() : out
  const thumb = await sharp(out).resize(360).jpeg({ quality: 88 }).toBuffer()
  return { result, thumb }
}
