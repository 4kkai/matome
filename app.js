{
const { Editor, getSchema, DOMSerializer, Node, Mark, Extension, InputRule, mergeAttributes, textblockTypeInputRule, wrappingInputRule, StarterKit, Document, Table, TableRow, TableCell, TableHeader, Placeholder, Image, Plugin, PluginKey, TextSelection, Decoration, DecorationSet, katex, marked } = Lib
const $ = id => document.getElementById(id)
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e }
const store = { get(k) { try { return JSON.parse(localStorage.getItem('matome:' + k)) } catch { return null } }, set(k, v) { try { localStorage.setItem('matome:' + k, JSON.stringify(v)) } catch {} } }
const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
// 教科の並びと色は「手書きノート」と同じ
const SUBJECTS = [['phy', '物理'], ['che', '化学'], ['mat', '数学'], ['eng', '英語'], ['jpn', '国語'], ['geo', '地理'], ['inf', '情報'], ['etc', 'そのほか']]
const KINDS = [['koushiki', '公式'], ['point', 'ポイント'], ['chuui', '注意'], ['reidai', '例題']]
const kindName = k => (KINDS.find(x => x[0] === k) || KINDS[1])[1]

/* ---------- 書く部品 ---------- */
const drawTex = (dom, tex, block) => {
  dom.classList.remove('err')
  try { katex.render(tex, dom, { displayMode: block, throwOnError: true, strict: false }) }
  catch { dom.textContent = tex; dom.classList.add('err') }
}
// 日本語入力は何文字もまとめて確定するので、1文字ずつ前提の標準ルールは使わない
const textRule = (find, make) => new InputRule({ find, handler: ({ state, range, match }) => {
  if (!match[0].startsWith(state.doc.textBetween(range.from, range.to, '', '\ufffc'))) return null
  state.tr.replaceWith(range.from, range.to, make(match[1], state)).setStoredMarks([])
} })
const markRule = (find, name) => textRule(find, (t, s) => s.schema.text(t, [s.schema.marks[name].create()]))
const mathNode = (name, block) => Node.create({
  name, group: block ? 'block' : 'inline', inline: !block, atom: true, selectable: true, draggable: false,
  addAttributes() { return { tex: { default: '', parseHTML: e => e.getAttribute('data-tex') || '', renderHTML: a => ({ 'data-tex': a.tex }) } } },
  parseHTML() { return [{ tag: (block ? 'div' : 'span') + '[data-tex]' }] },
  renderHTML({ HTMLAttributes }) { return [block ? 'div' : 'span', mergeAttributes(HTMLAttributes, { class: 'mx' })] },
  renderText({ node }) { return node.attrs.tex },
  addNodeView() {
    return ({ node, getPos }) => {
      const dom = el(block ? 'div' : 'span', { className: 'mx' }); dom.contentEditable = 'false'; dom.dataset.tex = node.attrs.tex; drawTex(dom, node.attrs.tex, block)
      dom.addEventListener('click', () => { if (editor.isEditable) openMath({ pos: getPos(), tex: node.attrs.tex, block }) })
      return { dom, ignoreMutation: () => true }
    }
  }
})
const MathInline = mathNode('mathInline', false).extend({
  addInputRules() {
    return [textRule(/[$＄]([^$＄\n]+)[$＄]$/, t => this.type.create({ tex: t.trim() }))]
  }
})
const MathBlock = mathNode('mathBlock', true)
const Aka = Mark.create({
  name: 'aka', parseHTML() { return [{ tag: 'span.aka' }] }, renderHTML() { return ['span', { class: 'aka' }, 0] },
  addKeyboardShortcuts() { return { 'Mod-e': () => this.editor.commands.toggleMark('aka') } },
  addInputRules() { return [markRule(/[[［]{2}([^\]］]+)[\]］]{2}$/, 'aka')] }
})
const Marker = Mark.create({
  name: 'marker', parseHTML() { return [{ tag: 'mark' }] }, renderHTML() { return ['mark', 0] },
  addKeyboardShortcuts() { return { 'Mod-m': () => this.editor.commands.toggleMark('marker') } },
  addInputRules() { return [markRule(/[=＝]{2}([^=＝]+)[=＝]{2}$/, 'marker')] }
})
const Box = Node.create({
  name: 'box', group: 'top', content: 'block+', defining: true,
  addAttributes() { return { kind: { default: 'point', parseHTML: e => e.getAttribute('data-kind'), renderHTML: a => ({ 'data-kind': a.kind, 'data-label': kindName(a.kind) }) } } },
  parseHTML() { return [{ tag: 'section[data-kind]' }] }, renderHTML({ HTMLAttributes }) { return ['section', HTMLAttributes, 0] }
})
const Side = Node.create({ name: 'side', group: 'top', content: '(paragraph|mathBlock)+', defining: true, parseHTML() { return [{ tag: 'aside' }] }, renderHTML() { return ['aside', 0] } })
const Qa = Node.create({ name: 'qa', group: 'top', content: 'qaQ qaA', isolating: true, parseHTML() { return [{ tag: 'div.qa' }] }, renderHTML() { return ['div', { class: 'qa' }, 0] },
  addKeyboardShortcuts() {
    return {
      Enter: () => { const { $from } = this.editor.state.selection; if ($from.parent.type.name !== 'qaQ') return false; return this.editor.commands.setTextSelection($from.after() + 2) },
      Backspace: () => { const { $from, empty } = this.editor.state.selection; if (!empty || $from.parentOffset || $from.parent.type.name !== 'qaQ' || $from.node(1).textContent) return false; return this.editor.commands.command(({ tr }) => { const a = $from.before(1); tr.replaceWith(a, $from.after(1), this.editor.schema.nodes.paragraph.create()); tr.setSelection(TextSelection.create(tr.doc, a + 1)); return true }) }
    }
  } })
