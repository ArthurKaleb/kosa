# JARVIS Grande — API HTTP própria, sem nenhuma dependência externa.
#
# Rodando local:   python api.py            (abre a porta 8000)
# Numa hospedagem: a plataforma define a variável PORT e a API usa ela.
#
# Endpoints:
#   GET  /health              -> status e métricas do modelo
#   POST /chat                -> {"message": "que horas são?"}
#   GET  /chat?message=oi     -> mesmo, via URL
#   POST /v1/chat/completions -> formato compatível com a API da OpenAI,
#                                para plugar em ferramentas que já falam esse formato
#
# Segurança: defina a variável JARVIS_API_KEY para exigir o cabeçalho
# "X-API-Key: sua-chave" (ou "Authorization: Bearer sua-chave").
# Sem ela, a API fica aberta para qualquer um — só use assim em teste local.

import json
import os
import time
from collections import defaultdict, deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

import sys
import threading
from pathlib import Path

import jarvis_grande

sys.path.insert(0, str(Path(__file__).parent / "evolucao"))
from sistema import JarvisSistema  # noqa: E402

# Uma sessão por cliente (session_id), com memória longa compartilhada.
# JARVIS_USAR_LLM=1 liga o cérebro pré-treinado (llama-server local).
_SESSOES = {}
_TRAVA = threading.RLock()
_PASTA_MEMORIA = os.environ.get(
    "JARVIS_MEMORIA_DIR",
    str(Path(__file__).parent / "evolucao" / "memoria-dados"))


def _sessao(session_id):
    with _TRAVA:
        if session_id not in _SESSOES:
            _SESSOES[session_id] = JarvisSistema(pasta_memoria=_PASTA_MEMORIA)
        return _SESSOES[session_id]

CHAVE = os.environ.get("JARVIS_API_KEY", "")
LIMITE_POR_MINUTO = 60
_historico = defaultdict(deque)


def montar_resposta(mensagem, session_id="padrao"):
    previsao = jarvis_grande.prever(mensagem)
    # Sistema híbrido: memória + ferramentas + rede neural própria
    # (+ cérebro pré-treinado, se JARVIS_USAR_LLM=1)
    with _TRAVA:
        texto, intencao_sistema = _sessao(session_id).chat(mensagem)
    intencao, confianca = (previsao[0] if previsao else (None, 0.0))
    return {
        "response": texto,
        "intent": intencao_sistema or intencao,
        "confidence": round(confianca / 100, 4),
        "scores": [{"intent": c, "confidence": round(p / 100, 4)}
                   for c, p in previsao[:5]],
        "model": "jarvis-sistema",
    }


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass  # silêncio no console; tire esta linha se quiser ver os acessos

    def _enviar(self, codigo, obj):
        corpo = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(codigo)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, X-API-Key, Authorization")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Content-Length", str(len(corpo)))
        self.end_headers()
        self.wfile.write(corpo)

    def _autorizado(self):
        if not CHAVE:
            return True
        enviada = self.headers.get("X-API-Key", "")
        auth = self.headers.get("Authorization", "")
        if auth.lower().startswith("bearer "):
            enviada = auth[7:]
        return enviada == CHAVE

    def _dentro_do_limite(self):
        agora = time.time()
        fila = _historico[self.client_address[0]]
        while fila and fila[0] < agora - 60:
            fila.popleft()
        if len(fila) >= LIMITE_POR_MINUTO:
            return False
        fila.append(agora)
        return True

    def do_OPTIONS(self):
        self._enviar(204, {})

    def do_GET(self):
        rota = urlparse(self.path)
        if rota.path in ("/", "/health"):
            self._enviar(200, {
                "status": "online",
                "model": "jarvis-sistema",
                "metrics": jarvis_grande.MODELO["metricas"],
                "endpoints": ["POST /chat", "GET /chat?message=...",
                              "POST /v1/chat/completions", "GET /health"],
            })
        elif rota.path == "/chat":
            if not self._autorizado():
                return self._enviar(401, {"error": "chave de API inválida"})
            if not self._dentro_do_limite():
                return self._enviar(429, {"error": "muitas requisições, espera um pouco"})
            parametros = parse_qs(rota.query)
            mensagem = parametros.get("message", [""])[0].strip()
            if not mensagem:
                return self._enviar(400, {"error": "manda ?message=sua frase"})
            sessao = parametros.get("session_id", ["padrao"])[0]
            self._enviar(200, montar_resposta(mensagem, sessao))
        else:
            self._enviar(404, {"error": "rota não encontrada"})

    def do_POST(self):
        rota = urlparse(self.path).path
        if rota not in ("/chat", "/v1/chat/completions"):
            return self._enviar(404, {"error": "rota não encontrada"})
        if not self._autorizado():
            return self._enviar(401, {"error": "chave de API inválida"})
        if not self._dentro_do_limite():
            return self._enviar(429, {"error": "muitas requisições, espera um pouco"})
        tamanho = int(self.headers.get("Content-Length", 0))
        if tamanho > 16384:
            return self._enviar(413, {"error": "mensagem grande demais"})
        try:
            dados = json.loads(self.rfile.read(tamanho) or b"{}")
        except json.JSONDecodeError:
            return self._enviar(400, {"error": "JSON inválido"})

        if rota == "/chat":
            mensagem = str(dados.get("message", "")).strip()
            if not mensagem:
                return self._enviar(400, {"error": 'manda {"message": "sua frase"}'})
            sessao = str(dados.get("session_id", "padrao"))
            return self._enviar(200, montar_resposta(mensagem, sessao))

        # Formato compatível com OpenAI: pega a última mensagem do usuário
        mensagens = dados.get("messages", [])
        do_usuario = [m.get("content", "") for m in mensagens
                      if isinstance(m, dict) and m.get("role") == "user"]
        if not do_usuario:
            return self._enviar(400, {"error": "sem mensagem do usuário"})
        resultado = montar_resposta(str(do_usuario[-1]))
        self._enviar(200, {
            "id": "chatcmpl-jarvis",
            "object": "chat.completion",
            "model": "jarvis-sistema",
            "choices": [{
                "index": 0,
                "message": {"role": "assistant", "content": resultado["response"]},
                "finish_reason": "stop",
            }],
            "jarvis": {"intent": resultado["intent"],
                       "confidence": resultado["confidence"]},
        })


if __name__ == "__main__":
    porta = int(os.environ.get("PORT", "8000"))
    servidor = ThreadingHTTPServer(("0.0.0.0", porta), Handler)
    print(f"JARVIS Grande API ouvindo na porta {porta} "
          f"({'com chave' if CHAVE else 'SEM chave — só para teste local'})")
    servidor.serve_forever()
