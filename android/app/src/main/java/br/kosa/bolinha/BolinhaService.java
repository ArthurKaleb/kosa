package br.kosa.bolinha;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.Manifest;
import android.animation.ValueAnimator;
import android.app.Service;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.speech.tts.TextToSpeech;
import android.util.Base64;
import java.io.File;
import java.io.FileOutputStream;
import android.speech.tts.UtteranceProgressListener;
import java.util.Locale;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.view.GestureDetector;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebResourceRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.ValueCallback;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONObject;

import java.util.ArrayList;

/**
 * O app da KOSA no Android (pedido do Arthur, 29/12/2026):
 * - aberto, e o site normal em tela cheia (WebView, ?app=1);
 * - ao sair, fica a bolinha no cantinho sobre os outros apps;
 * - ela continua ouvindo pelo reconhecedor nativo do Android
 *   (a WebView nao tem Web Speech) e a frase entra no site por
 *   window.kosaOuviu, entao memoria/chaves/conversa sao as mesmas;
 * - clique na bolinha = silencioso (muta) / volta a ouvir;
 * - arrastar move e ela fica onde deixar: nao anda pela tela;
 * - toque duplo ou segurar reabre o site.
 */
public class BolinhaService extends Service {
    public static final String ACAO_ABRIR_SITE = "br.kosa.bolinha.ABRIR_SITE";
    public static final String ACAO_MUTAR = "br.kosa.bolinha.MUTAR";
    public static final String ACAO_SAIR = "br.kosa.bolinha.SAIR";
    /** Boot: sobe so a bolinha, sem microfone (ver BootReceiver). */
    public static final String EXTRA_SEM_MIC = "br.kosa.bolinha.SEM_MIC";
    public static volatile boolean rodando = false;
    public static volatile BolinhaService instancia;
    public static volatile boolean appAberto = false; // bolinha nao existe dentro do app

    private static final String SITE = "https://arthurkaleb.github.io/kosa/?app=1&v=7.3"; // v2.2 cache-bust: site velho em cache nao prende

    private WindowManager wm;
    private MascoteView bolinha;
    private FrameLayout esconderijo;
    private WebView web;
    private WindowManager.LayoutParams paramsBolinha;
    private boolean mutada = false;
    private boolean falando = false;
    private boolean ouvidoLigado = true;   // site com microfone ligado
    private SpeechRecognizer reconhecedor;
    private boolean reconhecendo = false;
    private final Handler relogio = new Handler(Looper.getMainLooper());
    private TextToSpeech tts; private boolean ttsPronto=false;
    private String falaPendente; private int tokenPendente; // v1.9: fala pedida antes do TTS nascer nao se perde
    private MediaPlayer tocador; // audio da Faber tocado pelo nativo (v1.5)
    private boolean caraAberta = false; private MascoteView caraGrande;
    private long caraAbertaDesde = 0; // watchdog da cara (v2.0)
    // FGS microphone explicito (v2.0): mic so depois de o app abrir
    // na frente e promover; do boot/reinicio do sistema, specialUse.
    private boolean micLiberado = false;
    private boolean ouvidoSemPermissao = false;
    private boolean reconhecedorIndisponivel = false;
    private boolean avisouSemReconhecedor = false;
    private ValueAnimator animEncaixe; // encaixe na borda ao soltar
    private LinearLayout alvoSair; private TextView alvoCirculo;
    private boolean sobreAlvo = false;
    private String ultimaParcial = "";
    private long ultimoInicioOuvido = 0;
    private int falhasOuvido = 0;
    private String ultimoStatus = "ouvindo";
    private final java.util.ArrayDeque<String> filaFrases = new java.util.ArrayDeque<>();
    private boolean entregando = false;
    private long entregandoDesde = 0;
    private int tentativasEntrega = 0;
    private boolean aguardandoResultado = false; // frase falada, resultado a caminho
    // Fim de fala proprio (v1.8, Arthur dentro do app: "termino de
    // falar ele fica ouvindo infinitamente"): o reconhecedor do
    // Google ignora os extras de silencio em muitos aparelhos, a
    // parcial ficava presa, nunca vinha onEndOfSpeech/onResults e o
    // vigia de 25s cancelava descartando a frase — ouvindo pra sempre.
    private long parcialMudouEm = 0;   // ultima vez que a parcial MUDOU
    private long inicioFalaOuvido = 0; // onBeginningOfSpeech / 1a parcial
    private long ultimoSomOuvido = 0;  // ultimo RMS de voz de verdade

    @Override public IBinder onBind(Intent intent) { return null; }

    @Override public void onCreate() {
        super.onCreate();
        rodando = true;
        instancia = this;
        mutada = getSharedPreferences("kosa", MODE_PRIVATE).getBoolean("mutada", false);
        wm = (WindowManager) getSystemService(WINDOW_SERVICE);
        // Nasce SEM microfone (specialUse): quem promove a
        // microphone e o onStartCommand vindo do app aberto.
        // Do boot ou de reinicio do sistema o mic nunca liga sozinho.
        virarPrimeiroPlanoSemMic();
        criarWeb();
        try { esconderWeb(); } catch (Exception ignored) {}
        criarBolinha();
        criarTts();
        criarReconhecedor();
        if (bolinha != null) bolinha.setMutada(mutada);
        relogio.postDelayed(this::vigia, 3000);
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        String acao = intent != null ? intent.getAction() : null;
        // Intent comum = MainActivity aberta na frente: promove a
        // microphone. Boot (EXTRA_SEM_MIC), acoes da notificacao e
        // reinicio pelo sistema (intent nula) NAO promovem.
        if (intent != null && acao == null
                && !intent.getBooleanExtra(EXTRA_SEM_MIC, false)) {
            promoverMic();
        }
        if (ACAO_ABRIR_SITE.equals(acao)) abrirSite();
        else if (ACAO_MUTAR.equals(acao)) alternarMudo();
        else if (ACAO_SAIR.equals(acao)) {
            getSharedPreferences("kosa", MODE_PRIVATE).edit()
                .putBoolean("desligada", true).apply();
            stopSelf();
        }
        return START_STICKY; // sistema matou? ele mesmo religa
    }

    @Override public void onDestroy() {
        rodando = false;
        instancia = null;
        relogio.removeCallbacksAndMessages(null);
        pararOuvido();
        if (reconhecedor != null) { reconhecedor.destroy(); reconhecedor = null; }
        fecharCara();
        esconderAlvo();
        cancelarEncaixe();
        try {
            if (bolinha != null && bolinha.getParent() != null) wm.removeView(bolinha);
        } catch (Exception ignored) {}
        if (bolinha != null) bolinha.encerrar();
        pararTocador();
        if (tts != null) { tts.stop(); tts.shutdown(); }
        if (web != null) web.destroy();
        super.onDestroy();
    }

    @Override public void onTaskRemoved(Intent rootIntent) {
        // Arthur fechou o app nos recentes: a bolinha NAO morre junto.
        super.onTaskRemoved(rootIntent);
        appAberto = false;
        garantirBolinha();
        ligarOuvido();
    }

