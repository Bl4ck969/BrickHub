import os

from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form, status
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session
from pathlib import Path
from app.database import get_db
from app.models.user import User
from app.models.set_model import BrickSet
from app.services.image_service import (
    process_image, erkenne_ecken_bytes, speichere_bearbeitung, pruefe_rezept,
    delete_set_images, validate_image_bytes, ImageRejected,
)
from app.services.ollama_service import check_ollama_connection
from app.utils.auth import require_admin, get_current_user
from app.config import settings

router = APIRouter(prefix="/api/images", tags=["images"])

ALLOWED_TYPES = {"image/jpeg", "image/png", "image/webp"}
MAX_FILE_SIZE = 30 * 1024 * 1024  # 30 MB
_CHUNK_SIZE = 1024 * 1024  # 1 MB Chunks


async def _read_file_with_limit(file: UploadFile) -> bytes:
    """Liest Datei chunk-weise und bricht bei Überschreitung frühzeitig ab."""
    chunks = []
    total = 0
    while True:
        chunk = await file.read(_CHUNK_SIZE)
        if not chunk:
            break
        total += len(chunk)
        if total > MAX_FILE_SIZE:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail="Datei zu groß (max. 30 MB)",
            )
        chunks.append(chunk)
    data = b"".join(chunks)
    # BH-4: am Inhalt prüfen (Magic Bytes + Pixelgrenze), nicht am MIME-Typ
    try:
        validate_image_bytes(data)
    except ImageRejected as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    return data


_SEITEN = ("frontcover", "backcover")
_BILD_SPALTEN = ("original", "edited", "thumbnail")


def _pruefe_seite(side: str) -> None:
    if side not in _SEITEN:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="side muss 'frontcover' oder 'backcover' sein")


def _hole_set(db: Session, set_id: int) -> BrickSet:
    brick_set = db.query(BrickSet).filter(BrickSet.id == set_id).first()
    if not brick_set:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Set nicht gefunden")
    return brick_set


def _dieselbe_datei(a: str, b: str) -> bool:
    """Zeigen zwei Pfade auf dieselbe Datei? Auf Windows (Entwicklung) unterscheidet das
    Dateisystem keine Groß-/Kleinschreibung: `lego - Burg` und `Lego - Burg` sind ein Ordner."""
    try:
        return os.path.samefile(a, b)
    except OSError:
        return False


def _pfade_anderer_sets(db: Session, set_id: int) -> set:
    """Bildpfade, auf die ein ANDERES Set zeigt (alte Dateien ohne Set-ID konnten geteilt sein)."""
    spalten = [getattr(BrickSet, f"{s}_{v}") for s in ("frontcover", "backcover") for v in _BILD_SPALTEN]
    benutzt = set()
    for zeile in db.query(*spalten).filter(BrickSet.id != set_id).all():
        benutzt.update(str(p).replace("\\", "/") for p in zeile if p)
    return benutzt


@router.post("/upload/{set_id}/{side}")
async def upload_image(
    set_id: int,
    side: str,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    _: User = Depends(require_admin),
):
    """Upload and process front or back cover image for a set."""
    if side not in ("frontcover", "backcover"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="side muss 'frontcover' oder 'backcover' sein")

    brick_set = db.query(BrickSet).filter(BrickSet.id == set_id).first()
    if not brick_set:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Set nicht gefunden")

    if file.content_type not in ALLOWED_TYPES:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Nur JPG, PNG und WebP erlaubt")

    file_bytes = await _read_file_with_limit(file)

    side_label = "Frontcover" if side == "frontcover" else "Backcover"
    manufacturer = brick_set.manufacturer or "Unbekannt"

    paths = process_image(file_bytes, side_label, manufacturer, brick_set.name, set_id=brick_set.id)

    if side == "frontcover":
        brick_set.frontcover_original = paths["original"]
        brick_set.frontcover_edited = paths["edited"]
        brick_set.frontcover_thumbnail = paths["thumbnail"]
    else:
        brick_set.backcover_original = paths["original"]
        brick_set.backcover_edited = paths["edited"]
        brick_set.backcover_thumbnail = paths["thumbnail"]
    # Neues Original: der gespeicherte Editor-Zustand gehört zum alten.
    setattr(brick_set, f"{side}_corners", None)

    db.commit()

    return {
        "message": "Bild erfolgreich verarbeitet",
        "original": paths["original"],
        "edited": paths["edited"],
        "thumbnail": paths["thumbnail"],
    }


