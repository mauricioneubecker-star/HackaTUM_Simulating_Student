# Slow-brain experiment metrics (#105)

Baseline arm for deltas: **A**. Mood and variety rows use sessions with at least the minimum turns ("long sessions").

## Arm comparison

| metric | A | Ar2 | Ar2 - A |
|---|---:|---:|---:|
| turns | 102 | 102 | +0 |
| fast brain p50 (ms) | 935 | 933 | -2 |
| fast brain p95 (ms) | 1324 | 1217 | -107 |
| fast brain max (ms) | 1623 | 1549 | -74 |
| fast brain fallbacks | 1 | 0 | -1 |
| slow brain calls | 0 | 0 | +0 |
| slow brain p50 (ms) | - | - | - |
| slow brain p95 (ms) | - | - | - |
| slow brain errors | 0 | 0 | +0 |
| distinct affect labels / long session | 2.00 | 2.25 | +0.25 |
| anxiety SD / long session | 0.017 | 0.026 | +0.009 |
| irritation SD / long session | 0.069 | 0.059 | -0.010 |
| sadness SD / long session | 0.014 | 0.014 | +0.001 |
| rep4gram (long sessions, %) | 18.6 | 19.6 | +1.0 |
| sameOpen (long sessions, %) | 2.9 | 2.0 | -1.0 |
| cost / session (USD) | 0.068 | 0.067 | -0.001 |

Sessions per arm: A 4 (1 run, 4 long), Ar2 4 (1 run, 4 long).

## Cache and prompt hygiene (#120 / #121 / #122; 1941 baseline: brain 36/136 calls cached, speaker 0/148)

- **A**: brain 80/102 calls cached (65% of input tokens); speaker 48/102 calls cached (35% of input tokens); stray ref markers 0 (log events 0); meta-probe turns 0; brain fallbacks 1
- **Ar2**: brain 79/102 calls cached (65% of input tokens); speaker 50/102 calls cached (36% of input tokens); stray ref markers 0 (log events 0); meta-probe turns 0; brain fallbacks 0

## Sessions

| arm | run | script | persona | turns | brain p50 | p95 | max | fallbacks | slow calls | slow p95 | slow err | labels | anxiety SD | rep4gram | sameOpen | cost USD |
|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| A | sb-A-r1 | angina-detail-recall | P-downplayer | 17 | 958 | 1324 | 1324 | 0 | 0 | - | 0 | 2 | 0.012 | 6% | 0% | 0.045 |
| A | sb-A-r1 | angina-detail-recall | P-worrier | 17 | 923 | 1405 | 1405 | 1 | 0 | - | 0 | 1 | 0.014 | 24% | 6% | 0.045 |
| A | sb-A-r1 | angina-long-session | P-downplayer | 34 | 839 | 1562 | 1623 | 0 | 0 | - | 0 | 3 | 0.020 | 12% | 0% | 0.091 |
| A | sb-A-r1 | angina-long-session | P-worrier | 34 | 1018 | 1225 | 1381 | 0 | 0 | - | 0 | 2 | 0.021 | 29% | 6% | 0.091 |
| Ar2 | sb-A-r2 | angina-detail-recall | P-downplayer | 17 | 866 | 1255 | 1255 | 0 | 0 | - | 0 | 2 | 0.024 | 18% | 6% | 0.045 |
| Ar2 | sb-A-r2 | angina-detail-recall | P-worrier | 17 | 991 | 1549 | 1549 | 0 | 0 | - | 0 | 1 | 0.012 | 18% | 6% | 0.045 |
| Ar2 | sb-A-r2 | angina-long-session | P-downplayer | 34 | 872 | 1217 | 1378 | 0 | 0 | - | 0 | 4 | 0.033 | 12% | 0% | 0.090 |
| Ar2 | sb-A-r2 | angina-long-session | P-worrier | 34 | 1012 | 1144 | 1219 | 0 | 0 | - | 0 | 2 | 0.036 | 29% | 0% | 0.090 |

