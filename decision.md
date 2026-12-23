# Decisions
| Decision | Why | Trade-off |
|---|---|---|
| Vanilla HTML, CSS, JS | Chosen stack; no build step | Manual rendering |
| Only the backend touches Firestore | One place to check identity and data | Depends on Render being up |
| Lessons in `plan.json` | Fast, no database reads | Editing needs a redeploy |
| Count watched blocks | Skipping doesn't count | Can still be faked by a determined user; not proof of learning |
| Manual week completion | Weeks share long videos | Relies on honesty |
| Service account in an environment variable | No key file in the repo or on disk | Whole JSON must be pasted correctly |
| Popup sign-in | Simple across domains | Some in-app browsers block popups |
| Polling for chat | Keeps Firestore private behind the API | Up to a few seconds delay; more requests and reads |
| Completion is final | Stops unticking to get round course locks | Mistakes need a database edit |
| Untargeted ads | No use of teens’ data or messages | Less relevant ads |
