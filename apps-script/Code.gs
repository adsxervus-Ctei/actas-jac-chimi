/**
 * Acta Comunal · Chimí — envío del acta en PDF desde tu Gmail.
 *
 * 1. Cambia CLAVE por una palabra secreta larga (la misma que pondrás en la app, en Ajustes).
 * 2. Implementar → Nueva implementación → Tipo: Aplicación web.
 *    Ejecutar como: Yo.  Quién tiene acceso: Cualquier persona.
 * 3. Copia la URL que termina en /exec y pégala en la app (Menú → Ajustes).
 *
 * Cada destinatario recibe su propio correo (nadie ve los correos de los demás).
 * Una cuenta de Gmail gratuita puede enviar unos 100 correos al día con Apps Script.
 */
const CLAVE = 'CAMBIA-ESTA-CLAVE';
const MAX_DESTINATARIOS = 60;

function doPost(e) {
  try {
    const d = JSON.parse(e.postData.contents);
    if (!d || d.token !== CLAVE || CLAVE === 'CAMBIA-ESTA-CLAVE') return salida({ ok: false, error: 'Clave incorrecta o sin configurar en el script.' });

    if (d.accion === 'ping') return salida({ ok: true, cuota: MailApp.getRemainingDailyQuota() });

    if (d.accion === 'enviar') {
      const lista = (d.destinatarios || []).map(String).map(s => s.trim()).filter(s => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s));
      if (!lista.length) return salida({ ok: false, error: 'No hay destinatarios válidos.' });
      if (lista.length > MAX_DESTINATARIOS) return salida({ ok: false, error: 'Demasiados destinatarios (' + lista.length + ').' });
      const cuota = MailApp.getRemainingDailyQuota();
      if (cuota < lista.length) return salida({ ok: false, error: 'Cuota diaria de Gmail insuficiente: quedan ' + cuota + ' envíos hoy.' });
      if (!d.pdf) return salida({ ok: false, error: 'Falta el PDF.' });

      const nombre = String(d.archivo || 'Acta.pdf').replace(/[^\w.\-]/g, '_');
      const pdf = Utilities.newBlob(Utilities.base64Decode(d.pdf), 'application/pdf', nombre);
      const asunto = String(d.asunto || 'Acta de reunión').slice(0, 240);
      const cuerpo = String(d.cuerpo || '');
      let enviados = 0; const fallidos = [];
      lista.forEach(dest => {
        try {
          MailApp.sendEmail({ to: dest, subject: asunto, body: cuerpo, name: String(d.remitente || 'Junta de Acción Comunal').slice(0, 80), attachments: [pdf] });
          enviados++;
        } catch (err) { fallidos.push(dest); }
      });
      registrar(asunto, lista, enviados, fallidos);
      return salida({ ok: enviados > 0, enviados: enviados, fallidos: fallidos, error: enviados ? '' : 'Ningún correo se pudo enviar.' });
    }
    return salida({ ok: false, error: 'Acción no reconocida.' });
  } catch (err) {
    return salida({ ok: false, error: String(err && err.message || err) });
  }
}

function doGet() { return salida({ ok: true, servicio: 'Acta Comunal · Chimí' }); }

function salida(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

/* Deja constancia de cada envío en las propiedades del script (últimos 50). */
function registrar(asunto, lista, enviados, fallidos) {
  try {
    const p = PropertiesService.getScriptProperties();
    const log = JSON.parse(p.getProperty('envios') || '[]');
    log.unshift({ fecha: new Date().toISOString(), asunto: asunto, destinatarios: lista, enviados: enviados, fallidos: fallidos });
    p.setProperty('envios', JSON.stringify(log.slice(0, 50)));
  } catch (e) {}
}

/* Ejecútala una vez desde el editor para autorizar el envío de correos. */
function autorizar() { Logger.log('Cuota disponible hoy: ' + MailApp.getRemainingDailyQuota()); }
