from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.base import BaseHTTPMiddleware
from pathlib import Path

from app.config import _is_production, settings
from app.database import create_tables, run_migrations
from app.fehler import register_handlers
from app.routers import auth, users, sets, boxes, images, labels, settings as settings_router, backup
from app.services.backup_scheduler import start_scheduler
from app.utils.sitzungen import origin_erlaubt
from app.vendor import vendor_antwort


class NoCacheMiddleware(BaseHTTPMiddleware):
    """Verhindert Browser-Caching für API-Responses und index.html."""

    async def dispatch(self, request: Request, call_next):
        response = await call_next(request)
        path = request.url.path
        if path == "/" or path.endswith(".html"):
            response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
            response.headers["Pragma"] = "no-cache"
        elif path.startswith("/api/images/file"):
            response.headers["Cache-Control"] = "no-cache, must-revalidate"
        elif path.startswith("/api"):
            response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
            response.headers["Pragma"] = "no-cache"
        return response


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    """Setzt Standard-Security-Headers auf alle Responses."""

    # CSP für Produktion: alle Ressourcen von 'self', Inline-Styles für Tailwind erlaubt,
    # Google Fonts als einzige externe Quelle (index.css @import).
    # 'wasm-unsafe-eval' (BH-16): erlaubt nur das Übersetzen von WebAssembly, kein eval.
    # img-src `blob:` (BH-17): Der Cover-Editor lädt das Foto als `URL.createObjectURL(file)`
    # in ein `new Image()` — ohne `blob:` öffnet sich weder ein neues Foto noch
    # „Vorhandenes Bild bearbeiten". blob:-Adressen kann nur ein Skript dieser Seite
    # erzeugen. Der Vite-Dev-Server setzt keine CSP, dort fällt so etwas nie auf.
    _CSP = (
        "default-src 'self'; "
        "script-src 'self' 'wasm-unsafe-eval'; "
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
        "font-src 'self' https://fonts.gstatic.com; "
        "img-src 'self' data: blob:; "
        "connect-src 'self'; "
        "frame-ancestors 'none'"
    )
    # Eigene CSP NUR für den Worker der Eckenerkennung (BH-16). Ein Worker bekommt die
    # CSP aus der Antwort auf SEIN Skript, nicht die der Seite. ⚠ opencv.js 5.1.0
    # (offizieller Build) baut beim Start Funktionen mit `new Function` (Embind,
    # `createNamedFunction`) — ohne 'unsafe-eval' scheitert es sofort, mit nur
    # 'wasm-unsafe-eval' auch. Der Worker hat kein DOM und rechnet nur Pixel;
    # die Seite selbst bleibt ohne 'unsafe-eval'. docs/cover-eckenerkennung.md.
    _CSP_ECKEN_WORKER = (
        "default-src 'self'; "
        "script-src 'self' 'unsafe-eval' 'wasm-unsafe-eval'; "
        "connect-src 'self'"
    )

    @staticmethod
    def ist_ecken_worker(path: str) -> bool:
        # Vite benennt den Worker `assets/eckenWorker-<hash>.js`.
        return path.startswith("/assets/eckenWorker-") and path.endswith(".js") and "/" not in path[len("/assets/"):]

    async def dispatch(self, request: Request, call_next):
        response = await call_next(request)
        response.headers["server"] = "BrickHub"
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["X-XSS-Protection"] = "1; mode=block"
        response.headers["Content-Security-Policy"] = (
            self._CSP_ECKEN_WORKER if self.ist_ecken_worker(request.url.path) else self._CSP
        )
        if settings.secure_cookies:
            response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
        return response


app = FastAPI(
    title="BrickHub API",
    description="Klemmbausteinset-Inventarisierung",
    version="1.3.4",
    # API-Dokumentation in Produktion deaktivieren (kein Angriffsflächen-Exposé)
    docs_url=None if _is_production else "/docs",
    redoc_url=None if _is_production else "/redoc",
    openapi_url=None if _is_production else "/openapi.json",
)

# Einheitliche Fehlerantworten {"detail", "code"} (siehe app/fehler.py)
register_handlers(app)

class OriginMiddleware(BaseHTTPMiddleware):
    """CSRF-Riegel: Das Zugangs-Cookie (SameSite=Lax) geht auch bei Formular-POSTs von
    anderen Ports derselben IP mit - fuer den Browser sind die "same-site". Veraendernde
    API-Anfragen mit fremdem Origin werden deshalb abgewiesen. Ohne Origin (Skripte wie
    handprobe/testinstanz.py, curl) bleibt alles wie bisher; Browser schicken ihn bei
    POST/PUT/PATCH/DELETE immer mit."""

    async def dispatch(self, request: Request, call_next):
        if (
            request.method in ("POST", "PUT", "PATCH", "DELETE")
            and request.url.path.startswith("/api/")
            and origin_erlaubt(request) is False
        ):
            from fastapi.responses import JSONResponse
            return JSONResponse(status_code=403, content={"detail": "Herkunft nicht erlaubt", "code": "HERKUNFT"})
        return await call_next(request)


app.add_middleware(OriginMiddleware)

# Security Headers
app.add_middleware(SecurityHeadersMiddleware)

# Kein Browser-Cache für API und HTML
app.add_middleware(NoCacheMiddleware)

# CORS: Nur bekannte Dev-Origins erlauben
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://localhost:8080"],
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization"],
)

# Register routers
app.include_router(auth.router)
app.include_router(users.router)
app.include_router(sets.router)
app.include_router(boxes.router)
app.include_router(images.router)
app.include_router(labels.router)
app.include_router(settings_router.router)
app.include_router(backup.router)

@app.get("/api/health")
def health():
    return {"status": "ok", "app": "BrickHub"}


# Serve frontend build in production
# In Docker: /app/app/main.py → /app/ → /app/frontend/dist
# In dev: ../../frontend/dist (not present, skipped)
# ACHTUNG: Alle echten Routen müssen VOR diesem Block stehen. Die Catch-All
# unten greift jeden Pfad ab – eine danach definierte Route wird nie erreicht.
frontend_dist = Path(__file__).parent.parent / "frontend" / "dist"
if frontend_dist.exists():
    # Statische Assets (JS, CSS, Bilder)
    app.mount("/assets", StaticFiles(directory=str(frontend_dist / "assets")), name="assets")

    # opencv.js für die Eckenerkennung (BH-16): gepackt und lange gecacht (app/vendor.py)
    @app.get("/vendor/{name}")
    def vendor(name: str, request: Request):
        return vendor_antwort(frontend_dist / "vendor", name, request.headers.get("accept-encoding"))

    # Catch-All: alle anderen Routen → index.html (React Router SPA)
    @app.get("/{full_path:path}")
    async def spa_fallback(full_path: str):
        static_file = frontend_dist / full_path
        if static_file.exists() and static_file.is_file():
            return FileResponse(str(static_file))
        return FileResponse(str(frontend_dist / "index.html"))


@app.on_event("startup")
def on_startup():
    create_tables()
    run_migrations()
    start_scheduler()
