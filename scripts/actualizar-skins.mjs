// =========================================================
// TrustMe · Actualizar el catálogo de skins
//
// Uso (desde la carpeta del sitio):
//   node scripts/actualizar-skins.mjs
//
// Lee data/skins-lista.json (la lista que mantienes a mano), consulta la
// API pública de Steam (no necesita API key) y genera:
//   - data/skins.json              → lo que lee la tienda (tienda.html)
//   - servidor/comandos-skins.txt  → comandos para pegar en el chat del juego
//   - servidor/skins-config.json   → bloque "Skins" para oxide/config/Skins.json
//
// Validaciones:
//   - Que la skin exista y sea pública en Steam (si no, se deja fuera).
//   - Que las etiquetas del Workshop coincidan con "item"/"shortname"
//     (si no, solo avisa en amarillo; la skin se publica igual).
//   - Que no sea una skin oficial del Mercado de Steam: si su título aparece
//     igual o muy parecido en el Mercado, NO se publica hasta revisarla.
//     Cuando ya la revisaste y es válida, pon "revisada": true en su entrada
//     de skins-lista.json y vuelve a correr el script: las skins revisadas
//     no se consultan en el Mercado.
//
// Requiere Node 18 o superior (usa fetch nativo). Sin dependencias.
// =========================================================

