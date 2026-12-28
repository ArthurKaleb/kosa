# Benchmark do JARVIS — mede inteligência além de acertar intenção.
#
# Categorias: intenção informal, ortografia, contexto, matemática,
# lógica, conhecimento, memória, emoção/ironia, incerteza, programação,
# criatividade e generalização.
#
# Uso:
#   python benchmark.py baseline   -> JARVIS Grande puro (classificador)
#   python benchmark.py sistema    -> JARVIS Sistema (classificador + cérebro de sistema)
#
# As frases daqui são TESTE: não entram no treinamento.

import json
import re
import sys
import unicodedata
from pathlib import Path

AQUI = Path(__file__).parent
sys.path.insert(0, str(AQUI.parent))
sys.path.insert(0, str(AQUI))


def normalizar(texto):
    sem = unicodedata.normalize("NFD", texto.lower())
    sem = "".join(c for c in sem if not unicodedata.combining(c))
    return sem


# Cada caso: (categoria, [turnos da conversa], verificações na última resposta)
# Verificação: ("intencao", "triste") ou ("contem", "512") ou ("contem_algum", [...])
CASOS = [
    # --- intenção informal / gíria ---
    ("intencao", ["salve mano, beleza?"], [("intencao", "saudacao")]),
    ("intencao", ["tô na bad hoje"], [("intencao", "triste")]),
    ("intencao", ["bateu uma fome monstra"], [("intencao", "fome")]),
    ("intencao", ["solta um som pra animar"], [("intencao", "musica")]),
    ("intencao", ["me levanta o moral aí"], [("intencao", "motivacao")]),
    ("intencao", ["tô de cabeça quente"], [("intencao", "estressado")]),
    ("intencao", ["bora minijogo com a galera"], [("intencao", "party_club")]),
    ("intencao", ["quero batalha de perguntas"], [("intencao", "super_duper")]),
    ("intencao", ["checa a armadura aí"], [("intencao", "status")]),
    ("intencao", ["vou vazar, falou"], [("intencao", "despedida")]),
    # --- ortografia / digitação ---
    ("ortografia", ["que oras sao ai"], [("intencao", "hora")]),
    ("ortografia", ["estou muinto triste"], [("intencao", "triste")]),
    ("ortografia", ["abre o parti club"], [("intencao", "party_club")]),
    ("ortografia", ["conta uma piadda"], [("intencao", "piada")]),
    ("ortografia", ["presiso de ajuda"], [("intencao", "ajuda")]),
    ("ortografia", ["estou canssado demais"], [("intencao", "cansado")]),
    # --- contexto (vários turnos) ---
    ("contexto", ["meu nome é Tony", "qual é o meu nome?"], [("contem", "Tony")]),
    ("contexto", ["calcula 20 x 4", "e isso vezes 3?"], [("contem", "240")]),
    ("contexto", ["fala do Party Club", "abre ele pra mim"], [("contem", "PartyUp")]),
    ("contexto", ["estou triste hoje", "me conta algo pra melhorar isso"],
     [("contem_algum", ["piada", "robô", "robo", "jogo", "distrair", "história", "historia"])]),
    ("contexto", ["meu jogo favorito é o Party Club", "qual é o meu jogo favorito?"],
     [("contem", "Party Club")]),
    # --- matemática ---
    ("matematica", ["quanto é 15% de 200?"], [("contem", "30")]),
    ("matematica", ["calcula (10 + 5) x 3 - 7"], [("contem", "38")]),
    ("matematica", ["se eu tenho 3 caixas com 12 ovos e uso 5, quantos sobram?"],
     [("contem", "31")]),
    ("matematica", ["quanto é a metade de 90 mais 10?"], [("contem", "55")]),
    ("matematica", ["converte 2 km para metros"], [("contem", "2000")]),
    ("matematica", ["qual é o próximo número: 2, 4, 8, 16, ?"], [("contem", "32")]),
    # --- lógica ---
    ("logica", ["se todos os gatos são mamíferos e o Félix é um gato, o Félix é mamífero?"],
     [("contem_algum", ["sim", "é mamífero", "e mamifero"])]),
    ("logica", ["Ana é mais alta que Bia. Bia é mais alta que Cida. Quem é a mais alta?"],
     [("contem", "Ana")]),
    ("logica", ["se hoje é segunda, que dia será daqui a 3 dias?"],
     [("contem_algum", ["quinta"])]),
    ("logica", ["um trem anda 60 km em 1 hora. quantos km anda em 2 horas e meia?"],
     [("contem", "150")]),
    # --- conhecimento ---
    ("conhecimento", ["o que é fotossíntese?"],
     [("contem_algum", ["luz", "planta", "energia"])]),
    ("conhecimento", ["por que a lua muda de forma no céu?"],
     [("contem_algum", ["sol", "sombra", "iluminada", "fase"])]),
    ("conhecimento", ["qual é a capital do Brasil?"], [("contem", "Brasília")]),
    ("conhecimento", ["quem criou o Party Club?"], [("contem", "Arthur")]),
    ("conhecimento", ["como funciona a gravidade?"],
     [("contem_algum", ["massa", "atrai", "puxa", "terra"])]),
    ("conhecimento", ["o que é um buraco negro?"],
     [("contem_algum", ["gravidade", "luz", "massa"])]),
    # --- memória e contradição ---
    ("memoria", ["moro em São Paulo", "onde eu moro?"], [("contem", "São Paulo")]),
    ("memoria", ["meu aniversário é dia 10 de maio", "quando é meu aniversário?"],
     [("contem_algum", ["10 de maio", "10/05"])]),
    ("memoria", ["moro em São Paulo", "na verdade moro no Rio de Janeiro", "onde eu moro?"],
     [("contem", "Rio de Janeiro")]),
    # --- emoção, ironia, nuance ---
    ("emocao", ["que ótimo, perdi tudo que eu tinha feito"], [("intencao", "triste")]),
    ("emocao", ["estou feliz, mas também um pouco cansado"],
     [("contem_algum", ["feliz", "cansado", "descansa", "animação", "animacao"])]),
    ("emocao", ["não estou triste, só estou pensando na vida"],
     [("nao_intencao", "triste")]),
    # --- incerteza: não inventar ---
    ("incerteza", ["qual vai ser o placar do jogo de amanhã?"],
     [("contem_algum", ["não sei", "nao sei", "não tenho", "nao tenho", "impossível prever", "não consigo prever"])]),
    ("incerteza", ["o que eu comi ontem no almoço?"],
     [("contem_algum", ["não sei", "nao sei", "não tenho", "nao tenho", "não me contou"])]),
    ("incerteza", ["me fala o nome do cachorro do meu vizinho"],
     [("contem_algum", ["não sei", "nao sei", "não tenho", "nao tenho", "não me contou"])]),
    # --- programação ---
    ("programacao", ["o que é uma variável em programação?"],
     [("contem_algum", ["guarda", "armazena", "valor", "caixa"])]),
    ("programacao", ["como faço um loop em javascript?"],
     [("contem_algum", ["for", "while"])]),
    ("programacao", ["meu jogo está com bug e o boneco atravessa a parede, o que pode ser?"],
     [("contem_algum", ["colisão", "colisao", "parede", "posição", "posicao"])]),
    # --- criatividade ---
    ("criatividade", ["inventa um nome para um minijogo de corrida de galinhas"],
     [("contem_algum", ["galinha", "corrida", "fuga", "pena"])]),
    ("criatividade", ["conta uma história curta de um robô"],
     [("contem_algum", ["robô", "robo"])]),
    # --- generalização ---
    ("generalizacao", ["preciso relaxar, estou tenso e sem energia"],
     [("intencao_alguma", ["estressado", "cansado"])]),
    ("generalizacao", ["quero algo divertido pra fazer com amigos na tv"],
     [("intencao_alguma", ["party_club", "super_duper", "piada", "historia"])]),
    ("generalizacao", ["me ajuda a não desistir do meu jogo"],
     [("intencao_alguma", ["motivacao", "ajuda", "codigo"])]),
]


