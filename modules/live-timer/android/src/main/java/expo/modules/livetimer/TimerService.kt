package expo.modules.livetimer

import android.annotation.SuppressLint
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import androidx.core.content.ContextCompat

/**
 * Service au premier plan pendant que le chrono tourne. Sa notification est le temps restant, et tant qu'il tourne Android ne ferme pas
 * l'app. Il joue lui-même chaque signal de la séance ([Session]) à l'heure : 3-2-1, effort, repos, fin.
 */
class TimerService : Service() {
  private val handler = Handler(Looper.getMainLooper())
  private val step = Runnable { playDue() }
  private val close = Runnable { shutDown() }
  private var awake: PowerManager.WakeLock? = null

  override fun onCreate() {
    super.onCreate()
    instance = this
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val session = Session.current
    handler.removeCallbacks(step)
    handler.removeCallbacks(close)

    // Obligatoire dans les secondes qui suivent startForegroundService, même si on s'arrête juste après.
    val live = session?.live ?: Live("Binkām", "", 0L, true)
    val notification = TimerNotifications.buildLive(this, live, session?.notify ?: false, timeout = false)
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
        startForeground(TimerNotifications.ID_LIVE, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
      } else {
        startForeground(TimerNotifications.ID_LIVE, notification)
      }
    } catch (e: Exception) {
      // Android refuse le service : on garde au moins la notification simple, la minuterie de fin reste armée.
      try {
        if (session != null && session.notify) TimerNotifications.postLive(this, session.live, true, timeout = true)
      } catch (e2: Exception) {
        // ignoré
      }
      starting = 0
      stopSelf()
      return START_NOT_STICKY
    }
    if (starting > 0) starting--

    if (session == null) { // arrêté avant même d'avoir démarré
      if (starting == 0) shutDown()
      return START_NOT_STICKY
    }
    stayAwake(session)
    playDue()
    return START_NOT_STICKY
  }

  /** Joue ce qui est dû, puis se rendort jusqu'au signal suivant. */
  private fun playDue() {
    handler.removeCallbacks(step)
    val session = Session.current ?: return shutDown()
    while (true) {
      val signal = session.signals.getOrNull(session.next) ?: return // chronomètre libre : rien à jouer
      val wait = signal.at - System.currentTimeMillis()
      if (wait > 0) {
        handler.postDelayed(step, wait)
        return
      }
      session.next++
      if (signal.doneTitle != null) return finish(session, signal)
      play(session, signal, late = -wait)
    }
  }

  private fun play(session: Session, signal: Signal, late: Long) {
    val onTime = late < 1500
    if (onTime && session.sound) Beeper.play(this, signal.cue)
    val live = signal.live ?: return
    session.live = live
    if (onTime) Beeper.buzz(this, if (signal.cue == "rest") longArrayOf(0, 150, 120, 150) else longArrayOf(0, 400))
    try {
      TimerNotifications.postLive(this, live, session.notify, timeout = false)
    } catch (e: Exception) {
      // ignoré
    }
  }

  private fun finish(session: Session, signal: Signal) {
    TimerEnd.announce(this, signal.at, signal.cue, signal.doneTitle ?: "", signal.doneText, session.sound, session.notify, alone = false)
    TimerNotifications.cancelAlarm(this)
    Session.current = null
    // Le service reste le temps que le bip se termine : sans lui, Android peut couper le son d'une app en arrière-plan.
    try {
      TimerNotifications.postLive(this, Live(signal.doneTitle ?: "", "", 0L, true), notify = false, timeout = false)
    } catch (e: Exception) {
      // ignoré
    }
    handler.postDelayed(close, TimerEnd.SOUND_MS)
  }

  /**
   * Écran éteint, le processeur s'endort et les bips intermédiaires seraient en retard : on le garde éveillé jusqu'à la fin de la séance.
   * Inutile pour une série seule (la minuterie du système réveille le téléphone) ou un chronomètre libre (rien à jouer).
   */
  @SuppressLint("WakelockTimeout")
  private fun stayAwake(session: Session) {
    releaseAwake()
    val end = session.end ?: return
    if (session.signals.size < 2) return
    try {
      awake = getSystemService(PowerManager::class.java)
        ?.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "binkam:seance")
        ?.apply {
          setReferenceCounted(false)
          acquire(end.at - System.currentTimeMillis() + 10_000L)
        }
    } catch (e: Exception) {
      // la minuterie de fin reste armée
    }
  }

  private fun releaseAwake() {
    try {
      awake?.release()
    } catch (e: Exception) {
      // déjà relâché
    }
    awake = null
  }

  private fun shutDown() {
    releaseAwake()
    stopForeground(STOP_FOREGROUND_REMOVE)
    stopSelf()
  }

  override fun onDestroy() {
    if (instance === this) instance = null
    starting = 0
    handler.removeCallbacks(step)
    handler.removeCallbacks(close)
    releaseAwake()
    super.onDestroy()
  }

  companion object {
    private var instance: TimerService? = null

    /** Démarrages demandés mais pas encore reçus. Android fait planter une app qui arrête un service avant cet instant. */
    private var starting = 0

    /** À appeler sur le fil principal, après avoir rempli [Session.current]. */
    fun launch(context: Context) {
      starting++
      try {
        ContextCompat.startForegroundService(context, Intent(context, TimerService::class.java))
      } catch (e: Exception) {
        starting--
        throw e
      }
    }

    /** L'heure a sonné : le service joue ce qui est dû. Renvoie false s'il ne tourne pas. */
    fun playNow(): Boolean {
      val service = instance ?: return false
      if (Session.current != null) service.playDue()
      return true
    }

    /** Arrête le service, ou le laisse s'arrêter seul s'il n'a pas fini de démarrer ([Session.current] est alors vide). */
    fun end() {
      if (starting == 0) instance?.shutDown()
    }
  }
}
