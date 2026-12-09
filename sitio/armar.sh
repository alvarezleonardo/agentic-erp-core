#!/usr/bin/env bash
# Arma el sitio en una carpeta de destino: copia sitio/ y le suma el GIF de la demo.
# Lo usan el workflow de Pages y quien quiera verlo en local.
# Uso: sitio/armar.sh <destino>
set -euo pipefail

raiz="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
destino="${1:?uso: sitio/armar.sh <destino>}"

rm -rf "$destino"
mkdir -p "$destino/demo"
cp -R "$raiz/sitio/." "$destino/"
rm -f "$destino/armar.sh" "$destino/README.md" "$destino/img/social.svg"
cp "$raiz/docs/demo/web.gif" "$destino/demo/web.gif"
echo "Sitio armado en $destino"