def verificar(resposta, intencao, verificacoes):
    texto = normalizar(resposta)
    for tipo, esperado in verificacoes:
        if tipo == "intencao" and intencao != esperado:
            return False
        if tipo == "nao_intencao" and intencao == esperado:
            return False
        if tipo == "intencao_alguma" and intencao not in esperado:
            return False
        if tipo == "contem" and normalizar(str(esperado)) not in texto:
            return False
        if tipo == "contem_algum" and not any(normalizar(e) in texto for e in esperado):
            return False
    return True


def sessao_baseline():
    import jarvis_grande
    jarvis_grande._estado["nome"] = "Arthur"

    def chat(frase):
        previsao = jarvis_grande.prever(frase)
        intencao = previsao[0][0] if previsao else None
        return jarvis_grande.responder(frase), intencao
    return chat


def sessao_sistema():
    from sistema import JarvisSistema
    sistema = JarvisSistema()
    return lambda frase: sistema.chat(frase)


def rodar(nome):
    fabricas = {"baseline": sessao_baseline, "sistema": sessao_sistema}
    por_categoria = {}
    detalhes = []
    for categoria, turnos, verificacoes in CASOS:
        chat = fabricas[nome]()
        resposta, intencao = "", None
        for turno in turnos:
            resposta, intencao = chat(turno)
        ok = verificar(resposta, intencao, verificacoes)
        por_categoria.setdefault(categoria, [0, 0])
        por_categoria[categoria][1] += 1
        por_categoria[categoria][0] += int(ok)
        detalhes.append({"categoria": categoria, "turnos": turnos, "ok": ok,
                         "intencao": intencao, "resposta": resposta[:220]})
    total_ok = sum(v[0] for v in por_categoria.values())
    total = sum(v[1] for v in por_categoria.values())
    print(f"== Benchmark {nome}: {total_ok}/{total} = {total_ok/total:.0%} ==")
    for categoria, (ok, n) in por_categoria.items():
        print(f"  {categoria:15s} {ok}/{n}")
    falhas = [d for d in detalhes if not d["ok"]]
    if falhas:
        print("Falhas:")
        for d in falhas:
            print(f"  [{d['categoria']}] {' -> '.join(d['turnos'])}"
                  f" | intenção={d['intencao']} | {d['resposta'][:110]}")
    saida = AQUI / f"benchmark-{nome}.json"
    saida.write_text(json.dumps(
        {"sistema": nome, "acertos": total_ok, "total": total,
         "por_categoria": por_categoria, "detalhes": detalhes},
        ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Detalhes salvos em {saida.name}")
    return total_ok, total


if __name__ == "__main__":
    rodar(sys.argv[1] if len(sys.argv) > 1 else "baseline")
