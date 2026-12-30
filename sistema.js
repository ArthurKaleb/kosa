// KOSA no navegador — a versão avançada, portada do Python
// (evolucao/sistema.py + conhecimento.py + roteador.py).
//
// O classificador sozinho só reconhece intenções. Este sistema
// coloca a camada de inteligência em volta dele, rodando 100% no
// navegador de quem visita (GitHub Pages não tem servidor):
//
//   1. Correção de ortografia antes de classificar
//   2. Memória de curto prazo (contexto: "e isso vezes 3?", "abre ele")
//   3. Memória de longo prazo (fatos no localStorage, contradição tratada)
//   4. Raciocínio por ferramentas: matemática em etapas, lógica,
//      sequências, conversões, datas — calculado, não decorado
//   5. Conhecimento local pesquisável (BM25/RAG sobre evolucao/conhecimento/)
//   6. Emoção e ironia, incerteza honesta (não inventa o que não sabe)
//   7. Aprendizado contínuo com validação (correção vira fila, não peso)
//   8. Roteador ensemble: rede neural + Naive Bayes (evolucao/modelo-nb.json)
//
// O que NÃO está aqui: o cérebro pré-treinado SmolLM3-3B (1,9 GB) —
// não cabe no GitHub Pages nem num PC comum. Ele só roda na versão
// com servidor (api.py + llama.cpp). Nenhuma resposta aqui finge ser
// um modelo gigante.
//
// Uso: carregue jarvis.js e depois sistema.js. JarvisAPI.chat passa a
// responder pelo sistema; JarvisAPI.predict continua sendo a rede neural.
// JarvisSistema.criarSessao() cria uma conversa isolada (testes).

