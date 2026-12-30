/* =========================================================
 * Dónde está el texto: del mapa que da el modelo a renglones ordenados.
 * ========================================================= */

/** Rectángulo (inclinado) más pequeño que contiene los puntos: { cx, cy, w, h, a }, con `a` el ángulo del renglón. */
function minRect(points) {
  const hull = convexHull(points);
  let best = null;
  for (let i = 0; i < hull.length; i++) {
    const [x0, y0] = hull[i], [x1, y1] = hull[(i + 1) % hull.length];
    const a = Math.atan2(y1 - y0, x1 - x0), c = Math.cos(a), s = Math.sin(a);
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const [x, y] of hull) {
      const u = x * c + y * s, v = y * c - x * s;
      if (u < u0) u0 = u; if (u > u1) u1 = u;
      if (v < v0) v0 = v; if (v > v1) v1 = v;
    }
    const area = (u1 - u0) * (v1 - v0);
    if (!best || area < best.area) {
      const u = (u0 + u1) / 2, v = (v0 + v1) / 2;
      best = { area, cx: u * c - v * s, cy: u * s + v * c, w: u1 - u0, h: v1 - v0, a };
    }
  }
  if (!best) return null;
  // El renglón va de izquierda a derecha: el ángulo se deja entre -45° y 45°.
  let { a, w, h } = best;
  while (a > Math.PI / 4) { a -= Math.PI / 2; [w, h] = [h, w]; }
  while (a < -Math.PI / 4) { a += Math.PI / 2; [w, h] = [h, w]; }
  return { cx: best.cx, cy: best.cy, w, h, a };
}

function convexHull(pts) {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list) => {
    const out = [];
    for (const q of list) {
      while (out.length > 1 && cross(out[out.length - 2], out[out.length - 1], q) <= 0) out.pop();
      out.push(q);
    }
    out.pop();
    return out;
  };
  return [...half(p), ...half(p.reverse())];
}

/** Las manchas de texto del mapa (W × H, de 0 a 1), como rectángulos en ese mismo tamaño. */
export function findBoxes(map, W, H, { thresh = 0.3, boxThresh = 0.5, grow = 1.6 } = {}) {
  const seen = new Uint8Array(W * H);
  const stack = new Int32Array(W * H);
  const boxes = [];
  for (let i = 0; i < map.length; i++) {
    if (seen[i] || map[i] <= thresh) continue;
    let n = 0, count = 0, sum = 0;
    const edge = new Map(); // por fila, el primero y el último: basta para el contorno
    stack[n++] = i;
    seen[i] = 1;
    while (n) {
      const k = stack[--n], x = k % W, y = (k / W) | 0;
      count++;
      sum += map[k];
      const e = edge.get(y);
      if (!e) edge.set(y, [x, x]);
      else { if (x < e[0]) e[0] = x; if (x > e[1]) e[1] = x; }
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
          const q = yy * W + xx;
          if (!seen[q] && map[q] > thresh) { seen[q] = 1; stack[n++] = q; }
        }
      }
    }
    if (count < 12 || sum / count < boxThresh) continue;
    const pts = [];
    for (const [y, [a, b]] of edge) pts.push([a, y], [b + 1, y], [a, y + 1], [b + 1, y + 1]);
    const r = minRect(pts);
    if (!r || Math.min(r.w, r.h) < 3) continue;
    const d = (r.w * r.h * grow) / (2 * (r.w + r.h));
    boxes.push({ ...r, w: r.w + 2 * d, h: r.h + 2 * d });
  }
  return boxes;
}

const left = (b) => b.cx - b.w / 2;
const right = (b) => b.cx + b.w / 2;
const median = (list) => list.slice().sort((a, b) => a - b)[list.length >> 1] || 0;

/**
 * Ordena los trozos como se leen. Devuelve bloques de renglones; cada renglón, sus trozos de
 * izquierda a derecha. Si hay dos columnas (ingredientes a un lado y pasos al otro), va una detrás de otra.
 */
export function layout(boxes) {
  if (!boxes.length) return [];
  // Se endereza la página con la inclinación más habitual, para comparar alturas.
  const tilt = median(boxes.filter((b) => b.w > b.h * 3).map((b) => b.a));
  const c = Math.cos(tilt), s = Math.sin(tilt);
  const flat = boxes.map((b) => ({ ...b, cx: b.cx * c + b.cy * s, cy: b.cy * c - b.cx * s, box: b }));
  return cut(flat).map((group) => rows(group).map((r) => ({ y: r.y, h: r.h, boxes: r.items.map((x) => x.box) })));
}

function rows(items) {
  const out = [];
  for (const b of items.slice().sort((p, q) => p.cy - q.cy)) {
    const r = out.find((x) => Math.abs(x.y - b.cy) < Math.min(x.h, b.h) * 0.45);
    if (r) r.items.push(b);
    else out.push({ y: b.cy, h: b.h, items: [b] });
  }
  for (const r of out) r.items.sort((p, q) => left(p) - left(q));
  return out;
}

/** Parte la página por los huecos: primero en columnas; si no hay, por el hueco horizontal que deja columnas. */
function cut(items) {
  const h = median(items.map((b) => b.h));
  const column = splitX(items, h);
  if (column) return column.flatMap(cut);
  // Un título de lado a lado encima de dos columnas: se separa y se prueba con el resto.
  const rs = rows(items);
  for (let i = 1; i < Math.min(rs.length - 2, 8); i++) {
    const top = rs.slice(0, i).flatMap((r) => r.items), rest = rs.slice(i).flatMap((r) => r.items);
    const cols = splitX(rest, h);
    if (cols) return [top, ...cols.flatMap(cut)];
  }
  return [items];
}

function splitX(items, h) {
  const list = items.slice().sort((p, q) => left(p) - left(q));
  let reach = -Infinity;
  for (let i = 0; i < list.length; i++) {
    if (i && left(list[i]) - reach > h * 0.6) {
      const a = list.slice(0, i), b = list.slice(i);
      // Columnas de verdad: varios renglones a cada lado y no simples números o viñetas sueltas.
      const real = (g) => rows(g).length >= 3 && median(g.map((x) => x.w)) > h * 3;
      if (real(a) && real(b)) return [a, b];
    }
    reach = Math.max(reach, right(list[i]));
  }
  return null;
}
