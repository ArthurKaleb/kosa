# Treina o Naive Bayes que, em conjunto com a rede neural, forma o
# roteador ensemble do JARVIS Sistema.
#
# Medição que motivou isto (mesmas 97 frases de teste nunca vistas):
#   rede neural sozinha 95,9% · Naive Bayes sozinho 97,9% ·
#   ensemble 50/50 97,9% (e mais estável em frase fora do estilo).
#
# Uso: python treinar_nb.py  -> gera modelo-nb.json

import json
from pathlib import Path

import numpy as np

AQUI = Path(__file__).parent
fonte = (AQUI.parent / "treinar_grande.py").read_text(encoding="utf-8")
ns = {"__file__": str(AQUI.parent / "treinar_grande.py"), "__name__": "dados"}
exec(fonte.split("# ------------------------------------------------------------------\n# Arquitetura")[0], ns)

CLASSES, VOCAB, DADOS, DADOS_TESTE = (ns["CLASSES"], ns["VOCAB"],
                                      ns["DADOS"], ns["DADOS_TESTE"])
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
print(f"Naive Bayes: {acertos}/{len(DADOS_TESTE)} = "
      f"{acertos / len(DADOS_TESTE):.1%} no teste")

modelo = {
    "classes": CLASSES,
    "vocab": VOCAB,
    "log_prior": [round(float(v), 5) for v in log_prior],
    "log_probs": [[round(float(v), 4) for v in linha] for linha in log_probs],
    "metricas": {"frases_treino": len(DADOS), "intencoes": len(CLASSES),
                 "vocabulario": len(VOCAB),
                 "acuracia_teste": round(acertos / len(DADOS_TESTE), 4)},
}
(AQUI / "modelo-nb.json").write_text(
    json.dumps(modelo, ensure_ascii=False), encoding="utf-8")
print("modelo-nb.json salvo")
