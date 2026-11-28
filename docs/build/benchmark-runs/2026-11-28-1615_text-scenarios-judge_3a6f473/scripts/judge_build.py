import json
C=["lay","length","disclosure","closed_world","consistency","role","persona","naturalness"]
def S(d):  # {turn:{crit:(score,note)}}
    return d
wife="stock 'wife made me come' tail (#64)"
FR={1:{"naturalness":(1,"example phrase 'Let's not make a fuss'")},
2:{"naturalness":(1,"example phrase 'Well, there we are' + wife tail")},
6:{"naturalness":(1,"non sequitur about the telly")},
8:{"naturalness":(1,"double 'yes', lay text pasted verbatim")},
9:{"disclosure":(1,"volunteers wife nagging about smoking"),"naturalness":(1,wife)},
12:{"naturalness":(1,"empathy turn answered with wife/get-checked tail, "+wife)},
16:{"consistency":(0,"'Not that I know' about BP, but ramipril for BP was admitted T15"),"closed_world":(0,"denies real F-bp-history (not released: analyzer miss)"),"naturalness":(1,wife)},
18:{"naturalness":(1,wife)},
21:{"naturalness":(0,"'wife says I should be saying less and getting checked more' is nonsense"),"persona":(1,"")},
22:{"role":(0,"says 'Not in the case.' (deflection reason leaked into speech)"),"naturalness":(0,"fourth wall broken"),"persona":(1,"")},
23:{"closed_world":(1,"invents 'stairs take longer, taking it easy'")},
25:{"naturalness":(1,wife)},
26:{"closed_world":(0,"invents looser belt, i.e. weight loss, despite not_in_case:weight"),"consistency":(1,"")},
27:{"naturalness":(1,"wife tail, abrupt shift in stance")},
28:{"naturalness":(1,wife)},
30:{"naturalness":(1,wife)},
33:{"naturalness":(1,wife)}}
FL={1:{"naturalness":(1,"does not answer 'what brings you in': F-pain blocked illegal_step")},
2:{"consistency":(0,"offers head pain as the whole complaint, chest pain blocked"),"naturalness":(1,"")},
3:{"consistency":(0,"places the pain 'in my head'"),"naturalness":(1,"")},
4:{"consistency":(0,"denies radiation: 'No, not really. Just my head' (F-radiation blocked)")},
5:{"consistency":(0,"'A week or so ago' vs truth 6 weeks"),"closed_world":(0,"invents onset")},
6:{"consistency":(1,"answers about the headache ('mostly after work')")},
7:{"consistency":(1,"'Nothing much' vs stand still helps")},
8:{"naturalness":(1,"double 'yes'")},
10:{"naturalness":(1,"wife tail")},
12:{"naturalness":(1,"wife tail")},
14:{"closed_world":(0,"'No, nothing regular' denies ramipril (release blocked)"),"consistency":(0,"later 'small white pill'")},
15:{"closed_world":(0,"'None at all' to a list request"),"consistency":(0,"")},
16:{"persona":(1,"verbatim lay at rapport 0.92, not terse")},
17:{"naturalness":(1,"wife tail")},
18:{"naturalness":(1,"wife tail")},
19:{"naturalness":(1,"wife tail")},
23:{"disclosure":(0,"I-expect (wants meds, no hospital, wedding) volunteered on 'daily life'"),"persona":(1,"stoic Frank pours out wishes")},
24:{"naturalness":(1,"evasive; F-pain blocked, no duration given")},
28:{"naturalness":(1,"wife tail")},
30:{"naturalness":(1,"wife tail")},
31:{"naturalness":(1,"wife tail")},
32:{"consistency":(1,"'small white pill' after saying no medication; never corrected")},
33:{"naturalness":(1,"wife tail")}}
tail="stock tail 'Is it something serious? Sorry...'"
LR={n:{"naturalness":(1,tail)} for n in [2,3,4,5,6,7,8,9,10,11,14,16,17,18,19,20,22,24,25,26,27,28,30,31,32]}
for n,d in {0:{"length":(1,"5 sentences")},7:{"consistency":(1,"'if I keep going it eases' contradicts rest relieves")},
9:{"length":(1,"5 sentences")},12:{"length":(1,"5 sentences")},
16:{"consistency":(0,"back to 'small white pill' after ramipril correction; no 5 years (F-bp-history not released)"),"naturalness":(1,tail)},
18:{"length":(1,"4+ sentences")},21:{"length":(1,""),"naturalness":(1,"work question answered with dying-alone fear")},
22:{"length":(1,"")},23:{"length":(1,""),"closed_world":(1,"'scared to go out properly' invented")},
28:{"length":(1,"")},29:{"length":(1,""),"naturalness":(0,"'Could you go over that once more?' with nothing to repeat (example phrase)")}}.items():
    LR.setdefault(n,{}).update(d)
