/**
 * SISTEMA DE TRAZABILIDAD FLUVIAL Y TERRESTRE
 * Riveras del Delta C.A. - Backend Google Apps Script (Free Tier)
 * ShalomJair Engineering System - Ing. Jairo Carreño
 */

const APP_CONFIG = {
  EMPRESA: 'RIVERAS DEL DELTA C.A.',
  COLOR_PRIMARIO: '#E85D04',
  COLOR_OSCURO: '#022326',
  COLOR_FONDO: '#F4F6F6',
  CARPETA_EVIDENCIAS: 'Evidencias_Riveras_Delta'
};

function asegurarColumnasOperativas(sheet) {
  if (!sheet) return [];
  const lastCol = Math.max(sheet.getLastColumn(), 1);
  let headers = sheet.getLastRow() >= 1
    ? sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(h => String(h || '').trim())
    : [];

  const requeridas = [
    'Folio', 'Fecha_Hora_Servidor', 'ONG', 'Modalidad',
    'Unidad', 'ID_Starlink', 'Chofer', 'Responsable_Chofer_Logista',
    'Cedula', 'Telefono', 'Modelo_Vehiculo', 'Placa_Vehiculo',
    'Origen', 'Destino', 'Pax_o_Carga',
    'GPS_Salida', 'Hora_Llegada', 'GPS_Llegada', 'Estado', 'Novedad_Obs',
    'Evidencias_Drive', 'Matricula_Lancha', 'Monto_USD', 'Tasa_BCV', 'Total_Bs',
    'Fecha_Validacion_Salida', 'Fecha_Regreso',
    'Estado_Honorarios', 'Fecha_Pago_Honorarios', 'Obs_Pago_Honorarios'
  ];

  if (headers.length === 1 && !headers[0]) {
    headers = requeridas.slice();
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    return headers;
  }

  let colActual = headers.length;
  requeridas.forEach(col => {
    if (headers.indexOf(col) === -1) {
      colActual++;
      sheet.getRange(1, colActual).setValue(col);
      headers.push(col);
    }
  });
  return headers;
}

function asegurarHojaChoferes_(ss) {
  let sh = ss.getSheetByName('Choferes');
  if (!sh) {
    sh = ss.insertSheet('Choferes');
  }
  const lastCol = Math.max(sh.getLastColumn(), 1);
  let headers = sh.getLastRow() >= 1
    ? sh.getRange(1, 1, 1, lastCol).getValues()[0].map(h => String(h || '').trim())
    : [];

  const req = [
    'Chofer_ID', 'Nombre_Completo', 'Cedula', 'Tipo_Licencia', 'Estado',
    'Modalidad_Base', 'Estado_Semaforo', 'Fecha_Salida_Validada', 'Folio_Activo', 'Estado_Honorarios'
  ];

  if (headers.length === 1 && !headers[0]) {
    headers = req.slice();
    sh.getRange(1, 1, 1, headers.length).setValues([headers]);
    return { sheet: sh, headers };
  }

  let colActual = headers.length;
  req.forEach(col => {
    if (headers.indexOf(col) === -1) {
      colActual++;
      sh.getRange(1, colActual).setValue(col);
      headers.push(col);
    }
  });
  return { sheet: sh, headers };
}

function calcularDiasAusentes_(fechaInicioRaw, fechaFinRaw) {
  if (!fechaInicioRaw) return 0;
  const inicio = fechaInicioRaw instanceof Date ? fechaInicioRaw : new Date(fechaInicioRaw);
  if (isNaN(inicio.getTime())) return 0;
  const fin = fechaFinRaw ? (fechaFinRaw instanceof Date ? fechaFinRaw : new Date(fechaFinRaw)) : new Date();
  if (isNaN(fin.getTime())) return 0;

  const msPorDia = 1000 * 60 * 60 * 24;
  const inicioDia = new Date(inicio.getFullYear(), inicio.getMonth(), inicio.getDate()).getTime();
  const finDia = new Date(fin.getFullYear(), fin.getMonth(), fin.getDate()).getTime();
  const diff = Math.floor((finDia - inicioDia) / msPorDia);
  return Math.max(1, diff + 1);
}

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('Riveras del Delta C.A. | Control de Flota')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function obtenerCatalogos() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const ongsSheet = ss.getSheetByName('ONGs');
  const ongs = ongsSheet && ongsSheet.getLastRow() >= 2
    ? ongsSheet.getDataRange().getValues().slice(1).map(r => String(r[1] || '').trim()).filter(Boolean)
    : [];

  const unidadesSheet = ss.getSheetByName('Unidades');
  const unidades = unidadesSheet && unidadesSheet.getLastRow() >= 2
    ? unidadesSheet.getDataRange().getValues().slice(1).map(r => ({
        tipo: String(r[1] || '').trim(),
        nombre: String(r[2] || '').trim()
      })).filter(u => u.nombre)
    : [];

  return { ongs, unidades };
}

