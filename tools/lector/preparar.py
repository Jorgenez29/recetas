"""Prepara los datos del lector de fotos (carpeta ocr/) a partir de los modelos originales.

    python -m venv v && v/bin/pip install rapidocr==3.10.1 onnx onnxruntime wordfreq
    v/bin/python tools/lector/preparar.py

- Modelos PP-OCRv6 small (PaddleOCR, Apache-2.0), tal como vienen en el paquete rapidocr:
  al que lee se le dejan solo las letras del español (de 18.710 signos a ~120) y los pesos de
  los dos se guardan en 16 bits: de 31 MB a unos 11 MB sin perder acierto.
- Palabras: las más frecuentes del español (wordfreq, CC BY-SA 4.0) y, con más peso, las de cocina
  (cocina.txt y las que salen en tools/comprobar/datos/ingredientes-web.txt).
"""
import gzip
import re
from collections import Counter
from pathlib import Path

import numpy as np
import onnx
import rapidocr
from onnx import TensorProto, helper, numpy_helper
from wordfreq import top_n_list, zipf_frequency

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'ocr'
MODELS = Path(rapidocr.__file__).parent / 'models'
LETTERS = ("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789áéíóúüñçàèòêâôÁÉÍÓÚÜÑÇ"
           ".,;:()/%°º&+-–•*'\"!?¡¿½¼¾€=")


def half(graph):
    """Pesos en 16 bits; al cargar, el motor los vuelve a pasar a 32 una sola vez."""
    casts = []
    for init in list(graph.initializer):
        if init.data_type != TensorProto.FLOAT or int(np.prod(init.dims)) < 64:
            continue
        arr = numpy_helper.to_array(init).astype(np.float16)
        name = init.name
        graph.initializer.remove(init)
        graph.initializer.append(numpy_helper.from_array(arr, name + '.f16'))
        casts.append(helper.make_node('Cast', [name + '.f16'], [name], to=TensorProto.FLOAT))
    nodes = casts + list(graph.node)
    del graph.node[:]
    graph.node.extend(nodes)


def recognizer():
    m = onnx.load(MODELS / 'PP-OCRv6_rec_small.onnx')
    g = m.graph
    chars = next(p.value for p in m.metadata_props if p.key == 'character').split('\n')
    chars = ['', *chars, ' ']  # 0 = «nada»; el último, el espacio
    keep = [0] + [chars.index(c) for c in LETTERS if c in chars] + [len(chars) - 1]
    for init in list(g.initializer):
        if init.name in ('linear_8.w_0', 'linear_8.b_0'):
            arr = numpy_helper.to_array(init)[..., keep]
            name = init.name
            g.initializer.remove(init)
            g.initializer.append(numpy_helper.from_array(arr, name))
    out = g.output[0].type.tensor_type.shape.dim[2]
    out.Clear()
    out.dim_value = len(keep)
    del g.value_info[:]
    del m.metadata_props[:]
    half(g)
    onnx.save(m, OUT / 'leer.onnx')
    return ''.join(chars[k] for k in keep[1:])


def detector():
    m = onnx.load(MODELS / 'PP-OCRv6_det_small.onnx')
    del m.graph.value_info[:]
    half(m.graph)
    onnx.save(m, OUT / 'buscar.onnx')


def words():
    ok = re.compile(r'[a-záéíóúüñç]+')
    freq = {}
    for w in top_n_list('es', 60000):
        # Las de una o dos letras que no son palabras («d», «wl») solo estorban.
        if ok.fullmatch(w) and (len(w) > 2 or w in SHORT):
            freq[w] = zipf_frequency(w, 'es')
    web = Counter()
    for line in (ROOT / 'tools/comprobar/datos/ingredientes-web.txt').read_text('utf8').lower().splitlines():
        web.update(w for w in ok.findall(line) if len(w) > 2 or w in SHORT)
    for w, n in web.items():
        if n >= 3:
            freq[w] = max(freq.get(w, 0) + 1, 4.0)
    for w in (Path(__file__).parent / 'cocina.txt').read_text('utf8').split():
        freq[w] = max(freq.get(w, 0) + 1, 4.5)
    # Un renglón por nivel de frecuencia (décimas), de más a menos: «nivel palabra palabra…».
    levels = {}
    for w, f in freq.items():
        levels.setdefault(round(f * 10), []).append(w)
    text = '\n'.join(f'{k} ' + ' '.join(sorted(levels[k])) for k in sorted(levels, reverse=True))
    (OUT / 'palabras.txt').write_text(text, 'utf8')
    print(len(freq), 'palabras;', len(gzip.compress(text.encode())) // 1024, 'KB comprimido')


SHORT = set('a al y e o u de del el la lo le se si sí no en un su ya es da ml gr kg cl dl cm mg g l h ud tu te me mi ni'.split())

if __name__ == '__main__':
    detector()
    letters = recognizer()
    (OUT / 'letras.txt').write_text(letters, 'utf8')
    print(len(letters), 'letras:', letters)
    words()
