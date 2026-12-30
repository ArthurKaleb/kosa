package br.kosa.bolinha;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.provider.Settings;

/**
 * Ligou o celular: religa so a bolinha, SEM microfone (v2.0).
 * FGS do tipo microphone nao pode nascer do boot (permissao
 * while-in-use, Android 14): o servico sobe como specialUse e o
 * ouvido so liga quando o Arthur abre o app uma vez, que promove
 * o servico a microphone com ele na frente.
 */
public class BootReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context ctx, Intent intent) {
        if (!Intent.ACTION_BOOT_COMPLETED.equals(intent.getAction())) return;
        // ele fechou a bolinha arrastando pra baixo: nao religa sozinha
        if (ctx.getSharedPreferences("kosa", Context.MODE_PRIVATE)
                .getBoolean("desligada", false)) return;
        // sem "sobre outros apps" nao ha bolinha para desenhar
        if (!Settings.canDrawOverlays(ctx)) return;
        try {
            ctx.startForegroundService(new Intent(ctx, BolinhaService.class)
                .putExtra(BolinhaService.EXTRA_SEM_MIC, true));
        } catch (Exception ignored) {}
    }
}