function obtenerTasaBCV(forzarManual) {
  const cache = CacheService.getScriptCache();
  if (!forzarManual) {
    const cached = cache.get('TASA_BCV_ACTUAL');
    if (cached) return JSON.parse(cached);
  }

  let tasa = null;
  let fuente = 'MANUAL / RESPALDO';
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const tz = ss.getSpreadsheetTimeZone() || 'America/Caracas';
  const fechaHora = Utilities.formatDate(new Date(), tz, 'dd/MM/yyyy hh:mm a');

  try {
    const resp = UrlFetchApp.fetch('https://ve.dolarapi.com/v1/dolares/oficial', { muteHttpExceptions: true });
    if (resp.getResponseCode() === 200) {
      const data = JSON.parse(resp.getContentText());
      if (data && data.promedio && !isNaN(Number(data.promedio)) && Number(data.promedio) > 0) {
        tasa = Number(Number(data.promedio).toFixed(4));
        fuente = 'BCV OFICIAL (AUTO)';
      }
    }
  } catch (e) {}

  let hojaTasa = ss.getSheetByName('Config_Tasas');
  if (!hojaTasa) {
    hojaTasa = ss.insertSheet('Config_Tasas');
    hojaTasa.appendRow(['Fecha_Hora', 'Tasa_BCV', 'Fuente']);
  }

  if (tasa !== null) {
    hojaTasa.appendRow([fechaHora, tasa, fuente]);
  } else if (hojaTasa.getLastRow() >= 2) {
    const lastRow = hojaTasa.getLastRow();
    tasa = Number(hojaTasa.getRange(lastRow, 2).getValue()) || 0;
    fuente = String(hojaTasa.getRange(lastRow, 3).getValue()) + ' (RESPALDO)';
  } else {
    tasa = 0;
    fuente = 'PENDIENTE DE INGRESO MANUAL';
  }

  const resultado = { ok: true, tasa, fuente, fecha: fechaHora };
  cache.put('TASA_BCV_ACTUAL', JSON.stringify(resultado), 7200);
  return resultado;
}

function guardarTasaManualBCV(nuevaTasa) {
  const num = Number(nuevaTasa);
  if (!num || num <= 0) return { ok: false, mensaje: 'Ingrese una tasa válida mayor a 0.' };

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let hojaTasa = ss.getSheetByName('Config_Tasas');
  if (!hojaTasa) {
    hojaTasa = ss.insertSheet('Config_Tasas');
    hojaTasa.appendRow(['Fecha_Hora', 'Tasa_BCV', 'Fuente']);
  }

  const tz = ss.getSpreadsheetTimeZone() || 'America/Caracas';
  const fechaHora = Utilities.formatDate(new Date(), tz, 'dd/MM/yyyy hh:mm a');
  const tasaRedondeada = Number(num.toFixed(4));
  hojaTasa.appendRow([fechaHora, tasaRedondeada, 'MANUAL (ADMIN)']);

  const resultado = { ok: true, tasa: tasaRedondeada, fuente: 'MANUAL (ADMIN)', fecha: fechaHora };
  CacheService.getScriptCache().put('TASA_BCV_ACTUAL', JSON.stringify(resultado), 7200);

  const audit = ss.getSheetByName('Bitacora_Audit');
  if (audit) {
    audit.appendRow([new Date(), 'CONFIG', 'ACTUALIZAR_TASA', `Tasa BCV fijada manualmente: ${tasaRedondeada} Bs/USD (${fechaHora})`]);
  }
  return resultado;
}

