# IA/ — o rosto e o mascotinho da KOSA

Pasta criada a pedido do Arthur (29/12/2026): um módulo só pra controlar
o rosto/mascote da KOSA, separado do resto do site.

## Arquivos

- **`rosto.js`** — tudo da bolinha preta com olhinhos: visual (CSS),
  desenho (SVG), expressões, olhar, piscar, sono e reações.
  Ele injeta o próprio CSS e o próprio HTML na página, então o
  `index.html` não guarda nenhuma marcação da bolinha.

## Como o site carrega

No fim do `index.html`, antes de `</body>`:

```html
<script src="IA/rosto.js"></script>
```

## Só no navegador

Em `?desktop=1` ou `?papel=1` (exe / papel de parede) o módulo se
remove e não anima nada — a bolinha nunca aparece no exe.

## API

```js
Carinha.expressao('feliz');        // mostra por 1,8 segundo
Carinha.expressao('triste', 2000); // mostra por 2 segundos
```

Expressões: `neutro`, `ouvindo`, `feliz`, `focado`, `curioso`,
`surpreso`, `triste`, `bravo`, `pensando`, `sono` e `piscadela`.
Os olhos são desenhados por contorno e se transformam um no outro
sem salto (molinhas).

## Estado automático

O módulo lê o texto de `#estado` do site e reage sozinho:

| Estado no site | Expressão |
|---|---|
| falando | pulsa no ritmo real da voz (envelope do áudio da Faber; ritmo de sílaba na voz reserva) |
| escutando / ouvindo você | ouvindo |
| processando / pensando / carregando / entendendo | pensando: fecha o olho serena e depois abre olhando pra cima |
| falhou / indisponível / offline | triste |
| mutado | sono |

Parada, ela olha pros lados, pisca (às vezes duplo), fica
curiosa/feliz/focada e dorme depois de 75 segundos sem interação.
Segue o mouse; clicar faz feliz — clicar muito rápido deixa brava.
Respeita `prefers-reduced-motion`.

## IA de emoção — `emocao.js`

Pedido do Arthur (29/12/2026): o rosto reage **de acordo com a
mensagem**. `emocao.js` é a IA própria disso — sem API, roda no
navegador: analisador de emoção/intenção em português com léxicos
ponderados, frases, negação ("não estou triste" ≠ triste),
intensificadores ("muito"), pontuação, emoji e tipo de pedido
(conta → focado, "por que" → curioso, "o que você acha" → pensando).

O site chama `RostoIA.mensagemUsuario(texto)` ao receber a mensagem
e `RostoIA.respostaKosa(texto)` ao responder; a IA escolhe expressão,
intensidade e duração e manda pro `Carinha.expressao`. Empatia:
usuário triste → rosto triste; usuário bravo → rosto focado (ela não
fica brava de volta). Só no navegador, como o resto da pasta.
