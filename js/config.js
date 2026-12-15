// 1. Paste your Firebase web app config below
//    (Firebase console → Project settings → General → Your apps → SDK setup and configuration → Config).
// 2. Check that `databaseURL` is there. If it's missing, copy the URL shown at the top of
//    Realtime Database → Data (it looks like https://<project>-default-rtdb.<region>.firebasedatabase.app).
// The values in this file are not secret: Firebase web config is meant to be public.
// The database rules in database.rules.json are what protect your data.
export const firebaseConfig = {
  apiKey: 'PASTE_YOUR_API_KEY',
  authDomain: 'your-project.firebaseapp.com',
  databaseURL: 'https://your-project-default-rtdb.europe-west1.firebasedatabase.app',
  projectId: 'your-project',
  appId: 'PASTE_YOUR_APP_ID',
};

// Quiz preloaded on the "Host a game" screen, e.g. './my_quiz.json'. Leave it null to load the
// JSON from your computer when hosting: the repo is public, so a committed quiz file would let
// anyone read the correct answers. The host's browser never sends the answers before a reveal.
export const defaultQuizUrl = null;
