# Chatterbox — Real-Time Chat with Firebase

A small, presentable one-room chat app. React renders the chat, Firebase Anonymous Authentication gives each browser a stable identity, Cloud Firestore streams messages live, and a second-generation Cloud Function maintains a trusted room summary whenever a message is created.

## What you get

- Live chat updates across browsers without refreshing (`onSnapshot`).
- Guest sign-in with a chosen display name (no password or registration form).
- A Firestore name reservation with a renewable two-minute lease, so separate accounts cannot actively use the same exact display name.
- Editable display name and a locally selected, resized profile photo stored in that guest's Firestore profile.
- A “Clear my messages” action; guests can delete only their own posts, never another guest's messages.
- An optional conversation starter that fills the message composer for the user to review.
- Private chats, group rooms, and mini-games are shown as planned items only; they are not enabled until their access controls and behavior are implemented.
- Message validation and access control in Firestore Security Rules.
- A Firestore-triggered Cloud Function that updates the room's latest-message preview and count. Its transaction marks each event processed so retries do not double-count.
- Responsive black, white, and yellow interface, a fixed message composer, timestamps, grouped messages, connection status, keyboard send, and empty/loading/setup states.

## Requirements

- Node.js 22 or newer and npm.
- A Google account and Firebase project.
- Firebase CLI: `npm install -g firebase-tools`, then `firebase login`.
- To deploy Cloud Functions: link a billing account and use the Firebase **Blaze** plan. The local emulator can be used without deploying; check current Firebase plan requirements before presenting/deploying.

## Step 1 — Create the Firebase project

