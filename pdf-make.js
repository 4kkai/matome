// 印刷用の紙面（.pr）を、画面の配置のまま PDF に写す。文字は文字のまま入るので、拡大してもくっきりで検索もできる
async function makePdf({ root, pages, title, two }) {
  const { PDFDocument, fontkit, rgb, degrees, pushGraphicsState, popGraphicsState, concatTransformationMatrix, beginText, endText, setFontAndSize, setTextMatrix, showText, setFillingRgbColor, rectangle, fill, clip, endPath, moveTo, lineTo } = PDFL
  const PW = 794, PH = 1123, M = 60, A4 = [595.28, 841.89], S = A4[0] / PW
  const pdf = await PDFDocument.create(); pdf.registerFontkit(fontkit); pdf.setTitle(title)
  const fonts = {}, loadFont = async f => fonts[f] ||= (async () => { const r = await fetch((f.startsWith('KaTeX') ? 'https://cdn.jsdelivr.net/npm/katex@0.16.21/dist/fonts/' : '') + f + '.ttf'); if (!r.ok) throw new Error('font ' + f); const font = await pdf.embedFont(await r.arrayBuffer(), { subset: true }); return { font, has: new Set(font.getCharacterSet()) } })()
  const fileOf = cs => { const fam = cs.fontFamily.split(',')[0].replace(/["']/g, '').trim(), b = +cs.fontWeight >= 600, i = cs.fontStyle === 'italic'; if (!fam.startsWith('KaTeX_')) return b ? 'BIZ-Bold' : 'BIZ-Regular'
    if (fam === 'KaTeX_Math') return b ? 'KaTeX_Math-BoldItalic' : 'KaTeX_Math-Italic'; if (/Size\d|AMS|Script|Typewriter/.test(fam)) return fam + '-Regular'
    if (fam === 'KaTeX_Main') return fam + '-' + (b && i ? 'BoldItalic' : b ? 'Bold' : i ? 'Italic' : 'Regular'); return fam + '-' + (b ? 'Bold' : 'Regular') }
  const cv = document.createElement('canvas'), cx = cv.getContext('2d', { willReadFrequently: true }); cv.width = cv.height = 1
  const colors = {}, color = s => { if (s in colors) return colors[s]; cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#000'; cx.fillStyle = s; cx.fillRect(0, 0, 1, 1); const [r, g, b, a] = cx.getImageData(0, 0, 1, 1).data; return colors[s] = a < 8 ? null : [r, g, b].map(v => (v * a / 255 + 255 - a) / 255) }
  const metric = {}, asc = cs => { const k = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`; if (!metric[k]) { cx.font = k; const m = cx.measureText('x'); metric[k] = [m.fontBoundingBoxAscent, m.fontBoundingBoxDescent] } return metric[k] }
  const O = root.getBoundingClientRect(), ops = Array.from({ length: pages }, () => [])
  const at = r => { const x = r.left - O.left, n = Math.min(pages - 1, Math.max(0, Math.floor((x + 40) / PW))); return { n, x: x - n * PW + M, y: r.top - O.top + M, w: r.width, h: r.height } }
  const range = document.createRange(), jobs = []
  const box = (b, c) => c && b.w > 0 && b.h > 0 && ops[b.n].push({ t: 'box', ...b, c })
  // 1. 画面から、四角・線・文字・図を拾う
  const walk = e => {
    if (e.classList.contains('katex-mathml')) return
    const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden') return
    const tag = e.tagName.toLowerCase(), bg = color(cs.backgroundColor), bd = ['Top', 'Right', 'Bottom', 'Left'].map(s => [parseFloat(cs[`border${s}Width`]) || 0, cs[`border${s}Style`], color(cs[`border${s}Color`])])
    if (bg || bd.some(b => b[0] && b[2] && b[1] !== 'none')) for (const r of e.getClientRects()) { const b = at(r); box(b, bg)
      const [t, ri, bo, l] = bd.map(b => b[1] === 'none' || b[1] === 'hidden' ? 0 : b[0]); if (t) box({ ...b, h: t }, bd[0][2]); if (bo) box({ ...b, y: b.y + b.h - bo, h: bo }, bd[2][2]); if (l) box({ ...b, w: l }, bd[3][2]); if (ri) box({ ...b, x: b.x + b.w - ri, w: ri }, bd[1][2]) }
    if (tag === 'svg') { const r = e.getBoundingClientRect(), b = at(r), vb = (e.getAttribute('viewBox') || `0 0 ${r.width} ${r.height}`).split(/[\s,]+/).map(Number), par = e.getAttribute('preserveAspectRatio') || 'xMidYMid meet'
      let k = (par.includes('slice') ? Math.max : Math.min)(r.width / vb[2], r.height / vb[3]), kx = k, ky = k; if (par.includes('none')) { kx = r.width / vb[2]; ky = r.height / vb[3] }
      const ax = par.includes('xMin') ? 0 : par.includes('xMax') ? 1 : .5, ay = par.includes('YMin') ? 0 : par.includes('YMax') ? 1 : .5; let c = b
      for (let p = e.parentElement; p && p !== root; p = p.parentElement) if (getComputedStyle(p).overflowX === 'hidden') { const q = at(p.getBoundingClientRect()); const x0 = Math.max(c.x, q.x), y0 = Math.max(c.y, q.y); c = { x: x0, y: y0, w: Math.min(c.x + c.w, q.x + q.w) - x0, h: Math.min(c.y + c.h, q.y + q.h) - y0 }; break }
      for (const p of e.querySelectorAll('path')) ops[b.n].push({ t: 'path', d: p.getAttribute('d'), x: b.x + (r.width - vb[2] * kx) * ax - vb[0] * kx, y: b.y + (r.height - vb[3] * ky) * ay - vb[1] * ky, kx, ky, clip: c, c: color(cs.color) || [0, 0, 0] }); return }
    if (tag === 'img') { const b = at(e.getBoundingClientRect()); if (e.naturalWidth) jobs.push({ e, b }); return }
    for (const n of e.childNodes) {
      if (n.nodeType === 1) walk(n)
      else if (n.nodeType === 3 && n.data.trim()) {
        const c = color(cs.color); if (!c) continue
        const fs = parseFloat(cs.fontSize), file = fileOf(cs), [a, d] = asc(cs); let i = 0, last = null
        for (const ch of n.data) { const s = i; i += ch.length; if (/[\s\u200b\u2060\ufeff]/.test(ch)) continue; range.setStart(n, s); range.setEnd(n, i); const r = range.getClientRects()[0]; if (!r || !r.width && !file.startsWith('KaTeX')) continue
          const b = at(r), g = { ch, x: b.x, y: b.y + (r.height - a - d) / 2 + a }; if (last && last.n === b.n) last.g.push(g); else ops[b.n].push(last = { t: 'text', n: b.n, file, fs, c, g: [g] }) }
      }
    }
  }
  walk(root)
  // 2. 使う書体を読み込む（入っていない文字は BIZ UDPゴシックに回す）
  const all = ops.flat().filter(o => o.t === 'text'); await Promise.all([...new Set(['BIZ-Regular', ...all.map(o => o.file)])].map(loadFont))
  const F = {}; for (const k in fonts) F[k] = await fonts[k]
  const odd = async (ch, fs, c) => { const q = 6, m = document.createElement('canvas'), x = m.getContext('2d'); m.width = m.height = Math.ceil(fs * q * 1.3); x.font = `${fs * q}px "BIZ UDPGothic",sans-serif`; x.fillStyle = `rgb(${c.map(v => Math.round(v * 255))})`; x.fillText(ch, 0, fs * q); return pdf.embedPng(m.toDataURL('image/png')) }
  const imgs = Array.from({ length: pages }, () => []); for (const { e, b } of jobs) { const k = Math.min(1, 1600 / e.naturalWidth), m = document.createElement('canvas'); m.width = Math.round(e.naturalWidth * k); m.height = Math.round(e.naturalHeight * k); const x = m.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, m.width, m.height); x.drawImage(e, 0, 0, m.width, m.height); imgs[b.n].push({ b, im: await pdf.embedJpg(m.toDataURL('image/jpeg', .92)) }) }
  // 3. 書き出す。画面の座標（左上が原点・px）のまま描けるように、紙ごとに座標を合わせておく
  let page = null
  for (let n = 0; n < pages; n++) {

    if (!two || n % 2 === 0) page = pdf.addPage(two ? [A4[1], A4[0]] : A4)
    const s = two ? A4[1] / 2 / PW : S, H = two ? A4[0] : A4[1], ox = two ? n % 2 * A4[1] / 2 : 0, key = {}, res = f => key[f] ||= page.node.newFontDictionary(F[f].font.name, F[f].font.ref)
    page.pushOperators(pushGraphicsState(), concatTransformationMatrix(s, 0, 0, s, ox, H)) // ここから y は下向きをマイナスで扱う
    const text = async o => { page.pushOperators(beginText(), setFillingRgbColor(...o.c)); let now = ''; const later = []
      for (const g of o.g) { const cp = g.ch.codePointAt(0), f = F[o.file].has.has(cp) ? o.file : F['BIZ-Regular'].has.has(cp) ? 'BIZ-Regular' : null; if (!f) { later.push(g); continue } if (f !== now) { page.pushOperators(setFontAndSize(res(f), o.fs)); now = f } page.pushOperators(setTextMatrix(1, 0, 0, 1, g.x, -g.y), showText(F[f].font.encodeText(g.ch))) }
      page.pushOperators(endText()); for (const g of later) { const im = await odd(g.ch, o.fs, o.c), w = o.fs * 1.3; page.drawImage(im, { x: g.x, y: -(g.y - o.fs + w), width: w, height: w }) } }
    for (const o of ops[n]) {
      if (o.t === 'box') page.pushOperators(setFillingRgbColor(...o.c), rectangle(o.x, -o.y - o.h, o.w, o.h), fill())
      else if (o.t === 'text') await text(o)
      else { page.pushOperators(pushGraphicsState(), rectangle(o.clip.x, -o.clip.y - o.clip.h, o.clip.w, o.clip.h), clip(), endPath(), concatTransformationMatrix(o.kx, 0, 0, o.ky, o.x, -o.y)); page.drawSvgPath(o.d, { x: 0, y: 0, color: rgb(...o.c) }); page.pushOperators(popGraphicsState()) }
    }
    for (const { b, im } of imgs[n]) page.drawImage(im, { x: b.x, y: -b.y - b.h, width: b.w, height: b.h })
    const foot = (t, x, right) => { const f = F['BIZ-Regular'].font, w = f.widthOfTextAtSize(t, 11); let px = right ? x - w : x; page.pushOperators(beginText(), setFillingRgbColor(.36, .38, .4), setFontAndSize(res('BIZ-Regular'), 11), setTextMatrix(1, 0, 0, 1, px, -(PH - 32)), showText(f.encodeText(t)), endText()) }
    const safe = [...title].filter(c => F['BIZ-Regular'].has.has(c.codePointAt(0))).join('').slice(0, 40); if (safe) foot(safe, M); foot(`${n + 1} / ${pages}`, PW - M, true)
    page.pushOperators(popGraphicsState())
  }
  return pdf.save()
}
