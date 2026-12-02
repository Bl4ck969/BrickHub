"""Erfundene Demo-Sammlung fuer die README-Screenshots (das Repo ist oeffentlich).

Nur gegen eine FRISCHE Wegwerf-Instanz (eigener Container, eigene Volumes, eigener Port) - nie gegen
die Entwicklungs-DB oder den Unraid. Auf einer Instanz mit Benutzern scheitert schon der erste Schritt
(register-first-admin gibt 403), danach bricht der Login ab.

    python -I seed.py <Admin-Passwort>        # BH_URL (Standard http://127.0.0.1:18095)

Alle Hersteller, Set-Namen, Nummern, Anzahlen, Preise und Cover sind erfunden; die Cover zeichnet das
Skript selbst. Es legt Benutzer, Kisten und Sets ueber die API an und schreibt die Cover als PNG nach
BH_DEMO_BILDER (Standard: Temp-Ordner). Abgelegt werden sie danach im Container mit cover-ablegen.py -
der Weg ueber /api/images/upload laeuft durch rembg und braucht ~40 s je Bild.
Set 2 bekommt zusaetzlich ein "Foto" (foto.jpg) fuer den Bildeditor: per POST /api/images/speichern/2/frontcover
mit den Feldern bild UND quelle = foto.jpg, ohne rezept. Ohne gespeicherten Zustand sucht der Editor beim
Oeffnen ("Vorhandenes Bild bearbeiten") die Ecken selbst.
"""
import io, math, os, random, sys, tempfile
from pathlib import Path
import requests
from PIL import Image, ImageDraw, ImageFont, ImageFilter

URL = os.environ.get("BH_URL", "http://127.0.0.1:18095")
random.seed(42)
BILDER = Path(os.environ.get("BH_DEMO_BILDER", Path(tempfile.gettempdir()) / "brickhub-demo-bilder")); BILDER.mkdir(exist_ok=True)
F = "C:/Windows/Fonts/"
def font(n, s): return ImageFont.truetype(F + n, s)

HERSTELLER = {  # Name: (Farbe, Steinarten)
    "Steinwerk": ((200, 40, 40), ["Standard", "Standard, Technik"]),
    "Blocktopia": ((30, 110, 200), ["Standard", "Standard, beleuchtet"]),
    "NoppenNord": ((20, 140, 120), ["Diamond"]),
    "Klickfix": ((240, 160, 20), ["Standard"]),
    "Pixelstein": ((130, 60, 180), ["Diamond", "Mini"]),
    "Baumeister Bär": ((150, 90, 40), ["Standard"]),
    "Mosaika": ((220, 80, 140), ["Diamond"]),
    "Turmbau & Co.": ((60, 70, 90), ["Standard", "Sonder-Steine"]),
    "Funkenflug": ((230, 100, 30), ["Standard, beleuchtet", "Standard"]),
    "Kleinkram": ((90, 160, 60), ["Mini"]),
    "Rasterwerk": ((40, 90, 160), ["Standard, Technik"]),
}
KUERZEL = {"Steinwerk": "SW", "Blocktopia": "BT", "NoppenNord": "NN", "Klickfix": "KF", "Pixelstein": "PX",
           "Baumeister Bär": "BB", "Mosaika": "MO", "Turmbau & Co.": "TC", "Funkenflug": "FF",
           "Kleinkram": "KK", "Rasterwerk": "RW"}
