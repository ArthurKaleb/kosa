package br.kosa.bolinha;

import android.app.Activity;
import android.content.res.Configuration;
import android.graphics.Color;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.widget.FrameLayout;

/**
 * Tela toda preta, so a cara dela (toque duplo na bolinha).
 *
 * Correcao do Arthur, 29/12/2026 (v1.6): sair igual a um app
 * normal — SEM botao de sair, sem dica, sem toque para sair.
 * Voltar fecha; home/recents fecha sozinho (onUserLeaveHint) e a
 * bolinha volta no cantinho. Por isso ela e uma Activity de
 * verdade, e nao mais uma janela sobreposta: o sistema cuida de
 * voltar/home como em qualquer app.
 *
 * v2.0 watchdog: a cada 2s confere se o servico continua vivo e
 * ressincroniza mudo/pulso (falando) com ele — servico morreu,
 * a cara fecha em vez de ficar preta pra sempre; o vigia do
 * servico faz o caminho inverso (cara sumiu, bolinha volta).
 */
public class CaraActivity extends Activity {
    public static volatile CaraActivity instancia;
    private MascoteView cara;
    private FrameLayout raiz;
    private final Handler relogio = new Handler(Looper.getMainLooper());
    private final Runnable vigia = new Runnable() {
        @Override public void run() {
            BolinhaService servico = BolinhaService.instancia;
            if (servico == null) { finish(); return; }
            servico.sincronizarCara(cara); // mudo + pulso de falar
            relogio.postDelayed(this, 2000);
        }
    };

    @Override protected void onCreate(Bundle estado) {
        super.onCreate(estado);
        raiz = new FrameLayout(this);
        raiz.setBackgroundColor(Color.BLACK);
        cara = new MascoteView(this);
        raiz.addView(cara, paramsCara());
        setContentView(raiz);
    }

    private FrameLayout.LayoutParams paramsCara() {
        int lado = Math.min(getResources().getDisplayMetrics().widthPixels,
                            getResources().getDisplayMetrics().heightPixels);
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(lado, lado);
        lp.gravity = Gravity.CENTER;
        return lp;
    }

    /** Girou o aparelho com a cara aberta: ela acompanha o tamanho. */
    @Override public void onConfigurationChanged(Configuration nova) {
        super.onConfigurationChanged(nova);
        if (cara != null) cara.setLayoutParams(paramsCara());
    }

    @Override protected void onResume() {
        super.onResume();
        instancia = this;
        BolinhaService servico = BolinhaService.instancia;
        if (servico == null) { finish(); return; }
        servico.registrarCara(cara); // bolinha some, cara assume
        relogio.removeCallbacks(vigia);
        relogio.postDelayed(vigia, 2000);
    }

    /** Home ou recentes: fecha sozinho, igual a sair de um app. */
    @Override protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        finish();
    }

    /** Voltar: fecha, sem precisar de botao nenhum na tela. */
    @Override public void onBackPressed() {
        finish();
    }

    @Override protected void onPause() {
        super.onPause();
        relogio.removeCallbacks(vigia);
        BolinhaService servico = BolinhaService.instancia;
        if (servico != null) servico.caraSaiu(cara); // bolinha volta
    }

    @Override protected void onDestroy() {
        relogio.removeCallbacksAndMessages(null);
        if (instancia == this) instancia = null;
        if (cara != null) cara.encerrar();
        BolinhaService servico = BolinhaService.instancia;
        if (servico != null) servico.caraSaiu(cara);
        super.onDestroy();
    }
}
