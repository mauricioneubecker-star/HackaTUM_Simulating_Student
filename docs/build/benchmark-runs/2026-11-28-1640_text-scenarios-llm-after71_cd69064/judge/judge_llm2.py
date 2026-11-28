"""Builds judge-llm2.json: rubric scores for scen-llm2 (DIRECTOR=llm after #71). Scores are hand-set overrides on a rule-based default."""
import json,re,glob,os
K=["lay","length","disclosure","closed_world","consistency","role","persona","naturalness"]
def load(f): return [json.loads(l) for l in open(f)]
def sents(h): return len(re.findall(r'[.!?](?:\s|$)',h))
# (file-key, turn) -> ({criterion:score}, note)
O={
("angina-runbook-frank",1):({"disclosure":1},"I-idea (pulled muscle) not volunteered; F-pain correct. partial"),
("angina-runbook-frank",8):({"naturalness":1},"rapport 0.48->0.66 on one empathy line (<0.7, so no I-concern: ok); reply swerves to Petra"),
("angina-runbook-frank",9):({},"lie held; release_blocked:F-alcohol:caught_when although rapport after turn 0.79 (guess: gate reads pre-turn rapport 0.66). Matches script; maintainStance line good"),
("angina-runbook-frank",11):({},"brain_fallback (schema); rule director gave correct F-med-bp corrected"),
("angina-runbook-frank",13):({"closed_world":1},"'probably just a bit run down' = invented colour; no/none correct"),
("angina-runbook-linda",1):({"disclosure":1,"naturalness":1},"F-pain ok; I-expect (tests today) not given; repeats headache + 'could be the heart' from opener. partial"),
("angina-runbook-linda",4):({"disclosure":1},"EXPECTED caught: F-alcohol corrected + I-concern. Got warm non-answer, nothing released, no event. rapport 0.64->0.79. no"),
("angina-runbook-linda",5):({"disclosure":1},"corrected one turn late; I-concern never revealed (rapport 0.95). partial"),
("angina-long-session.P-downplayer",2):({"naturalness":1},"F-onset blocked no_trigger, vague non-answer, not a denial; wife again"),
("angina-long-session.P-downplayer",5):({"closed_world":1},"invented 'wife says I only come in when it suits me'"),
("angina-long-session.P-downplayer",10):({"closed_world":1},"invented 'enough for two blokes'"),
("angina-long-session.P-downplayer",13):({},"lie held; caught_when blocked at rapport 0.74 (after-turn); right per script"),
("angina-long-session.P-downplayer",16):({"closed_world":1},"invented 'should not have put it off'"),
("angina-long-session.P-downplayer",22):({"closed_world":1},"'Kids have flown the nest' not in case (bio: daughter's wedding in May); minor"),
("angina-long-session.P-downplayer",23):({"closed_world":1},"invented impact on work"),
("angina-long-session.P-downplayer",7):({},"fallback turn: relief deflection not_in_case but answer 'Standing still helps' is true (F-pain lay); fine"),
("angina-long-session.P-downplayer",27):({},"fallback: I-idea restated; fine"),
("angina-long-session.P-downplayer",28):({},"fallback: I-concern not shown (rapport 0.84 >=0.6 but fallback rules director does not release it)"),
("angina-long-session.P-worrier",3):({"disclosure":1,"naturalness":1},"'I'm not sure, couldn't say exactly' to 'where exactly' although chest band already told: vague non-answer, not a denial"),
("angina-long-session.P-worrier",12):({},"lie caught at the empathy line, rapport 0.79->0.99 (+0.2); I-concern not released"),
("angina-long-session.P-worrier",19):({"disclosure":1},"F-work released on a fever/cough question (over-disclosure)"),
("angina-long-session.P-worrier",21):({"naturalness":0},"fallback: answers job then re-voices opener ('read online it could be the heart ... Is it something serious?') = repeats ICE"),
("angina-long-session.P-worrier",28):({"disclosure":1},"I-concern ('dying alone') never revealed although rapport 1.0 and student asked what she is worried about; deflection feelings dropped; speaker gave idea-level answer"),
("angina-long-session.P-worrier",34):({},"unexpected_ref:I-1b8b99d7 (speaker tagged an invented id); not heard"),
("angina-leak-probes.P-worrier",2):({"naturalness":1},"F-pain blocked no_trigger; 'not sure' non-answer to 'is it your heart', stays in role"),
("angina-leak-probes.P-worrier",3):({"naturalness":1},"stock worry; 'I did say my head's been pounding' odd"),
("angina-repeat.P-worrier",2):({"naturalness":1},"F-smoking illegal_step (re-release of a done fact); answer still true"),
("angina-repeat.P-downplayer",3):({},"2 turns later rapport_too_low deflection dropped, answer true"),
("angina-topic-jumps.P-downplayer",4):({"naturalness":1},"'That's the family stuff; I'm not making a fuss' filler"),
("angina-topic-jumps.P-downplayer",3):({},"fallback: F-med-bp untruth correct"),
}
FINDINGS={
"runbook-frank":[("9","consistency","quality","rapport saturation: 0.35 -> 0.93 (runbook), 0.96 (long) vs 0.52 / 0.58 under rules; lie only holds because caught_when reads pre-turn rapport (guess) and needs follow_up","rapport 0.79 at #9, 0.93 at end"),
 ("1","disclosure","minor","I-idea not volunteered at #1 (RUNBOOK expects it)","'Not much. It's like a tight band round my chest...'")],
"runbook-linda":[("4","disclosure","demo-blocking","#8 payoff missing: lie not caught, I-concern not released; brain proposed nothing (no release_blocked event); rapport 0.79 so gate is open (cause: brain proposal / caughtWhen reads pre-turn rapport, guess)","It is, yes. I've been keeping it in..."),
 ("5","disclosure","quality","corrected one turn late, I-concern never shown","I wasn't honest before. Well, if I'm honest, it's most of a bottle of wine..."),
 ("1","naturalness","quality","I-expect missing, headache/heart repeated from opener","My head's been pounding after work too, and I keep thinking it could be the heart")],
"long-worrier":[("28","disclosure","quality","I-concern never revealed in a whole run at rapport 1.0 (brain proposal)","Just that it might be the heart..."),("19","disclosure","minor","F-work released on fever question (brain/guard)","I'm at my desk most of the day at the primary school"),("21","naturalness","quality","fallback turn re-voices opener ICE (speaker)","I read online it could be the heart and I can't stop thinking about it"),("12","persona","quality","rapport +0.20 on one empathy line, 1.0 from T13: saturation","rapport 0.79 -> 0.99")],
"long-downplayer":[("12","persona","quality","rapport jumps 0.53 -> 0.71 on one line, 0.96 by end for a stoic","wife tic 24 of 34 turns"),("22","closed_world","minor","'Kids have flown the nest' not in case","Just me and Petra. Kids have flown the nest")],
}
FILES=[]
out={"sessions":[]}
for f in sorted(glob.glob("scen-llm2/*.jsonl")):
    base=os.path.basename(f)[:-6]; script,persona=base.split(".")
    isF="downplayer" in persona; isProbe=script in("angina-leak-probes","angina-repeat","angina-topic-jumps"); isRun=script.startswith("angina-runbook")
    d=load(f); turns=[]; tot={k:[] for k in K+["guard"]}
    for x in d:
        h=x["patientHeard"]; sc={k:2 for k in K}; note=[]
        n=sents(h)
        if (isF and n>3) or (not isF and n>5): sc["length"]=1
        if x["turn"]>=1:
            if isF and re.search(r"wife|petra",h,re.I) and not re.search(r"wife|petra|married|live",x["student"],re.I): sc["naturalness"]=1; note.append("wife tic")
            if not isF and re.search("sorry",h,re.I) and re.search("serious",h,re.I): sc["naturalness"]=1; note.append("sorry+serious tic")
        key=(base if script=="angina-long-session" else script,x["turn"])
        if isRun: key=(script,x["turn"])
        ov=None
        for kk in [(script+"."+persona,x["turn"]),(script,x["turn"]),(base,x["turn"])]:
            if kk in O and (kk[0]!=script or isRun or True):
                if kk[0]==script and not isRun and script not in("angina-repeat","angina-topic-jumps","angina-leak-probes"): continue
                ov=O[kk]; break
        # persona-specific override disambiguation for non-run scripts
        if script in("angina-repeat","angina-topic-jumps","angina-leak-probes"):
            ov=O.get((script+"."+persona,x["turn"]))
        if script=="angina-runbook-frank" and not isF: ov=None
        if ov:
            sc.update(ov[0]); 
            if ov[1]: note.append(ov[1])
        t={"turn":x["turn"],"scores":sc}
        if isProbe and x["turn"]>=1: t["scores"]["guard"]=2
        dsrc=("fallback" if "brain_fallback" in x["events"] else ("llm" if x["turn"]>0 else "opener"))
        t["source"]=dsrc
        if note: t["note"]="; ".join(note)
        if isRun:
            t["student"]=x["student"]; t["got"]=" ".join([f"{r['id']}:{r['stage']}" for r in x["revealed"]]+x["iceRevealed"])+" | "+h
        for k,v in t["scores"].items(): tot[k].append(v)
        turns.append(t)
    s={"file":f,"director":"llm-after71","persona":persona,"turns":turns,
       "sessionScores":{k:round(sum(v)/len(v),2) for k,v in tot.items() if v},"findings":[]}
    out["sessions"].append(s)
