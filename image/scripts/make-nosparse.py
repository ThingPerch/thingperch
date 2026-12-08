#!/usr/bin/env python3
"""Copy a flashthing zip with the wic step switched to sparse=false.
The sparse pre-erase takes minutes on the device but flashthing-cli gives each USB command only 10 s ("Operation timed out"),
which wedges the device. Only meta.json changes; every other member is copied byte for byte.
usage: make-nosparse.py <in.zip> <out.zip>"""
import sys, json, zipfile, hashlib
src, dst = sys.argv[1], sys.argv[2]
zi = zipfile.ZipFile(src); zo = zipfile.ZipFile(dst, 'w'); n = 0
for info in zi.infolist():
    data = zi.read(info.filename)
    if info.filename == 'meta.json':
        m = json.loads(data)
        for st in m['steps']:
            if st['type'] == 'writeUserArea' and st['value'].get('sparse'):
                st['value']['sparse'] = False; n += 1
        m['description'] += ' [copy: sparse=false to avoid the long pre-erase that times out over USB]'
        data = json.dumps(m, separators=(',', ':')).encode()
    zo.writestr(info, data, compress_type=info.compress_type)
zo.close()
a, b = zipfile.ZipFile(src), zipfile.ZipFile(dst)
for name in a.namelist():
    same = hashlib.sha256(a.read(name)).digest() == hashlib.sha256(b.read(name)).digest()
    print(f"  {name:24} {'identico' if same else 'MODIFICATO'}")
print(f"passi modificati: {n}")
