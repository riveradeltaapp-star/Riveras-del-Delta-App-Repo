# Riveras del Delta App — Control de Flota & ONG

Sistema híbrido desarrollado por ShalomJair Engineering System para el registro de zarpes, cierres, evidencias GPSmultimedia, conversión BCV y reportes de auditoría para ONG (modalidades fluvial y terrestre).

## Modos de operación
- Web (GitHub Pages + Google Apps Script) interfaz estática pública conectada a Google Sheets y Google Drive mediante `google.script.run`.
- Local (Servidor Windows + Python + SQLite) operación sin enlace a internet o en red local LAN (`httplocalhost8000`) mediante `server.py`, `db.py` y scripts `.bat`  `.vbs`.

## Estructura del repositorio
- `index.html` shell web  PWA para GitHub Pages.
- `manifest.json` y `sw.js` configuración PWA y caché offline del shell.
- `assets` íconos (`icon-192.png`, `icon-512.png`) y fondo visual (`assetsmanamoder.jpg`).
- `apps-script` `Codigo.gs` e `Index.html` (versión nube).
- `server-local` `server.py`, `db.py`, `start_server.bat`, `iniciar_silencioso.vbs` y `webindex.html` (versión local).

## Seguridad y respaldos
- Nunca subas `data.db` ni `storageevidencias` al repositorio.
- Respalda periódicamente la base de datos SQLite y las evidencias en una unidad externa.

## Propiedad intelectual
ShalomJair Engineering System · Ing. Jairo Carreño · Derechos Reservados.