# Deploying Dhayam (Firebase + Vercel + GitHub)

```
 Browser / Android / iOS app ──reads live──▶ Firestore  (rooms, profiles, history)
        │                                       ▲
        │ POST /api/game + Firebase ID token    │ firebase-admin, inside a transaction
        ▼                                       │
 Vercel serverless function api/game.ts ────────┘   (generates throws, validates every move,
                                                     runs bots/timers, ratings, results)
```

- **Vercel** hosts the web app (`dist/`) and the one API function (`api/game.ts`).
- **Firebase Auth** signs people in: Anonymous (guest), Google, Apple.
- **Firestore** stores everything and pushes live updates. All collections are prefixed `dhayam_`, so one
  Firebase project can be shared with other games.
- **GitHub** holds the code; Vercel builds every push to `main`.

There is no always-on server. Bot moves and turn timers advance when any player's app calls the
`tick` action after the room's `nextAutoAt` time; the transaction makes sure only one step happens.

## 1. Firebase project

In the Firebase console for the project you use:

1. **Authentication → Sign-in method**: enable **Anonymous** and **Google** (and **Apple** if you want it —
   needs an Apple Developer account and a Services ID).
2. **Authentication → Settings → Authorized domains**: add your Vercel domain (e.g. `dhayam.vercel.app`).
3. **Firestore Database**: create it (production mode, any region).
4. **Project settings → General → Your apps → Web app**: copy the `firebaseConfig` object.
5. **Project settings → Service accounts → Generate new private key**: save the JSON as
   `firebase-service-account.json` in this folder (it is git-ignored — never commit it).
6. Publish the security rules. The project `gopinath-apps` is shared with other apps, so never publish
   `firestore.rules` on its own (that would wipe every other app's rules). It holds two marked blocks,
   `THAAYAM CORE` and `THAAYAM CLUBS`; the deploy script fetches the live rules, swaps in only those two blocks
   (adding them the first time), checks nothing else changed, and deploys the merged file:

   ```bash
   node scripts/merge-rules.mjs                                        # writes firebase/firestore.merged.rules
   RULES_FILE=$PWD/firebase/firestore.merged.rules npm run test:rules  # rules tests against the merged file
   npm run rules:deploy                                                # merge again + firebase deploy (gopinath-apps)
   ```

No composite indexes are needed — every query uses single-field indexes (clubs too: `joinMode ==`,
`week.key ==`, a `nameKey` range, `week ==` and `completedAt` order inside one club, reactions by `at`).

### Clubs: what has to go live

Clubs need nothing new in Firebase beyond the rules: no Cloud Functions, no indexes, no new sign-in method.
1. **Rules**: the merged `THAAYAM CORE` + `THAAYAM CLUBS` blocks (step 6).
2. **Vercel**: redeploy the web app **and** `api/game.ts` together — the server now accepts `club` on
   `createRoom`, admits only club members to club tables, keeps them private, and writes `club` and
   `playerIds` on `dhayam_games`, which the clubs rules check when a result is recorded.
Old app versions keep working; they just never see clubs.

## 2. Vercel environment variables

| Variable | Where | Value |
| --- | --- | --- |
| `VITE_FIREBASE_CONFIG` | all environments | the web `firebaseConfig` object as one-line JSON (public) |
| `VITE_SIGNIN_PROVIDERS` | all environments | `google` or `google,apple` |
| `FIREBASE_SERVICE_ACCOUNT` | all environments, **sensitive** | the service-account JSON (or its base64) |
| `VITE_ICE_SERVERS` | optional | JSON array of WebRTC ICE servers; add a TURN server for voice on mobile data |

Redeploy after changing `VITE_*` values (they are baked into the build).

## 3. Deploy

```bash
npm test
vercel --prod          # or just push to main once the GitHub repo is connected to the Vercel project
```

Check: open the site → Play as guest → create a room → join from a private window with the code.

## 4. Android and iOS (Capacitor)

```bash
VITE_API_URL=https://<your-app>.vercel.app npm run build
npx cap add android && npx cap add ios     # first time only
npx cap sync && npx cap open android       # Build → Generate Signed Bundle (AAB) / APK
npx cap open ios                            # Product → Archive
```

- Android: add `RECORD_AUDIO` and `MODIFY_AUDIO_SETTINGS` permissions for voice chat.
- iOS: add `NSMicrophoneUsageDescription` to `Info.plist`.
- Guest sign-in works in the native apps. Google/Apple sign-in pop-ups don't run inside a webview;
  add `@capacitor-firebase/authentication` for native sign-in (it hands Firebase the same credential).

## 5. Monitoring

- Vercel → Project → Logs shows every `/api/game` call; errors are logged with the `[api/game]` prefix.
- Firebase console → Firestore → Usage for reads/writes; Authentication → Users for sign-ups.
