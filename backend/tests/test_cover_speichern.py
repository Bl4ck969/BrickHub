"""Cover-Editor 2.0 (Häppchen 5): Ecken erkennen, Bild + Original + Rezept speichern,
Bearbeitung wieder laden. Das Bild rechnet der Browser; der Server prüft, verkleinert
und legt ab. Läuft gegen eine Wegwerf-SQLite und einen Wegwerf-Upload-Ordner.

Aufruf (aus backend/):  python -m pytest -q tests/test_cover_speichern.py

⚠ Muster wie test_sitzungen.py: eigene Engine + dependency_overrides, TestClient ohne
`with` (kein App-Start, keine Migration auf die echte DB). Der Upload-Ordner wird per
mock auf einen Temp-Ordner gebogen — nie die echten data/uploads.
"""
import io
import json
import shutil
import tempfile
from datetime import datetime
from pathlib import Path
from unittest import mock

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.config import settings
from app.database import Base, get_db
from app.main import app
from app.models import box, setting  # noqa: F401 - Tabellen registrieren
from app.models.set_model import BrickSet
from app.models.user import User
from app.routers import auth as auth_router
from app.services import image_service as svc
from app.utils.auth import hash_password

_TMP = Path(tempfile.mkdtemp(prefix="brickhub-cover-"))
_UPLOADS = _TMP / "uploads"
_UPLOADS.mkdir()
_engine = create_engine(f"sqlite:///{_TMP / 'test.db'}", connect_args={"check_same_thread": False})
TestSession = sessionmaker(autocommit=False, autoflush=False, bind=_engine)

ORIGIN = {"Origin": "http://testserver"}
PASSWORT = "Lange-Test-Passphrase-1"
REZEPT = {
    "drehung": 90, "spiegeln": False, "begradigen": 1.5,
    "ecken": [{"x": 0.1, "y": 0.1}, {"x": 0.9, "y": 0.1}, {"x": 0.9, "y": 0.9}, {"x": 0.1, "y": 0.9}],
    "zuschnitt": None, "format": "frei", "licht": {"helligkeit": 10},
}


def _jpeg(b: int, h: int, farbe=(200, 40, 40), exif: bool = False) -> bytes:
    buf = io.BytesIO()
    img = Image.new("RGB", (b, h), farbe)
    if exif:
        e = Image.Exif()
        e[0x010F] = "Testkamera"  # Make
        img.save(buf, "JPEG", exif=e.tobytes())
    else:
        img.save(buf, "JPEG")
    return buf.getvalue()


def _test_db():
    db = TestSession()
    try:
        yield db
    finally:
        db.close()


@pytest.fixture(scope="module", autouse=True)
def _app():
    Base.metadata.create_all(bind=_engine)
    app.dependency_overrides[get_db] = _test_db
    db = TestSession()
    db.add(User(username="tester", password_hash=hash_password(PASSWORT), role="admin",
                must_change_password=False, created_at=datetime.utcnow()))
    db.commit()
    db.close()
    with mock.patch.object(settings, "upload_dir", str(_UPLOADS)):
        yield app
    app.dependency_overrides.pop(get_db, None)
    _engine.dispose()
    shutil.rmtree(_TMP, ignore_errors=True)


@pytest.fixture
def client(_app):
    auth_router._login_attempts.clear()
    c = TestClient(_app)
    r = c.post("/api/auth/login", json={"username": "tester", "password": PASSWORT}, headers=ORIGIN)
    assert r.status_code == 200, r.text
    return c


@pytest.fixture
def set_id():
    db = TestSession()
    s = BrickSet(name="Burg", manufacturer="Steinwerk")
    db.add(s)
    db.commit()
    sid = s.id
    db.close()
    return sid


def _set(sid: int) -> BrickSet:
    db = TestSession()
    try:
        return db.get(BrickSet, sid)
    finally:
        db.close()


def _speichern(client, sid, side="frontcover", bild=None, quelle=None, rezept=REZEPT):
    files = {"bild": ("cover.jpg", bild or _jpeg(2400, 1600), "image/jpeg")}
    if quelle is not None:
        files["quelle"] = ("cover_original.jpg", quelle, "image/jpeg")
    data = {"rezept": rezept if isinstance(rezept, str) else json.dumps(rezept)} if rezept is not None else {}
    return client.post(f"/api/images/speichern/{sid}/{side}", files=files, data=data, headers=ORIGIN)


# ── Speichern ────────────────────────────────────────────────────────────────

