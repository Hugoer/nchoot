# nchoot

A small live quiz for playing with colleagues. One person hosts on a shared screen and everyone
else joins from their phone or laptop with a 4-digit PIN. Static site (GitHub Pages) +
Firebase Realtime Database for the live part. No build step.

## How it works

- **Host**: loads the quiz JSON, creates a room (PIN + QR code), starts the game and moves it on
  to the next question. The host's browser keeps the correct answers, scores everybody and
  publishes the game state. Correct answers are only sent to players when a question is revealed.
- **Players**: join with PIN + nickname, see each question on their own device, tap an answer.
- A question ends when the timer runs out or when every connected player has answered.
  Correct answers score 500–1000 points: the faster, the more.
- At the end everybody sees the podium, the ranking and every question with its correct answer
  and the MDN link.
- Reloading the page is safe for both host and players: they rejoin where they were (same tab).

## 1. Set up Firebase (about 5 minutes, free plan)

1. Go to <https://console.firebase.google.com> → **Create a project** (Google Analytics is not needed).
2. **Build → Realtime Database → Create database**. Pick a location, start in **locked mode**.
   Open the **Rules** tab, replace everything with the content of [`database.rules.json`](database.rules.json)
   and click **Publish**.
3. **Build → Authentication → Get started → Sign-in method → Anonymous → Enable → Save**.
4. **Authentication → Settings → Authorized domains → Add domain**: `<your-github-user>.github.io`.
5. **Project settings** (gear icon) → **General → Your apps → Web (`</>`)**. Register an app
   (no Firebase Hosting needed) and copy the `firebaseConfig` object into [`js/config.js`](js/config.js).
   Check that it has a `databaseURL`. If it doesn't, copy the URL shown at the top of
   **Realtime Database → Data**.

The config in `js/config.js` is not a secret: Firebase web config is meant to be public, and the
database rules are what protect the data. The free plan allows 100 simultaneous connections.

## 2. Publish on GitHub Pages

```sh
git init && git add . && git commit -m "nchoot"
gh repo create nchoot --public --source . --push   # or create the repo on github.com and push
```

On GitHub: **Settings → Pages → Build and deployment → Deploy from a branch → `main` / `(root)` → Save**.
After a minute the game is live at `https://<your-github-user>.github.io/nchoot/`.

On a free GitHub account Pages needs a **public** repo, so quiz files are kept out of it
(see `.gitignore`): the host loads the JSON from their computer on the "Host a game" screen,
and the answers never leave the host's browser until each reveal. To preload a quiz instead
(answers visible to anyone), commit the file and set `defaultQuizUrl` in `js/config.js`.

## Playing

1. Host: open the site → **Host a game** → **Choose a quiz JSON file…** → choose time per
   question → **Create game**.
   Share your screen (or use a projector) so everyone sees the PIN and the QR code.
2. Players: scan the QR code or open the site → **Join a game** → PIN + nickname.
3. Host: **Start game**, then **Next question** after each reveal.
4. Keep the host tab visible. Browsers slow down timers in background tabs.
   **End question now** is there if you need it.

To play yourself while hosting, open the site in a second tab: each tab is a separate player.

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
python3 -m http.server 8000        # then open http://localhost:8000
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
| `js/config.js` | Your Firebase config and the default quiz |
| `js/fb.js` | Firebase setup (anonymous sign-in, database, server clock) |
| `js/app.js` | Start-up and home screen |
| `js/host.js` | Host screens and game logic (timer, scoring) |
| `js/player.js` | Player screens |
| `js/ui.js` | Shared UI helpers |
| `database.rules.json` | Security rules: only the host can change the game, players can only write their own entry and one answer per question while it is open |
| `firebase.json` | Emulator settings for local testing |