import { readFile, writeFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RUTA_LISTA = path.join(RAIZ, "data", "skins-lista.json");
const RUTA_SKINS = path.join(RAIZ, "data", "skins.json");
const RUTA_COMANDOS = path.join(RAIZ, "servidor", "comandos-skins.txt");
const RUTA_CONFIG = path.join(RAIZ, "servidor", "skins-config.json");

const API_DETALLES = "https://api.steampowered.com/ISteamRemoteStorage/GetPublishedFileDetails/v1/";
const CATEGORIAS = ["armas", "vestimenta", "construccion", "accesorios"];
const LOTE = 50; // cuántas skins se piden a Steam por consulta

const PAUSA_MERCADO_MS = 1500; // espera entre consultas al Mercado para no ser bloqueado
const MERCADO_JSON = "https://steamcommunity.com/market/search/render/?appid=252490&norender=1&count=10&query=";
const MERCADO_HTML = "https://steamcommunity.com/market/search?appid=252490&q=";
const AGENTE = "Mozilla/5.0 (compatible; actualizar-skins)";

// Etiqueta del Workshop de Rust que corresponde a cada shortname.
// Si un shortname no está aquí, se compara la etiqueta con el nombre del ítem.
const ETIQUETAS_WORKSHOP = {
  "rifle.ak": ["AK47"],
  "smg.thompson": ["Thompson"],
  "smg.mp5": ["MP5"],
  "smg.2": ["Custom SMG"],
  "hmlmg": ["HMLMG"],
  "rifle.bolt": ["Bolt Rifle"],
  "rifle.semiauto": ["Semi-Automatic Rifle"],
  "rifle.lr300": ["LR300"],
  "rifle.l96": ["L96"],
  "rifle.m39": ["M39"],
  "lmg.m249": ["M249"],
  "pistol.semiauto": ["Semi-Automatic Pistol"],
  "pistol.python": ["Python"],
  "pistol.revolver": ["Revolver"],
  "pistol.m92": ["M92"],
  "shotgun.pump": ["Pump Shotgun"],
  "shotgun.double": ["Double Barrel Shotgun"],
  "shotgun.waterpipe": ["Waterpipe Shotgun"],
  "bow.hunting": ["Bow"],
  "crossbow": ["Crossbow"],
  "rocket.launcher": ["Rocket Launcher"],
  // Construcción
  "door.hinged.wood": ["Wooden Door"],
  "door.hinged.metal": ["Sheet Metal Door"],
  "door.hinged.toptier": ["Armored Door"],
  "door.double.hinged.wood": ["Wooden Double Door"],
  "door.double.hinged.metal": ["Sheet Metal Double Door"],
  "door.double.hinged.toptier": ["Armored Double Door"],
  "wall.frame.garagedoor": ["Garage Door"],
  "sleepingbag": ["Sleeping Bag"],
  "box.wooden.large": ["Large Wood Box"],
  "box.wooden": ["Wood Storage Box"],
  // Accesorios
  "rock": ["Rock"],
  // Vestimenta
  "metal.facemask": ["Metal Facemask"],
  "metal.plate.torso": ["Metal Chest Plate"],
  "hoodie": ["Hoodie"],
  "pants": ["Pants"],
  "shoes.boots": ["Work Boots", "Boots"],
  "coffeecan.helmet": ["Coffee Can Helmet"],
  "roadsign.jacket": ["Roadsign Vest", "Roadsign Jacket"],
  "roadsign.kilt": ["Roadsign Pants"],
  "roadsign.gloves": ["Roadsign Gloves"],
  "jacket.snow": ["Snow Jacket"],
  "mask.balaclava": ["Balaclava"],
  "tactical.gloves": ["Tactical Gloves"]
};

// Palabras en el título que suelen indicar un ítem oficial (Twitch Drops, DLC)
const PALABRAS_OFICIAL = /\b(twitch|drops?|dlc)\b/i;
// Etiquetas del Workshop que no dicen de qué ítem es la skin
const ETIQUETAS_GENERICAS = new Set(["skin", "version1", "version2", "version3"]);

// Palabras que solo nombran el arma o el tipo de skin; se quitan para comparar
// el "nombre de fantasía" (por ejemplo "Cherry Blossom AK47" → "cherry blossom").
const PALABRAS_RELLENO = new Set([
  "ak", "ak47", "47", "thompson", "tommy", "mp5", "mp5a4", "hmlmg", "hmlgm", "lmg", "bolt", "rifle", "sar", "semi",
  "auto", "automatic", "semiauto", "skin", "v", "v1", "v2", "v3", "cut", "sight", "sights", "transparent",
  "transparency", "camo", "modified", "ads", "optimized", "the", "of", "a", "edition", "glow", "python",
  "door", "armored", "garage", "sleeping", "bag", "box", "large", "wood", "wooden", "rock"
]);

// ---------- Utilidades ----------
const verde = (t) => `\x1b[32m${t}\x1b[0m`;
const amarillo = (t) => `\x1b[33m${t}\x1b[0m`;
const rojo = (t) => `\x1b[31m${t}\x1b[0m`;
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

function salirConError(mensaje) {
  console.error(rojo("✖ " + mensaje));
  process.exit(1);
}

function decodificarEntidades(texto) {
  return texto
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&");
}

// Colapsa saltos de línea y espacios raros de los títulos de Steam
function limpiarTitulo(texto) {
  return String(texto || "").replace(/\s+/g, " ").trim();
}

// "Rifle semiautomático" → "rifle semiautomatico" (sin tildes ni símbolos)
function normalizar(texto) {
  return String(texto || "")
    .normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}
const compacto = (t) => normalizar(t).replace(/ /g, "");
const nucleo = (t) => normalizar(t).split(" ").filter((p) => p && !PALABRAS_RELLENO.has(p)).join("");

// Similitud 0..1 basada en la distancia de Levenshtein
function similitud(a, b) {
  if (!a.length && !b.length) return 1;
  const fila = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let previo = fila[0];
    fila[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const temp = fila[j];
      fila[j] = Math.min(fila[j] + 1, fila[j - 1] + 1, previo + (a[i - 1] === b[j - 1] ? 0 : 1));
      previo = temp;
    }
  }
  return 1 - fila[b.length] / Math.max(a.length, b.length);
}

