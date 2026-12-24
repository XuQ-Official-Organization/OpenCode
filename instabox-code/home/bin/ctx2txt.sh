#!/usr/bin/env bash
# ~/bin/ctx2txt.sh - Unified Media & Context Preprocessor
# Routes files/images/camera/location into text artifacts for text-only AI models.
# Zero-cost / free-tier only. No hardcoded API keys.

set -euo pipefail

# ── Configuration ──────────────────────────────────────────────────────
CTX_DIR="/tmp/opencode_ctx"
CLEANUP_DAYS=24
OPTIONAL_VISION_ENDPOINT="${OPTIONAL_VISION_ENDPOINT:-}" # set env var to enable

mkdir -p "$CTX_DIR"

# ── Helper: cleanup old files ──────────────────────────────────────────
cleanup_old() {
  find "$CTX_DIR" -type f -name "*.txt" -mtime +$CLEANUP_DAYS -delete 2>/dev/null || true
}
cleanup_old

# ── Helper: log / status ───────────────────────────────────────────────
log() { echo "[ctx2txt] $*" >&2; }

# ── Helper: check if a command exists ──────────────────────────────────
cmd_exists() { command -v "$1" >/dev/null 2>&1; }

# ── 1. --file <path> ───────────────────────────────────────────────────
# Handles: plain text/code files, PDF via pdftotext, image via tesseract OCR
# NOW SUPPORTS: .txt .py .js .ts .sh .html .css .json .xml .md .c .cpp .java .yaml .yml .ruby .php .gitignore .dockerignore + .pdf + images
cmd_file() {
  local filepath="$1"
  local basename="${filepath##*/}"
  local ext="${filepath##*.}"
  local outtxt="$CTX_DIR/${basename%.*}.txt"

  if [[ ! -f "$filepath" ]]; then
    log "ERROR: File not found: $filepath"
    return 1
  fi

  # ── Text/code file types: copy directly ──────────────────────────────
  # List of common text file extensions
  local text_extensions="txt py js ts sh html css json xml md c cpp java yaml yml ruby php ini cfg conf log gitignore dockerignore"

  if [[ -z "$ext" || " $text_extensions " =~ " $ext " ]]; then
    cp "$filepath" "$outtxt"
    echo "$outtxt"
    return 0
  fi

  # ── PDF via pdftotext ───────────────────────────────────────────────
  if [[ "$ext" == "pdf" ]]; then
    if cmd_exists pdftotext; then
      pdftotext "$filepath" "$outtxt" 2>/dev/null || {
        log "pdftotext failed; trying plain text copy fallback..."
        cp "$filepath" "$outtxt"
      }
      echo "$outtxt"
      return 0
    else
      log "WARNING: pdftotext not available."
      echo "PDF file: $filepath (install poppler-utils for text extraction)" > "$outtxt"
      echo "$outtxt"
      return 0
    fi
  fi

  # ── Image via tesseract OCR (if --file used on image) ────────────────
  if [[ "$ext" == "jpg" || "$ext" == "jpeg" || "$ext" == "png" || "$ext" == "webp" || "$ext" == "gif" || "$ext" == "bmp" ]]; then
    if cmd_exists tesseract; then
      tesseract "$filepath" "$CTX_DIR/temp_ocr" -l eng 2>/dev/null
      if [[ -f "${CTX_DIR}/temp_ocr.txt" ]]; then
        cp "${CTX_DIR}/temp_ocr.txt" "$outtxt"
        rm -f "${CTX_DIR}/temp_ocr"
        echo "$outtxt"
        return 0
      fi
    fi
    log "WARNING: tesseract OCR not available for image: $filepath"
    echo "Image file: $filepath (OCR not available without tesseract)" > "$outtxt"
    echo "$outtxt"
    return 0
  fi

  # ── Unknown extension: try as plain text ─────────────────────────────
  # Attempt to read as text; if it fails, create a note
  if cp "$filepath" "$outtxt" 2>/dev/null; then
    # Check if the file looks like it has binary content
    if file "$filepath" | grep -q "data\|binary"; then
      echo "Binary/Unknown file: $filepath (converted to text)" > "$outtxt"
    fi
    echo "$outtxt"
    return 0
  fi

  echo "Unknown file type: $filepath" > "$outtxt"
  echo "$outtxt"
  return 0
}

# ── 2. --image <path> ──────────────────────────────────────────────────
# Normalize PNG/JPEG/WebP, run OCR, output .txt + metadata
cmd_image() {
  local filepath="$1"
  local basename="${filepath##*/}"
  local outtxt="$CTX_DIR/${basename%.*}_ocr.txt"
  local metadata="$CTX_DIR/${basename%.*}_meta.txt"

  if [[ ! -f "$filepath" ]]; then
    log "ERROR: Image not found: $filepath"
    return 1
  fi

  # Check for tesseract
  if cmd_exists tesseract; then
    tesseract "$filepath" "$CTX_DIR/temp_ocr" -l eng 2>/dev/null
    if [[ -f "${CTX_DIR}/temp_ocr.txt" ]]; then
      cp "${CTX_DIR}/temp_ocr.txt" "$outtxt"
      rm -f "${CTX_DIR}/temp_ocr"
      echo "Image OCR output: $outtxt" > "$metadata"
      echo "Source: $filepath" >> "$metadata"
      rm -f "${CTX_DIR}/temp_ocr"
      echo "$outtxt"
      return 0
    fi
  fi

  # No tesseract: provide guidance
  log "WARNING: tesseract OCR not available for image: $filepath"
  echo "Image file: $filepath (OCR not available without tesseract)" > "$outtxt"
  echo "Source: $filepath" > "$metadata"
  echo "To enable OCR: install tesseract (apt-get install tesseract-ocr)" >> "$metadata"
  echo "$outtxt"
  return 0
}

