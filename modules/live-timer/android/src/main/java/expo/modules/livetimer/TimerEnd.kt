package expo.modules.livetimer

import android.content.Context

/**
 * Fin de séance, annoncée par le service, ou par la minuterie du système ([EndReceiver]) si l'app et son service ont été fermés entre-temps.
 */
internal object TimerEnd {
  /** Le bip le plus long dure moins que ça : on ne coupe pas l'app avant. */
  const val SOUND_MS = 1800L

  private var handled = 0L

  /**
   * `alone` : le service n'est plus là. À partir d'Android 17 le système peut couper le son d'une app sans service : la notification garde
   * alors son propre son, mieux vaut entendre les deux que rien.
   */
  fun announce(context: Context, at: Long, cue: String, title: String, text: String, sound: Boolean, notify: Boolean, alone: Boolean) {
    if (at == handled) return // déjà annoncée
    handled = at
    val beeps = sound && Beeper.play(context, cue) && !alone
    if (notify) {
      try {
        TimerNotifications.postDone(context, title, text, beeps)
      } catch (e: Exception) {
        // rien d'autre à tenter : le bip est parti de son côté
      }
    } else {
      Beeper.buzz(context, TimerNotifications.VIBRATION)
    }
  }

  /** Retire le chrono de la barre. */
  fun clear(context: Context) {
    try {
      TimerService.end()
      TimerNotifications.cancelLive(context)
    } catch (e: Exception) {
      // ignoré
    }
  }
}