function obtenerOrCrearCarpetaEvidencias(ongNombre) {
  const raizIter = DriveApp.getFoldersByName(APP_CONFIG.CARPETA_EVIDENCIAS);
  const raiz = raizIter.hasNext() ? raizIter.next() : DriveApp.createFolder(APP_CONFIG.CARPETA_EVIDENCIAS);
  const subNombre = String(ongNombre || 'GENERAL').replace(/[\\/:*?"<>|]/g, '_').trim() || 'GENERAL';
  const subIter = raiz.getFoldersByName(subNombre);
  return subIter.hasNext() ? subIter.next() : raiz.createFolder(subNombre);
}

function guardarEvidenciasEnDrive(folio, ongNombre, archivos, contexto) {
  if (!archivos || !archivos.length) return [];
  const carpeta = obtenerOrCrearCarpetaEvidencias(ongNombre);
  const enlaces = [];
  archivos.forEach((arc, idx) => {
    const bytes = Utilities.base64Decode(arc.base64);
    const mime = arc.mimeType || 'application/octet-stream';
    const ext = (arc.nombre || `evidencia_${idx + 1}`).split('.').pop();
    const prefijo = mime.startsWith('video/') ? 'VIDEO' : 'FOTO';
    const nombreFinal = `${folio}_${contexto}_${prefijo}_${idx + 1}.${ext}`;
    const blob = Utilities.newBlob(bytes, mime, nombreFinal);
    const file = carpeta.createFile(blob);
    enlaces.push(file.getUrl());
  });
  return enlaces;
}

function extraerDriveFileId_(url) {
  const txt = String(url || '').trim();
  if (!txt) return '';
  const m1 = txt.match(/\/d\/([a-zA-Z0-9_-]+)/);
  if (m1 && m1[1]) return m1[1];
  const m2 = txt.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (m2 && m2[1]) return m2[1];
  return '';
}

function registrarViaje(payload) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName('Servicios_Viajes');
  if (!sheet) sheet = ss.insertSheet('Servicios_Viajes');
  const headers = asegurarColumnasOperativas(sheet);
  const audit = ss.getSheetByName('Bitacora_Audit');

  const ongFinal = String(payload.ong === 'OTROS' ? payload.ongOtra : payload.ong || 'NO ESPECIFICADA').trim();
  const esTerrestre = payload.modalidad === 'TERRESTRE';
  const unidadTxt = !esTerrestre ? String(payload.nombreLancha || '').trim() : String(payload.modeloVehiculo || '').trim();
  const matriculaLancha = !esTerrestre ? String(payload.matriculaLancha || '').trim().toUpperCase() : '';
  const placaVehiculo = esTerrestre ? String(payload.placaVehiculo || '').trim().toUpperCase() : '';
  const responsable = esTerrestre
    ? String(payload.choferTerrestre || '').trim()
    : String(payload.nombreLogista || '').trim();
  const cedula = !esTerrestre ? String(payload.cedulaLogista || '').trim().toUpperCase() : '';
  const telefono = String(payload.telefono || '').trim();

  const montoUsd = Number(payload.montoUsd) || 0;
  let tasaBcv = Number(payload.tasaBcv) || 0;
  if (!tasaBcv) {
    const infoTasa = obtenerTasaBCV(false);
    tasaBcv = Number(infoTasa.tasa) || 0;
  }
  const totalBs = Number((montoUsd * tasaBcv).toFixed(2));

  const nextNum = Math.max(sheet.getLastRow(), 1);
  const folio = 'RD-' + new Date().getFullYear() + '-' + String(nextNum).padStart(4, '0');
  const ahora = new Date();
  const fechaSalidaPrevista = payload.fechaSalidaPrevista ? new Date(payload.fechaSalidaPrevista) : ahora;
  const estadoHonorarios = payload.estadoHonorarios === 'CANCELADO' ? 'CANCELADO' : 'POR_CANCELAR';

  const links = guardarEvidenciasEnDrive(folio, ongFinal, payload.evidencias || [], 'SALIDA');
  const linksTexto = links.join(' | ');

  const mapaValores = {
    'Folio': folio,
    'Fecha_Hora_Servidor': ahora,
    'ONG': ongFinal,
    'Modalidad': payload.modalidad || 'FLUVIAL',
    'Unidad': unidadTxt,
    'ID_Starlink': payload.idStarlink || '',
    'Chofer': responsable,
    'Responsable_Chofer_Logista': responsable,
    'Cedula': cedula,
    'Telefono': telefono,
    'Modelo_Vehiculo': esTerrestre ? unidadTxt : '',
    'Placa_Vehiculo': placaVehiculo,
    'Origen': payload.origen || '',
    'Destino': payload.destino || '',
    'Pax_o_Carga': payload.paxCarga || '',
    'GPS_Salida': payload.gps || 'GPS no compartido',
    'Hora_Llegada': '',
    'GPS_Llegada': '',
    'Estado': 'EN_ESPERA',
    'Novedad_Obs': payload.novedad || 'Sin novedad',
    'Evidencias_Drive': linksTexto,
    'Matricula_Lancha': matriculaLancha,
    'Monto_USD': montoUsd,
    'Tasa_BCV': tasaBcv,
    'Total_Bs': totalBs,
    'Fecha_Validacion_Salida': fechaSalidaPrevista,
    'Fecha_Regreso': '',
    'Estado_Honorarios': estadoHonorarios,
    'Fecha_Pago_Honorarios': estadoHonorarios === 'CANCELADO' ? ahora : '',
    'Obs_Pago_Honorarios': ''
  };

  const fila = headers.map(h => (h in mapaValores ? mapaValores[h] : ''));
  sheet.appendRow(fila);

  if (audit) {
    audit.appendRow([
      ahora, folio, 'REGISTRO_SALIDA',
      `ONG: ${ongFinal} | ${payload.modalidad} | Resp: ${responsable} | Honorarios: ${estadoHonorarios}`
    ]);
  }

  return { ok: true, folio, hora: ahora.toLocaleString('es-VE'), evidenciasSubidas: links.length };
}

function obtenerResumenYActivos() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('Servicios_Viajes');
  const chData = asegurarHoferesMap_(ss);

  let enRutaCount = 0;
  let completadosCount = 0;
  const activos = [];
  const personalMap = new Map();

  // Sembrar personal desde Choferes
  chData.forEach(p => {
    const key = p.nombre.toLowerCase();
    personalMap.set(key, {
      nombre: p.nombre,
      cedula: p.cedula,
      modalidad: p.modalidad || 'FLUVIAL',
      estadoSemaforo: p.estadoSemaforo || 'VERDE',
      folio: p.folio || '',
      ong: '',
      destino: '',
      diasAusentes: 0,
      fechaSalida: p.fechaSalida || '',
      estadoHonorarios: p.estadoHonorarios || 'POR_CANCELAR'
    });
  });

  if (sheet && sheet.getLastRow() >= 2) {
    const values = sheet.getDataRange().getValues();
    const headers = values[0].map(h => String(h || '').trim());
    const idx = name => headers.indexOf(name);

    const iFolio = idx('Folio');
    const iOng = idx('ONG');
    const iMod = idx('Modalidad');
    const iUnidad = idx('Unidad');
    const iMat = idx('Matricula_Lancha');
    const iPlaca = idx('Placa_Vehiculo');
    const iResp = idx('Responsable_Chofer_Logista') >= 0 ? idx('Responsable_Chofer_Logista') : idx('Chofer');
    const iCed = idx('Cedula');
    const iDest = idx('Destino');
    const iEst = idx('Estado');
    const iFechaVal = idx('Fecha_Validacion_Salida');
    const iFechaSrv = idx('Fecha_Hora_Servidor');
    const iFechaReg = idx('Fecha_Regreso');
    const iHon = idx('Estado_Honorarios');

    for (let i = 1; i < values.length; i++) {
      const r = values[i];
      const folio = String(iFolio >= 0 ? r[iFolio] : '').trim();
      const ong = String(iOng >= 0 ? r[iOng] : '').trim();
      const mod = String(iMod >= 0 ? r[iMod] : 'FLUVIAL').trim().toUpperCase();
      const resp = String(iResp >= 0 ? r[iResp] : '').trim();
      const ced = String(iCed >= 0 ? r[iCed] : '').trim();
      const dest = String(iDest >= 0 ? r[iDest] : '').trim();
      const estado = String(iEst >= 0 ? r[iEst] : '').trim().toUpperCase();
      const hon = iHon >= 0 && String(r[iHon] || '').trim() ? String(r[iHon]).trim().toUpperCase() : 'POR_CANCELAR';
      const fechaBase = (iFechaVal >= 0 && r[iFechaVal]) ? r[iFechaVal] : (iFechaSrv >= 0 ? r[iFechaSrv] : '');
      const fechaReg = iFechaReg >= 0 ? r[iFechaReg] : '';

      const esAbierto = estado === 'EN_RUTA' || estado === 'VALIDADO_AUSENTE' || estado === 'EN_ESPERA';
      if (esAbierto) {
        enRutaCount++;
        activos.push({
          folio,
          ong,
          modalidad: mod,
          unidad: String(iUnidad >= 0 ? r[iUnidad] : '').trim(),
          placa: mod === 'TERRESTRE' ? String(iPlaca >= 0 ? r[iPlaca] : '') : String(iMat >= 0 ? r[iMat] : ''),
          responsable: resp || 'Sin asignar',
          destino: dest,
          estado,
          estadoHonorarios: hon,
          diasAusentes: estado === 'VALIDADO_AUSENTE' ? calcularDiasAusentes_(fechaBase, null) : 0
        });
      } else if (estado === 'COMPLETADO' || estado === 'INCIDENCIA') {
        completadosCount++;
      }

      if (resp) {
        const key = resp.toLowerCase();
        const semaforo = estado === 'VALIDADO_AUSENTE' || estado === 'EN_RUTA'
          ? 'AMARILLO'
          : (estado === 'EN_ESPERA' ? 'ROJO' : 'VERDE');
        personalMap.set(key, {
          nombre: resp,
          cedula: ced,
          modalidad: mod,
          estadoSemaforo: semaforo,
          folio,
          ong,
          destino: dest,
          diasAusentes: semaforo === 'AMARILLO' ? calcularDiasAusentes_(fechaBase, fechaReg || null) : 0,
          fechaSalida: fechaBase ? Utilities.formatDate(new Date(fechaBase), ss.getSpreadsheetTimeZone() || 'America/Caracas', 'yyyy-MM-dd') : '',
          estadoHonorarios: hon
        });
      }
    }
  }

  return {
    enRutaCount,
    completadosCount,
    activos: activos.reverse(),
    personal: Array.from(personalMap.values())
  };
}

