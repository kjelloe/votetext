# Local dev tool for a Windows machine: creates .venv next to this script and installs Chatterbox.
#   .\install.ps1          CPU build of Torch
#   .\install.ps1 -Cuda    CUDA build (NVIDIA driver installed; the RTX 4090 renders a beat in seconds)
#   .\install.ps1 -Piper   also Piper + the Norwegian Bokmål voice
# Needs Python 3.10 or newer from python.org on PATH (py -3). Nothing is installed globally.
param([switch]$Cuda, [switch]$Piper)
$ErrorActionPreference = 'Stop'
$Here = Split-Path -Parent $MyInvocation.MyCommand.Path
$Venv = Join-Path $Here '.venv'
$Py = Join-Path $Venv 'Scripts\python.exe'

if (-not (Test-Path $Py)) {
    Write-Host '==> Creating .venv'
    & py -3 -m venv $Venv
}
Write-Host '==> Upgrading pip'
& $Py -m pip install --quiet --upgrade pip

$Index = if ($Cuda) { 'https://download.pytorch.org/whl/cu126' } else { 'https://download.pytorch.org/whl/cpu' }
Write-Host "==> Installing chatterbox-tts with Torch from $Index"
& $Py -m pip install --quiet chatterbox-tts --extra-index-url $Index

if ($Piper) {
    Write-Host '==> Installing piper-tts and the Norwegian Bokmål voice'
    & $Py -m pip install --quiet piper-tts
    $Voices = Join-Path $Venv 'piper-voices'
    New-Item -ItemType Directory -Force -Path $Voices | Out-Null
    $Base = 'https://huggingface.co/rhasspy/piper-voices/resolve/main/no/no_NO/talesyntese/medium'
    foreach ($f in 'no_NO-talesyntese-medium.onnx', 'no_NO-talesyntese-medium.onnx.json') {
        if (-not (Test-Path (Join-Path $Voices $f))) { Invoke-WebRequest -Uri "$Base/$f" -OutFile (Join-Path $Voices $f) }
    }
}

Write-Host '==> Checking the imports'
& $Py -c "import torch, chatterbox; print('torch', torch.__version__, '| cuda', torch.cuda.is_available())"
Write-Host 'Done. See RUN.md (packed) or README.md for the render command.'
