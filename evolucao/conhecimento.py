# Base de conhecimento local do JARVIS — busca BM25 do zero, sem dependências.
#
# Como funciona (RAG extrativo):
#   1. Documentos .md/.txt de uma pasta são quebrados em trechos.
#   2. Cada trecho vira uma "sacola de palavras" (sem acento, sem stopwords).
#   3. Na consulta, o BM25 pontua cada trecho: palavra rara que aparece
#      na pergunta vale muito; palavra comum vale pouco; trecho gigante
#      não ganha só por ser gigante (normalização por tamanho).
#   4. Devolve os melhores trechos com fonte e pontuação, para a resposta
#      citar de onde tirou — em vez de inventar.
#
# Assim o JARVIS consulta conhecimento muito maior que o dos pesos da
# rede, e atualizar o conhecimento é só editar um arquivo .md.

import math
import re
import unicodedata
from collections import Counter
from pathlib import Path

STOPWORDS = {
    "a", "o", "e", "de", "do", "da", "dos", "das", "em", "no", "na", "nos",
    "nas", "um", "uma", "uns", "umas", "que", "com", "por", "para", "pra",
    "se", "ao", "aos", "as", "os", "eu", "voce", "ele", "ela", "meu", "minha",
    "seu", "sua", "isso", "isto", "como", "mais", "muito", "ja", "foi", "ser",
    "sao", "esta", "estao", "tem", "ter", "lhe", "tambem", "quando", "onde",
    "qual", "quais", "quem", "porque", "sobre", "entre", "sem", "ate", "apos",
}


def tokenizar(texto):
    """Texto -> palavras normalizadas (minúsculas, sem acento, sem stopwords)."""
    sem_acento = unicodedata.normalize("NFD", str(texto).lower())
    sem_acento = "".join(c for c in sem_acento if not unicodedata.combining(c))
    return [p for p in re.findall(r"[a-z0-9]+", sem_acento)
            if p not in STOPWORDS and len(p) > 1]


def _quebrar_em_trechos(texto, max_chars=700):
    """Quebra o documento em trechos por parágrafos, respeitando títulos
    Markdown (#, ##) como início de seção. Devolve [(secao, trecho)]."""
    trechos = []
    secao = ""
    atual = []
    tamanho = 0

    def fechar():
        nonlocal atual, tamanho
        if atual:
            trechos.append((secao, "\n".join(atual).strip()))
        atual, tamanho = [], 0

    for linha in texto.splitlines():
        linha = linha.strip()
        if linha.startswith("#"):
            fechar()
            secao = linha.lstrip("#").strip()
            continue
        if not linha:
            continue
        if tamanho + len(linha) > max_chars and atual:
            fechar()
        atual.append(linha)
        tamanho += len(linha) + 1
    fechar()
    return [(s, t) for s, t in trechos if t]


class BaseConhecimento:
    """Índice BM25 sobre trechos de documentos locais."""

    def __init__(self, pasta=None, k1=1.5, b=0.75):
        self.k1 = k1          # saturação: repetir a palavra rende cada vez menos
        self.b = b            # quanto o tamanho do trecho penaliza
        self._trechos = []    # {titulo, fonte, secao, texto, tokens, contagem}
        if pasta is not None:
            self.indexar_pasta(pasta)

    # ---------------- indexação ----------------

    def adicionar_documento(self, titulo, texto, fonte="manual"):
        """Indexa um documento a partir de texto puro."""
        for secao, trecho in _quebrar_em_trechos(texto):
            tokens = tokenizar(secao + " " + trecho)
            if not tokens:
                continue
            self._trechos.append({
                "titulo": titulo, "fonte": fonte, "secao": secao,
                "texto": trecho, "tokens": tokens,
                "contagem": Counter(tokens),
            })
        self._recalcular_estatisticas()

    def indexar_pasta(self, pasta):
        """Indexa todos os .md e .txt de uma pasta (recursivo).
        Devolve quantos arquivos foram indexados."""
        pasta = Path(pasta)
        arquivos = sorted(pasta.rglob("*.md")) + sorted(pasta.rglob("*.txt"))
        for arquivo in arquivos:
            texto = arquivo.read_text(encoding="utf-8", errors="ignore")
            titulo = arquivo.stem.replace("-", " ").replace("_", " ").title()
            for linha in texto.splitlines():
                if linha.startswith("# "):
                    titulo = linha[2:].strip()
                    break
            self.adicionar_documento(titulo, texto, fonte=arquivo.name)
        return len(arquivos)

    def _recalcular_estatisticas(self):
        self._total = len(self._trechos)
        if not self._total:
            self._tamanho_medio = 0.0
            self._idf = {}
            return
        self._tamanho_medio = (sum(len(t["tokens"]) for t in self._trechos)
                               / self._total)
        frequencia_documentos = Counter()
        for trecho in self._trechos:
            frequencia_documentos.update(set(trecho["tokens"]))
        self._idf = {
            palavra: math.log(1 + (self._total - df + 0.5) / (df + 0.5))
            for palavra, df in frequencia_documentos.items()
        }

    # ---------------- busca ----------------

    def buscar(self, consulta, limite=5):
        """Melhores trechos para a consulta, com fonte e pontuação BM25.
        Devolve [] se nada relevante for encontrado."""
        termos = tokenizar(consulta)
        if not termos or not self._trechos:
            return []
        resultados = []
        for trecho in self._trechos:
            pontuacao = 0.0
            tamanho = len(trecho["tokens"])
            for termo in termos:
                tf = trecho["contagem"].get(termo, 0)
                if not tf:
                    continue
                idf = self._idf.get(termo, 0.0)
                denominador = tf + self.k1 * (
                    1 - self.b + self.b * tamanho / self._tamanho_medio)
                pontuacao += idf * (tf * (self.k1 + 1)) / denominador
            if pontuacao > 0:
                resultados.append({
                    "trecho": trecho["texto"],
                    "fonte": trecho["fonte"],
                    "titulo": trecho["titulo"],
                    "secao": trecho["secao"],
                    "pontuacao": round(pontuacao, 4),
                })
        resultados.sort(key=lambda r: r["pontuacao"], reverse=True)
        return resultados[:limite]

    def responder_extrativo(self, consulta):
        """Resposta montada só com o melhor trecho encontrado, citando a
        fonte. Devolve None quando não sabe — melhor admitir que inventar."""
        resultados = self.buscar(consulta, limite=1)
        if not resultados:
            return None
        melhor = resultados[0]
        return {"resposta": melhor["trecho"], "fonte": melhor["fonte"],
                "titulo": melhor["titulo"], "secao": melhor["secao"],
                "pontuacao": melhor["pontuacao"]}

    def estatisticas(self):
        return {"trechos": len(self._trechos),
                "vocabulario": len(getattr(self, "_idf", {})),
                "tamanho_medio_trecho": round(getattr(self, "_tamanho_medio", 0), 1)}

    def __len__(self):
        return len(self._trechos)
