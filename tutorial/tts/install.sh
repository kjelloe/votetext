#!/usr/bin/env bash
# Local dev tool: creates tutorial/.venv and installs the Norwegian narration engines.
# Never shipped (scripts/deploy.sh archives src/ public/ scripts/ only). Nothing global:
# everything lands in tutorial/.venv/, which is gitignored.
#
#   tutorial/tts/install.sh            Chatterbox Multilingual (voice clone, CPU build of Torch)
#   tutorial/tts/install.sh --cuda     CUDA build of Torch instead (NVIDIA driver present; also under WSL2)
#   tutorial/tts/install.sh --piper    also Piper + the Norwegian Bokmål voice (backup engine)
#   tutorial/tts/install.sh --check    only report what is installed
# Inside the repo the venv is tutorial/.venv; in a packed folder (export-jobs.js) it is ./.venv.
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
if [ -f "$HERE/../record.js" ]; then VENV="$HERE/../.venv"; else VENV="$HERE/.venv"; fi
PY="$VENV/bin/python"
WITH_PIPER=0; CHECK=0; INDEX=https://download.pytorch.org/whl/cpu
for a in "$@"; do case "$a" in --piper) WITH_PIPER=1 ;; --cuda) INDEX=https://download.pytorch.org/whl/cu126 ;; --check) CHECK=1 ;; *) echo "unknown option $a" >&2; exit 2 ;; esac; done

say() { printf '==> %s\n' "$*"; }

if [ "$CHECK" = 1 ]; then
    [ -x "$PY" ] || { echo "no venv at $VENV — run tutorial/tts/install.sh"; exit 1; }
    "$PY" - <<'PYEOF'
import importlib, sys
print(f"python {sys.version.split()[0]} at {sys.executable}")
for mod, label in [("torch", "torch"), ("chatterbox", "chatterbox-tts"), ("piper", "piper-tts")]:
    try:
        m = importlib.import_module(mod)
        print(f"  ok   {label} {getattr(m, '__version__', '')}".rstrip())
    except Exception as e:
        print(f"  --   {label} not installed ({type(e).__name__})")
try:
    import torch
    print(f"  cuda {'available' if torch.cuda.is_available() else 'not used (CPU build)'}")
except Exception:
    pass
PYEOF
    exit 0
fi

command -v python3 >/dev/null || { echo "python3 is required (3.10 or newer)"; exit 1; }
python3 - <<'PYEOF' || exit 1
import sys
if sys.version_info < (3, 10):
    print(f"python {sys.version.split()[0]} is too old: Chatterbox needs 3.10 or newer"); sys.exit(1)
PYEOF
python3 -c "import venv, ensurepip" 2>/dev/null || { echo "python3-venv is missing (sudo apt install python3-venv) — not installed here because that is a system package"; exit 1; }

if [ ! -x "$PY" ]; then
    say "Creating $VENV"
    python3 -m venv "$VENV"
fi
say "Upgrading pip"
"$PY" -m pip install --quiet --upgrade pip

# The extra index offers torch==X.Y.Z+cpu (or +cu126), which PEP 440 ranks above the plain X.Y.Z
# on PyPI, so Chatterbox's pinned Torch resolves to the wheel from that index.
say "Installing chatterbox-tts with Torch from $INDEX"
"$PY" -m pip install --quiet chatterbox-tts --extra-index-url "$INDEX"

if [ "$WITH_PIPER" = 1 ]; then
    say "Installing piper-tts and the Norwegian Bokmål voice"
    "$PY" -m pip install --quiet piper-tts
    VOICES="$VENV/piper-voices"; mkdir -p "$VOICES"
    if [ ! -f "$VOICES/no_NO-talesyntese-medium.onnx" ]; then
        if "$PY" -m piper.download_voices --help >/dev/null 2>&1; then
            "$PY" -m piper.download_voices --data-dir "$VOICES" no_NO-talesyntese-medium
        else
            BASE=https://huggingface.co/rhasspy/piper-voices/resolve/main/no/no_NO/talesyntese/medium
            curl -fsSL -o "$VOICES/no_NO-talesyntese-medium.onnx" "$BASE/no_NO-talesyntese-medium.onnx"
            curl -fsSL -o "$VOICES/no_NO-talesyntese-medium.onnx.json" "$BASE/no_NO-talesyntese-medium.onnx.json"
        fi
    fi
fi

say "Checking the imports"
"$0" --check
cat <<EOF

Done. In the repo: node tutorial/tts/preview.js --scenario oslo --chapter 6 --ref tutorial/voices/no-owner.wav
In a packed folder: see RUN.md. The first run downloads the model (about 2 GB) into ~/.cache/huggingface.
EOF
