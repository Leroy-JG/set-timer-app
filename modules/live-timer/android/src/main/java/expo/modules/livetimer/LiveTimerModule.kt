package expo.modules.livetimer

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import androidx.core.app.NotificationManagerCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Pont avec le JS. Au « GO », l'app confie toute la séance au téléphone ([Session]) : une minuterie du système pour la fin (marche même
 * app fermée) et un service au premier plan pour le temps dans la barre et les bips intermédiaires. Toutes les fonctions sont sans
 * danger : en cas de problème elles renvoient false / ne font rien, et le JS se débrouille avec ses propres sons et notifications.
 */
class LiveTimerModule : Module() {
  private val main = Handler(Looper.getMainLooper())

  override fun definition() = ModuleDefinition {
    Name("LiveTimer")

    // Séance au format JSON (voir src/liveTimer.ts). Renvoie true si le téléphone s'occupe de tout.
    Function("start") { json: String ->
      start(json)
    }

    Function("stop") {
      stop()
    }

    // Bip immédiat (« GO », aperçu du bouton Son). Renvoie true s'il est parti.
    Function("beep") { cue: String ->
      beep(cue)
    }

    // true si le téléphone laisse l'app tourner en arrière-plan sans restriction de batterie (ou si on ne sait pas).
    Function("isBackgroundUnrestricted") {
      isBackgroundUnrestricted()
    }

    // Ouvre la fenêtre du système « Autoriser l'app à rester active en arrière-plan ? ».
    Function("requestBackgroundUnrestricted") {
      requestBackgroundUnrestricted()
    }
  }

  private val applicationContext: Context?
    get() = appContext.reactContext?.applicationContext

  private fun start(json: String): Boolean {
    return try {
      val context = applicationContext ?: return false
      val wanted = Session.from(json)
      // Notifications refusées par le téléphone : le son, lui, marche quand même.
      val notify = wanted.notify && NotificationManagerCompat.from(context).areNotificationsEnabled()
      if (!notify && !wanted.sound) return false
      val session = Session(wanted.sound, notify, wanted.live, wanted.signals)
      val end = session.end
      if (end != null && end.at <= System.currentTimeMillis()) return false

      // 1) la minuterie de fin : c'est elle qui prévient, quoi qu'il arrive à l'app
      if (end == null) TimerNotifications.cancelAlarm(context)
      else if (!TimerNotifications.arm(context, end, session.sound, session.notify)) return false
      // 2) le service : temps dans la barre et bips intermédiaires
      main.post {
        Session.current = session
        TimerNotifications.cancelDone(context) // la notification de fin précédente
        try {
          TimerService.launch(context)
        } catch (e: Exception) {
          try {
            if (session.notify) TimerNotifications.postLive(context, session.live, true, timeout = true)
          } catch (e2: Exception) {
            // ignoré
          }
        }
      }
      true
    } catch (e: Exception) {
      false
    }
  }

  /** Chrono arrêté avant l'heure (appui, barre touchée, réglage modifié, boutons coupés) : plus de minuterie, de bips ni de ligne dans la barre. */
  private fun stop() {
    val context = applicationContext ?: return
    try {
      TimerNotifications.cancelAlarm(context)
    } catch (e: Exception) {
      // ignoré
    }
    main.post {
      Session.current = null
      TimerEnd.clear(context)
    }
  }

  private fun beep(cue: String): Boolean {
    val context = applicationContext ?: return false
    main.post { Beeper.play(context, cue) }
    return true
  }

  private fun isBackgroundUnrestricted(): Boolean {
    return try {
      val context = applicationContext ?: return true
      context.getSystemService(PowerManager::class.java)?.isIgnoringBatteryOptimizations(context.packageName) ?: true
    } catch (e: Exception) {
      true
    }
  }

  @SuppressLint("BatteryLife")
  private fun requestBackgroundUnrestricted() {
    val context = applicationContext ?: return
    try {
      val request = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + context.packageName))
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      context.startActivity(request)
    } catch (e: Exception) {
      try {
        // à défaut, la liste des réglages de batterie
        context.startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      } catch (e2: Exception) {
        // ignoré
      }
    }
  }
}
