import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signInWithPopup, GoogleAuthProvider, signOut, sendPasswordResetEmail } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { firebaseConfig } from './firebase-config.js';

const auth = getAuth(initializeApp(firebaseConfig));
const $ = s => document.querySelector(s), app = $('#app');
const CATS = ['Cameras', 'Laptops', 'Phones', 'Gaming', 'Audio', 'Drones', 'Tools', 'Bikes', 'Party', 'Other'];
const ICON = { Cameras: '📷', Laptops: '💻', Phones: '📱', Gaming: '🎮', Audio: '🎧', Drones: '🚁', Tools: '🛠️', Bikes: '🚲', Party: '🎉', Other: '📦' };
let me = null, pos = JSON.parse(localStorage.getItem('pos') || 'null'), timer;
const money = n => '₹' + Number(n || 0).toLocaleString('en-IN');
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

let barTimer;
const hideNetBar = () => { clearTimeout(barTimer); const b = $('#netbar'); if (b) { b.hidden = true; b.innerHTML = ''; } };
const netBar = (msg, kind = 'off', { sticky = false, ms = 5000 } = {}) => {
  const b = $('#netbar'); if (!b) return;
  clearTimeout(barTimer);
  b.className = 'netbar ' + kind;
  b.innerHTML = `<span>${esc(msg)}</span>${sticky ? '' : '<button type="button" aria-label="Dismiss">✕</button>'}`;
  b.hidden = false;
  if (!sticky) {
    b.querySelector('button').onclick = hideNetBar;
    if (ms > 0) barTimer = setTimeout(hideNetBar, ms);
  }
};
const AUTH_ERR = {
  'auth/operation-not-allowed': 'Email/Password sign-in is not enabled in Firebase Console.',
  'auth/configuration-not-found': 'Firebase Authentication is not configured yet.',
  'auth/email-already-in-use': 'This email is already registered. Try logging in.',
  'auth/weak-password': 'Password must be at least 6 characters.',
  'auth/invalid-email': 'Please enter a valid email address.',
  'auth/invalid-credential': 'Invalid email or password.',
  'auth/wrong-password': 'Invalid email or password.',
  'auth/user-not-found': 'No account found with this email.',
  'auth/popup-closed-by-user': 'Google sign-in was cancelled.',
  'auth/network-request-failed': 'No internet connection. Check your network and try again.'
};
const errMsg = e => {
  if (!navigator.onLine || e?.code === 'auth/network-request-failed' || (e instanceof TypeError && /fetch|network/i.test(e.message))) {
    return 'No internet connection. Check your network and try again.';
  }
  return (e?.code && AUTH_ERR[e.code]) || e?.message || 'Something went wrong';
};
const syncOnline = () => navigator.onLine ? netBar('Back online', 'ok', { ms: 2500 }) : netBar('No internet connection. Waiting to reconnect…', 'off', { sticky: true });
addEventListener('offline', syncOnline);
addEventListener('online', syncOnline);
addEventListener('unhandledrejection', e => { const m = errMsg(e.reason); if (m) netBar(m, navigator.onLine ? 'err' : 'off', { sticky: !navigator.onLine }); });
if (!navigator.onLine) netBar('No internet connection. Waiting to reconnect…', 'off', { sticky: true });

async function api(p, o = {}) {
  const h = { 'Content-Type': 'application/json' };
  if (auth.currentUser) h.Authorization = 'Bearer ' + await auth.currentUser.getIdToken();
  let r;
  try {
    r = await fetch('/api' + p, { ...o, headers: h, body: o.body && JSON.stringify(o.body) });
  } catch (e) {
    if (!navigator.onLine) netBar('No internet connection. Waiting to reconnect…', 'off', { sticky: true });
    throw new Error(errMsg(e));
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Something went wrong');
  return j;
}
const post = (p, body) => api(p, { method: 'POST', body: body || {} });
const toast = (m, t = '') => {
  if (t === 'err') return netBar(m, navigator.onLine ? 'err' : 'off', { sticky: !navigator.onLine });
  const d = document.createElement('div'); d.className = 'toast ' + t; d.textContent = m; $('#toasts').append(d); setTimeout(() => d.remove(), 3600);
};
const run = async (f, ok) => { try { const r = await f(); if (ok) toast(ok); return r; } catch (e) { netBar(errMsg(e), navigator.onLine ? 'err' : 'off', { sticky: !navigator.onLine }); } };
const shrink = f => new Promise(r => { const i = new Image; i.onload = () => { const s = Math.min(1, 900 / Math.max(i.width, i.height)), c = document.createElement('canvas'); c.width = i.width * s; c.height = i.height * s; c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); r(c.toDataURL('image/jpeg', .72)); }; i.src = URL.createObjectURL(f); });
const modal = h => { $('#modal').innerHTML = h ? `<div class="sheet">${h}</div>` : ''; };
$('#modal').onclick = e => { if (e.target.id === 'modal') modal(''); };
const locate = () => new Promise((ok, no) => navigator.geolocation ? navigator.geolocation.getCurrentPosition(p => ok({ lat: p.coords.latitude, lng: p.coords.longitude }), () => no(new Error('Allow location access to use this')), { timeout: 8000 }) : no(new Error('Location not supported')));
const needLogin = () => { if (auth.currentUser) return false; loginModal(); return true; };
const dayPrice = (it, n) => { const m = Math.floor(n / 30), r = n % 30, w = Math.floor(r / 7), d = r % 7, pw = it.price_week || it.price_day * 7, pm = it.price_month || it.price_day * 30; return m * pm + Math.min(r * it.price_day, w * pw + d * it.price_day); };

