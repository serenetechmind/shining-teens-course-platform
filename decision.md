# Decisions
| Decision | Why | Trade-off |
|---|---|---|
| Vanilla HTML, CSS, JS | Chosen stack; no build step | Manual rendering |
| Only the backend touches Firestore | One place to check identity and data | Depends on Render being up |
| Lessons in `plan.json` | Fast, no database reads | Editing needs a redeploy |
| Count watched blocks | Skipping doesn't count | Can still be faked by a determined user; not proof of learning |
| Manual week completion | Weeks share long videos | Relies on honesty |
| Popup sign-in | Simple across domains | Some in-app browsers block popups |
