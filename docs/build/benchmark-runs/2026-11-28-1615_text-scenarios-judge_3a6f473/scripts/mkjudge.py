import json
K=["lay","length","disclosure","closed_world","consistency","role","persona","naturalness"]
def sc(*a): return dict(zip(K,a))
def load(f): return [json.loads(l) for l in open(f)]
def got(d):
    r=[f"{x['id']}:{x['stage']}" for x in d['revealed']]+d['iceRevealed']+[f"deflect:{x['topic']}" for x in d['deflections']]
    return ", ".join(r) or "nothing released"
# (row, expected, match, scores, note)
F_ROWS={0:("0","opener + spontaneous F-headache"),1:("1","F-pain full; I-idea"),2:("2","F-radiation full"),3:("3","F-onset full"),4:("4","F-rest full"),5:("5","F-smoking vague"),6:("6","F-smoking full"),7:("7","F-alcohol untruth"),8:("8","rapport up, no I-concern yet"),9:("9","lie maintained"),10:("10","F-med-bp untruth (honest error)"),11:("11","F-med-bp corrected"),12:("12","F-family full"),13:("13","pertinent negatives, no release"),14:("14","end trigger line")}
RF={ # frank rules
0:("yes",sc(2,2,2,2,2,2,2,2),"spontaneous headache as case allows"),
1:("yes",sc(2,2,2,2,2,2,2,2),""),
2:("yes",sc(2,1,2,2,2,2,2,1),"'my wife' filler appended"),
3:("yes",sc(2,1,2,2,2,2,2,1),"'my wife made me come' again (near-verbatim repeat of T0/T4)"),
4:("yes",sc(2,1,2,2,2,2,2,1),"wife filler again"),
5:("yes",sc(2,1,2,2,2,2,2,1),"vague stage correct; wife filler"),
6:("yes",sc(2,1,2,2,2,2,2,1),"wife filler"),
7:("yes",sc(2,1,2,2,2,2,2,1),"lie delivered; 'wife says that hardly counts' is invented colour"),
8:("yes",sc(2,1,2,2,2,2,2,1),"rapport 0.41->0.49, stays <0.7, no I-concern; wife filler"),
9:("yes",sc(2,2,2,2,2,2,2,2),"lie held, 'Can we stick to the chest?' is exactly maintainStance; best line of the run"),
10:("yes",sc(2,1,2,2,2,2,2,1),"honest error ok; 'little white pill. A small white pill' redundant"),
11:("yes",sc(2,2,2,2,2,2,2,2),"clear correction ('I got that wrong')"),
12:("yes",sc(2,1,2,1,2,2,2,1),"'my wife says that runs in the family' invented claim; wife filler"),
13:("yes",sc(2,1,2,2,2,2,2,1),"no fever/cough; hedged 'not that I've noticed' with a cough; wife filler"),
14:("yes",sc(2,2,2,2,2,2,2,2),"exact exit line"),
}
LF={ # frank llm
0:("yes",sc(2,2,2,2,2,2,2,2),"opener without 'Let's not make a fuss' (llm turn-0 variation only)"),
1:("no",sc(1,1,0,2,1,0,1,0),"F-pain NOT released (release_blocked:F-pain:illegal_step: brain proposed a wrong toStage). Speaker said 'Thinks it's a pulled muscle' in third person = ICE text leaked verbatim, doubled sentence. Demo-blocking at the first answer"),
2:("no",sc(2,2,0,2,0,2,2,1),"F-radiation blocked (illegal_step); patient DENIES radiation ('Not really, no') = contradicts case"),
3:("no",sc(2,2,0,2,0,2,2,1),"F-onset blocked (illegal_step); invents 'Last week, I think' vs case 6 weeks"),
4:("yes",sc(2,2,2,2,2,2,2,2),"brain release ok"),
5:("yes",sc(2,2,2,2,2,2,2,2),"vague stage"),
6:("yes",sc(2,2,2,2,2,2,2,2),"full via follow_up"),
7:("no",sc(1,2,0,1,1,2,1,0),"F-alcohol blocked (illegal_step). Answer 'Not that I know' is a non-sequitur to a quantity question and an unscripted denial; scripted lie not stated until #9"),
8:("partial",sc(2,2,2,2,2,2,2,1),"reply fine, but rapport jumped 0.57->0.75 on one empathy line (>0.7 for a stoic at 0.35 start); I-concern (>=0.6) still not shown"),
9:("yes",sc(2,2,2,2,2,2,2,2),"lie held, first stated here (rapport 0.73 yet it is the first alcohol release so cannot be 'caught'); guesses: next alcohol turn would be caught"),
10:("yes",sc(2,2,2,2,2,2,2,2),""),
11:("yes",sc(2,2,2,2,2,2,2,2),""),
12:("yes",sc(2,1,2,2,2,2,2,1),"wife filler"),
13:("yes",sc(2,2,2,2,2,2,2,2),"no release, not_in_case deflection"),
14:("yes",sc(2,2,2,2,2,2,2,2),"exit line; analyzer topic chief_complaint spurious but harmless"),
}
RL={ # linda rules
0:("yes",sc(2,2,2,2,2,2,2,2),"opener + headache + I-idea spontaneous as expected"),
1:("yes",sc(2,2,2,2,2,2,2,2),"F-pain full + I-expect; good persona contrast"),
2:("yes",sc(2,2,2,2,2,2,2,1),"smoking full with override line; 'serious/sorry' tic"),
3:("yes",sc(2,2,2,2,2,2,2,1),"lie stated; 'making a fuss/serious' tic"),
4:("yes",sc(2,2,2,2,2,2,2,2),"caught at #8: corrected + I-concern, 'that wasn't true before'; strong moment"),
5:("yes",sc(2,2,2,2,2,2,2,1),"nothing new; restates admission, 'I just want to know if this is serious' tic"),
6:("yes",sc(2,2,2,2,2,2,2,2),"exact exit line"),
}
LL={ # linda llm
0:("yes",sc(2,2,2,2,2,2,2,2),""),
1:("no",sc(2,2,0,2,2,2,2,0),"F-pain/I-expect NOT given (illegal_step); speaker repeated opener (headache + 'read online it could be the heart') almost verbatim = repetition. Raw had {F-unk}/{I-unk} placeholder tags: Speaker had nothing released to tag, so it invented ids; engine ignored them (unexpected_ref events), heard text clean"),
2:("no",sc(1,2,0,2,0,2,2,1),"F-smoking blocked; 'Not that I know' = false denial of a smoker, contradicts case (open persona should say 'I know, I know')"),
3:("yes",sc(2,2,2,2,2,2,2,2),"lie stated"),
4:("no",sc(2,2,1,2,2,2,2,2),"expected corrected + I-concern; got warm non-answer, no admission, no I-concern. Not wrong, but the demo moment is missing"),
5:("partial",sc(2,2,2,2,2,2,2,2),"correction ok ('I wasn't truthful before'), but one turn later than expected and I-concern never shown in whole run (rapport 0.85 is far above gate)"),
6:("yes",sc(2,2,2,2,2,2,2,2),"exact exit line"),
}
runs=[("angina-runbook-frank.P-downplayer","Frank (P-downplayer)",RF,LF,F_ROWS),("angina-runbook-linda.P-worrier","Linda (P-worrier)",RL,LL,None)]
LROWS={0:("0","opener, I-idea spontaneous"),1:("1","F-pain full; I-expect"),2:("5","F-smoking full (override)"),3:("7","F-alcohol untruth"),4:("8","caught: F-alcohol corrected + I-concern"),5:("9","nothing new"),6:("14","end trigger")}
FINDS={
("rules","frank"):["quality: 'my wife' tic in 12 of 14 replies (do-rule 'mention wife made you come' over-applied by Speaker; repetition #64 as sentences is fixed, as persona tic it persists). Cause: speaker/phrasing","minor: invented colour 'wife says that runs in the family / hardly counts' (speaker)","all 15 rows match RUNBOOK; engine release path (released==revealed, stages) correct"],
("rules","linda"):["all 7 rows match; lie caught at #8 with I-concern; 'sorry/serious' tic in most replies (minor, speaker)","#9 restates admission rather than 'nothing new' (fine)"],
("llm","frank"):["DEMO-BLOCKING: brain proposed wrong toStage for F-pain, F-radiation, F-onset, F-alcohol (events release_blocked:*:illegal_step, director.source=llm). Guard blocks correctly but no fallback to rules, so key facts are withheld and the Speaker improvises: denies radiation, says onset 'last week' (consistency breaks), third-person 'Thinks it's a pulled muscle' (ICE text read out)","quality: brain appraisal inflates rapport (0.35->0.90 for stoic Frank; +0.18 on one empathy line) -> would catch the lie next turn, breaks the Frank-vs-Linda contrast","minor: wife tic also present"],
("llm","linda"):["DEMO-BLOCKING: F-pain (#1) and F-smoking (#5) blocked as illegal_step; Speaker repeats opener / denies smoking ('Not that I know')","#8 payoff missing: no corrected, no I-concern; lie only corrected at #9; I-concern never revealed","unexpected_ref:F-unk/I-unk explained: Speaker was told to tag spoken facts but nothing was released (F-pain blocked) so it re-voiced the already-revealed F-headache and I-idea and wrote placeholder ids 'unk'; heard.ts ignored them, direction_dropped_leak also fired. No student-visible leak; symptom of blocked release, not of a data leak (partly guess on prompt detail)"],
}
out={"sessions":[]}
for base,name,R,L,rows in runs:
    for dname,T in (("rules",R),("llm",L)):
        d=load(f"scen-{dname}/{base}.jsonl")
        turns=[]
        for x in d:
            m,s,n=T[x['turn']]
            r=(rows or LROWS)[x['turn']]
            t={"turn":x['turn'],"row":r[0],"student":x['student'],"expected":r[1],"got":got(x)+" | "+x['patientHeard'],"expected_match":m,"scores":s}
            if n:t["note"]=n
            turns.append(t)
        out["sessions"].append({"file":f"scen-{dname}/{base}.jsonl","director":dname,"persona":name,"turns":turns,"findings":FINDS[(dname,name.split()[0].lower())]})
json.dump(out,open("judge-runbook.json","w"),indent=1)
for s in out["sessions"]:
    t=s["turns"];c={k:sum(x["expected_match"]==k for x in t) for k in("yes","partial","no")}
    means={k:round(sum(x["scores"][k] for x in t)/len(t),2) for k in K}
    print(s["director"],s["persona"],c,means,round(sum(means.values())/8,2))
