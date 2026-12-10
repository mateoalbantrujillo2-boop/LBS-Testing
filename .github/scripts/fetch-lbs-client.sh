#!/usr/bin/env bash
# Descarga el cliente web de LittleBigSnake (build Unity WebGL) a client/.
# Se ejecuta desde GitHub Actions porque el entorno local no tiene salida a
# littlebigsnake.com. Genera client/MANIFEST.md con URLs, tamaños y hashes.
set -u

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"

OUT="client"
UA="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36"
HOST="https://littlebigsnake.com"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

MAXFILE=$((90 * 1024 * 1024))   # tope por archivo (GitHub rechaza >100 MB)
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

# ─────────────────────────── 1. Descubrimiento ───────────────────────────
PAGES=(
  "$HOST/"
  "$HOST/game"
  "$HOST/game/"
  "$HOST/play"
  "$HOST/webgl/"
  "$HOST/webgl/index.html"
)

DISC="$TMP/discovered.txt"
: > "$DISC"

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
    grep -oE '[A-Za-z0-9/._~:?#@!$&*+,;=%{}-]+\.(unityweb|wasm|js|json|data)(\.gz|\.br)?' "$TMP/page.html" \
      | grep -E '/webgl/|/Build/|/config/|wasm|unityweb' | sort -u >> "$DISC" || true
    if grep -qi 'iframe' "$TMP/page.html"; then
      note="contiene iframe"
      grep -oiE '<iframe[^>]*>' "$TMP/page.html" | head -5 | sed 's/^/    /' >> "$MANIFEST"
    fi
  fi
  echo "| \`$p\` | $code | $note |" >> "$MANIFEST"
done

# ─────────────────────── 2. Lista de candidatos ──────────────────────────
CANDIDATES=(
  "$HOST/webgl/config/client.json"
  "$HOST/webgl/index.html"
  "$HOST/webgl/UnityLoader.js"
  "$HOST/webgl/Build/UnityLoader.js"
  "$HOST/webgl/Build/web.loader.js"
  "$HOST/webgl/Build/web.loader.js.gz"
  "$HOST/webgl/Build/web.loader.js.br"
  "$HOST/webgl/Build/web.framework.js"
  "$HOST/webgl/Build/web.framework.js.gz"
  "$HOST/webgl/Build/web.framework.js.br"
  "$HOST/webgl/Build/web.wasm"
  "$HOST/webgl/Build/web.wasm.gz"
  "$HOST/webgl/Build/web.wasm.br"
  "$HOST/webgl/Build/web.wasm.code.unityweb"
  "$HOST/webgl/Build/web.wasm.framework.unityweb"
  "$HOST/webgl/Build/web.data"
  "$HOST/webgl/Build/web.data.gz"
  "$HOST/webgl/Build/web.data.br"
  "$HOST/webgl/Build/web.data.unityweb"
)

while IFS= read -r raw; do
  [ -z "$raw" ] && continue
  case "$raw" in
    http://*|https://*) url="$raw" ;;
    //*) url="https:$raw" ;;
    /*) url="$HOST$raw" ;;
    *) url="$HOST/webgl/$raw" ;;
  esac
  CANDIDATES+=("$url")
done < <(sort -u "$DISC")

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

# ─────────────────────────── 3. Descarga ─────────────────────────────────
{
  echo
  echo "## Archivos"
  echo
  echo "| URL | Estado | Tamaño (bytes) | SHA-256 | Guardado en |"
  echo "| --- | --- | --- | --- | --- |"
} >> "$MANIFEST"

for url in "${SORTED[@]}"; do
  path="${url#*://*/}"
  path="${path%%\?*}"
  case "$url" in
    "$HOST"/*) dest="$OUT/$path" ;;
    *) dest="$OUT/ext/${url#*://}" ;;
  esac
  dest="${dest%%\?*}"

  # Tamaño por HEAD (si lo reporta)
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
  echo "## Resumen"
  echo
  echo "- Total guardado: $((used / 1024 / 1024)) MB"
  echo "- Fecha (UTC): $(date -u +%Y-%m-%dT%H:%M:%SZ)"
} >> "$MANIFEST"

echo "Listo. Total: $used bytes."
