# Roteador ensemble: rede neural própria + Naive Bayes, 50/50.
#
# A rede enxerga pedaços de palavra (bom com erro de digitação); o
# Naive Bayes enxerga contagem de palavras (bom com frase no estilo do
# treino). Juntos acertaram 97,9% nas 97 frases de teste, contra 95,9%
# da rede sozinha. Sem modelo-nb.json, cai para a rede sozinha.

import json
import math
import sys
from pathlib import Path

AQUI = Path(__file__).parent
sys.path.insert(0, str(AQUI.parent))

import jarvis_grande  # noqa: E402

_NB = None
try:
    _NB = json.loads((AQUI / "modelo-nb.json").read_text(encoding="utf-8"))
    _INDICE_NB = {p: i for i, p in enumerate(_NB["vocab"])}
except (OSError, ValueError):
    _NB = None


def _probs_nb(frase):
    idx = sorted({_INDICE_NB[p] for p in jarvis_grande.palavras(frase)
                  if p in _INDICE_NB})
    pontos = []
    for c in range(len(_NB["classes"])):
        total = _NB["log_prior"][c] + sum(_NB["log_probs"][c][i] for i in idx)
        pontos.append(total)
    maior = max(pontos)
    exps = [math.exp(p - maior) for p in pontos]
    soma = sum(exps)
    return [e / soma for e in exps]


def prever(frase):
    """Mesmo formato de jarvis_grande.prever: [(intenção, confiança%)]."""
    previsao_rede = jarvis_grande.prever(frase)
    if not previsao_rede or _NB is None:
        return previsao_rede
    probs_rede = dict(previsao_rede)
    probs_nb = _probs_nb(frase)
    combinado = []
    for i, classe in enumerate(_NB["classes"]):
        p = 0.5 * (probs_rede.get(classe, 0) / 100) + 0.5 * probs_nb[i]
        combinado.append((classe, 100 * p))
    return sorted(combinado, key=lambda item: item[1], reverse=True)
