/* =========================================================
   TrustMe · Sección de mods
   Lee data/mods.json y crea una tarjeta por mod en su grupo
   ("comunidad" o "trustme"). Para agregar un mod nuevo solo
   hay que agregar una entrada en ese archivo.
   ========================================================= */

(function () {
  "use strict";

  const ICONO_GENERICO = "img/mods/generico.svg";
  const grupos = {
    comunidad: document.getElementById("mods-comunidad"),
    trustme: document.getElementById("mods-trustme")
  };
  if (!grupos.comunidad || !grupos.trustme) return;

  const reducirMovimiento = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function escapar(texto) {
    return String(texto == null ? "" : texto)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  // Texto del botón según el sitio donde está publicado el mod
  function nombreSitio(enlace) {
    const sitio = new URL(enlace).hostname.replace(/^www\./, "");
    return { "umod.org": "uMod", "oxidemod.com": "OxideMod", "codefling.com": "Codefling", "github.com": "GitHub" }[sitio] || sitio;
  }

  function tarjeta(mod) {
    const comandos = Array.isArray(mod.comandos) ? mod.comandos : [];
    const enlace = /^https:\/\//.test(mod.enlace || "") ? mod.enlace : "";
    return '<div class="col-md-6 col-xl-4 revelar">' +
      '<article class="tarjeta tarjeta-hover tarjeta-mod">' +
        '<header class="mod-cabecera">' +
          '<img class="mod-icono" src="' + escapar(mod.icono || ICONO_GENERICO) + '" alt="" width="60" height="60" loading="lazy" decoding="async">' +
          "<div><h4>" + escapar(mod.nombre) + "</h4>" +
          (mod.autor ? '<p class="mod-autor">por ' + escapar(mod.autor) + "</p>" : "") + "</div>" +
        "</header>" +
        "<p>" + escapar(mod.descripcion) + "</p>" +
        (mod.mejora ? '<p class="mod-mejora"><i class="bi bi-stars" aria-hidden="true"></i><span><span class="visually-hidden">Cómo mejora tu experiencia: </span>' + escapar(mod.mejora) + "</span></p>" : "") +
        (mod.adaptado ? '<div class="mod-adaptado"><strong>Lo que adaptamos en TrustMe</strong><p>' + escapar(mod.adaptado) + "</p></div>" : "") +
        (comandos.length ? '<div class="mod-comandos">' + comandos.map((c) =>
          '<button class="mod-comando" type="button" data-copiar="' + escapar(c) + '" aria-label="Copiar comando ' + escapar(c) + '">' + escapar(c) + ' <i class="bi bi-copy" aria-hidden="true"></i></button>').join("") + "</div>" : "") +
        (enlace ? '<a class="btn-tm btn-tm-sm btn-contorno mod-enlace" href="' + escapar(enlace) + '" target="_blank" rel="noopener" title="Descárgalo o déjale un comentario al creador" aria-label="Ver ' + escapar(mod.nombre) + " en " + escapar(nombreSitio(enlace)) + ' (se abre en otra pestaña)">Ver en ' + escapar(nombreSitio(enlace)) + ' <i class="bi bi-box-arrow-up-right" aria-hidden="true"></i></a>' : "") +
      "</article></div>";
  }

  // Aparición suave (main.js solo observa lo que ya estaba en la página)
  function revelar(elementos) {
    if (reducirMovimiento || !("IntersectionObserver" in window)) {
      elementos.forEach((el) => el.classList.add("visible"));
      return;
    }
    const observador = new IntersectionObserver((entradas) => {
      entradas.forEach((entrada) => {
        if (!entrada.isIntersecting) return;
        entrada.target.classList.add("visible");
        observador.unobserve(entrada.target);
      });
    }, { threshold: 0.12, rootMargin: "0px 0px -40px 0px" });
    elementos.forEach((el) => observador.observe(el));
  }

  // Si se entró con un link a una sección de más abajo (#comandos, #regla-5…),
  // las tarjetas nuevas la empujan: se vuelve a colocar, salvo que ya se haya movido el visitante.
  let visitanteSeMovio = false;
  ["wheel", "touchstart", "keydown", "pointerdown"].forEach((tipo) => {
    window.addEventListener(tipo, () => { visitanteSeMovio = true; }, { once: true, passive: true });
  });
  function recolocar() {
    if (visitanteSeMovio || location.hash.length < 2) return;
    const destino = document.getElementById(location.hash.slice(1));
    if (destino) destino.scrollIntoView({ behavior: "instant", block: /^#regla-/.test(location.hash) ? "center" : "start" });
  }

  // Ícono que no carga → engranaje genérico
  document.getElementById("mods").addEventListener("error", (e) => {
    const img = e.target;
    if (!(img instanceof HTMLImageElement) || img.getAttribute("src") === ICONO_GENERICO) return;
    img.src = ICONO_GENERICO;
  }, true);

  fetch("data/mods.json", { cache: "no-cache" })
    .then((r) => {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    })
    .then((mods) => {
      Object.keys(grupos).forEach((grupo) => {
        grupos[grupo].innerHTML = mods.filter((m) => m && m.nombre && m.grupo === grupo).map(tarjeta).join("");
        revelar(Array.from(grupos[grupo].children));
      });
      recolocar();
    })
    .catch((err) => {
      console.error(err);
      Object.keys(grupos).forEach((grupo) => {
        grupos[grupo].innerHTML = '<p class="text-center">No se pudo cargar la lista de mods. Recarga la página para intentarlo de nuevo.</p>';
      });
    });
})();