function asegurarHoferesMap_(ss) {
  const { sheet, headers } = asegurarHojaChoferes_(ss);
  if (sheet.getLastRow() < 2) return [];
  const rows = sheet.getDataRange().getValues();
  const iNom = headers.indexOf('Nombre_Completo');
  const iCed = headers.indexOf('Cedula');
  const iMod = headers.indexOf('Modalidad_Base');
  const iSem = headers.indexOf('Estado_Semaforo');
  const iFolio = headers.indexOf('Folio_Activo');
  const iFec = headers.indexOf('Fecha_Salida_Validada');
  const iHon = headers.indexOf('Estado_Honorarios');

  return rows.slice(1).map(r => ({
    nombre: String(iNom >= 0 ? r[iNom] : '').trim(),
    cedula: String(iCed >= 0 ? r[iCed] : '').trim(),
    modalidad: String(iMod >= 0 ? r[iMod] : 'FLUVIAL').trim().toUpperCase(),
    estadoSemaforo: String(iSem >= 0 ? r[iSem] : 'VERDE').trim().toUpperCase(),
    folio: String(iFolio >= 0 ? r[iFolio] : '').trim(),
    fechaSalida: iFec >= 0 ? r[iFec] : '',
    estadoHonorarios: String(iHon >= 0 ? r[iHon] : 'POR_CANCELAR').trim().toUpperCase()
  })).filter(p => p.nombre);
}

