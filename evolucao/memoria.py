# Memória do JARVIS evoluído — três camadas, sem dependências externas.
#
# 1) Curto prazo: os turnos da conversa atual (some ao fechar).
# 2) Longo prazo: fatos e preferências do usuário, salvos em JSON.
#    Valor novo substitui o antigo, mas o histórico fica registrado
#    (detecção de contradição: dá para saber o que mudou e quando).
# 3) Aprendizado: correções e feedback entram numa fila de validação.
#    NADA aqui altera pesos da rede neural direto — correção aprovada
#    vira exemplo para um próximo treino, com revisão humana no meio.

import json
import re
import unicodedata
import uuid
from datetime import datetime, timezone
from pathlib import Path


def _agora():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _normalizar(texto):
    sem_acento = unicodedata.normalize("NFD", str(texto).lower())
    sem_acento = "".join(c for c in sem_acento if not unicodedata.combining(c))
    return re.sub(r"\s+", " ", sem_acento).strip()


def _salvar_json(caminho, dados):
    """Salva de forma atômica: escreve num temporário e renomeia."""
    caminho = Path(caminho)
    caminho.parent.mkdir(parents=True, exist_ok=True)
    temporario = caminho.with_suffix(caminho.suffix + ".tmp")
    temporario.write_text(json.dumps(dados, ensure_ascii=False, indent=2),
                          encoding="utf-8")
    temporario.replace(caminho)


def _carregar_json(caminho, padrao):
    caminho = Path(caminho)
    if not caminho.exists():
        return padrao
    try:
        return json.loads(caminho.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, OSError):
        # Arquivo corrompido não pode derrubar o JARVIS: começa do padrão.
        return padrao


class MemoriaCurtoPrazo:
    """Contexto da conversa atual: guarda os últimos turnos."""

    def __init__(self, max_turnos=20):
        self.max_turnos = max_turnos
        self._turnos = []

    def adicionar(self, papel, texto):
        """Registra um turno. papel: 'usuario' ou 'jarvis'."""
        self._turnos.append({"papel": papel, "texto": str(texto), "em": _agora()})
        self._turnos = self._turnos[-self.max_turnos:]

    def turnos(self):
        """Lista de turnos guardados, do mais antigo ao mais novo."""
        return list(self._turnos)

    def contexto(self, ultimos=None):
        """Contexto formatado em texto, pronto para entrar num prompt."""
        selecionados = self._turnos[-ultimos:] if ultimos else self._turnos
        rotulos = {"usuario": "Usuário", "jarvis": "JARVIS"}
        return "\n".join(f"{rotulos.get(t['papel'], t['papel'])}: {t['texto']}"
                         for t in selecionados)

    def limpar(self):
        self._turnos = []

    def __len__(self):
        return len(self._turnos)


class MemoriaLongoPrazo:
    """Fatos e preferências persistentes, com histórico de mudanças."""

    def __init__(self, caminho_json):
        self.caminho = Path(caminho_json)
        self._fatos = _carregar_json(self.caminho, {})

    def definir(self, chave, valor):
        """Grava um fato. Se já existia com outro valor, isso é uma
        contradição: o novo substitui, o antigo vai para o histórico.
        Devolve {chave, valor, anterior, contradicao}."""
        chave_norm = _normalizar(chave)
        existente = self._fatos.get(chave_norm)
        anterior = existente["valor"] if existente else None
        contradicao = existente is not None and anterior != valor
        historico = list(existente["historico"]) if existente else []
        if contradicao:
            historico.append({"valor": anterior,
                              "registrado_em": existente["atualizado_em"]})
        self._fatos[chave_norm] = {
            "chave": existente["chave"] if existente else chave,
            "valor": valor,
            "atualizado_em": _agora(),
            "historico": historico,
        }
        _salvar_json(self.caminho, self._fatos)
        return {"chave": chave, "valor": valor, "anterior": anterior,
                "contradicao": contradicao}

    def obter(self, chave, padrao=None):
        """Valor atual de um fato, ou `padrao` se não existir."""
        fato = self._fatos.get(_normalizar(chave))
        return fato["valor"] if fato else padrao

    def historico(self, chave):
        """Valores antigos de um fato que foram substituídos."""
        fato = self._fatos.get(_normalizar(chave))
        return list(fato["historico"]) if fato else []

    def remover(self, chave):
        """Apaga um fato. Devolve True se ele existia."""
        if _normalizar(chave) in self._fatos:
            del self._fatos[_normalizar(chave)]
            _salvar_json(self.caminho, self._fatos)
            return True
        return False

    def listar(self):
        """Todos os fatos atuais: {chave: valor}."""
        return {f["chave"]: f["valor"] for f in self._fatos.values()}

    def buscar(self, termo):
        """Fatos cuja chave ou valor contém o termo (sem acento/caixa)."""
        termo_norm = _normalizar(termo)
        return {f["chave"]: f["valor"] for f in self._fatos.values()
                if termo_norm in _normalizar(f["chave"])
                or termo_norm in _normalizar(f["valor"])}


