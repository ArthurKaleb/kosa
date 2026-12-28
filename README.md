# KOSA

A inteligência artificial própria do Arthur, criada por ele e treinada utilizando outras IAs.
No site ela roda a versão avançada: memória, ferramentas de raciocínio,
conhecimento pesquisável e roteador ensemble, tudo no navegador.
Ela lê uma frase e prevê a intenção dela entre 13 possibilidades:
saudação, despedida, hora, data, cálculo, Party Club, Super Duper,
status, piada, triste, feliz, ajuda e identidade.

## Números do treino

- 208 frases de treino (13 intenções × 16 frases)
- Vocabulário de 242 palavras
- 40 neurônios ocultos, 10.253 pesos (parâmetros)
- 1.200 épocas de treino
- 100% de acerto nas 52 frases de teste que ela nunca viu
  (frases de teste escritas no mesmo estilo do treino;
  gíria nova de verdade ainda confunde ela — e ela avisa
  quando está com pouca confiança)

## Como rodar

Precisa de Python 3 e numpy (`pip install numpy`).

1. `python treinar.py` — treina a rede e salva os pesos em `modelo.json`
2. `python jarvis.py` — conversa com o modelo já treinado e congelado

## Como ensinar algo novo

Abra `treinar.py`, adicione frases na intenção certa dentro de `TREINO`
(ou crie uma intenção nova, com umas 16 frases) e rode `python treinar.py`
de novo. Se criar intenção nova, adicione também a resposta dela em
`jarvis.py`. Isso é retreinar: o cérebro muda, depois congela de novo.

## Limites honestos

- Ela classifica intenção; não gera texto livre nem entende o mundo.
- Palavra fora do vocabulário é ignorada.
- A ordem das palavras quase não importa para ela (é uma "sacola de palavras").
- Para comparar: modelos gigantes têm bilhões de pesos.
  Este tem 10.253. Pequeno, mas é uma rede neural de verdade.

---

# KOSA + API própria

Versão maior, treinada utilizando outras IAs em 8min12s:

- 532 frases-base -> 12.768 frases de treino com gírias, abreviações
  e erros de digitação
- 24 intenções (as 13 do Mini + clima, música, lembrete, motivação,
  fome, cansaço, estresse, conhecimento, código, história, elogio)
- Embeddings de palavras (96) + pedaços de palavra (32),
  camadas ocultas de 256 e 128 neurônios
- 316.568 pesos, vocabulário de 1.896 palavras
- 95,9% de acerto em 97 frases nunca vistas
  (erros: "preciso sair falou", "quero escutar algo legal",
  "energia acabou jarvis", "como aviao voa")
- Modelo congelado em `modelo-grande.json` (436 KB)
- Usar o modelo pronto é leve: ~9 ms por frase. Pesado é treinar.

## Onde o processamento acontece?

- **GitHub (repositório):** só guarda os arquivos. Não processa nada.
- **GitHub Pages:** serve os arquivos; o modelo roda no navegador
  de quem visita (`index.html` + `jarvis.js`, API `JarvisAPI.chat`).
  Não existe porta aberta nem servidor no Pages.
- **Servidor (Render, Railway, Fly.io, VPS):** o processamento é
  na máquina da hospedagem. Seu PC só manda a frase e recebe a resposta.
  É assim que se tem API HTTP com porta aberta de verdade.
- **GitHub Actions:** processa em lote (treinar, testar), mas não
  serve como API ao vivo com porta aberta.

## API HTTP (porta aberta)

Sem dependências externas:

    python api.py                  # porta 8000, ou a variável PORT
    KOSA_API_KEY=segredo python api.py   # exige chave

Endpoints:

- `GET /health` — status e métricas
- `POST /chat` com `{"message": "que horas são?"}` ->
  `{"response": ..., "intent": ..., "confidence": ..., "scores": [...]}`
- `GET /chat?message=oi`
- `POST /v1/chat/completions` — formato compatível com a API da OpenAI

Com chave definida, mande `X-API-Key: segredo` ou
`Authorization: Bearer segredo`. Limite de 60 requisições/minuto por IP.

Para hospedar: `Dockerfile` e `render.yaml` prontos. No Render,
conecte o repositório do GitHub e ele sobe sozinho a cada atualização;
a chave é gerada automaticamente pela variável `KOSA_API_KEY`.

## GitHub Pages (navegador)

Suba `index.html`, `jarvis.js` e `modelo-grande.json` no repositório
e ative o Pages. A página expõe:

    await JarvisAPI.ready;
    JarvisAPI.chat("que horas são?");
    // { response, intent, confidence, scores, model }
