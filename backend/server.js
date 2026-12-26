require('dotenv').config();
const express = require('express'), cors = require('cors'), multer = require('multer');
const jwt = require('jsonwebtoken'), bcrypt = require('bcryptjs'), path = require('path'), fs = require('fs'), os = require('os');
const { MongoClient, ObjectId, GridFSBucket } = require('mongodb');
const E = process.env, PORT = E.PORT || 5000, CC = E.DEFAULT_COUNTRY_CODE || '+91', COURSE = E.COURSE_NAME || 'Course';
for (const k of ['MONGODB_URI', 'JWT_SECRET', 'TEACHER_EMAIL', 'TEACHER_PASSWORD']) if (!E[k]) { console.error(`Missing ${k} in .env`); process.exit(1); }

const app = express();
app.use(cors({ origin: E.FRONTEND_ORIGIN ? E.FRONTEND_ORIGIN.split(',').map(s => s.trim()) : true }));
app.use(express.json({ limit: '100kb' }));
const MAX_MB = Number(E.MAX_UPLOAD_MB) || 100;   // uploads are written to a temp file, then streamed into MongoDB, so large files do not fill memory
const upload = multer({ dest: os.tmpdir(), limits: { fileSize: MAX_MB * 1024 * 1024 } });
const OK_EXT = /\.(pdf|docx?|pptx?|xlsx?|txt|zip|png|jpe?g|csv|mp4)$/i;
const teacherHash = bcrypt.hashSync(E.TEACHER_PASSWORD, 10);
const clients = new Set(); let db, bucket;

