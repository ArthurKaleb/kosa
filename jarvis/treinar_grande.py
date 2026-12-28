# JARVIS Grande — a maior versão que dá para treinar neste computador.
#
# Diferenças para o JARVIS Mini:
#   - 24 intenções (antes 13), incluindo clima, música, lembrete,
#     motivação, fome, cansaço, estresse, conhecimento, código,
#     história e elogio
#   - ~12 mil frases de treino geradas a partir de frases-base,
#     com gírias, abreviações (vc, tô, hj, pra) e erros de digitação
#   - embeddings de palavras + embeddings de pedaços de palavra
#     (trigramas de letras), para reconhecer palavra parecida
#   - duas camadas ocultas (256 e 128 neurônios)
#   - centenas de milhares de pesos (antes ~10 mil)
#
# Continua NÃO sendo nível Claude: modelo gigante tem bilhões de pesos
# e foi treinado em trilhões de palavras em milhares de GPUs por meses.
# Aqui é o máximo honesto de um computador comum, treinando do zero.
#
# Como rodar:  python treinar_grande.py     (precisa do numpy)

import ast
import base64
import json
import math
import random
import re
import unicodedata
from pathlib import Path

import numpy as np

AQUI = Path(__file__).parent

# Reaproveita as frases do JARVIS Mini lendo o treinar.py sem executá-lo
arvore = ast.parse((AQUI / "treinar.py").read_text(encoding="utf-8"))
BASE = {}
TESTE_BASE = {}
for no in arvore.body:
    if isinstance(no, ast.Assign) and isinstance(no.targets[0], ast.Name):
        if no.targets[0].id == "TREINO":
            BASE = ast.literal_eval(no.value)
        elif no.targets[0].id == "TESTE":
            TESTE_BASE = ast.literal_eval(no.value)

# Gírias e jeitos informais para as intenções que já existiam
EXTRA = {
    "saudacao": ["fala tu", "salve jarvis", "eai mano", "opa boa",
                 "salve salve", "oi sumido", "fala ai meu chapa", "eae beleza"],
    "despedida": ["fui mano", "vou nessa", "ate mais ver", "vou meter o pe",
                  "falou fui", "vou vazar", "ate daqui a pouco", "vou nessa jarvis"],
    "hora": ["que horas tem ai", "me atualiza das horas", "relogio ai jarvis",
             "horas agora mano", "que horas ta marcando", "passa o horario",
             "me diz que horas sao", "horario de agora"],
    "data": ["que dia ta hoje", "data de hj", "hj e que dia", "dia de hoje jarvis",
             "me atualiza da data", "calendario ai", "que data estamos",
             "dia da semana hj"],
    "calculo": ["faz as contas", "resolve a matematica", "quanto que da isso",
                "soma ai pra mim", "multiplica ai", "divide ai pra mim",
                "conta rapida jarvis", "matematica ai"],
    "party_club": ["abre o jogo de festa ai", "bora de minijogo",
                   "quero festa com os amigos jogo", "coloca os minijogos",
                   "party ai jarvis", "abre a festa",
                   "jogo pra jogar com amigos na tv", "minijogos agora"],
    "super_duper": ["abre o quiz ai", "bora de perguntas",
                    "quero batalha de quiz", "coloca as perguntas na tela",
                    "super ai jarvis", "abre a arena de perguntas",
                    "jogo de responder certo", "quiz agora"],
    "status": ["ta tudo certo ai dentro", "como ta o sistema",
               "checa a armadura ai", "relatorio ai", "sistemas tao online",
               "diagnostico ai mano", "como ta funcionando",
               "verifica tudo pra mim"],
    "piada": ["manda uma engracada", "conta uma pra rir", "humor ai mano",
              "quero rir jarvis", "piada boa ai", "faz graca",
              "conta outra engracada", "risada ai"],
    "triste": ["to bolado", "to pra baixo demais", "to deprimido", "to malzao",
               "bateu bad", "to na bad", "to chateadao", "to sem vontade de nada"],
    "feliz": ["to felizao", "to animadao", "to bemzao", "to de boa demais",
              "alegria total", "to contente demais", "ganhei to felizao",
              "to leve e feliz"],
    "ajuda": ["me da uma forca", "como te uso", "que tu sabe fazer",
              "lista ai o que faz", "ajuda eu jarvis", "comandos ai",
              "o que tu entende", "me explica tuas funcoes"],
    "identidade": ["quem e tu", "tu e robo", "quem te fez mano", "tu pensa mesmo",
                   "qual teu nome", "tu e ia mesmo", "de onde tu veio",
                   "se apresenta ai"],
}