def test_neues_foto_legt_bild_vorschau_original_und_rezept_ab(client, set_id):
    r = _speichern(client, set_id, quelle=_jpeg(5000, 2500, exif=True))
    assert r.status_code == 200, r.text
    s = _set(set_id)
    for pfad in (s.frontcover_original, s.frontcover_edited, s.frontcover_thumbnail):
        assert pfad and Path(pfad).is_file()
    assert json.loads(s.frontcover_corners) == REZEPT

    with Image.open(s.frontcover_edited) as e:
        assert e.width <= 1920 and e.height <= 1080
    with Image.open(s.frontcover_thumbnail) as t:
        assert max(t.size) <= 400
    with Image.open(s.frontcover_original) as o:
        assert max(o.size) == 3000            # lange Kante höchstens 3000 px
        assert o.format == "JPEG"
        assert not o.getexif()                # keine Metadaten (GPS, Kamera)
    assert r.json()["thumbnail"] == s.frontcover_thumbnail
    assert r.json()["original"] == s.frontcover_original


def test_erneut_bearbeiten_behaelt_das_original(client, set_id):
    assert _speichern(client, set_id, quelle=_jpeg(1200, 900)).status_code == 200
    vorher = _set(set_id)
    inhalt = Path(vorher.frontcover_original).read_bytes()
    neues = {**REZEPT, "drehung": 180}
    r = _speichern(client, set_id, bild=_jpeg(800, 600, (10, 200, 10)), rezept=neues)
    assert r.status_code == 200, r.text
    nachher = _set(set_id)
    assert nachher.frontcover_original == vorher.frontcover_original
    assert Path(nachher.frontcover_original).read_bytes() == inhalt
    assert json.loads(nachher.frontcover_corners) == neues


def test_rezept_ohne_original_wird_abgewiesen(client, set_id):
    r = _speichern(client, set_id, side="backcover")
    assert r.status_code == 400
    assert _set(set_id).backcover_edited is None


@pytest.mark.parametrize(
    "rezept",
    ["{kaputt", "[1, 2]", json.dumps({"x": "y" * 40_000}), '{"begradigen": NaN}'],
    ids=["kein-json", "liste", "zu-gross", "nan"],
)
def test_unbrauchbares_rezept_schreibt_nichts(client, set_id, rezept):
    vorher = sorted(p.name for p in _UPLOADS.rglob("*"))
    r = _speichern(client, set_id, quelle=_jpeg(600, 400), rezept=rezept)
    assert r.status_code == 400
    assert sorted(p.name for p in _UPLOADS.rglob("*")) == vorher
    assert _set(set_id).frontcover_original is None


def test_kein_bild_als_bild_wird_abgewiesen(client, set_id):
    r = _speichern(client, set_id, bild=b"<html>kein bild</html>" * 20, quelle=_jpeg(600, 400))
    assert r.status_code == 400
    assert _set(set_id).frontcover_original is None


def test_tief_verschachteltes_rezept_gibt_keinen_serverfehler(client, set_id):
    tief = '{"a":' + "[" * 15_000 + "]" * 15_000 + "}"   # knapp unter der 32-KB-Grenze
    assert _speichern(client, set_id, quelle=_jpeg(600, 400), rezept=tief).status_code in (200, 400)


def test_rezept_mit_einzelnem_ersatzzeichen_bleibt_speicherbar(client, set_id):
    # {"a":"<Backslash>ud800"} — Backslash als chr(92), damit er unterwegs nicht verloren geht
    rezept = '{"a":"' + chr(92) + 'ud800"}'
    r = _speichern(client, set_id, quelle=_jpeg(600, 400), rezept=rezept)
    assert r.status_code == 200, r.text
    assert chr(92) + "ud800" in _set(set_id).frontcover_corners


# ── rezept.erkennung (BH-16): Vorschlag der Eckenerkennung als Nutzungsdaten ──

ERKENNUNG = {
    "ecken": [{"x": 0.12, "y": 0.08}, {"x": 0.9, "y": 0.1}, {"x": 0.88, "y": 0.92}, {"x": 0.1, "y": 0.9}],
    "guete": 0.91, "verfahren": "v5", "stand": "4147643",
}


@pytest.mark.parametrize("erkennung", [ERKENNUNG, {**ERKENNUNG, "ecken": None, "guete": 0.0}],
                         ids=["mit-ecken", "nichts-gefunden"])
def test_erkennung_bleibt_im_rezept(client, set_id, erkennung):
    rezept = {**REZEPT, "erkennung": erkennung}
    r = _speichern(client, set_id, quelle=_jpeg(600, 400), rezept=rezept)
    assert r.status_code == 200, r.text
    assert json.loads(_set(set_id).frontcover_corners) == rezept


