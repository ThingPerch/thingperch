#!/usr/bin/env python3
"""After build.py and the SolidCraft export: braccio-completo.stl (the three parts side by side, as to be printed) and
prova-movimento.html (a self-contained 3D view with a slider that folds the arm). Run: python3 export.py"""
import base64, json, math, pathlib, struct
import importlib.util
HERE = pathlib.Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('b', HERE / 'build.py'); b = importlib.util.module_from_spec(spec); spec.loader.exec_module(b)

def load(path):
    raw = path.read_bytes()
    if raw[:5] == b'solid' and b'facet' in raw[:400]:
        v = [tuple(map(float, l.split()[1:4])) for l in raw.decode('ascii', 'ignore').splitlines() if l.strip().startswith('vertex')]
        return [v[i:i + 3] for i in range(0, len(v), 3)]
    n = struct.unpack_from('<I', raw, 80)[0]
    return [[struct.unpack_from('<3f', raw, 84 + i * 50 + 12 + 12 * k) for k in range(3)] for i in range(n)]

# ---- print plate: each part with its widest flat face down, 8 mm apart
turn_y_up = lambda p: (p[0], -p[2], p[1])        # the +y face of the model points up
placed, cursor = [], 0.0
turn_y_down = lambda p: (p[0], p[2], -p[1])      # the -y face of the model points up: the arm end lies on the bed
for name, turn in (('piastra', turn_y_up), ('braccio', turn_y_down), ('testa', lambda p: p)):
    tris = [[turn(p) for p in t] for t in load(HERE / (name + '.stl'))]
    lo = [min(p[i] for t in tris for p in t) for i in range(3)]; hi = [max(p[i] for t in tris for p in t) for i in range(3)]
    placed += [[(p[0] - lo[0] + cursor, p[1] - (lo[1] + hi[1]) / 2, p[2] - lo[2]) for p in t] for t in tris]
    cursor += hi[0] - lo[0] + 8
def normal(t):
    u = [t[1][i] - t[0][i] for i in range(3)]; v = [t[2][i] - t[0][i] for i in range(3)]
    n = (u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]); L = math.sqrt(sum(x * x for x in n)) or 1
    return [x / L for x in n]
with open(HERE / 'braccio-completo.stl', 'wb') as f:
    f.write(b'ThingPerch folding arm'.ljust(80, b'\0') + struct.pack('<I', len(placed)))
    for t in placed:
        f.write(struct.pack('<12fH', *normal(t), *t[0], *t[1], *t[2], 0))
size = [round(max(p[i] for t in placed for p in t) - min(p[i] for t in placed for p in t), 1) for i in range(3)]
print('braccio-completo.stl: triangoli', len(placed), 'ingombro', size)

# ---- movement viewer
cx, front = b.HX + b.ARM_L, b.END_Y
mesh = lambda tris: base64.b64encode(struct.pack('<%df' % (len(tris) * 9), *[c for t in tris for p in t for c in p])).decode()
head = [[(cx + p[0], front - p[2], p[1]) for p in t] for t in load(HERE / 'mesh' / 'testa.stl')]
data = {'piastra': mesh(load(HERE / 'mesh' / 'piastra.stl')), 'braccio': mesh(load(HERE / 'mesh' / 'braccio.stl')), 'testa': mesh(head),
        'hx': b.HX, 'hy': b.HY, 'lid': b.LID_T, 'cx': cx, 'face': b.SET_BACK + b.DEV_T, 'inward': b.inward(), 'w': b.DEV_W, 'h': b.DEV_H, 't': b.DEV_T}
(HERE / 'prova-movimento.html').write_text((HERE / 'viewer.html').read_text().replace('__DATA__', json.dumps(data)))
print('prova-movimento.html:', round((HERE / 'prova-movimento.html').stat().st_size / 1024), 'KB')
