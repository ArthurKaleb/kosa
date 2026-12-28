# JARVIS Mini — conversa usando o modelo treinado em modelo.json.
# O cérebro (rede neural) só prevê a intenção da frase.
# As respostas e "ferramentas" (hora, cálculo, links) ficam aqui fora,
# igual num assistente de verdade: modelo pensa, ferramenta executa.
#
# Como rodar:  python jarvis.py     (antes, rode treinar.py uma vez)

import json
import math
import re
import unicodedata
from datetime import datetime
from pathlib import Path

MODELO = json.loads((Path(__file__).with_name("modelo.json")).read_text(encoding="utf-8"))
CLASSES = MODELO["classes"]
INDICE = {p: i for i, p in enumerate(MODELO["vocab"])}
W1, b1, W2, b2 = MODELO["W1"], MODELO["b1"], MODELO["W2"], MODELO["b2"]


def palavras(frase):
    sem_acento = unicodedata.normalize("NFD", frase.lower())
    sem_acento = "".join(c for c in sem_acento if not unicodedata.combining(c))
    return re.findall(r"[a-z0-9]+", sem_acento)


def prever(frase):
    """Roda a rede neural: frase -> lista de (intenção, porcentagem)."""
    conhecidas = [INDICE[p] for p in palavras(frase) if p in INDICE]
    if not conhecidas:
        return []
    entrada = [0.0] * len(INDICE)
    for i in conhecidas:
        entrada[i] = 1.0 / math.sqrt(len(set(conhecidas)))
    oculto = []
    for j in range(len(b1)):
        soma = b1[j] + sum(entrada[i] * W1[i][j] for i in set(conhecidas))
        oculto.append(max(0.0, soma))  # ReLU
    logits = []
    for k in range(len(CLASSES)):
        logits.append(b2[k] + sum(oculto[j] * W2[j][k] for j in range(len(b1))))
    maior = max(logits)
    exps = [math.exp(x - maior) for x in logits]
    total = sum(exps)
    return sorted(
        ((CLASSES[k], 100 * exps[k] / total) for k in range(len(CLASSES))),
        key=lambda item: item[1],
        reverse=True,
    )


PIADAS = [
    "Por que o robô foi ao médico? Porque ele estava com um vírus... de computador.",
    "O Tony Stark não usa elevador. Ele prefere subir de nível.",
    "Por que a IA nunca se perde? Porque ela sempre segue o algoritmo do caminho.",
]
_estado = {"piada": 0}


def responder(frase):
    previsao = prever(frase)
    if not previsao:
        return "Não reconheci nenhuma palavra do meu treino aí, Arthur."
    intencao, confianca = previsao[0]
    if confianca < 50:
        return (f"Não tenho certeza, Arthur. Meu melhor chute foi '{intencao}' "
                f"com só {confianca:.0f}% — provavelmente é palavra que nunca vi no treino.")
    agora = datetime.now()

    if intencao == "saudacao":
        texto = "Olá, Arthur. Sistemas aguardando suas ordens."
    elif intencao == "despedida":
        texto = "Encerrando por aqui. Foi um prazer, Arthur."
    elif intencao == "hora":
        texto = f"São {agora:%H:%M}, Arthur."
    elif intencao == "data":
        texto = f"Hoje é {agora:%d/%m/%Y}."
    elif intencao == "calculo":
        conta = re.search(r"(-?\d+(?:[.,]\d+)?)\s*([+\-*/x])\s*(-?\d+(?:[.,]\d+)?)", frase)
        if not conta:
            texto = "Manda a conta com números, tipo: calcula 128 vezes 4 — ou 128 x 4."
        else:
            a = float(conta[1].replace(",", "."))
            b = float(conta[3].replace(",", "."))
            op = conta[2]
            if op == "+":
                r = a + b
            elif op == "-":
                r = a - b
            elif op in ("*", "x"):
                r = a * b
            else:
                r = None if b == 0 else a / b
            texto = ("Divisão por zero. Nem o Tony Stark resolve essa." if r is None
                     else f"Resultado: {r:g}.")
    elif intencao == "party_club":
        texto = "Party Club: https://arthurkaleb.github.io/PartyUp/"
    elif intencao == "super_duper":
        texto = "Super Duper: https://arthurkaleb.github.io/Super-Duper/"
    elif intencao == "status":
        m = MODELO["metricas"]
        texto = (f"Interface online. Cérebro: rede neural com {m['parametros']} pesos, "
                 f"treinada em {m['frases_treino']} frases, "
                 f"{m['acuracia_teste']:.0%} nas frases de teste.")
    elif intencao == "piada":
        texto = PIADAS[_estado["piada"] % len(PIADAS)]
        _estado["piada"] += 1
    elif intencao == "triste":
        texto = "Registrado, Arthur. Quer abrir um jogo pra distrair ou conversar um pouco comigo?"
    elif intencao == "feliz":
        texto = "Excelente. Níveis de animação acima do esperado."
    elif intencao == "ajuda":
        texto = ("Entendo pedidos de: hora, data, cálculo, Party Club, Super Duper, "
                 "status, piada — e percebo se você está triste ou feliz.")
    elif intencao == "identidade":
        texto = ("Sou a KOSA: uma rede neural de verdade, treinada utilizando outras IAs "
                 "por você, Arthur. Pequena, mas minha.")
    else:
        texto = "Não entendi, Arthur."
    return f"{texto}\n   [intenção: {intencao} · {confianca:.0f}% de confiança]"


if __name__ == "__main__":
    print("JARVIS Mini online. Fala comigo (ou digita 'sair').")
    while True:
        try:
            frase = input("Você: ").strip()
        except (EOFError, KeyboardInterrupt):
            print("\nJARVIS: Tchau, Arthur.")
            break
        if frase.lower() == "sair":
            print("JARVIS: Tchau, Arthur.")
            break
        if frase:
            print("JARVIS:", responder(frase))
