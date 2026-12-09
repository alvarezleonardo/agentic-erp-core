# Sitio de presentación

Página estática de `agentic-erp-core` para GitHub Pages: HTML y CSS a mano, un JavaScript mínimo y opcional (`app.js`, solo hace interactivos los dos botones de la tarjeta de ejemplo), sin build, sin dependencias y sin fuentes ni scripts de terceros.

- `index.html`: español. `en/index.html`: inglés. Se enlazan entre sí.
- `estilo.css`: estilos compartidos. `img/`: icono y la imagen social (`social.svg` es la fuente; `social.png` es lo que usan las metaetiquetas).
- El GIF de la demo no se copia acá: vive en `docs/demo/web.gif` y `armar.sh` lo suma al armar el sitio. Así no hay dos copias que se desactualicen cuando se vuelva a grabar.
- Todas las rutas internas son relativas, porque el sitio se sirve bajo `/agentic-erp-core/`. Las URL de Open Graph son absolutas, a `https://alvarezleonardo.github.io/agentic-erp-core/`.

## Verlo en local

```bash
sitio/armar.sh /tmp/sitio-agentic && python3 -m http.server 8080 --directory /tmp/sitio-agentic
```

Abrir `http://localhost:8080/` (español) o `http://localhost:8080/en/` (inglés). No usar el puerto 3000: es el de la demo web.

## Publicar

El workflow `.github/workflows/pages.yml` arma el artefacto con `armar.sh` y lo publica con las acciones oficiales de Pages. Hoy solo se dispara a mano (`workflow_dispatch`), porque Pages no está activado: primero hay que activarlo en Settings > Pages (Source: GitHub Actions). Cuando esté activo se puede sumar un disparador por `push` a `main` sobre `sitio/**` y `docs/demo/web.gif`.

## Regenerar la imagen social

Abrir `img/social.svg` en un navegador a 1200x630 y guardar la captura como `img/social.png`, o con Playwright (`page.setViewportSize({width:1200,height:630})` y `screenshot`).
