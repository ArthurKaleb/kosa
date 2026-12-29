/* ============================================================
   IA/emocao.js — a IA própria que decide o rosto da KOSA
   ------------------------------------------------------------
   Pedido do Arthur (29/12/2026): o rosto tem que reagir de
   acordo com a mensagem. Este módulo lê a mensagem do usuário
   e a resposta da KOSA e escolhe a expressão do mascotinho.

   É IA nossa, sem API: analisador de emoção/intenção em
   português com léxicos ponderados, frases, negação,
   intensificadores, pontuação, emoji e tipo de pedido.
   Roda no navegador (e em Node, pra teste).

   API:
     RostoIA.analisar(texto, 'usuario'|'kosa')
       -> { expressao, intensidade (0..1), duracao (ms),
            pontos: {feliz: n, triste: n, ...}, motivos: [...] }
     RostoIA.mensagemUsuario(texto)  // reage na hora
     RostoIA.respostaKosa(texto)     // reage ao responder
   ============================================================ */
(function (raiz) {
  'use strict';

  function normalizar(t) {
    return String(t || '').toLowerCase()
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/['’]/g, ' ');
  }

  // Léxicos ponderados: [termo ou frase, peso]
  var LEX = {
    feliz: [
      ['obrigado', 2], ['obrigada', 2], ['valeu', 2], ['perfeito', 3], ['show', 2],
      ['otimo', 3], ['maravilha', 3], ['amei', 3], ['adoro', 2], ['gostei', 2],
      ['feliz', 3], ['alegre', 3], ['consegui', 3], ['deu certo', 3], ['funcionou', 3],
      ['parabens', 3], ['boa', 1], ['legal', 2], ['massa', 2], ['incrivel', 2],
      ['kkkk', 3], ['haha', 2], ['rsrs', 2], ['engracado', 2], ['piada', 2],
      ['te amo', 3], ['saudade', 1], ['bom dia', 1], ['boa tarde', 1], ['boa noite', 1],
      ['oi', 1], ['ola', 1], ['opa', 1], ['e ai', 1], ['beleza', 1], ['blz', 1]
    ],
    triste: [
      ['triste', 3], ['chorando', 3], ['chorar', 2], ['deprimido', 3], ['sozinho', 2],
      ['sozinha', 2], ['cansado', 2], ['cansada', 2], ['exausto', 3], ['mal', 2],
      ['doente', 2], ['dor', 2], ['perdi', 2], ['morreu', 3], ['morte', 2],
      ['briguei', 2], ['briga', 1], ['saudade', 1], ['decepcionado', 3],
      ['frustrado', 2], ['ansioso', 2], ['ansiedade', 2], ['medo', 2],
      ['nao consigo', 2], ['desisto', 3], ['desistir', 2], ['sinto falta', 2],
      ['desculpa', 2], ['perdao', 2], ['infelizmente', 2], ['pena', 1],
      ['sinto muito', 3], ['que pena', 2], ['vai ficar tudo bem', 2]
    ],
    bravo: [
      ['raiva', 3], ['odio', 3], ['odeio', 3], ['puto', 3], ['puta merda', 3],
      ['merda', 2], ['porra', 2], ['caralho', 2], ['idiota', 3], ['burro', 2],
      ['burra', 2], ['inutil', 3], ['nao funciona', 2], ['quebrou', 1],
      ['para com isso', 2], ['chega', 2], ['cala a boca', 3], ['droga', 2]
    ],
    surpreso: [
      ['uau', 3], ['nossa', 2], ['caramba', 3], ['serio', 2], ['serio?', 3],
      ['nao acredito', 3], ['inacreditavel', 3], ['chocado', 3], ['surpresa', 3],
      ['meu deus', 2], ['eita', 2], ['oxe', 2], ['como assim', 3], ['o que?!', 3]
    ],
    curioso: [
      ['por que', 2], ['porque', 1], ['como funciona', 3], ['o que e', 2],
      ['quem e', 2], ['me conta', 2], ['me explica', 2], ['explica', 1],
      ['curioso', 3], ['curiosidade', 3], ['sera que', 2], ['e se', 2],
      ['qual', 1], ['quando', 1], ['onde', 1], ['como', 1]
    ],
    focado: [
      ['calcula', 3], ['calcule', 3], ['quanto e', 3], ['soma', 2], ['codigo', 2],
      ['programa', 2], ['erro', 1], ['bug', 2], ['conserta', 2], ['corrige', 2],
      ['faz', 1], ['cria', 1], ['monta', 1], ['lista', 1], ['passo a passo', 2],
      ['preciso', 1], ['urgente', 2], ['agora', 1], ['tarefa', 2], ['trabalho', 1]
    ],
    pensando: [
      ['pensa', 2], ['pensando', 2], ['reflete', 2], ['opiniao', 2],
      ['o que voce acha', 3], ['acha que', 2], ['decide', 2], ['escolhe', 1],
      ['talvez', 1], ['hmm', 2], ['deixa eu pensar', 3], ['nao sei', 2]
    ],
    sono: [
      ['sono', 3], ['dormir', 2], ['cansado', 1], ['boa noite', 2],
      ['vou dormir', 3], ['descansar', 2], ['bocejo', 3], ['madrugada', 1]
    ]
  };

  var EMOJI = [
    [/😀|😁|😂|🤣|😊|🥰|😍|❤️|🎉|👍|😄|🙂/g, 'feliz', 3],
    [/😢|😭|😞|😔|💔|😩|😫/g, 'triste', 3],
    [/😡|🤬|😠|👎/g, 'bravo', 3],
    [/😮|😱|🤯|😲/g, 'surpreso', 3],
    [/🤔|🧐/g, 'pensando', 3],
    [/😴|🥱|💤/g, 'sono', 3],
    [/👀|🔍/g, 'curioso', 2]
  ];

  var INTENSIFICA = ['muito', 'muita', 'super', 'demais', 'pra caramba', 'extremamente', 'totalmente', 'mega'];
  var NEGA = ['nao', 'nunca', 'nem', 'sem', 'jamais'];

  function analisar(texto, papel) {
    var bruto = String(texto || '');
    var t = ' ' + normalizar(bruto).replace(/[^a-z0-9?! ]/g, ' ').replace(/\s+/g, ' ') + ' ';
    var pontos = { feliz: 0, triste: 0, bravo: 0, surpreso: 0, curioso: 0, focado: 0, pensando: 0, sono: 0, ouvindo: 0, neutro: 0.4 };
    var motivos = [];

    Object.keys(LEX).forEach(function (emo) {
      LEX[emo].forEach(function (item) {
        var termo = item[0], peso = item[1];
        var idx = t.indexOf(' ' + termo + ' ');
        if (idx < 0) return;
        // negação perto antes inverte/amortece (ex.: "não estou triste", "não gostei")
        var antes = ' ' + t.slice(0, idx).trim().split(' ').slice(-2).join(' ') + ' ';
        var negado = termo.indexOf('nao ') !== 0 && antes.indexOf(' nao funciona ') < 0 && NEGA.some(function (n) { return antes.indexOf(' ' + n + ' ') >= 0; });
        var perto = t.slice(Math.max(0, idx - 14), idx + termo.length + 14);
        var forte = INTENSIFICA.some(function (i) { return perto.indexOf(i) >= 0; });
        var p = peso * (forte ? 1.6 : 1);
        if (negado) {
          if (emo === 'feliz') { pontos.triste += p * 0.8; motivos.push('negou alegria: ' + termo); }
          else if (emo === 'triste' || emo === 'bravo') { pontos.feliz += p * 0.5; motivos.push('negou ' + emo + ': ' + termo); }
          else { pontos[emo] -= p * 0.5; }
        } else {
          pontos[emo] += p;
          motivos.push(emo + ': ' + termo);
        }
      });
    });

    EMOJI.forEach(function (e) {
      var m = bruto.match(e[0]);
      if (m) { pontos[e[1]] += e[2] * m.length; motivos.push(e[1] + ': emoji'); }
    });

    // pontuação e forma da frase
    var exclam = (bruto.match(/!/g) || []).length;
    var interr = (bruto.match(/\?/g) || []).length;
    if (exclam >= 2) { pontos.surpreso += 1.5; pontos.feliz += 0.5; motivos.push('surpreso: !!'); }
    else if (exclam === 1) { pontos.feliz += 0.4; }
    if (interr >= 1 && pontos.curioso > 0) pontos.curioso += 0.8;
    if (interr >= 2) pontos.surpreso += 1;
    if (/\b[A-ZÁÉÍÓÚÂÊÔÃÕÇ]{4,}\b/.test(bruto)) { pontos.surpreso += 1; pontos.bravo += 0.5; motivos.push('maiúsculas'); }
    if (/\d+\s*(\+|-|x|\*|\/|dividido|vezes|mais|menos)\s*\d+/.test(normalizar(bruto))) {
      pontos.focado += 3; motivos.push('focado: conta');
    }
    if (bruto.trim().length > 220) pontos.focado += 0.8;

    // empatia: quem fala é o usuário; a KOSA espelha com cuidado
    if (papel === 'usuario') {
      if (pontos.bravo >= 3) { pontos.focado += pontos.bravo * 0.6; pontos.bravo *= 0.35; motivos.push('empatia: usuário bravo -> focado'); }
      if (pontos.triste >= 2) pontos.triste += 0.8;
    }

    var melhor = 'neutro', maior = 0;
    Object.keys(pontos).forEach(function (k) {
      if (pontos[k] > maior) { maior = pontos[k]; melhor = k; }
    });
    if (maior < 0.9) melhor = papel === 'usuario' ? 'ouvindo' : 'neutro';

    var intensidade = Math.max(0.15, Math.min(1, maior / 6));
    var palavras = bruto.trim().split(/\s+/).filter(Boolean).length;
    var duracao = Math.round(Math.max(1600, Math.min(6500,
      1500 + intensidade * 2200 + (papel === 'kosa' ? palavras * 260 : 600))));

    return { expressao: melhor, intensidade: +intensidade.toFixed(2), duracao: duracao, pontos: pontos, motivos: motivos };
  }

  function reagir(texto, papel) {
    var r = analisar(texto, papel);
    // resposta neutra não apaga a emoção do assunto que o usuário trouxe
    if (papel === 'kosa' && (r.expressao === 'neutro' || r.expressao === 'ouvindo')) return r;
    if (typeof window !== 'undefined' && window.Carinha && window.Carinha.expressao) {
      window.Carinha.expressao(r.expressao, r.duracao);
    }
    return r;
  }

  // ---- comando de cara (pedido do Arthur, 29/12/2026) ----
  // "fica com raiva", "faz cara de triste", "dá um giro", "pula"...
  // ela faz na hora e responde falando, sem gastar API.
  var COMANDOS = [
    // [termos, expressao, especial, respostas]
    [['com raiva','brava','bravo','irritada','irritado','raiva'], 'bravo', null,
      ['Grr. Pronto, tô brava. Satisfeito?', 'Hmph! Cara de brava, como você pediu.', 'Tá bom, tô com raiva. Não mexe comigo.']],
    [['feliz','alegre','sorri','sorriso','contente'], 'feliz', null,
      ['Hehe! Pronto, feliz!', 'Olha eu felizona!', 'Sorriso entregue, Kaleb.']],
    [['triste','chorando','pra baixo','deprimida'], 'triste', null,
      ['Tá bom... cara de triste.', 'Ai, que tristeza. Pronto, fiz.', 'Hmm... assim?']],
    [['surpresa','surpreso','chocada','chocado','espantada'], 'surpreso', null,
      ['Uau! Pronto, surpresa!', 'O quê?! Assim tá bom?', 'Eita! Fiz a cara.']],
    [['curiosa','curioso','curiosidade'], 'curioso', null,
      ['Hmm? O que foi? Tô curiosa.', 'Pronto, cara de curiosa. Conta mais.', 'Espiando... assim?']],
    [['focada','focado','concentrada','concentrado','seria','serio'], 'focado', null,
      ['Foco total. Pronto.', 'Cara de quem resolve. Feito.', 'Concentrada. Pode mandar.']],
    [['pensando','pensa','pensativa'], 'pensando', null,
      ['Hmm... deixa eu pensar.', 'Pensando, pensando... pronto.', 'Cara de pensadora ativada.']],
    [['sono','dormir','dorme','dormindo','cansada'], 'sono', 'bocejo',
      ['Bocejo... tá, cara de sono.', 'Hmm, soninho. Pronto.', 'Quase dormindo já.']],
    [['acorda','acordada','desperta'], 'ouvindo', 'bocejo',
      ['Ai, acordei! Oi, Kaleb.', 'Bocejo... pronto, acordada!', 'Tô acordada, tô acordada.']],
    [['giro','gira','rodopia','pirueta'], 'feliz', 'giro',
      ['Uhuu! Girou!', 'Olha a pirueta!', 'Girei! Ficou tonta, mas girei.']],
    [['pula','pulo','pulinho','salta'], 'feliz', 'pulo',
      ['Pulei!', 'Uepa! Pronto.', 'Pulinho entregue!']],
    [['boceja','bocejo'], 'sono', 'bocejo',
      ['Bocejo... pronto.', 'Ai, que sono que deu agora.']],
    [['abana','balanca','danca','dancinha'], 'feliz', 'abana',
      ['Abanei! Hehe.', 'Dancinha da KOSA!', 'Balança, balança... pronto.']],
    [['pisca','piscadela'], 'piscadela', null,
      ['Pisquei pra você.', 'Pronto, piscadela entregue.']],
    [['normal','neutra','neutro'], 'neutro', null,
      ['Pronto, cara normal.', 'Voltei ao normal.']]
  ];
  function comando(texto) {
    var t = ' ' + normalizar(texto).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
    var pede = /\b(fica|fique|faz|faca|mostra|mostre|quero|manda|da um|da uma|deixa|poe|coloca)\b/.test(t)
      || t.indexOf(' cara de ') >= 0
      || /^ (gira|pula|boceja|abana|pisca|dorme|acorda|sorri|balanca|danca) /.test(t);
    if (!pede) return null;
    for (var i = 0; i < COMANDOS.length; i++) {
      var c = COMANDOS[i];
      for (var j = 0; j < c[0].length; j++) {
        if (t.indexOf(' ' + c[0][j] + ' ') >= 0 || t.indexOf(' ' + c[0][j] + 's ') >= 0) {
          var resp = c[3][Math.floor(Math.random() * c[3].length)];
          return { expressao: c[1], especial: c[2], resposta: resp, duracao: 3200 };
        }
      }
    }
    return null;
  }

  var api = {
    analisar: analisar,
    comando: comando,
    mensagemUsuario: function (t) { return reagir(t, 'usuario'); },
    respostaKosa: function (t) { return reagir(t, 'kosa'); }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  raiz.RostoIA = api;
})(typeof window !== 'undefined' ? window : globalThis);
