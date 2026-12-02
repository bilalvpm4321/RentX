require('dotenv').config({ path: '.env.local' });
require('dotenv').config();
const express = require('express'), { Pool } = require('@neondatabase/serverless'), admin = require('firebase-admin');
admin.initializeApp({ credential: admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)) });
const db = new Pool({ connectionString: process.env.DATABASE_URL });
const q = (s, p) => db.query(s, p).then(r => r.rows);
const app = express();
app.use(express.json({ limit: '25mb' }));
app.use(express.static('public'));

const ADMINS = (process.env.ADMIN_EMAILS || '').split(',').map(s => s.trim().toLowerCase());
const FEE = +(process.env.FEE_PERCENT || 5);
const bad = (msg, code = 400) => { throw { msg, code }; };
const W = f => (req, res) => f(req, res).catch(e => { if (!e.msg) console.error(e); res.status(e.code || 500).json({ error: e.msg || 'Server error' }); });
const isAdm = r => r.user && (r.user.is_admin || ADMINS.includes((r.email || '').toLowerCase()));

async function auth(req, res, next) {
  let d;
  try {
    d = await admin.auth().verifyIdToken((req.headers.authorization || '').replace('Bearer ', ''));
  } catch { return res.status(401).json({ error: 'Please log in' }); }
  try {
    req.uid = d.uid; req.email = d.email;
    [req.user] = await q('select * from users where uid=$1', [d.uid]);
    if (req.user?.banned) return res.status(403).json({ error: 'Account suspended. Contact support.' });
    next();
  } catch (e) { console.error(e); res.status(500).json({ error: 'Server error' }); }
}
const needProfile = (req, res, next) => req.user ? next() : res.status(403).json({ error: 'Complete your profile first' });
const onlyAdmin = (req, res, next) => isAdm(req) ? next() : res.status(403).json({ error: 'Admins only' });
const led = (b, kind, amount, note) => q('insert into ledger(booking_id,kind,amount,note) values($1,$2,$3,$4)', [b, kind, amount, note]);
const trust = (uid, d) => q('update users set trust=greatest(0,least(100,trust+$2)) where uid=$1', [uid, d]);

const price = (it, n) => {
  const m = Math.floor(n / 30), r = n % 30, w = Math.floor(r / 7), d = r % 7;
  const pw = it.price_week || it.price_day * 7, pm = it.price_month || it.price_day * 30;
  return m * pm + Math.min(r * it.price_day, w * pw + d * it.price_day);
};

/* ---------- profile ---------- */
app.get('/api/me', auth, W(async (req, res) => {
  if (!req.user) return res.json({ profile: null, email: req.email });
  const { id_photo, ...u } = req.user;
  res.json({ profile: { ...u, is_admin: isAdm(req), has_id: !!id_photo }, email: req.email });
}));
app.post('/api/me', auth, W(async (req, res) => {
  const b = req.body;
  for (const k of ['name', 'phone', 'city']) if (!b[k]) bad('Please fill in ' + k);
  if (!/^\+?\d{10,13}$/.test(b.phone.replace(/\s/g, ''))) bad('Enter a valid phone number');
  if (!req.user && (!b.id_type || !b.id_last4 || !b.id_photo)) bad('ID type, last 4 digits and a photo of your ID are required');
  await q(`insert into users(uid,name,email,phone,city,address,lat,lng,id_type,id_last4,id_photo) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
    on conflict(uid) do update set name=$2,phone=$4,city=$5,address=$6,lat=coalesce($7,users.lat),lng=coalesce($8,users.lng),
    id_type=coalesce($9,users.id_type),id_last4=coalesce($10,users.id_last4),id_photo=coalesce($11,users.id_photo)`,
    [req.uid, b.name, req.email, b.phone, b.city, b.address || '', b.lat || null, b.lng || null, b.id_type || null, b.id_last4 || null, b.id_photo || null]);
  res.json({ ok: 1 });
}));