    // Vigia (v1.4, Arthur: bolinha sumiu e nunca mais voltou):
    // a cada 4s confere o mundo real e conserta — bolinha fora do app
    // sempre visivel e dentro da tela, dentro do app sempre fora,
    // ouvido religado se morreu calado.
    private void vigia() {
        try {
            if (appAberto) {
                try {
                    if (bolinha != null && bolinha.getParent() != null)
                        wm.removeView(bolinha);
                } catch (Exception ignored) {}
            } else if (!caraAberta) {
                garantirBolinha();
            }
            // Watchdog da cara (v2.0): cara marcada aberta mas a
            // Activity nunca apareceu/morreu = bolinha volta, em vez
            // de sumir pra sempre. Cara viva: mudo/pulso em dia.
            if (caraAberta) {
                if (CaraActivity.instancia == null
                        && System.currentTimeMillis() - caraAbertaDesde > 6000) {
                    caraAberta = false;
                    caraGrande = null;
                    if (!appAberto) garantirBolinha();
                } else if (caraGrande != null) {
                    caraGrande.setMutada(mutada);
                    caraGrande.setFalando(falando); // pulso idempotente
                }
            }
            if (entregando && System.currentTimeMillis() - entregandoDesde > 4000) {
                entregando = false; // callback perdido nao trava a fila
                entregarProxima();
            }
            if (!mutada && !falando && ouvidoLigado && !aguardandoResultado) {
                if (!reconhecendo) ligarOuvido();
                else if (System.currentTimeMillis() - ultimoInicioOuvido > 25000) {
                    // reconhecedor travado: com parcial, entrega a frase
                    // (nunca descarta); sem nada, so reinicia o ciclo
                    if (!ultimaParcial.trim().isEmpty()) finalizarFala();
                    else {
                        pararOuvido();
                        relogio.postDelayed(this::ligarOuvido, 500);
                    }
                }
            }
            entregarProxima();
        } catch (Exception ignored) {}
        relogio.postDelayed(this::vigia, 4000);
    }

    /** Bolinha sempre de pe fora do app: limita a tela e, se a view
     *  morreu (parent fantasma, addView recusado), RECRIA a view do
     *  zero uma vez em vez de desistir (v2.0). */
    private void garantirBolinha() {
        if (appAberto || caraAberta) return;
        if (bolinha == null || paramsBolinha == null) criarEstruturaBolinha();
        limitarBolinha();
        try {
            if (bolinha.getParent() == null) wm.addView(bolinha, paramsBolinha);
            else wm.updateViewLayout(bolinha, paramsBolinha);
            return;
        } catch (Exception e) {
            // view morta: descarta e recria
            try { if (bolinha.getParent() != null) wm.removeView(bolinha); }
            catch (Exception ignored) {}
            try { bolinha.encerrar(); } catch (Exception ignored) {}
            bolinha = null;
            paramsBolinha = null;
        }
        criarEstruturaBolinha();
        limitarBolinha();
        try {
            wm.addView(bolinha, paramsBolinha);
        } catch (Exception e) {
            ultimoStatus = "sem permissao de sobrepor — abra o app";
            atualizarNotificacao();
        }
    }

