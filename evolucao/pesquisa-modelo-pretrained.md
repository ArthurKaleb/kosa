# JARVIS — Viabilidade de transfer learning com modelo pré-treinado pequeno

**Data da pesquisa:** 27/12/2026 (America/Sao_Paulo)  
**Escopo desta etapa:** só pesquisa. Nenhum modelo foi baixado e nenhum código existente foi alterado.  
**Hardware considerado:** 4 CPUs AMD EPYC compartilhadas, sem GPU, ~6 GB de RAM da célula, disco amplo.  
**Objetivo final:** API própria hospedada; PC do Arthur não deve rodar IA local pesada.

## Resumo executivo

Transfer learning é o salto certo para o JARVIS sair de classificador de intenções e virar conversacional de verdade. Um modelo aberto pequeno quantizado (0,8B–4B) gera texto, mantém contexto curto, responde conhecimento geral e raciocina em nível básico — algo impossível para os 316.568 pesos atuais, por mais frases que a gente adicione.

**Recomendação principal:** testar primeiro, nesta máquina, **Qwen3.5-2B em GGUF Q4_K_M via llama.cpp** como cérebro conversacional, mantendo o JARVIS Grande atual como roteador rápido/ferramentas determinísticas (hora, cálculo, status, links). Se o teste de português/velocidade decepcionar, comparar com **SmolLM3-3B Q4_K_M** (português explicitamente suportado) e **Gemma 4 E2B QAT GGUF** (licença Apache 2.0, mas arquivo/RAM maiores do que o nome “2B” sugere). Para versão só no navegador/GitHub Pages, o teto realista é **Qwen3.5-0.8B** (ou equivalente ~1B) via WebLLM/WebGPU — e mesmo assim o processamento cai no aparelho de quem visita.

**Hospedagem:** Render free (0,1 CPU / 512 MB, dorme) não comporta LLM pré-treinado útil. GitHub Pages não roda servidor nem abre porta; só entrega arquivos, com site publicado de no máximo 1 GB. API HTTP de verdade exige servidor/VPS/Hugging Face Spaces pago ou equivalente, com pelo menos ~2–4 GB de RAM para 2B–3B Q4 e contexto curto. HF Spaces CPU Basic tem 2 vCPU/16 GB sem custo horário, mas criar Space Gradio/Docker em compute exige plano pago para conta pessoal; serve como protótipo, não como promessa de API grátis estável.

**Honestidade sobre “nível Claude”:** não fica nível Claude. Seria um salto enorme sobre o classificador atual, mas modelo de 0,8B–4B em CPU compartilhada alucina, erra matemática/lógica/código, perde contexto e tem PT-BR variável. Claude é sistema fronteiriço muito maior, com treinamento, alinhamento, ferramentas e infraestrutura incomparáveis. O caminho para *parecer* muito mais capaz é híbrido: modelo pequeno + memória externa + RAG/base de conhecimento + ferramentas determinísticas + roteador atual + admitir quando não sabe.

## Premissas que mandam na escolha

1. **Inferência cabe; treino de pesos, quase não.** Rodar GGUF Q4 de 1–3 GB em CPU é viável. Fazer fine-tuning/LoRA de 2B–4B sem GPU e com ~6 GB de RAM não deve ser prometido. Adaptação inicial: system prompt, memória, RAG, exemplos e ferramentas. LoRA só com GPU externa ou modelo bem menor, com teste cuidadoso.
2. **RAM total ≠ tamanho do arquivo.** Memória = pesos quantizados + KV cache do contexto + buffers/runtime. Contexto anunciado de 32K/128K/262K não deve ser usado inteiro; começar com 4K–8K.
3. **Um usuário por vez.** Em CPU compartilhada, concorrência derruba tokens/s e estoura KV cache. API pública precisa de chave, limite por IP e fila/timeout.
4. **Português precisa ser medido, não presumido.** Card dizer “multilíngue” não garante PT-BR informal bom. Benchmark cego em PT-BR decide.

## Comparação dos candidatos

Tamanhos GGUF e benchmarks de CPU abaixo misturam fontes oficiais (licença, parâmetros, idiomas, memória de pesos) e fontes secundárias (tamanho exato de arquivo Q4_K_M, tokens/s). Onde há divergência entre conversões, está marcado para conferir o artefato exato antes de qualquer download.

