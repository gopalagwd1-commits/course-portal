const API = window.CONFIG.API.replace(/\/$/, '');
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const getCode = () => localStorage.getItem('classCode') || '';
const fmtDate = d => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const fmtSize = n => n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';

async function api(path, o = {}) {
  const h = { ...(o.headers || {}) };
  if (o.json) { h['Content-Type'] = 'application/json'; o.body = JSON.stringify(o.json); }
  const tk = sessionStorage.getItem('tt'); if (o.auth && tk) h.Authorization = 'Bearer ' + tk;
  if (getCode()) h['x-class-code'] = getCode();
  const r = await fetch(API + path, { ...o, headers: h });
  let j = {}; try { j = await r.json(); } catch {}
  if (!r.ok) { const e = new Error(j.error || 'Something went wrong'); e.status = r.status; throw e; }
  return j;
}
function toast(msg, kind = 'ok') {
  let box = $('#toasts'); if (!box) { box = document.createElement('div'); box.id = 'toasts'; box.setAttribute('role', 'status'); document.body.append(box); }
  const t = document.createElement('div'); t.className = 'toast ' + kind; t.textContent = msg; box.append(t);
  setTimeout(() => t.classList.add('out'), 4200); setTimeout(() => t.remove(), 4700);
}
function countUp(el, to) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches; let n = 0;
  (function tick() { n += Math.max(1, (to - n) * .12); if (reduce || n >= to) n = to; el.textContent = Math.round(n); if (n < to) requestAnimationFrame(tick); })();
}