# Intenções novas
NOVAS = {
    "clima": ["vai chover hoje", "como esta o tempo", "faz frio hoje",
              "previsao do tempo", "vai fazer sol amanha", "esta calor la fora",
              "tempo amanha jarvis", "vai chover amanha", "como ta o clima",
              "temperatura hoje", "leva guarda chuva", "clima de hoje",
              "previsao pra amanha", "ta frio ai fora", "sol ou chuva hoje",
              "como esta o tempo la fora", "vai esfriar hoje", "calor hoje jarvis",
              "tempo no fim de semana", "chove hoje a noite"],
    "musica": ["toca uma musica", "coloca uma musica", "quero ouvir musica",
               "toca um som ai", "musica pra animar", "coloca rock pra tocar",
               "quero escutar uma cancao", "som ai jarvis", "toca minha playlist",
               "musica relaxante por favor", "coloca um som", "quero ouvir um rock",
               "toca algo animado", "musica agora jarvis", "escutar musica",
               "coloca uma cancao boa", "som pra festa", "toca um hit",
               "quero musica alta", "playlist ai"],
    "lembrete": ["me lembra daqui a pouco", "cria um lembrete",
                 "me avisa em dez minutos", "lembra me de beber agua",
                 "coloca um alarme", "me acorda amanha cedo",
                 "avisa quando der a hora", "lembrete pra daqui uma hora",
                 "me chama daqui a pouco", "programa um aviso",
                 "me lembra de estudar", "alarme pra amanha", "me avisa mais tarde",
                 "cria alarme jarvis", "lembra de mim depois",
                 "me notifica daqui a pouco", "coloca timer",
                 "timer de cinco minutos", "me avisa no horario",
                 "agenda um lembrete"],
    "motivacao": ["me motiva ai", "preciso de motivacao",
                  "me da uma forca pra continuar", "fala algo motivador",
                  "nao quero desistir", "me anima pra estudar",
                  "preciso de animo", "motiva eu jarvis", "fala que eu consigo",
                  "me incentiva ai", "quero forca pra continuar",
                  "desanimo bateu me motiva", "me levanta o moral",
                  "frase motivadora", "me da coragem",
                  "preciso acreditar em mim", "me empurra pra frente",
                  "motivacao pra treinar", "me anima ai",
                  "fala algo pra eu nao parar"],
    "fome": ["estou com fome", "quero comer algo", "me sugere uma comida",
             "o que eu como hoje", "bateu a fome", "quero um lanche",
             "sugere um jantar", "estou faminto", "comida boa ai",
             "quero pizza hoje", "o que tem pra comer", "fome demais jarvis",
             "me indica um rango", "quero almocar", "sugere um lanche rapido",
             "to com uma fome", "comer o que agora", "ideia de comida",
             "quero um hamburguer", "rango ai jarvis"],
    "cansado": ["estou cansado", "to exausto", "preciso descansar",
                "estou com sono", "cansaco bateu", "to sem energia",
                "quero dormir um pouco", "estou esgotado", "sono demais",
                "to morto de cansaco", "preciso deitar", "estou fadigado",
                "energia zero jarvis", "to caindo de sono", "descansar um pouco",
                "estou muito cansado hoje", "corpo pesado de cansaco",
                "quero relaxar e dormir", "to exausto demais", "sono bateu forte"],
    "estressado": ["estou estressado", "to irritado", "estou com raiva",
                   "to nervoso demais", "estresse bateu", "estou ansioso",
                   "to tenso", "raiva demais jarvis",
                   "estou perdendo a paciencia", "ansiedade bateu",
                   "estou frustrado", "to de cabeca quente",
                   "nervos a flor da pele", "estou irritado com tudo",
                   "estresse total", "to ansioso demais", "preciso me acalmar",
                   "estou tenso demais", "raiva bateu forte",
                   "estou estressado demais"],
    "conhecimento": ["me explica um assunto", "quero aprender algo novo",
                     "o que e fotossintese", "como funciona a gravidade",
                     "me ensina ciencia", "explica historia pra mim",
                     "o que significa isso", "quero saber mais sobre o mundo",
                     "me conta um fato curioso", "como funciona a internet",
                     "o que e um buraco negro", "explica matematica pra mim",
                     "quero conhecimento jarvis", "me ensina algo",
                     "curiosidade cientifica ai", "como os avioes voam",
                     "o que e energia", "explica o universo",
                     "fato interessante ai", "me ensina um fato"],
    "codigo": ["me ajuda com codigo", "quero programar um jogo",
               "como faco um botao no site", "erro no meu codigo",
               "me ensina programacao", "como criar um site",
               "ajuda com javascript", "bug no jogo jarvis",
               "quero aprender a programar", "como funciona uma variavel",
               "codigo em python ai", "me ajuda a programar",
               "erro de programacao", "como faco um loop",
               "programar um minijogo", "ajuda com html e css",
               "meu codigo quebrou", "ensina codigo pra mim",
               "quero criar um app", "programacao jarvis"],
    "historia": ["conta uma historia", "quero ouvir uma historia",
                 "inventa uma historia", "historia de aventura ai",
                 "me conta um conto", "historia antes de dormir",
                 "cria uma historia de robo", "conta historia engracada",
                 "quero uma narrativa", "historia do jarvis",
                 "inventa um conto", "me conta uma aventura",
                 "historia curta ai", "cria personagens pra historia",
                 "conta de um heroi", "historia de ficcao",
                 "me entretem com historia", "narrativa ai jarvis",
                 "conta um causo", "historia nova por favor"],
    "elogio": ["voce e muito bom", "jarvis voce e demais", "parabens jarvis",
               "voce mandou bem", "que assistente incrivel",
               "voce e inteligente demais", "gostei de voce jarvis",
               "voce e o melhor", "trabalho bem feito", "voce arrasou",
               "muito obrigado voce e otimo", "jarvis voce e fera",
               "que legal voce", "voce me ajudou muito",
               "parabens pelo trabalho", "voce e top jarvis",
               "adorei sua ajuda", "voce e incrivel", "mandou muito bem",
               "obrigado jarvis voce e demais"],
}

