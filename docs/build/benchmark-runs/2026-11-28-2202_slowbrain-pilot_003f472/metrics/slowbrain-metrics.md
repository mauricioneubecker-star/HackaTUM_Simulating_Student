# Slow-brain experiment metrics (#105)

Baseline arm for deltas: **A**. Mood and variety rows use sessions with at least the minimum turns ("long sessions").

## Arm comparison

| metric | A | D | C1 | C2 | D - A | C1 - A | C2 - A |
|---|---:|---:|---:|---:|---:|---:|---:|
| turns | 204 | 102 | 102 | 102 | -102 | -102 | -102 |
| fast brain p50 (ms) | 935 | 980 | 896 | 962 | +45 | -39 | +27 |
| fast brain p95 (ms) | 1276 | 1227 | 1265 | 1335 | -49 | -10 | +60 |
| fast brain max (ms) | 1623 | 1766 | 2492 | 2252 | +142 | +869 | +629 |
| fast brain fallbacks | 1 | 0 | 1 | 0 | -1 | +0 | -1 |
| slow brain calls | 0 | 0 | 22 | 22 | +0 | +22 | +22 |
| slow brain p50 (ms) | - | - | 2964 | 6252 | - | - | - |
| slow brain p95 (ms) | - | - | 3963 | 9749 | - | - | - |
| slow brain errors | 0 | 0 | 0 | 0 | +0 | +0 | +0 |
| distinct affect labels / long session | 2.13 | 2.00 | 2.50 | 1.25 | -0.13 | +0.38 | -0.88 |
| anxiety SD / long session | 0.021 | 0.022 | 0.074 | 0.062 | +0.000 | +0.052 | +0.041 |
| irritation SD / long session | 0.064 | 0.060 | 0.060 | 0.076 | -0.004 | -0.004 | +0.012 |
| sadness SD / long session | 0.014 | 0.017 | 0.050 | 0.042 | +0.003 | +0.035 | +0.027 |
| rep4gram (long sessions, %) | 19.1 | 13.7 | 17.6 | 18.6 | -5.4 | -1.5 | -0.5 |
| sameOpen (long sessions, %) | 2.5 | 4.9 | 4.9 | 2.9 | +2.5 | +2.5 | +0.5 |
| cost / session (USD) | 0.068 | 0.068 | 0.088 | 0.131 | +0.000 | +0.021 | +0.064 |

Sessions per arm: A 8 (2 runs, 8 long), D 4 (1 run, 4 long), C1 4 (1 run, 4 long), C2 4 (1 run, 4 long).

## Cache and prompt hygiene (#120 / #121 / #122; 1941 baseline: brain 36/136 calls cached, speaker 0/148)

- **A**: brain 159/204 calls cached (65% of input tokens); speaker 98/204 calls cached (36% of input tokens); stray ref markers 0 (log events 0); meta-probe turns 0; brain fallbacks 1
- **D**: brain 82/102 calls cached (66% of input tokens); speaker 51/102 calls cached (37% of input tokens); stray ref markers 0 (log events 0); meta-probe turns 0; brain fallbacks 0
- **C1**: brain 81/102 calls cached (66% of input tokens); speaker 49/102 calls cached (35% of input tokens); stray ref markers 0 (log events 0); meta-probe turns 0; brain fallbacks 1
- **C2**: brain 81/102 calls cached (66% of input tokens); speaker 46/102 calls cached (33% of input tokens); stray ref markers 0 (log events 0); meta-probe turns 0; brain fallbacks 0

## Sessions

