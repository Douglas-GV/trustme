/* =========================================================
   TrustMe · JavaScript principal
   Navegación, animaciones, copiar, contadores y horarios.
   ========================================================= */

(function () {
  "use strict";

  /* ---------- Configuración de horarios ---------- */
  // Costa Rica es UTC−6 todo el año (sin horario de verano)
  var DESFASE_CR_MS = -6 * 60 * 60 * 1000;
  // Hora de referencia del wipe en CR (aprox., depende de Facepunch)
  var HORA_WIPE_CR = 18;

  var DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
  var MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio",
    "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

  var reducirMovimiento = window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* =========================================================
     LÓGICA DE FECHAS (siempre en hora de Costa Rica)
     Truco: se suma el desfase de CR al instante real y se leen
     los campos con getUTC*(). Así no importa la zona del visitante.
     ========================================================= */

  // Devuelve un Date cuyos campos UTC son la hora "de reloj" en CR
  function ahoraEnCR(ms) {
    var instante = typeof ms === "number" ? ms : Date.now();
    return new Date(instante + DESFASE_CR_MS);
  }

  // Convierte una fecha/hora de CR (año, mes 0-11, día, hora) al instante real en ms.
  // Date.UTC acepta días o meses fuera de rango y los ajusta solo (ej. día 35).
  function crAInstante(anio, mes, dia, hora, minuto) {
    return Date.UTC(anio, mes, dia, hora || 0, minuto || 0) - DESFASE_CR_MS;
  }

  // Estado de las raids: abiertas de sábado 00:00 a lunes 00:00 (CR)
  function estadoRaids(ms) {
    var cr = ahoraEnCR(ms);
    var diaSemana = cr.getUTCDay(); // 0 = domingo, 6 = sábado
    var anio = cr.getUTCFullYear();
    var mes = cr.getUTCMonth();
    var dia = cr.getUTCDate();
    var abiertas = diaSemana === 6 || diaSemana === 0;
    var cambio;

    if (abiertas) {
      // Se cierran el lunes a las 00:00
      var diasHastaLunes = diaSemana === 6 ? 2 : 1;
      cambio = crAInstante(anio, mes, dia + diasHastaLunes);
    } else {
      // Se abren el sábado a las 00:00
      cambio = crAInstante(anio, mes, dia + (6 - diaSemana));
    }

    return { abiertas: abiertas, cambioEn: cambio };
  }

  // Día del mes del primer jueves (mes 0-11)
  function primerJueves(anio, mes) {
    var diaSemana = new Date(Date.UTC(anio, mes, 1)).getUTCDay();
    return 1 + ((4 - diaSemana + 7) % 7);
  }

  // Los dos wipes de un mes: primer jueves (forzado) y +14 días
  function wipesDelMes(anio, mes) {
    var jueves = primerJueves(anio, mes);
    return [
      crAInstante(anio, mes, jueves, HORA_WIPE_CR),
      crAInstante(anio, mes, jueves + 14, HORA_WIPE_CR)
    ];
  }

  // Próximo wipe a partir de ahora (instante real en ms)
  function proximoWipe(ms) {
    var ahora = typeof ms === "number" ? ms : Date.now();
    var cr = ahoraEnCR(ahora);
    var anio = cr.getUTCFullYear();
    var mes = cr.getUTCMonth();

    // Revisa este mes y los dos siguientes por seguridad
    for (var i = 0; i < 3; i++) {
      var fecha = new Date(Date.UTC(anio, mes + i, 1));
      var wipes = wipesDelMes(fecha.getUTCFullYear(), fecha.getUTCMonth());
      for (var j = 0; j < wipes.length; j++) {
        if (wipes[j] > ahora) return wipes[j];
      }
    }
    return null;
  }

  // Fecha larga en español, en hora CR: "jueves 17 de diciembre"
  function fechaLargaCR(ms) {
    var cr = ahoraEnCR(ms);
    return DIAS[cr.getUTCDay()] + " " + cr.getUTCDate() + " de " + MESES[cr.getUTCMonth()];
  }

  // Separa milisegundos en días, horas, minutos y segundos
  function partesTiempo(msRestantes) {
    var total = Math.max(0, Math.floor(msRestantes / 1000));
    return {
      d: Math.floor(total / 86400),
      h: Math.floor((total % 86400) / 3600),
      m: Math.floor((total % 3600) / 60),
      s: total % 60
    };
  }

  // Expone las funciones para probarlas desde la consola del navegador
  window.TrustMeHorarios = {
    ahoraEnCR: ahoraEnCR,
    estadoRaids: estadoRaids,
    proximoWipe: proximoWipe,
    wipesDelMes: wipesDelMes,
    fechaLargaCR: fechaLargaCR
  };

  // Si no hay DOM (por ejemplo, pruebas en Node), no seguir
  if (typeof document === "undefined" || !document.querySelector) return;

  document.documentElement.classList.remove("no-js");

  /* ---------- Contadores en vivo de raids y wipe ---------- */
  function pintarContador(contenedor, msRestantes) {
    if (!contenedor) return;
    var partes = partesTiempo(msRestantes);
    contenedor.querySelectorAll("[data-unidad]").forEach(function (el) {
      var valor = partes[el.getAttribute("data-unidad")];
      el.textContent = el.getAttribute("data-unidad") === "d" ? valor : String(valor).padStart(2, "0");
    });
  }

  function actualizarHorarios() {
    var ahora = Date.now();

    // Raids
    var tarjetaRaids = document.getElementById("tarjeta-raids");
    if (tarjetaRaids) {
      var raids = estadoRaids(ahora);
      tarjetaRaids.classList.toggle("raids-on", raids.abiertas);
      document.getElementById("estado-raids").textContent = raids.abiertas ? "RAIDS ON" : "RAIDS OFF";
      document.getElementById("texto-raids").textContent = raids.abiertas ? "Se cierran en" : "Se abren en";
      pintarContador(document.getElementById("contador-raids"), raids.cambioEn - ahora);
    }

    // Wipe
    var fechaWipe = document.getElementById("fecha-wipe");
    if (fechaWipe) {
      var wipe = proximoWipe(ahora);
      var texto = fechaLargaCR(wipe);
      fechaWipe.textContent = texto.charAt(0).toUpperCase() + texto.slice(1);
      pintarContador(document.getElementById("contador-wipe"), wipe - ahora);
    }
  }

  if (document.getElementById("tarjeta-raids") || document.getElementById("fecha-wipe")) {
    actualizarHorarios();
    setInterval(actualizarHorarios, 1000);
  }

  /* ---------- Navbar: sólida al bajar ---------- */
  var navbar = document.getElementById("navbar");
  var botonArriba = document.getElementById("volver-arriba");

  function alHacerScroll() {
    var y = window.scrollY || window.pageYOffset;
    if (navbar) navbar.classList.toggle("navbar-solida", y > 40);
    if (botonArriba) botonArriba.classList.toggle("visible", y > 600);
  }

  window.addEventListener("scroll", alHacerScroll, { passive: true });
  alHacerScroll();

  // Fondo sólido mientras el menú móvil está abierto
  var menu = document.getElementById("menu");
  if (menu && navbar) {
    menu.addEventListener("show.bs.collapse", function () { navbar.classList.add("navbar-abierta"); });
    menu.addEventListener("hidden.bs.collapse", function () { navbar.classList.remove("navbar-abierta"); });

    // Cerrar el menú móvil al tocar un enlace interno
    menu.querySelectorAll('a[href^="#"]').forEach(function (enlace) {
      enlace.addEventListener("click", function () {
        if (menu.classList.contains("show") && window.bootstrap) {
          window.bootstrap.Collapse.getOrCreateInstance(menu).hide();
        }
      });
    });
  }

  /* ---------- Volver arriba ---------- */
  if (botonArriba) {
    botonArriba.addEventListener("click", function () {
      window.scrollTo({ top: 0, behavior: reducirMovimiento ? "auto" : "smooth" });
    });
  }

  /* ---------- Enlace activo según la sección visible ---------- */
  var enlacesNav = document.querySelectorAll('.navbar-trustme .nav-link[href^="#"]');
  if ("IntersectionObserver" in window && enlacesNav.length) {
    var observadorSecciones = new IntersectionObserver(function (entradas) {
      entradas.forEach(function (entrada) {
        if (!entrada.isIntersecting) return;
        var id = entrada.target.id;
        enlacesNav.forEach(function (enlace) {
          var activo = enlace.getAttribute("href") === "#" + id;
          enlace.classList.toggle("active", activo);
          if (activo) enlace.setAttribute("aria-current", "true");
          else enlace.removeAttribute("aria-current");
        });
      });
    }, { rootMargin: "-45% 0px -50% 0px" });

    enlacesNav.forEach(function (enlace) {
      var seccion = document.querySelector(enlace.getAttribute("href"));
      if (seccion) observadorSecciones.observe(seccion);
    });
  }

  /* ---------- Aparición suave al hacer scroll ---------- */
  var elementosRevelar = document.querySelectorAll(".revelar");
  if (reducirMovimiento || !("IntersectionObserver" in window)) {
    elementosRevelar.forEach(function (el) { el.classList.add("visible"); });
  } else {
    var observadorRevelar = new IntersectionObserver(function (entradas, obs) {
      entradas.forEach(function (entrada) {
        if (entrada.isIntersecting) {
          entrada.target.classList.add("visible");
          obs.unobserve(entrada.target);
        }
      });
    }, { threshold: 0.12, rootMargin: "0px 0px -40px 0px" });
    elementosRevelar.forEach(function (el) { observadorRevelar.observe(el); });
  }

  /* ---------- Video de fondo de la portada ----------
     No se carga con "movimiento reducido" ni con ahorro de datos: queda la imagen. */
  var videoHero = document.querySelector(".hero-video");
  var ahorroDatos = navigator.connection && navigator.connection.saveData;
  if (videoHero && !reducirMovimiento && !ahorroDatos) {
    var esMovil = window.matchMedia("(max-width: 767px)").matches;
    videoHero.muted = true;
    videoHero.src = esMovil ? videoHero.dataset.videoMovil : videoHero.dataset.video;
    videoHero.addEventListener("playing", function () {
      videoHero.parentNode.classList.add("con-video");
    }, { once: true });

    var reproducirHero = function () {
      var intento = videoHero.play();
      if (intento) intento.catch(function () { /* el navegador lo bloqueó: queda la imagen */ });
    };
    var heroALaVista = true;
    // Al volver a la pestaña, sigue si el navegador lo había pausado
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden && heroALaVista && videoHero.paused) reproducirHero();
    });
    // Se pausa cuando la portada no está a la vista
    if ("IntersectionObserver" in window) {
      new IntersectionObserver(function (entradas) {
        heroALaVista = entradas[entradas.length - 1].isIntersecting;
        if (heroALaVista) reproducirHero();
        else videoHero.pause();
      }).observe(videoHero);
    } else {
      reproducirHero();
    }
  }

  /* ---------- Barra de progreso + parallax del fondo del hero ---------- */
  if (!reducirMovimiento) {
    var barraProgreso = document.createElement("div");
    barraProgreso.className = "barra-progreso";
    barraProgreso.setAttribute("aria-hidden", "true");
    document.body.appendChild(barraProgreso);

    var fondoHero = document.querySelector(".hero-fondo");
    var pendiente = false;

    function pintarScroll() {
      pendiente = false;
      var y = window.scrollY || window.pageYOffset;
      var total = document.documentElement.scrollHeight - window.innerHeight;
      barraProgreso.style.transform = "scaleX(" + (total > 0 ? Math.min(y / total, 1) : 0) + ")";
      // El fondo baja más lento que la página (usa "translate" para no pisar el zoom)
      if (fondoHero && y < window.innerHeight * 1.2) {
        fondoHero.style.translate = "0 " + Math.round(y * 0.35) + "px";
      }
    }

    window.addEventListener("scroll", function () {
      if (!pendiente) {
        pendiente = true;
        requestAnimationFrame(pintarScroll);
      }
    }, { passive: true });
    window.addEventListener("resize", pintarScroll);
    pintarScroll();

    /* Luz que sigue al mouse dentro de las tarjetas */
    if (window.matchMedia("(hover: hover)").matches) {
      document.querySelectorAll(".tarjeta-hover").forEach(function (tarjeta) {
        tarjeta.addEventListener("pointermove", function (evento) {
          var caja = tarjeta.getBoundingClientRect();
          tarjeta.style.setProperty("--mx", (evento.clientX - caja.left) + "px");
          tarjeta.style.setProperty("--my", (evento.clientY - caja.top) + "px");
        });
      });
    }
  }

  /* ---------- Contadores animados (cifras del resumen) ---------- */
  function animarNumero(el) {
    var destino = parseInt(el.getAttribute("data-contar"), 10);
    if (isNaN(destino) || reducirMovimiento) {
      el.textContent = destino;
      return;
    }
    var duracion = 1200;
    var inicio = null;
    function paso(t) {
      if (!inicio) inicio = t;
      var avance = Math.min((t - inicio) / duracion, 1);
      var suavizado = 1 - Math.pow(1 - avance, 3); // ease-out
      el.textContent = Math.round(destino * suavizado);
      if (avance < 1) requestAnimationFrame(paso);
    }
    el.textContent = "0";
    requestAnimationFrame(paso);
  }

  var numeros = document.querySelectorAll("[data-contar]");
  if ("IntersectionObserver" in window && numeros.length) {
    var observadorNumeros = new IntersectionObserver(function (entradas, obs) {
      entradas.forEach(function (entrada) {
        if (entrada.isIntersecting) {
          animarNumero(entrada.target);
          obs.unobserve(entrada.target);
        }
      });
    }, { threshold: 0.6 });
    numeros.forEach(function (el) { observadorNumeros.observe(el); });
  }

  /* ---------- Copiar al portapapeles + aviso ---------- */
  var toast = document.getElementById("toast");
  var toastTexto = document.getElementById("toast-texto");
  var temporizadorToast = null;

  // tipo: "ok" (por defecto) o "aviso" (icono de advertencia y dura más)
  function mostrarToast(mensaje, tipo) {
    if (!toast) return;
    var aviso = tipo === "aviso";
    if (toastTexto) toastTexto.textContent = mensaje;
    var icono = toast.querySelector("i");
    if (icono) icono.className = "bi " + (aviso ? "bi-exclamation-triangle-fill" : "bi-check-circle-fill");
    toast.classList.toggle("toast-aviso", aviso);
    toast.classList.add("visible");
    clearTimeout(temporizadorToast);
    temporizadorToast = setTimeout(function () { toast.classList.remove("visible"); }, aviso ? 3600 : 1800);
  }

  // Disponible para otras páginas (tienda.js)
  window.TrustMeToast = mostrarToast;

  // Método de respaldo para navegadores viejos o sin HTTPS
  function copiarRespaldo(texto) {
    var area = document.createElement("textarea");
    area.value = texto;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    var ok = false;
    try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
    document.body.removeChild(area);
    return ok;
  }

  function copiarTexto(texto) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(texto).then(
        function () { return true; },
        function () { return copiarRespaldo(texto); }
      );
    }
    return Promise.resolve(copiarRespaldo(texto));
  }

  // Disponible para otras páginas (staff.js)
  window.TrustMeCopiar = function (texto) {
    return copiarTexto(texto).then(function (ok) {
      mostrarToast(ok ? "¡Copiado!" : "No se pudo copiar");
      return ok;
    });
  };

  // Cualquier elemento con data-copiar copia su valor al hacer clic
  document.addEventListener("click", function (evento) {
    var boton = evento.target.closest("[data-copiar]");
    if (!boton) return;
    window.TrustMeCopiar(boton.getAttribute("data-copiar"));
  });

  /* ---------- Buscador de comandos ---------- */
  var buscador = document.getElementById("buscar-comando");
  var lista = document.getElementById("lista-comandos");
  var sinResultados = document.getElementById("sin-resultados");

  // Quita tildes y pasa a minúsculas para comparar
  function normalizar(texto) {
    return texto.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  }

  if (buscador && lista) {
    buscador.addEventListener("input", function () {
      var consulta = normalizar(buscador.value.trim());
      var visibles = 0;
      Array.prototype.forEach.call(lista.children, function (col) {
        var coincide = normalizar(col.textContent).indexOf(consulta) !== -1;
        col.hidden = !coincide;
        if (coincide) visibles++;
      });
      if (sinResultados) sinResultados.classList.toggle("visible", visibles === 0);
    });
  }

  /* ---------- Reglas: acordeón, buscador y links a cada regla ---------- */
  var contenedorReglas = document.getElementById("categorias-reglas");
  if (contenedorReglas) {
    var categorias = Array.prototype.slice.call(contenedorReglas.querySelectorAll(".categoria-regla"));
    var botonAlternar = document.getElementById("alternar-reglas");
    var buscadorReglas = document.getElementById("buscar-regla");
    var sinReglas = document.getElementById("sin-reglas");
    var estadoBusqueda = document.getElementById("estado-busqueda-reglas");
    var abiertasAntesDeBuscar = null; // para volver al estado anterior al borrar la búsqueda

    var abrirCategoria = function (categoria, abrir) {
      categoria.classList.toggle("abierta", abrir);
      categoria.querySelector(".categoria-boton").setAttribute("aria-expanded", abrir ? "true" : "false");
    };

    var actualizarBotonAlternar = function () {
      if (!botonAlternar) return;
      var visibles = categorias.filter(function (c) { return !c.hidden; });
      var todasAbiertas = visibles.length > 0 && visibles.every(function (c) { return c.classList.contains("abierta"); });
      botonAlternar.querySelector("span").textContent = todasAbiertas ? "Cerrar todas" : "Abrir todas";
      botonAlternar.querySelector("i").className = "bi " + (todasAbiertas ? "bi-arrows-collapse" : "bi-arrows-expand");
      botonAlternar.setAttribute("aria-label", (todasAbiertas ? "Cerrar" : "Abrir") + " todas las categorías de reglas");
      botonAlternar.setAttribute("data-todas-abiertas", todasAbiertas ? "1" : "0");
    };

    // Cada categoría se abre o cierra sola (se pueden tener varias abiertas)
    categorias.forEach(function (categoria) {
      categoria.querySelector(".categoria-boton").addEventListener("click", function () {
        abrirCategoria(categoria, !categoria.classList.contains("abierta"));
        actualizarBotonAlternar();
      });
    });

    if (botonAlternar) {
      botonAlternar.addEventListener("click", function () {
        var abrir = botonAlternar.getAttribute("data-todas-abiertas") !== "1";
        categorias.forEach(function (c) { if (!c.hidden) abrirCategoria(c, abrir); });
        actualizarBotonAlternar();
      });
    }

    // Buscador: filtra por título y texto, y abre las categorías con coincidencias
    var filtrarReglas = function () {
      var consulta = normalizar(buscadorReglas.value.trim());
      if (consulta && abiertasAntesDeBuscar === null) {
        abiertasAntesDeBuscar = categorias.map(function (c) { return c.classList.contains("abierta"); });
      }
      var total = 0;
      categorias.forEach(function (categoria) {
        var coincideCategoria = consulta &&
          normalizar(categoria.querySelector(".categoria-titulo").textContent).indexOf(consulta) !== -1;
        var encontradas = 0;
        categoria.querySelectorAll(".regla").forEach(function (regla) {
          var coincide = !consulta || coincideCategoria ||
            normalizar(regla.querySelector(".regla-cuerpo").textContent).indexOf(consulta) !== -1;
          regla.hidden = !coincide;
          if (coincide) encontradas++;
        });
        categoria.hidden = Boolean(consulta) && encontradas === 0;
        if (consulta) abrirCategoria(categoria, encontradas > 0);
        total += encontradas;
      });
      if (!consulta && abiertasAntesDeBuscar) {
        categorias.forEach(function (c, i) { abrirCategoria(c, abiertasAntesDeBuscar[i]); });
        abiertasAntesDeBuscar = null;
      }
      if (sinReglas) sinReglas.classList.toggle("visible", Boolean(consulta) && total === 0);
      if (estadoBusqueda) {
        estadoBusqueda.textContent = !consulta ? "" :
          total === 0 ? "No se encontraron reglas" :
          total + (total === 1 ? " regla encontrada" : " reglas encontradas");
      }
      actualizarBotonAlternar();
    };

    if (buscadorReglas) buscadorReglas.addEventListener("input", filtrarReglas);

    // Ir a una regla (#regla-N): abre su categoría, baja hasta ella y la resalta
    var irARegla = function (hash, suave) {
      var coincidencia = /^#regla-(\d+)$/.exec(hash || "");
      var regla = coincidencia && document.getElementById("regla-" + coincidencia[1]);
      if (!regla) return false;

      if (regla.hidden && buscadorReglas) {
        buscadorReglas.value = "";
        filtrarReglas();
      }

      // Se abre sin animación para que la posición sea la final al hacer scroll
      contenedorReglas.classList.add("sin-animacion");
      abrirCategoria(regla.closest(".categoria-regla"), true);
      actualizarBotonAlternar();
      void regla.offsetHeight;
      contenedorReglas.classList.remove("sin-animacion");

      regla.scrollIntoView({ behavior: suave && !reducirMovimiento ? "smooth" : "instant", block: "center" });

      regla.classList.remove("regla-resaltada");
      void regla.offsetWidth; // reinicia la animación si ya estaba resaltada
      regla.classList.add("regla-resaltada");
      clearTimeout(regla.temporizadorResaltado);
      regla.temporizadorResaltado = setTimeout(function () {
        regla.classList.remove("regla-resaltada");
      }, 3400);
      return true;
    };

    // Links internos a reglas (por ejemplo, el resumen rápido)
    document.addEventListener("click", function (evento) {
      var enlace = evento.target.closest('a[href^="#regla-"]');
      if (!enlace) return;
      var hash = enlace.getAttribute("href");
      if (!document.getElementById(hash.slice(1))) return;
      evento.preventDefault();
      if (location.hash !== hash) history.pushState(null, "", hash);
      irARegla(hash, true);
    });

    // Botón "copiar link de esta regla"
    contenedorReglas.addEventListener("click", function (evento) {
      var boton = evento.target.closest(".regla-link");
      if (!boton) return;
      var url = location.href.split("#")[0] + "#regla-" + boton.getAttribute("data-regla");
      window.TrustMeCopiar(url);
    });

    window.addEventListener("hashchange", function () { irARegla(location.hash, true); });

    // Si se entra con un link a una regla
    if (irARegla(location.hash, false)) {
      // Las imágenes de arriba pueden mover la página al terminar de cargar
      window.addEventListener("load", function () {
        var regla = document.getElementById(location.hash.slice(1));
        if (regla && /^#regla-\d+$/.test(location.hash)) regla.scrollIntoView({ behavior: "instant", block: "center" });
      });
    }

    actualizarBotonAlternar();
  }
})();
