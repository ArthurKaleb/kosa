# JARVIS do Arthur

O JARVIS é a inteligência artificial própria do Arthur, inspirada no
JARVIS do Homem de Ferro e treinada do zero, sem usar modelo pronto
de outra empresa. Ele não é nível Claude: modelos gigantes têm
bilhões de pesos e foram treinados em trilhões de palavras em
milhares de GPUs por meses.

## JARVIS Mini

O JARVIS Mini é uma rede neural pequena: 208 frases de treino,
13 intenções, vocabulário de 242 palavras, 40 neurônios ocultos e
10.253 pesos. Acertou 100% nas 52 frases de teste no mesmo estilo
do treino.

## JARVIS Grande

O JARVIS Grande foi treinado em 8 minutos e 12 segundos com
12.768 frases incluindo gírias, abreviações e erros de digitação,
24 intenções, embeddings de palavras e de pedaços de palavra,
e 316.568 pesos. Acertou 95,9% em 97 frases nunca vistas.
O modelo congelado tem 436 KB e responde em cerca de 9 milissegundos
por frase: treinar é pesado, usar o modelo pronto é leve.

## Hospedagem e API

O objetivo é hospedar o JARVIS no GitHub e ter uma API própria.
O GitHub Pages só serve arquivos estáticos: o modelo roda no
navegador de quem visita, sem porta aberta. Para API HTTP com porta
aberta, o processamento precisa ficar num servidor de hospedagem,
como Render, Railway, Fly.io ou uma VPS. A API preparada tem os
endpoints /chat, /health e /v1/chat/completions, com chave de API
e limite de 60 requisições por minuto.
