/* ============================================================
 mejoras-v3.js · Capa de ampliación v3 para "Mi Neuroseguimiento" v2.2
 Añade SIN tocar el núcleo:
   1) Panel de mediciones avanzadas (glucemia, SpO2, pulsaciones/min)
      en la pestaña Mediciones: bandas orientativas, gráfica,
      tendencia y CSV.
   2) Pestaña "Comunicación": equipo clínico, WhatsApp / e-mail /
      sala de vídeo, bandeja de salida offline, envío de informe, SOS.
   3) Exportación FHIR R4.
 Local-first: ningún dato sale del dispositivo salvo que el usuario
 pulse un botón de envío (usa sus propias apps, sin servidores).
 ============================================================ */
(function () {
"use strict";
var V = "v3.13";
var K = { med: "mnx.v3.med", contactos: "mnx.v3.contactos", bandeja: "mnx.v3.bandeja", perfil: "mnx.v3.perfil", umbrales: "mnx.v3.umbrales" };
var miBoton = null, miSec = null;

/* ---------- utilidades ---------- */
function get(k, d) { try { var v = JSON.parse(localStorage.getItem(k)); return (v === null || v === undefined) ? d : v; } catch (e) { return d; } }
function set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { alert("Sin espacio de almacenamiento disponible."); return false; } }
function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
function num(v) { if (v === "" || v == null) return null; var n = parseFloat(String(v).replace(",", ".")); return isNaN(n) ? null : n; }
function isoLocal(d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
function hoyISO() { return isoLocal(new Date()); }
function haceDias(n) { var d = new Date(); d.setDate(d.getDate() - n); return isoLocal(d); }
function fFecha(iso) { if (!iso) return ""; var p = String(iso).split("-"); return p.length === 3 ? p[2] + "/" + p[1] : String(iso); }
function el(html) { var t = document.createElement("template"); t.innerHTML = String(html).trim(); return t.content.firstChild; }
function $(s, c) { return (c || document).querySelector(s); }
function $$(s, c) { return Array.prototype.slice.call((c || document).querySelectorAll(s)); }
function uid() { return Date.now() + "-" + Math.floor(Math.random() * 1e6); }
function nombrePaciente() {
  var n = get(K.perfil, {}).nombre;
  if (n) return n;
  try { if (typeof db === "object" && db && db.perfil && db.perfil.nombre) return db.perfil.nombre; } catch (e) {}
  return "paciente";
}


/* ---------- tipos y bandas ---------- */
var TIPOS = {
  glucemia: { label: "Glucemia", unidad: "mg/dL" },
  spo2: { label: "Saturación de O₂", unidad: "%" },
  ppm: { label: "Pulsaciones", unidad: "ppm" }
};
function umbrales() {
  var d = {
    glucMin: 70, glucMax: 180, glucCritMin: 54, glucCritMax: 250,
    spo2Min: 95,
    fcMin: 60, fcMax: 100, fcCritMin: 45, fcCritMax: 140
  };
  var u = get(K.umbrales, {});
  Object.keys(d).forEach(function (k) { if (u[k] === undefined) u[k] = d[k]; });
  return u;
}
function estadoDe(tipo, v) {
  if (v == null) return { nivel: "", texto: "" };
  var u = umbrales();
  if (tipo === "glucemia") {
    if (v < u.glucCritMin || v > u.glucCritMax) return { nivel: "crit", texto: "fuera de banda crítica (orientativo)" };
    if (v < u.glucMin || v > u.glucMax) return { nivel: "aviso", texto: "fuera de banda de control (orientativo)" };
    return { nivel: "ok", texto: "dentro de banda" };
  }
  if (tipo === "spo2") {
    if (v < 90) return { nivel: "crit", texto: "<90 %: consultar con urgencia" };
    if (v < u.spo2Min) return { nivel: "aviso", texto: "90–94 %: vigilar" };
    return { nivel: "ok", texto: "≥95 %: normal" };
  }
  if (tipo === "ppm") {
    if (v < u.fcCritMin || v > u.fcCritMax) return { nivel: "crit", texto: "fuera de banda crítica en reposo (orientativo)" };
    if (v < u.fcMin) return { nivel: "aviso", texto: "por debajo de " + u.fcMin + " ppm en reposo (orientativo)" };
    if (v > u.fcMax) return { nivel: "aviso", texto: "por encima de " + u.fcMax + " ppm en reposo (orientativo)" };
    return { nivel: "ok", texto: "en rango de reposo" };
  }
  return { nivel: "", texto: "" };
}
function tendencia(lista, tipo) {
  var v = lista.filter(function (m) { return m.tipo === tipo; }).slice(-10).map(function (m) { return m.valor; });
  if (v.length < 4) return "";
  var n = v.length, sx = 0, sy = 0, sxy = 0, sxx = 0;
  for (var i = 0; i < n; i++) { sx += i; sy += v[i]; sxy += i * v[i]; sxx += i * i; }
  var den = n * sxx - sx * sx; if (!den) return "";
  var pend = (n * sxy - sx * sy) / den;
  var media = sy / n || 1;
  if (Math.abs(pend) < Math.abs(media) * 0.03) return "";
  return (TIPOS[tipo] || { label: tipo }).label + ": " + (pend > 0 ? "↗ al alza" : "↘ a la baja") +
    " en los últimos " + n + " valores (tendencia descriptiva, no clínica)";
}

/* ---------- lectura defensiva de los datos de la app original ---------- */
function metaMedicion(id) {
  try {
    var l = (typeof MEDICIONES === "object" && MEDICIONES) ? MEDICIONES : [];
    return l.filter(function (x) { return x.id === id; })[0] || {};
  } catch (e) { return {}; }
}

function escanearApp() {
  var res = { diario: [], mediciones: [], medicacion: [], patologias: [], nombre: "" };
  try {
    for (var i = 0; i < localStorage.length; i++) {
      var k = localStorage.key(i);
      if (!k || k.indexOf("mnx.v3.") === 0) continue;
      var v; try { v = JSON.parse(localStorage.getItem(k)); } catch (e) { continue; }
      var arr = [];
      if (Array.isArray(v)) arr = v;
      else if (v && typeof v === "object") {
        Object.keys(v).forEach(function (kk) { if (Array.isArray(v[kk])) arr = arr.concat(v[kk]); });
        if (typeof v.nombre === "string" && v.nombre && !res.nombre) res.nombre = v.nombre;
      }
      if (/patolog/i.test(k)) {
        arr.forEach(function (x) {
          if (typeof x === "string" && x) res.patologias.push(x);
          else if (x && typeof x === "object" && x.nombre) res.patologias.push(x.nombre);
        });
      }
      arr.forEach(function (o) {
        if (!o || typeof o !== "object") return;
        if (o.intensidad !== undefined && o.fecha) res.diario.push(o);
               else if (o.fecha && (o.valor !== undefined || (o.v1 !== undefined && o.tipo))) res.mediciones.push(o.valor !== undefined ? o : (function () {

  var m = metaMedicion(o.tipo);
  return { tipo: o.tipo, nombre: m.nombre || o.tipo, valor: o.v1, v2: o.v2, unidad: m.unidad || "", fecha: o.fecha, hora: o.hora || "", contexto: o.contexto || "" };
})());


        else if (o.nombre && o.hora && (o.dosis !== undefined || o.pauta !== undefined)) res.medicacion.push(o);
      });
    }
  } catch (e) {}
  res.patologias = res.patologias.filter(function (x, i, s) { return s.indexOf(x) === i; });
  try {
  if (typeof db === "object" && db && Object.prototype.toString.call(db.patologias) === "[object Array]") {
    db.patologias.forEach(function (id) {
      var p = (typeof patPorId === "function" && patPorId(id)) || { nombre: id };
      res.patologias.push(p.nombre);
    });
  }
} catch (e) {}

  return res;
}
function resumenCorto() {
  var med = get(K.med, []);
  var partes = [], ult = {};
  med.forEach(function (m) { ult[m.tipo] = m; });
  Object.keys(ult).forEach(function (kk) {
    var m = ult[kk], t = TIPOS[m.tipo] || { label: m.tipo, unidad: "" };
    var est = estadoDe(m.tipo, m.valor);
    partes.push("• " + t.label + ": " + m.valor + " " + t.unidad +
      " — " + fFecha(m.fecha) + (est.nivel && est.nivel !== "ok" ? " ⚠ " + est.texto : ""));
  });
  var app = escanearApp();
  var d7 = app.diario.filter(function (r) { return r.fecha >= haceDias(7); }).length;
  if (d7) partes.push("• Diario: " + d7 + " registro(s) en los últimos 7 días.");
  return partes.join("\n");
}
function encabezado() {
  return "[Mi Neuroseguimiento v2.2+capa v3 · mensaje generado desde la app]\nPaciente: " + nombrePaciente() + "\nFecha: " + fFecha(hoyISO());
}
function htmlInforme() {
  var h = "";
  try { if (typeof construirInformeHTML === "function") h = construirInformeHTML(); } catch (e) {}
  if (!h) { var pv = document.getElementById("informeVista"); h = pv ? pv.innerHTML : ""; }
  return h;
}
function htmlPlano(html) {
  var d = el('<div style="position:absolute;left:-9999px;top:0;width:640px"></div>');
  d.innerHTML = String(html || "");
  document.body.appendChild(d);
  var t = d.innerText || d.textContent || "";
  d.remove();
  return t.replace(/\n{3,}/g, "\n\n").trim();
}
function tablaV3HTML() {
  var l = get(K.med, []);
  if (!l.length) return "";
  var filas = l.slice().reverse().slice(0, 60).map(function (m) {
    var t = TIPOS[m.tipo] || {}, e = estadoDe(m.tipo, m.valor);
    return "<tr><td>" + fFecha(m.fecha) + " " + esc(m.hora || "") + "</td><td>" + esc(t.label || m.tipo) +
      "</td><td>" + m.valor + " " + esc(t.unidad || "") + "</td><td>" + esc(e.texto) + "</td></tr>";
  }).join("");
  return "<section><h2>Mediciones de la ampliación v3</h2><table><thead><tr><th>Fecha</th><th>Medición</th>" +
    "<th>Valor</th><th>Referencia orientativa</th></tr></thead><tbody>" + filas + "</tbody></table>" +
    "<p class='informe-pie'>Valores autorregistrados por el paciente. Las bandas son orientativas y no sustituyen la valoración clínica.</p></section>";
}
function textoInforme() {
  var inf = htmlPlano(htmlInforme());
  if (inf.length > 3000) inf = inf.slice(0, 3000) + "\n…(resumen truncado; usa «Imprimir / PDF» para el documento completo)";
  return encabezado() + "\n\n" + (inf || "(Aún no hay datos en la app para generar el informe.)") +
    "\n\n— Mediciones v3 —\n" + (resumenCorto() || "(sin registros)");
}


function fichaSOS() {
  var p = get(K.perfil, {}), app = escanearApp();
  var l = ["🆘 FICHA DE EMERGENCIA — Mi Neuroseguimiento (generada por el paciente)", "Nombre: " + (p.nombre || "—")];
  if (app.patologias.length) l.push("Patologías activas: " + app.patologias.join(", "));
  if (p.neurologo) l.push("Facultativo de referencia: " + p.neurologo);
  if (p.ref) l.push("Contacto de referencia: " + p.ref);
  var meds = app.medicacion.map(function (m) { return m.nombre; }).filter(Boolean);
  if (meds.length) l.push("Tratamiento declarado: " + meds.join(", "));
  var r = resumenCorto(); if (r) l.push("Últimas mediciones:\n" + r);
  l.push("Emergencias: 112 · Este texto no sustituye la valoración profesional.");
  return l.join("\n");
}

/* ---------- canales de envío ---------- */
function telLimpio(t) { return String(t || "").replace(/[^\d]/g, ""); }
function abrirWhatsApp(tel, texto) {
  var t = telLimpio(tel);
  if (!t) { alert("Falta el teléfono del contacto (formato internacional sin + ni espacios, p. ej. 34600112233)."); return false; }
  window.open("https://wa.me/" + t + "?text=" + encodeURIComponent(texto), "_blank");
  return true;
}
function abrirEmail(mail, asunto, cuerpo) {
  if (!mail) { alert("Falta el e-mail del contacto."); return false; }
  var c = cuerpo.length > 1600 ? cuerpo.slice(0, 1600) + "\n…" : cuerpo;
  window.location.href = "mailto:" + mail + "?subject=" + encodeURIComponent(asunto) + "&body=" + encodeURIComponent(c);
  return true;
}
function copiar(txt) { if (navigator.clipboard) { try { navigator.clipboard.writeText(txt); } catch (e) {} } }
function descargar(nombre, contenido, tipo) {
  try {
    var a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([contenido], { type: tipo }));
    a.download = nombre; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 800);
  } catch (e) { alert("No se pudo descargar el archivo."); }
}

