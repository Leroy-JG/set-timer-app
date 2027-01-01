package expo.modules.livetimer

import org.json.JSONObject

/** Ce qu'affiche la notification du chrono : `clock` = heure de fin (à rebours) ou de départ (`down` = false) ; 0 = pas de chrono. */
internal class Live(val title: String, val text: String, val clock: Long, val down: Boolean) {
  companion object {
    fun from(o: JSONObject) = Live(o.optString("title", "Binkām"), o.optString("text"), o.optLong("clock"), o.optBoolean("down", true))
  }
}

/** Un instant où il se passe quelque chose : un bip, et soit une nouvelle étape (`live`), soit la fin (`doneTitle`). */
internal class Signal(val at: Long, val cue: String, val live: Live?, val doneTitle: String?, val doneText: String) {
  companion object {
    fun from(o: JSONObject): Signal {
      val done = o.optJSONObject("done")
      return Signal(o.getLong("at"), o.optString("cue"), o.optJSONObject("live")?.let { Live.from(it) }, done?.optString("title"), done?.optString("text") ?: "")
    }
  }
}

/**
 * La séance confiée au téléphone par l'app au « GO » : tous les signaux à venir, dans l'ordre. L'app n'a plus rien à faire, elle peut être
 * en arrière-plan, l'écran peut être éteint.
 * `sound` : bouton « Son » ; `notify` : bouton « Notifs » (et autorisation accordée).
 */
internal class Session(val sound: Boolean, val notify: Boolean, var live: Live, val signals: List<Signal>) {
  /** Prochain signal à jouer. */
  var next = 0

  /** Le dernier signal, s'il termine la séance (un chronomètre libre n'en a pas). */
  val end: Signal? get() = signals.lastOrNull()?.takeIf { it.doneTitle != null }

  companion object {
    /** Séance en cours. Lue et modifiée seulement sur le fil principal. */
    var current: Session? = null

    fun from(json: String): Session {
      val o = JSONObject(json)
      val list = o.getJSONArray("signals")
      return Session(
        o.optBoolean("sound"),
        o.optBoolean("notify"),
        Live.from(o.getJSONObject("live")),
        List(list.length()) { Signal.from(list.getJSONObject(it)) }
      )
    }
  }
}