TESTE_EXTRA = {
    "clima": ["sera que chove mais tarde", "tempo ta bom pra sair", "frio ou calor hj"],
    "musica": ["solta um som pra animar", "quero escutar algo legal", "playlist pra festa ai"],
    "lembrete": ["me avisa daqui dez min", "timer ai jarvis", "lembra eu de estudar depois"],
    "motivacao": ["fala algo pra eu continuar", "preciso coragem pra seguir", "me levanta moral ai"],
    "fome": ["bateu uma fome monstra", "ideia de rango rapido", "quero comer um lanche"],
    "cansado": ["to morto quero deitar", "sono ta pegando forte", "energia acabou jarvis"],
    "estressado": ["to de cabeca quente hoje", "ansiedade ta forte", "perdi a paciencia total"],
    "conhecimento": ["explica buraco negro facil", "fato curioso do universo", "como aviao voa"],
    "codigo": ["meu jogo deu bug no codigo", "ensina loop em javascript", "quero programar site"],
    "historia": ["inventa conto de heroi", "historia curta de robo", "conta aventura ai"],
    "elogio": ["tu mandou bem demais", "jarvis tu e fera", "parabens tu e incrivel"],
    "saudacao": ["salve mano beleza"],
    "despedida": ["vou vazar falou"],
    "hora": ["relogio ai que horas"],
    "data": ["hj e que dia mesmo"],
    "calculo": ["faz as contas ai pra mim"],
    "party_club": ["bora minijogo com amigos"],
    "super_duper": ["quiz de perguntas agora"],
    "status": ["checa armadura ai"],
    "piada": ["manda engracada pra rir"],
    "triste": ["to na bad hoje"],
    "feliz": ["to felizao demais"],
    "identidade": ["quem e tu mano"],
}