# Name, Motiv, Kategorie, Unterkategorie
SETS = [
    ("Burg Felsenstein", "burg", "Gebäude", "Burgen"), ("Leuchtturm Möwenkap", "turm", "Gebäude", "Küste"),
    ("Dampflok Emma 2", "zug", "Fahrzeuge", "Eisenbahn"), ("Segelschiff Nordwind", "schiff", "Fahrzeuge", "Schiffe"),
    ("Windmühle am Deich", "muehle", "Gebäude", "Land"), ("Roboter Rostbert", "robo", "Figuren", "Roboter"),
    ("Kirschbaum im Frühling", "baum", "Pflanzen", "Bäume"), ("Feuerwache Eichendorf", "haus", "Gebäude", "Stadt"),
    ("Oldtimer Cabrio Blau", "auto", "Fahrzeuge", "Autos"), ("Bäckerei Krümel", "haus", "Gebäude", "Stadt"),
    ("Raumfähre Polaris", "rakete", "Weltraum", "Raketen"), ("Bergbahn Gipfelglück", "zug", "Fahrzeuge", "Eisenbahn"),
    ("Kleiner Fuchs", "tier", "Tiere", "Wald"), ("Teehaus am See", "haus", "Gebäude", "Garten"),
    ("Abschleppwagen Hakon", "auto", "Fahrzeuge", "Autos"), ("Wasserturm Altstadt", "turm", "Gebäude", "Stadt"),
    ("Bonsai Kiefer", "baum", "Pflanzen", "Bäume"), ("Mondbasis Kepler", "rakete", "Weltraum", "Stationen"),
    ("Fischkutter Anni", "schiff", "Fahrzeuge", "Schiffe"), ("Ritterturm Hohenwacht", "burg", "Gebäude", "Burgen"),
    ("Rennwagen Flitzer 7", "auto", "Fahrzeuge", "Autos"), ("Roboterhund Bolzen", "robo", "Figuren", "Roboter"),
    ("Pinguin-Familie", "tier", "Tiere", "Polar"), ("Blumenladen Vergissmeinnicht", "haus", "Gebäude", "Stadt"),
    ("Güterzug Kohle & Co.", "zug", "Fahrzeuge", "Eisenbahn"), ("Sternwarte Himmelsblick", "turm", "Gebäude", "Land"),
    ("Kaktusgarten", "baum", "Pflanzen", "Sukkulenten"), ("Hafenkran Hanna", "turm", "Fahrzeuge", "Hafen"),
    ("Wikingerboot Sturmfahrt", "schiff", "Fahrzeuge", "Schiffe"), ("Bauernhof Sonnenwiese", "muehle", "Gebäude", "Land"),
    ("Satellit Orbiter", "rakete", "Weltraum", "Satelliten"), ("Eule Nachtwache", "tier", "Tiere", "Wald"),
    ("Mini-Café Ecke", "haus", "Gebäude", "Stadt"), ("Feuerwehrauto Leiter 3", "auto", "Fahrzeuge", "Einsatz"),
    ("Drache Glimmerschuppe", "tier", "Figuren", "Fantasie"), ("Uhrturm Marktplatz", "turm", "Gebäude", "Stadt"),
    ("Straßenbahn Linie 8", "zug", "Fahrzeuge", "Stadtverkehr"), ("Leuchtende Laterne", "turm", "Deko", "Licht"),
    ("Apfelbaum Herbst", "baum", "Pflanzen", "Bäume"), ("Gartenhaus mit Teich", "haus", "Gebäude", "Garten"),
    ("Mars-Rover Rotstaub", "auto", "Weltraum", "Fahrzeuge"), ("Piratenschiff Kleine Perle", "schiff", "Fahrzeuge", "Schiffe"),
    ("Schachspiel Steinzeit", "burg", "Deko", "Spiele"), ("Kolibri", "tier", "Tiere", "Vögel"),
]

