# Testes da memória e da base de conhecimento do JARVIS evoluído.
# Rodar:  python3 teste_memoria_conhecimento.py

import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))

from memoria import Memoria, MemoriaCurtoPrazo, MemoriaLongoPrazo, MemoriaAprendizado
from conhecimento import BaseConhecimento, tokenizar

FALHAS = []


def checar(nome, condicao):
    print(("OK   " if condicao else "FALHOU ") + nome)
    if not condicao:
        FALHAS.append(nome)


# ---------- memória de curto prazo ----------
curto = MemoriaCurtoPrazo(max_turnos=3)
for i in range(5):
    curto.adicionar("usuario", f"mensagem {i}")
checar("curto prazo respeita o limite de turnos", len(curto) == 3)
checar("curto prazo mantém os turnos mais recentes",
       curto.turnos()[0]["texto"] == "mensagem 2")
curto.adicionar("jarvis", "resposta")
checar("contexto formatado com rótulos",
       "Usuário: mensagem 4" in curto.contexto()
       and "JARVIS: resposta" in curto.contexto())
curto.limpar()
checar("limpar esvazia o curto prazo", len(curto) == 0)

with tempfile.TemporaryDirectory() as pasta:
    pasta = Path(pasta)

    # ---------- memória de longo prazo ----------
    longo = MemoriaLongoPrazo(pasta / "longo.json")
    r1 = longo.definir("cor favorita", "azul")
    checar("fato novo sem contradição",
           r1["contradicao"] is False and r1["anterior"] is None)
    r2 = longo.definir("cor favorita", "verde")
    checar("valor novo detecta contradição",
           r2["contradicao"] is True and r2["anterior"] == "azul")
    checar("valor novo substitui o antigo",
           longo.obter("cor favorita") == "verde")
    checar("histórico guarda o valor substituído",
           longo.historico("cor favorita")[0]["valor"] == "azul")
    r3 = longo.definir("Cor Favorita", "verde")
    checar("mesmo valor não é contradição e chave ignora caixa",
           r3["contradicao"] is False)

    recarregado = MemoriaLongoPrazo(pasta / "longo.json")
    checar("longo prazo persiste em JSON",
           recarregado.obter("cor favorita") == "verde")
    checar("buscar encontra por termo sem acento",
           "cor favorita" in recarregado.buscar("VERDE"))
    checar("remover fato existente", recarregado.remover("cor favorita"))
    checar("remover fato inexistente devolve False",
           not recarregado.remover("cor favorita"))

    # ---------- memória de aprendizado ----------
    aprendizado = MemoriaAprendizado(pasta / "aprendizado.json")
    id_correcao = aprendizado.registrar_correcao(
        "qual a capital do brasil?", "São Paulo", "Brasília",
        motivo="capital é Brasília")
    id_feedback = aprendizado.registrar_feedback("oi", "Olá!", positivo=True)
    checar("correção entra pendente na fila",
           len(aprendizado.pendentes()) == 2)
    checar("nada exportado antes da validação",
           aprendizado.exportar_aprovadas() == [])
    checar("aprovar correção", aprendizado.aprovar(id_correcao))
    checar("rejeitar feedback", aprendizado.rejeitar(id_feedback))
    exportadas = aprendizado.exportar_aprovadas()
    checar("correção aprovada vira exemplo de treino",
           exportadas == [{"pergunta": "qual a capital do brasil?",
                           "resposta": "Brasília"}])
    recarregado2 = MemoriaAprendizado(pasta / "aprendizado.json")
    checar("fila de aprendizado persiste em JSON",
           len(recarregado2.listar()) == 2
           and len(recarregado2.pendentes()) == 0)

    # ---------- fachada ----------
    memoria = Memoria(pasta / "memoria")
    memoria.registrar_turno("usuario", "oi jarvis")
    memoria.lembrar_fato("nome", "Arthur")
    memoria.corrigir("2+2?", "5", "4")
    checar("fachada junta as três camadas",
           len(memoria.curto) == 1
           and memoria.recordar("nome") == "Arthur"
           and len(memoria.aprendizado.pendentes()) == 1)

# ---------- base de conhecimento / BM25 ----------
checar("tokenizar remove acento e stopwords",
       tokenizar("Qual é a capital do Brasil?") == ["capital", "brasil"])

base = BaseConhecimento(Path(__file__).parent / "conhecimento")
stats = base.estatisticas()
checar("documentos-semente indexados", stats["trechos"] >= 10)

resultados = base.buscar("qual o máximo de jogadores no party club?")
checar("busca encontra o documento certo",
       bool(resultados) and resultados[0]["fonte"] == "party-club.md")
checar("resultado traz trecho, fonte e pontuação",
       "4 jogadores" in resultados[0]["trecho"]
       and resultados[0]["pontuacao"] > 0)

resultados = base.buscar("zonas coloridas alternativa certa quiz arena")
checar("busca do SUPER DUPER acerta a fonte",
       bool(resultados) and resultados[0]["fonte"] == "super-duper.md")

resposta = base.responder_extrativo("capital do brasil")
checar("resposta extrativa cita a fonte",
       resposta is not None and "Brasília" in resposta["resposta"]
       and resposta["fonte"] == "fatos-gerais.md")

checar("consulta desconhecida devolve vazio, sem inventar",
       base.buscar("xilofone quantico intergalactico") == []
       and base.responder_extrativo("xilofone quantico intergalactico") is None)

base2 = BaseConhecimento()
base2.adicionar_documento("Manual", "# Título\n\nO foguete azul decola às nove.",
                          fonte="manual.md")
checar("adicionar documento manualmente e buscar",
       base2.buscar("foguete azul")[0]["fonte"] == "manual.md")

print()
if FALHAS:
    print(f"{len(FALHAS)} teste(s) falharam: {FALHAS}")
    sys.exit(1)
print("Todos os testes passaram.")
