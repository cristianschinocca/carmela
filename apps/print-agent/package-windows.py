"""Empaqueta la utilidad de prueba distribuida por el frontend."""
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

root = Path(__file__).resolve().parents[2]
source = root / "apps/print-agent/windows"
target = root / "apps/web/public/downloads/mistro-impresion-windows.zip"
target.parent.mkdir(parents=True, exist_ok=True)
with ZipFile(target, "w", ZIP_DEFLATED) as archive:
    for name in ("Abrir-Mistro.bat", "LEEME.txt", "Mistro-impresion.ps1"):
        archive.write(source / name, name)
