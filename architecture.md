# Architecture
    Browser (Vercel) -- sign in --> Firebase Auth
    Browser -- ID token --> FastAPI (Render) --> Firestore
    Browser --> YouTube IFrame API

- API: `GET` and `PATCH /api/progress`
- Data: `progress/{uid}` holds name, consent, onboarded, track, start, done, links, videos
- Videos: `seen` lists the 10-second blocks played
- Lesson content: static `plan.json`