// ---------- 1) Leer y validar la lista ----------
async function leerLista() {
  let lista;
  try {
    lista = JSON.parse(await readFile(RUTA_LISTA, "utf8"));
  } catch (e) {
    salirConError(`No se pudo leer ${path.relative(RAIZ, RUTA_LISTA)}: ${e.message}`);
  }
  if (!Array.isArray(lista)) salirConError("skins-lista.json debe ser una lista [ ... ].");

  const vistos = new Set();
  const validas = [];
  const invalidas = [];
  lista.forEach((s, i) => {
    const donde = `Entrada ${i + 1}`;
    const id = String(s?.id ?? "").trim();
    const omitir = (motivo) => {
      console.warn(amarillo(`⚠ ${donde}${/^\d+$/.test(id) ? ` (${id})` : ""}: ${motivo}. Se omite.`));
      invalidas.push({ s: { id: id || "?", item: s?.item ?? "?" }, motivo: `${donde}: ${motivo}` });
    };
    if (!/^\d+$/.test(id)) return omitir(`"id" inválido (${s?.id})`);
    if (vistos.has(id)) return omitir(`el ID está repetido`);
    if (!CATEGORIAS.includes(s.categoria)) return omitir(`categoría "${s.categoria}" inválida. Usa: ${CATEGORIAS.join(", ")}`);
    if (!s.item || !s.shortname) return omitir(`faltan "item" o "shortname"`);
    vistos.add(id);
    validas.push({
      id,
      categoria: s.categoria,
      item: String(s.item).trim(),
      shortname: String(s.shortname).trim(),
      exclusiva: s.exclusiva === true,
      revisada: s.revisada === true,
      shortnamePorConfirmar: s.shortnamePorConfirmar === true
    });
  });
  return { validas, invalidas, total: lista.length };
}

// ---------- 2) Consultar Steam ----------
async function pedirDetalles(ids) {
  const cuerpo = new URLSearchParams();
  cuerpo.set("itemcount", String(ids.length));
  ids.forEach((id, i) => cuerpo.set(`publishedfileids[${i}]`, id));

  const respuesta = await fetch(API_DETALLES, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: cuerpo
  });
  if (!respuesta.ok) throw new Error(`Steam respondió ${respuesta.status} ${respuesta.statusText}`);
  const datos = await respuesta.json();
  return datos?.response?.publishedfiledetails ?? [];
}

// Nombre de perfil desde el XML público del perfil (sin API key)
async function nombreCreador(steamId) {
  try {
    const r = await fetch(`https://steamcommunity.com/profiles/${steamId}/?xml=1`);
    if (!r.ok) return null;
    const xml = await r.text();
    const m = /<steamID>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/steamID>/.exec(xml);
    const nombre = m && decodificarEntidades(m[1].trim());
    return nombre || null;
  } catch {
    return null;
  }
}

// ---------- 3) ¿El ítem del Workshop coincide con el de la lista? ----------
function revisarItem(s, d) {
  const tags = (d.tags || []).map((t) => String(t.tag || "").trim()).filter(Boolean);
  const especificas = tags.filter((t) => !ETIQUETAS_GENERICAS.has(t.toLowerCase()));
  if (!especificas.length) return { ok: true, nota: "Steam no indica de qué ítem es (sin etiqueta)", tags };

  const esperadas = (ETIQUETAS_WORKSHOP[s.shortname] || []).map(compacto);
  const nombre = compacto(s.item);
  const corto = compacto(s.shortname.split(".").pop());
  const ok = especificas.some((t) => {
    const c = compacto(t);
    if (esperadas.length) return esperadas.includes(c);
    return c === nombre || c === corto || nombre.includes(c) || c.includes(nombre);
  });
  return { ok, tags: especificas };
}

// ---------- 4) ¿Es una skin oficial del Mercado de Steam? ----------
function pareceIgual(tituloWorkshop, nombreMercado) {
  const a = compacto(tituloWorkshop);
  const b = compacto(nombreMercado);
  if (!a || !b) return false;
  if (a === b || similitud(a, b) >= 0.8) return true;
  const na = nucleo(tituloWorkshop);
  const nb = nucleo(nombreMercado);
  return na.length >= 4 && nb.length >= 4 && (na === nb || similitud(na, nb) >= 0.85);
}