for classe, frases in EXTRA.items():
    BASE[classe] = BASE[classe] + frases
BASE.update(NOVAS)
CLASSES = list(BASE.keys())

TESTE = {c: list(f) for c, f in TESTE_BASE.items()}
for classe, frases in TESTE_EXTRA.items():
    TESTE.setdefault(classe, []).extend(frases)


def palavras(frase):
    sem_acento = unicodedata.normalize("NFD", frase.lower())
    sem_acento = "".join(c for c in sem_acento if not unicodedata.combining(c))
    return re.findall(r"[a-z0-9]+", sem_acento)


# ------------------------------------------------------------------
# Aumento de dados: cada frase-base vira muitas variações com
# prefixo/sufixo, gíria/abreviação e erro de digitação.
# ------------------------------------------------------------------
rng = random.Random(42)
PREFIXOS = ["", "", "jarvis", "ei jarvis", "por favor", "mano", "ai jarvis", "oi jarvis"]
SUFIXOS = ["", "", "por favor", "ai", "pra mim", "agora", "jarvis", "mano"]
TROCAS = {
    "estou": ["to", "tou"], "voce": ["vc", "tu"], "esta": ["ta"],
    "para": ["pra"], "muito": ["muito", "mo"], "quero": ["queria", "quero"],
    "hoje": ["hj"], "por": ["por"], "obrigado": ["valeu"],
    "triste": ["bolado", "deprimido"], "feliz": ["felizao"],
    "cansado": ["exausto"], "amigo": ["mano"],
}


def giria(frase):
    return " ".join(rng.choice(TROCAS.get(p, [p])) for p in palavras(frase))


def erro_digitacao(frase):
    ps = palavras(frase)
    longas = [i for i, p in enumerate(ps) if len(p) >= 5]
    if not longas:
        return frase
    i = rng.choice(longas)
    p = ps[i]
    corte = rng.randrange(1, len(p) - 1)
    ps[i] = p[:corte] + p[corte + 1:] if rng.random() < 0.7 else p[:corte] + p[corte] + p[corte:]
    return " ".join(ps)


def variantes(frase, quantidade=24):
    saida = {frase}
    tentativas = 0
    while len(saida) < quantidade and tentativas < quantidade * 6:
        tentativas += 1
        f = frase
        r = rng.random()
        if r < 0.35:
            f = giria(f)
        elif r < 0.5:
            f = erro_digitacao(f)
        elif r < 0.6:
            f = erro_digitacao(giria(f))
        pre, suf = rng.choice(PREFIXOS), rng.choice(SUFIXOS)
        saida.add(" ".join(x for x in [pre, f, suf] if x).strip())
    return saida


TREINO = []
for classe, frases in BASE.items():
    for frase in frases:
        for v in variantes(frase):
            TREINO.append((v, classe))
rng.shuffle(TREINO)

VOCAB = sorted({p for frase, _ in TREINO for p in palavras(frase)})
INDICE = {p: i for i, p in enumerate(VOCAB)}
BUCKETS_CHAR = 2048


def hash_trigrama(t):
    h = 0
    for ch in t:
        h = (h * 31 + ord(ch)) % BUCKETS_CHAR
    return h


def features(frase):
    ps = palavras(frase)
    idx_palavras = sorted({INDICE[p] for p in ps if p in INDICE})
    idx_char = set()
    for p in ps:
        cercada = "^" + p + "$"
        for i in range(len(cercada) - 2):
            idx_char.add(hash_trigrama(cercada[i:i + 3]))
    return idx_palavras, sorted(idx_char)


DADOS = [(features(f), CLASSES.index(c)) for f, c in TREINO]
DADOS_TESTE = [(features(f), CLASSES.index(c))
               for c, frases in TESTE.items() for f in frases]