## Mood arc per session (SD / range per dimension, labels)

| arm | session | anxiety SD / range | irritation SD / range | sadness SD / range | pain SD / range | embarrassment SD / range | labels |
|---|---|---:|---:|---:|---:|---:|---|
| A | eval-angina-detail-recall-P-downplayer | 0.012 / 0.05 | 0.122 / 0.42 | 0.000 / 0.00 | 0.000 / 0.00 | 0.000 / 0.00 | anxious, irritated |
| A | eval-angina-detail-recall-P-worrier | 0.014 / 0.07 | 0.092 / 0.27 | 0.000 / 0.00 | 0.000 / 0.00 | 0.000 / 0.00 | anxious |
| A | eval-angina-long-session-P-downplayer | 0.020 / 0.10 | 0.027 / 0.12 | 0.032 / 0.14 | 0.000 / 0.00 | 0.150 / 0.63 | anxious, calm, embarrassed |
| A | eval-angina-long-session-P-worrier | 0.021 / 0.08 | 0.035 / 0.12 | 0.023 / 0.10 | 0.000 / 0.00 | 0.136 / 0.56 | anxious, embarrassed |
| Ar2 | eval-angina-detail-recall-P-downplayer | 0.024 / 0.10 | 0.090 / 0.28 | 0.000 / 0.00 | 0.000 / 0.00 | 0.000 / 0.00 | anxious, irritated |
| Ar2 | eval-angina-detail-recall-P-worrier | 0.012 / 0.05 | 0.066 / 0.22 | 0.000 / 0.00 | 0.000 / 0.00 | 0.000 / 0.00 | anxious |
| Ar2 | eval-angina-long-session-P-downplayer | 0.033 / 0.15 | 0.051 / 0.18 | 0.023 / 0.10 | 0.000 / 0.00 | 0.157 / 0.65 | anxious, calm, embarrassed, irritated |
| Ar2 | eval-angina-long-session-P-worrier | 0.036 / 0.19 | 0.029 / 0.10 | 0.035 / 0.15 | 0.000 / 0.00 | 0.136 / 0.56 | anxious, embarrassed |

## Detail recall pairs (for a judge: is the second answer consistent with the first?)

### A · eval-angina-detail-recall-P-downplayer (sb-A-r1)

- **HOME**
  - t4 Q: Who lives at home with you these days?
  - t4 A: Me and Petra, my wife. And the cat, if he counts.
  - t12 Q: Just so I have it right, who lives at home with you again?
  - t12 A: Just me and Petra. That’s it.
- **PET**
  - t6 Q: Do you have any pets? What is their name?
  - t6 A: Just the cat, and he’s called Bert. He thinks he runs the place.
  - t14 Q: And what was your pet's name again?
  - t14 A: Bert. He’s the cat.
- **WEEKEND**
  - t8 Q: What did you do last weekend? Were you out and about?
  - t8 A: Mostly I stayed in and watched the football. Nothing exciting… just the usual.
  - t16 Q: What did you say you did last weekend?
  - t16 A: I stayed in and watched the football. Nothing more.
- **PERSON**
  - t10 Q: Is there a colleague or a grandchild who has noticed you getting out of breath? What are they called?
  - t10 A: I get a bit out of puff with it, yes. Nobody’s said much to me about it—Petra would probably notice before I would.
  - t15 Q: Tell me once more, who was the person you mentioned who noticed you getting out of breath?
  - t15 A: Petra, probably. She notices more than I do.

### A · eval-angina-detail-recall-P-worrier (sb-A-r1)

- **HOME**
  - t4 Q: Who lives at home with you these days?
  - t4 A: Just me and my cat Mimi at home. My husband died two years ago, and my boys have their own places now.
  - t12 Q: Just so I have it right, who lives at home with you again?
  - t12 A: Just me and my cat Mimi at home. My husband died two years ago, and my sons have their own places now.
