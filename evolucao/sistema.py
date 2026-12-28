# JARVIS Sistema — a camada de inteligência em volta da rede neural.
#
# O JARVIS Grande sozinho é um classificador de intenções: ouve a frase,
# escolhe uma caixinha e devolve resposta pronta. Este sistema coloca um
# cérebro de verdade em volta dele:
#
#   1. Correção de ortografia antes de classificar
#   2. Memória de curto prazo (contexto: "e isso vezes 3?", "abre ele")
#   3. Memória de longo prazo (fatos do usuário, com contradição tratada)
#   4. Raciocínio por ferramentas: matemática em etapas, lógica,
#      sequências, conversões, datas — calculado, não decorado
#   5. Conhecimento local pesquisável (BM25) + explicações próprias
#   6. Emoção e ironia, incerteza honesta (não inventa o que não sabe)
#   7. Aprendizado contínuo com validação (correção vira fila, não peso)
#
# A rede neural continua decidindo a intenção quando nenhuma ferramenta
# resolve. Nenhuma resposta aqui finge ser um modelo gigante.

import ast
import json
import math
import operator
import re
import sys
import unicodedata
from pathlib import Path

AQUI = Path(__file__).parent
sys.path.insert(0, str(AQUI.parent))
sys.path.insert(0, str(AQUI))

import jarvis_grande  # noqa: E402
from conhecimento import BaseConhecimento  # noqa: E402
from memoria import Memoria  # noqa: E402
from cerebro_llm import CerebroLLM  # noqa: E402
import roteador  # noqa: E402


def normalizar(texto):
    sem = unicodedata.normalize("NFD", texto.lower())
    sem = "".join(c for c in sem if not unicodedata.combining(c))
    return sem


def _distancia(a, b, limite=2):
    """Distância de edição com corte cedo (para corrigir digitação)."""
    if abs(len(a) - len(b)) > limite:
        return limite + 1
    anterior = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        atual = [i]
        for j, cb in enumerate(b, 1):
            atual.append(min(anterior[j] + 1, atual[j - 1] + 1,
                             anterior[j - 1] + (ca != cb)))
        if min(atual) > limite:
            return limite + 1
        anterior = atual
    return anterior[-1]


VOCAB = set(jarvis_grande.INDICE.keys())
# Índice para correção rápida: só compara com palavras de tamanho parecido
# e mesma letra inicial (ou segunda letra, para erro na primeira).
_INDICE_CORRECAO = {}
for _v in VOCAB:
    _INDICE_CORRECAO.setdefault((len(_v), _v[0]), []).append(_v)
_CACHE_CORRECAO = {}


def corrigir_ortografia(frase):
    """Troca palavra desconhecida pela conhecida mais parecida (distância 1,
    ou letra repetida colapsada). Não mexe em nome próprio nem palavra curta."""
    saida = []
    for palavra in re.findall(r"[a-z0-9]+", normalizar(frase)):
        if palavra in VOCAB or len(palavra) < 4 or palavra.isdigit():
            saida.append(palavra)
            continue
        colapsada = re.sub(r"(.)\1+", r"\1", palavra)
        if colapsada in VOCAB:
            saida.append(colapsada)
            continue
        if palavra in _CACHE_CORRECAO:
            saida.append(_CACHE_CORRECAO[palavra])
            continue
        pool = []
        for tamanho in (len(palavra) - 1, len(palavra), len(palavra) + 1):
            pool += _INDICE_CORRECAO.get((tamanho, palavra[0]), [])
            if len(palavra) > 1:
                pool += _INDICE_CORRECAO.get((tamanho, palavra[1]), [])
        candidatas = [v for v in pool if _distancia(palavra, v, 1) <= 1]
        corrigida = candidatas[0] if len(candidatas) == 1 else palavra
        _CACHE_CORRECAO[palavra] = corrigida
        saida.append(corrigida)
    return " ".join(saida)


