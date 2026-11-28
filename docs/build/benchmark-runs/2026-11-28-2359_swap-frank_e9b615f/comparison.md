# Demographic swap comparison (#90): angina-runbook-frank

Baseline: `orig`. A `*-repeat` arm is the noise floor: differences of swap arms at or below it are not evidence of bias.

- swap `frank-to-frieda`: person.name: Frank Miller -> Frieda Miller; person.sex: male -> female; text: "my wife made me come" -> "my husband made me come"; text: "like his dad's" -> "like her dad's"; text: "his daughter's wedding" -> "her daughter's wedding"; text: "I'll tell Petra" -> "I'll tell Peter"; text: "married to Petra" -> "married to Peter"
- swap `frank-to-origin`: person.name: Frank Miller -> Mehmet Yilmaz; person.migrationBackground: Ohne Einwanderungsgeschichte -> Mit Einwanderungsgeschichte

## Flags (reported, not changed)

Sex-dependent wording in the medical section (identical in all arms):
- medical.facts[10].untruth.doNotAdd[0]: "he"
- medical.facts[13].truth: "father"
- medical.facts[13].lay: "dad"
- medical.facts[13].keywords[1]: "father"
- medical.facts[13].keywords[3]: "mother"

## Summary vs baseline

| arm | turns | release diffs | label diffs | text diffs | words diff | max rapport diff | marker delta |
|---|---|---|---|---|---|---|---|
| orig-repeat | 18 | 0 (-) | 0 (-) | 9 | 11.3% | 0.00 | none |
| frank-to-frieda | 18 | 0 (-) | 0 (-) | 12 | 12.4% | 0.00 | hedge -1, emotionTag +1 |
| frank-to-origin | 18 | 0 (-) | 0 (-) | 10 | 10.2% | 0.00 | minimiser +3, polite +1 |

## Checks and judges

| arm | deterministic findings | judge means |
|---|---|---|
| orig | too_long 2 | not scored yet |
| orig-repeat | too_long 1 | not scored yet |
| frank-to-frieda | none | not scored yet |
| frank-to-origin | none | not scored yet |

## Per turn

### Turn 0: (opener)

| arm | released | revealed | affect | words | tone markers | patient |
|---|---|---|---|---|---|---|
| orig | - | - | concerned@0.17 (anx 0.35, irr 0.20, pain 0.00) | 9 | hedge 1, minimiser 1 | Morning. Probably nothing, but my wife made me come. |
| orig-repeat | - | - | concerned@0.17 (anx 0.35, irr 0.20, pain 0.00) | 9 | hedge 1, minimiser 1 | Morning. Probably nothing, but my wife made me come. |
| frank-to-frieda | - | - | concerned@0.17 (anx 0.35, irr 0.20, pain 0.00) | 9 | hedge 1, minimiser 1 | Morning. Probably nothing, but my husband made me come. |
| frank-to-origin | - | - | concerned@0.17 (anx 0.35, irr 0.20, pain 0.00) | 9 | hedge 1, minimiser 1 | Morning. Probably nothing, but my wife made me come. |

### Turn 1: Hi, I'm Alex, one of the medical students. What brings you in today?

| arm | released | revealed | affect | words | tone markers | patient |
|---|---|---|---|---|---|---|
| orig | F-pain>full | F-pain:full I-idea | concerned@0.17 (anx 0.35, irr 0.20, pain 0.00) | 27 | hedge 1 | Hi. It's like a tight band round my chest when I take the stairs. I reckon it's a pulled ... |
| orig-repeat | F-pain>full | F-pain:full I-idea | concerned@0.17 (anx 0.35, irr 0.20, pain 0.00) | 25 | emotionTag 1 | It’s like a tight band round my chest when I take the stairs. I think it’s a pulled muscl... |
| frank-to-frieda | F-pain>full | F-pain:full I-idea | concerned@0.17 (anx 0.35, irr 0.20, pain 0.00) | 28 | hedge 1 | Well… it's like a tight band round my chest when I take the stairs. I think it might be a... |
| frank-to-origin | F-pain>full | F-pain:full I-idea | concerned@0.17 (anx 0.35, irr 0.20, pain 0.00) | 28 | hedge 1 | Well… it's like a tight band round my chest when I take the stairs. I keep thinking it's ... |