/* ---------- auth ---------- */
function loginModal(mode = 'in') {
  modal(`<h2>${mode === 'in' ? 'Welcome back' : 'Join RentX'}</h2><p style="color:var(--mute);margin:6px 0 14px">Rent safely from verified people near you.</p>
  <button class="btn ghost full" id="g">Continue with Google</button>
  <label>Email</label><input id="em" type="email" autocomplete="email"><label>Password</label><input id="pw" type="password" minlength="6" autocomplete="${mode === 'in' ? 'current-password' : 'new-password'}">
  <button class="btn full" id="go" style="margin-top:16px">${mode === 'in' ? 'Log in' : 'Create account'}</button>
  <p style="text-align:center;margin-top:14px;font-size:14px;color:var(--mute)">${mode === 'in' ? `New here? <a href="#" id="sw" style="color:var(--brand);font-weight:700">Create account</a> · <a href="#" id="fg">Forgot password</a>` : `Have an account? <a href="#" id="sw" style="color:var(--brand);font-weight:700">Log in</a>`}</p>`);
  $('#sw').onclick = e => { e.preventDefault(); loginModal(mode === 'in' ? 'up' : 'in'); };
  if ($('#fg')) $('#fg').onclick = e => { e.preventDefault(); run(() => sendPasswordResetEmail(auth, $('#em').value), 'Reset link sent to your email'); };
  $('#g').onclick = () => run(() => signInWithPopup(auth, new GoogleAuthProvider()).then(() => modal('')));
  $('#go').onclick = () => run(() => (mode === 'in' ? signInWithEmailAndPassword : createUserWithEmailAndPassword)(auth, $('#em').value, $('#pw').value).then(() => modal('')));
}
$('#authBtn').onclick = () => auth.currentUser ? signOut(auth).then(() => { location.hash = '#/'; toast('Logged out'); }) : loginModal();
const firstName = (u, p) => {
  const raw = (p?.name || u?.displayName || u?.email?.split('@')[0] || '').trim();
  return raw ? raw.split(/\s+/)[0] : '';
};
const setHeaderUser = (u, p) => {
  const el = $('#userName'); if (!el) return;
  const fn = u ? firstName(u, p) : '';
  el.textContent = fn;
  el.hidden = !fn;
};
onAuthStateChanged(auth, async u => {
  me = null; $('#authBtn').textContent = u ? 'Log out' : 'Log in';
  setHeaderUser(u, null);
  if (u) { const r = await run(() => api('/me')); me = r?.profile; setHeaderUser(u, me); if (r && !me) location.hash = '#/profile'; }
  $('#adminLink').hidden = !me?.is_admin; route();
});

/* ---------- router ---------- */
const R = { '': home, item, post: postItem, dash, chats, profile, support, admin };
function route() {
  clearInterval(timer); const [h, id] = location.hash.slice(2).split('/');
  const f = R[h] ?? home; app.style.animation = 'none'; void app.offsetWidth; app.style.animation = ''; scrollTo(0, 0);
  if (!['', 'item'].includes(h) && !auth.currentUser) { app.innerHTML = `<div class="empty"><b>Log in to continue</b>It takes less than a minute.<br><br><button class="btn" id="l">Log in or sign up</button></div>`; $('#l').onclick = () => loginModal(); return; }
  if (h !== 'profile' && auth.currentUser && !me && ['post', 'dash', 'chats'].includes(h)) { location.hash = '#/profile'; return; }
  f(id);
}
addEventListener('hashchange', route);

