"""Turns raw open data (raw/) into the game's city files (data/).
Needs: shapely numpy scipy pillow rasterio.  Run: python tools/prepare.py
Sources: OpenStreetMap (ODbL), Overture Maps buildings + places, Google Open Buildings 2.5D (CC BY 4.0), Terrain Tiles DEM."""
import json,math,glob,os,re,random,time
import numpy as np,shapely as S
from shapely.geometry import shape,Polygon,LineString,Point,box,MultiPolygon
from shapely.ops import unary_union
from shapely.strtree import STRtree
from scipy import ndimage as nd
from PIL import Image,ImageDraw
import sys,pickle
from rasterio.features import rasterize
from rasterio.transform import from_origin
import multiprocessing as mp_;Pool=mp_.get_context('fork').Pool
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from tiles import pave,tidy
T0=time.time();log=lambda *a:print(f'{time.time()-T0:5.1f}s',*a,flush=True)
os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)),'..'));random.seed(7);rng=np.random.default_rng(7)
LAT,LON,HALF=26.8025,75.82,3000
MX=111320*math.cos(math.radians(LAT));MZ=110780
X=lambda lo:(np.asarray(lo)-LON)*MX
Z=lambda la:-(np.asarray(la)-LAT)*MZ
WORLD=box(-HALF,-HALF,HALF,HALF)
polys=lambda g:[p for p in getattr(g,'geoms',[g]) if p.geom_type=='Polygon' and p.area>.3] if g and not g.is_empty else []
lines=lambda g:[p for p in getattr(g,'geoms',[g]) if p.geom_type=='LineString' and p.length>.5] if g and not g.is_empty else []
di=lambda a:[int(round(float(v)*10)) for v in np.asarray(a).ravel()]
E=json.load(open('raw/osm.json'))['elements']
tag=lambda e,k:e.get('tags',{}).get(k)
def pts(e):return [(float(X(p['lon'])),float(Z(p['lat']))) for p in e['geometry'] if p]
def poly(e):
  if e['type']=='way' and len(e['geometry'])>3:return S.make_valid(Polygon(pts(e)))
  return None
# ---------- terrain: 50 m grid, smoothed because the DEM contains rooftops
fs=glob.glob('raw/dem/t_*.png');xy=[tuple(map(int,re.findall(r'\d+',os.path.basename(f)))) for f in fs]
x0,y0=min(a for a,_ in xy),min(b for _,b in xy);n=2**14
D=np.zeros(((max(b for _,b in xy)-y0+1)*256,(max(a for a,_ in xy)-x0+1)*256))
for f,(a,b) in zip(fs,xy):
  i=np.array(Image.open(f).convert('RGB')).astype(float);D[(b-y0)*256:(b-y0+1)*256,(a-x0)*256:(a-x0+1)*256]=i[...,0]*256+i[...,1]+i[...,2]/256-32768
D=nd.gaussian_filter(nd.percentile_filter(D[::2,::2],30,9),14)
g=np.arange(-3200,3201,50.);GX,GZ=np.meshgrid(g,g);lo=LON+GX/MX;la=LAT-GZ/MZ
px=((lo+180)/360*n-x0)*128;py=((1-np.arcsinh(np.tan(np.radians(la)))/math.pi)/2*n-y0)*128
HG=nd.map_coordinates(D,[py,px],order=1,mode='nearest');HG-=HG[64,64];log('terrain',HG.min(),HG.max())
# ---------- roads
WID=dict(trunk=11.5,primary=10.5,secondary=8.5,tertiary=7.5,unclassified=6.5,residential=5.6,living_street=4.6,service=4.4,track=3.6,trunk_link=6,secondary_link=6,tertiary_link=5.5,footway=2.2,path=1.8,construction=5,services=5)
CLS=dict(trunk=0,primary=0,secondary=1,trunk_link=1,secondary_link=1,tertiary=2,tertiary_link=2,unclassified=2,residential=3,living_street=3,service=4,construction=4,services=4,track=5,footway=6,path=6)
node={};N=[];W=[];deg={}
for e in E:
  h=tag(e,'highway')
  if e['type']!='way' or h not in CLS or len(e['geometry'])<2:continue
  P=pts(e)
  if not LineString(P).intersects(WORLD):continue
  ids=[]
  for i,p in zip(e['nodes'],P):
    if i not in node:node[i]=len(N);N.append(p)
    ids.append(node[i])
  t=e['tags'];fly=bool(re.search('flyover',t.get('name','') ,re.I))
  W.append(dict(c=CLS[h],k=h,w=WID[h],n=t.get('name',''),ref=t.get('ref',''),ow=1 if t.get('oneway')=='yes' or t.get('junction')=='roundabout' else 0,br=1 if t.get('bridge') and not fly else 0,fly=fly,ids=ids,ring=ids[0]==ids[-1] and len(ids)>6))
N=np.array(N)
for w in W:w['g']=LineString(N[w['ids']])
log('roads',len(W),'nodes',len(N),'rings',[(w['n'],w['k'],round(w['g'].length)) for w in W if w['ring']][:40])
# flyover chains -> ramped elevation along each chain
el=np.zeros(len(N));F=[w for w in W if w['fly']];seen=set()
adj={}
for w in F:
  for a,b in zip(w['ids'],w['ids'][1:]):adj.setdefault(a,[]).append(b);adj.setdefault(b,[]).append(a)
