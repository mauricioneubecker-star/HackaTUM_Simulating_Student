import json,glob,os,subprocess,sys
D='/Users/cl/.claude/projects/-Users-cl-data-Cross-Platform-Work-Uni-tum-hackatum-avelios'
ROOT='/Users/cl/data/Cross_Platform_Work/Uni/tum/hackatum/avelios'
SB=sys.argv[1]
files=[D+'/56add0de-40c2-44dd-afd2-35bc33df564e.jsonl']+glob.glob(D+'/56add0de-40c2-44dd-afd2-35bc33df564e/subagents/*.jsonl')
ev=[]
for f in files:
    for line in open(f):
        try:e=json.loads(line)
        except:continue
        ts=e.get('timestamp'); c=(e.get('message') or {}).get('content')
        if not ts or not isinstance(c,list) or ts>'2026-11-28T01:19:20': continue
        for b in c:
            if b.get('type')!='tool_use': continue
            n=b.get('name'); i=b['input']
            if n in('Write','Edit'):
                p=i.get('file_path','')
                if p.startswith(ROOT+'/') and '/HackaTUM_Simulating_Student/' not in p: ev.append((ts,n,i))
            elif n=='Bash':
                cmd=i.get('command','')
                if 'HackaTUM_Simulating_Student' in cmd or 'rm ' in cmd or 'git ' in cmd: continue
                if ('python3 -' in cmd or 'sed -i' in cmd or 'mv ' in cmd or 'cat >' in cmd) and ('.md' in cmd or '.json' in cmd or 'ideas' in cmd):
                    ev.append((ts,'Bash',i))
ev.sort(key=lambda x:x[0])
ok=fail=0
for ts,n,i in ev:
    if n=='Write':
        p=SB+i['file_path'][len(ROOT):]; os.makedirs(os.path.dirname(p),exist_ok=True); open(p,'w').write(i['content'])
    elif n=='Edit':
        p=SB+i['file_path'][len(ROOT):]
        if not os.path.exists(p): print('EDIT-NOFILE',ts,p); continue
        s=open(p).read(); o=i['old_string']
        if o not in s: print('EDIT-MISS',ts,p); continue
        open(p,'w').write(s.replace(o,i['new_string']) if i.get('replace_all') else s.replace(o,i['new_string'],1))
    else:
        cmd=i['command'].replace(ROOT,SB)
        r=subprocess.run(['bash','-c',cmd],cwd=SB+'/docs',capture_output=True,text=True)
        if r.returncode: fail+=1; print('BASH-FAIL',ts,r.stderr.strip()[-200:].replace('\n',' '))
        else: ok+=1
print('bash ok',ok,'fail',fail)