/* ============================================================
   MÓDULO 1 · Mediciones avanzadas v3
   ============================================================ */
function inyectarMediciones(sec) {
  var card = el(
    '<div class="mnx-card">' +
    '<h3>Mediciones avanzadas v3 <span class="mnx-badge">glucemia · SpO₂ · pulsaciones</span></h3>' +
    '<p class="ayuda">Capa ampliada sin modificar el núcleo. Los valores se guardan solo en este navegador. Las bandas de color son <b>orientativas</b> (en reposo, salvo que indiques lo contrario): no interpretan clínicamente ni sustituyen el criterio del facultativo.</p>' +
    '<div class="mnx-grid">' +
    '<label>Medición<select id="mnx-tipo"><option value="glucemia">🩸 Glucemia (mg/dL)</option><option value="spo2">🫁 Saturación de O₂ (%)</option><option value="ppm">❤️ Pulsaciones (ppm)</option></select></label>' +
    '<label>Valor<input id="mnx-valor" type="number" step="any" inputmode="decimal" placeholder="0"></label>' +
    '<label>Fecha<input id="mnx-fecha" type="date" value="' + hoyISO() + '"></label>' +
    '<label>Hora<input id="mnx-hora" type="time"></label>' +
    '<label>Contexto / método<input id="mnx-ctx" type="text" placeholder="sentado tras 5 min, pulsioxímetro de dedo, glucómetro…"></label>' +
    '</div>' +
    '<div class="mnx-acciones"><button id="mnx-gu" class="mnx-btn">Guardar medición</button><button id="mnx-csv" class="mnx-btn g2">⬇ Exportar CSV</button></div>' +
    '<div id="mnx-alerta"></div>' +
    '<h4>Últimas mediciones v3</h4><div id="mnx-graf"></div>' +
    '<h4>Historial</h4><div id="mnx-tab"></div>' +
    '<h4>Bandas de referencia (personalizables)</h4><div id="mnx-band"></div>' +
    '</div>');
  sec.appendChild(card);
  try { new MutationObserver(function () { if (sec && !sec.contains(card)) sec.appendChild(card); }).observe(sec, { childList: true }); } catch (e) {}

  $("#mnx-gu", card).addEventListener("click", function () {
    var tipo = $("#mnx-tipo", card).value, v = num($("#mnx-valor", card).value);
    if (v == null) { alert("Introduce un valor numérico."); return; }
    var arr = get(K.med, []);
    arr.push({ id: uid(), tipo: tipo, valor: v, fecha: $("#mnx-fecha", card).value || hoyISO(), hora: $("#mnx-hora", card).value || "", ctx: $("#mnx-ctx", card).value.trim() });
    arr.sort(function (a, b) { return (a.fecha + a.hora).localeCompare(b.fecha + b.hora); });
    if (!set(K.med, arr.slice(-2000))) return;
    $("#mnx-valor", card).value = ""; $("#mnx-ctx", card).value = "";
    renderMed(card);
  });
  $("#mnx-csv", card).addEventListener("click", exportCSV);
  renderMed(card);
  renderBandas($("#mnx-band", card));
}
function renderMed(card) {
  var lista = get(K.med, []), ult = lista[lista.length - 1], alerta = $("#mnx-alerta", card), html = "";
  ["glucemia", "spo2", "ppm"].forEach(function (t) {
    var s = tendencia(lista, t);
    if (s) html += '<p class="mnx-note">📈 ' + esc(s) + "</p>";
  });
  if (ult) {
    var est = estadoDe(ult.tipo, ult.valor);
    if (est.nivel === "crit") html += '<div class="mnx-alerta">⚠ El último valor (' + esc((TIPOS[ult.tipo] || {}).label || "") + " " + ult.valor + ") está fuera de banda crítica — dato <b>orientativo</b>. Si tienes síntomas, contacta con tu equipo desde la pestaña <b>Comunicación</b>; ante urgencia, 112.</div>";
    else if (est.nivel === "aviso") html += '<div class="mnx-alerta aviso">● Último valor fuera de la banda de referencia (orientativo). Puedes comentarlo con tu equipo desde «Comunicación».</div>';
  }
  alerta.innerHTML = html;
  grafico($("#mnx-graf", card), lista.slice(-60));
  tabla($("#mnx-tab", card), lista);
}
function grafico(cont, lista) {
  if (!cont) return;
  if (!lista.length) { cont.innerHTML = '<p class="vacio">Aún no hay mediciones v3.</p>'; return; }
  var vals = lista.map(function (m) { return m.valor; });
  var min = Math.min.apply(null, vals), max = Math.max.apply(null, vals);
  if (min === max) { min -= 1; max += 1; }
  var W = 600, H = 170, P = 30, n = lista.length;
  var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;height:auto" role="img" aria-label="Puntos de mediciones v3">';
  s += '<text x="4" y="14" font-size="11" fill="var(--eje)">' + max + '</text><text x="4" y="' + (H - 6) + '" font-size="11" fill="var(--eje)">' + min + "</text>";
  lista.forEach(function (m, i) {
    var x = n === 1 ? W / 2 : P + i * (W - 2 * P) / (n - 1);
    var y = H - P - (m.valor - min) / (max - min) * (H - 2 * P);
    var est = estadoDe(m.tipo, m.valor);
    var col = est.nivel === "crit" ? "var(--rojo)" : est.nivel === "aviso" ? "var(--naranja)" : "var(--turq)";
    s += '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="5" fill="' + col + '"><title>' + esc((TIPOS[m.tipo] || {}).label || m.tipo) + " " + m.valor + " · " + fFecha(m.fecha) + "</title></circle>";
  });
  s += "</svg><p class='ayuda'>Puntos sin unir, coherente con el resto de la app.</p>";
  cont.innerHTML = s;
}
function tabla(cont, lista) {
  if (!cont) return;
  if (!lista.length) { cont.innerHTML = '<p class="vacio">Sin registros v3.</p>'; return; }
  var h = '<table class="mnx-tabla"><thead><tr><th>Fecha</th><th>Medición</th><th>Valor</th><th>Estado</th><th></th></tr></thead><tbody>';
  lista.slice().reverse().slice(0, 40).forEach(function (m) {
    var t = TIPOS[m.tipo] || { label: m.tipo, unidad: "" };
    var est = estadoDe(m.tipo, m.valor);
    var chip = est.nivel === "crit" ? '<span class="mnx-chip crit">⚠ ' + esc(est.texto) + "</span>"
      : est.nivel === "aviso" ? '<span class="mnx-chip aviso">● ' + esc(est.texto) + "</span>"
      : est.nivel === "ok" ? '<span class="mnx-chip ok">✓</span>' : "";
    h += "<tr><td>" + fFecha(m.fecha) + (m.hora ? " " + esc(m.hora) : "") + "</td><td>" + esc(t.label) + "</td><td><b>" + m.valor + "</b> " + esc(t.unidad) + "</td><td>" + chip + "</td><td><button class='mnx-mini' data-borra='" + m.id + "'>🗑</button></td></tr>";
  });
  h += "</tbody></table>";
  cont.innerHTML = h;
  $$("[data-borra]", cont).forEach(function (b) {
    b.addEventListener("click", function () {
      set(K.med, get(K.med, []).filter(function (x) { return x.id !== b.getAttribute("data-borra"); }));
      var card = $("#mnx-alerta") && $("#mnx-alerta").closest(".mnx-card");
      if (card) renderMed(card);
    });
  });
}
function renderBandas(cont) {
  if (!cont) return;
  var u = umbrales();
  cont.innerHTML =
    '<div class="mnx-grid">' +
    '<label>Glucemia mín<input id="mnx-ugmin" type="number" value="' + u.glucMin + '"></label>' +
    '<label>Glucemia máx<input id="mnx-ugmax" type="number" value="' + u.glucMax + '"></label>' +
    '<label>SpO₂ normal desde<input id="mnx-uspo2" type="number" value="' + u.spo2Min + '"></label>' +
    '<label>PPM mín (reposo)<input id="mnx-ucmin" type="number" value="' + u.fcMin + '"></label>' +
    '<label>PPM máx (reposo)<input id="mnx-ucmax" type="number" value="' + u.fcMax + '"></label>' +
    '</div><div class="mnx-acciones"><button id="mnx-bgu" class="mnx-btn">Guardar bandas</button></div>' +
    '<p class="mnx-note">Referencias orientativas en reposo: glucosa 70–180 mg/dL, SpO₂ ≥95 %, pulso 60–100 ppm. Ajústalas si tu facultativo te ha dado objetivos propios.</p>';
  $("#mnx-bgu", cont).addEventListener("click", function () {
    var u2 = umbrales();
    var a = num($("#mnx-ugmin", cont).value), b = num($("#mnx-ugmax", cont).value), c = num($("#mnx-uspo2", cont).value);
    var cm = num($("#mnx-ucmin", cont).value), cM = num($("#mnx-ucmax", cont).value);
    if (a != null) u2.glucMin = a; if (b != null) u2.glucMax = b; if (c != null) u2.spo2Min = c;
    if (cm != null) u2.fcMin = cm; if (cM != null) u2.fcMax = cM;
    set(K.umbrales, u2); alert("Bandas guardadas (orientativas)."); renderBandas(cont);
  });
}
function exportCSV() {
  var rows = [["fecha", "hora", "tipo", "valor", "unidad", "contexto"]];
  get(K.med, []).forEach(function (m) {
    var t = TIPOS[m.tipo] || {};
    rows.push([m.fecha, m.hora || "", t.label || m.tipo, m.valor, t.unidad || "", String(m.ctx || "").replace(/;/g, ",")]);
  });
  descargar("neuroseguimiento-v3.csv", rows.map(function (r) { return r.join(";"); }).join("\n"), "text/csv");
}

