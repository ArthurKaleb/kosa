#!/bin/sh
# Sobe o cérebro conversacional (llama-server) na porta 8766.
# Uso: ./iniciar-cerebro.sh [smol|qwen]   (padrão: smol, melhor PT-BR)
cd "$(dirname "$0")"
case "${1:-smol}" in
  qwen) MODELO="modelos/Qwen3.5-2B-Q4_K_M.gguf" ;;
  *)    MODELO="modelos/SmolLM3-Q4_K_M.gguf" ;;
esac
exec ./llama.cpp/llama-server -m "$MODELO" -c 4096 -t 4 \
  --host 127.0.0.1 --port 8766 --jinja