    /** Bolinha inteira dentro da tela, sempre. */
    private void limitarBolinha() {
        if (paramsBolinha == null) return;
        int largura = getResources().getDisplayMetrics().widthPixels;
        int altura = getResources().getDisplayMetrics().heightPixels;
        paramsBolinha.x = Math.max(0, Math.min(paramsBolinha.x, largura - dp(64)));
        paramsBolinha.y = Math.max(0, Math.min(paramsBolinha.y, altura - dp(64)));
    }
    // ---------- primeiro plano / notificacao ----------
    private void virarPrimeiroPlanoSemMic() {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        nm.createNotificationChannel(new NotificationChannel(
            "kosa", "KOSA", NotificationManager.IMPORTANCE_LOW));
        micLiberado = false;
        ultimoStatus = "abra o app para ela ouvir";
        try {
            if (Build.VERSION.SDK_INT >= 34) {
                startForeground(1, notificacao(),
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
            } else {
                startForeground(1, notificacao());
            }
        } catch (Exception e) {
            // nem specialUse o sistema deixou (boot restrito):
            // tenta o minimo; se nem isso, o vigia/notificacao
            // nao existem e o app aberto recria o servico
            try { startForeground(1, notificacao()); }
            catch (Exception ignored) {}
        }
    }

    /** App aberto na frente + microfone permitido: promove o FGS a
     *  microphone (tipo explicito) e so entao o ouvido liga. */
    private void promoverMic() {
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO)
                != PackageManager.PERMISSION_GRANTED) {
            micLiberado = false;
            ultimoStatus = "sem permissao de microfone — abra o app";
            atualizarNotificacao();
            return;
        }
        ouvidoSemPermissao = false;
        try {
            if (Build.VERSION.SDK_INT >= 34) {
                startForeground(1, notificacao(),
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
                        | ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
            } else if (Build.VERSION.SDK_INT >= 30) {
                startForeground(1, notificacao(),
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
            } else {
                startForeground(1, notificacao());
            }
            micLiberado = true;
            if (!mutada) {
                ultimoStatus = "ouvindo";
                atualizarNotificacao();
            }
            relogio.postDelayed(this::ligarOuvido, 600);
        } catch (Exception e) {
            // sistema recusou microphone agora (background): fica
            // specialUse, bolinha viva, ouvido espera o app abrir
            micLiberado = false;
            ultimoStatus = "abra o app para ela ouvir";
            atualizarNotificacao();
        }
    }

    private Notification notificacao() {
        PendingIntent abrir = PendingIntent.getActivity(this, 0,
            new Intent(this, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE);
        PendingIntent mutar = PendingIntent.getService(this, 1,
            new Intent(this, BolinhaService.class).setAction(ACAO_MUTAR),
            PendingIntent.FLAG_IMMUTABLE);
        PendingIntent sair = PendingIntent.getService(this, 2,
            new Intent(this, BolinhaService.class).setAction(ACAO_SAIR),
            PendingIntent.FLAG_IMMUTABLE);
        return new Notification.Builder(this, "kosa")
            .setContentTitle(mutada ? "KOSA em silencio" : "KOSA ouvindo")
            .setContentText(ultimoStatus + " · toque na bolinha para "
                + (mutada ? "voltar a ouvir" : "silenciar")
                + " · toque duplo: cara em tela cheia (voltar/home sai)"
                + " · arrastar pra baixo: fecha a bolinha")
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentIntent(abrir)
            .addAction(new Notification.Action.Builder(null,
                mutada ? "Ouvir" : "Silenciar", mutar).build())
            .addAction(new Notification.Action.Builder(null, "Sair", sair).build())
            .setOngoing(true)
            .build();
    }

    private void atualizarNotificacao() {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        nm.notify(1, notificacao());
    }

    private int dp(int v) {
        return (int) (v * getResources().getDisplayMetrics().density);
    }

    // ---------- site (WebView dona da conversa) ----------
    private void criarWeb() {
        web = new WebView(this);
        WebSettings s = web.getSettings();
        // So o que o site precisa (v2.0): JS, armazenamento local
        // (chaves/memoria) e audio sem gesto. Arquivo local, conteudo
        // do aparelho, janela nova e conteudo misto: desligados.
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true); // chaves e memoria ficam salvas aqui
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setJavaScriptCanOpenWindowsAutomatically(false);
        s.setSupportMultipleWindows(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setSafeBrowsingEnabled(true);
        // v2.1: viewport de celular de verdade. Sem isto a WebView
        // usa largura larga (~980px) com zoom e a tela sai gigante
        // e cortada (print do Arthur 30/12).
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setTextZoom(100);
        web.setInitialScale(100);
        s.setUserAgentString(s.getUserAgentString() + " KOSA-Android");
        web.setWebViewClient(new WebViewClient() {
            @Override public void onReceivedError(WebView v,
                    WebResourceRequest pedido, android.webkit.WebResourceError erro) {
                if (pedido != null && pedido.isForMainFrame()) {
                    ultimoStatus = "site nao carregou (sem rede?) — tentando de novo…";
                    atualizarNotificacao();
                    relogio.postDelayed(() -> { if (web != null) web.reload(); }, 4000);
                }
            }
            @Override public void onPageFinished(WebView v, String url) {
                // sincroniza o mudo guardado e entrega frases represadas
                chamarSite("window.kosaDefinirMutado && window.kosaDefinirMutado(" + mutada + ")");
                if (micLiberado) ultimoStatus = mutada ? "em silencio" : "ouvindo";
                atualizarNotificacao();
                entregarProxima();
            }

            /** Navegacao so dentro do site da KOSA; link de fora abre
             *  no navegador, esquema estranho nao abre nada. */
            @Override public boolean shouldOverrideUrlLoading(
                    WebView v, WebResourceRequest pedido) {
                Uri url = pedido.getUrl();
                if (url == null) return true;
                if ("https".equals(url.getScheme())
                        && "arthurkaleb.github.io".equals(url.getHost())) {
                    return false; // o proprio site
                }
                if ("http".equals(url.getScheme())
                        || "https".equals(url.getScheme())) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, url)
                            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                    } catch (Exception ignored) {}
                }
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            /** So microfone, so para a origem do site, so com a
             *  permissao do Android concedida. Camera e o resto: nao. */
            @Override public void onPermissionRequest(PermissionRequest pedido) {
                Uri origem = pedido.getOrigin();
                boolean siteKosa = origem != null
                    && "https".equals(origem.getScheme())
                    && "arthurkaleb.github.io".equals(origem.getHost());
                boolean micOk = checkSelfPermission(
                        Manifest.permission.RECORD_AUDIO)
                    == PackageManager.PERMISSION_GRANTED;
                java.util.List<String> conceder = new ArrayList<>();
                if (siteKosa && micOk) {
                    for (String recurso : pedido.getResources()) {
                        if (PermissionRequest.RESOURCE_AUDIO_CAPTURE
                                .equals(recurso)) {
                            conceder.add(recurso);
                        }
                    }
                }
                if (conceder.isEmpty()) pedido.deny();
                else pedido.grant(conceder.toArray(new String[0]));
            }

            @Override public void onGeolocationPermissionsShowPrompt(
                    String origem,
                    android.webkit.GeolocationPermissions.Callback resposta) {
                resposta.invoke(origem, false, false); // sem localizacao
            }
        });
        web.addJavascriptInterface(new Ponte(), "KosaApp");
        try { web.clearCache(true); } catch (Exception ignored) {}
        web.loadUrl(SITE);
    }
    /** Chamado pelo site (?app=1): estado do ouvido e da fala. */
    public class Ponte {
        // v1.7 diagnostico visivel: etapa da cadeia na notificacao
        @JavascriptInterface public void status(String msg) {
            relogio.post(() -> {
                ultimoStatus = msg;
                atualizarNotificacao();
            });
        }
        @JavascriptInterface public void ouvido(boolean ligado) {
            relogio.post(() -> {
                ouvidoLigado = ligado;
                if (ligado) {
                    if (mutada) alternarMudo(); // site pedindo ouvir = desmuta
                    if (!micLiberado) promoverMic();
                    ligarOuvido();
                } else pararOuvido();
            });
        }
        // v1.8: clique no microfone com frase em andamento = enviar
        // agora (antes mutava e o cancel descartava a frase).
        @JavascriptInterface public void finalizarFala(boolean v) {
            relogio.post(BolinhaService.this::finalizarFala);
        }
        @JavascriptInterface public void falarTexto(String texto, int token) {
            relogio.post(() -> falarNativo(texto, token));
        }
        @JavascriptInterface public void pararFala(boolean v) {
            relogio.post(() -> {
                if (tts != null) tts.stop();
                pararTocador();
                // tts.stop() nem sempre avisa o fim: o nativo destrava
                definirFalando(false);
                relogio.postDelayed(BolinhaService.this::ligarOuvido, 500);
            });
        }
        // v1.5 (Arthur: bolinha com voz do Google, dentro do app Faber):
        // o site gera o audio da Faber e o nativo toca — audivel dentro
        // e fora do app. TTS nativo virou so reserva.
        @JavascriptInterface public void tocarAudio(String base64, String id) {
            relogio.post(() -> tocarAudioFaber(base64, id));
        }
        @JavascriptInterface public void falando(boolean esta) {
            relogio.post(() -> {
                definirFalando(esta);
                if (esta) pararOuvido();          // nao ouve a si mesma
                else relogio.postDelayed(BolinhaService.this::ligarOuvido, 700);
            });
        }
    }

    // ---- diagnostico visivel na tela do app (v2.2) ----
    public String diagnostico() {
        return (mutada ? "MUTADA · " : "") + ultimoStatus
            + " · voz " + (ttsPronto ? "pronta" : "preparando")
            + " · ouvido " + (reconhecendo ? "ouvindo" : aguardandoResultado ? "entendendo" : "parado")
            + (filaFrases.isEmpty() ? "" : " · fila " + filaFrases.size());
    }
    public boolean estaMutada() { return mutada; }
    public void testarVoz() {
        ultimoStatus = "testando a voz…"; atualizarNotificacao();
        falarNativo("Oi, Kaleb. A voz esta funcionando.", 990001);
    }
    public void forcarOuvir() {
        if (mutada) alternarMudo();
        ouvidoLigado = true;
        if (!micLiberado) promoverMic();
        pararOuvido();
        ultimoStatus = "ouvindo — pode falar"; atualizarNotificacao();
        relogio.postDelayed(this::ligarOuvido, 300);
    }
    public void alternarMudoPublico() { alternarMudo(); }

    private void chamarSite(String js) {
        if (web != null) web.evaluateJavascript(js, null);
    }

    /** Estado de fala num lugar so: bolinha e cara pulsam juntas,
     *  venha o aviso do site ou do TTS/MediaPlayer nativos. */
    private void definirFalando(boolean esta) {
        falando = esta;
        if (bolinha != null) bolinha.setFalando(esta);
        if (caraGrande != null) caraGrande.setFalando(esta);
    }