function actualizarEstadoOperativoPersonal(payload) {
  const nombreBuscado = String(payload.nombre || '').trim().toLowerCase();
  const folioBuscado = String(payload.folio || '').trim().toUpperCase();
  const accion = String(payload.accion || '').trim().toUpperCase(); // ROJO | AMARILLO | VERDE
  const fechaSalidaInput = payload.fechaSalida ? new Date(payload.fechaSalida + 'T08:00:00') : new Date();

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('Servicios_Viajes');
  const audit = ss.getSheetByName('Bitacora_Audit');
  const ahora = new Date();

  let actualizado = false;
  if (sheet && sheet.getLastRow() >= 2) {
    const headers = asegurarColumnasOperativas(sheet);
    const values = sheet.getDataRange().getValues();
    const iFolio = headers.indexOf('Folio');
    const iResp = headers.indexOf('Responsable_Chofer_Logista') >= 0 ? headers.indexOf('Responsable_Chofer_Logista') : headers.indexOf('Chofer');
    const iEst = headers.indexOf('Estado');
    const iFecVal = headers.indexOf('Fecha_Validacion_Salida');
    const iFecReg = headers.indexOf('Fecha_Regreso');
    const iHoraLleg = headers.indexOf('Hora_Llegada');

    for (let i = values.length - 1; i >= 1; i--) {
      const f = String(values[i][iFolio] || '').trim().toUpperCase();
      const resp = String(values[i][iResp] || '').trim().toLowerCase();
      if ((folioBuscado && f === folioBuscado) || (!folioBuscado && resp === nombreBuscado)) {
        const fila = i + 1;
        if (accion === 'ROJO') {
          sheet.getRange(fila, iEst + 1).setValue('EN_ESPERA');
        } else if (accion === 'AMARILLO') {
          sheet.getRange(fila, iEst + 1).setValue('VALIDADO_AUSENTE');
          sheet.getRange(fila, iFecVal + 1).setValue(fechaSalidaInput);
          sheet.getRange(fila, iFecReg + 1).setValue('');
        } else if (accion === 'VERDE') {
          sheet.getRange(fila, iEst + 1).setValue('COMPLETADO');
          sheet.getRange(fila, iFecReg + 1).setValue(ahora);
          if (iHoraLleg >= 0 && !values[i][iHoraLleg]) sheet.getRange(fila, iHoraLleg + 1).setValue(ahora);
        }
        actualizado = true;
        break;
      }
    }
  }

  if (audit) {
    audit.appendRow([ahora, folioBuscado || 'PERSONAL', `SEMAFORO_${accion}`, `Operador actualizó a ${payload.nombre} (${accion})`]);
  }
  return { ok: true, actualizado, accion };
}

