#!/usr/bin/env bash
# Descarga el cliente web de LittleBigSnake (build Unity WebGL) a client/.
# Se ejecuta desde GitHub Actions porque el entorno local no tiene salida a
# littlebigsnake.com. Genera client/MANIFEST.md con URLs, tamaños y hashes.
#
# El sitio es una SPA: las URLs del build de Unity no están en el HTML, sino
# dentro de los bundles JS, así que la fase de descubrimiento los inspecciona.
set -u

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"

OUT="client"
UA="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36"
HOST="https://littlebigsnake.com"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

MAXFILE=$((90 * 1024 * 1024))   # tope por archivo (GitHub rechaza >100 MB)
MAXJS=$((15 * 1024 * 1024))     # tope para inspeccionar bundles JS
BUDGET=$((110 * 1024 * 1024))   # tope total aproximado
used=0

mkdir -p "$OUT"
MANIFEST="$OUT/MANIFEST.md"
{
  echo "# Cliente web de LittleBig Snake"
  echo
  echo "Descargado automáticamente desde \`littlebigsnake.com\` (build Unity WebGL/IL2CPP)."
  echo "Refrescar con el workflow \`.github/workflows/fetch-lbs-client.yml\`."
  echo
} > "$MANIFEST"

DISC="$TMP/discovered.txt"
REFS="$TMP/refs.txt"
JSREFS="$TMP/jsrefs.txt"
: > "$DISC"
: > "$REFS"
: > "$JSREFS"