def stein(d, x, y, w, h, farbe, noppen=True):
    dunkel = tuple(max(0, c - 55) for c in farbe); hell = tuple(min(255, c + 40) for c in farbe)
    d.rectangle([x, y, x + w, y + h], fill=farbe, outline=dunkel, width=2)
    d.line([x + 2, y + 2, x + w - 2, y + 2], fill=hell, width=2)
    if noppen:
        n = max(1, int(w // 26))
        for i in range(n):
            cx = x + (i + 0.5) * w / n
            d.rectangle([cx - 8, y - 7, cx + 8, y], fill=farbe, outline=dunkel, width=2)

def motiv(d, art, ox, oy, s, farbe, rnd):
    grau = (150, 150, 160); weiss = (235, 235, 230); gelb = (250, 200, 40); gruen = (60, 150, 70)
    braun = (130, 85, 45); rot = (200, 50, 45); blau = (50, 110, 200); schwarz = (45, 45, 50)
    B = lambda x, y, w, h, f, n=True: stein(d, ox + x * s, oy + y * s, w * s, h * s, f, n)
    if art in ("haus", "muehle"):
        for r in range(5): B(0, 10 - r, 12, 1, weiss if r % 2 else (225, 215, 195))
        for i in range(4): B(1 + i * 0.5, 5 - i, 11 - i, 1, farbe)
        B(2, 8, 2, 2, blau, False); B(8, 8, 2, 2, blau, False); B(5, 9, 2, 2, braun, False)
        if art == "muehle":
            cx, cy = ox + 6 * s, oy + 2 * s
            for k in range(4):
                a = math.radians(45 + 90 * k)
                d.line([cx, cy, cx + math.cos(a) * 6 * s, cy + math.sin(a) * 6 * s], fill=braun, width=int(s * 0.9))
    elif art in ("turm", "burg"):
        breite = 6 if art == "turm" else 14
        for r in range(11): B(0, 10 - r, breite, 1, grau if r % 2 else (170, 170, 178))
        if art == "burg":
            for k in range(0, 14, 2): B(k, -1, 1, 1, grau)
            for r in range(4): B(4, -2 - r, 6, 1, farbe)
        else:
            B(-1, -1, 8, 1, farbe); B(1, -3, 4, 2, gelb, False); B(0, -4, 6, 1, farbe)
        B(2, 3, 2, 2, schwarz, False)
    elif art == "zug":
        B(0, 6, 14, 3, farbe); B(9, 2, 5, 4, farbe); B(2, 3, 2, 3, schwarz); B(10, 3, 3, 2, blau, False)
        for k in (2, 6, 11): d.ellipse([ox + k * s - s, oy + 9 * s, ox + k * s + 1.4 * s, oy + 11.4 * s], fill=schwarz)
    elif art == "schiff":
        d.polygon([(ox, oy + 7 * s), (ox + 16 * s, oy + 7 * s), (ox + 13 * s, oy + 10 * s), (ox + 3 * s, oy + 10 * s)], fill=braun)
        d.line([ox + 8 * s, oy - 3 * s, ox + 8 * s, oy + 7 * s], fill=braun, width=int(s * 0.6))
        d.polygon([(ox + 8.5 * s, oy - 2 * s), (ox + 14 * s, oy + 5 * s), (ox + 8.5 * s, oy + 5 * s)], fill=weiss)
        d.polygon([(ox + 7.5 * s, oy - 1 * s), (ox + 3 * s, oy + 5 * s), (ox + 7.5 * s, oy + 5 * s)], fill=farbe)
    elif art in ("auto",):
        B(0, 5, 14, 3, farbe); B(3, 2, 7, 3, farbe); B(4, 2.5, 2.5, 2, blau, False); B(7, 2.5, 2.5, 2, blau, False)
        for k in (3, 11): d.ellipse([ox + (k - 1.6) * s, oy + 7 * s, ox + (k + 1.6) * s, oy + 10.2 * s], fill=schwarz)
    elif art == "rakete":
        B(5, 0, 4, 9, weiss); d.polygon([(ox + 5 * s, oy), (ox + 7 * s, oy - 4 * s), (ox + 9 * s, oy)], fill=farbe)
        d.polygon([(ox + 5 * s, oy + 6 * s), (ox + 2 * s, oy + 10 * s), (ox + 5 * s, oy + 9 * s)], fill=farbe)
        d.polygon([(ox + 9 * s, oy + 6 * s), (ox + 12 * s, oy + 10 * s), (ox + 9 * s, oy + 9 * s)], fill=farbe)
        d.ellipse([ox + 6 * s, oy + 2 * s, ox + 8 * s, oy + 4 * s], fill=blau)
        d.polygon([(ox + 6 * s, oy + 9 * s), (ox + 7 * s, oy + 12 * s), (ox + 8 * s, oy + 9 * s)], fill=gelb)
    elif art == "baum":
        B(5, 6, 2, 5, braun)
        for (x, y, w) in [(1, 4, 10), (2, 2, 8), (3, 0, 6), (4, -2, 4)]: B(x, y, w, 2, gruen if art else farbe)
        for _ in range(7): px, py = rnd.uniform(2, 10), rnd.uniform(-1, 5); d.ellipse([ox + px * s, oy + py * s, ox + (px + .8) * s, oy + (py + .8) * s], fill=farbe)
    elif art == "robo":
        B(3, 0, 6, 4, grau); B(4, 1, 1.5, 1.5, farbe, False); B(6.5, 1, 1.5, 1.5, farbe, False)
        B(2, 5, 8, 4, farbe); B(0, 5, 2, 4, grau); B(10, 5, 2, 4, grau); B(3, 9, 2, 3, grau); B(7, 9, 2, 3, grau)
    elif art == "tier":
        d.ellipse([ox + 2 * s, oy + 3 * s, ox + 12 * s, oy + 10 * s], fill=farbe)
        d.ellipse([ox + 8 * s, oy, ox + 13 * s, oy + 5 * s], fill=farbe)
        d.ellipse([ox + 10.5 * s, oy + 1.5 * s, ox + 11.5 * s, oy + 2.5 * s], fill=schwarz)
        for k in range(0, 10, 2): B(2 + k, 9.5, 1.8, 0.6, tuple(max(0, c - 40) for c in farbe), False)

def cover(name, marke, nummer, teile, art, farbe, rueck=False):
    rnd = random.Random(hash((name, rueck)) & 0xFFFF)
    W, H = 1120, 630
    img = Image.new("RGB", (W, H)); d = ImageDraw.Draw(img)
    oben = tuple(min(255, c + 140) for c in farbe); unten = tuple(min(255, c + 60) for c in farbe)
    for y in range(H):
        t = y / H; d.line([0, y, W, y], fill=tuple(int(oben[i] * (1 - t) + unten[i] * t) for i in range(3)))
    d.rectangle([0, H - 120, W, H], fill=(245, 245, 240))
    # Markenband
    d.rectangle([0, 0, W, 70], fill=farbe)
    d.text((28, 14), marke.upper(), font=font("segoeuib.ttf", 34), fill="white")
    d.text((W - 28, 20), nummer, font=font("seguisb.ttf", 28), fill="white", anchor="ra")
    if not rueck:
        motiv(d, art, W // 2 - 190, 175, 26, farbe, rnd)
    else:
        for i, a in enumerate(["haus", art, "baum"] if art != "baum" else ["baum", "haus", "auto"]):
            d.rectangle([70 + i * 340, 95, 380 + i * 340, 420], outline=farbe, width=4, fill=(255, 255, 255))
            motiv(d, a, 125 + i * 340, 230, 13, farbe, rnd)
        d.text((70, 440), "Bauanleitung inklusive · Für Bastler ab 14 Jahren", font=font("segoeui.ttf", 24), fill=(60, 60, 70))
    d.text((28, H - 100), name, font=font("segoeuib.ttf", 40), fill=(35, 35, 45))
    d.text((28, H - 46), f"{teile:,}".replace(",", ".") + " Teile  ·  14+", font=font("segoeui.ttf", 26), fill=(80, 80, 90))
    rahmen = Image.new("RGB", (W + 80, H + 80), "white"); rahmen.paste(img, (40, 40))
    buf = io.BytesIO(); rahmen.save(buf, "PNG"); return buf.getvalue(), rahmen

def foto(rahmen):
    """Ein 'Foto' der Packung: schraeg auf einem Holztisch - fuer den Bildeditor."""
    W, H = 1600, 1200
    tisch = Image.new("RGB", (W, H)); d = ImageDraw.Draw(tisch); rnd = random.Random(7)
    for y in range(H):
        g = 120 + int(18 * math.sin(y / 9) + 10 * math.sin(y / 37)); d.line([0, y, W, y], fill=(g + 40, g, g - 45))
    tisch = tisch.filter(ImageFilter.GaussianBlur(1.2))
    box = rahmen.crop((40, 40, rahmen.width - 40, rahmen.height - 40)).resize((980, 700))
    schatten = Image.new("RGBA", (W, H), (0, 0, 0, 0)); ds = ImageDraw.Draw(schatten)
    ds.rectangle([330, 290, 1330, 1010], fill=(0, 0, 0, 110)); schatten = schatten.filter(ImageFilter.GaussianBlur(18))
    tisch.paste(schatten, (0, 0), schatten)
    box = box.convert("RGBA").rotate(-6, expand=True, resample=Image.BICUBIC)
    tisch.paste(box, (300, 240), box)
    buf = io.BytesIO(); tisch.save(buf, "JPEG", quality=90); return buf.getvalue()

s = requests.Session()
fragen = [{"question": f"Demo-Frage {i}", "answer": f"demo{i}"} for i in range(3)]
pw = sys.argv[1]
r = s.post(URL + "/api/auth/register-first-admin", json={"username": "Admin", "password": pw, "password_confirm": pw,
                                                         "role": "admin", "security_questions": fragen}); print("admin", r.status_code)
r = s.post(URL + "/api/auth/login", json={"username": "Admin", "password": pw}); r.raise_for_status()
for u, rolle in [("Gast", "user"), ("Werkstatt", "user"), ("Familie", "admin")]:
    print("user", u, s.post(URL + "/api/users/", json={"username": u, "initial_password": "Demo1234x", "role": rolle}).status_code)

kisten = []
for name, ort, fuell, arten in [("Kiste A1", "Keller, Regal links", 80, ["Standard"]), ("Kiste A2", "Keller, Regal links", 40, ["Standard", "Standard, Technik"]),
                                ("Kiste B1", "Keller, Regal rechts", 100, ["Diamond"]), ("Kiste B2", "Keller, Regal rechts", 20, ["Diamond", "Mini"]),
                                ("Kiste C1", "Dachboden", 60, ["Standard, beleuchtet"]), ("Kiste C2", "Dachboden", 0, []),
                                ("Kiste D1", "Arbeitszimmer", 90, ["Standard"]), ("Kiste D2", "Arbeitszimmer", 30, ["Sonder-Steine", "Mini"])]:
    r = s.post(URL + "/api/boxes/", json={"name": name, "location": ort, "fill_level": fuell, "allowed_stone_types": arten}); r.raise_for_status()
    kisten.append((r.json()["id"], arten))

marken = list(HERSTELLER)
gewicht = [7, 6, 6, 5, 4, 4, 3, 3, 2, 2, 2]
status_liste = ["Eingelagert"] * 5 + ["Aufgebaut"] * 3 + ["Neu"] * 3 + ["Im Bau"]
foto_set = None
for i, (name, art, kat, ukat) in enumerate(SETS):
    marke = random.choices(marken, weights=gewicht)[0]
    farbe, arten = HERSTELLER[marke]; steinart = random.choice(arten)
    teile = {"Mini": random.randint(80, 600), "Diamond": random.randint(600, 3500)}.get(steinart, random.randint(150, 4200))
    if i == 0: teile = 6420
    if i == 12: teile = 64
    preis = round(teile * random.uniform(0.018, 0.075) + random.uniform(2, 15), 2)
    if i == 12: preis = 4.99
    status = random.choice(status_liste)
    passend = [k for k, a in kisten if steinart in a]
    body = {"name": name, "manufacturer": marke, "manufacturer_number": f"{KUERZEL[marke]}-{random.randint(1000, 9899)}",
            "parts_count": teile, "stone_size": steinart, "category": kat, "subcategory": ukat, "status": status,
            "bag_count": max(1, teile // 350), "plate_count": random.randint(0, 3), "price": preis,
            "box_id": random.choice(passend) if passend and status == "Eingelagert" else None}
    r = s.post(URL + "/api/sets/", json=body); r.raise_for_status(); sid = r.json()["id"]
    for seite, rueck in (("frontcover", False), ("backcover", True)):
        daten, rahmen = cover(name, marke, body["manufacturer_number"], teile, art, farbe, rueck)
        (BILDER / f"{sid}-{seite}.png").write_bytes(daten)
        if i == 1 and not rueck: (BILDER / "foto.jpg").write_bytes(foto(rahmen)); foto_set = sid
    print(i, name, marke, steinart, status, teile, preis)
print("foto_set", foto_set, "- Bilder in", BILDER)
