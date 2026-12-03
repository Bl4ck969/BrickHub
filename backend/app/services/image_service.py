"""
Bildverarbeitung.

Cover-Editor 2.0 (seit Häppchen 5, 02.12.2026): Das Bild rechnet der BROWSER
(Drehen, Begradigen, Ecken/Perspektive, Zuschnitt, Licht & Farbe — eine Formel
für Vorschau und Ergebnis). Der Server
- erkennt auf Wunsch die Ecken einer Schachtel (`erkenne_ecken_bytes`, speichert nichts),
- prüft, verkleinert und legt ab (`speichere_bearbeitung`): Bild ≤1920/1080,
  Vorschaubild ≤400, Original ≤3000 px ohne Metadaten. Das Rezept steht in der DB.

Auto-Modus (Legacy, `/api/images/upload`, ohne Aufrufer im Frontend):
Original → rembg → Alpha-Dilatation → Crop → Weiß → Farbnormalisierung → Skalierung → Thumbnail
"""
import gc
import io
import json
import logging
import os
import re
import uuid
from pathlib import Path
from PIL import Image, ImageEnhance, ImageFilter, ImageOps
import numpy as np
import cv2

from app.config import settings

logger = logging.getLogger(__name__)

THUMB_MAX_SIZE        = (400, 400)
EDITED_LANDSCAPE_SIZE = (1920, 1080)
EDITED_PORTRAIT_SIZE  = (1080, 1920)


def _sanitize_filename(name: str) -> str:
    return re.sub(r'[<>:"/\\|?*]', "", name).strip()


def get_image_dir(manufacturer: str, set_name: str) -> Path:
    folder_name = _sanitize_filename(f"{manufacturer} - {set_name}")
    path = Path(settings.upload_dir) / folder_name
    path.mkdir(parents=True, exist_ok=True)
    return path


def _make_filename(variant: str, side: str, manufacturer: str, set_name: str,
                   ext: str = "jpg", set_id: int | None = None) -> str:
    """Dateiname. Mit set_id (BH-4) hängt die Set-ID an, damit zwei Sets mit
    gleichem Hersteller/Namen sich nie dieselbe Datei teilen oder überschreiben.
    Alte Dateien ohne ID bleiben gültig (Pfade stehen in DB und Sicherungen);
    „Original“/„Thumbmail“ im Namen nicht ändern (Preview-Ableitung, DB)."""
    m = _sanitize_filename(manufacturer)
    n = _sanitize_filename(set_name)
    suffix = f" - {set_id}" if set_id is not None else ""
    return f"{variant} - {side} - {m} - {n}{suffix}.{ext}"


# BH-4: eigene Pixelgrenze (Pillow warnt erst ab ~89 MP, wirft ab ~179 MP)
MAX_IMAGE_PIXELS = 80_000_000
_ZU_GROSS = "Das Bild hat zu viele Pixel (max. 80 Megapixel)"
_KEIN_BILD = "Die Datei ist kein gültiges JPG-, PNG- oder WebP-Bild"


class ImageRejected(ValueError):
    """Upload ist kein gültiges Bild oder zu groß; Text ist für Nutzer gedacht."""


def validate_image_bytes(file_bytes: bytes) -> None:
    """Prüft am Inhalt (Magic Bytes), nicht am gemeldeten MIME-Typ, und
    begrenzt die Pixelzahl über die Kopfdaten, ohne das Bild zu dekodieren."""
    head = file_bytes[:12]
    is_jpeg = head[:3] == b"\xff\xd8\xff"
    is_png = head[:8] == b"\x89PNG\r\n\x1a\n"
    is_webp = head[:4] == b"RIFF" and head[8:12] == b"WEBP"
    if not (is_jpeg or is_png or is_webp):
        raise ImageRejected(_KEIN_BILD)
    import warnings
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(io.BytesIO(file_bytes)) as img:
                w, h = img.size
    except (Image.DecompressionBombError, Image.DecompressionBombWarning):
        raise ImageRejected(_ZU_GROSS)
    except Exception:
        raise ImageRejected(_KEIN_BILD)
    if w * h > MAX_IMAGE_PIXELS:
        raise ImageRejected(_ZU_GROSS)


