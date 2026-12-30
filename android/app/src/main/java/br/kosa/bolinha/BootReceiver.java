package br.kosa.bolinha;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Ligou o celular: tenta religar a bolinha (v1.4). O Android pode
 *  barrar servico de microfone vindo do boot; nesse caso ela volta
 *  ao abrir o app uma vez. */
public class BootReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context ctx, Intent intent) {
        if (!Intent.ACTION_BOOT_COMPLETED.equals(intent.getAction())) return;
        try {
            ctx.startForegroundService(new Intent(ctx, BolinhaService.class));
        } catch (Exception ignored) {}
    }
}