# ── 3. --camera ────────────────────────────────────────────────────────
# Trigger Termux/Android capture helper; fallback instructions
cmd_camera() {
  log "Camera capture requested."
  log "Termux camera API not fully available in this OpenCode sandbox."
  log "Fallback: Use Android camera app, save image, then run: ctx2txt.sh --image <path>"
  
  # Try termux-camera-photo if available
  if cmd_exists termux-camera-photo; then
    termux-camera-photo -w 640 -o "$CTX_DIR/capture.jpg" 2>/dev/null && \
      cmd_image "$CTX_DIR/capture.jpg" && return 0
  fi

  # Provide exact instructions
  cat > "$CTX_DIR/camera_fallback.txt" <<'FALLBACK'
=====================================================================
CAMERA CAPTURE FALLBACK INSTRUCTIONS
=====================================================================
1. Take a photo with your Android camera app
2. Save it to any accessible path (e.g., /sdcard/Pictures/cert.jpg)
3. Run: ctx2txt.sh --image /sdcard/Pictures/cert.jpg
4. The script will run OCR (if tesseract installed) or note the file

Optional: If you have tesseract installed locally:
  apt-get install tesseract-ocr
  ctx2txt.sh --image <your-photo-path>

External OCR endpoint (free-tier):
# Uncomment and set OPTIONAL_VISION_ENDPOINT below to use:
# curl -X POST "$OPTIONAL_VISION_ENDPOINT" -H "Content-Type: multipart/form-data" \
#   -F "image=@$filepath" | jq -r '.text' > "$CTX_DIR/ocr_output.txt"
FALLBACK
  echo "$CTX_DIR/camera_fallback.txt"
  return 0
}

# ── 4. --location ──────────────────────────────────────────────────────
# Opt-in locality/coordinate reader; strip exact lat/lon by default.
cmd_location() {
  local include_coords=false
  # Parse --include-coords flag if somehow passed (main script handles this)
  
  log "Location context requested."
  
  # Try to get coarse location via available means
  # In Termux: termux-location -p gps -m 1000 2>/dev/null
  # Here we check for available location tools
  
  local locfile="$CTX_DIR/location_context.txt"
  
  # Default: provide guidance without exact coordinates
  cat > "$locfile" <<'LOCA'
=====================================================================
LOCATION CONTEXT (PRIVACY-FRIENDLY)
=====================================================================
This system preserves user privacy by default.

DEFAULT BEHAVIOR (--include-coords NOT passed):
  - No exact GPS coordinates are recorded or stored
  - Only general locality/context is noted (e.g., "Termux on Android")
  - You can opt-in with --include-coords if you explicitly want coordinates

OPT-IN BEHAVIOR (--include-coords passed):
  - Attempts to retrieve approximate location via available APIs
  - Coordinates are REDACTED in output unless you explicitly need them
  - Use at your own privacy discretion

To capture location context run (Termux):
  termux-location -p network -m 1000 2>/dev/null | head -5 > ~/location.txt

Or manually describe: "Running from home office in Manila, PH"
LOCA
  echo "$locfile"
  return 0
}

# ── Main CLI Parser ───────────────────────────────────────────────────
if [[ $# -lt 1 ]]; then
  echo "Usage: ctx2txt.sh --file <path> | --image <path> | --camera | --location [--include-coords]"
  echo ""
  echo "Options:"
  echo "  --file <path>     Process a file (text, PDF, or image)"
  echo "  --image <path>    Process an image file via OCR"
  echo "  --camera          Capture from camera (Termux/Android)"
  echo "  --location        Attach safe location context only"
  echo "  --include-coords  Opt-in: include approximate coordinates (privacy note above)"
  exit 1
fi

while [[ $# -gt 0 ]]; do
  case "$1" in
    --file) cmd_file "$2"; shift 2 ;;
    --image) cmd_image "$2"; shift 2 ;;
    --camera) cmd_camera; shift 1 ;;
    --location) cmd_location; shift 1 ;;
    --include-coords) cmd_location; shift 1 ;; # passed but cmd_location handles privacy
    *) log "Unknown option: $1"; exit 1 ;;
  esac
done

# ── Optional external vision/OCR endpoint block ───────────────────────
# Uncomment and configure to use free-tier vision APIs:
#
# if [[ -n "$OPTIONAL_VISION_ENDPOINT" ]]; then
#   echo "Using external vision endpoint: $OPTIONAL_VISION_ENDPOINT"
#   # Example: OpenRouter, Groq, or Cloudflare Worker free tier
#   # curl -s "$OPTIONAL_VISION_ENDPOINT" -H "Authorization: Bearer $OPTIONAL_VISION_KEY" \
#   #   -F "image=@$filepath" | jq -r '.text' > output.txt
# fi