/* ============================================================
   MÓDULO 2 · Comunicación clínica
   ============================================================ */
var MOTIVOS = {
  consulta: ["Consulta general", function () { return "Buenos días:\n\nQuería consultarle lo siguiente:\n(escribe aquí tu consulta)\n\nGracias."; }],
  sintoma: ["Aviso de síntoma nuevo o empeoramiento", function () { return "Buenos días:\n\nLe aviso de un cambio en mi estado:\n(qué notas, desde cuándo, intensidad)\n\nResumen de datos de la app:\n" + resumenCorto(); }],
  rango: ["Medición fuera de banda", function () { return "Buenos días:\n\nAlguna medición se ha salido de la banda de referencia guardada en la app:\n\n" + resumenCorto() + "\n\nQuedo a su disposición si considera oportuna una valoración."; }],
  cita: ["Solicitud de cita", function () { return "Buenos días:\n\nSolicito una cita de seguimiento. Mi disponibilidad: (días/horas).\n\nGracias."; }],
  video: ["Solicitud de videollamada", function (c) { return "Buenos días:\n\nSolicito una consulta por vídeo. Propuesta de horario: (día/hora).\n" + (c && c.sala ? "Enlace de la sala: " + c.sala + "\n" : "") + "Resumen de datos:\n" + resumenCorto(); }],
  informe: ["Envío de informe", function () { return textoInforme(); }]
};
function contactoSel(cu) { var i = $("#mnx-m-dest", cu).value; var cs = get(K.contactos, []); return cs[i] || null; }
function telDeNombre(n) { var c = get(K.contactos, []).filter(function (x) { return x.nombre === n; })[0]; return c ? c.tel : ""; }
function mailDeNombre(n) { var c = get(K.contactos, []).filter(function (x) { return x.nombre === n; })[0]; return c ? c.mail : ""; }
function registrarBandeja(c, canal, txt) {
  var b = get(K.bandeja, []);
  var t = txt || ($("#mnx-m-txt") ? $("#mnx-m-txt").value : "");
  b.push({ id: uid(), fecha: new Date().toISOString(), para: c ? c.nombre : "—", canal: canal, texto: t, estado: navigator.onLine ? "enviado*" : "pendiente" });
  set(K.bandeja, b.slice(-50));
  if (miSec && !miSec.classList.contains("oculto")) renderComunicacion();
}
function enviar(cu, canal) {
  var c = contactoSel(cu), txt = ($("#mnx-m-txt", cu).value || "").trim();
  if (!txt) { alert("Escribe el mensaje."); return; }
  var ok = false;
  if (canal === "wa") ok = abrirWhatsApp(c && c.tel, txt);
  else if (canal === "mail") ok = abrirEmail(c && c.mail, "Neuroseguimiento: " + nombrePaciente(), txt);
  else if (canal === "vid") { if (c && c.sala) { window.open(c.sala, "_blank"); ok = true; } else alert("Ese contacto no tiene sala de vídeo. Añádela en «Equipo clínico» (enlace Meet, Zoom o Whereby)."); }
  else if (canal === "cop") { copiar(txt); alert("Mensaje copiado al portapapeles."); ok = true; }
  if (ok) registrarBandeja(c, canal, txt);
}
function actOnline(cu) {
  var o = $("#mnx-online", cu);
  if (o) o.innerHTML = navigator.onLine ? "● En línea: puedes enviar ahora. «enviado*» significa que se abrió tu app de envío; confirma que llegó." : "● Sin conexión: los mensajes quedan como «pendiente» en la bandeja y podrás reenviarlos al volver.";
}
function renderComunicacion() {
  var cu = $("#mnx-cuerpo"); if (!cu) return;
  var cs = get(K.contactos, []), bj = get(K.bandeja, []), p = get(K.perfil, {});
  var rolOpts = ["Facultativo", "Enfermería", "Administración", "Otro"].map(function (r) { return "<option>" + r + "</option>"; }).join("");
  var destOpts = cs.length ? cs.map(function (c, i) { return '<option value="' + i + '">' + esc(c.rol) + " · " + esc(c.nombre) + "</option>"; }).join("") : '<option value="">(añade un contacto arriba)</option>';
  var motivoOpts = Object.keys(MOTIVOS).map(function (k) { return '<option value="' + k + '">' + esc(MOTIVOS[k][0]) + "</option>"; }).join("");
  var filas = cs.map(function (c, i) {
    return "<tr><td>" + esc(c.rol) + "</td><td>" + esc(c.nombre) + "</td><td>" +
      (c.tel ? '<button class="mnx-mini" data-wa="' + i + '" title="WhatsApp">💬</button>' : "") + " " +
      (c.mail ? '<button class="mnx-mini" data-mail="' + i + '" title="E-mail">📧</button>' : "") + " " +
      (c.sala ? '<button class="mnx-mini" data-vid="' + i + '" title="Vídeo">🎥</button>' : "") +
      ' <button class="mnx-mini" data-del="' + i + '" title="Eliminar">🗑</button></td></tr>';
  }).join("");
  var bandejaHtml = bj.length ? bj.slice().reverse().map(function (b) {
    return '<div class="mnx-item"><b>' + esc(b.para || "—") + "</b> · " + esc(b.canal) + " · " + esc(String(b.fecha || "").slice(0, 16).replace("T", " ")) +
      ' <span class="mnx-chip ' + (b.estado === "pendiente" ? "aviso" : "ok") + '">' + esc(b.estado) + "</span>" +
      "<div class='ayuda'>" + esc(String(b.texto || "").slice(0, 140)) + "</div>" +
      "<div class='mnx-acciones'><button class='mnx-mini' data-re='" + b.id + "'>↻ Reenviar</button><button class='mnx-mini' data-rb='" + b.id + "'>🗑</button></div></div>";
  }).join("") : '<p class="vacio">Sin mensajes registrados.</p>';

  cu.innerHTML =
    '<div class="mnx-card"><h3>1 · Tu ficha</h3><div class="mnx-grid">' +
    '<label>Nombre<input id="mnx-pn" type="text" value="' + esc(p.nombre || "") + '"></label>' +
    '<label>Facultativo/a o centro<input id="mnx-pne" type="text" value="' + esc(p.neurologo || "") + '"></label>' +
    '<label>Contacto de referencia<input id="mnx-prf" type="text" value="' + esc(p.ref || "") + '"></label>' +
    '</div><div class="mnx-acciones"><button id="mnx-pgu" class="mnx-btn">Guardar ficha</button><button id="mnx-pdel" class="mnx-btn g2">Borrar datos v3</button></div></div>' +

    '<div class="mnx-card"><h3>2 · Equipo clínico</h3><div class="mnx-grid">' +
    '<label>Rol<select id="mnx-c-rol">' + rolOpts + "</select></label>" +
    '<label>Nombre<input id="mnx-c-nom" type="text" placeholder="Dra. …"></label>' +
    '<label>Teléfono internacional<input id="mnx-c-tel" type="tel" placeholder="34600112233"></label>' +
    '<label>E-mail<input id="mnx-c-mail" type="email" placeholder="consulta@centro.es"></label>' +
    '<label>Sala de vídeo (URL)<input id="mnx-c-sala" type="url" placeholder="https://meet.google.com/…"></label>' +
    '</div><button id="mnx-c-gu" class="mnx-btn">Añadir contacto</button>' +
    '<table class="mnx-tabla"><tbody>' + (filas || '<tr><td class="vacio">Sin contactos todavía.</td></tr>') + "</tbody></table>" +
    '<p class="ayuda">La app no aloja videollamadas (eso exigiría un servidor y rompería el local-first): abre la sala que el centro haya creado (Meet, Zoom, Whereby…). El enlace queda guardado en este dispositivo.</p></div>' +

    '<div class="mnx-card"><h3>3 · Mensaje rápido</h3><div class="mnx-grid">' +
    '<label>Para<select id="mnx-m-dest">' + destOpts + "</select></label>" +
    '<label>Motivo<select id="mnx-m-mot">' + motivoOpts + "</select></label>" +
    '</div><textarea id="mnx-m-txt" rows="7"></textarea>' +
    '<div class="mnx-acciones"><button class="mnx-btn" id="mnx-m-wa">💬 WhatsApp</button><button class="mnx-btn" id="mnx-m-mail">📧 E-mail</button><button class="mnx-btn" id="mnx-m-vid">🎥 Vídeo</button><button class="mnx-btn g2" id="mnx-m-cop">📋 Copiar</button></div>' +
    '<p class="ayuda" id="mnx-online"></p></div>' +

    '<div class="mnx-card"><h3>4 · Bandeja de salida</h3>' + bandejaHtml + "</div>" +

    '<div class="mnx-card"><h3>5 · Informe al especialista</h3><div class="mnx-acciones">' +
    '<button class="mnx-btn" id="mnx-i-print">🖨 Imprimir / PDF (+v3)</button>' +
    '<button class="mnx-btn" id="mnx-i-wa">💬 Enviar por WhatsApp</button>' +
    '<button class="mnx-btn" id="mnx-i-mail">📧 Enviar por e-mail</button>' +
    '<button class="mnx-btn" id="mnx-i-fhir">🧬 Exportar FHIR R4</button>' +
    '</div><p class="ayuda">Combina la vista previa de la pestaña Informe con las mediciones v3. Por WhatsApp se envía un resumen; para el documento completo usa Imprimir/PDF y adjunta el archivo.</p></div>' +

    '<div class="mnx-card"><h3>6 · Ficha SOS</h3><pre class="mnx-pre">' + esc(fichaSOS()) + "</pre>" +
    '<div class="mnx-acciones"><button class="mnx-btn" id="mnx-s-wa">💬 Enviar a un contacto</button><button class="mnx-btn g2" id="mnx-s-cop">📋 Copiar</button></div></div>';

  /* listeners */
  $("#mnx-pgu", cu).addEventListener("click", function () {
    set(K.perfil, { nombre: $("#mnx-pn", cu).value.trim(), neurologo: $("#mnx-pne", cu).value.trim(), ref: $("#mnx-prf", cu).value.trim() });
    alert("Ficha guardada en este dispositivo.");
  });
  $("#mnx-pdel", cu).addEventListener("click", function () {
    if (!confirm("¿Borrar TODOS los datos de la capa v3 (mediciones, contactos, bandeja, ficha)? No afecta a los datos de la app original.")) return;
    if (!confirm("Confirmación final: se eliminará de forma irreversible.")) return;
    Object.keys(K).forEach(function (k) { localStorage.removeItem(K[k]); });
    renderComunicacion();
  });
  $("#mnx-c-gu", cu).addEventListener("click", function () {
    var c = { rol: $("#mnx-c-rol", cu).value, nombre: $("#mnx-c-nom", cu).value.trim(), tel: $("#mnx-c-tel", cu).value.trim(), mail: $("#mnx-c-mail", cu).value.trim(), sala: $("#mnx-c-sala", cu).value.trim() };
    if (!c.nombre) { alert("Indica el nombre del contacto."); return; }
    var arr = get(K.contactos, []); arr.push(c); set(K.contactos, arr); renderComunicacion();
  });
  $$("[data-del]", cu).forEach(function (b) { b.addEventListener("click", function () { var arr = get(K.contactos, []); arr.splice(+b.getAttribute("data-del"), 1); set(K.contactos, arr); renderComunicacion(); }); });
  $$("[data-wa]", cu).forEach(function (b) { b.addEventListener("click", function () { var c = get(K.contactos, [])[+b.getAttribute("data-wa")]; if (c && abrirWhatsApp(c.tel, encabezado() + "\n\nBuenos días: quería comentar una consulta con usted.")) registrarBandeja(c, "wa"); }); });
  $$("[data-mail]", cu).forEach(function (b) { b.addEventListener("click", function () { var c = get(K.contactos, [])[+b.getAttribute("data-mail")]; if (c && abrirEmail(c.mail, "Neuroseguimiento: " + nombrePaciente(), encabezado())) registrarBandeja(c, "mail"); }); });
  $$("[data-vid]", cu).forEach(function (b) { b.addEventListener("click", function () { var c = get(K.contactos, [])[+b.getAttribute("data-vid")]; if (c && c.sala) window.open(c.sala, "_blank"); }); });

  function rellena() { var mot = $("#mnx-m-mot", cu).value; $("#mnx-m-txt", cu).value = MOTIVOS[mot][1](contactoSel(cu)); }
  $("#mnx-m-mot", cu).addEventListener("change", rellena);
  $("#mnx-m-dest", cu).addEventListener("change", rellena);
  rellena();
  $("#mnx-m-wa", cu).addEventListener("click", function () { enviar(cu, "wa"); });
  $("#mnx-m-mail", cu).addEventListener("click", function () { enviar(cu, "mail"); });
  $("#mnx-m-vid", cu).addEventListener("click", function () { enviar(cu, "vid"); });
  $("#mnx-m-cop", cu).addEventListener("click", function () { enviar(cu, "cop"); });
  $$("[data-re]", cu).forEach(function (b) {
    b.addEventListener("click", function () {
      var m = get(K.bandeja, []).filter(function (x) { return String(x.id) === b.getAttribute("data-re"); })[0];
      if (!m) return;
      if (m.canal === "wa") abrirWhatsApp(telDeNombre(m.para), m.texto);
      else if (m.canal === "mail") abrirEmail(mailDeNombre(m.para), "Neuroseguimiento: " + nombrePaciente(), m.texto);
      if (navigator.onLine) { m.estado = "enviado*"; set(K.bandeja, get(K.bandeja, [])); renderComunicacion(); }
    });
  });
  $$("[data-rb]", cu).forEach(function (b) { b.addEventListener("click", function () { set(K.bandeja, get(K.bandeja, []).filter(function (x) { return String(x.id) !== b.getAttribute("data-rb"); })); renderComunicacion(); }); });

  $("#mnx-i-print", cu).addEventListener("click", imprimirInforme);
  $("#mnx-i-wa", cu).addEventListener("click", function () { var c = contactoSel(cu); if (!c || !c.tel) { alert("Selecciona un contacto con teléfono."); return; } abrirWhatsApp(c.tel, textoInforme()); registrarBandeja(c, "wa"); });
  $("#mnx-i-mail", cu).addEventListener("click", function () { var c = contactoSel(cu); if (!c || !c.mail) { alert("Selecciona un contacto con e-mail."); return; } abrirEmail(c.mail, "Informe Neuroseguimiento " + fFecha(hoyISO()), textoInforme()); registrarBandeja(c, "mail"); });
  $("#mnx-i-fhir", cu).addEventListener("click", exportFHIR);
  $("#mnx-s-wa", cu).addEventListener("click", function () { var c = get(K.contactos, []).filter(function (x) { return x.tel; })[0]; if (!c) { alert("Añade un contacto con teléfono."); return; } abrirWhatsApp(c.tel, fichaSOS()); registrarBandeja(c, "wa"); });
  $("#mnx-s-cop", cu).addEventListener("click", function () { copiar(fichaSOS()); alert("Ficha SOS copiada."); });
  actOnline(cu);
}
function imprimirInforme() {
  var destino = document.getElementById("informeImpresion");
  var html = htmlInforme();
  if (destino) { destino.innerHTML = html + tablaV3HTML(); window.print(); return; }
  var w = window.open("", "_blank");
  if (!w) { alert("Permite las ventanas emergentes para generar el informe."); return; }
  w.document.write('<!doctype html><html><head><meta charset="utf-8"><title>Informe + ampliación v3</title>' +
    '<style>body{font-family:system-ui,sans-serif;padding:1.5cm;max-width:900px;color:#14273a}h1{font-size:17px}' +
    'table{border-collapse:collapse;width:100%;margin-top:8px}td,th{border:1px solid #ccc;padding:4px 8px;font-size:12px;text-align:left}' +
    'pre{white-space:pre-wrap;font-family:inherit;font-size:12px}</style></head><body>');
  w.document.write("<h1>Mi Neuroseguimiento — informe de apoyo + mediciones v3</h1><pre>" + esc(htmlPlano(html)) + "</pre>");
  w.document.write(tablaV3HTML());
  w.document.write("<p style='font-size:11px;color:#666'>Generado por el paciente con Mi Neuroseguimiento v2.2 + capa v3. No es un documento clínico firmado.</p></body></html>");
  w.document.close(); w.focus();
  setTimeout(function () { try { w.print(); } catch (e) {} }, 400);
}


