#!/usr/bin/env bash
#
# Installs the WebTAK Video Viewer plugin into TAK Server's extracted WebTAK app.
#
# WebTAK loads plugins listed in webtak-manifest.json via loadScript() (a classic
# <script>), so this installer:
#   1. prompts once for the Restreamer host settings and bakes them into the served
#      bundle (so operators never have to open the plugin's Settings tab). The
#      Restreamer API key is NOT baked in: the bundle is served to every WebTAK
#      client, so each user enters their own key in Settings (stored in their browser).
#   2. copies the bundle into  <webtak>/plugins/takvv-video-viewer/
#   3. adds an entry to the manifest's "plugins" array (idempotent)
#
# Answers are saved to .takvv-deploy.env and reused on re-run (re-run after a WAR
# upgrade / setup-for-extracted-war.sh, which rewrites extract/ and drops these).
#
# Usage:  sudo ./install.sh              # install / re-apply (prompts first time)
#         sudo ./install.sh --reconfigure # re-prompt for Restreamer settings
#         sudo ./install.sh --remove      # uninstall
set -euo pipefail

WEBTAK_DIR="${WEBTAK_DIR:-/opt/tak/extract/webtak}"
PLUGIN_ID="takvv-video-viewer"
BUNDLE="webtak-video-viewer.plugin.js"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

MANIFEST="$WEBTAK_DIR/webtak-manifest.json"
DEST_DIR="$WEBTAK_DIR/plugins/$PLUGIN_ID"
REL_PATH="plugins/$PLUGIN_ID/$BUNDLE"       # path as WebTAK resolves it (relative to webtak root)
SRC_BUNDLE="$SCRIPT_DIR/dist/$BUNDLE"
ENV_FILE="$SCRIPT_DIR/.takvv-deploy.env"

command -v python3 >/dev/null || { echo "ERROR: python3 required."; exit 1; }

# --- Make sure TAK Server's WAR has been extracted ----------------------------
# WebTAK is only served from disk (and so only picks up plugins) after TAK Server's
# setup-for-extracted-war.sh has unpacked the WAR into /opt/tak/extract. On a fresh
# server that directory doesn't exist yet, so run the setup script first.
# Overrides: TAK_EXTRACT_DIR (default: parent of WEBTAK_DIR), SETUP_EXTRACTED_WAR
# (default: setup-for-extracted-war.sh next to the extract dir, or in its utils/).
EXTRACT_DIR="${TAK_EXTRACT_DIR:-$(dirname "$WEBTAK_DIR")}"
TAK_HOME="$(dirname "$EXTRACT_DIR")"
find_setup_script() {
  if [ -n "${SETUP_EXTRACTED_WAR:-}" ]; then echo "$SETUP_EXTRACTED_WAR"; return; fi
  local c
  for c in "$TAK_HOME/setup-for-extracted-war.sh" "$TAK_HOME/utils/setup-for-extracted-war.sh"; do
    [ -f "$c" ] && { echo "$c"; return; }
  done
  echo "$TAK_HOME/setup-for-extracted-war.sh"
}
if [ "${1:-}" != "--remove" ] && [ ! -d "$EXTRACT_DIR" ]; then
  SETUP_SCRIPT="$(find_setup_script)"
  echo "$EXTRACT_DIR not found: TAK Server's WAR has not been extracted yet."
  [ -f "$SETUP_SCRIPT" ] || {
    echo "ERROR: $SETUP_SCRIPT not found. Run TAK Server's setup-for-extracted-war.sh"
    echo "       (or set SETUP_EXTRACTED_WAR to its path), then re-run this installer."
    exit 1
  }
  echo "Running $SETUP_SCRIPT ..."
  ( cd "$(dirname "$SETUP_SCRIPT")" && bash "$SETUP_SCRIPT" ) \
    || { echo "ERROR: $SETUP_SCRIPT failed."; exit 1; }
  [ -d "$EXTRACT_DIR" ] || { echo "ERROR: $EXTRACT_DIR still missing after $SETUP_SCRIPT."; exit 1; }
fi

