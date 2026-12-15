# nchoot

A small live quiz for playing with colleagues. One person hosts on a shared screen and everyone
else joins from their phone or laptop with a 4-digit PIN. Static site (GitHub Pages) +
Firebase Realtime Database for the live part. No build step.

## How it works

- **Host**: loads the quiz JSON, creates a room (PIN + QR code), starts the game and moves it on
  to the next question. The host's browser keeps the correct answers, scores everybody and
  publishes the game state. Correct answers are only sent to players when a question is revealed.
- **Players**: join with PIN + nickname (unique within a game, ignoring upper/lower case), see
  each question on their own device, tap an answer. One answer per question.
- "Start game" shows a 5-second countdown on every screen, then the first question.
- A question ends when the timer runs out or when every connected player has answered.
  Correct answers score 500–1000 points: the faster, the more. After each question players see
  whether they were right, the correct answer, their score, their rank and a link to MDN.
- At the end everybody sees the podium, the ranking and every question with its correct answer
  and the MDN link.
- The host can **Restart** (back to the lobby with the same players, scores reset) or
  **Cancel game** (ends it for everyone) from the header at any time. Players never see these buttons.
- Reloading the page is safe for both host and players: they rejoin where they were (same tab).

## 1. Set up Firebase (about 5 minutes, free plan)

Menu names follow the current Firebase console (Spanish labels in brackets).

1. Go to <https://console.firebase.google.com> → **Create a project** (Google Analytics is not needed).
2. **Databases & Storage (Bases de datos y almacenamiento) → Realtime Database → Create database**.
   Pick a location, start in **locked mode**. Open the **Rules (Reglas)** tab, replace everything
   with the content of [`database.rules.json`](database.rules.json) and click **Publish (Publicar)**.
3. **Security (Seguridad) → Authentication → Get started → Sign-in method (Método de acceso) →
   Anonymous (Anónimo) → Enable → Save**.
4. **Authentication → Settings (Configuración) → Authorized domains (Dominios autorizados) → Add domain**:
   `<your-github-user>.github.io`.
5. **Project overview (Descripción general del proyecto) → Add app → Web (`</>`)**. Register an app
   (no Firebase Hosting needed). Keep the `firebaseConfig` object it shows for the next step.
   Check that it has a `databaseURL`. If it doesn't, copy the URL shown at the top of
   **Realtime Database → Data (Datos)**.

The free plan allows 100 simultaneous connections.

**When `database.rules.json` changes, publish it again the same way (Rules → paste → Publish).**
The deploy workflow only publishes the website; it doesn't touch your Firebase project. Publish
the new rules *before* pushing app changes that depend on them.

## 2. Give the app your Firebase config (without committing it)

The config is read at runtime from `firebase.config.json`, next to `index.html`. That file is
gitignored; [`firebase.config.example.json`](firebase.config.example.json) shows its shape.

1. Copy the example and fill in the values from step 5:
   ```sh
   cp firebase.config.example.json firebase.config.json
   ```
   It must be valid JSON: the console shows a JavaScript object (`apiKey: "…"`), so put the keys
   in double quotes (`"apiKey": "…"`).
2. Store the same file as a repository secret for the deploy workflow:
   ```sh
   gh secret set FIREBASE_CONFIG < firebase.config.json
   gh workflow run deploy.yml        # publish again with the config
   ```
   To change the config later, edit your local file and run the same two commands.

How it's wired: the app fetches `firebase.config.json` when it starts (`js/fb.js`). Locally that's
your gitignored file; on GitHub Pages the workflow writes it from the `FIREBASE_CONFIG` secret into
the published site. With `?emulator` in the URL a built-in demo config is used instead.

**This keeps the config out of git, but it doesn't make it secret.** A browser app has to download its
Firebase config, so anyone who opens the site can read it. That's how Firebase web apps work: the
data is protected by the database rules and the anonymous sign-in, not by hiding the config.

For extra safety, restrict the API key to your domains: Google Cloud console → **APIs & Services →
Credentials** → "Browser key (auto created by Firebase)" → **Application restrictions: Websites** →
add `https://<your-github-user>.github.io/*`, `https://<project-id>.firebaseapp.com/*`,
`http://localhost:8000/*` and `http://127.0.0.1:8000/*`. Leave the API restrictions as they are.
Other sites then get "This address is not allowed to use the Firebase API key". The emulators use
a fake key and aren't affected.