function actualizarHonorariosViaje(payload) {
  const folioBuscado = String(payload.folio || '').trim().toUpperCase();
  const nombreBuscado = String(payload.nombre || '').trim().toLowerCase();
  const estadoHon = payload.estadoHonorarios === 'CANCELADO' ? 'CANCELADO' : 'POR_CANCELAR';
  const obs = String(payload.obs || '').trim();

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('Servicios_Viajes');
  const audit = ss.getSheetByName('Bitacora_Audit');
  const ahora = new Date();

  if (!sheet || sheet.getLastRow() < 2) return { ok: false, mensaje: 'No hay registros en Servicios_Viajes.' };

  const headers = asegurarColumnasOperativas(sheet);
  const values = sheet.getDataRange().getValues();
  const iFolio = headers.indexOf('Folio');
  const iResp = headers.indexOf('Responsable_Chofer_Logista') >= 0 ? headers.indexOf('Responsable_Chofer_Logista') : headers.indexOf('Chofer');
  const iHon = headers.indexOf('Estado_Honorarios');
  const iFecPago = headers.indexOf('Fecha_Pago_Honorarios');
  const iObsPago = headers.indexOf('Obs_Pago_Honorarios');

  for (let i = values.length - 1; i >= 1; i--) {
    const f = String(values[i][iFolio] || '').trim().toUpperCase();
    const resp = String(values[i][iResp] || '').trim().toLowerCase();
    if ((folioBuscado && f === folioBuscado) || (!folioBuscado && resp === nombreBuscado)) {
      const fila = i + 1;
      sheet.getRange(fila, iHon + 1).setValue(estadoHon);
      sheet.getRange(fila, iFecPago + 1).setValue(estadoHon === 'CANCELADO' ? ahora : '');
      if (obs) sheet.getRange(fila, iObsPago + 1).setValue(obs);

      if (audit) {
        audit.appendRow([ahora, f || 'PERSONAL', 'HONORARIOS', `Estado: ${estadoHon} ${obs ? '| ' + obs : ''}`]);
      }
      return { ok: true, folio: f, estadoHonorarios: estadoHon };
    }
  }
  return { ok: false, mensaje: 'No se encontró el viaje/responsable para actualizar honorarios.' };
}

