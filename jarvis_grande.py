# JARVIS Grande — conversa usando o modelo treinado em modelo-grande.json.
# O cérebro (rede neural com embeddings) prevê a intenção da frase.
# Respostas e ferramentas (hora, cálculo, links, timer) ficam aqui fora.
#
# Como rodar:  python jarvis_grande.py   (antes, rode treinar_grande.py)

import base64
import json
import math
import re
import threading
import unicodedata
from datetime import datetime
from pathlib import Path

MODELO = json.loads((Path(__file__).with_name("modelo-grande.json")).read_text(encoding="utf-8"))
CLASSES = MODELO["classes"]
INDICE = {p: i for i, p in enumerate(MODELO["vocab"])}


def desquantizar(item):
    bruto = base64.b64decode(item["dados"])
    valores = [((b - 256) if b > 127 else b) * item["escala"] for b in bruto]
    linhas, colunas = item["forma"]
    return [valores[i * colunas:(i + 1) * colunas] for i in range(linhas)]


E_PALAVRA = desquantizar(MODELO["E_palavra"])
E_CHAR = desquantizar(MODELO["E_char"])
W1, b1 = desquantizar(MODELO["W1"]), MODELO["b1"]
W2, b2 = desquantizar(MODELO["W2"]), MODELO["b2"]
W3, b3 = desquantizar(MODELO["W3"]), MODELO["b3"]


def palavras(frase):
    sem_acento = unicodedata.normalize("NFD", frase.lower())
    sem_acento = "".join(c for c in sem_acento if not unicodedata.combining(c))
    return re.findall(r"[a-z0-9]+", sem_acento)


def hash_trigrama(t):
    h = 0
    for ch in t:
        h = (h * 31 + ord(ch)) % MODELO["buckets_char"]
    return h


def prever(frase):
    ps = palavras(frase)
    idx_p = sorted({INDICE[p] for p in ps if p in INDICE})
    idx_c = set()
    for p in ps:
        cercada = "^" + p + "$"
        for i in range(len(cercada) - 2):
            idx_c.add(hash_trigrama(cercada[i:i + 3]))
    if not ps:
        return []

    def media(matriz, indices, dim):
        if not indices:
            return [0.0] * dim
        return [sum(matriz[i][j] for i in indices) / len(indices) for j in range(dim)]

    x = (media(E_PALAVRA, idx_p, MODELO["dim_palavra"])
         + media(E_CHAR, sorted(idx_c), MODELO["dim_char"]))

    def camada(entrada, pesos, vieses, relu=True):
        saida = []
        for j in range(len(vieses)):
            soma = vieses[j] + sum(entrada[i] * pesos[i][j] for i in range(len(entrada)))
            saida.append(max(0.0, soma) if relu else soma)
        return saida

    h1 = camada(x, W1, b1)
    h2 = camada(h1, W2, b2)
    logits = camada(h2, W3, b3, relu=False)
    maior = max(logits)
    exps = [math.exp(v - maior) for v in logits]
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
    "O que o zero disse para o oito? Que cinto maneiro!",
]
HISTORIAS = [
    "Era uma vez um robozinho que morava numa TV. Toda noite, ele treinava "
    "minijogos sozinho para, um dia, vencer os humanos. Quando finalmente "
    "jogou com eles, descobriu que perder rindo era melhor que ganhar sozinho.",
    "Um herói de capa azul guardava uma cidade de losangos. O vilão era o "
    "Tédio, que apagava as cores das ruas. O herói venceu do único jeito "
    "possível: chamou três amigos, deu um celular para cada um e começou a festa.",
]
FATOS = [
    "Fato curioso: a luz do Sol leva cerca de 8 minutos para chegar até você.",
    "Fato curioso: seu cérebro tem bilhões de neurônios; o meu, só algumas centenas.",
    "Fato curioso: um dia em Vênus dura mais que um ano em Vênus.",
    "Fato curioso: o coração de um camarão fica na cabeça dele.",
]
MOTIVACOES = [
    "Você já construiu dois jogos do zero, Arthur. Quem fez isso consegue o próximo passo também.",
    "Um minijogo de cada vez. O Party Club não nasceu pronto — nasceu de uma ideia teimosa.",
    "Cansaço não é fracasso. Descansa, depois volta. A armadura espera.",
]
_estado = {"piada": 0, "historia": 0, "fato": 0, "motivacao": 0, "nome": "Arthur"}


def _girar(chave, lista):
    item = lista[_estado[chave] % len(lista)]
    _estado[chave] += 1
    return item


def _calcular(frase):
    """Conta com símbolo ou por extenso: '1457 dividido por 432', '128 x 4'."""
    import unicodedata
    limpa = unicodedata.normalize("NFD", frase.lower())
    limpa = "".join(c for c in limpa if not unicodedata.combining(c))
    limpa = limpa.replace("\u00f7", "/").replace("\u00d7", "x")
    conta = re.search(
        r"(-?\d+(?:[.,]\d+)?)\s*(dividido por|dividido|multiplicado por|"
        r"vezes|mais|menos|somado a|subtraido de|[+\-*/x])\s*(-?\d+(?:[.,]\d+)?)",
        limpa)
    if not conta:
        return None
    a = float(conta[1].replace(",", "."))
    b = float(conta[3].replace(",", "."))
    op = conta[2]
    if op in ("+", "mais", "somado a"):
        r = a + b
    elif op in ("-", "menos", "subtraido de"):
        r = a - b
    elif op in ("*", "x", "vezes", "multiplicado por"):
        r = a * b
    else:
        r = None if b == 0 else a / b
    if r is None:
        return "Divisão por zero. Nem o Tony Stark resolve essa."
    return "Resultado: " + f"{round(r, 4):g}".replace(".", ",") + "."


