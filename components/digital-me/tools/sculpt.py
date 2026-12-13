"""Build the original Digital Me neutral mannequin. See docs/geometry.md."""
from pathlib import Path
from argparse import ArgumentParser
import numpy as np
from scipy.interpolate import PchipInterpolator
from scipy.ndimage import gaussian_filter
import vtk
from vtk.util.numpy_support import vtk_to_numpy, numpy_to_vtk

parser=ArgumentParser(description=__doc__)
parser.add_argument('--check',action='store_true',help='verify the existing asset without writing')
args=parser.parse_args()

# The design is a single seamless stylised suit. Dimensions in millimetres.
STEP=2.5
target=26900
axis=lambda a,b: np.arange(a,b,STEP,dtype=np.float32)
x,y,z=axis(0,540),axis(-24,1809),axis(-210,264)
X,Y,Z=x[:,None,None],y[None,:,None],z[None,None,:]
field=np.full((len(x),len(y),len(z)),1e4,np.float32)

def join(s,d,k):
    f=field[s]
    f[:]=np.minimum(f,d)-np.maximum(0,k-np.abs(f-d))**2/(4*k)

def loft(rows,blend=22,style=None,twist=0,power=2):
    # Horizontal sections: elevation, lateral offset, forward offset, half-width, half-depth.
    rows=np.array(sorted(rows))
    lo,hi=rows[0,0],rows[-1,0]
    radius=np.maximum(rows[:,3],rows[:,4])+blend+9
    a,b=rows[:,1],rows[:,2]
    bounds=[(np.min(a-radius),np.max(a+radius)),(lo-blend-9,hi+blend+9),(np.min(b-radius)-36,np.max(b+radius)+36)]
    s=tuple(slice(*np.searchsorted(ax,bb)) for ax,bb in zip([x,y,z],bounds))
    u,v,w=(X[s[0]],Y[:,s[1]],Z[:,:,s[2]])
    c=np.clip(v,lo,hi)
    ox,oz,rx,rz=PchipInterpolator(rows[:,0],rows[:,1:],axis=0)(c).astype(np.float32).transpose(3,0,1,2)
    dx,dz=u-ox,w-oz
    if style is not None:
        dz=dz-style(dx,c,dz)
    if twist:
        si,co=np.sin(twist),np.cos(twist)
        dx,dz=dx*co+dz*si,dz*co-dx*si
    if power==2:
        mag=np.sqrt((dx/rx)**2+(dz/rz)**2)
    else:
        mag=(abs(dx/rx)**power+abs(dz/rz)**power)**(1/power)
    d=(mag-1)*np.minimum(rx,rz)
    end=np.abs(v-c)-np.minimum(c-lo,hi-c)
    distance=np.minimum(np.maximum(d,end),0)+np.sqrt(np.maximum(d,0)**2+np.maximum(end,0)**2)
    join(s,distance,blend)

def bell(u,v,cx,cy,rx,ry):
    return np.exp(-((u-cx)/rx)**2-((v-cy)/ry)**2)

def face(x,y,z):
    # Attenuated brow, orbits, bridge, cheeks, philtrum and chin.
    g=lambda *args: bell(x,y,*args)
    relief=(4*g(31,1681,31,9)-6*g(33,1667,24,11)
        +4*g(31,1664,17,5)-2*g(31,1663,19,1.6)
        +6*g(43,1642,25,18)+7*g(0,1651,11,30)
        +14*g(0,1631,10,11)+4*g(11,1626,7,6)
        -3*g(1,1619,13,4)+3*g(7,1611,10,9)
        +3*g(10,1605,12,4)-3*g(3,1601,21,2.5)
        +3*g(0,1596,19,4)-3*g(0,1589,17,6)
        +7*g(0,1573,28,14)-3*g(59,1611,18,21))
    return relief*np.clip(z/38,0,1)

def torso(x,y,z):
    g=lambda *args: bell(x,y,*args)
    front=3.5*g(78,1440+0.09*x,83,9)-4*g(0,1442,21,18)+4*g(81,1360,68,48)
    rear=-5*g(87,1380,60,73)+3*g(0,1320,14,150)
    return np.where(z>0,front,rear)*np.clip(abs(z)/45,0,1)

