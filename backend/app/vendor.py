"""Auslieferung von `/vendor/*.js` (BH-16, 03.12.2026).

Dort liegt opencv.js 5.1.0 für die Eckenerkennung im Browser (15,9 MB, gepackt
~4,5 MB; Vite kopiert `frontend/public/vendor/` nach `dist/vendor/`). BrickHub hat
keine allgemeine Kompression — darum packt dieser Weg die Datei EINMAL beim
ersten Abruf mit gzip und hält das Ergebnis im Speicher. Der Dateiname trägt die
Version, also darf der Browser ein Jahr lang cachen (`immutable`); eine neue
Version bekommt einen neuen Namen.

Brotli bewusst nicht: bräuchte ein neues Paket, gzip spart schon ~70 %.
Einzelheiten: docs/cover-eckenerkennung.md.
"""
import gzip
import re
import threading
from pathlib import Path

from fastapi import HTTPException
from fastapi.responses import FileResponse, Response

# Nur einfache Dateinamen — kein Pfad, kein Verzeichniswechsel.
_NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*\.js$")
CACHE_KOPF = "public, max-age=31536000, immutable"

_gepackt: dict[Path, bytes] = {}
_sperre = threading.Lock()


def _gzip(datei: Path) -> bytes:
    with _sperre:
        if datei not in _gepackt:
            # Stufe 6: ~1 s für 15,9 MB, einmal je Prozess; 9 spart kaum mehr.
            _gepackt[datei] = gzip.compress(datei.read_bytes(), compresslevel=6, mtime=0)
        return _gepackt[datei]


def vendor_antwort(verzeichnis: Path, name: str, accept_encoding: str | None):
    """Antwort für `/vendor/<name>` aus `verzeichnis` — gepackt, wenn der Browser gzip kann."""
    if not _NAME.match(name):
        raise HTTPException(status_code=404)
    datei = verzeichnis / name
    if not datei.is_file():
        raise HTTPException(status_code=404)
    kopf = {"Cache-Control": CACHE_KOPF, "Vary": "Accept-Encoding"}
    if "gzip" in (accept_encoding or "").lower():
        return Response(
            content=_gzip(datei),
            media_type="text/javascript",
            headers={**kopf, "Content-Encoding": "gzip"},
        )
    return FileResponse(str(datei), media_type="text/javascript", headers=kopf)
