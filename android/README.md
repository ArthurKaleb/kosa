# KOSA Bolinha (Android)

Aplicativo da bolinha flutuante estilo Messenger: ela fica sobre os outros
aplicativos e, ao tocar, abre a conversa com a KOSA (o site, numa WebView).
A chave da memória é colada uma vez pelo botão discreto do próprio site e
fica salva no armazenamento do app, neste aparelho.

## Instalar o APK

O APK é compilado pelo GitHub Actions (workflow **Compilar APK da bolinha**):

1. No repositório, aba **Actions** → workflow **Compilar APK da bolinha** →
   execução mais recente → baixar o artefato **kosa-bolinha-apk**.
2. Descompactar e instalar o `app-debug.apk` no celular (o Android vai pedir
   para permitir instalar de fonte desconhecida — é um APK de depuração,
   sem assinatura de loja).
3. Abrir **KOSA Bolinha**, tocar em **Ligar a bolinha** e autorizar
   **exibir sobre outros apps** quando o Android pedir.
4. A bolinha aparece na tela: toque abre/fecha a conversa, arrastar move.

## Compilar no computador

Precisa de JDK 17, Android SDK (platform 34) e Gradle 8.7:

```bash
cd android
gradle assembleDebug
# APK em app/build/outputs/apk/debug/app-debug.apk
```

## Limites honestos

- Só Android. No iPhone, aplicativo de terceiros não desenha bolinha sobre
  outros apps; lá o caminho é o site instalado na tela inicial (PWA).
- A conversa é o site hospedado no GitHub Pages: precisa de internet.
- Microfone: o Android pede a permissão do app na primeira vez que ela
  for ouvir.
