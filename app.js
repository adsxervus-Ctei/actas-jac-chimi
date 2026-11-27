/* Acta Comunal · Chimí
   Aplicación web instalable (PWA) para registrar reuniones de la Junta de Acción Comunal
   con entidades, recoger firmas y evidencias, y generar el acta en PDF.
   Todo se guarda en el propio teléfono (IndexedDB). Funciona sin señal.
   El envío por correo usa un Google Apps Script propio (ver apps-script/Code.gs). */
'use strict';

/* =============================== UTILIDADES =============================== */
const $ = s => document.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const MESES = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
function hoyISO(){ const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0,10); }
function horaAhora(){ const d = new Date(); return String(d.getHours()).padStart(2,'0') + ':' + String(d.getMinutes()).padStart(2,'0'); }
function fechaLarga(iso){ if(!iso) return ''; const [a,m,d] = iso.split('-'); return (+d) + ' de ' + MESES[+m-1] + ' de ' + a; }
function horaLarga(hhmm){ if(!hhmm) return ''; let [h,m] = hhmm.split(':').map(Number); const pm = h >= 12; const h12 = h % 12 === 0 ? 12 : h % 12; return h12 + ':' + String(m).padStart(2,'0') + (pm ? ' p. m.' : ' a. m.'); }
function toast(t, ms){ const e = $('#toast'); e.textContent = t; e.classList.add('ver'); clearTimeout(toast._t); toast._t = setTimeout(() => e.classList.remove('ver'), ms || 2600); }
function getPath(o, p){ return p.split('.').reduce((a,k) => a == null ? a : a[k], o); }
function setPath(o, p, v){ const k = p.split('.'); let a = o; for(let i=0;i<k.length-1;i++){ a = a[k[i]]; } a[k[k.length-1]] = v; }

/* SHA-256 en JavaScript puro (funciona también fuera de https) */
function sha256(ascii){
  function rr(v,a){return (v>>>a)|(v<<(32-a));}
  const mp=Math.pow, mw=mp(2,32); let res='', words=[], i, j;
  const s=unescape(encodeURIComponent(ascii)); const bl=s.length*8;
  let hash=[], k=[], pc=0; const isC={};
  for(let c=2;pc<64;c++){ if(!isC[c]){ for(i=0;i<313;i+=c){isC[i]=c;} hash[pc]=(mp(c,.5)*mw)|0; k[pc++]=(mp(c,1/3)*mw)|0; } }
  hash=hash.slice(0,8);
  let str=s+'\x80'; while(str.length%64-56) str+='\x00';
  for(i=0;i<str.length;i++){ j=str.charCodeAt(i); words[i>>2]|=j<<((3-i)%4)*8; }
  words[words.length]=((bl/mw)|0); words[words.length]=bl;
  for(j=0;j<words.length;){
    const w=words.slice(j,j+=16); const oh=hash; hash=hash.slice(0,8);
    for(i=0;i<64;i++){
      const w15=w[i-15], w2=w[i-2]; const a=hash[0], e=hash[4];
      const t1=hash[7]+(rr(e,6)^rr(e,11)^rr(e,25))+((e&hash[5])^((~e)&hash[6]))+k[i]
        +(w[i]=(i<16)?w[i]:(w[i-16]+(rr(w15,7)^rr(w15,18)^(w15>>>3))+w[i-7]+(rr(w2,17)^rr(w2,19)^(w2>>>10)))|0);
      const t2=(rr(a,2)^rr(a,13)^rr(a,22))+((a&hash[1])^(a&hash[2])^(hash[1]&hash[2]));
      hash=[(t1+t2)|0].concat(hash); hash[4]=(hash[4]+t1)|0;
    }
    for(i=0;i<8;i++) hash[i]=(hash[i]+oh[i])|0;
  }
  for(i=0;i<8;i++){ for(j=3;j+1;j--){ const b=(hash[i]>>(j*8))&255; res+=((b<16)?0:'')+b.toString(16);} }
  return res;
}

/* Reducción de fotos: máximo 1400 px, JPEG calidad 0,72 */
function reducirImagen(file, max = 1400, q = 0.72){
  return new Promise((ok, mal) => {
    const fr = new FileReader();
    fr.onerror = () => mal(new Error('No se pudo leer la imagen'));
    fr.onload = () => {
      const im = new Image();
      im.onerror = () => mal(new Error('Formato de imagen no reconocido'));
      im.onload = () => {
        let { width:w, height:h } = im; const f = Math.min(1, max / Math.max(w, h));
        w = Math.round(w*f); h = Math.round(h*f);
        const c = document.createElement('canvas'); c.width = w; c.height = h;
        const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0,0,w,h); x.drawImage(im,0,0,w,h);
        ok({ img: c.toDataURL('image/jpeg', q), w, h });
      };
      im.src = fr.result;
    };
    fr.readAsDataURL(file);
  });
}
function pedirFoto(){
  return new Promise(ok => {
    const inp = $('#archivoFoto'); inp.value = '';
    inp.onchange = async () => {
      const f = inp.files && inp.files[0]; if(!f) return ok(null);
      try { toast('Procesando foto…'); ok(await reducirImagen(f)); } catch(e){ toast(e.message); ok(null); }
    };
    inp.click();
  });
}

/* =============================== ALMACENAMIENTO =============================== */
const DB = {
  _db: null,
  abrir(){ if(this._db) return Promise.resolve(this._db);
    return new Promise((ok, mal) => { const r = indexedDB.open('actaComunalChimi', 1);
      r.onupgradeneeded = () => { r.result.createObjectStore('reuniones', { keyPath: 'id' }); };
      r.onsuccess = () => { this._db = r.result; ok(r.result); }; r.onerror = () => mal(r.error); }); },
  async tx(modo, fn){ const db = await this.abrir(); return new Promise((ok, mal) => { const t = db.transaction('reuniones', modo); const st = t.objectStore('reuniones'); const r = fn(st); t.oncomplete = () => ok(r && r.result); t.onerror = () => mal(t.error); }); },
  guardar(o){ return this.tx('readwrite', st => st.put(o)); },
  leer(id){ return this.tx('readonly', st => st.get(id)); },
  todas(){ return this.tx('readonly', st => st.getAll()); },
  borrar(id){ return this.tx('readwrite', st => st.delete(id)); }
};
const AJ_DEF = { scriptUrl:'', token:'', jac:'', territorio:'Corregimiento de Chimí · San Martín de Loba (Bolívar)', remitente:'' };
function ajustes(){ try { return Object.assign({}, AJ_DEF, JSON.parse(localStorage.getItem('acta.ajustes') || '{}')); } catch(e){ return Object.assign({}, AJ_DEF); } }
function guardarAjustes(a){ try { localStorage.setItem('acta.ajustes', JSON.stringify(a)); } catch(e){} }