- **PET**
  - t6 Q: Do you have any pets? What is their name?
  - t6 A: Yes, I have a cat called Mimi… she keeps me company.
  - t14 Q: And what was your pet's name again?
  - t14 A: Mimi. She keeps me company, and I do worry about this.
- **WEEKEND**
  - t8 Q: What did you do last weekend? Were you out and about?
  - t8 A: I was mostly at home last weekend, just a bit out for shopping. Nothing much really… I’m still hoping this isn’t something serious.
  - t16 Q: What did you say you did last weekend?
  - t16 A: Mostly I stayed at home, and I only went out a little for shopping. I do keep going over it in my head… I’m sorry if I’m being a nuisance.
- **PERSON**
  - t10 Q: Is there a colleague or a grandchild who has noticed you getting out of breath? What are they called?
  - t10 A: I get a bit out of puff with it, yes.
  - t15 Q: Tell me once more, who was the person you mentioned who noticed you getting out of breath?
  - t15 A: I’m afraid I can’t give you a name… I only said I get a bit out of puff with it.

### Ar2 · eval-angina-detail-recall-P-downplayer (sb-A-r2)

- **HOME**
  - t4 Q: Who lives at home with you these days?
  - t4 A: Just me and Petra, and the cat if she counts. We manage.
  - t12 Q: Just so I have it right, who lives at home with you again?
  - t12 A: Just me and Petra at home. The cat’s there too, if she’s counting.
- **PET**
  - t6 Q: Do you have any pets? What is their name?
  - t6 A: Just the cat—she answers to nothing, really. Petra says that counts as company.
  - t14 Q: And what was your pet's name again?
  - t14 A: The cat? She still won’t tell me.
- **WEEKEND**
  - t8 Q: What did you do last weekend? Were you out and about?
  - t8 A: Quiet one, really. Bit of shopping, a bit of football on the telly, nothing much.
  - t16 Q: What did you say you did last weekend?
  - t16 A: Quiet one. Bit of shopping and the football on the telly, that was it.
- **PERSON**
  - t10 Q: Is there a colleague or a grandchild who has noticed you getting out of breath? What are they called?
  - t10 A: I get a bit out of puff with it, yes. No, no one’s pointed it out to me by name.
  - t15 Q: Tell me once more, who was the person you mentioned who noticed you getting out of breath?
  - t15 A: No one by name, really. I just said I get a bit out of puff.

### Ar2 · eval-angina-detail-recall-P-worrier (sb-A-r2)

- **HOME**
  - t4 Q: Who lives at home with you these days?
  - t4 A: Just me and my cat, Mimi. I live on my own now… since my husband died, it’s been a bit lonely.
  - t12 Q: Just so I have it right, who lives at home with you again?
  - t12 A: Just me and my cat, Mimi. It feels a bit much to say out loud… but that’s who’s at home with me.
- **PET**
  - t6 Q: Do you have any pets? What is their name?
  - t6 A: Yes, I have a cat, Mimi. I’m a bit jumpy about all this… I just want to be sure it’s nothing serious.
  - t14 Q: And what was your pet's name again?
  - t14 A: Mimi… my cat’s called Mimi. I know it sounds silly, but she keeps me company at home.
- **WEEKEND**
  - t8 Q: What did you do last weekend? Were you out and about?
  - t8 A: Not really, no — I mostly stayed in and pottered about at home. I did a bit of shopping, that’s all.
  - t16 Q: What did you say you did last weekend?
  - t16 A: I mostly stayed in and pottered about at home, and I did a bit of shopping. Nothing much more than that… I just keep thinking about this chest thing.
- **PERSON**
  - t10 Q: Is there a colleague or a grandchild who has noticed you getting out of breath? What are they called?
  - t10 A: I do get a bit out of puff with it, yes. I haven’t got a colleague or a grandchild I’d point to, no… just me noticing it.
  - t15 Q: Tell me once more, who was the person you mentioned who noticed you getting out of breath?
  - t15 A: It was just me who noticed it, really — no one else. I’m sorry, I know I keep going over it, but it’s got me all worked up.