# ------------------------------------------------------------------
# Arquitetura: embeddings -> 256 -> 128 -> 24 intenções
# ------------------------------------------------------------------
DIM_PALAVRA, DIM_CHAR, OCULTO1, OCULTO2 = 96, 32, 256, 128
np_rng = np.random.default_rng(7)


def init(fan_in, fan_out):
    return np_rng.normal(0, math.sqrt(2 / fan_in), (fan_in, fan_out)).astype(np.float64)


E_palavra = np_rng.normal(0, 0.08, (len(VOCAB), DIM_PALAVRA))
E_char = np_rng.normal(0, 0.08, (BUCKETS_CHAR, DIM_CHAR))
W1, b1 = init(DIM_PALAVRA + DIM_CHAR, OCULTO1), np.zeros(OCULTO1)
W2, b2 = init(OCULTO1, OCULTO2), np.zeros(OCULTO2)
W3, b3 = init(OCULTO2, len(CLASSES)), np.zeros(len(CLASSES))
params = [E_palavra, E_char, W1, b1, W2, b2, W3, b3]


def forward(lote, treinar=False):
    B = len(lote)
    x_palavra = np.zeros((B, DIM_PALAVRA))
    x_char = np.zeros((B, DIM_CHAR))
    for i, ((idx_p, idx_c), _) in enumerate(lote):
        if idx_p:
            x_palavra[i] = E_palavra[idx_p].mean(axis=0)
        if idx_c:
            x_char[i] = E_char[idx_c].mean(axis=0)
    x = np.hstack([x_palavra, x_char])
    h1_bruto = x @ W1 + b1
    h1 = np.maximum(0, h1_bruto)
    mascara1 = None
    if treinar:
        mascara1 = (np_rng.random(h1.shape) > 0.10) / 0.90
        h1 = h1 * mascara1
    h2_bruto = h1 @ W2 + b2
    h2 = np.maximum(0, h2_bruto)
    mascara2 = None
    if treinar:
        mascara2 = (np_rng.random(h2.shape) > 0.10) / 0.90
        h2 = h2 * mascara2
    logits = h2 @ W3 + b3
    logits -= logits.max(axis=1, keepdims=True)
    exp = np.exp(logits)
    probs = exp / exp.sum(axis=1, keepdims=True)
    cache = (x, h1_bruto, mascara1, h1, h2_bruto, mascara2, h2, probs)
    return probs, cache


def acuracia(dados):
    acertos = 0
    for i in range(0, len(dados), 256):
        lote = dados[i:i + 256]
        probs, _ = forward(lote)
        acertos += int((probs.argmax(axis=1) == [y for _, y in lote]).sum())
    return acertos / len(dados)


# ------------------------------------------------------------------
# Treino com Adam, em lotes, por muitas épocas
# ------------------------------------------------------------------
EPOCAS, LOTE = 90, 128
m_adam = [np.zeros_like(p) for p in params]
v_adam = [np.zeros_like(p) for p in params]
passo = 0

print(f"Frases-base: {sum(len(f) for f in BASE.values())} | "
      f"com variações: {len(TREINO)} | intenções: {len(CLASSES)}")
print(f"Vocabulário: {len(VOCAB)} palavras | teste: {len(DADOS_TESTE)} frases nunca vistas")

