import json,heapq,math,colorsys,sys
from PIL import Image, ImageDraw
sys.path.insert(0,'.planning/kingdoms')
from seeds import L1,L2
d=json.load(open('public/world/avantrere/world.json'))
c=d['cells'];n=len(c['x']);X,Y=c['x'],c['y']
off,nb=c['nbOffset'],c['nb']
land=[not c['water'][i] for i in range(n)]
def nbs(i): return nb[off[i]:off[i+1]]
# nearest land cell to a point (grid buckets)
B={}
for i in range(n):
    if land[i]: B.setdefault((int(X[i]//20),int(Y[i]//20)),[]).append(i)
def nearest(x,y):
    best=None;bd=1e18
    for gx in range(int(x//20)-3,int(x//20)+4):
        for gy in range(int(y//20)-3,int(y//20)+4):
            for i in B.get((gx,gy),[]):
                dd=(X[i]-x)**2+(Y[i]-y)**2
                if dd<bd: bd,best=dd,i
    return best
def stepcost(i,j):
    dist=math.hypot(X[i]-X[j],Y[i]-Y[j]); h=c['h'][j]
    t=1.0
    if h>=75: t=3.0
    elif h>=60: t=1.8
    if c['biome'][j] in (11,): t*=1.5
    if c['river'][j] and not c['river'][i]: t*=1.3   # rivers are soft borders
    return dist*t
def flood(regions, allowed):
    """regions: key->(weight, seeds). Weighted multi-source Dijkstra over allowed land cells."""
    own={};dist={};pq=[]
    for k,(w,seeds) in regions.items():
        for (x,y) in seeds:
            s=nearest(x,y)
            if s is None or not allowed(s): continue
            dist[(s,k)]=0; heapq.heappush(pq,(0.0,s,k))
    best={}
    while pq:
        dd,i,k=heapq.heappop(pq)
        if i in own: continue
        own[i]=k
        w=regions[k][0]
        for j in nbs(i):
            if not land[j] or j in own or not allowed(j): continue
            nd=dd+stepcost(i,j)/w
            if nd<best.get(j,1e18): best[j]=nd; heapq.heappush(pq,(nd,j,k))
    return own
r1=flood({k:(v[3],v[4]) for k,v in L1.items()}, lambda i:True)
# unreached land (islands without seeds): nearest owned cell by straight distance
owned=[i for i in r1]
for i in range(n):
    if land[i] and i not in r1:
        bj=min(owned,key=lambda j:(X[j]-X[i])**2+(Y[j]-Y[i])**2) if False else None
unreached=[i for i in range(n) if land[i] and i not in r1]
# coarse: assign via grid buckets of owned cells
OB={}
for i,k in r1.items(): OB.setdefault((int(X[i]//20),int(Y[i]//20)),[]).append(i)
for i in unreached:
    best=None;bd=1e18;R=1
    while best is None and R<40:
        for gx in range(int(X[i]//20)-R,int(X[i]//20)+R+1):
            for gy in range(int(Y[i]//20)-R,int(Y[i]//20)+R+1):
                for j in OB.get((gx,gy),[]):
                    dd=(X[j]-X[i])**2+(Y[j]-Y[i])**2
                    if dd<bd: bd,best=dd,j
        R*=2
    if best is not None: r1[i]=r1[best]
# level 2 inside each parent
r2={}
for p in L1:
    subs={k:(v[3],v[4]) for k,v in L2.items() if v[1]==p}
    if not subs: continue
    subcells={nearest(x,y) for v in subs.values() for (x,y) in v[1]}
    subs['_core_'+p]=(0.8,[(x,y) for (x,y) in L1[p][4] if nearest(x,y) not in subcells])
    cells_p=set(i for i,k in r1.items() if k==p)
    own=flood(subs, lambda i,cp=cells_p: i in cp)
    for i in cells_p:
        k=own.get(i)
        if k and not k.startswith('_core_'): r2[i]=k
json.dump({'r1':{str(i):k for i,k in r1.items()},'r2':{str(i):k for i,k in r2.items()}},open('.planning/kingdoms/regions-draft.json','w'))
# stats
from collections import Counter
cnt=Counter(r1.values()); tot=sum(cnt.values())
for k,v in sorted(cnt.items(),key=lambda a:-a[1]): print(f"{L1[k][0]:34s} {v:6d} {100*v/tot:5.1f}%")
c2=Counter(r2.values())
print('minors:',', '.join(f"{k}={v}" for k,v in sorted(c2.items())))
# render
W,H=d['width'],d['height'];S=1
img=Image.new('RGB',(W,H),(22,36,60));dr=ImageDraw.Draw(img)
def shade(col,k):
    r,g,b=((col>>16)&255)/255,((col>>8)&255)/255,(col&255)/255
    h,l,s=colorsys.rgb_to_hls(r,g,b)
    if k: l=max(0.12,min(0.8,l+(-0.07,0.0,0.07,0.12)[sum(map(ord,k))%4]))
    r,g,b=colorsys.hls_to_rgb(h,l,s); return (int(r*255),int(g*255),int(b*255))
for i,k in r1.items():
    col=shade(L1[k][2],r2.get(i))
    if c['h'][i]>=75: col=tuple(int(v*0.8+40) for v in col)
    dr.rectangle([X[i]-3,Y[i]-3,X[i]+3,Y[i]+3],fill=col)
# borders
for i,k in r1.items():
    for j in nbs(i):
        if j>i and land[j] and j in r1:
            if r1[j]!=k: dr.line([X[i],Y[i],X[j],Y[j]],fill=(0,0,0),width=3)
            elif r2.get(j)!=r2.get(i): dr.line([X[i],Y[i],X[j],Y[j]],fill=(250,250,250),width=1)
for r in d['rivers']:
    if r['discharge']<60: continue
    dr.line([(X[k],Y[k]) for k in r['cells']],fill=(80,140,220),width=1)
def centroid(cells):
    cells=list(cells); return (sum(X[i] for i in cells)/len(cells), sum(Y[i] for i in cells)/len(cells))
for k,v in L1.items():
    cs=[i for i,kk in r1.items() if kk==k]
    if cs:
        x,y=centroid(cs); t=v[0].replace('Kingdom of ','').replace('Principalities of ','').replace('Grand Duchy of ','')
        dr.text((x-3*len(t),y-6),t.upper(),fill=(255,255,255),stroke_width=2,stroke_fill=(0,0,0))
for k,v in L2.items():
    cs=[i for i,kk in r2.items() if kk==k]
    if cs:
        x,y=centroid(cs); t=v[0].split(' of ')[-1]
        dr.text((x-3*len(t),y+6),t,fill=(255,240,180),stroke_width=1,stroke_fill=(0,0,0))
img=img.resize((W*2,H*2),Image.NEAREST) if len(sys.argv)>1 else img
img.save('.planning/kingdoms/regions-draft.png')
