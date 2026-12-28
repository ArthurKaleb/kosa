# JARVIS Mini — treino de uma rede neural pequenininha, do zero.
#
# O que ela é: uma rede neural (perceptron multicamadas) que lê uma frase
# e prevê a INTENÇÃO dela entre 13 possibilidades: saudação, hora, cálculo,
# abrir o Party Club, triste, feliz etc.
#
# Como ela aprende: mostramos 208 frases com a resposta certa. A cada
# rodada (época), ela chuta, mede o erro e ajusta um pouquinho cada peso
# na direção de errar menos. Isso se repete 1200 vezes.
#
# Depois do treino, os pesos são salvos em modelo.json e CONGELADOS:
# conversando, ela não aprende mais nada. Para ensinar algo novo,
# adicione frases em TREINO e rode este arquivo de novo.
#
# Como rodar:  python treinar.py     (precisa do numpy)

import json
import math
import re
import unicodedata
from pathlib import Path

import numpy as np

# ------------------------------------------------------------------
# 1) OS DADOS DE TREINO — 13 intenções × 16 frases = 208 exemplos
# ------------------------------------------------------------------
TREINO = {
    "saudacao": [
        "oi jarvis", "ola tudo bem", "bom dia jarvis", "boa noite",
        "eae meu amigo", "opa fala ai", "oi boa tarde", "jarvis voce esta ai",
        "alo jarvis", "fala comigo", "oi tudo certo", "boa noite jarvis",
        "bom dia tudo bem", "e ai jarvis", "ola amigo", "oi de novo",
    ],
    "despedida": [
        "tchau jarvis", "ate logo", "vou dormir", "falou ate mais",
        "preciso ir agora", "ate amanha", "vou sair agora", "tchau meu amigo",
        "boa noite vou dormir", "encerrando por hoje", "ate depois jarvis",
        "vou descansar", "falou valeu tchau", "preciso desligar",
        "ate mais tarde", "fui tchau",
    ],
    "hora": [
        "que horas sao", "me diz a hora", "qual e a hora agora", "jarvis horas",
        "que hora e essa", "informa a hora atual", "pode me dizer as horas",
        "hora certa por favor", "quantas horas sao agora", "me passa a hora",
        "jarvis que horas", "quero saber a hora", "diz ai as horas",
        "horario atual por favor", "que horas marca ai", "me fala a hora",
    ],
    "data": [
        "que dia e hoje", "qual a data de hoje", "me diz a data",
        "jarvis qual dia e", "hoje e que dia", "data atual por favor",
        "que dia da semana e hoje", "me passa a data de hoje",
        "qual e o dia de hoje", "diz a data ai", "jarvis data",
        "quero saber o dia", "hoje e segunda ou terca", "em que dia estamos",
        "me fala a data", "calendario de hoje",
    ],
    "calculo": [
        "calcula dois mais dois", "quanto e dez vezes cinco",
        "faz uma conta para mim", "soma vinte com trinta",
        "multiplica sete por oito", "divide cem por quatro",
        "quanto da quinze menos seis", "calcula a soma disso",
        "resolve essa conta", "quanto e nove ao quadrado", "faz o calculo ai",
        "subtrai tres de dez", "quanto fica oito vezes oito",
        "soma esses numeros", "calcula quanto da", "me ajuda numa conta",
    ],
    "party_club": [
        "abre o party club", "quero jogar party club", "inicia o party club",
        "fala do party club", "vamos jogar party club",
        "abre meu jogo de minijogos", "quero uma partida de party club",
        "jarvis party club agora", "coloca o party club na tela",
        "bora party club", "abre o jogo da festa", "quero jogar os minijogos",
        "inicia a festa dos jogos", "party club por favor",
        "manda o link do party club", "vamos de party club hoje",
    ],
    "super_duper": [
        "abre o super duper", "quero jogar super duper",
        "inicia o quiz de arena", "fala do super duper",
        "vamos jogar super duper", "abre meu jogo de quiz",
        "quero uma batalha de perguntas", "jarvis super duper agora",
        "coloca o super duper na tela", "bora super duper",
        "abre o jogo das perguntas", "quero responder perguntas na arena",
        "inicia a batalha do quiz", "super duper por favor",
        "manda o link do super duper", "vamos de super duper hoje",
    ],
    "status": [
        "status dos sistemas", "como estao os sistemas", "diagnostico completo",
        "jarvis relatorio de status", "tudo funcionando ai",
        "verifica os sistemas", "como esta a armadura",
        "relatorio da interface", "sistemas online jarvis",
        "faz um diagnostico", "checa tudo ai", "estado dos modulos",
        "como anda o sistema", "verifica se esta tudo bem com voce",
        "status geral por favor", "relatorio completo jarvis",
    ],
    "piada": [
        "conta uma piada", "me faz rir", "quero uma piada", "jarvis piada ai",
        "conta algo engracado", "me diverte um pouco", "fala uma piada boa",
        "preciso rir um pouco", "conta uma piada de robo", "humor jarvis",
        "manda uma piada", "quero dar risada", "conta outra piada",
        "faz uma graca ai", "piada por favor", "me conta algo engracado",
    ],
    "triste": [
        "estou triste hoje", "estou mal", "quero chorar", "estou pra baixo",
        "nao estou feliz", "deu tudo errado", "estou desanimado",
        "hoje foi um dia ruim", "estou cansado e triste", "me sinto sozinho",
        "estou chateado com tudo", "bateu uma tristeza", "nao estou bem hoje",
        "estou decepcionado", "meu dia foi pessimo", "estou sem animo",
    ],
    "feliz": [
        "estou feliz hoje", "estou otimo", "nao estou triste", "nao estou mal",
        "ganhei e estou animado", "que dia bom", "estou alegre demais",
        "estou bem demais", "hoje estou contente", "me sinto otimo",
        "estou animado com tudo", "deu tudo certo hoje",
        "estou sorrindo a toa", "que alegria boa", "estou de bom humor",
        "me sinto feliz e leve",
    ],
    "ajuda": [
        "o que voce sabe fazer", "me ajuda jarvis", "quais sao seus comandos",
        "como voce funciona", "o que voce consegue fazer",
        "lista seus comandos", "preciso de ajuda", "como uso voce",
        "quais suas funcoes", "me mostra o que sabe", "ajuda ai jarvis",
        "o que da para pedir", "como converso com voce",
        "explica suas habilidades", "que comandos voce entende",
        "socorro jarvis ajuda",
    ],
    "identidade": [
        "quem e voce", "qual seu nome", "voce e o jarvis", "quem te criou",
        "voce pensa de verdade", "voce e uma ia", "quem te treinou",
        "de onde voce veio", "voce e inteligente", "qual sua origem",
        "me fala de voce", "voce e um robo", "quem fez voce",
        "voce tem consciencia", "apresenta voce ai", "o que voce e",
    ],
}