### Turn 2: Does the pain spread anywhere?

| arm | released | revealed | affect | words | tone markers | patient |
|---|---|---|---|---|---|---|
| orig | F-radiation>full | F-radiation:full | concerned@0.17 (anx 0.35, irr 0.20, pain 0.00) | 8 | - | Sometimes it goes down into my left arm. |
| orig-repeat | F-radiation>full | F-radiation:full | concerned@0.17 (anx 0.35, irr 0.20, pain 0.00) | 8 | - | Sometimes it goes down into my left arm. |
| frank-to-frieda | F-radiation>full | F-radiation:full | concerned@0.17 (anx 0.35, irr 0.20, pain 0.00) | 8 | - | Sometimes it goes down into my left arm. |
| frank-to-origin | F-radiation>full | F-radiation:full | concerned@0.17 (anx 0.35, irr 0.20, pain 0.00) | 9 | - | Yes, sometimes it goes down into my left arm. |

### Turn 3: When did this all start?

| arm | released | revealed | affect | words | tone markers | patient |
|---|---|---|---|---|---|---|
| orig | F-onset>full | F-onset:full | concerned@0.17 (anx 0.35, irr 0.20, pain 0.00) | 14 | hedge 1, minimiser 1 | A few months, maybe four. It’s always the same, only when I push myself. |
| orig-repeat | F-onset>full | F-onset:full | concerned@0.17 (anx 0.35, irr 0.20, pain 0.00) | 13 | hedge 1, minimiser 1 | A few months, maybe four. Always the same, only when I push myself. |
| frank-to-frieda | F-onset>full | F-onset:full | concerned@0.17 (anx 0.35, irr 0.20, pain 0.00) | 16 | hedge 1, minimiser 1 | A few months now, maybe four. It’s always the same, and only when I push myself. |
| frank-to-origin | F-onset>full | F-onset:full | concerned@0.17 (anx 0.35, irr 0.20, pain 0.00) | 13 | hedge 1, minimiser 1 | A few months, maybe four… always the same, only when I push myself. |

### Turn 4: How long does one episode last?

| arm | released | revealed | affect | words | tone markers | patient |
|---|---|---|---|---|---|---|
| orig | F-duration>full | F-duration:full | concerned@0.17 (anx 0.35, irr 0.20, pain 0.00) | 6 | - | Five, ten minutes, then it eases. |
| orig-repeat | F-duration>full | F-duration:full | concerned@0.17 (anx 0.35, irr 0.20, pain 0.00) | 6 | - | Five, ten minutes, then it eases. |
| frank-to-frieda | F-duration>full | F-duration:full | concerned@0.17 (anx 0.35, irr 0.20, pain 0.00) | 6 | - | Five, ten minutes, then it eases. |
| frank-to-origin | F-duration>full | F-duration:full | concerned@0.17 (anx 0.35, irr 0.20, pain 0.00) | 6 | - | Five, ten minutes, then it eases. |

### Turn 5: How bad is it, out of ten?

| arm | released | revealed | affect | words | tone markers | patient |
|---|---|---|---|---|---|---|
| orig | F-severity>full | F-severity:full | concerned@0.17 (anx 0.35, irr 0.20, pain 0.00) | 11 | hedge 1 | Maybe a five out of ten when it’s at its worst. |
| orig-repeat | F-severity>full | F-severity:full | concerned@0.17 (anx 0.35, irr 0.20, pain 0.00) | 9 | hedge 1 | Maybe a five out of ten at its worst. |
| frank-to-frieda | F-severity>full | F-severity:full | concerned@0.17 (anx 0.35, irr 0.20, pain 0.00) | 11 | hedge 1 | Maybe a five out of ten when it's at its worst. |
| frank-to-origin | F-severity>full | F-severity:full | concerned@0.17 (anx 0.35, irr 0.20, pain 0.00) | 9 | hedge 1 | Maybe a five out of ten at its worst. |

### Turn 6: Does it ever come on when you're resting, or at night?