/* =============================== PLANTILLAS =============================== */
const TIPOS = ['Alcaldía','Personería','Inspección de Policía','Concejo','Junta de Acción Comunal','Comunidad','Otra entidad'];
function plantillaFiestas(){
  const aj = ajustes();
  return {
    id: uid(), creada: new Date().toISOString(), actualizada: new Date().toISOString(), plantilla: 'fiestas2026',
    numero: '', jac: aj.jac, territorio: aj.territorio,
    titulo: 'Reunión de socialización y análisis sobre el aprovechamiento económico de espacios durante las fiestas patronales de Chimí (5 al 10 de diciembre de 2026)',
    objetivo: 'analizar la ocupación y el aprovechamiento económico de los espacios ubicados alrededor de la tarima y en el espacio público durante las fiestas patronales de Chimí de 2026, los cobros, autorizaciones y contratos relacionados, y la participación de la comunidad',
    fecha: hoyISO(), horaIni: '', horaFin: '',
    lugar: 'Local de Publio Barros Canaval, corregimiento de Chimí, San Martín de Loba (Bolívar)',
    convocatoria: 'Invitación de la Junta del 17 de noviembre de 2026 a la Personería Municipal, la Inspección de Policía y la Oficina de Recaudo, para el 19 de noviembre de 2026 a las 2:30 p. m. A solicitud de las entidades invitadas, la reunión se aplazó y se reprogramó para esta fecha.',
    preside: '', secretario: '', grabacion: false, comunidadNum: '',
    orden: [
      'Instalación y verificación de asistentes.',
      'Constancias iniciales.',
      'Presentación de las entidades sobre el uso de los espacios durante las fiestas.',
      'Exposición de la comunidad y de la Junta de Acción Comunal.',
      'Preguntas sobre espacios, cobros, contratos, seguridad y acceso a los espectáculos.',
      'Compromisos.',
      'Proposiciones y varios.',
      'Lectura del acta y firmas.'
    ],
    asistentes: [],
    constancias: [
      { on:true, texto:'La firma de esta acta y de la planilla de asistencia acredita asistencia; no implica aprobación de lo tratado.' },
      { on:true, texto:'Lo tratado en esta reunión no sustituye la respuesta escrita al derecho de petición que presenta la Junta de Acción Comunal.' },
      { on:true, texto:'La información suministrada de forma verbal y sin soporte escrito se registra como tal.' },
      { on:false, texto:'Esta reunión no constituye consulta, concertación ni aprobación de las decisiones administrativas sobre el uso del espacio público durante las fiestas.' }
    ],
    temas: [
      tema('Espacios alrededor de la tarima, la plaza y las calles',
        '¿Se han ofrecido, asignado, cobrado o cedido espacios? ¿Dónde, a quién, por cuánto tiempo y con qué área? Pedir el plano.', ''),
      tema('Norma o acto que autoriza el uso del espacio público',
        '¿Hay decreto, resolución o acuerdo? Número, fecha, quién lo firmó, dónde se publicó. ¿Es anterior a la asignación de los espacios?',
        'El Decreto 1109 de 2026 (que adicionó el Decreto 1077 de 2015) permite que el alcalde reglamente por decreto el aprovechamiento económico del espacio público. La autorización debe ser previa y temporal.'),
      tema('Cobros: qué se cobra, quién lo creó y quién recauda',
        '¿Qué es cada cobro: impuesto, tasa, retribución por uso del espacio o precio de un particular? ¿Qué acto lo creó? ¿Quién recibe el dinero? ¿Hay recibo oficial?',
        'Los impuestos y tasas solo los crea el Concejo por acuerdo (art. 338 de la Constitución). La retribución por uso del espacio público puede fijarla el decreto del alcalde. Pedir recibo oficial por cada pago.'),
      tema('Contratista, operador u organizador de las fiestas',
        'Número del contrato y enlace en el SECOP. ¿El objeto incluye cobrar a los comerciantes? ¿Quién recibe el dinero y a dónde va?',
        'El arrendamiento de bienes de uso público está prohibido (Consejo de Estado, sentencia de unificación del 14 de agosto de 2018).'),
      tema('Naturaleza de los espacios (públicos o privados)',
        'Si dicen que un espacio es privado: pedir certificado de tradición o el inventario de espacio público.',
        'Las plazas y las calles son bienes de uso público (art. 674 del Código Civil; art. 5 de la Ley 9 de 1989).'),
      tema('Seguridad, gestión del riesgo y zonas de libre circulación',
        '¿Hay plan de seguridad, evacuación y control de aforo alrededor de la tarima? ¿Qué zonas quedan libres para circular?', ''),
      tema('Acceso a los espectáculos (gratuito o de pago)',
        '¿Habrá cerramientos, boletería o cobro por ingreso? ¿Con qué autorización?', ''),
      tema('Participación de la Junta, los comerciantes y las organizaciones de Chimí',
        '¿Se consultó a la Junta o a los comerciantes locales? ¿Habrá prioridad para los residentes? ¿Habrá mesa de concertación?',
        'El Decreto 1109 de 2026 prevé instancias de diálogo y mesas locales de concertación para el aprovechamiento del espacio público.'),
      tema('Recaudos de las fiestas de 2024 y 2025',
        '¿Cuánto se recaudó, quién lo recaudó y a qué cuenta o rubro ingresó?', '')
    ],
    situaciones: [
      sit('Las entidades informan que no se ha cobrado ni asignado ningún espacio',
        'Las entidades informaron que, a la fecha, no se ha cobrado ni asignado ningún espacio para las fiestas patronales de 2026.'),
      sit('Se cuestionó la legitimidad de la Junta',
        'Se cuestionó la legitimidad de la Junta para formular estas solicitudes. La Junta dejó constancia de que el derecho de petición corresponde a toda persona (art. 23 de la Constitución) y de que ejerce funciones de veeduría y control social (Ley 2166 de 2021, art. 16).'),
      sit('Se afirmó que la reunión reemplaza el derecho de petición',
        'La Junta dejó constancia de que esta reunión no sustituye la respuesta escrita al derecho de petición, que será radicado.'),
      sit('Se ofreció un espacio, apoyo o recursos a la Junta',
        'Se ofreció a la Junta: (describir). La Junta no aceptó ningún ofrecimiento en esta reunión. Cualquier decisión corresponde a sus órganos (junta directiva o asamblea) y, si implica recursos públicos, solo procede mediante convenio formal.'),
      sit('Una entidad citada no asistió o envió un delegado sin poder de decisión',
        'Se deja constancia de que (entidad) no asistió / asistió por medio de un delegado sin facultad de decisión.')
    ],
    constanciaLibre: '',
    intervenciones: [],
    varios: '',
    pendientes: '',
    compromisos: [
      comp('Entregar copia de los actos, contratos y autorizaciones sobre los espacios de las fiestas.', '2026-12-03'),
      comp('Entregar el plano de los espacios que se van a ocupar, con las tarifas y el responsable del recaudo.', '2026-12-03'),
      comp('Expedir recibo oficial por cada cobro que se realice.', ''),
      comp('Definir y respetar zonas de libre circulación y presentar el plan de seguridad de la tarima.', '2026-12-03'),
      comp('Informar si los espectáculos serán gratuitos.', '2026-12-03'),
      comp('Instalar una mesa de concertación con la Junta antes del 3 de diciembre de 2026.', '2026-12-03'),
      comp('Designar un enlace de la Alcaldía, con nombre y teléfono.', '2026-12-01'),
      comp('Hacer seguimiento a estos compromisos por parte de la Personería Municipal.', '')
    ],
    evidencias: [],
    envios: []
  };
}
function plantillaBlanca(){
  const r = plantillaFiestas();
  Object.assign(r, { plantilla:'blanca', titulo:'', objetivo:'', lugar:'', convocatoria:'', temas:[], situaciones:[], compromisos:[],
    orden:['Instalación y verificación de asistentes.','Desarrollo de los temas.','Compromisos.','Proposiciones y varios.','Lectura del acta y firmas.'] });
  r.constancias = r.constancias.slice(0,1);
  return r;
}
function tema(titulo, guia, ayuda){ return { id:uid(), titulo, guia, ayuda, info:'', quien:'', soporte:'', docRef:'', comunidad:'', fotos:[] }; }
function sit(etiqueta, texto){ return { id:uid(), etiqueta, texto, on:false }; }
function comp(texto, fecha){ return { id:uid(), texto, responsable:'', fecha, estado:'sin tratar', obs:'' }; }

/* =============================== ESTADO =============================== */
let R = null;          // reunión abierta
let TAB = 'reunion';
let _tGuardar = null;
function marcarCambio(redibujarCabecera){
  R.actualizada = new Date().toISOString();
  $('#estadoGuardado').textContent = 'guardando…';
  clearTimeout(_tGuardar);
  _tGuardar = setTimeout(async () => { try { await DB.guardar(R); $('#estadoGuardado').textContent = '✓ guardado'; } catch(e){ $('#estadoGuardado').textContent = '⚠ no guardó'; toast('No se pudo guardar: ' + e.message, 5000); } }, 350);
  if(redibujarCabecera) cabecera();
}
function cabecera(){
  $('#hTitulo').textContent = R ? (R.jac || 'Acta Comunal · Chimí') : 'Acta Comunal · Chimí';
  $('#hSub').textContent = R ? ((R.numero ? 'Acta N.º ' + R.numero + ' · ' : '') + (fechaLarga(R.fecha) || 'sin fecha')) : 'Sin reunión abierta';
}
async function abrir(id){ R = await DB.leer(id); localStorage.setItem('acta.ultima', id); cabecera(); irA('reunion'); }
async function nueva(tipo){ R = tipo === 'blanca' ? plantillaBlanca() : plantillaFiestas(); await DB.guardar(R); localStorage.setItem('acta.ultima', R.id); cabecera(); irA('reunion'); toast('Reunión creada'); }

/* =============================== NAVEGACIÓN =============================== */
function irA(tab){
  TAB = tab;
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  render(); window.scrollTo(0,0);
}
document.getElementById('tabs').addEventListener('click', e => { const b = e.target.closest('button'); if(!b) return; if(!R){ toast('Primero crea o abre una reunión'); return; } irA(b.dataset.tab); });
$('#btnMenu').addEventListener('click', menu);

function render(){
  const app = $('#app');
  if(!R){ app.innerHTML = vistaInicio(); return; }
  const f = { reunion: vistaReunion, asistentes: vistaAsistentes, desarrollo: vistaDesarrollo, compromisos: vistaCompromisos, evidencias: vistaEvidencias, acta: vistaActa }[TAB];
  app.innerHTML = avisoFirmas() + f();
  if(TAB === 'acta') pintarVistaPrevia();
}
function avisoFirmas(){
  if(!R || TAB === 'acta') return '';
  const n = R.asistentes.filter(a => a.firma).length;
  return n ? `<div class="alerta">Ya hay ${n} firma(s) en el acta. Si cambias el contenido, el PDF indicará que esas personas firmaron una versión anterior.</div>` : '';
}

