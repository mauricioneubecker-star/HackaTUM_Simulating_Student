#!/usr/bin/env python3
"""Per-hop latency percentiles from turn logs (T-CM109, docs/build/latency-analysis.md).

Usage: python3 scripts/latency-agg.py <logs-root> [<logs-root> ...]   (reads <root>/2026-11-2*/*.jsonl)
Keeps only live real-engine sessions (ENGINE=real, DIRECTOR=llm, SPEAKER=llm, LLM_MODE=live), groups turns by
mode / TTS_PER_SENTENCE / day, and prints counts, p50, p90 and max per numeric latency field. It reads only the
`latency` numbers and the session `switches`; it never prints a transcript or any text from the logs.
"""
import json,glob,sys,collections,statistics as st
def q(v,p):
    v=sorted(v); 
    if not v: return None
    i=(len(v)-1)*p; lo=int(i); hi=min(lo+1,len(v)-1)
    return round(v[lo]+(v[hi]-v[lo])*(i-lo))
roots=sys.argv[1:]
G=collections.defaultdict(lambda:collections.defaultdict(list))
ev=collections.Counter()
for r in roots:
  for f in glob.glob(r+'/2026-11-2*/*.jsonl'):
    sw={};  
    for l in open(f):
        try:d=json.loads(l)
        except:continue
        if d.get('kind')=='session' and d.get('phase')=='start': sw=d.get('switches',{}); continue
        if 'latency' not in d or d.get('turn',0)<1: continue
        if sw.get('ENGINE')!='real' or sw.get('DIRECTOR')!='llm' or sw.get('SPEAKER')!='llm' or sw.get('LLM_MODE')!='live': continue
        L=d['latency']
        typed = d['mode']=='voice' and 'endpointingMs' not in L and 'sttMs' not in L
        key=(d['mode']+('-typed' if typed else ''), 'perSent='+str(sw.get('TTS_PER_SENTENCE','unset')), f.split('/')[-2] if len(roots)==1 else r[-12:]+f.split('/')[-2])
        for k,v in L.items():
            if k!='marks' and isinstance(v,(int,float)): G[key][k].append(v)
        m=L.get('marks',{})
        for k,v in m.items(): G[key]['mark.'+k].append(v)
        hops=sum(L.get(k,0) for k in('endpointingMs','handoffMs','brainMs','guardMs','firstSentenceMs','ttsFirstAudioMs'))
        if 'firstAudioMs' in L: G[key]['unacc'].append(L['firstAudioMs']-hops)
        if 'brain_fallback' in (d.get('events') or []): ev[key]+=1
for key in sorted(G):
    print('\n==',key,'fallbacks',ev[key])
    for k in sorted(G[key]):
        v=G[key][k]; print(f'  {k:28s} n={len(v):3d} p50={q(v,.5)} p90={q(v,.9)} max={round(max(v))}')
