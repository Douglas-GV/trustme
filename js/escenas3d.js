/* =========================================================
   TrustMe · Escenas 3D que reaccionan al scroll (three.js)
   Cada elemento con data-escena="..." recibe su propio canvas:
   - items    : ítems del juego flotando detrás del hero (inicio)
   - base     : una base estilo Rust que se construye y sube de nivel
   - puerta   : puerta de chapa con candado (LED según RAIDS ON/OFF)
   - airdrop  : caja con paracaídas que cae al ritmo del scroll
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

  var AZUL = 0x3d8bff, VIOLETA = 0x7a2cff, MAGENTA = 0xd65cf5, FUEGO = 0xff7a1a;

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
  function suave(x) { x = cl(x, 0, 1); return x * x * (3 - 2 * x); }
  function rnd(a, b) { return a + Math.random() * (b - a); }

  function tex(w, h, dibujar, repetir) {
    var c = document.createElement("canvas");
    c.width = w; c.height = h;
    dibujar(c.getContext("2d"), w, h);
    var t = new T.CanvasTexture(c);
    t.encoding = T.sRGBEncoding;
    t.anisotropy = 4;
    if (repetir) t.wrapS = t.wrapT = T.RepeatWrapping;
    return t;
  }
  function std(color, metal, rugoso, extra) {
    var o = { color: color, metalness: metal, roughness: rugoso };
    if (extra) for (var k in extra) o[k] = extra[k];
    var m = new T.MeshStandardMaterial(o);
    m.color.convertSRGBToLinear(); // r128 trata los hex como lineales
    return m;
  }
  function neon(color, intensidad) {
    var m = new T.MeshStandardMaterial({ color: 0x0a0a0c, emissive: color, emissiveIntensity: intensidad || 1.8 });
    m.emissive.convertSRGBToLinear();
    return m;
  }
  function caja(w, h, d, mat) { return new T.Mesh(new T.BoxGeometry(w, h, d), mat); }
  function en(m, x, y, z) { m.position.set(x, y, z); return m; }

  /* Caja con UV en metros: la textura conserva su tamaño sin importar la medida */
  function cajaUV(w, h, d, mat, escala) {
    var geo = new T.BoxGeometry(w, h, d), uv = geo.attributes.uv, s = escala || 1.4;
    var dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
    for (var f = 0; f < 6; f++) for (var k = 0; k < 4; k++) {
      var i = f * 4 + k;
      uv.setXY(i, uv.getX(i) * dims[f][0] / s, uv.getY(i) * dims[f][1] / s);
    }
    uv.needsUpdate = true;
    return new T.Mesh(geo, mat);
  }

  var texSombra = tex(128, 128, function (g, w) {
    var r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    r.addColorStop(0, "rgba(0,0,0,.6)");
    r.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = r; g.fillRect(0, 0, w, w);
  });
  function sombra(w, d) {
    var m = new T.Mesh(new T.PlaneGeometry(w, d), new T.MeshBasicMaterial({ map: texSombra, transparent: true, depthWrite: false }));
    m.rotation.x = -Math.PI / 2;
    return m;
  }

  var texHumo = tex(64, 64, function (g, w) {
    var r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, "rgba(255,255,255,1)");
    r.addColorStop(0.5, "rgba(255,255,255,.45)");
    r.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = r; g.fillRect(0, 0, w, w);
  });

  /* Suelo redondo con aro de neón */
  function suelo(radio, colorAro) {
    var g = new T.Group();
    var disco = new T.Mesh(new T.CylinderGeometry(radio, radio, 0.12, 48), std(0x0f1014, 0.1, 0.95, { envMapIntensity: 0.25 }));
    disco.position.y = -0.06;
    var aro = new T.Mesh(new T.TorusGeometry(radio, 0.025, 8, 80), neon(colorAro, 2));
    aro.rotation.x = Math.PI / 2;
    g.add(disco, aro);
    return g;
  }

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

  /* =========================================================
     TEXTURAS ESTILO RUST (se dibujan en canvas, sin archivos)
     ========================================================= */
  function texMadera(oscura) {
    return tex(512, 512, function (g, w, h) {
      g.fillStyle = oscura ? "#3b2a1a" : "#5a3d22"; g.fillRect(0, 0, w, h);
      var x = 0;
      while (x < w) {
        var pw = rnd(46, 70), v = rnd(0.75, 1.1);
        var r = Math.floor(122 * v * (oscura ? 0.7 : 1)), gg = Math.floor(86 * v * (oscura ? 0.7 : 1)), b = Math.floor(52 * v * (oscura ? 0.7 : 1));
        g.fillStyle = "rgb(" + r + "," + gg + "," + b + ")"; g.fillRect(x + 3, 0, pw - 6, h);
        g.strokeStyle = "rgba(40,22,10,.35)"; g.lineWidth = 1.5;
        for (var k = 0; k < 6; k++) {
          var gx = x + rnd(8, pw - 8);
          g.beginPath(); g.moveTo(gx, 0); g.bezierCurveTo(gx + rnd(-6, 6), h / 3, gx + rnd(-6, 6), h * 0.66, gx + rnd(-4, 4), h); g.stroke();
        }
        g.fillStyle = "#b9bcc3";
        g.beginPath(); g.arc(x + pw / 2, 40, 3, 0, 7); g.arc(x + pw / 2, h - 40, 3, 0, 7); g.fill();
        x += pw;
      }
      g.fillStyle = "rgba(30,18,8,.55)"; g.fillRect(0, 22, w, 34); g.fillRect(0, h - 56, w, 34);
    }, true);
  }
  function texPiedra() {
    return tex(512, 512, function (g, w, h) {
      g.fillStyle = "#5f5a51"; g.fillRect(0, 0, w, h);
      var y = 0;
      while (y < h) {
        var rh = rnd(36, 58), x = -rnd(0, 40);
        while (x < w) {
          var rw = rnd(44, 96), v = rnd(92, 132);
          var gr = g.createLinearGradient(x, y, x + rw, y + rh);
          gr.addColorStop(0, "rgb(" + Math.floor(v + 22) + "," + Math.floor(v + 18) + "," + Math.floor(v + 10) + ")");
          gr.addColorStop(1, "rgb(" + Math.floor(v - 30) + "," + Math.floor(v - 34) + "," + Math.floor(v - 40) + ")");
          g.fillStyle = gr;
          g.beginPath();
          if (g.roundRect) g.roundRect(x + 3, y + 3, rw - 6, rh - 6, rnd(8, 16)); else g.rect(x + 3, y + 3, rw - 6, rh - 6);
          g.fill();
          for (var k = 0; k < 10; k++) { g.fillStyle = "rgba(0,0,0," + rnd(0.05, 0.15) + ")"; g.fillRect(x + rnd(6, rw - 8), y + rnd(6, rh - 8), 2, 2); }
          x += rw;
        }
        y += rh;
      }
    }, true);
  }
  function texBloques() {
    return tex(256, 512, function (g, w, h) {
      g.fillStyle = "#4f4a42"; g.fillRect(0, 0, w, h);
      var y = 0, i = 0;
      while (y < h) {
        var bh = i % 2 ? 70 : 92, v = rnd(100, 130);
        var gr = g.createLinearGradient(0, y, w, y + bh);
        gr.addColorStop(0, "rgb(" + (v + 20) + "," + (v + 16) + "," + (v + 8) + ")");
        gr.addColorStop(1, "rgb(" + (v - 30) + "," + (v - 34) + "," + (v - 40) + ")");
        g.fillStyle = gr; g.fillRect(4, y + 4, w - 8, bh - 8);
        y += bh; i++;
      }
    }, true);
  }
  function texChapa() {
    return tex(512, 512, function (g, w, h) {
      g.fillStyle = "#6e3a20"; g.fillRect(0, 0, w, h);
      for (var x = 0; x < w; x += 16) {
        var gr = g.createLinearGradient(x, 0, x + 16, 0);
        gr.addColorStop(0, "rgba(255,190,140,.10)"); gr.addColorStop(0.5, "rgba(0,0,0,.22)"); gr.addColorStop(1, "rgba(255,190,140,.10)");
        g.fillStyle = gr; g.fillRect(x, 0, 16, h);
      }
      for (var i = 0; i < 22; i++) {
        var cx = rnd(0, w), cy = rnd(0, h), r = rnd(20, 80);
        var m = g.createRadialGradient(cx, cy, 0, cx, cy, r);
        var c = Math.random() < 0.5 ? "190,100,45" : "60,30,18";
        m.addColorStop(0, "rgba(" + c + ",.5)"); m.addColorStop(1, "rgba(" + c + ",0)");
        g.fillStyle = m; g.fillRect(0, 0, w, h);
      }
      for (var s = 0; s < 40; s++) { g.fillStyle = "rgba(40,20,10,.25)"; g.fillRect(rnd(0, w), rnd(0, h), 2, rnd(20, 90)); }
      g.fillStyle = "rgba(30,16,8,.6)"; g.fillRect(0, 254, w, 6);
      g.fillStyle = "#c9a184";
      for (var rx = 12; rx < w; rx += 32) { g.beginPath(); g.arc(rx, 248, 3, 0, 7); g.arc(rx, 266, 3, 0, 7); g.fill(); }
    }, true);
  }
  function texBlindado() {
    return tex(512, 512, function (g, w, h) {
      g.fillStyle = "#26282d"; g.fillRect(0, 0, w, h);
      for (var r = 0; r < 4; r++) for (var c = -1; c < 4; c++) {
        var x = c * 160 + (r % 2 ? 80 : 0), y = r * 128, v = rnd(62, 82);
        g.fillStyle = "rgb(" + v + "," + (v + 3) + "," + (v + 8) + ")"; g.fillRect(x + 4, y + 4, 152, 120);
        g.fillStyle = "rgba(255,255,255,.08)"; g.fillRect(x + 4, y + 4, 152, 4); g.fillRect(x + 4, y + 4, 4, 120);
        g.fillStyle = "rgba(0,0,0,.3)"; g.fillRect(x + 4, y + 120, 152, 4);
        g.fillStyle = "#9da1a8";
        [[14, 14], [146, 14], [14, 114], [146, 114]].forEach(function (p) { g.beginPath(); g.arc(x + p[0], y + p[1], 4.5, 0, 7); g.fill(); });
        g.strokeStyle = "rgba(200,205,215,.08)";
        for (var k = 0; k < 4; k++) { g.beginPath(); var sx = x + rnd(10, 140), sy = y + rnd(10, 110); g.moveTo(sx, sy); g.lineTo(sx + rnd(-30, 30), sy + rnd(-10, 10)); g.stroke(); }
      }
    }, true);
  }
  function texPiso() {
    return tex(512, 512, function (g, w, h) {
      g.fillStyle = "#77726a"; g.fillRect(0, 0, w, h);
      for (var r = 0; r < 4; r++) for (var c = 0; c < 4; c++) {
        var v = rnd(112, 136);
        g.fillStyle = "rgb(" + v + "," + (v - 5) + "," + (v - 14) + ")"; g.fillRect(c * 128 + 3, r * 128 + 3, 122, 122);
        for (var k = 0; k < 3; k++) {
          var cx = c * 128 + rnd(10, 118), cy = r * 128 + rnd(10, 118), m = g.createRadialGradient(cx, cy, 0, cx, cy, rnd(10, 40));
          m.addColorStop(0, "rgba(80,70,60,.18)"); m.addColorStop(1, "rgba(80,70,60,0)");
          g.fillStyle = m; g.fillRect(c * 128, r * 128, 128, 128);
        }
      }
    }, true);
  }
  /* Puerta de chapa oxidada con rejillas, como la de las fotos */
  function texPuertaChapa() {
    return tex(256, 512, function (g, w, h) {
      g.fillStyle = "#5a2e1a"; g.fillRect(0, 0, w, h);
      for (var i = 0; i < 2; i++) {
        var gr = g.createLinearGradient(i * 128, 0, i * 128 + 128, h);
        gr.addColorStop(0, "#8a4a2a"); gr.addColorStop(0.5, "#6d3820"); gr.addColorStop(1, "#7d4024");
        g.fillStyle = gr; g.fillRect(i * 128 + 6, 6, 116, h - 12);
      }
      for (var k = 0; k < 18; k++) {
        var cx = rnd(0, w), cy = rnd(0, h), r = rnd(12, 50), m = g.createRadialGradient(cx, cy, 0, cx, cy, r);
        m.addColorStop(0, "rgba(190,110,50,.45)"); m.addColorStop(1, "rgba(190,110,50,0)");
        g.fillStyle = m; g.fillRect(0, 0, w, h);
      }
      g.fillStyle = "#2a160c"; g.fillRect(40, 70, w - 80, 110);
      for (var s = 0; s < 5; s++) {
        g.fillStyle = "#9a6040"; g.fillRect(44, 78 + s * 20, w - 88, 9);
        g.fillStyle = "rgba(255,210,170,.25)"; g.fillRect(44, 78 + s * 20, w - 88, 2);
      }
      g.fillStyle = "#2a160c"; g.fillRect(40, 270, w - 80, 56);
      g.fillStyle = "#b9b4ad";
      for (var b = 0; b < 3; b++) g.fillRect(48, 280 + b * 14, w - 96, 6);
      g.fillStyle = "#3a1e10";
      [[18, 18], [w - 18, 18], [18, h - 18], [w - 18, h - 18], [18, h / 2], [w - 18, h / 2]].forEach(function (p) { g.beginPath(); g.arc(p[0], p[1], 5, 0, 7); g.fill(); });
    });
  }
  function texCandado() {
    return tex(64, 128, function (g, w, h) {
      g.fillStyle = "#2b2d31"; g.fillRect(0, 0, w, h);
      g.fillStyle = "#121315"; g.fillRect(8, 10, w - 16, 22);
      g.fillStyle = "#c33"; g.fillRect(12, 16, 10, 10);
      g.fillStyle = "#d9dbe0";
      for (var r = 0; r < 4; r++) for (var c = 0; c < 3; c++) g.fillRect(9 + c * 17, 44 + r * 20, 12, 13);
    });
  }

  /* Pared con un hueco (puerta o ventana). Medidas en metros. */
  function muroHueco(w, h, grosor, hx, hy, hw, hh, mat) {
    var g = new T.Group();
    var izq = hx - hw / 2 + w / 2, der = w / 2 - (hx + hw / 2), arriba = h - (hy + hh);
    if (izq > 0) g.add(en(cajaUV(izq, h, grosor, mat), -w / 2 + izq / 2, h / 2, 0));
    if (der > 0) g.add(en(cajaUV(der, h, grosor, mat), w / 2 - der / 2, h / 2, 0));
    if (hy > 0) g.add(en(cajaUV(hw, hy, grosor, mat), hx, hy / 2, 0));
    if (arriba > 0) g.add(en(cajaUV(hw, arriba, grosor, mat), hx, hy + hh + arriba / 2, 0));
    return g;
  }
  /* Marco de madera alrededor de un hueco */
  function marco(hx, hy, hw, hh, prof, mat) {
    var g = new T.Group(), a = 0.07;
    g.add(en(caja(a, hh + a, prof, mat), hx - hw / 2 + a / 2, hy + hh / 2, 0));
    g.add(en(caja(a, hh + a, prof, mat), hx + hw / 2 - a / 2, hy + hh / 2, 0));
    g.add(en(caja(hw, a, prof, mat), hx, hy + hh - a / 2, 0));
    if (hy > 0) g.add(en(caja(hw, a, prof, mat), hx, hy + a / 2, 0));
    return g;
  }
  /* Ventana: marco de madera, barrotes y una luz cálida adentro */
  var matInterior = new T.MeshStandardMaterial({ color: 0x0a0806, emissive: 0xff8a3a, emissiveIntensity: 0.35, roughness: 1 });
  function ventana(hx, hy, hw, hh, grosor, matMarco) {
    var g = new T.Group();
    g.add(marco(hx, hy, hw, hh, grosor + 0.04, matMarco));
    var fondo = new T.Mesh(new T.PlaneGeometry(hw, hh), matInterior);
    fondo.position.set(hx, hy + hh / 2, -grosor * 0.3);
    g.add(fondo);
    for (var i = 1; i < 3; i++) g.add(en(caja(0.04, hh, 0.04, matMarco), hx - hw / 2 + i * hw / 3, hy + hh / 2, 0));
    return g;
  }

  /* =========================================================
     BASE · nuestro objetivo (se arma y sube de nivel)
     ========================================================= */
  function base(e) {
    var cam = e.camara, S = e.escena;
    cam.fov = 30; cam.position.set(7.4, 5.6, 9.2); cam.lookAt(0, 1.75, 0); cam.updateProjectionMatrix();
    S.add(new T.HemisphereLight(0xfff4e6, 0x2a2430, 0.75));
    var sol = new T.DirectionalLight(0xffffff, 1.5); sol.position.set(5, 8, 6); S.add(sol);
    var la = new T.PointLight(AZUL, 1.1, 14); la.position.set(-4.5, 3, 3); S.add(la);
    var lm = new T.PointLight(MAGENTA, 0.9, 14); lm.position.set(4, 2, -4); S.add(lm);

    var chip = e.el.querySelector("[data-chip]");
    var niveles = [
      { nombre: "Madera", muro: texMadera(false), esquina: texMadera(true), metal: 0.05, rugoso: 0.85 },
      { nombre: "Piedra", muro: texPiedra(), esquina: texBloques(), metal: 0.05, rugoso: 0.92 },
      { nombre: "Metal", muro: texChapa(), esquina: texBlindado(), metal: 0.55, rugoso: 0.55 },
      { nombre: "Blindado", muro: texBlindado(), esquina: texBlindado(), metal: 0.75, rugoso: 0.4 }
    ];
    var matMuro = std(0xffffff, 0.05, 0.85, { map: niveles[0].muro });
    var matEsquina = std(0xffffff, 0.05, 0.85, { map: niveles[0].esquina });
    var piso = texPiso(), piedra = texPiedra();
    var matPiso = std(0xffffff, 0.05, 0.9, { map: piso });
    var matCimientoLado = std(0xdedad2, 0.05, 0.95, { map: piedra });
    var matMarco = std(0xa27a4c, 0.05, 0.8);
    var matPuerta = std(0xffffff, 0.6, 0.5, { map: texPuertaChapa() });

    var mundo = new T.Group(); S.add(mundo);
    mundo.add(suelo(3.6, VIOLETA));
    var sb = sombra(5, 5); sb.position.y = 0.01; mundo.add(sb);
    var casa = new T.Group(); mundo.add(casa);

    var piezas = [];
    function pieza(obj, x, y, z, inicio, rotY) {
      var g = new T.Group(); g.add(obj); g.position.set(x, y, z); g.rotation.y = rotY || 0; g.visible = false;
      casa.add(g);
      piezas.push({ g: g, y: y, inicio: inicio });
      return g;
    }
    function pilares(y0, alto, zs, inicio) {
      var g = new T.Group();
      [-1.5, 1.5].forEach(function (x) { zs.forEach(function (z) { g.add(en(cajaUV(0.34, alto, 0.34, matEsquina, 1.2), x, alto / 2, z)); }); });
      return pieza(g, 0, y0, 0, inicio);
    }

    var G = 0.16, H = 1.7, y0 = 0.5;
    // Cimiento (laterales de piedra, arriba losas)
    pieza(cajaUV(3.3, 0.5, 3.3, [matCimientoLado, matCimientoLado, matPiso, matCimientoLado, matCimientoLado, matCimientoLado]), 0, 0.25, 0, 0);

    // Planta baja
    pieza(cajaUV(3, H, G, matMuro), 0, y0 + H / 2, -1.42, 0.07);
    pieza(cajaUV(3, H, G, matMuro), -1.42, y0 + H / 2, 0, 0.12, Math.PI / 2);
    var ladoV = new T.Group();
    ladoV.add(muroHueco(3, H, G, 0, 0.6, 1.1, 0.65, matMuro), ventana(0, 0.6, 1.1, 0.65, G, matMarco));
    pieza(ladoV, 1.42, y0, 0, 0.17, Math.PI / 2);

    var frente = new T.Group(), DX = 0.45, DW = 0.95, DH = 1.3;
    frente.add(muroHueco(3, H, G, DX, 0, DW, DH, matMuro), marco(DX, 0, DW, DH, G + 0.06, matMarco));
    pieza(frente, 0, y0, 1.42, 0.22);
    pilares(y0, H, [-1.5, 1.5], 0.28);
    pieza(cajaUV(3.3, G, 3.3, matPiso), 0, y0 + H + G / 2, 0, 0.36);

    // Segundo piso (mitad trasera)
    var y1 = y0 + H + G, H2 = 1.35, zF = 0.1, prof = 1.6, zc = -1.5 + prof / 2;
    pieza(cajaUV(3, H2, G, matMuro), 0, y1 + H2 / 2, -1.42, 0.44);
    var lados2 = new T.Group();
    lados2.add(en(cajaUV(G, H2, prof, matMuro), -1.42, 0, 0), en(cajaUV(G, H2, prof, matMuro), 1.42, 0, 0));
    pieza(lados2, 0, y1 + H2 / 2, zc, 0.5);
    var frente2 = new T.Group();
    frente2.add(muroHueco(3, H2, G, -0.55, 0.45, 0.9, 0.55, matMuro), ventana(-0.55, 0.45, 0.9, 0.55, G, matMarco));
    var p2 = pieza(frente2, 0, y1, zF - G / 2, 0.56);
    pilares(y1, H2, [-1.5, zF], 0.62);
    pieza(cajaUV(3.3, G, prof + 0.3, matPiso), 0, y1 + H2 + G / 2, zc, 0.7);

    // Cartel con el logo al costado del segundo piso
    var logo = cargador.load("img/logo.png", repintarTodo);
    logo.encoding = T.sRGBEncoding;
    var cartel = new T.Mesh(new T.PlaneGeometry(0.75, 0.75), new T.MeshBasicMaterial({ map: logo, transparent: true, toneMapped: false }));
    cartel.position.set(0.75, 0.72, G / 2 + 0.005);
    p2.children[0].add(cartel);

    // Puerta de chapa: bisagra a la derecha, candado a la izquierda
    var bisagra = new T.Group(); bisagra.position.set(DX + DW / 2 - 0.07, y0, 1.47);
    var hoja = caja(DW - 0.14, DH - 0.07, 0.05, matPuerta); hoja.position.set(-(DW - 0.14) / 2, (DH - 0.07) / 2, 0);
    var candado = caja(0.1, 0.18, 0.05, std(0xffffff, 0.5, 0.5, { map: texCandado() }));
    candado.position.set(-(DW - 0.14) + 0.1, 0.62, 0.045);
    bisagra.add(hoja, candado); bisagra.visible = false; casa.add(bisagra);

    // Brasas que suben
    var nb = movil ? 30 : 55, pos = new Float32Array(nb * 3), semillas = [];
    for (var i = 0; i < nb; i++) {
      var a = Math.random() * 6.28, r = rnd(2.2, 3.4);
      semillas.push({ x: Math.cos(a) * r, z: Math.sin(a) * r, y: Math.random() * 4.5, v: rnd(0.25, 0.7) });
    }
    var geoB = new T.BufferGeometry(); geoB.setAttribute("position", new T.BufferAttribute(pos, 3));
    var brasas = new T.Points(geoB, new T.PointsMaterial({ color: FUEGO, size: 0.07, transparent: true, opacity: 0.9, blending: T.AdditiveBlending, depthWrite: false }));
    mundo.add(brasas);

    var nivelActual = -1, cambio = -10, textoChip = "";
    return function (t, ps) {
      var pb = cl((ps - 0.1) / 0.4, 0, 1);
      piezas.forEach(function (p) {
        var k = cl((pb - p.inicio) / 0.1, 0, 1);
        p.g.visible = k > 0;
        p.g.position.y = p.y + (1 - suave(k)) * 3.4;
      });
      var kp = cl((pb - 0.8) / 0.18, 0, 1);
      bisagra.visible = kp > 0;
      bisagra.rotation.y = 1.9 * (1 - suave(kp));

      var pu = cl((ps - 0.5) / 0.22, 0, 1);
      var nivel = Math.min(3, Math.floor(pu * 4));
      if (nivel !== nivelActual) {
        var n = niveles[nivel];
        matMuro.map = n.muro; matMuro.metalness = n.metal; matMuro.roughness = n.rugoso; matMuro.needsUpdate = true;
        matEsquina.map = n.esquina; matEsquina.metalness = n.metal; matEsquina.roughness = n.rugoso; matEsquina.needsUpdate = true;
        if (nivelActual !== -1) cambio = t;
        nivelActual = nivel;
      }
      casa.scale.setScalar(1 + 0.04 * Math.max(0, 1 - (t - cambio) * 4));

      var texto = pb < 1 ? "Construyendo…" : "Nivel: " + niveles[nivel].nombre;
      if (chip && texto !== textoChip) { chip.textContent = texto; chip.dataset.nivel = pb < 1 ? "obra" : String(nivel); textoChip = texto; }

      for (var i = 0; i < nb; i++) {
        var s = semillas[i];
        pos[i * 3] = s.x + Math.sin(t + i) * 0.15;
        pos[i * 3 + 1] = (s.y + t * s.v) % 4.5;
        pos[i * 3 + 2] = s.z;
      }
      geoB.attributes.position.needsUpdate = true;

      mundo.rotation.y = -0.75 + ps * 1.1 + smx * 0.35;
      mundo.rotation.x = smy * 0.06;
    };
  }

  /* =========================================================
     PUERTA · horarios (LED según el estado de las raids)
     ========================================================= */
  function puerta(e) {
    var cam = e.camara, S = e.escena;
    cam.fov = 30; cam.position.set(0, 1.7, 9); cam.lookAt(0, 1.4, 0); cam.updateProjectionMatrix();
    S.add(new T.HemisphereLight(0xfff4e6, 0x221f2a, 0.75));
    var sol = new T.DirectionalLight(0xffffff, 1.4); sol.position.set(3, 6, 7); S.add(sol);
    var la = new T.PointLight(AZUL, 1.2, 12); la.position.set(-3.5, 2, 2.5); S.add(la);
    var lm = new T.PointLight(MAGENTA, 1.0, 12); lm.position.set(3.5, 2.5, 2.5); S.add(lm);

    var mundo = new T.Group(); S.add(mundo);
    mundo.add(suelo(2.9, AZUL));
    var sb = sombra(5, 2); sb.position.y = 0.01; mundo.add(sb);

    var matMuro = std(0xffffff, 0.05, 0.92, { map: texPiedra() });
    var matEsq = std(0xffffff, 0.05, 0.92, { map: texBloques() });
    var matMarco = std(0xa27a4c, 0.05, 0.8);
    var W = 3.6, H = 3, HW = 1.1, HH = 2.2, G = 0.3;
    mundo.add(muroHueco(W, H, G, 0, 0, HW, HH, matMuro));
    mundo.add(en(cajaUV(0.42, H, 0.42, matEsq, 1.2), -W / 2, H / 2, 0));
    mundo.add(en(cajaUV(0.42, H, 0.42, matEsq, 1.2), W / 2, H / 2, 0));
    mundo.add(en(caja(W + 0.5, 0.1, G + 0.14, std(0xb3ab9c, 0.05, 0.9)), 0, H + 0.05, 0));
    mundo.add(marco(0, 0, HW, HH, G + 0.08, matMarco));
    mundo.add(en(caja(W + 0.5, 0.03, 0.04, neon(VIOLETA, 2.2)), 0, H + 0.115, 0.22));

    // Hoja: bisagra a la derecha, candado del lado izquierdo (como en el juego)
    var DW = HW - 0.14, DH = HH - 0.07;
    var bisagra = new T.Group(); bisagra.position.set(HW / 2 - 0.07, 0, 0.02);
    var hoja = caja(DW, DH, 0.08, std(0xffffff, 0.6, 0.5, { map: texPuertaChapa() }));
    hoja.position.set(-DW / 2, DH / 2, 0);
    bisagra.add(hoja);
    var candado = caja(0.16, 0.3, 0.07, std(0xffffff, 0.5, 0.5, { map: texCandado() }));
    candado.position.set(-DW + 0.15, 1.1, 0.075);
    var matLed = new T.MeshBasicMaterial({ color: 0x22ff88, toneMapped: false });
    var led = new T.Mesh(new T.SphereGeometry(0.025, 12, 8), matLed);
    led.position.set(-DW + 0.15, 1.29, 0.1);
    var brillo = new T.PointLight(0x22ff88, 0.8, 1.8); brillo.position.set(-DW + 0.15, 1.29, 0.35);
    bisagra.add(candado, led, brillo);
    mundo.add(bisagra);

    var estadoEl = document.getElementById("estado-raids");
    var raids = false, ultimaLectura = -1, angulo = 0;
    var verde = new T.Color(0x22ff88), rojo = new T.Color(0xff2a3a);

    return function (t, ps) {
      if (t - ultimaLectura > 0.5 || ultimaLectura < 0) {
        raids = !!estadoEl && /ON/.test(estadoEl.textContent);
        ultimaLectura = t;
      }
      var objetivo = raids ? 0.32 + Math.sin(t * 9) * 0.02 : 0;
      angulo += (objetivo - angulo) * 0.08;
      bisagra.rotation.y = reducir ? (raids ? 0.32 : 0) : angulo;

      var c = raids ? rojo : verde;
      var parpadeo = raids ? 0.55 + 0.45 * Math.abs(Math.sin(t * 4)) : 1;
      matLed.color.copy(c).multiplyScalar(parpadeo);
      brillo.color.copy(c); brillo.intensity = 0.8 * parpadeo;

      mundo.rotation.y = (ps - 0.5) * -1.1 + smx * 0.3;
      mundo.position.y = (0.5 - ps) * 0.4;
    };
  }

  /* =========================================================
     AIRDROP · cómo unirse
     ========================================================= */
  function airdrop(e) {
    var cam = e.camara, S = e.escena;
    cam.fov = 34; cam.position.set(0, 2.4, 10.5); cam.lookAt(0, 2.1, 0); cam.updateProjectionMatrix();
    S.add(new T.HemisphereLight(0xffffff, 0x221f2a, 0.6));
    var luz = new T.DirectionalLight(0xffffff, 1.25); luz.position.set(3, 7, 6); S.add(luz);
    var la = new T.PointLight(AZUL, 2.2, 14); la.position.set(-4, 3, 3); S.add(la);
    var lm = new T.PointLight(MAGENTA, 2.6, 10); lm.position.set(1.6, 1, 1.5); S.add(lm);

    var mundo = new T.Group(); S.add(mundo);
    mundo.add(suelo(3.4, MAGENTA));
    var sb = sombra(2.6, 2); sb.position.y = 0.01; mundo.add(sb);

    var texCaja = tex(512, 360, function (g, w, h) {
      g.fillStyle = "#1b2233"; g.fillRect(0, 0, w, h);
      g.strokeStyle = "#33415f"; g.lineWidth = 22; g.strokeRect(11, 11, w - 22, h - 22);
      g.strokeStyle = "#2a3550"; g.lineWidth = 14;
      g.beginPath(); g.moveTo(22, 22); g.lineTo(w - 22, h - 22); g.moveTo(w - 22, 22); g.lineTo(22, h - 22); g.stroke();
      g.fillStyle = "rgba(27,34,51,.92)"; g.fillRect(60, h / 2 - 52, w - 120, 104);
      var gr = g.createLinearGradient(60, 0, w - 60, 0);
      gr.addColorStop(0, "#4d9bff"); gr.addColorStop(0.5, "#9b5cff"); gr.addColorStop(1, "#e35cf5");
      g.fillStyle = gr; g.fillRect(60, h / 2 + 40, w - 120, 10);
      g.fillStyle = "#eef1f6"; g.font = "800 72px 'Barlow Condensed', Inter, sans-serif"; g.textAlign = "center";
      g.fillText("TRUSTME", w / 2, h / 2 + 26);
    });
    var caida = new T.Group(); mundo.add(caida);
    caida.add(caja(1.3, 0.9, 0.9, std(0xffffff, 0.55, 0.5, { map: texCaja })));

    var texTela = tex(512, 64, function (g, w, h) {
      var cols = ["#7a2cff", "#eef1f6", "#d65cf5", "#eef1f6"];
      for (var i = 0; i < 16; i++) { g.fillStyle = cols[i % 4]; g.fillRect(i * w / 16, 0, w / 16 + 1, h); }
    });
    var paraca = new T.Group(); paraca.position.y = 1.6; caida.add(paraca);
    var matTela = std(0xffffff, 0, 0.8, { map: texTela, side: T.DoubleSide, transparent: true });
    paraca.add(new T.Mesh(new T.SphereGeometry(1.7, 32, 10, 0, Math.PI * 2, 0, Math.PI * 0.36), matTela));
    var rimY = 1.7 * Math.cos(Math.PI * 0.36), rimR = 1.7 * Math.sin(Math.PI * 0.36);
    var pts = [], esquinas = [[-0.6, 0.4], [0.6, 0.4], [0.6, -0.4], [-0.6, -0.4]];
    for (var i = 0; i < 8; i++) {
      var a = i / 8 * Math.PI * 2, esq = esquinas[Math.floor(i / 2)];
      pts.push(Math.cos(a) * rimR, rimY, Math.sin(a) * rimR, esq[0], 0.45 - 1.6, esq[1]);
    }
    var geoC = new T.BufferGeometry(); geoC.setAttribute("position", new T.Float32BufferAttribute(pts, 3));
    var matCuerdas = new T.LineBasicMaterial({ color: 0xcfd3dc, transparent: true, opacity: 0.85 });
    paraca.add(new T.LineSegments(geoC, matCuerdas));

    var bote = new T.Mesh(new T.CylinderGeometry(0.08, 0.08, 0.26, 16), std(0x3a3d45, 0.7, 0.4));
    bote.position.set(1.35, 0.13, 0.7); mundo.add(bote);
    var humo = [], nh = movil ? 22 : 36, cH1 = new T.Color(MAGENTA), cH2 = new T.Color(VIOLETA);
    for (var j = 0; j < nh; j++) {
      var sp = new T.Sprite(new T.SpriteMaterial({ map: texHumo, color: cH1.clone().lerp(cH2, Math.random()), transparent: true, depthWrite: false }));
      sp.userData.f = j / nh;
      mundo.add(sp); humo.push(sp);
    }

    return function (t, ps) {
      var k = suave((ps - 0.12) / 0.45);
      var d = suave((ps - 0.6) / 0.2);
      caida.position.y = 0.45 + (1 - k) * 6.5;
      caida.rotation.z = Math.sin(t * 1.3) * 0.12 * (1 - k);
      caida.rotation.y = t * 0.3 * (1 - k) + (1 - k) * 0.6;

      paraca.scale.set(1 + d * 0.2, 1 - d * 0.8, 1 + d * 0.2);
      paraca.position.set(d * 1.6, 1.6 - d * 1.3, 0);
      paraca.rotation.z = -d * 1.1;
      paraca.visible = d < 0.99;
      matTela.opacity = 1 - d;
      matCuerdas.opacity = 0.85 * (1 - d);

      sb.scale.setScalar(0.5 + 0.5 * k);
      sb.material.opacity = 0.25 + 0.75 * k;

      humo.forEach(function (sp, i) {
        var vida = reducir ? sp.userData.f : (t * 0.22 + sp.userData.f) % 1;
        sp.position.set(1.35 + Math.sin(i * 7.3) * 0.25 * vida + vida * 0.9, 0.3 + vida * 4.2, 0.7 + Math.cos(i * 3.1) * 0.25 * vida);
        sp.scale.setScalar(0.35 + vida * 1.7);
        sp.material.opacity = (1 - vida) * 0.5;
      });

      mundo.rotation.y = smx * 0.4 + (ps - 0.5) * 0.6;
    };
  }

  /* ---------- Arranque ---------- */
  var fabricas = {
    items: flotantes(ITEMS_INICIO, { escritorio: 16, movil: 10, derecha: 0.5, centro: 0.32 }),
    base: base,
    puerta: puerta,
    airdrop: airdrop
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
