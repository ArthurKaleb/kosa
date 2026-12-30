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

    private static final String SITE = "https://arthurkaleb.github.io/kosa/?app=1";

    private WindowManager wm;
    private MascoteView bolinha;
    private FrameLayout painel;
    private FrameLayout esconderijo;
    private WebView web;
    private WindowManager.LayoutParams paramsBolinha;
    private boolean siteAberto = false;
    private boolean mutada = false;
    private boolean falando = false;
    private boolean ouvidoLigado = true;   // site com microfone ligado
    private SpeechRecognizer reconhecedor;
    private boolean reconhecendo = false;
    private final Handler relogio = new Handler(Looper.getMainLooper());

    @Override public IBinder onBind(Intent intent) { return null; }

    @Override public void onCreate() {
        super.onCreate();
        rodando = true;
        wm = (WindowManager) getSystemService(WINDOW_SERVICE);
        virarPrimeiroPlano();
        criarWeb();
        esconderWeb();
        criarBolinha();
        criarReconhecedor();
        relogio.postDelayed(this::ligarOuvido, 1200);
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        String acao = intent != null ? intent.getAction() : null;
        if (ACAO_ABRIR_SITE.equals(acao)) abrirSite();
        else if (ACAO_MUTAR.equals(acao)) alternarMudo();
        else if (ACAO_SAIR.equals(acao)) stopSelf();
        return START_NOT_STICKY;
    }

    @Override public void onDestroy() {
        rodando = false;
        relogio.removeCallbacksAndMessages(null);
        pararOuvido();
        if (reconhecedor != null) { reconhecedor.destroy(); reconhecedor = null; }
        if (painel != null && painel.getParent() != null) wm.removeView(painel);
        if (bolinha != null && bolinha.getParent() != null) wm.removeView(bolinha);
        if (bolinha != null) bolinha.encerrar();
        if (web != null) web.destroy();
        super.onDestroy();
    }

    // ---------- primeiro plano / notificacao ----------
    private void virarPrimeiroPlano() {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        nm.createNotificationChannel(new NotificationChannel(
            "kosa", "KOSA", NotificationManager.IMPORTANCE_LOW));
        startForeground(1, notificacao());
    }

    private Notification notificacao() {
        PendingIntent abrir = PendingIntent.getService(this, 0,
            new Intent(this, BolinhaService.class).setAction(ACAO_ABRIR_SITE),
            PendingIntent.FLAG_IMMUTABLE);
        PendingIntent mutar = PendingIntent.getService(this, 1,
            new Intent(this, BolinhaService.class).setAction(ACAO_MUTAR),
            PendingIntent.FLAG_IMMUTABLE);
        PendingIntent sair = PendingIntent.getService(this, 2,
            new Intent(this, BolinhaService.class).setAction(ACAO_SAIR),
            PendingIntent.FLAG_IMMUTABLE);
        return new Notification.Builder(this, "kosa")
            .setContentTitle(mutada ? "KOSA em silencio" : "KOSA ouvindo")
            .setContentText("Toque na bolinha para "
                + (mutada ? "voltar a ouvir" : "silenciar")
                + " · toque duplo abre o site")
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
        web.setWebViewClient(new WebViewClient());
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
        @JavascriptInterface public void falando(boolean esta) {
            relogio.post(() -> {
                falando = esta;
                if (bolinha != null) bolinha.setFalando(esta);
                if (esta) pararOuvido();          // nao ouve a si mesma
                else relogio.postDelayed(BolinhaService.this::ligarOuvido, 700);
            });
        }
    }

    private void chamarSite(String js) {
        if (web != null) web.evaluateJavascript(js, null);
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
                                abrirSite();          // toque duplo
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
        wm.addView(bolinha, paramsBolinha);
    }

    private void alternarMudo() {
        mutada = !mutada;
        if (bolinha != null) bolinha.setMutada(mutada);
        chamarSite("window.kosaDefinirMutado && window.kosaDefinirMutado(" + mutada + ")");
        if (mutada) pararOuvido(); else ligarOuvido();
        atualizarNotificacao();
        Toast.makeText(this, mutada ? "KOSA em silencio" : "KOSA ouvindo",
            Toast.LENGTH_SHORT).show();
    }

    // ---------- site em tela cheia / sair vira bolinha ----------
    private void abrirSite() {
        if (siteAberto) return;
        siteAberto = true;
        if (painel == null) {
            painel = new FrameLayout(this);
            painel.setBackgroundColor(0xFFF6F6F3);
            painel.setFocusable(true);
            painel.setFocusableInTouchMode(true);
            painel.setOnKeyListener((v, codigo, evento) -> {
                if (codigo == KeyEvent.KEYCODE_BACK
                        && evento.getAction() == KeyEvent.ACTION_UP) {
                    fecharSite();
                    return true;
                }
                return false;
            });
            TextView sair = new TextView(this);
            sair.setText("✕");
            sair.setTextSize(18);
            sair.setTextColor(0xFF8A8A84);
            sair.setGravity(Gravity.CENTER);
            sair.setOnClickListener(v -> fecharSite());
            FrameLayout.LayoutParams lpSair = new FrameLayout.LayoutParams(dp(44), dp(44));
            lpSair.gravity = Gravity.TOP | Gravity.END;
            lpSair.topMargin = dp(28);
            painel.addView(sair, lpSair);
        }
        if (esconderijo != null && esconderijo.getParent() != null) {
            wm.removeView(esconderijo);
            esconderijo = null;
        }
        if (web.getParent() != null) ((FrameLayout) web.getParent()).removeView(web);
        painel.addView(web, 0, new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.MATCH_PARENT));
        WindowManager.LayoutParams params = new WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.OPAQUE);
        wm.addView(painel, params);
        if (bolinha.getParent() != null) wm.removeView(bolinha);
        painel.requestFocus();
    }

    private void fecharSite() {
        if (!siteAberto) return;
        siteAberto = false;
        // A WebView sai da tela mas continua viva no servico (1x1,
        // invisivel e sem toque): conversa, voz e memoria nao morrem
        // ao sair do site; a bolinha fica no cantinho, ouvindo.
        if (painel != null && painel.getParent() != null) wm.removeView(painel);
        esconderWeb();
        if (bolinha.getParent() == null) wm.addView(bolinha, paramsBolinha);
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
                if (frases != null && !frases.isEmpty()) {
                    String dito = frases.get(0).trim();
                    if (!dito.isEmpty() && !mutada && !falando) {
                        chamarSite("window.kosaOuviu && window.kosaOuviu("
                            + JSONObject.quote(dito) + ")");
                    }
                }
                relogio.postDelayed(BolinhaService.this::ligarOuvido, 350);
            }
            @Override public void onError(int erro) {
                reconhecendo = false;
                if (erro == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) return;
                long espera = erro == SpeechRecognizer.ERROR_RECOGNIZER_BUSY ? 900 : 400;
                relogio.postDelayed(BolinhaService.this::ligarOuvido, espera);
            }
            @Override public void onEndOfSpeech() { reconhecendo = false; }
            @Override public void onReadyForSpeech(Bundle p) {}
            @Override public void onBeginningOfSpeech() {}
            @Override public void onRmsChanged(float rms) {}
            @Override public void onBufferReceived(byte[] b) {}
            @Override public void onPartialResults(Bundle p) {}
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
        i.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getPackageName());
        try {
            reconhecedor.startListening(i);
            reconhecendo = true;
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
