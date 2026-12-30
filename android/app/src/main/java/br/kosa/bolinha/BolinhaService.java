package br.kosa.bolinha;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.media.AudioAttributes;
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
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.ValueCallback;
import android.widget.FrameLayout;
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
    public static volatile boolean rodando = false;
    public static volatile BolinhaService instancia;
    public static volatile boolean appAberto = false; // bolinha nao existe dentro do app

    private static final String SITE = "https://arthurkaleb.github.io/kosa/?app=1";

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
    private MediaPlayer tocador; // audio da Faber tocado pelo nativo (v1.5)
    private FrameLayout telaCara; private MascoteView caraGrande;
    private String ultimaParcial = "";
    private long ultimoInicioOuvido = 0;
    private int falhasOuvido = 0;
    private String ultimoStatus = "ouvindo";
    private final java.util.ArrayDeque<String> filaFrases = new java.util.ArrayDeque<>();
    private boolean entregando = false;

    @Override public IBinder onBind(Intent intent) { return null; }

    @Override public void onCreate() {
        super.onCreate();
        rodando = true;
        instancia = this;
        mutada = getSharedPreferences("kosa", MODE_PRIVATE).getBoolean("mutada", false);
        wm = (WindowManager) getSystemService(WINDOW_SERVICE);
        virarPrimeiroPlano();
        criarWeb();
        esconderWeb();
        criarBolinha();
        criarTts();
        criarReconhecedor();
        if (bolinha != null) bolinha.setMutada(mutada);
        relogio.postDelayed(this::ligarOuvido, 1200);
        relogio.postDelayed(this::vigia, 3000);
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        String acao = intent != null ? intent.getAction() : null;
        if (ACAO_ABRIR_SITE.equals(acao)) abrirSite();
        else if (ACAO_MUTAR.equals(acao)) alternarMudo();
        else if (ACAO_SAIR.equals(acao)) stopSelf();
        return START_STICKY; // sistema matou? ele mesmo religa
    }

    @Override public void onDestroy() {
        rodando = false;
        instancia = null;
        relogio.removeCallbacksAndMessages(null);
        pararOuvido();
        if (reconhecedor != null) { reconhecedor.destroy(); reconhecedor = null; }
        fecharCara();
        if (bolinha != null && bolinha.getParent() != null) wm.removeView(bolinha);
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
                if (bolinha != null && bolinha.getParent() != null)
                    wm.removeView(bolinha);
            } else if (telaCara == null) {
                garantirBolinha();
            }
            if (!mutada && !falando && ouvidoLigado) {
                if (!reconhecendo) ligarOuvido();
                else if (System.currentTimeMillis() - ultimoInicioOuvido > 25000) {
                    pararOuvido(); // reconhecedor travado sem responder
                    relogio.postDelayed(this::ligarOuvido, 500);
                }
            }
            entregarProxima();
        } catch (Exception ignored) {}
        relogio.postDelayed(this::vigia, 4000);
    }

    private void garantirBolinha() {
        if (bolinha == null || appAberto || telaCara != null) return;
        int largura = getResources().getDisplayMetrics().widthPixels;
        int altura = getResources().getDisplayMetrics().heightPixels;
        paramsBolinha.x = Math.max(0, Math.min(paramsBolinha.x, largura - dp(64)));
        paramsBolinha.y = Math.max(0, Math.min(paramsBolinha.y, altura - dp(64)));
        try {
            if (bolinha.getParent() == null) wm.addView(bolinha, paramsBolinha);
            else wm.updateViewLayout(bolinha, paramsBolinha);
        } catch (Exception e) {
            ultimoStatus = "sem permissao de sobrepor — abra o app";
            atualizarNotificacao();
        }
    }

    // ---------- primeiro plano / notificacao ----------
    private void virarPrimeiroPlano() {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        nm.createNotificationChannel(new NotificationChannel(
            "kosa", "KOSA", NotificationManager.IMPORTANCE_LOW));
        startForeground(1, notificacao());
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
                + " · toque duplo: cara em tela cheia (toque para sair)")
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
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true); // chaves e memoria ficam salvas aqui
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setUserAgentString(s.getUserAgentString() + " KOSA-Android");
        web.setWebViewClient(new WebViewClient() {
            @Override public void onPageFinished(WebView v, String url) {
                // sincroniza o mudo guardado e entrega frases represadas
                chamarSite("window.kosaDefinirMutado && window.kosaDefinirMutado(" + mutada + ")");
                entregarProxima();
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onPermissionRequest(PermissionRequest pedido) {
                pedido.grant(pedido.getResources());
            }
        });
        web.addJavascriptInterface(new Ponte(), "KosaApp");
        web.loadUrl(SITE);
    }

    /** Chamado pelo site (?app=1): estado do ouvido e da fala. */
    public class Ponte {
        @JavascriptInterface public void ouvido(boolean ligado) {
            relogio.post(() -> {
                ouvidoLigado = ligado;
                if (ligado && !mutada) ligarOuvido(); else pararOuvido();
            });
        }
        @JavascriptInterface public void falarTexto(String texto, int token) {
            relogio.post(() -> falarNativo(texto, token));
        }
        @JavascriptInterface public void pararFala(boolean v) {
            relogio.post(() -> { if (tts != null) tts.stop(); pararTocador(); });
        }
        // v1.5 (Arthur: bolinha com voz do Google, dentro do app Faber):
        // o site gera o audio da Faber e o nativo toca — audivel dentro
        // e fora do app. TTS nativo virou so reserva.
        @JavascriptInterface public void tocarAudio(String base64, String id) {
            relogio.post(() -> tocarAudioFaber(base64, id));
        }
        @JavascriptInterface public void falando(boolean esta) {
            relogio.post(() -> {
                falando = esta;
                if (bolinha != null) bolinha.setFalando(esta);
                if (caraGrande != null) caraGrande.setFalando(esta);
                if (esta) pararOuvido();          // nao ouve a si mesma
                else relogio.postDelayed(BolinhaService.this::ligarOuvido, 700);
            });
        }
    }

    private void chamarSite(String js) {
        if (web != null) web.evaluateJavascript(js, null);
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
        final String dito = filaFrases.peekFirst();
        web.evaluateJavascript(
            "(window.kosaOuviu && window.kosaOuviu(" + JSONObject.quote(dito) + ")) ? 'ok' : 'nao'",
            valor -> {
                entregando = false;
                if (valor != null && valor.contains("ok")) filaFrases.pollFirst();
                else relogio.postDelayed(this::entregarProxima, 900);
                if (!filaFrases.isEmpty()) relogio.postDelayed(this::entregarProxima, 300);
            });
    }

    // ---------- bolinha ----------
    private void criarBolinha() {
        bolinha = new MascoteView(this);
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

        bolinha.setOnTouchListener(new View.OnTouchListener() {
            private int inicioX, inicioY;
            private float toqueX, toqueY;
            private long quando, ultimoToque;
            private boolean arrastou, segurou;
            private final Runnable segurar = () -> { segurou = true; abrirSite(); };

            @Override public boolean onTouch(View v, MotionEvent e) {
                switch (e.getAction()) {
                    case MotionEvent.ACTION_DOWN:
                        inicioX = paramsBolinha.x; inicioY = paramsBolinha.y;
                        toqueX = e.getRawX(); toqueY = e.getRawY();
                        quando = System.currentTimeMillis();
                        arrastou = false; segurou = false;
                        relogio.postDelayed(segurar, 550);
                        return true;
                    case MotionEvent.ACTION_MOVE:
                        if (Math.abs(e.getRawX() - toqueX) > dp(8)
                                || Math.abs(e.getRawY() - toqueY) > dp(8)) {
                            arrastou = true;
                            relogio.removeCallbacks(segurar);
                        }
                        if (arrastou) {
                            paramsBolinha.x = inicioX + (int) (e.getRawX() - toqueX);
                            paramsBolinha.y = inicioY + (int) (e.getRawY() - toqueY);
                            wm.updateViewLayout(bolinha, paramsBolinha);
                        }
                        return true;
                    case MotionEvent.ACTION_UP:
                        relogio.removeCallbacks(segurar);
                        if (arrastou) {
                            getSharedPreferences("kosa", MODE_PRIVATE).edit()
                                .putInt("bolinhaX", paramsBolinha.x)
                                .putInt("bolinhaY", paramsBolinha.y).apply();
                        } else if (!segurou
                                && System.currentTimeMillis() - quando < 400) {
                            long agora = System.currentTimeMillis();
                            if (agora - ultimoToque < 350) {
                                ultimoToque = 0;
                                abrirCara();          // toque duplo: tela toda preta, so a cara
                            } else {
                                ultimoToque = agora;
                                // clique simples = silencioso; espera um
                                // instante para nao confundir com o duplo
                                relogio.postDelayed(() -> {
                                    if (ultimoToque != 0) {
                                        ultimoToque = 0;
                                        alternarMudo();
                                    }
                                }, 360);
                            }
                        }
                        return true;
                    case MotionEvent.ACTION_CANCEL:
                        relogio.removeCallbacks(segurar);
                        return true;
                }
                return false;
            }
        });
        wm.addView(bolinha, paramsBolinha); // vigia tira se o app estiver aberto
    }

    private void alternarMudo() {
        mutada = !mutada;
        getSharedPreferences("kosa", MODE_PRIVATE).edit()
            .putBoolean("mutada", mutada).apply();
        ultimoStatus = mutada ? "em silencio" : "ouvindo";
        if (bolinha != null) bolinha.setMutada(mutada);
        if (caraGrande != null) caraGrande.setMutada(mutada);
        chamarSite("window.kosaDefinirMutado && window.kosaDefinirMutado(" + mutada + ")");
        if (mutada) pararOuvido(); else ligarOuvido();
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
        if (esconderijo != null && esconderijo.getParent() != null) {
            wm.removeView(esconderijo);
            esconderijo = null;
        }
        if (web.getParent() != null) ((android.view.ViewGroup) web.getParent()).removeView(web);
        caixa.addView(web, new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.MATCH_PARENT));
        if (bolinha != null && bolinha.getParent() != null) wm.removeView(bolinha);
    }

    /** Activity fechou/foi pra tras: WebView vive escondida, bolinha aparece. */
    public void soltarSite() {
        appAberto = false;
        try { esconderWeb(); } catch (Exception ignored) {}
        garantirBolinha();
        ligarOuvido();
    }

    // Toque duplo na bolinha (Arthur 29/12): ocupa a tela toda, fundo
    // preto, so a cara dela grande. v1.5 (Arthur: "nao consigo sair,
    // cobre a tela toda"): sair e FACIL — um toque em qualquer lugar,
    // botao X no canto, botao/gesto voltar, ou arrastar pra baixo.
    // Sem FLAG_LAYOUT_NO_LIMITS: nao cobre barra de status/navegacao,
    // entao home e voltar do sistema continuam alcancaveis.
    private void abrirCara() {
        if (telaCara != null) return;
        if (bolinha != null && bolinha.getParent() != null) wm.removeView(bolinha);
        telaCara = new FrameLayout(this);
        telaCara.setBackgroundColor(Color.BLACK);
        telaCara.setFocusable(true);
        telaCara.setFocusableInTouchMode(true);
        caraGrande = new MascoteView(this);
        caraGrande.setMutada(mutada); caraGrande.setFalando(falando);
        caraGrande.setClickable(false);
        caraGrande.setFocusable(false);
        int lado = Math.min(getResources().getDisplayMetrics().widthPixels,
                            getResources().getDisplayMetrics().heightPixels);
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(lado, lado);
        lp.gravity = Gravity.CENTER;
        telaCara.addView(caraGrande, lp);

        // X visivel no canto: saida obvia
        TextView fechar = new TextView(this);
        fechar.setText("\u2715");
        fechar.setTextColor(0xFFAAAAAA);
        fechar.setTextSize(26);
        fechar.setPadding(dp(22), dp(14), dp(22), dp(14));
        fechar.setOnClickListener(v -> fecharCara());
        FrameLayout.LayoutParams lpX = new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.WRAP_CONTENT,
            FrameLayout.LayoutParams.WRAP_CONTENT);
        lpX.gravity = Gravity.TOP | Gravity.END;
        telaCara.addView(fechar, lpX);

        // dica discreta embaixo
        TextView dica = new TextView(this);
        dica.setText("toque para sair");
        dica.setTextColor(0xFF666666);
        dica.setTextSize(14);
        dica.setPadding(dp(16), dp(10), dp(16), dp(18));
        FrameLayout.LayoutParams lpDica = new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.WRAP_CONTENT,
            FrameLayout.LayoutParams.WRAP_CONTENT);
        lpDica.gravity = Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL;
        telaCara.addView(dica, lpDica);

        // um toque em qualquer lugar sai; arrastar pra baixo tambem
        telaCara.setOnTouchListener(new View.OnTouchListener() {
            private float inicioY;
            @Override public boolean onTouch(View v, MotionEvent e) {
                if (e.getAction() == MotionEvent.ACTION_DOWN) {
                    inicioY = e.getRawY();
                    return true;
                }
                if (e.getAction() == MotionEvent.ACTION_UP) {
                    fecharCara(); // toque simples = sair, sem confusao
                    return true;
                }
                if (e.getAction() == MotionEvent.ACTION_MOVE
                        && e.getRawY() - inicioY > dp(90)) {
                    fecharCara();
                    return true;
                }
                return true;
            }
        });
        // botao voltar fecha a cara (janela focavel recebe a tecla)
        telaCara.setOnKeyListener((v, codigo, evento) -> {
            if (codigo == KeyEvent.KEYCODE_BACK
                    && evento.getAction() == KeyEvent.ACTION_UP) {
                fecharCara();
                return true;
            }
            return false;
        });
        WindowManager.LayoutParams params = new WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            0, // focavel (voltar funciona) e sem cobrir as barras do sistema
            PixelFormat.OPAQUE);
        try {
            wm.addView(telaCara, params);
            telaCara.requestFocus();
        } catch (Exception e) {
            telaCara = null; caraGrande = null;
            garantirBolinha();
        }
    }

    private void fecharCara() {
        if (telaCara == null) { garantirBolinha(); return; }
        try { if (caraGrande != null) caraGrande.encerrar(); } catch (Exception ignored) {}
        try { if (telaCara.getParent() != null) wm.removeView(telaCara); }
        catch (Exception ignored) {}
        telaCara = null; caraGrande = null;
        garantirBolinha(); // bolinha volta no cantinho, sempre
    }

    // Voz audivel no app (Arthur 29/12: ouvia e so respondia por texto).
    // Faber WASM/reserva nao saiam na WebView; TTS nativo pt-BR sai.
    private void criarTts() {
        tts = new TextToSpeech(this, status -> {
            if (status == TextToSpeech.SUCCESS) {
                int r = tts.setLanguage(new Locale("pt", "BR"));
                ttsPronto = r != TextToSpeech.LANG_MISSING_DATA
                         && r != TextToSpeech.LANG_NOT_SUPPORTED;
                tts.setSpeechRate(1.05f);
            }
        });
        tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
            @Override public void onStart(String id) {}
            @Override public void onDone(String id) { fimFala(id); }
            @Override public void onError(String id) { fimFala(id); }
            private void fimFala(String id) {
                relogio.post(() -> chamarSite(
                    "window.kosaFimFalaApp && window.kosaFimFalaApp(" + id + ")"));
            }
        });
    }

    private void falarNativo(String texto, int token) {
        if (tts == null || !ttsPronto || texto == null || texto.trim().isEmpty()) {
            // sem TTS: avisa o fim pro site nao travar esperando
            chamarSite("window.kosaFimFalaApp && window.kosaFimFalaApp(" + token + ")");
            return;
        }
        Bundle opcoes = new Bundle();
        opcoes.putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, 1.0f);
        tts.speak(texto, TextToSpeech.QUEUE_FLUSH, opcoes, String.valueOf(token));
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
                .setUsage(AudioAttributes.USAGE_ASSISTANT)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build());
            tocador.setDataSource(arquivo.getAbsolutePath());
            tocador.setOnCompletionListener(mp -> {
                pararTocador();
                chamarSite("window.kosaFimTrechoApp && window.kosaFimTrechoApp('"
                    + id + "')");
            });
            tocador.setOnErrorListener((mp, qual, extra) -> {
                pararTocador();
                chamarSite("window.kosaFimTrechoApp && window.kosaFimTrechoApp('"
                    + id + "')");
                return true;
            });
            tocador.prepare();
            tocador.start();
        } catch (Exception e) {
            pararTocador();
            chamarSite("window.kosaFimTrechoApp && window.kosaFimTrechoApp('"
                + id + "')");
        }
    }

    private void esconderWeb() {
        if (web.getParent() != null) ((FrameLayout) web.getParent()).removeView(web);
        esconderijo = new FrameLayout(this);
        esconderijo.addView(web, new FrameLayout.LayoutParams(dp(2), dp(2)));
        WindowManager.LayoutParams params = new WindowManager.LayoutParams(
            dp(2), dp(2),
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                | WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE,
            PixelFormat.TRANSLUCENT);
        params.gravity = Gravity.TOP | Gravity.START;
        wm.addView(esconderijo, params);
    }

    // ---------- ouvido nativo (reconhecedor do Android, pt-BR) ----------
    private void criarReconhecedor() {
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            Toast.makeText(this,
                "Este aparelho nao tem reconhecedor de voz; ela so ouve no site aberto",
                Toast.LENGTH_LONG).show();
            return;
        }
        reconhecedor = SpeechRecognizer.createSpeechRecognizer(this);
        reconhecedor.setRecognitionListener(new RecognitionListener() {
            @Override public void onResults(Bundle resultados) {
                reconhecendo = false;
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
                // resgate: ouviu parcial mas o reconhecedor desistiu
                if ((erro == SpeechRecognizer.ERROR_NO_MATCH
                        || erro == SpeechRecognizer.ERROR_SPEECH_TIMEOUT)
                        && !ultimaParcial.trim().isEmpty() && !mutada) {
                    enfileirarFrase(ultimaParcial.trim());
                }
                ultimaParcial = "";
                if (erro == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) {
                    ultimoStatus = "sem permissao de microfone — abra o app";
                    atualizarNotificacao();
                    relogio.postDelayed(BolinhaService.this::ligarOuvido, 8000);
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
            @Override public void onEndOfSpeech() { reconhecendo = false; }
            @Override public void onReadyForSpeech(Bundle p) {}
            @Override public void onBeginningOfSpeech() {}
            @Override public void onRmsChanged(float rms) {}
            @Override public void onBufferReceived(byte[] b) {}
            @Override public void onPartialResults(Bundle p) {
                ArrayList<String> parciais = p.getStringArrayList(
                    SpeechRecognizer.RESULTS_RECOGNITION);
                if (parciais != null && !parciais.isEmpty())
                    ultimaParcial = parciais.get(0);
            }
            @Override public void onEvent(int tipo, Bundle p) {}
        });
    }

    private void ligarOuvido() {
        if (reconhecedor == null || reconhecendo || mutada || falando || !ouvidoLigado) return;
        Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL,
            RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "pt-BR");
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, "pt-BR");
        i.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
        i.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
        i.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1400);
        i.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 900);
        i.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getPackageName());
        try {
            reconhecedor.startListening(i);
            reconhecendo = true;
            ultimoInicioOuvido = System.currentTimeMillis();
        } catch (Exception e) {
            reconhecendo = false;
            relogio.postDelayed(this::ligarOuvido, 1200);
        }
    }

    private void pararOuvido() {
        if (reconhecedor != null && reconhecendo) {
            try { reconhecedor.cancel(); } catch (Exception ignored) {}
        }
        reconhecendo = false;
    }
}