// Steam pasó el Mercado a una app nueva y el buscador JSON (search/render)
// ahora responde 404. Si pasa, se lee la página normal de búsqueda, que trae
// los resultados incrustados en el HTML.
let usarHtml = false;

// Si Steam responde 429 (demasiadas consultas), espera y reintenta unas veces.
// Si sigue bloqueando, no se le vuelve a consultar en esta corrida.
const ESPERAS_429_S = [15];
let mercadoBloqueado = false;

async function buscarEnMercado(titulo) {
  if (mercadoBloqueado) throw new Error("el Mercado bloqueó las consultas (429) en esta corrida; no se consultó");
  for (let intento = 0; ; intento++) {
    try {
      return await consultarMercado(titulo);
    } catch (e) {
      if (e.status === 429 && intento >= ESPERAS_429_S.length) {
        mercadoBloqueado = true;
        console.warn(rojo("✖ El Mercado de Steam sigue bloqueando (429). Se deja de consultar en esta corrida; vuelve a correr el script más tarde."));
      }
      if (e.status !== 429 || intento >= ESPERAS_429_S.length) throw e;
      const s = ESPERAS_429_S[intento];
      console.log(amarillo(`  ℹ El Mercado pidió esperar (429). Reintento en ${s} s…`));
      await esperar(s * 1000);
    }
  }
}

function errorMercado(status) {
  const e = new Error(`el Mercado respondió ${status}`);
  e.status = status;
  return e;
}