| Modelo | Parâmetros | Português | Licença / acesso | GGUF Q4 aprox. | RAM prática (ctx 4K–8K) | Velocidade CPU esperada* | Veredito para o JARVIS |
|---|---:|---|---|---:|---:|---|---|
| **Qwen3.5-0.8B** | 0,8B | Multilíngue amplo (família Qwen) | Apache 2.0 | ~0,53 GB | ~0,8–1,2 GB | ~27 tok/s em 4 vCPUs (fonte secundária) | Melhor para navegador/Pages e custo mínimo; qualidade limitada |
| **Qwen3.5-2B** | 2B | Multilíngue amplo | Apache 2.0 | ~1,28 GB (outra listagem ~1,9 GB; conferir) | ~1,9–2,6 GB | ~15 tok/s em 4 vCPUs (fonte secundária) | **Candidato principal p/ servidor CPU** |
| Qwen3.5-4B / Qwen3-4B | 4B | Multilíngue amplo | Apache 2.0 | ~2,5–2,74 GB | ~3,3–4,5 GB | Provavelmente <10 tok/s aqui | Qualidade máxima ainda viável na célula; apertado p/ hospedagem barata |
| Qwen3-1.7B | 1,7B (1,4B não-embedding), ctx 32.768 | 100+ idiomas/dialetos (card oficial) | Apache 2.0 | ~1,1–1,5 GB conforme conversão | ~1,6–2,2 GB | Faixa de ~15–20 tok/s estimada | Alternativa sólida e bem documentada se Qwen3.5 falhar no teste |
| **SmolLM3-3B** | 3B, pré-treino 11,2T tokens, ctx até 128K | **Português nativo explícito** (en/fr/es/de/it/pt) | Apache 2.0 | Q4_K_M ~1,92 GB; Q8_0 ~3,28 GB | ~2,5–3,2 GB (KV ~0,6 GB em 8K) | Mais lento que Qwen 2B; medir | **Alternativa forte**; benchmark PT-BR direto obrigatório |
| SmolLM2 135M/360M/1.7B | 0,135–1,7B | Principalmente inglês | Apache 2.0 | ~0,11 / 0,27 / 1,06 GB | Baixa | Rápido | Descartado como cérebro principal: PT não garantido |
| Llama 3.2 1B / 3B | 1,23B / 3,21B, ctx 128K | Multilíngue | **Llama Community License, gated** | ~0,8 GB / ~2,0 GB | ~1,5 GB / ~3,3 GB em 8K | 1B Q8_0 ~19 tok/s em 4 CPUs (fonte secundária) | Tecnicamente viável, mas licença gated/customizada e geração mais antiga |
| **Gemma 4 E2B** | 2,3B efetivos; 5,1B com embeddings, ctx 128K | Multilíngue, multimodal | **Apache 2.0** | QAT GGUF ~3,35 GB; Q4_K_M terceiros ~3,11 GB | Pesos Q4_0 oficiais: 2,9 GB sem contexto; total maior | Medir; arquivo grande pesa | Candidato sério, mas “2B” engana no tamanho real |
| Gemma 4 E4B | 4,5B efetivos; 8B com embeddings | Multilíngue, multimodal | Apache 2.0 | QAT GGUF ~5,15 GB | Pesos Q4_0 oficiais: 4,5 GB sem contexto | Lento/apertado | Provavelmente demais p/ célula de ~6 GB e hospedagem barata |
| Gemma 3 1B/4B | 1B/4B | Multilíngue | Termos Gemma customizados, gated | Varia | — | 1B Q4 ~14 tok/s em VM 4 vCPU (secundária) | Superado pelo Gemma 4 em licença; não priorizar |

\* Tokens/s de fontes secundárias em hardware parecido (4 vCPUs, sem GPU, llama.cpp). AMD EPYC compartilhado pode variar bastante; só benchmark local vale como promessa.

### Leitura por família

- **Qwen (3.5 pequeno / 3):** melhor equilíbrio tamanho × licença limpa × multilíngue. Qwen3-1.7B oficial confirma Apache 2.0, 1,7B parâmetros, contexto 32.768 e suporte a 100+ idiomas. Qwen3.5 0.8B/2B começam em modo não-thinking, o que ajuda latência; 4B tende a thinking e gasta tokens.
- **SmolLM3-3B:** card oficial lista português entre os 6 idiomas nativos, Apache 2.0, 11,2T tokens e contexto longo. É o rival mais limpo do Qwen 2B, ao custo de arquivo maior e provavelmente menor velocidade.
- **Llama 3.2:** funciona, mas download gated e licença customizada são atrito real para API própria/redistribuição. Só volta se benchmark PT-BR mostrar vantagem clara.
- **Gemma 4:** Apache 2.0 muda o jogo vs. Gemma 3. Porém embeddings por camada fazem E2B/E4B ocuparem bem mais que o número efetivo. Tabela oficial: E2B Q4_0 = 2,9 GB e E4B Q4_0 = 4,5 GB só para carregar pesos, sem contexto.