normalize() {
  case "$1" in
    http://*|https://*) printf '%s\n' "$1" ;;
    //*) printf 'https:%s\n' "$1" ;;
    /*) printf '%s%s\n' "$HOST" "$1" ;;
    *) printf '%s/%s\n' "$HOST" "$1" ;;
  esac
}

# ─────────────────────────── 1. Descubrimiento ───────────────────────────
PAGES=(
  "$HOST/"
  "$HOST/game"
  "$HOST/play"
  "$HOST/lbs.html"
  "$HOST/game.html"
  "$HOST/client/"
  "$HOST/web/"
  "$HOST/webgl/"
)

{
  echo "## Páginas inspeccionadas"
  echo
  echo "| URL | Estado | Notas |"
  echo "| --- | --- | --- |"
} >> "$MANIFEST"

for p in "${PAGES[@]}"; do
  code=$(curl -sL -A "$UA" --max-time 45 -o "$TMP/page.html" -w '%{http_code}' "$p" 2>/dev/null || echo ERR)
  note=""
  if [ "$code" = "200" ]; then
    # referencias src/href/data-*
    grep -oE '(src|href|data-[a-zA-Z-]+)=["'"'"'][^"'"'"']+["'"'"']' "$TMP/page.html" \
      | sed -E 's/^[a-zA-Z-]+=["'"'"']//; s/["'"'"']$//' | sort -u >> "$REFS"
    # rutas con extensión de build
    grep -oE '[A-Za-z0-9/._~:?#@!$&*+,;=%{}-]+\.(unityweb|wasm|js|json|data)(\.gz|\.br)?' "$TMP/page.html" \
      | grep -E 'webgl|Build|build|config|wasm|unityweb|il2cpp|loader|client' | sort -u >> "$DISC" || true
    n=$(wc -l < "$REFS")
    note="refs: $n"
  fi
  echo "| \`$p\` | $code | $note |" >> "$MANIFEST"
done

# ─────────────── 2. Inspección de bundles JS (2 niveles) ─────────────────
mine_js() {
  local jsurl="$1"
  local code
  code=$(curl -sL -A "$UA" --max-filesize "$MAXJS" --max-time 120 \
    -o "$TMP/js.txt" -w '%{http_code}' "$jsurl" 2>/dev/null)
  [ "$code" = "200" ] || return 1
  # strings entrecomillados que parezcan rutas de assets
  grep -oE '"[^" ]{3,220}"' "$TMP/js.txt" | tr -d '"' \
    | grep -E '\.(js|mjs|json|wasm|unityweb|data)(\.gz|\.br)?(\?[^" ]*)?$' \
    | sort -u >> "$JSREFS" || true
  grep -oE "'[^' ]{3,220}'" "$TMP/js.txt" | tr -d "'" \
    | grep -E '\.(js|mjs|json|wasm|unityweb|data)(\.gz|\.br)?(\?[^" ]*)?$' \
    | sort -u >> "$JSREFS" || true
  return 0
}

# JS citados por las páginas
echo >> "$MANIFEST"
echo "## Bundles JS inspeccionados" >> "$MANIFEST"
echo >> "$MANIFEST"
count=0
while IFS= read -r raw; do
  case "$raw" in
    *.js|*.js\?*|*.mjs|*.mjs\?*) ;;
    *) continue ;;
  esac
  [ "$count" -ge 30 ] && break
  url=$(normalize "$raw")
  echo "$url" >> "$TMP/mined.txt"
  if mine_js "$url"; then
    count=$((count + 1))
    echo "- \`$url\` (ok)" >> "$MANIFEST"
  fi
done < "$REFS"

# JS descubiertos dentro de los bundles (segundo nivel)
count2=0
while IFS= read -r raw; do
  case "$raw" in
    *.js|*.js\?*|*.mjs|*.mjs\?*) ;;
    *) continue ;;
  esac
  [ "$count2" -ge 20 ] && break
  url=$(normalize "$raw")
  grep -qxF "$url" "$TMP/mined.txt" 2>/dev/null && continue
  echo "$url" >> "$TMP/mined.txt"
  if mine_js "$url"; then
    count2=$((count2 + 1))
    echo "- \`$url\` (ok, nivel 2)" >> "$MANIFEST"
  fi
done < "$JSREFS"

# Todo lo encontrado con extensión de build → candidatos
while IFS= read -r raw; do
  [ -z "$raw" ] && continue
  normalize "$raw"
done < "$JSREFS" >> "$DISC"

# ─────────────────────── 3. Lista de candidatos ──────────────────────────
CANDIDATES=()

# Nombres "pelados" (sin /) localizados en los bundles: probar bases típicas.
BASES=("" "/webgl/" "/webgl/Build/" "/Build/" "/build/" "/web/" "/client/" "/lbs/" "/config/")
while IFS= read -r raw; do
  [ -z "$raw" ] && continue
  case "$raw" in
    */*) continue ;;
    *.*)
      for b in "${BASES[@]}"; do
        CANDIDATES+=("$HOST$b$raw")
      done
      ;;
  esac
done < <(sort -u "$DISC")

