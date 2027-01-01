package expo.modules.livetimer

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper

/**
 * Reçoit la minuterie de fin : elle réveille le téléphone à l'heure, même écran éteint. Si le service tourne, c'est lui qui annonce la fin ;
 * si l'app n'est plus en mémoire, on le fait ici.
 */
class EndReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent?) {
    if (intent == null) return
    val service = TimerService.playNow()
    if (!service) {
      TimerEnd.announce(
        context,
        intent.getLongExtra(TimerNotifications.EXTRA_AT, 0L),
        intent.getStringExtra(TimerNotifications.EXTRA_CUE) ?: "end",
        intent.getStringExtra(TimerNotifications.EXTRA_TITLE) ?: "Chrono terminé",
        intent.getStringExtra(TimerNotifications.EXTRA_TEXT) ?: "",
        intent.getBooleanExtra(TimerNotifications.EXTRA_SOUND, false),
        intent.getBooleanExtra(TimerNotifications.EXTRA_NOTIFY, true),
        alone = true
      )
      Session.current = null
      TimerEnd.clear(context)
    }
    // Le téléphone doit rester éveillé le temps du bip.
    val pending = goAsync()
    Handler(Looper.getMainLooper()).postDelayed({ pending.finish() }, TimerEnd.SOUND_MS)
  }
}
