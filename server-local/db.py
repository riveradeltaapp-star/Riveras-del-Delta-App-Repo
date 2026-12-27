import base64
import json
import os
import re
import sqlite3
import urllib.request
from datetime import datetime
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
EVIDENCIAS_DIR = BASE_DIR / "storage" / "evidencias"
DB_PATH = DATA_DIR / "riveras_delta.db"

DATA_DIR.mkdir(parents=True, exist_ok=True)
EVIDENCIAS_DIR.mkdir(parents=True, exist_ok=True)


def get_conn():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA foreign_keys=ON;")
    return conn


def init_db():
    with get_conn() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS Servicios_Viajes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                Folio TEXT UNIQUE NOT NULL,
                Fecha_Hora_Servidor TEXT NOT NULL,
                ONG TEXT,
                Modalidad TEXT,
                Unidad_o_Lancha TEXT,
                Matricula_Lancha TEXT,
                Modelo_Vehiculo TEXT,
                Placa_Vehiculo TEXT,
                Responsable_Chofer_Logista TEXT,
                Cedula TEXT,
                Telefono TEXT,
                Origen TEXT,
                Destino TEXT,
                Pax_o_Carga TEXT,
                GPS_Salida TEXT,
                Hora_Llegada TEXT DEFAULT '',
                GPS_Llegada TEXT DEFAULT '',
                Estado TEXT DEFAULT 'EN_RUTA',
                Novedad_Obs TEXT DEFAULT 'Sin novedad',
                Evidencias_Drive TEXT DEFAULT '',
                Monto_USD REAL DEFAULT 0,
                Tasa_BCV REAL DEFAULT 0,
                Total_Bs REAL DEFAULT 0,
                Sync_Estado TEXT DEFAULT 'PENDIENTE'
            );

            CREATE TABLE IF NOT EXISTS ONGs (
                ONG_ID TEXT PRIMARY KEY,
                Nombre_Organizacion TEXT UNIQUE NOT NULL,
                Codigo_Proyecto TEXT,
                Estado TEXT DEFAULT 'ACTIVO'
            );

            CREATE TABLE IF NOT EXISTS Unidades (
                Unidad_ID TEXT PRIMARY KEY,
                Tipo TEXT NOT NULL,
                Nombre_Placa_Matricula TEXT NOT NULL,
                Capacidad TEXT,
                Estado TEXT DEFAULT 'DISPONIBLE'
            );

            CREATE TABLE IF NOT EXISTS Config_Tasas (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                Fecha_Hora TEXT NOT NULL,
                Tasa_BCV REAL NOT NULL,
                Fuente TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS Bitacora_Audit (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                Timestamp TEXT NOT NULL,
                Folio TEXT,
                Accion TEXT,
                Detalle TEXT
            );
            """
        )

        # Datos semilla si las tablas están vacías
        if conn.execute("SELECT COUNT(*) FROM ONGs").fetchone()[0] == 0:
            conn.executemany(
                "INSERT INTO ONGs (ONG_ID, Nombre_Organizacion, Codigo_Proyecto, Estado) VALUES (?, ?, ?, ?)",
                [
                    ("ONG-01", "UNICEF", "UNI-DELTA", "ACTIVO"),
                    ("ONG-02", "IMC", "IMC-DELTA", "ACTIVO"),
                    ("ONG-03", "FEDERACIÓN LUTERANA", "FL-DELTA", "ACTIVO"),
                    ("ONG-04", "WORLD VISION", "WV-DELTA", "ACTIVO"),
                ],
            )

        if conn.execute("SELECT COUNT(*) FROM Unidades").fetchone()[0] == 0:
            conn.executemany(
                "INSERT INTO Unidades (Unidad_ID, Tipo, Nombre_Placa_Matricula, Capacidad, Estado) VALUES (?, ?, ?, ?, ?)",
                [
                    ("U-01", "FLUVIAL", "Lancha RD-01 (Mat. AJZL-001)", "12 Pax", "DISPONIBLE"),
                    ("U-02", "FLUVIAL", "Lancha RD-02 (Mat. AJZL-002)", "8 Pax", "DISPONIBLE"),
                    ("U-03", "TERRESTRE", "Toyota Land Cruiser 4x4", "5 Pax", "DISPONIBLE"),
                    ("U-04", "TERRESTRE", "Hilux Doble Cabina", "4 Pax + Carga", "DISPONIBLE"),
                ],
            )

        if conn.execute("SELECT COUNT(*) FROM Config_Tasas").fetchone()[0] == 0:
            conn.execute(
                "INSERT INTO Config_Tasas (Fecha_Hora, Tasa_BCV, Fuente) VALUES (?, ?, ?)",
                (datetime.now().strftime("%d/%m/%Y %I:%M %p"), 0.0, "INICIALIZACION"),
            )

        if conn.execute("SELECT COUNT(*) FROM Bitacora_Audit").fetchone()[0] == 0:
            conn.execute(
                "INSERT INTO Bitacora_Audit (Timestamp, Folio, Accion, Detalle) VALUES (?, ?, ?, ?)",
                (
                    datetime.now().isoformat(),
                    "SISTEMA",
                    "INICIALIZACION",
                    "Base de datos SQLite creada para Riveras del Delta C.A.",
                ),
            )


def _limpiar_nombre(texto):
    limpio = re.sub(r'[\\/:*?"<>|]', "_", str(texto or "GENERAL")).strip()
    return limpio or "GENERAL"


def guardar_evidencias_locales(folio, ong_nombre, archivos, contexto):
    if not archivos:
        return []
    subcarpeta = EVIDENCIAS_DIR / _limpiar_nombre(ong_nombre)
    subcarpeta.mkdir(parents=True, exist_ok=True)
    rutas = []

    for idx, arc in enumerate(archivos, start=1):
        b64 = arc.get("base64") or ""
        if not b64:
            continue
        mime = arc.get("mimeType") or "application/octet-stream"
        nombre_orig = arc.get("nombre") or f"evidencia_{idx}.bin"
        ext = nombre_orig.split(".")[-1] if "." in nombre_orig else "bin"
        prefijo = "VIDEO" if mime.startswith("video/") else "FOTO"
        nombre_final = f"{folio}_{contexto}_{prefijo}_{idx}.{ext}"
        destino = subcarpeta / nombre_final
        destino.write_bytes(base64.b64decode(b64))
        rutas.append(f"/evidencias/{_limpiar_nombre(ong_nombre)}/{nombre_final}")

    return rutas


def obtener_tasa_bcv(forzar_remoto=False):
    fecha_hora = datetime.now().strftime("%d/%m/%Y %I:%M %p")
    tasa = None
    fuente = "MANUAL / RESPALDO"

    if forzar_remoto:
        try:
            req = urllib.request.Request(
                "https://ve.dolarapi.com/v1/dolares/oficial",
                headers={"User-Agent": "RiverasDeltaLocal/1.0"},
            )
            with urllib.request.urlopen(req, timeout=5) as resp:
                if resp.status == 200:
                    data = json.loads(resp.read().decode("utf-8"))
                    promedio = float(data.get("promedio") or 0)
                    if promedio > 0:
                        tasa = round(promedio, 4)
                        fuente = "BCV OFICIAL (AUTO)"
        except Exception:
            pass

    with get_conn() as conn:
        if tasa is not None:
            conn.execute(
                "INSERT INTO Config_Tasas (Fecha_Hora, Tasa_BCV, Fuente) VALUES (?, ?, ?)",
                (fecha_hora, tasa, fuente),
            )
        else:
            row = conn.execute(
                "SELECT Tasa_BCV, Fuente, Fecha_Hora FROM Config_Tasas ORDER BY id DESC LIMIT 1"
            ).fetchone()
            if row and float(row["Tasa_BCV"]) > 0:
                tasa = float(row["Tasa_BCV"])
                fuente = f"{row['Fuente']} (RESPALDO)"
                fecha_hora = row["Fecha_Hora"]
            else:
                tasa = 0.0
                fuente = "PENDIENTE DE INGRESO MANUAL"

    return {"ok": True, "tasa": tasa, "fuente": fuente, "fecha": fecha_hora}


def guardar_tasa_manual_bcv(nueva_tasa):
    try:
        num = float(nueva_tasa)
    except Exception:
        return {"ok": False, "mensaje": "Ingrese una tasa válida mayor a 0."}
    if num <= 0:
        return {"ok": False, "mensaje": "Ingrese una tasa válida mayor a 0."}

    tasa_red = round(num, 4)
    fecha_hora = datetime.now().strftime("%d/%m/%Y %I:%M %p")
    with get_conn() as conn:
        conn.execute(
            "INSERT INTO Config_Tasas (Fecha_Hora, Tasa_BCV, Fuente) VALUES (?, ?, ?)",
            (fecha_hora, tasa_red, "MANUAL (ADMIN)"),
        )
        conn.execute(
            "INSERT INTO Bitacora_Audit (Timestamp, Folio, Accion, Detalle) VALUES (?, ?, ?, ?)",
            (
                datetime.now().isoformat(),
                "CONFIG",
                "ACTUALIZAR_TASA",
                f"Tasa BCV fijada manualmente: {tasa_red} Bs/USD ({fecha_hora})",
            ),
        )
    return {"ok": True, "tasa": tasa_red, "fuente": "MANUAL (ADMIN)", "fecha": fecha_hora}


def obtener_catalogos():
    with get_conn() as conn:
        ongs = [
            r["Nombre_Organizacion"]
            for r in conn.execute("SELECT Nombre_Organizacion FROM ONGs WHERE Estado = 'ACTIVO' ORDER BY Nombre_Organizacion").fetchall()
        ]
        unidades = [
            {"tipo": r["Tipo"], "nombre": r["Nombre_Placa_Matricula"]}
            for r in conn.execute("SELECT Tipo, Nombre_Placa_Matricula FROM Unidades WHERE Estado = 'DISPONIBLE'").fetchall()
        ]
    return {"ongs": ongs, "unidades": unidades}


def asegurar_ong_en_catalogo(conn, nombre_ong):
    limpio = str(nombre_ong or "").strip()
    if not limpio:
        return ""
    existe = conn.execute(
        "SELECT 1 FROM ONGs WHERE LOWER(Nombre_Organizacion) = LOWER(?)", (limpio,)
    ).fetchone()
    if not existe:
        total = conn.execute("SELECT COUNT(*) FROM ONGs").fetchone()[0] + 1
        ong_id = f"ONG-{total:02d}"
        codigo = re.sub(r"[^A-Za-z0-9]", "", limpio).upper()[:8] or "OTRO"
        conn.execute(
            "INSERT INTO ONGs (ONG_ID, Nombre_Organizacion, Codigo_Proyecto, Estado) VALUES (?, ?, ?, ?)",
            (ong_id, limpio, codigo, "ACTIVO"),
        )
    return limpio


def registrar_viaje(payload):
    ong_raw = payload.get("ongOtra") if payload.get("ong") == "OTROS" else payload.get("ong")
    modalidad = str(payload.get("modalidad") or "FLUVIAL").upper()
    es_terrestre = modalidad == "TERRESTRE"

    nombre_lancha = "" if es_terrestre else str(payload.get("nombreLancha") or "").strip()
    matricula_lancha = "" if es_terrestre else str(payload.get("matriculaLancha") or "").strip().upper()
    modelo_vehiculo = str(payload.get("modeloVehiculo") or "").strip() if es_terrestre else ""
    placa_vehiculo = str(payload.get("placaVehiculo") or "").strip().upper() if es_terrestre else ""
    responsable = (
        str(payload.get("choferTerrestre") or "").strip()
        if es_terrestre
        else str(payload.get("nombreLogista") or "").strip()
    )
    cedula = "" if es_terrestre else str(payload.get("cedulaLogista") or "").strip().upper()
    telefono = str(payload.get("telefono") or "").strip()

    monto_usd = float(payload.get("montoUsd") or 0)
    tasa_bcv = float(payload.get("tasaBcv") or 0)
    if tasa_bcv <= 0:
        tasa_bcv = float(obtener_tasa_bcv(False).get("tasa") or 0)
    total_bs = round(monto_usd * tasa_bcv, 2)

    ahora = datetime.now()
    anio = ahora.year

    with get_conn() as conn:
        ong_final = asegurar_ong_en_catalogo(conn, ong_raw) or "NO ESPECIFICADA"
        last_id = conn.execute("SELECT COALESCE(MAX(id), 0) FROM Servicios_Viajes").fetchone()[0]
        folio = f"RD-{anio}-{last_id + 1:04d}"

        links = guardar_evidencias_locales(folio, ong_final, payload.get("evidencias") or [], "SALIDA")
        links_txt = " | ".join(links)

        conn.execute(
            """
            INSERT INTO Servicios_Viajes (
                Folio, Fecha_Hora_Servidor, ONG, Modalidad,
                Unidad_o_Lancha, Matricula_Lancha, Modelo_Vehiculo, Placa_Vehiculo,
                Responsable_Chofer_Logista, Cedula, Telefono,
                Origen, Destino, Pax_o_Carga,
                GPS_Salida, Hora_Llegada, GPS_Llegada, Estado, Novedad_Obs,
                Evidencias_Drive, Monto_USD, Tasa_BCV, Total_Bs, Sync_Estado
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '', 'EN_RUTA', ?, ?, ?, ?, ?, 'PENDIENTE')
            """,
            (
                folio,
                ahora.isoformat(),
                ong_final,
                modalidad,
                nombre_lancha,
                matricula_lancha,
                modelo_vehiculo,
                placa_vehiculo,
                responsable,
                cedula,
                telefono,
                str(payload.get("origen") or "").strip(),
                str(payload.get("destino") or "").strip(),
                str(payload.get("paxCarga") or "").strip(),
                str(payload.get("gps") or "GPS no compartido").strip(),
                str(payload.get("novedad") or "Sin novedad").strip() or "Sin novedad",
                links_txt,
                monto_usd,
                tasa_bcv,
                total_bs,
            ),
        )

        conn.execute(
            "INSERT INTO Bitacora_Audit (Timestamp, Folio, Accion, Detalle) VALUES (?, ?, ?, ?)",
            (
                ahora.isoformat(),
                folio,
                "REGISTRO_SALIDA",
                f"ONG: {ong_final} | {modalidad} | Destino: {payload.get('destino')} | USD: {monto_usd:.2f} | Evidencias: {len(links)}",
            ),
        )

    return {
        "ok": True,
        "folio": folio,
        "hora": ahora.strftime("%d/%m/%Y %I:%M:%S %p"),
        "evidenciasSubidas": len(links),
    }


def obtener_resumen_y_activos():
    with get_conn() as conn:
        en_ruta = conn.execute("SELECT COUNT(*) FROM Servicios_Viajes WHERE Estado = 'EN_RUTA'").fetchone()[0]
        cerrados = conn.execute(
            "SELECT COUNT(*) FROM Servicios_Viajes WHERE Estado IN ('COMPLETADO', 'INCIDENCIA')"
        ).fetchone()[0]
        rows = conn.execute(
            """
            SELECT Folio, ONG, Modalidad, Unidad_o_Lancha, Matricula_Lancha,
                   Modelo_Vehiculo, Placa_Vehiculo, Responsable_Chofer_Logista, Destino
            FROM Servicios_Viajes
            WHERE Estado = 'EN_RUTA'
            ORDER BY id DESC
            """
        ).fetchall()

    activos = []
    for r in rows:
        mod = (r["Modalidad"] or "").upper()
        activos.append(
            {
                "folio": r["Folio"],
                "ong": r["ONG"],
                "modalidad": mod,
                "unidad": r["Unidad_o_Lancha"] or r["Modelo_Vehiculo"] or "",
                "placa": r["Placa_Vehiculo"] if mod == "TERRESTRE" else (r["Matricula_Lancha"] or ""),
                "responsable": r["Responsable_Chofer_Logista"] or "",
                "destino": r["Destino"] or "",
            }
        )
    return {"enRutaCount": en_ruta, "completadosCount": cerrados, "activos": activos}


def cerrar_viaje(payload):
    folio = str(payload.get("folio") or "").strip().upper()
    if not folio:
        return {"ok": False, "mensaje": "Indique un folio válido."}

    nuevo_estado = "INCIDENCIA" if payload.get("estado") == "INCIDENCIA" else "COMPLETADO"
    ahora = datetime.now()

    with get_conn() as conn:
        row = conn.execute(
            "SELECT ONG, Novedad_Obs, Evidencias_Drive FROM Servicios_Viajes WHERE UPPER(Folio) = ?",
            (folio,),
        ).fetchone()
        if not row:
            return {"ok": False, "mensaje": f"No se encontró el folio {folio}."}

        obs_previa = (row["Novedad_Obs"] or "").strip()
        obs_cierre = str(payload.get("obsCierre") or "").strip()
        if obs_cierre:
            obs_final = f"{obs_previa} | Cierre: {obs_cierre}" if obs_previa and obs_previa != "Sin novedad" else f"Cierre: {obs_cierre}"
        else:
            obs_final = obs_previa

        links_nuevos = guardar_evidencias_locales(folio, row["ONG"] or "GENERAL", payload.get("evidencias") or [], "CIERRE")
        evid_previa = (row["Evidencias_Drive"] or "").strip()
        evid_final = " | ".join([x for x in [evid_previa, *links_nuevos] if x])

        conn.execute(
            """
            UPDATE Servicios_Viajes
            SET Hora_Llegada = ?, GPS_Llegada = ?, Estado = ?, Novedad_Obs = ?, Evidencias_Drive = ?, Sync_Estado = 'PENDIENTE'
            WHERE UPPER(Folio) = ?
            """,
            (
                ahora.isoformat(),
                str(payload.get("gps") or "GPS no compartido").strip(),
                nuevo_estado,
                obs_final,
                evid_final,
                folio,
            ),
        )
        conn.execute(
            "INSERT INTO Bitacora_Audit (Timestamp, Folio, Accion, Detalle) VALUES (?, ?, ?, ?)",
            (ahora.isoformat(), folio, "CIERRE_VIAJE", f"Estado: {nuevo_estado} | Evidencias cierre: {len(links_nuevos)}"),
        )

    return {
        "ok": True,
        "folio": folio,
        "estado": nuevo_estado,
        "hora": ahora.strftime("%d/%m/%Y %I:%M:%S %p"),
        "evidenciasSubidas": len(links_nuevos),
    }


def eliminar_viaje_por_folio(folio_buscado, borrar_archivos=False):
    folio = str(folio_buscado or "").strip().upper()
    if not folio:
        return {"ok": False, "mensaje": "Indique un folio válido para eliminar."}

    archivos_eliminados = 0
    with get_conn() as conn:
        row = conn.execute(
            "SELECT ONG, Monto_USD, Total_Bs, Evidencias_Drive FROM Servicios_Viajes WHERE UPPER(Folio) = ?",
            (folio,),
        ).fetchone()
        if not row:
            return {"ok": False, "mensaje": f"No se encontró el folio {folio}."}

        if borrar_archivos and row["Evidencias_Drive"]:
            for link in [u.strip() for u in row["Evidencias_Drive"].split("|") if u.strip()]:
                if link.startswith("/evidencias/"):
                    ruta_archivo = EVIDENCIAS_DIR / link.replace("/evidencias/", "", 1)
                    if ruta_archivo.exists():
                        ruta_archivo.unlink()
                        archivos_eliminados += 1

        conn.execute("DELETE FROM Servicios_Viajes WHERE UPPER(Folio) = ?", (folio,))
        conn.execute(
            "INSERT INTO Bitacora_Audit (Timestamp, Folio, Accion, Detalle) VALUES (?, ?, ?, ?)",
            (
                datetime.now().isoformat(),
                folio,
                "ELIMINAR_REGISTRO",
                f"ONG: {row['ONG']} | USD: {float(row['Monto_USD'] or 0):.2f} | Archivos borrados: {archivos_eliminados}",
            ),
        )

    return {
        "ok": True,
        "folio": folio,
        "archivosEliminados": archivos_eliminados,
        "mensaje": f"Folio {folio} eliminado. Evidencias locales eliminadas: {archivos_eliminados}.",
    }


def obtener_reporte_ong(mes_yyyy_mm="", ong_filtro="TODAS"):
    with get_conn() as conn:
        rows = conn.execute("SELECT * FROM Servicios_Viajes ORDER BY id DESC").fetchall()

    dias_set = set()
    fluvial = 0
    terrestre = 0
    total_usd = 0.0
    total_bs = 0.0
    filas = []

    for r in rows:
        fecha_raw = r["Fecha_Hora_Servidor"] or ""
        ym = fecha_raw[:7]
        dia_key = fecha_raw[:10]
        try:
            fecha_str = datetime.fromisoformat(fecha_raw).strftime("%d/%m/%Y %H:%M")
        except Exception:
            fecha_str = fecha_raw

        ong = (r["ONG"] or "").strip()
        mod = (r["Modalidad"] or "").strip().upper()

        if mes_yyyy_mm and ym != mes_yyyy_mm:
            continue
        if ong_filtro and ong_filtro != "TODAS" and ong.lower() != ong_filtro.lower():
            continue

        if dia_key:
            dias_set.add(dia_key)
        if mod == "FLUVIAL":
            fluvial += 1
        elif mod == "TERRESTRE":
            terrestre += 1

        monto_usd = float(r["Monto_USD"] or 0)
        tasa = float(r["Tasa_BCV"] or 0)
        t_bs = float(r["Total_Bs"] or round(monto_usd * tasa, 2))
        total_usd += monto_usd
        total_bs += t_bs

        matricula = (r["Matricula_Lancha"] or "").strip()
        unidad_txt = (
            f"{r['Modelo_Vehiculo'] or ''} ({r['Placa_Vehiculo'] or 'S/P'})".strip()
            if mod == "TERRESTRE"
            else f"{r['Unidad_o_Lancha'] or ''}{' · Mat. ' + matricula if matricula else ''}".strip()
        )

        filas.append(
            {
                "folio": r["Folio"],
                "fecha": fecha_str,
                "ong": ong,
                "modalidad": mod,
                "unidad": unidad_txt,
                "responsable": r["Responsable_Chofer_Logista"] or "",
                "cedula": r["Cedula"] or "",
                "telefono": r["Telefono"] or "",
                "origen": r["Origen"] or "",
                "destino": r["Destino"] or "",
                "ruta": f"{r['Origen'] or ''} → {r['Destino'] or ''}",
                "pax": r["Pax_o_Carga"] or "",
                "estado": r["Estado"] or "",
                "evidencias": r["Evidencias_Drive"] or "",
                "montoUsd": monto_usd,
                "tasaBcv": tasa,
                "totalBs": t_bs,
            }
        )

    return {
        "total": len(filas),
        "fluvial": fluvial,
        "terrestre": terrestre,
        "diasActivos": len(dias_set),
        "totalUsd": round(total_usd, 2),
        "totalBs": round(total_bs, 2),
        "filas": filas,
    }