const QaQ = Node.create({ name: 'qaQ', content: 'inline*', defining: true, parseHTML() { return [{ tag: 'div.qq' }] }, renderHTML() { return ['div', { class: 'qq' }, 0] } })
const QaA = Node.create({ name: 'qaA', content: 'block+', defining: true, parseHTML() { return [{ tag: 'div.qk' }] }, renderHTML() { return ['div', { class: 'qk' }, 0] } })
const Pic = Image.extend({ addAttributes() { return { ...this.parent?.(), size: { default: 'm', parseHTML: e => e.getAttribute('data-size') || 'm', renderHTML: a => ({ 'data-size': a.size }) } } } })
const Tbl = Table.extend({ renderHTML() { return ['div', { class: 'tw' }, ['table', ['tbody', 0]]] } })
// 日本語入力のまま使える入力ルール（＃ → 見出し、・ → 箇条書き、１． → 番号）
const Ja = Extension.create({
  name: 'ja',
  addInputRules() {
    const s = this.editor.schema.nodes
    return [textblockTypeInputRule({ find: /^[#＃][\s　]$/, type: s.heading, getAttributes: { level: 1 } }), textblockTypeInputRule({ find: /^[#＃]{2}[\s　]$/, type: s.heading, getAttributes: { level: 2 } }),
      wrappingInputRule({ find: /^[・･]$/, type: s.bulletList }), wrappingInputRule({ find: /^[1１][.．][\s　]?$/, type: s.orderedList })]
  },
  addKeyboardShortcuts() {
    const lift = () => { // 枠・側注の最後の空行で Enter → 外へ出る
      const { $from, empty } = this.editor.state.selection
      const top = $from.depth && $from.node(1).type.name, D = top === 'qa' ? 3 : 2
      if (!empty || $from.parent.type.name !== 'paragraph' || $from.parent.content.size || $from.depth !== D) return false
      const wrap = $from.node(D - 1); if (!['box', 'side', 'qa'].includes(top) || $from.index(D - 1) !== wrap.childCount - 1 || wrap.childCount < 2) return false
      return this.editor.commands.command(({ tr }) => { const a = $from.before(D); tr.delete(a, $from.after(D)); const p = tr.mapping.map($from.after(1)), nx = tr.doc.nodeAt(p); if (!(nx?.type.name === 'paragraph' && !nx.content.size)) tr.insert(p, this.editor.schema.nodes.paragraph.create()); tr.setSelection(TextSelection.create(tr.doc, p + 1)).scrollIntoView(); return true })
    }
    return { Enter: lift, 'Mod-k': () => { openMath({}); return true } }
  }
})
const peekKey = new PluginKey('peek')
const Peek = Extension.create({
  name: 'peek',
  addProseMirrorPlugins() {
    return [new Plugin({
      key: peekKey, state: { init: () => DecorationSet.empty, apply(tr, set) { const m = tr.getMeta(peekKey); if (m === 'clear') return DecorationSet.empty; set = set.map(tr.mapping, tr.doc)
        if (m) { const hit = set.find(m.from, m.to); return hit.length ? set.remove(hit) : set.add(tr.doc, [Decoration.inline(m.from, m.to, { class: 'peek' })]) } return set } },
      props: { decorations(s) { return this.getState(s) } }
    })]
  }
})
// 枠・表・数式・画像で終わったら、その下に書ける行をいつも残す
const Tail = Extension.create({ name: 'tail', addProseMirrorPlugins() { return [new Plugin({ key: new PluginKey('tail'), appendTransaction: (trs, o, s) => { if (!trs.some(t => t.docChanged)) return null; const l = s.doc.lastChild; return ['box', 'side', 'qa', 'table', 'mathBlock', 'image', 'horizontalRule'].includes(l?.type.name) ? s.tr.insert(s.doc.content.size, s.schema.nodes.paragraph.create()) : null } })] } })
const extensions = [Document.extend({ content: '(block|top)+' }), StarterKit.configure({ document: false, heading: { levels: [1, 2] }, blockquote: false, code: false, codeBlock: false, strike: false, italic: false, dropcursor: { width: 2 } }),
  Tbl.configure({ resizable: false }), TableRow, TableHeader, TableCell, MathInline, MathBlock, Aka, Marker, Box, Side, Qa, QaQ, QaA, Pic, Ja, Peek, Tail,
  Placeholder.configure({ showOnlyCurrent: false, includeChildren: true, placeholder: ({ node, editor, pos }) => {
    if (node.type.name === 'qaQ') return '問い'; if (node.type.name !== 'paragraph') return ''
    const p = editor.state.doc.resolve(pos).parent; if (p.type.name === 'qaA') return p.childCount === 1 ? '答え' : ''
    return p.type.name === 'doc' && p.childCount === 1 ? 'ここから書く。行の頭に「＃」で見出し、「・」で箇条書き' : '' } })]

/* ---------- 貼り付けた文章（Markdown）を紙面の形に ---------- */
function mdToHtml(md) {
  const maths = [], min = Math.min(6, ...[...md.matchAll(/^(#{1,6}) /gm)].map(m => m[1].length)), hold = (tex, block) => { maths.push([tex.trim(), block]); return `\uE000${maths.length - 1}\uE001` }
  const box = { 公式: 'koushiki', ポイント: 'point', 注意: 'chuui', 例題: 'reidai' }
  const part = src => {
    src = src.replace(/\[\[([\s\S]+?)\]\]/g, '\uE002$1\uE003').replace(/==([^=\n]+)==/g, '\uE004$1\uE005').replace(/<(?=[a-z/!])/gi, '&lt;')
    src = src.replace(/^(#{1,6}) /gm, (m, h) => (h.length <= min ? '# ' : '## '))
    return marked.parse(src, { gfm: true, breaks: true })
  }
  md = md.replace(/\r/g, '').replace(/\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]/g, (m, a, b) => hold(a ?? b, true)).replace(/\$([^$\n]+)\$|\\\((.+?)\\\)/g, (m, a, b) => hold(a ?? b, false))
  let html = '', last = 0
  for (const m of md.matchAll(/^:::(公式|ポイント|注意|例題|側注|問い)[ \t]*([^\n]*)\n([\s\S]*?)\n:::[ \t]*$/gm)) {
    html += part(md.slice(last, m.index)); last = m.index + m[0].length
    html += m[1] === '問い' ? `<div class="qa"><div class="qq">${part(m[2]).replace(/<\/?p>/g, '')}</div><div class="qk">${part(m[3])}</div></div>` : m[1] === '側注' ? `<aside>${part(m[3])}</aside>` : `<section data-kind="${box[m[1]]}">${part(m[3])}</section>`
  }
  html += part(md.slice(last))
  return html.replace(/<p>\s*\uE000(\d+)\uE001\s*<\/p>/g, (m, i) => maths[i][1] ? `<div data-tex="${esc(maths[i][0])}"></div>` : m)
    .replace(/\uE000(\d+)\uE001/g, (m, i) => `<span data-tex="${esc(maths[i][0])}"></span>`)
    .replace(/\uE002/g, '<span class="aka">').replace(/\uE003/g, '</span>').replace(/\uE004/g, '<mark>').replace(/\uE005/g, '</mark>')
}
const looksMd = t => /^(#{1,6} |[-*] |\d+\. |\|.+\||:::)/m.test(t) || /\*\*[^*\n]+\*\*|\$[^$\n]+\$|\\\(|\\\[/.test(t)

/* ---------- ノートの保管 ---------- */
const notes = new Map(), draft = new Map(Object.entries(store.get('draft') || {})), wrote = new Set()
let cur = null, editor = null, db = null, assets = null, downloads = null, synced = false, saving = false, timer = 0
for (const [id, d] of draft) notes.set(id, d.note)
const keep = () => store.set('draft', Object.fromEntries(draft))
const say = t => { $('msg').hidden = !t; $('msg').textContent = t || '' }
const status = (t, bad) => { $('st').textContent = t; $('st').className = bad ? 'bad' : '' }
const pwa = window.__pwa, OFF = 'オフライン。書いた分はこの端末に残って、つながったら保存される'
const newId = () => 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
function pull() { // 紙面 → ノート
  if (!cur || cur === 'sample' || !editor) return
  const n = notes.get(cur); if (!n) return; n.title = $('title').value.replace(/\n/g, ' '); n.subject = $('sub').value; n.doc = JSON.stringify(editor.getJSON()); delete n.md
}
let stale = false, settleT = 0
const settle = () => { clearTimeout(settleT); if (stale) { stale = false; pull(); keep() } } // 打つたびではなく、ひと息ついたら書き写す
function touch(id = cur, fromPage = true) {
  if (!id || id === 'sample') return
  const n = notes.get(id); if (!n) return; if (fromPage) { stale = true; clearTimeout(settleT); settleT = setTimeout(settle, 250) }
  if (!draft.has(id)) draft.set(id, { base: n.updated || 0, note: n })
  n.updated = Date.now(); if (!fromPage) keep(); status(''); clearTimeout(timer); timer = setTimeout(flush, pwa ? 2000 : 900)
}
async function flush() {
  settle(); if (!db || !synced || saving || !draft.size) return
  saving = true; let bad = ''
  for (const [id, d] of [...draft]) {
    const body = { title: d.note.title || '', subject: d.note.subject || 'etc', doc: d.note.doc || '', created: d.note.created, updated: d.note.updated, trashed: !!d.note.trashed, weak: d.note.weak || [] }
    if (d.note.md) body.md = d.note.md
    if (new Blob([JSON.stringify(body)]).size > 250000) { bad = '1つのノートに入る量を超えてる。後半を新しいノートに分けると保存できる'; continue }
    try { wrote.add(body.updated); await db.doc('notes/' + id).set(body); if (d.note.updated === body.updated) draft.delete(id); else d.base = body.updated }
    catch (e) { bad = e?.code === 'offline' ? OFF : e?.code === 'quota_exceeded' ? '保存できる量がいっぱい。いらないノートを消すと続きが保存される' : '保存できてない。書いた分はこの端末に残してある' }
  }
  saving = false; keep(); say(bad); status(bad === OFF ? 'オフライン' : bad ? '未保存' : draft.size ? '' : '保存した', !!bad); if (bad && bad !== OFF && view === 'note') toast(bad)
  if (draft.size) { clearTimeout(timer); timer = setTimeout(flush, bad ? 15000 : 900) }
}
function receive(snap) {
  settle(); const live = !snap.metadata.fromCache, seen = new Set()
  for (const d of snap.docs) {
    const v = { ...d.data() }; seen.add(d.id)
    const mine = draft.get(d.id)
    if (mine) {
      if (!live || v.updated === mine.base || wrote.has(v.updated)) continue
      // 別の端末で先に書き換わっていた：どちらも消さず、こっちの分を別のノートにする
      const id = newId(); draft.delete(d.id); const n = { ...mine.note, title: (mine.note.title || '無題') + '（この端末の分）' }
      notes.set(id, n); draft.set(id, { base: 0, note: n }); if (cur === d.id) { cur = id; $('title').value = n.title }
      keep(); say('別の端末でも同じノートが書き換わってたから、2つに分けて残した')
    }
    const old = notes.get(d.id); notes.set(d.id, v)
    if (cur === d.id && old && (old.doc !== v.doc || old.title !== v.title || old.subject !== v.subject)) show(d.id, true)
  }
  if (live) { for (const id of [...notes.keys()]) if (!seen.has(id) && !draft.has(id) && !(id === cur && view === 'note')) notes.delete(id); if (!synced) { synced = true; say(''); start(); guide() } flush() }
  toc()
}

/* ---------- 教科の画面 ---------- */
const texLite = t => t.replace(/\\ce\{(.*)\}/, '$1').replace(/\\[a-z]+/gi, m => ({ '\\Delta': 'Δ', '\\gamma': 'γ', '\\alpha': 'α', '\\beta': 'β', '\\theta': 'θ', '\\pi': 'π' }[m] || '')).replace(/[{}^_]/g, '')
const memo = (n, key, make) => { const k = '_' + key, tag = n.doc + n.md; if (n[k]?.tag === tag) return n[k].v; const v = make(); Object.defineProperty(n, k, { value: { tag, v }, configurable: true, enumerable: false }); return v }
const plain = n => memo(n, 'text', () => { let t = ''; const walk = x => { if (x.text) t += x.text; if (x.attrs?.tex) t += texLite(x.attrs.tex); x.content?.forEach(walk); if (x.content && x.type !== 'doc') t += ' ' }; try { n.doc ? walk(JSON.parse(n.doc)) : t = (n.md || '').replace(/\[\[|\]\]|==|\*\*|[$#]|:::\S*/g, '') } catch {} return t })
const subOf = n => SUBJECTS.some(s => s[0] === n.subject) ? n.subject : 'etc'
const when = t => { if (!t) return ''; const d = new Date(t), a = new Date(); a.setHours(0, 0, 0, 0); const b = new Date(t); b.setHours(0, 0, 0, 0); const k = Math.round((a - b) / 864e5); return k <= 0 ? '今日' : k === 1 ? '昨日' : `${d.getMonth() + 1}/${d.getDate()}` }
let sel = SUBJECTS.some(s => s[0] === store.get('sub')) ? store.get('sub') : 'phy', trashView = false
const strips = {}
for (const [k, name] of SUBJECTS) {
  const s = el('section', { className: 'strip' }), hit = el('button', { className: 'hit' }, el('b', { textContent: name }), el('span')), inn = el('div', { className: 'in' }, el('h2', { textContent: name }), el('div', { className: 'g lst' }), el('span', { hidden: true }))
  hit.setAttribute('aria-label', name + 'を開く'); hit.onclick = () => { sel = k; store.set('sub', k); toc() }; inn.hidden = true
  s.append(el('img', { src: `scene-${k}-s.svg`, alt: '' }), hit, inn); s.dataset.s = k; strips[k] = s; $('strips').append(s)
}
function row(id, n, opt = {}) {
  const b = el('button', { className: 'row' }), t = el('span', { textContent: n.title || '無題' }); b.dataset.id = id
  if (opt.q) { b.dataset.s = subOf(n); b.append(el('i')); const x = plain(n), i = x.toLowerCase().indexOf(opt.q); if (i >= 0) t.append(el('span', { className: 'snip' }, (i > 8 ? '…' : '') + x.slice(Math.max(0, i - 8), i), el('mark', { textContent: x.slice(i, i + opt.q.length) }), x.slice(i + opt.q.length, i + opt.q.length + 28))) }
  b.append(t); if (n.updated) b.append(el('small', { textContent: when(n.updated) })); if (id === store.get('last') && !opt.q && !trashView) b.classList.add('now')
  b.onclick = () => { if (trashView) { n.trashed = false; touch(id, false); trashView = false; toc() } if (cur !== id) show(id); go('note') }
  return b
}
function toc() {
  settle(); index()
  const q = $('q').value.trim().toLowerCase(), all = [...notes].sort((a, b) => (b[1].updated || 0) - (a[1].updated || 0)), live = all.filter(([, n]) => !n.trashed)
  for (const [k, name] of SUBJECTS) {
    const s = strips[k], list = live.filter(([, n]) => subOf(n) === k), on = k === sel; s.classList.toggle('on', on); s.hidden = k === 'etc' && !list.length && !on
    s.querySelector('.hit span').textContent = list.length ? list.length + '枚' : ''; const inn = s.querySelector('.in'); inn.hidden = !on; if (!on) continue
    const box = inn.children[1], rows = list.map(([id, n]) => row(id, n))
    if (!list.length) rows.push(el('p', { className: 'none', textContent: synced || !db ? `${name}のノートはまだない` : '読み込み中' }))
    if (synced && !live.length) { const b = el('button', { className: 'row' }, el('span', { textContent: '書き方の見本を見る' })); b.onclick = () => { show('sample'); go('note') }; rows.push(b) }
    const y = box.scrollTop; box.replaceChildren(...rows); box.scrollTop = y
    const cards = list.flatMap(([id, n]) => cardsOf(n).map(c => ({ ...c, id }))), b = el(cards.length ? 'button' : 'span', { className: 'pill w', textContent: `${name}を試す　${cards.length}問`, hidden: !cards.length }); b.style.alignSelf = 'flex-start'
    b.onclick = () => askTest(b, cards, name, k, 'home', true); inn.children[2].replaceWith(b)
  }
  const hits = $('hits'); $('find').classList.toggle('on', !!q); hits.hidden = !q && !trashView
  if (q) { const h = live.filter(([, n]) => ((n.title || '') + ' ' + plain(n)).toLowerCase().includes(q)); hits.replaceChildren(el('div', {}, ...(h.length ? h.map(([id, n]) => row(id, n, { q })) : [el('p', { className: 'none', textContent: '見つからない' })]))) }
  else if (trashView) { const h = all.filter(([, n]) => n.trashed), c = el('button', { className: 'row', textContent: '閉じる' }); c.onclick = () => { trashView = false; toc() }; hits.replaceChildren(el('div', {}, el('h2', { textContent: h.length ? 'ゴミ箱。押すと元に戻る' : 'ゴミ箱は空' }), ...h.map(([id, n]) => row(id, n)), c)) }
}
let tocT = 0; const tocSoon = () => { clearTimeout(tocT); tocT = setTimeout(() => { settle(); index() }, 500) }
$('q').oninput = toc; $('q').onkeydown = e => { if (e.key === 'Escape') { $('q').value = ''; $('q').blur(); toc() } }
$('hits').onclick = e => { if (e.target === $('hits')) { $('q').value = ''; trashView = false; toc() } }
$('hmore').onclick = e => menu(e.currentTarget, [{ t: '書き方の見本', f: () => { show('sample'); go('note') } }, { t: 'ゴミ箱', f: () => { $('q').value = ''; trashView = true; toc() } },
  ...(pwa ? [{}, ...(pwa.canInstall ? [{ t: 'アプリとして入れる', f: () => pwa.install() }] : []), pwa.user ? { t: 'ログアウト', f: () => toast('この端末の手書きノートもログアウトになる', 'ログアウト', async () => { await flush(); pwa.logout() }) } : { t: 'Googleでログイン', f: login }] : [])])
/* アプリ版：入れる・ログインの案内。下に1つだけ出して、「あとで」なら「…」に残る */
const login = () => { settle(); keep(); pwa.login().catch(e => say('ログインできなかった（' + (e?.code || e?.message || '') + '）')) }
function guide() {
  if (!pwa || sessionStorage.getItem('later')) return
  const [t, b, f] = pwa.canInstall ? ['ホーム画面に入れると、アプリとして開ける', '入れる', () => { say(''); pwa.install().then(() => setTimeout(guide, 600)) }] : !pwa.user && !pwa.failed ? ['ログインすると、ほかの端末でも同じノートが開ける', 'ログイン', login] : []
  if (!t) return; say(''); $('msg').hidden = false; $('msg').append(el('span', { textContent: t }), el('button', { className: 'go', textContent: b, onclick: f }), el('button', { className: 'sub', textContent: 'あとで', onclick: () => { sessionStorage.setItem('later', 1); say('') } }))
}
if (pwa) pwa.changed = () => { if (booted) guide() }

/* 目次（今いる見出しが白くなり、あやしい問題の数がつく） */
function heads() {
  const out = []; let i = 0, n = 0
  editor?.state.doc.forEach((node, pos, k) => { if (node.type.name !== 'heading') return; const one = node.attrs.level === 1; if (one) i++; let t = ''; node.forEach(c => { t += c.isText ? c.text : texLite(c.attrs.tex || '') }); if (t.trim()) out.push({ k: one ? i : '', t, pos, at: k }) })
  const note = notes.get(cur), weak = note?.weak?.length ? cardsOf(note).filter(c => note.weak.includes(c.key)) : []
  out.forEach((h, x) => { h.weak = weak.filter(c => c.at >= h.at && c.at < (out[x + 1]?.at ?? Infinity)).length }); return out
}
const calm = () => matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth'
function reveal2(dom, behavior = calm()) { // 見開きならそのページを開き、1枚ならそこまで送る
  if (!dom) return; const s = $('scr'), r = dom.getBoundingClientRect(), b = s.getBoundingClientRect()
  if (spread) s.scrollTo({ left: Math.floor((r.left - b.left + s.scrollLeft + 4) / bw) * bw, behavior }); else s.scrollTo({ top: Math.max(0, r.top - b.top + s.scrollTop - 24), behavior })
}
const jump = pos => reveal2(editor.view.nodeDOM(pos))
const headRow = (h, f) => { const b = el('button', { className: 'hx' }, el('span', { className: 'k', textContent: h.k }), el('span', { className: 't', textContent: h.t })); if (h.weak) b.append(el('b', { textContent: h.weak, title: 'あやしい' })); b.dataset.pos = h.pos; b.onclick = f; return b }
function index() { $('idx').replaceChildren(...heads().map(h => headRow(h, () => jump(h.pos)))); mark(); pool() }
function mark() {
  const b = $('scr').getBoundingClientRect(); let now = null
  for (const x of $('idx').children) { const r = editor?.view.nodeDOM(+x.dataset.pos)?.getBoundingClientRect?.(); if (r && (spread ? r.left < b.left + bw / 2 : r.top < b.top + 120)) now = x; x.classList.remove('now') }
  (now || $('idx').firstElementChild)?.classList.add('now')
}
let markT = 0; $('scr').addEventListener('scroll', () => { if (!markT) markT = requestAnimationFrame(() => { markT = 0; mark(); if (spread) pageNo() }) }, { passive: true })
const openIndex = e => { const h = heads(); h.length ? menu(e.currentTarget, h.map(x => ({ node: headRow(x, () => { closePop(); jump(x.pos) }) }))) : toast('見出しを入れると、ここが目次になる') }
$('oBtn').onclick = openIndex; $('idx2').onclick = openIndex

/* 覚えること：このノートの赤字と問いが、隠れたまま並ぶ */
let poolOpen = store.get('pool') !== false
function poolList(close) {
  const note = cur === 'sample' ? SAMPLE : notes.get(cur), cards = note ? cardsOf(note) : [], weak = new Set(note?.weak || [])
  const rows = [...cards].sort((a, b) => weak.has(b.key) - weak.has(a.key)).slice(0, 60).map(c => {
    const q = draw(c.q), t = el('span'); for (const a of q.querySelectorAll('.aka')) a.replaceWith(el('i', { style: `width:${Math.min(8, Math.max(2, textOf({ text: a.textContent }).length * .9))}em` }))
    if (c.a) t.append(el('strong', { textContent: '問い　' })); const cells = q.querySelectorAll('td'); for (const p of cells.length ? cells : q.children) t.append(...(cells.length && p.querySelector('p') || p).childNodes, cells.length ? '　' : '')
    const b = el('button', { className: weak.has(c.key) ? 'w' : '' }, t); b.onclick = () => { close?.(); reveal2(editor.view.dom.children[c.at]) }; return b
  })
  return { n: cards.length, weak: cards.filter(c => weak.has(c.key)).length, list: el('div', { className: 'pl' }, ...(rows.length ? rows : [el('p', { textContent: '赤字を付けたり「問い」を書いたりすると、ここに隠れた形でたまる' })])) }
}
function pool() {
  const { n, weak, list } = poolList(), h = el('button', {}, el('span', { textContent: '覚えること' }), el('small', { textContent: n ? (weak ? `あやしい${weak}　ほか${n - weak}` : `${n}問`) : '' })); h.insertAdjacentHTML('beforeend', '<svg viewBox="0 0 24 24"><path d="M6 9.500l6 6 6-6"/></svg>')
  h.setAttribute('aria-expanded', poolOpen); h.onclick = () => { poolOpen = !poolOpen; store.set('pool', poolOpen); pool() }
  const y = $('pool').querySelector('.pl')?.scrollTop || 0; $('pool').classList.toggle('open', poolOpen); $('pool').replaceChildren(h, list); list.scrollTop = y
  const c = $('bPool').querySelector('.cnt'); c.textContent = n; c.hidden = !n
}
$('bPool').onclick = e => menu(e.currentTarget, [{ node: poolList(closePop).list }])

/* ---------- 紙の置き方：1枚と見開き ---------- */
let spread = false, bw = 0, bh = 0, pages = 1
const wantSpread = () => store.get('always') || !!(store.get('spreads') || {})[cur]
const top0 = () => { const b = $('box').getBoundingClientRect(), kids = [...editor?.view.dom.children || []]; if (spread ? $('scr').scrollLeft < 8 : $('scr').scrollTop < 40) return null; return kids.find(k => { const r = k.getBoundingClientRect(); return spread ? r.left >= b.left - 4 : r.bottom > b.top + 32 }) }
function layout(keepPlace = true) {
  if (view !== 'note' || !editor) return
  const W = innerWidth, H = innerHeight, p = $('pane'), st = p.style, at = keepPlace && top0(); spread = W >= 1100 && H >= 480 && wantSpread(); p.classList.toggle('spread', spread)
  let pw, pad
  if (spread) { const big = W >= 1600; bw = Math.floor(Math.min(big ? W - 312 : W - 128, 1640) / 2) * 2; bh = Math.floor(Math.min(big ? H - 56 : H - 92, 1100)); pw = bw; pad = bw / 2 >= 720 ? 56 : bw / 2 >= 540 ? 36 : 28; st.setProperty('--bw', bw + 'px'); st.setProperty('--bh', bh + 'px') }
  else { st.setProperty('--pw', '100%'); const b = $('box').getBoundingClientRect(); pw = W >= 1100 ? Math.min(808, b.width - (W >= 1760 ? 560 : W >= 1500 ? 400 : 336)) : b.width; pad = pw >= 700 ? 56 : pw > 480 ? 24 : 16; st.setProperty('--aw', Math.min(400, b.width - pw - 64) + 'px'); st.setProperty('--px', b.left + 'px') }
  st.setProperty('--pw', Math.floor(pw) + 'px'); st.setProperty('--pad', pad + 'px')
  $('bMode').querySelector('span').textContent = spread ? '見開き' : '1枚'; $('mic').innerHTML = spread ? '<path d="M12 6.500C10 5 7 4.500 3.500 5v13.500C7 18 10 18.500 12 20c2-1.500 5-2 8.500-1.500V5C17 4.500 14 5 12 6.500zM12 6.500V20"/>' : '<rect x="6.500" y="4" width="11" height="16" rx="1.500"/>'
  $('bMode').setAttribute('aria-label', 'ページの見せ方：' + (spread ? '見開き' : '1枚')); grow(); paginate(); if (spread) $('scr').scrollTop = 0; else $('scr').scrollLeft = 0
  if (at) reveal2(at, 'auto'); else if (keepPlace) $('scr').scrollTo({ left: 0, top: 0 }); if (sheetOn) moveSheet(sheetY); mark()
}
function paginate() {
  const s = $('scr'); if (!spread) { s.querySelectorAll('.snap').forEach(x => x.remove()); return }
  pages = Math.max(1, Math.ceil(($('paper').scrollWidth - 8 - parseFloat($('pane').style.getPropertyValue('--pad'))) / (bw / 2))); const n = Math.ceil(pages / 2), have = s.querySelectorAll('.snap')
  for (let i = have.length; i < n; i++) s.append(el('div', { className: 'snap' })); for (let i = n; i < have.length; i++) have[i].remove()
  s.querySelectorAll('.snap').forEach((x, i) => { x.style.left = i * bw + 'px' }); pageNo()
}
let pageT = 0; const pageSoon = () => { if (spread) { clearTimeout(pageT); pageT = setTimeout(paginate, 120) } }
const spreadNo = () => Math.round($('scr').scrollLeft / bw)
function pageNo() { const i = spreadNo(), n = Math.ceil(pages / 2), a = i * 2 + 1, [l, r] = $('gut').children; l.textContent = a; r.textContent = a < pages ? a + 1 : ''; $('pn').textContent = (a < pages ? `${a}–${a + 1}` : a) + ` / ${pages}`; $('pPrev').disabled = i <= 0; $('pNext').disabled = i >= n - 1 }
const turn = d => { const i = Math.max(0, Math.min(Math.ceil(pages / 2) - 1, spreadNo() + d)); $('scr').scrollTo({ left: i * bw, behavior: calm() }) }
$('pPrev').onclick = () => turn(-1); $('pNext').onclick = () => turn(1)
let wheelT = 0; $('scr').addEventListener('wheel', e => { if (!spread || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return; e.preventDefault(); if (Date.now() - wheelT < 420 || Math.abs(e.deltaY) < 8) return; wheelT = Date.now(); turn(e.deltaY > 0 ? 1 : -1) }, { passive: false })
addEventListener('keydown', e => { if (view !== 'note' || !spread || !$('pdf').hidden || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.target.id === 'grip') return; const d = { PageDown: 1, PageUp: -1, ...(editor?.isFocused && mode === 'edit' && !sheetOn ? {} : { ArrowRight: 1, ArrowLeft: -1, ' ': 1 }) }[e.key]; if (d && !(e.key === ' ' && e.target.closest?.('button'))) { e.preventDefault(); turn(d) } })
addEventListener('resize', () => layout()); $('page').addEventListener('load', pageSoon, true); document.fonts?.ready.then(() => pageSoon())
function toCaret(view) { // 打っている場所が別の見開きへ移ったら、めくる
  if (!spread) return false
  try { const c = view.coordsAtPos(view.state.selection.head), s = $('scr'), i = Math.floor((c.left - s.getBoundingClientRect().left + s.scrollLeft) / bw); if (i !== spreadNo()) { paginate(); s.scrollTo({ left: i * bw, behavior: 'auto' }) } } catch {} return true
}
const line = (x, y, w, c = '#a9aeb5', t = 2.5) => `<path d="M${x} ${y}h${w}" stroke="${c}" stroke-width="${t}"/>`
const leaf = (x, one) => `<rect x="${x}" y="8" width="60" height="84" fill="#fff"/>` + (one ? line(x + 8, 20, 32, '#16181b', 4) + `<rect x="${x + 8}" y="30" width="6" height="6" fill="var(--c)"/>` + line(x + 18, 33, 26, '#16181b', 3) + line(x + 8, 43, 44) + line(x + 8, 49, 30) + `<rect x="${x + 8}" y="55" width="44" height="13" fill="var(--c)" fill-opacity=".25" stroke="var(--c)"/>` + line(x + 8, 76, 44) + line(x + 8, 82, 24) : `<path d="M${x + 12} 16v28h38M${x + 17} 19c4 14 12 19 30 21" fill="none" stroke="#16181b" stroke-width="1.500"/><rect x="${x + 8}" y="52" width="6" height="6" fill="var(--c)"/>` + line(x + 18, 55, 22, '#16181b', 3) + line(x + 8, 65, 44) + line(x + 8, 71, 18, '#d93025') + line(x + 30, 71, 20) + line(x + 8, 77, 40))
$('bMode').onclick = e => {
  const d = el('div', { className: 'pv' }); d.dataset.s = $('sub').value
  d.innerHTML = `<h2>ページの見せ方</h2><div><button role="menuitemradio"><svg viewBox="0 0 136 100">${leaf(38, 1)}</svg>1枚</button><button role="menuitemradio"><svg viewBox="0 0 136 100">${leaf(8, 1)}${leaf(68)}<path d="M68 8v84" stroke="#9aa3b0" stroke-width="1.500"/></svg>見開き</button></div><label class="sw"><span>画面が横に広いときは、いつも見開きで開く</span><input type="checkbox" role="switch" id="always"></label>`
  const [a, b] = d.querySelectorAll('button'), sw = d.querySelector('input'), paintIt = () => { a.setAttribute('aria-checked', !spread); b.setAttribute('aria-checked', spread); sw.checked = !!store.get('always') }
  const set = on => { const m = store.get('spreads') || {}; on ? m[cur] = 1 : delete m[cur]; store.set('spreads', m) }
  a.onclick = () => { set(false); store.set('always', false); layout(); closePop() }; b.onclick = () => { set(true); layout(); closePop() }; sw.onchange = () => { store.set('always', sw.checked); if (!sw.checked) set(spread); layout(); paintIt() }; paintIt()
  menu(e.currentTarget, [{ node: d }])
}

/* ---------- 編集と閲覧 ---------- */
let mode = store.get('mode') === 'view' ? 'view' : 'edit'
function setMode(m, save = true) {
  mode = m; if (save) store.set('mode', m); const on = m === 'edit' && cur !== 'sample'
  if (!on) closeAll(); $('note').classList.toggle('viewing', !on); $('mEdit').setAttribute('aria-pressed', on); $('mView').setAttribute('aria-pressed', !on); $('seg2').hidden = cur === 'sample'
  $('title').readOnly = !on; $('sub').disabled = !on; $('title').tabIndex = $('sub').tabIndex = on ? 0 : -1
  if (editor) { editor.setEditable(on && !sheetOn, false); if (!on) editor.view.dom.blur() } sync()
}
$('mEdit').onclick = () => { if (sheetOn) sheet(false); setMode('edit') }; $('mView').onclick = () => { settle(); setMode('view') }

/* ---------- 開く・切り替える ---------- */
let view = 'home'
function setView(v) { if (v === 'note' && !cur || v === 'test' && !T) v = 'home'; view = v; for (const id of ['home', 'note', 'test']) $(id).hidden = id !== v; if (v !== 'note') closeAll(); if (v === 'home') toc(); if (v === 'note') { layout(false); index(); grow() } if (v !== 'test') T = null }
const go = v => { setView(v); const h = '#' + view; if ((location.hash || '#home') !== h) location.hash = h }
addEventListener('hashchange', () => { const v = location.hash.slice(1) || 'home'; if (v !== view) { if (view === 'test') endTest(); setView(['home', 'note'].includes(v) ? v : 'home') } })
function show(id, sameNote) {
  settle(); if (editor && cur && !sameNote && draft.has(cur)) flush()
  const n = id === 'sample' ? SAMPLE : notes.get(id); if (!n) return
  const y = spread ? $('scr').scrollLeft : $('scr').scrollTop, hadFocus = sameNote && editor?.isFocused, at = hadFocus && editor.state.selection.from
  cur = id; if (id !== 'sample') { store.set('last', id); sel = subOf(n); store.set('sub', sel) }
  closeAll(); editor?.destroy(); $('page').replaceChildren()
  const sample = id === 'sample'; let content = ''
  try { content = n.doc ? JSON.parse(n.doc) : n.md ? mdToHtml(n.md) : '' } catch {}
  $('sub').value = subOf(n); $('title').value = n.title || ''; $('use').hidden = !sample; paint()
  editor = new Editor({
    element: $('page'), extensions, content, editable: !sample && mode === 'edit', injectCSS: false,
    editorProps: { attributes: { class: 'pm', 'aria-label': 'ノートの中身', lang: 'ja' }, scrollMargin: { top: 32, bottom: 140, left: 0, right: 0 }, scrollThreshold: { top: 32, bottom: 140, left: 0, right: 0 }, handleScrollToSelection: toCaret, handlePaste: onPaste, transformPastedHTML: cleanHtml, handleClick: nearMath, handleDrop: (v, e) => { const f = [...e.dataTransfer?.files || []].find(f => f.type.startsWith('image/')); if (!f) return false; e.preventDefault(); addImage(f); return true } },
    onUpdate: () => { touch(); tocSoon(); pageSoon() }, onTransaction: () => sync()
  })
  status(''); sheet(false); setMode(mode, false); if (!sameNote) $('scr').scrollTo({ left: 0, top: 0, behavior: 'auto' }); grow(); if (view === 'note') { layout(false); index(); if (sameNote) $('scr').scrollTo({ [spread ? 'left' : 'top']: y, behavior: 'auto' }) }
  if (hadFocus) editor.commands.focus(Math.min(at, editor.state.doc.content.size))
}
const paint = () => { const k = $('sub').value; $('note').dataset.s = k; $('sky').src = `scene-${k}-w.svg`; $('sname').textContent = SUBJECTS.find(s => s[0] === k)[1] }
const grow = () => { if (CSS.supports('field-sizing', 'content')) return; const t = $('title'); t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px' }
function create(from) {
  const id = newId(), now = Date.now()
  notes.set(id, { title: from?.title || '', subject: from?.subject || sel, doc: from?.doc || '', created: now, updated: 0 })
  trashView = false; $('q').value = ''; mode = 'edit'; store.set('mode', 'edit'); show(id); if (from) touch(id, false); go('note'); if (!from) $('title').focus()
}
for (const [k, t] of SUBJECTS) $('sub').append(el('option', { value: k, textContent: t }))
$('sub').onchange = () => { paint(); sel = $('sub').value; store.set('sub', sel); touch() }
$('title').oninput = () => { grow(); touch() }
$('title').onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); editor.view.focus(); editor.commands.setTextSelection(1) } }
$('new').onclick = () => create()
$('useGo').onclick = () => create({ title: SAMPLE.title, subject: SAMPLE.subject, doc: JSON.stringify(editor.getJSON()) })
$('back').onclick = $('back2').onclick = () => go('home')


/* ---------- 試す：赤字の空欄と、自分で書いた問いから出題 ---------- */
const schema = getSchema(extensions), serial = DOMSerializer.fromSchema(schema)
const jsonOf = n => { if (n.doc) return JSON.parse(n.doc); if (!n.md) return { content: [] }; const e = new Editor({ extensions, content: mdToHtml(n.md) }), j = e.getJSON(); e.destroy(); return j }
const textOf = x => (x.text || '') + texLite(x.attrs?.tex || '') + (x.content || []).map(textOf).join('')
const hasAka = x => x.marks?.some(m => m.type === 'aka') || x.content?.some(hasAka)
const hash = t => { let h = 5381; for (let i = 0; i < t.length; i++) h = h * 33 ^ t.charCodeAt(i); return (h >>> 0).toString(36) }
const cardsOf = n => memo(n, 'cards', () => {
  const out = []; let h1 = '', h2 = '', at = 0
  const add = (nodes, extra) => { const t = nodes.map(textOf).join(' '); out.push({ at, key: hash(t + JSON.stringify(nodes.map(x => x.type))), path: [h1, h2, extra].filter(Boolean).join('　'), q: nodes, len: t.length, wide: nodes[0].type === 'table' }) }
  const walk = (x, extra) => {
    if (x.type === 'heading') { if (x.attrs?.level === 1) { h1 = textOf(x); h2 = '' } else h2 = textOf(x) }
    else if (x.type === 'qa') { const [q, a] = x.content, t = textOf(q); if (t.trim() && textOf(a).trim() + (JSON.stringify(a).includes('"image"') ? 'x' : '')) out.push({ at, key: hash(t), path: h1, q: [{ type: 'paragraph', content: q.content }], a: a.content, len: t.length }) }
    else if (x.type === 'table') { const [f, ...r] = x.content, hd = f.content.every(c => c.type === 'tableHeader'); for (const l of hd ? r : x.content) if (hasAka(l)) add([{ type: 'table', content: hd ? [f, l] : [l] }], extra) }
    else if (x.type === 'paragraph') { if (hasAka(x)) add([x], extra) }
    else x.content?.forEach(c => walk(c, x.type === 'box' ? kindName(x.attrs?.kind) : extra))
  }
  try { jsonOf(n).content?.forEach((x, i) => { at = i; walk(x) }) } catch {}
  const seen = {}; for (const c of out) { seen[c.key] = (seen[c.key] || 0) + 1; if (seen[c.key] > 1) c.key += '-' + seen[c.key] }
  return out
})
function draw(nodes) { const d = el('div'); d.append(serial.serializeFragment(schema.nodeFromJSON({ type: 'doc', content: nodes }).content)); for (const m of d.querySelectorAll('[data-tex]')) drawTex(m, m.dataset.tex, m.tagName === 'DIV'); return d }
let T = null
function askTest(btn, cards, name, sub, from, mix) {
  const weak = cards.filter(c => noteOf(c)?.weak?.includes(c.key)), run = cs => startTest(cs, name, sub, from, mix)
  if (!cards.length) return toast('赤字か「問い」を入れると、ここから試せる')
  weak.length && weak.length < cards.length ? menu(btn, [{ t: `全部　${cards.length}問`, f: () => run(cards) }, { t: `あやしいのだけ　${weak.length}問`, f: () => run(weak) }]) : run(cards)
}
const noteOf = c => c.id === 'sample' ? SAMPLE : notes.get(c.id)
$('bTest').onclick = e => { settle(); const n = cur === 'sample' ? SAMPLE : notes.get(cur); askTest(e.currentTarget, cardsOf(n).map(c => ({ ...c, id: cur })), $('title').value || '無題', $('sub').value, 'note', false) }
function startTest(cards, name, sub, from, mix) {
  cards = [...cards]; if (mix) for (let i = cards.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0;[cards[i], cards[j]] = [cards[j], cards[i]] }
  T = { cards, name, sub, from, mix, i: 0, res: [], open: false, dirty: new Set() }
  $('test').dataset.s = sub; $('tsil').src = `scene-${sub}-w.svg`; $('tname').textContent = name; $('tend').hidden = true; go('test'); ask()
}
function ask() {
  const c = T.cards[T.i]; T.open = false
  $('tpath').textContent = T.mix ? [noteOf(c)?.title, c.path].filter(Boolean).join('　') : c.path
  const q = draw(c.q), ans = []
  if (!c.a) { const bl = [...q.querySelectorAll('.aka')], many = bl.length > 1; bl.forEach((a, i) => { ans.push([...a.childNodes].map(x => x.cloneNode(true))); a.replaceWith(el('span', { className: 'bl' + (many ? '' : ' one'), textContent: many ? i + 1 : '？', style: `width:${Math.min(12, Math.max(2.4, a.textContent.length * .9))}em` })) }) }
  T.ans = ans; $('tqb').replaceChildren(...q.childNodes); $('tb').className = c.wide || c.len > 80 ? 'l' : c.len > 28 ? 'm' : ''; $('tb').scrollTop = 0
  $('tn').textContent = `${T.i + 1} / ${T.cards.length}`; $('tp').hidden = T.cards.length > 24; $('tp').replaceChildren(...T.cards.map((_, i) => el('i', { className: i === T.i ? 'now' : T.res[i] === undefined ? '' : T.res[i] ? 'ok' : 'ng' })))
  const b = el('button', { id: 'tshow', textContent: '答えを見る', onclick: reveal }); $('ta').replaceChildren(b)
  $('te').replaceChildren(el('button', { textContent: T.i ? '前に戻る' : 'やめる', onclick: () => T.i ? (T.i--, ask()) : $('tback').click() }))
}
function reveal() {
  if (!T || T.open) return; T.open = true; const c = T.cards[T.i], box = el('div', { className: 'pm' })
  if (c.a) box.append(...draw(c.a).childNodes)
  else box.append(el('ol', {}, ...T.ans.map((a, i) => { const s = el('span', { className: 'aka' }); s.append(...a); return el('li', {}, ...(T.ans.length > 1 ? [el('i', { textContent: i + 1 })] : []), s) })))
  $('ta').replaceChildren(box); $('ta').scrollTop = 0
  $('te').replaceChildren(el('button', { textContent: 'あやしい', onclick: () => judge(false) }), el('button', { className: 'y', textContent: '言えた', onclick: () => judge(true) }))
}
function judge(ok) {
  const c = T.cards[T.i], n = noteOf(c); T.res[T.i] = ok
  if (n && c.id !== 'sample') { const w = new Set(n.weak || []); if (ok ? w.delete(c.key) : !w.has(c.key) && w.add(c.key)) { n.weak = [...w]; T.dirty.add(c.id) } }
  if (++T.i < T.cards.length) return ask()
  const good = T.res.filter(Boolean).length, bad = T.cards.filter((_, i) => !T.res[i]), all = T.cards.length; T.i = all - 1; endTest()
  const { name, sub, from, mix } = T, back = el('button', { className: 'g pill', textContent: from === 'note' ? 'ノートに戻る' : '教科の画面に戻る', onclick: () => $('tback').click() })
  $('tend').hidden = false; $('tend').querySelector('h2').textContent = bad.length ? `${all}問中${good}問、言えた` : `${all}問、全部言えた`
  $('tendb').replaceChildren(...(bad.length ? [el('button', { className: 'pill w', textContent: `あやしい${bad.length}問をもう一度`, onclick: () => startTest(bad, name, sub, from, mix) })] : []), back)
  $('tsky').replaceChildren(); fetch(`scene-${sub}-w.svg`).then(r => r.text()).then(t => { const s = document.importNode(new DOMParser().parseFromString(t, 'image/svg+xml').documentElement, true); s.style.setProperty('--d', (1 - good / all) * 280 + 'px'); $('tsky').replaceChildren(s) }).catch(() => {}) // 言えた割合だけ日が昇る
}
function endTest() { if (T) { for (const id of T.dirty) if (notes.has(id)) touch(id, false); T.dirty.clear() } }
$('tback').onclick = () => { const f = T?.from || 'home'; endTest(); go(f) }
addEventListener('keydown', e => {
  if (view !== 'test' || !T || !$('tend').hidden || e.target.closest?.('button') && (e.key === 'Enter' || e.key === ' ')) return
  if (!T.open && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); reveal() } else if (T.open && (e.key === '1' || e.key === 'ArrowLeft')) judge(false); else if (T.open && (e.key === '2' || e.key === 'ArrowRight')) judge(true)
})

/* ---------- 道具 ---------- */
const chain = () => editor.chain().focus()
const hold = e => { if (e.target.closest('button')) e.preventDefault() } // キーボードを閉じさせない
for (const id of ['fmt', 'ctx']) $(id).addEventListener('mousedown', hold)
$('undo').onclick = () => chain().undo().run(); $('redo').onclick = () => chain().redo().run()
const toggleMark = m => { const s = editor.state.selection; if (s.node?.type.name === 'mathInline') { const on = s.node.marks.some(x => x.type.name === m); const { from, to } = s; editor.chain().command(({ tr, state }) => { on ? tr.removeMark(from, to, state.schema.marks[m]) : tr.addMark(from, to, state.schema.marks[m].create()); return true }).run() } else chain().toggleMark(m).run() }
$('fA').onclick = () => toggleMark('aka'); $('fM').onclick = () => toggleMark('marker'); $('fB').onclick = () => toggleMark('bold')
const setBlock = { 本文: c => { if (editor.isActive('bulletList')) c.toggleBulletList(); else if (editor.isActive('orderedList')) c.toggleOrderedList(); return c.setParagraph() }, 見出し: c => c.setHeading({ level: 1 }), 小見出し: c => c.setHeading({ level: 2 }), 箇条書き: c => c.toggleBulletList(), 番号つき: c => c.toggleOrderedList() }
const blockName = () => editor.isActive('bulletList') ? '箇条書き' : editor.isActive('orderedList') ? '番号つき' : editor.isActive('heading', { level: 1 }) ? '見出し' : editor.isActive('heading', { level: 2 }) ? '小見出し' : '本文'
$('fP').onclick = e => menu(e.currentTarget, [...Object.keys(setBlock).map(k => ({ t: k, on: blockName() === k, f: () => setBlock[k](chain()).run() })), {}, { t: '区切り線', f: () => chain().setHorizontalRule().run() }])
$('fX').onclick = () => openMath({})
$('fK').onclick = e => menu(e.currentTarget, [...KINDS.map(([k, t]) => ({ t, f: () => addBox(k) })), ...(editor.isActive('box') ? [{}, { t: '枠を外す', f: () => unwrap('box') }] : [])])
const topIndex = () => { const { $from, $to } = editor.state.selection; return [$from.index(0), $to.index(0)] }
function addBox(kind) {
  if (editor.isActive('box')) return chain().updateAttributes('box', { kind }).run()
  editor.chain().focus().command(({ tr, state }) => {
    const [a, b] = topIndex(), kids = []; let pos = 0, from = 0, to = 0
    state.doc.forEach((n, p, i) => { if (i === a) from = p; if (i >= a && i <= b) { to = p + n.nodeSize; if (n.type.name === 'side' || n.type.name === 'box') n.forEach(c => kids.push(c)); else kids.push(n) } })
    const at = state.selection.from; tr.replaceWith(from, to, state.schema.nodes.box.create({ kind }, kids))
    tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(at + 1, tr.doc.content.size)))); return true
  }).run()
}
function unwrap(name) {
  editor.chain().focus().command(({ tr, state }) => { const { $from } = state.selection; if ($from.depth < 1 || $from.node(1).type.name !== name) return false; const a = $from.before(1), n = $from.node(1), at = state.selection.from; tr.replaceWith(a, a + n.nodeSize, n.content); tr.setSelection(TextSelection.near(tr.doc.resolve(Math.max(1, at - 1)))); return true }).run()
}
$('fS').onclick = () => { // 今いる段落の横に置く
  if (editor.isActive('side')) return unwrap('side')
  chain().command(({ tr, state }) => { const { $from } = state.selection, p = $from.depth ? $from.before(1) : $from.pos; tr.insert(p, state.schema.nodes.side.create(null, state.schema.nodes.paragraph.create())); tr.setSelection(TextSelection.create(tr.doc, p + 2)).scrollIntoView(); return true }).run()
}
$('fQ').onclick = () => { // 今の行の下（空の行ならその場所）に問いを置く
  chain().command(({ tr, state }) => { const { $from } = state.selection, n = state.schema.nodes, blank = $from.depth === 1 && !$from.parent.content.size, a = blank ? $from.before(1) : $from.depth ? $from.after(1) : state.selection.to
    tr.replaceWith(a, blank ? $from.after(1) : a, n.qa.create(null, [n.qaQ.create(), n.qaA.create(null, n.paragraph.create())])); tr.setSelection(TextSelection.create(tr.doc, a + 2)).scrollIntoView(); return true }).run()
}
$('fT').onclick = () => { if (!editor.isActive('table')) chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() }
$('fI').onclick = () => $('file').click(); $('file').onchange = () => { const f = $('file').files[0]; $('file').value = ''; if (f) addImage(f) }
let ctxNow = ''
function sync() { // 今の場所に合わせて道具の表示を直す
  if (!editor?.state) return
  const inQa = editor.isActive('qa'); $('fK').disabled = $('fS').disabled = inQa; $('fQ').disabled = inQa || editor.isActive('box') || editor.isActive('side') || editor.isActive('table'); $('fQ').setAttribute('aria-pressed', inQa)
  $('undo').disabled = !editor.can().undo(); $('redo').disabled = !editor.can().redo()
  const bn = blockName(); $('fP').firstElementChild.textContent = innerWidth >= 1100 ? { 箇条書き: '箇条', 番号つき: '番号', 小見出し: '小見出' }[bn] || bn : bn
  for (const [id, m] of [['fA', 'aka'], ['fM', 'marker'], ['fB', 'bold']]) $(id).setAttribute('aria-pressed', editor.isActive(m))
  $('fS').setAttribute('aria-pressed', editor.isActive('side')); $('fT').disabled = editor.isActive('table')
  let key = '', acts = []; const c = f => () => f(chain()).run()
  if (editor.isEditable && $('mxp').hidden) {
    if (editor.isActive('image')) { const s = editor.getAttributes('image').size; key = 'img' + s; acts = [['小', c(x => x.updateAttributes('image', { size: 's' })), s === 's'], ['中', c(x => x.updateAttributes('image', { size: 'm' })), s === 'm'], ['大', c(x => x.updateAttributes('image', { size: 'l' })), s === 'l'], 0, ['画像を消す', c(x => x.deleteSelection())]] }
    else if (editor.isActive('table')) { key = 'tbl'; acts = [['行を足す', c(x => x.addRowAfter())], ['列を足す', c(x => x.addColumnAfter())], 0, ['行を消す', c(x => x.deleteRow())], ['列を消す', c(x => x.deleteColumn())], ['表を消す', c(x => x.deleteTable())]] }
  }
  if (key !== ctxNow) { ctxNow = key; $('ctx').hidden = !key; $('ctx').replaceChildren(...acts.map(a => { if (!a) return el('span', { className: 'sep' }); const b = el('button', { className: 'sub', textContent: a[0], onclick: a[1] }); if (a.length > 2) b.setAttribute('aria-pressed', a[2]); return b })) }
}
/* 開くメニュー */
let pop = null
function closePop() { if (pop) { pop.btn.setAttribute('aria-expanded', 'false'); pop.box.remove(); pop = null } }
function menu(btn, items) {
  if (pop?.btn === btn) return closePop(); closePop()
  const box = el('div', { className: 'pop' }); box.setAttribute('role', 'menu'); box.addEventListener('mousedown', e => e.preventDefault())
  for (const it of items) { if (it.node) { box.append(it.node); continue } if (!it.t) { box.append(el('hr')); continue } const b = el('button', { textContent: it.t, onclick: () => { closePop(); it.f() } }); b.setAttribute('role', it.on === undefined ? 'menuitem' : 'menuitemradio'); if (it.on !== undefined) b.setAttribute('aria-checked', it.on); box.append(b) }
  document.body.append(box); const r = btn.getBoundingClientRect(), w = box.offsetWidth
  box.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + 'px'
  if (r.top > innerHeight / 2) box.style.bottom = innerHeight - r.top + 12 + 'px'; else box.style.top = r.bottom + 8 + 'px'
  btn.setAttribute('aria-expanded', 'true'); pop = { btn, box }
}
addEventListener('pointerdown', e => { if (pop && !pop.box.contains(e.target) && !pop.btn.contains(e.target)) closePop() })
addEventListener('keydown', e => { if (e.key === 'Escape') { if (pop) closePop(); else if (!$('mxp').hidden) closeMath(); else if (sheetOn) sheet(false) } if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); flush() } })
function closeAll() { closePop(); if (!$('mxp').hidden) closeMath(true) }
const SIZES = [['小', '15px'], ['中', '17px'], ['大', '20px']]
const setSize = s => { document.documentElement.style.setProperty('--fs', s); store.set('fs', s); pageSoon?.() }; if (SIZES.some(s => s[1] === store.get('fs'))) setSize(store.get('fs'))
const setPaper = p => { document.documentElement.dataset.paper = p; store.set('paper', p) }; setPaper(store.get('paper') === 'dark' ? 'dark' : 'light')
const pick = (label, opts, now, f) => { const d = el('div', { className: 'sz' }, el('span', { textContent: label })); for (const [t, v] of opts) { const b = el('button', { textContent: t, onclick: () => { f(v); d.querySelectorAll('button').forEach(x => x.setAttribute('aria-checked', x === b)) } }); b.setAttribute('role', 'menuitemradio'); b.setAttribute('aria-checked', v === now); d.append(b) } return { node: d } }
$('more').onclick = e => menu(e.currentTarget, [pick('文字の大きさ', SIZES, store.get('fs') || '17px', setSize), pick('紙の色', [['白', 'light'], ['黒', 'dark']], document.documentElement.dataset.paper, setPaper),
  ...(innerWidth < 700 ? [{}, { t: '目次', f: () => { const h = heads(); h.length ? menu($('more'), h.map(x => ({ node: headRow(x, () => { closePop(); jump(x.pos) }) }))) : toast('見出しを入れると目次になる') } }, { t: '覚えること', f: () => menu($('more'), [{ node: poolList(closePop).list }]) }] : []), ...(downloads ? [{}, { t: 'PDFにする・印刷する', f: openPdf }] : []), ...(cur !== 'sample' ? [{}, { t: 'ゴミ箱に入れる', f: trash }] : [])])
let toastT = 0
function toast(t, b, f) { const x = $('toast'); x.hidden = false; x.firstElementChild.textContent = t; x.lastElementChild.hidden = !b; x.lastElementChild.textContent = b || ''; x.lastElementChild.onclick = () => { x.hidden = true; f() }; clearTimeout(toastT); toastT = setTimeout(() => { x.hidden = true }, 6000) }
function trash() {
  settle(); const id = cur, n = notes.get(id); n.trashed = true; touch(id, false)
  go('home')
  toast('ゴミ箱に入れた', '元に戻す', () => { n.trashed = false; touch(id, false); show(id); go('note') })
}

/* ---------- 赤シート ---------- */
let sheetOn = false, sheetY = 0
function sheet(on) {
  sheetOn = on; const p = $('box'); p.classList.toggle('sheeton', on); $('sheet').hidden = $('grip').hidden = !on; $('bSheet').setAttribute('aria-pressed', on); closeAll()
  if (editor) { editor.setEditable(!on && mode === 'edit' && cur !== 'sample', false); editor.view.dispatch(editor.state.tr.setMeta(peekKey, 'clear')); if (on) editor.commands.blur() }
  if (on) moveSheet(spread ? bh * .3 : document.querySelector('.hd').getBoundingClientRect().bottom - p.getBoundingClientRect().top - 48); $('pane').classList.toggle('sheeton', on); sync()
}
function moveSheet(y) { const h = $('box').clientHeight, top = 0; sheetY = Math.max(top, Math.min(h - 48, y)); $('box').style.setProperty('--y', sheetY + 'px'); $('grip').setAttribute('aria-valuenow', Math.round((sheetY - top) / (h - 48 - top) * 100)) }
$('bSheet').onclick = () => sheet(!sheetOn)
$('grip').onpointerdown = e => { const g = e.currentTarget, d = e.clientY - sheetY; g.setPointerCapture(e.pointerId); g.onpointermove = m => moveSheet(m.clientY - d); g.onpointerup = g.onpointercancel = () => { g.onpointermove = null } }
$('grip').onkeydown = e => { const d = { ArrowUp: -24, ArrowDown: 24 }[e.key]; if (d) { e.preventDefault(); moveSheet(sheetY + d) } }
addEventListener('resize', () => sheetOn && moveSheet(sheetY))
$('page').addEventListener('click', e => {
  const a = sheetOn && e.target.closest('.aka'); if (!a) return
  const pos = editor.view.posAtDOM(a, 0), r = editor.state.doc.resolve(pos), start = r.start(), runs = []
  r.parent.forEach((n, o) => { if (!n.marks.some(m => m.type.name === 'aka')) return; const l = runs.at(-1), f = start + o, t = f + n.nodeSize; if (l && l.to === f) l.to = t; else runs.push({ from: f, to: t }) })
  const hit = runs.find(x => pos >= x.from && pos < x.to) || runs.find(x => pos === x.to); if (hit) editor.view.dispatch(editor.state.tr.setMeta(peekKey, hit))
})

/* ---------- 数式 ---------- */
const KEYS = {
  m: [['\\frac{a}{b}', '\\frac{}{}'], ['x^{n}', '^{}'], ['x_{n}', '_{}'], ['\\sqrt{x}', '\\sqrt{}'], ['\\int_a^b', '\\int_{}^{} '], ['\\sum', '\\sum_{}^{} '], ['\\lim', '\\lim_{ \\to }'], ['\\vec{a}', '\\vec{}'], ['\\times', '\\times '], ['\\pm', '\\pm '], ['\\leqq', '\\leqq '], ['\\geqq', '\\geqq '], ['\\neq', '\\neq '], ['\\fallingdotseq', '\\fallingdotseq '], ['\\infty', '\\infty '], ['\\to', '\\to '], ['\\theta', '\\theta '], ['\\pi', '\\pi '], ['\\alpha', '\\alpha '], ['\\beta', '\\beta '], ['\\gamma', '\\gamma '], ['\\Delta', '\\Delta '], ['\\omega', '\\omega '], ['\\lambda', '\\lambda '], ['\\mu', '\\mu '], ['\\rho', '\\rho '], ['\\varepsilon', '\\varepsilon '], ['\\Omega', '\\Omega '], ['\\sin', '\\sin '], ['\\cos', '\\cos '], ['\\log', '\\log ']],
  c: [['\\ce{->}', ' -> '], ['\\ce{<=>}', ' <=> '], ['\\ce{->[\\text{熱}]}', ' ->[\\text{}] '], ['\\ce{A^2+}', '^2+'], ['\\ce{A^2-}', '^2-'], ['\\text{沈殿}\\downarrow', ' v'], ['\\text{気体}\\uparrow', ' ^'], ['\\ce{=}', '='], ['\\ce{#}', '#']]
}
let mx = null
function nearMath(view, pos, e) { // 1文字だけの数式も、近くをタップすれば開く
  if (!view.editable) return false
  for (const p of [pos, pos - 1]) { const n = p >= 0 && view.state.doc.nodeAt(p); if (n?.type.name !== 'mathInline') continue
    for (const r of view.nodeDOM(p).getClientRects()) if (e.clientX > r.left - 6 && e.clientX < r.right + 6 && e.clientY > r.top - 10 && e.clientY < r.bottom + 10) { openMath({ pos: p, tex: n.attrs.tex, block: false }); return true } }
  return false
}
function openMath(o) {
  const chem = o.tex && /^\\ce\{([\s\S]*)\}$/.exec(o.tex); let tex = o.tex || ''
  if (o.pos === undefined && editor) { const { from, to, empty } = editor.state.selection; if (!empty) tex = editor.state.doc.textBetween(from, to, ' ') }
  mx = { pos: o.pos, chem: o.pos !== undefined ? !!chem : $('sub').value === 'che' }; $('mt').value = chem ? chem[1] : tex; $('mD').checked = !!o.block
  $('mDel').hidden = o.pos === undefined; $('mGo').textContent = o.pos === undefined ? '入れる' : '直す'; $('mxp').hidden = false; $('pane').classList.add('has-mx'); $('ctx').hidden = true; ctxNow = ''; used(); kind(mx.chem); $('mt').focus(); $('mt').setSelectionRange(9e9, 9e9)
}
function used() { // 一度書いた式は、押すだけでもう一度入る
  const set = new Set(); editor.state.doc.descendants(n => { const t = n.attrs.tex; if (t && t.length > 4) { set.delete(t); set.add(t) } })
  $('mu').replaceChildren(...[...set].slice(-6).reverse().map(t => { const b = el('button', { onclick: () => { const c = /^\\ce\{([\s\S]*)\}$/.exec(t); kind(!!c); const m = $('mt'); m.value.trim() && !!c === mx.chem ? m.setRangeText(c ? c[1] : t, m.selectionStart, m.selectionEnd, 'end') : m.value = c ? c[1] : t; m.focus(); preview() } }); b.setAttribute('aria-label', t); drawTex(b, t, false); return b }))
}
function closeMath(quiet) { $('mxp').hidden = true; $('pane').classList.remove('has-mx'); mx = null; if (!quiet) { editor.commands.focus(); sync() } }
const mathTex = () => { const v = $('mt').value.trim(); return mx.chem ? `\\ce{${v}}` : v }
function kind(chem) {
  mx.chem = chem; $('mM').setAttribute('aria-pressed', !chem); $('mC').setAttribute('aria-pressed', chem); $('mt').placeholder = chem ? '2H2 + O2 -> 2H2O' : 'x^2 + \\frac{1}{2}'
  $('mk').replaceChildren(...KEYS[chem ? 'c' : 'm'].map(([face, put]) => { const b = el('button', { onclick: () => {
    const t = $('mt'), a = t.selectionStart, z = t.selectionEnd, sel = t.value.slice(a, z), i = put.indexOf('{}'), s = sel && i >= 0 ? put.slice(0, i + 1) + sel + put.slice(i + 1) : put
    t.setRangeText(s, a, z, 'end'); const nx = s.indexOf('{}'); if (nx >= 0) t.setSelectionRange(a + nx + 1, a + nx + 1); t.focus(); preview() } }); b.setAttribute('aria-label', put.trim()); drawTex(b, face, false); return b }))
  $('mk').scrollLeft = 0; preview()
}
function preview() { const v = $('mt').value.trim(); $('mGo').disabled = !v; if (!v) return void $('mv').replaceChildren(el('em', { textContent: 'ここに仕上がりが出る' }))
  try { katex.render(mathTex(), $('mv'), { displayMode: $('mD').checked, throwOnError: true, strict: false }) } catch { $('mv').replaceChildren(el('em', { textContent: 'まだ途中。カッコの数が合うと表示される' })) } }
$('mxp').addEventListener('mousedown', hold); $('mt').oninput = preview; $('mD').onchange = preview; $('mM').onclick = () => kind(false); $('mC').onclick = () => kind(true); $('mNo').onclick = () => closeMath()
$('mt').onkeydown = e => { if (e.key === 'Enter' && !e.isComposing && !e.shiftKey) { e.preventDefault(); if (!$('mGo').disabled) $('mGo').click() } }
$('mGo').onclick = () => {
  const tex = mathTex(), block = $('mD').checked, pos = mx.pos, s = editor.schema.nodes
  editor.chain().command(({ tr, state }) => {
    if (pos !== undefined) {
      const old = state.doc.nodeAt(pos); if (!old) return false
      if ((old.type.name === 'mathBlock') === block) { tr.setNodeMarkup(pos, null, { tex }, old.marks); return true }
      if (!block) { tr.replaceWith(pos, pos + 1, s.paragraph.create(null, s.mathInline.create({ tex }))); return true }
      tr.delete(pos, pos + 1); const r = tr.doc.resolve(pos), d = r.depth, wrap = !r.parent.content.size; wrap ? tr.replaceWith(r.before(d), r.after(d), s.mathBlock.create({ tex })) : tr.insert(r.after(d), s.mathBlock.create({ tex })); return true
    }
    if (block) { const r = state.selection.$from, empty = r.parent.isTextblock && !r.parent.content.size && r.parent.type.name === 'paragraph', d = r.depth
      if (!r.parent.isTextblock) { tr.replaceSelectionWith(s.mathBlock.create({ tex })); return true }
      let at = r.after(d); if (empty && !['tableCell', 'tableHeader', 'listItem'].includes(r.node(d - 1).type.name)) { tr.replaceWith(r.before(d), r.after(d), s.mathBlock.create({ tex })); at = r.before(d) } else tr.insert(at, s.mathBlock.create({ tex }))
      const after = at + 1; if (!tr.doc.resolve(after).nodeAfter) tr.insert(after, s.paragraph.create()); tr.setSelection(TextSelection.near(tr.doc.resolve(after))).scrollIntoView(); return true }
    tr.replaceSelectionWith(s.mathInline.create({ tex }), true); return true
  }).run(); closeMath()
}
$('mDel').onclick = () => { const p = mx.pos, n = editor.state.doc.nodeAt(p); editor.chain().deleteRange({ from: p, to: p + n.nodeSize }).run(); closeMath() }

/* ---------- 貼り付け・画像 ---------- */
function onPaste(view, e) {
  const cd = e.clipboardData, f = [...cd.files].find(f => f.type.startsWith('image/')), html = cd.getData('text/html'), text = cd.getData('text/plain')
  if (f && !text) { addImage(f); return true }
  if (/data-pm-slice/.test(html) || !looksMd(text)) return false
  editor.commands.insertContent(mdToHtml(text)); return true
}
function cleanHtml(html) { // 画面で選んでコピーした文章：数式を元の式に戻し、見出しを2段に寄せる
  if (/data-pm-slice/.test(html)) return html
  const d = new DOMParser().parseFromString(html, 'text/html')
  for (const k of d.querySelectorAll('.katex')) {
    const tex = k.querySelector('annotation')?.textContent; if (!tex) continue
    const big = k.closest('.katex-display'), m = d.createElement(big ? 'div' : 'span'); m.setAttribute('data-tex', tex.trim()); (big || k).replaceWith(m)
  }
  const hs = [...d.querySelectorAll('h1,h2,h3,h4,h5,h6')], min = Math.min(...hs.map(h => +h.tagName[1]))
  for (const h of hs) { const n = d.createElement(+h.tagName[1] === min ? 'h1' : 'h2'); n.append(...h.childNodes); h.replaceWith(n) }
  return d.body.innerHTML
}
async function addImage(file) {
  if (!assets) return toast('この画面では画像を保存できない')
  toast('画像を入れてる')
  try {
    const bmp = await createImageBitmap(file), k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height)), c = el('canvas', { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) }); c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height)
    const blob = await new Promise(r => c.toBlob(r, 'image/webp', .9)), up = await assets.upload(blob); $('toast').hidden = true
    chain().setImage({ src: (assets.path || '/_blob/') + up.id }).run()
  } catch (e) { toast(e?.code === 'unsupported_type' ? e.message : '画像を入れられなかった。もう一度試して') }
}

/* ---------- PDF にする ---------- */
function printDom(blank) {
  const body = draw(editor.getJSON().content || []), pr = el('div', { className: 'pr' }); pr.dataset.s = $('sub').value
  while (body.lastElementChild?.tagName === 'P' && !body.lastElementChild.childNodes.length) body.lastElementChild.remove()
  pr.append(el('p', { className: 's0', textContent: $('sub').selectedOptions[0].textContent }), el('div', { className: 't0', textContent: $('title').value.trim() || '無題' }), ...body.childNodes)
  let n = 0; for (const h of pr.querySelectorAll('h1')) h.prepend(el('span', { className: 'n', textContent: ++n })); for (const x of pr.querySelectorAll('section')) x.prepend(el('span', { className: 'n', textContent: x.dataset.label }))
  for (const l of pr.querySelectorAll('ul,ol')) [...l.children].forEach((x, i) => x.prepend(el('span', { className: 'n', textContent: l.tagName === 'OL' ? i + (+l.getAttribute('start') || 1) + '.' : '•' })))
  for (const p of pr.querySelectorAll('p:empty')) p.append(el('br')); if (pr.querySelector('aside')) pr.classList.add('sd')
  if (blank) for (const a of pr.querySelectorAll('.aka')) a.replaceWith(el('span', { className: 'bl', style: `width:${Math.min(14, Math.max(3, a.textContent.replace(/\s/g, '').length * 1.25))}em` }))
  return pr
}
const script = src => new Promise((ok, no) => { if (document.querySelector(`script[src="${src}"]`)) return ok(); const e = el('script', { src, onload: ok, onerror: () => { e.remove(); no(new Error(src)) } }); document.head.append(e) })
const P = { blank: false, two: false }
async function openPdf() {
  settle(); closeAll(); const box = $('pdf'); box.hidden = false
  box.innerHTML = '<div><div class="t"><h2>PDFにする</h2><button class="ic" aria-label="閉じる"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div><div id="pvw"></div><div class="o"></div><div class="e"><span role="status"></span><button class="go">PDFを保存</button></div></div>'
  const seg = (label, key, opts) => { const g = el('div', { className: 'seg' }); opts.forEach(([t, v]) => { const b = el('button', { textContent: t, onclick: () => { P[key] = v; g.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b)); fresh() } }); b.setAttribute('aria-pressed', P[key] === v); g.append(b) }); return el('div', {}, el('span', { textContent: label }), g) }
  box.querySelector('.o').append(seg('赤字', 'blank', [['そのまま', false], ['空欄にする', true]]), seg('A4の紙1枚に', 'two', [['1ページ', false], ['2ページ', true]]))
  const close = () => { box.hidden = true; $('prbox').replaceChildren(); $('more').focus() }, info = box.querySelector('.e span'), go = box.querySelector('.go'); box.querySelector('.ic').onclick = close; box.onclick = e => { if (e.target === box) close() }; box.onkeydown = e => { if (e.key === 'Escape') { e.stopPropagation(); close() } }; go.focus()
  let pr, n = 1
  const fresh = async () => {
    pr = printDom(P.blank); $('prbox').replaceChildren(pr); await document.fonts.ready; await Promise.all([...pr.querySelectorAll('img')].map(i => i.decode().catch(() => {}))); if (!pr.isConnected) return
    n = Math.max(1, Math.ceil((pr.scrollWidth - 2) / 794)); const sheets = P.two ? Math.ceil(n / 2) : n; info.textContent = `A4${P.two ? '横' : '縦'}　${sheets}枚` + (P.two ? `（${n}ページ）` : '')
    const v = $('pvw'), z = el('div', { className: 'z' }); v.replaceChildren(z); const h = z.clientHeight, pw = P.two ? h * 297 / 210 / 2 : h * 210 / 297, k = pw / 794
    for (let i = 0; i < Math.min(sheets, 8); i++) { const sh = el('div', { className: 'sh' }); for (let j = P.two ? i * 2 : i; j < (P.two ? i * 2 + 2 : i + 1); j++) { const w = el('div', { className: 'w', style: `width:${pw}px` }); if (j < n) { const c = el('div', { style: `transform:scale(${k}) translate(${60 - j * 794}px,60px)` }, pr.cloneNode(true)); w.append(c) } sh.append(w) } z.append(sh) }
  }
  go.onclick = async () => {
    go.disabled = true; go.textContent = '作ってる…'
    try {
      await script('pdf-lib.js?v=202701011223'); await script('pdf-make.js?v=202701011223'); const title = $('title').value.trim() || '無題'
      const bytes = await makePdf({ root: pr, pages: n, title, two: P.two }), name = title.replace(/[\\/:*?"<>|]/g, ' ') + (P.blank ? ' 空欄' : '') + '.pdf'
      await downloads.save({ filename: name, data: new Blob([bytes], { type: 'application/pdf' }) }); close(); toast('PDFを保存した。開けばそのまま印刷できる')
    } catch (e) { go.disabled = false; go.textContent = 'PDFを保存'; if (e?.code === 'declined') return; info.textContent = e?.code === 'host_unavailable' ? 'このアプリからは保存できない。ブラウザかPCで開くと保存できる' : e?.code === 'rate_limited' ? '少し待ってからもう一度押して' : 'PDFを作れなかった。もう一度押してみて'; console.error(e) }
  }
  fresh()
}

/* ---------- はじまり ---------- */
let want = null, booted = false
function start() { // 保存先の中身が分かってから。更新で読み込み直されたときは、書いていた場所へ戻る
  if (booted) return; booted = true
  const back = want?.id && (want.id === 'sample' || notes.has(want.id)) && want.v !== 'home'
  if (back) { show(want.id); }
  go(back ? 'note' : 'home'); if (back) $('scr').scrollTo({ [spread ? 'left' : 'top']: want.y || 0, behavior: 'auto' })
}
async function boot(state) {
  want = state?.id ? state : null; toc()
  const slow = setTimeout(() => { if (!synced) { say(pwa ? OFF : '保存先につながらない。書いた分はこの端末に残って、つながったら保存される'); start() } }, pwa ? (navigator.onLine ? 4000 : 800) : 10000)
  const use = n => window.claude?.use ? claude.use(n).catch(() => null) : Promise.resolve(null)
  use('assets').then(a => { assets = a; $('fI').hidden = !a }); use('downloads').then(d => { downloads = d })
  db = await use('db')
  if (!db && pwa && !pwa.failed) { clearTimeout(slow); synced = false; start(); return guide() }
  if (!db) { clearTimeout(slow); say('この画面では保存先が使えない。書いた分はこの端末にだけ残る'); start(); return }
  db.collection('notes').onSnapshot(s => { if (!s.metadata.fromCache) clearTimeout(slow); receive(s) }, e => { clearTimeout(slow); say(pwa && e?.code === 'permission-denied' ? 'このGoogleアカウントでは保存できない。「…」からログアウトして、手書きノートと同じアカウントで入り直して' : '保存先との接続が切れた。開き直すと続きから書ける'); start() })
}
addEventListener('pagehide', settle); document.addEventListener('visibilitychange', () => { if (document.hidden) flush() })
$('fI').hidden = true
window.claude?.hot?.snapshot?.(() => { settle(); return { id: cur, v: view, y: spread ? $('scr').scrollLeft : $('scr').scrollTop } })
window.claude?.hot?.ready ? claude.hot.ready(boot) : boot(window.claude?.hot?.data)
window.__app = { get editor() { return editor }, get T() { return T }, notes, mdToHtml, cardsOf }
}