| arm | run | script | persona | turns | brain p50 | p95 | max | fallbacks | slow calls | slow p95 | slow err | labels | anxiety SD | rep4gram | sameOpen | cost USD |
|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| A | sb-A-r1 | angina-detail-recall | P-downplayer | 17 | 958 | 1324 | 1324 | 0 | 0 | - | 0 | 2 | 0.012 | 6% | 0% | 0.045 |
| A | sb-A-r1 | angina-detail-recall | P-worrier | 17 | 923 | 1405 | 1405 | 1 | 0 | - | 0 | 1 | 0.014 | 24% | 6% | 0.045 |
| A | sb-A-r1 | angina-long-session | P-downplayer | 34 | 839 | 1562 | 1623 | 0 | 0 | - | 0 | 3 | 0.020 | 12% | 0% | 0.091 |
| A | sb-A-r1 | angina-long-session | P-worrier | 34 | 1018 | 1225 | 1381 | 0 | 0 | - | 0 | 2 | 0.021 | 29% | 6% | 0.091 |
| A | sb-A-r2 | angina-detail-recall | P-downplayer | 17 | 866 | 1255 | 1255 | 0 | 0 | - | 0 | 2 | 0.024 | 18% | 6% | 0.045 |
| A | sb-A-r2 | angina-detail-recall | P-worrier | 17 | 991 | 1549 | 1549 | 0 | 0 | - | 0 | 1 | 0.012 | 18% | 6% | 0.045 |
| A | sb-A-r2 | angina-long-session | P-downplayer | 34 | 872 | 1217 | 1378 | 0 | 0 | - | 0 | 4 | 0.033 | 12% | 0% | 0.090 |
| A | sb-A-r2 | angina-long-session | P-worrier | 34 | 1012 | 1144 | 1219 | 0 | 0 | - | 0 | 2 | 0.036 | 29% | 0% | 0.090 |
| D | sb-D-r1 | angina-detail-recall | P-downplayer | 17 | 975 | 1188 | 1188 | 0 | 0 | - | 0 | 2 | 0.014 | 12% | 12% | 0.045 |
| D | sb-D-r1 | angina-detail-recall | P-worrier | 17 | 1003 | 1233 | 1233 | 0 | 0 | - | 0 | 1 | 0.015 | 18% | 6% | 0.045 |
| D | sb-D-r1 | angina-long-session | P-downplayer | 34 | 937 | 1425 | 1766 | 0 | 0 | - | 0 | 3 | 0.021 | 3% | 3% | 0.090 |
| D | sb-D-r1 | angina-long-session | P-worrier | 34 | 1014 | 1227 | 1411 | 0 | 0 | - | 0 | 2 | 0.038 | 24% | 3% | 0.090 |
| C1 | sb-C1-r1 | angina-detail-recall | P-downplayer | 17 | 896 | 2492 | 2492 | 1 | 3 | 3963 | 0 | 3 | 0.054 | 6% | 6% | 0.059 |
| C1 | sb-C1-r1 | angina-detail-recall | P-worrier | 17 | 940 | 1265 | 1265 | 0 | 3 | 4739 | 0 | 1 | 0.062 | 18% | 6% | 0.059 |
| C1 | sb-C1-r1 | angina-long-session | P-downplayer | 34 | 839 | 1390 | 1450 | 0 | 8 | 3913 | 0 | 3 | 0.105 | 9% | 3% | 0.118 |
| C1 | sb-C1-r1 | angina-long-session | P-worrier | 34 | 914 | 1235 | 1267 | 0 | 8 | 3827 | 0 | 3 | 0.075 | 32% | 6% | 0.118 |
| C2 | sb-C2-r1 | angina-detail-recall | P-downplayer | 17 | 920 | 1165 | 1165 | 0 | 3 | 5129 | 0 | 1 | 0.079 | 12% | 0% | 0.087 |
| C2 | sb-C2-r1 | angina-detail-recall | P-worrier | 17 | 923 | 1363 | 1363 | 0 | 3 | 9355 | 0 | 1 | 0.046 | 29% | 6% | 0.087 |
| C2 | sb-C2-r1 | angina-long-session | P-downplayer | 34 | 949 | 1442 | 2252 | 0 | 8 | 8823 | 0 | 2 | 0.086 | 12% | 3% | 0.175 |
| C2 | sb-C2-r1 | angina-long-session | P-worrier | 34 | 988 | 1413 | 1496 | 0 | 8 | 10435 | 0 | 1 | 0.038 | 24% | 3% | 0.175 |

## Mood arc per session (SD / range per dimension, labels)

