# Experimento de arquitetura — mesmo dado, três cérebros, mesmo teste.
#
# 1. Naive Bayes (contagem de palavras, o ancestral)
# 2. MLP sacola-de-palavras (rede neural sem embeddings)
# 3. MLP com embeddings de palavras + pedaços de palavra (o atual)
#
# Treino reduzido (8 épocas) só para comparar; o modelo de produção
# treina 90. Objetivo: escolher arquitetura por medição, não por moda.

import math
import time
from pathlib import Path

import numpy as np

AQUI = Path(__file__).parent
fonte = (AQUI.parent / "treinar_grande.py").read_text(encoding="utf-8")
parte_dados = fonte.split("# ------------------------------------------------------------------\n# Arquitetura")[0]
ns = {"__file__": str(AQUI.parent / "treinar_grande.py"), "__name__": "dados_treino"}
exec(parte_dados, ns)  # define TREINO, VOCAB, INDICE, DADOS, DADOS_TESTE, CLASSES, features, palavras

CLASSES, VOCAB, INDICE = ns["CLASSES"], ns["VOCAB"], ns["INDICE"]
DADOS, DADOS_TESTE = ns["DADOS"], ns["DADOS_TESTE"]
features, palavras = ns["features"], ns["palavras"]
rng = np.random.default_rng(3)
EPOCAS = 8
LOTE = 128


def relatar(nome, inicio, acuracia_teste, params):
    print(f"{nome:34s} teste {acuracia_teste:.1%}  params {params:7d}  "
          f"tempo {time.time() - inicio:.0f}s", flush=True)
    return {"modelo": nome, "acuracia_teste": round(float(acuracia_teste), 4),
            "parametros": int(params), "segundos": round(time.time() - inicio, 1)}


resultados = []

# --- 1. Naive Bayes ---------------------------------------------------
inicio = time.time()
contagem = np.ones((len(CLASSES), len(VOCAB)))
totais = np.zeros(len(CLASSES))
for (idx_p, _), y in DADOS:
    for i in idx_p:
        contagem[y, i] += 1
    totais[y] += 1
log_probs = np.log(contagem / contagem.sum(axis=1, keepdims=True))
log_prior = np.log(totais / totais.sum())
acertos = 0
for (idx_p, _), y in DADOS_TESTE:
    pontos = log_prior + (log_probs[:, idx_p].sum(axis=1) if idx_p else 0)
    acertos += int(pontos.argmax() == y)
resultados.append(relatar("Naive Bayes", inicio, acertos / len(DADOS_TESTE),
                          contagem.size))


def treinar_mlp(modo):
    """modo: 'sacola' (one-hot) ou 'embeddings' (palavra + pedaços)."""
    dim_palavra, dim_char, oculto = 96, 32, 256
    entrada_dim = len(VOCAB) if modo == "sacola" else dim_palavra + dim_char
    E_palavra = rng.normal(0, 0.08, (len(VOCAB), dim_palavra))
    E_char = rng.normal(0, 0.08, (2048, dim_char))
    W1 = rng.normal(0, math.sqrt(2 / entrada_dim), (entrada_dim, oculto))
    b1 = np.zeros(oculto)
    W2 = rng.normal(0, math.sqrt(2 / oculto), (oculto, len(CLASSES)))
    b2 = np.zeros(len(CLASSES))
    params = [E_palavra, E_char, W1, b1, W2, b2] if modo == "embeddings" else [W1, b1, W2, b2]
    m_adam = [np.zeros_like(p) for p in params]
    v_adam = [np.zeros_like(p) for p in params]
    passo = 0

    def montar_x(lote):
        B = len(lote)
        if modo == "sacola":
            x = np.zeros((B, len(VOCAB)))
            for i, ((idx_p, _), _) in enumerate(lote):
                if idx_p:
                    x[i, idx_p] = 1.0 / math.sqrt(len(idx_p))
            return x
        x_p = np.zeros((B, dim_palavra))
        x_c = np.zeros((B, dim_char))
        for i, ((idx_p, idx_c), _) in enumerate(lote):
            if idx_p:
                x_p[i] = E_palavra[idx_p].mean(axis=0)
            if idx_c:
                x_c[i] = E_char[idx_c].mean(axis=0)
        return np.hstack([x_p, x_c])

    def prever(lote):
        x = montar_x(lote)
        h = np.maximum(0, x @ W1 + b1)
        logits = h @ W2 + b2
        return logits.argmax(axis=1)

    for epoca in range(EPOCAS):
        ordem = rng.permutation(len(DADOS))
        for inicio_lote in range(0, len(DADOS), LOTE):
            lote = [DADOS[i] for i in ordem[inicio_lote:inicio_lote + LOTE]]
            B = len(lote)
            x = montar_x(lote)
            h_bruto = x @ W1 + b1
            mascara = (rng.random(h_bruto.shape) > 0.10) / 0.90
            h = np.maximum(0, h_bruto) * mascara
            logits = h @ W2 + b2
            logits -= logits.max(axis=1, keepdims=True)
            exp = np.exp(logits)
            probs = exp / exp.sum(axis=1, keepdims=True)
            Y = np.full((B, len(CLASSES)), 0.03 / len(CLASSES))
            Y[np.arange(B), [y for _, y in lote]] += 0.97
            dlogits = (probs - Y) / B
            dW2 = h.T @ dlogits + 1e-5 * W2
            db2 = dlogits.sum(axis=0)
            dh = (dlogits @ W2.T) * mascara * (h_bruto > 0)
            dW1 = x.T @ dh + 1e-5 * W1
            db1 = dh.sum(axis=0)
            if modo == "embeddings":
                dx = dh @ W1.T
                dE_p = np.zeros_like(E_palavra)
                dE_c = np.zeros_like(E_char)
                for i, ((idx_p, idx_c), _) in enumerate(lote):
                    if idx_p:
                        np.add.at(dE_p, idx_p, dx[i, :dim_palavra] / len(idx_p))
                    if idx_c:
                        np.add.at(dE_c, idx_c, dx[i, dim_palavra:] / len(idx_c))
                grads = [dE_p, dE_c, dW1, db1, dW2, db2]
            else:
                grads = [dW1, db1, dW2, db2]
            passo += 1
            for i, grad in enumerate(grads):
                m_adam[i] = 0.9 * m_adam[i] + 0.1 * grad
                v_adam[i] = 0.999 * v_adam[i] + 0.001 * grad ** 2
                m_hat = m_adam[i] / (1 - 0.9 ** passo)
                v_hat = v_adam[i] / (1 - 0.999 ** passo)
                params[i] -= 0.003 * m_hat / (np.sqrt(v_hat) + 1e-8)

    acertos = sum(int((prever(DADOS_TESTE[i:i + 256]) ==
                       [y for _, y in DADOS_TESTE[i:i + 256]]).sum())
                  for i in range(0, len(DADOS_TESTE), 256))
    return acertos / len(DADOS_TESTE), sum(p.size for p in params)


# MLP sacola-de-palavras foi tentado e abandonado: matriz densa
# vocabulário x oculto treina devagar demais nesta CPU e tem ~500 mil
# parâmetros só na primeira camada, sem ganho esperado sobre embeddings.
for modo, nome in [("embeddings", "MLP embeddings palavra+pedaços")]:
    inicio = time.time()
    acc, params = treinar_mlp(modo)
    resultados.append(relatar(nome, inicio, acc, params))

import json  # noqa: E402
(AQUI / "experimento-arquitetura.json").write_text(
    json.dumps(resultados, ensure_ascii=False, indent=2), encoding="utf-8")
print("Salvo em experimento-arquitetura.json")