for s in [a for a in adj if len(adj[a])==1]:
  if s in seen:continue
  ch=[s];seen.add(s)
  while True:
    q=[b for b in adj[ch[-1]] if b not in seen]
    if not q:break
    ch.append(q[0]);seen.add(q[0])
  d=np.r_[0,np.cumsum(np.hypot(*np.diff(N[ch],axis=0).T))];L=d[-1]
  inside=lambda i:abs(N[ch[i]][0])<HALF and abs(N[ch[i]][1])<HALF
  r=min(150,L/2.3);u=np.clip(np.minimum(d,L-d)/r,0,1);el[ch]=6.8*(u*u*(3-2*u));log('flyover',round(L),'m',len(ch),'nodes, starts',N[ch[0]].round(),'ends',N[ch[-1]].round())
# split long flyover edges so that ramps curve
for w in F:
  out=[w['ids'][0]]
  for a,b in zip(w['ids'],w['ids'][1:]):
    k=int(np.hypot(*(N[a]-N[b]))//15)
    for j in range(1,k+1):
      f=j/(k+1);N=np.vstack([N,N[a]*(1-f)+N[b]*f]);out.append(len(N)-1);el=np.r_[el,0]
    out.append(b)
  w['ids']=out
# second pass on the denser chain
adj={};seen=set()
for w in F:
  for a,b in zip(w['ids'],w['ids'][1:]):adj.setdefault(a,[]).append(b);adj.setdefault(b,[]).append(a)
for s in [a for a in adj if len(adj[a])==1]:
  if s in seen:continue
  ch=[s];seen.add(s)
  while True:
    q=[b for b in adj[ch[-1]] if b not in seen]
    if not q:break
    ch.append(q[0]);seen.add(q[0])
  d=np.r_[0,np.cumsum(np.hypot(*np.diff(N[ch],axis=0).T))];L=d[-1];r=min(150,L/2.3);u=np.clip(np.minimum(d,L-d)/r,0,1);el[ch]=6.8*(u*u*(3-2*u))
# ---------- buildings (cached: delete raw/stage1.pkl to redo)
if not os.path.exists('raw/stage1.pkl'):
  B=json.load(open('raw/building.json'));G=[]
  for b in B:
    g=b['g'] if isinstance(b['g'],dict) else json.loads(b['g'])
    if g['type']=='MultiPolygon':g=dict(type='Polygon',coordinates=max(g['coordinates'],key=lambda c:len(c[0])))
    a=np.array(g['coordinates'][0]);G.append(Polygon(np.c_[X(a[:,0]),Z(a[:,1])]))
  G=np.array(G,dtype=object);bad=~S.is_valid(G);G[bad]=S.buffer(G[bad],0);log('buildings',len(G))
  hz=np.load('raw/heights.npz');hb=hz['b'];R=hz['h'];PR=hz['p']
  from rasterio.features import rasterize;from rasterio.transform import from_origin;from rasterio.warp import transform
  # footprints -> UTM 43N by a local affine fit (sub-metre over 6 km)
  cx=np.array([-3000,3000,-3000,3000,0.]);cz=np.array([-3000,-3000,3000,3000,0.]);ux,uy=transform('EPSG:4326','EPSG:32643',LON+cx/MX,LAT-cz/MZ)
  A=np.c_[cx,cz,np.ones(5)];ax=np.linalg.lstsq(A,np.array(ux),rcond=None)[0];ay=np.linalg.lstsq(A,np.array(uy),rcond=None)[0]
  UT=S.transform(G,lambda a:np.c_[a@ax[:2]+ax[2],a@ay[:2]+ay[2]])
  rid=rasterize(((g,i+1) for i,g in enumerate(UT) if not g.is_empty),out_shape=R.shape,transform=from_origin(hb[0],hb[3],1,1),dtype='int32')
  m=(rid>0)&(R>=0);i=rid[m];v=R[m];o=np.lexsort((v,i));i=i[o];v=v[o];st=np.flatnonzero(np.r_[True,i[1:]!=i[:-1]]);en=np.r_[st[1:],len(i)]
  Hh=np.zeros(len(G));Hh[i[st]-1]=v[(st+(en-st)*.8).astype(int).clip(max=len(v)-1)];log('heights matched',(Hh>0).mean())
  area=S.area(G)
  aero=[poly(e) for e in E if tag(e,'aeroway')=='aerodrome' and e['type']=='way'][0]
  apron=unary_union([poly(e) for e in E if tag(e,'aeroway')=='apron' and e['type']=='way'])
  AW=[(tag(e,'aeroway'),LineString(pts(e))) for e in E if tag(e,'aeroway') in('runway','taxiway','stopway') and e['type']=='way']
  apav=unary_union([g.buffer(22.5 if k!='taxiway' else 10,cap_style=2) for k,g in AW]+[apron.buffer(0)])
  # road widths squeeze to what the buildings leave free
  tr=STRtree(G)
  for w in W:
    if w['fly'] or w['c']==0 or w['c']>=6:continue
    L=w['g'].length;ps=[w['g'].interpolate(t) for t in np.arange(2,max(L-1,2.1),7)]
    ix,ds=tr.query_nearest(ps,return_distance=True,all_matches=False) if ps else ([],[]);ds=np.asarray(ds)
    if len(ds):w['w']=round(float(np.clip(2*np.percentile(ds,30)-.4,w['w']*.68,w['w']*(1.25 if w['c']>1 else 1.1))),1)
  RB=[(w,w['g'].buffer(w['w']/2,quad_segs=3)) for w in W if not w['fly']]
  drive=[g for w,g in RB if w['c']<6];rt=STRtree(drive);cut=[(g.buffer(.45,quad_segs=2)) for g in drive]
  river=unary_union([poly(e).buffer(0) for e in E if tag(e,'natural')=='water' and e['type']=='way']+[LineString(pts(e)).buffer(6) for e in E if tag(e,'waterway')=='canal' and e['type']=='way']).intersection(WORLD.buffer(150))
  river=river.buffer(2).buffer(-2).simplify(.6);S.prepare(river)
  keep=[]
  q=rt.query(G,predicate='intersects');hits={}
  for a,b in zip(*q):hits.setdefault(a,[]).append(b)
  for k,g in enumerate(G):
    if g.is_empty or area[k]<9 or not WORLD.contains(g.centroid):continue
    if river.intersects(g):g=g.difference(river)
    if k in hits:g=g.difference(unary_union([cut[j] for j in hits[k]]))
    if aero.contains(g.centroid) and apav.intersects(g) and not (g.area>1500):continue
    ps=polys(g)
    if not ps:continue
    g=max(ps,key=lambda p:p.area)
    if g.area<max(8,area[k]*.33):continue
    g=Polygon(g.exterior).simplify(.35)
    if g.geom_type!='Polygon' or len(g.exterior.coords)<4:continue
    keep.append((k,g))
  # drop footprints that sit on top of one another
  kt=STRtree([g for _,g in keep]);drop=set();q=kt.query([g for _,g in keep],predicate='intersects')
  for a,b in zip(*q):
    if a<b and a not in drop and b not in drop:
      ga,gb=keep[a][1],keep[b][1]
      if ga.intersection(gb).area>.35*min(ga.area,gb.area):drop.add(a if ga.area<gb.area else b)
  keep=[k for j,k in enumerate(keep) if j not in drop];log('kept',len(keep),'dropped overlaps',len(drop))
  BG=[g for _,g in keep];bt=STRtree(BG)
  dg=[g for g in drive];named=[w for w,g in RB if w['c']<6];dl=STRtree([w['g'] for w in named])
  cent=S.points([g.centroid.coords[0] for g in BG]);_,near=0,dl.query_nearest(cent,all_matches=False)[1]
  OUT=[];front=[]
  SK=re.compile('hospital|clinic|school|college|university|hotel|mall|bank|office',re.I)
  for j,(k,g) in enumerate(keep):
    c=np.array(S.orient_polygons(g).exterior.coords if hasattr(S,'orient_polygons') else (g if g.exterior.is_ccw else Polygon(g.exterior.coords[::-1])).exterior.coords)[:-1]
    r=named[near[j]];rl=r['g'];mid=(c+np.roll(c,-1,0))/2;ln=np.hypot(*(np.roll(c,-1,0)-c).T);d=S.distance(rl,S.points(mid));f=int(np.argmin(d-np.minimum(ln,7)*.45));c=np.roll(c,-f,0)
    h=Hh[k] or 6;a=g.area;x,z=g.centroid.x,g.centroid.y;lat=LAT-z/MZ;lon=LON+x/MX
    ind=(lat<26.7868 and lon>75.8235) or (lat<26.78);df=float(d[f])
    if a<20 and h<4.5:t=5
    elif (a>420 and h<11 and (ind or a>900)):t=3
    elif (h>13.5 and a>150):t=1 if not(r['c']<=1 and df<45) else 4
    elif a>520:t=4
    elif r['c']<=1 and df<26 or r['c']==2 and df<16 and rng.random()<.8 or r['c']==3 and df<6 and rng.random()<.07:t=2
    else:t=0
    fl=max(1,round((h+.4)/3.15)) if t!=3 else 0;hh=fl*3.15 if t!=3 else max(5,h);cap=26 if fl>26 else fl;hh=hh if fl<=26 else 26*3.15
    OUT.append([int(round(hh*10)),t,int(rng.integers(0,65536)),*di(c)]);front.append(df)
  log('types',np.bincount([o[1] for o in OUT]),'tall',sum(o[0]>250 for o in OUT))
  # ---------- business signs from places
  P=json.load(open('raw/place.json'));sg={};BAD=re.compile(r'^(home|my home|house|.*meena$|.*\b(ji|house|niwas|bhawan ghar)\b$)',re.I)
  SKIP={'historic_site','atm','real_estate_service',None}
  cand=[]
  for p in P:
    g=p['g'] if isinstance(p['g'],dict) else json.loads(p['g']);nm=re.sub(r'\s+',' ',(p['name'] or '')).strip();nm=re.split(r' [-|–:] |[|(,]',nm)[0].strip()
    if p['cat'] in SKIP or p['conf']<.45 or not 3<len(nm)<34 or BAD.search(nm):continue
    cand.append((float(X(g['coordinates'][0])),float(Z(g['coordinates'][1])),nm,p['cat'],p['conf']))
  for e in E:
    t=e.get('tags',{});nm=t.get('name','')
    if e['type']=='node' and nm and 3<len(nm)<34 and not BAD.search(nm) and any(k in t for k in('amenity','shop','office','healthcare','tourism')) and t.get('amenity') not in('fountain',):
      cand.append((float(X(e['lon'])),float(Z(e['lat'])),nm,t.get('amenity') or 'shopping',1.5))
  cand.sort(key=lambda c:-c[4]);names=set()
  def kind(c):
    c=c or ''
    for i,r in enumerate(['hospital|clinic|health|dental|dentist|pharmac|medical|diagnos|doctor|optic','school|college|learning|educat|tutor|library|specialty|preschool','restaurant|food|eatery|cafe|bar|bakery|sweet','hotel|lodging|resort|motel','bank|financ|atm','worship','auto|vehicle|fuel|car']):
      if re.search(r,c):return i+1
    return 0
  temples=[]
  for x,z,nm,c,cf in cand:
    if (nm.lower()) in names or not WORLD.contains(Point(x,z)):continue
    j=int(bt.nearest(Point(x,z)));
    if BG[j].distance(Point(x,z))>45:continue
    k=kind(c)
    if k==6:
      if re.search('mandir|temple|balaji|shiv|hanuman|mata|bhairu|bheru|ganesh|dham',nm,re.I) and BG[j].area<700 and OUT[j][1]!=6:temples.append(j);OUT[j][1]=6;sg.setdefault(j,[]).insert(0,[nm,6]);names.add(nm.lower())
      continue
    if len(sg.get(j,[]))>=4:
      alt=[a for a in bt.query(Point(x,z).buffer(30)) if len(sg.get(a,[]))<2 and front[a]<20 and OUT[a][1]!=6]
      if not alt:continue
      j=min(alt,key=lambda a:BG[a].distance(Point(x,z)))
    if OUT[j][1] in(5,6):continue
    names.add(nm.lower());sg.setdefault(j,[]).append([nm,k])
    if OUT[j][1]==0:OUT[j][1]=2
  log('signs',sum(map(len,sg.values())),'on',len(sg),'temples',len(temples))
  pickle.dump({k:globals()[k] for k in 'W N el BG OUT sg temples river aero apron AW apav front'.split()},open('raw/stage1.pkl','wb'))

else:globals().update(pickle.load(open('raw/stage1.pkl','rb')));log('stage 1 from cache')
# twin flyover decks must not overlap: narrow them to the space they have
fl=[w for w in W if w['fly']]
for w in fl:
  w['g']=LineString(N[w['ids']])
for w in fl:
  ps=[w['g'].interpolate(t,normalized=True) for t in (.1,.3,.5,.7,.9)];d=[o['g'].distance(p) for p in ps for o in fl if o is not w];d=[x for x in d if 5<x<14]
  if d:w['w']=min(w['w'],round(min(d)-.9,1))
fw=min(w['w'] for w in fl)
for w in fl:w['w']=max(7.2,fw)
log('flyover deck',fw)
# satellite footprints that are really pieces of the flyover
ft_=STRtree([w['g'].buffer(w['w']/2+.3) for w in fl]);bad=set(ft_.query(BG,predicate='intersects')[0]);ix=[i for i in range(len(BG)) if i not in bad];new={o:n for n,o in enumerate(ix)}
BG=[BG[i] for i in ix];OUT=[OUT[i] for i in ix];front=[front[i] for i in ix];sg={new[j]:v for j,v in sg.items() if j in new};log('dropped flyover footprints',len(bad),'left',len(BG))
RB=[(w,w['g'].buffer(w['w']/2,quad_segs=3)) for w in W if not w['fly']]
drive=[g for w,g in RB if w['c']<6];rt=STRtree(drive);bt=STRtree(BG);named=[w for w,g in RB if w['c']<6];dl=STRtree([w['g'] for w in named])
# ---------- medians, islands, footpaths
near_=lambda tree,arr,g:[arr[i] for i in tree.query(g,predicate='intersects')]
isl=[]
for w in W:
  if w['ring'] and w['c']<=3 and w['g'].length<330:
    p=Polygon(w['g'].coords)
    if p.is_valid and 4*math.pi*p.area/p.length**2>.55:
      p=p.buffer(-w['w']/2-.2)
      for q in polys(tidy((p,near_(rt,drive,p),[]))):isl.append((q,w['n']))
IU=unary_union([p for p,_ in isl]) if isl else Polygon();IL=polys(IU)
MJ=[g for w,g in RB if w['c']<=2 and w['ow'] and not w['ring']];mjt=STRtree(MJ)
FT=[w['g'].buffer(w['w']/2+(2.6 if w['c']<=1 else 1.9),quad_segs=2,cap_style=2) for w,g in RB if w['c']<=2];ftt=STRtree(FT);RVP=polys(river)
def jobs():
  for x in range(-3000,3000,250):
    for z in range(-3000,3000,250):
      b=box(x-30,z-30,x+280,z+280);m=near_(mjt,MJ,b);f=near_(ftt,FT,b)
      if m or f:yield (x,z,x+250,z+250),m,near_(rt,drive,b),near_(bt,BG,b),[p for p in IL if p.intersects(b)],[p.intersection(b) for p in RVP if p.intersects(b)],f
if __name__=='__main__':
  with Pool(5) as po:res=po.map(pave,list(jobs()),chunksize=8)
med=S.MultiPolygon([p for r in res for p in polys(r[0])]);foot=S.MultiPolygon([p for r in res for p in polys(r[1])])
log('medians',round(med.area),'islands',len(isl),'foot',round(foot.area))
parks=[(poly(e),tag(e,'name') or '') for e in E if e['type']=='way' and (tag(e,'leisure') in('park','garden','pitch') or tag(e,'natural')=='wood' or tag(e,'landuse') in('recreation_ground',)) and len(e['geometry'])>3]
parks=[(tidy((p.buffer(0),near_(rt,drive,p),near_(bt,BG,p))),n) for p,n in parks if p.intersects(WORLD)]
PU=unary_union([p for p,_ in parks]);TILE=250
TP=[]
def tile(g,kind):
  for p in polys(g):
    a,b,c,d=p.bounds
    for tx in range(int(a//TILE),int(c//TILE)+1):
      for tz in range(int(b//TILE),int(d//TILE)+1):
        for q in polys(p.intersection(box(tx*TILE,tz*TILE,tx*TILE+TILE,tz*TILE+TILE))):
          q=q.segmentize(14);TP.append([kind,tx,tz,*[di(np.array(r.coords)[:-1]) for r in [q.exterior,*q.interiors]]])
tile(foot,0);tile(med,1);tile(IU,2);tile(apron.intersection(WORLD),3)
# walls and rails: [kind, x,z,...]   0 river parapet, 1 airport wall, 2 park railing, 3 river side (goes down)
WL=[]
def wall(g,kind,seg=20):
  for l in lines(S.line_merge(g) if g.geom_type!='LineString' else g):WL.append([kind,*di(np.array(S.segmentize(l,seg).coords))])
log('tiles cut');rbl=[w['g'].buffer(w['w']/2+.6,cap_style=2) for w in W];rbt=STRtree(rbl);rnear=lambda g,e=0:unary_union([rbl[i].buffer(e) if e else rbl[i] for i in rbt.query(g,predicate='intersects')] or [Polygon()]);rivB=river.buffer(3);S.prepare(rivB)
rbd=river.boundary.intersection(WORLD);wall(rbd.difference(rnear(rbd)),0)
wall(river.boundary.intersection(WORLD),3)
ab=aero.simplify(1).boundary.intersection(WORLD);wall(ab.difference(rnear(ab,1.5)),1)
for p,_ in parks:
  if 300<p.area<60000:wall(p.buffer(-.4).simplify(.8).boundary.difference(rnear(p,1.2)).difference(LineString([p.representative_point(),(p.bounds[0]-9,p.bounds[1]-9)]).buffer(2.5)),2)
for w,g in RB: # bridge parapets
  if w['c']<6 and river.intersects(w['g']):
    for s in(1,-1):
      o=S.offset_curve(w['g'],s*(w['w']/2+.45))
      if not o.is_empty:wall(o.intersection(rivB).difference(unary_union([k for k in (drive[i] for i in rt.query(o)) if k is not g])),0)
log('tiles',len(TP),'walls',len(WL))
log('walls');
# ---------- masks at 2 m, for ground shading and for placing things
S2=3072;M=lambda gs,v=1:rasterize(((g,v) for g in gs if g and not g.is_empty),out_shape=(S2,S2),transform=from_origin(-3072,-3072,2,-2),dtype='uint8') if gs else np.zeros((S2,S2),'uint8')
mB,mR,mV,mP=M(BG),M(drive+[apav]),M([river]),M([PU])
mI=M([IU,med])
sdf=lambda m,r:np.clip(128+(nd.distance_transform_edt(m)-nd.distance_transform_edt(1-m))*2*127/r,0,255)
den=np.clip(nd.gaussian_filter(mB.astype(np.float32),14)*2.2,0,1)*255
aeroM=M([aero.intersection(WORLD)])
img=np.stack([sdf(mV,24)[::2,::2],sdf((mP|M(polys(IU))),24)[::2,::2],np.maximum(den,0)[::2,::2]],-1).astype('uint8');Image.fromarray(img).save('data/ground.png',optimize=True)
dO=nd.distance_transform_edt(1-(mB|mR|mV))*2;dR=nd.distance_transform_edt(1-mR)*2
ij=lambda x,z:(min(S2-1,max(0,int((z+3072)/2))),min(S2-1,max(0,int((x+3072)/2))))
# ---------- trees  [x,z,kind,scale]  0 neem 1 ashoka 2 gulmohar 3 palm 4 shrub
log('masks');TR=[]
def tree(x,z,k,s):TR.append([int(x*10),int(z*10),k,int(s*100)])
for e in E:
  if e['type']=='node' and tag(e,'natural')=='tree':
    x,z=float(X(e['lon'])),float(Z(e['lat']))
    if dR[ij(x,z)]>1.5:tree(x,z,int(rng.choice([0,0,1,2])),rng.uniform(.8,1.2))
# every tree the satellite height map sees (Meta / World Resources Institute, 1 m canopy height): crown tops become trees of that height
CH=np.load('raw/sat_chm.npz');ch=CH['a'];ch=(ch[0] if ch.ndim==3 else ch).astype('float32');ta=CH['t'];ch[~np.isfinite(ch)|(ch>40)]=0
sm=nd.gaussian_filter(ch,.8);pk=((sm==nd.maximum_filter(sm,5))&(sm>2.2)&(sm<6))|((sm==nd.maximum_filter(sm,7))&(sm>=6))
r_,c_=np.nonzero(pk);hh=np.maximum(sm[r_,c_],ch[r_,c_]*.9);mx=ta[2]+(c_+.5)*ta[0];my=ta[5]+(r_+.5)*ta[4];tx=X(np.degrees(mx/6378137));tz=Z(np.degrees(2*np.arctan(np.exp(my/6378137))-math.pi/2))
bad_=(mB|mR|mV).astype(bool);dd,(ir,ic)=nd.distance_transform_edt(bad_,return_indices=True);dd*=2 # crowns hang over walls and lanes: the trunk goes to the nearest free ground
TH=[8.5,11,8,9.5];n0=len(TR);kp=0
for x,z,h in sorted(zip(tx,tz,hh),key=lambda q:-q[2]):
  if abs(x)>2990 or abs(z)>2990:continue
  i=ij(x,z)
  if dd[i]>5 or (aeroM[i] and h<4):continue
  if dd[i]>0:x=ic[i]*2-3071+rng.uniform(-.5,.5);z=ir[i]*2-3071+rng.uniform(-.5,.5)
  if h<3 and rng.random()<.35:tree(x,z,4,rng.uniform(1.1,1.7));continue
  k=1 if h>9 and rng.random()<.35 else int(rng.choice([0,0,0,0,0,2,2,3 if h>6 else 0]));tree(x,z,k,max(.34,h/TH[k]*rng.uniform(.97,1.08)))
log('trees from canopy map',len(TR)-n0,'peaks',len(hh))
# low scrub on open ground, denser where the satellite sees green
q=lambda n:(lambda z:(z['a'].astype('float32'),z['t']))(np.load(f'raw/sat_{n}.npz'))
import rasterio.warp as rw
def togrid(a,t,n=1024):
  a=a if a.ndim==3 else a[None];o=np.zeros((len(a),n,n),'float32');c=6144/n
  dst=rasterio_affine(c/MX,0,LON-3072/MX,0,-c/MZ,LAT+3072/MZ);rw.reproject(a,o,src_transform=rasterio_affine(*t[:6]),src_crs='EPSG:32643',dst_transform=dst,dst_crs='EPSG:4326',resampling=rw.Resampling.cubic);return o
from affine import Affine as rasterio_affine
(b8,t8),(b4,_)=q('B08'),q('B04');nir=togrid(b8,t8)[0];red=togrid(b4,t8)[0];ndvi=np.clip((nir-red)/np.maximum(nir+red,1),-.2,.9)
T3,t3=q('TCI');rgb=togrid(T3,t3).clip(0,255);sat=nd.gaussian_filter(rgb,(0,1,1));gd=ndvi;print('ndvi pct',np.percentile(ndvi,[5,25,50,75,95,99]).round(2),'rgb median',np.median(rgb,(1,2)))
lum=sat.mean(0);med_=np.median(lum);warm=(sat[0]-sat[2])/np.maximum(lum,1);im=np.stack([np.clip(lum/med_*.5,0,1)*255,np.clip((ndvi-.05)/.6,0,1)*255,np.clip(.5+(warm-np.median(warm))*1.2,0,1)*255],-1).astype('uint8');Image.fromarray(im).save('data/colour.jpg',quality=90,subsampling=0)
for x,z in rng.uniform(-HALF,HALF,(60000,2)):
  i=ij(x,z)
  if dO[i]>2.4 and not aeroM[i] and rng.random()<max(0,gd[i[0]//3 if 0 else int(i[0]*1024/S2),int(i[1]*1024/S2)]-.12)*.9:tree(x,z,4,rng.uniform(.5,1.2))
# gates and speed limits mapped in OpenStreetMap
GX_=json.load(open('raw/gates.json'))['elements'];GT=[];SG=[];wid={}
allw=[w for w in W if not w['fly']];wt=STRtree([w['g'] for w in allw])
for e in GX_:
  if e['type']=='node' and e['tags'].get('barrier')=='gate':
    x,z=float(X(e['lon'])),float(Z(e['lat']));j=int(wt.nearest(Point(x,z)));w=allw[j];g=w['g']
    if abs(x)>2980 or abs(z)>2980:continue
    s=g.project(Point(x,z));p=g.interpolate(s);on=p.distance(Point(x,z))<w['w']/2+1;a=g.interpolate(max(0,s-1));b=g.interpolate(min(g.length,s+1));h=math.atan2(b.x-a.x,b.y-a.y)
    if on:GT.append([di([p.x])[0],di([p.y])[0],int(h*100),int((w['w']/2+.45)*10)])
    else:GT.append([di([x])[0],di([z])[0],int(math.atan2(p.x-x,p.y-z)*100),22])
  if e['type']=='way' and e['tags'].get('maxspeed','').split()[0:1] and e['tags']['maxspeed'].split()[0].isdigit():wid[e['id']]=int(e['tags']['maxspeed'].split()[0])
for e in E:
  if e['type']=='way' and e['id'] in wid:
    g=LineString(pts(e)).intersection(WORLD)
    for l in lines(g):
      if l.length<40:continue
      p0=l.interpolate(20);w=named[int(dl.nearest(p0))]
      s=w['g'].project(p0);p=w['g'].interpolate(s);a=w['g'].interpolate(max(0,s-1));b=w['g'].interpolate(min(w['g'].length,s+1));L_=math.hypot(b.x-a.x,b.y-a.y) or 1;dx,dz=(b.x-a.x)/L_,(b.y-a.y)/L_;o=w['w']/2+.7;x,z=p.x+dz*o,p.y-dx*o
      if abs(x)<2980 and abs(z)<2980 and not mB[ij(x,z)] and rt.query(Point(x,z).buffer(.2),predicate='intersects').size==0:SG.append([int(x*10),int(z*10),int(math.atan2(dx,dz)*100),wid[e['id']]])
log('gates',len(GT),'speed signs',len(SG))
def along(g,step,off,jit=0):
  L=g.length
  for s in np.arange(step*.5,L,step):
    s=min(L,max(0,s+rng.uniform(-jit,jit)));a=g.interpolate(max(0,s-.6));b=g.interpolate(min(L,s+.6));dx,dz=b.x-a.x,b.y-a.y;l=math.hypot(dx,dz) or 1;p=g.interpolate(s);yield p.x-dz/l*off,p.y+dx/l*off,math.atan2(dx,dz),s
# lamps [x,z,heading*100,kind,elev]: 0 single 1 double on median ; poles in chains with wires
LM=[];PC=[];mt=STRtree(polys(med));mp=polys(med)
for w in W:
  if w['c']>2 or w['g'].length<20:continue
  if w['ow'] and not w['ring']:
    for x,z,a,s in along(w['g'],32,w['w']/2+.75):
      for sd in(1,): # right-hand side of travel is the median in India
        LM.append([int(x*10),int(z*10),int(a*100),0,1 if w['fly'] else 0])
  elif w['c']==2:
    for x,z,a,s in along(w['g'],38,-(w['w']/2+.9)):
      i=ij(x,z)
      if dR[i]>0 and not mB[i]:LM.append([int(x*10),int(z*10),int((a+math.pi)*100),0,0])
for p in polys(unary_union(mp)):  # median planting
  a,b,c,d=p.bounds;S.prepare(p.buffer(-.4))
  r=p.minimum_rotated_rectangle.exterior.coords
  for x,z in zip(rng.uniform(a,c,int(min(4000,(c-a)*(d-b)/3))),rng.uniform(b,d,int(min(4000,(c-a)*(d-b)/3)))):
    if p.contains(Point(x,z)) and rng.random()<.5:tree(x,z,4 if rng.random()<.86 else 3,rng.uniform(.5,1))
for w in W:
  if w['c']!=3 or w['g'].length<45:continue
  side=1 if rng.random()<.5 else -1;ch=[]
  for x,z,a,s in along(w['g'],34,side*(w['w']/2+.35)):
    i=ij(x,z)
    if mB[i]:
      if len(ch)>1:PC.append(ch)
      ch=[];continue
    ch+= [int(x*10),int(z*10)]
  if len(ch)>2:PC.append(ch)
PC=[c for c in PC if isinstance(c,list) and len(c)>=4]
# nothing solid may stand in a lane
cl=STRtree([g.buffer(.3,quad_segs=2) for g in drive]+[w['g'].buffer(w['w']/2+.3) for w in W if w['fly']])
def freeof(P):
  bad=set(cl.query(S.points(P),predicate='intersects')[0]);return [i not in bad for i in range(len(P))]
ok=freeof([(l[0]/10,l[1]/10) for l in LM]);LM=[l for l,o in zip(LM,ok) if o or l[4]]
ok=freeof([(t[0]/10,t[1]/10) for t in TR]);TR=[t for t,o in zip(TR,ok) if o]
gp=[[(g[0]/10-math.cos(g[2]/100)*g[3]/10*s,g[1]/10+math.sin(g[2]/100)*g[3]/10*s) for s in(-1,1)] for g in GT];n_=len(GT);GT=[g for g,p in zip(GT,gp) if all(freeof(p)) and not any(mB[ij(*q)] for q in p)];log('gates kept',len(GT),'of',n_)
Q=[]
for c in PC:
  P=[(c[i]/10,c[i+1]/10) for i in range(0,len(c),2)];ch=[]
  for (x,z),o in zip(P,freeof(P)):
    if o:ch+=[int(round(x*10)),int(round(z*10))]
    else:
      if len(ch)>=4:Q.append(ch)
      ch=[]
  if len(ch)>=4:Q.append(ch)
PC=Q
# parked [x,z,heading*100,kind,colour]
PK=[]
for w in W:
  if w['c'] not in(2,3) or w['w']<4.6 or w['g'].length<30:continue
  for x,z,a,s in along(w['g'],30 if w['c']==3 else 24,0,9):
    if rng.random()<.42 or s<9 or s>w['g'].length-9:continue
    sd=1 if rng.random()<.5 else -1;k=int(rng.choice([0,0,1,2,3,3,3,3]));o=w['w']/2-(.35 if k==3 else .7);dx,dz=math.sin(a),math.cos(a);x+=-dz*o*-sd;z+=dx*o*-sd
    PK.append([int(x*10),int(z*10),int((a+(1.35 if k==3 else 0)+(math.pi if sd>0 else 0))*100),k,int(rng.integers(0,12))])
PK=[p for p in PK if not mB[ij(p[0]/10,p[1]/10)]]
log('trees',len(TR),'lamps',len(LM),'pole chains',len(PC),'parked',len(PK))
# ---------- points of interest
LMK=[]
for e in E:
  t=e.get('tags',{});nm=t.get('name','')
  if t.get('highway')=='bus_stop' and nm:
    x,z=float(X(e['lon'])),float(Z(e['lat']));j=int(dl.nearest(Point(x,z)));g=named[j]['g'];s=g.project(Point(x,z));a=g.interpolate(max(0,s-1));b=g.interpolate(s+1);p=g.interpolate(s);dx,dz=b.x-a.x,b.y-a.y;l=math.hypot(dx,dz) or 1
    sd=1 if (-dz*(x-p.x)+dx*(z-p.y))>0 else -1
    if named[j]['ow']:sd=-1
    o=named[j]['w']/2+1.7;LMK.append(['bus',nm,round(p.x-dz/l*o*sd,1),round(p.y+dx/l*o*sd,1),round(math.atan2(dz/l*sd,-dx/l*sd),2)])
  if t.get('amenity')=='fuel':
    if e['type']=='way':q=poly(e).centroid;x,z=q.x,q.y
    else:x,z=float(X(e['lon'])),float(Z(e['lat']))
    r=named[int(dl.nearest(Point(x,z)))]['g'];p=r.interpolate(r.project(Point(x,z)));LMK.append(['fuel',nm or 'Fuel',round(x,1),round(z,1),round(math.atan2(p.x-x,p.y-z),2)])
  if t.get('aeroway')=='parking_position' and e['type']=='way':
    q=pts(e);LMK.append(['plane','',round(q[-1][0],1),round(q[-1][1],1),round(math.atan2(q[-1][0]-q[-2][0],q[-1][1]-q[-2][1]),2)])
  if nm in('ATC Tower','India gate','Global Circle Sitapura','Bird fountain'):
    a=e if e['type']=='node' else None;x,z=(float(X(a['lon'])),float(Z(a['lat']))) if a else (poly(e).centroid.x,poly(e).centroid.y);LMK.append([{'ATC Tower':'atc','India gate':'gate'}.get(nm,'fountain'),nm,round(x,1),round(z,1),0])
for q,n in isl:LMK.append(['island',n,round(q.centroid.x,1),round(q.centroid.y,1),round(math.sqrt(q.area/math.pi),1)])
AR=[]
def area_(n,x,z,r):AR.append([n,round(float(x)),round(float(z)),r])
seen={}
for e in E:
  t=e.get('tags',{});nm=t.get('name','')
  if not nm or 'Clinic' in nm:continue
  if e['type']=='node' and t.get('highway')=='bus_stop' and nm not in seen:seen[nm]=1;area_(nm.replace(' Bus Stop',''),X(e['lon']),Z(e['lat']),420)
  if e['type']=='node' and t.get('place') in('suburb','neighbourhood','locality'):area_(nm,X(e['lon']),Z(e['lat']),500)
for p,n in parks:
  if n:area_(n[0].upper()+n[1:],p.centroid.x,p.centroid.y,90)
area_('Jaipur International Airport',aero.centroid.x,aero.centroid.y,900);area_('Sitapura Industrial Area',X(75.8365),Z(26.7785),900)
RY=[di(np.array(S.segmentize(LineString(pts(e)),25).coords)) for e in E if tag(e,'railway')=='rail' and e['type']=='way']
AP=[[{'runway':0,'taxiway':1,'stopway':0}[k],*di(np.array(S.segmentize(g,30).coords))] for k,g in AW]
RV=[[di(np.array(r.coords)[:-1]) for r in [q.exterior,*q.interiors]] for q in polys(river.intersection(WORLD).segmentize(30))]
# ---------- write
used=sorted({i for w in W for i in w['ids']});ren={a:b for b,a in enumerate(used)}
kindI={0:0}
json.dump(dict(half=HALF,lat=LAT,lon=LON,mx=MX,mz=MZ,step=50,grid=[int(round(v*100)) for v in HG.ravel()],nodes=di(N[used]),elev=[[ren[i],int(el[i]*100)] for i in used if el[i]>.01],
 ways=[[w['c'],int(round(w['w']*10)),w['ow'],w['br'],1 if w['fly'] else 0,w['n'] or ('NH 52' if w['ref']=='NH52' else ''),*[ren[i] for i in w['ids']]] for w in W],
 walls=WL,rail=RY,aero=AP,river=RV,lamps=LM,poles=PC,parked=PK,marks=LMK,areas=AR,gates=GT,limits=SG),open('data/map.json','w'),default=int,separators=(',',':'),ensure_ascii=False)
def rec(p,a):
  with open(p,'w') as f:f.write('[\n'+',\n'.join(json.dumps(x,default=int,separators=(',',':'),ensure_ascii=False) for x in a)+'\n]')
def dl_(o):
  c=o[3:];r=o[:3]+c[:2]
  for i in range(2,len(c)):r.append(c[i]-c[i-2])
  return r
rec('data/buildings.json',[dl_(o) for o in OUT]);rec('data/signs.json',[[j,*s] for j,ss in sorted(sg.items()) for s in ss]);rec('data/paving.json',TP);rec('data/trees.json',TR)
for f in sorted(os.listdir('data')):log(f,os.path.getsize('data/'+f)//1024,'KB')
pickle.dump(dict(BG=BG,OUT=OUT,RB=[(w['c'],g) for w,g in RB],fly=[w['g'].buffer(w['w']/2) for w in F],med=med,isl=[p for p,_ in isl],foot=foot,river=river,parks=[p for p,_ in parks],tr=TR,lm=LM,pc=PC,mk=LMK),open('raw/debug.pkl','wb'))