def delete_set_images(paths: list, still_used: set) -> None:
    """Löscht Bilddateien eines gelöschten Sets (BH-4). Nur Dateien unterhalb
    des Upload-Ordners und nur solche, auf die kein anderes Set zeigt (alte
    Dateien ohne ID konnten von gleichnamigen Sets geteilt werden). Leere
    Set-Ordner werden entfernt. Fehler werden protokolliert, nie geworfen."""
    root = Path(settings.upload_dir).resolve()
    for raw in paths:
        if not raw:
            continue
        if str(raw).replace("\\", "/") in still_used:
            continue
        candidates = [Path(raw)]
        if "Original" in Path(raw).name:  # Preview-Datei gehört zum Original
            p = Path(raw)  # nur im Dateinamen ersetzen, der Ordner enthält den Set-Namen
            candidates.append(p.with_name(p.name.replace("Original", "Preview")))  # wie bei der Erzeugung: alle Treffer
        for c in candidates:
            try:
                r = c.resolve()
                if root in r.parents and r.is_file():
                    r.unlink()
                    if r.parent != root and not any(r.parent.iterdir()):
                        r.parent.rmdir()
            except Exception:
                logger.exception("Bild konnte nicht gelöscht werden: %s", c)


def _remove_background_and_crop(image: Image.Image, padding: int = 15) -> Image.Image:
    """
    1. rembg entfernt Hintergrund → RGBA
    2. Alpha-Kanal DILATIEREN → verlorene Verpackungskanten zurückgewinnen
    3. Crop auf Alpha-Bounding-Box mit Rand (Verpackung = Bildkante)
    4. Auf Weiß zusammensetzen
    """
    try:
        import cv2
        from rembg import remove

        # Hintergrund entfernen – alpha_matting für weiche Kanten
        img_bytes = io.BytesIO()
        image.save(img_bytes, format="PNG")
        img_bytes.seek(0)
        raw = img_bytes.read()
        try:
            result_bytes = remove(
                raw,
                alpha_matting=True,
                alpha_matting_foreground_threshold=250,
                alpha_matting_background_threshold=5,
                alpha_matting_erode_size=10,
            )
        except Exception:
            logger.warning("rembg alpha_matting fehlgeschlagen, Fallback auf Standard-Modus", exc_info=True)
            result_bytes = remove(raw)
        result = Image.open(io.BytesIO(result_bytes)).convert("RGBA")

        # Alpha-Kanal stark dilatieren: erhält Pixel, die rembg fälschlicherweise
        # als Hintergrund klassifiziert hat (z.B. helle Verpackungskanten)
        alpha = np.array(result.split()[3], dtype=np.uint8)
        kernel = np.ones((60, 60), np.uint8)
        alpha_dilated = cv2.dilate(alpha, kernel, iterations=2)

        # Dilatiertes Alpha auf RGBA-Bild zurückschreiben.
        # Neu hinzugekommene Pixel (durch Dilation) mit Originalfarben füllen,
        # damit rembg-Artefakte an den Kanten vermieden werden.
        orig_arr = np.array(image.convert("RGBA"))
        res_arr  = np.array(result)
        new_mask = (alpha_dilated > 15) & (alpha == 0)
        res_arr[new_mask, 0] = orig_arr[new_mask, 0]
        res_arr[new_mask, 1] = orig_arr[new_mask, 1]
        res_arr[new_mask, 2] = orig_arr[new_mask, 2]
        res_arr[:, :, 3] = alpha_dilated
        result = Image.fromarray(res_arr, "RGBA")

        # Bounding-Box aus dilatiertem Alpha
        rows = np.any(alpha_dilated > 15, axis=1)
        cols = np.any(alpha_dilated > 15, axis=0)

        if rows.any() and cols.any():
            rmin, rmax = int(np.where(rows)[0][0]),  int(np.where(rows)[0][-1])
            cmin, cmax = int(np.where(cols)[0][0]),  int(np.where(cols)[0][-1])
            h, w = alpha_dilated.shape

            rmin = max(0, rmin - padding)
            rmax = min(h - 1, rmax + padding)
            cmin = max(0, cmin - padding)
            cmax = min(w - 1, cmax + padding)

            result = result.crop((cmin, rmin, cmax + 1, rmax + 1))

        # Auf weißen Hintergrund legen
        white = Image.new("RGBA", result.size, (255, 255, 255, 255))
        white.paste(result, mask=result.split()[3])
        return white.convert("RGB")

    except Exception:
        logger.error("Hintergrundentfernung fehlgeschlagen, Bild wird unverändert zurückgegeben", exc_info=True)
        return image.convert("RGB")