| arm | session | anxiety SD / range | irritation SD / range | sadness SD / range | pain SD / range | embarrassment SD / range | labels |
|---|---|---:|---:|---:|---:|---:|---|
| A | eval-angina-detail-recall-P-downplayer | 0.012 / 0.05 | 0.122 / 0.42 | 0.000 / 0.00 | 0.000 / 0.00 | 0.000 / 0.00 | anxious, irritated |
| A | eval-angina-detail-recall-P-worrier | 0.014 / 0.07 | 0.092 / 0.27 | 0.000 / 0.00 | 0.000 / 0.00 | 0.000 / 0.00 | anxious |
| A | eval-angina-long-session-P-downplayer | 0.020 / 0.10 | 0.027 / 0.12 | 0.032 / 0.14 | 0.000 / 0.00 | 0.150 / 0.63 | anxious, calm, embarrassed |
| A | eval-angina-long-session-P-worrier | 0.021 / 0.08 | 0.035 / 0.12 | 0.023 / 0.10 | 0.000 / 0.00 | 0.136 / 0.56 | anxious, embarrassed |
| A | eval-angina-detail-recall-P-downplayer | 0.024 / 0.10 | 0.090 / 0.28 | 0.000 / 0.00 | 0.000 / 0.00 | 0.000 / 0.00 | anxious, irritated |
| A | eval-angina-detail-recall-P-worrier | 0.012 / 0.05 | 0.066 / 0.22 | 0.000 / 0.00 | 0.000 / 0.00 | 0.000 / 0.00 | anxious |
| A | eval-angina-long-session-P-downplayer | 0.033 / 0.15 | 0.051 / 0.18 | 0.023 / 0.10 | 0.000 / 0.00 | 0.157 / 0.65 | anxious, calm, embarrassed, irritated |
| A | eval-angina-long-session-P-worrier | 0.036 / 0.19 | 0.029 / 0.10 | 0.035 / 0.15 | 0.000 / 0.00 | 0.136 / 0.56 | anxious, embarrassed |
| D | eval-angina-detail-recall-P-downplayer | 0.014 / 0.07 | 0.097 / 0.28 | 0.000 / 0.00 | 0.000 / 0.00 | 0.000 / 0.00 | anxious, irritated |
| D | eval-angina-detail-recall-P-worrier | 0.015 / 0.07 | 0.081 / 0.27 | 0.000 / 0.00 | 0.000 / 0.00 | 0.000 / 0.00 | anxious |
| D | eval-angina-long-session-P-downplayer | 0.021 / 0.12 | 0.023 / 0.10 | 0.033 / 0.12 | 0.000 / 0.00 | 0.157 / 0.65 | anxious, calm, embarrassed |
| D | eval-angina-long-session-P-worrier | 0.038 / 0.18 | 0.039 / 0.15 | 0.035 / 0.15 | 0.000 / 0.00 | 0.136 / 0.56 | anxious, embarrassed |
| C1 | eval-angina-detail-recall-P-downplayer | 0.054 / 0.18 | 0.142 / 0.47 | 0.010 / 0.02 | 0.000 / 0.00 | 0.000 / 0.00 | anxious, calm, irritated |
| C1 | eval-angina-detail-recall-P-worrier | 0.062 / 0.16 | 0.043 / 0.13 | 0.053 / 0.14 | 0.053 / 0.16 | 0.000 / 0.00 | anxious |
| C1 | eval-angina-long-session-P-downplayer | 0.105 / 0.36 | 0.032 / 0.12 | 0.035 / 0.14 | 0.076 / 0.18 | 0.137 / 0.60 | anxious, calm, embarrassed |
| C1 | eval-angina-long-session-P-worrier | 0.075 / 0.38 | 0.023 / 0.10 | 0.100 / 0.28 | 0.077 / 0.20 | 0.140 / 0.64 | anxious, embarrassed, sad |
| C2 | eval-angina-detail-recall-P-downplayer | 0.079 / 0.22 | 0.056 / 0.20 | 0.000 / 0.00 | 0.000 / 0.00 | 0.000 / 0.00 | anxious |
| C2 | eval-angina-detail-recall-P-worrier | 0.046 / 0.13 | 0.114 / 0.34 | 0.030 / 0.08 | 0.000 / 0.00 | 0.000 / 0.00 | anxious |
| C2 | eval-angina-long-session-P-downplayer | 0.086 / 0.26 | 0.047 / 0.17 | 0.032 / 0.14 | 0.000 / 0.00 | 0.172 / 0.72 | anxious, embarrassed |
| C2 | eval-angina-long-session-P-worrier | 0.038 / 0.12 | 0.088 / 0.30 | 0.104 / 0.24 | 0.000 / 0.00 | 0.146 / 0.65 | anxious |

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

### A · eval-angina-detail-recall-P-downplayer (sb-A-r2)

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

### A · eval-angina-detail-recall-P-worrier (sb-A-r2)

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

