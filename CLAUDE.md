# set-timer-app — mémoire du projet

Ce fichier est lu automatiquement par Claude Code à chaque session : le tenir à jour à chaque décision ou étape terminée.

## But
Chronos d'entraînement pour la salle de sport (séries, Tabata, EMOM…). Nom affiché : **« Binkām »** (décidé par l'utilisateur ; dépôt / slug Expo : `set-timer-app`, identifiant `com.binkam.app`, schéma `binkam`). Solo, hors ligne, sans compte, Android + iPhone (+ PWA).
Application « sœur » d'Alam (`leroy-jg/multi-level-progress-app`) : même famille de marque, même pile technique.

## L'app (1.5.0)
Un même écran pour **dix chronos**, choisis dans un **menu déroulant** en haut à gauche (demande utilisateur : « chaque écran est un nouveau type de chrono ») : Séries (le principal), Tabata, Tabata avancé, Fractionné, EMOM, AMRAP, For Time, Pyramide, Boxe, Chronomètre.
De haut en bas : nom de l'écran (menu) + chrono qui tourne ailleurs s'il y en a un, **réglages**, **cadran**, **trois boutons** Son / Notifs / Écran (sous le cercle, à bascule, mémorisés `st:prefs:v1`, tous activés par défaut), **compteur**, **barres**.
Pas de texte d'aide, pas de boutons Démarrer / Pause (demande explicite).

1. **Réglages** : une case par réglage (valeur au-dessus, touches − / + dessous, maintenues = répétition, arrondies au pas : 00:01 + 5 s = 00:05). Saisie au clavier **chiffre après chiffre, comme un micro-ondes** (demande utilisateur) : 0 1 3 0 donne 01:30, chaque chiffre
   entre à droite, au-delà de 4 les plus anciens sortent, secondes > 59 reportées, le premier chiffre tapé remplace l'ancienne valeur (`Fields.tsx` : champ invisible posé sur l'affichage ; `src/domain/timeEntry.ts`).
   Modifiables **à tout moment** : en changer un remet ce chrono à zéro ; une valeur identique ne remet rien à zéro (quitter un champ sans le changer ne doit pas tuer le décompte).
   **« GO » pendant qu'un champ a le focus** : la saisie est enregistrée d'abord et c'est elle qui part (`pendingEdit.ts` ; `storeRef` est à jour tout de suite).
2. **Cadran** : anneau + **eau** qui baisse (elle monte pour un chrono qui monte) ; « **GO** » à l'arrêt, puis le temps ; au-dessus ce qui se passe (Effort, Repos, Mise en place, En pause), en dessous « Série 2 sur 4 ».
   - **Séries** : chaque série attend son « GO » ; un appui pendant le décompte la **termine et la compte**. **Pas de pause** (décision utilisateur). Entre deux séries le chrono reste à 00:00.
   - **Les autres** s'enchaînent seuls : « GO » → 10 s de mise en place (réglable dans Tabata avancé) → étapes ; un appui = **pause / reprise**. Bouton « recommencer » dans le coin bas droit du cadran quand c'est en pause ou placé plus loin que le début ; « tour » dans le coin bas gauche (Chronomètre).
   - **Fractionné** (demande utilisateur, 1.5.0 ; course) : échauffement → fractions rapide / récup, en une ou plusieurs séries → retour au calme. « GO » lance l'échauffement tout de suite ; **appuyer sur la barre 1 le saute** ; « recommencer » y revient.
     Échauffement et retour au calme sont hors des barres (`step` -1 et `stepCount`). « Entre séries » n'apparaît qu'à partir de deux séries (`Field.when`).
   - **Glisser sur l'anneau** (Séries seulement) déplace l'horloge : point touché = part **écoulée** (2 min → un quart du cercle = 1:30), jamais moins de 1 s restante (`seek`, `angleFraction`, `unwrapFraction`).
3. **Barres** en bas, toute la largeur, une par série / tour, blanches quand c'est fait, celle en cours se remplit. **Appuyer sur une barre y va directement** (demande utilisateur) : chrono remis à zéro, « Série 2 sur 4 », en attente du « GO » (`jumpTo`).
   Zone touchable de 48 px de haut. Tabata avancé : une rangée pour les blocs, une pour les tours. Pyramide : hauteur des barres = durée de l'effort.
