"""Paving geometry for one tile (run in parallel by prepare.py)."""
import shapely as S
from shapely.geometry import Polygon,box
from shapely.ops import unary_union
polys=lambda g:[p for p in getattr(g,'geoms',[g]) if p.geom_type=='Polygon' and p.area>.3] if g and not g.is_empty else []
def pave(a):
  bx,maj,allr,bu,isl,river,ft=a;b=box(*bx);R=unary_union(allr) if allr else Polygon();B=unary_union(bu) if bu else Polygon();I=unary_union(isl) if isl else Polygon();V=unary_union(river) if river else Polygon()
  M=unary_union(maj) if maj else Polygon();med=Polygon()
  if not M.is_empty:
    f=M.buffer(8.5,quad_segs=2,join_style=2).buffer(-8.5,quad_segs=2,join_style=2).difference(R).difference(V)
    q=[q for p in polys(f.buffer(-.45,quad_segs=1)) for q in polys(p.buffer(.1,quad_segs=1).simplify(.15)) if q.area>10 and q.length>18]
    if q:med=unary_union(q).difference(B.buffer(.5,quad_segs=1)).difference(I.buffer(1))
  foot=Polygon()
  if ft:foot=unary_union(ft).difference(R.buffer(.12,quad_segs=1)).difference(B).difference(med.buffer(.5)).difference(I).difference(V).buffer(-.3,quad_segs=1).buffer(.28,quad_segs=1).simplify(.12)
  return S.intersection(med,b),S.intersection(foot,b)
def tidy(a):
  p,rd,bd=a
  if rd:p=p.difference(unary_union(rd))
  if bd:p=p.difference(unary_union(bd).buffer(.5,quad_segs=1))
  return p