async function consultarMercado(titulo) {
  const consulta = encodeURIComponent(titulo);
  if (!usarHtml) {
    const r = await fetch(MERCADO_JSON + consulta, { headers: { "User-Agent": AGENTE, Accept: "application/json" } });
    if (r.status !== 404) {
      if (!r.ok) throw errorMercado(r.status);
      const datos = await r.json();
      if (!datos || datos.success === false || !Array.isArray(datos.results)) throw new Error("respuesta inesperada del Mercado");
      return datos.results.map((x) => x.hash_name || x.name).filter(Boolean);
    }
    usarHtml = true;
    console.log(amarillo("  ℹ El buscador JSON del Mercado respondió 404; se usa la página de búsqueda del Mercado."));
    await esperar(PAUSA_MERCADO_MS);
  }

  const r = await fetch(MERCADO_HTML + consulta, { headers: { "User-Agent": AGENTE } });
  if (!r.ok) throw errorMercado(r.status);
  const html = await r.text();
  // Los datos vienen como JSON escapado dentro de un texto: \"strHash\":\"Nombre\",
  if (!/total_count\\":\d+/.test(html)) throw new Error("la página del Mercado no trajo resultados (¿bloqueo o cambio de formato?)");
  const nombres = [];
  for (const m of html.matchAll(/\\"strHash\\":\\"(.*?)\\",/g)) {
    let nombre = m[1];
    try {
      nombre = JSON.parse(`"${JSON.parse(`"${nombre}"`)}"`);
    } catch {
      nombre = nombre.replace(/\\+"/g, '"');
    }
    nombres.push(nombre);
  }
  return nombres;
}

// ---------- Principal ----------
async function main() {
  const { validas: lista, invalidas, total } = await leerLista();
  if (!lista.length) salirConError("La lista no tiene skins válidas.");
  console.log(`Consultando ${lista.length} skin(s) en Steam…`);

  const detalles = new Map();
  for (let i = 0; i < lista.length; i += LOTE) {
    const ids = lista.slice(i, i + LOTE).map((s) => s.id);
    let res;
    try {
      res = await pedirDetalles(ids);
    } catch (e) {
      salirConError(`No se pudo consultar Steam: ${e.message}. No se cambió ningún archivo.`);
    }
    res.forEach((d) => detalles.set(String(d.publishedfileid), d));
  }

  // Nombres de los creadores (uno por creador, en paralelo)
  const creadores = new Map();
  const idsCreadores = [...new Set([...detalles.values()].filter((d) => d.result === 1).map((d) => String(d.creator)))];
  await Promise.all(idsCreadores.map(async (id) => creadores.set(id, await nombreCreador(id))));

  const descartadas = [...invalidas]; // { s, motivo, tipo? }  tipo: "oficial" | "shortname"
  const advertencias = []; // { s, motivo }
  const titulos = new Map();
  const candidatas = [];

  for (const s of lista) {
    const d = detalles.get(s.id);
    if (!d || d.result !== 1) {
      const motivo = `ya no existe o no es pública en Steam (result ${d?.result ?? "?"})`;
      console.warn(amarillo(`⚠ La skin ${s.id} (${s.item}) ${motivo}. Se deja fuera.`));
      descartadas.push({ s, motivo });
      continue;
    }
    const titulo = limpiarTitulo(d.title) || `Skin ${s.id}`;
    titulos.set(s.id, titulo);

    if (s.shortnamePorConfirmar) {
      const etiquetas = (d.tags || []).map((t) => t.tag).filter((t) => !ETIQUETAS_GENERICAS.has(String(t).toLowerCase()));
      const motivo = `SHORTNAME POR CONFIRMAR (sugerido: ${s.shortname}; etiqueta de Steam: "${etiquetas.join(", ")}")`;
      console.warn(amarillo(`⚠ ${s.id} "${titulo}": ${motivo}. No se publica.`));
      descartadas.push({ s, motivo, tipo: "shortname" });
      continue;
    }

    if (!s.revisada && PALABRAS_OFICIAL.test(titulo)) {
      const motivo = `POSIBLE SKIN OFICIAL — el título menciona "${titulo.match(PALABRAS_OFICIAL)[0]}"`;
      console.warn(rojo(`✖ ${motivo}: ${s.id} "${titulo}". No se publica.`));
      descartadas.push({ s, motivo, tipo: "oficial" });
      continue;
    }

    const revision = revisarItem(s, d);
    if (!revision.ok) {
      const motivo = `ÍTEM NO COINCIDE: en Steam es "${revision.tags.join(", ")}", en la lista es ${s.item} (${s.shortname})`;
      console.warn(amarillo(`⚠ ${s.id} "${titulo}": ${motivo}. Se publica igual; revísala.`));
      advertencias.push({ s, motivo });
    } else if (revision.nota) {
      advertencias.push({ s, motivo: revision.nota });
    }

    const creadorId = String(d.creator);
    candidatas.push({
      s,
      titulo,
      skin: {
        id: s.id,
        nombre: titulo,
        imagen: d.preview_url || "",
        creador: creadores.get(creadorId) || creadorId,
        creadorId,
        creadorUrl: `https://steamcommunity.com/profiles/${creadorId}/myworkshopfiles/?appid=252490`,
        workshop: `https://steamcommunity.com/sharedfiles/filedetails/?id=${s.id}`,
        categoria: s.categoria,
        item: s.item,
        shortname: s.shortname,
        exclusiva: s.exclusiva
      }
    });
  }

  // Revisión contra el Mercado de Steam, una consulta cada ~1.5 s.
  // Las skins con "revisada": true ya se revisaron a mano: no se consultan.
  const porRevisar = candidatas.filter((c) => !c.s.revisada).length;
  const yaRevisadas = candidatas.length - porRevisar;
  console.log(
    `Revisando ${porRevisar} título(s) en el Mercado de Steam (≈${Math.ceil((porRevisar * PAUSA_MERCADO_MS) / 1000)} s)` +
    (yaRevisadas ? `; ${yaRevisadas} ya revisada(s) a mano se omiten.` : "…")
  );
  const skins = [];
  let consultadas = 0;
  for (const { s, titulo, skin } of candidatas) {
    if (s.revisada) {
      skins.push(skin);
      continue;
    }
    if (consultadas++ > 0 && !mercadoBloqueado) await esperar(PAUSA_MERCADO_MS);

    let nombres = [];
    try {
      nombres = await buscarEnMercado(titulo);
    } catch (e) {
      console.warn(amarillo(`⚠ ${s.id} "${titulo}": no se pudo consultar el Mercado (${e.message}). Se sigue sin esa revisión.`));
      advertencias.push({ s, motivo: `no se pudo revisar en el Mercado (${e.message})` });
    }

    const parecidas = nombres.filter((n) => pareceIgual(titulo, n));
    if (parecidas.length) {
      const enMercado = parecidas.map((n) => `"${n}"`).join(", ");
      console.warn(rojo(`✖ POSIBLE SKIN OFICIAL — revisar a mano: ${s.id} "${titulo}" ≈ Mercado: ${enMercado}. No se publica.`));
      descartadas.push({ s, motivo: `POSIBLE SKIN OFICIAL — revisar a mano (Mercado: ${enMercado})`, tipo: "oficial" });
      continue;
    }
    skins.push(skin);
  }

  await writeFile(RUTA_SKINS, JSON.stringify(skins, null, 2) + "\n", "utf8");

  // Solo comandos (sin comentarios) para pegar línea por línea sin errores
  const comandos = skins.map((s) => `/skin add ${s.shortname} ${s.id} skins.${s.id}`).join("\n") + "\n";
  await mkdir(path.dirname(RUTA_COMANDOS), { recursive: true });
  await writeFile(RUTA_COMANDOS, comandos, "utf8");

  // Bloque "Skins" del plugin Skins (misticos): solo el arreglo, con los IDs como números
  const config = skins.map((s) => ({ "Item Shortname": s.shortname, Permission: `skins.${s.id}`, Skins: [Number(s.id)] }));
  await writeFile(RUTA_CONFIG, JSON.stringify(config, null, 2) + "\n", "utf8");

  // ---------- Resumen ----------
  const etiqueta = (s) => `${s.id} ${titulos.has(s.id) ? `"${titulos.get(s.id)}" ` : ""}(${s.item})`;
  const contar = (clave) => skins.reduce((m, s) => m.set(s[clave], (m.get(s[clave]) || 0) + 1), new Map());
  const porCategoria = contar("categoria");

  console.log("\n================ RESUMEN ================");
  console.log(verde(`✔ Publicadas: ${skins.length} de ${total}`));
  console.log("  Por categoría:");
  for (const cat of CATEGORIAS) console.log(`    ${cat.padEnd(14)}${porCategoria.get(cat) || 0}`);
  console.log("  Por ítem:");
  for (const [item, n] of contar("item")) console.log(`    ${item.padEnd(24)}${n}`);

  const grupo = (nombre, lista, color) => {
    console.log((lista.length ? color : verde)(`\n${nombre}: ${lista.length}`));
    for (const { s, motivo } of lista) console.log(color(`    ${etiqueta(s)} → ${motivo}`));
  };
  grupo("Posibles skins oficiales (no publicadas)", descartadas.filter((x) => x.tipo === "oficial"), rojo);
  grupo("Shortname por confirmar (no publicadas)", descartadas.filter((x) => x.tipo === "shortname"), amarillo);
  grupo("Otras descartadas", descartadas.filter((x) => !x.tipo), rojo);

  console.log((advertencias.length ? amarillo : verde)(`\nCon advertencias: ${advertencias.length}`));
  for (const { s, motivo } of advertencias) console.log(amarillo(`    ${etiqueta(s)} → ${motivo}`));

  console.log("");
  console.log(verde("✔ data/skins.json, servidor/comandos-skins.txt y servidor/skins-config.json actualizados"));
}

main();