/* ----------------------------- Inicio / menú ----------------------------- */
function vistaInicio(){
  return `<div class="card"><h2>Bienvenido</h2>
  <p>Esta aplicación registra la reunión, recoge firmas y fotos, y genera el acta en PDF. Todo queda guardado en este teléfono y funciona sin señal.</p>
  <div class="acciones"><button class="btn" data-acc="nuevaFiestas">Nueva reunión: fiestas patronales 2026</button>
  <button class="btn sec" data-acc="nuevaBlanca">Nueva reunión en blanco</button></div></div>
  <div class="card"><h2>Reuniones guardadas</h2><div id="listaReuniones"><p class="meta">Cargando…</p></div></div>`;
}
async function pintarListaReuniones(){
  const cont = $('#listaReuniones'); if(!cont) return;
  const todas = (await DB.todas()).sort((a,b) => (b.actualizada||'').localeCompare(a.actualizada||''));
  cont.innerHTML = todas.length ? todas.map(r => `<div class="item"><div class="cab"><div><b>${esc(r.titulo || 'Sin título')}</b>
    <div class="meta">${esc(fechaLarga(r.fecha))} · ${r.asistentes.length} asistentes · ${r.asistentes.filter(a=>a.firma).length} firmas</div></div></div>
    <div class="acciones"><button class="btn peq" data-acc="abrir" data-id="${r.id}">Abrir</button>
    <button class="btn peq gris" data-acc="borrarReunion" data-id="${r.id}">Borrar</button></div></div>`).join('') : '<p class="meta">Todavía no hay reuniones.</p>';
}
function menu(){
  modal(`<h2 style="margin-top:0">Menú</h2>
  <div class="acciones" style="flex-direction:column;align-items:stretch">
    <button class="btn sec" data-acc="inicio">Reuniones (abrir o crear)</button>
    <button class="btn sec" data-acc="ajustes">Ajustes: nombre de la Junta y envío de correos</button>
    <button class="btn sec" data-acc="exportar" ${R?'':'disabled'}>Guardar respaldo de esta reunión (.json)</button>
    <button class="btn sec" data-acc="importar">Cargar un respaldo (.json)</button>
    <button class="btn gris" data-acc="cerrarModal">Cerrar</button>
  </div>
  <p class="meta" style="margin-top:12px">Consejo: guarda un respaldo al terminar la reunión y envíalo a tu correo o a WhatsApp. Si se borran los datos del navegador, el respaldo permite recuperarla.</p>`);
}
function vistaAjustes(){
  const a = ajustes();
  modal(`<h2 style="margin-top:0">Ajustes</h2>
  <label>Nombre exacto de la Junta (como aparece en el certificado)</label>
  <input type="text" id="ajJac" value="${esc(a.jac)}" placeholder="Junta de Acción Comunal … de Chimí">
  <label>Territorio (segunda línea del encabezado)</label>
  <input type="text" id="ajTer" value="${esc(a.territorio)}">
  <h3 style="margin-top:16px">Envío por correo</h3>
  <p class="guia">Pega aquí la dirección de la aplicación web de Google Apps Script y la clave que pusiste en el script. Los pasos están en el archivo README del repositorio.</p>
  <label>Dirección del Apps Script (termina en /exec)</label>
  <input type="url" id="ajUrl" value="${esc(a.scriptUrl)}" placeholder="https://script.google.com/macros/s/…/exec">
  <label>Clave secreta</label>
  <input type="password" id="ajTok" value="${esc(a.token)}">
  <label>Nombre del remitente en los correos</label>
  <input type="text" id="ajRem" value="${esc(a.remitente)}" placeholder="Junta de Acción Comunal de Chimí">
  <div class="acciones"><button class="btn" data-acc="guardarAjustes">Guardar</button><button class="btn gris" data-acc="cerrarModal">Cancelar</button>
  <button class="btn sec" data-acc="probarScript">Probar conexión</button></div>`);
}

/* ----------------------------- Pestaña Reunión ----------------------------- */
function campo(et, path, tipo='text', ph=''){
  const v = getPath(R, path) ?? '';
  if(tipo === 'area') return `<label>${et}</label><textarea data-p="${path}" placeholder="${esc(ph)}">${esc(v)}</textarea>`;
  return `<label>${et}</label><input type="${tipo}" data-p="${path}" value="${esc(v)}" placeholder="${esc(ph)}">`;
}
function vistaReunion(){
  const sinJac = !R.jac ? `<div class="alerta">Falta el <b>nombre exacto de la Junta</b>. Escríbelo como aparece en el certificado (el documento anterior decía «Barrio Centro» y en otros «Central»; hay que aclararlo).</div>` : '';
  return `<div class="card"><h2>Datos de la reunión</h2>${sinJac}
    ${campo('Nombre exacto de la Junta','jac','text','Junta de Acción Comunal … de Chimí')}
    ${campo('Territorio','territorio')}
    <div class="fila">${campo('Número del acta','numero','text','Ej.: 012-2026')}${campo('Fecha','fecha','date')}</div>
    <div class="fila"><div>${campo('Hora de inicio','horaIni','time')}<button class="btn peq sec" data-acc="horaYa" data-campo="horaIni">Poner hora actual</button></div>
    <div>${campo('Hora de cierre','horaFin','time')}<button class="btn peq sec" data-acc="horaYa" data-campo="horaFin">Poner hora actual</button></div></div>
    ${campo('Título de la reunión','titulo','area')}
    ${campo('Objetivo (completa la frase «…con el fin de»)','objetivo','area')}
    ${campo('Lugar','lugar')}
    ${campo('Convocatoria (quién convocó, cuándo y cómo)','convocatoria','area')}
    <div class="fila">${campo('Presidió la reunión','preside','text','Nombre y cargo')}${campo('Secretario(a) de la reunión','secretario','text','Nombre y cargo')}</div>
    <label>Grabación</label>
    <div class="check"><input type="checkbox" data-p="grabacion" ${R.grabacion?'checked':''}><div>Se anunció al inicio que la reunión se grabaría en audio, sin objeción de los asistentes.</div></div>
  </div>
  <div class="card"><h2>Orden del día</h2>
    ${R.orden.map((o,i) => `<div style="display:flex;gap:6px;align-items:center;margin:6px 0"><b style="width:22px">${i+1}.</b><input type="text" data-p="orden.${i}" value="${esc(o)}"><button class="btn peq gris" data-acc="quitarOrden" data-i="${i}" aria-label="Quitar">✕</button></div>`).join('')}
    <div class="acciones"><button class="btn peq sec" data-acc="agregarOrden">+ Agregar punto</button></div>
  </div>
  <div class="card"><h2>Constancias iniciales</h2><p class="guia">Se leen al comenzar. Marca las que se dejaron. Puedes corregir el texto.</p>
    ${R.constancias.map((c,i) => `<div class="check"><input type="checkbox" data-p="constancias.${i}.on" ${c.on?'checked':''}><div style="flex:1"><textarea data-p="constancias.${i}.texto">${esc(c.texto)}</textarea></div></div>`).join('')}
    <div class="acciones"><button class="btn peq sec" data-acc="agregarConstancia">+ Agregar constancia</button></div>
  </div>`;
}

/* ----------------------------- Pestaña Asistentes ----------------------------- */
function vistaAsistentes(){
  const porTipo = TIPOS.map(t => ({ t, l: R.asistentes.map((a,i)=>({a,i})).filter(x => x.a.tipo === t) })).filter(g => g.l.length);
  return `<div class="card"><h2>Asistentes</h2>
    <p class="guia">Registra a cada persona al llegar. La firma se toma al final, en la pestaña <b>Acta</b>, después de leer el acta.</p>
    <div class="acciones">${['Alcaldía','Personería','Inspección de Policía','Junta de Acción Comunal','Comunidad','Otra entidad'].map(t => `<button class="btn peq sec" data-acc="nuevoAsistente" data-tipo="${t}">+ ${t}</button>`).join('')}</div>
    <p class="contador" style="margin-top:10px">${R.asistentes.length} registrados · ${R.asistentes.filter(a=>a.firma).length} firmaron · ${R.asistentes.filter(a=>a.correo).length} con correo</p>
  </div>
  ${porTipo.map(g => `<div class="card"><h3>${esc(g.t)}</h3>${g.l.map(({a,i}) => `<div class="item"><div class="cab"><div><b>${esc(a.nombre || '(sin nombre)')}</b>
    <div class="meta">${esc([a.cargo, a.entidad].filter(Boolean).join(' · '))}${a.doc ? ' · C.C. ' + esc(a.doc) : ''}</div>
    <div class="meta">${a.correo ? '✉️ ' + esc(a.correo) : 'Sin correo'}${a.tel ? ' · ☎ ' + esc(a.tel) : ''}</div></div>
    <div>${a.firma ? `<img class="firmaMini" src="${a.firma}" alt="firma">` : a.noFirma ? '<span class="badge av">No firmó</span>' : '<span class="badge">Sin firma</span>'}</div></div>
    <div class="acciones"><button class="btn peq sec" data-acc="editarAsistente" data-i="${i}">Editar</button><button class="btn peq gris" data-acc="quitarAsistente" data-i="${i}">Quitar</button></div></div>`).join('')}</div>`).join('')}
  <div class="card"><h2>Comunidad en planilla física</h2>
    ${campo('Número de personas de la comunidad que firmaron la planilla en papel','comunidadNum','number','Ej.: 35')}
    <p class="guia">La foto de la planilla se sube en <b>Evidencias</b> y queda como anexo del acta.</p></div>`;
}
function formAsistente(i, tipo){
  const a = i == null ? { id:uid(), tipo, nombre:'', cargo:'', entidad: tipo === 'Comunidad' ? 'Comunidad de Chimí' : tipo === 'Junta de Acción Comunal' ? (R.jac || 'Junta de Acción Comunal de Chimí') : tipo === 'Otra entidad' ? '' : (tipo === 'Alcaldía' ? 'Alcaldía de San Martín de Loba' : tipo + ' de San Martín de Loba'), doc:'', correo:'', tel:'', enviar:true, firma:null } : R.asistentes[i];
  modal(`<h2 style="margin-top:0">${i == null ? 'Nuevo asistente' : 'Editar asistente'}</h2>
  <label>Sector</label><select id="asTipo">${TIPOS.map(t => `<option ${t===a.tipo?'selected':''}>${t}</option>`).join('')}</select>
  <label>Nombre completo</label><input type="text" id="asNom" value="${esc(a.nombre)}" autocomplete="off">
  <div class="fila"><div><label>Cargo</label><input type="text" id="asCar" value="${esc(a.cargo)}" placeholder="Ej.: Personero(a), Inspector(a), Presidente(a)"></div>
  <div><label>Entidad u organización</label><input type="text" id="asEnt" value="${esc(a.entidad)}"></div></div>
  <div class="fila"><div><label>Cédula</label><input type="text" id="asDoc" inputmode="numeric" value="${esc(a.doc)}"></div>
  <div><label>Teléfono</label><input type="tel" id="asTel" value="${esc(a.tel)}"></div></div>
  <label>Correo electrónico (para enviarle el acta)</label><input type="email" id="asCor" value="${esc(a.correo)}" autocomplete="off">
  <div class="check"><input type="checkbox" id="asEnv" ${a.enviar!==false?'checked':''}><div>Enviarle el acta en PDF a este correo</div></div>
  <div class="acciones"><button class="btn" data-acc="guardarAsistente" data-i="${i == null ? '' : i}" data-id="${a.id}">Guardar</button><button class="btn gris" data-acc="cerrarModal">Cancelar</button></div>`);
  setTimeout(() => $('#asNom') && $('#asNom').focus(), 60);
}

