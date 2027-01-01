// アプリ版だけで使う部品。Claude の中にある保存・画像・ダウンロードの代わりを、Firebase とこの端末で用意する
{
const FB = 'https://www.gstatic.com/firebasejs/13.4.0/firebase-', IMG = 'matome-img'
let fb = null, base = '', user = null
const ready = (async () => {
  const conf = (await import('./firebase-config.js')).default
  const [A, U, F] = await Promise.all(['app', 'auth', 'firestore'].map(m => import(FB + m + '.js')))
  const app = A.initializeApp(conf), auth = U.getAuth(app); let fs
  try { fs = F.initializeFirestore(app, { ignoreUndefinedProperties: true, localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }) }) } catch { fs = F.getFirestore(app) }
  window.__fbHook?.(U, F, auth, fs); fb = { U, F, auth, fs }
  try { await U.getRedirectResult(auth) } catch (e) { console.error(e) }
  user = await new Promise(r => { const t = setTimeout(() => r(auth.currentUser), 8000), off = U.onAuthStateChanged(auth, u => { clearTimeout(t); setTimeout(() => off()); r(u) }) })
  if (user) { base = 'data/users/' + user.uid + '/matome/'; push() }
  return fb
})()
ready.catch(e => console.error(e))

/* ノート：書き込みは、サーバーに届いたときだけ成功にする。届かなければ app.js 側の下書きに残り、あとで送り直される */
const late = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(Object.assign(new Error('offline'), { code: 'offline' })), ms))])
const db = {
  doc: p => ({ set: async d => {
    if (!navigator.onLine) throw Object.assign(new Error('offline'), { code: 'offline' })
    try { await late(fb.F.runTransaction(fb.fs, async t => { const ref = fb.F.doc(fb.fs, base + p); await t.get(ref); t.set(ref, d) }), 12000) }
    catch (e) { throw e?.code === 'unavailable' ? Object.assign(e, { code: 'offline' }) : e?.code === 'resource-exhausted' ? Object.assign(new Error('quota'), { code: 'quota_exceeded' }) : e }
  } }),
  collection: p => ({ onSnapshot: (f, bad) => fb.F.onSnapshot(fb.F.collection(fb.fs, base + p), { includeMetadataChanges: true }, f, e => { console.error(e); bad?.(e) }) })
}

/* 画像：まずこの端末に置いてすぐ見せ、ログインしていればアカウントにも分けて送る。ほかの端末では、無いと分かったときに取りに行く */
const PART = 700000, todo = () => { try { return JSON.parse(localStorage.getItem('matome:img') || '[]') } catch { return [] } }, setTodo = a => { try { localStorage.setItem('matome:img', JSON.stringify(a)) } catch {} }
const spot = id => new URL('_img/' + id, location.href).href.split('#')[0], put = async (id, blob) => (await caches.open(IMG)).put(spot(id), new Response(blob, { headers: { 'content-type': blob.type } }))
const read = b => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(b) })
let pushing = false
async function push() {
  if (!base || pushing || !navigator.onLine) return; pushing = true
  try { for (const id of todo()) {
    const hit = await (await caches.open(IMG)).match(spot(id)); if (hit) { const s = await read(await hit.blob()), n = Math.ceil(s.length / PART), { F, fs } = fb
      for (let k = 0; k < n; k++) await late(F.setDoc(F.doc(fs, base + 'img/' + id + '_' + k), { s: s.slice(k * PART, (k + 1) * PART) }), 60000)
      await late(F.setDoc(F.doc(fs, base + 'img/' + id), { n }), 20000) }
    setTodo(todo().filter(x => x !== id)) } } catch (e) { console.error(e) }
  pushing = false
}
addEventListener('online', push); document.addEventListener('visibilitychange', () => { if (!document.hidden) push() })
const assets = { path: '_img/', async upload(blob) { const id = 'i' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); await put(id, blob); setTodo([...todo(), id]); push(); return { id } } }
const pulling = new Map()
async function pull(id) {
  if (await (await caches.open(IMG)).match(spot(id))) return true
  await ready; if (!base) return false; const { F, fs } = fb, head = await F.getDoc(F.doc(fs, base + 'img/' + id)); if (!head.exists()) return false
  const parts = await Promise.all(Array.from({ length: head.data().n }, (_, k) => F.getDoc(F.doc(fs, base + 'img/' + id + '_' + k)))); await put(id, await (await fetch(parts.map(p => p.data()?.s || '').join(''))).blob()); return true
}
document.addEventListener('error', async ev => {
  const e = ev.target, src = e?.tagName === 'IMG' && e.getAttribute('src') || '', id = /^_img\/(\w+)$/.exec(src)?.[1]; if (!id || (e.__try = (e.__try || 0) + 1) > 3) return
  if (!pulling.has(id)) pulling.set(id, pull(id).catch(x => { console.error(x); return false }).finally(() => pulling.delete(id)))
  if (await pulling.get(id)) { if (!navigator.serviceWorker.controller) await Promise.race([new Promise(r => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true })), new Promise(r => setTimeout(r, 4000))]); e.src = src }
}, true)

/* ファイルの保存はふつうのダウンロード */
const downloads = { save: async ({ filename, data }) => { const u = URL.createObjectURL(data), a = document.createElement('a'); a.href = u; a.download = filename; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000) } }

let ask = null; const inApp = matchMedia('(display-mode:standalone)').matches
addEventListener('beforeinstallprompt', e => { e.preventDefault(); ask = e; window.__pwa.changed?.() })
window.__pwa = {
  get canInstall() { return !inApp && !!ask }, async install() { const e = ask; ask = null; e.prompt(); await e.userChoice },
  get user() { return user }, get failed() { return !fb },
  async login() {
    await ready; const { U, auth } = fb, by = new U.GoogleAuthProvider()
    try { await U.signInWithPopup(auth, by) } catch (e) {
      if (['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment'].includes(e?.code)) return U.signInWithRedirect(auth, by)
      if (['auth/popup-closed-by-user', 'auth/cancelled-popup-request'].includes(e?.code)) return; throw e }
    location.reload()
  },
  async logout() { await fb.U.signOut(fb.auth); location.reload() }
}
window.claude = { use: async n => { if (n === 'assets') return assets; if (n === 'downloads') return downloads; if (n === 'db') { await ready; return user ? db : null } return null } }
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(e => console.error(e))
navigator.storage?.persist?.()
}
