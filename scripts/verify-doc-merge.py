import re, pathlib, sys
D = pathlib.Path('/Users/cl/data/Cross_Platform_Work/Uni/tum/hackatum/avelios/HackaTUM_Simulating_Student/docs/vip-design')
S = pathlib.Path('/private/tmp/claude-501/-Users-cl-data-Cross-Platform-Work-Uni-tum-hackatum-avelios/56add0de-40c2-44dd-afd2-35bc33df564e/scratchpad/orig')
ins = [D/'_recovered'/n for n in ('architecture.md','requirements.md','ideas-backlog.md','case-file-schema.md')] + [S/n for n in ('architecture.md','requirements.md','ideas-backlog.md')]
outs = [D/n for n in ('architecture.md','requirements.md','ideas-backlog.md')]
otext = '\n'.join(p.read_text() for p in outs)
olines = otext.split('\n')
def n(s): return re.sub(r'\s+',' ',s.replace('**','').replace('`','').replace('~~','')).strip().lower()
onorm = n(otext)
oheads = [n(re.sub(r'^#+\s*','',l)) for l in olines if re.match(r'#+ ',l)]
orows = set(n(l) for l in olines if l.startswith('|'))
ofirst = set(n(l.strip().strip('|').split('|')[0]) for l in olines if l.startswith('|'))
olnorm = set(n(l) for l in olines)
pat = re.compile(r'\b(?:K\d+|[A-Z]-?\d+[a-z]?|Q-[A-Z]+\d*|R\d+|H-\d+|S-\d+|OD-\d+|D-[A-Z]+\d+|[FDXIP]-[a-z][a-z-]+)\b')
miss = {'id':[], 'head':[], 'row':[], 'first':[], 'line':[]}
cnt = dict(id=0, head=0, row=0, first=0, line=0)
for p in ins:
    t = p.read_text(); L = t.split('\n'); fence=False
    ids = set(pat.findall(t))
    for i in ids:
        cnt['id']+=1
        if not re.search(r'(?<![\w-])'+re.escape(i)+r'(?![\w])', otext): miss['id'].append((p.name,i))
    for l in L:
        if l.lstrip().startswith('```'): fence = not fence
        if not fence and re.match(r'#+ ',l):
            cnt['head']+=1; h = n(re.sub(r'^#+\s*','',l)); hh = re.sub(r'^[\d.a-z§]*\s*','',h) if re.match(r'^\d',h) else h
            if not any(hh in oh for oh in oheads) and hh not in onorm: miss['head'].append((p.name,l))
        if l.startswith('|') and not re.match(r'^\|[-| :]+\|?$',l):
            cnt['row']+=1; cnt['first']+=1
            if n(l) not in orows: miss['row'].append((p.name,l[:110]))
            f = n(l.strip().strip('|').split('|')[0])
            if f not in ofirst: miss['first'].append((p.name,f))
        if l.strip() and not l.startswith('|'):
            cnt['line']+=1
            if n(l) not in olnorm and n(l) not in onorm: miss['line'].append((p.name,l[:130]))
print(cnt)
for k,v in miss.items():
    print('==',k,len(v))
    for x in v: print('  ',x)
