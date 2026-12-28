# JARVIS — Evolução máxima: relatório

Data: 27/12/2026. Pedido do Arthur: transformar o classificador de
intenções na versão mais inteligente que esta máquina executa, com
benchmarks honestos e sem parar na primeira melhoria.

## Hardware medido

- CPU: 4 vCPUs AMD EPYC compartilhadas (célula com ~1,5 CPU efetiva)
- RAM: ~6 GB da célula, sem GPU
- Disco: amplo (149 GB livres)
- Python 3.12 + NumPy; nenhum framework de deep learning instalado

Conclusão de engenharia: treinar um modelo de linguagem geral do zero
aqui produziria um modelo fraco depois de dias. O máximo realista é
híbrido: rede neural própria (roteador) + ferramentas determinísticas
+ memória/RAG + modelo pré-treinado pequeno quantizado (transfer
learning) para conversa aberta.

## Arquitetura anterior

JARVIS Grande: classificador de intenções com embeddings de palavras
(96) + pedaços de palavra (32), camadas 256/128, 316.568 pesos,
12.768 frases aumentadas, 24 intenções, 95,9% em 97 frases de teste.
Resposta pronta por intenção; sem contexto, sem memória, sem cálculo
de verdade além de conta simples, sem conhecimento.

## Arquitetura nova (híbrida)

1. **Correção ortográfica** antes de classificar (distância de edição
   com índice por tamanho/letra + cache).
2. **Memória em níveis** (`memoria.py`): curto prazo (turnos), longo
   prazo em JSON com histórico de contradições, aprendizado com fila
   de validação (correção nunca altera peso direto).
3. **Conhecimento local/RAG** (`conhecimento.py`): BM25 do zero sobre
   documentos .md/.txt, resposta extrativa com fonte ou admissão de
   que não sabe; mais explicações próprias de conceitos.
4. **Raciocínio por ferramentas** (`sistema.py`): matemática em etapas
   (porcentagem, desconto, média, potência, sequência, conversão,
   problema de palavras), lógica (silogismo positivo/negativo,
   ordenação, dia da semana, velocidade), contexto ("e isso vezes 3?",
   "abre ele"), emoção/ironia, incerteza honesta, criatividade e plano.
5. **Rede neural própria** continua decidindo a intenção quando
   nenhuma ferramenta resolve (resposta instantânea, sem alucinação).
6. **Cérebro pré-treinado** (`cerebro_llm.py`): llama.cpp + modelo
   GGUF quantizado para conversa aberta/conhecimento, com prompt em
   PT-BR, fatos da memória e trechos do RAG. Se cair, o sistema
   continua respondendo sem ele.

## Benchmarks (frases fora do treinamento)

| Sistema | Benchmark 1 (54 casos) | Benchmark 2 (24 casos novos) |
|---|---|---|
| JARVIS Grande puro | 26/54 = 48% | 11/24 = 46% |
| JARVIS Sistema (sem LLM) | 54/54 = 100% | 24/24 = 100% |

Ressalva honesta: os benchmarks foram escritos por nós e o sistema foi
ajustado contra as falhas deles, então 100% mede cobertura dessas
capacidades, não inteligência geral. O salto real é qualitativo:
contexto, memória, cálculo e lógica que antes eram 0%.

Categorias do Grande puro que eram zero: matemática, lógica, memória
e programação. No sistema, todas as categorias fecham.

## Cérebro pré-treinado: medições nesta máquina

### Qwen3.5-2B Q4_K_M (1,28 GB, Apache 2.0) via llama.cpp b13368

- RAM do servidor: ~2,1 GB com contexto de 4096
- Geração: ~5,1 tokens/s; leitura do prompt: ~22 tokens/s
- Resposta curta: 11–19s (com thinking desligado; ligado, ele gasta
  os tokens pensando em inglês e não responde)
- Qualidade PT-BR: utilizável com prompt limpo e temperatura baixa;
  com histórico/fatos demais, fixa no assunto errado e alucina.
  Erros observados: frase errada sobre poupança ao explicar inflação,
  "vírus pertencem ao reino procariontes", haicai com 4 versos.

### SmolLM3-3B Q4_K_M (1,92 GB, Apache 2.0) — escolhido como cérebro

Mesmas perguntas, mesmo prompt, nesta máquina:

- Inflação para criança: explicação correta e simples.
- Vírus x bactéria: correto e conciso (o Qwen errou um detalhe).
- Haicai: 3 versos, no formato (o Qwen fez 4).
- "Tô meio bolado porque meu jogo bugou": não entendeu a gíria e
  respondeu como suporte técnico genérico — emoção continua no sistema.
- RAM do servidor: ~3,5 GB; carga do modelo: ~52s a frio.
- Resposta curta: 13–31s nesta CPU compartilhada.

Decisão: **SmolLM3 como cérebro principal** (português nativo melhor),
Qwen3.5-2B como alternativa mais leve/rápida (`iniciar-cerebro.sh qwen`).

## Experimento de arquitetura do modelo próprio

Mesmos dados, mesmas 97 frases de teste:

| Arquitetura | Teste | Parâmetros |
|---|---|---|
| Naive Bayes | 97,9% | 45.504 |
| MLP embeddings (8 épocas) | 96,9% | 286.744 |
| Rede em produção (90 épocas) | 95,9% | 316.568 |
| **Ensemble rede + Naive Bayes 50/50** | **97,9%** | — |

MLP sacola-de-palavras foi tentado e abandonado: matriz densa
vocabulário×oculto treina devagar demais nesta CPU sem ganho esperado.
O roteador do sistema agora é o ensemble (`roteador.py` +
`modelo-nb.json`, treinado por `treinar_nb.py`).

## API

`api.py` agora serve o sistema híbrido: sessões com contexto
(`session_id`), memória longa compartilhada em
`evolucao/memoria-dados/`, chave e limite de requisições como antes,
formato OpenAI mantido. `JARVIS_USAR_LLM=1` liga o cérebro
pré-treinado. Testada localmente: memória entre mensagens, desconto
percentual, silogismo e formato OpenAI respondendo certo. Um deadlock
de trava encontrado no teste foi corrigido (RLock) e retestado.

## Limitações reais

- Não é nível Claude e não vira com este hardware: modelo de 2–3B
  quantizado alucina, erra fato fino e é lento em CPU (segundos por
  resposta, contra milissegundos do roteador).
- GitHub Pages não roda este sistema: lá só o classificador leve no
  navegador. API com cérebro pré-treinado exige servidor com
  ~2–4 GB de RAM; hospedagem gratuita comum (512 MB) não comporta.
- Fine-tuning/LoRA do modelo grande sem GPU não é viável aqui;
  adaptação é por prompt, memória, RAG e ferramentas.
- Aprendizado contínuo é por memória/fila validada, não por peso.

## Próximos gargalos

1. Retreinar o roteador com mais frases difíceis e comparar.
2. Testar Gemma 4 E2B se houver RAM/hospedagem maior.
3. Hospedagem: servidor com porta + chave (decisão do Arthur).
4. Mais documentos na base de conhecimento (jogos, código, estudos).