def _normalize_colors(image: Image.Image, brightness: float = 1.05,
                      saturation: float = 1.05) -> Image.Image:
    img = image.convert("RGB")
    img = img.filter(ImageFilter.UnsharpMask(radius=1, percent=110, threshold=2))
    img = ImageEnhance.Brightness(img).enhance(brightness)
    img = ImageEnhance.Contrast(img).enhance(1.1)
    img = ImageEnhance.Color(img).enhance(saturation)
    return img


def _scale_to_target(image: Image.Image) -> Image.Image:
    """Skaliert mit weißem Padding auf Zielauflösung."""
    w, h = image.size
    target = EDITED_PORTRAIT_SIZE if h > w else EDITED_LANDSCAPE_SIZE
    image.thumbnail(target, Image.LANCZOS)
    canvas = Image.new("RGB", target, (255, 255, 255))
    offset = ((target[0] - image.width) // 2, (target[1] - image.height) // 2)
    canvas.paste(image, offset)
    return canvas


def erkenne_ecken_bytes(file_bytes: bytes) -> list[dict] | None:
    """Ecken einer Schachtel im Bild, RELATIV (0..1) in der Reihenfolge OL, OR, UR, UL
    — dieselbe Form wie `ecken` im Rezept des Editors. Speichert nichts.
    Der Editor schickt das schon gedrehte/begradigte Vorschaubild (≤1600 px)."""
    arr = np.frombuffer(file_bytes, dtype=np.uint8)
    img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if img is None:
        return None
    h, w = img.shape[:2]
    pts = _erkenne_ecken(img)
    if pts is None:
        return None
    klemme = lambda v: min(1.0, max(0.0, float(v)))  # noqa: E731
    return [{"x": klemme(x / w), "y": klemme(y / h)} for x, y in pts]


def _erkenne_ecken(img) -> list | None:
    """
    Auto-Erkennung der 4 Verpackungsecken via OpenCV.
    Probiert mehrere Strategien (verschiedene Canny-Schwellwerte, Farbkanäle).
    Gibt 4 Eckpunkte [[x,y], ...] in Pixeln zurück (TL, TR, BR, BL) oder None.
    """
    h, w = img.shape[:2]
    img_area = w * h

    # Mehrere Edge-Detection-Strategien probieren
    candidates = []
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)

    for blur_size in [(5, 5), (7, 7)]:
        blurred = cv2.GaussianBlur(gray, blur_size, 0)
        for low, high in [(30, 100), (50, 150), (75, 200)]:
            edges = cv2.Canny(blurred, low, high)
            kernel = np.ones((3, 3), np.uint8)
            edges = cv2.dilate(edges, kernel, iterations=2)
            quad = _find_best_quad(edges, w, h, img_area)
            if quad is not None:
                candidates.append(quad)

    if not candidates:
        return None

    # Besten Kandidaten wählen: der mit der größten Fläche, die aber nicht
    # fast das gesamte Bild einnimmt (>95% = wahrscheinlich Bildrand)
    best = None
    best_area = 0
    for pts in candidates:
        area = cv2.contourArea(np.array(pts, dtype=np.float32))
        if area > img_area * 0.95:
            continue  # Zu groß → wahrscheinlich Bildrand erkannt
        if area > best_area:
            best_area = area
            best = pts

    if best is None:
        return None

    ordered = _order_points(best)

    # Nachvalidierung: keine Duplikate, Fläche > 0
    arr = np.array(ordered, dtype=np.float32)
    if cv2.contourArea(arr) < img_area * 0.05:
        return None
    for i in range(4):
        for j in range(i + 1, 4):
            if np.linalg.norm(arr[i] - arr[j]) < 20:
                return None

    return ordered