# Frases que ela NUNCA viu no treino, só para medir se aprendeu de verdade
TESTE = {
    "saudacao": ["oi de novo jarvis tudo certo", "boa tarde amigo",
                 "fala ai jarvis", "alo tudo bem por ai"],
    "despedida": ["vou descansar ate amanha", "tchau ate depois",
                  "preciso sair falou", "encerrando tchau jarvis"],
    "hora": ["jarvis me fala as horas ai", "qual horario agora",
             "diz a hora certa", "quantas horas marca"],
    "data": ["jarvis que dia estamos hoje", "me fala o dia de hoje",
             "qual data marca ai", "hoje e que dia da semana"],
    "calculo": ["quanto da vinte vezes tres", "calcula essa soma para mim",
                "faz a conta de dividir", "soma esses numeros ai"],
    "party_club": ["bora jogar os minijogos da festa",
                   "abre ai o party club por favor",
                   "quero party club na tela", "inicia meu jogo de festa"],
    "super_duper": ["bora responder perguntas na arena",
                    "abre ai o super duper por favor", "quero quiz na tela",
                    "inicia meu jogo de perguntas"],
    "status": ["jarvis checa os sistemas ai", "como estao os modulos hoje",
               "relatorio de status completo", "tudo online ai jarvis"],
    "piada": ["manda algo engracado ai", "quero rir conta uma",
              "piada de robo por favor", "me diverte com humor"],
    "triste": ["hoje estou chateado e sem animo", "bateu tristeza estou mal",
               "nao estou bem deu tudo errado", "me sinto pra baixo hoje"],
    "feliz": ["nao estou triste estou otimo", "hoje deu tudo certo estou alegre",
              "me sinto leve e contente", "estou de bom humor demais"],
    "ajuda": ["jarvis lista o que voce sabe fazer",
              "quais comandos da para pedir", "explica como uso voce",
              "preciso ajuda com suas funcoes"],
    "identidade": ["jarvis quem fez voce de verdade", "voce e robo ou ia",
                   "me apresenta sua origem", "qual nome te deram"],
}

CLASSES = list(TREINO.keys())


def palavras(frase):
    sem_acento = unicodedata.normalize("NFD", frase.lower())
    sem_acento = "".join(c for c in sem_acento if not unicodedata.combining(c))
    return re.findall(r"[a-z0-9]+", sem_acento)


# Vocabulário: todas as palavras que aparecem no treino
VOCAB = sorted({p for frases in TREINO.values() for f in frases for p in palavras(f)})
INDICE = {p: i for i, p in enumerate(VOCAB)}


def vetor(frase):
    """Frase -> lista de números: 1 onde a palavra aparece, 0 onde não."""
    v = np.zeros(len(VOCAB))
    for p in palavras(frase):
        if p in INDICE:
            v[INDICE[p]] = 1.0
    norma = math.sqrt(v.sum())
    return v / norma if norma else v


def montar(dados):
    X, y = [], []
    for classe, frases in dados.items():
        for frase in frases:
            X.append(vetor(frase))
            y.append(CLASSES.index(classe))
    return np.array(X), np.array(y)