/* ============================================================
   MÓDULO 3 · FHIR R4
   ============================================================ */
function exportFHIR() {
  var nombre = nombrePaciente();
  var COD = {
    ta:     { c: "8480-6", d: "Presión arterial sistólica" },
    ta2:    { c: "8462-4", d: "Presión arterial diastólica" },
    fc:     { c: "8867-4", d: "Frecuencia cardíaca" },
    peso:   { c: "29463-7", d: "Peso corporal" },
    altura: { c: "8302-2", d: "Altura corporal" },
    "colesterol-total": { c: "2093-9", d: "Colesterol total" },
    ldl:    { c: "13457-7", d: "Colesterol LDL" },
    hba1c:  { c: "4548-4", d: "Hemoglobina glicosilada (HbA1c)" },
    glucemia: { c: "2339-0", d: "Glucemia en sangre" },
    temp:   { c: "8310-2", d: "Temperatura corporal" },
    spo2:   { c: "59408-5", d: "Saturación de O₂ por pulsioximetría" }
  };
  var LOINC3 = {
    glucemia: { c: "2339-0", d: "Glucemia en sangre" },
    spo2:     { c: "59408-5", d: "Saturación de O₂ por pulsioximetría" },
    ppm:      { c: "8867-4", d: "Frecuencia cardíaca" }
  };
  var d = escanearApp();
  var entries = [{ resource: { resourceType: "Patient", id: "paciente-1", name: [{ text: nombre }] } }];

  (d.patologias || []).filter(function (x, i, a) { return x && a.indexOf(x) === i; }).forEach(function (p) {
    entries.push({ resource: { resourceType: "Condition",
      clinicalStatus: { coding: [{ system: "http://terminology.hl7.org/CodeSystem/condition-clinical", code: "active", display: "Activa" }] },
      verificationStatus: { coding: [{ system: "http://terminology.hl7.org/CodeSystem/condition-ver-status", code: "unconfirmed", display: "Sin confirmar clínicamente" }] },
      category: [{ text: "Declarado por el paciente" }],
      code: { text: p }, subject: { reference: "paciente-1", display: nombre } } });
  });

  function obs(origen, id, val, txt, unidad, fecha, hora) {
    var v = num(val);
    if (v == null || !txt) return;
    var c = origen === "n" ? COD[id] : LOINC3[id];
    var vq = { value: v };
    if (unidad) { vq.unit = unidad; vq.system = "http://unitsofmeasure.org"; vq.code = unidad; }
    entries.push({ resource: {
      resourceType: "Observation", status: "final",
      code: c ? { coding: [{ system: "http://loinc.org", code: c.c, display: c.d }], text: txt } : { text: txt },
      valueQuantity: vq,
      effectiveDateTime: String(fecha || "") + (hora ? "T" + hora : ""),
      subject: { reference: "paciente-1", display: nombre },
      meta: { source: origen === "n" ? "Mi Neuroseguimiento v2.2 (núcleo)" : "mejoras-v3 " + V }
    } });
  }

  get(K.med, []).slice(-60).forEach(function (m) {
    var t = TIPOS[m.tipo] || {};
    obs("v3", m.tipo, m.valor, t.label || m.tipo, m.tipo === "ppm" ? "beats/min" : (t.unidad || ""), m.fecha, m.hora);
  });

  d.mediciones.slice(-60).forEach(function (m) {
    var txt = m.nombre || m.tipo, uni = m.unidad || "";
    if (m.tipo === "ta" && m.v2 !== undefined && m.v2 !== null && m.v2 !== "") {
      obs("n", "ta", m.valor, txt + " (sistólica)", uni, m.fecha, m.hora);
      obs("n", "ta2", m.v2, txt + " (diastólica)", uni, m.fecha, m.hora);
    } else {
      obs("n", m.tipo, m.valor, txt, uni, m.fecha, m.hora);
    }
  });

  // ---- Medicación: db.pautas → MedicationStatement ----
  try {
    var _hoy = new Date(); _hoy.setHours(0, 0, 0, 0);
    var _nomPac = (db.perfil && db.perfil.nombre) || "Paciente";
    (Array.isArray(db.pautas) ? db.pautas : []).forEach(function (p) {
      if (!p || !p.nombre) return;
      var ini = p.inicio || "", fin = p.fin || "", est = "active";
      if (ini && new Date(ini + "T00:00") > _hoy) est = "intended";
      else if (fin && new Date(fin + "T12:00") < _hoy) est = "completed";
      var ms = {
        resourceType: "MedicationStatement",
        status: est,
        medicationCodeableConcept: { text: String(p.nombre) },
        subject: { reference: "paciente-1", display: _nomPac },
        meta: { source: "Mi Neuroseguimiento v2.2 (núcleo)" }
      };
      if (p.id) ms.id = "pauta-" + p.id;
      var dtxt = [p.dosis, p.hora].filter(Boolean).join(" · ");
      if (dtxt) ms.dosage = [{ text: dtxt }];
      if (ini || fin) {
        ms.effectivePeriod = {};
        if (ini) ms.effectivePeriod.start = ini;
        if (fin) ms.effectivePeriod.end = fin;
      }
      entries.push({ resource: ms });
    });
  } catch (e) { console.warn("pautas export:", e); }

  // ---- v3.13A: diabetes declarada en Mis datos → Condition ----
  try {
    var dia = (db.perfil && db.perfil.salud && db.perfil.salud.diabetes) || "";
    var dTxt = dia === "tipo1" ? "Diabetes mellitus tipo 1"
             : dia === "tipo2" ? "Diabetes mellitus tipo 2" : "";
    if (dTxt) {
      entries.push({ resource: { resourceType: "Condition",
        clinicalStatus: { coding: [{ system: "http://terminology.hl7.org/CodeSystem/condition-clinical", code: "active", display: "Activa" }] },
        verificationStatus: { coding: [{ system: "http://terminology.hl7.org/CodeSystem/condition-ver-status", code: "unconfirmed", display: "Sin confirmar clínicamente" }] },
        category: [{ text: "Declarado por el paciente" }],
        code: { text: dTxt },
        subject: { reference: "paciente-1", display: nombre },
        meta: { source: "Mi Neuroseguimiento v2.2 (núcleo)" } } });
    }
  } catch (e) { console.warn("diabetes export:", e); }

  // ---- v3.13B: cuestionarios → Observation (solo code.text, sin LOINC inventado) ----
  try {
    var NOMQ = { phq2: "PHQ-2 (cribado de depresión)", gad2: "GAD-2 (cribado de ansiedad)",
                 epworth: "Somnolencia (Escala de Epworth)", "fatiga-nrs": "Fatiga (Escala Numérica)" };
    (db.cuestionarios || []).slice(-40).forEach(function (c) {
      var pv = num(c.puntuacion);
      if (pv == null) return;
      entries.push({ resource: { resourceType: "Observation", status: "final",
        code: { text: NOMQ[c.inst] || c.inst },
        valueQuantity: { value: pv, unit: "puntos", system: "http://unitsofmeasure.org", code: "{score}" },
        effectiveDateTime: String(c.fecha || "") + "T00:00",
        subject: { reference: "paciente-1", display: nombre },
        note: [{ text: "Puntuación " + c.puntuacion + " sobre " + (c.max || "?") + " · ítems: " + (c.detalle || []).join(", ") }],
        meta: { source: "Mi Neuroseguimiento v2.2 (núcleo)" } } });
    });
  } catch (e) { console.warn("cuestionarios export:", e); }

  // ---- v3.13C: adherencia: db.tomas → MedicationAdministration ----
  try {
    var porId = {}; (db.pautas || []).forEach(function (p) { porId[p.id] = p; });
    Object.keys(db.tomas || {}).forEach(function (fecha) {
      var delDia = db.tomas[fecha] || {};
      Object.keys(delDia).forEach(function (pid) {
        var p = porId[pid] || { nombre: "Medicación", hora: "", dosis: "" };
        var v = delDia[pid];
        var st = v === "no" ? "aborted" : "completed";
        var nota = v === "no" ? "Dosis no administrada (declarado por el paciente)."
                 : v === "parcial" ? "Toma parcial (declarado por el paciente)." : "";
        var ma = { resourceType: "MedicationAdministration", id: "toma-" + fecha + "-" + pid,
          status: st,
          medicationCodeableConcept: { text: String(p.nombre || "") + (p.dosis ? " · " + p.dosis : "") },
          effectiveDateTime: fecha + "T" + (p.hora || "00:00"),
          subject: { reference: "paciente-1", display: nombre },
          meta: { source: "Mi Neuroseguimiento v2.2 (núcleo)" } };
        if (nota) ma.note = [{ text: nota }];
        entries.push({ resource: ma });
      });
    });
  } catch (e) { console.warn("adherencia export:", e); }

  // ---- Orden del Bundle: tipo, y fecha (reciente primero) dentro del tipo ----
  try {
    var RANGO = { Patient: 0, Condition: 1, MedicationStatement: 2, MedicationAdministration: 2.5, Observation: 3 };
    entries.sort(function (a, b) {
      var ra = a.resource || {}, rb = b.resource || {};
      var ta = RANGO[ra.resourceType], tb = RANGO[rb.resourceType];
      ta = (ta === undefined) ? 9 : ta; tb = (tb === undefined) ? 9 : tb;
      if (ta !== tb) return ta - tb;
      var fa = ra.effectiveDateTime || (ra.effectivePeriod && ra.effectivePeriod.start) || "";
      var fb = rb.effectiveDateTime || (rb.effectivePeriod && rb.effectivePeriod.start) || "";
      if (fa < fb) return 1;
      if (fa > fb) return -1;
      return 0;
    });
  } catch (e) { console.warn("orden:", e); }

  var bundle = { resourceType: "Bundle", type: "collection", timestamp: new Date().toISOString(),
    meta: { source: "Mi Neuroseguimiento v2.2 + mejoras-v3 " + V }, entry: entries };
  descargar("neuroseguimiento-fhir.json", JSON.stringify(bundle, null, 2), "application/fhir+json");
}

