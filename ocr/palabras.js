/* =========================================================
 * De lo que «ve» el modelo a palabras en español.
 *
 * El modelo da, para cada trocito de renglón, la probabilidad de cada letra. En vez de quedarse
 * siempre con la más probable («wautequilla», «hariua»), aquí se busca la palabra del diccionario
 * que mejor encaja con esas probabilidades, teniendo en cuenta lo frecuente que es y las letras
 * que se confunden a mano (n/u, m/w, l/(…). Si lo escrito se ve claro y no está en el
 * diccionario (una marca, un nombre), se deja como está.
 * ========================================================= */

const LETTER = /[a-záéíóúüñçàèòêâô]/i;
/** Cómo se lee una letra (a la izquierda) cuando en realidad es otra, y cuánto cuesta creerlo. */
const CONFUSIONS = [
  ['u', 'n', 1.2], ['n', 'u', 2], ['w', 'm', 0.7], ['u', 'v', 2], ['v', 'u', 2.5], ['(', 'l', 0.7], ['h', 'n', 4],
  ['a', 'á', 1.5], ['e', 'é', 1.5], ['i', 'í', 1.5], ['o', 'ó', 1.5], ['u', 'ú', 1.5], ['n', 'ñ', 2], ['u', 'ñ', 3],
  ['e', 'a', 3], ['a', 'o', 3], ['o', 'a', 3], ['d', 'l', 3.5], ['z', 'c', 3.5], ['g', 'q', 3], ['q', 'g', 3], ['i', 't', 4], ['j', 'y', 3],
];
const FLOOR = -6; // ninguna letra es del todo imposible
const LM = 1.5; // peso de lo frecuente que es la palabra
const WORD = 2.5; // coste de cada palabra (para no partirlas de más)
const UNKNOWN = 14; // coste de una palabra que no está en el diccionario
const UNKNOWN_CHAR = 0.6;
const BEAM = 48;
// Renglón tan claro (letra impresa) que se deja como está: muy seguro, o seguro y con palabras conocidas.
const CLEAR = 0.985;
const CLEAR_KNOWN = 0.93;

const lse = (a, b) => (a === -Infinity ? b : b === -Infinity ? a : a > b ? a + Math.log1p(Math.exp(b - a)) : b + Math.log1p(Math.exp(a - b)));

/** Diccionario en forma de árbol: cada nodo es una letra, con la frecuencia de la palabra que acaba ahí. */
export class Lexicon {
  constructor(text) {
    const cap = 400000;
    this.ch = new Uint16Array(cap);
    this.child = new Int32Array(cap);
    this.next = new Int32Array(cap);
    this.freq = new Float32Array(cap); // de la palabra que termina aquí (0 = ninguna)
    this.best = new Float32Array(cap); // la mayor de las que cuelgan de aquí
    this.n = 1;
    for (const row of text.split('\n')) {
      const [level, ...words] = row.split(' ');
      const f = level / 10;
      for (const w of words) this.add(w, f);
    }
  }

  has(word) {
    let node = 0;
    for (const c of word) {
      let k = this.child[node];
      while (k && this.ch[k] !== c.charCodeAt(0)) k = this.next[k];
      if (!k) return false;
      node = k;
    }
    return this.freq[node] > 0;
  }

  add(word, f) {
    let node = 0;
    for (const c of word) {
      const code = c.charCodeAt(0);
      let k = this.child[node];
      while (k && this.ch[k] !== code) k = this.next[k];
      if (!k) {
        k = this.n++;
        this.ch[k] = code;
        this.next[k] = this.child[node];
        this.child[node] = k;
      }
      node = k;
      if (f > this.best[node]) this.best[node] = f;
    }
    this.freq[node] = f;
  }
}

export class WordReader {
  /** `letters`: los signos del modelo, en orden (el 0 es «nada» y no está en la lista). */
  constructor(letters, lexicon) {
    this.lex = lexicon;
    this.chars = ['', ...letters];
    this.size = this.chars.length;
    this.space = this.chars.lastIndexOf(' ');
    const at = (c) => this.chars.indexOf(c);
    // Cada letra minúscula, con todo lo que cuenta como ella: [índice en el modelo, coste].
    this.sources = new Map();
    for (const c of this.chars) {
      if (!c || !LETTER.test(c) || c !== c.toLowerCase()) continue;
      const list = [[at(c), 0]];
      const up = at(c.toUpperCase());
      if (up > 0 && c.toUpperCase() !== c) list.push([up, 0]);
      for (const [seen, real, cost] of CONFUSIONS) {
        if (real !== c) continue;
        list.push([at(seen), cost]);
        if (/[aeioun]/.test(seen) && /[áéíóúñ]/.test(real)) list.push([at(seen.toUpperCase()), cost]);
      }
      this.sources.set(c.charCodeAt(0), list.filter(([k]) => k > 0));
    }
  }