4. **Compteur** − / + / remise à zéro (demande utilisateur), un par écran, 0 à 999, indépendant du chrono.
5. **Un seul chrono tourne à la fois**. Changer d'écran n'arrête rien (il continue, visible en haut à droite et dans le menu) ; « GO » sur un autre écran arrête le premier (en pause, ou au début de la série en cours pour Séries). Au lancement, l'écran du chrono qui tourne s'ouvre.

### Son : « je veux l'entendre même en silencieux, même hors de l'app » (demande utilisateur, 1.4.0)
- **Cause de l'ancien silence** : `playsInSilentMode: false` → `expo-audio` se coupait dès que la sonnerie n'était pas normale ; hors de l'app, seule la notification sonnait, et elle suit le mode silencieux.
- **Android : c'est le téléphone qui joue les bips** (`Beeper.kt`, fichiers `res/raw/binkam_*.wav`), pas l'app. Canal choisi à chaque bip : **médias** si des écouteurs / une enceinte sont branchés et que leur volume n'est pas nul (bip dans les écouteurs, la musique baisse un instant) ;
  sinon **alarme** (`USAGE_ALARM`, volume des *alarmes* du téléphone), le seul que le mode silencieux laisse passer. Passe aussi le mode Ne pas déranger s'il autorise les alarmes (réglage Android par défaut) ; rien ne passe le « silence total ».