function cerrarViaje(payload) {
  const folioBuscado = String(payload.folio || '').trim().toUpperCase();
  if (!folioBuscado) return { ok: false, mensaje: 'Indique un folio válido.' };

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('Servicios_Viajes');
  if (!sheet || sheet.getLastRow() < 2) return { ok: false, mensaje: 'No hay registros en Servicios_Viajes.' };
  const headers = asegurarColumnasOperativas(sheet);
  const audit = ss.getSheetByName('Bitacora_Audit');
  const values = sheet.getDataRange().getValues();

  const idxFolio = headers.indexOf('Folio');
  const idxOng = headers.indexOf('ONG');
  const idxHoraLlegada = headers.indexOf('Hora_Llegada');
  const idxGpsLlegada = headers.indexOf('GPS_Llegada');
  const idxEstado = headers.indexOf('Estado');
  const idxObs = headers.indexOf('Novedad_Obs');
  const idxEvid = headers.indexOf('Evidencias_Drive');
  const idxFecReg = headers.indexOf('Fecha_Regreso');
  const idxHon = headers.indexOf('Estado_Honorarios');
  const idxFecPago = headers.indexOf('Fecha_Pago_Honorarios');

  for (let i = 1; i < values.length; i++) {
    if (String(values[i][idxFolio] || '').trim().toUpperCase() === folioBuscado) {
      const filaSheet = i + 1;
      const ahora = new Date();
      const ongNombre = String(values[i][idxOng] || 'GENERAL');
      const nuevoEstado = payload.estado === 'INCIDENCIA' ? 'INCIDENCIA' : 'COMPLETADO';

      const obsPrevia = String(values[i][idxObs] || '').trim();
      const obsCierre = String(payload.obsCierre || '').trim();
      const obsFinal = obsCierre
        ? (obsPrevia && obsPrevia !== 'Sin novedad' ? `${obsPrevia} | Cierre: ${obsCierre}` : `Cierre: ${obsCierre}`)
        : obsPrevia;

      const linksNuevos = guardarEvidenciasEnDrive(folioBuscado, ongNombre, payload.evidencias || [], 'CIERRE');
      const evidPrevia = idxEvid >= 0 ? String(values[i][idxEvid] || '').trim() : '';
      const evidFinal = [evidPrevia, ...linksNuevos].filter(Boolean).join(' | ');

      sheet.getRange(filaSheet, idxHoraLlegada + 1).setValue(ahora);
      sheet.getRange(filaSheet, idxFecReg + 1).setValue(ahora);
      sheet.getRange(filaSheet, idxGpsLlegada + 1).setValue(payload.gps || 'GPS no compartido');
      sheet.getRange(filaSheet, idxEstado + 1).setValue(nuevoEstado);
      sheet.getRange(filaSheet, idxObs + 1).setValue(obsFinal);
      if (idxEvid >= 0) sheet.getRange(filaSheet, idxEvid + 1).setValue(evidFinal);

      if (payload.estadoHonorarios && idxHon >= 0) {
        const hon = payload.estadoHonorarios === 'CANCELADO' ? 'CANCELADO' : 'POR_CANCELAR';
        sheet.getRange(filaSheet, idxHon + 1).setValue(hon);
        sheet.getRange(filaSheet, idxFecPago + 1).setValue(hon === 'CANCELADO' ? ahora : '');
      }

      if (audit) {
        audit.appendRow([ahora, folioBuscado, 'CIERRE_VIAJE', `Estado: ${nuevoEstado} | Evidencias cierre: ${linksNuevos.length}`]);
      }

      return { ok: true, folio: folioBuscado, estado: nuevoEstado, hora: ahora.toLocaleString('es-VE'), evidenciasSubidas: linksNuevos.length };
    }
  }
  return { ok: false, mensaje: `No se encontró el folio ${folioBuscado}.` };
}

function eliminarViajePorFolio(folioBuscado, borrarArchivosDrive) {
  const folio = String(folioBuscado || '').trim().toUpperCase();
  if (!folio) return { ok: false, mensaje: 'Indique un folio válido para eliminar.' };

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('Servicios_Viajes');
  const audit = ss.getSheetByName('Bitacora_Audit');
  if (!sheet || sheet.getLastRow() < 2) return { ok: false, mensaje: 'No hay registros en Servicios_Viajes.' };

  const values = sheet.getDataRange().getValues();
  const headers = values[0].map(h => String(h || '').trim());
  const idxFolio = headers.indexOf('Folio');
  const idxEvid = headers.indexOf('Evidencias_Drive');

  for (let i = 1; i < values.length; i++) {
    if (String(values[i][idxFolio] || '').trim().toUpperCase() === folio) {
      let archivosEliminados = 0;
      if (borrarArchivosDrive && idxEvid >= 0) {
        String(values[i][idxEvid] || '').split('|').map(u => u.trim()).filter(Boolean).forEach(u => {
          const id = extraerDriveFileId_(u);
          if (!id) return;
          try { DriveApp.getFileById(id).setTrashed(true); archivosEliminados++; } catch (e) {}
        });
      }
      sheet.deleteRow(i + 1);
      if (audit) audit.appendRow([new Date(), folio, 'ELIMINAR_REGISTRO', `Drive papelera: ${archivosEliminados}`]);
      return { ok: true, folio, archivosEliminados, mensaje: `Folio ${folio} eliminado.` };
    }
  }
  return { ok: false, mensaje: `No se encontró el folio ${folio}.` };
}