for epoca in range(1, EPOCAS + 1):
    ordem = np_rng.permutation(len(DADOS))
    lr = 0.003 * (0.5 * (1 + math.cos(math.pi * (epoca - 1) / EPOCAS))) + 0.0002
    for inicio in range(0, len(DADOS), LOTE):
        lote = [DADOS[i] for i in ordem[inicio:inicio + LOTE]]
        B = len(lote)
        probs, (x, h1_bruto, mascara1, h1, h2_bruto, mascara2, h2, _) = forward(lote, treinar=True)
        Y = np.full((B, len(CLASSES)), 0.03 / len(CLASSES))
        Y[np.arange(B), [y for _, y in lote]] += 0.97

        dlogits = (probs - Y) / B
        dW3 = h2.T @ dlogits + 1e-5 * W3
        db3 = dlogits.sum(axis=0)
        dh2 = (dlogits @ W3.T) * mascara2 * (h2_bruto > 0)
        dW2 = h1.T @ dh2 + 1e-5 * W2
        db2 = dh2.sum(axis=0)
        dh1 = (dh2 @ W2.T) * mascara1 * (h1_bruto > 0)
        dW1 = x.T @ dh1 + 1e-5 * W1
        db1 = dh1.sum(axis=0)
        dx = dh1 @ W1.T
        dE_palavra = np.zeros_like(E_palavra)
        dE_char = np.zeros_like(E_char)
        for i, ((idx_p, idx_c), _) in enumerate(lote):
            if idx_p:
                np.add.at(dE_palavra, idx_p, dx[i, :DIM_PALAVRA] / len(idx_p))
            if idx_c:
                np.add.at(dE_char, idx_c, dx[i, DIM_PALAVRA:] / len(idx_c))

        passo += 1
        for i, grad in enumerate([dE_palavra, dE_char, dW1, db1, dW2, db2, dW3, db3]):
            m_adam[i] = 0.9 * m_adam[i] + 0.1 * grad
            v_adam[i] = 0.999 * v_adam[i] + 0.001 * grad ** 2
            m_hat = m_adam[i] / (1 - 0.9 ** passo)
            v_hat = v_adam[i] / (1 - 0.999 ** passo)
            params[i] -= lr * m_hat / (np.sqrt(v_hat) + 1e-8)

    if epoca % 15 == 0 or epoca == 1:
        print(f"época {epoca:3d}/{EPOCAS}  teste {acuracia(DADOS_TESTE):.1%}", flush=True)

acc_treino = acuracia(DADOS[:2000])
acc_teste = acuracia(DADOS_TESTE)
total_params = sum(p.size for p in params)
print(f"\nPesos (parâmetros): {total_params}")
print(f"Acurácia (amostra do treino): {acc_treino:.1%}")
print(f"Acurácia em frases nunca vistas: {acc_teste:.1%}")

erros = []
for classe, frases in TESTE.items():
    for frase in frases:
        probs, _ = forward([(features(frase), 0)])
        chute = CLASSES[int(probs.argmax())]
        if chute != classe:
            erros.append(f'  "{frase}" -> {chute} (era {classe}, {probs.max():.0%})')
if erros:
    print("Erros no teste:")
    print("\n".join(erros))

# ------------------------------------------------------------------
# Congelar: pesos quantizados em int8 (arquivo bem menor)
# ------------------------------------------------------------------
def quantizar(matriz):
    escala = float(np.abs(matriz).max() / 127) or 1.0
    q = np.clip(np.round(matriz / escala), -127, 127).astype(np.int8)
    return {
        "forma": list(matriz.shape),
        "escala": escala,
        "dados": base64.b64encode(q.tobytes()).decode(),
    }


modelo = {
    "classes": CLASSES,
    "vocab": VOCAB,
    "buckets_char": BUCKETS_CHAR,
    "dim_palavra": DIM_PALAVRA,
    "dim_char": DIM_CHAR,
    "E_palavra": quantizar(E_palavra),
    "E_char": quantizar(E_char),
    "W1": quantizar(W1), "b1": np.round(b1, 5).tolist(),
    "W2": quantizar(W2), "b2": np.round(b2, 5).tolist(),
    "W3": quantizar(W3), "b3": np.round(b3, 5).tolist(),
    "metricas": {
        "frases_base": int(sum(len(f) for f in BASE.values())),
        "frases_treino": int(len(TREINO)),
        "intencoes": len(CLASSES),
        "vocabulario": len(VOCAB),
        "parametros": int(total_params),
        "epocas": EPOCAS,
        "acuracia_teste": round(acc_teste, 4),
    },
}
destino = AQUI / "modelo-grande.json"
destino.write_text(json.dumps(modelo, ensure_ascii=False), encoding="utf-8")
print(f"\nModelo congelado salvo em {destino.name} ({destino.stat().st_size // 1024} KB)")
