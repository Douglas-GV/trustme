# TrustMe · Sitio web del servidor de Rust

Sitio estático (HTML, CSS y JS) del servidor **TrustMe | ESP | 2x | PvP | Max 4 | Clans ON | Noob Friendly**.
No necesita instalar nada ni "compilar": se sube tal cual a Netlify.

## Estructura

```
index.html        Página principal
donar.html        Donaciones (próximamente)
staff.html        Apartado de admins (contenido cifrado con contraseña)
404.html          Página de error
css/style.css     Estilos (los colores están arriba, en :root)
js/main.js        Navegación, animaciones, copiar, contadores, buscadores y reglas (acordeón y links #regla-N)
js/staff.js       Descifrado del apartado staff
img/              Logo, header y favicon
privado/          NO se sube a GitHub (contenido del staff en texto plano + herramienta de cifrado)
netlify.toml      Configuración de Netlify
robots.txt        Indica a Google que no indexe staff.html
```

---

## 1. Probar el sitio en tu PC

1. En VS Code, abre la pestaña **Extensiones** (`Ctrl + Shift + X`).
2. Busca e instala **Live Server** (de Ritwick Dey).
3. Abre `index.html`, clic derecho → **Open with Live Server**.
4. Se abre en el navegador (algo como `http://127.0.0.1:5500`). Cada vez que guardes, se recarga solo.

> Para ver cómo se ve en celular: en el navegador presiona `F12` y luego `Ctrl + Shift + M`.

---

## 2. Subir el proyecto a GitHub

1. Instala Git si no lo tienes: <https://git-scm.com/download/win> (deja todas las opciones por defecto).
2. Crea una cuenta en <https://github.com> si no tienes.
3. En GitHub: botón **New** (nuevo repositorio) → nombre, por ejemplo `trustme-web` → **no** marques "Add a README" → **Create repository**.
4. En VS Code abre la terminal (`Ctrl + ñ` o menú **Terminal → New Terminal**) y escribe, uno por uno:

```bash
git init
git add .
git commit -m "Primera versión del sitio de TrustMe"
git branch -M main
git remote add origin https://github.com/TU_USUARIO/trustme-web.git
git push -u origin main
```

Cambia `TU_USUARIO` por tu usuario de GitHub. La primera vez te pedirá iniciar sesión.

> La carpeta `privado/` **no se sube** (está en `.gitignore`). Compruébalo con `git status`: no debe aparecer.

**Para subir cambios después:**

```bash
git add .
git commit -m "Describe el cambio"
git push
```

---

## 3. Publicar en Netlify

1. Entra a <https://app.netlify.com> e inicia sesión **con tu cuenta de GitHub**.
2. **Add new site** → **Import an existing project** → **GitHub**.
3. Autoriza a Netlify y elige el repositorio `trustme-web`.
4. En la configuración:
   - **Branch to deploy:** `main`
   - **Build command:** déjalo **vacío**
   - **Publish directory:** `.`
5. **Deploy**. En un minuto tendrás un link tipo `https://nombre-raro.netlify.app`.
6. Para cambiar el nombre: **Site configuration → Change site name** (por ejemplo `trustme-rust` → `https://trustme-rust.netlify.app`).

Desde ahora, cada `git push` publica los cambios solo.

### Importante: arreglar la vista previa en Discord
En `index.html` y `donar.html` busca `https://TU-SITIO.netlify.app` y cámbialo por tu link real
(VS Code: `Ctrl + Shift + H` para reemplazar en todos los archivos). Así, al compartir el link en Discord
se verá el header de TrustMe.

---

## 4. Cambiar la contraseña del apartado Staff

El contenido de `staff.html` está **cifrado** (AES-GCM 256 + PBKDF2). Aunque el repositorio sea público,
sin la contraseña no se puede leer.

1. Edita los comandos en `privado/staff-contenido.html` (si quieres cambiar algo).
2. Abre `privado/cifrar-staff.html` en el navegador (doble clic o con Live Server).
3. Clic en **Cargar archivo** y elige `privado/staff-contenido.html`.
4. Escribe la contraseña nueva dos veces → **Cifrar** → **Probar descifrado** → **Copiar bloque**.
5. En `staff.html` busca `<script type="application/json" id="staff-cifrado">`, borra lo que hay
   entre esa etiqueta y `</script>`, y pega el bloque nuevo.
6. Prueba `staff.html` con Live Server y haz `git add .`, `git commit`, `git push`.

> Guarda la contraseña en un lugar seguro (por ejemplo, un gestor de contraseñas). Si la pierdes,
> solo tienes que generar un bloque nuevo con otra contraseña.

---

## 5. Poner el link en el botón "sitio web" del servidor de Rust

En la consola de Host Havoc (o en F1 siendo admin):

```
server.url "https://TU-SITIO.netlify.app"
server.writecfg
```

`server.writecfg` guarda el cambio para que no se pierda al reiniciar.

---

## 6. (Opcional) Dominio propio

1. Compra un dominio (Namecheap, Porkbun, Cloudflare, etc.).
2. En Netlify: **Domain management → Add a domain** y escribe tu dominio.
3. Netlify te dirá qué registros DNS poner en la página donde compraste el dominio
   (o te ofrece usar sus DNS). Sigue los pasos que muestra.
4. El certificado HTTPS se activa solo en unos minutos.
5. Luego actualiza `server.url` y los links `og:` del paso 3.

---

## Pendientes (TODO)

- **Donaciones** (`donar.html`): poner los links de PayPal / Ko-fi / SINPE Móvil cuando existan y revisar la nota de "no dan ventajas de juego".
- **Redes sociales** (footer de `index.html`): hay un bloque comentado listo para Instagram, TikTok y YouTube.
- **Link de Gravatar** (`diezai.link`): marcado "en construcción"; para quitarlo, borra ese `<li>` del footer.
- **Links `og:`**: cambiar `https://TU-SITIO.netlify.app` por el link real.
- **Header en alta resolución**: `img/header.png` mide 512×256; si tienes una versión más grande, reemplázala con el mismo nombre y el fondo del inicio se verá más nítido.