## llama.cpp no servidor vs. WebLLM no navegador

### llama.cpp + `llama-server` (recomendado para API de verdade)
- Motor C/C++ para GGUF, CPU/GPU/híbrido, licença MIT.
- `llama-server` expõe API compatível com OpenAI, encaixando atrás da API própria já preparada (`/chat`, `/v1/chat/completions`, chave e limite).
- Processamento fica no servidor; PC do Arthur só manda frase e recebe resposta — atende à preocupação dele.
- Controle total: contexto 4K–8K, threads = 4, temperatura, limite de tokens, timeout, fila de 1 geração por vez.

### WebLLM/WebGPU + GitHub Pages (só demo/versão leve)
- Roda no navegador de quem visita, com WebGPU; exige navegador/GPU compatíveis e download inicial dos pesos, depois cache.
- VRAM estimada: SmolLM2-360M ~376 MB; Gemma 3 1B ~711 MB; Llama 3.2 1B ~879 MB; Qwen3.5-2B ~2,2 GB; Llama 3.2 3B ~2,3 GB.
- Pages só serve estático: site publicado ≤ 1 GB, repo-fonte recomendado ≤ 1 GB, banda soft 100 GB/mês, sem SaaS/comércio como hospedagem gratuita. Logo, pesos de 0,5–2 GB não moram no Pages; o padrão é baixar de CDN/Hugging Face respeitando licença/CORS.
- Se o Arthur abrir, o PC dele processa. Modelo 0,8B/1B pode ser leve o bastante, mas depende de WebGPU e de baixar centenas de MB.

**Conclusão:** Pages + WebLLM = vitrine grátis sem API HTTP. Servidor + llama.cpp = API própria de verdade.

## Hospedagem gratuita/barata: o que cabe

| Opção | Recursos relevantes | Cabe LLM 2B–3B Q4? | Ressalvas |
|---|---|---|---|
| GitHub Pages | Estático, site ≤1 GB, banda soft 100 GB/mês | Não como servidor; só WebLLM no visitante | Sem porta, sem processo, sem chave secreta de verdade |
| Render free | 0,1 CPU, 512 MB RAM, dorme após 15 min, acorda ~1 min | **Não** | Nem 0,8B Q4 + runtime/KV deve ser presumido viável |
| Render pago baixo | 0,5 CPU/512 MB ~US$7/mês; 1 CPU/2 GB ~US$25; 2 CPU/4 GB ~US$85 | Só nos planos maiores, caro p/ CPU | Custo sobe rápido para LLM CPU |
| HF Spaces CPU Basic | 2 vCPU, 16 GB RAM, 50 GB disco não persistente, sem custo horário | Sim, tecnicamente | Criar Gradio/Docker em compute exige plano pago (PRO pessoal); sleep em hardware grátis; quotas/termos; disco não persistente |
| HF Spaces CPU Upgrade | 8 vCPU, 32 GB, ~US$0,03/hora | Sim, com folga | Custo contínuo se ficar ligado; verificar plano/sleep |
| VPS CPU próprio | Depende do plano; mirar ≥2 vCPU reais e 4 GB RAM p/ 2B–3B | Sim | Manutenção, segurança, backup e custo recorrente são do projeto |

Preços/limites acima são da pesquisa de dezembro de 2026 e mudam; reconferir antes de contratar. Nada deve ser contratado nem publicado sem autorização separada do Arthur.

## Arquitetura recomendada (híbrida, sem jogar fora o atual)

1. **Roteador rápido atual (JARVIS Grande):** intenções claras e ferramentas determinísticas — hora/data, cálculo, status, abrir jogos, comandos do sistema. Resposta instantânea e sem alucinação.
2. **Modelo pré-treinado (Qwen3.5-2B Q4_K_M primeiro):** conversa aberta, explicação, conhecimento geral, rascunho de código/texto, contexto curto da conversa.
3. **Memória externa + RAG:** preferências do Arthur, fatos dos jogos, documentos; recuperar trechos relevantes e citar base quando houver. Aprender fato novo = gravar na memória/base, sem retreinar pesos.
4. **Guardrails:** system prompt em PT-BR, limite de tokens, “não sei” quando faltar base, nunca inventar dado de conta/arquivo sem ferramenta, chave de API + rate limit.
5. **Fallback:** se modelo estiver lento/indisponível, roteador responde o básico e avisa.

