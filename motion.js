'use strict';

/* =========================================================
 * Movimiento y efectos. Solo es presentación: la app hace lo mismo sin él.
 * - Solo se animan transform y opacity: es lo que el iPhone mueve con la gráfica, sin tirones.
 * - Con «Reducir movimiento» activado en el iPhone no se anima nada.
 * ========================================================= */

const motionOff = matchMedia('(prefers-reduced-motion: reduce)');
const motionOk = () => !motionOff.matches;

/** La curva de las animaciones de iOS: arranca rápido y frena suave. */
const EASE = 'cubic-bezier(.32,.72,0,1)';
const PAGE_MS = 460;

/** Anima un elemento y devuelve una promesa que se cumple al acabar (al momento si no hay movimiento). */
function animate(el, frames, opts = {}) {
  if (!el || !motionOk() || !el.animate) return Promise.resolve();
  const o = { duration: PAGE_MS, easing: EASE, ...opts };
  const a = el.animate(frames, o);
  // Seguro: si el navegador no avisa del final (p. ej. la app pasa a segundo plano a mitad),
  // se da por terminada a su hora para que nada se quede a medias.
  const limit = new Promise((resolve) => setTimeout(() => {
    try { if (a.playState !== 'finished') a.finish(); } catch { /* ya no existe */ }
    resolve();
  }, (o.delay || 0) + o.duration + 120));
  return Promise.race([a.finished.catch(() => {}), limit]).then(() => a);
}

/* ---------- Transiciones entre pantallas ---------- */

const Transitions = {
  /** Pantalla nueva que entra desde la derecha; la de debajo se desplaza un poco a la izquierda. */
  push(page, under) {
    animate(under, [{ transform: 'translateX(0)' }, { transform: 'translateX(-28%)' }]);
    return animate(page, [{ transform: 'translateX(100%)' }, { transform: 'translateX(0)' }]);
  },
  /** Vuelta atrás: la de arriba sale por la derecha y la de debajo vuelve a su sitio. */
  pop(page, under) {
    animate(under, [{ transform: 'translateX(-28%)' }, { transform: 'translateX(0)' }]);
    return animate(page, [{ transform: 'translateX(0)' }, { transform: 'translateX(100%)' }]);
  },
  /** Hoja que sube desde abajo (formulario). La de debajo se encoge, como en iOS. */
  sheetIn(page, under) {
    under?.classList.add('behind');
    return animate(page, [{ transform: 'translateY(100%)' }, { transform: 'translateY(0)' }], { duration: 520 });
  },
  sheetOut(page, under) {
    under?.classList.remove('behind');
    return animate(page, [{ transform: 'translateY(0)' }, { transform: 'translateY(100%)' }], { duration: 400 });
  },
  /** Cambio de pestaña: la nueva aparece encima con un fundido corto. */
  fade(page) {
    return animate(page, [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'ease-out' });
  },
};

/* ---------- Deslizar desde el borde izquierdo para volver ---------- */

/**
 * Sigue el dedo como en iOS. Si se suelta pasado un tercio (o con un gesto rápido), la pantalla termina
 * de salir y se llama a commit(); si no, vuelve a su sitio.
 */