/* ---------- items ---------- */
app.get('/api/items', W(async (req, res) => {
  const { q: s, cat, lat, lng, max, sort, radius } = req.query, p = [], w = ["i.status='live'"];
  if (s) { p.push('%' + s + '%'); w.push(`(i.title ilike $${p.length} or i.description ilike $${p.length})`); }
  if (cat) { p.push(cat); w.push(`i.category=$${p.length}`); }
  if (max) { p.push(+max); w.push(`i.price_day<=$${p.length}`); }
  let d = 'null::float';
  if (lat && lng) {
    p.push(+lat, +lng); const a = `$${p.length - 1}::float`, o = `$${p.length}::float`;
    d = `(6371*acos(least(1,cos(radians(${a}))*cos(radians(i.lat))*cos(radians(i.lng)-radians(${o}))+sin(radians(${a}))*sin(radians(i.lat)))))`;
    if (radius) { p.push(+radius); w.push(`${d}<=$${p.length}::float`); }
  }
  const o = sort == 'price' ? 'i.price_day' : sort == 'near' && lat ? 'dist' : 'i.id desc';
  res.json(await q(`select i.id,i.title,i.category,i.photos[1] photo,i.price_day,i.price_week,i.price_month,i.deposit,i.city,i.available,
    u.name owner_name,u.verified,u.trust,${d} dist from items i join users u on u.uid=i.owner where ${w.join(' and ')} order by ${o} limit 60`, p));
}));
app.get('/api/items/:id', W(async (req, res) => {
  const [it] = await q(`select i.*,u.name owner_name,u.verified,u.trust,u.city owner_city,u.created_at joined from items i join users u on u.uid=i.owner where i.id=$1`, [req.params.id]);
  if (!it) bad('Item not found', 404);
  const booked = await q(`select start_date,days from bookings where item_id=$1 and status in('held','active','disputed')`, [it.id]);
  const reviews = await q(`select r.stars,r.body,u.name from reviews r join users u on u.uid=r.from_uid where r.to_uid=$1 order by r.id desc limit 5`, [it.owner]);
  const [{ avg, n }] = await q('select round(avg(stars),1) avg,count(*)::int n from reviews where to_uid=$1', [it.owner]);
  res.json({ ...it, booked, reviews, avg, n });
}));
app.post('/api/items', auth, needProfile, W(async (req, res) => {
  const b = req.body;
  if (!b.title || !(b.price_day > 0)) bad('Add a title and a daily price');
  if (!Array.isArray(b.photos) || b.photos.length < 2) bad('Add at least 2 original photos of the item');
  const u = req.user;
  const [r] = await q(`insert into items(owner,title,category,description,condition,photos,price_day,price_week,price_month,deposit,city,lat,lng)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) returning id`,
    [req.uid, b.title, b.category, b.description, b.condition, b.photos.slice(0, 6), b.price_day, b.price_week || null, b.price_month || null, b.deposit || 0, b.city || u.city, b.lat || u.lat, b.lng || u.lng]);
  res.json(r);
}));
app.patch('/api/items/:id', auth, W(async (req, res) => {
  const r = await q('update items set available=$3 where id=$1 and owner=$2 returning id', [req.params.id, req.uid, !!req.body.available]);
  if (!r.length) bad('Not your item', 403); res.json({ ok: 1 });
}));
app.delete('/api/items/:id', auth, W(async (req, res) => {
  await q(`update items set status='removed' where id=$1 and (owner=$2 or $3)`, [req.params.id, req.uid, isAdm(req)]); res.json({ ok: 1 });
}));
app.get('/api/my/items', auth, W(async (req, res) =>
  res.json(await q(`select id,title,photos[1] photo,price_day,available,status from items where owner=$1 and status='live' order by id desc`, [req.uid]))));

