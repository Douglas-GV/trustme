/* =========================================================
   TrustMe · Términos de donación ("Antes de donar")
   Un solo modal para donar.html y tienda.html.
   - Botones con data-terminos (PayPal, Ko-fi, SINPE): si no se
     aceptaron en los últimos 30 días, se abre el modal y, al
     aceptar, se hace la acción original del botón (abrir el
     enlace en pestaña nueva o copiar el número).
   - Elementos con data-ver-terminos: abren el modal siempre.
   - API para otras páginas: window.TrustMeTerminos.abrir({ alAceptar, alCerrar })
   Requiere Bootstrap (modal: Escape, clic afuera, foco atrapado
   y aria-modal) y, para copiar, window.TrustMeCopiar de main.js.
   ========================================================= */

(function () {
  "use strict";

  var CLAVE = "trustme-terminos-donacion-v1";
  var VIGENCIA_MS = 30 * 24 * 60 * 60 * 1000; // 30 días

  if (!window.bootstrap || !window.bootstrap.Modal) return;

  /* ---------- Aceptación guardada (localStorage) ---------- */
  function aceptado() {
    try {
      var datos = JSON.parse(localStorage.getItem(CLAVE));
      return Boolean(datos && typeof datos.fecha === "number" && Date.now() - datos.fecha < VIGENCIA_MS);
    } catch (e) {
      return false;
    }
  }

  function guardarAceptacion() {
    try {
      localStorage.setItem(CLAVE, JSON.stringify({ fecha: Date.now() }));
    } catch (e) { /* sin localStorage: se volverá a preguntar */ }
  }

  /* ---------- Modal (se crea una sola vez) ---------- */
  var html =
    '<div class="modal fade modal-tm modal-terminos" id="modal-terminos" tabindex="-1" aria-labelledby="modal-terminos-titulo" aria-describedby="terminos-intro" aria-hidden="true">' +
      '<div class="modal-dialog modal-dialog-centered modal-dialog-scrollable modal-fullscreen-sm-down">' +
        '<div class="modal-content">' +
          '<div class="modal-header">' +
            '<h2 class="modal-title" id="modal-terminos-titulo"><i class="bi bi-shield-check" aria-hidden="true"></i> Antes de donar</h2>' +
            '<button type="button" class="btn-cerrar" data-bs-dismiss="modal" aria-label="Cerrar"><i class="bi bi-x-lg" aria-hidden="true"></i></button>' +
          "</div>" +
          '<div class="modal-body">' +
            '<p class="terminos-intro" id="terminos-intro">Gracias por querer apoyar a TrustMe. Todo lo que se recauda se usa únicamente para pagar el servidor y mantenerlo funcionando, no para lucro personal. Antes de continuar, lee estos términos:</p>' +
            '<ol class="terminos-lista">' +
              "<li><strong>Sin reembolsos.</strong> Bajo ninguna circunstancia (wipes, cierre o retiro del servidor, cambios en el juego, o cualquier situación similar) se realizan reembolsos por donaciones o compras.</li>" +
              "<li><strong>Baneos por romper las reglas.</strong> Si eres baneado por infringir las reglas, nos reservamos el derecho de rechazar cualquier reembolso. Si vas a apoyar a TrustMe, respeta las reglas.</li>" +
              "<li><strong>Contracargos.</strong> Cualquier devolución o disputa de cargo en PayPal u otro medio de pago resultará en un baneo inmediato de todas nuestras comunidades y servidores. Esto también puede afectar a los miembros de tu equipo o clan.</li>" +
              "<li><strong>Sin privilegios.</strong> Donar o comprar no te da ningún derecho sobre el servidor, sus decisiones ni su staff.</li>" +
              "<li><strong>Skins.</strong> Las skins de la tienda son solo estéticas y funcionan únicamente en el servidor TrustMe. Si el servidor deja de existir, dejan de estar disponibles.</li>" +
            "</ol>" +
            '<p class="terminos-reglas"><a href="index.html#reglas">Lee también nuestras reglas</a></p>' +
          "</div>" +
          '<div class="modal-footer">' +
            '<label class="casilla-tm" for="terminos-acepto">' +
              '<input type="checkbox" id="terminos-acepto"> <span>He leído y acepto estos términos</span>' +
            "</label>" +
            '<div class="terminos-botones">' +
              '<button type="button" class="btn-tm btn-contorno btn-tm-sm" id="terminos-cancelar">Cancelar</button>' +
              '<button type="button" class="btn-tm btn-neon btn-tm-sm" id="terminos-aceptar" disabled>Aceptar y continuar</button>' +
            "</div>" +
          "</div>" +
        "</div>" +
      "</div>" +
    "</div>";

  document.body.insertAdjacentHTML("beforeend", html);

  var modal = document.getElementById("modal-terminos");
  var casilla = document.getElementById("terminos-acepto");
  var botonAceptar = document.getElementById("terminos-aceptar");
  var instancia = window.bootstrap.Modal.getOrCreateInstance(modal);
  var pendiente = null; // { alAceptar, alCerrar } de la apertura actual
  var focoPrevio = null; // a dónde vuelve el foco al cerrar
  var listo = false; // true cuando terminó la animación de apertura
  var cerrando = false; // true mientras corre la animación de cierre

  // Bootstrap ignora hide() mientras el modal se está abriendo: si pasa, cierra al terminar
  function cerrar() {
    if (listo) instancia.hide();
    else modal.addEventListener("shown.bs.modal", function () { instancia.hide(); }, { once: true });
  }

  modal.addEventListener("shown.bs.modal", function () { listo = true; });
  modal.addEventListener("hide.bs.modal", function () { listo = false; cerrando = true; });
  document.getElementById("terminos-cancelar").addEventListener("click", cerrar);

  casilla.addEventListener("change", function () {
    botonAceptar.disabled = !casilla.checked;
  });

  botonAceptar.addEventListener("click", function () {
    if (!casilla.checked) return;
    guardarAceptacion();
    // La acción va aquí, dentro del clic, para que el navegador permita abrir la pestaña y copiar
    var alAceptar = pendiente && pendiente.alAceptar;
    if (pendiente) pendiente.alAceptar = null; // un doble clic no repite la acción
    botonAceptar.disabled = true;
    if (alAceptar) alAceptar();
    cerrar();
  });

  modal.addEventListener("hidden.bs.modal", function () {
    var alCerrar = pendiente && pendiente.alCerrar;
    var volver = focoPrevio;
    cerrando = false;
    pendiente = null;
    focoPrevio = null;
    if (alCerrar) alCerrar();
    else if (volver && document.contains(volver) && volver.focus) volver.focus();
  });

  function abrir(opciones) {
    // Si todavía se está cerrando, se abre al terminar (Bootstrap ignoraría show())
    if (cerrando) {
      modal.addEventListener("hidden.bs.modal", function () { abrir(opciones); }, { once: true });
      return;
    }
    pendiente = opciones || {};
    focoPrevio = document.activeElement;
    casilla.checked = false;
    botonAceptar.disabled = true;
    instancia.show();
  }

  /* ---------- Acción original del botón de donación ---------- */
  function accionOriginal(boton) {
    if (boton.hasAttribute("data-copiar")) {
      if (window.TrustMeCopiar) window.TrustMeCopiar(boton.getAttribute("data-copiar"));
      return;
    }
    var href = boton.getAttribute("href");
    if (!href) return;
    if (boton.getAttribute("target") === "_blank") window.open(href, "_blank", "noopener");
    else window.location.href = href;
  }

  // Fase de captura en window: corre antes que el copiado de main.js y que la navegación del enlace
  window.addEventListener("click", function (evento) {
    var objetivo = evento.target.closest ? evento.target : evento.target.parentElement;
    if (!objetivo) return;

    var ver = objetivo.closest("[data-ver-terminos]");
    if (ver) {
      evento.preventDefault();
      abrir();
      return;
    }

    var boton = objetivo.closest("[data-terminos]");
    if (!boton || aceptado()) return; // ya aceptó: el botón funciona como siempre
    evento.preventDefault();
    evento.stopPropagation();
    abrir({ alAceptar: function () { accionOriginal(boton); } });
  }, true);

  window.TrustMeTerminos = { abrir: abrir, aceptado: aceptado };
})();
