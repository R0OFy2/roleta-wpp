// Neve caindo ao fundo (leve: um canvas, ~70 flocos, pausa com a aba escondida).
const canvas = document.getElementById('neve');
const ctx = canvas.getContext('2d');
const reduzir = matchMedia('(prefers-reduced-motion: reduce)').matches;
let flocos = [];
let w;
let h;

function redimensionar() {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  w = innerWidth;
  h = innerHeight;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  canvas.style.width = w + 'px';
  canvas.style.height = h + 'px';
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const total = Math.round(Math.min(90, (w * h) / 12000));
  flocos = Array.from({ length: total }, () => novo(true));
}

function novo(qualquerAltura) {
  return {
    x: Math.random() * w,
    y: qualquerAltura ? Math.random() * h : -10,
    r: 1 + Math.random() * 2.6,
    v: 0.3 + Math.random() * 0.9,
    fase: Math.random() * Math.PI * 2,
  };
}

function quadro() {
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(255,255,255,.85)';
  for (const f of flocos) {
    f.y += f.v;
    f.fase += 0.01;
    f.x += Math.sin(f.fase) * 0.4;
    if (f.y > h + 10) Object.assign(f, novo(false));
    ctx.beginPath();
    ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
    ctx.fill();
  }
  requestAnimationFrame(quadro);
}

if (!reduzir) {
  redimensionar();
  addEventListener('resize', redimensionar);
  requestAnimationFrame(quadro);
}

/** Chuva de enfeites para comemorar o sorteio. */
export function comemorar() {
  if (reduzir) return;
  const enfeites = ['🎁', '🎄', '⭐', '❄️', '🔔', '🎅', '🦌', '🍪'];
  for (let i = 0; i < 40; i++) {
    const el = document.createElement('div');
    el.className = 'confete';
    el.textContent = enfeites[i % enfeites.length];
    el.style.left = Math.random() * 100 + 'vw';
    el.style.animationDuration = 2.5 + Math.random() * 2.5 + 's';
    el.style.animationDelay = Math.random() * 1.2 + 's';
    document.body.appendChild(el);
    el.addEventListener('animationend', () => el.remove());
  }
}