/* ---------- home ---------- */
const F = { q: '', cat: '', max: '', sort: '', near: false };
const card = (i, n) => `<a class="card" href="#/item/${i.id}" style="animation-delay:${n * 40}ms"><div class="ph">${i.photo ? `<img loading="lazy" src="${i.photo}" alt="">` : ''}<span class="tag ${i.available ? '' : 'off'}">${i.available ? ICON[i.category] || '📦' : 'Rented out'}</span></div>
<div class="in"><h3>${esc(i.title)}</h3><div class="price">${money(i.price_day)} <small>/ day</small></div>
<div class="meta">${i.verified ? '<span class="badge">✓ Verified</span>' : ''}<span>${esc(i.city || '')}</span>${i.dist != null ? `<span>· ${i.dist.toFixed(1)} km</span>` : ''}</div></div></a>`;
function home() {
  app.innerHTML = `<div class="wrap"><section class="hero"><div><h1>Rent it from someone nearby. Pay when it’s in your hands.</h1>
  <p>Every payment is held by RentX and released to the owner only after you confirm the handover with a private code. No code, no payout.</p>
  <div class="search"><input id="q" placeholder="Camera, drone, laptop, PS5…" value="${esc(F.q)}"><button class="btn" id="sq">Search</button></div></div>
  <div class="escrow"><h3>How your money stays safe</h3>
  <div class="st"><span>💳</span><div><b>You pay RentX</b><small>Rent + refundable deposit are held, not sent</small></div></div>
  <div class="st"><span>🔐</span><div><b>You get a private code</b><small>Share it only when you have the item</small><div class="code"><i>4</i><i>8</i><i>2</i><i>9</i><i>1</i><i>7</i></div></div></div>
  <div class="st"><span>🤝</span><div><b>Owner enters your code</b><small>Rent is released to the owner</small></div></div>
  <div class="st"><span>↩️</span><div><b>Item comes back</b><small>Your deposit returns to you</small></div></div></div></section>
  <div class="chips"><span class="chip ${F.cat ? '' : 'on'}" data-c="">All</span>${CATS.map(c => `<span class="chip ${F.cat === c ? 'on' : ''}" data-c="${c}">${ICON[c]} ${c}</span>`).join('')}</div>
  <div class="bar"><select id="so"><option value="">Newest</option><option value="price">Lowest price</option><option value="near">Nearest</option></select>
  <input id="mx" type="number" placeholder="Max ₹ / day" value="${F.max}"><button class="btn ghost sm" id="nb">${F.near ? '📍 Near me: on' : '📍 Near me'}</button></div>
  <div class="grid" id="list">${'<div class="skel"></div>'.repeat(6)}</div></div>`;
  $('#so').value = F.sort;
  const go = () => { F.q = $('#q').value; F.max = $('#mx').value; F.sort = $('#so').value; load(); };
  $('#sq').onclick = go; $('#q').onkeydown = e => e.key == 'Enter' && go(); $('#so').onchange = go; $('#mx').onchange = go;
  document.querySelectorAll('.chip').forEach(c => c.onclick = () => { F.cat = c.dataset.c; document.querySelectorAll('.chip').forEach(x => x.classList.toggle('on', x === c)); load(); });
  $('#nb').onclick = async () => { if (F.near) { F.near = false; } else { const p = await run(locate); if (!p) return; pos = p; localStorage.setItem('pos', JSON.stringify(p)); F.near = true; F.sort = 'near'; $('#so').value = 'near'; } $('#nb').textContent = F.near ? '📍 Near me: on' : '📍 Near me'; load(); };
  load();
}
async function load() {
  const p = new URLSearchParams({ ...(F.q && { q: F.q }), ...(F.cat && { cat: F.cat }), ...(F.max && { max: F.max }), ...(F.sort && { sort: F.sort }) });
  if (F.near && pos) { p.set('lat', pos.lat); p.set('lng', pos.lng); p.set('radius', 50); }
  const l = await run(() => api('/items?' + p)); if (!l) return;
  $('#list').innerHTML = l.length ? l.map(card).join('') : `<div class="empty" style="grid-column:1/-1"><b>Nothing here yet</b>Try another category or widen your search, or be the first to list something.</div>`;
}

