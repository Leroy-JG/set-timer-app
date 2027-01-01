#!/usr/bin/env bash
# Test de bout en bout de Binkām sur un émulateur Android (lancé par .github/workflows/android-e2e.yml, ou à la main avec un
# émulateur déjà démarré : `bash scripts/e2e-android.sh chemin/vers/app-release.apk [dossier-de-sortie]`).
#
# Ce qu'il vérifie, comme un vrai utilisateur (appuis, écran verrouillé par un code PIN, mode Doze forcé), via `adb` :
#   1. « GO » → le compte à rebours persistant existe (chronomètre à rebours, service au premier plan, minuterie de fin programmée)
#   2. il est dans le volet de notifications (on tire depuis le haut) et sur l'écran verrouillé quand on rallume l'écran
#   3. il reste quand on quitte l'app (écran d'accueil)
#   4. écran éteint + verrouillé + Doze forcé : la notification de fin arrive à 00:00 (bandeau, son, vibration) et le compte à rebours disparaît
#   5. appui sur le chrono (arrêt) : plus de compte à rebours ni de minuterie, et pas de notification de fin
#   6. fin de série avec l'app au premier plan : la notification de fin s'affiche aussi
#   7. téléphone en SILENCIEUX pendant tout le test : le bip de fin part quand même, sur le canal alarme
#   8. Tabata, app quittée, écran éteint, Doze : 3-2-1, effort et repos sonnent à l'heure
#   9. aucun plantage (logcat)
# Sorties (captures d'écran, `dumpsys notification`, logcat…) dans le dossier de sortie, joint au run en artefact.
set -u
export LANG=C.UTF-8

APK="${1:?chemin de l APK}"
OUT="${2:-e2e-out}"
PKG=com.binkam.app
PIN=1234
mkdir -p "$OUT"
: >"$OUT/summary.txt"
FAILS=0
WARNS=0

say() { echo "$*" | tee -a "$OUT/summary.txt"; }
pass() { say "✅ $*"; }
fail() { say "❌ $*"; FAILS=$((FAILS + 1)); }
warn() { say "⚠️  $*"; WARNS=$((WARNS + 1)); }
step() { say ""; say "=== $* ==="; }
a() { adb shell "$@"; }
now_ms() { date +%s%3N; }

# --- outils d'analyse (Python) -------------------------------------------------------------------------------------------------
# notif_block FICHIER ID : affiche le bloc `dumpsys notification` de la notification n° ID de l'app (vide si absente)
notif_block() {
  python3 - "$1" "$PKG" "$2" <<'EOF'
import re, sys
text = open(sys.argv[1], encoding="utf-8", errors="replace").read()
pkg, nid = sys.argv[2], sys.argv[3]
parts = re.split(r"(?m)^\s*NotificationRecord\(", text)
for part in parts[1:]:
    head = part.split("\n", 1)[0]
    if f"pkg={pkg} " in head and f" id={nid} " in head:
        # le bloc s'arrête au prochain enregistrement (déjà coupé par le split) ou à la fin des enregistrements
        print("NotificationRecord(" + part.split("\n  Ranking", 1)[0])
        break
EOF
}