    /** Watchdog da CaraActivity: mudo e pulso ressincronizados. */
    public void sincronizarCara(MascoteView vista) {
        if (vista == null) return;
        caraAberta = true;
        caraGrande = vista;
        vista.setMutada(mutada);
        vista.setFalando(falando);
    }

    // Frase transcrita nunca se perde calada (v1.4): fila com
    // confirmacao do site; sem confirmacao (pagina carregando),
    // tenta de novo. Status aparece na notificacao.
    private void enfileirarFrase(String dito) {
        filaFrases.addLast(dito);
        ultimoStatus = "ouviu: \"" + (dito.length() > 40 ? dito.substring(0, 40) + "…" : dito) + "\"";
        atualizarNotificacao();
        entregarProxima();
    }

    private void entregarProxima() {
        if (entregando || filaFrases.isEmpty() || web == null) return;
        entregando = true;
        entregandoDesde = System.currentTimeMillis();
        final String dito = filaFrases.peekFirst();
        web.evaluateJavascript(
            "(window.kosaOuviu && window.kosaOuviu(" + JSONObject.quote(dito) + ")) ? 'ok' : 'nao'",
            valor -> {
                entregando = false;
                if (valor != null && valor.contains("ok")) {
                    filaFrases.pollFirst();
                    tentativasEntrega = 0;
                } else {
                    tentativasEntrega++;
                    ultimoStatus = "entregando a frase ao site (tentativa "
                        + tentativasEntrega + ")…";
                    atualizarNotificacao();
                    if (tentativasEntrega >= 6 && web != null) {
                        // site travado/carregando pra sempre: recarrega,
                        // a fila fica guardada e entrega ao voltar
                        tentativasEntrega = 0;
                        ultimoStatus = "site nao respondeu — recarregando…";
                        atualizarNotificacao();
                        web.reload();
                    }
                    relogio.postDelayed(this::entregarProxima, 900);
                }
                if (!filaFrases.isEmpty()) relogio.postDelayed(this::entregarProxima, 300);
            });
    }

    // ---------- bolinha ----------
    private void criarBolinha() {
        criarEstruturaBolinha();
        garantirBolinha(); // vigia tira se o app estiver aberto
    }

    /** View + posicao (onde ele deixou). Recriavel: garantirBolinha
     *  chama de novo se a view anterior morrer. */
    private void criarEstruturaBolinha() {
        bolinha = new MascoteView(this);
        bolinha.setMutada(mutada);
        bolinha.setFalando(falando);
        SharedPreferences prefs = getSharedPreferences("kosa", MODE_PRIVATE);
        int largura = getResources().getDisplayMetrics().widthPixels;
        int altura = getResources().getDisplayMetrics().heightPixels;
        paramsBolinha = new WindowManager.LayoutParams(
            dp(64), dp(64),
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
            PixelFormat.TRANSLUCENT);
        paramsBolinha.gravity = Gravity.TOP | Gravity.START;
        // cantinho, onde ele deixou da ultima vez (nao passeia)
        paramsBolinha.x = prefs.getInt("bolinhaX", largura - dp(80));
        paramsBolinha.y = prefs.getInt("bolinhaY", altura - dp(220));
        limitarBolinha();
        bolinha.setOnTouchListener(new ToqueBolinha());
    }

    /**
     * Gestos da bolinha (v2.0, GestureDetector de verdade):
     * - toque simples CONFIRMADO = silencioso/ouvir. O detector so
     *   confirma depois da janela do toque duplo, entao duplo NUNCA
     *   silencia (antes era relogio manual e silenciava 2x);
     * - toque duplo = cara em tela cheia;
     * - segurar = abre o app;
     * - arrastar = move limitada a tela; soltou, encaixa na borda
     *   mais perto (esquerda/direita) e guarda a posicao;
     * - arrastar pra baixo ate o alvo e soltar = fecha.
     */
    private class ToqueBolinha implements View.OnTouchListener {
        private int inicioX, inicioY;
        private float toqueX, toqueY;
        private boolean arrastou, segurou, duplo;
        private final GestureDetector gestos = new GestureDetector(
            BolinhaService.this, new GestureDetector.SimpleOnGestureListener() {
                @Override public boolean onDown(MotionEvent e) { return true; }
                @Override public boolean onSingleTapConfirmed(MotionEvent e) {
                    if (!arrastou && !segurou && !duplo) alternarMudo();
                    return true;
                }
                @Override public boolean onDoubleTap(MotionEvent e) {
                    duplo = true;
                    cancelarEncaixe();
                    abrirCara(); // tela toda preta, so a cara
                    return true;
                }
                @Override public void onLongPress(MotionEvent e) {
                    if (arrastou || duplo) return;
                    segurou = true;
                    abrirSite();
                }
            });

        @Override public boolean onTouch(View v, MotionEvent e) {
            switch (e.getActionMasked()) {
                case MotionEvent.ACTION_DOWN:
                    cancelarEncaixe();
                    inicioX = paramsBolinha.x; inicioY = paramsBolinha.y;
                    toqueX = e.getRawX(); toqueY = e.getRawY();
                    arrastou = false; segurou = false; duplo = false;
                    gestos.onTouchEvent(e); // pode marcar duplo aqui
                    return true;
                case MotionEvent.ACTION_MOVE:
                    gestos.onTouchEvent(e);
                    if (segurou || duplo) return true;
                    if (Math.abs(e.getRawX() - toqueX) > dp(8)
                            || Math.abs(e.getRawY() - toqueY) > dp(8)) {
                        arrastou = true;
                    }
                    if (arrastou) {
                        paramsBolinha.x = inicioX + (int) (e.getRawX() - toqueX);
                        paramsBolinha.y = inicioY + (int) (e.getRawY() - toqueY);
                        limitarBolinha(); // nunca sai da tela
                        try { wm.updateViewLayout(bolinha, paramsBolinha); }
                        catch (Exception ignored) {}
                        mostrarAlvo(); // "mova para baixo para sair"
                        atualizarAlvo();
                    }
                    return true;
                case MotionEvent.ACTION_UP:
                    gestos.onTouchEvent(e);
                    esconderAlvo();
                    if (arrastou && sobreAlvo) {
                        sobreAlvo = false;
                        fecharBolinhaDeVez(); // soltou no alvo: fecha
                    } else if (arrastou) {
                        encaixarNaBorda();
                    }
                    // toque simples/duplo/segurar: o GestureDetector cuida
                    return true;
                case MotionEvent.ACTION_CANCEL:
                    gestos.onTouchEvent(e);
                    esconderAlvo();
                    sobreAlvo = false;
                    if (arrastou) encaixarNaBorda();
                    return true;
            }
            return false;
        }
    }