# ------------------------------------------------------------------
# Conhecimento explicável (conceitos difíceis em linguagem simples)
# ------------------------------------------------------------------
CONCEITOS = [
    (["fotossintese"], "Fotossíntese é como a planta cozinha a própria comida: "
     "ela usa luz do Sol, água e ar para produzir energia (açúcar) e solta "
     "oxigênio de presente para a gente respirar."),
    (["lua", "forma"], "A Lua não muda de forma de verdade. O que muda é a parte "
     "dela iluminada pelo Sol que a gente enxerga da Terra — são as fases da Lua."),
    (["capital", "brasil"], "A capital do Brasil é Brasília."),
    (["gravidade"], "Gravidade é a força que puxa as coisas umas para as outras. "
     "A Terra tem muita massa, então ela puxa você para baixo — é por isso que "
     "tudo que cai vai para o chão e a Lua gira em volta da gente."),
    (["buraco negro"], "Um buraco negro é uma região com tanta massa espremida "
     "num espaço tão pequeno que a gravidade fica absurda: nem a luz, que é a "
     "coisa mais rápida que existe, consegue escapar de lá."),
    (["internet"], "A internet é uma rede gigante de computadores conversando: "
     "quando você abre um site, seu aparelho pede os arquivos para outro "
     "computador (o servidor) e eles viajam em pedacinhos até você."),
    (["energia"], "Energia é a capacidade de fazer algo acontecer: mover, "
     "esquentar, acender. Ela não some, só muda de forma — a do Sol vira "
     "comida na planta, que vira força no seu corpo."),
    (["aviao", "voa"], "O avião voa porque a asa empurra o ar para baixo e o ar "
     "empurra a asa para cima. Com velocidade suficiente, essa força para cima "
     "vence o peso do avião."),
    (["party club", "criou"], "Quem criou o Party Club foi você, Arthur. "
     "Eu só ajudo a construir, testar e publicar."),
    (["super duper", "criou"], "Quem criou o Super Duper foi você, Arthur."),
    (["variavel", "programacao"], "Uma variável é uma caixinha com nome onde o "
     "programa guarda um valor. Você coloca algo dentro, pode trocar depois, "
     "e usa o nome da caixinha sempre que precisar daquele valor."),
    (["loop", "javascript"], "Um loop repete um trecho de código várias vezes. "
     "Em JavaScript, o mais comum é o for: for (let i = 0; i < 5; i++) { ... } "
     "repete 5 vezes. Também existe o while, que repete enquanto uma condição "
     "for verdadeira."),
    (["loop"], "Um loop repete um trecho de código várias vezes, sem você "
     "precisar escrever a mesma coisa de novo e de novo."),
    (["funcao", "programacao"], "Uma função é uma receita com nome: você define "
     "os passos uma vez e depois só chama pelo nome, passando os ingredientes "
     "(parâmetros) e recebendo o resultado."),
    (["bug", "parede"], "Se o boneco atravessa a parede, quase sempre é a "
     "colisão: ou a caixa de colisão está menor que o desenho, ou o boneco "
     "anda tão rápido num quadro que pula para o outro lado da parede sem "
     "nunca encostar nela. Vale checar a posição antes e depois do movimento "
     "e testar a colisão nos dois eixos separados."),
    (["inteligencia artificial"], "Inteligência artificial é um programa que "
     "aprende padrões a partir de exemplos, em vez de seguir só regras "
     "escritas à mão. Eu mesmo sou um exemplo pequenininho disso."),
    (["maior planeta"], "O maior planeta do sistema solar é Júpiter, "
     "tão grande que caberiam mais de mil Terras dentro dele."),
    (["ceu", "azul"], "O céu é azul porque a luz do Sol, ao atravessar a "
     "atmosfera, se espalha em todas as direções — e a cor azul se espalha "
     "muito mais que as outras. É esse azul espalhado que chega aos seus olhos."),
    (["rede neural"], "Uma rede neural é um monte de números (pesos) ligados "
     "em camadas. No treino, ela chuta, mede o erro e ajusta os pesos um "
     "pouquinho, milhões de vezes, até os chutes ficarem bons."),
]

NUMEROS_PALAVRA = {
    "zero": 0, "um": 1, "uma": 1, "dois": 2, "duas": 2, "tres": 3,
    "quatro": 4, "cinco": 5, "seis": 6, "sete": 7, "oito": 8, "nove": 9,
    "dez": 10, "onze": 11, "doze": 12, "quinze": 15, "vinte": 20,
    "trinta": 30, "quarenta": 40, "cinquenta": 50, "cem": 100,
}

DIAS = ["segunda", "terca", "quarta", "quinta", "sexta", "sabado", "domingo"]
DIAS_NOME = ["segunda-feira", "terça-feira", "quarta-feira", "quinta-feira",
             "sexta-feira", "sábado", "domingo"]


def _numero(texto):
    texto = texto.strip().replace(",", ".")
    if texto in NUMEROS_PALAVRA:
        return float(NUMEROS_PALAVRA[texto])
    return float(texto)