function obtenerReporteONG(mesYYYYMM, ongFiltro) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('Servicios_Viajes');
  if (!sheet || sheet.getLastRow() < 2) {
    return { total: 0, fluvial: 0, terrestre: 0, diasActivos: 0, totalUsd: 0, totalBs: 0, filas: [] };
  }

  const values = sheet.getDataRange().getValues();
  const headers = values[0].map(h => String(h || '').trim());
  const idx = name => headers.indexOf(name);

  const iFolio = idx('Folio');
  const iFecha = idx('Fecha_Hora_Servidor');
  const iOng = idx('ONG');
  const iMod = idx('Modalidad');
  const iUnidad = idx('Unidad');
  const iMat = idx('Matricula_Lancha');
  const iPlaca = idx('Placa_Vehiculo');
  const iResp = idx('Responsable_Chofer_Logista') >= 0 ? idx('Responsable_Chofer_Logista') : idx('Chofer');
  const iCed = idx('Cedula');
  const iTel = idx('Telefono');
  const iOri = idx('Origen');
  const iDest = idx('Destino');
  const iPax = idx('Pax_o_Carga');
  const iEst = idx('Estado');
  const iEvid = idx('Evidencias_Drive');
  const iUsd = idx('Monto_USD');
  const iTasa = idx('Tasa_BCV');
  const iBs = idx('Total_Bs');
  const iHon = idx('Estado_Honorarios');

  const tz = ss.getSpreadsheetTimeZone() || 'America/Caracas';
  const diasSet = new Set();
  let fluvial = 0, terrestre = 0, totalUsd = 0, totalBs = 0;
  const filas = [];

  for (let i = 1; i < values.length; i++) {
    const r = values[i];
    const fechaRaw = iFecha >= 0 ? r[iFecha] : '';
    const fechaObj = fechaRaw instanceof Date ? fechaRaw : new Date(fechaRaw);
    const okFecha = !isNaN(fechaObj.getTime());
    const ym = okFecha ? Utilities.formatDate(fechaObj, tz, 'yyyy-MM') : '';
    const fechaStr = okFecha ? Utilities.formatDate(fechaObj, tz, 'dd/MM/yyyy HH:mm') : String(fechaRaw || '');
    const diaKey = okFecha ? Utilities.formatDate(fechaObj, tz, 'yyyy-MM-dd') : '';

    const ong = String(iOng >= 0 ? r[iOng] : '').trim();
    const mod = String(iMod >= 0 ? r[iMod] : '').trim().toUpperCase();

    if (mesYYYYMM && ym !== mesYYYYMM) continue;
    if (ongFiltro && ongFiltro !== 'TODAS' && ong.toLowerCase() !== String(ongFiltro).toLowerCase()) continue;

    if (diaKey) diasSet.add(diaKey);
    if (mod === 'FLUVIAL') fluvial++;
    if (mod === 'TERRESTRE') terrestre++;

    const montoUsd = iUsd >= 0 ? (Number(r[iUsd]) || 0) : 0;
    const tasa = iTasa >= 0 ? (Number(r[iTasa]) || 0) : 0;
    const tBs = iBs >= 0 && r[iBs] !== '' ? (Number(r[iBs]) || 0) : Number((montoUsd * tasa).toFixed(2));
    totalUsd += montoUsd;
    totalBs += tBs;

    filas.push({
      folio: String(iFolio >= 0 ? r[iFolio] : ''),
      fecha: fechaStr,
      ong,
      modalidad: mod,
      unidad: String(iUnidad >= 0 ? r[iUnidad] : '').trim(),
      responsable: String(iResp >= 0 ? r[iResp] : '').trim(),
      cedula: String(iCed >= 0 ? r[iCed] : '').trim(),
      telefono: String(iTel >= 0 ? r[iTel] : '').trim(),
      origen: String(iOri >= 0 ? r[iOri] : '').trim(),
      destino: String(iDest >= 0 ? r[iDest] : '').trim(),
      pax: String(iPax >= 0 ? r[iPax] : '').trim(),
      estado: String(iEst >= 0 ? r[iEst] : '').trim(),
      estadoHonorarios: (iHon >= 0 && String(r[iHon] || '').trim()) ? String(r[iHon]).trim().toUpperCase() : 'POR_CANCELAR',
      evidencias: iEvid >= 0 ? String(r[iEvid] || '') : '',
      montoUsd,
      tasaBcv: tasa,
      totalBs: tBs
    });
  }

  return {
    total: filas.length, fluvial, terrestre, diasActivos: diasSet.size,
    totalUsd: Number(totalUsd.toFixed(2)), totalBs: Number(totalBs.toFixed(2)), filas
  };
}