# Rutas con subdirectorio: tal cual
while IFS= read -r raw; do
  [ -z "$raw" ] && continue
  case "$raw" in
    */*) normalize "$raw" >> "$TMP/full.txt" ;;
  esac
done < "$DISC"

# Rutas estándar conocidas del build Unity (por si la SPA no las revela)
for base in "$HOST" "$HOST/webgl" "$HOST/web" "$HOST/client"; do
  CANDIDATES+=(
    "$base/config/client.json"
    "$base/Build/web.loader.js"
    "$base/Build/web.loader.js.gz"
    "$base/Build/web.loader.js.br"
    "$base/Build/web.framework.js"
    "$base/Build/web.framework.js.gz"
    "$base/Build/web.framework.js.br"
    "$base/Build/web.wasm"
    "$base/Build/web.wasm.gz"
    "$base/Build/web.wasm.br"
    "$base/Build/web.wasm.code.unityweb"
    "$base/Build/web.wasm.framework.unityweb"
    "$base/Build/web.data"
    "$base/Build/web.data.gz"
    "$base/Build/web.data.br"
    "$base/Build/web.data.unityweb"
    "$base/UnityLoader.js"
    "$base/index.html"
  )
done

if [ -f "$TMP/full.txt" ]; then
  while IFS= read -r u; do CANDIDATES+=("$u"); done < "$TMP/full.txt"
fi

priority() {
  case "$1" in
    *client.json*) echo 0 ;;
    *index.html*) echo 1 ;;
    *loader*) echo 2 ;;
    *framework*) echo 3 ;;
    *wasm*) echo 4 ;;
    *.json) echo 5 ;;
    *.js*) echo 5 ;;
    *data*) echo 6 ;;
    *) echo 7 ;;
  esac
}

mapfile -t ALL < <(printf '%s\n' "${CANDIDATES[@]}" | awk 'NF && !seen[$0]++')
mapfile -t SORTED < <(for u in "${ALL[@]}"; do printf '%s %s\n' "$(priority "$u")" "$u"; done \
  | sort -k1,1n -s | cut -d' ' -f2-)

# ─────────────────────────── 4. Descarga ─────────────────────────────────
{
  echo
  echo "## Archivos"
  echo
  echo "| URL | Estado | Tamaño (bytes) | SHA-256 | Guardado en |"
  echo "| --- | --- | --- | --- | --- |"
} >> "$MANIFEST"

miss404=0
for url in "${SORTED[@]}"; do
  path="${url#*://*/}"
  path="${path%%\?*}"
  case "$url" in
    "$HOST"/*) dest="$OUT/$path" ;;
    *) dest="$OUT/ext/${url#*://}" ;;
  esac
  dest="${dest%%\?*}"
  dest="${dest%%\?\?*}"

  hlen=$(curl -sI -A "$UA" --max-time 30 "$url" 2>/dev/null \
    | tr -d '\r' | awk 'tolower($1)=="content-length:"{print $2}' | tail -1)
  if [ -n "${hlen:-}" ] && [ "$hlen" -gt "$MAXFILE" ] 2>/dev/null; then
    echo "| \`$url\` | omitido | $hlen | | > ${MAXFILE} bytes |" >> "$MANIFEST"
    continue
  fi

  mkdir -p "$(dirname "$dest")"
  code=$(curl -sL -A "$UA" --max-filesize "$MAXFILE" --max-time 300 \
    -o "$TMP/dl" -w '%{http_code}' "$url" 2>/dev/null)
  rc=$?
  if [ "$rc" = "63" ]; then
    echo "| \`$url\` | omitido | >$MAXFILE | | demasiado grande |" >> "$MANIFEST"
    rm -f "$TMP/dl"
    continue
  fi
  if [ "$code" = "404" ]; then
    miss404=$((miss404 + 1))
    rm -f "$TMP/dl"
    continue
  fi
  if [ "$code" != "200" ]; then
    echo "| \`$url\` | ${code:-ERR} | | | |" >> "$MANIFEST"
    rm -f "$TMP/dl"
    continue
  fi

  size=$(stat -c%s "$TMP/dl")
  if [ $((used + size)) -gt "$BUDGET" ]; then
    echo "| \`$url\` | omitido | $size | | presupuesto total agotado |" >> "$MANIFEST"
    rm -f "$TMP/dl"
    continue
  fi

  sha=$(sha256sum "$TMP/dl" | cut -d' ' -f1)
  mv "$TMP/dl" "$dest"
  used=$((used + size))
  echo "| \`$url\` | 200 | $size | \`$sha\` | \`$dest\` |" >> "$MANIFEST"
done

{
  echo
  echo "_($miss404 URLs adicionales devolvieron 404 y no se listan.)_"
  echo
  echo "## Resumen"
  echo
  echo "- Total guardado: $((used / 1024 / 1024)) MB"
  echo "- Fecha (UTC): $(date -u +%Y-%m-%dT%H:%M:%SZ)"
} >> "$MANIFEST"

echo "Listo. Total: $used bytes."