    /** Soltou a bolinha: ela desliza pra borda mais perto e fica. */
    private void encaixarNaBorda() {
        if (paramsBolinha == null) return;
        int largura = getResources().getDisplayMetrics().widthPixels;
        int altura = getResources().getDisplayMetrics().heightPixels;
        paramsBolinha.y = Math.max(dp(8),
            Math.min(paramsBolinha.y, altura - dp(72)));
        int centro = paramsBolinha.x + dp(32);
        int destinoX = centro < largura / 2 ? dp(8) : largura - dp(72);
        cancelarEncaixe();
        if (bolinha == null || bolinha.getParent() == null
                || paramsBolinha.x == destinoX) {
            paramsBolinha.x = destinoX;
            salvarPosicaoBolinha();
            return;
        }
        animEncaixe = ValueAnimator.ofInt(paramsBolinha.x, destinoX);
        animEncaixe.setDuration(180);
        animEncaixe.addUpdateListener(a -> {
            paramsBolinha.x = (int) a.getAnimatedValue();
            limitarBolinha();
            try {
                if (bolinha != null && bolinha.getParent() != null)
                    wm.updateViewLayout(bolinha, paramsBolinha);
            } catch (Exception ignored) {}
        });
        animEncaixe.addListener(new android.animation.AnimatorListenerAdapter() {
            @Override public void onAnimationEnd(android.animation.Animator a) {
                salvarPosicaoBolinha();
            }
        });
        animEncaixe.start();
    }

    private void cancelarEncaixe() {
        if (animEncaixe != null) { animEncaixe.cancel(); animEncaixe = null; }
    }

    private void salvarPosicaoBolinha() {
        if (paramsBolinha == null) return;
        getSharedPreferences("kosa", MODE_PRIVATE).edit()
            .putInt("bolinhaX", paramsBolinha.x)
            .putInt("bolinhaY", paramsBolinha.y).apply();
    }
    private void alternarMudo() {
        mutada = !mutada;
        getSharedPreferences("kosa", MODE_PRIVATE).edit()
            .putBoolean("mutada", mutada).apply();
        ultimoStatus = mutada ? "em silencio" : "ouvindo";
        if (bolinha != null) bolinha.setMutada(mutada);
        if (caraGrande != null) caraGrande.setMutada(mutada);
        chamarSite("window.kosaDefinirMutado && window.kosaDefinirMutado(" + mutada + ")");
        if (mutada) pararOuvido();
        else { ouvidoSemPermissao = false; ligarOuvido(); }
        atualizarNotificacao();
        Toast.makeText(this, mutada ? "KOSA em silencio" : "KOSA ouvindo",
            Toast.LENGTH_SHORT).show();
    }

    // ---------- app normal: site na Activity, bolinha ao sair ----------
    // (correcao Arthur 29/12: nada de tela toda travada com X; fechar,
    // voltar ou home do app normal faz a bolinha aparecer)
    private void abrirSite() {
        startActivity(new Intent(this, MainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP));
    }

