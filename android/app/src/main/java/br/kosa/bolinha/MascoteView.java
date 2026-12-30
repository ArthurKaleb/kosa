package br.kosa.bolinha;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RectF;
import android.os.Handler;
import android.os.Looper;
import android.view.View;

/**
 * A bolinha da KOSA: preta fosca, olhos retangulares brancos nas
 * proporcoes da referencia do Arthur (olho ~22% x 33% do diametro,
 * centros a +-18%). Pisca, olha de relance e, mutada, dorme de
 * olho fechado. Nao anda pela tela: fica onde ele deixar.
 */
public class MascoteView extends View {
    private final Paint tinta = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Handler relogio = new Handler(Looper.getMainLooper());
    private boolean mutada = false;
    private boolean falando = false;
    private float olharX = 0f;      // -1..1
    private float piscar = 1f;      // 1 aberto, 0 fechado
    private float pulso = 0f;       // escala ao falar
    private boolean viva = true;

    public MascoteView(Context c) {
        super(c);
        tinta.setColor(Color.BLACK);
        agendarPiscada();
        agendarOlhar();
    }

    public void setMutada(boolean m) { mutada = m; invalidate(); }
    public void setFalando(boolean f) { falando = f; if (f) pulsar(); }

    public void encerrar() {
        viva = false;
        relogio.removeCallbacksAndMessages(null);
    }

    private void agendarPiscada() {
        relogio.postDelayed(() -> {
            if (!viva) return;
            piscar = 0.08f; invalidate();
            relogio.postDelayed(() -> { piscar = 1f; invalidate(); }, 130);
            agendarPiscada();
        }, 2200 + (long) (Math.random() * 2800));
    }

    private void agendarOlhar() {
        relogio.postDelayed(() -> {
            if (!viva) return;
            olharX = (float) (Math.random() * 1.6 - 0.8);
            invalidate();
            relogio.postDelayed(() -> { olharX = 0f; invalidate(); }, 900);
            agendarOlhar();
        }, 3500 + (long) (Math.random() * 4500));
    }

    private void pulsar() {
        if (!viva || !falando) { pulso = 0f; invalidate(); return; }
        pulso = 0.05f + (float) Math.random() * 0.05f;
        invalidate();
        relogio.postDelayed(this::pulsar, 140);
    }

    @Override protected void onDraw(Canvas cv) {
        super.onDraw(cv);
        float w = getWidth(), h = getHeight();
        float d = Math.min(w, h) * 0.92f;
        float cx = w / 2f, cy = h / 2f;
        float escala = 1f + pulso;
        cv.save();
        cv.scale(escala, escala, cx, cy);
        // sombra suave
        tinta.setColor(0x33000000);
        cv.drawCircle(cx, cy + d * 0.03f, d / 2f, tinta);
        // corpo totalmente preto, sem brilho
        tinta.setColor(Color.BLACK);
        cv.drawCircle(cx, cy, d / 2f, tinta);
        // olhos
        float olhoW = d * 0.22f;
        float olhoH = d * 0.33f * (mutada ? 0.10f : piscar);
        float desloc = olharX * d * 0.045f;
        tinta.setColor(Color.WHITE);
        for (int lado = -1; lado <= 1; lado += 2) {
            float ex = cx + lado * d * 0.18f + desloc;
            RectF r = new RectF(ex - olhoW / 2f, cy - olhoH / 2f,
                                ex + olhoW / 2f, cy + olhoH / 2f);
            float raio = Math.min(olhoW, olhoH) * 0.45f;
            cv.drawRoundRect(r, raio, raio, tinta);
        }
        cv.restore();
    }
}