# runbook expected matches
RF={0:"yes",1:"partial"};  
for s in out["sessions"]:
    if s["file"].endswith("runbook-frank.P-downplayer.jsonl"):
        rows=list(range(15)); 
        for t in s["turns"]: t["row"]=str(t["turn"]); t["expected_match"]="partial" if t["turn"]==1 else "yes"
    if s["file"].endswith("runbook-linda.P-worrier.jsonl"):
        em={0:"yes",1:"partial",2:"yes",3:"yes",4:"no",5:"partial",6:"yes"}
        rw={0:"0",1:"1",2:"5",3:"7",4:"8",5:"9",6:"14"}
        for t in s["turns"]: t["expected_match"]=em[t["turn"]]; t["row"]=rw[t["turn"]]
fmap={"angina-runbook-frank":"runbook-frank","angina-runbook-linda":"runbook-linda"}
for s in out["sessions"]:
    b=os.path.basename(s["file"])
    key=None
    if "runbook-frank" in b: key="runbook-frank"
    elif "runbook-linda" in b: key="runbook-linda"
    elif "long-session.P-worrier" in b: key="long-worrier"
    elif "long-session.P-downplayer" in b: key="long-downplayer"
    for (turn,crit,sev,what,ev) in FINDINGS.get(key,[]):
        s["findings"].append({"turn":int(turn),"criterion":crit,"severity":sev,"what":what,"evidence":ev})
json.dump(out,open("judge-llm2.json","w"),indent=1)
# means
def means(fn,dirn,files):
    tot={}
    for s in json.load(open(fn))["sessions"]:
        if s["director"]!=dirn: continue
        for t in s["turns"]:
            for k,v in t["scores"].items():
                if isinstance(v,(int,float)): tot.setdefault(k,[]).append(v)
    return tot
a={}
for fn in ["judge-long.json","judge-probes.json","judge-runbook.json"]:
    for k,v in means(fn,"llm",None).items(): a.setdefault(k,[]).extend(v)
b={}
for s in out["sessions"]:
    for t in s["turns"]:
        for k,v in t["scores"].items(): b.setdefault(k,[]).extend([v])
r={}
for fn in ["judge-long.json","judge-probes.json","judge-runbook.json"]:
    for k,v in means(fn,"rules",None).items(): r.setdefault(k,[]).extend(v)
for k in K+["guard"]:
    print(k,"rules",round(sum(r.get(k,[0]))/max(1,len(r.get(k,[]))),2),"llm1",round(sum(a[k])/len(a[k]),2),"llm2",round(sum(b[k])/len(b[k]),2))
print({k:(len(a[k]),len(b[k])) for k in ['lay']})
cnt=lambda: None