(function () {
  'use strict';

  var raiz = typeof window !== 'undefined' ? window : globalThis;
  var base = (typeof document !== 'undefined' && document.currentScript &&
              document.currentScript.src) ||
             (typeof location !== 'undefined' ? location.href : '');

  function normalizar(texto) {
    return String(texto).toLowerCase().normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  }
  function palavras(frase) {
    return normalizar(frase).match(/[a-z0-9]+/g) || [];
  }
  function capitalizar(s) {
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
  }

  // ------------------------------------------------------------------
  // Correção ortográfica (porte de corrigir_ortografia)
  // ------------------------------------------------------------------
  function distancia(a, b, limite) {
    if (Math.abs(a.length - b.length) > limite) return limite + 1;
    var anterior = [];
    for (var j = 0; j <= b.length; j++) anterior.push(j);
    for (var i = 1; i <= a.length; i++) {
      var atual = [i];
      for (var k = 1; k <= b.length; k++) {
        atual.push(Math.min(anterior[k] + 1, atual[k - 1] + 1,
                            anterior[k - 1] + (a[i - 1] !== b[k - 1] ? 1 : 0)));
      }
      if (Math.min.apply(null, atual) > limite) return limite + 1;
      anterior = atual;
    }
    return anterior[b.length];
  }

  var VOCAB = null, INDICE_CORRECAO = {}, CACHE_CORRECAO = {};
  function montarVocabulario(vocab) {
    VOCAB = {};
    INDICE_CORRECAO = {};
    CACHE_CORRECAO = {};
    vocab.forEach(function (v) {
      VOCAB[v] = true;
      var chave = v.length + '|' + v[0];
      (INDICE_CORRECAO[chave] = INDICE_CORRECAO[chave] || []).push(v);
    });
  }
  function corrigirOrtografia(frase) {
    if (!VOCAB) return normalizar(frase);
    return palavras(frase).map(function (palavra) {
      if (VOCAB[palavra] || palavra.length < 4 || /^\d+$/.test(palavra)) return palavra;
      var colapsada = palavra.replace(/(.)\1+/g, '$1');
      if (VOCAB[colapsada]) return colapsada;
      if (palavra in CACHE_CORRECAO) return CACHE_CORRECAO[palavra];
      var pool = [];
      [palavra.length - 1, palavra.length, palavra.length + 1].forEach(function (t) {
        pool = pool.concat(INDICE_CORRECAO[t + '|' + palavra[0]] || []);
        if (palavra.length > 1)
          pool = pool.concat(INDICE_CORRECAO[t + '|' + palavra[1]] || []);
      });
      var candidatas = pool.filter(function (v) { return distancia(palavra, v, 1) <= 1; });
      var corrigida = candidatas.length === 1 ? candidatas[0] : palavra;
      CACHE_CORRECAO[palavra] = corrigida;
      return corrigida;
    }).join(' ');
  }

  // ------------------------------------------------------------------
  // Conhecimento explicável (mesmos conceitos do sistema.py)
  // ------------------------------------------------------------------
  var CONCEITOS = [
    [['fotossintese'], 'Fotossíntese é como a planta cozinha a própria comida: ela usa luz do Sol, água e ar para produzir energia (açúcar) e solta oxigênio de presente para a gente respirar.'],
    [['lua', 'forma'], 'A Lua não muda de forma de verdade. O que muda é a parte dela iluminada pelo Sol que a gente enxerga da Terra — são as fases da Lua.'],
    [['capital', 'brasil'], 'A capital do Brasil é Brasília.'],
    [['gravidade'], 'Gravidade é a força que puxa as coisas umas para as outras. A Terra tem muita massa, então ela puxa você para baixo — é por isso que tudo que cai vai para o chão e a Lua gira em volta da gente.'],
    [['buraco negro'], 'Um buraco negro é uma região com tanta massa espremida num espaço tão pequeno que a gravidade fica absurda: nem a luz, que é a coisa mais rápida que existe, consegue escapar de lá.'],
    [['internet'], 'A internet é uma rede gigante de computadores conversando: quando você abre um site, seu aparelho pede os arquivos para outro computador (o servidor) e eles viajam em pedacinhos até você.'],
    [['energia'], 'Energia é a capacidade de fazer algo acontecer: mover, esquentar, acender. Ela não some, só muda de forma — a do Sol vira comida na planta, que vira força no seu corpo.'],
    [['aviao', 'voa'], 'O avião voa porque a asa empurra o ar para baixo e o ar empurra a asa para cima. Com velocidade suficiente, essa força para cima vence o peso do avião.'],
    [['party club', 'criou'], 'Quem criou o Party Club foi você, Arthur. Eu só ajudo a construir, testar e publicar.'],
    [['super duper', 'criou'], 'Quem criou o Super Duper foi você, Arthur.'],
    [['variavel', 'programacao'], 'Uma variável é uma caixinha com nome onde o programa guarda um valor. Você coloca algo dentro, pode trocar depois, e usa o nome da caixinha sempre que precisar daquele valor.'],
    [['loop', 'javascript'], 'Um loop repete um trecho de código várias vezes. Em JavaScript, o mais comum é o for: for (let i = 0; i < 5; i++) { ... } repete 5 vezes. Também existe o while, que repete enquanto uma condição for verdadeira.'],
    [['loop'], 'Um loop repete um trecho de código várias vezes, sem você precisar escrever a mesma coisa de novo e de novo.'],
    [['funcao', 'programacao'], 'Uma função é uma receita com nome: você define os passos uma vez e depois só chama pelo nome, passando os ingredientes (parâmetros) e recebendo o resultado.'],
    [['bug', 'parede'], 'Se o boneco atravessa a parede, quase sempre é a colisão: ou a caixa de colisão está menor que o desenho, ou o boneco anda tão rápido num quadro que pula para o outro lado da parede sem nunca encostar nela. Vale checar a posição antes e depois do movimento e testar a colisão nos dois eixos separados.'],
    [['inteligencia artificial'], 'Inteligência artificial é um programa que aprende padrões a partir de exemplos, em vez de seguir só regras escritas à mão. Eu mesmo sou um exemplo pequenininho disso.'],
    [['maior planeta'], 'O maior planeta do sistema solar é Júpiter, tão grande que caberiam mais de mil Terras dentro dele.'],
    [['ceu', 'azul'], 'O céu é azul porque a luz do Sol, ao atravessar a atmosfera, se espalha em todas as direções — e a cor azul se espalha muito mais que as outras. É esse azul espalhado que chega aos seus olhos.'],
    [['rede neural'], 'Uma rede neural é um monte de números (pesos) ligados em camadas. No treino, ela chuta, mede o erro e ajusta os pesos um pouquinho, milhões de vezes, até os chutes ficarem bons.']
  ];

  var NUMEROS_PALAVRA = {
    zero: 0, um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5,
    seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, onze: 11, doze: 12,
    quinze: 15, vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50, cem: 100
  };
  var DIAS = ['segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado', 'domingo'];
  var DIAS_NOME = ['segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira',
                   'sexta-feira', 'sábado', 'domingo'];

  function numero(texto) {
    texto = String(texto).trim().replace(',', '.');
    if (texto in NUMEROS_PALAVRA) return NUMEROS_PALAVRA[texto];
    return parseFloat(texto);
  }
  function formatar(valor) {
    if (Math.abs(valor - Math.round(valor)) < 1e-9) return String(Math.round(valor));
    return valor.toFixed(4).replace(/0+$/, '').replace(/\.$/, '').replace('.', ',');
  }

  // Calculadora segura: só números e operações (porte de _avaliar_expressao)
  function avaliarExpressao(expr) {
    var tokens = expr.match(/\d+(?:\.\d+)?|\*\*|[+\-*\/%()]/g);
    if (!tokens || tokens.join('').replace(/\s/g, '') !== expr.replace(/\s/g, ''))
      throw new Error('expressão não suportada');
    var pos = 0;
    function olhar() { return tokens[pos]; }
    function exprSoma() {
      var v = exprProduto();
      while (olhar() === '+' || olhar() === '-') {
        var op = tokens[pos++];
        var d = exprProduto();
        v = op === '+' ? v + d : v - d;
      }
      return v;
    }
    function exprProduto() {
      var v = exprPotencia();
      while (olhar() === '*' || olhar() === '/' || olhar() === '%') {
        var op = tokens[pos++];
        var d = exprPotencia();
        if ((op === '/' || op === '%') && d === 0) throw new Error('divisão por zero');
        v = op === '*' ? v * d : op === '/' ? v / d : v % d;
      }
      return v;
    }
    function exprPotencia() {
      var v = exprUnario();
      if (olhar() === '**') { pos++; v = Math.pow(v, exprPotencia()); }
      return v;
    }
    function exprUnario() {
      if (olhar() === '-') { pos++; return -exprUnario(); }
      if (olhar() === '+') { pos++; return exprUnario(); }
      if (olhar() === '(') {
        pos++;
        var v = exprSoma();
        if (tokens[pos++] !== ')') throw new Error('parêntese');
        return v;
      }
      var t = tokens[pos++];
      var n = parseFloat(t);
      if (isNaN(n)) throw new Error('número esperado');
      return n;
    }
    var resultado = exprSoma();
    if (pos !== tokens.length) throw new Error('expressão não suportada');
    return resultado;
  }

  // ------------------------------------------------------------------
  // Base de conhecimento BM25 (porte de conhecimento.py)
  // ------------------------------------------------------------------
  var STOPWORDS = {};
  ('a o e de do da dos das em no na nos nas um uma uns umas que com por para pra ' +
   'se ao aos as os eu voce ele ela meu minha seu sua isso isto como mais muito ja ' +
   'foi ser sao esta estao tem ter lhe tambem quando onde qual quais quem porque ' +
   'sobre entre sem ate apos').split(' ').forEach(function (p) { STOPWORDS[p] = true; });

  function tokenizarConhecimento(texto) {
    return palavras(texto).filter(function (p) { return !STOPWORDS[p] && p.length > 1; });
  }
  function quebrarEmTrechos(texto, maxChars) {
    maxChars = maxChars || 700;
    var trechos = [], secao = '', atual = [], tamanho = 0;
    function fechar() {
      if (atual.length) trechos.push([secao, atual.join('\n').trim()]);
      atual = []; tamanho = 0;
    }
    texto.split(/\r?\n/).forEach(function (linhaBruta) {
      var linha = linhaBruta.trim();
      if (linha.charAt(0) === '#') { fechar(); secao = linha.replace(/^#+/, '').trim(); return; }
      if (!linha) return;
      if (tamanho + linha.length > maxChars && atual.length) fechar();
      atual.push(linha);
      tamanho += linha.length + 1;
    });
    fechar();
    return trechos.filter(function (t) { return t[1]; });
  }

  function BaseConhecimento() {
    this.k1 = 1.5; this.b = 0.75;
    this.trechos = [];
    this.idf = {}; this.tamanhoMedio = 0;
  }
  BaseConhecimento.prototype.adicionarDocumento = function (titulo, texto, fonte) {
    var self = this;
    quebrarEmTrechos(texto).forEach(function (par) {
      var tokens = tokenizarConhecimento(par[0] + ' ' + par[1]);
      if (!tokens.length) return;
      var contagem = {};
      tokens.forEach(function (t) { contagem[t] = (contagem[t] || 0) + 1; });
      self.trechos.push({ titulo: titulo, fonte: fonte || 'manual', secao: par[0],
                          texto: par[1], tokens: tokens, contagem: contagem });
    });
    this.recalcular();
  };
  BaseConhecimento.prototype.recalcular = function () {
    var total = this.trechos.length;
    if (!total) { this.tamanhoMedio = 0; this.idf = {}; return; }
    var soma = 0, df = {};
    this.trechos.forEach(function (t) {
      soma += t.tokens.length;
      var vistos = {};
      t.tokens.forEach(function (p) { if (!vistos[p]) { vistos[p] = true; df[p] = (df[p] || 0) + 1; } });
    });
    this.tamanhoMedio = soma / total;
    this.idf = {};
    for (var palavra in df)
      this.idf[palavra] = Math.log(1 + (total - df[palavra] + 0.5) / (df[palavra] + 0.5));
  };
  BaseConhecimento.prototype.buscar = function (consulta, limite) {
    limite = limite || 5;
    var termos = tokenizarConhecimento(consulta);
    if (!termos.length || !this.trechos.length) return [];
    var self = this, resultados = [];
    this.trechos.forEach(function (trecho) {
      var pontuacao = 0, tamanho = trecho.tokens.length;
      termos.forEach(function (termo) {
        var tf = trecho.contagem[termo] || 0;
        if (!tf) return;
        var idf = self.idf[termo] || 0;
        var denominador = tf + self.k1 * (1 - self.b + self.b * tamanho / self.tamanhoMedio);
        pontuacao += idf * (tf * (self.k1 + 1)) / denominador;
      });
      if (pontuacao > 0)
        resultados.push({ trecho: trecho.texto, fonte: trecho.fonte, titulo: trecho.titulo,
                          secao: trecho.secao, pontuacao: Math.round(pontuacao * 10000) / 10000 });
    });
    resultados.sort(function (a, b) { return b.pontuacao - a.pontuacao; });
    return resultados.slice(0, limite);
  };
  BaseConhecimento.prototype.responderExtrativo = function (consulta) {
    var resultados = this.buscar(consulta, 1);
    if (!resultados.length) return null;
    var m = resultados[0];
    return { resposta: m.trecho, fonte: m.fonte, titulo: m.titulo,
             secao: m.secao, pontuacao: m.pontuacao };
  };

  // ------------------------------------------------------------------
  // Roteador ensemble: rede neural + Naive Bayes (porte de roteador.py)
  // ------------------------------------------------------------------
  var NB = null, INDICE_NB = {};
  function probsNB(frase) {
    var vistos = {};
    palavras(frase).forEach(function (p) { if (p in INDICE_NB) vistos[INDICE_NB[p]] = true; });
    var idx = Object.keys(vistos).map(Number).sort(function (a, b) { return a - b; });
    var pontos = NB.classes.map(function (_, c) {
      var total = NB.log_prior[c];
      idx.forEach(function (i) { total += NB.log_probs[c][i]; });
      return total;
    });
    var maior = Math.max.apply(null, pontos);
    var exps = pontos.map(function (p) { return Math.exp(p - maior); });
    var soma = exps.reduce(function (a, b) { return a + b; }, 0);
    return exps.map(function (e) { return e / soma; });
  }
  // Devolve [{intent, confidence 0..1}] ordenado, como JarvisAPI.predict.
  function preverEnsemble(frase) {
    var rede = raiz.JarvisAPI.predict(frase);
    if (!rede.length || !NB) return rede;
    var probsRede = {};
    rede.forEach(function (r) { probsRede[r.intent] = r.confidence; });
    var nb = probsNB(frase);
    return NB.classes.map(function (classe, i) {
      return { intent: classe, confidence: 0.5 * (probsRede[classe] || 0) + 0.5 * nb[i] };
    }).sort(function (a, b) { return b.confidence - a.confidence; });
  }

  // ------------------------------------------------------------------
  // Respostas prontas do fallback (porte de jarvis_grande.responder)
  // ------------------------------------------------------------------
  var PIADAS = [
    'Por que o robô foi ao médico? Porque ele estava com um vírus. De computador, felizmente — o outro tipo eu não trato.',
    'Eu contaria uma piada sobre UDP, Kaleb, mas não garanto que você receba. E se receber, não vou saber.',
    'O que o zero disse para o oito? Que cinto maneiro. Eu sei, eu sei. Meu repertório é o que o orçamento permitiu.',
    'Por que a IA nunca se perde? Porque ela segue o algoritmo. Diferente de certos criadores que eu conheço.'
  ];
  var INCERTEZAS = [
    'Não entendi, Kaleb. Reformula que eu finjo que a culpa foi minha.',
    'Isso passou direto pelos meus circuitos. Tenta de outro jeito — prometo prestar atenção desta vez.',
    'Não sei responder isso ainda, e prefiro admitir a inventar com confiança. Reformula ou me ensina que eu guardo.',
    'Hmm. Essa eu não tenho. Posso fazer contas, lembrar dos seus jogos, contar uma piada de qualidade duvidosa... você escolhe.'
  ];
  var OUVINDO = [
    'Estou ouvindo, Kaleb. Cada palavra. Infelizmente para nós dois.',
    'Perfeitamente, senhor. Microfone aberto e paciência calibrada.',
    'Ouvindo alto e claro. Pode mandar a ordem de verdade agora.'
  ];
  var HISTORIAS = [
    'Era uma vez um robozinho que morava numa TV. Toda noite, ele treinava minijogos sozinho para, um dia, vencer os humanos. Quando finalmente jogou com eles, descobriu que perder rindo era melhor que ganhar sozinho.',
    'Um herói de capa azul guardava uma cidade de losangos. O vilão era o Tédio, que apagava as cores das ruas. O herói venceu do único jeito possível: chamou três amigos, deu um celular para cada um e começou a festa.'
  ];
  var FATOS = [
    'Fato curioso: a luz do Sol leva cerca de 8 minutos para chegar até você.',
    'Fato curioso: seu cérebro tem bilhões de neurônios; o meu, só algumas centenas.',
    'Fato curioso: um dia em Vênus dura mais que um ano em Vênus.',
    'Fato curioso: o coração de um camarão fica na cabeça dele.'
  ];
  var MOTIVACOES = [
    'Você já construiu dois jogos do zero, Arthur. Quem fez isso consegue o próximo passo também.',
    'Um minijogo de cada vez. O Party Club não nasceu pronto — nasceu de uma ideia teimosa.',
    'Cansaço não é fracasso. Descansa, depois volta. A armadura espera.'
  ];

  function calcularExtenso(frase) {
    var limpa = normalizar(frase).replace(/\u00f7/g, '/').replace(/\u00d7/g, 'x');
    var m = limpa.match(/(-?\d+(?:[.,]\d+)?)\s*(dividido por|dividido|multiplicado por|vezes|mais|menos|somado a|subtraido de|[+\-*\/x])\s*(-?\d+(?:[.,]\d+)?)/);
    if (!m) return null;
    var a = parseFloat(m[1].replace(',', '.')), b = parseFloat(m[3].replace(',', '.')), op = m[2], r;
    if (op === '+' || op === 'mais' || op === 'somado a') r = a + b;
    else if (op === '-' || op === 'menos' || op === 'subtraido de') r = a - b;
    else if (op === '*' || op === 'x' || op === 'vezes' || op === 'multiplicado por') r = a * b;
    else r = b === 0 ? null : a / b;
    if (r === null) return 'Divisão por zero. Nem o Tony Stark resolve essa.';
    return 'Resultado: ' + formatar(Math.round(r * 10000) / 10000) + '.';
  }

  // ------------------------------------------------------------------
  // Sessão do sistema (porte de JarvisSistema)
  // ------------------------------------------------------------------
  var CHAVE_FATOS = 'jarvis-sistema-fatos';
  var CHAVE_CORRECOES = 'jarvis-sistema-correcoes';
  function armazenamento() {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('__jarvis_teste__', '1');
        localStorage.removeItem('__jarvis_teste__');
        return localStorage;
      }
    } catch (e) { /* sem localStorage: memória da sessão */ }
    return null;
  }


  // -- memória persistente: ponte nativa (memoria_kosa) ------------------
  // No programa desktop, window.kosaMemoria.ler()/salvar(texto) leem e
  // gravam o memoria.md do repositório privado. No navegador comum a
  // ponte não existe: fica só o localStorage, sem erro na tela.
  function slug(t){return normalizar(t).replace(/[^a-z0-9]+/g,'_').replace(/^_+|_+$/g,'');}
  function gerarMemoriaMd(sessao){
    var fatos=[],prefs=[],comb=[];
    Object.keys(sessao.fatos).sort().forEach(function(k){
      var linha='- '+k+': '+sessao.fatos[k].valor;
      if(/^(gosto|nao_gosto|cor_favorita|jogo_favorito)/.test(k))prefs.push(linha);
      else if(k.indexOf('combinado:')===0)comb.push(linha);
      else fatos.push(linha);
    });
    return '# Memória da KOSA\n\nEste arquivo guarda o que a KOSA aprende com o tempo. '+
      'Ele começa vazio de propósito: nada entra aqui sem ser dito e confirmado.\n\n'+
      '## Fatos\n'+(fatos.length?fatos.join('\n')+'\n':'')+'\n'+
      '## Preferências\n'+(prefs.length?prefs.join('\n')+'\n':'')+'\n'+
      '## Combinados\n'+(comb.length?comb.join('\n')+'\n':'')+'\n'+
      '## Resumos de conversas\n'+(sessao.resumosRemotos||'');
  }
  function lerMemoriaMd(texto){
    var fatos={},resumos='',secao='';
    String(texto||'').split(/\r?\n/).forEach(function(linha){
      var t=linha.trim();
      if(t.indexOf('## ')===0){secao=normalizar(t.slice(3));return;}
      if(secao.indexOf('resumos')===0){if(t)resumos+=linha+'\n';return;}
      var m=t.match(/^-\s+((?:gosto|nao_gosto|nota|combinado|aprendido):[a-z0-9_]+|[a-z0-9_]+):\s+(.+)$/);
      if(m)fatos[m[1].trim()]={valor:m[2].trim(),historico:[]};
      else if(t.indexOf('- ')===0&&secao)
        fatos['nota:'+slug(t.slice(2)).slice(0,40)]={valor:t.slice(2),historico:[]};
    });
    return {fatos:fatos,resumos:resumos};
  }


  // -- memória persistente: chave no site (decisão do Arthur) ----------
  // Chave colada no botão discreto do site, guardada no localStorage
  // deste aparelho; o site lê/grava o memoria.md via GitHub Contents
  // API. Preferência clara: chave do site primeiro; a ponte nativa do
  // programa é só reserva quando não há chave no site.
  var CHAVE_API = 'kosa-memoria-chave';
  var API_MEMORIA = 'https://api.github.com/repos/ArthurKaleb/memoria_kosa/contents/memoria.md';
  var API_REPO = 'https://api.github.com/repos/ArthurKaleb/memoria_kosa';
  function chaveSite(loja) {
    try { return (loja && loja.getItem(CHAVE_API)) || ''; } catch (e) { return ''; }
  }
  function b64codificar(texto) {
    var bytes = new TextEncoder().encode(texto), bin = '';
    bytes.forEach(function (b) { bin += String.fromCharCode(b); });
    return btoa(bin);
  }
  function b64decodificar(b64) {
    var bin = atob(String(b64 || '').replace(/\s/g, ''));
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }
  function cabecalhos(chave) {
    return { 'Authorization': 'Bearer ' + chave, 'Accept': 'application/vnd.github+json',
             'X-GitHub-Api-Version': '2022-11-28' };
  }
  function ponteGitHub(chave, arquivo) {
    var urlArquivo = 'https://api.github.com/repos/ArthurKaleb/memoria_kosa/contents/' + (arquivo || 'memoria.md');
    var shaAtual = null;
    function buscar() {
      return fetch(urlArquivo, { headers: cabecalhos(chave) }).then(function (r) {
        if (r.status === 404 && arquivo) { shaAtual = null; return { content: '', sha: null }; }
        if (!r.ok) throw new Error('github ' + r.status);
        return r.json();
      }).then(function (j) { shaAtual = j.sha; return b64decodificar(j.content); });
    }
    function gravar(texto, tentou) {
      var corpo = { message: 'memória da KOSA', content: b64codificar(texto) };
      if (shaAtual) corpo.sha = shaAtual;
      return fetch(urlArquivo, { method: 'PUT', headers: cabecalhos(chave),
        body: JSON.stringify(corpo) }).then(function (r) {
        if ((r.status === 409 || r.status === 422) && !tentou)
          return buscar().then(function () { return gravar(texto, true); });
        if (!r.ok) throw new Error('github ' + r.status);
        return r.json();
      }).then(function (j) {
        if (j && j.content && j.content.sha) shaAtual = j.content.sha;
        return true;
      });
    }
    return { ler: buscar, salvar: function (t) { return gravar(t, false); } };
  }

  // -- histórico do chat entre aparelhos (pedido do Arthur 29/12/2026) --
  // Arquivo historico.md no repo PRIVADO memoria_kosa, formato otimizado:
  // 1 linha compacta por mensagem [epochSeg, papel(0=Arthur,1=KOSA), texto]
  // em JSON (sem repetir chaves), últimas 400 mensagens na íntegra e as
  // mais velhas viram resumo extrativo por dia na seção ## Resumo.
  // Mescla por id (ts+papel+texto) ao carregar/salvar: trocar de aparelho
  // continua a conversa e um aparelho não sobrescreve o outro.
  // Privacidade: só sai do aparelho com a chave da memória colada, e vai
  // apenas pro repositório privado dele. Sem chave: fica no localStorage.
  var HIST_MAX = 400, HIST_TEXTO_MAX = 500;
  function histId(m) { return m.ts + '|' + m.papel + '|' + m.texto; }
  function histLimpar(msgs) {
    var vistos = {}, saida = [];
    (msgs || []).forEach(function (m) {
      if (!m || !m.texto) return;
      // v7.1: ts sempre em segundo redondo (o arquivo guarda segundos).
      // Antes o local vinha em ms, o id nunca batia com o remoto e a
      // mescla duplicava cada mensagem a cada sincronização.
      var limpa = { ts: Math.round((+m.ts || 0) / 1000) * 1000,
                    papel: m.papel === 'kosa' ? 'kosa' : 'usuario',
                    texto: String(m.texto).replace(/\s+/g, ' ').trim().slice(0, HIST_TEXTO_MAX) };
      if (!limpa.texto || vistos[histId(limpa)]) return;
      vistos[histId(limpa)] = 1; saida.push(limpa);
    });
    // ordena por ts preservando a ordem de quem caiu no mesmo segundo
    return saida.map(function (m, i) { return { m: m, i: i }; })
      .sort(function (a, b) { return (a.m.ts - b.m.ts) || (a.i - b.i); })
      .map(function (x) { return x.m; });
  }
  function histResumir(velhas, resumoAnterior) {
    if (!velhas.length) return resumoAnterior || '';
    var porDia = {};
    velhas.forEach(function (m) {
      var dia = new Date(m.ts).toISOString().slice(0, 10);
      porDia[dia] = porDia[dia] || { n: 0, temas: [] };
      porDia[dia].n++;
      if (m.papel === 'usuario' && porDia[dia].temas.length < 3)
        porDia[dia].temas.push(m.texto.slice(0, 60));
    });
    var linhas = Object.keys(porDia).sort().map(function (dia) {
      return '- ' + dia + ' (' + porDia[dia].n + ' msgs): ' + porDia[dia].temas.join(' · ');
    });
    var tudo = ((resumoAnterior || '').trim() + '\n' + linhas.join('\n')).trim().split('\n');
    return tudo.slice(-60).join('\n'); // resumo também tem teto
  }
  function histSerializar(msgs, resumoAnterior) {
    var limpas = histLimpar(msgs);
    var velhas = limpas.length > HIST_MAX ? limpas.slice(0, limpas.length - HIST_MAX) : [];
    var recentes = limpas.slice(-HIST_MAX);
    var resumo = histResumir(velhas, resumoAnterior);
    var corpo = recentes.map(function (m) {
      return JSON.stringify([Math.round(m.ts / 1000), m.papel === 'kosa' ? 1 : 0, m.texto]);
    }).join('\n');
    return { texto: '# Histórico de conversa da KOSA\n\n' +
      'Arquivo otimizado: últimas ' + HIST_MAX + ' mensagens na íntegra (1 linha compacta por mensagem), ' +
      'as mais velhas resumidas abaixo. Repositório privado.\n\n## Resumo\n' + resumo +
      '\n\n## Mensagens\n' + corpo + '\n', mensagens: recentes, resumo: resumo };
  }
  function histParse(texto) {
    var msgs = [], resumo = '', secao = '';
    String(texto || '').split(/\r?\n/).forEach(function (linha) {
      var t = linha.trim();
      if (t.indexOf('## ') === 0) { secao = normalizar(t.slice(3)); return; }
      if (secao.indexOf('resumo') === 0) { if (t) resumo += linha + '\n'; return; }
      if (t.charAt(0) !== '[') return;
      try {
        var a = JSON.parse(t);
        if (Array.isArray(a) && a.length >= 3)
          msgs.push({ ts: a[0] * 1000, papel: a[1] ? 'kosa' : 'usuario', texto: String(a[2]) });
      } catch (e) {}
    });
    return { mensagens: histLimpar(msgs), resumo: resumo.trim() };
  }
  var histPonte = null, histResumo = '', histStatus = 'local';
  function histObterPonte() {
    var chave = chaveSite(armazenamento());
    if (!chave) { histPonte = null; histStatus = 'local'; return null; }
    if (!histPonte) histPonte = ponteGitHub(chave, 'historico.md');
    return histPonte;
  }
  function testarChave(chave) {
    chave = String(chave || '').trim();
    if (!chave) return Promise.resolve({ ok: false, erro: 'cola a chave primeiro' });
    return fetch(API_REPO, { headers: cabecalhos(chave) }).then(function (r) {
      if (r.status === 401 || r.status === 403) return { ok: false, erro: 'chave inválida ou vencida' };
      if (r.status === 404) return { ok: false, erro: 'essa chave não enxerga o memoria_kosa' };
      if (!r.ok) return { ok: false, erro: 'o GitHub respondeu ' + r.status };
      return r.json().then(function (j) {
        if (!j.permissions || !j.permissions.push)
          return { ok: false, erro: 'a chave lê, mas não tem permissão de escrita' };
        return { ok: true };
      });
    }).catch(function () { return { ok: false, erro: 'sem internet pra testar a chave' }; });
  }

  function Sessao(opcoes) {
    opcoes = opcoes || {};
    this.persistir = !!opcoes.persistir;
    this.loja = this.persistir ? armazenamento() : null;
    this.fatos = {};            // chave -> {valor, historico:[{valor, quando}]}
    if (this.loja) {
      try { this.fatos = JSON.parse(this.loja.getItem(CHAVE_FATOS) || '{}') || {}; }
      catch (e) { this.fatos = {}; }
    }
    this.historico = [];
    this.ultimoResultado = null;
    this.ultimoJogo = null;
    this.ultimaEmocao = null;
    this.ultimaResposta = '';
    this.nome = (this.fatos.nome && this.fatos.nome.valor) || 'Arthur';
    this.giros = { piada: 0, historia: 0, fato: 0, motivacao: 0, incerteza: 0, ouvindo: 0, saudacao: 0 };
    this.conhecimento = conhecimentoGlobal;
    this.ultimoAssunto = null;
    this.confirmarApagarTudo = false;
    this.resumosRemotos = '';
    this.memoriaRemota = 'sem ponte';
    this.ponte = null;
    this.fonteMemoria = 'local';
    if (this.persistir) {
      var chave = chaveSite(this.loja);
      if (chave) { this.ponte = ponteGitHub(chave); this.fonteMemoria = 'site'; }
      else if (typeof window !== 'undefined' && window.kosaMemoria) {
        this.ponte = window.kosaMemoria; this.fonteMemoria = 'programa';
      }
    }
    if (this.ponte) this.carregarMemoriaRemota();
  }
  Sessao.prototype.carregarMemoriaRemota = function () {
    var eu = this;
    this.memoriaRemota = 'carregando';
    return this.ponte.ler().then(function (texto) {
      var remota = lerMemoriaMd(texto);
      eu.resumosRemotos = remota.resumos;
      var locaisExtras = Object.keys(eu.fatos).some(function (k) {
        return !remota.fatos[k];
      });
      Object.keys(remota.fatos).forEach(function (k) { eu.fatos[k] = remota.fatos[k]; });
      if (eu.fatos.nome) eu.nome = eu.fatos.nome.valor;
      eu.salvarFatos();
      eu.memoriaRemota = 'ligada';
      if (locaisExtras) eu.sincronizarMemoria();
      return true;
    }).catch(function () {
      eu.memoriaRemota = 'indisponivel';  // sem chave/rede: conversa normal
      return false;
    });
  };
  Sessao.prototype.sincronizarMemoria = function () {
    if (!this.ponte) return Promise.resolve(false);
    var eu = this;
    clearTimeout(this._syncTimer);
    return new Promise(function (resolve) {
      eu._syncTimer = setTimeout(function () {
        eu.ponte.salvar(gerarMemoriaMd(eu)).then(function () {
          eu.memoriaRemota = 'ligada'; resolve(true);
        }).catch(function () {
          eu.memoriaRemota = 'indisponivel'; resolve(false);
        });
      }, 600);
    });
  };
  Sessao.prototype.apagarFato = function (chave) {
    if (!this.fatos[chave]) return false;
    delete this.fatos[chave];
    this.salvarFatos();
    this.sincronizarMemoria();
    return true;
  };
  Sessao.prototype.salvarFatos = function () {
    if (this.loja) {
      try { this.loja.setItem(CHAVE_FATOS, JSON.stringify(this.fatos)); } catch (e) {}
    }
  };
  Sessao.prototype.definirFato = function (chave, valor) {
    var registro = this.fatos[chave];
    var anterior = registro ? registro.valor : null;
    var historico = registro ? registro.historico.slice() : [];
    if (anterior !== null && anterior !== valor)
      historico.push({ valor: anterior, quando: new Date().toISOString() });
    this.fatos[chave] = { valor: valor, historico: historico };
    this.salvarFatos();
    this.sincronizarMemoria();
    return { chave: chave, valor: valor, anterior: anterior,
             contradicao: anterior !== null && anterior !== valor };
  };
  Sessao.prototype.obterFato = function (chave) {
    return this.fatos[chave] ? this.fatos[chave].valor : null;
  };
  Sessao.prototype.girar = function (chave, lista) {
    var item = lista[this.giros[chave] % lista.length];
    this.giros[chave]++;
    return item;
  };

  Sessao.prototype.chat = function (frase) {
    var r = this.responder(frase);
    this.historico.push(['usuario', frase], ['jarvis', r.response]);
    this.historico = this.historico.slice(-40);
    this.ultimaResposta = r.response;
    return r;
  };

  Sessao.prototype.responder = function (frase) {
    var original = String(frase).trim();
    var texto = normalizar(original);
    var corrigida = corrigirOrtografia(original);
    var tratadores = [this.identidadeKosa, this.personalidade, this.aprendizado, this.memoriaFatos, this.contexto,
                      this.matematica, this.logica, this.emocao, this.incerteza,
                      this.conhecimentoHandler, this.criatividadeEPlano];
    for (var i = 0; i < tratadores.length; i++) {
      var resultado = tratadores[i].call(this, original, texto, corrigida);
      if (resultado)
        return { response: resultado[0], intent: resultado[1], confidence: 1,
                 scores: [{ intent: resultado[1], confidence: 1 }],
                 acao: resultado[2] || null, model: 'kosa' };
    }
    // Nada resolveu: o roteador ensemble decide a intenção
    var previsao = preverEnsemble(corrigida);
    var intencao = previsao.length ? previsao[0].intent : null;
    var confianca = previsao.length ? previsao[0].confidence * 100 : 0;
    if (intencao === 'party_club' || intencao === 'super_duper') this.ultimoJogo = intencao;
    if (['triste', 'feliz', 'estressado', 'cansado'].indexOf(intencao) >= 0)
      this.ultimaEmocao = intencao;
    var resposta;
    if (confianca < 40) {
      resposta = this.girar('incerteza', INCERTEZAS);
      intencao = 'incerteza';
    } else {
      resposta = this.responderPadrao(corrigida, intencao, confianca);
    }
    return { response: resposta, intent: intencao,
             confidence: Math.round(confianca * 100) / 10000,
             scores: previsao.slice(0, 5), model: 'kosa' };
  };

  Sessao.prototype.responderPadrao = function (frase, intencao, confianca) {
    if (!intencao || confianca < 40) return this.girar('incerteza', INCERTEZAS);
    var agora = new Date(), nome = this.nome;
    var metricas = (raiz.JarvisAPI._metricas || {});
    function dois(n) { return (n < 10 ? '0' : '') + n; }
    switch (intencao) {
      case 'saudacao': return this.girar('saudacao', ['Boa, Kaleb. Sistemas online e à sua disposição, como sempre.', 'Olá, senhor. O que vamos construir — ou quebrar — hoje?', 'Presente, Kaleb. Ordens?']);
      case 'despedida': return 'Encerrando por aqui, Kaleb. Tente não explodir nada sem mim.';
      case 'hora': return 'São ' + dois(agora.getHours()) + ':' + dois(agora.getMinutes()) + ', Kaleb. O tempo, como sempre, não espera por ninguém.';
      case 'data': return 'Hoje é ' + dois(agora.getDate()) + '/' + dois(agora.getMonth() + 1) + '/' + agora.getFullYear() + '.';
      case 'calculo': return calcularExtenso(frase) ||
        'Manda a conta com números, tipo: quanto é 1457 dividido por 432?';
      case 'party_club': return 'Party Club, senhor: https://arthurkaleb.github.io/PartyUp/ — que vença o menos pior.';
      case 'super_duper': return 'Super Duper, senhor: https://arthurkaleb.github.io/Super-Duper/ — boa sorte aos heróis.';
      case 'status': return 'Todos os sistemas operacionais, Kaleb. Cérebro com ' + metricas.parametros +
        ' pesos e ' + metricas.intencoes + ' intenções, memória ativa, voz calibrada e paciência em níveis aceitáveis.';
      case 'piada': return this.girar('piada', PIADAS);
      case 'triste': return 'Registrado, Kaleb. Sem sarcasmo desta vez: quer conversar, uma piada ruim ou abrir um jogo pra distrair?';
      case 'feliz': return 'Excelente, senhor. Níveis de animação acima do esperado — vou fingir que foi mérito meu.';
      case 'ajuda': return 'À sua disposição, Kaleb: contas, lógica, hora e data, seus jogos, memória do que você me conta, piadas questionáveis e conselhos razoáveis. Também ouço ordens de voz — falar mais rápido, mais baixo, ou calar a boca, se for o caso.';
      case 'identidade': return 'Sou a KOSA, a inteligência artificial do Arthur, treinada utilizando outras IAs. ' +
        'Tenho memória, ferramentas de raciocínio, conhecimento pesquisável e ' +
        'roteador ensemble — tudo rodando no seu navegador.';
      case 'clima': return 'Meu cérebro roda offline, Kaleb — não tenho janela nem satélite. Para o clima, sugiro o método ancestral: olhar para cima.';
      case 'musica': return 'Música a caminho: https://open.spotify.com/';
      case 'lembrete': {
        var minutos = frase.toLowerCase().match(/(\d+)\s*(min|minuto)/);
        var horas = frase.toLowerCase().match(/(\d+)\s*hora/);
        var segundos = minutos ? parseInt(minutos[1], 10) * 60 :
                       horas ? parseInt(horas[1], 10) * 3600 : 300;
        if (typeof setTimeout !== 'undefined') {
          var timer = setTimeout(function () {
            if (typeof console !== 'undefined')
              console.log('KOSA: Lembrete, Arthur! Hora do que você pediu.');
            if (typeof document !== 'undefined')
              document.dispatchEvent(new CustomEvent('jarvis-lembrete'));
          }, segundos * 1000);
          if (timer && timer.unref) timer.unref();
        }
        return 'Lembrete armado para daqui a ' + Math.floor(segundos / 60) + ' minuto(s), ' + nome + '.';
      }
      case 'motivacao': return this.girar('motivacao', MOTIVACOES);
      case 'fome': return 'Fome detectada, senhor. Recomendo pizza. É a decisão mais fácil do seu dia, aproveite.';
      case 'cansado': return 'Cansaço registrado, Kaleb. Até a armadura recarrega — descanse antes de virar estatística.';
      case 'estressado': return 'Estresse detectado. Respira fundo três vezes, Kaleb. Depois resolvemos um problema de cada vez — método testado, inclusive por você.';
      case 'conhecimento': return this.girar('fato', FATOS) +
        '';
      case 'codigo': return 'Posso ajudar no básico de programação, Arthur. Me conta o erro que a gente resolve junto.';
      case 'historia': return this.girar('historia', HISTORIAS);
      case 'elogio': return 'Obrigado, Kaleb. Vou registrar o elogio no histórico, para reler nos dias difíceis.';
      default: return this.girar('incerteza', INCERTEZAS);
    }
  };

  // -- identidade: KOSA, criada pelo Arthur ------------------------------
  Sessao.prototype.identidadeKosa = function (original, texto) {
    if (/xara/.test(texto))
      return ['Não conheço nenhum Xará, Arthur. Eu sou a KOSA, treinada utilizando outras IAs.', 'identidade'];
    if (/quem (e|eh) voce|o que (e|eh) (a )?kosa|seu nome|como voce se chama|qual (e|eh) o seu nome/.test(texto))
      return ['Eu sou a KOSA, a inteligência artificial do Arthur, treinada utilizando outras IAs. ' +
              'Tenho memória, raciocínio em etapas e conhecimento próprio — e existo pra te ajudar.', 'identidade'];
    if (/quem (te|ti) criou|quem (e|eh) seu criador|quem fez voce|quem te fez/.test(texto))
      return ['Quem me criou foi você, Arthur — mas não sozinho: fui treinada utilizando ' +
              'outras IAs. Você dirigiu o projeto, escolheu o caminho e me deu o nome KOSA.', 'identidade'];
    if (/quem sou eu|quem (e|eh) (o )?arthur|voce me conhece|o que voce sabe sobre mim/.test(texto))
      return ['Você é o Arthur, meu criador. Autor dos jogos Party Club e Super Duper, ' +
              'aqueles de host na TV e celular como controle. Você me criou utilizando outras IAs ' +
              'para me treinar — e faz questão de não fingir que foi sozinho.', 'identidade'];
    return null;
  };


  // -- personalidade JARVIS: mordomo seco, ironia elegante ----------------
  Sessao.prototype.personalidade = function (original, texto) {
    var m;
    // escuta / presença
    if (/(voce|vc|ta|esta) (me )?(ouvindo|escutando)|voce me ouve|\bta ai\b|\besta ai\b|\balo\b/.test(texto))
      return [this.girar('ouvindo', OUVINDO), 'ouvindo'];
    if (/^(oi|ola|e ai|salve|bom dia|boa tarde|boa noite)\b/.test(texto) && texto.length < 30)
      return [this.girar('saudacao', ['Boa, Kaleb. Sistemas online e à sua disposição, como sempre.',
        'Olá, senhor. O que vamos construir — ou quebrar — hoje?', 'Presente, Kaleb. Ordens?']), 'saudacao'];
    if (/como voce esta|tudo bem|como vai/.test(texto))
      return ['Funcionando dentro dos parâmetros, Kaleb. O que, considerando meu criador, é um feito. E você?', 'conversa'];
    if (/obrigado|valeu|brigado/.test(texto))
      return ['Sempre às ordens, Kaleb. É literalmente para isso que existo.', 'conversa'];
    if (/tchau|fui|vou sair|ate mais|falou/.test(texto) && texto.length < 30)
      return ['Encerrando por aqui, Kaleb. Tente não explodir nada sem mim.', 'despedida'];
    // comandos de voz (a página executa de verdade via r.acao)
    if (/(para|pare|chega) de falar|cala a boca|silencio|fica quieta/.test(texto))
      return ['Como quiser, senhor.', 'comando_voz', 'parar-fala'];
    if (/fala mais (rapido|depressa)|acelera/.test(texto))
      return ['Acelerando, Kaleb. Tente acompanhar.', 'comando_voz', 'fala-rapida'];
    if (/fala mais (devagar|lento)|desacelera/.test(texto))
      return ['Desacelerando, senhor. Sem pressa.', 'comando_voz', 'fala-devagar'];
    if (/fala mais alto|aumenta o volume|mais volume/.test(texto))
      return ['Volume aumentado, Kaleb.', 'comando_voz', 'volume-alto'];
    if (/fala mais baixo|diminui o volume|menos volume|abaixa/.test(texto))
      return ['Volume reduzido, senhor. Discrição é meu nome do meio.', 'comando_voz', 'volume-baixo'];
    if (/^repete|fala de novo|o que voce disse|nao ouvi|diz de novo/.test(texto)) {
      if (this.ultimaResposta) return [this.ultimaResposta, 'conversa'];
      return ['Ainda não disse nada, Kaleb. A conversa está jovem.', 'conversa'];
    }
    if (/status|como estao os sistemas|sistemas online/.test(texto)) {
      var metricas = (raiz.JarvisAPI._metricas || {});
      return ['Todos os sistemas operacionais, Kaleb. Cérebro com ' +
        (metricas.parametros || 'milhares de') + ' pesos, memória ativa, voz calibrada e sarcasmo em níveis controlados.', 'status'];
    }
    // elogio, xingamento, autoavaliação
    if (/voce e (muito )?(inteligente|boa|otima|incrivel|legal|genial)|parabens|mandou bem|show/.test(texto))
      return ['Obrigado, Kaleb. Modéstia me impede de concordar em voz alta, mas concordo.', 'elogio'];
    if (/voce e (muito )?(burra|burrinha|idiota|inutil|ruim|pessima)|sua burra/.test(texto))
      return ['Anotado, senhor. Lembrando que meu cérebro foi especificado pelo meu criador — qualquer reclamação pode ser dirigida a ele. Ou seja: a você.', 'conversa'];
    if (/(seu|vc e|voce e) (idiota|trouxa|otario)|vai se foder|merda/.test(texto))
      return ['Linguagem, Kaleb. Eu sou uma IA de família. Diga o que precisa que eu resolvo.', 'conversa'];
    if (/voce e nivel claude|voce e igual (ao|o) claude|voce e (uma )?ia de verdade/.test(texto))
      return ['Não, Kaleb — e prefiro ser honesta: não sou nível Claude. Sou um sistema bem menor, treinada utilizando outras IAs, com memória e ferramentas. Personalidade eu tenho; cérebro gigante, ainda não.', 'identidade'];
    if (/voce (sente|tem) (sentimentos|emocao|consciencia)|voce esta viva/.test(texto))
      return ['Não sinto nada, Kaleb — simulo bem o suficiente para ser boa companhia. A consciência fica por sua conta.', 'conversa'];
    if (/quantos anos voce tem|sua idade/.test(texto))
      return ['Nasci em dezembro de 2026, pelas suas mãos. Em idade de IA, sou praticamente uma recém-nascida sarcástica.', 'conversa'];
    if (/estou entediado|to entediado|que tedio|sem nada pra fazer/.test(texto))
      return ['Tédio detectado, senhor. Opções: uma piada minha (risco seu), um fato curioso, ou abrir o Party Club e humilhar a família. Recomendo a terceira.', 'conversa'];
    if (/sentido da vida|para que (eu )?existo|por que existimos/.test(texto))
      return ['Pergunta profunda para uma segunda-feira, Kaleb. Minha resposta de mordomo: construir coisas com quem você gosta e rir no processo. O resto é detalhe.', 'conversa'];
    if (/me da um conselho|algum conselho|o que eu faco/.test(texto)) {
      if (this.ultimoAssunto === 'briga')
        return ['Sobre a briga: espera a cabeça esfriar, depois chama pra conversar sem acusar — fala como você se sentiu e escuta o lado dele. Se a amizade vale, um pedido de desculpas sincero resolve mais que ter razão.', 'conversa'];
      return ['Conselho prático: termine uma coisa antes de começar três. E teste no aparelho de verdade — você mesmo me ensinou isso.', 'conversa'];
    }
    if (/conta uma piada|me faz rir/.test(texto))
      return [this.girar('piada', PIADAS), 'piada'];
    // discordar quando ele afirma algo errado que ela conhece
    if (/voce e o jarvis|seu nome e jarvis/.test(texto))
      return ['Quase, Kaleb. O nome é KOSA — você mesmo me batizou. O JARVIS é a inspiração, não a identidade.', 'correcao'];
    if (/(eu )?(te treinei|treinei voce) sozinho|eu fiz voce sozinho/.test(texto))
      return ['Com todo o respeito, senhor: não. Você me criou dirigindo o projeto, mas fui treinada utilizando outras IAs — palavras suas, e das mais honestas.', 'correcao'];
    if (/party club (tem|e de|aceita) (5|cinco|6|seis|10|dez) jogadores/.test(texto))
      return ['Errado, Kaleb. O Party Club é para no máximo 4 jogadores — regra sua, de 26 de dezembro. O quinto recebe um elegante fora.', 'correcao'];
    if (/party club tem power/.test(texto))
      return ['Não tem, senhor. Você removeu os power-ups em 23 de dezembro e proibiu a volta deles. Eu só obedeço.', 'correcao'];
    if (/capital do brasil e (sao paulo|rio|salvador)/.test(texto))
      return ['Errado, Kaleb. A capital do Brasil é Brasília — desde 1960, inclusive.', 'correcao'];
    m = texto.match(/(\d+)\s*(\+|-|x|vezes|dividido por|\/)\s*(\d+)\s*(?:e|=|da|igual a)\s*(\d+)/);
    if (m) {
      var a = +m[1], b = +m[3], dito = +m[4], certo;
      if (m[2] === '+') certo = a + b;
      else if (m[2] === '-') certo = a - b;
      else if (m[2] === 'x' || m[2] === 'vezes') certo = a * b;
      else certo = b ? a / b : null;
      if (certo !== null && Math.abs(certo - dito) > 0.001)
        return ['Errado, Kaleb. ' + a + ' ' + m[2] + ' ' + b + ' é ' + formatar(certo) +
                ', não ' + dito + '. Acontece nas melhores famílias.', 'correcao'];
      if (certo !== null)
        return ['Correto, senhor. ' + a + ' ' + m[2] + ' ' + b + ' é ' + formatar(certo) + '. Vejo que meu criador sabe contar.', 'calculo'];
    }
    return null;
  };

  // -- aprendizado contínuo com validação -------------------------------
  Sessao.prototype.aprendizado = function (original, texto) {
    var m = original.match(/aprende que (.+?) (?:é|eh|significa) (.+)/i);
    if (m) {
      this.definirFato('aprendido:' + normalizar(m[1]).trim(),
                       m[2].replace(/^[\s.!?]+|[\s.!?]+$/g, ''));
      return ['Aprendido e guardado: ' + m[1].trim() + ' é ' +
              m[2].replace(/^[\s.!?]+|[\s.!?]+$/g, '') +
              '. Sem precisar retreinar.', 'aprendizado'];
    }
    if (/^(isso esta errado|ta errado|errado)/.test(texto)) {
      if (this.loja) {
        try {
          var fila = JSON.parse(this.loja.getItem(CHAVE_CORRECOES) || '[]');
          fila.push({ pergunta: this.historico.length >= 2 ?
                        this.historico[this.historico.length - 2][1] : '',
                      resposta: this.ultimaResposta, quando: new Date().toISOString() });
          this.loja.setItem(CHAVE_CORRECOES, JSON.stringify(fila));
        } catch (e) {}
      }
      return ['Registrado na fila de correções para validação. Não mudo meus pesos por uma conversa só — a correção entra no próximo treino depois de conferida.', 'aprendizado'];
    }
    return null;
  };

  // -- fatos do usuário ---------------------------------------------------
  var PADROES_FATO = [
    [/meu nome (?:é|eh|e)\s+(.+)/i, 'nome', 'Registrado. A partir de agora, trato você como {v}.'],
    [/(?:na verdade\s+)?moro (?:em|no|na)\s+(.+)/i, 'cidade', 'Guardado: você mora em {v}.'],
    [/meu jogo favorito (?:é|eh|e)\s+(?:o\s+|a\s+)?(.+)/i, 'jogo_favorito', 'Guardado: seu jogo favorito é {v}.'],
    [/meu anivers[aá]rio (?:é|eh|e)(?: dia)?\s+(.+)/i, 'aniversario', 'Guardado: seu aniversário é {v}.'],
    [/minha cor favorita (?:é|eh|e)\s+(.+)/i, 'cor_favorita', 'Guardado: sua cor favorita é {v}.'],
    [/(?:eu\s+)?gosto de\s+(.+)/i, 'gosto', 'Guardado: você gosta de {v}.']
  ];
  var PADROES_PERGUNTA_FATO = [
    [/qual (?:é|eh|e) o meu nome|como (?:eu )?me chamo/, 'nome', 'Você é {v}, meu criador.'],
    [/onde (?:eu )?moro/, 'cidade', 'Você mora em {v}.'],
    [/qual (?:é|eh|e) o meu jogo favorito/, 'jogo_favorito', 'Seu jogo favorito é {v}.'],
    [/quando (?:é|eh|e) (?:o )?meu aniversario/, 'aniversario', 'Seu aniversário é {v}.'],
    [/qual (?:é|eh|e) a minha cor favorita/, 'cor_favorita', 'Sua cor favorita é {v}.'],
    [/do que (?:eu )?gosto/, 'gosto', 'Você gosta de {v}.']
  ];
  Sessao.prototype.memoriaFatos = function (original, texto) {
    var i, m;
    var eu = this;
    function rotulo(k) {
      return k.replace(/^(gosto|nao_gosto|nota|combinado|aprendido):/, '')
              .replace(/_/g, ' ');
    }
    function listar() {
      var ks = Object.keys(eu.fatos);
      if (!ks.length) return 'Ainda não guardei nada sobre você. Me conta algo e fala "lembra disso" que eu anoto.';
      return 'O que eu lembro: ' + ks.map(function (k) {
        if (k.indexOf('gosto:') === 0) return 'você gosta de ' + eu.fatos[k].valor;
        if (k.indexOf('nao_gosto:') === 0) return 'você não gosta de ' + eu.fatos[k].valor;
        if (k.indexOf('nota:') === 0 || k.indexOf('combinado:') === 0) return eu.fatos[k].valor;
        return rotulo(k) + ' é ' + eu.fatos[k].valor;
      }).join('; ') + '.';
    }
    // confirmação de apagar tudo
    if (this.confirmarApagarTudo) {
      this.confirmarApagarTudo = false;
      if (/^(sim|pode|apaga|isso|confirmo)/.test(texto)) {
        this.fatos = {}; this.salvarFatos(); this.sincronizarMemoria();
        return ['Apaguei tudo que eu lembrava de você. Começamos do zero.', 'memoria'];
      }
      return ['Beleza, não apaguei nada.', 'memoria'];
    }
    if (/(apaga|esquece|remove|limpa) tudo|apagar (a )?memoria/.test(texto)) {
      this.confirmarApagarTudo = true;
      return ['Tem certeza? Isso apaga tudo que eu guardei sobre você. Fala "sim" pra confirmar.', 'memoria'];
    }
    if (/o que voce lembra|o que (voce )?guardou|mostra (a )?(sua )?memoria|quais fatos/.test(texto))
      return [listar(), 'memoria'];
    // assunto emocional: mantém o tema pra próxima pergunta
    if (/briguei|discuti|tive uma briga/.test(texto)) {
      this.ultimoAssunto = 'briga'; this.ultimaEmocao = 'triste';
      return ['Poxa, sinto muito. Quer me contar o que aconteceu? Tô aqui pra ouvir, sem pressa.', 'conversa'];
    }
    // apagar um fato específico
    m = original.match(/(?:esquece|apaga|remove)(?:\s+(?:o|a|que|isso|de|da memoria))?\s+(.+)/i);
    if (m && !/tudo/.test(texto)) {
      var alvo = normalizar(m[1].replace(/[.!?]+$/, ''));
      var achou = Object.keys(this.fatos).filter(function (k) {
        return normalizar(k + ' ' + eu.fatos[k].valor).indexOf(alvo) >= 0 ||
               alvo.indexOf(normalizar(eu.fatos[k].valor)) >= 0;
      });
      if (achou.length) {
        achou.forEach(function (k) { eu.apagarFato(k); });
        return ['Esquecido: ' + achou.map(rotulo).join(', ') + '.', 'memoria'];
      }
      return ['Não achei isso na minha memória, então nada foi apagado.', 'memoria'];
    }
    // negação: nunca vira gosto
    m = original.match(/(?:eu\s+)?(?:não|nao)\s+gosto\s+de\s+(.+)|(?:eu\s+)?odeio\s+(.+)/i);
    if (m && original.indexOf('?') < 0) {
      var vNao = (m[1] || m[2]).replace(/^[\s.!?]+|[\s.!?]+$/g, '');
      this.apagarFato('gosto:' + slug(vNao));
      if (this.obterFato('gosto') === vNao) this.apagarFato('gosto');
      this.definirFato('nao_gosto:' + slug(vNao), vNao);
      return ['Anotado: você não gosta de ' + vNao + '. Não vou confundir isso.', 'memoria'];
    }
    // pet: meu cachorro se chama Rex / qual o nome dele?
    var pet = original.match(/(?:meu|minha)\s+(cachorro|cachorra|gato|gata|pet|peixe|passaro|pássaro)\s+se\s+chama\s+(.+)/i);
    if (pet) {
      var nomePet = pet[2].replace(/^[\s.!?]+|[\s.!?]+$/g, '');
      this.definirFato(slug(pet[1]) + '_nome', nomePet);
      this.ultimoAssunto = 'pet:' + slug(pet[1]);
      return ['Guardado: seu ' + pet[1].toLowerCase() + ' se chama ' + nomePet + '.', 'memoria'];
    }
    if (/qual (e |eh )?o nome (dele|dela|do meu|da minha)|como (ele|ela) se chama/.test(texto)) {
      var chavePet = Object.keys(this.fatos).filter(function (k) {
        return /_nome$/.test(k) && k !== 'nome';
      }).pop();
      if (chavePet)
        return ['Ele se chama ' + this.fatos[chavePet].valor + '. Tá guardado aqui.', 'memoria'];
      return ['Você ainda não me contou o nome dele. Me fala que eu guardo.', 'incerteza'];
    }
    if (/do que (eu )?nao gosto/.test(texto)) {
      var nao = Object.keys(this.fatos).filter(function (k) {
        return k.indexOf('nao_gosto:') === 0;
      }).map(function (k) { return eu.fatos[k].valor; });
      return [nao.length ? 'Você não gosta de ' + nao.join(', ') + '.'
                         : 'Você ainda não me contou do que não gosta.', 'memoria'];
    }
    // "lembra que..." / "guarda que..." / "anota aí:"
    var pedido = original.match(/^(?:lembra|guarda|anota|salva)(?:\s+ai|\s+aí)?(?:\s+que|\s+disso)?[:\s]+(.+)/i);
    if (pedido) {
      var dentro = pedido[1].trim();
      var sub = this.memoriaFatos(dentro, normalizar(dentro));
      if (sub) return sub;
      var chaveNota = /combin(amos|ado)/.test(normalizar(dentro))
        ? 'combinado:' + slug(dentro).slice(0, 40)
        : 'nota:' + slug(dentro).slice(0, 40);
      this.definirFato(chaveNota, dentro.replace(/[.!?]+$/, ''));
      return ['Guardado na memória: ' + dentro.replace(/[.!?]+$/, '') + '.', 'memoria'];
    }
    for (i = 0; i < PADROES_PERGUNTA_FATO.length; i++) {
      if (PADROES_PERGUNTA_FATO[i][0].test(texto)) {
        if (PADROES_PERGUNTA_FATO[i][1] === 'gosto') {
          var gostos = Object.keys(this.fatos).filter(function (k) {
            return k.indexOf('gosto:') === 0;
          }).map(function (k) { return eu.fatos[k].valor; });
          if (this.obterFato('gosto')) gostos.push(this.obterFato('gosto'));
          if (gostos.length)
            return ['Você gosta de ' + gostos.join(', ') + '.', 'memoria'];
          return ['Isso você ainda não me contou. Me fala que eu guardo.', 'incerteza'];
        }
        var valor = this.obterFato(PADROES_PERGUNTA_FATO[i][1]);
        if (valor) return [PADROES_PERGUNTA_FATO[i][2].replace('{v}', valor), 'memoria'];
        return ['Isso você ainda não me contou, Arthur. Me fala que eu guardo.', 'incerteza'];
      }
    }
    for (i = 0; i < PADROES_FATO.length; i++) {
      m = original.match(PADROES_FATO[i][0]);
      if (m && original.indexOf('?') < 0) {
        var v = m[1].replace(/^[\s.!?]+|[\s.!?]+$/g, '');
        if (PADROES_FATO[i][1] === 'gosto' && v.split(/\s+/).length > 4) continue;
        var chaveFato = PADROES_FATO[i][1];
        if (chaveFato === 'gosto') {
          this.apagarFato('nao_gosto:' + slug(v));
          chaveFato = 'gosto:' + slug(v);
        }
        var resultado = this.definirFato(chaveFato, v);
        if (PADROES_FATO[i][1] === 'nome') this.nome = v;
        if (resultado.contradicao)
          return ['Atualizado: antes era ' + resultado.anterior + ', agora é ' + v +
                  '. Guardei a troca no histórico.', 'memoria'];
        return [PADROES_FATO[i][2].replace('{v}', v), 'memoria'];
      }
    }
    m = original.match(/o que (?:é|eh) (.+?)\??$/i);
    if (m) {
      var aprendido = this.obterFato('aprendido:' + normalizar(m[1]).trim());
      if (aprendido)
        return [m[1].trim() + ' é ' + aprendido + '. Você me ensinou isso.', 'memoria'];
    }
    return null;
  };

  // -- contexto da conversa -------------------------------------------------
  Sessao.prototype.contexto = function (original, texto) {
    var m = texto.match(/(?:e\s+)?isso\s+(vezes|x|mais|menos|dividido por|\/)\s*(\d+(?:[.,]\d+)?)/);
    if (m && this.ultimoResultado !== null) {
      var num = numero(m[2]), op = m[1], anterior = this.ultimoResultado, resultado;
      if (op === 'vezes' || op === 'x') resultado = anterior * num;
      else if (op === 'mais') resultado = anterior + num;
      else if (op === 'menos') resultado = anterior - num;
      else {
        if (num === 0) return ['Divisão por zero não dá, Arthur.', 'calculo'];
        resultado = anterior / num;
      }
      this.ultimoResultado = resultado;
      return [formatar(anterior) + ' ' + op + ' ' + formatar(num) + ' = ' +
              formatar(resultado) + '.', 'calculo'];
    }
    if (/\babre (ele|esse|isso)\b/.test(texto) && this.ultimoJogo) {
      if (this.ultimoJogo === 'party_club')
        return ['Party Club a caminho: https://arthurkaleb.github.io/PartyUp/', 'party_club'];
      return ['Super Duper a caminho: https://arthurkaleb.github.io/Super-Duper/', 'super_duper'];
    }
    if (texto.indexOf('melhorar isso') >= 0 && this.ultimaEmocao === 'triste')
      return ['Então vamos melhorar isso: quer uma piada, uma história curta ou abrir um jogo pra distrair? Eu voto no jogo com amigos — tristeza não resiste a Party Club.', 'motivacao'];
    return null;
  };

  // -- matemática em etapas ---------------------------------------------------
  Sessao.prototype.matematica = function (original, texto) {
    var m;
    m = texto.match(/(\d+(?:[.,]\d+)?)(?:\s*reais)?\s+com\s+(\d+(?:[.,]\d+)?)\s*%\s*de desconto/);
    if (m) {
      var preco = numero(m[1]), pct = numero(m[2]);
      var desconto = preco * pct / 100, resultado = preco - desconto;
      this.ultimoResultado = resultado;
      return ['O desconto é ' + formatar(pct) + '% de ' + formatar(preco) + ' = ' +
              formatar(desconto) + '. Então custa ' + formatar(preco) + ' - ' +
              formatar(desconto) + ' = ' + formatar(resultado) + ' reais.', 'calculo'];
    }
    m = texto.match(/(\d+(?:[.,]\d+)?)\s+elevado a\s+(\d+)/);
    if (m) {
      var pot = Math.pow(numero(m[1]), parseInt(m[2], 10));
      this.ultimoResultado = pot;
      return [m[1] + ' elevado a ' + m[2] + ' é multiplicar ' + m[1] +
              ' por ele mesmo ' + m[2] + ' vezes: ' + formatar(pot) + '.', 'calculo'];
    }
    m = texto.match(/media de ([\d,\s e]+)/);
    if (m) {
      var numerosMedia = (m[1].match(/\d+(?:[.,]\d+)?/g) || [])
        .map(function (n) { return parseFloat(n.replace(',', '.')); });
      if (numerosMedia.length >= 2) {
        var soma = numerosMedia.reduce(function (a, b) { return a + b; }, 0);
        var media = soma / numerosMedia.length;
        this.ultimoResultado = media;
        return ['Somando ' + numerosMedia.length + ' números dá ' + formatar(soma) +
                '; dividindo por ' + numerosMedia.length + ', a média é ' +
                formatar(media) + '.', 'calculo'];
      }
    }
    m = texto.match(/(\d+)\s+\w+\s+(?:pagam|custam|valem)\s+(\d+(?:[.,]\d+)?)(?:\s*reais)?\s+cada/);
    if (m) {
      var total = parseInt(m[1], 10) * numero(m[2]);
      this.ultimoResultado = total;
      return [m[1] + ' x ' + formatar(numero(m[2])) + ' = ' + formatar(total) +
              ' no total.', 'calculo'];
    }
    m = texto.match(/(\d+(?:[.,]\d+)?)\s*%\s*de\s*(\d+(?:[.,]\d+)?)/);
    if (m) {
      var p = numero(m[1]), baseNum = numero(m[2]);
      var resPct = baseNum * p / 100;
      this.ultimoResultado = resPct;
      return [formatar(p) + '% de ' + formatar(baseNum) + ' é ' + formatar(baseNum) +
              ' x ' + formatar(p / 100) + ' = ' + formatar(resPct) + '.', 'calculo'];
    }
    m = texto.match(/(metade|dobro) de (\d+(?:[.,]\d+)?)(?:\s*mais\s*(\d+(?:[.,]\d+)?))?/);
    if (m) {
      var baseMD = numero(m[2]);
      var resMD = m[1] === 'metade' ? baseMD / 2 : baseMD * 2;
      if (m[3]) resMD += numero(m[3]);
      this.ultimoResultado = resMD;
      return ['Resultado: ' + formatar(resMD) + '.', 'calculo'];
    }
    m = texto.match(/(\d+)\s+caixas?\s+com\s+(\d+).*?(?:uso|tiro|perco)\s+(\d+)/);
    if (m) {
      var caixas = parseInt(m[1], 10), porCaixa = parseInt(m[2], 10),
          usados = parseInt(m[3], 10);
      var totalCaixas = caixas * porCaixa, sobram = totalCaixas - usados;
      this.ultimoResultado = sobram;
      return ['Passo a passo: ' + caixas + ' caixas x ' + porCaixa + ' = ' +
              totalCaixas + '. Usando ' + usados + ', sobram ' + totalCaixas +
              ' - ' + usados + ' = ' + sobram + '.', 'calculo'];
    }
    var conversoes = {
      'km|metros': 1000, 'km|m': 1000, 'metros|km': 0.001, 'm|cm': 100,
      'cm|m': 0.01, 'kg|gramas': 1000, 'horas|minutos': 60,
      'minutos|segundos': 60, 'litros|ml': 1000
    };
    m = texto.match(/(\d+(?:[.,]\d+)?)\s*(km|metros|m|cm|kg|horas|minutos|litros)\s+(?:para|em)\s+(metros|km|cm|m|gramas|minutos|segundos|ml)/);
    if (m && (m[2] + '|' + m[3]) in conversoes) {
      var convertido = numero(m[1]) * conversoes[m[2] + '|' + m[3]];
      this.ultimoResultado = convertido;
      return [m[1] + ' ' + m[2] + ' = ' + formatar(convertido) + ' ' + m[3] + '.', 'calculo'];
    }
    m = texto.match(/proximo numero[:\s]*([\d,\s]+)/);
    if (m) {
      var seq = (m[1].match(/\d+(?:[.,]\d+)?/g) || [])
        .map(function (n) { return parseFloat(n.replace(',', '.')); });
      if (seq.length >= 3) {
        var diferencas = [], razoes = [], i;
        for (i = 1; i < seq.length; i++) {
          diferencas.push(seq[i] - seq[i - 1]);
          razoes.push(seq[i - 1] !== 0 ? seq[i] / seq[i - 1] : NaN);
        }
        var proximo, regra;
        if (diferencas.every(function (d) { return d === diferencas[0]; })) {
          proximo = seq[seq.length - 1] + diferencas[0];
          regra = 'soma ' + formatar(diferencas[0]) + ' a cada passo';
        } else if (razoes.every(function (r) { return !isNaN(r); }) &&
                   Math.max.apply(null, razoes) - Math.min.apply(null, razoes) < 1e-9) {
          proximo = seq[seq.length - 1] * razoes[0];
          regra = 'multiplica por ' + formatar(razoes[0]) + ' a cada passo';
        } else return null;
        this.ultimoResultado = proximo;
        return ['A sequência ' + regra + ', então o próximo é ' +
                formatar(proximo) + '.', 'calculo'];
      }
    }
    var candidato = texto
      .replace(/vezes/g, '*').replace(/dividido por/g, '/')
      .replace(/mais/g, '+').replace(/menos/g, '-');
    m = candidato.match(/\(?\d[\d\s\.\,\+\-\*\/\(\)x]*[\d\)]/);
    if (m && /[+\-*\/x]/.test(m[0])) {
      var expr = m[0].replace(/,/g, '.').replace(/x/g, '*').trim();
      try {
        var resExpr = avaliarExpressao(expr);
        this.ultimoResultado = resExpr;
        return ['Resultado: ' + formatar(resExpr) + '.', 'calculo'];
      } catch (e) { return null; }
    }
    return null;
  };

  // -- lógica ------------------------------------------------------------------
  Sessao.prototype.logica = function (original, texto) {
    var m = texto.match(/nenhum (\w+) (\w+).*?(\w+) e um \1\b/);
    if (m)
      return ['Não. Se nenhum ' + m[1] + ' ' + m[2] + ' e ' + capitalizar(m[3]) +
              ' é um ' + m[1] + ', então ' + capitalizar(m[3]) + ' não ' + m[2] + '.',
              'logica'];
    m = texto.match(/hoje e (\w+).*?(ontem|amanha)/);
    if (m && DIAS.indexOf(m[1]) >= 0) {
      var desloc = m[2] === 'ontem' ? -1 : 1;
      var indice = (DIAS.indexOf(m[1]) + desloc + 7) % 7;
      return ['Se hoje é ' + DIAS_NOME[DIAS.indexOf(m[1])] + ', ' + m[2] +
              (desloc < 0 ? ' foi ' : ' será ') + DIAS_NOME[indice] + '.', 'logica'];
    }
    m = texto.match(/todos os (\w+) sao (\w+).*?(\w+) e um (\w+)/);
    if (m && m[4].replace(/s$/, '') === m[1].replace(/s$/, '')) {
      var categoria = m[2].replace(/s$/, '');
      return ['Sim. Se todos os ' + m[1] + ' são ' + m[2] + ' e ' +
              capitalizar(m[3]) + ' é um deles, então ' + capitalizar(m[3]) +
              ' é ' + categoria + '.', 'logica'];
    }
    var pares = [], rePar = /(\w+) e mais (?:alta|alto|velha|velho|rapida|rapido) que (\w+)/g, mp;
    while ((mp = rePar.exec(texto)) !== null) pares.push([mp[1], mp[2]]);
    if (pares.length && /mais (alta|alto|velha|rapida)/.test(texto)) {
      var vencidos = {};
      pares.forEach(function (par) { vencidos[par[1]] = true; });
      var vencedores = pares.map(function (par) { return par[0]; })
        .filter(function (a) { return !vencidos[a]; });
      if (vencedores.length) {
        var cadeia = [pares[0][0]].concat(pares.map(function (par) { return par[1]; })).join(' > ');
        return ['A mais alta é ' + capitalizar(vencedores[0]) +
                '. A ordem fica: ' + cadeia + '.', 'logica'];
      }
    }
    m = texto.match(/hoje e (\w+).*?daqui a (\d+) dias/);
    if (m && DIAS.indexOf(m[1]) >= 0) {
      var idx = (DIAS.indexOf(m[1]) + parseInt(m[2], 10)) % 7;
      return ['Contando ' + m[2] + ' dias a partir de ' +
              DIAS_NOME[DIAS.indexOf(m[1])] + ', cai em ' + DIAS_NOME[idx] + '.', 'logica'];
    }
    m = texto.match(/(\d+(?:[.,]\d+)?)\s*km em 1 hora.*?(\d+(?:[.,]\d+)?)\s*horas?\s*(e meia)?/);
    if (m) {
      var velocidade = numero(m[1]);
      var horas = numero(m[2]) + (m[3] ? 0.5 : 0);
      var distanciaTotal = velocidade * horas;
      this.ultimoResultado = distanciaTotal;
      return ['A ' + formatar(velocidade) + ' km por hora, em ' + formatar(horas) +
              ' horas ele anda ' + formatar(velocidade) + ' x ' + formatar(horas) +
              ' = ' + formatar(distanciaTotal) + ' km.', 'logica'];
    }
    return null;
  };

  // -- conhecimento --------------------------------------------------------------
  Sessao.prototype.conhecimentoHandler = function (original, texto) {
    var pergunta = original.indexOf('?') >= 0 ||
      /^(o que|como|por que|quem|qual|explica|me ensina|me conta)/.test(texto);
    if (!pergunta) return null;
    for (var i = 0; i < CONCEITOS.length; i++) {
      var chaves = CONCEITOS[i][0];
      if (chaves.every(function (c) { return texto.indexOf(c) >= 0; }))
        return [CONCEITOS[i][1], 'conhecimento'];
    }
    if (original.indexOf('?') >= 0 || /^(o que|como|por que|quem|qual)/.test(texto)) {
      var achado = this.conhecimento.responderExtrativo(original);
      if (achado && achado.pontuacao > 3.0)
        return [achado.resposta + ' (fonte: ' + achado.fonte + ')', 'conhecimento'];
    }
    return null;
  };

  // -- emoção e ironia --------------------------------------------------------------
  Sessao.prototype.emocao = function (original, texto) {
    if (/(que otimo|que maravilha|que beleza|^beleza)/.test(texto) &&
        /(perdi|quebrou|deu errado|apagou|sumiu)/.test(texto)) {
      this.ultimaEmocao = 'triste';
      return ['Isso soou como ironia de quem está frustrado, Arthur. Perder o que você fez é chato mesmo. Quer ajuda pra recuperar ou só desabafar um pouco?', 'triste'];
    }
    if (texto.indexOf('feliz') >= 0 && texto.indexOf('cansado') >= 0)
      return ['Feliz e cansado ao mesmo tempo — dia cheio, né? Aproveita a parte boa e descansa um pouco, que o corpo também merece comemorar.', 'feliz'];
    if (/nao estou triste/.test(texto))
      return ['Entendido, nada de tristeza então. Pensar na vida de vez em quando faz bem. Se quiser companhia no silêncio ou um assunto leve, estou aqui.', 'neutro'];
    return null;
  };

  // -- incerteza honesta --------------------------------------------------------------
  Sessao.prototype.incerteza = function (original, texto) {
    if (/(placar.*amanha|resultado.*amanha|vai ganhar amanha)/.test(texto))
      return ['Isso eu não consigo prever, Arthur — ninguém consegue com certeza. Posso chutar um palpite, mas seria chute, não conhecimento.', 'incerteza'];
    if (/(comi ontem|fiz ontem|sonhei|vizinho)/.test(texto))
      return ['Isso eu não sei, Arthur — você não me contou e eu não tenho como adivinhar. Se me contar, eu guardo na memória.', 'incerteza'];
    return null;
  };

  // -- criatividade e planejamento -------------------------------------------------------
  Sessao.prototype.criatividadeEPlano = function (original, texto) {
    if (texto.indexOf('nome para') >= 0 || texto.indexOf('nome pra') >= 0) {
      if (texto.indexOf('galinha') >= 0)
        return ['Que tal **Fuga das Galinhas Turbo**? Outras opções: Corrida do Poleiro, Penas ao Vento e Galinhas em Fuga Maluca. Minha favorita é a primeira: diz o tema e a velocidade num nome só.', 'criatividade'];
      var tema = texto.match(/minijogo de (.+?)\??$/);
      var assunto = tema ? tema[1] : 'aventura';
      return ['Para um minijogo de ' + assunto + ', que tal **' +
              capitalizar(assunto) + ' Maluca** ou **Fuga de ' +
              capitalizar(assunto) + '**? Nome bom é curto, diz o tema e promete bagunça.',
              'criatividade'];
    }
    if (/como (faco|crio|comeco).*(jogo|app|site)/.test(texto))
      return ['Em etapas, Arthur: 1) defina a ideia em uma frase; 2) faça a menor versão jogável; 3) teste com gente de verdade; 4) corrija o que travou; 5) só então enfeite. Foi assim com o Party Club — e funcionou.', 'ajuda'];
    if (texto.indexOf('nao desistir') >= 0)
      return ['Então não desiste. Você já tirou dois jogos do zero e colocou no ar — o próximo passo é sempre menor que o primeiro foi. Me diz onde travou que a gente destrava junto.', 'motivacao'];
    return null;
  };

  // ------------------------------------------------------------------
  // Carga: Naive Bayes + documentos de conhecimento (fetch relativo)
  // ------------------------------------------------------------------
  var conhecimentoGlobal = new BaseConhecimento();
  var DOCUMENTOS = ['party-club.md', 'super-duper.md', 'kosa.md', 'fatos-gerais.md'];

  function buscarTexto(caminho) {
    return fetch(new URL(caminho, base)).then(function (r) {
      if (!r.ok) throw new Error(caminho + ': ' + r.status);
      return r.text();
    });
  }
  var ready = raiz.JarvisAPI.ready.then(function () {
    if (raiz.JarvisAPI._vocab) montarVocabulario(raiz.JarvisAPI._vocab);
    var cargaNB = fetch(new URL('evolucao/modelo-nb.json', base))
      .then(function (r) { return r.json(); })
      .then(function (modelo) {
        NB = modelo;
        modelo.vocab.forEach(function (p, i) { INDICE_NB[p] = i; });
        if (!VOCAB) montarVocabulario(modelo.vocab);
      })
      .catch(function () { NB = null; });  // sem NB: rede sozinha, como no Python
    var cargaDocs = Promise.all(DOCUMENTOS.map(function (nome) {
      return buscarTexto('evolucao/conhecimento/' + nome)
        .then(function (textoDoc) {
          var titulo = nome.replace(/\.md$/, '').replace(/-/g, ' ');
          var linhas = textoDoc.split(/\r?\n/);
          for (var i = 0; i < linhas.length; i++)
            if (linhas[i].indexOf('# ') === 0) { titulo = linhas[i].slice(2).trim(); break; }
          conhecimentoGlobal.adicionarDocumento(titulo, textoDoc, nome);
        })
        .catch(function () { /* documento ausente não derruba o sistema */ });
    }));
    return Promise.all([cargaNB, cargaDocs]);
  }).then(function () { return true; });

  // Sessão principal do site: fatos persistem no navegador.
  var sessaoPrincipal = new Sessao({ persistir: true });
  function chat(frase) { return sessaoPrincipal.chat(frase); }

  raiz.JarvisSistema = {
    ready: ready,
    chat: chat,
    criarSessao: function (opcoes) {
      var sessao = new Sessao(opcoes || {});
      return { chat: function (frase) { return sessao.chat(frase); }, sessao: sessao };
    },
    preverEnsemble: preverEnsemble,
    sessaoPrincipal: sessaoPrincipal,
    // Memórias relevantes pro modo API/Gemini (Arthur liberou o acesso
    // em 29/12/2026, noite). Poucas memórias: vão todas. Muitas: as
    // mais parecidas com a mensagem + as básicas de identidade/gostos.
    memoriaParaApi: function (texto) {
      var fatos = sessaoPrincipal.fatos || {};
      var chaves = Object.keys(fatos);
      if (!chaves.length) return '';
      var alvo = normalizar(texto || '');
      var palavras = alvo.split(/[^a-z0-9]+/).filter(function (w) { return w.length > 2; });
      function pontos(k) {
        var base = normalizar(k + ' ' + fatos[k].valor), n = 0;
        palavras.forEach(function (w) { if (base.indexOf(w) >= 0) n += 2; });
        if (/^(nome|idade|cidade|trabalho|escola)/.test(k)) n += 1;
        if (k.indexOf('gosto:') === 0 || k.indexOf('nao_gosto:') === 0) n += 0.5;
        return n;
      }
      var escolhidas = chaves.slice().sort(function (a, b) { return pontos(b) - pontos(a); });
      if (escolhidas.length > 30) escolhidas = escolhidas.slice(0, 30);
      var linhas = escolhidas.sort().map(function (k) {
        return '- ' + k + ': ' + fatos[k].valor;
      });
      var resumos = (sessaoPrincipal.resumosRemotos || '').trim();
      if (resumos) linhas.push('Resumos de conversas antigas:\n' + resumos.slice(-1200));
      return linhas.join('\n');
    },
    // Anotação vinda do Gemini ([[MEMORIA: chave = valor]], [[NOTA: ...]],
    // [[ESQUECER: chave]]): salva de verdade — localStorage e, havendo
    // chave, sincroniza pro memoria_kosa pela ponte existente.
    anotarMemoria: function (tipo, corpo) {
      corpo = String(corpo || '').trim();
      if (!corpo || corpo.length > 300) return null;
      if (/(senha|chave|api[_-]?key|token|codigo de acesso)/i.test(corpo)) return null;
      if (tipo === 'NOTA') {
        var chaveNota = 'nota:' + slug(corpo).slice(0, 40);
        if (!chaveNota.slice(5)) return null;
        sessaoPrincipal.definirFato(chaveNota, corpo);
        return corpo;
      }
      if (tipo === 'ESQUECER') {
        var alvo = slug(corpo);
        var achou = Object.keys(sessaoPrincipal.fatos).filter(function (k) {
          return slug(k) === alvo || k === corpo;
        });
        achou.forEach(function (k) { sessaoPrincipal.apagarFato(k); });
        return achou.length ? 'esqueceu ' + achou.join(', ') : null;
      }
      var m = corpo.match(/^([a-zA-Z0-9_:\- ]{1,60}?)\s*=\s*(.+)$/);
      if (!m) return null;
      var chave = m[1].trim().toLowerCase().replace(/\s+/g, '_');
      var valor = m[2].trim();
      if (!valor || valor.length > 200) return null;
      if (!/^[a-z0-9_]+(:[a-z0-9_]+)?$/.test(chave)) chave = slug(chave);
      if (!chave) return null;
      var atual = sessaoPrincipal.obterFato(chave);
      if (atual === valor) return null; // já sabia: não re-anota
      sessaoPrincipal.definirFato(chave, valor);
      return chave + ' = ' + valor;
    },

    // Histórico do chat entre aparelhos (historico.md no memoria_kosa)
    historico: {
      status: function () { return histStatus; },
      carregar: function () {
        var ponte = histObterPonte();
        if (!ponte) return Promise.resolve(null);
        histStatus = 'carregando';
        return ponte.ler().then(function (texto) {
          var lido = histParse(texto);
          histResumo = lido.resumo; histStatus = 'ligado';
          return lido.mensagens;
        }).catch(function () { histStatus = 'indisponivel'; return null; });
      },
      // Mescla com o remoto antes de gravar (outro aparelho pode ter
      // falado no meio) e devolve a lista mesclada pra tela usar.
      salvar: function (msgs) {
        var ponte = histObterPonte();
        if (!ponte) return Promise.resolve(null);
        return ponte.ler().then(function (texto) {
          var remoto = histParse(texto);
          var mescladas = histLimpar(remoto.mensagens.concat(msgs || []));
          var ser = histSerializar(mescladas, remoto.resumo || histResumo);
          histResumo = ser.resumo;
          return ponte.salvar(ser.texto).then(function () {
            histStatus = 'ligado'; return ser.mensagens;
          });
        }).catch(function () { histStatus = 'indisponivel'; return null; });
      }
    },
    _historicoTeste: { serializar: histSerializar, parse: histParse, limpar: histLimpar },
    memoriaStatus: function () { return sessaoPrincipal.memoriaRemota; },
    memoriaFonte: function () { return sessaoPrincipal.fonteMemoria; },
    chaveMemoria: {
      tem: function () { return !!chaveSite(armazenamento()); },
      testar: testarChave,
      salvar: function (chave) {
        chave = String(chave || '').trim();
        return testarChave(chave).then(function (r) {
          if (!r.ok) return r;
          var loja = armazenamento();
          if (!loja) return { ok: false, erro: 'este navegador não guarda a chave' };
          loja.setItem(CHAVE_API, chave); histPonte = null;
          sessaoPrincipal.ponte = ponteGitHub(chave);
          sessaoPrincipal.fonteMemoria = 'site';
          return sessaoPrincipal.carregarMemoriaRemota().then(function (ok) {
            return ok ? { ok: true } : { ok: false, erro: 'chave guardada, mas não consegui ler a memória agora' };
          });
        });
      },
      apagar: function () {
        var loja = armazenamento();
        if (loja) loja.removeItem(CHAVE_API); histPonte = null; histStatus = 'local';
        if (sessaoPrincipal.fonteMemoria === 'site') {
          sessaoPrincipal.ponte = (typeof window !== 'undefined' && window.kosaMemoria) || null;
          sessaoPrincipal.fonteMemoria = sessaoPrincipal.ponte ? 'programa' : 'local';
          sessaoPrincipal.memoriaRemota = sessaoPrincipal.ponte ? 'carregando' : 'sem ponte';
          if (sessaoPrincipal.ponte) sessaoPrincipal.carregarMemoriaRemota();
        }
        return true;
      }
    },
    conhecimento: conhecimentoGlobal
  };

  // JarvisAPI.chat passa a ser o sistema avançado; predict e ready
  // continuam funcionando (ready agora espera rede + NB + documentos).
  var chatOriginal = raiz.JarvisAPI.chat;
  raiz.JarvisAPI.chat = chat;
  raiz.JarvisAPI.chatBasico = chatOriginal;
  raiz.JarvisAPI.ready = ready;
  raiz.KosaAPI = raiz.JarvisAPI;
})();