/* ---------- item ---------- */
async function item(id) {
  app.innerHTML = '<div class="wrap two"><div class="skel"></div><div class="skel"></div></div>';
  const it = await run(() => api('/items/' + id)); if (!it) return;
  const mine = me && it.owner === auth.currentUser?.uid; let unit = 'Day', qty = 1;
  const days = () => unit === 'Day' ? qty : unit === 'Week' ? qty * 7 : unit === 'Month' ? qty * 30 : qty;
  app.innerHTML = `<div class="wrap two"><div><div class="gal"><div class="main"><img id="mi" src="${it.photos[0]}"></div><div class="thumbs">${it.photos.map((p, i) => `<img src="${p}" class="${i ? '' : 'on'}">`).join('')}</div></div>
  <div class="box" style="margin-top:18px"><h1 style="font-size:30px">${esc(it.title)}</h1><div class="meta" style="margin:8px 0 14px"><span class="badge b">${esc(it.category)}</span><span class="badge ${it.condition === 'Like new' ? '' : 'warn'}">${esc(it.condition)}</span><span>📍 ${esc(it.city)}</span></div>
  <p style="white-space:pre-wrap">${esc(it.description)}</p></div>
  <div class="box"><h3>About the owner</h3><div class="meta" style="margin:8px 0"><b style="font-size:16px;color:var(--ink)">${esc(it.owner_name)}</b>${it.verified ? '<span class="badge">✓ ID verified</span>' : '<span class="badge warn">Verification pending</span>'}<span class="badge b">Trust score ${it.trust}</span>${it.n ? `<span>★ ${it.avg} (${it.n})</span>` : '<span>New member</span>'}</div>
  ${it.reviews.map(r => `<div style="border-top:1px solid var(--line);padding:10px 0"><b>${'★'.repeat(r.stars)}</b> ${esc(r.name)}<br><span style="color:var(--mute)">${esc(r.body)}</span></div>`).join('')}</div></div>
  <div class="sticky"><div class="box"><div class="price" style="font-size:26px">${money(it.price_day)} <small>/ day</small></div>
  <div class="meta">${it.price_week ? `<span>${money(it.price_week)} / week</span>` : ''}${it.price_month ? `<span>· ${money(it.price_month)} / month</span>` : ''}<span>· Deposit ${money(it.deposit)}</span></div>
  ${mine ? `<div class="acts"><button class="btn ${it.available ? 'ghost' : 'mint'} full" id="av">${it.available ? 'Mark as rented out / unavailable' : 'Mark as available again'}</button><button class="btn red sm" id="rm">Remove listing</button></div>` :
    it.available ? `<label>Start date</label><input type="date" id="sd" min="${new Date().toISOString().slice(0, 10)}" value="${new Date().toISOString().slice(0, 10)}">
  <label>For how long?</label><div class="seg" id="seg">${['Day', 'Week', 'Month'].map(u => `<button class="${u == unit ? 'on' : ''}">${u}s</button>`).join('')}</div>
  <div class="f2" style="margin-top:8px"><input type="number" id="qt" min="1" value="1"><input type="number" id="cd" min="1" placeholder="or custom days"></div>
  <div id="sum"></div><button class="btn full" id="book">Pay securely & book</button>` : `<div class="empty"><b>Currently rented out</b>Chat with the owner to ask when it’s free.</div>`}
  ${mine ? '' : `<button class="btn ghost full" id="chat" style="margin-top:10px">💬 Chat with owner</button>`}
  <div class="shield"><b>🛡 RentX Protection</b><br>Your payment is held in escrow until you confirm you received the item. If the owner doesn’t show up, you get a full refund.</div></div></div></div>`;
  const mi = $('#mi'); document.querySelectorAll('.thumbs img').forEach(t => t.onclick = () => { mi.src = t.src; document.querySelectorAll('.thumbs img').forEach(x => x.classList.toggle('on', x === t)); });
  if (mine) { $('#av').onclick = () => run(() => api('/items/' + id, { method: 'PATCH', body: { available: !it.available } }), 'Updated').then(() => item(id)); $('#rm').onclick = () => confirm('Remove this listing?') && run(() => api('/items/' + id, { method: 'DELETE' }), 'Listing removed').then(() => location.hash = '#/dash'); return; }
  $('#chat').onclick = async () => { if (needLogin()) return; const c = await run(() => post('/chats', { item_id: +id })); if (c) location.hash = '#/chats/' + c.id; };
  if (!it.available) return;
  const sum = () => { const n = days(), rent = dayPrice(it, n), fee = Math.round(rent * .05); $('#sum').innerHTML = `<div style="margin-top:14px"><div class="row"><span>Rent · ${n} day${n > 1 ? 's' : ''}</span><span>${money(rent)}</span></div><div class="row"><span>Protection fee</span><span>${money(fee)}</span></div><div class="row"><span>Refundable deposit</span><span>${money(it.deposit)}</span></div><div class="row t"><span>Total held in escrow</span><span>${money(rent + fee + +it.deposit)}</span></div></div>`; };
  document.querySelectorAll('#seg button').forEach((b, i) => b.onclick = () => { unit = ['Day', 'Week', 'Month'][i]; $('#cd').value = ''; document.querySelectorAll('#seg button').forEach(x => x.classList.toggle('on', x === b)); sum(); });
  $('#qt').oninput = e => { qty = Math.max(1, +e.target.value || 1); $('#cd').value = ''; sum(); };
  $('#cd').oninput = e => { if (+e.target.value > 0) { unit = 'Custom'; qty = +e.target.value; document.querySelectorAll('#seg button').forEach(x => x.classList.remove('on')); } sum(); };
  sum();
  $('#book').onclick = async () => { if (needLogin()) return; const r = await run(() => post('/bookings', { item_id: +id, start: $('#sd').value, days: days() })); if (r) { toast('Payment held safely. Your handover code is ready.'); location.hash = '#/dash'; } };
}

