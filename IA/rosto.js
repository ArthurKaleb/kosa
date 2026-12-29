/* ============================================================
   IA/rosto.js — o rosto e o mascotinho da KOSA
   ------------------------------------------------------------
   Módulo dedicado (pedido do Arthur, 29/12/2026): tudo da
   bolinha preta com olhinhos — visual, expressões, olhar,
   piscar, sono, reação a clique/mouse e ao estado da KOSA —
   mora aqui, fora do index.html.

   Como o site usa:
     <script src="IA/rosto.js"></script>   (antes de </body>)
   Ele injeta o próprio CSS e o próprio HTML, então o
   index.html não precisa de nenhuma marcação da bolinha.

   Só navegador: em ?desktop=1 ou ?papel=1 (exe/papel de
   parede) ele se remove e não anima nada.

   API pro resto do app:
     Carinha.expressao('feliz')        // por 1,8s
     Carinha.expressao('triste', 2000) // por 2s
   Expressões: neutro, ouvindo, feliz, focado, curioso,
   surpreso, triste, bravo, pensando, sono e piscadela.

   Pensando: fecha o olho serena e depois abre olhando pra
   cima. Falando: pulsa no ritmo real da voz (envelope do
   áudio da Faber; ritmo de sílaba na voz reserva).
   Estado automático: lê o texto de #estado do site —
   falando / escutando / processando / falhou / mutado
   viram expressão sozinhos. Parada, ela olha pros lados,
   pisca, fica curiosa/feliz/focada e dorme após 75s.
   ============================================================ */
(function () {
  var estilo = document.createElement('style');
  estilo.textContent = "/* Bolinha da KOSA (s\u00f3 navegador; nunca no exe/desktop/papel) */\n.kosa-orbe { position: fixed; left: 50%; top: calc(41% - 162px); width: 132px; height: 132px;\n  transform: translate(-50%,-50%); z-index: 6; pointer-events: none;\n  animation: orbe-flutua 4.6s ease-in-out infinite; transition: opacity .55s ease, filter .55s ease; }\nbody.modo-historico .kosa-orbe { opacity: 0; filter: blur(6px); }\nbody.modo-papel .kosa-orbe, body.modo-desktop .kosa-orbe { display: none !important; }\n@keyframes orbe-flutua { 0%,100%{ transform: translate(-50%,-50%) translateY(0) } 50%{ transform: translate(-50%,-50%) translateY(-7px) } }\n.kosa-orbe svg { width: 100%; height: 100%; display: block; overflow: visible; transform-origin: 50% 55%; will-change: transform; }\n.orbe-olho { fill: #fff; stroke: #fff; stroke-width: 2.4; stroke-linejoin: round; }\n@media (max-width: 720px) { .kosa-orbe { width: 98px; height: 98px; top: calc(29% - 112px); } }\n@media (prefers-reduced-motion: reduce) { .kosa-orbe { animation: none; } }";
  document.head.appendChild(estilo);
  var caixa = document.createElement('div');
  caixa.innerHTML = "<div class=\"kosa-orbe\" id=\"kosa-orbe\" aria-hidden=\"true\">\n  <svg viewBox=\"0 0 200 200\">\n    <circle cx=\"100\" cy=\"100\" r=\"98\" fill=\"#000\"/>\n    <g class=\"orbe-olhos\"><path class=\"orbe-olho\"/><path class=\"orbe-olho\"/></g>\n  </svg>\n</div>";
  document.body.appendChild(caixa.firstElementChild);
})();