    /** Activity aberta: site entra nela e a bolinha some. */
    public void anexarSite(FrameLayout caixa) {
        appAberto = true; fecharCara();
        if (!micLiberado) promoverMic(); // app na frente: mic pode
        if (esconderijo != null && esconderijo.getParent() != null) {
            try { wm.removeView(esconderijo); } catch (Exception ignored) {}
            esconderijo = null;
        }
        if (web.getParent() != null) ((android.view.ViewGroup) web.getParent()).removeView(web);
        caixa.addView(web, new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.MATCH_PARENT));
        // v2.1: ao voltar pra tela, forca recalculo de layout/zoom
        web.setInitialScale(100);
        web.requestLayout();
        web.post(() -> chamarSite(
            "window.dispatchEvent(new Event('resize'))"));
        if (bolinha != null && bolinha.getParent() != null) wm.removeView(bolinha);
    }

    /** Activity fechou/foi pra tras: WebView vive escondida, bolinha aparece. */
    public void soltarSite() {
        appAberto = false;
        try { esconderWeb(); } catch (Exception ignored) {}
        garantirBolinha();
        ligarOuvido();
    }

    // Toque duplo na bolinha (Arthur 29/12): tela toda preta, so a
    // cara dela grande. v1.6 (Arthur: "tem que sair igual um app
    // normal, nao deve precisar de botao de sair, deve sair sozinho
    // quando eu clicar em voltar ou em home"): a cara virou uma
    // Activity de verdade (CaraActivity) — sem X, sem dica, sem
    // toque para sair. Voltar fecha; home fecha sozinho; a bolinha
    // volta no cantinho.
    private void abrirCara() {
        if (caraAberta) return;
        caraAberta = true; // vigia nao traz a bolinha de volta
        caraAbertaDesde = System.currentTimeMillis(); // watchdog
        try {
            if (bolinha != null && bolinha.getParent() != null)
                wm.removeView(bolinha);
        } catch (Exception ignored) {}
        try {
            startActivity(new Intent(this, CaraActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK
                        | Intent.FLAG_ACTIVITY_CLEAR_TOP));
        } catch (Exception e) {
            caraAberta = false;
            garantirBolinha();
        }
    }

    /** CaraActivity na frente: ela assume, bolinha some. */
    public void registrarCara(MascoteView vista) {
        caraAberta = true;
        caraAbertaDesde = System.currentTimeMillis();
        caraGrande = vista;
        vista.setMutada(mutada);
        vista.setFalando(falando);
        try {
            if (bolinha != null && bolinha.getParent() != null)
                wm.removeView(bolinha);
        } catch (Exception ignored) {}
    }

    /** Cara saiu (voltar, home, recentes): bolinha volta no cantinho. */
    public void caraSaiu(MascoteView vista) {
        if (caraGrande == vista) caraGrande = null;
        caraAberta = false;
        if (rodando && !appAberto) garantirBolinha();
    }

    private void fecharCara() {
        CaraActivity cara = CaraActivity.instancia;
        if (cara != null) { cara.finish(); return; }
        caraAberta = false; caraGrande = null;
        garantirBolinha();
    }

    // ---- arrastar pra baixo para sair (Arthur 29/12, v1.6) ----
    // Igual ao "mova para baixo para sair" dos apps de bolinha: ao
    // arrastar, aparece o alvo embaixo no meio; soltou a bolinha
    // sobre ele, ela fecha de vez (servico para; volta abrindo o app).
    private void mostrarAlvo() {
        if (alvoSair != null && alvoSair.getParent() != null) return;
        if (alvoSair == null) {
            alvoSair = new LinearLayout(this);
            alvoSair.setOrientation(LinearLayout.VERTICAL);
            alvoSair.setGravity(Gravity.CENTER_HORIZONTAL);
            alvoCirculo = new TextView(this);
            alvoCirculo.setText("\u2715");
            alvoCirculo.setTextColor(Color.WHITE);
            alvoCirculo.setTextSize(30);
            alvoCirculo.setGravity(Gravity.CENTER);
            alvoSair.addView(alvoCirculo,
                new LinearLayout.LayoutParams(dp(72), dp(72)));
            TextView rotulo = new TextView(this);
            rotulo.setText("mova para baixo para sair");
            rotulo.setTextColor(Color.WHITE);
            rotulo.setTextSize(13);
            rotulo.setGravity(Gravity.CENTER);
            rotulo.setPadding(dp(14), 0, dp(14), 0);
            GradientDrawable fundoRotulo = new GradientDrawable();
            fundoRotulo.setCornerRadius(dp(14));
            fundoRotulo.setColor(0xB3222222);
            rotulo.setBackground(fundoRotulo);
            LinearLayout.LayoutParams lpRotulo =
                new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.WRAP_CONTENT, dp(28));
            lpRotulo.topMargin = dp(6);
            alvoSair.addView(rotulo, lpRotulo);
        }
        pintarAlvo(false);
        WindowManager.LayoutParams params = new WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                | WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE,
            PixelFormat.TRANSLUCENT);
        params.gravity = Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL;
        params.y = dp(42); // respiro acima da barra de navegacao
        try { wm.addView(alvoSair, params); } catch (Exception ignored) {}
    }

    private void pintarAlvo(boolean ativo) {
        if (alvoCirculo == null) return;
        GradientDrawable fundo = new GradientDrawable();
        fundo.setShape(GradientDrawable.OVAL);
        fundo.setColor(ativo ? 0xE6C62828 : 0xB3222222);
        alvoCirculo.setBackground(fundo);
        float escala = ativo ? 1.18f : 1f;
        alvoCirculo.setScaleX(escala);
        alvoCirculo.setScaleY(escala);
    }

    private void atualizarAlvo() {
        int largura = getResources().getDisplayMetrics().widthPixels;
        int altura = getResources().getDisplayMetrics().heightPixels;
        // centro do circulo: margem de baixo + rotulo + metade do circulo
        int alvoX = largura / 2;
        int alvoY = altura - dp(42 + 28 + 6 + 36);
        int centroX = paramsBolinha.x + dp(32);
        int centroY = paramsBolinha.y + dp(32);
        boolean perto = Math.hypot(centroX - alvoX, centroY - alvoY) < dp(96);
        if (perto != sobreAlvo) {
            sobreAlvo = perto;
            pintarAlvo(perto); // acendeu: soltando aqui, fecha
        }
    }

    private void esconderAlvo() {
        if (alvoSair != null && alvoSair.getParent() != null) {
            try { wm.removeView(alvoSair); } catch (Exception ignored) {}
        }
    }

    private void fecharBolinhaDeVez() {
        getSharedPreferences("kosa", MODE_PRIVATE).edit()
            .putBoolean("desligada", true).apply();
        esconderAlvo();
        cancelarEncaixe();
        try {
            if (bolinha != null && bolinha.getParent() != null)
                wm.removeView(bolinha);
        } catch (Exception ignored) {}
        Toast.makeText(this, "KOSA desligada — abra o app para voltar",
            Toast.LENGTH_SHORT).show();
        stopSelf();
    }

    // Voz audivel no app (Arthur 29/12: ouvia e so respondia por texto).
    // Faber WASM/reserva nao saiam na WebView; TTS nativo pt-BR sai.
    // v1.9 AUDITORIA DE AUDIO (Arthur: "analisa direito, nao responde
    // por audio" dentro do app). Causas encontradas e corrigidas:
    // 1) TTS e MediaPlayer usavam o canal de assistente, que em
    //    varios Android tem volume PROPRIO e pode estar mudo mesmo
    //    com o volume de midia alto — ela "falava" no canal mudo.
    //    Agora tudo sai no canal de MIDIA (USAGE_MEDIA).
    // 2) Fala pedida antes do TTS terminar de nascer era descartada
    //    com "fim" falso (silencio). Agora fica pendente e sai assim
    //    que o TTS fica pronto.
    // 3) speak() retornando erro era ignorado: silencio sem aviso.
    //    Agora confirma inicio ao site (kosaInicioFalaApp), erro vai
    //    pro site (kosaErroFalaApp) e ele cai pra reserva na hora.
    // 4) Sem foco de audio, outro app/reconhecedor podia abafar.
    private AudioFocusRequest focoAudio;
    private void pedirFocoAudio() {
        try {
            AudioManager am = (AudioManager) getSystemService(AUDIO_SERVICE);
            focoAudio = new AudioFocusRequest.Builder(
                    AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
                .setAudioAttributes(new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
                .build();
            am.requestAudioFocus(focoAudio);
        } catch (Exception ignored) {}
    }
    private void criarTts() {
        tts = new TextToSpeech(this, status -> {
            if (status == TextToSpeech.SUCCESS) {
                int r = tts.setLanguage(new Locale("pt", "BR"));
                if (r == TextToSpeech.LANG_MISSING_DATA
                        || r == TextToSpeech.LANG_NOT_SUPPORTED) {
                    r = tts.setLanguage(Locale.getDefault());
                }
                ttsPronto = r != TextToSpeech.LANG_MISSING_DATA
                         && r != TextToSpeech.LANG_NOT_SUPPORTED;
                tts.setSpeechRate(1.05f);
                tts.setAudioAttributes(new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build());
                ultimoStatus = ttsPronto ? "voz pronta" : "voz do aparelho indisponivel";
                atualizarNotificacao();
                if (ttsPronto && falaPendente != null) {
                    String t = falaPendente; int tk = tokenPendente;
                    falaPendente = null;
                    falarNativo(t, tk);
                } else if (!ttsPronto && falaPendente != null) {
                    int tk = tokenPendente; falaPendente = null;
                    chamarSite("window.kosaErroFalaApp && window.kosaErroFalaApp("
                        + tk + ", 'sem-voz')");
                }
            } else {
                ultimoStatus = "voz do aparelho falhou ao iniciar (" + status + ")";
                atualizarNotificacao();
                if (falaPendente != null) {
                    int tk = tokenPendente; falaPendente = null;
                    chamarSite("window.kosaErroFalaApp && window.kosaErroFalaApp("
                        + tk + ", 'init-" + status + "')");
                }
            }
        });
        tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
            @Override public void onStart(String id) {
                relogio.post(() -> {
                    ultimoStatus = "falando";
                    atualizarNotificacao();
                    definirFalando(true); // pulso bolinha/cara
                    pararOuvido();        // nao ouve a si mesma
                    chamarSite("window.kosaInicioFalaApp && window.kosaInicioFalaApp(" + id + ")");
                });
            }
            @Override public void onDone(String id) { fimFala(id); }
            @Override public void onError(String id) { erroFala(id, -1); }
            @Override public void onError(String id, int codigo) { erroFala(id, codigo); }
            private void fimFala(String id) {
                relogio.post(() -> {
                    definirFalando(false);
                    chamarSite("window.kosaFimFalaApp && window.kosaFimFalaApp(" + id + ")");
                    relogio.postDelayed(BolinhaService.this::ligarOuvido, 600);
                });
            }
            private void erroFala(String id, int codigo) {
                relogio.post(() -> {
                    definirFalando(false);
                    ultimoStatus = "erro de voz " + codigo + " — reserva";
                    atualizarNotificacao();
                    chamarSite("window.kosaErroFalaApp && window.kosaErroFalaApp("
                        + id + ", " + codigo + ")");
                    relogio.postDelayed(BolinhaService.this::ligarOuvido, 600);
                });
            }
        });
    }

    private void falarNativo(String texto, int token) {
        if (texto == null || texto.trim().isEmpty()) {
            chamarSite("window.kosaFimFalaApp && window.kosaFimFalaApp(" + token + ")");
            return;
        }
        if (tts == null || !ttsPronto) {
            falaPendente = texto; tokenPendente = token;
            ultimoStatus = "preparando a voz…";
            atualizarNotificacao();
            if (tts == null) criarTts();
            relogio.postDelayed(() -> {
                if (falaPendente != null && tokenPendente == token && !ttsPronto) {
                    falaPendente = null;
                    chamarSite("window.kosaErroFalaApp && window.kosaErroFalaApp("
                        + token + ", 'demorou')");
                }
            }, 6000);
            return;
        }
        pararOuvido(); // nao ouve a si mesma
        pedirFocoAudio();
        Bundle opcoes = new Bundle();
        opcoes.putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, 1.0f);
        int r = tts.speak(texto, TextToSpeech.QUEUE_FLUSH, opcoes, String.valueOf(token));
        if (r == TextToSpeech.ERROR) {
            definirFalando(false);
            ultimoStatus = "voz recusou falar — reserva";
            atualizarNotificacao();
            chamarSite("window.kosaErroFalaApp && window.kosaErroFalaApp("
                + token + ", 'speak')");
        }
    }

    private void pararTocador() {
        if (tocador != null) {
            try { tocador.stop(); } catch (Exception ignored) {}
            try { tocador.release(); } catch (Exception ignored) {}
            tocador = null;
        }
    }

    private void tocarAudioFaber(String base64, String id) {
        pararTocador();
        try {
            byte[] dados = Base64.decode(base64, Base64.DEFAULT);
            File arquivo = new File(getCacheDir(), "faber-trecho.wav");
            try (FileOutputStream saida = new FileOutputStream(arquivo)) {
                saida.write(dados);
            }
            tocador = new MediaPlayer();
            tocador.setAudioAttributes(new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build());
            tocador.setDataSource(arquivo.getAbsolutePath());
            tocador.setOnCompletionListener(mp -> {
                pararTocador();
                definirFalando(false);
                chamarSite("window.kosaFimTrechoApp && window.kosaFimTrechoApp('"
                    + id + "')");
                relogio.postDelayed(this::ligarOuvido, 500);
            });
            tocador.setOnErrorListener((mp, qual, extra) -> {
                pararTocador();
                definirFalando(false);
                chamarSite("window.kosaFimTrechoApp && window.kosaFimTrechoApp('"
                    + id + "')");
                relogio.postDelayed(this::ligarOuvido, 500);
                return true;
            });
            tocador.prepare();
            definirFalando(true); // pulso bolinha/cara
            pararOuvido();        // nao ouve a si mesma
            pedirFocoAudio();
            tocador.start();
        } catch (Exception e) {
            pararTocador();
            definirFalando(false);
            chamarSite("window.kosaFimTrechoApp && window.kosaFimTrechoApp('"
                + id + "')");
            relogio.postDelayed(this::ligarOuvido, 500);
        }
    }

    private void esconderWeb() {
        if (web.getParent() != null)
            ((android.view.ViewGroup) web.getParent()).removeView(web);
        if (!Settings.canDrawOverlays(this)) {
            esconderijo = null; // WebView fica so referenciada, viva
            return;
        }
        esconderijo = new FrameLayout(this);
        // v2.1: escondida em tamanho de tela (invisivel, sem toque).
        // Em 2dp o viewport encolhia e ao abrir vinha zoom gigante.
        int larg = getResources().getDisplayMetrics().widthPixels;
        int alt = getResources().getDisplayMetrics().heightPixels;
        esconderijo.setAlpha(0f);
        esconderijo.addView(web, new FrameLayout.LayoutParams(larg, alt));
        WindowManager.LayoutParams params = new WindowManager.LayoutParams(
            larg, alt,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                | WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE,
            PixelFormat.TRANSLUCENT);
        params.gravity = Gravity.TOP | Gravity.START;
        try { wm.addView(esconderijo, params); }
        catch (Exception e) { esconderijo = null; }
    }

    // ---------- ouvido nativo (reconhecedor do Android, pt-BR) ----------
    private void criarReconhecedor() {
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            reconhecedorIndisponivel = true;
            if (!avisouSemReconhecedor) {
                avisouSemReconhecedor = true;
                Toast.makeText(this,
                    "Este aparelho nao tem reconhecedor de voz; ela so ouve no site aberto",
                    Toast.LENGTH_LONG).show();
            }
            return;
        }
        reconhecedorIndisponivel = false;
        reconhecedor = SpeechRecognizer.createSpeechRecognizer(this);
        reconhecedor.setRecognitionListener(new RecognitionListener() {
            @Override public void onResults(Bundle resultados) {
                reconhecendo = false;
                aguardandoResultado = false;
                inicioFalaOuvido = 0; parcialMudouEm = 0;
                ArrayList<String> frases = resultados.getStringArrayList(
                    SpeechRecognizer.RESULTS_RECOGNITION);
                falhasOuvido = 0;
                String dito = (frases != null && !frases.isEmpty())
                    ? frases.get(0).trim() : ultimaParcial.trim();
                ultimaParcial = "";
                if (!dito.isEmpty() && !mutada) enfileirarFrase(dito);
                relogio.postDelayed(BolinhaService.this::ligarOuvido, 350);
            }
            @Override public void onError(int erro) {
                reconhecendo = false;
                aguardandoResultado = false;
                inicioFalaOuvido = 0; parcialMudouEm = 0;
                if (erro != SpeechRecognizer.ERROR_NO_MATCH
                        && erro != SpeechRecognizer.ERROR_SPEECH_TIMEOUT) {
                    ultimoStatus = "ouvido: erro " + erro + " — religando";
                    atualizarNotificacao();
                    chamarSite("window.kosaErroOuvidoApp && window.kosaErroOuvidoApp(" + erro + ")");
                }
                // resgate: ouviu parcial mas o reconhecedor desistiu
                if ((erro == SpeechRecognizer.ERROR_NO_MATCH
                        || erro == SpeechRecognizer.ERROR_SPEECH_TIMEOUT)
                        && !ultimaParcial.trim().isEmpty() && !mutada) {
                    enfileirarFrase(ultimaParcial.trim());
                }
                ultimaParcial = "";
                if (erro == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) {
                    // sem loop de erro: so volta quando o app abrir
                    // e promover o mic de novo (promoverMic limpa)
                    ouvidoSemPermissao = true;
                    micLiberado = false;
                    ultimoStatus = "sem permissao de microfone — abra o app";
                    atualizarNotificacao();
                    return;
                }
                falhasOuvido++;
                if (falhasOuvido >= 6) { // reconhecedor quebrado: recria
                    falhasOuvido = 0;
                    try { reconhecedor.destroy(); } catch (Exception ignored) {}
                    reconhecedor = null;
                    criarReconhecedor();
                }
                long espera = erro == SpeechRecognizer.ERROR_RECOGNIZER_BUSY ? 900 : 400;
                relogio.postDelayed(BolinhaService.this::ligarOuvido, espera);
            }
            @Override public void onEndOfSpeech() {
                // v1.7: NAO liberar reconhecendo aqui — o vigia religava
                // o ouvido e o startListening novo cancelava o resultado
                // da frase que ele acabou de falar ("nao responde").
                aguardandoResultado = true;
                ultimoStatus = "ouvi você — entendendo…";
                atualizarNotificacao();
                relogio.postDelayed(() -> { // resultado nunca veio: entrega a parcial
                    if (aguardandoResultado) {
                        aguardandoResultado = false;
                        reconhecendo = false;
                        String dito = ultimaParcial.trim();
                        ultimaParcial = "";
                        if (!dito.isEmpty() && !mutada) enfileirarFrase(dito);
                        else chamarSite("window.kosaNaoEntendiApp && window.kosaNaoEntendiApp()");
                        ligarOuvido();
                    }
                }, 2500);
            }
            @Override public void onReadyForSpeech(Bundle p) {}
            @Override public void onBeginningOfSpeech() {
                if (inicioFalaOuvido == 0) inicioFalaOuvido = System.currentTimeMillis();
                ultimoStatus = "ouvindo você…";
                atualizarNotificacao();
                chamarSite("window.kosaOuvindoApp && window.kosaOuvindoApp()");
            }
            @Override public void onRmsChanged(float rms) {
                if (rms > 2.5f) ultimoSomOuvido = System.currentTimeMillis();
            }
            @Override public void onBufferReceived(byte[] b) {}
            @Override public void onPartialResults(Bundle p) {
                ArrayList<String> parciais = p.getStringArrayList(
                    SpeechRecognizer.RESULTS_RECOGNITION);
                if (parciais == null || parciais.isEmpty()) return;
                String parcial = parciais.get(0);
                if (parcial == null || parcial.equals(ultimaParcial)) return;
                // so palavra NOVA adia o fim da fala; parcial repetida
                // nao segura o ouvido aberto (era o "ouvindo infinito")
                ultimaParcial = parcial;
                parcialMudouEm = System.currentTimeMillis();
                if (inicioFalaOuvido == 0) inicioFalaOuvido = parcialMudouEm;
                ultimoStatus = "ouvindo você…";
                atualizarNotificacao();
                chamarSite("window.kosaParcialApp && window.kosaParcialApp("
                    + JSONObject.quote(parcial) + ")");
            }
            @Override public void onEvent(int tipo, Bundle p) {}
        });
    }

    private void ligarOuvido() {
        // Escuta nativa so com FGS microphone promovido (app ja
        // aberto uma vez) e permissao concedida: do boot, nunca.
        if (!micLiberado || ouvidoSemPermissao) {
            ultimoStatus = "ouvido parado: abra o app / permita o microfone";
            atualizarNotificacao();
            return;
        }
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO)
                != PackageManager.PERMISSION_GRANTED) {
            ouvidoSemPermissao = true;
            ultimoStatus = "sem permissao de microfone — abra o app";
            atualizarNotificacao();
            return;
        }
        if (reconhecedor == null) {
            if (reconhecedorIndisponivel) return;
            criarReconhecedor(); // nasceu depois / foi recriado
            if (reconhecedor == null) return;
        }
        if (reconhecendo || aguardandoResultado || mutada || falando || !ouvidoLigado) return;
        Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL,
            RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "pt-BR");
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, "pt-BR");
        i.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
        i.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
        i.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1200);
        i.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 800);
        i.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_MINIMUM_LENGTH_MILLIS, 400);
        i.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getPackageName());
        try {
            reconhecedor.startListening(i);
            reconhecendo = true;
            ultimoInicioOuvido = System.currentTimeMillis();
            inicioFalaOuvido = 0; parcialMudouEm = 0; ultimoSomOuvido = 0;
            relogio.postDelayed(this::vigiaFimFala, 300);
        } catch (Exception e) {
            reconhecendo = false;
            relogio.postDelayed(this::ligarOuvido, 1200);
        }
    }

    // Vigia do fim de fala (v1.8): a cada 300ms, se a parcial parou
    // de mudar ha 1,5s e o microfone esta quieto ha 0,9s, ele
    // terminou de falar — encerra e entrega, sem depender do
    // reconhecedor avisar. Teto de 20s por frase e de 8s falando
    // sem parcial nenhuma: nunca fica "ouvindo" pra sempre.
    private void vigiaFimFala() {
        if (!reconhecendo || aguardandoResultado) return;
        long agora = System.currentTimeMillis();
        boolean temParcial = !ultimaParcial.trim().isEmpty();
        if (temParcial && parcialMudouEm > 0
                && agora - parcialMudouEm >= 1500
                && agora - ultimoSomOuvido >= 900) {
            finalizarFala();
            return;
        }
        if (inicioFalaOuvido > 0 && agora - inicioFalaOuvido >= 20000) {
            finalizarFala(); // frase longa demais: entrega o que tem
            return;
        }
        if (inicioFalaOuvido > 0 && !temParcial
                && agora - inicioFalaOuvido >= 8000) {
            finalizarFala(); // falou mas nao transcreveu nada: destrava
            return;
        }
        relogio.postDelayed(this::vigiaFimFala, 300);
    }

    // Encerra a escuta da frase atual e entrega: pede o resultado
    // final ao reconhecedor (stopListening) e, se ele nao responder
    // em 2,5s, entrega a parcial guardada — frase nunca se perde
    // nem fica presa ouvindo.
    private void finalizarFala() {
        if (!reconhecendo || aguardandoResultado) return;
        aguardandoResultado = true;
        ultimoStatus = "ouvi você — entendendo…";
        atualizarNotificacao();
        chamarSite("window.kosaFimFalaOuvidoApp && window.kosaFimFalaOuvidoApp()");
        try { if (reconhecedor != null) reconhecedor.stopListening(); }
        catch (Exception ignored) {}
        relogio.postDelayed(() -> {
            if (!aguardandoResultado) return; // resultado ja chegou
            aguardandoResultado = false;
            reconhecendo = false;
            inicioFalaOuvido = 0; parcialMudouEm = 0;
            String dito = ultimaParcial.trim();
            ultimaParcial = "";
            try { if (reconhecedor != null) reconhecedor.cancel(); }
            catch (Exception ignored) {}
            if (!dito.isEmpty() && !mutada) enfileirarFrase(dito);
            else {
                ultimoStatus = "não entendi — fala de novo?";
                atualizarNotificacao();
                chamarSite("window.kosaNaoEntendiApp && window.kosaNaoEntendiApp()");
            }
            relogio.postDelayed(this::ligarOuvido, 500);
        }, 2500);
    }

    private void pararOuvido() {
        if (reconhecedor != null && reconhecendo) {
            try { reconhecedor.cancel(); } catch (Exception ignored) {}
        }
        reconhecendo = false;
        aguardandoResultado = false;
        inicioFalaOuvido = 0; parcialMudouEm = 0;
    }
}
