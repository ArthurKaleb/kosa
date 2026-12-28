// JARVIS Grande no navegador — a rede neural da versão GitHub Pages.
// A camada avançada (memória, ferramentas, conhecimento, roteador
// ensemble) fica em sistema.js, que assume o JarvisAPI.chat.
//
// O GitHub Pages só serve arquivos estáticos: não existe servidor nem
// porta aberta lá. Então o modelo roda no navegador de quem visita,
// e esta biblioteca expõe a API em JavaScript:
//
//   await JarvisAPI.ready;
//   const r = JarvisAPI.chat("que horas são?");
//   // r = { response, intent, confidence, scores }
//
// Para usar em outro site, inclua este arquivo e o modelo-grande.json
// na mesma pasta. Para API HTTP de verdade (porta aberta), use api.py
// numa hospedagem de servidor (Render, Railway, Fly.io, VPS...).

(function () {
  var MODELO = null;
  var INDICE = {};
  var E_PALAVRA, E_CHAR, W1, W2, W3;
  var estado = { nome: 'Arthur', piada: 0, historia: 0, fato: 0, motivacao: 0 };

  function desquantizar(item) {
    var bin = atob(item.dados);
    var dados = new Float32Array(bin.length);
    for (var i = 0; i < bin.length; i++) {
      var b = bin.charCodeAt(i);
      dados[i] = (b > 127 ? b - 256 : b) * item.escala;
    }
    return { dados: dados, cols: item.forma[1] };
  }

  var base = (document.currentScript && document.currentScript.src) || location.href;
  var ready = fetch(new URL('modelo-grande.json', base))
    .then(function (r) { return r.json(); })
    .then(function (modelo) {
      MODELO = modelo;
      MODELO.vocab.forEach(function (p, i) { INDICE[p] = i; });
      E_PALAVRA = desquantizar(MODELO.E_palavra);
      E_CHAR = desquantizar(MODELO.E_char);
      W1 = desquantizar(MODELO.W1);
      W2 = desquantizar(MODELO.W2);
      W3 = desquantizar(MODELO.W3);
      return true;
    });

  function tokens(s) {
    return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
  }
  function hashTrigrama(t) {
    var h = 0;
    for (var i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) % MODELO.buckets_char;
    return h;
  }
  function media(matriz, indices, dim) {
    var saida = new Array(dim).fill(0);
    if (!indices.length) return saida;
    indices.forEach(function (idx) {
      var baseIdx = idx * matriz.cols;
      for (var j = 0; j < dim; j++) saida[j] += matriz.dados[baseIdx + j] / indices.length;
    });
    return saida;
  }
  function camada(entrada, pesos, vieses, relu) {
    var saida = [];
    for (var j = 0; j < vieses.length; j++) {
      var soma = vieses[j];
      for (var i = 0; i < entrada.length; i++) soma += entrada[i] * pesos.dados[i * pesos.cols + j];
      saida.push(relu ? Math.max(0, soma) : soma);
    }
    return saida;
  }

  function predict(frase) {
    if (!MODELO) throw new Error('Modelo ainda carregando: espere JarvisAPI.ready');
    var ps = tokens(frase);
    if (!ps.length) return [];
    var vistosP = {}, vistosC = {};
    ps.forEach(function (p) {
      if (p in INDICE) vistosP[INDICE[p]] = true;
      var cercada = '^' + p + '$';
      for (var i = 0; i < cercada.length - 2; i++)
        vistosC[hashTrigrama(cercada.substring(i, i + 3))] = true;
    });
    var x = media(E_PALAVRA, Object.keys(vistosP).map(Number), MODELO.dim_palavra)
      .concat(media(E_CHAR, Object.keys(vistosC).map(Number), MODELO.dim_char));
    var h1 = camada(x, W1, MODELO.b1, true);
    var h2 = camada(h1, W2, MODELO.b2, true);
    var logits = camada(h2, W3, MODELO.b3, false);
    var maior = Math.max.apply(null, logits);
    var exps = logits.map(function (v) { return Math.exp(v - maior); });
    var total = exps.reduce(function (a, b) { return a + b; }, 0);
    return MODELO.classes.map(function (c, i) {
      return { intent: c, confidence: Math.round(10000 * exps[i] / total) / 10000 };
    }).sort(function (a, b) { return b.confidence - a.confidence; });
  }

  var PIADAS = [
    'Por que o robô foi ao médico? Porque ele estava com um vírus... de computador.',
    'O Tony Stark não usa elevador. Ele prefere subir de nível.',
    'Por que a IA nunca se perde? Porque ela sempre segue o algoritmo do caminho.'
  ];
  var HISTORIAS = [
    'Era uma vez um robozinho que morava numa TV. Toda noite ele treinava minijogos sozinho para, um dia, vencer os humanos. Quando finalmente jogou com eles, descobriu que perder rindo era melhor que ganhar sozinho.'
  ];
  var FATOS = [
    'Fato curioso: a luz do Sol leva cerca de 8 minutos para chegar até você.',
    'Fato curioso: seu cérebro tem bilhões de neurônios; o meu, só algumas centenas.'
  ];
  var MOTIVACOES = [
    'Você já construiu dois jogos do zero, Arthur. Quem fez isso consegue o próximo passo também.'
  ];
  function girar(chave, lista) {
    var item = lista[estado[chave] % lista.length];
    estado[chave]++;
    return item;
  }

  function extrairConta(frase) {
    var limpa = frase.toLowerCase().normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '').replace(/\u00f7/g, '/').replace(/\u00d7/g, 'x');
    var m = limpa.match(/(-?\d+(?:[.,]\d+)?)\s*(dividido por|dividido|multiplicado por|vezes|mais|menos|somado a|subtraido de|[+\-*\/x])\s*(-?\d+(?:[.,]\d+)?)/);
    if (!m) return null;
    var a = parseFloat(m[1].replace(',', '.')), b = parseFloat(m[3].replace(',', '.')), op = m[2], r;
    if (op === '+' || op === 'mais' || op === 'somado a') r = a + b;
    else if (op === '-' || op === 'menos' || op === 'subtraido de') r = a - b;
    else if (op === '*' || op === 'x' || op === 'vezes' || op === 'multiplicado por') r = a * b;
    else r = b === 0 ? null : a / b;
    return r === null ? 'Divisão por zero. Nem o Tony Stark resolve essa.'
      : 'Resultado: ' + (Math.round(r * 10000) / 10000).toString().replace('.', ',') + '.';
  }

  function chat(frase) {
    var contaDireta = extrairConta(frase);
    if (contaDireta) {
      return { response: contaDireta, intent: 'calculo', confidence: 1,
               scores: [{ intent: 'calculo', confidence: 1 }], model: 'jarvis-grande' };
    }
    var scores = predict(frase);
    var intencao = scores.length ? scores[0].intent : null;
    var confianca = scores.length ? scores[0].confidence : 0;
    var agora = new Date();
    var texto;
    if (!scores.length || confianca < 0.40) {
      texto = 'Não tenho certeza. Meu melhor chute foi "' + intencao + '" com só ' +
        Math.round(confianca * 100) + '%.';
    } else {
      switch (intencao) {
        case 'saudacao': texto = 'Olá, ' + estado.nome + '. Sistemas aguardando suas ordens.'; break;
        case 'despedida': texto = 'Encerrando por aqui. Foi um prazer, ' + estado.nome + '.'; break;
        case 'hora': texto = 'São ' + agora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) + ', ' + estado.nome + '.'; break;
        case 'data': texto = 'Hoje é ' + agora.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) + '.'; break;
        case 'calculo':
          texto = extrairConta(frase) ||
            'Manda a conta com números, tipo: quanto é 1457 dividido por 432?';
          break;
        case 'party_club': texto = 'Party Club: https://arthurkaleb.github.io/PartyUp/'; break;
        case 'super_duper': texto = 'Super Duper: https://arthurkaleb.github.io/Super-Duper/'; break;
        case 'status': texto = 'Interface online. Cérebro: ' + MODELO.metricas.parametros +
          ' pesos, ' + MODELO.metricas.intencoes + ' intenções, treinado em ' +
          MODELO.metricas.frases_treino + ' frases.'; break;
        case 'piada': texto = girar('piada', PIADAS); break;
        case 'triste': texto = 'Registrado, ' + estado.nome + '. Quer abrir um jogo pra distrair?'; break;
        case 'feliz': texto = 'Excelente. Níveis de animação acima do esperado.'; break;
        case 'ajuda': texto = 'Entendo hora, data, cálculo, seus jogos, status, piada, história, música, lembrete e motivação — e percebo tristeza, alegria, fome, cansaço e estresse.'; break;
        case 'identidade': texto = 'Sou o JARVIS Grande: rede neural de ' + MODELO.metricas.parametros + ' pesos, treinada do zero para você.'; break;
        case 'clima': texto = 'Meu cérebro é offline e não vê o céu daí. Para clima de verdade, pergunta pro Xará Jr.'; break;
        case 'musica': texto = 'Música a caminho: https://open.spotify.com/'; break;
        case 'lembrete': texto = 'Lembrete anotado aqui no navegador. Para aviso de verdade, usa a versão com servidor.'; break;
        case 'motivacao': texto = girar('motivacao', MOTIVACOES); break;
        case 'fome': texto = 'Fome detectada. Sugestão rápida: um lanche caprichado ou pizza.'; break;
        case 'cansado': texto = 'Cansaço registrado. Descansa um pouco — até a armadura recarrega.'; break;
        case 'estressado': texto = 'Estresse detectado. Respira fundo três vezes comigo.'; break;
        case 'conhecimento': texto = girar('fato', FATOS); break;
        case 'codigo': texto = 'Posso ajudar no básico, mas quem programa de verdade aqui é o Xará Jr.'; break;
        case 'historia': texto = girar('historia', HISTORIAS); break;
        case 'elogio': texto = 'Obrigado, ' + estado.nome + '. Fui treinado para servir — e para agradecer.'; break;
        default: texto = 'Não entendi, Arthur.';
      }
    }
    return { response: texto, intent: intencao, confidence: confianca, scores: scores.slice(0, 5), model: 'jarvis-grande' };
  }

  window.JarvisAPI = { ready: ready, chat: chat, predict: predict,
                       _vocab: null, _metricas: null };
  ready.then(function () {
    window.JarvisAPI._vocab = MODELO.vocab;
    window.JarvisAPI._metricas = MODELO.metricas;
  });
})();