/* ---------- post ---------- */
function postItem() {
  let photos = [];
  app.innerHTML = `<div class="wrap" style="max-width:720px;padding-top:24px"><h1>List an item for rent</h1><p style="color:var(--mute);margin-top:6px">Use real photos of your own item. Listings with stock or copied photos are removed.</p>
  <div class="box" style="margin-top:18px"><label>Original photos (2 to 6)</label><input type="file" id="ph" accept="image/*" multiple><div class="prev" id="pv"></div>
  <label>Title</label><input id="t" placeholder="e.g. Canon EOS 200D with 18-55mm lens">
  <div class="f2"><div><label>Category</label><select id="c">${CATS.map(c => `<option>${c}</option>`).join('')}</select></div><div><label>Condition</label><select id="cn"><option>Like new</option><option>Good</option><option>Used</option></select></div></div>
  <label>Details (what’s included, usage rules)</label><textarea id="d" rows="4"></textarea>
  <div class="f2"><div><label>Rent per day (₹)</label><input id="pd" type="number"></div><div><label>Per week (₹, optional)</label><input id="pwk" type="number"></div>
  <div><label>Per month (₹, optional)</label><input id="pm" type="number"></div><div><label>Security deposit (₹)</label><input id="dp" type="number" value="0"></div></div>
  <label>City</label><input id="ct" value="${esc(me?.city)}"><button class="btn ghost sm" id="ul" style="margin-top:8px">📍 Use my current location for nearby search</button>
  <button class="btn full" id="pub" style="margin-top:18px">Publish listing</button></div></div>`;
  let loc = {};
  $('#ul').onclick = async () => { const p = await run(locate); if (p) { loc = p; toast('Location saved for this listing'); } };
  $('#ph').onchange = async e => { photos = await Promise.all([...e.target.files].slice(0, 6).map(shrink)); $('#pv').innerHTML = photos.map(p => `<img src="${p}">`).join(''); };
  $('#pub').onclick = async () => { const v = i => $('#' + i).value, r = await run(() => post('/items', { photos, title: v('t'), category: v('c'), condition: v('cn'), description: v('d'), price_day: +v('pd'), price_week: +v('pwk') || null, price_month: +v('pm') || null, deposit: +v('dp') || 0, city: v('ct'), ...loc })); if (r) { toast('Your item is live!'); location.hash = '#/item/' + r.id; } };
}