X_treino, y_treino = montar(TREINO)
X_teste, y_teste = montar(TESTE)

# ------------------------------------------------------------------
# 2) A REDE NEURAL — entrada (vocabulário) -> 40 neurônios -> 13 saídas
#    Cada número em W1/W2 é um "peso": o conhecimento dela mora aí.
# ------------------------------------------------------------------
rng = np.random.default_rng(42)
OCULTOS = 40
W1 = rng.normal(0, math.sqrt(2 / len(VOCAB)), (len(VOCAB), OCULTOS))
b1 = np.zeros(OCULTOS)
W2 = rng.normal(0, math.sqrt(2 / OCULTOS), (OCULTOS, len(CLASSES)))
b2 = np.zeros(len(CLASSES))
params = [W1, b1, W2, b2]


def prever_probs(X):
    oculto = np.maximum(0, X @ W1 + b1)          # ReLU: corta negativos
    logits = oculto @ W2 + b2
    logits -= logits.max(axis=1, keepdims=True)
    exp = np.exp(logits)
    return exp / exp.sum(axis=1, keepdims=True)  # softmax: vira porcentagem


def acuracia(X, y):
    return float((prever_probs(X).argmax(axis=1) == y).mean())


# ------------------------------------------------------------------
# 3) O TREINO — chuta, mede o erro, ajusta os pesos (Adam), repete
# ------------------------------------------------------------------
EPOCAS = 1200
m_adam = [np.zeros_like(p) for p in params]
v_adam = [np.zeros_like(p) for p in params]
Y = np.eye(len(CLASSES))[y_treino] * 0.98 + 0.02 / len(CLASSES)  # suaviza o alvo

for epoca in range(1, EPOCAS + 1):
    oculto_bruto = X_treino @ W1 + b1
    oculto = np.maximum(0, oculto_bruto)
    logits = oculto @ W2 + b2
    logits -= logits.max(axis=1, keepdims=True)
    exp = np.exp(logits)
    probs = exp / exp.sum(axis=1, keepdims=True)

    dlogits = (probs - Y) / len(X_treino)
    dW2 = oculto.T @ dlogits + 1e-4 * W2
    db2 = dlogits.sum(axis=0)
    doculto = (dlogits @ W2.T) * (oculto_bruto > 0)
    dW1 = X_treino.T @ doculto + 1e-4 * W1
    db1 = doculto.sum(axis=0)

    for i, grad in enumerate([dW1, db1, dW2, db2]):
        m_adam[i] = 0.9 * m_adam[i] + 0.1 * grad
        v_adam[i] = 0.999 * v_adam[i] + 0.001 * grad ** 2
        m_hat = m_adam[i] / (1 - 0.9 ** epoca)
        v_hat = v_adam[i] / (1 - 0.999 ** epoca)
        params[i] -= 0.01 * m_hat / (np.sqrt(v_hat) + 1e-8)

    if epoca % 300 == 0:
        print(f"época {epoca:4d}  treino {acuracia(X_treino, y_treino):.1%}  "
              f"teste {acuracia(X_teste, y_teste):.1%}")

total_params = sum(p.size for p in params)
print(f"\nFrases de treino: {len(X_treino)} | vocabulário: {len(VOCAB)} palavras")
print(f"Neurônios ocultos: {OCULTOS} | pesos (parâmetros): {total_params}")
print(f"Acurácia no treino: {acuracia(X_treino, y_treino):.1%}")
print(f"Acurácia em frases nunca vistas: {acuracia(X_teste, y_teste):.1%}")

erros = []
for classe, frases in TESTE.items():
    for frase in frases:
        chute = CLASSES[int(prever_probs(vetor(frase).reshape(1, -1)).argmax())]
        if chute != classe:
            erros.append(f'  "{frase}" -> ela disse {chute}, era {classe}')
if erros:
    print("Erros no teste:")
    print("\n".join(erros))

# ------------------------------------------------------------------
# 4) CONGELAR — salva os pesos aprendidos em modelo.json
# ------------------------------------------------------------------
modelo = {
    "classes": CLASSES,
    "vocab": VOCAB,
    "W1": np.round(W1, 4).tolist(),
    "b1": np.round(b1, 4).tolist(),
    "W2": np.round(W2, 4).tolist(),
    "b2": np.round(b2, 4).tolist(),
    "metricas": {
        "frases_treino": int(len(X_treino)),
        "vocabulario": len(VOCAB),
        "parametros": int(total_params),
        "acuracia_treino": round(acuracia(X_treino, y_treino), 4),
        "acuracia_teste": round(acuracia(X_teste, y_teste), 4),
    },
}
destino = Path(__file__).with_name("modelo.json")
destino.write_text(json.dumps(modelo, ensure_ascii=False), encoding="utf-8")
print(f"\nModelo congelado salvo em {destino.name} ({destino.stat().st_size // 1024} KB)")
