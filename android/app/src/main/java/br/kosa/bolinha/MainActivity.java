package br.kosa.bolinha;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.provider.Settings;
import android.view.Gravity;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

/**
 * Tela inicial do app da bolinha: explica a permissão de sobreposição
 * ("exibir sobre outros apps") e liga/desliga a bolinha flutuante.
 * A conversa em si é o site da KOSA, aberto dentro da bolinha.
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
        titulo.setText("KOSA Bolinha");
        titulo.setTextSize(30);
        titulo.setTextColor(0xFF161616);
        raiz.addView(titulo);

        TextView texto = new TextView(this);
        texto.setText("\nUma bolinha da KOSA fica sobre os outros aplicativos. "
            + "Toque nela para conversar de onde você estiver; arraste para mover; "
            + "toque de novo para esconder a conversa.\n\n"
            + "Para isso o Android pede a permissão \"exibir sobre outros apps\". "
            + "Ela serve só para desenhar a bolinha — o app não lê a tela de ninguém.");
        texto.setTextSize(16);
        texto.setTextColor(0xFF444440);
        raiz.addView(texto);

        status = new TextView(this);
        status.setTextSize(14);
        status.setPadding(0, pad, 0, pad / 2);
        raiz.addView(status);

        Button ligar = new Button(this);
        ligar.setText("Ligar a bolinha");
        ligar.setOnClickListener(v -> ligarBolinha());
        raiz.addView(ligar);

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
        boolean pode = Settings.canDrawOverlays(this);
        status.setText(pode
            ? "Permissão de sobreposição: concedida ✓"
            : "Permissão de sobreposição: ainda não concedida");
    }

    private void ligarBolinha() {
        if (!Settings.canDrawOverlays(this)) {
            Toast.makeText(this,
                "Autorize \"exibir sobre outros apps\" para a KOSA Bolinha e volte aqui",
                Toast.LENGTH_LONG).show();
            Intent i = new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.parse("package:" + getPackageName()));
            startActivity(i);
            return;
        }
        startForegroundService(new Intent(this, BolinhaService.class));
        Toast.makeText(this, "Bolinha ligada — ela fica na tela", Toast.LENGTH_SHORT).show();
        moveTaskToBack(true);
    }
}
