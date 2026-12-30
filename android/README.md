# KOSA (Android)

O app é o site normal da KOSA em tela cheia. Ao sair dele, a bolinha
(mascotinho preto) fica no cantinho, sobre os outros aplicativos,
ouvindo pelo reconhecedor de voz nativo do Android (pt-BR) — a frase
entra no próprio site, então memória, chaves e conversa são as mesmas.

- **Toque na bolinha**: silencioso / volta a ouvir (mutada, ela dorme)
- **Arrastar**: move (limitada à tela); ao soltar, encaixa na borda
  mais perto e fica lá, não anda pela tela
- **Toque duplo**: tela toda preta, só a cara dela (voltar/home sai)
- **Segurar**: abre o app de novo
- **Arrastar pra baixo até o alvo**: fecha a bolinha

Versão 2.0: permissões pedidas uma vez na tela inicial (sem loop),
microfone só depois de abrir o app (ao ligar o celular a bolinha
volta, mas só ouve depois que o app abrir uma vez), gestos pelo
GestureDetector (toque duplo nunca silencia).

## Instalar

Baixe o `KOSA.apk`, permita instalar de fonte desconhecida e abra.
Na primeira vez ele pede microfone e "exibir sobre outros apps".
As chaves (memória/Gemini) são coladas uma vez dentro do próprio site,
nos botões discretos de sempre, e ficam salvas no aparelho.

## Compilar

JDK 17, Android SDK (platform 34) e Gradle 8.7:

```bash
cd android && gradle assembleDebug
# APK em app/build/outputs/apk/debug/app-debug.apk
```

Ou pelo GitHub Actions: workflow **Compilar APK da KOSA** → artefato `kosa-apk`.

## Limites honestos

- Só Android. No iPhone, aplicativo de terceiros não desenha bolinha
  sobre outros apps nem ouve fora dele; lá o caminho é o site instalado
  na tela inicial (PWA), sem bolinha flutuante.
- A conversa é o site hospedado no GitHub Pages: precisa de internet.
- Alguns aparelhos apitam baixinho ao religar o reconhecedor de voz;
  é o serviço de voz do aparelho, não a KOSA.
- APK assinado com chave de depuração (sem loja): o Android avisa na
  instalação, é esperado.