[ -f "$MANIFEST" ] || { echo "ERROR: $MANIFEST not found. Set WEBTAK_DIR."; exit 1; }

# Guard: refuse to touch a manifest that is already invalid JSON (would wipe icon sets etc.).
python3 -c "import json; json.load(open('$MANIFEST'))" 2>/dev/null \
  || { echo "ERROR: $MANIFEST is not valid JSON. Fix it first, then re-run."; exit 1; }

MODE=install
case "${1:-}" in
  --remove)      MODE=remove ;;
  --reconfigure) MODE=reconfigure ;;
  "")            ;;
  *)             echo "Unknown arg: $1"; exit 1 ;;
esac
REMOVE=0; [ "$MODE" = "remove" ] && REMOVE=1

# --- Restreamer configuration (prompt once, persist, reuse) -------------------
# Reads the saved answers as data. Sourcing the file would run anything in it as root,
# and a value containing a quote could break out of the quoting.
load_env_file() {
  [ -f "$ENV_FILE" ] || return 0
  local key value
  while IFS='=' read -r key value; do
    value="${value#\'}"; value="${value%\'}"
    case "$key" in
      TAKVV_HOST|TAKVV_SCHEME|TAKVV_APIPORT|TAKVV_HLSMODE|TAKVV_APIKEY) printf -v "$key" '%s' "$value" ;;
    esac
  done < "$ENV_FILE"
}

# Refuses values that are not a plain host, scheme, port or mode, so nothing odd is baked
# into the plugin bundle or written back to the env file.
validate_defaults() {
  if ! [[ "${TAKVV_HOST:-}" =~ ^[A-Za-z0-9.-]*$ ]]; then
    echo "ERROR: Restreamer host must be a plain hostname (letters, digits, dots, dashes)." >&2; exit 1
  fi
  case "${TAKVV_SCHEME:-https}" in https|http) ;; *) echo "ERROR: scheme must be https or http." >&2; exit 1 ;; esac
  if ! [[ "${TAKVV_APIPORT:-}" =~ ^[0-9]{0,5}$ ]]; then
    echo "ERROR: API port must be a number or blank." >&2; exit 1
  fi
  case "${TAKVV_HLSMODE:-proxy}" in proxy|abr|direct) ;; *) echo "ERROR: HLS mode must be proxy, abr or direct." >&2; exit 1 ;; esac
}

configure_defaults() {
  load_env_file
  local need_prompt=0
  [ "$MODE" = "reconfigure" ] && need_prompt=1
  [ -z "${TAKVV_HOST:-}" ] && need_prompt=1

  if [ "$need_prompt" = "1" ] && [ -e /dev/tty ]; then
    echo "── Restreamer configuration (baked into the plugin so users don't set it) ──"
    local x
    read -r -p "Restreamer host, e.g. restreamer.example.org [${TAKVV_HOST:-<none>}]: " x </dev/tty || true
    TAKVV_HOST="${x:-${TAKVV_HOST:-}}"
    read -r -p "Scheme https/http [${TAKVV_SCHEME:-https}]: " x </dev/tty || true
    TAKVV_SCHEME="${x:-${TAKVV_SCHEME:-https}}"
    read -r -p "API port — blank if reverse-proxied on 443/80 [${TAKVV_APIPORT:-<blank>}]: " x </dev/tty || true
    TAKVV_APIPORT="${x:-${TAKVV_APIPORT:-}}"
    read -r -p "HLS mode proxy/abr/direct [${TAKVV_HLSMODE:-proxy}]: " x </dev/tty || true
    TAKVV_HLSMODE="${x:-${TAKVV_HLSMODE:-proxy}}"
    echo "NOTE: the Restreamer API key is not baked in. Each user sets their own in the plugin's Settings tab."
  elif [ "$need_prompt" = "1" ]; then
    echo "No TTY & no saved config — installing with blank defaults; set the host in the plugin's Settings tab."
  else
    echo "Using saved Restreamer config from .takvv-deploy.env (use --reconfigure to change)."
  fi

  if [ -n "${TAKVV_APIKEY:-}" ]; then
    echo "WARNING: .takvv-deploy.env has a TAKVV_APIKEY from an older install. It is no longer"
    echo "         used or saved. Earlier installs served it to every WebTAK client: rotate it."
  fi
  unset TAKVV_APIKEY
  validate_defaults

  local old_umask
  old_umask="$(umask)"
  umask 077
  cat > "$ENV_FILE" <<EOF
TAKVV_HOST='${TAKVV_HOST:-}'
TAKVV_SCHEME='${TAKVV_SCHEME:-https}'
TAKVV_APIPORT='${TAKVV_APIPORT:-}'
TAKVV_HLSMODE='${TAKVV_HLSMODE:-proxy}'
EOF
  # Restore the caller's umask — leaking 077 into later file writes (e.g. the
  # manifest rewrite below) silently made webtak-manifest.json root-only and
  # WebTAK's server process couldn't read it anymore (403 on manifest.json,
  # grey screen). See install.sh history / commit fixing this.
  umask "$old_umask"
}

