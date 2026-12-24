let feed = { materials: [], events: [] }, es = null;
const recent = d => Date.now() - new Date(d) < 3 * 864e5;
const fileHref = m => m.fileId ? `${API}/api/files/${m.fileId}${getCode() ? '?code=' + encodeURIComponent(getCode()) : ''}` : m.link;

function renderMaterials() {
  const q = $('#q').value.toLowerCase(), sel = $('#cat'), c = sel.value;
  const cats = [...new Set(feed.materials.map(m => m.category))].sort();
  sel.innerHTML = '<option value="">All topics</option>' + cats.map(x => `<option>${esc(x)}</option>`).join(''); sel.value = c;
  const list = feed.materials.filter(m => (!c || m.category === c) && (m.title + ' ' + m.description).toLowerCase().includes(q));
  $('#mats').innerHTML = list.length ? list.map(m => {
    const ext = (m.fileName ? m.fileName.split('.').pop() : 'link').toUpperCase().slice(0, 4);
    return `<article class="mat"><div class="ext">${esc(ext)}</div><div class="body"><h3>${esc(m.title)} ${recent(m.createdAt) ? '<span class="new">NEW</span>' : ''}</h3>
      <p>${esc(m.description)}</p><div class="meta"><span class="chip">${esc(m.category)}</span><span>${fmtDate(m.createdAt)}</span>${m.size ? `<span>${fmtSize(m.size)}</span>` : ''}</div></div>
      <a class="btn small" href="${esc(fileHref(m))}" ${m.fileId ? 'download' : 'target="_blank" rel="noopener"'}>${m.fileId ? 'Download' : 'Open link'}</a></article>`;
  }).join('') : '<p class="note">Nothing here yet. New material appears instantly when it is uploaded.</p>';
}
function renderEvents() {
  const now = Date.now(), ev = [...feed.events].sort((a, b) => new Date(a.when) - new Date(b.when));
  const up = ev.filter(e => new Date(e.when) >= now), past = ev.filter(e => new Date(e.when) < now).reverse().slice(0, 5);
  const row = (e, old) => { const d = new Date(e.when); return `<li class="ev ${old ? 'past' : ''}"><div class="day"><b>${d.getDate()}</b>${d.toLocaleString('en-IN', { month: 'short' })}</div>
    <div><h3>${esc(e.title)} <span class="pill ${e.kind}">${e.kind}</span></h3><p>${d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}${e.venue ? ' · ' + esc(e.venue) : ''}</p><p>${esc(e.description)}</p></div></li>`; };
  $('#evs').innerHTML = (up.length ? up.map(e => row(e)).join('') : '<li class="note">No upcoming events right now.</li>') + past.map(e => row(e, 1)).join('');
  return up.length;
}
function render() {
  renderMaterials(); const up = renderEvents();
  countUp($('#sMat'), feed.materials.length); countUp($('#sEv'), feed.events.length); countUp($('#sUp'), up);
}

function connect() {
  if (es) return;
  es = new EventSource(`${API}/api/stream${getCode() ? '?code=' + encodeURIComponent(getCode()) : ''}`);
  es.addEventListener('material', e => { const m = JSON.parse(e.data); if (feed.materials.some(x => x._id === m._id)) return; feed.materials.unshift(m); render(); window.pulse(); toast('New material: ' + m.title); });
  es.addEventListener('event', e => { const v = JSON.parse(e.data); if (feed.events.some(x => x._id === v._id)) return; feed.events.push(v); render(); window.pulse(); toast(`New ${v.kind}: ${v.title}`); });
  es.addEventListener('removed', e => { const { id } = JSON.parse(e.data); feed.materials = feed.materials.filter(x => x._id !== id); feed.events = feed.events.filter(x => x._id !== id); render(); });
}
async function load() {
  try { feed = await api('/api/feed'); render(); connect(); }
  catch (e) { if (e.status === 401) { $('#gate').showModal(); } else toast('Could not reach the server', 'err'); }
}
$('#gateForm').addEventListener('submit', e => { e.preventDefault(); localStorage.setItem('classCode', $('#code').value.trim()); $('#gate').close(); load(); });
['#q', '#cat'].forEach(s => $(s).addEventListener('input', renderMaterials));

$('#join').addEventListener('submit', async e => {
  e.preventDefault(); const b = e.submitter, msg = $('#joinMsg'); b.disabled = true; msg.className = 'note'; msg.textContent = 'Saving…';
  try { await api('/api/students', { method: 'POST', json: { name: $('#jn').value, phone: $('#jp').value } }); msg.className = 'note ok'; msg.textContent = 'You are in. You will get an SMS for every new material or event.'; e.target.reset(); }
  catch (err) { msg.className = 'note err'; msg.textContent = err.message; }
  b.disabled = false;
});

api('/api/info').then(i => { document.title = i.course; $('#course').textContent = i.course; load(); }).catch(() => toast('Could not reach the server', 'err'));
