const token = () => sessionStorage.getItem('tt');
const view = () => { $('#login').hidden = !!token(); $('#dash').hidden = !token(); if (token()) load(); };

$('#login').addEventListener('submit', async e => {
  e.preventDefault();
  try { const j = await api('/api/auth/login', { method: 'POST', json: { email: $('#em').value, password: $('#pw').value } }); sessionStorage.setItem('tt', j.token); $('#pw').value = ''; $('#loginMsg').textContent = ''; view(); }
  catch (err) { $('#loginMsg').textContent = err.message; }
});
$('#out').onclick = () => { sessionStorage.removeItem('tt'); view(); };

async function load() {
  try { render(await api('/api/admin/summary', { auth: 1 })); }
  catch (e) { if (e.status === 401) { sessionStorage.removeItem('tt'); view(); $('#loginMsg').textContent = 'Session ended. Sign in again.'; } else toast(e.message, 'err'); }
}
function render(d) {
  const sub = d.students.filter(s => s.subscribed).length;
  $('#sum').innerHTML = [[sub, 'students on SMS'], [d.materials.length, 'materials'], [d.events.length, 'events and activities'], [d.logs.reduce((a, l) => a + l.sent, 0), 'texts sent (recent)']].map(([v, l]) => `<div><b>${v}</b><span>${l}</span></div>`).join('');
  const del = (k, id) => `<button class="link" data-del="${k}" data-id="${id}">Delete</button>`;
  $('#mList').innerHTML = d.materials.map(m => `<li><span>${esc(m.title)} <small>${fmtDate(m.createdAt)}</small></span>${del('materials', m._id)}</li>`).join('') || '<li class="note">None yet.</li>';
  $('#eList').innerHTML = d.events.map(m => `<li><span>${esc(m.title)} <small>${fmtDate(m.when)}</small></span>${del('events', m._id)}</li>`).join('') || '<li class="note">None yet.</li>';
  $('#stuBody').innerHTML = d.students.map(s => `<tr><td>${esc(s.name)}</td><td>${esc(s.phone)}</td><td>${fmtDate(s.joinedAt)}</td><td>${del('admin/students', s._id)}</td></tr>`).join('');
  $('#logs').innerHTML = d.logs.map(l => `<li><span>${esc(l.body)}</span><small>${l.sent}/${l.recipients} sent${l.demo ? ' (demo)' : ''} · ${new Date(l.at).toLocaleString('en-IN')}</small></li>`).join('') || '<li class="note">No messages yet.</li>';
}
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-del]'); if (!b || !confirm('Delete this? This cannot be undone.')) return;
  try { await api(`/api/${b.dataset.del}/${b.dataset.id}`, { method: 'DELETE', auth: 1 }); load(); } catch (err) { toast(err.message, 'err'); }
});

for (const [id, url, label] of [['#mForm', '/api/materials', 'Material published'], ['#eForm', '/api/events', 'Published']]) {
  $(id).addEventListener('submit', async e => {
    e.preventDefault(); const f = e.target, b = e.submitter, bar = f.querySelector('progress'); b.disabled = true; if (bar) { bar.hidden = false; bar.value = 0; }
    try { const body = new FormData(f); body.set('notify', f.notifyBox.checked ? 'true' : 'false'); body.delete('notifyBox');
      await submitFormData(url, body, bar); toast(label + (f.notifyBox.checked ? '. SMS is being sent.' : '.')); f.reset(); load(); }
    catch (err) { toast(err.message, 'err'); }
    b.disabled = false; if (bar) bar.hidden = true;
  });
}
function submitFormData(url, body, bar) {
  return new Promise((ok, no) => {
    const x = new XMLHttpRequest(); x.open('POST', API + url); x.setRequestHeader('Authorization', 'Bearer ' + token());
    x.upload.onprogress = e => { if (bar && e.lengthComputable) bar.value = e.loaded / e.total * 100; };
    x.onload = () => { let j = {}; try { j = JSON.parse(x.responseText); } catch {} x.status < 300 ? ok(j) : no(new Error(j.error || 'Upload failed')); };
    x.onerror = () => no(new Error('Could not reach the server')); x.send(body);
  });
}
$('#sForm').addEventListener('submit', async e => {
  e.preventDefault();
  try { await api('/api/admin/students', { method: 'POST', auth: 1, json: { name: $('#sn').value, phone: $('#sp').value } }); e.target.reset(); toast('Student added'); load(); } catch (err) { toast(err.message, 'err'); }
});
view();
api('/api/info').then(i => { $('#maxMb').textContent = i.maxMb; }).catch(() => {});