# Head and ears.
loft([(1557,0,61,4,5),(1561,0,56,24,24),(1575,0,41,40,47),
      (1599,0,27,57,65),(1632,0,11,69,85),(1676,0,4,76,94),
      (1717,0,1,74,92),(1745,0,-2,64,78),(1766,0,-6,45,54),
      (1776,0,-9,26,35),(1779,0,-10,13,16),(1780,0,-10,5,5)],style=face,power=2.06)
loft([(1615,69,5,2,3),(1621,72,3,6,10),(1650,76,1,8,16),
      (1668,76,-4,7,13),(1674,75,-6,2,4)],blend=6)
# Neck and spine, with a gentle forward inclination.
loft([(1427,0,-11,92,76),(1470,0,-13,73,69),(1515,0,-15,55,59),
      (1559,0,-15,51,56),(1595,0,-13,55,57),(1635,0,-7,57,62)],27)
loft([(828,0,-15,5,8),(859,0,-19,102,84),(916,0,-19,171,120),
      (971,0,-17,173,123),(1039,0,-11,158,111),(1123,0,-4,138,102),
      (1180,0,-3,144,102),(1280,0,-1,174,119),(1356,0,-4,184,124),
      (1410,0,-7,187,106),(1445,0,-10,186,87),(1463,0,-12,171,74),
      (1474,0,-14,133,61),(1491,0,-16,77,47),(1506,0,-17,22,27)],34,torso,power=2.21)

# Right leg, ankle and boot. The other half is reflected after the union.
loft([(33,148,-30,31,33),(76,147,-27,38,50),(112,145,-24,36,47),
      (170,143,-20,39,47),(237,142,-18,50,62),(329,137,-13,59,81),
      (376,134,-2,58,74),(430,130,14,55,63),(477,128,23,58,65),
      (507,127,23,57,63),(573,122,13,67,79),(661,112,4,79,98),
      (770,103,-6,87,109),(860,94,-16,90,112),(936,88,-18,88,105),
      (982,92,-15,64,78),(1028,83,-12,44,55)],31,power=2.08)
loft([(0,163,41,39,124),(6,163,43,48,133),(19,164,45,51,137),
      (33,164,43,49,132),(46,160,25,46,108),(59,155,1,42,85),
      (76,152,-11,37,64),(102,146,-22,30,44),(127,145,-23,23,31)],13,twist=-0.13,power=2.36)

# Relaxed arms and wrists, with hands slightly in front of the hip plane.
loft([(828,387,31,19,24),(857,374,23,26,34),(886,362,16,27,36),
      (921,350,8,31,40),(992,329,-5,42,52),(1041,314,-11,47,57),
      (1083,301,-14,44,52),(1119,290,-16,41,45),(1164,276,-13,44,49),
      (1231,253,-8,52,63),(1299,230,-7,54,65),(1355,213,-6,60,70),
      (1398,200,-6,64,77),(1428,192,-7,57,68),(1455,180,-7,41,49),
      (1463,173,-7,19,24),(1467,170,-7,9,13)],29)
loft([(760,413,40,8,27),(779,405,40,16,46),(808,395,36,21,46),
      (841,381,29,23,38),(862,372,23,22,31),(882,363,18,19,28)],11,twist=0.46,power=2.35)
# Four tapered fingers in a relaxed curl, and an opposing thumb.
for i,(length,radius) in enumerate([(68,9),(79,10),(84,10.5),(78,10)]):
    dx,dz=421-10*i,11+20*i
    yy=778-length
    loft([(yy,dx-1,dz+5,2,2),(yy+6,dx+1,dz+5,7,7),
          (yy+22,dx+8,dz+3,radius*.86,radius*.86),
          (752,dx+7,dz+1,radius*.93,radius*.93),
          (777,dx,dz,radius+2,radius+2),(797,dx-7,dz-3,8,9)],5)
loft([(743,360,103,2,4),(750,359,103,9,10),(777,358,90,11,13),
      (802,362,76,14,17),(824,366,59,14,17),(845,371,46,12,16)],8)