/* ---------- bookings + escrow ---------- */
app.post('/api/bookings', auth, needProfile, W(async (req, res) => {
  const u = req.user;
  if (process.env.REQUIRE_VERIFIED !== 'false' && !u.verified) bad('Your ID is still being verified. You can book as soon as we approve it.', 403);
  const { item_id, start, days } = req.body, n = Math.max(1, Math.min(365, +days || 0));
  if (!start || new Date(start) < new Date(new Date().toDateString())) bad('Pick a start date from today onwards');
  const [it] = await q(`select * from items where id=$1 and status='live'`, [item_id]);
  if (!it || !it.available) bad('This item is not available right now');
  if (it.owner === u.uid) bad('This is your own item');
  const clash = await q(`select 1 from bookings where item_id=$1 and status in('held','active','disputed') and $2::date<start_date+days and start_date<$2::date+$3::int`, [item_id, start, n]);
  if (clash.length) bad('Already booked for some of those dates');
  const rent = price(it, n), fee = Math.round(rent * FEE / 100), code = String(Math.floor(100000 + Math.random() * 900000));
  const [b] = await q(`insert into bookings(item_id,renter,owner,start_date,days,rent,fee,deposit,code) values($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`,
    [item_id, u.uid, it.owner, start, n, rent, fee, it.deposit, code]);
  // Payment gateway hook: charge rent+fee+deposit here (Razorpay/Stripe). Money stays with the platform (escrow).
  await led(b.id, 'escrow_in', rent + fee + it.deposit, 'Renter payment held by RentX');
  res.json(b);
}));
app.get('/api/bookings', auth, W(async (req, res) => {
  const rows = await q(`select b.*,i.title,i.photos[1] photo,ru.name renter_name,ru.phone renter_phone,ou.name owner_name,ou.phone owner_phone,
    (select count(*)::int from reviews r where r.booking_id=b.id and r.from_uid=$1) reviewed from bookings b join items i on i.id=b.item_id
    join users ru on ru.uid=b.renter join users ou on ou.uid=b.owner where b.renter=$1 or b.owner=$1 order by b.id desc`, [req.uid]);
  res.json(rows.map(b => ({ ...b, code: b.renter === req.uid ? b.code : undefined, role: b.renter === req.uid ? 'renter' : 'owner',
    other_phone: ['held', 'active', 'disputed'].includes(b.status) ? (b.renter === req.uid ? b.owner_phone : b.renter_phone) : null })));
}));
const own = async (req, role) => {
  const [b] = await q('select * from bookings where id=$1', [req.params.id]);
  if (!b || (role ? b[role] !== req.uid : ![b.renter, b.owner].includes(req.uid))) bad('Not allowed', 403); return b;
};
app.post('/api/bookings/:id/handover', auth, W(async (req, res) => {   // owner enters renter's code
  const b = await own(req, 'owner'); if (b.status !== 'held') bad('Nothing to hand over');
  if (String(req.body.code) !== b.code) bad('Wrong code. Ask the renter for the 6-digit code shown in their app.');
  await q(`update bookings set status='active',handed_at=now() where id=$1`, [b.id]);
  await led(b.id, 'rent_released', b.rent, 'Rent released to owner after confirmed handover'); res.json({ ok: 1 });
}));
app.post('/api/bookings/:id/return', auth, W(async (req, res) => {     // owner confirms return
  const b = await own(req, 'owner'); if (b.status !== 'active') bad('Item is not out on rent');
  if (!req.body.ok) return bad('Use "Report a problem" so our team can review the damage');
  await q(`update bookings set status='returned',closed_at=now() where id=$1`, [b.id]);
  await led(b.id, 'deposit_refunded', b.deposit, 'Deposit returned to renter'); await trust(b.renter, 3); await trust(b.owner, 2); res.json({ ok: 1 });
}));
app.post('/api/bookings/:id/cancel', auth, W(async (req, res) => {     // before handover only
  const b = await own(req); if (b.status !== 'held') bad('This booking can no longer be cancelled');
  await q(`update bookings set status='cancelled',closed_at=now() where id=$1`, [b.id]);
  await led(b.id, 'full_refund', b.rent + b.fee + b.deposit, 'Cancelled before handover');
  if (b.owner === req.uid) await trust(b.owner, -8); res.json({ ok: 1 });
}));
app.post('/api/bookings/:id/claim', auth, W(async (req, res) => {      // owner no-show
  const b = await own(req, 'renter'); if (b.status !== 'held') bad('Nothing to claim');
  if (Date.now() < new Date(b.start_date).getTime() + 864e5) bad('You can claim a refund 24 hours after the start date');
  await q(`update bookings set status='refunded',closed_at=now() where id=$1`, [b.id]);
  await led(b.id, 'full_refund', b.rent + b.fee + b.deposit, 'Owner did not hand over item'); await trust(b.owner, -25); res.json({ ok: 1 });
}));
app.post('/api/bookings/:id/dispute', auth, W(async (req, res) => {
  const b = await own(req); if (!['held', 'active'].includes(b.status)) bad('Cannot open a dispute now');
  if (!req.body.reason || req.body.reason.length < 10) bad('Tell us what happened (at least 10 characters)');
  await q(`update bookings set status='disputed' where id=$1`, [b.id]);
  await q('insert into disputes(booking_id,raised_by,reason) values($1,$2,$3)', [b.id, req.uid, req.body.reason]); res.json({ ok: 1 });
}));
app.post('/api/bookings/:id/review', auth, W(async (req, res) => {
  const b = await own(req); if (!['returned', 'resolved'].includes(b.status)) bad('You can review after the rental ends');
  const to = b.renter === req.uid ? b.owner : b.renter, s = Math.max(1, Math.min(5, +req.body.stars || 5));
  await q('insert into reviews(booking_id,from_uid,to_uid,stars,body) values($1,$2,$3,$4,$5)', [b.id, req.uid, to, s, (req.body.body || '').slice(0, 400)]).catch(() => bad('You already reviewed this rental'));
  await trust(to, s >= 4 ? 2 : -4); res.json({ ok: 1 });
}));

