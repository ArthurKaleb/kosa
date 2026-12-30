package br.kosa.bolinha;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.Gravity;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import java.util.ArrayList;
import java.util.List;

/**
 * App normal da KOSA (correcao do Arthur, 29/12/2026): aberto, e o
 * site dentro desta Activity comum — voltar, home e recentes
 * funcionam como qualquer app, sem tela travada e sem X. Ao sair
 * (fechar, voltar ou home), o servico mostra a bolinha no cantinho.
 * A WebView e do servico (conversa/voz/memoria nao morrem ao sair);
 * aqui ela so e anexada enquanto o app esta na frente.
 */
public class MainActivity extends Activity {
    private FrameLayout caixa;
    private TextView status;
    private boolean siteNaTela = false;

    @Override protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        caixa = new FrameLayout(this);
        caixa.setBackgroundColor(0xFFF6F6F3);
        setContentView(caixa);
    }

    private boolean permissoesOk() {
        return Settings.canDrawOverlays(this)
            && checkSelfPermission(Manifest.permission.RECORD_AUDIO)
                == PackageManager.PERMISSION_GRANTED;
    }

    @Override protected void onResume() {
        super.onResume();
        BolinhaService.appAberto = true; // entrou no app: bolinha some
        if (!permissoesOk()) { mostrarSetup(); return; }
        // abriu o app: vale religar mesmo se ele fechou a bolinha
        getSharedPreferences("kosa", MODE_PRIVATE).edit()
            .putBoolean("desligada", false).apply();
        startForegroundService(new Intent(this, BolinhaService.class));
        // servico pode levar um instante pra nascer na primeira vez
        caixa.postDelayed(this::anexar, BolinhaService.instancia == null ? 600 : 0);
    }

    private void anexar() {
        if (isFinishing() || !permissoesOk()) return;
        BolinhaService servico = BolinhaService.instancia;
        if (servico == null) { caixa.postDelayed(this::anexar, 400); return; }
        caixa.removeAllViews();
        servico.anexarSite(caixa);
        siteNaTela = true;
    }

    @Override protected void onPause() {
        super.onPause();
        BolinhaService.appAberto = false;
        // saiu do app (home, recentes, outro app): bolinha aparece —
        // sempre, mesmo se o site ainda nao tinha anexado (v1.4:
        // antes, sem siteNaTela, a bolinha nunca mais voltava)
        if (BolinhaService.instancia != null) {
            BolinhaService.instancia.soltarSite();
        }
        siteNaTela = false;
    }

    @Override public void onBackPressed() {
        // voltar = sair do app como qualquer outro; a bolinha fica
        moveTaskToBack(true);
    }

    private void mostrarSetup() {
        int pad = (int) (24 * getResources().getDisplayMetrics().density);
        LinearLayout raiz = new LinearLayout(this);
        raiz.setOrientation(LinearLayout.VERTICAL);
        raiz.setGravity(Gravity.CENTER_VERTICAL);
        raiz.setPadding(pad, pad, pad, pad);

        TextView titulo = new TextView(this);
        titulo.setText("KOSA");
        titulo.setTextSize(34);
        titulo.setLetterSpacing(0.35f);
        titulo.setTextColor(0xFF161616);
        raiz.addView(titulo);

        TextView texto = new TextView(this);
        texto.setText("\nO site normal da KOSA, como app. Quando você sair dele, "
            + "a bolinha dela fica no cantinho, sobre os outros aplicativos, ouvindo.\n\n"
            + "• Toque na bolinha: silencioso / volta a ouvir\n"
            + "• Arrastar: move a bolinha (ela fica onde você deixar)\n"
            + "• Toque duplo: tela toda preta, só a cara dela (voltar ou home sai)\n"
            + "• Arrastar pra baixo até o alvo: fecha a bolinha\n"
            + "• Segurar: abre o app de novo\n\n"
            + "Para isso o Android pede o microfone e a permissão "
            + "\"exibir sobre outros apps\" — ela serve só para desenhar a bolinha.");
        texto.setTextSize(16);
        texto.setTextColor(0xFF444440);
        raiz.addView(texto);

        status = new TextView(this);
        status.setTextSize(14);
        status.setPadding(0, pad, 0, pad / 2);
        boolean sobre = Settings.canDrawOverlays(this);
        boolean mic = checkSelfPermission(Manifest.permission.RECORD_AUDIO)
            == PackageManager.PERMISSION_GRANTED;
        status.setText("Sobre outros apps: " + (sobre ? "permitido ✓" : "falta permitir")
            + "\nMicrofone: " + (mic ? "permitido ✓" : "falta permitir"));
        raiz.addView(status);

        Button abrir = new Button(this);
        abrir.setText("Abrir a KOSA");
        abrir.setOnClickListener(v -> pedirPermissoes());
        raiz.addView(abrir);

        Button desligar = new Button(this);
        desligar.setText("Desligar a bolinha");
        desligar.setOnClickListener(v -> {
            stopService(new Intent(this, BolinhaService.class));
            Toast.makeText(this, "Bolinha desligada", Toast.LENGTH_SHORT).show();
        });
        raiz.addView(desligar);

        caixa.removeAllViews();
        caixa.addView(raiz, new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.MATCH_PARENT));
    }

    private void pedirPermissoes() {
        List<String> faltam = new ArrayList<>();
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO)
                != PackageManager.PERMISSION_GRANTED) {
            faltam.add(Manifest.permission.RECORD_AUDIO);
        }
        if (Build.VERSION.SDK_INT >= 33
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
            faltam.add(Manifest.permission.POST_NOTIFICATIONS);
        }
        if (!faltam.isEmpty()) {
            requestPermissions(faltam.toArray(new String[0]), 1);
            return;
        }
        if (!Settings.canDrawOverlays(this)) {
            Toast.makeText(this,
                "Autorize \"exibir sobre outros apps\" para a KOSA e volte aqui",
                Toast.LENGTH_LONG).show();
            startActivity(new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.parse("package:" + getPackageName())));
            return;
        }
        onResume();
    }

    @Override public void onRequestPermissionsResult(int codigo, String[] permissoes,
                                                     int[] resultados) {
        super.onRequestPermissionsResult(codigo, permissoes, resultados);
        if (codigo == 1) pedirPermissoes();
    }
}