1. Visit [Firebase Console](https://console.firebase.google.com/) and create a project. Analytics is optional.
2. In **Build → Authentication → Get started → Sign-in method**, enable **Anonymous**.
3. In **Build → Firestore Database**, create a database. Choose a location near your expected users; database location is difficult to change later. Production mode is fine because this project deploys its own rules.
4. On **Project settings → General → Your apps**, add a **Web app**. Register it with any nickname and copy the Firebase config values.

## Step 2 — Configure and run the app

From the project folder:

```bash
npm install
copy .env.example .env.local
```

Open `.env.local` and replace each value with the matching web config field. For example, `VITE_FIREBASE_PROJECT_ID` gets the `projectId` value. Do not put a service-account private key in this file. Firebase web config is public by design; the security rules protect the database.

Then start the app:

```bash
npm run dev
```

Open the local URL Vite prints. Open it in a second browser or private window, enter two names, and send messages. The other window should update without refresh. If you see a permission error, continue to Step 3.

## Step 3 — Link Firebase and publish the rules

From this folder run:

```bash
firebase use --add
```

Choose the Firebase project you created and give it the alias `default`. Then publish the included Firestore rules:

```bash
firebase deploy --only firestore:rules
```

The rules allow authenticated guests to read the lounge, reserve an available display name, and create their own short messages. Guests may delete only their own messages, cannot change another person's identity, and cannot write the server-managed room summary. The Admin SDK used by Cloud Functions bypasses Firestore rules, so the function can update that summary.

## Step 4 — Run the Cloud Function locally (recommended demonstration)

Install function dependencies and start local emulators:

```bash
cd functions
npm install
cd ..
firebase emulators:start
```

Use the emulator UI at `http://127.0.0.1:4000` to inspect Auth, Firestore, and Functions. To direct the app to local emulators, edit `.env.local` and set `VITE_USE_EMULATORS=true`, then restart `npm run dev`. With this enabled, anonymous Auth and Firestore stay local, and the function emulator receives the Firestore message-created event. Set it back to `false` to use your live Firebase project. Emulator data is local and is reset when you clear the emulator's data.

## Step 5 — Deploy the Cloud Function and host the app

Cloud Functions deployment requires the project to be on the Blaze plan and may incur charges. For a class demo, deploy only after you understand that requirement. Verify your selected region and billing settings in Firebase first.

Build and deploy:

```bash
npm run build
firebase deploy --only functions,hosting,firestore:rules
```

Firebase prints your Hosting URL. Open it in two browsers to demonstrate cross-client messaging. The function runs in `us-central1`; if you change it, keep the function and Firestore locations geographically close.

## How the message moves through the system

1. The browser signs in anonymously; Firebase Auth returns a stable `uid`.
2. The browser reserves the exact display name in `rooms/lounge/members/{nameKey}` with a renewable lease.
3. On Send, the browser writes `{text, uid, displayName, nameKey, createdAt}` to `rooms/lounge/messages`.
4. Firestore Rules check the signed-in identity, active name reservation, field set, message length, and server timestamp before accepting the write.
5. `onSnapshot` streams the new document to every open chat window.
6. The `updateLoungeSummary` Cloud Function is triggered by document creation. It transactionally increments the lounge's `messageCount`, saves `lastMessage` / `lastMessageBy`, and marks the message as processed.
7. The Admin SDK acts as trusted server code. A normal browser cannot write the room summary.

## Suggested presentation (about 3 minutes)

1. **Introduce the problem (20 sec):** “This is a browser-based real-time group chat. There is no refresh or polling; Firestore pushes updates to connected clients.”
2. **Show two users (45 sec):** Open the Hosting/local URL in two separate browser windows. Join as “Asha” and “Ravi”; send one message and show it appear in the other window instantly.
3. **Explain the frontend (35 sec):** Show `src/App.jsx`: anonymous sign-in, `onSnapshot` subscription, and `addDoc` message creation. Mention Enter sends and Shift+Enter inserts a newline.
4. **Explain trust and validation (35 sec):** Show `firestore.rules`; clients can only create messages as their own signed-in UID, within size limits. The browser cannot alter old messages or room summaries.
5. **Show the Cloud Function (45 sec):** In Firebase Console → Functions → Logs (or emulator UI), show `updateLoungeSummary` running after a message. In Firestore show the room document's count and latest-message fields.
6. **Close with the flow (20 sec):** Browser → Auth → Firestore write → live listeners → Cloud Function → room summary.

### Short explanation to memorize

“Firebase Authentication identifies each guest. The React client writes chat messages to Cloud Firestore, and Firestore listeners deliver those writes to every connected client in real time. Security Rules validate each client write. A second-generation Cloud Function runs on each new message and updates trusted room summary data using the Admin SDK. So the client handles the conversation UI, Firestore handles durable real-time data, and Functions handle server-side work.”

## Data model

```text
rooms/lounge
  messageCount: number          (Cloud Function maintained)
  lastMessage: string            (Cloud Function maintained)
  lastMessageBy: string          (Cloud Function maintained)
  lastMessageAt: timestamp       (Cloud Function maintained)

rooms/lounge/messages/{messageId}
  text: string
  uid: string
  displayName: string
  nameKey: string
  createdAt: timestamp
  functionProcessed: boolean     (Cloud Function maintained)

rooms/lounge/members/{nameKey}
  uid: string
  nameKey: string
  displayName: string
  avatarData: string             (resized image data URL)
  expiresAt: timestamp           (renewed while the chat is open)
```

## Common issues

- **“Firebase not configured” view:** `.env.local` is missing or one of its six values is empty. Restart `npm run dev` after editing it.
- **`auth/operation-not-allowed`:** Enable Anonymous in Firebase Authentication providers.
- **“Missing or insufficient permissions”:** Run the rules deploy command and confirm that `firebase use` points to the same project ID as `.env.local`.
- **Function cannot deploy:** Confirm the CLI is logged in, the selected project uses Blaze billing, and the Functions API setup prompts complete. Deploy with `firebase deploy --only functions` to see the exact error.
- **Function logs but no summary:** Inspect `rooms/lounge` in Firestore. The trigger only processes messages in the `lounge` room.

## Files to know

- `src/App.jsx` — chat interface and Firebase client calls
- `src/firebase.js` — Firebase Web SDK setup
- `functions/index.js` — trusted message-created trigger
- `firestore.rules` — client authorization and validation
- `firebase.json` — Hosting, Functions, Firestore, and emulator configuration