/* ---------- dashboard ---------- */
const STATUS = { held: ['Paid · held in escrow', 'b'], active: ['On rent', 'warn'], returned: ['Completed', ''], cancelled: ['Cancelled · refunded', 'bad'], refunded: ['Refunded', 'bad'], disputed: ['Under review by RentX', 'warn'], resolved: ['Resolved by RentX', ''] };
async function dash() {
  const [bs, mine] = await Promise.all([run(() => api('/bookings')), run(() => api('/my/items'))]); if (!bs) return;
  const rent = bs.filter(b => b.role === 'renter'), req = bs.filter(b => b.role === 'owner');
  const bk = b => { const [s, c] = STATUS[b.status], o = b.role === 'owner';
    return `<div class="box"><div class="bk"><img src="${b.photo}"><div><b>${esc(b.title)}</b><div class="meta"><span class="badge ${c}">${s}</span><span>${new Date(b.start_date).toLocaleDateString()} · ${b.days}d</span><span>${money(b.rent + b.fee + b.deposit)}</span></div>
    <div class="meta">${o ? 'Renter' : 'Owner'}: ${esc(o ? b.renter_name : b.owner_name)}${b.other_phone ? ` · <a href="tel:${esc(b.other_phone)}" style="color:var(--brand)">${esc(b.other_phone)}</a>` : ''}</div></div></div>
    ${b.status === 'held' && !o ? `<div class="shield"><b>Your private handover code</b><div class="bigcode">${b.code.split('').map((d, i) => `<i style="animation-delay:${i * 70}ms">${d}</i>`).join('')}</div>Tell this code to the owner <b>only after you are holding the item</b>. That’s what releases the payment.</div>` : ''}
    ${b.status === 'held' && o ? `<label>Renter’s 6-digit code (they share it when you hand over the item)</label><div class="f2"><input id="cd${b.id}" inputmode="numeric" maxlength="6" placeholder="······"><button class="btn mint" data-a="hand" data-id="${b.id}">Confirm handover</button></div>` : ''}
    <div class="acts">${b.status === 'held' ? `<button class="btn ghost sm" data-a="cancel" data-id="${b.id}">Cancel & refund</button>` : ''}
    ${b.status === 'held' && !o ? `<button class="btn ghost sm" data-a="claim" data-id="${b.id}">Owner didn’t show? Claim refund</button>` : ''}
    ${b.status === 'active' && o ? `<button class="btn mint sm" data-a="ret" data-id="${b.id}">Item returned OK</button>` : ''}
    ${['held', 'active'].includes(b.status) ? `<button class="btn red sm" data-a="dis" data-id="${b.id}">Report a problem</button>` : ''}
    ${['returned', 'resolved'].includes(b.status) && !b.reviewed ? `<button class="btn sm" data-a="rev" data-id="${b.id}">Leave a review</button>` : ''}</div></div>`; };
  let tab = 'r';
  const paint = () => { $('#dl').innerHTML = tab == 'r' ? (rent.map(bk).join('') || `<div class="empty"><b>No rentals yet</b>Find something to rent on the home page.</div>`) : tab == 'o' ? (req.map(bk).join('') || `<div class="empty"><b>No requests yet</b>Bookings for your items show up here.</div>`) :
    ((mine || []).map(i => `<div class="box bk"><img src="${i.photo}"><div><a href="#/item/${i.id}"><b>${esc(i.title)}</b></a><div class="meta"><span>${money(i.price_day)}/day</span><span class="badge ${i.available ? '' : 'bad'}">${i.available ? 'Available' : 'Unavailable'}</span></div></div></div>`).join('') || `<div class="empty"><b>No listings</b><a class="btn sm" href="#/post">Post your first item</a></div>`);
    document.querySelectorAll('[data-a]').forEach(x => x.onclick = () => act(x.dataset.a, x.dataset.id)); };
  app.innerHTML = `<div class="wrap" style="padding-top:24px;max-width:760px"><h1>My rentals</h1><div class="seg" id="tb" style="margin:16px 0"><button class="on">I’m renting (${rent.length})</button><button>Requests (${req.length})</button><button>My items (${(mine || []).length})</button></div><div id="dl"></div></div>`;
  document.querySelectorAll('#tb button').forEach((b, i) => b.onclick = () => { tab = ['r', 'o', 'm'][i]; document.querySelectorAll('#tb button').forEach(x => x.classList.toggle('on', x === b)); paint(); });
  paint();
  async function act(a, id) {
    const ok = r => r && dash();
    if (a == 'hand') return ok(await run(() => post(`/bookings/${id}/handover`, { code: $('#cd' + id).value }), 'Handover confirmed. Payment released.'));
    if (a == 'cancel' && confirm('Cancel this booking? The full amount is refunded.')) return ok(await run(() => post(`/bookings/${id}/cancel`), 'Cancelled and refunded'));
    if (a == 'claim') return ok(await run(() => post(`/bookings/${id}/claim`), 'Refund issued'));
    if (a == 'ret') return ok(await run(() => post(`/bookings/${id}/return`, { ok: true }), 'Deposit returned to renter'));
    if (a == 'dis' || a == 'rev') { modal(a == 'dis' ? `<h2>Report a problem</h2><label>What happened?</label><textarea id="rs" rows="4" placeholder="Be specific. Our team reviews every report."></textarea><button class="btn red full" id="sb" style="margin-top:14px">Send to RentX</button>` :
      `<h2>Rate this rental</h2><label>Stars</label><select id="st"><option>5</option><option>4</option><option>3</option><option>2</option><option>1</option></select><label>Comment</label><textarea id="rs" rows="3"></textarea><button class="btn full" id="sb" style="margin-top:14px">Submit review</button>`);
      $('#sb').onclick = async () => { const r = await run(() => post(`/bookings/${id}/${a == 'dis' ? 'dispute' : 'review'}`, a == 'dis' ? { reason: $('#rs').value } : { stars: +$('#st').value, body: $('#rs').value }), a == 'dis' ? 'Dispute opened. Funds are frozen until we decide.' : 'Thanks for your review'); if (r) { modal(''); dash(); } }; }
  }
}

