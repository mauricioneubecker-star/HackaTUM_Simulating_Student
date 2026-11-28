# UI loop rubric (T-CM5, brief §7.1 step 4)

Review every screenshot of a cycle against this list. A failed item is a finding; blocking items first.

## Blocking
1. The checkpoint's ✔ works (S1.3: the picker lists the 3 cases; S1.4: a full text conversation).
2. Student mode shows **no** debug data: no `turn_debug` content, no persona style, no fact ids (`F-…`), no
   stages, no case id (it names the diagnosis).
3. No browser console errors, no failed requests (the spec fails on them).
4. No horizontal overflow at 1280×720; nothing important clipped (Start button, composer, End Session, the
   current patient line, callouts) at 1280×720 and 1440×900.
5. Error states offer a way on (Retry; in voice mode "switch to text mode").

## Quality
6. Subtitles / chat text readable at projector distance: large (the look sign-off sets the size; brief asks
   ≥ 24 px for subtitles) and high contrast.
7. The interview panel is the dominant element (about 70 % of the content width); the patient frame is large
   and 16:9.
8. The face is visible, centred in its frame and (from S1.6) changes with emotion.
9. Voice layout (from V0; live states from S1.7): each agent state (joining / listening / thinking / speaking)
   has its own label, icon and colour and stays readable in grayscale; the mic state is written out
   ("Mic on" / "Mic off"); "Use text instead" is visible but secondary; the typed input is clearly secondary to
   the call bar; text mode shows no call bar.
10. The body figure looks calm and neutral; pain points are clearly visible with a readable callout.
11. The look matches the chosen draft (`apps/web/design/erstentwurf_ui.jpeg` + look decision): navy ground,
    sidebar with brand and navigation, white rounded panels, accent blue, red End Session pill.
12. The door note is always visible during the encounter.