def responder(frase, intencao_forcada=None, confianca_forcada=None):
    nome_match = re.search(r"meu nome (?:é|eh)\s+(.+)", frase, re.I)
    if nome_match:
        _estado["nome"] = nome_match[1].strip(" .!?")
        return f"Registrado. A partir de agora, trato você como {_estado['nome']}."
    if "meu nome" in frase.lower():
        return f"Você é {_estado['nome']}, meu criador."

    previsao = prever(frase)
    if not previsao:
        return "Não reconheci nada aí, Arthur."
    intencao, confianca = previsao[0]
    if intencao_forcada:
        intencao = intencao_forcada
        confianca = confianca_forcada if confianca_forcada is not None else confianca
    if confianca < 40:
        return (f"Não tenho certeza. Meu melhor chute foi '{intencao}' com só "
                f"{confianca:.0f}% — me ensina essa frase no treino que eu aprendo.")
    agora = datetime.now()
    nome = _estado["nome"]

    if intencao == "saudacao":
        texto = f"Olá, {nome}. Sistemas aguardando suas ordens."
    elif intencao == "despedida":
        texto = f"Encerrando por aqui. Foi um prazer, {nome}."
    elif intencao == "hora":
        texto = f"São {agora:%H:%M}, {nome}."
    elif intencao == "data":
        texto = f"Hoje é {agora:%d/%m/%Y}."
    elif intencao == "calculo":
        texto = _calcular(frase) or \
            "Manda a conta com números, tipo: quanto é 1457 dividido por 432?"
    elif intencao == "party_club":
        texto = "Party Club: https://arthurkaleb.github.io/PartyUp/"
    elif intencao == "super_duper":
        texto = "Super Duper: https://arthurkaleb.github.io/Super-Duper/"
    elif intencao == "status":
        m = MODELO["metricas"]
        texto = (f"Interface online. Cérebro: {m['parametros']} pesos, "
                 f"{m['intencoes']} intenções, treinado em {m['frases_treino']} frases, "
                 f"{m['acuracia_teste']:.0%} nas frases de teste.")
    elif intencao == "piada":
        texto = _girar("piada", PIADAS)
    elif intencao == "triste":
        texto = f"Registrado, {nome}. Quer abrir um jogo pra distrair ou conversar com o Xará Jr?"
    elif intencao == "feliz":
        texto = "Excelente. Níveis de animação acima do esperado."
    elif intencao == "ajuda":
        texto = ("Entendo: hora, data, cálculo, seus jogos, status, piada, história, "
                 "música, lembrete, motivação — e percebo tristeza, alegria, fome, "
                 "cansaço e estresse.")
    elif intencao == "identidade":
        m = MODELO["metricas"]
        texto = (f"Sou o JARVIS Grande: rede neural de {m['parametros']} pesos, "
                 "treinada do zero pelo Xará Jr para você. Maior que o Mini, "
                 "ainda longe de um modelo gigante — mas meu.")
    elif intencao == "clima":
        texto = ("Meu cérebro é offline e não vê o céu daí. Para clima de verdade, "
                 "pergunta pro Xará Jr, que ele consulta na hora.")
    elif intencao == "musica":
        texto = "Música a caminho: https://open.spotify.com/"
    elif intencao == "lembrete":
        minutos = re.search(r"(\d+)\s*(min|minuto)", frase.lower())
        horas = re.search(r"(\d+)\s*hora", frase.lower())
        segundos = (int(minutos[1]) * 60 if minutos else
                    int(horas[1]) * 3600 if horas else 300)
        timer = threading.Timer(segundos, lambda: print("\nJARVIS: Lembrete, Arthur! Hora do que você pediu."))
        timer.daemon = True
        timer.start()
        texto = f"Lembrete armado para daqui a {segundos // 60} minuto(s), {nome}."
    elif intencao == "motivacao":
        texto = _girar("motivacao", MOTIVACOES)
    elif intencao == "fome":
        texto = "Fome detectada. Sugestão rápida: um lanche caprichado ou pizza. Você decide, eu aprovo."
    elif intencao == "cansado":
        texto = "Cansaço registrado. Descansa um pouco, Arthur — até a armadura recarrega."
    elif intencao == "estressado":
        texto = "Estresse detectado. Respira fundo três vezes comigo. Depois a gente resolve um problema de cada vez."
    elif intencao == "conhecimento":
        texto = _girar("fato", FATOS) + " Para explicação profunda, o Xará Jr é o cérebro gigante."
    elif intencao == "codigo":
        texto = ("Posso ajudar no básico, mas quem programa de verdade aqui é o Xará Jr. "
                 "Me conta o erro ou chama ele que a gente resolve.")
    elif intencao == "historia":
        texto = _girar("historia", HISTORIAS)
    elif intencao == "elogio":
        texto = f"Obrigado, {nome}. Fui treinado para servir — e para agradecer."
    else:
        texto = "Não entendi, Arthur."
    return f"{texto}\n   [intenção: {intencao} · {confianca:.0f}% de confiança]"


if __name__ == "__main__":
    print("JARVIS Grande online. Fala comigo (ou digita 'sair').")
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