def _find_best_quad(edges, w: int, h: int, img_area: float) -> list | None:
    """Sucht in einem Edge-Bild das beste 4-Eck-Polygon."""
    contours, _ = cv2.findContours(edges, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    if not contours:
        return None

    contours = sorted(contours, key=cv2.contourArea, reverse=True)

    for contour in contours[:5]:
        peri = cv2.arcLength(contour, True)
        # Mehrere Epsilon-Werte probieren
        for eps in [0.015, 0.02, 0.03, 0.04]:
            approx = cv2.approxPolyDP(contour, eps * peri, True)
            if len(approx) == 4:
                area = cv2.contourArea(approx)
                # Mindestfläche: 15% des Bildes (statt 10%)
                if area > img_area * 0.15:
                    pts = approx.reshape(4, 2).tolist()
                    if _validate_quad(pts, w, h):
                        return pts

    return None


def _validate_quad(pts: list, img_w: int, img_h: int) -> bool:
    """Prüft ob ein erkanntes Viereck plausibel ist."""
    arr = np.array(pts, dtype=np.float32)

    # Alle Punkte müssen innerhalb des Bildes liegen (mit kleinem Rand)
    margin = 5
    for p in arr:
        if p[0] < -margin or p[0] > img_w + margin:
            return False
        if p[1] < -margin or p[1] > img_h + margin:
            return False

    # Konvexität prüfen
    if not cv2.isContourConvex(arr.reshape(-1, 1, 2).astype(np.int32)):
        return False

    # Keine zwei Ecken dürfen zu nah beieinander sein (min 5% der kleineren Dimension)
    min_dist = min(img_w, img_h) * 0.05
    for i in range(4):
        for j in range(i + 1, 4):
            if np.linalg.norm(arr[i] - arr[j]) < min_dist:
                return False

    return True


def _order_points(pts: list) -> list:
    """Sortiert 4 Punkte in TL, TR, BR, BL Reihenfolge.

    Verwendet winkelbasierte Sortierung vom Schwerpunkt aus.
    Robuster als Sum/Diff-Heuristik, funktioniert auch bei stark
    gedrehten Boxen (die alte Methode erzeugte dort Duplikate).
    """
    pts = np.array(pts, dtype=np.float32)
    center = pts.mean(axis=0)

    # Winkel jedes Punkts vom Schwerpunkt: atan2(dy, dx)
    # Oben-links ≈ -145°, oben-rechts ≈ -35°,
    # unten-rechts ≈ +35°, unten-links ≈ +145°
    angles = np.arctan2(pts[:, 1] - center[1], pts[:, 0] - center[0])
    order = np.argsort(angles)
    sorted_pts = pts[order]

    # Aufsteigend sortierte Winkel ergeben: TL, TR, BR, BL
    return [p.tolist() for p in sorted_pts]


# ── Cover-Editor 2.0: Ablage ────────────────────────────────────────────────

QUELLE_MAX_KANTE = 3000          # lange Kante des abgelegten Originals (wie im Editor)
REZEPT_MAX_BYTES = 32_000        # ein Rezept ist ~1 KB; mehr ist kein Rezept
_REZEPT_UNGUELTIG = "Die Bearbeitung (Rezept) ist ungültig"


def pruefe_rezept(text: str) -> str:
    """Rezept aus dem Editor: muss ein JSON-Objekt sein und klein bleiben. Der Inhalt
    wird nicht ausgewertet — gelesen wird er nur vom Editor, der Fremdes selbst
    vorsichtig einliest (`rezeptAusSpeicher`). Gibt kompaktes JSON zurück."""
    if len(text.encode("utf-8")) > REZEPT_MAX_BYTES:
        raise ImageRejected(_REZEPT_UNGUELTIG)
    def _keine_konstante(_name):  # NaN/Infinity: für JSON.parse im Browser ungültig
        raise ValueError("keine Zahl")

    try:
        obj = json.loads(text, parse_constant=_keine_konstante)
        if not isinstance(obj, dict):
            raise ValueError("kein Objekt")
        # ensure_ascii (Standard): ein einzelnes Ersatzzeichen wie \ud800 bleibt als Escape
        # stehen - SQLite wiese es als Text sonst ab (500 erst nach dem Schreiben der Dateien).
        return json.dumps(obj, separators=(",", ":"), allow_nan=False)
    except (ValueError, TypeError, RecursionError):  # RecursionError: tief verschachtelt
        raise ImageRejected(_REZEPT_UNGUELTIG)


def _als_rgb(file_bytes: bytes) -> Image.Image:
    """Geprüftes Bild öffnen, EXIF-Drehung anwenden, nach RGB (JPEG kennt kein Alpha)."""
    image = Image.open(io.BytesIO(file_bytes))
    image = ImageOps.exif_transpose(image)
    if image.mode != "RGB":
        image = image.convert("RGB")
    return image


def _jpeg_bytes(image: Image.Image, quality: int) -> bytes:
    """Ohne `exif=`/`icc_profile=` schreibt Pillow keine Metadaten (kein GPS, keine Kamera)."""
    buf = io.BytesIO()
    image.save(buf, "JPEG", quality=quality)
    return buf.getvalue()


def speichere_bearbeitung(
    bild_bytes: bytes,
    quelle_bytes: bytes | None,
    side: str,
    manufacturer: str,
    set_name: str,
    set_id: int,
) -> dict:
    """Legt das im Browser berechnete Bild (verkleinert) samt Vorschaubild ab und,
    falls mitgeschickt, das Original (≤3000 px, Q90, ohne Metadaten).

    Erst wird ALLES im Speicher erzeugt, dann geschrieben: über Zwischendateien und
    `os.replace`, damit keine halb geschriebene Datei entsteht. (Nicht alles-oder-nichts:
    scheitert danach der DB-Commit, liegen die neuen Dateien schon unter dem Set-Namen.)
    Gibt relative Pfade zurück: edited, thumbnail, original (None ohne Quelle)."""
    try:
        bild = _als_rgb(bild_bytes)
    except (OSError, SyntaxError, ValueError):  # Kopf gültig, Rest abgeschnitten/kaputt
        raise ImageRejected("Das Bild ist beschädigt oder unvollständig")
    w, h = bild.size
    bild.thumbnail(EDITED_PORTRAIT_SIZE if h > w else EDITED_LANDSCAPE_SIZE, Image.LANCZOS)
    daten = {"Bearbeitet": _jpeg_bytes(bild, 90)}
    thumb = bild.copy()
    thumb.thumbnail(THUMB_MAX_SIZE, Image.LANCZOS)
    daten["Thumbmail"] = _jpeg_bytes(thumb, 85)
    del bild, thumb
    if quelle_bytes is not None:
        try:
            quelle = _als_rgb(quelle_bytes)
        except (OSError, SyntaxError, ValueError):
            raise ImageRejected("Das Original ist beschädigt oder unvollständig")
        quelle.thumbnail((QUELLE_MAX_KANTE, QUELLE_MAX_KANTE), Image.LANCZOS)
        daten["Original"] = _jpeg_bytes(quelle, 90)
        del quelle
    gc.collect()

    image_dir = get_image_dir(manufacturer, set_name)
    ziele = {v: image_dir / _make_filename(v, side, manufacturer, set_name, set_id=set_id) for v in daten}
    zwischen = {v: ziel.with_name(f".{uuid.uuid4().hex}.tmp") for v, ziel in ziele.items()}
    try:
        for v, inhalt in daten.items():
            zwischen[v].write_bytes(inhalt)
        for v in daten:
            os.replace(zwischen[v], ziele[v])
    finally:
        for z in zwischen.values():
            z.unlink(missing_ok=True)

    def rel(p: Path) -> str:
        return str(p).replace("\\", "/")

    return {
        "edited": rel(ziele["Bearbeitet"]),
        "thumbnail": rel(ziele["Thumbmail"]),
        "original": rel(ziele["Original"]) if "Original" in ziele else None,
    }


def process_image(
    file_bytes: bytes,
    side: str,
    manufacturer: str,
    set_name: str,
    set_id: int | None = None,
) -> dict[str, str]:
    """Verarbeitungs-Pipeline. Gibt dict mit relativen Pfaden zurück."""
    image_dir         = get_image_dir(manufacturer, set_name)
    original_filename = _make_filename("Original",   side, manufacturer, set_name, set_id=set_id)
    edited_filename   = _make_filename("Bearbeitet", side, manufacturer, set_name, set_id=set_id)
    thumb_filename    = _make_filename("Thumbmail",  side, manufacturer, set_name, set_id=set_id)

    # 1. Original speichern
    original_path = image_dir / original_filename
    with open(original_path, "wb") as f:
        f.write(file_bytes)

    # 2. Verarbeiten
    image = Image.open(io.BytesIO(file_bytes))

    # 3. Hintergrund entfernen + zuschneiden (Alpha-Dilatation für bessere Kanten)
    image = _remove_background_and_crop(image)

    # 4. Farbnormalisierung
    image = _normalize_colors(image)

    # 5. Auf Zielauflösung skalieren
    edited = _scale_to_target(image.copy())
    edited_path = image_dir / edited_filename
    edited.save(str(edited_path), "JPEG", quality=90)

    # 6. Thumbnail
    thumb = edited.copy()
    thumb.thumbnail(THUMB_MAX_SIZE, Image.LANCZOS)
    thumb_path = image_dir / thumb_filename
    thumb.save(str(thumb_path), "JPEG", quality=85)

    def rel(p: Path) -> str:
        return str(p).replace("\\", "/")

    result = {
        "original":  rel(original_path),
        "edited":    rel(edited_path),
        "thumbnail": rel(thumb_path),
    }
    del image, edited, thumb
    gc.collect()
    return result
