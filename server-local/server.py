import json
import mimetypes
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

import db

BASE_DIR = Path(__file__).resolve().parent
WEB_DIR = BASE_DIR / "web"
EVIDENCIAS_DIR = db.EVIDENCIAS_DIR

HOST = "0.0.0.0"  # Permite acceso desde la PC servidor y desde la red LAN (teléfonos/tablets)
PORT = 8000


class RiverasHandler(BaseHTTPRequestHandler):
    def _send_json(self, data, status=200):
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()
        self.wfile.write(body)

    def _send_file(self, path: Path):
        if not path.exists() or not path.is_file():
            self.send_error(404, "Archivo no encontrado")
            return
        mime, _ = mimetypes.guess_type(str(path))
        data = path.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", mime or "application/octet-stream")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _read_json(self):
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0:
            return {}
        raw = self.rfile.read(length).decode("utf-8")
        return json.loads(raw)

    def do_OPTIONS(self):
        self._send_json({"ok": True})

    def do_GET(self):
        parsed = urlparse(self.path)
        path = parsed.path
        qs = parse_qs(parsed.query)

        if path == "/api/catalogos":
            return self._send_json(db.obtener_catalogos())

        if path == "/api/tasa-bcv":
            forzar = qs.get("forzar", ["0"])[0] == "1"
            return self._send_json(db.obtener_tasa_bcv(forzar_remoto=forzar))

        if path == "/api/estado":
            return self._send_json(db.obtener_resumen_y_activos())

        if path == "/api/reportes":
            mes = qs.get("mes", [""])[0]
            ong = qs.get("ong", ["TODAS"])[0]
            return self._send_json(db.obtener_reporte_ong(mes, ong))

        if path.startswith("/evidencias/"):
            rel = unquote(path.replace("/evidencias/", "", 1))
            return self._send_file(EVIDENCIAS_DIR / rel)

        # Archivos estáticos de la carpeta web/
        if path == "/" or path == "":
            return self._send_file(WEB_DIR / "index.html")
        return self._send_file(WEB_DIR / path.lstrip("/"))

    def do_POST(self):
        path = urlparse(self.path).path
        try:
            payload = self._read_json()
        except Exception:
            return self._send_json({"ok": False, "mensaje": "JSON inválido"}, status=400)

        if path == "/api/tasa-bcv":
            return self._send_json(db.guardar_tasa_manual_bcv(payload.get("tasa")))

        if path == "/api/zarpe":
            return self._send_json(db.registrar_viaje(payload))

        if path == "/api/cerrar":
            return self._send_json(db.cerrar_viaje(payload))

        return self._send_json({"ok": False, "mensaje": f"Ruta POST no encontrada: {path}"}, status=404)

    def do_DELETE(self):
        parsed = urlparse(self.path)
        path = parsed.path
        qs = parse_qs(parsed.query)

        if path.startswith("/api/viajes/"):
            folio = unquote(path.replace("/api/viajes/", "", 1))
            borrar_archivos = qs.get("borrarArchivos", ["0"])[0] == "1"
            return self._send_json(db.eliminar_viaje_por_folio(folio, borrar_archivos=borrar_archivos))

        return self._send_json({"ok": False, "mensaje": "Ruta DELETE no encontrada"}, status=404)

    def log_message(self, format, *args):
        print(f"[RiverasDelta] {self.address_string()} - {format % args}")


if __name__ == "__main__":
    db.init_db()
    WEB_DIR.mkdir(parents=True, exist_ok=True)
    server = ThreadingHTTPServer((HOST, PORT), RiverasHandler)
    print("==========================================================")
    print("  RIVERAS DEL DELTA C.A. - Servidor Local Activo")
    print(f"  Local: http://localhost:{PORT}")
    print(f"  Red LAN: http://<IP_DE_ESTA_PC>:{PORT}")
    print(f"  Base de datos: {db.DB_PATH}")
    print("==========================================================")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nCerrando servidor...")
        server.server_close()