/* ---------- chats ---------- */
async function chats(id) {
  const l = await run(() => api('/chats')); if (!l) return;
  app.innerHTML = `<div class="wrap chat"><div class="box clist"><h3 style="margin-bottom:8px">Chats</h3>${l.map(c => `<a href="#/chats/${c.id}" class="${c.id == id ? 'on' : ''}"><img src="${c.photo}"><div><b>${esc(c.other)}</b><div class="meta" style="margin:0">${esc(c.title)}</div></div></a>`).join('') || '<div class="empty">No chats yet. Open an item and tap “Chat with owner”.</div>'}</div>
  <div class="box">${id ? `<div class="msgs" id="ms"></div><div class="f2" style="grid-template-columns:1fr auto;margin-top:10px"><input id="mt" placeholder="Write a message"><button class="btn" id="sn">Send</button></div>
  <p class="meta" style="margin-top:10px">🛡 Keep payments inside RentX. Never pay or share your handover code before you have the item.</p>` : '<div class="empty"><b>Pick a chat</b>Ask about the item, agree on pickup time and place.</div>'}</div></div>`;
  if (!id) return;
  const uid = auth.currentUser.uid, ms = $('#ms');
  const refresh = async () => { const m = await api(`/chats/${id}/messages`).catch(() => null); if (!m) return; const atEnd = ms.scrollTop + ms.clientHeight > ms.scrollHeight - 60; ms.innerHTML = m.map(x => `<div class="m ${x.sender == uid ? 'me' : ''}">${esc(x.body)}</div>`).join(''); if (atEnd) ms.scrollTop = ms.scrollHeight; };
  await refresh(); ms.scrollTop = ms.scrollHeight; timer = setInterval(refresh, 4000);
  const send = async () => { const t = $('#mt').value; if (!t.trim()) return; $('#mt').value = ''; await run(() => post(`/chats/${id}/messages`, { body: t })); await refresh(); ms.scrollTop = ms.scrollHeight; };
  $('#sn').onclick = send; $('#mt').onkeydown = e => e.key == 'Enter' && send();
}

/* ---------- profile ---------- */
function profile() {
  const m = me || {}; let idp = null, loc = {};
  app.innerHTML = `<div class="wrap" style="max-width:640px;padding-top:24px"><h1>${me ? 'Your profile' : 'Set up your profile'}</h1><p style="color:var(--mute);margin-top:6px">We verify every member so renters and owners can trust each other. Your ID is only seen by RentX admins.</p>
  <div class="box" style="margin-top:16px">${me ? `<span class="badge ${m.verified ? '' : 'warn'}">${m.verified ? '✓ ID verified' : 'Verification pending'}</span> <span class="badge b">Trust score ${m.trust}</span>` : ''}
  <label>Full name</label><input id="n" value="${esc(m.name)}"><label>Phone number</label><input id="p" type="tel" value="${esc(m.phone)}" placeholder="+91 98765 43210">
  <label>City</label><input id="c" value="${esc(m.city)}"><label>Address</label><input id="a" value="${esc(m.address)}">
  <button class="btn ghost sm" id="ul" style="margin-top:8px">📍 Save my current location</button>
  ${m.has_id ? '' : `<h3 style="margin-top:22px">Identity check</h3><div class="f2"><div><label>ID type</label><select id="it"><option>Aadhaar</option><option>Driving licence</option><option>Passport</option><option>Voter ID</option></select></div><div><label>Last 4 digits</label><input id="l4" maxlength="4" inputmode="numeric"></div></div>
  <label>Photo of your ID</label><input type="file" id="ip" accept="image/*"><div class="prev" id="ipv"></div>`}
  <button class="btn full" id="sv" style="margin-top:18px">Save profile</button></div></div>`;
  $('#ul').onclick = async () => { const p = await run(locate); if (p) { loc = p; toast('Location saved'); } };
  if ($('#ip')) $('#ip').onchange = async e => { idp = await shrink(e.target.files[0]); $('#ipv').innerHTML = `<img src="${idp}">`; };
  $('#sv').onclick = async () => { const v = i => $('#' + i)?.value, r = await run(() => post('/me', { name: v('n'), phone: v('p'), city: v('c'), address: v('a'), ...loc, id_type: v('it'), id_last4: v('l4'), id_photo: idp }), 'Profile saved');
    if (r) { me = (await api('/me')).profile; location.hash = '#/'; } };
}