  /** Lo que se lee sin diccionario: [{ c, t, p }], cada signo con el momento en que sale y su probabilidad. */
  greedy(p, T) {
    const out = [];
    let last = 0;
    for (let t = 0; t < T; t++) {
      let k = 0;
      for (let j = 1, o = t * this.size; j < this.size; j++) if (p[o + j] > p[o + k]) k = j;
      if (k && k !== last) out.push({ c: this.chars[k], t, p: p[t * this.size + k] });
      last = k;
    }
    return out;
  }

  /** Lee un renglón: `p` son las probabilidades (T × signos). */
  line(p, T) {
    const seq = this.greedy(p, T);
    if (!seq.length) return '';
    const plain = seq.map((x) => x.c).join('');
    const sure = seq.reduce((sum, x) => sum + x.p, 0) / seq.length;
    if (sure >= CLEAR || (sure >= CLEAR_KNOWN && (plain.toLowerCase().match(/[a-záéíóúüñç]{2,}/g) || []).every((w) => this.lex.has(w)))) return tidy(plain);
    const fixed = this.fixedMarks(plain);
    let out = '';
    let start = 0; // primer signo del tramo de letras que se está juntando
    const flush = (end) => {
      if (end <= start) return;
      const part = plain.slice(start, end);
      if (!LETTER.test(part)) { out += part; return; }
      const t0 = start ? seq[start - 1].t + 1 : 0;
      const t1 = end < seq.length ? seq[end].t : T;
      const lead = /^ /.test(part) ? ' ' : '';
      const tail = / $/.test(part) ? ' ' : '';
      const words = this.words(p, t0, t1) || part.trim();
      out += lead + matchCase(words, part.trim()) + tail;
    };
    for (let i = 0; i <= seq.length; i++) {
      if (i < seq.length && fixed[i] === null) continue;
      flush(i);
      if (i < seq.length) out += fixed[i];
      start = i + 1;
    }
    return tidy(out);
  }

  /** Números y signos, que no pasan por el diccionario (null = letra o espacio). */
  fixedMarks(plain) {
    const fixed = [...plain].map((c, i) => {
      if (c === ' ' || LETTER.test(c)) return null;
      if (c === '(' && !plain.includes(')', i) && LETTER.test(plain[i + 1] || '')) return null; // una ele: «(a leche»
      return c;
    });
    // «soo gr», «l25 ml»: números escritos a mano que parecen letras.
    const re = /(^|[\s-])([sSoOlI\d]{1,4})(?=\s*(?:gr?s?|ml|kg|cl|dl)\b)/g;
    for (let m; (m = re.exec(plain));) {
      const from = m.index + m[1].length;
      if (!/[\doOsS]/.test(m[2])) continue;
      [...m[2]].forEach((c, k) => { fixed[from + k] = ({ s: '5', S: '5', o: '0', O: '0', l: '1', I: '1' })[c] || c; });
    }
    return fixed;
  }