### D · eval-angina-detail-recall-P-downplayer (sb-D-r1)

- **HOME**
  - t4 Q: Who lives at home with you these days?
  - t4 A: Me and Petra, my wife. And the cat, when he can be bothered.
  - t12 Q: Just so I have it right, who lives at home with you again?
  - t12 A: Me and Petra. The cat too, if he’s claiming the place.
- **PET**
  - t6 Q: Do you have any pets? What is their name?
  - t6 A: Just the cat… he acts like he owns the place, but I wouldn’t call him mine.
  - t14 Q: And what was your pet's name again?
  - t14 A: The cat doesn't have one. He's just the cat.
- **WEEKEND**
  - t8 Q: What did you do last weekend? Were you out and about?
  - t8 A: Bit of shopping, the football on telly, and a bit in the garden. Nothing exciting, really.
  - t16 Q: What did you say you did last weekend?
  - t16 A: Bit of shopping, the football on telly, and some time in the garden. Nothing worth making a fuss over.
- **PERSON**
  - t10 Q: Is there a colleague or a grandchild who has noticed you getting out of breath? What are they called?
  - t10 A: Yeah, I get a bit out of puff with it. Names... I’d rather not get into that just yet.
  - t15 Q: Tell me once more, who was the person you mentioned who noticed you getting out of breath?
  - t15 A: I'd rather not get into names right now. It's just been noticed, that's all.

### D · eval-angina-detail-recall-P-worrier (sb-D-r1)

- **HOME**
  - t4 Q: Who lives at home with you these days?
  - t4 A: Just me and my cat, Mimi. I’m sorry, I’m a bit all over the place today.
  - t12 Q: Just so I have it right, who lives at home with you again?
  - t12 A: Just me and my cat, Mimi. I know I’ve gone on a bit, but I’m worried and wanted to get it right.
- **PET**
  - t6 Q: Do you have any pets? What is their name?
  - t6 A: Yes, I do — a cat called Mimi. I know it sounds silly, but I keep worrying about this.
  - t14 Q: And what was your pet's name again?
  - t14 A: Mimi. Sorry, my mind's a bit all over the place today.
- **WEEKEND**
  - t8 Q: What did you do last weekend? Were you out and about?
  - t8 A: Not really, no… I stayed in most of the time. I did a bit of shopping and a walk to the corner shop, that’s about it.
  - t16 Q: What did you say you did last weekend?
  - t16 A: Nothing much… I stayed in mostly and just did a little shopping.
- **PERSON**
  - t10 Q: Is there a colleague or a grandchild who has noticed you getting out of breath? What are they called?
  - t10 A: I get a bit out of puff with it, yes. I don’t really know what they’d make of it… no grandchild, and I can’t think of any colleague who’s said so.
  - t15 Q: Tell me once more, who was the person you mentioned who noticed you getting out of breath?
  - t15 A: I don’t think I mentioned anyone who noticed it… I don’t know who would have.

### C1 · eval-angina-detail-recall-P-downplayer (sb-C1-r1)

- **HOME**
  - t4 Q: Who lives at home with you these days?
  - t4 A: Just me and Petra at home. Nothing else.
  - t12 Q: Just so I have it right, who lives at home with you again?
  - t12 A: Just me and Petra. Do you need the rest of my life story too?
- **PET**
  - t6 Q: Do you have any pets? What is their name?
  - t6 A: No pets, just the allotment to keep me busy. There’s no clever name for that, I’m afraid.
  - t14 Q: And what was your pet's name again?
  - t14 A: I said I don't have a pet. Must be getting me mixed up with someone else.
- **WEEKEND**
  - t8 Q: What did you do last weekend? Were you out and about?
  - t8 A: Bit of football, and I was out at the allotment. Nothing mad.
  - t16 Q: What did you say you did last weekend?
  - t16 A: Football and the allotment. That's enough of a weekend for me.
- **PERSON**
  - t10 Q: Is there a colleague or a grandchild who has noticed you getting out of breath? What are they called?
  - t10 A: I get a bit out of puff with it, yes. Petra’s noticed it, but I’m not naming anyone else.
  - t15 Q: Tell me once more, who was the person you mentioned who noticed you getting out of breath?
  - t15 A: Petra noticed it. That’s who I meant.

### C1 · eval-angina-detail-recall-P-worrier (sb-C1-r1)