const wrap = f => (q, s, n) => f(q, s, n).catch(n);
const bad = (s, m) => s.status(400).json({ error: m });
const clean = (v, n) => String(v || '').trim().slice(0, n);
const oid = v => { try { return new ObjectId(String(v)); } catch { return null; } };
const norm = p => { p = String(p || '').replace(/[\s-]/g, ''); if (/^\d{10}$/.test(p)) p = CC + p; return /^\+\d{10,14}$/.test(p) ? p : null; };
const gate = (q, s, n) => (!E.CLASS_CODE || q.query.code === E.CLASS_CODE || q.headers['x-class-code'] === E.CLASS_CODE) ? n() : s.status(401).json({ error: 'class-code' });
const auth = (q, s, n) => { try { jwt.verify((q.headers.authorization || '').slice(7), E.JWT_SECRET); n(); } catch { s.status(401).json({ error: 'auth' }); } };
const broadcast = (type, data) => { const m = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`; clients.forEach(c => c.write(m)); };

/* ---- SMS: TextBee (your Android phone) if TEXTBEE_API_KEY is set, else Twilio, else demo mode ---- */
const TB = E.TEXTBEE_API_KEY, TB_URL = (E.TEXTBEE_BASE_URL || 'https://api.textbee.dev/api/v1').replace(/\/$/, '');
const demo = !(TB || E.TWILIO_SID);
async function twilioOne(to, body) {
  const { TWILIO_SID: sid, TWILIO_TOKEN: tok, TWILIO_FROM: from } = E;
  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: 'POST',
    headers: { Authorization: 'Basic ' + Buffer.from(`${sid}:${tok}`).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ To: to, From: from, Body: body })
  });
  if (!r.ok) throw new Error('Twilio error ' + r.status);
}
async function sendBatch(phones, body) {            // returns { sent, failed }
  if (TB) {
    const url = E.TEXTBEE_DEVICE_ID ? `${TB_URL}/gateway/devices/${E.TEXTBEE_DEVICE_ID}/send-sms` : `${TB_URL}/gateway/send-sms`;
    const r = await fetch(url, { method: 'POST', headers: { 'x-api-key': TB, 'Content-Type': 'application/json' }, body: JSON.stringify({ recipients: phones, message: body }) });
    if (!r.ok) throw new Error(`TextBee error ${r.status}: ${(await r.text()).slice(0, 150)}`);
    return { sent: phones.length, failed: 0 };
  }
  if (demo) { phones.forEach(p => console.log(`[SMS demo] ${p}: ${body}`)); return { sent: phones.length, failed: 0 }; }
  const res = await Promise.allSettled(phones.map(p => twilioOne(p, body)));
  const sent = res.filter(x => x.status === 'fulfilled').length; return { sent, failed: phones.length - sent };
}
async function notifyAll(body, ref) {
  const list = await db.collection('students').find({ subscribed: true }).toArray(), size = TB ? 20 : 10; let sent = 0, failed = 0;
  for (let i = 0; i < list.length; i += size) {
    const part = list.slice(i, i + size).map(s => s.phone);
    try { const r = await sendBatch(part, body); sent += r.sent; failed += r.failed; }
    catch (e) { failed += part.length; console.error('SMS batch failed:', e.message); }
    if (TB && i + size < list.length) await new Promise(r => setTimeout(r, 2000));   // be gentle with the phone
  }
  await db.collection('smslogs').insertOne({ ref, body, recipients: list.length, sent, failed, demo, provider: TB ? 'textbee' : E.TWILIO_SID ? 'twilio' : 'demo', at: new Date() });
}
const notify = (body, ref) => notifyAll(body, ref).catch(e => console.error('SMS batch failed:', e.message));

/* ---- Public ---- */
app.get('/api/info', (q, s) => s.json({ course: COURSE, needsCode: !!E.CLASS_CODE, maxMb: MAX_MB }));

app.get('/api/stream', gate, (q, s) => {
  s.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  s.flushHeaders(); s.write('retry: 4000\n\n'); clients.add(s); q.on('close', () => clients.delete(s));
});
setInterval(() => clients.forEach(c => c.write(': ping\n\n')), 25000);

app.get('/api/feed', gate, wrap(async (q, s) => {
  const [materials, events] = await Promise.all([
    db.collection('materials').find().sort({ createdAt: -1 }).limit(300).toArray(),
    db.collection('events').find().sort({ when: 1 }).limit(300).toArray()]);
  s.json({ materials, events });
}));

app.get('/api/files/:id', gate, wrap(async (q, s) => {
  const id = oid(q.params.id), f = id && await db.collection('fs.files').findOne({ _id: id });
  if (!f) return s.sendStatus(404);
  s.set({ 'Content-Type': f.metadata?.type || 'application/octet-stream', 'Content-Length': f.length, 'X-Content-Type-Options': 'nosniff',
    'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(f.filename)}` });
  bucket.openDownloadStream(id).pipe(s);
}));

async function addStudent(q, s) {
  const name = clean(q.body.name, 60), phone = norm(q.body.phone);
  if (!name || !phone) return bad(s, 'Enter a name and a valid mobile number');
  await db.collection('students').updateOne({ phone }, { $set: { name, subscribed: true }, $setOnInsert: { joinedAt: new Date() } }, { upsert: true });
  s.json({ ok: true });
}
app.post('/api/students', gate, wrap(addStudent));

/* ---- Teacher ---- */
let fails = 0, lock = 0;
app.post('/api/auth/login', (q, s) => {
  if (Date.now() < lock) return s.status(429).json({ error: 'Too many tries. Wait a minute.' });
  const { email, password } = q.body || {};
  if (String(email).toLowerCase() === E.TEACHER_EMAIL.toLowerCase() && bcrypt.compareSync(String(password), teacherHash)) {
    fails = 0; return s.json({ token: jwt.sign({ r: 'teacher' }, E.JWT_SECRET, { expiresIn: '8h' }) });
  }
  if (++fails >= 5) { lock = Date.now() + 60000; fails = 0; }
  s.status(401).json({ error: 'Wrong email or password' });
});