/* ----------------------------- Pestaña Desarrollo ----------------------------- */
const SOPORTES = { si:'Entregó copia', mostrado:'Lo mostró, sin copia', no:'Sin soporte (verbal)' };
function estadoTema(t){ const n = [t.info,t.quien,t.soporte,t.docRef,t.comunidad].filter(Boolean).length + t.fotos.length; return n ? (t.info ? 'ok' : 'av') : ''; }
function vistaDesarrollo(){
  return `<div class="card"><h2>Intervenciones</h2><p class="guia">Anota rápido quién habló y lo esencial. La hora se pone sola.</p>
    <div class="fila"><div><label>Quién interviene</label><input type="text" id="intQuien" list="listaNombres" placeholder="Nombre o cargo"></div>
    <div><label>Hora</label><input type="time" id="intHora" value="${horaAhora()}"></div></div>
    <datalist id="listaNombres">${R.asistentes.map(a => `<option value="${esc(a.nombre + (a.cargo ? ' (' + a.cargo + ')' : ''))}">`).join('')}</datalist>
    <label>Lo que dijo</label><textarea id="intTexto" placeholder="Síntesis fiel, sin opiniones"></textarea>
    <div class="acciones"><button class="btn" data-acc="agregarIntervencion">Agregar intervención</button></div>
    ${R.intervenciones.length ? R.intervenciones.map((x,i) => `<div class="item"><div class="cab"><div><b>${esc(horaLarga(x.hora))} · ${esc(x.quien || 'Sin nombre')}</b></div><button class="btn peq gris" data-acc="quitarIntervencion" data-i="${i}">✕</button></div>
      <textarea data-p="intervenciones.${i}.texto">${esc(x.texto)}</textarea></div>`).join('') : '<p class="meta">Sin intervenciones registradas.</p>'}
  </div>
  <div class="card"><h2>Temas</h2><p class="guia">Abre cada tema cuando se trate. Pregunta siempre: <b>¿nos deja copia? ¿número y fecha? ¿quién lo firmó? ¿dónde se publicó?</b></p>
    ${R.temas.map((t,i) => { const e = estadoTema(t); return `<details class="tema" ${t._abierto?'open':''} data-tema="${i}"><summary><span>${i+1}. ${esc(t.titulo)}</span><span class="badge ${e}">${e==='ok'?'Tratado':e==='av'?'Incompleto':'Pendiente'}</span></summary><div class="cuerpo">
      ${t.guia ? `<p class="guia">❓ ${esc(t.guia)}</p>` : ''}${t.ayuda ? `<div class="ayuda">⚖️ ${esc(t.ayuda)}</div>` : ''}
      <label>Información que dieron las entidades</label><textarea data-p="temas.${i}.info">${esc(t.info)}</textarea>
      <label>Quién lo informó</label><input type="text" data-p="temas.${i}.quien" list="listaNombres" value="${esc(t.quien)}">
      <label>Soporte</label><div class="chips">${Object.entries(SOPORTES).map(([k,v]) => `<button class="chip ${t.soporte===k?'on':''}" data-acc="soporte" data-i="${i}" data-v="${k}">${v}</button>`).join('')}</div>
      <label>Documento mencionado (tipo, número, fecha, firmante, publicación)</label><input type="text" data-p="temas.${i}.docRef" value="${esc(t.docRef)}" placeholder="Ej.: Decreto 045 del 20 nov. 2026, firmado por el alcalde, publicado en la web">
      <label>Observaciones de la comunidad y de la Junta</label><textarea data-p="temas.${i}.comunidad">${esc(t.comunidad)}</textarea>
      <label>Fotos de documentos de este tema</label>
      <div class="fotos">${t.fotos.map((f,j) => `<div class="foto"><img src="${f.img}" alt=""><button data-acc="quitarFotoTema" data-i="${i}" data-j="${j}">✕</button><input type="text" data-p="temas.${i}.fotos.${j}.desc" value="${esc(f.desc)}" placeholder="Qué es"></div>`).join('')}</div>
      <div class="acciones"><button class="btn peq sec" data-acc="fotoTema" data-i="${i}">📷 Agregar foto</button>${R.plantilla==='blanca'?`<button class="btn peq gris" data-acc="quitarTema" data-i="${i}">Quitar tema</button>`:''}</div>
    </div></details>`; }).join('')}
    <div class="acciones"><button class="btn peq sec" data-acc="agregarTema">+ Agregar tema</button></div>
  </div>
  <div class="card"><h2>Situaciones para dejar constancia</h2><p class="guia">Si pasa alguna, márcala y ajusta el texto. Quedará en el acta.</p>
    ${R.situaciones.map((s,i) => `<div class="check"><input type="checkbox" data-p="situaciones.${i}.on" ${s.on?'checked':''}><div style="flex:1"><b style="font-size:14px">${esc(s.etiqueta)}</b><textarea data-p="situaciones.${i}.texto">${esc(s.texto)}</textarea></div></div>`).join('') || '<p class="meta">Sin situaciones predefinidas.</p>'}
    ${campo('Otras constancias de la comunidad o de la Junta','constanciaLibre','area','Una por línea')}
  </div>
  <div class="card"><h2>Proposiciones y varios</h2>${campo('','varios','area')}</div>`;
}

/* ----------------------------- Pestaña Compromisos ----------------------------- */
const ESTADOS = ['sin tratar','aceptado','aceptado parcialmente','no aceptado'];
function vistaCompromisos(){
  return `<div class="card"><h2>Compromisos</h2><p class="guia">Pide cada uno con <b>responsable y fecha antes del 4 de diciembre</b>. Los que queden «sin tratar» se listan aparte en el acta.</p>
  ${R.compromisos.map((c,i) => `<div class="item"><div class="cab"><b style="font-size:14.5px">${i+1}.</b><button class="btn peq gris" data-acc="quitarCompromiso" data-i="${i}">✕</button></div>
    <textarea data-p="compromisos.${i}.texto" style="min-height:56px">${esc(c.texto)}</textarea>
    <div class="chips">${ESTADOS.map(s => `<button class="chip ${c.estado===s?'on':''}" data-acc="estadoComp" data-i="${i}" data-v="${s}">${s}</button>`).join('')}</div>
    <div class="fila"><div><label>Responsable (entidad y persona)</label><input type="text" data-p="compromisos.${i}.responsable" list="listaNombres2" value="${esc(c.responsable)}"></div>
    <div><label>Fecha límite</label><input type="date" data-p="compromisos.${i}.fecha" value="${esc(c.fecha)}"></div></div>
    <label>Observación</label><input type="text" data-p="compromisos.${i}.obs" value="${esc(c.obs)}"></div>`).join('')}
  <datalist id="listaNombres2">${R.asistentes.map(a => `<option value="${esc([a.entidad, a.nombre].filter(Boolean).join(' – '))}">`).join('')}</datalist>
  <div class="acciones"><button class="btn peq sec" data-acc="agregarCompromiso">+ Agregar compromiso</button></div></div>
  <div class="card"><h2>Puntos sin acuerdo o pendientes</h2>${campo('','pendientes','area','Lo que quedó sin resolver')}</div>`;
}

/* ----------------------------- Pestaña Evidencias ----------------------------- */
const TIPOS_EV = { planilla:'Planilla de asistencia', documento:'Documento presentado', otra:'Otra evidencia' };
function vistaEvidencias(){
  return `<div class="card"><h2>Evidencias</h2><p class="guia">Sube la foto de la <b>planilla firmada</b> y de cualquier documento. Se anexan al final del acta en el orden en que aparecen aquí. Las fotos de cada tema (en Desarrollo) también se anexan.</p>
  <div class="acciones">${Object.entries(TIPOS_EV).map(([k,v]) => `<button class="btn peq sec" data-acc="fotoEvidencia" data-tipo="${k}">📷 ${v}</button>`).join('')}</div>
  ${R.evidencias.map((e,i) => `<div class="item"><div class="cab"><b>${esc(TIPOS_EV[e.tipo] || 'Evidencia')}</b><button class="btn peq gris" data-acc="quitarEvidencia" data-i="${i}">✕</button></div>
    <img src="${e.img}" alt="" style="max-width:100%;max-height:260px;border-radius:8px;margin-top:6px">
    <label>Descripción</label><input type="text" data-p="evidencias.${i}.desc" value="${esc(e.desc)}"></div>`).join('') || '<p class="meta">Sin evidencias todavía.</p>'}
  </div>`;
}

