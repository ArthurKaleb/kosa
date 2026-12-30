package br.kosa.bolinha;

import android.app.Activity;
import android.graphics.Color;
import android.os.Bundle;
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
 */
public class CaraActivity extends Activity {
    public static volatile CaraActivity instancia;
    private MascoteView cara;

    @Override protected void onCreate(Bundle estado) {
        super.onCreate(estado);
        FrameLayout raiz = new FrameLayout(this);
        raiz.setBackgroundColor(Color.BLACK);
        cara = new MascoteView(this);
        int lado = Math.min(getResources().getDisplayMetrics().widthPixels,
                            getResources().getDisplayMetrics().heightPixels);
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(lado, lado);
        lp.gravity = Gravity.CENTER;
        raiz.addView(cara, lp);
        setContentView(raiz);
    }

    @Override protected void onResume() {
        super.onResume();
        instancia = this;
        BolinhaService servico = BolinhaService.instancia;
        if (servico == null) { finish(); return; }
        servico.registrarCara(cara); // bolinha some, cara assume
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
        BolinhaService servico = BolinhaService.instancia;
        if (servico != null) servico.caraSaiu(cara); // bolinha volta
    }

    @Override protected void onDestroy() {
        if (instancia == this) instancia = null;
        if (cara != null) cara.encerrar();
        BolinhaService servico = BolinhaService.instancia;
        if (servico != null) servico.caraSaiu(cara);
        super.onDestroy();
    }
}
