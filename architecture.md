# Architecture
    Browser (Vercel) -- sign in --> Firebase Auth
    Browser -- ID token --> FastAPI (Render) --> Firestore
    Browser --> YouTube IFrame API

- API: `GET` and `PATCH /api/progress`
- Data: `progress/{uid}` holds name, consent, onboarded, track, start, done, links, videos
- Videos: `seen` lists the 10-second blocks played
- Lesson content: static `plan.json`

## Speed
`sw.js` caches the app files. Progress is cached on the device; unsent changes are queued and synced to the API. Bump `CACHE` in `sw.js` to reset cached files.

## Messaging
`/api/chats` (FastAPI) stores `chats/{id}/messages` and `reports`. The open chat polls every 4 seconds; messages are cached on the device.

## Admin and ads
Admins are the user IDs in the `ADMIN_UIDS` variable on Render. Collections `ads`, `banned`, `reports`. Ads are not targeted and do not read messages. Unlock rules are enforced in `enforce()`.