# --- Install / remove --------------------------------------------------------
if [ "$REMOVE" = "1" ]; then
  rm -rf "$DEST_DIR"
else
  [ -f "$SRC_BUNDLE" ] || { echo "ERROR: $SRC_BUNDLE missing. Run 'node build.js' first."; exit 1; }
  configure_defaults
  mkdir -p "$DEST_DIR"
  # Prepend the deploy-time defaults, then the bundle. json.dumps keeps it valid + escaped.
  python3 - "${TAKVV_HOST:-}" "${TAKVV_SCHEME:-https}" "${TAKVV_APIPORT:-}" "${TAKVV_HLSMODE:-proxy}" <<'PY' > "$DEST_DIR/$BUNDLE"
import json, sys
h, scheme, port, mode = sys.argv[1:5]
print("window.__TAKVV_DEFAULTS__=" + json.dumps({
    "restreamerHost": h, "scheme": scheme, "apiPort": port, "hlsMode": mode,
}) + ";")
PY
  cat "$SRC_BUNDLE" >> "$DEST_DIR/$BUNDLE"
  echo "Copied bundle (with baked config) -> $DEST_DIR/$BUNDLE"
fi

# Patch the manifest's plugins[] array. Backup first, write atomically.
cp "$MANIFEST" "$MANIFEST.bak.$(date +%s)"
python3 - "$MANIFEST" "$REL_PATH" "$REMOVE" <<'PY'
import json, sys, os
manifest, rel, remove = sys.argv[1], sys.argv[2], sys.argv[3] == "1"
with open(manifest) as f:
    data = json.load(f)
plugins = data.get("plugins")
if not isinstance(plugins, list):
    plugins = []

def entry_path(e):
    return e if isinstance(e, str) else (e.get("path") if isinstance(e, dict) else None)

# Drop any existing entry for our path (string or object form), then re-add as a
# plain STRING — this WebTAK build's manifest validator rejects object entries.
plugins = [e for e in plugins if entry_path(e) != rel]
if not remove:
    plugins.append(rel)

data["plugins"] = plugins
orig_mode = os.stat(manifest).st_mode
tmp = manifest + ".tmp"
with open(tmp, "w") as f:
    json.dump(data, f, indent=2)
# Preserve the original file's permissions regardless of the process umask —
# os.replace keeps the *new* tmp file's mode (umask-derived), not the original's,
# so a restrictive umask here would silently make the manifest unreadable by
# WebTAK's server process (403 on manifest.json -> grey screen).
os.chmod(tmp, orig_mode)
os.replace(tmp, manifest)
print(("Removed" if remove else "Registered") + f" plugin entry: {rel}")
PY

if [ "$REMOVE" = "1" ]; then
  echo "Uninstalled. Hard-refresh WebTAK (Ctrl-Shift-R)."
else
  echo "Done. Hard-refresh WebTAK (Ctrl-Shift-R). Host settings are preconfigured; users who"
  echo "need the TAK Library list or on-demand pulls enter their own API key in Settings."
fi
