// Knowledge-network background: drifting nodes, mouse repel, and a pulse ring when something new arrives.
(() => {
  const c = $('#bg'), g = c.getContext('2d'), reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let W, H, P = [], rings = [], m = { x: -999, y: -999 };
  function size() {
    const r = devicePixelRatio || 1; W = c.clientWidth; H = c.clientHeight; c.width = W * r; c.height = H * r; g.setTransform(r, 0, 0, r, 0, 0);
    P = Array.from({ length: Math.min(90, Math.floor(W * H / 12000)) }, () => ({ x: Math.random() * W, y: Math.random() * H, vx: (Math.random() - .5) * .45, vy: (Math.random() - .5) * .45, r: 1.4 + Math.random() * 2.2, lit: 0 }));
  }
  addEventListener('resize', size);
  c.parentElement.addEventListener('mousemove', e => { const b = c.getBoundingClientRect(); m.x = e.clientX - b.left; m.y = e.clientY - b.top; });
  c.parentElement.addEventListener('mouseleave', () => m = { x: -999, y: -999 });
  size();
  (function frame() {
    g.clearRect(0, 0, W, H);
    P.forEach(p => {
      if (!reduce) { p.x += p.vx; p.y += p.vy; }
      if (p.x < 0 || p.x > W) p.vx *= -1; if (p.y < 0 || p.y > H) p.vy *= -1;
      const dx = p.x - m.x, dy = p.y - m.y, d = Math.hypot(dx, dy);
      if (d < 120 && !reduce) { p.x += dx / d * 1.6; p.y += dy / d * 1.6; }
      rings.forEach(r => { if (Math.abs(Math.hypot(p.x - r.x, p.y - r.y) - r.r) < 18) p.lit = 1; });
      p.lit *= .96;
    });
    for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) {
      const d = Math.hypot(P[i].x - P[j].x, P[i].y - P[j].y);
      if (d < 130) { g.strokeStyle = `rgba(190,200,255,${(1 - d / 130) * .35 + Math.max(P[i].lit, P[j].lit) * .4})`; g.lineWidth = 1; g.beginPath(); g.moveTo(P[i].x, P[i].y); g.lineTo(P[j].x, P[j].y); g.stroke(); }
    }
    P.forEach(p => { g.fillStyle = p.lit > .1 ? `rgba(255,179,64,${.5 + p.lit / 2})` : 'rgba(235,238,255,.85)'; g.beginPath(); g.arc(p.x, p.y, p.r + p.lit * 3, 0, 7); g.fill(); });
    rings.forEach(r => { r.r += 7; g.strokeStyle = `rgba(255,179,64,${Math.max(0, .7 - r.r / 700)})`; g.lineWidth = 3; g.beginPath(); g.arc(r.x, r.y, r.r, 0, 7); g.stroke(); });
    rings = rings.filter(r => r.r < 700);
    requestAnimationFrame(frame);
  })();
  window.pulse = () => rings.push({ x: W / 2, y: H / 2, r: 0 });
})();
