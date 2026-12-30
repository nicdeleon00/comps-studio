"""Check release layout, target, and presence of a signature before publishing."""
import hashlib
import plistlib
import struct
import sys
import zipfile
from pathlib import Path

path = Path(sys.argv[1])
app = 'Payload/Comps.app/'
with zipfile.ZipFile(path) as archive:
    names = archive.namelist()
    assert archive.testzip() is None
    assert len(names) == len(set(names))
    assert all(name == 'Payload/' or name.startswith(app) for name in names)
    assert all('..' not in name.split('/') for name in names)
    info = plistlib.loads(archive.read(app + 'Info.plist'))
    assert info['CFBundleIdentifier'] == 'com.comps.studio'
    assert info['CFBundleSupportedPlatforms'] == ['iPhoneOS']
    assert 'fetch' in info.get('UIBackgroundModes', []), 'Missing background refresh'
    assert 'com.comps.studio.restock' in info.get('BGTaskSchedulerPermittedIdentifiers', [])
    assert info['CFBundlePackageType'] == 'APPL'
    executable = app + info['CFBundleExecutable']
    assert archive.getinfo(executable).external_attr >> 16 & 0o111
    assert archive.getinfo(app + '_CodeSignature/CodeResources').file_size > 0
    binary = archive.read(executable)
    magic, cpu, _, kind, commands = struct.unpack_from('<5I', binary)
    assert (magic, cpu, kind) == (0xfeedfacf, 0x100000c, 2)
    cursor = 32
    signed = False
    for _ in range(commands):
        cmd, size = struct.unpack_from('<II', binary, cursor)
        assert size >= 8 and cursor + size <= len(binary)
        if cmd == 0x1d:
            start, length = struct.unpack_from('<II', binary, cursor + 8)
            assert start + length <= len(binary)
            assert struct.unpack_from('>I', binary, start)[0] == 0xfade0cc0
            signed = True
        cursor += size
    assert signed, 'Expected an existing signature for re-signing'
print(info['CFBundleIdentifier'], info['CFBundleShortVersionString'], path.stat().st_size,
      hashlib.sha256(path.read_bytes()).hexdigest())
