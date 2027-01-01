package expo.modules.livetimer

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper

/** Reçoit la minuterie de fin, même si l'app n'est plus en mémoire : bip, notification de fin, puis le chrono disparaît de la barre. */
class EndReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent?) {
    if (intent == null) return
    val first = TimerEnd.announce(
      context,
      intent.getLongExtra(TimerNotifications.EXTRA_AT, 0L),
      intent.getStringExtra(TimerNotifications.EXTRA_CUE) ?: "end",
      intent.getStringExtra(TimerNotifications.EXTRA_TITLE) ?: "Chrono terminé",
      intent.getStringExtra(TimerNotifications.EXTRA_TEXT) ?: "",
      intent.getBooleanExtra(TimerNotifications.EXTRA_SOUND, false),
      intent.getBooleanExtra(TimerNotifications.EXTRA_NOTIFY, true)
    )
    if (!first) return // le service s'en est occupé, il s'arrête tout seul
    val session = Session.current
    // Le téléphone doit rester éveillé le temps du bip.
    val pending = goAsync()
    Handler(Looper.getMainLooper()).postDelayed({
      if (Session.current === session) { // pas de nouveau « GO » entre-temps
        Session.current = null
        TimerEnd.clear(context)
      }
      pending.finish()
    }, TimerEnd.SOUND_MS)
  }
}
