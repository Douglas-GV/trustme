/* =========================================================
   TrustMe · Sección "Mapa actual"
   Lee data/mapa.json (se reemplaza en cada wipe) y llena la
   sección #mapa. El próximo wipe sale de main.js (TrustMeHorarios).
   ========================================================= */

(function () {
  "use strict";

  const seccion = document.getElementById("mapa");
  if (!seccion) return;

  const horarios = window.TrustMeHorarios;
  const el = (id) => document.getElementById(id);
  const mayuscula = (texto) => texto.charAt(0).toUpperCase() + texto.slice(1);
  const enlaceSeguro = (url) => (/^https:\/\//.test(url || "") ? url : "");

  /* ---------- Próximo wipe (misma lógica que el contador) ---------- */
  function pintarProximoWipe() {
    el("mapa-proximo").textContent = mayuscula(horarios.fechaLargaCR(horarios.proximoWipe()));
  }
  pintarProximoWipe();
  setInterval(pintarProximoWipe, 60000);

  /* ---------- Imagen ---------- */
  // Sin imagen (o si no carga): caja de aviso, con el botón de RustMaps adentro
  function sinImagen(texto) {
    el("mapa-abrir").hidden = true;
    el("mapa-aviso-texto").textContent = texto;
    el("mapa-aviso").appendChild(el("mapa-rustmaps"));
    el("mapa-aviso").hidden = false;
  }

  function pintarImagen(url) {
    const pronto = "La imagen del mapa estará disponible pronto";
    if (!url) {
      sinImagen(pronto);
      return;
    }
    const imagen = el("mapa-imagen");
    imagen.addEventListener("error", () => sinImagen(pronto), { once: true });
    imagen.src = url;
    el("mapa-imagen-grande").src = url;
    el("mapa-abrir").hidden = false;
    el("mapa-aviso").hidden = true;
  }

  /* ---------- Mapa en grande: clic para acercar o alejar ---------- */
  function ponerZoom(activo) {
    el("mapa-zoom").classList.toggle("acercado", activo);
    el("mapa-zoom").setAttribute("aria-pressed", String(activo));
  }

  el("mapa-zoom").addEventListener("click", (evento) => {
    const visor = el("mapa-visor");
    const imagen = el("mapa-imagen-grande");
    const antes = imagen.getBoundingClientRect();
    // Punto del mapa donde se hizo clic (0 a 1); con teclado, el centro
    const conMouse = evento.detail > 0 && antes.width > 0;
    const x = conMouse ? (evento.clientX - antes.left) / antes.width : 0.5;
    const y = conMouse ? (evento.clientY - antes.top) / antes.height : 0.5;
    ponerZoom(!el("mapa-zoom").classList.contains("acercado"));
    // Deja ese punto en el centro de la ventana
    const caja = visor.getBoundingClientRect();
    const despues = imagen.getBoundingClientRect();
    visor.scrollLeft += despues.left + despues.width * x - (caja.left + caja.width / 2);
    visor.scrollTop += despues.top + despues.height * y - (caja.top + caja.height / 2);
  });
  el("modal-mapa").addEventListener("hidden.bs.modal", () => ponerZoom(false));

  /* ---------- Datos ---------- */
  function pintarDatos(mapa) {
    if (mapa.tamano) el("mapa-tamano").textContent = mapa.tamano;

    if (mapa.semilla) {
      el("mapa-semilla").textContent = mapa.semilla;
      el("mapa-copiar").setAttribute("data-copiar", mapa.semilla);
      el("mapa-copiar").hidden = false;
    }

    const wipe = Date.parse(mapa.wipe);
    if (!isNaN(wipe)) {
      const cr = horarios.ahoraEnCR(wipe);
      el("mapa-wipe").textContent = mayuscula(horarios.fechaLargaCR(wipe));
      el("mapa-wipe-hora").textContent = String(cr.getUTCHours()).padStart(2, "0") + ":" +
        String(cr.getUTCMinutes()).padStart(2, "0") + ", hora de Costa Rica";
    }

    const rustmaps = enlaceSeguro(mapa.rustmaps);
    if (rustmaps) {
      el("mapa-rustmaps").href = rustmaps;
      el("mapa-rustmaps").hidden = false;
    }
  }

  /* ---------- Monumentos ---------- */
  function pintarMonumentos(lista) {
    const nombres = (Array.isArray(lista) ? lista : []).filter(Boolean).map(String);
    if (!nombres.length) return;
    let total = 0;
    nombres.forEach((nombre) => {
      // "Harbor ×2" cuenta como 2 en el total
      const veces = nombre.match(/[×x]\s*(\d+)\s*$/i);
      total += veces ? Number(veces[1]) : 1;
      const item = document.createElement("li");
      item.textContent = nombre;
      el("mapa-monumentos").appendChild(item);
    });
    el("mapa-total").textContent = nombres.length + (nombres.length === 1 ? " tipo" : " tipos") + " · " + total + " en total";
    el("mapa-bloque-monumentos").hidden = false;
  }

  // Si se entró con un link a una sección de más abajo (#comandos, #regla-5…),
  // la lista la empuja: se vuelve a colocar, salvo que ya se haya movido el visitante.
  let visitanteSeMovio = false;
  ["wheel", "touchstart", "keydown", "pointerdown"].forEach((tipo) => {
    window.addEventListener(tipo, () => { visitanteSeMovio = true; }, { once: true, passive: true });
  });
  function recolocar() {
    if (visitanteSeMovio || location.hash.length < 2) return;
    const destino = el(location.hash.slice(1));
    if (destino) destino.scrollIntoView({ behavior: "instant", block: /^#regla-/.test(location.hash) ? "center" : "start" });
  }

  fetch("data/mapa.json", { cache: "no-cache" })
    .then((r) => {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    })
    .then((mapa) => {
      pintarDatos(mapa);
      pintarImagen(enlaceSeguro(mapa.imagen));
      pintarMonumentos(mapa.monumentos);
      recolocar();
    })
    .catch((err) => {
      console.error(err);
      sinImagen("No se pudo cargar el mapa. Recarga la página para intentarlo de nuevo.");
    });
})();
