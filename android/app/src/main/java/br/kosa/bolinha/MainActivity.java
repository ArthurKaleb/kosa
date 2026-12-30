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
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import java.util.ArrayList;
import java.util.List;

/**
 * Porta de entrada do app da KOSA (pedido do Arthur, 29/12/2026):
 * o app e o site normal; ao sair dele, fica a bolinha no cantinho
 * sobre os outros apps, ouvindo. Clique na bolinha = silencioso;
 * arrastar move; ela nao anda pela tela sozinha.
 *
 * Esta tela so pede as permissoes (microfone, notificacao e
 * "exibir sobre outros apps") e entrega o servico, que e o dono
 * da WebView do site e da bolinha.
 */
public class MainActivity extends Activity {
    private TextView status;

    @Override protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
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
            + "• Toque duplo ou segurar: abre o site de novo\n\n"
            + "Para isso o Android pede o microfone e a permissão "
            + "\"exibir sobre outros apps\" — ela serve só para desenhar a bolinha.");
        texto.setTextSize(16);
        texto.setTextColor(0xFF444440);
        raiz.addView(texto);

        status = new TextView(this);
        status.setTextSize(14);
        status.setPadding(0, pad, 0, pad / 2);
        raiz.addView(status);

        Button abrir = new Button(this);
        abrir.setText("Abrir a KOSA");
        abrir.setOnClickListener(v -> abrirKosa());
        raiz.addView(abrir);

        Button desligar = new Button(this);
        desligar.setText("Desligar a bolinha");
        desligar.setOnClickListener(v -> {
            stopService(new Intent(this, BolinhaService.class));
            Toast.makeText(this, "Bolinha desligada", Toast.LENGTH_SHORT).show();
        });
        raiz.addView(desligar);

        setContentView(raiz);
    }

    @Override protected void onResume() {
        super.onResume();
        boolean sobre = Settings.canDrawOverlays(this);
        boolean mic = checkSelfPermission(Manifest.permission.RECORD_AUDIO)
            == PackageManager.PERMISSION_GRANTED;
        status.setText("Sobre outros apps: " + (sobre ? "permitido ✓" : "falta permitir")
            + "\nMicrofone: " + (mic ? "permitido ✓" : "falta permitir"));
        // Ja com tudo permitido e servico no ar, abrir o icone = abrir o site.
        if (sobre && mic && BolinhaService.rodando) abrirKosa();
    }

    private void abrirKosa() {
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
        Intent i = new Intent(this, BolinhaService.class);
        i.setAction(BolinhaService.ACAO_ABRIR_SITE);
        startForegroundService(i);
        finish();
    }

    @Override public void onRequestPermissionsResult(int codigo, String[] permissoes,
                                                     int[] resultados) {
        super.onRequestPermissionsResult(codigo, permissoes, resultados);
        if (codigo == 1) abrirKosa();
    }
}