/* ============================================================
   Inyección de la pestaña y arranque
   ============================================================ */


function inyectarCSS() {
  var s = document.createElement("style");
  s.textContent = [
    ".mnx-off{display:none!important}",
    ".mnx-card{background:var(--surf);border:1px solid var(--borde);border-radius:var(--radio);box-shadow:var(--sombra);padding:1rem 1.1rem;margin-top:1.2rem}",
    ".mnx-badge{font-size:.72rem;font-weight:700;color:#fff;background:var(--turq);border-radius:999px;padding:.15rem .55rem;margin-left:.4rem;vertical-align:middle}",
    ".mnx-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:.6rem;margin:.5rem 0}",
    ".mnx-grid label{display:flex;flex-direction:column;gap:.25rem;font-size:.82rem;font-weight:600;color:var(--sec)}",
    ".mnx-card input,.mnx-card select,.mnx-card textarea{font:inherit;padding:.55rem .6rem;border:1px solid var(--borde);border-radius:10px;background:var(--surf2);color:var(--texto);min-height:44px;width:100%}",
    ".mnx-card textarea{min-height:130px;resize:vertical;margin-top:.4rem}",
    ".mnx-acciones{display:flex;gap:.5rem;flex-wrap:wrap;margin-top:.6rem}",
    ".mnx-btn{min-height:44px;padding:.5rem .9rem;border:0;border-radius:12px;background:var(--grad);color:#fff;font:inherit;font-weight:700;cursor:pointer}",
    ".mnx-btn.g2{background:var(--fondo2);color:var(--azul);border:1px solid var(--borde)}",
    ".mnx-mini{min-height:36px;min-width:36px;border:1px solid var(--borde);border-radius:10px;background:var(--surf2);color:var(--texto);cursor:pointer;font:inherit}",
    ".mnx-tabla{width:100%;border-collapse:collapse;font-size:.9rem;margin-top:.5rem}",
    ".mnx-tabla td,.mnx-tabla th{border-bottom:1px solid var(--borde);padding:.45rem .4rem;text-align:left;vertical-align:top}",
    ".mnx-chip{display:inline-block;font-size:.78rem;font-weight:700;border-radius:999px;padding:.1rem .5rem}",
    ".mnx-chip.ok{background:rgba(21,122,74,.14);color:var(--verde)}",
    ".mnx-chip.aviso{background:var(--aviso);color:var(--naranja)}",
    ".mnx-chip.crit{background:var(--peligroF);color:var(--rojo)}",
    ".mnx-alerta{background:var(--peligroF);border:1px solid var(--rojo);border-radius:12px;padding:.6rem .8rem;margin-top:.6rem;font-size:.9rem}",
    ".mnx-alerta.aviso{background:var(--aviso);border-color:var(--avisoB)}",
    ".mnx-note{font-size:.88rem;color:var(--sec);margin:.3rem 0}",
    ".mnx-item{border:1px solid var(--borde);border-radius:12px;padding:.6rem .7rem;margin-top:.5rem;background:var(--surf2)}",
    ".mnx-pre{white-space:pre-wrap;background:var(--surf2);border:1px solid var(--borde);border-radius:12px;padding:.7rem;font-size:.85rem;overflow:auto}"
  ].join("\n");
  document.head.appendChild(s);
}
/* ===== v3.2 · inyección robusta de la pestaña + arranque ===== */
var NAV_CANDIDATOS = ".menu, nav, .tabs, .tabbar, .bottom-nav, [role='tablist']";