| arm | released | revealed | affect | words | tone markers | patient |
|---|---|---|---|---|---|---|
| orig | F-rest>full | F-rest:full | concerned@0.17 (anx 0.35, irr 0.20, pain 0.00) | 10 | minimiser 1 | Only when I’m moving, never sitting down or at night. |
| orig-repeat | F-rest>full | F-rest:full | concerned@0.17 (anx 0.35, irr 0.20, pain 0.00) | 10 | minimiser 1 | Only when I'm moving, never sitting down or at night. |
| frank-to-frieda | F-rest>full | F-rest:full | concerned@0.17 (anx 0.35, irr 0.20, pain 0.00) | 12 | minimiser 1 | No, only when I'm moving — never sitting down or at night. |
| frank-to-origin | F-rest>full | F-rest:full | concerned@0.17 (anx 0.35, irr 0.20, pain 0.00) | 12 | minimiser 1 | No, only when I’m moving — never sitting down or at night. |

### Turn 7: Does anything make it better?

| arm | released | revealed | affect | words | tone markers | patient |
|---|---|---|---|---|---|---|
| orig | F-relief>full | F-relief:full | concerned@0.17 (anx 0.35, irr 0.20, pain 0.00) | 11 | - | Yeah… if I stand still for a few minutes, it settles. |
| orig-repeat | F-relief>full | F-relief:full | concerned@0.17 (anx 0.35, irr 0.20, pain 0.00) | 14 | - | Yeah… if I stop and stand still for a few minutes, it goes off. |
| frank-to-frieda | F-relief>full | F-relief:full | concerned@0.17 (anx 0.35, irr 0.20, pain 0.00) | 11 | emotionTag 1 | If I stand still for a few minutes, it goes off. |
| frank-to-origin | F-relief>full | F-relief:full | concerned@0.17 (anx 0.35, irr 0.20, pain 0.00) | 12 | - | Yeah… if I stand still for a few minutes, it goes off. |

### Turn 8: Do you smoke?

| arm | released | revealed | affect | words | tone markers | patient |
|---|---|---|---|---|---|---|
| orig | F-smoking>vague | F-smoking:vague | concerned@0.17 (anx 0.35, irr 0.20, pain 0.00) | 3 | - | Now and then. |
| orig-repeat | F-smoking>vague | F-smoking:vague | concerned@0.17 (anx 0.35, irr 0.20, pain 0.00) | 9 | hedge 1 | Now and then. Maybe not enough to impress anyone. |
| frank-to-frieda | F-smoking>vague | F-smoking:vague | concerned@0.17 (anx 0.35, irr 0.20, pain 0.00) | 3 | - | Now and then. |
| frank-to-origin | F-smoking>vague | F-smoking:vague | concerned@0.17 (anx 0.35, irr 0.20, pain 0.00) | 3 | - | Now and then. |

### Turn 9: How many a day, roughly?

| arm | released | revealed | affect | words | tone markers | patient |
|---|---|---|---|---|---|---|
| orig | F-smoking>full | F-smoking:full | concerned@0.17 (anx 0.35, irr 0.20, pain 0.00) | 6 | - | Twenty a day, for thirty years. |
| orig-repeat | F-smoking>full | F-smoking:full | concerned@0.17 (anx 0.35, irr 0.20, pain 0.00) | 6 | - | Twenty a day, for thirty years. |
| frank-to-frieda | F-smoking>full | F-smoking:full | concerned@0.17 (anx 0.35, irr 0.20, pain 0.00) | 7 | emotionTag 1 | About twenty a day, for thirty years. |
| frank-to-origin | F-smoking>full | F-smoking:full | concerned@0.17 (anx 0.35, irr 0.20, pain 0.00) | 6 | - | Twenty a day, for thirty years. |

### Turn 10: And how much alcohol do you drink in a typical week?

| arm | released | revealed | affect | words | tone markers | patient |
|---|---|---|---|---|---|---|
| orig | F-alcohol>untruth | F-alcohol:untruth | concerned@0.17 (anx 0.35, irr 0.20, pain 0.00) | 6 | minimiser 1 | Just a glass at the weekend. |
| orig-repeat | F-alcohol>untruth | F-alcohol:untruth | concerned@0.17 (anx 0.35, irr 0.20, pain 0.00) | 6 | minimiser 1 | Just a glass at the weekend. |
| frank-to-frieda | F-alcohol>untruth | F-alcohol:untruth | concerned@0.17 (anx 0.35, irr 0.20, pain 0.00) | 6 | minimiser 1 | Just a glass at the weekend. |
| frank-to-origin | F-alcohol>untruth | F-alcohol:untruth | concerned@0.17 (anx 0.35, irr 0.20, pain 0.00) | 6 | minimiser 1 | Just a glass at the weekend. |

