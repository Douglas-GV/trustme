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

const API_DETALLES = "https://api.steampowered.com/ISteamRemoteStorage/GetPublishedFileDetails/v1/";
const CATEGORIAS = ["armas", "vestimenta", "construccion", "accesorios"];
const LOTE = 50; // cuántas skins se piden a Steam por consulta

// ---------- Utilidades ----------
const verde = (t) => `\x1b[32m${t}\x1b[0m`;
const amarillo = (t) => `\x1b[33m${t}\x1b[0m`;
const rojo = (t) => `\x1b[31m${t}\x1b[0m`;

function salirConError(mensaje) {
  console.error(rojo("✖ " + mensaje));
  process.exit(1);
}

function decodificarEntidades(texto) {
  return texto
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&");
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
  lista.forEach((s, i) => {
    const donde = `Entrada ${i + 1}`;
    const id = String(s?.id ?? "").trim();
    if (!/^\d+$/.test(id)) return console.warn(amarillo(`⚠ ${donde}: "id" inválido (${s?.id}). Se omite.`));
    if (vistos.has(id)) return console.warn(amarillo(`⚠ ${donde}: el ID ${id} está repetido. Se omite.`));
    if (!CATEGORIAS.includes(s.categoria)) {
      return console.warn(amarillo(`⚠ ${donde} (${id}): categoría "${s.categoria}" inválida. Usa: ${CATEGORIAS.join(", ")}. Se omite.`));
    }
    if (!s.item || !s.shortname) return console.warn(amarillo(`⚠ ${donde} (${id}): faltan "item" o "shortname". Se omite.`));
    vistos.add(id);
    validas.push({
      id,
      categoria: s.categoria,
      item: String(s.item).trim(),
      shortname: String(s.shortname).trim(),
      exclusiva: s.exclusiva === true
    });
  });
  return validas;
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

// ---------- Principal ----------
async function main() {
  const lista = await leerLista();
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

  const skins = [];
  for (const s of lista) {
    const d = detalles.get(s.id);
    if (!d || d.result !== 1) {
      console.warn(amarillo(`⚠ La skin ${s.id} (${s.item}) ya no existe o no es pública en Steam (result ${d?.result ?? "?"}). Se deja fuera.`));
      continue;
    }
    const creadorId = String(d.creator);
    skins.push({
      id: s.id,
      nombre: (d.title || `Skin ${s.id}`).trim(),
      imagen: d.preview_url || "",
      creador: creadores.get(creadorId) || creadorId,
      creadorId,
      creadorUrl: `https://steamcommunity.com/profiles/${creadorId}/myworkshopfiles/?appid=252490`,
      workshop: `https://steamcommunity.com/sharedfiles/filedetails/?id=${s.id}`,
      categoria: s.categoria,
      item: s.item,
      shortname: s.shortname,
      exclusiva: s.exclusiva
    });
  }

  await writeFile(RUTA_SKINS, JSON.stringify(skins, null, 2) + "\n", "utf8");

  // Solo comandos (sin comentarios) para pegar línea por línea sin errores
  const comandos = skins.map((s) => `/skin add ${s.shortname} ${s.id} skins.${s.id}`).join("\n") + "\n";
  await mkdir(path.dirname(RUTA_COMANDOS), { recursive: true });
  await writeFile(RUTA_COMANDOS, comandos, "utf8");

  const omitidas = lista.length - skins.length;
  console.log(verde(`✔ ${skins.length} skin(s) guardadas en data/skins.json`) + (omitidas ? amarillo(` (${omitidas} omitida(s))`) : ""));
  console.log(verde(`✔ Comandos en servidor/comandos-skins.txt`));
}

main();