Isso preserva o que já funciona, evita regressão e concentra o modelo onde ele realmente ganha: linguagem e conhecimento.

## Riscos

- **Alucinação e PT-BR irregular:** modelo pequeno inventa com confiança; gíria/erro de digitação ainda podem confundir.
- **Licença/gating:** Apache 2.0 (Qwen, SmolLM3, Gemma 4) é o caminho limpo. Llama/Gemma 3 têm termos customizados e download gated.
- **Contexto/KV cache:** contexto grande estoura RAM e latência. Travar em 4K–8K no início.
- **Concorrência e abuso:** API aberta sem chave/limite vira minerador de CPU alheio. Chave, limite por IP, timeout e fila são obrigatórios.
- **Sleep/cota/custo:** free tier dorme, tem quota ou exige plano pago; “grátis” pode virar indisponível na hora do uso.
- **Privacidade:** conversa e memória do Arthur em servidor de terceiros exigem cuidado com logs, retenção e segredos fora do código.
- **Manutenção:** atualizar modelo/runtime pode regredir; manter versão anterior e benchmark antes de trocar.
- **Expectativa:** vender como “nível Claude” seria desonesto e quebraria confiança no primeiro erro bobo.

## Próximos passos de teste (antes de decidir download/hospedagem)

1. **Benchmark PT-BR cego e fixo** (prompts fora de qualquer treino): conversa informal com gíria/erro, contexto em vários turnos, conhecimento geral, explicação simples, lógica/matemática, código curto, “não sei”, instrução complexa e contradição.
2. **Candidatos do teste:** Qwen3.5-0.8B, Qwen3.5-2B, SmolLM3-3B e Gemma 4 E2B — todos Q4, mesmo contexto (4K e depois 8K), mesmas perguntas.
3. **Medir nesta máquina:** RAM de pico, tempo até primeiro token, tokens/s com 4 threads, tempo total por resposta e estabilidade em sequência longa.
4. **Critério de aprovação:** PT-BR natural sem trocar de idioma, acerto factual básico, obediência a instrução, latência aceitável para chat e RAM com folga dentro de ~6 GB.
5. **Só depois:** escolher modelo, baixar artefato exato conferindo licença/hash/tamanho, plugar atrás da API com chave/limite e decidir hospedagem com Arthur.

## Fontes

Oficiais/primárias:
- Qwen3-1.7B README oficial: https://huggingface.co/Qwen/Qwen3-1.7B/blob/main/README.md
- Qwen3-1.7B-GGUF README oficial: https://huggingface.co/Qwen/Qwen3-1.7B-GGUF/blob/main/README.md
- SmolLM3-3B README oficial: https://huggingface.co/HuggingFaceTB/SmolLM3-3B/blob/main/README.md
- SmolLM3-3B GGUF (ggml-org): https://huggingface.co/ggml-org/SmolLM3-3B-GGUF/blob/main/README.md
- Gemma 4 — visão geral oficial: https://gemma.ai/models/gemma-4/
- Hugging Face Spaces — visão geral oficial: https://huggingface.co/docs/hub/spaces-overview
- GitHub Pages — limites oficiais: https://docs.github.com/api/article?pathname=/en/pages/getting-started-with-github-pages/github-pages-limits

Secundárias (tamanhos de arquivo, benchmarks de CPU e preços; tratar como estimativa/medição externa):
- Qwen3.5/Gemma 4 e benchmark CPU: https://tech-insider.org/gemma-4-vs-phi-4-mini-vs-qwen3-5-2026/
- SmolLM — gerações/tamanhos: https://www.urhoba.net/en/post/smollm-models-guide
- SmolLM vs. Gemma: https://axiomi.si/guides/smollm-vs-gemma
- SmolLM vs. Llama: https://axiomi.si/guides/smollm-vs-llama
- Gemma 4 — memória/GGUF: https://quantacloud.net/guides/gemma-4-gpu-requirements
- Gemma 4 local/Ollama: https://jacar.es/en/gemma-4-locally-with-ollama/
- WebLLM no navegador: https://pinggy.io/amp/blog/run_llm_in_browser_webgpu/
- Render free tier: https://socketjournal.com/render-free-tier-deploy/
- llama.cpp/Ollama — benchmark CPU: https://igprod.net/ollama-vs-llama-cpp
- Qwen3-4B GGUF — tamanhos: https://www.zxo.com/gguf/qwen/qwen3-4b-gguf/