@router.post("/ecken")
async def ecken_erkennen(
    file: UploadFile = File(...),
    _: User = Depends(require_admin),
):
    """Ecken einer Schachtel finden (relativ 0..1, OL/OR/UR/UL). Speichert nichts —
    der Editor schickt sein gedrehtes Vorschaubild und setzt die Ecken ins Rezept.
    Häppchen 6 (Erkennung im Browser) kann diesen Aufruf ersetzen."""
    file_bytes = await _read_file_with_limit(file)
    return {"ecken": erkenne_ecken_bytes(file_bytes)}


@router.get("/bearbeitung/{set_id}/{side}")
def bearbeitung_laden(
    set_id: int,
    side: str,
    db: Session = Depends(get_db),
    _: User = Depends(require_admin),
):
    """Original + gespeicherter Zustand für „Vorhandenes Bild bearbeiten".
    `zustand` ist der Text aus `<seite>_corners`: ein Rezept des neuen Editors oder
    `{corners, rotation}` des alten — der Editor liest beides (`zustandZuRezept`)."""
    _pruefe_seite(side)
    brick_set = _hole_set(db, set_id)
    original_path = getattr(brick_set, f"{side}_original")
    if not original_path or not Path(original_path).is_file():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Originalbild nicht gefunden")
    return {"original_path": original_path, "zustand": getattr(brick_set, f"{side}_corners")}


@router.post("/speichern/{set_id}/{side}")
async def bearbeitung_speichern(
    set_id: int,
    side: str,
    bild: UploadFile = File(...),
    quelle: UploadFile | None = File(None),
    rezept: str | None = Form(None),
    db: Session = Depends(get_db),
    _: User = Depends(require_admin),
):
    """Übernehmen im Cover-Editor: das im Browser berechnete `bild`, beim ersten
    Bearbeiten eines Fotos das Original (`quelle`), dazu das `rezept`.
    Ohne `quelle` bleibt das vorhandene Original („erneut bearbeiten").
    Alles wird geprüft, bevor eine Datei geschrieben wird; die DB erst danach."""
    _pruefe_seite(side)
    brick_set = _hole_set(db, set_id)
    bild_bytes = await _read_file_with_limit(bild)
    quelle_bytes = await _read_file_with_limit(quelle) if quelle is not None else None
    try:
        rezept_text = pruefe_rezept(rezept) if rezept is not None else None
    except ImageRejected as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))

    altes_original = getattr(brick_set, f"{side}_original")
    if quelle_bytes is None and rezept_text is not None and not (altes_original and Path(altes_original).is_file()):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Zu diesem Cover gibt es kein Original mehr – bitte das Foto neu hochladen",
        )

    side_label = "Frontcover" if side == "frontcover" else "Backcover"
    alt = {v: getattr(brick_set, f"{side}_{v}") for v in _BILD_SPALTEN}
    try:
        pfade = speichere_bearbeitung(
            bild_bytes, quelle_bytes, side_label,
            brick_set.manufacturer or "Unbekannt", brick_set.name, set_id=brick_set.id,
        )
    except ImageRejected as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))

    setattr(brick_set, f"{side}_edited", pfade["edited"])
    setattr(brick_set, f"{side}_thumbnail", pfade["thumbnail"])
    if pfade["original"]:
        setattr(brick_set, f"{side}_original", pfade["original"])
    # Ein neues Original ohne Rezept hätte sonst den Zustand des alten.
    setattr(brick_set, f"{side}_corners", rezept_text)
    db.commit()

    # Dateien unter altem Namen (vor BH-4 ohne Set-ID) gehören jetzt zu nichts mehr —
    # außer ein gleichnamiges Set zeigt noch darauf.
    neu = {"original": pfade["original"] or alt["original"], "edited": pfade["edited"], "thumbnail": pfade["thumbnail"]}
    verwaist = [
        alt[v] for v in _BILD_SPALTEN
        if alt[v] and alt[v].replace("\\", "/") != neu[v] and not _dieselbe_datei(alt[v], neu[v])
    ]
    if verwaist:
        delete_set_images(verwaist, _pfade_anderer_sets(db, set_id))

    return {
        "edited": pfade["edited"],
        "thumbnail": pfade["thumbnail"],
        "original": getattr(brick_set, f"{side}_original"),
    }


@router.get("/file")
def serve_image(
    path: str,
    _: User = Depends(get_current_user),
):
    """Serve an image file by its stored path."""
    file_path = Path(path)
    if not file_path.exists():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Bild nicht gefunden")

    # Security: ensure path is within upload directory
    try:
        file_path.resolve().relative_to(Path(settings.upload_dir).resolve())
    except ValueError:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Zugriff verweigert")

    return FileResponse(str(file_path))


@router.get("/ollama/status")
async def ollama_status(_: User = Depends(get_current_user)):
    return await check_ollama_connection()