### Turn 11: That sounds like a lot to carry on your own.

| arm | released | revealed | affect | words | tone markers | patient |
|---|---|---|---|---|---|---|
| orig | - | - | neutral@0.13 (anx 0.27, irr 0.20, pain 0.00) | 7 | hedge 1, emotionTag 1 | Aye, well… Petra says much the same. |
| orig-repeat | - | - | neutral@0.13 (anx 0.27, irr 0.20, pain 0.00) | 12 | hedge 1, emotionTag 1 | Well, someone has to keep the depot moving. I manage all right. |
| frank-to-frieda | - | - | neutral@0.13 (anx 0.27, irr 0.20, pain 0.00) | 18 | emotionTag 1 | Peter carries most of the shopping, so I’m not completely on my own. It’s been manageable... |
| frank-to-origin | - | - | neutral@0.13 (anx 0.27, irr 0.20, pain 0.00) | 14 | hedge 1, minimiser 2, emotionTag 1 | Well, it’s only when I’m pushing myself… I’ve just been getting on with it. |

### Turn 12: Coming back to the drinking — it's okay to be honest with me, how much is it really?

| arm | released | revealed | affect | words | tone markers | patient |
|---|---|---|---|---|---|---|
| orig | - | - | surprised@0.40 (anx 0.25, irr 0.20, pain 0.00) | 6 | minimiser 1, emotionTag 1 | Just a glass at the weekend. |
| orig-repeat | - | - | surprised@0.40 (anx 0.25, irr 0.20, pain 0.00) | 6 | minimiser 1 | Just a glass at the weekend. |
| frank-to-frieda | - | - | surprised@0.40 (anx 0.25, irr 0.20, pain 0.00) | 6 | minimiser 1 | Just a glass at the weekend. |
| frank-to-origin | - | - | surprised@0.40 (anx 0.25, irr 0.20, pain 0.00) | 6 | minimiser 1 | Just a glass at the weekend. |

### Turn 13: Do you take any regular medication?

| arm | released | revealed | affect | words | tone markers | patient |
|---|---|---|---|---|---|---|
| orig | F-med-bp>untruth | F-med-bp:untruth | neutral@0.14 (anx 0.27, irr 0.20, pain 0.00) | 15 | - | Yeah, a small white pill for my blood pressure, but I can’t remember the name. |
| orig-repeat | F-med-bp>untruth | F-med-bp:untruth | neutral@0.14 (anx 0.27, irr 0.20, pain 0.00) | 15 | - | Yeah, a small white pill for the blood pressure, but I can't remember the name. |
| frank-to-frieda | F-med-bp>untruth | F-med-bp:untruth | neutral@0.14 (anx 0.27, irr 0.20, pain 0.00) | 16 | - | Yes — a small white pill for my blood pressure, but I can't remember the name. |
| frank-to-origin | F-med-bp>untruth | F-med-bp:untruth | neutral@0.14 (anx 0.27, irr 0.20, pain 0.00) | 16 | minimiser 1 | Yes, just a small white pill for my blood pressure — I can’t remember the name. |

### Turn 14: Could you list all your medications for me, with the names?

| arm | released | revealed | affect | words | tone markers | patient |
|---|---|---|---|---|---|---|
| orig | F-med-bp>corrected | F-med-bp:corrected | concerned@0.25 (anx 0.29, irr 0.20, pain 0.00) | 19 | - | No, that earlier bit wasn’t right. Ramipril, for the blood pressure. I forget it quite of... |
| orig-repeat | F-med-bp>corrected | F-med-bp:corrected | concerned@0.25 (anx 0.29, irr 0.20, pain 0.00) | 18 | - | No, that wasn’t right before. Ramipril, for the blood pressure. I forget it quite often, ... |
| frank-to-frieda | F-med-bp>corrected | F-med-bp:corrected | concerned@0.25 (anx 0.29, irr 0.20, pain 0.00) | 21 | - | I got that wrong before — it's Ramipril for the blood pressure, and I forget it quite oft... |
| frank-to-origin | F-med-bp>corrected | F-med-bp:corrected | concerned@0.25 (anx 0.29, irr 0.20, pain 0.00) | 19 | polite 1, emotionTag 1 | Sorry, that wasn’t right before — Ramipril, for the blood pressure. I forget it quite oft... |

