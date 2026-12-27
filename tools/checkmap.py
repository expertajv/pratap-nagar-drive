import pickle,sys,numpy as np
import matplotlib;matplotlib.use('Agg');import matplotlib.pyplot as plt
from matplotlib.collections import PolyCollection
d=pickle.load(open('raw/debug.pkl','rb'));pl=lambda g:[p for q in (g if isinstance(g,list) else [g]) for p in getattr(q,'geoms',[q]) if p.geom_type=='Polygon' and not p.is_empty]
def draw(x0,z0,x1,z1,f):
  fg,ax=plt.subplots(figsize=(13,13*(z1-z0)/(x1-x0)));A=lambda g,c,z,**k:ax.add_collection(PolyCollection([np.array(p.exterior.coords) for p in pl(g) if p.bounds[0]<x1 and p.bounds[2]>x0 and p.bounds[1]<z1 and p.bounds[3]>z0],facecolor=c,zorder=z,**k))
  ax.set_facecolor('#d8c8a4');A(d['parks'],'#7a9c4f',1);A(d['river'],'#4a7f96',2);A(d['foot'],'#c98f6f',3);A([g for c,g in d['RB'] if c>=3],'#777',4);A([g for c,g in d['RB'] if c<3],'#333',5);A(d['med'],'#3c8f3c',6);A(d['isl'],'#1fbf5f',7);A(d['fly'],'#00000088',9)
  col=['#f3d9b8','#c44','#f90','#9ab','#b6d','#a98','#f0f']
  B=[(g,o) for g,o in zip(d['BG'],d['OUT']) if g.bounds[0]<x1 and g.bounds[2]>x0 and g.bounds[1]<z1 and g.bounds[3]>z0]
  ax.add_collection(PolyCollection([np.array(g.exterior.coords) for g,_ in B],facecolor=[col[o[1]] for _,o in B],edgecolor='k',lw=.2 if x1-x0<1500 else 0,zorder=8))
  t=np.array([(a[0]/10,a[1]/10) for a in d['tr']]);ax.scatter(t[:,0],t[:,1],s=3 if x1-x0<1500 else .3,c='g',zorder=10)
  if x1-x0<1500:t=np.array([(a[0]/10,a[1]/10) for a in d['lm']]);ax.scatter(t[:,0],t[:,1],s=6,c='yellow',zorder=11)
  ax.set_xlim(x0,x1);ax.set_ylim(z1,z0);ax.set_aspect('equal');fg.tight_layout();fg.savefig(f,dpi=90);plt.close(fg)
S=sys.argv[1];draw(-3000,-3000,3000,3000,S+'/m_all.png');draw(-900,300,100,1100,S+'/m_a.png');draw(-100,-900,700,-200,S+'/m_b.png')