app.get('/api/admin/summary', auth, wrap(async (q, s) => {
  const c = n => db.collection(n);
  const [students, logs, materials, events] = await Promise.all([
    c('students').find().sort({ joinedAt: -1 }).toArray(), c('smslogs').find().sort({ at: -1 }).limit(15).toArray(),
    c('materials').find().sort({ createdAt: -1 }).toArray(), c('events').find().sort({ when: -1 }).toArray()]);
  s.json({ students, logs, materials, events });
}));
app.post('/api/admin/students', auth, wrap(addStudent));
app.delete('/api/admin/students/:id', auth, wrap(async (q, s) => { await db.collection('students').deleteOne({ _id: oid(q.params.id) }); s.json({ ok: true }); }));

app.post('/api/materials', auth, upload.single('file'), wrap(async (q, s) => {
  if (q.file) s.on('finish', () => fs.unlink(q.file.path, () => {}));   // always remove the temp file
  const b = q.body, title = clean(b.title, 120), link = clean(b.link, 300);
  if (!title) return bad(s, 'Title is required');
  if (link && !/^https?:\/\//.test(link)) return bad(s, 'Link must start with http:// or https://');
  if (!q.file && !link) return bad(s, 'Attach a file or add a link');
  let fileId = null, fileName = null;
  if (q.file) {
    if (!OK_EXT.test(q.file.originalname)) return bad(s, 'This file type is not allowed');
    fileName = path.basename(q.file.originalname);
    fileId = await new Promise((ok, no) => {
      const u = bucket.openUploadStream(fileName, { metadata: { type: q.file.mimetype } });
      u.on('error', no).on('finish', () => ok(u.id));
      fs.createReadStream(q.file.path).on('error', no).pipe(u);
    });
  }
  const doc = { title, description: clean(b.description, 500), category: clean(b.category, 40) || 'General', link, fileId, fileName, size: q.file ? q.file.size : 0, createdAt: new Date() };
  doc._id = (await db.collection('materials').insertOne(doc)).insertedId;
  broadcast('material', doc);
  if (b.notify !== 'false') notify(`${COURSE}: new material "${title}". ${E.PUBLIC_URL || ''}`, doc._id);
  s.json(doc);
}));

app.post('/api/events', auth, wrap(async (q, s) => {
  const b = q.body, title = clean(b.title, 120), when = new Date(b.when);
  if (!title || isNaN(when)) return bad(s, 'Title and date are required');
  const doc = { title, kind: b.kind === 'activity' ? 'activity' : 'event', when, venue: clean(b.venue, 120), description: clean(b.description, 500), createdAt: new Date() };
  doc._id = (await db.collection('events').insertOne(doc)).insertedId;
  broadcast('event', doc);
  if (b.notify !== 'false') {
    const t = when.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: E.TZ_NAME || 'Asia/Kolkata' });
    notify(`${COURSE}: new ${doc.kind} "${title}" on ${t}${doc.venue ? ' at ' + doc.venue : ''}. ${E.PUBLIC_URL || ''}`, doc._id);
  }
  s.json(doc);
}));

app.delete('/api/:kind(materials|events)/:id', auth, wrap(async (q, s) => {
  const id = oid(q.params.id), col = db.collection(q.params.kind);
  const d = id && await col.findOne({ _id: id }); if (!d) return s.sendStatus(404);
  if (d.fileId) await bucket.delete(d.fileId).catch(() => {});
  await col.deleteOne({ _id: id }); broadcast('removed', { id: String(id) }); s.json({ ok: true });
}));

app.use((err, q, s, n) => {
  console.error(err.message);
  s.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 500).json({ error: err.code === 'LIMIT_FILE_SIZE' ? `File is over ${MAX_MB} MB` : 'Server error' });
});

MongoClient.connect(E.MONGODB_URI).then(async c => {
  db = c.db(); bucket = new GridFSBucket(db);
  await db.collection('students').createIndex({ phone: 1 }, { unique: true });
  app.listen(PORT, () => console.log(`API running on port ${PORT}${TB ? ' (SMS via TextBee)' : demo ? ' (SMS demo mode)' : ' (SMS via Twilio)'}`));
}).catch(e => { console.error('MongoDB connection failed:', e.message); process.exit(1); });
