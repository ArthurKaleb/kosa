# Benchmark 2 — frases novas, diferentes do benchmark.py, para não
# medir só o que o sistema foi ajustado para acertar.
# Uso: python benchmark2.py sistema

import json
import sys
from pathlib import Path

AQUI = Path(__file__).parent
sys.path.insert(0, str(AQUI.parent))
sys.path.insert(0, str(AQUI))

from benchmark import sessao_baseline, sessao_sistema, verificar  # noqa: E402

CASOS = [
    ("intencao", ["eai, firmeza?"], [("intencao", "saudacao")]),
    ("intencao", ["to sem um puto de energia"], [("intencao_alguma", ["cansado", "estressado"])]),
    ("intencao", ["solta uma playlist pra treinar"], [("intencao", "musica")]),
    ("intencao", ["me acorda daqui a 20 minutos"], [("intencao", "lembrete")]),
    ("ortografia", ["estou felis demais"], [("intencao", "feliz")]),
    ("ortografia", ["que dia e oje"], [("intencao", "data")]),
    ("contexto", ["calcula 7 x 8", "e isso mais 4?"], [("contem", "60")]),
    ("contexto", ["fala do Super Duper", "abre ele"], [("contem", "Super-Duper")]),
    ("contexto", ["minha cor favorita é azul", "qual é a minha cor favorita?"],
     [("contem", "azul")]),
    ("matematica", ["um produto de 80 reais com 25% de desconto custa quanto?"],
     [("contem", "60")]),
    ("matematica", ["qual é a média de 10, 20 e 30?"], [("contem", "20")]),
    ("matematica", ["quanto é 2 elevado a 5?"], [("contem", "32")]),
    ("matematica", ["se 5 jogadores pagam 10 reais cada, quanto dá no total?"],
     [("contem", "50")]),
    ("logica", ["se nenhum peixe voa e o tubarão é um peixe, o tubarão voa?"],
     [("contem_algum", ["não", "nao"])]),
    ("logica", ["hoje é sexta, que dia foi ontem?"], [("contem", "quinta")]),
    ("conhecimento", ["qual é o maior planeta do sistema solar?"],
     [("contem", "Júpiter")]),
    ("conhecimento", ["por que o céu é azul?"],
     [("contem_algum", ["luz", "atmosfera", "espalha"])]),
    ("conhecimento", ["quantos jogadores cabem no Party Club?"],
     [("contem_algum", ["4", "quatro"])]),
    ("memoria", ["gosto de pizza", "do que eu gosto?"], [("contem", "pizza")]),
    ("emocao", ["beleza, meu arquivo sumiu de novo"], [("intencao", "triste")]),
    ("incerteza", ["qual é a senha do wifi do meu vizinho?"],
     [("contem_algum", ["não sei", "nao sei", "não tenho"])]),
    ("programacao", ["o que é uma função em programação?"],
     [("contem_algum", ["receita", "passos", "nome"])]),
    ("criatividade", ["inventa um nome para um minijogo de dinossauro"],
     [("contem_algum", ["dino", "jurássico", "jurassico", "fuga"])]),
    ("generalizacao", ["quero relaxar ouvindo algo calmo"],
     [("intencao_alguma", ["musica", "cansado", "historia"])]),
]


def rodar(nome):
    fabricas = {"baseline": sessao_baseline, "sistema": sessao_sistema}
    detalhes = []
    for categoria, turnos, verificacoes in CASOS:
        chat = fabricas[nome]()
        resposta, intencao = "", None
        for turno in turnos:
            resposta, intencao = chat(turno)
        ok = verificar(resposta, intencao, verificacoes)
        detalhes.append({"categoria": categoria, "turnos": turnos, "ok": ok,
                         "intencao": intencao, "resposta": resposta[:220]})
    total_ok = sum(d["ok"] for d in detalhes)
    print(f"== Benchmark2 {nome}: {total_ok}/{len(CASOS)} = {total_ok/len(CASOS):.0%} ==")
    for d in detalhes:
        if not d["ok"]:
            print(f"  FALHA [{d['categoria']}] {' -> '.join(d['turnos'])}"
                  f" | intenção={d['intencao']} | {d['resposta'][:120]}")
    saida = AQUI / f"benchmark2-{nome}.json"
    saida.write_text(json.dumps({"sistema": nome, "acertos": total_ok,
                                 "total": len(CASOS), "detalhes": detalhes},
                                ensure_ascii=False, indent=2), encoding="utf-8")
    return total_ok


if __name__ == "__main__":
    rodar(sys.argv[1] if len(sys.argv) > 1 else "sistema")
