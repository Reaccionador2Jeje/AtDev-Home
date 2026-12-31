"""Build a single double-clickable Windows launcher from reviewable PS source."""
from pathlib import Path

root=Path(__file__).resolve().parents[1]
source=(root/'tools/windows-detector.ps1').read_text(encoding='ascii')
start, end=source.index('if($SelfTest){'),source.index('Add-Type -AssemblyName')
source=source[source.index('\n')+1:start]+source[end:]
command=' '.join(line.strip() for line in source.splitlines() if line.strip())
# A literal inline command, with no dynamic script evaluation or policy overrides.
assert all(c not in command for c in ('"', '%', '\r', '\n', '\x00'))
line='"%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -NoProfile -STA -Command "& { '+command+' }"'
assert len(line)<7900, len(line)
output=root/'public/downloads/atdev-home-windows.cmd'
output.write_bytes(('@echo off\r\nsetlocal DisableDelayedExpansion\r\n'+line+'\r\nif errorlevel 1 pause\r\n').encode('ascii'))
print(f'{output.name}: {len(line)} command characters')