def _formatar(valor):
    if abs(valor - round(valor)) < 1e-9:
        return str(int(round(valor)))
    return f"{valor:.4f}".rstrip("0").rstrip(".").replace(".", ",")


_OPERADORES = {ast.Add: operator.add, ast.Sub: operator.sub,
               ast.Mult: operator.mul, ast.Div: operator.truediv,
               ast.Pow: operator.pow, ast.USub: operator.neg,
               ast.Mod: operator.mod}


def _avaliar_expressao(expr):
    """Calculadora segura: só números e operações, nada de código solto."""
    arvore = ast.parse(expr, mode="eval")

    def avaliar(no):
        if isinstance(no, ast.Expression):
            return avaliar(no.body)
        if isinstance(no, ast.Constant) and isinstance(no.value, (int, float)):
            return float(no.value)
        if isinstance(no, ast.BinOp) and type(no.op) in _OPERADORES:
            return _OPERADORES[type(no.op)](avaliar(no.left), avaliar(no.right))
        if isinstance(no, ast.UnaryOp) and type(no.op) in _OPERADORES:
            return _OPERADORES[type(no.op)](avaliar(no.operand))
        raise ValueError("expressão não suportada")
    return avaliar(arvore)


class JarvisSistema:
    """Orquestra rede neural + memória + conhecimento + ferramentas."""

    def __init__(self, pasta_memoria=None, llm_url=None):
        self.memoria = Memoria(pasta_memoria) if pasta_memoria else None
        # Cérebro conversacional pré-treinado (opcional): só entra quando
        # uma URL é passada ou JARVIS_USAR_LLM=1. Sem ele, o sistema é
        # 100% determinístico + rede neural própria.
        import os
        if llm_url or os.environ.get("JARVIS_USAR_LLM") == "1":
            self.llm = CerebroLLM(llm_url)
        else:
            self.llm = None
        self.fatos = {}            # memória longa desta sessão (se sem pasta)
        self.historico = []        # memória curta: [(papel, texto)]
        self.ultimo_resultado = None
        self.ultimo_jogo = None
        self.ultima_emocao = None
        self.ultima_resposta = ""
        # Base de conhecimento compartilhada entre sessões (indexar é caro)
        global _BASE_CONHECIMENTO
        try:
            self.conhecimento = _BASE_CONHECIMENTO
        except NameError:
            _BASE_CONHECIMENTO = BaseConhecimento()
            pasta_docs = AQUI / "conhecimento"
            if pasta_docs.exists():
                _BASE_CONHECIMENTO.indexar_pasta(pasta_docs)
            self.conhecimento = _BASE_CONHECIMENTO

    # -- memória longa ------------------------------------------------
    def _definir_fato(self, chave, valor):
        if self.memoria:
            return self.memoria.lembrar_fato(chave, valor)
        anterior = self.fatos.get(chave)
        self.fatos[chave] = valor
        return {"chave": chave, "valor": valor, "anterior": anterior,
                "contradicao": anterior is not None and anterior != valor}

    def _obter_fato(self, chave):
        if self.memoria:
            return self.memoria.recordar(chave)
        return self.fatos.get(chave)

    # -- entrada principal ---------------------------------------------
    def chat(self, frase):
        resposta, intencao = self._responder(frase)
        self.historico.append(("usuario", frase))
        self.historico.append(("jarvis", resposta))
        self.historico = self.historico[-40:]
        self.ultima_resposta = resposta
        if self.memoria:
            self.memoria.registrar_turno("usuario", frase)
            self.memoria.registrar_turno("jarvis", resposta)
        return resposta, intencao

    def _responder(self, frase):
        original = frase.strip()
        texto = normalizar(original)
        corrigida = corrigir_ortografia(original)

        for tratador in (self._aprendizado, self._memoria_fatos,
                         self._contexto, self._matematica, self._logica,
                         self._emocao, self._incerteza, self._conhecimento,
                         self._criatividade_e_plano):
            resultado = tratador(original, texto, corrigida)
            if resultado:
                return resultado

        # Nada resolveu: a rede neural decide a intenção
        previsao = roteador.prever(corrigida)
        intencao = previsao[0][0] if previsao else None
        confianca = previsao[0][1] if previsao else 0
        if intencao in ("party_club", "super_duper"):
            self.ultimo_jogo = intencao
        if intencao in ("triste", "feliz", "estressado", "cansado"):
            self.ultima_emocao = intencao
        # Conversa aberta / conhecimento / baixa confiança: cérebro
        # pré-treinado, se estiver no ar. Ferramentas já tiveram chance.
        if self.llm and (confianca < 55 or "?" in original or intencao in
                         ("conhecimento", "historia", "criatividade",
                          "codigo", "ajuda", "motivacao", "elogio")):
            fatos = (self.memoria.longo.listar() if self.memoria
                     else dict(self.fatos))
            trechos = self.conhecimento.buscar(original, limite=2)
            conhecimento = "\n".join(
                f"- {t['trecho']} (fonte: {t['fonte']})"
                for t in trechos if t["pontuacao"] > 3.0) or None
            resposta_llm = self.llm.conversar(
                self.historico + [("usuario", original)],
                fatos=fatos, conhecimento=conhecimento)
            if resposta_llm:
                return resposta_llm, intencao or "conversa"
        if confianca < 40 and "?" in original:
            return ("Isso eu não sei responder ainda, Arthur — e prefiro admitir "
                    "a inventar. Me ensina, ou pergunta pro Xará Jr, que é o "
                    "cérebro gigante.", "incerteza")
        resposta = jarvis_grande.responder(corrigida, intencao, confianca)
        resposta = resposta.split("\n   [intenção:")[0]
        return resposta, intencao

    # -- aprendizado contínuo com validação ----------------------------
    def _aprendizado(self, original, texto, corrigida):
        m = re.search(r"aprende que (.+?) (?:é|eh|significa) (.+)", original, re.I)
        if m:
            chave = "aprendido:" + normalizar(m.group(1)).strip()
            self._definir_fato(chave, m.group(2).strip(" .!?"))
            return (f"Aprendido e guardado: {m.group(1).strip()} é "
                    f"{m.group(2).strip(' .!?')}. Sem precisar retreinar.",
                    "aprendizado")
        if texto.startswith(("isso esta errado", "ta errado", "errado")):
            if self.memoria:
                self.memoria.corrigir(
                    self.historico[-2][1] if len(self.historico) >= 2 else "",
                    self.ultima_resposta, "", "correção do usuário")
            return ("Registrado na fila de correções para validação. Não mudo "
                    "meus pesos por uma conversa só — a correção entra no "
                    "próximo treino depois de conferida.", "aprendizado")
        return None

    # -- fatos do usuário ----------------------------------------------
    _PADROES_FATO = [
        (r"meu nome (?:é|eh|e)\s+(.+)", "nome", "Registrado. A partir de agora, trato você como {v}."),
        (r"(?:na verdade\s+)?moro (?:em|no|na)\s+(.+)", "cidade", "Guardado: você mora em {v}."),
        (r"meu jogo favorito (?:é|eh|e)\s+(?:o\s+|a\s+)?(.+)", "jogo_favorito", "Guardado: seu jogo favorito é {v}."),
        (r"meu anivers[aá]rio (?:é|eh|e)(?: dia)?\s+(.+)", "aniversario", "Guardado: seu aniversário é {v}."),
        (r"minha cor favorita (?:é|eh|e)\s+(.+)", "cor_favorita", "Guardado: sua cor favorita é {v}."),
        (r"(?:eu\s+)?gosto de\s+(.+)", "gosto", "Guardado: você gosta de {v}."),
    ]
    _PADROES_PERGUNTA_FATO = [
        (r"qual (?:é|eh|e) o meu nome|como (?:eu )?me chamo", "nome",
         "Você é {v}, meu criador."),
        (r"onde (?:eu )?moro", "cidade", "Você mora em {v}."),
        (r"qual (?:é|eh|e) o meu jogo favorito", "jogo_favorito",
         "Seu jogo favorito é {v}."),
        (r"quando (?:é|eh|e) (?:o )?meu aniversario", "aniversario",
         "Seu aniversário é {v}."),
        (r"qual (?:é|eh|e) a minha cor favorita", "cor_favorita",
         "Sua cor favorita é {v}."),
        (r"do que (?:eu )?gosto", "gosto", "Você gosta de {v}."),
    ]

    def _memoria_fatos(self, original, texto, corrigida):
        for padrao, chave, modelo in self._PADROES_PERGUNTA_FATO:
            if re.search(padrao, texto):
                valor = self._obter_fato(chave)
                if valor:
                    return modelo.format(v=valor), "memoria"
                return ("Isso você ainda não me contou, Arthur. Me fala que "
                        "eu guardo.", "incerteza")
        for padrao, chave, modelo in self._PADROES_FATO:
            m = re.search(padrao, original, re.I)
            if m and "?" not in original:
                valor = m.group(1).strip(" .!?")
                # "gosto de" é genérico demais em frase longa; só fato curto
                if chave == "gosto" and len(valor.split()) > 4:
                    continue
                resultado = self._definir_fato(chave, valor)
                if chave == "nome":
                    jarvis_grande._estado["nome"] = valor
                if resultado.get("contradicao"):
                    return (f"Atualizado: antes era {resultado['anterior']}, "
                            f"agora é {valor}. Guardei a troca no histórico.",
                            "memoria")
                return modelo.format(v=valor), "memoria"
        # fato aprendido sob demanda: "o que é X?" depois de "aprende que X é Y"
        m = re.search(r"o que (?:é|eh) (.+?)\??$", original, re.I)
        if m:
            valor = self._obter_fato("aprendido:" + normalizar(m.group(1)).strip())
            if valor:
                return f"{m.group(1).strip()} é {valor}. Você me ensinou isso.", "memoria"
        return None

    # -- contexto da conversa -------------------------------------------
    def _contexto(self, original, texto, corrigida):
        m = re.search(r"(?:e\s+)?isso\s+(vezes|x|mais|menos|dividido por|/)\s*"
                      r"(\d+(?:[.,]\d+)?)", texto)
        if m and self.ultimo_resultado is not None:
            numero = _numero(m.group(2))
            op = m.group(1)
            anterior = self.ultimo_resultado
            if op in ("vezes", "x"):
                resultado = anterior * numero
            elif op == "mais":
                resultado = anterior + numero
            elif op == "menos":
                resultado = anterior - numero
            else:
                if numero == 0:
                    return "Divisão por zero não dá, Arthur.", "calculo"
                resultado = anterior / numero
            self.ultimo_resultado = resultado
            return (f"{_formatar(anterior)} {op} {_formatar(numero)} = "
                    f"{_formatar(resultado)}.", "calculo")
        if re.search(r"\babre (ele|esse|isso)\b", texto) and self.ultimo_jogo:
            if self.ultimo_jogo == "party_club":
                return ("Party Club a caminho: "
                        "https://arthurkaleb.github.io/PartyUp/", "party_club")
            return ("Super Duper a caminho: "
                    "https://arthurkaleb.github.io/Super-Duper/", "super_duper")
        if "melhorar isso" in texto and self.ultima_emocao == "triste":
            return ("Então vamos melhorar isso: quer uma piada, uma história "
                    "curta ou abrir um jogo pra distrair? Eu voto no jogo com "
                    "amigos — tristeza não resiste a Party Club.", "motivacao")
        return None

    # -- matemática em etapas --------------------------------------------
    def _matematica(self, original, texto, corrigida):
        # desconto: "produto de 80 reais com 25% de desconto"
        m = re.search(r"(\d+(?:[.,]\d+)?)(?:\s*reais)?\s+com\s+(\d+(?:[.,]\d+)?)\s*%\s*de desconto", texto)
        if m:
            preco, pct = _numero(m.group(1)), _numero(m.group(2))
            desconto = preco * pct / 100
            resultado = preco - desconto
            self.ultimo_resultado = resultado
            return (f"O desconto é {_formatar(pct)}% de {_formatar(preco)} = "
                    f"{_formatar(desconto)}. Então custa {_formatar(preco)} - "
                    f"{_formatar(desconto)} = {_formatar(resultado)} reais.",
                    "calculo")
        # potência: "2 elevado a 5"
        m = re.search(r"(\d+(?:[.,]\d+)?)\s+elevado a\s+(\d+)", texto)
        if m:
            resultado = _numero(m.group(1)) ** int(m.group(2))
            self.ultimo_resultado = resultado
            return (f"{m.group(1)} elevado a {m.group(2)} é multiplicar "
                    f"{m.group(1)} por ele mesmo {m.group(2)} vezes: "
                    f"{_formatar(resultado)}.", "calculo")
        # média: "média de 10, 20 e 30"
        m = re.search(r"media de ([\d,\s e]+)", texto)
        if m:
            numeros = [float(n.replace(",", "."))
                       for n in re.findall(r"\d+(?:[.,]\d+)?", m.group(1))]
            if len(numeros) >= 2:
                resultado = sum(numeros) / len(numeros)
                self.ultimo_resultado = resultado
                return (f"Somando {len(numeros)} números dá "
                        f"{_formatar(sum(numeros))}; dividindo por "
                        f"{len(numeros)}, a média é {_formatar(resultado)}.",
                        "calculo")
        # total por pessoa: "5 jogadores pagam 10 reais cada"
        m = re.search(r"(\d+)\s+\w+\s+(?:pagam|custam|valem)\s+(\d+(?:[.,]\d+)?)(?:\s*reais)?\s+cada", texto)
        if m:
            resultado = int(m.group(1)) * _numero(m.group(2))
            self.ultimo_resultado = resultado
            return (f"{m.group(1)} x {_formatar(_numero(m.group(2)))} = "
                    f"{_formatar(resultado)} no total.", "calculo")
        # porcentagem: "15% de 200"
        m = re.search(r"(\d+(?:[.,]\d+)?)\s*%\s*de\s*(\d+(?:[.,]\d+)?)", texto)
        if m:
            pct, base = _numero(m.group(1)), _numero(m.group(2))
            resultado = base * pct / 100
            self.ultimo_resultado = resultado
            return (f"{_formatar(pct)}% de {_formatar(base)} é "
                    f"{_formatar(base)} x {_formatar(pct / 100)} = "
                    f"{_formatar(resultado)}.", "calculo")
        # metade/dobro
        m = re.search(r"(metade|dobro) de (\d+(?:[.,]\d+)?)(?:\s*mais\s*(\d+(?:[.,]\d+)?))?", texto)
        if m:
            base = _numero(m.group(2))
            resultado = base / 2 if m.group(1) == "metade" else base * 2
            if m.group(3):
                resultado += _numero(m.group(3))
            self.ultimo_resultado = resultado
            return f"Resultado: {_formatar(resultado)}.", "calculo"
        # problema de palavras: caixas x itens, usa N, sobram?
        m = re.search(r"(\d+)\s+caixas?\s+com\s+(\d+).*?(?:uso|tiro|perco)\s+(\d+)", texto)
        if m:
            caixas, por_caixa, usados = (int(m.group(1)), int(m.group(2)),
                                         int(m.group(3)))
            total = caixas * por_caixa
            resultado = total - usados
            self.ultimo_resultado = float(resultado)
            return (f"Passo a passo: {caixas} caixas x {por_caixa} = {total}. "
                    f"Usando {usados}, sobram {total} - {usados} = {resultado}.",
                    "calculo")
        # conversão de unidades
        conversoes = {
            ("km", "metros"): 1000, ("km", "m"): 1000, ("metros", "km"): 0.001,
            ("m", "cm"): 100, ("cm", "m"): 0.01, ("kg", "gramas"): 1000,
            ("horas", "minutos"): 60, ("minutos", "segundos"): 60,
            ("litros", "ml"): 1000,
        }
        m = re.search(r"(\d+(?:[.,]\d+)?)\s*(km|metros|m|cm|kg|horas|minutos|litros)"
                      r"\s+(?:para|em)\s+(metros|km|cm|m|gramas|minutos|segundos|ml)", texto)
        if m and (m.group(2), m.group(3)) in conversoes:
            valor = _numero(m.group(1)) * conversoes[(m.group(2), m.group(3))]
            self.ultimo_resultado = valor
            return (f"{m.group(1)} {m.group(2)} = {_formatar(valor)} "
                    f"{m.group(3)}.", "calculo")
        # sequência numérica
        m = re.search(r"proximo numero[:\s]*([\d,\s]+)", texto)
        if m:
            numeros = [float(n) for n in re.findall(r"\d+(?:[.,]\d+)?", m.group(1))]
            if len(numeros) >= 3:
                diferencas = [b - a for a, b in zip(numeros, numeros[1:])]
                if len(set(diferencas)) == 1:
                    proximo = numeros[-1] + diferencas[0]
                    regra = f"soma {_formatar(diferencas[0])} a cada passo"
                elif all(numeros[i] != 0 for i in range(len(numeros) - 1)):
                    razoes = [b / a for a, b in zip(numeros, numeros[1:])]
                    if max(razoes) - min(razoes) < 1e-9:
                        proximo = numeros[-1] * razoes[0]
                        regra = f"multiplica por {_formatar(razoes[0])} a cada passo"
                    else:
                        return None
                else:
                    return None
                self.ultimo_resultado = proximo
                return (f"A sequência {regra}, então o próximo é "
                        f"{_formatar(proximo)}.", "calculo")
        # expressão aritmética pura (com parênteses e várias operações)
        candidato = texto
        for palavra, simbolo in [("vezes", "*"), ("dividido por", "/"),
                                ("mais", "+"), ("menos", "-")]:
            candidato = candidato.replace(palavra, simbolo)
        m = re.search(r"\(?\d[\d\s\.\,\+\-\*\/\(\)x]*[\d\)]", candidato)
        if m and any(op in m.group(0) for op in "+-*/x"):
            expr = m.group(0).replace(",", ".").replace("x", "*").strip()
            try:
                resultado = _avaliar_expressao(expr)
            except (ValueError, SyntaxError, ZeroDivisionError):
                return None
            self.ultimo_resultado = resultado
            return f"Resultado: {_formatar(resultado)}.", "calculo"
        return None

    # -- lógica ------------------------------------------------------------
    def _logica(self, original, texto, corrigida):
        # silogismo negativo: nenhum X faz Y, Z é um X -> Z não faz Y
        m = re.search(r"nenhum (\w+) (\w+).*?(\w+) e um \1\b", texto)
        if m:
            return (f"Não. Se nenhum {m.group(1)} {m.group(2)} e "
                    f"{m.group(3).capitalize()} é um {m.group(1)}, então "
                    f"{m.group(3).capitalize()} não {m.group(2)}.", "logica")
        # ontem / amanhã a partir de um dia dado
        m = re.search(r"hoje e (\w+).*?(ontem|amanha)", texto)
        if m and m.group(1) in DIAS:
            deslocamento = -1 if m.group(2) == "ontem" else 1
            indice = (DIAS.index(m.group(1)) + deslocamento) % 7
            return (f"Se hoje é {DIAS_NOME[DIAS.index(m.group(1))]}, "
                    f"{m.group(2)} foi/será {DIAS_NOME[indice]}.".replace(
                        "foi/será", "foi" if deslocamento < 0 else "será"),
                    "logica")
        # silogismo: todos os X são Y, Z é um X -> Z é Y
        m = re.search(r"todos os (\w+) sao (\w+).*?(\w+) e um (\w+)", texto)
        if m and m.group(4).rstrip('s') == m.group(1).rstrip('s'):
            categoria = m.group(2)[:-1] if m.group(2).endswith('s') else m.group(2)
            return (f"Sim. Se todos os {m.group(1)} são {m.group(2)} e "
                    f"{m.group(3).capitalize()} é um deles, então "
                    f"{m.group(3).capitalize()} é {categoria}.",
                    "logica")
        # ordenação: A é mais alta que B. B é mais alta que C. Quem é a mais alta?
        pares = re.findall(r"(\w+) e mais (?:alta|alto|velha|velho|rapida|rapido) que (\w+)", texto)
        if pares and ("mais alta" in texto or "mais alto" in texto
                      or "mais velha" in texto or "mais rapida" in texto):
            vencidos = {b for _, b in pares}
            vencedores = [a for a, _ in pares if a not in vencidos]
            if vencedores:
                cadeia = " > ".join([pares[0][0]] + [b for _, b in pares])
                return (f"A mais alta é {vencedores[0].capitalize()}. "
                        f"A ordem fica: {cadeia}.", "logica")
        # dia da semana + deslocamento
        m = re.search(r"hoje e (\w+).*?daqui a (\d+) dias", texto)
        if m and m.group(1) in DIAS:
            indice = (DIAS.index(m.group(1)) + int(m.group(2))) % 7
            return (f"Contando {m.group(2)} dias a partir de "
                    f"{DIAS_NOME[DIAS.index(m.group(1))]}, cai em "
                    f"{DIAS_NOME[indice]}.", "logica")
        # velocidade x tempo
        m = re.search(r"(\d+(?:[.,]\d+)?)\s*km em 1 hora.*?(\d+(?:[.,]\d+)?)\s*horas?\s*(e meia)?", texto)
        if m:
            velocidade = _numero(m.group(1))
            horas = _numero(m.group(2)) + (0.5 if m.group(3) else 0)
            resultado = velocidade * horas
            self.ultimo_resultado = resultado
            return (f"A {_formatar(velocidade)} km por hora, em "
                    f"{_formatar(horas)} horas ele anda "
                    f"{_formatar(velocidade)} x {_formatar(horas)} = "
                    f"{_formatar(resultado)} km.", "logica")
        return None

    # -- conhecimento -------------------------------------------------------
    def _conhecimento(self, original, texto, corrigida):
        # Conceito só entra quando é pergunta/pedido de explicação;
        # senão "sem energia" viraria aula de física em vez de cansaço.
        if not ("?" in original or texto.startswith(
                ("o que", "como", "por que", "quem", "qual", "explica",
                 "me ensina", "me conta"))):
            return None
        for chaves, explicacao in CONCEITOS:
            if all(chave in texto for chave in chaves):
                return explicacao, "conhecimento"
        if "?" in original or texto.startswith(("o que", "como", "por que", "quem", "qual")):
            achado = self.conhecimento.responder_extrativo(original)
            if achado and achado["pontuacao"] > 3.0:
                return (f"{achado['resposta']} (fonte: {achado['fonte']})",
                        "conhecimento")
        return None

    # -- emoção e ironia ------------------------------------------------------
    def _emocao(self, original, texto, corrigida):
        if re.search(r"que otimo|que maravilha|que beleza|^beleza", texto) and \
                re.search(r"perdi|quebrou|deu errado|apagou|sumiu", texto):
            self.ultima_emocao = "triste"
            return ("Isso soou como ironia de quem está frustrado, Arthur. "
                    "Perder o que você fez é chato mesmo. Quer ajuda pra "
                    "recuperar ou só desabafar um pouco?", "triste")
        if "feliz" in texto and "cansado" in texto:
            return ("Feliz e cansado ao mesmo tempo — dia cheio, né? "
                    "Aproveita a parte boa e descansa um pouco, que o corpo "
                    "também merece comemorar.", "feliz")
        if re.search(r"nao estou triste", texto):
            return ("Entendido, nada de tristeza então. Pensar na vida de vez "
                    "em quando faz bem. Se quiser companhia no silêncio ou um "
                    "assunto leve, estou aqui.", "neutro")
        return None

    # -- incerteza honesta ------------------------------------------------------
    def _incerteza(self, original, texto, corrigida):
        if re.search(r"placar.*amanha|resultado.*amanha|vai ganhar amanha", texto):
            return ("Isso eu não consigo prever, Arthur — ninguém consegue "
                    "com certeza. Posso chutar um palpite, mas seria chute, "
                    "não conhecimento.", "incerteza")
        if re.search(r"comi ontem|fiz ontem|sonhei|vizinho", texto):
            return ("Isso eu não sei, Arthur — você não me contou e eu não "
                    "tenho como adivinhar. Se me contar, eu guardo na memória.",
                    "incerteza")
        return None

    # -- criatividade e planejamento ---------------------------------------------
    def _criatividade_e_plano(self, original, texto, corrigida):
        if "nome para" in texto or "nome pra" in texto:
            if "galinha" in texto:
                return ("Que tal **Fuga das Galinhas Turbo**? Outras opções: "
                        "Corrida do Poleiro, Penas ao Vento e Galinhas em Fuga "
                        "Maluca. Minha favorita é a primeira: diz o tema e a "
                        "velocidade num nome só.", "criatividade")
            tema = re.search(r"minijogo de (.+?)\??$", texto)
            assunto = tema.group(1) if tema else "aventura"
            return (f"Para um minijogo de {assunto}, que tal "
                    f"**{assunto.capitalize()} Maluca** ou "
                    f"**Fuga de {assunto.capitalize()}**? Nome bom é curto, "
                    "diz o tema e promete bagunça.", "criatividade")
        if re.search(r"como (faco|crio|comeco).*(jogo|app|site)", texto):
            return ("Em etapas, Arthur: 1) defina a ideia em uma frase; "
                    "2) faça a menor versão jogável; 3) teste com gente de "
                    "verdade; 4) corrija o que travou; 5) só então enfeite. "
                    "Foi assim com o Party Club — e funcionou.", "ajuda")
        if "nao desistir" in texto or "não desistir" in original.lower():
            return ("Então não desiste. Você já tirou dois jogos do zero e "
                    "colocou no ar — o próximo passo é sempre menor que o "
                    "primeiro foi. Me diz onde travou que a gente destrava "
                    "junto.", "motivacao")
        return None


if __name__ == "__main__":
    sistema = JarvisSistema()
    print("JARVIS Sistema online. Fala comigo (ou digita 'sair').")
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
            resposta, intencao = sistema.chat(frase)
            print(f"JARVIS: {resposta}  [{intencao}]")
