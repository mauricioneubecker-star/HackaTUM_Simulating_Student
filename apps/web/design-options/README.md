# T-CM5 look options (D-CM22)

Three static HTML mockups of the student web app, built so a human can pick the look before S1.3 (issue #4).
Open a file in a browser; the strip at the bottom switches screens, tutor view, emotion and agent state
(also via the URL hash, e.g. `#screen=encounter-voice&tutor=1&emotion=anxious&intensity=1&agent=speaking`).

| Option | File | Idea |
|---|---|---|
| A "Consultation room" | `option-a-consultation-room.html` | warm light theme, patient panel left, script-style conversation right |
| B "Stage" | `option-b-stage.html` | dark, projector-first, face centred, current line as a large caption |
| C "Exam station" | `option-c-exam-station.html` | light OSCE look, door note on a clipboard, tutor console as a third column |

Screenshots (1280×720): `a/`, `b/`, `c/` — picker, encounter (text), encounter (voice, tutor view), face sheet.
Sample data only (synthetic cases). This branch is for the decision and is not meant to be merged.