  /** La mejor serie de palabras para el tramo [t0, t1). */
  words(p, t0, t1) {
    const { lex, size, space } = this;
    const codes = [...this.sources.keys()];
    const score = new Float64Array(65536);
    // Una hipótesis: nodo del árbol (-1 = palabra desconocida), palabras ya cerradas y letras de la actual.
    let beam = [{ key: '0|', node: 0, done: '', cur: '', last: 0, lm: 0, pb: 0, pn: -Infinity }];
    const look = (node) => LM * (lex.best[node] - 7.5);

    for (let t = t0; t < t1; t++) {
      const o = t * size;
      const blank = Math.max(FLOOR, Math.log(p[o] + 1e-9));
      const sp = Math.max(-6, Math.log(p[o + space] + 1e-9));
      for (const code of codes) {
        let s = FLOOR;
        for (const [k, cost] of this.sources.get(code)) { const v = Math.log(p[o + k] + 1e-9) - cost; if (v > s) s = v; }
        score[code] = s;
      }
      const next = new Map();
      const put = (key, make, pb, pn) => {
        let h = next.get(key);
        if (!h) { h = make(); h.key = key; h.pb = -Infinity; h.pn = -Infinity; next.set(key, h); }
        h.pb = lse(h.pb, pb);
        h.pn = lse(h.pn, pn);
      };
      for (const h of beam) {
        const all = lse(h.pb, h.pn);
        const same = h.last === 32 ? sp : h.last ? score[h.last] : -Infinity;
        put(h.key, () => ({ ...h }), all + blank, h.pn + same);
        const from = (code) => (code === h.last ? h.pb : all);
        // Seguir la palabra por el árbol…
        if (h.node >= 0) {
          for (let k = lex.child[h.node]; k; k = lex.next[k]) {
            const code = lex.ch[k];
            const s = score[code];
            if (s <= FLOOR && h.cur.length < 1) continue;
            const cur = h.cur + String.fromCharCode(code);
            const base = h.cur ? h.lm - look(h.node) : h.lm - WORD;
            put(`${k}|${h.done}`, () => ({ node: k, done: h.done, cur, last: code, lm: base + look(k) }), -Infinity, from(code) + s);
          }
        }
        // …o copiar las letras tal cual, si no es una palabra conocida…
        if (h.node === -1 || !h.cur) {
          for (const code of codes) {
            const s = Math.log(Math.max(p[o + this.sources.get(code)[0][0]], this.upper(p, o, code)) + 1e-9);
            if (s < -2.5) continue;
            const cur = h.cur + String.fromCharCode(code);
            put(`?${cur}|${h.done}`, () => ({ node: -1, done: h.done, cur, last: code, lm: h.lm - UNKNOWN_CHAR - (h.cur ? 0 : UNKNOWN) }), -Infinity, from(code) + s);
          }
        }
        // …o cerrarla con un espacio.
        if (h.cur && (h.node === -1 || lex.freq[h.node])) {
          const done = `${h.done}${h.cur} `;
          const lm = h.node === -1 ? h.lm : h.lm - look(h.node) + LM * (lex.freq[h.node] - 7.5);
          put(`0|${done}`, () => ({ node: 0, done, cur: '', last: 32, lm }), -Infinity, all + sp);
        }
      }
      beam = [...next.values()];
      for (const h of beam) h.total = lse(h.pb, h.pn) + h.lm;
      beam.sort((a, b) => b.total - a.total);
      if (beam.length > BEAM) beam.length = BEAM;
    }
    let best = null;
    for (const h of beam) {
      if (h.node > 0 && !lex.freq[h.node]) continue;
      const end = h.node > 0 ? h.total - look(h.node) + LM * (lex.freq[h.node] - 7.5) : h.total;
      if (!best || end > best.end) best = { end, text: (h.done + h.cur).trim() };
    }
    return best && best.text;
  }

  upper(p, o, code) {
    const src = this.sources.get(code)[1];
    return src && src[1] === 0 ? p[o + src[0]] : 0;
  }
}

/** Pone las mayúsculas como se veían: todo en mayúsculas o solo la primera de una palabra. */
function matchCase(words, seen) {
  const ups = (seen.match(/[A-ZÁÉÍÓÚÜÑ]/g) || []).length;
  const lows = (seen.match(/[a-záéíóúüñ]/g) || []).length;
  if (ups > 2 && ups > lows) return words.toUpperCase();
  const a = words.split(' ');
  const b = seen.split(' ');
  return a.map((w, i) => {
    // Con el mismo número de palabras se comparan una a una; si no, solo la primera.
    const s = a.length === b.length ? b[i] : i ? '' : b[0];
    return /^[A-ZÁÉÍÓÚÜÑ]/.test(s) && (i === 0 || s.length > 1) ? w.charAt(0).toUpperCase() + w.slice(1) : w;
  }).join(' ');
}

function tidy(line) {
  return line
    .replace(/^\s*[-–•*]\s*/, '- ')
    .replace(/([,;:.!?])(?=[a-záéíóúñ]{2})/gi, '$1 ')
    .replace(/(\d\s*)(?:mil|wil|wl|ul)(?=\.|\s+de\b)/g, '$1ml') // «250 ml.» a mano
    .replace(/(\d)(?=(?:gr?|ml|kg|cl|dl|minutos?|min|huevos?)\b)/gi, '$1 ')
    .replace(/\s+([,;:.!?)])/g, '$1')
    .replace(/\bpoco a?poco\b/gi, 'poco a poco')
    .replace(/\s+/g, ' ')
    .trim();
}
