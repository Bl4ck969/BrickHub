# Laeuft IM Wegwerf-Container (nach seed.py): legt die erfundenen Cover ohne rembg ab
# (Original, Bearbeitet, Thumbnail) und traegt die Pfade ein. Danach das Foto fuer Set 2 per /api/images/speichern (siehe seed.py).
#   docker cp <BH_DEMO_BILDER> <container>:/tmp/bilder
#   docker cp cover-ablegen.py <container>:/tmp/  &&  docker exec -w /app <container> python /tmp/cover-ablegen.py
import sys; sys.path.insert(0, "/app")
from pathlib import Path
from PIL import Image
from app.database import SessionLocal
from app.models.set_model import BrickSet
from app.services.image_service import get_image_dir, _make_filename, _scale_to_target, THUMB_MAX_SIZE
db = SessionLocal()
for f in sorted(Path("/tmp/bilder").glob("*-*cover.png")):
    sid, seite = f.stem.split("-", 1)
    s = db.get(BrickSet, int(sid)); label = "Frontcover" if seite == "frontcover" else "Backcover"
    d = get_image_dir(s.manufacturer, s.name)
    roh = Image.open(f).convert("RGB")
    pfade = {v: d / _make_filename(v, label, s.manufacturer, s.name, set_id=s.id) for v in ("Original", "Bearbeitet", "Thumbmail")}
    roh.save(pfade["Original"], "JPEG", quality=90)
    ed = _scale_to_target(roh.crop((40, 40, roh.width - 40, roh.height - 40))); ed.save(pfade["Bearbeitet"], "JPEG", quality=90)
    th = ed.copy(); th.thumbnail(THUMB_MAX_SIZE, Image.LANCZOS); th.save(pfade["Thumbmail"], "JPEG", quality=85)
    setattr(s, seite + "_original", str(pfade["Original"])); setattr(s, seite + "_edited", str(pfade["Bearbeitet"])); setattr(s, seite + "_thumbnail", str(pfade["Thumbmail"]))
db.commit(); print("abgelegt")
