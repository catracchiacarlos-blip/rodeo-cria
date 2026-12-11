/**
 * Servidor de Auditoría Campo (APSAVET) — Google Apps Script sobre una planilla propia.
 * Independiente de la app de cría: otra planilla, otra dirección /exec y otro código.
 *
 * Instalación (una sola vez, desde la compu):
 *  1. Crear una planilla nueva en Google Drive, por ejemplo "Auditoría Campo – servidor".
 *  2. Extensiones → Apps Script. Borrar lo que haya y pegar este archivo completo. Guardar.
 *  3. En el editor, elegir la función "configurar" arriba y tocar Ejecutar. Autorizar con tu cuenta.
 *     Crea la hoja "registros" y deja el código de acceso en AUDITORIA (se cambia en CODIGO_INICIAL o en
 *     Configuración del proyecto → Propiedades de la secuencia de comandos → CODIGO).
 *  4. Implementar → Nueva implementación → tipo "Aplicación web".
 *     Ejecutar como: Yo.  Quién tiene acceso: Cualquier usuario.  Implementar.
 *  5. Copiar la "URL de la aplicación web" (termina en /exec) y pasársela a Claude para cargarla en la app.
 *
 * Protocolo (el mismo que usa la app):
 *  GET  ?codigo=XXX&desde=ms  → {ok, rol, registros:[...], ahora}
 *  POST {codigo, ops:[registro,...]}  → {ok, n}
 * El administrador NO se define acá: se identifica en la app con su clave propia.
 */

var CODIGO_INICIAL = "AUDITORIA";
var HOJA = "registros";

function configurar() {
  var p = PropertiesService.getScriptProperties();
  if (!p.getProperty("CODIGO")) p.setProperty("CODIGO", CODIGO_INICIAL);
  hoja_();
  Logger.log("Listo. Código de acceso: " + p.getProperty("CODIGO"));
}

function hoja_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var h = ss.getSheetByName(HOJA);
  if (!h) {
    h = ss.insertSheet(HOJA);
    h.getRange(1, 1, 1, 5).setValues([["id", "tipo", "actualizado", "fecha_servidor", "json"]]);
    h.setFrozenRows(1);
  }
  return h;
}

function codigoOk_(c) {
  var cod = PropertiesService.getScriptProperties().getProperty("CODIGO") || CODIGO_INICIAL;
  return String(c || "").trim().toUpperCase() === String(cod).trim().toUpperCase();
}

function salida_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  try {
    var q = (e && e.parameter) || {};
    if (!codigoOk_(q.codigo)) return salida_({ ok: false, error: "CODIGO" });
    var desde = Number(q.desde) || 0;
    var h = hoja_(), n = h.getLastRow(), regs = [];
    if (n > 1) {
      var v = h.getRange(2, 1, n - 1, 5).getValues();
      for (var i = 0; i < v.length; i++) {
        if (Number(v[i][2]) >= desde && v[i][4]) {
          try { regs.push(JSON.parse(v[i][4])); } catch (_) {}
        }
      }
    }
    return salida_({ ok: true, rol: "campo", registros: regs, ahora: Date.now() });
  } catch (err) {
    return salida_({ ok: false, error: String(err) });
  }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var b = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    if (!codigoOk_(b.codigo)) return salida_({ ok: false, error: "CODIGO" });
    var ops = Array.isArray(b.ops) ? b.ops : [];
    if (!ops.length) return salida_({ ok: true, n: 0 });
    var h = hoja_(), n = h.getLastRow(), fila = {};
    if (n > 1) {
      var ids = h.getRange(2, 1, n - 1, 1).getValues();
      for (var i = 0; i < ids.length; i++) fila[String(ids[i][0])] = i + 2;
    }
    var ahora = Date.now(), nuevas = [];
    ops.forEach(function (r) {
      if (!r || !r.id) return;
      var txt = JSON.stringify(r);
      if (txt.length > 49000) throw new Error("Registro demasiado grande: " + r.id);
      var row = [String(r.id), String(r.tipo || ""), ahora, new Date(ahora), txt];
      if (fila[r.id] > 0) h.getRange(fila[r.id], 1, 1, 5).setValues([row]);
      else if (fila[r.id] < 0) nuevas[-fila[r.id] - 1] = row;
      else { nuevas.push(row); fila[r.id] = -nuevas.length; }
    });
    if (nuevas.length) h.getRange(h.getLastRow() + 1, 1, nuevas.length, 5).setValues(nuevas);
    return salida_({ ok: true, n: ops.length });
  } catch (err) {
    return salida_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}
