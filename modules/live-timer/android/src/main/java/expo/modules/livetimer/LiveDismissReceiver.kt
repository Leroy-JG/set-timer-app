package expo.modules.livetimer

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * L'utilisateur a balayé le chrono (Android 14+ le permet même pour un service au premier plan). S'il tourne encore, on le remet :
 * c'est la notification qu'il veut retrouver en tirant le volet ou en rallumant l'écran verrouillé.
 */
class LiveDismissReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent?) {
    try {
      val session = Session.current ?: return
      if (!session.notify) return // ligne discrète imposée par Android : balayée, elle reste balayée
      try {
        // le service republie sa notification de premier plan
        TimerService.launch(context)
      } catch (e: Exception) {
        TimerNotifications.postLive(context, session.live, session.notify, timeout = true)
      }
    } catch (e: Exception) {
      // rien d'autre à tenter
    }
  }
}
