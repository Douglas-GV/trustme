/* =========================================================
   TrustMe · Descifrado del apartado Staff
   AES-GCM 256 + PBKDF2-SHA256 con la Web Crypto API.
   El contenido viaja cifrado dentro de staff.html; sin la
   contraseña correcta no se puede leer.
   ========================================================= */

(function () {
  "use strict";

  // En sessionStorage se guarda la CLAVE DERIVADA, nunca la contraseña
  var CLAVE_SESION = "trustme-staff-sesion";

  // Borra la versión anterior, que guardaba la contraseña en texto plano
  try { sessionStorage.removeItem("trustme-staff-clave"); } catch (e) { /* sin sessionStorage */ }

  var formulario = document.getElementById("form-staff");
  var campoClave = document.getElementById("clave-staff");
  var recordar = document.getElementById("recordar-staff");
  var mensaje = document.getElementById("mensaje-staff");
  var tarjetaLogin = document.getElementById("tarjeta-login");
  var zonaLogin = document.getElementById("zona-login");
  var zonaContenido = document.getElementById("staff-contenido");
  var botonSalir = document.getElementById("salir-staff");
  var bloqueCifrado = document.getElementById("staff-cifrado");

  /* ---------- Utilidades ---------- */
  function base64ABytes(texto) {
    var binario = atob(texto);
    var bytes = new Uint8Array(binario.length);
    for (var i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i);
    return bytes;
  }

  function bytesABase64(bytes) {
    var binario = "";
    for (var i = 0; i < bytes.length; i++) binario += String.fromCharCode(bytes[i]);
    return btoa(binario);
  }

  var datos = JSON.parse(bloqueCifrado.textContent);

  // La sesión guarda la clave derivada junto con la sal del bloque:
  // si el bloque cambia (nueva contraseña), la sesión vieja deja de valer.
  function leerSesion() {
    try {
      var sesion = JSON.parse(sessionStorage.getItem(CLAVE_SESION));
      return sesion && sesion.salt === datos.salt ? base64ABytes(sesion.k) : null;
    } catch (e) { return null; }
  }

  function guardarSesion(claveBytes) {
    try {
      if (claveBytes) sessionStorage.setItem(CLAVE_SESION, JSON.stringify({ salt: datos.salt, k: bytesABase64(claveBytes) }));
      else sessionStorage.removeItem(CLAVE_SESION);
    } catch (e) { /* sin sessionStorage: no pasa nada */ }
  }

  /* ---------- Descifrar ---------- */
  // 1) PBKDF2-SHA256 convierte la contraseña en 256 bits de clave (lento a propósito)
  function derivarClave(contrasena) {
    return crypto.subtle.importKey("raw", new TextEncoder().encode(contrasena), "PBKDF2", false, ["deriveBits"])
      .then(function (claveBase) {
        return crypto.subtle.deriveBits(
          { name: "PBKDF2", salt: base64ABytes(datos.salt), iterations: datos.iter, hash: "SHA-256" },
          claveBase,
          256
        );
      })
      .then(function (bits) { return new Uint8Array(bits); });
  }

  // 2) AES-GCM descifra. Si la clave es incorrecta, falla al verificar y la promesa se rechaza.
  function descifrarConClave(claveBytes) {
    return crypto.subtle.importKey("raw", claveBytes, "AES-GCM", false, ["decrypt"])
      .then(function (clave) {
        return crypto.subtle.decrypt({ name: "AES-GCM", iv: base64ABytes(datos.iv) }, clave, base64ABytes(datos.data));
      })
      .then(function (plano) {
        return new TextDecoder().decode(plano);
      });
  }

  /* ---------- Mostrar contenido ---------- */
  function mostrarContenido(html) {
    zonaContenido.innerHTML = html;
    zonaLogin.hidden = true;
    zonaContenido.hidden = false;
    botonSalir.hidden = false;
    activarBuscador();
    activarCopiar();
    window.scrollTo(0, 0);
  }

  // Buscador dentro del contenido descifrado
  function normalizar(texto) {
    return texto.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  }

  function activarBuscador() {
    var buscador = document.getElementById("buscar-staff");
    if (!buscador) return;
    buscador.addEventListener("input", function () {
      var consulta = normalizar(buscador.value.trim());
      zonaContenido.querySelectorAll(".staff-seccion").forEach(function (seccion) {
        var titulo = normalizar(seccion.querySelector("h2") ? seccion.querySelector("h2").textContent : "");
        var tituloCoincide = consulta && titulo.indexOf(consulta) !== -1;
        var visibles = 0;
        seccion.querySelectorAll("li").forEach(function (item) {
          var coincide = !consulta || tituloCoincide || normalizar(item.textContent).indexOf(consulta) !== -1;
          item.hidden = !coincide;
          if (coincide) visibles++;
        });
        seccion.hidden = visibles === 0;
      });
    });
  }

  // Clic en un <code> para copiarlo (usa la función de main.js)
  function activarCopiar() {
    zonaContenido.querySelectorAll(".staff-seccion code").forEach(function (codigo) {
      codigo.setAttribute("title", "Clic para copiar");
      codigo.addEventListener("click", function () {
        if (window.TrustMeCopiar) window.TrustMeCopiar(codigo.textContent);
      });
    });
  }

  /* ---------- Error con sacudida ---------- */
  function mostrarError(texto) {
    mensaje.textContent = texto;
    tarjetaLogin.classList.remove("sacudir");
    void tarjetaLogin.offsetWidth; // reinicia la animación
    tarjetaLogin.classList.add("sacudir");
    campoClave.select();
  }

  /* ---------- Eventos ---------- */
  if (!window.crypto || !crypto.subtle) {
    mensaje.textContent = "Tu navegador no permite descifrar aquí (se necesita HTTPS o un navegador moderno).";
    return;
  }

  formulario.addEventListener("submit", function (evento) {
    evento.preventDefault();
    var contrasena = campoClave.value;
    if (!contrasena) {
      mostrarError("Escribe la contraseña.");
      return;
    }
    mensaje.textContent = "Descifrando…";
    var claveBytes;
    derivarClave(contrasena).then(function (k) {
      claveBytes = k;
      return descifrarConClave(k);
    }).then(function (html) {
      mensaje.textContent = "";
      campoClave.value = ""; // no dejar la contraseña en la página
      guardarSesion(recordar.checked ? claveBytes : null);
      mostrarContenido(html);
    }).catch(function () {
      mostrarError("Contraseña incorrecta");
    });
  });

  botonSalir.addEventListener("click", function () {
    guardarSesion(null);
    window.location.reload();
  });

  // Si se recordó en esta sesión, intenta entrar solo
  var guardada = leerSesion();
  if (guardada) {
    recordar.checked = true;
    descifrarConClave(guardada).then(mostrarContenido).catch(function () { guardarSesion(null); });
  }
})();