function enableSwipeBack(page, getUnder, commit) {
  const EDGE = 28;
  let startX = 0, startY = 0, lastX = 0, lastT = 0, speed = 0, dx = 0;
  let state = 'idle'; // idle | maybe | drag
  let under = null;

  page.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    const left = page.getBoundingClientRect().left;
    if (t.clientX - left > EDGE) return;
    state = 'maybe';
    startX = lastX = t.clientX; startY = t.clientY; lastT = performance.now(); dx = 0; speed = 0;
  }, { passive: true });

  page.addEventListener('touchmove', (e) => {
    if (state === 'idle') return;
    const t = e.touches[0];
    const mx = t.clientX - startX, my = t.clientY - startY;
    if (state === 'maybe') {
      if (Math.abs(my) > 10 && Math.abs(my) > Math.abs(mx)) { state = 'idle'; return; }
      if (mx < 10) return;
      state = 'drag';
      under = getUnder();
      page.classList.add('dragging');
    }
    e.preventDefault();
    const now = performance.now();
    speed = (t.clientX - lastX) / Math.max(1, now - lastT);
    lastX = t.clientX; lastT = now;
    dx = Math.max(0, mx);
    const w = page.offsetWidth;
    page.style.transform = `translateX(${dx}px)`;
    if (under) under.style.transform = `translateX(${-28 + (dx / w) * 28}%)`;
  }, { passive: false });

  const end = () => {
    if (state !== 'drag') { state = 'idle'; return; }
    state = 'idle';
    page.classList.remove('dragging');
    const w = page.offsetWidth;
    const done = dx > w * 0.33 || speed > 0.45;
    const from = `translateX(${dx}px)`;
    const ms = 300;
    page.style.transform = '';
    if (under) under.style.transform = '';
    if (done) {
      if (under) animate(under, [{ transform: `translateX(${-28 + (dx / w) * 28}%)` }, { transform: 'none' }], { duration: ms });
      animate(page, [{ transform: from }, { transform: 'translateX(100%)' }], { duration: ms, fill: 'forwards' }).then(() => commit());
    } else {
      if (under) animate(under, [{ transform: `translateX(${-28 + (dx / w) * 28}%)` }, { transform: 'translateX(-28%)' }], { duration: ms });
      animate(page, [{ transform: from }, { transform: 'none' }], { duration: ms });
    }
  };
  page.addEventListener('touchend', end);
  page.addEventListener('touchcancel', end);
}

/* ---------- Vibración al tocar ---------- */

const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.userAgent.includes('Mac') && navigator.maxTouchPoints > 1);

/**
 * Un toque suave de vibración. Safari no tiene una función para vibrar, pero un interruptor (switch)
 * nativo sí vibra al cambiar: se pulsa uno invisible. Solo funciona dentro de un toque del usuario.
 */
function haptic() {
  try {
    if (navigator.vibrate) { navigator.vibrate(8); return; }
    if (!isIOS) return;
    const label = document.createElement('label');
    label.setAttribute('aria-hidden', 'true');
    label.style.display = 'none';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.setAttribute('switch', '');
    label.append(input);
    document.head.append(label);
    label.click();
    label.remove();
  } catch { /* sin vibración */ }
}

/* ---------- Pequeños efectos ---------- */

/** Rebote al pulsar (el corazón, por ejemplo). */
function pop(el) {
  animate(el, [{ transform: 'scale(1)' }, { transform: 'scale(1.35)' }, { transform: 'scale(.9)' }, { transform: 'scale(1)' }], { duration: 420, easing: 'ease-out' });
}

/** Unas chispas que salen de un punto (al marcar como favorita). */
function sparkle(el, color = '#e0452e') {
  if (!motionOk()) return;
  const host = el.closest('.page') || document.body;
  const r = el.getBoundingClientRect(), h = host.getBoundingClientRect();
  const cx = r.left - h.left + r.width / 2, cy = r.top - h.top + r.height / 2;
  for (let i = 0; i < 8; i++) {
    const dot = document.createElement('i');
    dot.className = 'spark';
    dot.style.cssText = `left:${cx}px;top:${cy}px;background:${color}`;
    host.append(dot);
    const ang = (i / 8) * Math.PI * 2, dist = 22 + Math.random() * 8;
    animate(dot, [
      { transform: 'translate(-50%,-50%) scale(1)', opacity: 1 },
      { transform: `translate(calc(-50% + ${Math.cos(ang) * dist}px), calc(-50% + ${Math.sin(ang) * dist}px)) scale(.2)`, opacity: 0 },
    ], { duration: 520, easing: 'cubic-bezier(.2,.8,.3,1)' }).then(() => dot.remove());
  }
}