class MemoriaAprendizado:
    """Fila de correções e feedback aguardando validação.

    Correção aprovada NÃO muda a rede neural na hora: ela é exportada
    como exemplo para o próximo treino, que passa por benchmark antes
    de substituir o modelo em uso. Isso evita que uma conversa isolada
    desconfigure os pesos.
    """

    def __init__(self, caminho_json):
        self.caminho = Path(caminho_json)
        self._itens = _carregar_json(self.caminho, [])

    def _registrar(self, item):
        item.update({"id": uuid.uuid4().hex[:8], "status": "pendente",
                     "registrado_em": _agora()})
        self._itens.append(item)
        _salvar_json(self.caminho, self._itens)
        return item["id"]

    def registrar_correcao(self, pergunta, resposta_errada, resposta_correta,
                           motivo=""):
        """Usuário corrigiu uma resposta. Entra na fila como pendente."""
        return self._registrar({
            "tipo": "correcao", "pergunta": pergunta,
            "resposta_errada": resposta_errada,
            "resposta_correta": resposta_correta, "motivo": motivo,
        })

    def registrar_feedback(self, pergunta, resposta, positivo, comentario=""):
        """Avaliação de uma resposta (positivo=True/False)."""
        return self._registrar({
            "tipo": "feedback", "pergunta": pergunta, "resposta": resposta,
            "positivo": bool(positivo), "comentario": comentario,
        })

    def listar(self, status=None):
        """Itens da fila, opcionalmente filtrando por status."""
        return [dict(i) for i in self._itens
                if status is None or i["status"] == status]

    def pendentes(self):
        return self.listar(status="pendente")

    def _mudar_status(self, item_id, status):
        for item in self._itens:
            if item["id"] == item_id:
                item["status"] = status
                item["validado_em"] = _agora()
                _salvar_json(self.caminho, self._itens)
                return True
        return False

    def aprovar(self, item_id):
        """Valida um item: ele fica pronto para virar dado de treino."""
        return self._mudar_status(item_id, "aprovado")

    def rejeitar(self, item_id):
        return self._mudar_status(item_id, "rejeitado")

    def exportar_aprovadas(self):
        """Correções aprovadas como exemplos {pergunta, resposta}
        para o próximo conjunto de treinamento."""
        return [{"pergunta": i["pergunta"], "resposta": i["resposta_correta"]}
                for i in self._itens
                if i["tipo"] == "correcao" and i["status"] == "aprovado"]


class Memoria:
    """Fachada que junta as três camadas numa pasta só."""

    def __init__(self, pasta, max_turnos=20):
        pasta = Path(pasta)
        pasta.mkdir(parents=True, exist_ok=True)
        self.curto = MemoriaCurtoPrazo(max_turnos=max_turnos)
        self.longo = MemoriaLongoPrazo(pasta / "memoria_longo_prazo.json")
        self.aprendizado = MemoriaAprendizado(pasta / "memoria_aprendizado.json")

    def registrar_turno(self, papel, texto):
        self.curto.adicionar(papel, texto)

    def lembrar_fato(self, chave, valor):
        """Grava fato de longo prazo (com detecção de contradição)."""
        return self.longo.definir(chave, valor)

    def recordar(self, chave, padrao=None):
        return self.longo.obter(chave, padrao)

    def corrigir(self, pergunta, resposta_errada, resposta_correta, motivo=""):
        """Manda uma correção para a fila de validação."""
        return self.aprendizado.registrar_correcao(
            pergunta, resposta_errada, resposta_correta, motivo)