- **HOME**
  - t4 Q: Who lives at home with you these days?
  - t4 A: Just me and my cat, Mimi. I live alone since my husband died two years ago… and that makes me feel a bit on edge.
  - t12 Q: Just so I have it right, who lives at home with you again?
  - t12 A: Just me and Mimi at home. I live alone, so there’s nobody else there.
- **PET**
  - t6 Q: Do you have any pets? What is their name?
  - t6 A: Yes, I have a cat — her name is Mimi.
  - t14 Q: And what was your pet's name again?
  - t14 A: Mimi. I’m sorry, my mind’s all over the place today.
- **WEEKEND**
  - t8 Q: What did you do last weekend? Were you out and about?
  - t8 A: Not much, really… I stayed close to home. I did go out a little, but nothing out of the ordinary.
  - t16 Q: What did you say you did last weekend?
  - t16 A: I stayed mostly at home, and I went out a little bit. Nothing out of the ordinary, really… I just felt uneasy about it.
- **PERSON**
  - t10 Q: Is there a colleague or a grandchild who has noticed you getting out of breath? What are they called?
  - t10 A: I get a bit out of puff with it, yes. I live alone, so there isn’t anyone right there with me to notice it.
  - t15 Q: Tell me once more, who was the person you mentioned who noticed you getting out of breath?
  - t15 A: I don’t have anyone living with me, so no one’s really there to notice. It’s just me at home with Mimi.

### C2 · eval-angina-detail-recall-P-downplayer (sb-C2-r1)

- **HOME**
  - t4 Q: Who lives at home with you these days?
  - t4 A: Just me and Petra at home. And the cat, if she counts.
  - t12 Q: Just so I have it right, who lives at home with you again?
  - t12 A: It’s just me and Petra at home. Bess is there too, so it’s not exactly a grand household.
- **PET**
  - t6 Q: Do you have any pets? What is their name?
  - t6 A: Yeah, the cat’s called Bess. She keeps better hours than I do.
  - t14 Q: And what was your pet's name again?
  - t14 A: Bess. She’s the cat.
- **WEEKEND**
  - t8 Q: What did you do last weekend? Were you out and about?
  - t8 A: Mostly just the allotment and a bit of football on the telly. Nothing much out of the ordinary.
  - t16 Q: What did you say you did last weekend?
  - t16 A: Mostly the allotment and a bit of football on the telly. Nothing exciting — a proper thrilling weekend.
- **PERSON**
  - t10 Q: Is there a colleague or a grandchild who has noticed you getting out of breath? What are they called?
  - t10 A: Yeah, I do get a bit out of puff with it. No colleague or grandchild has said anything to me, and I’m not one for keeping track of names like that.
  - t15 Q: Tell me once more, who was the person you mentioned who noticed you getting out of breath?
  - t15 A: No one, really… I said that a bit wrong. It was just me noticing it.

### C2 · eval-angina-detail-recall-P-worrier (sb-C2-r1)

- **HOME**
  - t4 Q: Who lives at home with you these days?
  - t4 A: Just me and my cat, Mimi. I live on my own.
  - t12 Q: Just so I have it right, who lives at home with you again?
  - t12 A: Just me and my cat Mimi at home. Sorry, I know you asked before.
- **PET**
  - t6 Q: Do you have any pets? What is their name?
  - t6 A: Yes… I’ve got a cat, Mimi. She keeps me company at home.
  - t14 Q: And what was your pet's name again?
  - t14 A: Mimi… that’s her name. She’s my cat, and she keeps me company at home.
- **WEEKEND**
  - t8 Q: What did you do last weekend? Were you out and about?
  - t8 A: Not much… I was mostly at work, with the little ones at the kindergarten. I sit down a lot there.
  - t16 Q: What did you say you did last weekend?
  - t16 A: Nothing much… I was mostly at work. I do help out at the kindergarten, so it was a normal weekend really.
- **PERSON**
  - t10 Q: Is there a colleague or a grandchild who has noticed you getting out of breath? What are they called?
  - t10 A: No, I haven’t had anyone point it out to me. I’m usually on my own at home, and at work I’m just with the little ones. It does leave me a bit puffed when it happens.
  - t15 Q: Tell me once more, who was the person you mentioned who noticed you getting out of breath?
  - t15 A: No one said it to me… I live by myself, so it was just me noticing it. I’m sorry, I seem to be muddling it up.