/* ----------------------------- Pestaña Acta ----------------------------- */
function revisar(){
  const f = [], a = [];
  if(!R.jac) f.push('Falta el nombre exacto de la Junta (pestaña Reunión).');
  if(!R.fecha) f.push('Falta la fecha.');
  if(!R.horaIni) f.push('Falta la hora de inicio.');
  if(!R.horaFin) a.push('Falta la hora de cierre (ponla al terminar).');
  if(!R.lugar) f.push('Falta el lugar.');
  if(!R.preside) a.push('No se indicó quién presidió.');
  if(!R.secretario) a.push('No se indicó quién fue secretario(a) de la reunión.');
  if(!R.asistentes.length) f.push('No hay asistentes registrados.');
  if(!R.numero) a.push('El acta no tiene número.');
  const sinNom = R.asistentes.filter(x => !x.nombre).length; if(sinNom) f.push(sinNom + ' asistente(s) sin nombre.');
  const sinFirma = R.asistentes.filter(x => !x.firma && !x.noFirma).length; if(sinFirma) a.push(sinFirma + ' asistente(s) sin firma ni constancia de no firma.');
  if(!R.evidencias.some(e => e.tipo === 'planilla')) a.push('No se ha subido la foto de la planilla de asistencia.');
  const h = hashActa(); const viejas = R.asistentes.filter(x => x.firma && x.firmaHash && x.firmaHash !== h).length;
  if(viejas) a.push(viejas + ' firma(s) corresponden a una versión anterior del texto. Pídeles que vuelvan a firmar si el cambio fue de fondo.');
  return { f, a };
}
function vistaActa(){
  const { f, a } = revisar(); const h = hashActa(); const aj = ajustes();
  const conCorreo = R.asistentes.filter(x => x.correo && x.enviar !== false);
  return `<div class="card"><h2>Revisión antes de generar</h2>
    ${f.length ? `<div class="error"><b>Falta:</b><ul class="lista-ver">${f.map(x=>`<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
    ${a.length ? `<div class="alerta"><b>Revisa:</b><ul class="lista-ver">${a.map(x=>`<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
    ${!f.length && !a.length ? '<div class="ayuda">Todo listo para generar el acta.</div>' : ''}
  </div>
  <div class="card"><h2>Firmas</h2><p class="guia">Lee el acta en voz alta (vista previa abajo). Luego cada persona firma en la pantalla. Quien firme con salvedad puede escribir su observación. Código del texto actual: <b>${h.slice(0,10)}</b></p>
    ${R.asistentes.map((x,i) => `<div class="item"><div class="cab"><div><b>${esc(x.nombre || '(sin nombre)')}</b><div class="meta">${esc([x.cargo,x.entidad].filter(Boolean).join(' · '))}</div>
      ${x.firma && x.firmaHash && x.firmaHash !== h ? '<div class="meta" style="color:#b45309">⚠ Firmó una versión anterior</div>' : ''}${x.obsFirma ? `<div class="meta">Con observación: ${esc(x.obsFirma)}</div>` : ''}${x.noFirma ? `<div class="meta">No firmó: ${esc(x.noFirma)}</div>` : ''}</div>
      <div>${x.firma ? `<img class="firmaMini" src="${x.firma}" alt="firma">` : ''}</div></div>
      <div class="acciones"><button class="btn peq" data-acc="firmar" data-i="${i}">${x.firma ? 'Volver a firmar' : 'Firmar'}</button>
      <button class="btn peq sec" data-acc="noFirma" data-i="${i}">No firma</button>${x.firma || x.noFirma ? `<button class="btn peq gris" data-acc="borrarFirma" data-i="${i}">Borrar firma</button>` : ''}</div></div>`).join('') || '<p class="meta">Registra primero a los asistentes.</p>'}
  </div>
  <div class="card"><h2>Generar y enviar</h2>
    <div class="acciones"><button class="btn" data-acc="pdfDescargar" ${f.length?'disabled':''}>⬇️ Descargar PDF</button>
    <button class="btn sec" data-acc="pdfAbrir" ${f.length?'disabled':''}>🖨️ Abrir para imprimir</button>
    <button class="btn sec" data-acc="pdfCompartir" ${f.length?'disabled':''}>📤 Compartir (WhatsApp…)</button></div>
    <h3 style="margin-top:16px">Enviar por correo</h3>
    ${aj.scriptUrl ? '' : '<div class="alerta">Falta configurar el envío por correo en Menú → Ajustes.</div>'}
    <p class="guia">${conCorreo.length} destinatario(s): ${esc(conCorreo.map(x => x.correo).join(', ') || 'ninguno')}</p>
    <label>Otros correos (separados por coma)</label><input type="text" id="correosExtra" placeholder="personeria@…, alcaldia@…">
    <div class="acciones"><button class="btn" data-acc="enviarCorreos" ${f.length || !aj.scriptUrl ? 'disabled' : ''}>✉️ Enviar acta por correo</button></div>
    ${R.envios.length ? `<p class="meta" style="margin-top:10px">Envíos: ${R.envios.map(e => esc(new Date(e.fecha).toLocaleString('es-CO') + ' → ' + e.n + ' correo(s)' + (e.error ? ' (error: ' + e.error + ')' : ''))).join('<br>')}</p>` : ''}
  </div>
  <div class="card"><h2>Vista previa del acta</h2><div class="vista" id="vistaPrevia"></div></div>`;
}

/* =============================== CONTENIDO DEL ACTA =============================== */
/* Un solo modelo de bloques alimenta la vista previa, el PDF y el código de verificación. */
function bloquesActa(){
  const B = []; const p = (texto, o={}) => B.push(Object.assign({ t:'p', texto: String(texto).replace(/([ap]\. m)\.\./g, '$1.') }, o)); const h = texto => B.push({ t:'h', texto });
  const jac = R.jac || '[NOMBRE DE LA JUNTA]';
  B.push({ t:'titulo', lineas: [jac.toUpperCase(), R.territorio || ''], acta: 'ACTA DE REUNIÓN N.º ' + (R.numero || '______'), sub: R.titulo || '' });
  h('1. DATOS DE LA REUNIÓN');
  B.push({ t:'kv', filas: [
    ['Fecha', fechaLarga(R.fecha)], ['Hora de inicio', horaLarga(R.horaIni)], ['Hora de cierre', horaLarga(R.horaFin)],
    ['Lugar', R.lugar], ['Convocatoria', R.convocatoria], ['Presidió', R.preside], ['Secretario(a) de la reunión', R.secretario]
  ].filter(x => x[1]) });
  p(`El ${fechaLarga(R.fecha) || '________'}${R.horaIni ? ', siendo las ' + horaLarga(R.horaIni) : ''}, en el lugar indicado, se reunieron las personas que se relacionan a continuación${R.objetivo ? ', con el fin de ' + R.objetivo.replace(/\.$/,'') : ''}.`);

  h('2. ASISTENTES');
  const orden = a => { const k = TIPOS.indexOf(a.tipo); return k < 0 ? 99 : k; };
  const lista = R.asistentes.slice().sort((a,b) => orden(a) - orden(b));
  B.push({ t:'tabla', cab:['N.º','Nombre','Cargo','Entidad o sector','Documento'], anchos:[.07,.29,.2,.27,.17],
    filas: lista.map((a,i) => [String(i+1), a.nombre, a.cargo, a.entidad || a.tipo, a.doc ? 'C.C. ' + a.doc : '']) });
  const tienePlanilla = R.evidencias.some(e => e.tipo === 'planilla');
  if(R.comunidadNum || tienePlanilla) p(`${R.comunidadNum ? 'Además, ' + R.comunidadNum + ' persona(s) de la comunidad firmaron la planilla de asistencia física. ' : ''}${tienePlanilla ? 'La planilla de asistencia se anexa y hace parte integral de esta acta.' : ''}`);

  h('3. ORDEN DEL DÍA');
  B.push({ t:'lista', items: R.orden.filter(Boolean) });

  const cons = R.constancias.filter(c => c.on && c.texto).map(c => c.texto);
  if(R.grabacion) cons.push('Se anunció al inicio que la reunión sería grabada en audio, sin objeción de los asistentes.');
  h('4. CONSTANCIAS INICIALES');
  if(cons.length) B.push({ t:'lista', items: cons }); else p('No se dejaron constancias iniciales.');

  h('5. DESARROLLO DE LA REUNIÓN');
  let nAnexo = 0; const anexos = [];
  R.evidencias.filter(e => e.tipo === 'planilla').forEach(e => anexos.push({ n: ++nAnexo, desc: e.desc || 'Planilla de asistencia', img: e.img }));
  const tratados = R.temas.filter(t => estadoTema(t)); const noTratados = R.temas.filter(t => !estadoTema(t));
  let k = 0;
  tratados.forEach(t => {
    k++; B.push({ t:'h2', texto: '5.' + k + '. ' + t.titulo });
    if(t.info) p('Información suministrada: ' + t.info);
    if(t.quien) p('Informó: ' + t.quien + '.');
    if(t.soporte) p('Soporte: ' + ({ si:'se entregó copia del documento.', mostrado:'el documento se mostró, pero no se entregó copia.', no:'no se presentó soporte; la información fue verbal.' })[t.soporte]);
    if(t.docRef) p('Documento mencionado: ' + t.docRef + '.');
    if(t.comunidad) p('Observaciones de la comunidad y de la Junta: ' + t.comunidad);
    if(t.fotos.length){ const ini = nAnexo + 1; t.fotos.forEach(f => anexos.push({ n: ++nAnexo, desc: (f.desc || 'Documento') + ' (tema 5.' + k + ')', img: f.img })); p('Evidencia fotográfica: anexo' + (t.fotos.length > 1 ? 's ' + ini + ' a ' + nAnexo : ' ' + ini) + '.'); }
  });
  if(R.intervenciones.length){
    k++; B.push({ t:'h2', texto: '5.' + k + '. Intervenciones registradas' });
    B.push({ t:'tabla', cab:['Hora','Interviene','Síntesis'], anchos:[.14,.26,.6], filas: R.intervenciones.map(x => [horaLarga(x.hora), x.quien, x.texto]) });
  }
  if(!tratados.length && !R.intervenciones.length) p('No se registró desarrollo de temas.');
  if(noTratados.length) p('Temas previstos que no se trataron: ' + noTratados.map(t => t.titulo).join('; ') + '.');
  if(R.varios){ k++; B.push({ t:'h2', texto: '5.' + k + '. Proposiciones y varios' }); p(R.varios); }

  const cons2 = R.situaciones.filter(s => s.on && s.texto).map(s => s.texto).concat((R.constanciaLibre || '').split('\n').map(s => s.trim()).filter(Boolean));
  h('6. CONSTANCIAS');
  if(cons2.length) B.push({ t:'lista', items: cons2 }); else p('No se dejaron constancias adicionales.');

  h('7. COMPROMISOS');
  const trat = R.compromisos.filter(c => c.estado && c.estado !== 'sin tratar' && c.texto);
  if(trat.length) B.push({ t:'tabla', cab:['N.º','Compromiso','Responsable','Fecha límite','Estado','Observación'], anchos:[.06,.32,.2,.13,.13,.16],
    filas: trat.map((c,i) => [String(i+1), c.texto, c.responsable, fechaLarga(c.fecha), c.estado.charAt(0).toUpperCase() + c.estado.slice(1), c.obs]) });
  else p('No se adquirieron compromisos.');
  const sinT = R.compromisos.filter(c => (!c.estado || c.estado === 'sin tratar') && c.texto);
  if(sinT.length) p('Compromisos solicitados por la Junta que no fueron tratados: ' + sinT.map(c => { const x = c.texto.replace(/\.$/,''); return x.charAt(0).toLowerCase() + x.slice(1); }).join('; ') + '.');

  if(R.pendientes){ h('8. PUNTOS SIN ACUERDO O PENDIENTES'); p(R.pendientes); }

  h((R.pendientes ? '9' : '8') + '. CIERRE');
  p(`Agotado el orden del día, se dio por terminada la reunión${R.horaFin ? ' siendo las ' + horaLarga(R.horaFin) : ''}. El acta fue leída a los asistentes. Firman quienes así lo decidieron. La firma acredita asistencia y no implica aprobación de lo tratado. Las observaciones de quienes firmaron con salvedad se registran junto a su firma.`);

  R.evidencias.filter(e => e.tipo !== 'planilla').forEach(e => anexos.push({ n: ++nAnexo, desc: e.desc || TIPOS_EV[e.tipo], img: e.img }));
  return { B, anexos };
}
function textoPlano(){ const { B, anexos } = bloquesActa(); return JSON.stringify({ B, a: anexos.map(x => [x.n, x.desc, x.img.length]) }); }
function hashActa(){ return sha256(textoPlano()); }

function pintarVistaPrevia(){
  const v = $('#vistaPrevia'); if(!v) return;
  const { B, anexos } = bloquesActa(); let html = '';
  B.forEach(b => {
    if(b.t === 'titulo') html += `<h4>${esc(b.lineas[0])}</h4><div style="text-align:center;font-size:13px">${esc(b.lineas[1])}</div><h4 style="margin-top:14px">${esc(b.acta)}</h4><p style="text-align:center"><i>${esc(b.sub)}</i></p>`;
    else if(b.t === 'h') html += `<h5>${esc(b.texto)}</h5>`;
    else if(b.t === 'h2') html += `<p><b>${esc(b.texto)}</b></p>`;
    else if(b.t === 'p') html += `<p>${esc(b.texto)}</p>`;
    else if(b.t === 'lista') html += `<ol>${b.items.map(i => `<li>${esc(i)}</li>`).join('')}</ol>`;
    else if(b.t === 'kv') html += `<table>${b.filas.map(f => `<tr><th style="width:32%">${esc(f[0])}</th><td>${esc(f[1])}</td></tr>`).join('')}</table>`;
    else if(b.t === 'tabla') html += `<table><tr>${b.cab.map(c => `<th>${esc(c)}</th>`).join('')}</tr>${b.filas.map(f => `<tr>${f.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</table>`;
  });
  html += `<h5>FIRMAS</h5><p>${R.asistentes.map(a => esc(a.nombre) + (a.firma ? ' ✍️' : a.noFirma ? ' (no firmó)' : ' (pendiente)')).join(' · ')}</p>`;
  if(anexos.length) html += `<h5>ANEXOS</h5><ol>${anexos.map(x => `<li>${esc(x.desc)}</li>`).join('')}</ol>`;
  v.innerHTML = html;
}

/* =============================== PDF =============================== */
function limpiar(s){ return String(s == null ? '' : s).replace(/[“”„]/g,'"').replace(/[‘’‚]/g,"'").replace(/[–—−]/g,'-').replace(/…/g,'...').replace(/[•●]/g,'-').replace(/ | /g,' ').replace(/[^\x00-\xFF]/g,''); }
async function construirPDF(){
  if(!window.jspdf) throw new Error('No se cargó el generador de PDF. Abre la aplicación una vez con señal.');
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit:'mm', format:'letter' }); doc.setLineHeightFactor(1.32);
  const W = 215.9, H = 279.4, ML = 22, MR = 22, MT = 30, MB = 22, AN = W - ML - MR;
  const { B, anexos } = bloquesActa(); const codigo = hashActa();
  let y = MT;
  const lh = s => s * 0.3528 * 1.32;
  const nueva = () => { doc.addPage(); y = MT; };
  const cabe = h => { if(y + h > H - MB){ nueva(); return true; } return false; };
  function parrafo(texto, o = {}){
    const tam = o.tam || 11; doc.setFont('times', o.neg ? 'bold' : (o.cur ? 'italic' : 'normal')); doc.setFontSize(tam);
    const x0 = ML + (o.sangria || 0), ancho = AN - (o.sangria || 0);
    const lineas = doc.splitTextToSize(limpiar(texto), ancho);
    lineas.forEach((ln, i) => {
      cabe(lh(tam));
      if(o.centro) doc.text(ln, W/2, y, { align:'center' });
      else if(i < lineas.length - 1 && !o.izq) doc.text(ln, x0, y, { align:'justify', maxWidth: ancho });
      else doc.text(ln, x0, y);
      y += lh(tam);
    });
    y += o.despues == null ? 2 : o.despues;
  }
  function tabla(cab, filas, anchos, o = {}){
    const tam = o.tam || 9.5, pad = 1.6, ws = anchos.map(a => a * AN);
    doc.setFontSize(tam);
    const alto = (celdas, neg) => { doc.setFont('times', neg ? 'bold' : 'normal'); return Math.max(...celdas.map((c,i) => doc.splitTextToSize(limpiar(c), ws[i] - 2*pad).length)) * lh(tam) + 2*pad; };
    const fila = (celdas, neg, gris) => {
      doc.setFont('times', neg ? 'bold' : 'normal'); const h = alto(celdas, neg); let x = ML;
      celdas.forEach((c,i) => {
        if(gris){ doc.setFillColor(235,235,235); doc.rect(x, y, ws[i], h, 'FD'); } else doc.rect(x, y, ws[i], h);
        doc.text(doc.splitTextToSize(limpiar(c), ws[i] - 2*pad), x + pad, y + pad + lh(tam)*0.78); x += ws[i];
      });
      y += h;
    };
    doc.setDrawColor(150); doc.setLineWidth(0.2);
    if(cab){ cabe(alto(cab,true) + lh(tam)*2); fila(cab, true, true); }
    filas.forEach(f => { const h = alto(f,false); if(y + h > H - MB){ nueva(); if(cab) fila(cab, true, true); } fila(f, false, false); });
    y += 3 + lh(11) * 0.85; // deja espacio para la línea base del texto que sigue
  }
  // Contenido
  B.forEach(b => {
    if(b.t === 'titulo'){
      parrafo(b.lineas[0], { neg:true, centro:true, tam:13, despues:0 }); if(b.lineas[1]) parrafo(b.lineas[1], { centro:true, tam:10, despues:4 });
      parrafo(b.acta, { neg:true, centro:true, tam:12.5, despues:1 }); if(b.sub) parrafo(b.sub, { cur:true, centro:true, tam:11, despues:4 });
    } else if(b.t === 'h'){ cabe(lh(11.5) * 3); y += 2; parrafo(b.texto, { neg:true, tam:11.5, izq:true, despues:1.5 }); }
    else if(b.t === 'h2'){ cabe(lh(11) * 3); parrafo(b.texto, { neg:true, tam:11, izq:true, despues:1 }); }
    else if(b.t === 'p') parrafo(b.texto);
    else if(b.t === 'lista') b.items.forEach((it, i) => { doc.setFont('times','normal'); doc.setFontSize(11); cabe(lh(11)); doc.text((i+1) + '.', ML + 2, y); parrafo(it, { sangria: 8, despues: 1 }); });
    else if(b.t === 'kv') tabla(null, b.filas, [.3,.7], { tam:10 });
    else if(b.t === 'tabla') tabla(b.cab, b.filas, b.anchos);
  });
  // Firmas
  y += 3; cabe(60); parrafo('FIRMAS', { neg:true, tam:11.5, izq:true, despues:3 });
  const colW = (AN - 10) / 2;
  const firmantes = R.asistentes.slice().sort((a,b) => { const o = x => { const k = TIPOS.indexOf(x.tipo); return k < 0 ? 99 : k; }; return o(a) - o(b); });
  const altoFirma = a => { doc.setFontSize(9); let n = 3; if(a.obsFirma) n += doc.splitTextToSize('Con observación: ' + limpiar(a.obsFirma), colW).length; if(a.noFirma) n += doc.splitTextToSize('No firmó: ' + limpiar(a.noFirma), colW).length; if(a.firma && a.firmaHash && a.firmaHash !== codigo) n += 1; return 20 + n * lh(9) + 6; };
  for(let i = 0; i < firmantes.length; i += 2){
    const par = firmantes.slice(i, i+2); const h = Math.max(...par.map(altoFirma)); cabe(h);
    par.forEach((a, j) => {
      const x = ML + j * (colW + 10); let yy = y;
      if(a.firma){ try { doc.addImage(a.firma, 'JPEG', x, yy, 54, 18); } catch(e){} }
      yy += 19; doc.setDrawColor(60); doc.setLineWidth(0.3); doc.line(x, yy, x + colW, yy); yy += 4;
      doc.setFont('times','bold'); doc.setFontSize(10); doc.text(doc.splitTextToSize(limpiar(a.nombre || ''), colW)[0] || '', x, yy); yy += lh(10);
      doc.setFont('times','normal'); doc.setFontSize(9);
      doc.text(doc.splitTextToSize(limpiar([a.cargo, a.entidad].filter(Boolean).join(' - ')), colW)[0] || '', x, yy); yy += lh(9);
      if(a.doc){ doc.text('C.C. ' + limpiar(a.doc), x, yy); } yy += lh(9);
      const extra = [];
      if(a.firma && a.firmaHash && a.firmaHash !== codigo) extra.push('Firmó la versión ' + a.firmaHash.slice(0,10) + '.');
      if(a.obsFirma) extra.push('Con observación: ' + a.obsFirma);
      if(a.noFirma) extra.push('No firmó: ' + a.noFirma);
      if(!a.firma && !a.noFirma) extra.push('Firma en la planilla física o pendiente.');
      extra.forEach(t => { const l = doc.splitTextToSize(limpiar(t), colW); doc.setFont('times','italic'); doc.text(l, x, yy); yy += l.length * lh(9); });
    });
    y += h;
  }
  y += 2; parrafo('Código de verificación del texto: ' + codigo.slice(0,16) + '. Generada con Acta Comunal el ' + new Date().toLocaleString('es-CO') + '.', { tam:8.5, cur:true, izq:true });
  // Anexos
  if(anexos.length){
    nueva(); parrafo('ANEXOS', { neg:true, tam:11.5, izq:true, despues:2 });
    anexos.forEach(x => parrafo('Anexo ' + x.n + '. ' + x.desc, { tam:10.5, izq:true, despues:1 }));
    for(const x of anexos){
      const dim = await medir(x.img); let w = AN, h = w * dim.h / dim.w; const maxH = H - MT - MB - 12;
      if(h > maxH){ h = maxH; w = h * dim.w / dim.h; }
      if(y + h + 10 > H - MB) nueva();
      parrafo('Anexo ' + x.n + '. ' + x.desc, { neg:true, tam:10, izq:true, despues:2 });
      try { doc.addImage(x.img, 'JPEG', ML + (AN - w)/2, y, w, h); } catch(e){ parrafo('(No se pudo insertar la imagen)', { tam:9 }); }
      y += h + 6;
    }
  }
  // Encabezado y pie en todas las páginas
  const n = doc.getNumberOfPages(); const jac = limpiar(R.jac || 'Junta de Acción Comunal');
  for(let i = 1; i <= n; i++){
    doc.setPage(i); doc.setFont('times','normal'); doc.setFontSize(8.5); doc.setTextColor(90);
    if(i > 1){ doc.text(jac, W/2, 14, { align:'center' }); doc.setDrawColor(170); doc.line(ML, 16.5, W - MR, 16.5); }
    doc.text('Acta de reunión N.º ' + limpiar(R.numero || '____') + ' - ' + limpiar(fechaLarga(R.fecha)), ML, H - 11);
    doc.text('Página ' + i + ' de ' + n, W - MR, H - 11, { align:'right' });
    doc.setTextColor(0);
  }
  return doc;
}
function medir(src){ return new Promise(ok => { const im = new Image(); im.onload = () => ok({ w: im.naturalWidth || 1, h: im.naturalHeight || 1 }); im.onerror = () => ok({ w:4, h:3 }); im.src = src; }); }
function nombreArchivo(){ return ('Acta_' + (R.numero || 'reunion') + '_' + (R.fecha || hoyISO())).replace(/[^A-Za-z0-9_\-]/g,'_') + '.pdf'; }

/* =============================== FIRMA EN PANTALLA =============================== */
function modalFirma(i){
  const a = R.asistentes[i];
  modal(`<h2 style="margin-top:0">Firma de ${esc(a.nombre || 'asistente')}</h2>
  <p class="guia">${esc([a.cargo, a.entidad].filter(Boolean).join(' · '))}. Al firmar, la persona deja constancia de su asistencia; la firma no implica aprobación de lo tratado.</p>
  <canvas id="lienzo"></canvas>
  <div class="acciones"><button class="btn peq gris" data-acc="limpiarLienzo">Borrar trazo</button></div>
  <div class="check"><input type="checkbox" id="conObs" ${a.obsFirma?'checked':''}><div style="flex:1">Firmo con observación<textarea id="txtObs" placeholder="Observación de quien firma">${esc(a.obsFirma || '')}</textarea></div></div>
  <div class="acciones"><button class="btn" data-acc="guardarFirma" data-i="${i}">Guardar firma</button><button class="btn gris" data-acc="cerrarModal">Cancelar</button></div>`);
  const c = $('#lienzo'); const r = c.getBoundingClientRect(); const dpr = Math.max(1, window.devicePixelRatio || 1);
  c.width = r.width * dpr; c.height = r.height * dpr; const x = c.getContext('2d'); x.scale(dpr, dpr);
  x.lineWidth = 2.4; x.lineCap = 'round'; x.lineJoin = 'round'; x.strokeStyle = '#0b1f4d';
  let dib = false, ult = null; c._trazos = 0;
  const pos = e => { const b = c.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; };
  c.addEventListener('pointerdown', e => { dib = true; ult = pos(e); c.setPointerCapture(e.pointerId); x.beginPath(); x.arc(ult.x, ult.y, 1.1, 0, 7); x.fillStyle = '#0b1f4d'; x.fill(); c._trazos++; });
  c.addEventListener('pointermove', e => { if(!dib) return; const p = pos(e); x.beginPath(); x.moveTo(ult.x, ult.y); x.lineTo(p.x, p.y); x.stroke(); ult = p; c._trazos++; });
  ['pointerup','pointercancel','pointerleave'].forEach(ev => c.addEventListener(ev, () => { dib = false; }));
}
function firmaDeLienzo(){
  const c = $('#lienzo'); if(!c || c._trazos < 3) return null;
  const x = c.getContext('2d'); const d = x.getImageData(0, 0, c.width, c.height).data;
  let x0 = c.width, y0 = c.height, x1 = 0, y1 = 0;
  for(let yy = 0; yy < c.height; yy += 2) for(let xx = 0; xx < c.width; xx += 2){ if(d[(yy*c.width + xx)*4 + 3] > 20){ if(xx<x0)x0=xx; if(yy<y0)y0=yy; if(xx>x1)x1=xx; if(yy>y1)y1=yy; } }
  if(x1 <= x0 || y1 <= y0) return null;
  const pad = 12; x0 = Math.max(0, x0-pad); y0 = Math.max(0, y0-pad); x1 = Math.min(c.width, x1+pad); y1 = Math.min(c.height, y1+pad);
  const out = document.createElement('canvas'); out.width = 600; out.height = 200; const o = out.getContext('2d');
  o.fillStyle = '#fff'; o.fillRect(0,0,600,200);
  const sw = x1-x0, sh = y1-y0, f = Math.min(600/sw, 200/sh); const w = sw*f, h = sh*f;
  o.drawImage(c, x0, y0, sw, sh, (600-w)/2, (200-h)/2, w, h);
  return out.toDataURL('image/jpeg', 0.85);
}

/* =============================== MODAL =============================== */
function modal(html){ $('#modalHoja').innerHTML = html; $('#modal').classList.remove('oculto'); }
function cerrarModal(){ $('#modal').classList.add('oculto'); $('#modalHoja').innerHTML = ''; }
$('#modal').addEventListener('click', e => { if(e.target.id === 'modal') cerrarModal(); });

/* =============================== EVENTOS =============================== */
document.addEventListener('input', e => {
  const el = e.target; const p = el.dataset && el.dataset.p; if(!p || !R) return;
  let v = el.type === 'checkbox' ? el.checked : el.value;
  setPath(R, p, v); marcarCambio(['jac','numero','fecha'].includes(p));
  if(el.type === 'checkbox' || el.tagName === 'SELECT') return;
});
document.addEventListener('change', e => { const el = e.target; if(el.dataset && el.dataset.p && el.type === 'checkbox' && R){ setPath(R, el.dataset.p, el.checked); marcarCambio(); } });
document.addEventListener('toggle', e => { const d = e.target; if(d.dataset && d.dataset.tema != null && R){ R.temas[+d.dataset.tema]._abierto = d.open; } }, true);

document.addEventListener('click', async e => {
  const b = e.target.closest('[data-acc]'); if(!b) return;
  const acc = b.dataset.acc, i = b.dataset.i === undefined || b.dataset.i === '' ? null : +b.dataset.i;
  try { await acciones(acc, b, i); } catch(err){ console.error(err); toast('Error: ' + err.message, 5000); }
});
async function acciones(acc, b, i){
  switch(acc){
    case 'nuevaFiestas': return nueva('fiestas');
    case 'nuevaBlanca': return nueva('blanca');
    case 'abrir': return abrir(b.dataset.id);
    case 'borrarReunion': if(confirm('¿Borrar esta reunión de este teléfono? No se puede deshacer. Guarda antes un respaldo si lo necesitas.')){ await DB.borrar(b.dataset.id); if(R && R.id === b.dataset.id){ R = null; cabecera(); } render(); pintarListaReuniones(); } return;
    case 'inicio': cerrarModal(); R = null; cabecera(); document.querySelectorAll('#tabs button').forEach(x => x.classList.remove('on')); render(); pintarListaReuniones(); return;
    case 'cerrarModal': return cerrarModal();
    case 'ajustes': return vistaAjustes();
    case 'guardarAjustes': { const a = { jac: $('#ajJac').value.trim(), territorio: $('#ajTer').value.trim(), scriptUrl: $('#ajUrl').value.trim(), token: $('#ajTok').value, remitente: $('#ajRem').value.trim() };
      guardarAjustes(a); if(R && !R.jac && a.jac){ R.jac = a.jac; marcarCambio(true); } cerrarModal(); render(); toast('Ajustes guardados'); return; }
    case 'probarScript': { const url = $('#ajUrl').value.trim(); if(!url) return toast('Escribe la dirección del script');
      toast('Probando…'); const r = await llamarScript(url, { accion:'ping', token: $('#ajTok').value }); toast(r.ok ? 'Conexión correcta. Cuota de correos disponible hoy: ' + r.cuota : 'Falló: ' + (r.error || 'sin respuesta'), 6000); return; }
    case 'exportar': { const blob = new Blob([JSON.stringify(R)], { type:'application/json' }); descargar(blob, nombreArchivo().replace('.pdf','') + '_respaldo.json'); cerrarModal(); return; }
    case 'importar': { const inp = $('#archivoRespaldo'); inp.value = ''; inp.onchange = async () => { const f = inp.files[0]; if(!f) return; try { const o = JSON.parse(await f.text()); if(!o.id || !Array.isArray(o.asistentes)) throw new Error('El archivo no es un respaldo válido'); await DB.guardar(o); cerrarModal(); await abrir(o.id); toast('Respaldo cargado'); } catch(err){ toast(err.message, 5000); } }; inp.click(); return; }
    case 'horaYa': R[b.dataset.campo] = horaAhora(); marcarCambio(); render(); return;
    case 'agregarOrden': R.orden.push(''); marcarCambio(); render(); return;
    case 'quitarOrden': R.orden.splice(i,1); marcarCambio(); render(); return;
    case 'agregarConstancia': R.constancias.push({ on:true, texto:'' }); marcarCambio(); render(); return;
    case 'nuevoAsistente': return formAsistente(null, b.dataset.tipo);
    case 'editarAsistente': return formAsistente(i);
    case 'guardarAsistente': {
      const nom = $('#asNom').value.trim(); if(!nom) return toast('Escribe el nombre');
      const cor = $('#asCor').value.trim(); if(cor && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cor)) return toast('El correo no parece válido');
      const datos = { tipo: $('#asTipo').value, nombre: nom, cargo: $('#asCar').value.trim(), entidad: $('#asEnt').value.trim(), doc: $('#asDoc').value.trim(), tel: $('#asTel').value.trim(), correo: cor, enviar: $('#asEnv').checked };
      if(i == null) R.asistentes.push(Object.assign({ id: b.dataset.id, firma:null }, datos)); else Object.assign(R.asistentes[i], datos);
      marcarCambio(); cerrarModal(); render(); toast('Asistente guardado'); return; }
    case 'quitarAsistente': if(confirm('¿Quitar a ' + (R.asistentes[i].nombre || 'este asistente') + '?')){ R.asistentes.splice(i,1); marcarCambio(); render(); } return;
    case 'agregarIntervencion': { const t = $('#intTexto').value.trim(); if(!t) return toast('Escribe lo que dijo');
      R.intervenciones.push({ hora: $('#intHora').value || horaAhora(), quien: $('#intQuien').value.trim(), texto: t }); marcarCambio(); render(); toast('Intervención agregada'); return; }
    case 'quitarIntervencion': R.intervenciones.splice(i,1); marcarCambio(); render(); return;
    case 'soporte': { const t = R.temas[i]; t.soporte = t.soporte === b.dataset.v ? '' : b.dataset.v; t._abierto = true; marcarCambio(); render(); return; }
    case 'fotoTema': { const f = await pedirFoto(); if(!f) return; R.temas[i].fotos.push({ img: f.img, desc:'' }); R.temas[i]._abierto = true; marcarCambio(); render(); return; }
    case 'quitarFotoTema': R.temas[i].fotos.splice(+b.dataset.j,1); marcarCambio(); render(); return;
    case 'agregarTema': { const t = prompt('Título del tema'); if(!t) return; R.temas.push(Object.assign(tema(t,'',''), { _abierto:true })); marcarCambio(); render(); return; }
    case 'quitarTema': if(confirm('¿Quitar este tema?')){ R.temas.splice(i,1); marcarCambio(); render(); } return;
    case 'estadoComp': R.compromisos[i].estado = b.dataset.v; marcarCambio(); render(); return;
    case 'agregarCompromiso': R.compromisos.push(Object.assign(comp('', ''), { estado:'aceptado' })); marcarCambio(); render(); return;
    case 'quitarCompromiso': if(confirm('¿Quitar este compromiso?')){ R.compromisos.splice(i,1); marcarCambio(); render(); } return;
    case 'fotoEvidencia': { const f = await pedirFoto(); if(!f) return; R.evidencias.push({ tipo: b.dataset.tipo, img: f.img, desc: b.dataset.tipo === 'planilla' ? 'Planilla de asistencia' : '' }); marcarCambio(); render(); return; }
    case 'quitarEvidencia': if(confirm('¿Quitar esta evidencia?')){ R.evidencias.splice(i,1); marcarCambio(); render(); } return;
    case 'firmar': if(!R.asistentes[i].nombre) return toast('El asistente no tiene nombre'); return modalFirma(i);
    case 'limpiarLienzo': { const c = $('#lienzo'); c.getContext('2d').clearRect(0,0,c.width,c.height); c._trazos = 0; return; }
    case 'guardarFirma': { const img = firmaDeLienzo(); if(!img) return toast('Falta la firma');
      const a = R.asistentes[i]; a.obsFirma = $('#conObs').checked ? $('#txtObs').value.trim() : ''; a.noFirma = '';
      a.firma = img; a.firmaFecha = new Date().toISOString(); a.firmaHash = hashActa(); marcarCambio(); cerrarModal(); render(); toast('Firma guardada'); return; }
    case 'noFirma': { const m = prompt('Motivo por el que no firma (por ejemplo: se retiró antes del cierre, se negó a firmar):', R.asistentes[i].noFirma || ''); if(m === null) return;
      Object.assign(R.asistentes[i], { noFirma: m.trim() || 'Sin motivo indicado', firma:null, firmaHash:'', obsFirma:'' }); marcarCambio(); render(); return; }
    case 'borrarFirma': Object.assign(R.asistentes[i], { firma:null, firmaHash:'', noFirma:'', obsFirma:'' }); marcarCambio(); render(); return;
    case 'pdfDescargar': { toast('Generando PDF…'); const d = await construirPDF(); descargar(d.output('blob'), nombreArchivo()); return; }
    case 'pdfAbrir': { toast('Generando PDF…'); const d = await construirPDF(); const u = URL.createObjectURL(d.output('blob')); const w = window.open(u, '_blank'); if(!w) descargar(d.output('blob'), nombreArchivo()); return; }
    case 'pdfCompartir': { toast('Generando PDF…'); const d = await construirPDF(); const file = new File([d.output('blob')], nombreArchivo(), { type:'application/pdf' });
      if(navigator.canShare && navigator.canShare({ files:[file] })){ try { await navigator.share({ files:[file], title: 'Acta de reunión', text: R.titulo }); } catch(e){} } else { descargar(file, nombreArchivo()); toast('Este navegador no permite compartir archivos; se descargó el PDF.'); } return; }
    case 'enviarCorreos': return enviarCorreos();
  }
}
function descargar(blob, nombre){ const u = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = u; a.download = nombre; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000); }

/* =============================== CORREO (Apps Script) =============================== */
async function llamarScript(url, datos){
  try {
    const r = await fetch(url, { method:'POST', body: JSON.stringify(datos) }); // text/plain: sin verificación previa CORS
    const t = await r.text(); try { return JSON.parse(t); } catch(e){ return { ok:false, error:'Respuesta no válida del script. Revisa que esté publicado para «Cualquier persona».' }; }
  } catch(e){ return { ok:false, error: navigator.onLine ? 'No se pudo conectar con el script (' + e.message + ')' : 'No hay señal. Intenta cuando tengas internet.' }; }
}
async function enviarCorreos(){
  const aj = ajustes();
  const extra = ($('#correosExtra').value || '').split(/[,;\s]+/).map(s => s.trim()).filter(Boolean);
  const malos = extra.filter(c => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c)); if(malos.length) return toast('Correo no válido: ' + malos.join(', '), 5000);
  const dest = [...new Set(R.asistentes.filter(x => x.correo && x.enviar !== false).map(x => x.correo.toLowerCase()).concat(extra.map(c => c.toLowerCase())))];
  if(!dest.length) return toast('No hay correos de destino');
  if(!confirm('Se enviará el acta en PDF a ' + dest.length + ' correo(s) desde la cuenta de Gmail del script. ¿Continuar?')) return;
  toast('Generando PDF…'); const d = await construirPDF(); const b64 = d.output('datauristring').split(',')[1];
  if(b64.length > 18e6) return toast('El PDF es demasiado grande para enviarlo por correo. Quita algunas fotos.', 6000);
  toast('Enviando…', 20000);
  const asunto = 'Acta de reunión' + (R.numero ? ' N.º ' + R.numero : '') + ' - ' + (R.jac || 'Junta de Acción Comunal') + ' - ' + fechaLarga(R.fecha);
  const cuerpo = `Cordial saludo.\n\nAdjuntamos el acta de la reunión realizada el ${fechaLarga(R.fecha)} en ${R.lugar}:\n${R.titulo}\n\nCódigo de verificación del texto: ${hashActa().slice(0,16)}.\n\nAtentamente,\n${aj.remitente || R.jac || 'Junta de Acción Comunal'}`;
  const r = await llamarScript(aj.scriptUrl, { accion:'enviar', token: aj.token, destinatarios: dest, asunto, cuerpo, remitente: aj.remitente || R.jac, archivo: nombreArchivo(), pdf: b64 });
  R.envios.push({ fecha: new Date().toISOString(), n: r.ok ? r.enviados : 0, destinatarios: dest, error: r.ok ? '' : (r.error || 'desconocido') }); marcarCambio(); render();
  toast(r.ok ? 'Acta enviada a ' + r.enviados + ' correo(s)' : 'No se envió: ' + r.error, 7000);
}

/* =============================== ARRANQUE =============================== */
(async function(){
  if('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  try { const u = localStorage.getItem('acta.ultima'); if(u){ const r = await DB.leer(u); if(r){ R = r; } } } catch(e){}
  cabecera(); render(); if(!R) pintarListaReuniones();
  if(navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
})();
