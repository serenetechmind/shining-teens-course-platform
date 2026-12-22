# Shining Teens
`frontend/` is a static site (Vercel). `backend/` is FastAPI (Render).

## Local
    cd backend && pip install -r requirements.txt
    FIREBASE_SERVICE_ACCOUNT="$(cat key.json)" uvicorn main:app --reload
    # second terminal
    cd frontend && python -m http.server 3000

`key.json` comes from Firebase > Project settings > Service accounts. Never commit it. Publish `backend/firestore.rules` in Firestore.

## Deploy
1. Render: new Web Service, root `backend`, build `pip install -r requirements.txt`, start `uvicorn main:app --host 0.0.0.0 --port $PORT`. Under Environment, set `FIREBASE_SERVICE_ACCOUNT` to the full contents of `key.json`, and set `ALLOWED_ORIGINS=https://your-app.vercel.app` (no trailing slash).
2. Put the Render URL in `frontend/config.js`.
3. Vercel: import the repo, root `frontend`, preset Other, no build command.
4. Firebase > Authentication > Settings > Authorized domains: add your Vercel domain.