(function(){
  if (/[?&](desktop|papel|papel-chrome)=1/.test(location.search)) {
    document.body.classList.add('modo-desktop');
    var o = document.getElementById('kosa-orbe'); if (o) o.remove();
    return;
  }
  var orbe = document.getElementById('kosa-orbe');
  if (!orbe) return;
  var estado = document.getElementById('estado');
  var els = orbe.querySelectorAll('.orbe-olho');
  var calmo = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // w/h tamanho · x/y posição · r inclinação · s onde o olho é mais largo
  // nt/nb redondeza de cima/baixo · a arco ^^ · l pálpebra · i inclinação dela
  var BASE = {w:42,h:64,x:35,y:4,r:0,s:.5,nt:2.5,nb:2.5,a:0,l:0,i:0,c:0,u:0};
  var EXP = {
    neutro:{}, ouvindo:{w:44,h:68,x:36},
    feliz:{w:51,h:34,x:36,y:0,s:1,nt:2.5,a:1},
    focado:{w:57,h:25,x:34,y:-2,s:.74,nt:2.3,nb:4.5},
    curioso:{w:42,h:58,x:36,y:40,r:20},
    surpreso:{w:45,h:69,x:36,y:0},
    triste:{w:42,h:56,y:16,l:.3,i:-.45},
    bravo:{w:45,h:54,y:4,l:.34,i:.55,nb:2.6},
    pensando:{w:50,h:36,y:4,u:.95},            // olho fechado, sereno
    'pensando-aberto':{w:42,h:62,y:-2},        // depois abre, olhando pra cima
    sono:{w:50,h:13,y:22,nt:3,nb:2}
  };
  function alvoDe(nome, lado){
    return Object.assign({}, BASE, EXP[nome === 'piscadela' ? (lado > 0 ? 'feliz' : 'neutro') : nome]);
  }
  var olhos = [-1, 1].map(function(lado, n){
    var v = {}, vel = {};
    for (var k in BASE) { v[k] = BASE[k]; vel[k] = 0; }
    return { el: els[n], lado: lado, v: v, vel: vel };
  });

  var atual = 'neutro', temp = null, tempAte = 0, ocioso = null, ociosoAte = 0;
  var pensandoDesde = 0, eraPensando = false;
  var piscaEm = -1e4, proxPisca = 2000, proxIdeia = 4000, ultimoToque = performance.now();
  var gx = 0, gy = 0, ax = 0, ay = 0, vx = 0, vy = 0, olharAte = 0, cliques = [];

  function temporaria(nome, ms){ temp = nome; tempAte = performance.now() + ms; }
  function sorteia(a, b){ return a + Math.random() * (b - a); }
  function olhar(x, y, ms){ gx = x; gy = y; olharAte = performance.now() + ms; }

  function doEstado(){
    var t = (estado ? estado.textContent : '').toLowerCase();
    if (/falando/.test(t)) return 'falando';
    if (/escutando|ouvindo você/.test(t)) return 'ouvindo';
    if (/processando|pensando|carregando|entendendo/.test(t)) return 'pensando';
    if (/falhou|indisponível|offline/.test(t)) return 'triste';
    if (/mutado/.test(t)) return 'sono';
    return 'neutro';
  }

  // contorno: metade de cima + metade de baixo, sempre com os mesmos pontos,
  // por isso qualquer expressão se transforma em outra sem salto
  var N = 64, US = [];
  for (var j = 0; j <= N; j++) US.push(-Math.cos(Math.PI * j / N));
  function sup(u, n){ return Math.pow(Math.max(0, 1 - Math.pow(Math.abs(u), n)), 1 / n); }
  function contorno(p, w, h, lado){
    var a = w / 2, b = h / 2, meio = -b + h * p.s, k = Math.max(.05, 1 - 17 / a);
    var cima = [], baixo = [];
    US.forEach(function(u){
      var t = meio - (meio + b) * sup(u, p.nt);
      var f = meio + (b - meio) * sup(u, p.nb);
      var dentro = Math.abs(u) < k ? b - Math.max(0, h - 17) * sup(u / k, 2) : b;
      f += (dentro - f) * Math.min(1, Math.max(0, p.a));
      if (p.l > .005) t = Math.max(t, -b + h * p.l - lado * p.i * u * b);
      if (p.u > .005) t += p.u * h * .62 * sup(u, 2.2);  // pálpebra fechada: curva suave pra baixo
      t = Math.min(t, f);
      var x = (u * a).toFixed(2);
      cima.push(x + ' ' + t.toFixed(2));
      baixo.unshift(x + ' ' + f.toFixed(2));
    });
    var d = 'M' + cima.concat(baixo).join('L') + 'Z';
    if (p.c > .4) {   // sobrancelhazinha: tracinho no canto de dentro
      var yl = -b + h * p.l;
      var v = sup(Math.min(1, Math.abs(meio - yl) / (meio + b)), p.nt);
      var xs = (-lado * (v * a - .6)).toFixed(2);
      d += 'M' + xs + ' ' + (yl + 1.5).toFixed(2) + 'L' + xs + ' ' + (yl - p.c).toFixed(2) + 'Z';
    }
    return d;
  }

  // ---- ritmo da fala -------------------------------------------------
  // Captura os <audio> que o site cria pra falar. Na Faber (blob local),
  // decodifica uma cópia e mede o volume a cada 30ms: o pulso segue as
  // sílabas de verdade, pelo currentTime. Na voz reserva (Google, sem
  // acesso ao áudio), usa um ritmo de sílabas amarrado ao relógio do
  // trecho — começa e para junto com a voz, com pausas naturais.
  var audioFalando = null, envelopes = new WeakMap(), nivelFala = 0;
  function medirEnvelope(audio) {
    if (envelopes.has(audio) || !/^blob:/.test(audio.src)) return;
    envelopes.set(audio, null);
    fetch(audio.src).then(function (r) { return r.arrayBuffer(); })
      .then(function (buf) { return new (window.AudioContext || window.webkitAudioContext)().decodeAudioData(buf); })
      .then(function (dec) {
        var canal = dec.getChannelData(0), passo = Math.floor(dec.sampleRate * .03), env = [], pico = 0;
        for (var i = 0; i < canal.length; i += passo) {
          var soma = 0, fim = Math.min(canal.length, i + passo);
          for (var j = i; j < fim; j++) soma += canal[j] * canal[j];
          var rms = Math.sqrt(soma / Math.max(1, fim - i));
          env.push(rms); if (rms > pico) pico = rms;
        }
        if (pico > 0) env = env.map(function (v) { return Math.pow(Math.min(1, v / (pico * .82)), .7); });
        envelopes.set(audio, env);
      }).catch(function () {});
  }
  function registrarAudio(audio) {
    audio.addEventListener('playing', function () { audioFalando = audio; medirEnvelope(audio); });
    ['pause', 'ended', 'error'].forEach(function (ev) {
      audio.addEventListener(ev, function () { if (audioFalando === audio) audioFalando = null; });
    });
  }
  if (window.Audio) {
    var AudioOriginal = window.Audio;
    var AudioCapturado = function (src) { var a = new AudioOriginal(src); registrarAudio(a); return a; };
    AudioCapturado.prototype = AudioOriginal.prototype;
    window.Audio = AudioCapturado;
  }
  function alvoFala() {
    if (!audioFalando || audioFalando.paused) return 0;
    var env = envelopes.get(audioFalando), t = audioFalando.currentTime || 0;
    if (env && env.length) return env[Math.min(env.length - 1, Math.floor(t / .03))] || 0;
    var silaba = Math.floor(t / .145), fase = (t / .145) - silaba;
    var sorte = Math.abs(Math.sin(silaba * 127.1) * 43758.5453) % 1;
    if (sorte < .16) return 0;  // pausinha entre palavras
    return Math.pow(Math.sin(Math.PI * fase), 1.4) * (.4 + .6 * sorte);
  }

  var antes = performance.now();
  function quadro(agora){
    var dt = Math.min(.05, (agora - antes) / 1000); antes = agora;
    var base = doEstado(), falando = base === 'falando';
    if (temp && audioFalando && !audioFalando.paused) tempAte = Math.max(tempAte, agora + 900);
    if (temp && agora > tempAte) temp = null;
    if (ocioso && agora > ociosoAte) ocioso = null;
    var nome = temp || (falando ? 'neutro' : base);
    if (!temp && base === 'neutro') {
      if (agora - ultimoToque > 75000) nome = 'sono';
      else if (ocioso) nome = ocioso;
      else if (agora > proxIdeia && !calmo) {
        proxIdeia = agora + sorteia(3500, 7500);
        var d = Math.random();
        if (d < .55) olhar(sorteia(-1, 1), sorteia(-.6, .6), sorteia(900, 1800));
        else {
          ocioso = d < .68 ? 'curioso' : d < .8 ? 'feliz' : d < .9 ? 'piscadela' : 'focado';
          ociosoAte = agora + (ocioso === 'piscadela' ? 700 : 1700);
        }
      }
    }
    // pensando: fecha o olho um instante, depois abre olhando pra cima;
    // se demorar, repete o ciclo devagar (concentrada, não desconfiada)
    if (nome === 'pensando') {
      if (!eraPensando) pensandoDesde = agora;
      var ciclo = (agora - pensandoDesde) % 3800;
      nome = ciclo < 1150 ? 'pensando' : 'pensando-aberto';
    }
    eraPensando = nome.indexOf('pensando') === 0;
    if (nome !== atual) {
      atual = nome;
      if (!eraPensando) piscaEm = agora;  // troca escondida num piscar (pensando já fecha sozinho)
    }
    if (agora > proxPisca) {
      piscaEm = agora;
      proxPisca = agora + (Math.random() < .18 ? 320 : sorteia(2400, 5200));
    }
    if (agora > olharAte) { gx = 0; gy = 0; }
    var px = gx, py = gy;
    if (atual === 'pensando') { px = 0; py = .18; }                       // fechado: olhar recolhido
    else if (atual === 'pensando-aberto') { px = .28; py = -.5; }          // abriu: olha pra cima, pensando

    // molas: passos pequenos para ficar estável
    for (var passo = 0; passo < 4; passo++) {
      var s = dt / 4;
      vx += ((px - ax) * 110 - vx * 17) * s; ax += vx * s;
      vy += ((py - ay) * 110 - vy * 17) * s; ay += vy * s;
      olhos.forEach(function(o){
        var alvo = alvoDe(atual, o.lado);
        for (var k in BASE) {
          if (calmo) { o.v[k] = alvo[k]; continue; }
          o.vel[k] += ((alvo[k] - o.v[k]) * 210 - o.vel[k] * 21) * s;
          o.v[k] += o.vel[k] * s;
        }
      });
    }
    var fase = (agora - piscaEm) / 190;
    var fecha = fase > 0 && fase < 1 ? Math.pow(Math.sin(Math.PI * fase), 1.6) : 0;
    var seg = agora / 1000;
    var alvo = !calmo ? alvoFala() : 0; // pulso direto do áudio, sem depender do texto de estado
    nivelFala += (alvo - nivelFala) * (1 - Math.exp(-dt * (alvo > nivelFala ? 26 : 9)));
    var fala = nivelFala;
    // o corpinho pulsa junto: sobe, cresce um tiquinho e balança no ritmo
    var svg = orbe.querySelector('svg');
    if (svg) svg.style.transform = fala > .015
      ? 'translateY(' + (-9 * fala).toFixed(2) + 'px) scale(' + (1 + .09 * fala).toFixed(4) +
        ') rotate(' + (Math.sin(agora / 170) * fala * 2.4).toFixed(2) + 'deg)'
      : '';
    var respira = calmo ? 0 : Math.sin(seg * 1.7);

    olhos.forEach(function(o){
      var p = o.v, fundo = 1 - .045 * ax * o.lado;          // efeito de esfera
      var arco = Math.max(0, Math.min(1, p.a));
      var w = Math.max(8, p.w * fundo * (1 + .14 * fecha + .08 * fala));
      var h = Math.max(4, p.h * fundo * (1 - .9 * fecha * (1 - .7 * arco)) * (1 - .18 * fala) * (1 + .014 * respira));
      var x = 100 + o.lado * p.x + ax * 20;
      var y = 100 + p.y + ay * 15 + respira * 1.1 - fala * 4;
      o.el.setAttribute('d', contorno(p, w, h, o.lado));
      o.el.setAttribute('transform', 'translate(' + x.toFixed(2) + ' ' + y.toFixed(2) + ') rotate(' + (o.lado * p.r).toFixed(2) + ')');
    });
    requestAnimationFrame(quadro);
  }
  requestAnimationFrame(quadro);

  function acorda(){
    if (performance.now() - ultimoToque > 75000) temporaria('surpreso', 700);
    ultimoToque = performance.now();
  }
  document.addEventListener('pointermove', function(e){
    acorda();
    var r = orbe.getBoundingClientRect();
    olhar(Math.max(-1, Math.min(1, (e.clientX - r.left - r.width / 2) / 380)),
          Math.max(-1, Math.min(1, (e.clientY - r.top - r.height / 2) / 320)), 1600);
  });
  document.addEventListener('keydown', acorda);
  orbe.style.pointerEvents = 'auto'; orbe.style.cursor = 'pointer';
  orbe.addEventListener('pointerdown', function(){
    acorda();
    var t = performance.now();
    cliques = cliques.filter(function(c){ return t - c < 1500; }).concat(t);
    temporaria(cliques.length > 4 ? 'bravo' : 'feliz', 1300);
  });

  // para o resto do app usar: Carinha.expressao('triste', 2000)
  window.Carinha = {
    expressao: function(n, ms){ if (EXP[n] || n === 'piscadela') temporaria(n, ms || 1800); },
    // animação especial pedida por voz/texto: giro, pulo, bocejo, abana
    especial: function(tipo){
      var svg = orbe.querySelector('svg'); if (!svg || !svg.animate) return;
      var quadros = {
        giro:   [{transform:'rotate(0deg)'},{transform:'rotate(360deg)'}],
        pulo:   [{transform:'translateY(0) scale(1,1)'},{transform:'translateY(-34px) scale(.9,1.12)',offset:.45},{transform:'translateY(0) scale(1.14,.84)',offset:.78},{transform:'translateY(0) scale(1,1)'}],
        bocejo: [{transform:'scale(1,1)'},{transform:'scale(.92,1.14)',offset:.5},{transform:'scale(1,1)'}],
        abana:  [{transform:'rotate(0deg)'},{transform:'rotate(14deg)',offset:.25},{transform:'rotate(-14deg)',offset:.55},{transform:'rotate(8deg)',offset:.8},{transform:'rotate(0deg)'}]
      }[tipo];
      if (quadros) svg.animate(quadros, {duration: tipo==='bocejo'?1500:950, easing:'ease-in-out'});
      ultimoToque = performance.now();
    }
  };
})();