function botonesDe(n) {
  var b = $$(":scope > button, :scope > a", n);
  return b.length ? b : $$("button, a", n);
}
function navVisible() {
  var lista = $$(NAV_CANDIDATOS).filter(function (n) {
    return !n.closest("#comunicacion") && botonesDe(n).length >= 2;
  });
  return lista.filter(function (n) { return n.classList.contains("menu") && n.offsetParent !== null; })[0]
      || lista.filter(function (n) { return n.offsetParent !== null; })[0]
      || $(".menu") || lista[0] || null;
}
function botonRefugio() {
  if (document.getElementById("mnx-refugio")) return;
  var b = el('<button id="mnx-refugio" type="button" style="position:fixed;right:10px;bottom:10px;z-index:9999;background:var(--grad,#0f9d8f);color:#fff;border:0;border-radius:999px;padding:.7rem 1rem;font:700 .9rem system-ui;box-shadow:0 4px 14px rgba(0,0,0,.28)">📨 Comunicación</button>');
  b.addEventListener("click", function (e) {
    e.preventDefault();
    if (location.hash !== "#comunicacion") location.hash = "#comunicacion";
    activarComunicacion();
  });
  document.body.appendChild(b);
}
function quitarRefugio() { var b = document.getElementById("mnx-refugio"); if (b) b.remove(); }