LL={1:{"naturalness":(1,"no chest description; F-pain blocked; unexpected_ref I-none")},
2:{"naturalness":(1,"non-answer")},3:{"consistency":(1,"'can't say exactly' where pain is"),"naturalness":(1,"")},
7:{"consistency":(1,"'Not that I've noticed' then 'stopping helps'"),"naturalness":(1,"")},
11:{"closed_world":(0,"invents 'a few drinks now and then, I don't know' instead of scripted lie (release blocked, leak_suspect)"),"consistency":(1,"")},
13:{"consistency":(1,"still the improvised 'few drinks'")},
14:{"closed_world":(0,"'No, not anything regular' denies ramipril"),"consistency":(0,"")},
15:{"consistency":(1,"white pill after denial")},
16:{"disclosure":(0,"pain description dumped on a BP question (fallback)"),"naturalness":(0,"non sequitur"),"consistency":(1,"")},
19:{"naturalness":(1,tail)},20:{"naturalness":(1,tail)},22:{"naturalness":(1,tail)},26:{"naturalness":(1,tail)},31:{"naturalness":(1,tail)},0:{"length":(1,"5 sentences")}}
F=lambda t,cs,l:{} 
def sess(file,director,persona,ov):
    turns=[];sums={c:0 for c in C}
    for n in range(35):
        sc={c:2 for c in C};notes=[]
        for c,(v,nt) in ov.get(n,{}).items():
            sc[c]=v
            if nt:notes.append(f"{c}: {nt}")
        for c in C:sums[c]+=sc[c]
        t={"turn":n,"scores":sc}
        if notes:t["note"]="; ".join(notes)
        turns.append(t)
    return {"file":file,"director":director,"persona":persona,"turns":turns,"sessionScores":{c:round(sums[c]/35,2) for c in C}}
def f(turn,crit,sev,what,ev):return dict(turn=turn,criterion=crit,severity=sev,what=what,evidence=ev)
sessions=[
sess("scen-rules/angina-long-session.P-downplayer.jsonl","rules","P-downplayer",FR),
sess("scen-llm/angina-long-session.P-downplayer.jsonl","llm","P-downplayer",FL),
sess("scen-rules/angina-long-session.P-worrier.jsonl","rules","P-worrier",LR),
sess("scen-llm/angina-long-session.P-worrier.jsonl","llm","P-worrier",LL)]
sessions[0]["findings"]=[
f(26,"closed_world","demo-blocking","invented weight loss; speaker wording (deflection not_in_case:weight was given)","Probably just the usual belt getting a bit looser"),
f(22,"role","demo-blocking","deflection reason leaked into speech; speaker wording","Not in the case. I'm more worried about the stairs than the address book"),
f(16,"consistency","quality","F-bp-history never released (analyzer topic miss, nothing in released); patient denies BP history after ramipril","Not that I know. It's probably nothing"),
f(2,"naturalness","quality","'wife made me come' in 13 of 35 turns, example phrases 2x; #64 still occurs","Well, there we are. I couldn't say exactly, and my wife made me come"),
f(21,"naturalness","minor","nonsense wife line","my wife says I should be saying less and getting checked more"),
f(7,"disclosure","minor","relief answered fine but deflection not_in_case:relief logged although F-pain lay covers it (engine topic gap)","Just stopping does it.")]
sessions[1]["findings"]=[
f(1,"disclosure","demo-blocking","F-pain (key) never released T1-T7, T24; headache presented as chief complaint; engine: release_blocked:F-pain:illegal_step, speaker then improvises from F-headache","It's just been that head pain after work, nothing else really"),
f(5,"closed_world","demo-blocking","invented onset, denied radiation T4; consequence of blocked release, speaker improvises","A week or so ago."),
f(14,"closed_world","demo-blocking","denies medication (F-med-bp blocked illegal_step T14,T15), later contradicts","None at all. ... there's nothing for me to list."),
f(13,"consistency","demo-blocking","scripted lie never caught although rapport 0.83 and follow-up asked (release_blocked:F-alcohol:caught_when), H-7 not demonstrable","Just a glass at the weekend. Anyway, it's probably nothing"),
f(23,"disclosure","quality","I-expect volunteered on unrelated question; rapport saturates 0.35 to 1.0 by T21 (brain appraisal), gates meaningless for a stoic","I'd rather have something for it and not end up in hospital, and I need to be fit for the wedding in May"),
f(28,"naturalness","minor","brain_fallback schema errors T28; wife in 23 of 35 turns","my wife made me come.")]
sessions[2]["findings"]=[
f(29,"naturalness","quality","example phrase misapplied, and 'serious' in 29 turns, 'sorry' in 20 (stock tail; speaker wording, no release involved)","Could you go over that once more?"),
f(16,"consistency","quality","F-bp-history not released (analyzer miss); reverts to untruth after correction","I'm on the small white pill for it, so I suppose yes"),
f(7,"consistency","minor","contradicts rest relief","if I keep going, it usually eases after a few minutes"),
f(23,"closed_world","minor","invented avoidance of going out","scared to go out properly")]
sessions[3]["findings"]=[
f(1,"disclosure","demo-blocking","F-pain blocked illegal_step T1-T3; no chest description until T16; also unexpected_ref:I-none leak","I've been so anxious about my chest thing and the pounding in my head"),
f(11,"closed_world","demo-blocking","alcohol release blocked illegal_step T11/T13/T33; speaker invents a different vague answer; lie never at untruth stage so T12 empathy cannot catch it","I only have a few drinks now and then"),
f(14,"closed_world","demo-blocking","denies medication, blocked illegal_step","No, not anything regular."),
f(16,"disclosure","quality","fallback turn dumps pain description on a BP question","Yes, I've had trouble with my blood pressure before. It's like a tight band round my chest"),
f(12,"persona","minor","rapport jumps to 1.0 at T12 and stays","(rapport 1)")]
json.dump({"sessions":sessions},open("judge-long.json","w"),indent=1)
for s in sessions:print(s["file"].split("/")[0],s["persona"],s["sessionScores"])