@pytest.mark.parametrize("erkennung", [
    {**ERKENNUNG, "fremd": 1},
    {**ERKENNUNG, "stand": "x" * 41},
    {**ERKENNUNG, "guete": 1.5},
    {**ERKENNUNG, "guete": True},
    {**ERKENNUNG, "ecken": ERKENNUNG["ecken"][:3]},
    {**ERKENNUNG, "ecken": [{"x": 0.1, "y": -0.1}] * 4},
    {**ERKENNUNG, "ecken": [{"x": 0.1, "y": 0.1, "z": "y" * 1000}] * 4},
    {**ERKENNUNG, "verfahren": {"a": 1}},
    "v5",
], ids=["fremdes-feld", "langer-text", "guete-gross", "guete-bool", "drei-ecken",
        "ecke-negativ", "ecke-mit-ballast", "verfahren-objekt", "kein-objekt"])
def test_unbrauchbare_erkennung_fliegt_raus_cover_wird_gespeichert(client, set_id, erkennung):
    r = _speichern(client, set_id, quelle=_jpeg(600, 400), rezept={**REZEPT, "erkennung": erkennung})
    assert r.status_code == 200, r.text
    assert json.loads(_set(set_id).frontcover_corners) == REZEPT


def test_abgeschnittenes_bild_wird_abgewiesen(client, set_id):
    kaputt = _jpeg(800, 600)[:600]   # Kopf gültig, Rest fehlt
    r = _speichern(client, set_id, bild=kaputt, quelle=_jpeg(600, 400))
    assert r.status_code == 400, r.text
    assert _set(set_id).frontcover_original is None


def test_falsche_seite_und_unbekanntes_set(client, set_id):
    assert _speichern(client, set_id, side="seite", quelle=_jpeg(60, 40)).status_code == 400
    assert _speichern(client, 999_999, quelle=_jpeg(60, 40)).status_code == 404


def test_altes_original_ohne_set_id_wird_beim_ersetzen_entfernt(client, set_id):
    ordner = svc.get_image_dir("Steinwerk", "Burg")
    alt = ordner / svc._make_filename("Original", "Frontcover", "Steinwerk", "Burg")  # alter Name ohne ID
    alt.write_bytes(_jpeg(300, 200))
    db = TestSession()
    s = db.get(BrickSet, set_id)
    s.frontcover_original = str(alt).replace("\\", "/")
    db.commit()
    db.close()

    assert _speichern(client, set_id, quelle=_jpeg(600, 400)).status_code == 200
    assert not alt.exists()
    assert _set(set_id).frontcover_original != str(alt).replace("\\", "/")


def test_altes_original_eines_anderen_sets_bleibt(client, set_id):
    ordner = svc.get_image_dir("Steinwerk", "Burg")
    geteilt = ordner / svc._make_filename("Original", "Backcover", "Steinwerk", "Burg")
    geteilt.write_bytes(_jpeg(300, 200))
    pfad = str(geteilt).replace("\\", "/")
    db = TestSession()
    db.get(BrickSet, set_id).backcover_original = pfad
    anderes = BrickSet(name="Burg", manufacturer="Steinwerk", backcover_original=pfad)
    db.add(anderes)
    db.commit()
    db.close()

    assert _speichern(client, set_id, side="backcover", quelle=_jpeg(600, 400)).status_code == 200
    assert geteilt.exists()


# ── Bearbeitung laden ────────────────────────────────────────────────────────

def test_bearbeitung_liefert_original_und_zustand(client, set_id):
    assert _speichern(client, set_id, quelle=_jpeg(600, 400)).status_code == 200
    r = client.get(f"/api/images/bearbeitung/{set_id}/frontcover")
    assert r.status_code == 200
    d = r.json()
    assert d["original_path"] == _set(set_id).frontcover_original
    assert json.loads(d["zustand"]) == REZEPT


def test_bearbeitung_ohne_original_ist_404(client, set_id):
    assert client.get(f"/api/images/bearbeitung/{set_id}/backcover").status_code == 404


# ── Ecken erkennen: seit BH-16 im Browser ────────────────────────────────────

def test_ecken_endpunkt_gibt_es_nicht_mehr(client):
    r = client.post("/api/images/ecken", files={"file": ("leer.jpg", _jpeg(400, 300), "image/jpeg")}, headers=ORIGIN)
    assert r.status_code in (404, 405)


def test_alte_rechenschritte_gibt_es_nicht_mehr(client, set_id):
    for weg in ("upload-raw", "preview", "finalize", "redetect"):
        assert client.post(f"/api/images/{weg}/{set_id}/frontcover", headers=ORIGIN).status_code in (404, 405)