function inyectarSeccion() {
  var previo = document.getElementById("comunicacion");
  if (previo) { miSec = previo; return; }                 // idempotente: no duplica
  var main = document.querySelector("main") || document.body;
  miSec = el('<section id="comunicacion" class="oculto"><h2>Comunicación clínica</h2>' +
    '<p class="ayuda">Canal paciente ↔ equipo. Los mensajes se redactan en este dispositivo y solo salen al pulsar Enviar (tus apps de WhatsApp, correo o navegador). Sin servidores intermedios.</p>' +
    '<div id="mnx-cuerpo"></div></section>');
  main.appendChild(miSec);
}
function inyectarNavegacion() {
  var menu = navVisible();
  if (!menu) { botonRefugio(); return false; }            // ya no es un fallo silencioso
  var previo = menu.querySelector("[data-mnx-com]");
  if (previo) { miBoton = previo; return menu.offsetParent !== null; }
  miBoton = el('<button type="button" data-mnx-com="1"><span class="ico">📨</span><span>Comunicación</span></button>');
  var ref = null;
  botonesDe(menu).forEach(function (b) {
    if (/ajuste|copia|configuraci|datos/i.test(b.textContent || "")) ref = b;
  });
  if (ref) menu.insertBefore(miBoton, ref); else menu.appendChild(miBoton);
  miBoton.addEventListener("click", function (e) {
    e.preventDefault();
    if (location.hash !== "#comunicacion") location.hash = "#comunicacion";
    activarComunicacion();
  });
  menu.addEventListener("click", function (e) {
    var b = e.target.closest("button,a");
    if (b && b !== miBoton) setTimeout(function () { if (location.hash !== "#comunicacion") desactivar(); }, 80);
  });
  // que el botón no se salga de la pantalla en móvil
  var cs = getComputedStyle(menu);
  if (cs.overflowX === "hidden") menu.style.overflowX = "auto";
  if (cs.display === "grid") {
    var cols = cs.gridTemplateColumns.split(" ").filter(Boolean).length;
    if (cols < menu.children.length) menu.style.gridTemplateColumns = "repeat(" + menu.children.length + ",minmax(0,1fr))";
  }
  var visible = menu.offsetParent !== null;
  if (visible) quitarRefugio(); else botonRefugio();      // menú oculto (hamburguesa) → refugio
  return visible;
}
/* ===== v3.3 · la navegación la lleva el núcleo ===== */
function esComunicacion(){ return /^#\/?comunicacion$/i.test(location.hash || ""); }
function hayEntradaNucleo(){ return !!document.querySelector('[data-ir="comunicacion"]'); }
function esVisible(n){ var r=n.getBoundingClientRect(); return r.width>0 && r.height>0 && getComputedStyle(n).display!=="none"; }
function botonesDe(n){ var b=$$(":scope > button, :scope > a",n); return b.length?b:$$("button, a",n); }
function navVisible(){
  var lista=$$(".menu, nav, .tabs, .tabbar, .bottom-nav, .barrainferior").filter(function(n){
    return !n.closest("#vista-comunicacion") && botonesDe(n).length>=2;
  });
  return lista.filter(function(n){ return n.classList.contains("menu") && esVisible(n); })[0]
      || lista.filter(function(n){ return esVisible(n); })[0] || lista[0] || null;
}
function inyectarSeccion(){
  var previo=document.getElementById("vista-comunicacion");
  if(previo){ miSec=previo; return; }
  var main=document.querySelector("main")||document.body;
  miSec=el('<section id="vista-comunicacion" class="vista oculto"><h2>Comunicación clínica</h2>'
    +'<p class="ayuda">Canal paciente ↔ equipo. Los mensajes se redactan en este dispositivo y solo salen al pulsar Enviar (tus apps de WhatsApp, correo o navegador). Sin servidores intermedios.</p>'
    +'<div id="mnx-cuerpo"></div></section>');
  main.appendChild(miSec);
}
function activarComunicacion(){
  if(!miSec) return;
  $$(".vista").forEach(function(s){ s.classList.toggle("oculto", s!==miSec); });
  miSec.classList.remove("oculto");
  var t=document.getElementById("tituloVista"); if(t) t.textContent="Comunicación";
  var d=document.getElementById("descVista"); if(d) d.textContent="Equipo clínico, mensajes e informes";
  $$("[data-ir]").forEach(function(b){ b.setAttribute("aria-current", b.dataset.ir==="comunicacion"?"page":"false"); });
  renderComunicacion(); window.scrollTo(0,0);
}
function desactivar(){ if(miSec) miSec.classList.add("oculto"); }
function inyectarNavegacion(){
  if(hayEntradaNucleo()) return true;
  var menu=navVisible(); if(!menu) return false;
  var previo=menu.querySelector("[data-mnx-com]");
  if(previo){ miBoton=previo; return esVisible(menu); }
  miBoton=el('<button type="button" data-mnx-com="1"><span class="ico">📨</span>Comunicación</button>');
  menu.appendChild(miBoton);
  miBoton.addEventListener("click", function(e){ e.preventDefault(); location.hash="#/comunicacion"; activarComunicacion(); });
  return esVisible(menu);
}
function asegurar(){
  inyectarSeccion();
  var ok=inyectarNavegacion();
  if(esComunicacion()) activarComunicacion();
  return ok || hayEntradaNucleo();
}
function vigilar(){
  var t;
  try{ new MutationObserver(function(){ clearTimeout(t); t=setTimeout(function(){
    if(!miSec || !document.body.contains(miSec)) asegurar();
    else if(esComunicacion() && miSec.classList.contains("oculto")) activarComunicacion();
  },250); }).observe(document.body,{childList:true,subtree:true}); }catch(e){}
}
function init(){
  try{
    inyectarCSS();
    try{ if(typeof PINTAR==="object") PINTAR.comunicacion=function(){ renderComunicacion(); }; }catch(e){}
    var secMed=document.getElementById("vista-mediciones")||document.getElementById("mediciones");
    if(!secMed) $$("main section, main > div").some(function(s){ if(/Nueva medición/i.test(s.textContent||"")){ secMed=s; return true; } });
    if(secMed) inyectarMediciones(secMed);
    var ok=asegurar();
    vigilar();
    [600,1500,3000].forEach(function(ms){ setTimeout(asegurar,ms); });
    window.addEventListener("hashchange", function(){ if(esComunicacion()) activarComunicacion(); else desactivar(); });
    window.addEventListener("online", function(){ if(esComunicacion()) renderComunicacion(); });
    window.addEventListener("offline", function(){ if(esComunicacion()) renderComunicacion(); });
    console.log("mejoras-v3 "+V+" · entrada del núcleo: "+(hayEntradaNucleo()?"SÍ":(ok?"botón inyectado":"NO ENCONTRADA")));
  }catch(e){ console.warn("mejoras-v3: fallo parcial", e); }
}
if(document.readyState==="loading") document.addEventListener("DOMContentLoaded", function(){ setTimeout(init,400); });
else setTimeout(init,400);




})();