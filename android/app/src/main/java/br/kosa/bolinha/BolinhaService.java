package br.kosa.bolinha;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.drawable.GradientDrawable;
import android.os.IBinder;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * Bolinha flutuante estilo Messenger: fica sobre outros apps, arrastável.
 * Toque abre/fecha um painel com o site da KOSA numa WebView — a chave da
 * memória fica salva no armazenamento dessa WebView, neste aparelho.
 */
public class BolinhaService extends Service {
    private static final String SITE = "https://arthurkaleb.github.io/kosa/";
    private WindowManager wm;
    private View bolinha;
    private View painel;
    private WebView web;
    private WindowManager.LayoutParams paramsBolinha;
    private WindowManager.LayoutParams paramsPainel;

    @Override public IBinder onBind(Intent intent) { return null; }

    @Override public void onCreate() {
        super.onCreate();
        wm = (WindowManager) getSystemService(WINDOW_SERVICE);
        virarPrimeiroPlano();
        criarBolinha();
    }

    private void virarPrimeiroPlano() {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        nm.createNotificationChannel(new NotificationChannel(
            "bolinha", "Bolinha da KOSA", NotificationManager.IMPORTANCE_LOW));
        PendingIntent abrir = PendingIntent.getActivity(this, 0,
            new Intent(this, MainActivity.class),
            PendingIntent.FLAG_IMMUTABLE);
        Notification n = new Notification.Builder(this, "bolinha")
            .setContentTitle("KOSA está por aqui")
            .setContentText("Toque na bolinha para conversar")
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentIntent(abrir)
            .build();
        startForeground(1, n);
    }

    private int dp(int v) {
        return (int) (v * getResources().getDisplayMetrics().density);
    }

    private void criarBolinha() {
        TextView b = new TextView(this);
        b.setText("K");
        b.setTextSize(24);
        b.setTextColor(Color.WHITE);
        b.setGravity(Gravity.CENTER);
        GradientDrawable fundo = new GradientDrawable();
        fundo.setShape(GradientDrawable.OVAL);
        fundo.setColor(0xFF161616);
        b.setBackground(fundo);
        b.setElevation(dp(8));
        bolinha = b;

        paramsBolinha = new WindowManager.LayoutParams(
            dp(60), dp(60),
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
            PixelFormat.TRANSLUCENT);
        paramsBolinha.gravity = Gravity.TOP | Gravity.START;
        paramsBolinha.x = dp(16);
        paramsBolinha.y = dp(180);

        bolinha.setOnTouchListener(new View.OnTouchListener() {
            private int inicioX, inicioY;
            private float toqueX, toqueY;
            private long quando;
            @Override public boolean onTouch(View v, MotionEvent e) {
                switch (e.getAction()) {
                    case MotionEvent.ACTION_DOWN:
                        inicioX = paramsBolinha.x; inicioY = paramsBolinha.y;
                        toqueX = e.getRawX(); toqueY = e.getRawY();
                        quando = System.currentTimeMillis();
                        return true;
                    case MotionEvent.ACTION_MOVE:
                        paramsBolinha.x = inicioX + (int) (e.getRawX() - toqueX);
                        paramsBolinha.y = inicioY + (int) (e.getRawY() - toqueY);
                        wm.updateViewLayout(bolinha, paramsBolinha);
                        return true;
                    case MotionEvent.ACTION_UP:
                        boolean arrastou = Math.abs(e.getRawX() - toqueX) > dp(8)
                            || Math.abs(e.getRawY() - toqueY) > dp(8);
                        if (!arrastou && System.currentTimeMillis() - quando < 400) {
                            alternarPainel();
                        }
                        return true;
                }
                return false;
            }
        });
        wm.addView(bolinha, paramsBolinha);
    }

    private void alternarPainel() {
        if (painel != null) {
            wm.removeView(painel);
            painel = null;
            return;
        }
        LinearLayout caixa = new LinearLayout(this);
        caixa.setOrientation(LinearLayout.VERTICAL);
        GradientDrawable fundo = new GradientDrawable();
        fundo.setColor(0xFFF6F6F3);
        fundo.setCornerRadius(dp(20));
        caixa.setBackground(fundo);
        caixa.setElevation(dp(12));
        caixa.setClipToOutline(true);

        LinearLayout topo = new LinearLayout(this);
        topo.setOrientation(LinearLayout.HORIZONTAL);
        topo.setGravity(Gravity.CENTER_VERTICAL);
        topo.setPadding(dp(16), dp(6), dp(6), dp(6));
        TextView titulo = new TextView(this);
        titulo.setText("KOSA");
        titulo.setTextSize(15);
        titulo.setLetterSpacing(0.3f);
        titulo.setTextColor(0xFF161616);
        topo.addView(titulo, new LinearLayout.LayoutParams(
            0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        Button fechar = new Button(this);
        fechar.setText("✕");
        fechar.setBackgroundColor(Color.TRANSPARENT);
        fechar.setOnClickListener(v -> alternarPainel());
        topo.addView(fechar);
        caixa.addView(topo);

        if (web == null) {
            web = new WebView(this);
            WebSettings s = web.getSettings();
            s.setJavaScriptEnabled(true);
            s.setDomStorageEnabled(true); // chave da memória fica salva aqui
            s.setMediaPlaybackRequiresUserGesture(false);
            web.setWebViewClient(new WebViewClient());
            web.setWebChromeClient(new WebChromeClient() {
                @Override public void onPermissionRequest(PermissionRequest pedido) {
                    // Microfone para ela ouvir; o Android ainda pede a
                    // permissão do app na primeira vez.
                    pedido.grant(pedido.getResources());
                }
            });
            web.loadUrl(SITE);
        }
        if (web.getParent() != null) {
            ((FrameLayout) web.getParent()).removeView(web);
        }
        caixa.addView(web, new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f));
        painel = caixa;

        int largura = getResources().getDisplayMetrics().widthPixels - dp(24);
        int altura = (int) (getResources().getDisplayMetrics().heightPixels * 0.72);
        paramsPainel = new WindowManager.LayoutParams(
            largura, altura,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL
                | WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH,
            PixelFormat.TRANSLUCENT);
        paramsPainel.gravity = Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL;
        paramsPainel.y = dp(84);
        painel.setOnTouchListener((v, e) -> {
            if (e.getAction() == MotionEvent.ACTION_OUTSIDE) alternarPainel();
            return false;
        });
        wm.addView(painel, paramsPainel);
        web.requestFocus();
    }

    @Override public void onDestroy() {
        if (painel != null) wm.removeView(painel);
        if (bolinha != null) wm.removeView(bolinha);
        if (web != null) web.destroy();
        super.onDestroy();
    }
}
