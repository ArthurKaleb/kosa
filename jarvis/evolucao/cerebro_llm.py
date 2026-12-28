# Cérebro conversacional pré-treinado (transfer learning).
#
# Fala com um llama-server local (modelo GGUF quantizado, ex.:
# Qwen3.5-2B Q4_K_M) pela API compatível com OpenAI. Sem dependências.
#
# Papel dele no sistema híbrido: conversa aberta, explicação e
# conhecimento geral. Matemática, memória, lógica e comandos continuam
# nas ferramentas determinísticas do sistema.py, que não alucinam.
#
# Se o servidor não estiver no ar, devolve None e o sistema cai para a
# rede neural própria — nunca quebra a conversa.

import json
import os
import urllib.error
import urllib.request

URL_PADRAO = os.environ.get("JARVIS_LLM_URL", "http://127.0.0.1:8766")

SISTEMA_BASE = (
    "Você é o JARVIS, assistente pessoal do Arthur. Responda sempre em "
    "português brasileiro correto, natural e breve (no máximo 4 frases, "
    "salvo pedido contrário). Responda somente o que foi perguntado, sem "
    "mudar de assunto e sem mencionar jogos ou fatos do Arthur se a "
    "pergunta não for sobre isso. Entenda gírias, abreviações e erros de "
    "digitação. Se não souber algo, admita em vez de inventar. Nunca "
    "mostre raciocínio interno."
)


class CerebroLLM:
    def __init__(self, url=None, timeout=120):
        self.url = (url or URL_PADRAO).rstrip("/")
        self.timeout = timeout

    def disponivel(self):
        try:
            with urllib.request.urlopen(self.url + "/health", timeout=3) as r:
                return r.status == 200
        except (urllib.error.URLError, OSError):
            return False

    def conversar(self, historico, fatos=None, conhecimento=None,
                  max_tokens=140):
        """historico: [(papel, texto)] com papel 'usuario'/'jarvis'.
        fatos: dict de memória longa. conhecimento: trechos do RAG."""
        sistema = SISTEMA_BASE
        if fatos:
            linhas = "; ".join(f"{k}: {v}" for k, v in fatos.items()
                               if not k.startswith("aprendido:"))
            if linhas:
                sistema += f"\nO que você sabe do Arthur: {linhas}."
        if conhecimento:
            sistema += ("\nBase de conhecimento local (use se for relevante, "
                        "cite a fonte):\n" + conhecimento)
        mensagens = [{"role": "system", "content": sistema}]
        for papel, texto in historico[-6:]:
            mensagens.append({
                "role": "user" if papel == "usuario" else "assistant",
                "content": texto,
            })
        corpo = json.dumps({
            "messages": mensagens,
            "max_tokens": max_tokens,
            "temperature": 0.35,
            "top_p": 0.9,
            "repeat_penalty": 1.15,
            "chat_template_kwargs": {"enable_thinking": False},
        }).encode("utf-8")
        pedido = urllib.request.Request(
            self.url + "/v1/chat/completions", data=corpo,
            headers={"Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(pedido, timeout=self.timeout) as r:
                dados = json.loads(r.read().decode("utf-8"))
        except (urllib.error.URLError, OSError, ValueError):
            return None
        try:
            texto = dados["choices"][0]["message"]["content"].strip()
        except (KeyError, IndexError, TypeError):
            return None
        return texto or None