/* ---------- chat ---------- */
app.post('/api/chats', auth, needProfile, W(async (req, res) => {
  const [it] = await q('select owner from items where id=$1', [req.body.item_id]);
  if (!it || it.owner === req.uid) bad('Cannot chat here');
  const [c] = await q(`insert into chats(item_id,renter,owner) values($1,$2,$3) on conflict(item_id,renter) do update set owner=excluded.owner returning id`, [req.body.item_id, req.uid, it.owner]);
  res.json(c);
}));
app.get('/api/chats', auth, W(async (req, res) => res.json(await q(
  `select c.id,i.title,i.photos[1] photo,u.name other,(select body from messages m where m.chat_id=c.id order by id desc limit 1) last
   from chats c join items i on i.id=c.item_id join users u on u.uid=(case when c.renter=$1 then c.owner else c.renter end)
   where c.renter=$1 or c.owner=$1 order by c.id desc`, [req.uid]))));
const chatOf = async req => { const [c] = await q('select * from chats where id=$1 and (renter=$2 or owner=$2)', [req.params.id, req.uid]); if (!c) bad('Chat not found', 404); return c; };
app.get('/api/chats/:id/messages', auth, W(async (req, res) => { await chatOf(req); res.json(await q('select sender,body,at from messages where chat_id=$1 order by id', [req.params.id])); }));
app.post('/api/chats/:id/messages', auth, W(async (req, res) => {
  await chatOf(req); const t = (req.body.body || '').trim().slice(0, 1000); if (!t) bad('Write a message');
  await q('insert into messages(chat_id,sender,body) values($1,$2,$3)', [req.params.id, req.uid, t]); res.json({ ok: 1 });
}));

/* ---------- support ---------- */
app.post('/api/tickets', auth, W(async (req, res) => {
  if (!req.body.subject || !req.body.body) bad('Add a subject and describe the problem');
  await q('insert into tickets(uid,subject,body) values($1,$2,$3)', [req.uid, req.body.subject, req.body.body]); res.json({ ok: 1 });
}));
app.get('/api/tickets', auth, W(async (req, res) => res.json(await q('select * from tickets where uid=$1 order by id desc', [req.uid]))));

/* ---------- admin ---------- */
app.get('/api/admin/overview', auth, onlyAdmin, W(async (req, res) => res.json({
  stats: (await q(`select (select count(*)::int from users) users,(select count(*)::int from items where status='live') items,(select count(*)::int from bookings) bookings,
    (select coalesce(sum(amount),0)::int from ledger where kind='escrow_in') volume`))[0],
  pending: await q('select uid,name,email,phone,city,id_type,id_last4,id_photo from users where verified=false and banned=false order by created_at limit 30'),
  disputes: await q(`select d.*,b.rent,b.deposit,b.fee,i.title,ru.name renter,ou.name owner from disputes d join bookings b on b.id=d.booking_id join items i on i.id=b.item_id
    join users ru on ru.uid=b.renter join users ou on ou.uid=b.owner where d.status='open' order by d.id`),
  tickets: await q(`select t.*,u.name,u.email from tickets t join users u on u.uid=t.uid where t.status='open' order by t.id`),
  items: await q(`select i.id,i.title,i.price_day,u.name owner from items i join users u on u.uid=i.owner where i.status='live' order by i.id desc limit 30`)
})));
app.post('/api/admin/users/:uid', auth, onlyAdmin, W(async (req, res) => {
  const a = req.body.action;
  if (a === 'verify') await q('update users set verified=true,trust=greatest(trust,60) where uid=$1', [req.params.uid]);
  if (a === 'ban') await q('update users set banned=true where uid=$1', [req.params.uid]);
  res.json({ ok: 1 });
}));
app.post('/api/admin/disputes/:id', auth, onlyAdmin, W(async (req, res) => {
  const [d] = await q('select * from disputes where id=$1 and status=$2', [req.params.id, 'open']); if (!d) bad('Already handled');
  const [b] = await q('select * from bookings where id=$1', [d.booking_id]), refund = req.body.action === 'refund_renter';
  if (refund) { await led(b.id, 'dispute_refund', b.rent + b.deposit, 'Admin ruled for renter'); await trust(b.owner, -20); }
  else { await led(b.id, 'dispute_payout', b.rent + b.deposit, 'Admin ruled for owner'); await trust(b.renter, -20); }
  await q(`update disputes set status='closed',resolution=$2 where id=$1`, [d.id, req.body.note || (refund ? 'Refunded renter' : 'Paid owner')]);
  await q(`update bookings set status='resolved',closed_at=now() where id=$1`, [b.id]); res.json({ ok: 1 });
}));
app.post('/api/admin/tickets/:id', auth, onlyAdmin, W(async (req, res) => {
  await q(`update tickets set reply=$2,status='closed' where id=$1`, [req.params.id, req.body.reply]); res.json({ ok: 1 });
}));

app.get('*', (req, res) => res.sendFile(__dirname + '/public/index.html'));
app.listen(process.env.PORT || 3000, () => console.log('RentX running on http://localhost:' + (process.env.PORT || 3000)));
