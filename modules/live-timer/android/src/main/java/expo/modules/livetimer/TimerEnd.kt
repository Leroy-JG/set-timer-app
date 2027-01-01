package expo.modules.livetimer

import android.content.Context

/**
 * Fin de séance. Deux chemins y mènent, pour que l'un couvre l'autre : le service (il tourne déjà, il est à l'heure) et la minuterie du
 * système ([EndReceiver], qui marche même si l'app a été fermée). Le premier arrivé fait tout, le second ne fait rien.
 */
internal object TimerEnd {
  /** Le bip le plus long dure moins que ça : on ne coupe pas l'app avant. */
  const val SOUND_MS = 1800L

  private var handled = 0L

  /** Renvoie false si cette fin a déjà été annoncée. */
  fun announce(context: Context, at: Long, cue: String, title: String, text: String, sound: Boolean, notify: Boolean): Boolean {
    if (at == handled) return false
    handled = at
    val beeps = sound && Beeper.play(context, cue)
    if (notify) {
      try {
        TimerNotifications.postDone(context, title, text, beeps)
      } catch (e: Exception) {
        // rien d'autre à tenter : le bip est parti de son côté
      }
    } else {
      Beeper.buzz(context, TimerNotifications.VIBRATION)
    }
    return true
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