# bounds FICHIER_UI CHAMP VALEUR [PAQUET] : centre et taille (cx cy w h) du premier nœud dont CHAMP (text, content-desc) contient VALEUR
bounds() {
  python3 - "$1" "$2" "$3" "${4:-}" <<'EOF'
import re, sys, xml.etree.ElementTree as ET
try:
    root = ET.parse(sys.argv[1]).getroot()
except Exception:
    sys.exit(1)
field, value, pkg = sys.argv[2], sys.argv[3], sys.argv[4]
for node in root.iter("node"):
    if pkg and node.attrib.get("package") != pkg:
        continue
    if value in node.attrib.get(field, ""):
        m = re.match(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", node.attrib.get("bounds", ""))
        if m:
            x1, y1, x2, y2 = map(int, m.groups())
            print((x1 + x2) // 2, (y1 + y2) // 2, x2 - x1, y2 - y1)
            sys.exit(0)
sys.exit(1)
EOF
}

# ui_has FICHIER_UI MOTIF_REGEX [PAQUET] : un nœud de l'interface du système (barre / volet / écran verrouillé) contient le motif
# (pas l'app elle-même, qui peut se trouver derrière le volet avec les mêmes textes)
ui_has() {
  python3 - "$1" "$2" "${3:-com.android.systemui}" <<'EOF'
import re, sys, xml.etree.ElementTree as ET
try:
    root = ET.parse(sys.argv[1]).getroot()
except Exception:
    sys.exit(1)
pattern, pkg = re.compile(sys.argv[2]), sys.argv[3]
for node in root.iter("node"):
    if node.attrib.get("package") != pkg:
        continue
    for field in ("text", "content-desc"):
        m = pattern.search(node.attrib.get(field, ""))
        if m:
            print(m.group(0))
            sys.exit(0)
sys.exit(1)
EOF
}

# ui_texts FICHIER_UI [PAQUET] : liste les textes / descriptions des nœuds du système (pour comprendre ce que l'écran montre vraiment)
ui_texts() {
  python3 - "$1" "${2:-com.android.systemui}" <<'EOF'
import sys, xml.etree.ElementTree as ET
try:
    root = ET.parse(sys.argv[1]).getroot()
except Exception as e:
    print("   (dump illisible :", e, ")")
    sys.exit(0)
seen = []
for n in root.iter("node"):
    if n.attrib.get("package") != sys.argv[2]:
        continue
    for f in ("text", "content-desc"):
        v = n.attrib.get(f, "").strip()
        if v and v not in seen:
            seen.append(v)
print("   textes du système :", " | ".join(seen[:40]) if seen else "(aucun)")
EOF
}

# ui NOM : exporte l'arbre d'accessibilité de l'écran dans $OUT/NOM.xml (quelques essais : l'écran bouge parfois). uiautomator attend que
# l'écran soit immobile : pendant un décompte il abandonne au bout de 10 s. L'ancien export est effacé d'abord, sinon c'est lui qu'on relirait.
ui() {
  local n
  rm -f "$OUT/$1.xml"
  for n in $(seq 1 "${UI_TRIES:-4}"); do
    a rm -f /sdcard/ui.xml
    a uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
    if adb pull /sdcard/ui.xml "$OUT/$1.xml" >/dev/null 2>&1 && [ -s "$OUT/$1.xml" ]; then
      # Fenêtre « … ne répond pas » de l'émulateur (souvent le lanceur, machine de CI lente) : on la ferme avec « Wait » / « Attendre »
      if grep -q "isn't responding\|ne répond pas" "$OUT/$1.xml"; then
        local w
        if w=$(bounds "$OUT/$1.xml" text "Wait") || w=$(bounds "$OUT/$1.xml" text "Attendre"); then
          read -r wx wy _ <<<"$w"
          a input tap "$wx" "$wy"
          sleep 2
          continue
        fi
      fi
      return 0
    fi
    sleep 1
  done
  return 1
}

# ui_system NOM : comme ui, mais refait l'export tant que l'interface du système (volet / écran verrouillé) est absente de l'arbre
# (uiautomator renvoie parfois un arbre vide pendant l'animation d'ouverture du volet)
ui_system() {
  local n
  for n in $(seq 1 "${UI_TRIES:-5}"); do
    ui "$1"
    if ui_has "$OUT/$1.xml" '.' >/dev/null; then return 0; fi
    sleep 2
  done
  return 1
}

shot() { adb exec-out screencap -p >"$OUT/$1.png" 2>/dev/null; }
notifs() { a dumpsys notification --noredact >"$OUT/$1.txt" 2>&1; }

# assert_notif FICHIER ID DESCRIPTION motif… : la notification existe et son bloc contient chaque motif
assert_notif() {
  local file="$1" id="$2" desc="$3"
  shift 3
  local block
  block=$(notif_block "$file" "$id")
  if [ -z "$block" ]; then
    fail "$desc : notification $id absente"
    return 1
  fi
  echo "$block" >"$OUT/$(basename "$file" .txt)-id$id.txt"
  local ok=0 p
  for p in "$@"; do
    if ! grep -qF -- "$p" <<<"$block"; then
      fail "$desc : « $p » introuvable dans la notification $id"
      ok=1
    fi
  done
  if [ "$ok" = 0 ]; then pass "$desc"; fi
  return $ok
}

assert_no_notif() {
  local file="$1" id="$2" desc="$3"
  if [ -z "$(notif_block "$file" "$id")" ]; then pass "$desc"; else fail "$desc : la notification $id est encore là"; fi
}

service_state() { a dumpsys activity services "$PKG" 2>/dev/null; }
# minuteries EndReceiver EN ATTENTE : on s'arrête avant l'historique (« Removal history » = minuteries annulées, « Top Alarms » / « Alarm Stats » =
# minuteries déjà sonnées), qui cite aussi l'app
alarm_state() { a dumpsys alarm 2>/dev/null | awk '/^  (Removal history|Recent problems|Top Alarms|Alarm Stats):/ {exit} /expo.modules.livetimer.EndReceiver/ {c++} END {print c+0}'; }

wake_screen() { a input keyevent 224; sleep 1; }
# écran verrouillé = l'écran de verrouillage est affiché (dumpsys window en cite plusieurs fois l'état : un seul « true » suffit) ou la fenêtre
# au premier plan est celle du système (volet / verrouillage)
keyguard_showing() {
  local d
  d=$(a dumpsys window 2>/dev/null)
  grep -q 'isKeyguardShowing=true' <<<"$d" || grep -E 'mCurrentFocus' <<<"$d" | grep -qE 'NotificationShade|Keyguard|Bouncer'
}
unlock() {
  local i
  for i in 1 2 3; do
    wake_screen
    a input swipe $((W / 2)) $((H * 3 / 4)) $((W / 2)) $((H / 4)) 300
    sleep 2
    a input text "$PIN"
    sleep 1
    a input keyevent 66
    sleep 3
    if ! keyguard_showing; then a svc power stayon true; return 0; fi
  done
  # dernier recours (la sécurité de l'écran n'est pas ce qu'on teste ici) : on retire le code
  a locksettings clear --old "$PIN" >/dev/null 2>&1
  a wm dismiss-keyguard >/dev/null 2>&1
  a svc power stayon true
  sleep 2
}

# tap_go : trouve le bouton central (GO / terminer) et l'appuie ; remplit GO_X, GO_Y, GO_W
find_center_button() {
  [ -n "${GO_X:-}" ] && return 0 # déjà repéré ; il ne bouge pas tant qu'on reste sur le même écran
  ui app
  local label out
  for label in "Go, lancer le chrono" "Terminer la série" "Mettre en pause" "Reprendre"; do
    if out=$(bounds "$OUT/app.xml" content-desc "$label"); then
      read -r GO_X GO_Y GO_W _ <<<"$out"
      return 0
    fi
  done
  return 1
}
tap_center() {
  find_center_button || { fail "bouton central introuvable à l'écran"; return 1; }
  a input tap "$GO_X" "$GO_Y"
}

# tap_desc TEXTE : appuie sur le premier élément de l'app dont la description contient TEXTE
tap_desc() {
  local out x y
  ui tap
  out=$(bounds "$OUT/tap.xml" content-desc "$1" "$PKG") || { fail "« $1 » introuvable à l'écran"; return 1; }
  read -r x y _ <<<"$out"
  a input tap "$x" "$y"
}

# beeps NOM : sons démarrés par l'app, lus dans le journal du service audio d'Android : « heure_en_ms usage », un par ligne
beeps() {
  a dumpsys audio >"$OUT/$1-audio.txt" 2>&1
  python3 - "$OUT/$1-audio.txt" "$APP_UID" <<'EOF'
import re, sys
text, uid = open(sys.argv[1], encoding="utf-8", errors="replace").read(), sys.argv[2]
usage = {}
for line in text.splitlines():
    m = re.search(r"new player piid:(\d+) uid/pid:(\d+)/.*?usage=(\w+)", line)
    if m and m.group(2) == uid:
        usage[m.group(1)] = m.group(3)
    m = re.search(r"player piid:(\d+) new AudioAttributes:.*?usage=(\w+)", line)
    if m and m.group(1) in usage:
        usage[m.group(1)] = m.group(2)
    m = re.match(r"\s*\d+-\d+ (\d+):(\d+):(\d+)[:.](\d+).*?player piid:(\d+) (?:event|state):started", line)
    if m and m.group(5) in usage:
        h, mn, sec, ms = map(int, m.groups()[:4])
        print(((h * 60 + mn) * 60 + sec) * 1000 + ms, usage[m.group(5)])
EOF
}

# ---------------------------------------------------------------------------------------------------------------------------------
step "0. Préparation de l'émulateur"
adb wait-for-device
until [ "$(a getprop sys.boot_completed | tr -d '\r')" = "1" ]; do sleep 2; done
SDK=$(a getprop ro.build.version.sdk | tr -d '\r')
say "Android API $SDK, $(a getprop ro.product.model | tr -d '\r')"
read -r W H <<<"$(a wm size | tr -d '\r' | tail -1| sed -E 's/.*: ([0-9]+)x([0-9]+).*/\1 \2/')"
say "Écran ${W}x${H}"
a settings put system screen_off_timeout 1800000
a settings put secure lock_screen_show_notifications 1
a settings put secure lock_screen_allow_private_notifications 1
a settings put global heads_up_notifications_enabled 1
a svc power stayon false
a settings put global hide_error_dialogs 1 # pas de fenêtre « ne répond pas » qui masque l'écran (les plantages restent dans logcat)
a input keyevent 82
adb install -r "$APK" >"$OUT/install.txt" 2>&1 && pass "APK installé" || { fail "installation de l'APK : $(tail -2 "$OUT/install.txt")"; exit 1; }
a pm grant "$PKG" android.permission.POST_NOTIFICATIONS && say "autorisation de notifier accordée"
APP_UID=$(a pm list packages -U "$PKG" | tr -d '\r' | sed -n "s/^package:$PKG uid:\([0-9]*\).*/\1/p" | head -1)
# Mode silencieux. Android le refuse à une app (ici le shell) qui n'a pas l'autorisation « Ne pas déranger » : on la donne d'abord.
ringer() { a dumpsys audio | tr -d '\r' | grep -A4 -m1 'Ringer mode' | tr -s ' ' | tr '\n' ' '; }
muted() { ringer | grep -qE 'internal\) = (SILENT|VIBRATE)|zen mode: ?ZEN_MODE_(IMPORTANT|ALARMS)'; }
{
  a cmd notification allow_dnd com.android.shell
  a cmd audio set-ringer-mode SILENT
  a cmd media_session volume --stream 2 --set 0
  sleep 1
  echo "après volume de sonnerie à 0 : $(ringer)"
  if ! muted; then
    a cmd notification set_dnd priority
    sleep 1
    echo "après Ne pas déranger : $(ringer)"
  fi
} >"$OUT/silent.txt" 2>&1
say "   uid de l'app : ${APP_UID:-?} ; sonnerie : $(ringer)"
if muted; then pass "sonnerie et notifications coupées (silencieux, vibreur ou Ne pas déranger) pour tout le test"; else warn "mode silencieux non appliqué par l'émulateur (voir silent.txt)"; fi
a logcat -c

step "1. Lancement et « GO »"
a monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
for _ in $(seq 1 45); do
  if find_center_button; then break; fi
  sleep 2
done
if [ -z "${GO_X:-}" ]; then
  shot launch-failed
  fail "l'app n'affiche pas le bouton GO (voir launch-failed.png)"
  a logcat -d >"$OUT/logcat.txt" 2>&1
  exit 1
fi
pass "l'app est lancée, bouton GO trouvé ($GO_X,$GO_Y)"
read -r BAR2_X BAR2_Y _ <<<"$(bounds "$OUT/app.xml" content-desc "Aller à : série 2")"
sleep 2
shot 01-avant-go
T_GO=$(now_ms)
a input tap "$GO_X" "$GO_Y"
sleep 5
shot 02-apres-go

step "2. Compte à rebours persistant juste après GO"
notifs after-go
assert_notif "$OUT/after-go.txt" 4242 "compte à rebours : chronomètre à rebours, silencieux, canal dédié" \
  "channel=set-live" "android.showChronometer=Boolean (true)" "android.chronometerCountDown=Boolean (true)" "Série 1 sur 4"
BLOCK=$(notif_block "$OUT/after-go.txt" 4242)
say "   extras de la notification : $(grep -E 'android\.(title|text|showChronometer|chronometerCountDown|showWhen|requestPromotedOngoing)|when=|usesChronometer|chronometer' <<<"$BLOCK" | tr -s ' ' | tr '\n' ';' | cut -c1-400)"
say "   importance : $(grep -o 'importance=[0-9]*' <<<"$BLOCK" | head -1) ; flags : $(grep -o 'flags=0x[0-9a-f]*' <<<"$BLOCK" | head -1) ; visibilité : $(grep -o 'vis=[A-Z]*' <<<"$BLOCK" | head -1)"
FL=$(grep -o 'flags=0x[0-9a-f]*' <<<"$BLOCK" | head -1 | cut -d= -f2)
if [ -n "$FL" ] && [ $((FL & 2)) -ne 0 ]; then pass "notification persistante (drapeau ONGOING, flags=$FL)"; else warn "drapeau ONGOING absent (flags=${FL:-?})"; fi
service_state >"$OUT/services-after-go.txt"
if grep -q "TimerService" "$OUT/services-after-go.txt" && grep -q "isForeground=true" "$OUT/services-after-go.txt"; then
  pass "le service TimerService tourne au premier plan"
else
  fail "TimerService n'est pas au premier plan (voir services-after-go.txt)"
fi
a dumpsys alarm >"$OUT/alarm-after-go.txt" 2>&1
[ "$(alarm_state)" -ge 1 ] && pass "la minuterie de fin (EndReceiver) est programmée dans AlarmManager" || fail "aucune minuterie EndReceiver dans dumpsys alarm"
grep -q "alarm_clock\|AlarmClockInfo" <(a dumpsys alarm 2>/dev/null | grep -B2 -A6 "EndReceiver") && fail "la minuterie de fin est une « alarme de réveil » (setAlarmClock) : refusé" || pass "la minuterie de fin n'est pas une alarme de réveil"

step "3. Volet de notifications (on tire depuis le haut de l'écran)"
a cmd statusbar expand-notifications
sleep 2
shot 03-volet
ui_system shade
ui_texts "$OUT/shade.xml" | tee -a "$OUT/summary.txt"
if ui_has "$OUT/shade.xml" "Série 1 sur 4" >/dev/null; then pass "le titre « Série 1 sur 4 » est visible dans le volet"; elif ui_has "$OUT/shade.xml" '.' >/dev/null; then fail "le compte à rebours n'est pas visible dans le volet (voir 03-volet.png)"
else warn "l'export uiautomator ne contient que l'app (le volet est ouvert sur la capture 03-volet.png, qui fait foi) : titre non vérifié par texte"; fi
if T=$(ui_has "$OUT/shade.xml" '^[0-9]{1,2}:[0-9]{2}$'); then
  pass "un chronomètre (mm:ss) défile dans le volet : $T"
else
  warn "chronomètre mm:ss non repéré dans l'arbre du volet (voir 03-volet.png)"
fi
a cmd statusbar collapse
sleep 1

step "4. L'utilisateur est sur un autre écran (accueil)"
a input keyevent 3
sleep 3
shot 04-accueil
notifs on-home
assert_notif "$OUT/on-home.txt" 4242 "le compte à rebours reste quand l'app est en arrière-plan" "channel=set-live"

step "5. Téléphone verrouillé (code PIN), on rallume juste l'écran"
a locksettings set-pin "$PIN" >"$OUT/pin.txt" 2>&1 && say "code PIN posé" || warn "impossible de poser un code PIN : $(cat "$OUT/pin.txt")"
a input keyevent 223 # veille
sleep 3
say "   écran : $(a dumpsys power | grep -o 'mWakefulness=[A-Za-z]*' | head -1)"
wake_screen
sleep 3
shot 05-ecran-verrouille
KG=$(a dumpsys window 2>/dev/null | grep -Eo 'mShowingLockscreen=[a-z]+|isKeyguardShowing=[a-z]+|mKeyguardShowing=[a-z]+' | head -2 | tr '\n' ' ')
say "   écran de verrouillage : $KG"
UI_TRIES=1 ui_system lock # le décompte tourne : pas le temps d'insister
ui_texts "$OUT/lock.xml" | tee -a "$OUT/summary.txt"
if ui_has "$OUT/lock.xml" "Série 1 sur 4" >/dev/null; then
  pass "le titre « Série 1 sur 4 » est visible sur l'écran verrouillé"
elif ! ui_has "$OUT/lock.xml" '.' >/dev/null; then
  warn "écran verrouillé non exporté par uiautomator : la capture 05-ecran-verrouille.png fait foi"
else
  fail "le compte à rebours n'est pas visible sur l'écran verrouillé (voir 05-ecran-verrouille.png et lock.xml)"
fi
if T=$(ui_has "$OUT/lock.xml" '^[0-9]{1,2}:[0-9]{2}$'); then
  pass "un chronomètre (mm:ss) est visible sur l'écran verrouillé : $T"
else
  warn "chronomètre mm:ss non repéré sur l'écran verrouillé (voir 05-ecran-verrouille.png)"
fi

step "6. Écran éteint, verrouillé, Doze forcé : la notification de fin arrive à 00:00"
a input keyevent 223
sleep 2
a dumpsys battery unplug >/dev/null 2>&1
a dumpsys deviceidle enable deep >/dev/null 2>&1
a dumpsys deviceidle force-idle >"$OUT/doze.txt" 2>&1
say "   Doze profond : $(a dumpsys deviceidle get deep 2>&1 | tr -d '\r')"
END_MS=$((T_GO + 90000))
WAIT_S=$(((END_MS + 12000 - $(now_ms)) / 1000))
[ "$WAIT_S" -lt 1 ] && WAIT_S=1
say "   attente de ${WAIT_S} s (fin prévue à 90 s après GO)…"
sleep "$WAIT_S"
a dumpsys deviceidle unforce >/dev/null 2>&1
a dumpsys battery reset >/dev/null 2>&1
wake_screen
sleep 3
shot 06-ecran-verrouille-apres-fin
notifs after-end
assert_notif "$OUT/after-end.txt" 4243 "notification de fin de série (bandeau, son, vibration)" \
  "channel=set-end-beep" "Série 1 sur 4 terminée"
BLOCK=$(notif_block "$OUT/after-end.txt" 4243)
say "   importance : $(grep -o 'importance=[0-9]*' <<<"$BLOCK" | head -1) ; catégorie : $(grep -o 'category=[a-z_]*' <<<"$BLOCK" | head -1)"
grep -q "category=alarm" <<<"$BLOCK" && fail "la notification de fin a la catégorie « alarme » : refusé" || pass "la notification de fin n'est pas de catégorie « alarme » (notification ordinaire)"
IMP=$(grep -o 'importance=[0-9]*' <<<"$BLOCK" | head -1 | cut -d= -f2)
[ "${IMP:-0}" -ge 4 ] && pass "importance ≥ 4 : bandeau et son" || fail "importance trop basse pour un bandeau (${IMP:-?})"
if a dumpsys notification --noredact | grep -E "mSoundNotificationKey|mVibrateNotificationKey" | grep -q "$PKG|4243"; then
  pass "le système a joué le son / la vibration de la notification de fin"
else
  warn "son / vibration de la notification de fin non confirmés par dumpsys (mSoundNotificationKey)"
fi
say "   sonnerie à cet instant : $(ringer)"
beeps after-end >"$OUT/beeps-after-end.txt"
say "   sons de l'app : $(awk '{print $2}' "$OUT/beeps-after-end.txt" | sort | uniq -c | tr -s ' ' | tr '\n' ';')"
if [ "$(grep -c USAGE_ALARM "$OUT/beeps-after-end.txt")" -ge 2 ]; then
  pass "écran éteint : le bip de fin est parti (canal alarme, que le mode silencieux ne coupe pas)"
  if grep -A2 -- '- STREAM_ALARM:' "$OUT/after-end-audio.txt" | grep -q 'Muted: false'; then pass "le canal alarme n'est pas coupé par le mode silencieux"; else fail "le canal alarme est coupé"; fi
else
  fail "le bip de fin n'est pas parti (voir after-end-audio.txt)"
fi
assert_no_notif "$OUT/after-end.txt" 4242 "le compte à rebours a disparu à la fin de la série"
service_state >"$OUT/services-after-end.txt"
if grep -q "TimerService" "$OUT/services-after-end.txt"; then fail "TimerService tourne encore après la fin"; else pass "TimerService est arrêté après la fin"; fi
ui_system lock-end
ui_has "$OUT/lock-end.xml" "Série 1 sur 4 terminée" >/dev/null && pass "la notification de fin est lisible sur l'écran verrouillé" || warn "texte de fin non repéré sur l'écran verrouillé (voir 06-ecran-verrouille-apres-fin.png)"

step "7. Retour dans l'app"
unlock
a cmd statusbar collapse >/dev/null 2>&1
a am start -n "$PKG/.MainActivity" >/dev/null 2>&1
sleep 3
shot 07-app-apres-fin
ui app-after-end
ui_texts "$OUT/app-after-end.xml" "$PKG" | tee -a "$OUT/summary.txt"
say "   fenêtre au premier plan : $(a dumpsys window 2>/dev/null | grep -m1 -E 'mCurrentFocus' | tr -d '\r')"
grep -q "Série 2 sur 4" "$OUT/app-after-end.xml" 2>/dev/null && pass "l'app affiche « Série 2 sur 4 » (la série terminée est comptée)" || warn "« Série 2 sur 4 » non repéré (voir 07-app-apres-fin.png)"

step "8. Arrêt par appui sur le chrono"
tap_center # GO
sleep 4
notifs run2
assert_notif "$OUT/run2.txt" 4242 "nouveau GO : compte à rebours de nouveau là" "channel=set-live"
assert_no_notif "$OUT/run2.txt" 4243 "le nouveau GO retire la notification de fin précédente"
tap_center # terminer
sleep 3
notifs stopped
assert_no_notif "$OUT/stopped.txt" 4242 "arrêt : le compte à rebours disparaît"
assert_no_notif "$OUT/stopped.txt" 4243 "arrêt : pas de notification de fin"
a dumpsys alarm >"$OUT/alarm-after-stop.txt" 2>&1
say "   minuteries EndReceiver en attente : $(alarm_state)"
[ "$(alarm_state)" -eq 0 ] && pass "arrêt : la minuterie de fin est annulée" || fail "arrêt : la minuterie EndReceiver est toujours programmée"
service_state | grep -q "TimerService" && fail "arrêt : TimerService tourne encore" || pass "arrêt : TimerService arrêté"

step "9. Fin de série avec l'app au premier plan (on avance l'horloge à 99 % en touchant le cercle)"
tap_center # GO (série 3)
sleep 3
find_center_button
SIZE=$((GO_W * 100 / 78))
TAP_X=$((GO_X - SIZE * 3 / 100))
TAP_Y=$((GO_Y - SIZE * 45 / 100))
say "   cercle ≈ ${SIZE}px, appui à ($TAP_X,$TAP_Y)"
shot 09a-avant-appui-cercle
a input tap "$TAP_X" "$TAP_Y"
sleep 3
shot 09-fin-au-premier-plan
ui after-ring
ui_texts "$OUT/after-ring.xml" "$PKG" | tee -a "$OUT/summary.txt"
say "   fenêtre au premier plan : $(a dumpsys window 2>/dev/null | grep -m1 -E 'mCurrentFocus' | tr -d '\r')"
notifs foreground-end
assert_notif "$OUT/foreground-end.txt" 4243 "fin au premier plan : la notification de fin s'affiche aussi" "channel=set-end" "Série 3 sur 4 terminée"
assert_no_notif "$OUT/foreground-end.txt" 4242 "fin au premier plan : le compte à rebours a disparu"

step "10. L'utilisateur balaie le compte à rebours : il est republié (information)"
tap_center # GO (série 4)
sleep 4
a cmd statusbar expand-notifications
sleep 2
if UI_TRIES=1 ui_system shade2 && out=$(bounds "$OUT/shade2.xml" text "Série 4 sur 4" com.android.systemui); then
  read -r RX RY RW _ <<<"$out"
  a input swipe $((RX + RW / 3)) "$RY" $((RX - RW)) "$RY" 200
  sleep 3
  notifs swiped
  if [ -n "$(notif_block "$OUT/swiped.txt" 4242)" ]; then pass "après un balayage, le compte à rebours est toujours (ou de nouveau) dans la barre"; else warn "après un balayage, le compte à rebours a disparu (voir swiped.txt)"; fi
else
  warn "ligne du compte à rebours introuvable dans le volet pour le balayage (voir shade2.xml)"
fi
a cmd statusbar collapse >/dev/null 2>&1
a am start -n "$PKG/.MainActivity" >/dev/null 2>&1
sleep 2

step "11. Appui sur une barre, puis Tabata hors de l'app"
a input tap "$BAR2_X" "$BAR2_Y" # quel que soit l'état du chrono, on revient à la série 2, à l'arrêt
sleep 1
tap_center # GO
sleep 3
a input tap "$BAR2_X" "$BAR2_Y" # en plein décompte
sleep 2
ui bar
notifs bar
if grep -q "Série 2 sur 4" "$OUT/bar.xml" && grep -q "Go, lancer le chrono" "$OUT/bar.xml"; then pass "appui sur la 2e barre en plein décompte : « Série 2 sur 4 », en attente de GO"; else fail "appui sur la 2e barre sans effet (voir bar.xml)"; fi
assert_no_notif "$OUT/bar.txt" 4242 "… et le décompte a quitté la barre de notifications"
tap_desc "choisir un autre chrono"
sleep 1
shot 11-menu
tap_desc "Tabata"
sleep 1
shot 11-tabata
unset GO_X # autre écran
find_center_button || fail "bouton GO du Tabata introuvable"
GO_MS=$(now_ms)
tap_center # GO : 10 s de mise en place, 20 s d'effort, 10 s de repos…
sleep 2
a input keyevent 3   # on quitte l'app
a input keyevent 223 # écran éteint
sleep 1
a dumpsys battery unplug >/dev/null 2>&1
a dumpsys deviceidle force-idle >>"$OUT/doze.txt" 2>&1
# Le journal audio d'Android ne garde qu'une douzaine de sons : on le relève trois fois en route.
until_s() { local left=$((GO_MS + $1 * 1000 - $(now_ms))); [ "$left" -gt 0 ] && sleep "$((left / 1000)).$(printf %03d $((left % 1000)))"; }
for at in 14 33 44; do
  until_s "$at"
  beeps "tabata-$at"
done | sort -n -u | awk -v start="$(a date +%H:%M:%S.%3N | tr -d '\r' | awk -F'[:.]' '{print (($1*60+$2)*60+$3)*1000+$4}')" -v now="$(now_ms)" -v go="$GO_MS" '$1 >= start - (now - go) - 1500' >"$OUT/beeps-tabata.txt"
notifs tabata
a dumpsys deviceidle unforce >/dev/null 2>&1
a dumpsys battery reset >/dev/null 2>&1
# attendu après GO : 7 8 9 (3-2-1) 10 (effort) 27 28 29 30 (repos) 37 38 39 40 (effort)
python3 - "$OUT/beeps-tabata.txt" >"$OUT/tabata-horaires.txt" <<'EOF'
import sys
times = [int(line.split()[0]) for line in open(sys.argv[1])]
want = [7, 8, 9, 10, 27, 28, 29, 30, 37, 38, 39, 40]
print("   sons relevés :", len(times), "(13 attendus au moins)")
if len(times) < 13:
    sys.exit(1)
late = [round((t - times[0]) / 1000 - w, 2) for t, w in zip(times[1:13], want)]  # le premier est le bip de GO
print("   écart de chaque bip avec l'heure attendue (s) :", late)
sys.exit(0 if all(abs(x) < 0.5 for x in late) else 1)
EOF
ON_TIME=$?
tee -a "$OUT/summary.txt" <"$OUT/tabata-horaires.txt"
if [ "$ON_TIME" = 0 ]; then
  pass "Tabata, app quittée, écran éteint, silencieux : chaque bip est parti à l'heure"
else
  fail "Tabata hors de l'app : bips manquants ou en retard (voir beeps-tabata.txt)"
fi
assert_notif "$OUT/tabata.txt" 4242 "Tabata : la barre de notifications suit les étapes" "channel=set-live" "Tour 2 sur 8"
unlock
a am start -n "$PKG/.MainActivity" >/dev/null 2>&1
sleep 2
shot 11-tabata-retour
tap_center # pause : l'écran devient immobile, on peut le lire
sleep 2
ui tabata-back
if grep -q "En pause" "$OUT/tabata-back.xml" && grep -q "Tour [234] sur 8" "$OUT/tabata-back.xml"; then pass "l'app rouverte est au bon tour, et l'appui met en pause"; else fail "l'app rouverte n'est pas au bon tour (voir 11-tabata-retour.png)"; fi
notifs tabata-paused
assert_no_notif "$OUT/tabata-paused.txt" 4242 "pause : plus rien dans la barre"
# GO puis arrêt immédiat, plusieurs fois : Android fait planter une app qui arrête son service avant qu'il ait démarré
if find_center_button; then for _ in 1 2 3 4 5 6; do a input tap "$GO_X" "$GO_Y"; sleep 0.3; done; fi
sleep 2

step "12. Plantages"
a logcat -d >"$OUT/logcat.txt" 2>&1
a logcat -d -b crash >"$OUT/logcat-crash.txt" 2>&1
grep -iE "binkam|livetimer|TimerService|EndReceiver|ForegroundService" "$OUT/logcat.txt" >"$OUT/logcat-binkam.txt" 2>/dev/null
if grep -q "FATAL EXCEPTION" "$OUT/logcat.txt" && grep -A3 "FATAL EXCEPTION" "$OUT/logcat.txt" | grep -q "$PKG"; then
  fail "plantage de l'app (voir logcat.txt)"
  grep -A12 "FATAL EXCEPTION" "$OUT/logcat.txt" | head -30 | tee -a "$OUT/summary.txt"
else
  pass "aucun plantage de l'app"
fi
if grep -qiE "ForegroundServiceDidNotStartInTime|ForegroundServiceStartNotAllowed|MissingForegroundServiceType|Bad notification" "$OUT/logcat.txt"; then
  fail "erreur de service / notification dans logcat"
  grep -iE "ForegroundServiceDidNotStartInTime|ForegroundServiceStartNotAllowed|MissingForegroundServiceType|Bad notification" "$OUT/logcat.txt" | head -10 | tee -a "$OUT/summary.txt"
else
  pass "aucune erreur de service au premier plan ni de notification invalide"
fi

say ""
say "Résultat : $FAILS échec(s), $WARNS avertissement(s)."
[ "$FAILS" = 0 ]
