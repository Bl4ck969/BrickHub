"""BH-16: opencv.js gepackt ausliefern und die CSP für die Eckenerkennung.

Aufruf (aus backend/):  python -m pytest -q tests/test_vendor_csp.py
Eigene Mini-App statt `app.main.app`: Der Vendor-Weg hängt dort nur, wenn
`frontend/dist` existiert (lokal nie); die Middleware ist dieselbe Klasse.
"""
import gzip
import shutil
import tempfile
from pathlib import Path

import pytest
from fastapi import FastAPI, Request
from fastapi.responses import PlainTextResponse
from fastapi.testclient import TestClient

from app.main import SecurityHeadersMiddleware
from app.vendor import vendor_antwort

_INHALT = b"/* opencv */ var cv = 1;\n" * 2000


@pytest.fixture(scope="module")
def client():
    tmp = Path(tempfile.mkdtemp(prefix="bh16-vendor-"))
    vendor = tmp / "vendor"
    vendor.mkdir()
    (vendor / "opencv-5.1.0.js").write_bytes(_INHALT)
    (tmp / "geheim.js").write_bytes(b"nicht ausliefern")

    app = FastAPI()
    app.add_middleware(SecurityHeadersMiddleware)

    @app.get("/vendor/{name}")
    def v(name: str, request: Request):
        return vendor_antwort(vendor, name, request.headers.get("accept-encoding"))

    @app.get("/assets/{name}")
    def a(name: str):
        return PlainTextResponse("x")

    @app.get("/")
    def start():
        return PlainTextResponse("seite")

    yield TestClient(app)
    shutil.rmtree(tmp, ignore_errors=True)


def test_gzip_wenn_der_browser_es_kann(client):
    r = client.get("/vendor/opencv-5.1.0.js", headers={"Accept-Encoding": "gzip, deflate, br"})
    assert r.status_code == 200
    assert r.headers["content-encoding"] == "gzip"
    assert "immutable" in r.headers["cache-control"]
    assert r.headers["vary"] == "Accept-Encoding"
    assert int(r.headers["content-length"]) < len(_INHALT) / 5   # wirklich gepackt übertragen
    assert r.content == _INHALT                                   # TestClient entpackt


def test_ungepackt_ohne_gzip(client):
    r = client.get("/vendor/opencv-5.1.0.js", headers={"Accept-Encoding": "identity"})
    assert r.status_code == 200
    assert "content-encoding" not in r.headers
    assert r.content == _INHALT


@pytest.mark.parametrize("pfad", ["/vendor/fehlt.js", "/vendor/..%2Fgeheim.js", "/vendor/.htaccess", "/vendor/x.txt"])
def test_nur_vorhandene_js_dateien_im_vendor_ordner(client, pfad):
    assert client.get(pfad).status_code == 404


def test_gepackte_fassung_ist_gueltiges_gzip(client):
    from app import vendor as v
    roh = v._gzip(next(iter(v._gepackt)))
    assert gzip.decompress(roh) == _INHALT


def test_seite_erlaubt_wasm_aber_kein_eval(client):
    csp = client.get("/").headers["content-security-policy"]
    assert "script-src 'self' 'wasm-unsafe-eval';" in csp
    assert "'unsafe-eval'" not in csp


def test_seite_erlaubt_blob_bilder_fuer_den_cover_editor(client):
    # Der Cover-Editor lädt das gewählte Foto bzw. das gespeicherte Original als
    # `URL.createObjectURL(file)` in ein `new Image()` (CoverEditor.jsx). Ohne `blob:` in
    # img-src blockt der Browser das Bild: Weder neues Foto noch „Vorhandenes Bild
    # bearbeiten“ öffnet sich (Handprobe BH-17, 04.12.2026). Im Vite-Dev-Server fiel es
    # nicht auf, die CSP setzt nur FastAPI.
    csp = client.get("/").headers["content-security-policy"]
    assert "img-src 'self' data: blob:;" in csp


def test_nur_der_ecken_worker_darf_eval(client):
    # opencv.js braucht `new Function` beim Start — nur im Worker erlaubt.
    csp = client.get("/assets/eckenWorker-AbC123.js").headers["content-security-policy"]
    assert "'unsafe-eval'" in csp and "'wasm-unsafe-eval'" in csp
    for anderes in ("/assets/index-AbC123.js", "/assets/eckenWorker-AbC123.css", "/assets/xeckenWorker-1.js"):
        assert "'unsafe-eval'" not in client.get(anderes).headers["content-security-policy"]