# Feather the transition between the lower torso and the top of the legs.
region=(slice(0,np.searchsorted(x,210)), slice(*np.searchsorted(y,[753,1006])), slice(*np.searchsorted(z,[-173,145])))
focus=field[region]
falloff=np.exp(-((Y[:,region[1]]-874)/57)**2)*np.clip((X[region[0]]-14)/45,0,1)
focus+=falloff*(gaussian_filter(focus,11/STEP)-focus)
# Mirror the half-sculpt, then extract a closed mesh and simplify its flat regions.
vol=np.ascontiguousarray(np.concatenate([field[:0:-1],field],axis=0).transpose(2,1,0))
im=vtk.vtkImageData()
im.SetOrigin(float(-x[-1]),float(y[0]),float(z[0]))
im.SetDimensions(*vol.shape[::-1])
im.SetSpacing(STEP,STEP,STEP)
im.GetPointData().SetScalars(numpy_to_vtk(vol.ravel()))
iso=vtk.vtkFlyingEdges3D()
iso.SetInputData(im)
iso.SetValue(0,0.137)
iso.ComputeNormalsOff()
iso.Update()
smooth=vtk.vtkWindowedSincPolyDataFilter()
smooth.SetInputConnection(iso.GetOutputPort())
smooth.SetNumberOfIterations(32)
smooth.SetPassBand(.08)
smooth.NormalizeCoordinatesOn()
smooth.Update()
reduce=vtk.vtkQuadricDecimation()
reduce.SetInputConnection(smooth.GetOutputPort())
reduce.SetTargetReduction(1-target/smooth.GetOutput().GetNumberOfPolys())
reduce.VolumePreservationOn()
reduce.Update()
mesh=reduce.GetOutput()
v=vtk_to_numpy(mesh.GetPoints().GetData()).astype(float)
t=vtk_to_numpy(mesh.GetPolys().GetConnectivityArray()).reshape(-1,3)
print('vertices',len(v),'triangles',len(t),'bounds',v.min(0),v.max(0))
v[:,1]-=(v[:,1].max()+v[:,1].min())*.5
v/=v[:,1].max()
# Ensure consistent exterior winding and exactly two neighbours per edge.
a,b,c=v[t].transpose(1,0,2)
if np.einsum('ij,ij',a,np.cross(b,c)) < 0: t=t[:,::-1]
edges=np.sort(np.stack([t,t[:,[1,2,0]]],axis=2).reshape(-1,2),axis=1)
assert np.all(np.unique(edges,axis=0,return_counts=True)[1]==2)
assert len(v)-len(t)//2==2
assert v.max()<=1.00001 and v.min()>=-1.00001 and len(v)<65535
quant=np.round(32767*(1+v)).astype('<u2')
assert len(np.unique(quant,axis=0))==len(v)
a,b,c=quant[t].astype(np.int64).transpose(1,0,2)
assert np.all(np.any(np.cross(b-a,c-a),axis=1))
directed=set(zip(t.ravel(),t[:,[1,2,0]].ravel()))
assert len(directed)==t.size and all((b,a) in directed for a,b in directed)
neighbours=[[] for _ in v]
for a,b in directed:
    neighbours[a].append(b)
seen={0}
stack=[0]
while stack:
    for other in neighbours[stack.pop()]:
        if other not in seen:
            seen.add(other)
            stack.append(other)
assert len(seen)==len(v)


# Sort the surface spatially by Morton code. Nearby coordinates and
# triangle neighbours then take small values, even in plain numeric arrays.
key=np.zeros(len(quant),np.uint64)
for j in range(16):
    for i in range(3):
        key|=(quant[:,i].astype(np.uint64)>>j & 1)<<(j*3+i)
order=np.argsort(key,kind='stable')
faces=np.argsort(order)[t].astype(np.int32)
col=np.argmin(faces,axis=1)
faces=np.stack([faces[np.arange(len(faces)),(col+i)%3] for i in range(3)],axis=1)
faces=faces[np.argsort(faces[:,0],kind='stable')]
faces[:,1:]-=faces[:,0,None]
faces[:,0]=np.diff(faces[:,0],prepend=0)
deltas=np.diff(quant[order].astype(np.int32)-32767,axis=0,prepend=0)

def jsarray(name,values):
    lines=[','.join(map(str,row)) for row in np.array_split(values.ravel(),(values.size+89)//90)]
    return 'export const '+name+' = [\n  '+',\n  '.join(lines)+'\n]\n'

path=Path(__file__).resolve().parents[1]/'site'/'viewer'/'geometry-data.js'
output=("// Generated by tools/sculpt.py. Coordinate deltas and triangle offsets.\n"+
                jsarray("deltas",deltas)+jsarray("triangles",faces))
if args.check:
    if path.read_bytes()!=output.encode('utf-8'):
        raise SystemExit('Surface differs from generated module')
    print('Geometry, topology and saved module verified')
else:
    path.write_bytes(output.encode('utf-8'))
