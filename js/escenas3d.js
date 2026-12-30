/* =========================================================
   TrustMe · Escenas 3D que reaccionan al scroll (three.js)
   Cada elemento con data-escena="..." recibe su propio canvas:
   - items    : ítems del juego flotando detrás del hero (inicio)
   Los íconos de los ítems están en img/items/.
   Si el navegador no tiene WebGL, no pasa nada: se queda el sitio normal.
   ========================================================= */
(function () {
  "use strict";

  var T = window.THREE;
  var contenedores = document.querySelectorAll("[data-escena]");
  if (!T || !contenedores.length) return;

  try {
    var prueba = document.createElement("canvas");
    if (!(prueba.getContext("webgl2") || prueba.getContext("webgl"))) return;
  } catch (err) { return; }

  var reducir = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var movil = window.matchMedia("(max-width: 767px)").matches;

  var AZUL = 0x3d8bff, MAGENTA = 0xd65cf5;

  /* Ítems de cada escena (archivos de img/items/) */
  /* Tamaño de cada ítem (en metros de la escena), para que guarden
     proporción entre sí: una bala es chica, un AK o el airdrop grandes */
  var TAMANOS = {
    "supplydrop-supply-drop.webp": 3.1, "rifle-ak.webp": 3.2, "escopeta-doble.png": 2.9,
    "ammo-rocket-basic.webp": 2.2, "riot-helmet.webp": 1.75, "coffeecan-helmet.webp": 1.6,
    "metal-facemask.webp": 1.6, "revolver.png": 1.6, "pistol-eoka.webp": 1.5,
    "bandana.png": 1.25, "grenade-beancan.webp": 1.05, "grenade-f1.webp": 0.95,
    "ammo-rifle.webp": 0.75
  };
  var ITEMS_INICIO = [
    "supplydrop-supply-drop.webp", "coffeecan-helmet.webp", "riot-helmet.webp",
    "metal-facemask.webp", "bandana.png", "grenade-beancan.webp", "grenade-f1.webp",
    "ammo-rifle.webp", "ammo-rocket-basic.webp", "rifle-ak.webp", "escopeta-doble.png",
    "revolver.png", "pistol-eoka.webp"
  ];

  /* ---------- Utilidades ---------- */
  function cl(x, a, b) { return Math.min(b, Math.max(a, x)); }
  function rnd(a, b) { return a + Math.random() * (b - a); }

  /* Reflejos: un pequeño "estudio" horneado como mapa de entorno */
  function entorno(renderer) {
    var es = new T.Scene(), pm = new T.PMREMGenerator(renderer);
    es.add(new T.Mesh(new T.SphereGeometry(20, 24, 12), new T.MeshBasicMaterial({ color: 0x24262d, side: T.BackSide })));
    function panel(c, x, y, z, w, h) {
      var m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: c, side: T.DoubleSide }));
      m.position.set(x, y, z); m.lookAt(0, 0, 0); es.add(m);
    }
    panel(0xffffff, 0, 9, 4, 14, 4);
    panel(0x4d9bff, -9, 2, 5, 4, 10);
    panel(0xe35cf5, 9, 0, -3, 4, 8);
    panel(0x9b5cff, 0, -6, -9, 10, 3);
    var t = pm.fromScene(es, 0.03).texture;
    pm.dispose();
    return t;
  }

  /* ---------- Motor común ---------- */
  var escenas = [];
  var mx = 0, my = 0, smx = 0, smy = 0;
  window.addEventListener("pointermove", function (e) {
    mx = e.clientX / window.innerWidth - 0.5;
    my = e.clientY / window.innerHeight - 0.5;
  }, { passive: true });

  function repintarTodo() { escenas.forEach(function (e) { e.pendiente = true; }); }

  function crearEscena(el, fabrica) {
    var canvas = document.createElement("canvas");
    canvas.setAttribute("aria-hidden", "true");
    el.appendChild(canvas);
    var renderer;
    try {
      renderer = new T.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true, powerPreference: "low-power" });
    } catch (err) { canvas.remove(); return; }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, movil ? 1.5 : 1.75));
    renderer.outputEncoding = T.sRGBEncoding;
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;

    var e = {
      el: el, renderer: renderer, escena: new T.Scene(),
      camara: new T.PerspectiveCamera(35, 1, 0.1, 80),
      visible: false, ps: null, q: 0, pendiente: true
    };
    e.escena.environment = entorno(renderer);

    function medir() {
      var w = el.clientWidth, h = el.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      e.camara.aspect = w / h;
      e.camara.updateProjectionMatrix();
      e.pendiente = true;
    }
    medir();
    e.actualizar = fabrica(e);

    if ("ResizeObserver" in window) new ResizeObserver(medir).observe(el);
    else window.addEventListener("resize", medir);
    new IntersectionObserver(function (entradas) {
      e.visible = entradas[0].isIntersecting;
      e.pendiente = true;
    }, { rootMargin: "120px 0px" }).observe(el);

    escenas.push(e);
  }

  /* =========================================================
     ÍTEMS: el ícono del juego siempre de frente (sin girar de lado,
     para que no se aplaste ni se deforme)
     ========================================================= */
  var cargador = new T.TextureLoader();
  var cacheItems = {};
  function materialesItem(nombre) {
    if (cacheItems[nombre]) return cacheItems[nombre];
    var map = cargador.load("img/items/" + nombre, repintarTodo);
    map.encoding = T.sRGBEncoding;
    map.anisotropy = 4;
    var frente = new T.MeshStandardMaterial({
      map: map, alphaTest: 0.5, side: T.DoubleSide, metalness: 0, roughness: 0.95, envMapIntensity: 0.2,
      emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.12
    });
    cacheItems[nombre] = { frente: frente };
    return cacheItems[nombre];
  }
  var geoItem = new T.PlaneGeometry(1, 1);
  function item3D(nombre, tam) {
    var p = new T.Mesh(geoItem, materialesItem(nombre).frente);
    p.scale.set(tam, tam, 1);
    return p;
  }

  /* Ítems flotando en el fondo; se dispersan hacia arriba al bajar */
  function flotantes(lista, opc) {
    return function (e) {
      var cam = e.camara, S = e.escena;
      cam.fov = 40; cam.position.set(0, 0, 14); cam.updateProjectionMatrix();
      S.add(new T.HemisphereLight(0xffffff, 0x20222a, 0.7));
      var luz = new T.DirectionalLight(0xffffff, 1.1); luz.position.set(3, 5, 8); S.add(luz);
      var la = new T.PointLight(AZUL, 1.8, 22); la.position.set(-7, 2, 5); S.add(la);
      var lm = new T.PointLight(MAGENTA, 1.6, 22); lm.position.set(7, -2, 5); S.add(lm);

      var grupo = new T.Group(); S.add(grupo);
      var halfW = Math.tan(T.MathUtils.degToRad(20)) * 14 * cam.aspect;
      var n = movil ? opc.movil : opc.escritorio;
      var nDer = Math.round(n * opc.derecha), nIzq = n - nDer;
      // Repartidos en franjas para que no se amontonen
      var huecos = [];
      for (var a = 0; a < nIzq; a++) huecos.push([-1, (a + 0.5) / nIzq]);
      for (var c = 0; c < nDer; c++) huecos.push([1, (c + 0.5) / nDer]);
      for (var i = 0; i < n; i++) {
        var nombre = lista[i % lista.length];
        var tam = (TAMANOS[nombre] || 1.8) * rnd(0.92, 1.08) * (movil ? 0.8 : 1);
        var it = item3D(nombre, tam);
        var lado = huecos[i][0], franja = huecos[i][1];
        var x = lado * (halfW * opc.centro + (0.25 + 0.75 * ((i * 0.618) % 1)) * halfW * (1 - opc.centro));
        var y = -4.8 + franja * 9.6 + rnd(-0.3, 0.3);
        var b = new T.Vector3(x, y, rnd(-5, 1));
        it.position.copy(b);
        it.userData = { b: b, vel: rnd(0.4, 1.5), f: Math.random() * 6.28, inclina: rnd(-0.4, 0.4), sentido: Math.random() < 0.5 ? -1 : 1 };
        grupo.add(it);
      }

      return function (t, ps, q) {
        grupo.children.forEach(function (it) {
          var u = it.userData;
          it.position.set(
            u.b.x * (1 + q * 0.3),
            u.b.y + q * u.vel * 6 + Math.sin(t * 0.6 + u.f) * 0.25,
            u.b.z
          );
          // Solo se inclina en su propio plano: nunca se aplasta
          it.rotation.set(0, 0, u.inclina + Math.sin(t * 0.4 + u.f) * 0.12 + q * 0.5 * u.sentido);
        });
        cam.position.x = smx * 1.4;
        cam.position.y = -smy * 0.9;
        cam.lookAt(0, 0, 0);
      };
    };
  }

  /* ---------- Arranque ---------- */
  var fabricas = {
    items: flotantes(ITEMS_INICIO, { escritorio: 16, movil: 10, derecha: 0.5, centro: 0.32 })
  };
  contenedores.forEach(function (el) {
    var f = fabricas[el.dataset.escena];
    if (f) crearEscena(el, f);
  });
  if (!escenas.length) return;
  document.documentElement.classList.add("con-3d");

  var reloj = new T.Clock();
  function cuadro() {
    requestAnimationFrame(cuadro);
    if (document.hidden) return;
    var t = reducir ? 0 : reloj.getElapsedTime();
    smx += (mx - smx) * 0.05;
    smy += (my - smy) * 0.05;
    var vh = window.innerHeight;
    escenas.forEach(function (e) {
      if (!e.visible) return;
      var r = e.el.getBoundingClientRect();
      var p = cl((vh - r.top) / (vh + r.height), 0, 1);
      e.q = reducir ? 0 : cl(-r.top / Math.max(r.height, 1), 0, 1);
      if (reducir) p = 0.8;
      if (e.ps === null || reducir) e.ps = p;
      else e.ps += (p - e.ps) * 0.08;
      if (reducir && !e.pendiente) return;
      e.actualizar(t, e.ps, e.q);
      e.renderer.render(e.escena, e.camara);
      e.pendiente = false;
    });
  }
  cuadro();
})();