- **Ceci remplace en partie une ancienne décision** (« jamais `USAGE_ALARM` ») : elle ne vaut plus que pour la **notification**, qui reste ordinaire : jamais `setAlarmClock` (icône d'alarme), jamais `CATEGORY_ALARM` (gardé par `src/notifications.test.ts`).
- **Jamais deux sons à la fois** : « Son » actif → la notification de fin va dans le canal `set-end-beep` (bandeau + vibration, muette) ; « Son » coupé → canal `set-end` (son de notification du téléphone). Exception : app et service tués → les deux, par sécurité (Android 17 peut couper le son d'une app sans service).
- « Notifs » coupé mais « Son » actif : Android impose quand même une ligne pour que l'app puisse sonner en arrière-plan → canal discret `set-run` (importance LOW).
- Signaux (`Cue`) : `tick` (3-2-1, pas sur les étapes ≤ 4 s), `go`, `rest`, `warn` (Boxe, 10 s avant la fin), `end` (fin d'une série), `final`. Séries n'a pas de 3-2-1. Notes dans `src/domain/cues.json` (une seule source) → `node scripts/make-sounds.mjs` écrit les WAV pour l'app **et** pour Android ; le navigateur les synthétise.
- iPhone : bips dans l'app même avec le bouton silencieux (`playsInSilentMode: true`) ; hors de l'app, seulement des notifications programmées, qui suivent le mode silencieux (Apple réserve le contournement aux « alertes critiques »). Web : bips tant que la page tourne.

### La séance est confiée au téléphone (Android, module natif `modules/live-timer`)
- Au « GO » (et à chaque geste qui change la suite, 200 ms plus tard), `src/domain/session.ts` calcule **tous les signaux à venir** jusqu'à la fin et `src/session.ts` les envoie en JSON à `LiveTimer.start`. Ensuite aucun JS n'est nécessaire.
  `Session.kt` lit ce JSON : **garder les mêmes noms des deux côtés**. En mémoire seulement (`Session.current`, fil principal).
- `TimerService` (service au premier plan, `specialUse`) : ligne persistante dont le temps est animé par le système (`setUsesChronometer`, à rebours ou non), et joue chaque signal à l'heure. Écran éteint, il garde le processeur éveillé (`PARTIAL_WAKE_LOCK`) **jusqu'à la fin de la séance seulement**, et pas pour une série seule.
- **Minuterie de fin** exacte (`AlarmManager`, `setExactAndAllowWhileIdle`) : réveille le téléphone à 00:00 (`EndReceiver`) ; si l'app a été tuée, c'est elle qui annonce la fin. Seule la fin est couverte dans ce cas, pas les bips intermédiaires.
- **Un seul responsable** : si `startNative` renvoie true, l'app ne joue et ne vibre rien d'elle-même pour ce qui arrive tout seul (elle ne joue que le son d'un appui). Sinon (`src/session.ts`) : minuteries JS + notifications programmées d'`expo-notifications` (60 au plus).
- **À 00:00 naturel on n'annule rien** : `disarmSession` n'est appelé que par un geste (course avec le signal de fin). L'effet qui confie la séance dépend d'`epoch` (incrémenté par les gestes), pas de l'étape en cours.
- **Piège** : Android fait planter une app qui arrête un service avant son `startForeground` → toujours passer par `TimerService.launch` / `end` (compteur `starting`).
- **Piège** : avec `shouldPlaySound: false`, `expo-notifications` rend la notification *silencieuse* (ni bandeau ni vibration) → réservé aux changements d'étape quand l'app est ouverte.
- **`dismissAllNotificationsAsync` est interdit** : sur Android il effacerait aussi la ligne du chrono.
- Ids 4242 (chrono) / 4243 (fin). Balayée, la ligne revient tant que ça tourne (`LiveDismissReceiver`). Si Android refuse le service : ligne simple, la minuterie de fin reste armée.
- **Autorisations demandées** : notifications (au premier GO) et « rester actif en arrière-plan » (exemption d'économie de batterie, une ligne cliquable sous les boutons, masquée jusqu'au prochain lancement une fois touchée).
  Permissions : toutes sans accès à Internet, liste blanche dans le workflow APK. `SCHEDULE_EXACT_ALARM` / `USE_EXACT_ALARM` nécessaires pour l'exactitude.
- **Montres connectées (demande utilisateur)** : pas de Bluetooth propre à l'app. Android relaie les notifications ordinaires vers la montre (`setLocalOnly(false)`, jamais « locale ») ; côté utilisateur, autoriser « Binkām » dans l'app de la montre. **Jamais testé sur une montre.**
- Idée non faite : boutons « Pause / GO » dans la notification (il faudrait piloter l'état du chrono depuis le natif).

### Robustesse et légèreté (demandes explicites : jamais d'arrêt, jamais de chrono qui saute à 0)
- Le temps se calcule depuis l'heure de début de l'étape (`startAt`), jamais en comptant des tops ; l'étape suivante part de l'heure exacte de fin (aucune dérive) ; une app endormie rattrape plusieurs étapes d'un coup (`advance`).
- Tout est enregistré à chaque changement (`st:store:v2`), validé strictement à la relecture (`sanitizeRun`, `restoreStore`). `st:config:v1` (≤ 1.3.0) est repris dans Séries.
- `ErrorBoundary` dans `app/_layout.tsx`. Tous les appels système sont dans des `try/catch`.
- Seuls les composants qui affichent l'heure se redessinent, une fois par seconde (`useClock`) ; l'anneau se redessine seul (≈ un demi-degré par image) ; l'eau par le pilote natif. 3 graisses de police. APK : ARM seulement, modules GIF / WebP animé et inspecteur réseau désactivés.
  Non fait volontairement : R8 / `minifyEnabled` (risque de crash au lancement impossible à tester sans téléphone).
- Web / PWA : pas de programmation possible. **Pour des sons et notifications fiables : l'APK Android.**

## Charte graphique
- Refonte 1.4.0 (demande utilisateur : « dé-AI-slopifie ») : **retirés** les halos dégradés animés, la lueur de l'anneau, les bulles, les pastilles dorées, les cadres arrondis à contour. **Ne pas les remettre.** Fond uni, à plat, sans ombre ni dégradé ; touches pleines à angles de 8 px.
- Chiffres en **Barlow Condensed** (étroits et gras : bien plus grands à largeur égale, lisibles téléphone posé par terre), `tabular-nums` ; textes en **Raleway** (famille Alam), 600 et 700.
- La couleur du cadran **dit ce qui se passe** (`TONES` dans `src/brand.ts`) : neutre à l'arrêt et dans Séries / Chronomètre (bleu ciel), mauve-gris pour la mise en place, rouge-orangé pour l'effort, bleu pour le repos, vert à la fin. Contrastes vérifiés par `brand.test.ts`.
- L'accent (or en sombre, violet en clair) ne sert qu'à l'écran courant du menu et au champ en cours de saisie.
- Famille Alam inchangée : or `#C9A227` / `#E8A317`, succès, erreur, crème `#F4EBD9`, noir chaud `#1C1A17`. Propre à cette app : fond de marque (`ground`) **`#5C2E8A`** (violet « prune »), fond sombre **`#29143D`**, secondaire ciel `#5B8FC7`.
- Règle de la famille : le fond de marque doit avoir une teinte entre 210° et 350° et passer `checkPalette` (`src/brand.ts`).
  Changer de couleur ⇒ `PALETTE`, `app.json` (splash, icône adaptative), `public/index.html` + `manifest.webmanifest`, `PRIMARY` de `scripts/make-icons.mjs` puis relancer le script.
- Thème clair / sombre **automatique** (suit le téléphone). Barres « faites » : blanches en sombre, couleur de marque en clair.
- Textes de l'app : courts, factuels, sans exclamation ni tutoiement / vouvoiement.

## Architecture
- `src/domain/timer.ts` : **moteur unique** — un programme (`Plan` : suite d'étapes) + un état (`Run`), l'heure passée en paramètre ; signaux à venir (`signals`). `modes.ts` : les dix chronos (réglages → programme) ; **ajouter un chrono = ajouter une entrée dans `MODES`**.
  `store.ts` : état de toute l'app (écran, réglages, états, compteurs, tours) ; `messages.ts` : textes ; `session.ts` : séance confiée au téléphone ; `timeEntry.ts`, `prefs.ts`.
- `src/ui/useTimers.ts` : gestes, passage d'étape, écran allumé, enregistrement. `src/session.ts` : qui prévient (téléphone ou app). `src/ui/sound(.web).ts`, `src/notifications(.web).ts`, `src/liveTimer(.web).ts`.
- Composants (`src/ui`) : `Menu` (en-tête + menu), `Fields`, `Dial` (textes et coins) → `Ring` (anneau, geste `PanResponder`, centre mesuré à l'avance) → `Water`, `Toggles`, `Counter`, `Bars`, `Laps`, `Key` (touche), `icons`. `app/index.tsx` : mise en page (le cadran prend la hauteur que les autres laissent).
- `modules/live-timer/` : module natif Android local (lié tout seul, pas de `package.json`). Compilé seulement par les workflows (pas de SDK Android dans le cloud : `dl.google.com` refusé).
- Web : `public/` (manifest, `sw.js` hors ligne + clic de notification, icônes), CSP `connect-src 'none'`. Icônes : `node scripts/make-icons.mjs`.

## Distribution
- PWA sur GitHub Pages : `.github/workflows/pages.yml` (sur push `main`) ; Pages est activé (Source : GitHub Actions) et le déploiement de la 1.2.1 a réussi (run 36851186626). Adresse attendue : `https://leroy-jg.github.io/set-timer-app/` (non ouverte depuis le cloud, proxy).
- APK Android : `.github/workflows/android-apk.yml` (à la main ou tag `v*`) → artefact `Binkam-apk` (`Binkam.apk`). Contrôles : manifeste (INTERNET retiré, `allowBackup=false`) puis APK final (`aapt2`,
  **liste blanche de permissions** : POST_NOTIFICATIONS, VIBRATE, RECEIVE_BOOT_COMPLETED, WAKE_LOCK, ACCESS_NETWORK_STATE, MODIFY_AUDIO_SETTINGS (expo-audio), SCHEDULE_EXACT_ALARM, USE_EXACT_ALARM, FOREGROUND_SERVICE, FOREGROUND_SERVICE_SPECIAL_USE, REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, POST_PROMOTED_NOTIFICATIONS). Signé avec la clé de debug publique
  du modèle Expo sauf si les 4 secrets `ANDROID_*` existent (`scripts/sign-release.py`). Livrer : incrémenter `version` ET `android.versionCode`, puis lancer le workflow avec `publier` coché (accord de l'utilisateur : « c'est à toi de faire en sorte que ça marche ») :
  `gh api -X POST repos/leroy-jg/set-timer-app/actions/workflows/android-apk.yml/dispatches -f ref=BRANCHE -F 'inputs[publier]=true'` → il construit l'APK et publie la release `vX.Y.Z` (≈ 15 min). Une session cloud ne peut pas pousser de tag elle-même (403). **Ne pas renvoyer l'utilisateur vers GitHub** : vérifier le lien, puis le lui donner.
  **Lien à donner à l'utilisateur** (demande explicite : le téléchargement doit se lancer au clic) : `https://github.com/Leroy-JG/set-timer-app/releases/latest/download/Binkam.apk` (toujours la dernière version ; dépôt public, sans connexion). Jamais la page d'un run (« Artifacts » : connexion obligatoire, .zip).

## Avancement
- [x] Projet créé (Expo 57, TypeScript strict, expo-router, Vitest), écran unique, palette, icône, PWA
- [x] Testé dans Chromium (parcours complet : réglage, décompte, pause, séries, fin, recommencer, persistance, aucune requête externe)
- [x] v1.1.0 : notifications de fin de série, Binkām, halos, déplacer l'horloge sur le cercle, appui sur le chrono, persistance du chrono, ErrorBoundary. 27 tests unitaires ;
      parcours Chromium (appui / glissement sur le cercle, appui sur le chrono, pause, rechargement en décompte / en pause / après l'heure de fin, données abîmées, aucune requête externe) ;
      manifeste généré par `expo prebuild` vérifié (INTERNET retiré, permissions d'alarme exactes, icône de notification).
- [x] PR n° 1 fusionnée dans `main` (commit `68cf04b`) ; APK 1.1.0 construit sur `main` (run 36787244022, artefact `Binkam-apk`, ≈ 49 Mo).
- [x] v1.2.0 (`versionCode` 2) : GO / arrêt au centre, plus de boutons Démarrer-Pause-Reset ni de texte d'aide, réglages modifiables en cours de route (= remise à zéro), cadran sur une seule ligne,
      tirets pleine largeur, sons départ / fin dans l'app, trois boutons (son, notifs, écran allumé), eau dans le cadran, allègement (voir « Légèreté »). 28 tests unitaires ; parcours Chromium complet
      (GO, arrêt, réglages en cours de décompte, tirets, 99:59 sur une ligne, boutons mémorisés, clic au quart du cercle = 1:30, rechargement en décompte).
- [x] v1.2.1 (`versionCode` 3) : la notification de fin s'affiche aussi quand l'app est au premier plan (si « Notifs » actif) ; bip + vibration inchangés.
- [x] v1.3.0 (`versionCode` 4) : retour utilisateur « les notifs n'arrivent pas quand je suis sur un autre écran » (APK) → **alarme native + service au premier plan + compte à rebours persistant** (module `modules/live-timer`) et demande d'exemption
      de batterie ; **correctif** de la notification au premier plan (elle était silencieuse, voir « Piège »). 37 tests ; export web OK ; `expo prebuild` : le module est lié (classe `expo.modules.livetimer.LiveTimerModule`), icône `notification_icon` générée.
      **Kotlin non compilé localement** (pas de SDK Android dans le cloud) : validé par le build CI de la branche.
- [x] **Test de bout en bout sur émulateur Android** (workflow `android-e2e.yml` + `scripts/e2e-android.sh`, émulateur API 34 x86_64, `adb`) : GO → compte à rebours persistant (chronomètre à rebours, service au premier plan, `EndReceiver` en attente dans
      AlarmManager, pas une alarme de réveil) ; visible dans le volet et sur l'écran verrouillé par PIN (captures) ; reste quand on quitte l'app ; **écran éteint + verrouillé + Doze profond forcé : la notification de fin arrive** (importance 5, son + vibration,
      ordinaire, lisible sur l'écran verrouillé, compte à rebours retiré, service arrêté) ; appui sur le chrono : tout est annulé ; fin avec l'app ouverte : notification de fin aussi ; balayage : le compte à rebours reste ; aucun plantage.
      Les résultats (résumé, captures, relevés `dumpsys`) sont publiés à chaque run sur la **branche `e2e-results`** (écrasée à chaque fois) et en artefact `e2e-android`. Le workflow se lance **à la main** (Actions → « Test Android (émulateur) » → Run workflow, API 34/35/36 ; ~20 min) ; dernier run de référence : 0 échec, 1 avertissement (balayage : ligne introuvable dans la lecture d'écran de l'émulateur, vérifié avec succès au run précédent). Pièges de l'outil : `uiautomator dump` renvoie parfois un arbre vide (d'où `ui_system`), `dumpsys alarm` cite aussi l'historique des minuteries
      annulées (compter seulement avant « Removal history »), fenêtre « ne répond pas » du lanceur sur CI lente (`hide_error_dialogs`). **Émulateur ≠ vrai téléphone** : restrictions de batterie propres aux marques, montres connectées et clavier du champ durée restent à tester.
- [x] v1.4.0 (`versionCode` 5) : neuf chronos et menu déroulant, appui sur une barre = aller à cette série, compteur par écran, son audible en silencieux et hors de l'app, refonte visuelle. 88 tests unitaires ; parcours Chromium (barres, pause, reprise, 3-2-1 à l'heure,
      un seul chrono à la fois, compteurs, rechargement, réglages de la 1.3.0 repris, 99 séries, aucune requête externe) ; émulateur Android 14 : **sonnerie coupée** (Ne pas déranger), écran éteint, Doze : le bip de fin part sur le canal alarme pendant que la notification reste muette ; Tabata, app quittée, écran éteint,
      sonnerie coupée : les 12 bips à l'heure (± 0,04 s) ; appui sur une barre en plein décompte ; app rouverte au bon tour ; GO / pause en rafale sans plantage (dernier run de référence : 53165906763, 0 échec).
      APK : run 53159143198 (commit `9b5e4ea`, rien n'a changé dans l'app depuis).
      « Silencieux » a été simulé par Ne pas déranger : l'émulateur refuse de changer le mode de sonnerie lui-même.
- [x] v1.5.0 (`versionCode` 6) : mode Fractionné. 95 tests unitaires, parcours Chromium (68 vérifications). Aucun changement natif depuis la 1.4.0. Émulateur : run 53187237042, 0 échec (l'écran Fractionné n'y est pas parcouru).
      **Première release publiée** : `v1.5.0` (run 53211344463) ; lien direct vérifié (GET sans connexion, 63 Mo, empreinte identique à celle de GitHub, même signature que la 1.4.0). Un `HEAD` sur ce lien répond 401 : tester avec un vrai téléchargement.
- [ ] **Pas testé ici sur un vrai téléphone** : écouteurs Bluetooth (canal médias), restrictions de batterie des marques, montres connectées, clavier numérique, geste au doigt sur le cercle, demande d'exemption de batterie, iPhone.
- [ ] Idées : presets de durée, enchaînement automatique des séries, annuler un appui involontaire sur le chrono, boutons dans la notification, R8 pour alléger encore l'APK (à tester sur téléphone)

## Notes techniques
- `npx expo install` échoue dans le cloud (proxy) : `npm install pkg@version` avec les versions de `node_modules/expo/bundledNativeModules.json`.
- Test web : `CI=1 npx expo export --platform web --output-dir DOSSIER` (hors du dépôt), servir, piloter avec Playwright. Repères : centre du cadran = bouton « Go, lancer le chrono » / « Terminer la série » / « Mettre en pause » / « Reprendre » ; barre = « Aller à : série 2 » ;
  menu = « …, choisir un autre chrono » puis `role=menuitem` ; durée = « Durée, minutes et secondes » (cliquer puis `keyboard.type('0130')`) ; boutons à bascule : `aria-checked`. Anneau : rayon = taille/2 − trait/2, le centre en fait 78 %.
- Accélérer : `page.clock.install` puis `runFor` (précis) ou `fastForward` (saut, teste le rattrapage) ; remplacer `requestAnimationFrame` par un `setTimeout` de 250 ms, sinon des milliers d'images sont calculées. **Après un `reload`, cette horloge simulée avance trop** : vérifier la reprise avec l'heure réelle.
- Test émulateur, pièges de l'outil : uiautomator n'exporte rien tant qu'un décompte tourne et abandonne au bout de 10 s (un seul essai pendant une série, `UI_TRIES=1` ; effacer l'ancien export, sinon on le relit) ; le journal de `dumpsys audio` ne garde qu'une douzaine de sons, et l'usage est sur la ligne
  « new AudioAttributes », pas sur « new player » ; la saisie du code PIN rate parfois (`open_app` le retire et vérifie que l'app est devant). Avant de croire un échec, comparer les heures des relevés.
- Arrêter un serveur de test : `fuser -k PORT/tcp` (pas de `pkill -f`).

## Conventions
- Développement sur la branche désignée par la session ; pas de PR sans demande explicite. Ne jamais commiter `node_modules/` ni `dist/`.
- Commandes : `npm start`, `npm test`, `npm run typecheck`.