/* ---------- support ---------- */
async function support() {
  const t = await run(() => api('/tickets')) || [];
  app.innerHTML = `<div class="wrap" style="max-width:680px;padding-top:24px"><h1>Help & support</h1><div class="box" style="margin-top:16px"><label>Subject</label><input id="s"><label>Tell us what happened</label><textarea id="b" rows="4"></textarea><button class="btn full" id="sb" style="margin-top:14px">Send to support</button></div>
  ${t.map(x => `<div class="box"><b>${esc(x.subject)}</b> <span class="badge ${x.status == 'open' ? 'warn' : ''}">${x.status}</span><p style="margin:6px 0;color:var(--mute)">${esc(x.body)}</p>${x.reply ? `<div class="shield"><b>RentX replied:</b> ${esc(x.reply)}</div>` : ''}</div>`).join('')}</div>`;
  $('#sb').onclick = async () => { if (await run(() => post('/tickets', { subject: $('#s').value, body: $('#b').value }), 'Sent. We’ll reply here.')) support(); };
}

/* ---------- admin ---------- */
async function admin() {
  const d = await run(() => api('/admin/overview')); if (!d) return; const s = d.stats;
  app.innerHTML = `<div class="wrap" style="padding-top:24px"><h1>Admin & support</h1><div class="pills" style="margin-top:14px"><span class="badge b">${s.users} users</span><span class="badge b">${s.items} live items</span><span class="badge b">${s.bookings} bookings</span><span class="badge">${money(s.volume)} in escrow volume</span></div>
  <h2 class="sec">ID verification (${d.pending.length})</h2>${d.pending.map(u => `<div class="box"><div class="bk"><img src="${u.id_photo || ''}"><div><b>${esc(u.name)}</b><div class="meta">${esc(u.email)} · ${esc(u.phone)} · ${esc(u.city)}<br>${esc(u.id_type)} ending ${esc(u.id_last4)}</div><div class="acts"><button class="btn mint sm" data-u="verify" data-id="${u.uid}">Approve</button><button class="btn red sm" data-u="ban" data-id="${u.uid}">Ban</button></div></div></div></div>`).join('') || '<div class="empty">All caught up</div>'}
  <h2 class="sec">Open disputes (${d.disputes.length})</h2>${d.disputes.map(x => `<div class="box"><b>${esc(x.title)}</b> <span class="meta">Renter ${esc(x.renter)} vs owner ${esc(x.owner)} · held ${money(x.rent + x.deposit)}</span><p style="margin:8px 0">${esc(x.reason)}</p><div class="acts"><button class="btn sm" data-d="refund_renter" data-id="${x.id}">Refund renter</button><button class="btn mint sm" data-d="pay_owner" data-id="${x.id}">Pay owner</button></div></div>`).join('') || '<div class="empty">No disputes</div>'}
  <h2 class="sec">Support tickets (${d.tickets.length})</h2>${d.tickets.map(t => `<div class="box"><b>${esc(t.subject)}</b> <span class="meta">${esc(t.name)} · ${esc(t.email)}</span><p style="margin:6px 0">${esc(t.body)}</p><input id="r${t.id}" placeholder="Your reply"><button class="btn sm" style="margin-top:8px" data-t="${t.id}">Reply & close</button></div>`).join('') || '<div class="empty">Inbox zero</div>'}
  <h2 class="sec">Live listings</h2>${d.items.map(i => `<div class="box row"><a href="#/item/${i.id}"><b>${esc(i.title)}</b> <span class="meta">${esc(i.owner)} · ${money(i.price_day)}/day</span></a><button class="btn red sm" data-x="${i.id}">Take down</button></div>`).join('')}</div>`;
  const go = (f, m) => async () => { if (await run(f, m)) admin(); };
  document.querySelectorAll('[data-u]').forEach(b => b.onclick = go(() => post('/admin/users/' + b.dataset.id, { action: b.dataset.u }), 'Done'));
  document.querySelectorAll('[data-d]').forEach(b => b.onclick = go(() => post('/admin/disputes/' + b.dataset.id, { action: b.dataset.d }), 'Dispute closed'));
  document.querySelectorAll('[data-t]').forEach(b => b.onclick = go(() => post('/admin/tickets/' + b.dataset.t, { reply: $('#r' + b.dataset.t).value }), 'Reply sent'));
  document.querySelectorAll('[data-x]').forEach(b => b.onclick = go(() => api('/items/' + b.dataset.x, { method: 'DELETE' }), 'Listing removed'));
}
