package expo.modules.livetimer

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.VibrationAttributes
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager

/**
 * Les bips de l'app, joués par le téléphone lui-même. Demande de l'utilisateur : si « Son » est activé, on l'entend, même téléphone en
 * silencieux et même hors de l'app. Le mode silencieux coupe la sonnerie et les notifications, pas ces deux canaux-là :
 *  - des écouteurs (ou une enceinte) sont branchés et le volume des médias n'est pas à zéro : canal « médias », donc dans les écouteurs,
 *    par-dessus la musique qui baisse un instant ;
 *  - sinon : canal « alarme » (volume des alarmes), le seul que le mode silencieux laisse sortir du haut-parleur même médias à zéro.
 * C'est seulement le canal du bip : rien n'est une alarme de réveil (ni icône, ni sonnerie, ni écran qui s'allume).
 */
internal object Beeper {
  private val handler = Handler(Looper.getMainLooper())
  private val playing = mutableSetOf<MediaPlayer>() // gardés ici pour ne pas être libérés avant la fin du son
  private var focus: AudioFocusRequest? = null
  private val releaseFocus = mutableListOf<Runnable>()

  private val EXTERNAL = setOf(
    AudioDeviceInfo.TYPE_WIRED_HEADSET,
    AudioDeviceInfo.TYPE_WIRED_HEADPHONES,
    AudioDeviceInfo.TYPE_USB_HEADSET,
    AudioDeviceInfo.TYPE_BLUETOOTH_A2DP,
    AudioDeviceInfo.TYPE_HEARING_AID,
    26, // TYPE_BLE_HEADSET (Android 12)
    27, // TYPE_BLE_SPEAKER (Android 12)
  )

  private fun resource(cue: String): Int? = when (cue) {
    "tick" -> R.raw.binkam_tick
    "go" -> R.raw.binkam_go
    "rest" -> R.raw.binkam_rest
    "warn" -> R.raw.binkam_warn
    "end" -> R.raw.binkam_end
    "final" -> R.raw.binkam_final
    else -> null
  }

  private fun usage(audio: AudioManager): Int {
    val external = audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS).any { it.type in EXTERNAL }
    val media = audio.getStreamVolume(AudioManager.STREAM_MUSIC) > 0
    val alarm = audio.getStreamVolume(AudioManager.STREAM_ALARM) > 0
    return if (media && (external || !alarm)) AudioAttributes.USAGE_MEDIA else AudioAttributes.USAGE_ALARM
  }

  /** Renvoie true si le bip est parti. */
  fun play(context: Context, cue: String): Boolean {
    val id = resource(cue) ?: return false
    return try {
      val audio = context.getSystemService(AudioManager::class.java) ?: return false
      val attributes = AudioAttributes.Builder()
        .setUsage(usage(audio))
        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
        .build()
      val player = MediaPlayer.create(context, id, attributes, audio.generateAudioSessionId()) ?: return false
      playing.add(player)
      player.setOnCompletionListener { done(it) }
      player.setOnErrorListener { failed, _, _ -> done(failed); true }
      duckMusic(audio, attributes)
      player.start()
      true
    } catch (e: Exception) {
      false
    }
  }

  private fun done(player: MediaPlayer) {
    playing.remove(player)
    try {
      player.release()
    } catch (e: Exception) {
      // ignoré
    }
  }

  /** La musique baisse pendant le bip, et reste basse d'un top à l'autre du 3-2-1 au lieu de remonter à chaque fois. */
  private fun duckMusic(audio: AudioManager, attributes: AudioAttributes) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    try {
      releaseFocus.forEach { handler.removeCallbacks(it) }
      releaseFocus.clear()
      if (focus == null) {
        val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK).setAudioAttributes(attributes).build()
        audio.requestAudioFocus(request)
        focus = request
      }
      val release = Runnable {
        focus?.let { audio.abandonAudioFocusRequest(it) }
        focus = null
      }
      releaseFocus.add(release)
      handler.postDelayed(release, 1300)
    } catch (e: Exception) {
      // sans cela le bip se mélange simplement à la musique
    }
  }

  /** Vibration d'un changement d'étape (la notification de fin a la sienne). */
  fun buzz(context: Context, pattern: LongArray) {
    try {
      val vibrator = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        context.getSystemService(VibratorManager::class.java)?.defaultVibrator
      } else {
        @Suppress("DEPRECATION")
        context.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
      } ?: return
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        vibrator.vibrate(VibrationEffect.createWaveform(pattern, -1), VibrationAttributes.createForUsage(VibrationAttributes.USAGE_ALARM))
      } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        val attributes = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build()
        @Suppress("DEPRECATION")
        vibrator.vibrate(VibrationEffect.createWaveform(pattern, -1), attributes)
      } else {
        @Suppress("DEPRECATION")
        vibrator.vibrate(pattern, -1)
      }
    } catch (e: Exception) {
      // vibration indisponible
    }
  }
}
