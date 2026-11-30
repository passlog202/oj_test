"""Install Swagger UI from the built backend JAR into the local Vite preview."""

import io
from pathlib import Path
from zipfile import ZipFile


ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "frontend" / "dist"
ASSETS = (
    "index.html",
    "index.css",
    "swagger-ui.css",
    "swagger-ui-bundle.js",
    "swagger-ui-standalone-preset.js",
    "favicon-16x16.png",
    "favicon-32x32.png",
)

if not (DIST / "index.html").is_file():
    raise SystemExit("Build the frontend before preparing Swagger UI.")

with ZipFile(ROOT / "oj-backend/target/oj-backend-1.9.0.jar") as backend:
    [webjar] = [entry for entry in backend.namelist() if entry.startswith("BOOT-INF/lib/swagger-ui-")]
    with ZipFile(io.BytesIO(backend.read(webjar))) as swagger:
        [index] = [entry for entry in swagger.namelist() if entry.endswith("/index.html")]
        prefix = index.rsplit("/", 1)[0]
        assets = {name: swagger.read(f"{prefix}/{name}") for name in ASSETS}

output = DIST / "swagger-ui"
output.mkdir(exist_ok=True)
for name, content in assets.items():
    (output / name).write_bytes(content)
(output / "swagger-initializer.js").write_text(
    """window.onload = async () => {
  const response = await fetch('/v3/api-docs')
  if (!response.ok) {
    document.querySelector('#swagger-ui').textContent = 'OpenAPI HTTP ' + response.status
    return
  }
  const spec = await response.json()
  spec.servers = [{ url: window.location.origin }]
  SwaggerUIBundle({
    dom_id: '#swagger-ui',
    spec,
    presets: [SwaggerUIBundle.presets.apis, SwaggerUIStandalonePreset],
    layout: 'StandaloneLayout',
    validatorUrl: null,
  })
}
""",
    encoding="utf-8",
)
print("Swagger UI prepared at /swagger-ui/index.html.")
