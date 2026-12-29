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

   Estado automático: lê o texto de #estado do site —
   falando / escutando / processando / falhou / mutado
   viram expressão sozinhos. Parada, ela olha pros lados,
   pisca, fica curiosa/feliz/focada e dorme após 75s.
   ============================================================ */
(function () {
  var estilo = document.createElement('style');
  estilo.textContent = "/* Bolinha da KOSA (s\u00f3 navegador; nunca no exe/desktop/papel) */\n.kosa-orbe { position: fixed; left: 50%; top: calc(41% - 162px); width: 132px; height: 132px;\n  transform: translate(-50%,-50%); z-index: 6; pointer-events: none;\n  animation: orbe-flutua 4.6s ease-in-out infinite; transition: opacity .55s ease, filter .55s ease; }\nbody.modo-historico .kosa-orbe { opacity: 0; filter: blur(6px); }\nbody.modo-papel .kosa-orbe, body.modo-desktop .kosa-orbe { display: none !important; }\n@keyframes orbe-flutua { 0%,100%{ transform: translate(-50%,-50%) translateY(0) } 50%{ transform: translate(-50%,-50%) translateY(-7px) } }\n.kosa-orbe svg { width: 100%; height: 100%; display: block; overflow: visible; }\n.orbe-olho { fill: #fff; stroke: #fff; stroke-width: 2.4; stroke-linejoin: round; }\n.orbe-olhos { filter: drop-shadow(0 0 3px rgba(225,232,255,.45)); }\n@media (max-width: 720px) { .kosa-orbe { width: 98px; height: 98px; top: calc(29% - 112px); } }\n@media (prefers-reduced-motion: reduce) { .kosa-orbe { animation: none; } }";
  document.head.appendChild(estilo);
  var caixa = document.createElement('div');
  caixa.innerHTML = "<div class=\"kosa-orbe\" id=\"kosa-orbe\" aria-hidden=\"true\">\n  <svg viewBox=\"0 0 200 200\">\n    <defs>\n      <radialGradient id=\"kv\" cx=\"42%\" cy=\"34%\" r=\"75%\"><stop offset=\"0\" stop-color=\"#15161a\"/><stop offset=\".7\" stop-color=\"#050506\"/><stop offset=\"1\" stop-color=\"#000\"/></radialGradient>\n      <linearGradient id=\"kb\" x1=\"0\" y1=\"0\" x2=\"0\" y2=\"1\"><stop offset=\"0\" stop-color=\"#fff\" stop-opacity=\".13\"/><stop offset=\"1\" stop-color=\"#fff\" stop-opacity=\"0\"/></linearGradient>\n    </defs>\n    <circle cx=\"100\" cy=\"100\" r=\"98\" fill=\"url(#kv)\" stroke=\"#2b2c31\" stroke-width=\"2.5\"/>\n    <g class=\"orbe-olhos\"><path class=\"orbe-olho\"/><path class=\"orbe-olho\"/></g>\n    <path d=\"M22 78 C34 30 76 9 122 14 C78 24 44 46 22 78Z\" fill=\"url(#kb)\"/>\n  </svg>\n</div>";
  document.body.appendChild(caixa.firstElementChild);
})();

(function(){
  if (/[?&](desktop|papel)=1/.test(location.search)) {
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
  var BASE = {w:42,h:64,x:35,y:4,r:0,s:.5,nt:2.5,nb:2.5,a:0,l:0,i:0,c:0};
  var EXP = {
    neutro:{}, ouvindo:{w:44,h:68,x:36},
    feliz:{w:51,h:34,x:36,y:0,s:1,nt:2.5,a:1},
    focado:{w:57,h:25,x:34,y:-2,s:.74,nt:2.3,nb:4.5},
    curioso:{w:42,h:58,x:36,y:40,r:20},
    surpreso:{w:45,h:69,x:36,y:0},
    triste:{w:42,h:56,y:16,l:.3,i:-.45},
    bravo:{w:45,h:54,y:4,l:.34,i:.55,nb:2.6},
    pensando:{w:42,h:62,y:-7,l:.18,c:6.5},
    sono:{w:50,h:13,y:22,nt:3,nb:2}
  };
  function alvoDe(nome, lado){
    var p = Object.assign({}, BASE, EXP[nome === 'piscadela' ? (lado > 0 ? 'feliz' : 'neutro') : nome]);
    if (nome === 'pensando' && lado > 0) { p.w = 40; p.h = 52; }
    return p;
  }
  var olhos = [-1, 1].map(function(lado, n){
    var v = {}, vel = {};
    for (var k in BASE) { v[k] = BASE[k]; vel[k] = 0; }
    return { el: els[n], lado: lado, v: v, vel: vel };
  });

  var atual = 'neutro', temp = null, tempAte = 0, ocioso = null, ociosoAte = 0;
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

  var antes = performance.now();
  function quadro(agora){
    var dt = Math.min(.05, (agora - antes) / 1000); antes = agora;
    var base = doEstado(), falando = base === 'falando';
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
    if (nome !== atual) { atual = nome; piscaEm = agora; }  // troca escondida num piscar
    if (agora > proxPisca) {
      piscaEm = agora;
      proxPisca = agora + (Math.random() < .18 ? 320 : sorteia(2400, 5200));
    }
    if (agora > olharAte) { gx = 0; gy = 0; }
    var px = gx, py = gy;
    if (base === 'pensando' && !temp) { px = .6 + Math.sin(agora / 600) * .25; py = -.7; }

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
    var fala = falando && !calmo ? Math.abs(Math.sin(seg * 11) * Math.sin(seg * 4.3)) : 0;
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
  window.Carinha = { expressao: function(n, ms){ if (EXP[n] || n === 'piscadela') temporaria(n, ms || 1800); } };
})();