/** Cambia un número con un pequeño giro hacia arriba o hacia abajo. */
function flipNumber(el, text, dir) {
  el.textContent = text;
  animate(el, [
    { transform: `translateY(${dir > 0 ? 60 : -60}%)`, opacity: 0 },
    { transform: 'none', opacity: 1 },
  ], { duration: 260, easing: 'cubic-bezier(.2,.9,.3,1.2)' });
}

/** Sacudida de "no" (por ejemplo, guardar sin nombre). */
function shake(el) {
  animate(el, [0, -8, 7, -5, 3, 0].map((x) => ({ transform: `translateX(${x}px)` })), { duration: 380, easing: 'ease-out' });
}

/** Confeti para celebrar que se ha terminado una receta. */
function confetti(host) {
  if (!motionOk()) return;
  const colors = ['#3f8f4f', '#7cc68a', '#f2b84b', '#e0743d', '#e05a7a', '#6eaed0'];
  const w = host.offsetWidth, h = host.offsetHeight;
  for (let i = 0; i < 90; i++) {
    const p = document.createElement('i');
    p.className = 'confetti';
    const size = 6 + Math.random() * 6;
    p.style.cssText = `left:${w / 2}px;top:${h * 0.62}px;width:${size}px;height:${size * (Math.random() < 0.5 ? 1 : 0.45)}px;background:${colors[i % colors.length]};border-radius:${Math.random() < 0.3 ? '50%' : '2px'}`;
    host.append(p);
    const ang = -Math.PI / 2 + (Math.random() - 0.5) * 2.1;
    const v = 260 + Math.random() * 320;
    const x1 = Math.cos(ang) * v, y1 = Math.sin(ang) * v;
    const rot = (Math.random() - 0.5) * 1080;
    animate(p, [
      { transform: 'translate(0,0) rotate(0)', opacity: 1 },
      { transform: `translate(${x1 * 0.8}px, ${y1}px) rotate(${rot / 2}deg)`, opacity: 1, offset: 0.45 },
      { transform: `translate(${x1}px, ${y1 + h * 0.75}px) rotate(${rot}deg)`, opacity: 0 },
    ], { duration: 1600 + Math.random() * 900, easing: 'cubic-bezier(.15,.6,.4,1)' }).then(() => p.remove());
  }
  // Y algo de comida volando entre el confeti.
  const food = ['🍅', '🥕', '🧀', '🥖', '🍋', '🌶️', '🥑', '🍓', '🧁', '🍪'];
  for (let i = 0; i < 16; i++) {
    const f = document.createElement('i');
    f.className = 'confetti-emoji';
    f.textContent = food[i % food.length];
    f.style.cssText = `left:${w / 2}px;top:${h * 0.62}px`;
    host.append(f);
    const ang = -Math.PI / 2 + (Math.random() - 0.5) * 1.8;
    const v = 240 + Math.random() * 300;
    const x1 = Math.cos(ang) * v, y1 = Math.sin(ang) * v;
    const rot = (Math.random() - 0.5) * 720;
    animate(f, [
      { transform: 'translate(-50%,-50%) scale(.4) rotate(0)', opacity: 0 },
      { transform: `translate(calc(-50% + ${x1 * 0.8}px), calc(-50% + ${y1}px)) scale(1) rotate(${rot / 2}deg)`, opacity: 1, offset: 0.45 },
      { transform: `translate(calc(-50% + ${x1}px), calc(-50% + ${y1 + h * 0.75}px)) scale(.9) rotate(${rot}deg)`, opacity: 0 },
    ], { duration: 1900 + Math.random() * 800, easing: 'cubic-bezier(.15,.6,.4,1)' }).then(() => f.remove());
  }
}

/** Entrada escalonada de una lista de elementos (las tarjetas, por ejemplo). */
function stagger(nodes, step = 35, max = 12) {
  if (!motionOk()) return;
  [...nodes].forEach((n, i) => {
    animate(n, [{ opacity: 0, transform: 'translateY(14px) scale(.98)' }, { opacity: 1, transform: 'none' }], {
      duration: 420, delay: Math.min(i, max) * step, fill: 'backwards',
    });
  });
}
