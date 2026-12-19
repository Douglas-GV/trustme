/* =========================================================
   TrustMe · Tienda de skins
   Catálogo (lee data/skins.json), filtros, packs, carrito
   (localStorage) y orden de pedido en PDF (jsPDF).
   La web NUNCA llama a Steam: todo sale de data/skins.json.
   ========================================================= */

(function () {
  "use strict";

  /* ---------- Configuración ---------- */
  const PRECIO_SUELTA = 5;
  const TAMANOS_PACK = [
    { n: 5, precio: 20, ahorro: 20 },
    { n: 15, precio: 50, ahorro: 33 },
    { n: 20, precio: 60, ahorro: 40, mejor: true }
  ];
  const CATEGORIAS = {
    armas: { nombre: "Armas", pack: "Pack Armería", icono: "bi-crosshair", plural: "armas" },
    vestimenta: { nombre: "Vestimenta", pack: "Pack Vestimenta", icono: "bi-person-standing", plural: "vestimenta" },
    construccion: { nombre: "Construcción", pack: "Pack Constructor", icono: "bi-bricks", plural: "construcción" },
    accesorios: { nombre: "Accesorios", pack: "Pack Accesorios", icono: "bi-tools", plural: "accesorios" }
  };
  const CLAVE_CARRITO = "trustme-carrito-v1";
  const CLAVE_DATOS = "trustme-datos-pedido-v1";
  const SITIO = "trustme-servers.netlify.app";
  const JSPDF_URL = "https://cdn.jsdelivr.net/npm/jspdf@2.5.2/dist/jspdf.umd.min.js";
  const JSPDF_SRI = "sha384-en/ztfPSRkGfME4KIm05joYXynqzUgbsG5nMrj/xEFAHXkeZfO3yMK8QQ+mP7p1/";
  const DESFASE_CR_MS = -6 * 60 * 60 * 1000; // Costa Rica: UTC−6 todo el año

  const reducirMovimiento = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const $ = (sel, raiz) => (raiz || document).querySelector(sel);
  const $$ = (sel, raiz) => Array.from((raiz || document).querySelectorAll(sel));
  const toast = (msg, tipo) => window.TrustMeToast && window.TrustMeToast(msg, tipo);

  /* ---------- Estado ---------- */
  let skins = [];
  const porId = new Map();
  let carrito = { sueltas: [], packs: [] };
  let filtro = "todas";
  let consulta = "";
  const tamanoElegido = {}; // categoría → tamaño de pack seleccionado

  /* ---------- Utilidades ---------- */
  function escapar(texto) {
    return String(texto == null ? "" : texto)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function normalizar(texto) {
    return String(texto || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  }

  function dinero(n) {
    return "$" + n;
  }

  function leerJSON(clave) {
    try {
      const texto = localStorage.getItem(clave);
      return texto ? JSON.parse(texto) : null;
    } catch (e) {
      return null;
    }
  }

  function guardarJSON(clave, valor) {
    try {
      localStorage.setItem(clave, JSON.stringify(valor));
    } catch (e) { /* modo privado o sin espacio: el carrito vive solo en esta pestaña */ }
  }

  function infoTamano(n) {
    return TAMANOS_PACK.find((t) => t.n === n);
  }

  function skinsDe(categoria) {
    return skins.filter((s) => s.categoria === categoria);
  }

  function uid() {
    return "p" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  /* =========================================================
     CARRITO: datos
     ========================================================= */
  function guardarCarrito() {
    guardarJSON(CLAVE_CARRITO, carrito);
  }

  // Limpia el carrito guardado contra el catálogo actual (skins borradas, repetidas, etc.)
  function sanearCarrito(guardado) {
    const usadas = new Set();
    const limpio = { sueltas: [], packs: [] };
    if (!guardado || typeof guardado !== "object") return limpio;

    (Array.isArray(guardado.packs) ? guardado.packs : []).forEach((p) => {
      if (!p || !CATEGORIAS[p.categoria] || !infoTamano(p.tamano)) return;
      const ids = (Array.isArray(p.skins) ? p.skins : []).map(String).filter((id) => {
        const s = porId.get(id);
        if (!s || s.categoria !== p.categoria || usadas.has(id)) return false;
        usadas.add(id);
        return true;
      }).slice(0, p.tamano);
      limpio.packs.push({ uid: String(p.uid || uid()), categoria: p.categoria, tamano: p.tamano, skins: ids });
    });

    (Array.isArray(guardado.sueltas) ? guardado.sueltas : []).map(String).forEach((id) => {
      if (porId.has(id) && !usadas.has(id)) {
        usadas.add(id);
        limpio.sueltas.push(id);
      }
    });
    return limpio;
  }

  // ¿Dónde está una skin en el carrito? (ignorando un pack, para cuando se edita)
  function ubicacion(id, ignorarPack) {
    if (carrito.sueltas.indexOf(id) !== -1) return { tipo: "suelta" };
    const pack = carrito.packs.find((p) => p.uid !== ignorarPack && p.skins.indexOf(id) !== -1);
    return pack ? { tipo: "pack", pack: pack } : null;
  }

  function packIncompleto(p) {
    return p.skins.length !== p.tamano;
  }

  function totales() {
    const sueltas = carrito.sueltas.length * PRECIO_SUELTA;
    let packs = 0;
    let ahorro = 0;
    carrito.packs.forEach((p) => {
      const t = infoTamano(p.tamano);
      packs += t.precio;
      ahorro += p.tamano * PRECIO_SUELTA - t.precio;
    });
    const cantidad = carrito.sueltas.length + carrito.packs.reduce((n, p) => n + p.skins.length, 0);
    return { total: sueltas + packs, ahorro: ahorro, cantidad: cantidad };
  }

  function agregarSuelta(id, origen) {
    const donde = ubicacion(id);
    if (donde && donde.tipo === "suelta") return;
    if (donde && donde.tipo === "pack") {
      toast("Esta skin ya está en tu " + CATEGORIAS[donde.pack.categoria].pack + ". No se puede repetir.", "aviso");
      return;
    }
    carrito.sueltas.push(id);
    guardarCarrito();
    animarAlCarrito(origen);
    actualizarTodo();
    toast("Agregada al carrito");
  }

  function quitarSuelta(id) {
    carrito.sueltas = carrito.sueltas.filter((x) => x !== id);
    guardarCarrito();
    actualizarTodo();
  }

  function quitarPack(uidPack) {
    carrito.packs = carrito.packs.filter((p) => p.uid !== uidPack);
    guardarCarrito();
    actualizarTodo();
  }

  /* =========================================================
     CATÁLOGO
     ========================================================= */
  const grid = $("#grid-skins");
  const estadoCatalogo = $("#estado-catalogo");
  const contador = $("#contador-resultados");

  function tarjetaSkin(s) {
    const cat = CATEGORIAS[s.categoria];
    return (
      '<article class="skin-card" data-id="' + escapar(s.id) + '" data-categoria="' + s.categoria + '">' +
        '<button class="skin-imagen" type="button" data-accion="ver" aria-label="Ver ' + escapar(s.nombre) + ' en grande">' +
          '<img src="' + escapar(s.imagen) + '" alt="Skin ' + escapar(s.nombre) + ' para ' + escapar(s.item) + '" loading="lazy" decoding="async" width="512" height="512">' +
          '<span class="skin-cat"><i class="bi ' + cat.icono + '" aria-hidden="true"></i> ' + cat.nombre + "</span>" +
          (s.exclusiva ? '<span class="skin-exclusiva"><i class="bi bi-gem" aria-hidden="true"></i> Exclusiva</span>' : "") +
          '<span class="skin-zoom" aria-hidden="true"><i class="bi bi-arrows-angle-expand"></i></span>' +
        "</button>" +
        '<div class="skin-info">' +
          '<p class="skin-item">' + escapar(s.item) + "</p>" +
          '<h3 class="skin-nombre">' + escapar(s.nombre) + "</h3>" +
          '<p class="skin-creador">por <a href="' + escapar(s.creadorUrl) + '" target="_blank" rel="noopener">' + escapar(s.creador) + "</a></p>" +
          '<a class="skin-workshop" href="' + escapar(s.workshop) + '" target="_blank" rel="noopener" title="¿Te gusta? ¡Vota por ella en el Workshop!"><i class="bi bi-steam" aria-hidden="true"></i> Ver en Workshop <i class="bi bi-box-arrow-up-right" aria-hidden="true"></i></a>' +
          '<p class="skin-votar"><i class="bi bi-hand-thumbs-up" aria-hidden="true"></i> ¿Te gusta? ¡Vota por ella en el Workshop!</p>' +
          '<div class="skin-compra">' +
            '<span class="skin-precio">' + dinero(PRECIO_SUELTA) + "</span>" +
            '<button class="btn-agregar" type="button" data-accion="agregar"></button>' +
          "</div>" +
        "</div>" +
      "</article>"
    );
  }

  // Texto e icono del botón según dónde esté la skin
  function pintarBotonAgregar(boton, id) {
    const donde = ubicacion(id);
    boton.classList.remove("en-carrito", "en-pack");
    if (!donde) {
      boton.innerHTML = '<i class="bi bi-bag-plus" aria-hidden="true"></i> Agregar al carrito';
      boton.setAttribute("aria-label", "Agregar al carrito");
    } else if (donde.tipo === "suelta") {
      boton.classList.add("en-carrito");
      boton.innerHTML = '<i class="bi bi-check2" aria-hidden="true"></i> <span class="txt-normal">En el carrito</span><span class="txt-hover">Quitar</span>';
      boton.setAttribute("aria-label", "En el carrito. Toca para quitarla");
    } else {
      boton.classList.add("en-pack");
      boton.innerHTML = '<i class="bi bi-box-seam" aria-hidden="true"></i> En tu ' + escapar(CATEGORIAS[donde.pack.categoria].pack);
      boton.setAttribute("aria-label", "Ya está en tu " + CATEGORIAS[donde.pack.categoria].pack);
    }
  }

  function pintarCatalogo() {
    grid.innerHTML = skins.map(tarjetaSkin).join("");
    grid.setAttribute("aria-busy", "false");
    $$(".filtro-n").forEach((el) => {
      const cat = el.getAttribute("data-n");
      el.textContent = cat === "todas" ? skins.length : skinsDe(cat).length;
    });
    filtrar();
    activarInclinacion();
  }

  function filtrar() {
    const q = normalizar(consulta.trim());
    let visibles = 0;
    $$(".skin-card", grid).forEach((tarjeta) => {
      const s = porId.get(tarjeta.getAttribute("data-id"));
      const enCategoria = filtro === "todas" || s.categoria === filtro;
      const coincide = !q || normalizar(s.nombre + " " + s.item + " " + s.creador + " " + s.shortname).indexOf(q) !== -1;
      tarjeta.hidden = !(enCategoria && coincide);
      if (!tarjeta.hidden) visibles++;
    });

    const nombreFiltro = filtro === "todas" ? "" : " en " + CATEGORIAS[filtro].nombre;
    contador.innerHTML = "<strong>" + visibles + "</strong> " + (visibles === 1 ? "skin" : "skins") + nombreFiltro;

    if (visibles === 0) {
      estadoCatalogo.hidden = false;
      if (!q && filtro !== "todas") {
        estadoCatalogo.innerHTML =
          '<i class="bi bi-hourglass-split" aria-hidden="true"></i>' +
          "<p><strong>Muy pronto habrá skins de " + CATEGORIAS[filtro].nombre + ".</strong> Estamos eligiendo las mejores del Workshop.</p>" +
          '<button class="btn-tm btn-tm-sm btn-contorno" type="button" data-limpiar>Ver todas</button>';
      } else {
        estadoCatalogo.innerHTML =
          '<i class="bi bi-search" aria-hidden="true"></i>' +
          "<p>No encontramos skins con esa búsqueda.</p>" +
          '<button class="btn-tm btn-tm-sm btn-contorno" type="button" data-limpiar>Limpiar filtros</button>';
      }
    } else {
      estadoCatalogo.hidden = true;
    }
  }

  function elegirFiltro(cat) {
    filtro = cat;
    $$("#filtros .filtro").forEach((b) => {
      const activo = b.getAttribute("data-categoria") === cat;
      b.classList.toggle("activo", activo);
      b.setAttribute("aria-pressed", activo ? "true" : "false");
    });
    filtrar();
  }

  $("#filtros").addEventListener("click", (e) => {
    const boton = e.target.closest(".filtro");
    if (boton) elegirFiltro(boton.getAttribute("data-categoria"));
  });

  $("#buscar-skin").addEventListener("input", (e) => {
    consulta = e.target.value;
    filtrar();
  });

  estadoCatalogo.addEventListener("click", (e) => {
    if (e.target.closest("[data-reintentar]")) return cargarCatalogo();
    if (!e.target.closest("[data-limpiar]")) return;
    consulta = "";
    $("#buscar-skin").value = "";
    elegirFiltro("todas");
  });

  grid.addEventListener("click", (e) => {
    const tarjeta = e.target.closest(".skin-card");
    if (!tarjeta) return;
    const id = tarjeta.getAttribute("data-id");
    const accion = e.target.closest("[data-accion]");
    if (!accion) return;
    if (accion.getAttribute("data-accion") === "ver") abrirVista(id);
    if (accion.getAttribute("data-accion") === "agregar") alternarSuelta(id, $("img", tarjeta));
  });

  function alternarSuelta(id, imagenOrigen) {
    const donde = ubicacion(id);
    if (donde && donde.tipo === "suelta") {
      quitarSuelta(id);
      toast("Quitada del carrito");
    } else {
      agregarSuelta(id, imagenOrigen);
    }
  }

  // Imagen rota → marcador con el icono de la categoría
  document.addEventListener("error", (e) => {
    const img = e.target;
    if (!(img instanceof HTMLImageElement) || !img.closest(".skin-imagen, .vista-imagen, .selector-tile, .carrito-mini, .abanico-carta")) return;
    img.classList.add("img-rota");
    img.removeAttribute("src");
  }, true);

  // Inclinación 3D suave al mover el mouse sobre las tarjetas
  function activarInclinacion() {
    if (reducirMovimiento || !window.matchMedia("(hover: hover)").matches) return;
    $$(".skin-card", grid).forEach((tarjeta) => {
      tarjeta.addEventListener("pointermove", (e) => {
        const caja = tarjeta.getBoundingClientRect();
        const x = (e.clientX - caja.left) / caja.width - 0.5;
        const y = (e.clientY - caja.top) / caja.height - 0.5;
        tarjeta.style.setProperty("--rx", (-y * 6).toFixed(2) + "deg");
        tarjeta.style.setProperty("--ry", (x * 8).toFixed(2) + "deg");
        tarjeta.style.setProperty("--mx", (e.clientX - caja.left) + "px");
        tarjeta.style.setProperty("--my", (e.clientY - caja.top) + "px");
      });
      tarjeta.addEventListener("pointerleave", () => {
        tarjeta.style.setProperty("--rx", "0deg");
        tarjeta.style.setProperty("--ry", "0deg");
      });
    });
  }

  /* ---------- Abanico de la portada ---------- */
  function pintarAbanico() {
    const cartas = $$("#abanico .abanico-carta");
    const muestra = skins.filter((s) => s.imagen).slice(0, 3);
    // La del centro es la primera; si hay pocas, las de los lados son "misterio" (como el gacha)
    const orden = [muestra[1], muestra[0], muestra[2]];
    cartas.forEach((carta, i) => {
      const s = orden[i];
      if (s) {
        carta.innerHTML = '<img src="' + escapar(s.imagen) + '" alt="" loading="lazy">' +
          '<span class="abanico-nombre">' + escapar(s.item) + "</span>";
      } else {
        carta.classList.add("abanico-misterio");
        carta.innerHTML = '<i class="bi bi-question-lg"></i>';
      }
    });
  }

  /* ---------- Vista ampliada ---------- */
  const modalSkin = $("#modal-skin");
  const vistaSkin = $("#vista-skin");
  let skinEnVista = null;

  function pintarVista() {
    const s = porId.get(skinEnVista);
    if (!s) return;
    const cat = CATEGORIAS[s.categoria];
    vistaSkin.innerHTML =
      '<div class="vista-imagen"><img src="' + escapar(s.imagen) + '" alt="Skin ' + escapar(s.nombre) + " para " + escapar(s.item) + '"></div>' +
      '<div class="vista-info">' +
        '<div class="vista-etiquetas"><span class="skin-cat"><i class="bi ' + cat.icono + '" aria-hidden="true"></i> ' + cat.nombre + "</span>" +
          (s.exclusiva ? '<span class="skin-exclusiva"><i class="bi bi-gem" aria-hidden="true"></i> Exclusiva</span>' : "") + "</div>" +
        '<p class="skin-item">' + escapar(s.item) + "</p>" +
        '<h2 class="vista-nombre" id="modal-skin-titulo">' + escapar(s.nombre) + "</h2>" +
        '<p class="skin-creador">por <a href="' + escapar(s.creadorUrl) + '" target="_blank" rel="noopener">' + escapar(s.creador) + ' <i class="bi bi-box-arrow-up-right" aria-hidden="true"></i></a></p>' +
        (s.exclusiva ? '<p class="vista-nota"><i class="bi bi-gem" aria-hidden="true"></i> Exclusiva: no sale en el gacha del juego, solo se consigue aquí.</p>' : "") +
        '<p class="vista-id mono">ID del Workshop: ' + escapar(s.id) + "</p>" +
        '<a class="skin-workshop" href="' + escapar(s.workshop) + '" target="_blank" rel="noopener"><i class="bi bi-steam" aria-hidden="true"></i> Ver en Workshop <i class="bi bi-box-arrow-up-right" aria-hidden="true"></i></a>' +
        '<div class="skin-compra vista-compra">' +
          '<span class="skin-precio">' + dinero(PRECIO_SUELTA) + "</span>" +
          '<button class="btn-agregar" type="button" data-accion="agregar"></button>' +
        "</div>" +
      "</div>";
    pintarBotonAgregar($(".btn-agregar", vistaSkin), s.id);
  }

  function abrirVista(id) {
    skinEnVista = id;
    pintarVista();
    window.bootstrap.Modal.getOrCreateInstance(modalSkin).show();
  }

  vistaSkin.addEventListener("click", (e) => {
    if (e.target.closest('[data-accion="agregar"]')) alternarSuelta(skinEnVista, $(".vista-imagen img", vistaSkin));
  });

  /* =========================================================
     PACKS
     ========================================================= */
  const gridPacks = $("#grid-packs");

  function pintarPacks() {
    gridPacks.innerHTML = Object.keys(CATEGORIAS).map((cat) => {
      const info = CATEGORIAS[cat];
      const disponibles = skinsDe(cat).length;
      const posibles = TAMANOS_PACK.filter((t) => t.n <= disponibles);
      if (!tamanoElegido[cat] || tamanoElegido[cat] > disponibles) {
        tamanoElegido[cat] = posibles.length ? posibles[0].n : TAMANOS_PACK[0].n;
      }
      const t = infoTamano(tamanoElegido[cat]);
      const hayAlguno = posibles.length > 0;

      const chips = TAMANOS_PACK.map((op) => {
        const ok = op.n <= disponibles;
        const activo = ok && op.n === t.n;
        return '<button class="pack-tamano' + (activo ? " activo" : "") + (op.mejor ? " mejor" : "") + '" type="button" role="radio" aria-checked="' + activo + '"' +
          (ok ? "" : " disabled") + ' data-n="' + op.n + '">' +
          (op.mejor ? '<span class="pack-mejor">Mejor valor</span>' : "") +
          "<strong>" + op.n + "</strong><small>" + (ok ? "skins · " + dinero(op.precio) : "Próximamente") + "</small></button>";
      }).join("");

      return (
        '<article class="pack-card' + (hayAlguno ? "" : " pack-pronto") + (t.mejor && hayAlguno ? " pack-destacado" : "") + '" data-categoria="' + cat + '">' +
          '<div class="pack-cabeza">' +
            '<span class="pack-icono"><i class="bi ' + info.icono + '" aria-hidden="true"></i></span>' +
            "<div><h3>" + info.pack + "</h3>" +
            '<p class="pack-cat">' + info.nombre + " · " + disponibles + (disponibles === 1 ? " skin disponible" : " skins disponibles") + "</p></div>" +
          "</div>" +
          '<div class="pack-tamanos" role="radiogroup" aria-label="Tamaño del ' + info.pack + '">' + chips + "</div>" +
          (hayAlguno
            ? '<div class="pack-precio"><span class="pack-antes">' + dinero(t.n * PRECIO_SUELTA) + "</span>" +
              '<strong class="pack-ahora">' + dinero(t.precio) + "</strong>" +
              '<span class="pack-ahorro">Ahorras ' + t.ahorro + "%</span></div>" +
              '<p class="pack-por-skin">' + (t.precio / t.n).toFixed(2).replace(/\.00$/, "") + " USD por skin</p>" +
              '<button class="btn-tm btn-neon w-100" type="button" data-accion="elegir"><i class="bi bi-ui-checks-grid" aria-hidden="true"></i> Elegir mis ' + t.n + " skins</button>"
            : '<div class="pack-precio"><strong class="pack-ahora">' + dinero(TAMANOS_PACK[0].precio) + '</strong><span class="pack-ahorro">desde</span></div>' +
              '<p class="pack-por-skin">Necesitamos al menos ' + TAMANOS_PACK[0].n + " skins de " + info.plural + ".</p>" +
              '<button class="btn-tm btn-contorno w-100" type="button" disabled><i class="bi bi-hourglass-split" aria-hidden="true"></i> Próximamente</button>') +
        "</article>"
      );
    }).join("");
  }

  gridPacks.addEventListener("click", (e) => {
    const tarjeta = e.target.closest(".pack-card");
    if (!tarjeta) return;
    const cat = tarjeta.getAttribute("data-categoria");
    const chip = e.target.closest(".pack-tamano");
    if (chip && !chip.disabled) {
      tamanoElegido[cat] = Number(chip.getAttribute("data-n"));
      pintarPacks();
      const nuevo = $('.pack-card[data-categoria="' + cat + '"] .pack-tamano[data-n="' + tamanoElegido[cat] + '"]', gridPacks);
      if (nuevo) nuevo.focus();
      return;
    }
    if (e.target.closest('[data-accion="elegir"]')) abrirSelector(cat, tamanoElegido[cat], null);
  });

  /* ---------- Selector de skins del pack ---------- */
  const modalPack = $("#modal-pack");
  const gridSelector = $("#grid-selector");
  const botonConfirmar = $("#confirmar-pack");
  const buscarEnPack = $("#buscar-en-pack");
  let editor = null; // { categoria, tamano, seleccion: [ids], editando: uid|null }

  function abrirSelector(categoria, tamano, editando) {
    const pack = editando ? carrito.packs.find((p) => p.uid === editando) : null;
    editor = {
      categoria: categoria,
      tamano: tamano,
      seleccion: pack ? pack.skins.slice() : [],
      editando: editando
    };
    buscarEnPack.value = "";
    $("#modal-pack-titulo").textContent = CATEGORIAS[categoria].pack + " · " + tamano + " skins · " + dinero(infoTamano(tamano).precio);
    $("#modal-pack-sub").textContent = "Elige exactamente " + tamano + " skins de " + CATEGORIAS[categoria].plural + ". No se pueden repetir.";
    $("span", botonConfirmar).textContent = editando ? "Guardar cambios" : "Agregar pack al carrito";
    pintarSelector();
    window.bootstrap.Modal.getOrCreateInstance(modalPack).show();
  }

  function pintarSelector() {
    const q = normalizar(buscarEnPack.value.trim());
    const lista = skinsDe(editor.categoria);
    gridSelector.innerHTML = lista.map((s) => {
      const elegida = editor.seleccion.indexOf(s.id) !== -1;
      const donde = ubicacion(s.id, editor.editando);
      const enOtroPack = donde && donde.tipo === "pack";
      const suelta = donde && donde.tipo === "suelta";
      const oculta = q && normalizar(s.nombre + " " + s.item + " " + s.creador).indexOf(q) === -1;
      return (
        '<button class="selector-tile' + (elegida ? " elegida" : "") + (enOtroPack ? " bloqueada" : "") + '" type="button" data-id="' + escapar(s.id) + '"' +
          ' aria-pressed="' + elegida + '"' + (enOtroPack ? ' aria-disabled="true"' : "") + (oculta ? " hidden" : "") + ">" +
          '<span class="selector-img"><img src="' + escapar(s.imagen) + '" alt="" loading="lazy" decoding="async">' +
            '<span class="selector-check" aria-hidden="true"><i class="bi bi-check-lg"></i></span>' +
            (s.exclusiva ? '<span class="skin-exclusiva mini"><i class="bi bi-gem" aria-hidden="true"></i> Exclusiva</span>' : "") +
          "</span>" +
          '<span class="selector-nombre">' + escapar(s.nombre) + "</span>" +
          '<span class="selector-item">' + escapar(s.item) + "</span>" +
          (enOtroPack ? '<span class="selector-aviso"><i class="bi bi-lock" aria-hidden="true"></i> Ya en tu ' + escapar(CATEGORIAS[donde.pack.categoria].pack) + "</span>" : "") +
          (suelta ? '<span class="selector-aviso suelta"><i class="bi bi-arrow-left-right" aria-hidden="true"></i> ' + (elegida ? "Se moverá de sueltas al pack" : "Suelta en tu carrito") + "</span>" : "") +
        "</button>"
      );
    }).join("");
    actualizarContadorSelector();
  }

  function actualizarContadorSelector() {
    const n = editor.seleccion.length;
    const meta = editor.tamano;
    const faltan = meta - n;
    $("#selector-contador").innerHTML = "<strong>" + n + " de " + meta + "</strong> elegidas" +
      (faltan > 0 ? ' <span class="selector-faltan">· ' + (faltan === 1 ? "falta 1" : "faltan " + faltan) + "</span>" : ' <span class="selector-listo"><i class="bi bi-check-circle-fill" aria-hidden="true"></i> ¡Listo!</span>');
    $("#selector-barra").style.width = Math.min(100, (n / meta) * 100) + "%";
    botonConfirmar.disabled = n !== meta;
    gridSelector.classList.toggle("completo", n >= meta);
  }

  gridSelector.addEventListener("click", (e) => {
    const tile = e.target.closest(".selector-tile");
    if (!tile) return;
    const id = tile.getAttribute("data-id");
    if (tile.classList.contains("bloqueada")) {
      const donde = ubicacion(id, editor.editando);
      toast("Ya está en tu " + CATEGORIAS[donde.pack.categoria].pack + ". No se puede repetir.", "aviso");
      return;
    }
    const i = editor.seleccion.indexOf(id);
    if (i !== -1) {
      editor.seleccion.splice(i, 1);
    } else if (editor.seleccion.length >= editor.tamano) {
      toast("Ya elegiste " + editor.tamano + ". Quita una para cambiarla.", "aviso");
      tile.classList.remove("sacudir");
      void tile.offsetWidth;
      tile.classList.add("sacudir");
      return;
    } else {
      editor.seleccion.push(id);
    }
    // Se repinta solo la tarjeta tocada (para no perder el scroll ni el foco)
    const ahora = editor.seleccion.indexOf(id) !== -1;
    tile.classList.toggle("elegida", ahora);
    tile.setAttribute("aria-pressed", String(ahora));
    const aviso = $(".selector-aviso.suelta", tile);
    if (aviso) aviso.innerHTML = '<i class="bi bi-arrow-left-right" aria-hidden="true"></i> ' + (ahora ? "Se moverá de sueltas al pack" : "Suelta en tu carrito");
    actualizarContadorSelector();
  });

  buscarEnPack.addEventListener("input", () => {
    const q = normalizar(buscarEnPack.value.trim());
    $$(".selector-tile", gridSelector).forEach((tile) => {
      const s = porId.get(tile.getAttribute("data-id"));
      tile.hidden = Boolean(q) && normalizar(s.nombre + " " + s.item + " " + s.creador).indexOf(q) === -1;
    });
  });

  botonConfirmar.addEventListener("click", () => {
    if (!editor || editor.seleccion.length !== editor.tamano) return;
    // Seguridad extra: ninguna repetida en otro pack
    const choque = editor.seleccion.find((id) => {
      const d = ubicacion(id, editor.editando);
      return d && d.tipo === "pack";
    });
    if (choque) {
      toast("Una de las skins ya está en otro pack. Revisa tu selección.", "aviso");
      pintarSelector();
      return;
    }
    const movidas = carrito.sueltas.filter((id) => editor.seleccion.indexOf(id) !== -1);
    carrito.sueltas = carrito.sueltas.filter((id) => editor.seleccion.indexOf(id) === -1);

    if (editor.editando) {
      const pack = carrito.packs.find((p) => p.uid === editor.editando);
      if (pack) pack.skins = editor.seleccion.slice();
    } else {
      carrito.packs.push({ uid: uid(), categoria: editor.categoria, tamano: editor.tamano, skins: editor.seleccion.slice() });
    }
    guardarCarrito();
    window.bootstrap.Modal.getOrCreateInstance(modalPack).hide();
    actualizarTodo();
    latirCarrito();
    toast(
      (editor.editando ? "Pack actualizado" : CATEGORIAS[editor.categoria].pack + " agregado") +
      (movidas.length ? " · " + movidas.length + (movidas.length === 1 ? " skin pasó" : " skins pasaron") + " de sueltas al pack" : "")
    );
  });

  /* =========================================================
     CARRITO: interfaz
     ========================================================= */
  const cuerpoCarrito = $("#cuerpo-carrito");
  const panelCarrito = $("#panel-carrito");
  const botonFlotante = $("#abrir-carrito");

  function miniSkin(s, extra) {
    return (
      '<li class="carrito-linea">' +
        '<span class="carrito-mini"><img src="' + escapar(s.imagen) + '" alt="" loading="lazy"></span>' +
        '<span class="carrito-linea-texto"><strong>' + escapar(s.nombre) + "</strong><small>" + escapar(s.item) + " · ID " + escapar(s.id) + "</small></span>" +
        (extra || "") +
      "</li>"
    );
  }

  // Sugerencia: muchas sueltas de una categoría → conviene un pack
  function sugerencias() {
    return Object.keys(CATEGORIAS).map((cat) => {
      const sueltas = carrito.sueltas.filter((id) => porId.get(id).categoria === cat);
      const t = TAMANOS_PACK.slice().reverse().find((op) => op.n <= sueltas.length);
      if (!t) return "";
      const ahorro = t.n * PRECIO_SUELTA - t.precio;
      return (
        '<div class="carrito-sugerencia">' +
          '<i class="bi bi-lightbulb" aria-hidden="true"></i>' +
          "<p>Tienes " + sueltas.length + " skins sueltas de " + CATEGORIAS[cat].plural + ". Pasa " + t.n + " a un <strong>" + CATEGORIAS[cat].pack + "</strong> y <strong>ahorra " + dinero(ahorro) + "</strong>.</p>" +
          '<button class="btn-tm btn-tm-sm btn-neon" type="button" data-convertir="' + cat + '" data-n="' + t.n + '">Convertir</button>' +
        "</div>"
      );
    }).join("");
  }

  function pintarCarrito() {
    const t = totales();
    const vacio = !carrito.sueltas.length && !carrito.packs.length;

    if (vacio) {
      cuerpoCarrito.innerHTML =
        '<div class="carrito-vacio">' +
          '<span class="carrito-vacio-icono"><i class="bi bi-bag" aria-hidden="true"></i></span>' +
          "<p><strong>Tu carrito está vacío.</strong><br>Agrega skins sueltas o arma un pack con descuento.</p>" +
          '<button class="btn-tm btn-tm-sm btn-contorno" type="button" data-ir-catalogo>Ver catálogo</button>' +
        "</div>";
    } else {
      let html = sugerencias();

      if (carrito.sueltas.length) {
        html += '<h3 class="carrito-seccion">Skins sueltas <span>' + carrito.sueltas.length + "</span></h3><ul class=\"carrito-lista\">";
        html += carrito.sueltas.map((id) => miniSkin(porId.get(id),
          '<span class="carrito-precio">' + dinero(PRECIO_SUELTA) + "</span>" +
          '<button class="btn-quitar" type="button" data-quitar-suelta="' + escapar(id) + '" aria-label="Quitar ' + escapar(porId.get(id).nombre) + '"><i class="bi bi-x-lg" aria-hidden="true"></i></button>'
        )).join("");
        html += "</ul>";
      }

      if (carrito.packs.length) {
        html += '<h3 class="carrito-seccion">Packs <span>' + carrito.packs.length + "</span></h3>";
        html += carrito.packs.map((p) => {
          const info = CATEGORIAS[p.categoria];
          const tam = infoTamano(p.tamano);
          const incompleto = packIncompleto(p);
          const imposible = skinsDe(p.categoria).length < p.tamano;
          return (
            '<details class="carrito-pack' + (incompleto ? " incompleto" : "") + '"' + (incompleto ? " open" : "") + ">" +
              "<summary>" +
                '<span class="pack-icono mini"><i class="bi ' + info.icono + '" aria-hidden="true"></i></span>' +
                '<span class="carrito-linea-texto"><strong>' + info.pack + "</strong><small>" + p.tamano + " skins · ahorras " + tam.ahorro + "%</small></span>" +
                '<span class="carrito-precio">' + dinero(tam.precio) + "</span>" +
                '<i class="bi bi-chevron-down carrito-flecha" aria-hidden="true"></i>' +
              "</summary>" +
              (incompleto
                ? '<p class="carrito-alerta"><i class="bi bi-exclamation-triangle" aria-hidden="true"></i> ' +
                  (imposible ? "Ya no hay suficientes skins para este pack. Quítalo para continuar."
                    : (p.tamano - p.skins.length === 1 ? "Falta 1 skin" : "Faltan " + (p.tamano - p.skins.length) + " skins") + " (algunas ya no están en el catálogo). Edítalo para completarlo.") + "</p>"
                : "") +
              '<ul class="carrito-lista">' + p.skins.map((id) => miniSkin(porId.get(id))).join("") + "</ul>" +
              '<div class="carrito-pack-acciones">' +
                (imposible ? "" : '<button class="btn-enlace" type="button" data-editar-pack="' + p.uid + '"><i class="bi bi-pencil" aria-hidden="true"></i> Editar skins</button>') +
                '<button class="btn-enlace peligro" type="button" data-quitar-pack="' + p.uid + '"><i class="bi bi-trash3" aria-hidden="true"></i> Quitar pack</button>' +
              "</div>" +
            "</details>"
          );
        }).join("");
      }
      cuerpoCarrito.innerHTML = html;
    }

    $("#carrito-total").textContent = dinero(t.total) + " USD";
    const ahorro = $("#carrito-ahorro");
    ahorro.hidden = t.ahorro <= 0;
    ahorro.innerHTML = '<i class="bi bi-piggy-bank" aria-hidden="true"></i> Ahorras ' + dinero(t.ahorro) + " con packs";
    $("#ir-a-pedido").disabled = vacio || carrito.packs.some(packIncompleto);
    $("#pie-carrito").hidden = vacio;

    // Botón flotante
    $("#carrito-contador").textContent = t.cantidad;
    $("#carrito-flotante-total").textContent = dinero(t.total);
    botonFlotante.classList.toggle("con-items", !vacio);
    botonFlotante.setAttribute("aria-label", vacio ? "Abrir carrito (vacío)" :
      "Abrir carrito: " + t.cantidad + (t.cantidad === 1 ? " skin" : " skins") + ", total " + dinero(t.total) + " USD");
  }

  function actualizarTodo() {
    pintarCarrito();
    $$(".skin-card", grid).forEach((tarjeta) => pintarBotonAgregar($(".btn-agregar", tarjeta), tarjeta.getAttribute("data-id")));
    // En la vista ampliada solo se actualiza el botón (así no se pierde el foco del teclado)
    const botonVista = $(".btn-agregar", vistaSkin);
    if (skinEnVista && botonVista) pintarBotonAgregar(botonVista, skinEnVista);
  }

  cuerpoCarrito.addEventListener("click", (e) => {
    if (e.target.closest("[data-ir-catalogo]")) {
      window.bootstrap.Offcanvas.getOrCreateInstance(panelCarrito).hide();
      return $("#catalogo").scrollIntoView({ behavior: reducirMovimiento ? "auto" : "smooth" });
    }
    const q = e.target.closest("[data-quitar-suelta]");
    if (q) return quitarSuelta(q.getAttribute("data-quitar-suelta"));

    const qp = e.target.closest("[data-quitar-pack]");
    if (qp) {
      quitarPack(qp.getAttribute("data-quitar-pack"));
      return toast("Pack quitado");
    }

    const ep = e.target.closest("[data-editar-pack]");
    if (ep) {
      const pack = carrito.packs.find((p) => p.uid === ep.getAttribute("data-editar-pack"));
      if (!pack) return;
      window.bootstrap.Offcanvas.getOrCreateInstance(panelCarrito).hide();
      return abrirSelector(pack.categoria, pack.tamano, pack.uid);
    }

    const cv = e.target.closest("[data-convertir]");
    if (cv) {
      const cat = cv.getAttribute("data-convertir");
      const n = Number(cv.getAttribute("data-n"));
      const ids = carrito.sueltas.filter((id) => porId.get(id).categoria === cat).slice(0, n);
      carrito.sueltas = carrito.sueltas.filter((id) => ids.indexOf(id) === -1);
      carrito.packs.push({ uid: uid(), categoria: cat, tamano: n, skins: ids });
      guardarCarrito();
      actualizarTodo();
      toast("¡Listo! Ahora tienes un " + CATEGORIAS[cat].pack);
    }
  });

  botonFlotante.addEventListener("click", () => {
    window.bootstrap.Offcanvas.getOrCreateInstance(panelCarrito).show();
  });

  // Vaciar: pide confirmación tocando dos veces
  function botonDobleConfirmacion(boton, textoConfirmar, accion) {
    let temporizador = null;
    const original = boton.innerHTML;
    boton.addEventListener("click", () => {
      if (boton.classList.contains("confirmar")) {
        clearTimeout(temporizador);
        boton.classList.remove("confirmar");
        boton.innerHTML = original;
        accion();
        return;
      }
      boton.classList.add("confirmar");
      boton.innerHTML = '<i class="bi bi-exclamation-triangle" aria-hidden="true"></i> ' + textoConfirmar;
      temporizador = setTimeout(() => {
        boton.classList.remove("confirmar");
        boton.innerHTML = original;
      }, 3500);
    });
  }

  function vaciarCarrito() {
    carrito = { sueltas: [], packs: [] };
    guardarCarrito();
    actualizarTodo();
    toast("Carrito vacío");
  }

  botonDobleConfirmacion($("#vaciar-carrito"), "¿Seguro? Toca otra vez para vaciar", vaciarCarrito);

  /* ---------- Animación: la imagen vuela al carrito ---------- */
  function latirCarrito() {
    botonFlotante.classList.remove("latido");
    void botonFlotante.offsetWidth;
    botonFlotante.classList.add("latido");
  }

  function animarAlCarrito(img) {
    latirCarrito();
    if (reducirMovimiento || !img || !img.getAttribute("src") || !img.animate) return;
    const desde = img.getBoundingClientRect();
    const hasta = botonFlotante.getBoundingClientRect();
    if (!desde.width) return;
    const clon = img.cloneNode();
    clon.className = "imagen-volando";
    clon.removeAttribute("loading");
    Object.assign(clon.style, { left: desde.left + "px", top: desde.top + "px", width: desde.width + "px", height: desde.height + "px" });
    document.body.appendChild(clon);
    const dx = hasta.left + hasta.width / 2 - (desde.left + desde.width / 2);
    const dy = hasta.top + hasta.height / 2 - (desde.top + desde.height / 2);
    clon.animate([
      { transform: "translate(0,0) scale(1) rotate(0)", opacity: 1, borderRadius: "14px" },
      { transform: "translate(" + dx * 0.35 + "px," + (dy * 0.35 - 80) + "px) scale(0.55) rotate(-8deg)", opacity: 1, offset: 0.45 },
      { transform: "translate(" + dx + "px," + dy + "px) scale(0.08) rotate(12deg)", opacity: 0.2, borderRadius: "50%" }
    ], { duration: 750, easing: "cubic-bezier(.5,0,.3,1)" }).onfinish = () => clon.remove();
  }

  /* =========================================================
     PEDIDO: formulario, validación y PDF
     ========================================================= */
  const modalPedido = $("#modal-pedido");
  const formPedido = $("#form-pedido");
  const confirmacion = $("#confirmacion");
  const campos = {
    nombre: $("#dato-nombre"),
    steamid: $("#dato-steamid"),
    discord: $("#dato-discord")
  };
  const casillaTerminos = $("#dato-terminos");
  let intentoEnvio = false;
  let ultimaOrden = null;

  // Términos de donación: casilla obligatoria para descargar la orden
  function validarTerminos() {
    const ok = casillaTerminos.checked;
    $("#casilla-terminos").classList.toggle("invalido", !ok);
    casillaTerminos.setAttribute("aria-invalid", ok ? "false" : "true");
    $("#error-terminos").textContent = ok ? "" : "Debes aceptar los términos de donación para descargar tu orden.";
    return ok;
  }

  casillaTerminos.addEventListener("change", () => {
    if (intentoEnvio || $("#casilla-terminos").classList.contains("invalido")) validarTerminos();
  });

  // El enlace abre el mismo modal de js/terminos.js. Bootstrap no apila modales,
  // así que se oculta el pedido, se muestran los términos y luego vuelve el pedido.
  $("#ver-terminos-pedido").addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!window.TrustMeTerminos) return;
    const instanciaPedido = window.bootstrap.Modal.getOrCreateInstance(modalPedido);
    modalPedido.addEventListener("hidden.bs.modal", () => {
      window.TrustMeTerminos.abrir({
        alAceptar: () => {
          casillaTerminos.checked = true;
          validarTerminos();
        },
        alCerrar: () => {
          modalPedido.addEventListener("shown.bs.modal", () => casillaTerminos.focus(), { once: true });
          instanciaPedido.show();
        }
      });
    }, { once: true });
    instanciaPedido.hide();
  });

  function validarCampo(clave) {
    const valor = campos[clave].value.trim();
    let error = "";
    if (clave === "nombre") {
      if (!valor) error = "Escribe tu nombre tal como aparece en Rust.";
      else if (valor.length < 2) error = "El nombre es muy corto.";
    }
    if (clave === "steamid") {
      const limpio = valor.replace(/\s+/g, "");
      if (!limpio) error = "Escribe tu SteamID64.";
      else if (!/^\d+$/.test(limpio)) error = "Solo números (sin letras ni símbolos).";
      else if (!limpio.startsWith("7656")) error = "Un SteamID64 empieza con 7656. Revisa la ayuda de abajo.";
      else if (limpio.length !== 17) error = "Debe tener 17 dígitos (tiene " + limpio.length + ").";
    }
    if (clave === "discord") {
      if (!valor) error = "Escribe tu usuario de Discord para que el staff te encuentre.";
      else if (valor.length < 2) error = "El usuario es muy corto.";
    }
    campos[clave].classList.toggle("invalido", Boolean(error));
    campos[clave].setAttribute("aria-invalid", error ? "true" : "false");
    $("#error-" + clave).textContent = error;
    return !error;
  }

  Object.keys(campos).forEach((clave) => {
    campos[clave].addEventListener("input", () => {
      if (clave === "steamid") campos.steamid.value = campos.steamid.value.replace(/[^\d]/g, "").slice(0, 17);
      if (intentoEnvio || campos[clave].classList.contains("invalido")) validarCampo(clave);
    });
    campos[clave].addEventListener("blur", () => {
      if (campos[clave].value.trim()) validarCampo(clave);
    });
  });

  // Pegar un link de perfil /profiles/7656… también funciona
  campos.steamid.addEventListener("paste", (e) => {
    const texto = (e.clipboardData || window.clipboardData).getData("text");
    const m = /7656\d{13}/.exec(texto || "");
    if (m) {
      e.preventDefault();
      campos.steamid.value = m[0];
      validarCampo("steamid");
    }
  });

  function resumenPedido() {
    const t = totales();
    const partes = [];
    if (carrito.sueltas.length) partes.push(carrito.sueltas.length + (carrito.sueltas.length === 1 ? " skin suelta" : " skins sueltas"));
    if (carrito.packs.length) partes.push(carrito.packs.length + (carrito.packs.length === 1 ? " pack" : " packs"));
    $("#resumen-pedido").innerHTML =
      '<span><i class="bi bi-bag-check" aria-hidden="true"></i> ' + partes.join(" + ") + " · " + t.cantidad + " skins</span>" +
      "<strong>" + dinero(t.total) + " USD</strong>";
  }

  $("#ir-a-pedido").addEventListener("click", () => {
    if (!carrito.sueltas.length && !carrito.packs.length) return;
    const datos = leerJSON(CLAVE_DATOS) || {};
    Object.keys(campos).forEach((c) => {
      if (!campos[c].value && datos[c]) campos[c].value = String(datos[c]);
      campos[c].classList.remove("invalido");
      $("#error-" + c).textContent = "";
    });
    intentoEnvio = false;
    $("#casilla-terminos").classList.remove("invalido");
    $("#error-terminos").textContent = "";
    formPedido.hidden = false;
    confirmacion.hidden = true;
    $("#modal-pedido-titulo").textContent = "Tus datos";
    $("#error-pdf").textContent = "";
    resumenPedido();
    window.bootstrap.Offcanvas.getOrCreateInstance(panelCarrito).hide();
    window.bootstrap.Modal.getOrCreateInstance(modalPedido).show();
    cargarJsPDF().catch(() => {}); // se precarga mientras escribe
  });

  formPedido.addEventListener("submit", (e) => {
    e.preventDefault();
    intentoEnvio = true;
    const ok = ["nombre", "steamid", "discord"].map(validarCampo).every(Boolean);
    const terminosOk = validarTerminos();
    if (!ok) {
      const primero = Object.keys(campos).find((c) => campos[c].classList.contains("invalido"));
      if (primero) campos[primero].focus();
      if (primero === "steamid") $("#ayuda-steamid").open = true;
      return;
    }
    if (!terminosOk) {
      casillaTerminos.focus();
      return;
    }
    const datos = {
      nombre: campos.nombre.value.trim(),
      steamid: campos.steamid.value.replace(/\s+/g, ""),
      discord: campos.discord.value.trim()
    };
    guardarJSON(CLAVE_DATOS, datos);

    const orden = {
      numero: numeroOrden(),
      fecha: Date.now(),
      datos: datos,
      sueltas: carrito.sueltas.map((id) => porId.get(id)),
      packs: carrito.packs.map((p) => ({ categoria: p.categoria, tamano: p.tamano, precio: infoTamano(p.tamano).precio, skins: p.skins.map((id) => porId.get(id)) })),
      total: totales().total,
      ahorro: totales().ahorro,
      terminos: true
    };
    descargarOrden(orden, true);
  });

  function descargarOrden(orden, mostrarConfirmacion) {
    const boton = $("#boton-generar");
    boton.disabled = true;
    $("span", boton).textContent = "Generando PDF…";
    $("#error-pdf").textContent = "";

    Promise.all([cargarJsPDF(), cargarLogo()])
      .then(([JsPDF, logo]) => {
        const doc = crearPDF(JsPDF, orden, logo);
        doc.save("TrustMe-Orden-" + orden.numero + ".pdf");
        ultimaOrden = orden;
        if (mostrarConfirmacion) mostrarPantallaConfirmacion(orden);
      })
      .catch((err) => {
        console.error(err);
        $("#error-pdf").textContent = "No se pudo generar el PDF. Revisa tu conexión e inténtalo otra vez.";
      })
      .finally(() => {
        boton.disabled = false;
        $("span", boton).textContent = "Descargar orden en PDF";
      });
  }

  function mostrarPantallaConfirmacion(orden) {
    formPedido.hidden = true;
    confirmacion.hidden = false;
    $("#modal-pedido-titulo").textContent = "¡Orden lista!";
    $("#confirmacion-numero").textContent = orden.numero;
    $("#confirmacion-total").textContent = dinero(orden.total) + " USD";
    confirmacion.scrollTop = 0;
  }

  $("#descargar-otra-vez").addEventListener("click", () => {
    if (ultimaOrden) descargarOrden(ultimaOrden, false);
  });

  botonDobleConfirmacion($("#vaciar-tras-pedido"), "¿Seguro? Toca otra vez", () => {
    vaciarCarrito();
    window.bootstrap.Modal.getOrCreateInstance(modalPedido).hide();
  });

  // Número de orden: TM-AAAAMMDD-XXXX (fecha de Costa Rica)
  function numeroOrden() {
    const cr = new Date(Date.now() + DESFASE_CR_MS);
    const fecha = cr.getUTCFullYear() + String(cr.getUTCMonth() + 1).padStart(2, "0") + String(cr.getUTCDate()).padStart(2, "0");
    const letras = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // sin 0/O ni 1/I/L para evitar confusiones
    const azar = new Uint8Array(4);
    (window.crypto || window.msCrypto).getRandomValues(azar);
    return "TM-" + fecha + "-" + Array.from(azar, (b) => letras[b % letras.length]).join("");
  }

  function fechaCR(ms) {
    const cr = new Date(ms + DESFASE_CR_MS);
    const d = (n) => String(n).padStart(2, "0");
    return d(cr.getUTCDate()) + "/" + d(cr.getUTCMonth() + 1) + "/" + cr.getUTCFullYear() + " " + d(cr.getUTCHours()) + ":" + d(cr.getUTCMinutes());
  }

  /* ---------- Carga de jsPDF y del logo (solo cuando se necesitan) ---------- */
  let promesaJsPDF = null;
  function cargarJsPDF() {
    if (window.jspdf && window.jspdf.jsPDF) return Promise.resolve(window.jspdf.jsPDF);
    if (promesaJsPDF) return promesaJsPDF;
    promesaJsPDF = new Promise((resolver, rechazar) => {
      const s = document.createElement("script");
      s.src = JSPDF_URL;
      s.integrity = JSPDF_SRI;
      s.crossOrigin = "anonymous";
      s.onload = () => (window.jspdf && window.jspdf.jsPDF ? resolver(window.jspdf.jsPDF) : rechazar(new Error("jsPDF no cargó")));
      s.onerror = () => {
        promesaJsPDF = null;
        s.remove();
        rechazar(new Error("No se pudo descargar jsPDF"));
      };
      document.head.appendChild(s);
    });
    return promesaJsPDF;
  }

  let promesaLogo = null;
  function cargarLogo() {
    if (promesaLogo) return promesaLogo;
    promesaLogo = new Promise((resolver) => {
      const img = new Image();
      img.onload = () => {
        try {
          // Se reduce a 192 px para que el PDF pese poco
          const lienzo = document.createElement("canvas");
          lienzo.width = lienzo.height = 192;
          lienzo.getContext("2d").drawImage(img, 0, 0, 192, 192);
          resolver(lienzo.toDataURL("image/jpeg", 0.9));
        } catch (e) {
          resolver(null);
        }
      };
      img.onerror = () => resolver(null);
      img.src = "img/logo.png";
    });
    return promesaLogo;
  }

  /* ---------- Diseño del PDF ---------- */
  // Las fuentes estándar del PDF solo tienen caracteres latinos: el resto se simplifica
  const EXTRA_WINANSI = "€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ";
  function textoPDF(t) {
    return String(t == null ? "" : t).normalize("NFC").replace(/[^\x20-\x7E\xA0-\xFF]/gu, (ch) => {
      if (EXTRA_WINANSI.indexOf(ch) !== -1) return ch;
      const base = ch.normalize("NFD").replace(/[̀-ͯ]/g, "");
      return /^[\x20-\x7E\xA0-\xFF]+$/.test(base) ? base : "";
    }).replace(/\s{2,}/g, " ").trim() || "-";
  }

  function crearPDF(JsPDF, orden, logo) {
    const doc = new JsPDF({ unit: "mm", format: "a4" });
    const AN = 210, AL = 297, M = 16, DER = AN - M, ANCHO = AN - M * 2;
    const C = {
      fondo: [11, 12, 15], texto: [29, 31, 39], gris: [107, 114, 128], tenue: [156, 163, 175],
      borde: [226, 228, 236], suave: [246, 245, 251], violeta: [124, 58, 237], violetaOsc: [91, 33, 182],
      azul: [37, 99, 235], magenta: [192, 38, 211], dorado: [180, 140, 40]
    };
    const fill = (c) => doc.setFillColor(c[0], c[1], c[2]);
    const draw = (c) => doc.setDrawColor(c[0], c[1], c[2]);
    const color = (c) => doc.setTextColor(c[0], c[1], c[2]);
    const fuente = (estilo, tam, familia) => { doc.setFont(familia || "helvetica", estilo); doc.setFontSize(tam); };
    let y = 0;

    // Recorta un texto a una línea con "…"
    function recortar(texto, ancho) {
      const t = textoPDF(texto);
      if (doc.getTextWidth(t) <= ancho) return t;
      let s = t;
      while (s.length > 1 && doc.getTextWidth(s + "…") > ancho) s = s.slice(0, -1);
      return s.trim() + "…";
    }

    // Franja con el degradado neón del sitio
    function franjaNeon(yy, alto) {
      const paradas = [[77, 155, 255], [155, 92, 255], [227, 92, 245]];
      const pasos = 60;
      for (let i = 0; i < pasos; i++) {
        const t = i / (pasos - 1);
        const a = t < 0.5 ? paradas[0] : paradas[1];
        const b = t < 0.5 ? paradas[1] : paradas[2];
        const k = t < 0.5 ? t * 2 : (t - 0.5) * 2;
        fill([0, 1, 2].map((j) => Math.round(a[j] + (b[j] - a[j]) * k)));
        doc.rect((AN / pasos) * i, yy, AN / pasos + 0.3, alto, "F");
      }
    }

    function cabeceraContinuacion() {
      fill(C.fondo);
      doc.rect(0, 0, AN, 14, "F");
      franjaNeon(14, 1.2);
      fuente("bold", 10);
      color([255, 255, 255]);
      doc.text("TrustMe Skins", M, 9);
      fuente("normal", 9);
      color([190, 195, 210]);
      doc.text("Orden " + orden.numero + " (continuación)", DER, 9, { align: "right" });
      return 24;
    }

    function espacio(alto) {
      if (y + alto > AL - 20) {
        doc.addPage();
        y = cabeceraContinuacion();
      }
    }

    /* Cabecera */
    fill(C.fondo);
    doc.rect(0, 0, AN, 40, "F");
    franjaNeon(40, 1.6);
    if (logo) doc.addImage(logo, "JPEG", M, 9, 22, 22);
    const xMarca = logo ? M + 27 : M;
    fuente("bold", 22);
    color([255, 255, 255]);
    doc.text("TrustMe", xMarca, 20);
    fuente("bold", 10);
    color([196, 168, 255]);
    doc.text("SKINS · SERVIDOR DE RUST", xMarca, 27);

    fuente("normal", 8);
    color([160, 166, 180]);
    doc.text("ORDEN N.º", DER, 14, { align: "right" });
    fuente("bold", 14, "courier");
    color([255, 255, 255]);
    doc.text(orden.numero, DER, 21, { align: "right" });
    fuente("normal", 8.5);
    color([190, 195, 210]);
    doc.text(fechaCR(orden.fecha) + " (hora de Costa Rica)", DER, 28, { align: "right" });

    /* Título */
    y = 56;
    fuente("bold", 18);
    color(C.texto);
    doc.text("Orden de pedido — TrustMe Skins", M, y);
    y += 6;
    fuente("normal", 9.5);
    color(C.gris);
    doc.text("Emitida el " + fechaCR(orden.fecha) + " (hora de Costa Rica) · Orden " + orden.numero, M, y);

    /* Datos del jugador */
    y += 7;
    fill(C.suave);
    draw(C.borde);
    doc.roundedRect(M, y, ANCHO, 21, 2.5, 2.5, "FD");
    fill(C.violeta);
    doc.rect(M, y, 1.6, 21, "F");
    const colDatos = [
      ["NOMBRE EN RUST", orden.datos.nombre, "helvetica"],
      ["STEAMID64", orden.datos.steamid, "courier"],
      ["DISCORD", orden.datos.discord, "helvetica"]
    ];
    colDatos.forEach((c, i) => {
      const x = M + 7 + i * (ANCHO / 3);
      fuente("bold", 7.5);
      color(C.gris);
      doc.text(c[0], x, y + 8);
      fuente("bold", 11, c[2]);
      color(C.texto);
      doc.text(recortar(c[1], ANCHO / 3 - 10), x, y + 15);
    });
    y += 30;

    /* Tabla */
    const COL = { desc: M + 3, item: M + 84, id: M + 124, precio: DER - 3 };
    function encabezadoTabla() {
      fill(C.fondo);
      doc.roundedRect(M, y, ANCHO, 9, 1.5, 1.5, "F");
      fuente("bold", 8.5);
      color([255, 255, 255]);
      doc.text("DESCRIPCIÓN", COL.desc, y + 6);
      doc.text("ÍTEM", COL.item, y + 6);
      doc.text("ID WORKSHOP", COL.id, y + 6);
      doc.text("PRECIO", COL.precio, y + 6, { align: "right" });
      y += 9;
    }
    function filaSeccion(texto) {
      espacio(16);
      y += 3;
      fuente("bold", 8);
      color(C.violeta);
      doc.text(texto, COL.desc, y + 4);
      y += 6;
    }
    let cebra = false;
    function fila(desc, item, id, precio, opciones) {
      const o = opciones || {};
      const alto = o.alto || 7.5;
      espacio(alto);
      if (o.fondo) {
        fill(o.fondo);
        doc.rect(M, y, ANCHO, alto, "F");
      } else if (cebra) {
        fill([250, 250, 252]);
        doc.rect(M, y, ANCHO, alto, "F");
      }
      cebra = !cebra;
      const base = y + alto / 2 + 1.3;
      const sangria = o.sangria ? 5 : 0;
      fuente(o.negrita ? "bold" : "normal", o.tam || 9.5);
      color(o.colorTexto || C.texto);
      doc.text(recortar((o.vineta ? "•  " : "") + desc, COL.item - COL.desc - 4 - sangria), COL.desc + sangria, base);
      fuente(o.negrita ? "bold" : "normal", o.tam || 9.5);
      color(o.colorTexto || C.texto);
      if (item) doc.text(recortar(item, COL.id - COL.item - 3), COL.item, base);
      if (id) {
        fuente("normal", (o.tam || 9.5) - 0.5, "courier");
        doc.text(textoPDF(id), COL.id, base);
      }
      if (precio) {
        fuente(o.negrita ? "bold" : "normal", o.tam || 9.5);
        color(o.colorPrecio || o.colorTexto || C.texto);
        doc.text(precio, COL.precio, base, { align: "right" });
      }
      draw(C.borde);
      doc.setLineWidth(0.2);
      doc.line(M, y + alto, DER, y + alto);
      y += alto;
    }

    encabezadoTabla();

    if (orden.sueltas.length) {
      filaSeccion("SKINS SUELTAS (" + orden.sueltas.length + ")");
      orden.sueltas.forEach((s) => fila(s.nombre, s.item, s.id, "$5.00"));
    }

    if (orden.packs.length) {
      filaSeccion("PACKS (" + orden.packs.length + ")");
      orden.packs.forEach((p) => {
        espacio(16);
        cebra = false;
        fila(CATEGORIAS[p.categoria].pack + " — " + p.tamano + " skins", CATEGORIAS[p.categoria].nombre, "", "$" + p.precio + ".00",
          { negrita: true, fondo: [240, 235, 253], alto: 8.5 });
        p.skins.forEach((s) => fila(s.nombre, s.item, s.id, "incluida",
          { sangria: true, vineta: true, tam: 8.5, alto: 6.5, colorTexto: [70, 75, 90], colorPrecio: C.tenue }));
        cebra = false;
      });
    }

    /* Total */
    espacio(orden.ahorro > 0 ? 24 : 18);
    y += 5;
    fill(C.violetaOsc);
    doc.roundedRect(M, y, ANCHO, 14, 2.5, 2.5, "F");
    fuente("bold", 11);
    color([255, 255, 255]);
    doc.text("TOTAL A PAGAR", M + 6, y + 9);
    fuente("bold", 17);
    doc.text("$" + orden.total + ".00 USD", DER - 6, y + 9.6, { align: "right" });
    y += 14;
    if (orden.ahorro > 0) {
      y += 5;
      fuente("normal", 8.5);
      color(C.gris);
      doc.text("Incluye un ahorro de $" + orden.ahorro + ".00 por comprar en packs.", DER, y, { align: "right" });
    }

    /* Cómo completar tu compra */
    const pasos = [
      "Paga el total por SINPE, PayPal o Ko-fi (datos en " + SITIO + "/donar.html).",
      "Abre un ticket de donación en el canal #tickets de nuestro Discord.",
      "Envía el comprobante de tu pago y este PDF.",
      "Cuando el staff verifique el pago, recibirás tus skins. Escribe /skin en el juego."
    ];
    fuente("normal", 9.5);
    const lineasPasos = pasos.map((p) => doc.splitTextToSize(p, ANCHO - 22));
    const altoPasos = 15 + lineasPasos.reduce((n, l) => n + l.length * 4.6 + 1.8, 0);
    espacio(altoPasos + 19); // pasos + nota + línea de términos
    y += 7;
    fill([255, 255, 255]);
    draw([196, 168, 255]);
    doc.setLineWidth(0.5);
    doc.roundedRect(M, y, ANCHO, altoPasos, 2.5, 2.5, "FD");
    fuente("bold", 12);
    color(C.violetaOsc);
    doc.text("Cómo completar tu compra", M + 6, y + 8);
    let yy = y + 15;
    lineasPasos.forEach((lineas, i) => {
      fill(C.violeta);
      doc.circle(M + 8.5, yy - 1.2, 2.6, "F");
      fuente("bold", 8.5);
      color([255, 255, 255]);
      doc.text(String(i + 1), M + 8.5, yy + 0.1, { align: "center" });
      fuente("normal", 9.5);
      color(C.texto);
      doc.text(lineas, M + 14, yy);
      yy += lineas.length * 4.6 + 1.8;
    });
    y += altoPasos + 6;

    fuente("italic", 9);
    color(C.gris);
    doc.text("Este documento es solo una orden de pedido, no un comprobante de pago.", AN / 2, y, { align: "center" });
    y += 4.5;
    if (orden.terminos) {
      fuente("normal", 8);
      doc.text("El jugador aceptó los términos de donación de TrustMe.", AN / 2, y, { align: "center" });
      y += 4.5;
    }
    y += 1.5;

    /* Bloque para el staff */
    const comandos = [];
    orden.sueltas.forEach((s) => comandos.push("oxide.grant user " + orden.datos.steamid + " skins." + s.id));
    orden.packs.forEach((p) => p.skins.forEach((s) => comandos.push("oxide.grant user " + orden.datos.steamid + " skins." + s.id)));

    const altoLinea = 4.6;
    espacio(30 + Math.min(comandos.length, 8) * altoLinea);
    y += 4;
    draw(C.tenue);
    doc.setLineWidth(0.3);
    doc.setLineDashPattern([1.5, 1.2], 0);
    doc.line(M, y, DER, y);
    doc.setLineDashPattern([], 0);
    fuente("normal", 7.5);
    color(C.tenue);
    doc.text("uso interno", AN / 2, y - 1.5, { align: "center" });
    y += 6;

    function tituloStaff(cont) {
      fill(C.fondo);
      doc.roundedRect(M, y, ANCHO, 10, 1.8, 1.8, "F");
      fuente("bold", 10.5);
      color([255, 255, 255]);
      doc.text("PARA EL STAFF — comandos de entrega" + (cont ? " (continuación)" : ""), M + 5, y + 6.7);
      fuente("normal", 8);
      color([190, 195, 210]);
      doc.text(comandos.length + (comandos.length === 1 ? " comando" : " comandos") + " · F1 o consola del servidor", DER - 5, y + 6.7, { align: "right" });
      y += 13;
    }
    tituloStaff(false);

    let i = 0;
    while (i < comandos.length) {
      const disponibles = Math.max(1, Math.floor((AL - 22 - y - 6) / altoLinea));
      const tramo = comandos.slice(i, i + disponibles);
      const alto = tramo.length * altoLinea + 5;
      fill([243, 244, 247]);
      draw(C.borde);
      doc.setLineWidth(0.2);
      doc.roundedRect(M, y, ANCHO, alto, 1.8, 1.8, "FD");
      fuente("normal", 9, "courier");
      color([30, 30, 40]);
      tramo.forEach((c, k) => doc.text(c, M + 5, y + 5.6 + k * altoLinea));
      y += alto + 4;
      i += tramo.length;
      if (i < comandos.length) {
        doc.addPage();
        y = cabeceraContinuacion();
        tituloStaff(true);
      }
    }

    /* Pie en todas las páginas */
    const total = doc.getNumberOfPages();
    for (let p = 1; p <= total; p++) {
      doc.setPage(p);
      draw(C.borde);
      doc.setLineWidth(0.3);
      doc.line(M, AL - 14, DER, AL - 14);
      fuente("normal", 8);
      color(C.gris);
      doc.text("TrustMe · " + SITIO + " · No afiliado a Facepunch Studios.", M, AL - 9);
      doc.text("Página " + p + " de " + total, DER, AL - 9, { align: "right" });
    }

    doc.setProperties({
      title: "Orden de pedido " + orden.numero + " — TrustMe Skins",
      subject: "Orden de pedido de skins",
      author: "TrustMe",
      creator: SITIO
    });
    return doc;
  }

  /* =========================================================
     INICIO: cargar el catálogo
     ========================================================= */
  function cargarCatalogo() {
    estadoCatalogo.hidden = true;
    grid.setAttribute("aria-busy", "true");
    fetch("data/skins.json", { cache: "no-cache" })
      .then((r) => {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      })
      .then((datos) => {
        skins = (Array.isArray(datos) ? datos : []).filter((s) => s && s.id && CATEGORIAS[s.categoria]).map((s) => ({
          id: String(s.id),
          nombre: s.nombre || "Skin " + s.id,
          imagen: s.imagen || "",
          creador: s.creador || "Desconocido",
          creadorUrl: s.creadorUrl || s.workshop,
          workshop: s.workshop || "https://steamcommunity.com/sharedfiles/filedetails/?id=" + s.id,
          categoria: s.categoria,
          item: s.item || "",
          shortname: s.shortname || "",
          exclusiva: s.exclusiva === true
        }));
        porId.clear();
        skins.forEach((s) => porId.set(s.id, s));
        carrito = sanearCarrito(leerJSON(CLAVE_CARRITO));
        guardarCarrito();
        pintarCatalogo();
        pintarPacks();
        pintarAbanico();
        actualizarTodo();
      })
      .catch((err) => {
        console.error(err);
        grid.innerHTML = "";
        grid.setAttribute("aria-busy", "false");
        estadoCatalogo.hidden = false;
        estadoCatalogo.innerHTML =
          '<i class="bi bi-wifi-off" aria-hidden="true"></i>' +
          "<p><strong>No se pudo cargar el catálogo.</strong> Revisa tu conexión e inténtalo de nuevo.</p>" +
          '<button class="btn-tm btn-tm-sm btn-contorno" type="button" data-reintentar>Reintentar</button>';
        contador.textContent = "";
        pintarCarrito();
      });
  }

  pintarCarrito();
  cargarCatalogo();
})();