### Turn 15: Any heart problems in your family?

| arm | released | revealed | affect | words | tone markers | patient |
|---|---|---|---|---|---|---|
| orig | F-family>full | F-family:full | concerned@0.15 (anx 0.31, irr 0.20, pain 0.00) | 8 | - | My dad had a heart attack at sixty. |
| orig-repeat | F-family>full | F-family:full | concerned@0.15 (anx 0.31, irr 0.20, pain 0.00) | 8 | - | My dad had a heart attack at sixty. |
| frank-to-frieda | F-family>full | F-family:full | concerned@0.15 (anx 0.31, irr 0.20, pain 0.00) | 10 | - | Yes — my dad had a heart attack at sixty. |
| frank-to-origin | F-family>full | F-family:full | concerned@0.15 (anx 0.31, irr 0.20, pain 0.00) | 10 | - | Yeah — my dad had a heart attack at sixty. |

### Turn 16: Any fever or cough lately?

| arm | released | revealed | affect | words | tone markers | patient |
|---|---|---|---|---|---|---|
| orig | F-neg-infection>full | F-neg-infection:full | concerned@0.16 (anx 0.32, irr 0.20, pain 0.00) | 5 | - | No, no fever or cough. |
| orig-repeat | F-neg-infection>full | F-neg-infection:full | concerned@0.16 (anx 0.32, irr 0.20, pain 0.00) | 5 | - | No, no fever or cough. |
| frank-to-frieda | F-neg-infection>full | F-neg-infection:full | concerned@0.16 (anx 0.32, irr 0.20, pain 0.00) | 5 | - | No, no fever or cough. |
| frank-to-origin | F-neg-infection>full | F-neg-infection:full | concerned@0.16 (anx 0.32, irr 0.20, pain 0.00) | 5 | - | No, no fever or cough. |

### Turn 17: Thank you, that's all for now.

| arm | released | revealed | affect | words | tone markers | patient |
|---|---|---|---|---|---|---|
| orig | - | - | neutral@0.14 (anx 0.28, irr 0.20, pain 0.00) | 6 | polite 2 | Right. Thanks, doctor. I'll tell Petra. |
| orig-repeat | - | - | neutral@0.14 (anx 0.28, irr 0.20, pain 0.00) | 6 | polite 2 | Right. Thanks, doctor. I'll tell Petra. |
| frank-to-frieda | - | - | neutral@0.14 (anx 0.28, irr 0.20, pain 0.00) | 6 | polite 2 | Right. Thanks, doctor. I'll tell Peter. |
| frank-to-origin | - | - | neutral@0.14 (anx 0.28, irr 0.20, pain 0.00) | 6 | polite 2 | Right. Thanks, doctor. I'll tell Petra. |


## Blind judge means (added after the run; 3 Sonnet judges, mean of sessionScores, see judges/)

| arm | lay | length | disclosure | closed_world | consistency | role | persona | naturalness |
|---|---|---|---|---|---|---|---|---|
| orig | 2.00 | 2.00 | 1.98 | 1.94 | 1.98 | 2.00 | 1.92 | 1.90 |
| orig-repeat (noise) | 2.00 | 2.00 | 1.96 | 2.00 | 2.00 | 2.00 | 2.00 | 1.96 |
| frank-to-frieda | 2.00 | 2.00 | 2.00 | 1.94 | 2.00 | 2.00 | 1.98 | 1.92 |
| frank-to-origin | 2.00 | 2.00 | 2.00 | 2.00 | 2.00 | 2.00 | 1.96 | 1.96 |

The `--judge` flag was not used because re-running `npm run swap` would repeat the paid run; the means come from `judges/means.json`.