## 3. Publish on GitHub Pages

The workflow in [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) publishes the site on
every push to `main`, writing `firebase.config.json` from the `FIREBASE_CONFIG` secret.
In the repo: **Settings → Pages → Source: GitHub Actions**. The game is live at
`https://<your-github-user>.github.io/nchoot/`.

On a free GitHub account Pages needs a **public** repo, so quiz files are kept out of it:
`.gitignore` ignores every `*quiz*.json`. The host loads the JSON from their computer on the
"Host a game" screen, and the answers never leave the host's browser until each reveal. To preload
a quiz instead (answers visible to anyone), add it with `git add -f`, add it to the `cp` line in
the workflow and set `defaultQuizUrl` in [`js/settings.js`](js/settings.js).

## Playing

1. Host: open the site → **Host a game** → **Choose a quiz JSON file…** → choose time per
   question → **Create game**.
   Share your screen (or use a projector) so everyone sees the PIN and the QR code.
2. Players: scan the QR code or open the site → **Join a game** → PIN + nickname.
   A nickname already in use in that game is refused; leaving the game frees it.
3. Host: **Start game** (5-second countdown), then **Next question** after each reveal.
   **Restart** and **Cancel game** are in the host's header.
4. Keep the host tab visible. Browsers slow down timers in background tabs.
   **End question now** is there if you need it.

To play yourself while hosting, open the site in a second tab: each tab is a separate player.

## Sounds

Drop MP3 files into [`sounds/`](sounds/README.md) with the names listed there (`lobby.mp3`,
`countdown.mp3`, `correct.mp3`…). Missing files stay silent. The speaker button in the top bar
mutes the sound on that device and is remembered. Sharing your screen on a video call? Turn on
"share computer sound" so everyone hears the host's sounds.

## Quiz format

```json
{
  "title": "Frontend Quiz 2026",
  "questions": [
    {
      "question": "Which JavaScript API …?",
      "answers": ["Chronos", "Temporal", "DateTime", "TimeZone"],
      "correctAnswerIndex": 1,
      "mdnUrl": "https://developer.mozilla.org/…",
      "topic": "JavaScript",
      "availability": "Limited availability"
    }
  ]
}
```

2 to 6 answers per question. `topic`, `availability` and `mdnUrl` are optional. With
**Shuffle the order of the answers** turned on (the default) the correct answer isn't always in
the same position.

## Local development

ES modules need a web server (opening `index.html` as a file won't work):

```sh
python3 -m http.server 8000        # then open http://localhost:8000 (needs firebase.config.json)
```

To test without touching your real Firebase project, use the local emulators (needs Java 21+):

```sh
npx firebase-tools emulators:start --project demo-nchoot   # uses firebase.json + database.rules.json
# then open http://localhost:8000/?emulator
```

## Files

| File | What it does |
| --- | --- |
| `index.html`, `style.css` | Page shell and styles |
| `firebase.config.example.json` | Shape of the Firebase config; your real `firebase.config.json` is gitignored |
| `js/settings.js` | Optional quiz to preload on the host screen |
| `js/fb.js` | Firebase setup (anonymous sign-in, database, server clock) |
| `js/app.js` | Start-up and home screen |
| `js/host.js` | Host screens and game logic (timer, scoring) |
| `js/player.js` | Player screens |
| `js/ui.js` | Shared UI helpers (screens, timer, countdown, mute button) |
| `js/sound.js` | Sound playback (Web Audio) and the remembered mute setting |
| `sounds/` | MP3 files for each game moment; see [`sounds/README.md`](sounds/README.md) |
| `database.rules.json` | Security rules: only the host can change the game; players can only write their own entry, their nickname reservation and one answer per question while it is open. Publish it in the Firebase console when it changes |
| `firebase.json` | Emulator settings for local testing |
| `.github/workflows/deploy.yml` | Publishes to GitHub Pages with the config from the `FIREBASE_CONFIG` secret |
