"""Rebuild public/data/chuang.bin. Offline only: python -X utf8 scripts/sculpt_chuang.py

A continuous isosurface is used so deltoids, palms, lids, knees and ankles
flow into the core rather than intersecting primitives. The working units
follow the frontal elevation published by the NJU archives (x about centre,
y downwards, depth towards the viewer). Depths are an artistic estimate.
https://dawww.nju.edu.cn/info/1201/11891.htm
https://alumni.nju.edu.cn/f2/37/c21691a520759/pagem.htm
"""
from pathlib import Path
from itertools import product
import struct
import numpy as np
from scipy.interpolate import PchipInterpolator
from scipy.ndimage import gaussian_filter, map_coordinates


def axis(*bands):
    return np.concatenate([np.linspace(a, b, int(np.ceil((b-a)/step)), endpoint=False,
                           dtype=np.float32) for a, b, step in bands])


axes = (axis((-333,-280,1.55),(-280,-45,2.8),(-45,45,.95),(45,280,2.8),(280,333,1.55)),
        axis((416,550,.92),(550,649,1.9),(649,1122,2.8),(1122,1198,1.75)),
        axis((-126,-24,2.7),(-24,83,1.24),(83,210,2.4)))
field = np.full([len(a) for a in axes], 1000., dtype=np.float32)


def patch(bounds):
    region = tuple(slice(*np.searchsorted(a, (lo,hi))) for a,(lo,hi) in zip(axes,bounds))
    return field[region], np.ix_(*[a[s] for a,s in zip(axes,region)])


def blend(dest, shape, smooth, cut=False):
    if cut:
        dest *= -1
    h = np.maximum(0, smooth - np.abs(dest - shape))
    dest[:] = np.minimum(dest, shape) - .25/smooth * h*h
    if cut:
        dest *= -1


def oval(center, radius, smooth=3., roll=0, pitch=0, yaw=0, cut=False, power=2):
    # Rotated ellipsoids also cut negative shapes, e.g. the orbit and mouth.
    cx,cy,cz = center
    rx,ry,rz = radius
    a,b,c = np.deg2rad([roll,pitch,yaw])
    ca,cb,cc,sa,sb,sc = np.cos(a),np.cos(b),np.cos(c),np.sin(a),np.sin(b),np.sin(c)
    rot = np.asarray([[ca,-sa,0],[sa,ca,0],[0,0,1]]) @ np.asarray(
        [[1,0,0],[0,cb,-sb],[0,sb,cb]]) @ np.asarray([[cc,0,sc],[0,1,0],[-sc,0,cc]])
    r = (np.abs(rot) @ np.asarray(radius)) + smooth + 3
    f,(x,y,z) = patch([(v-d,v+d) for v,d in zip(center,r)])
    x,y,z = x-cx,y-cy,z-cz
    d = np.zeros_like(f)
    for (u,v,w),s in zip(rot.T.astype('f'), radius):
        q = (x*u+y*v+z*w)/s
        d += q*q if power==2 else np.abs(q)**power
    blend(f,(d**(1/power)-1)*min(rx,ry,rz),smooth,cut)


def loft(rows, smooth=6, along=1, power=2):
    """Smooth sections (station, centre across, centre deep, two radii)."""
    arr = np.asarray(rows)
    A, B = [i for i in range(3) if i != along]
    regions = [None]*3
    regions[along] = (arr[0,0]-smooth-2, arr[-1,0]+smooth+2)
    for i,dim in [(1,A),(2,B)]:
        regions[dim] = ((arr[:,i]-arr[:,i+2]).min()-smooth-5, (arr[:,i]+arr[:,i+2]).max()+smooth+5)
    f,grid = patch(regions)
    t = grid[along]
    u,v,w,h = np.moveaxis(PchipInterpolator(arr[:,0],arr[:,1:])(
        np.clip(t,arr[0,0],arr[-1,0])).astype('f'), -1, 0)
    # Stations are not evenly spaced; use the physical distance for all blends.
    d = ((np.abs((grid[A]-u)/w)**power + np.abs((grid[B]-v)/h)**power)**(1/power)-1)*np.minimum(w,h)
    blend(f,np.maximum(d,np.maximum(arr[0,0]-t,t-arr[-1,0])),smooth)


def torso():
    loft([(519,0,12,26,25),(540,1,12,29,30),(557,1,11,41,37),
          (577,0,8,78,47),(600,0,5,95,54),(625,0,3,100,58),
          (649,0,0,94,59),(678,-2,-2,89,55),(711,-3,-2,82,51),
          (745,-5,-3,76,48),(786,-6,-4,81,56),(817,-8,-6,85,57),
          (843,-11,-8,68,42),(868,-11,-8,22,24)],10,power=2.34)
    for s in (-1,1):
        # Trapezius, sternomastoid, the crest of each scapula and the back.
        oval((s*47,570,-5),(51,18,31),12,roll=s*14)
        oval((s*17,541,31),(6,33,6),5,roll=s*20,pitch=21)
        oval((s*48,602,-32),(51,31,24),12,roll=-s*26)
        oval((s*51,646,-27),(34,72,23),10,roll=s*22)
        oval((s*22,690,-41),(17,74,12),9,roll=s*7)
        oval((s*40,794,-36),(40,50,30),12)
        # The actual figure is cast in broad, chased planes. Its pectoral
        # edge, serratus and abdominal creases converge on the sternum.
        oval((s*43,596,42),(46,36,23.5),12,roll=-s*10,power=2.4)
        oval((s*36,615,56),(42,16,14),8,roll=s*5,power=3.1)
        oval((s*44,571,44),(44,5,8),5,roll=-s*11)
        for i in range(3):
            oval((s*(71-i*3),650+i*27,27),(21-i,17,29-i*1.8),5,roll=s*22,power=2.5)
        for y,w,h,z,dep,tilt in [(646,35,12.3,53,16,11),(670,32,14.3,51,16,18),
                                 (696,29,15,48,16,16),(721,28,12,44,15,12)]:
            oval((s*(w-3),y+s*.75,z),(w,h,dep),4.8,roll=s*tilt,power=2.85)
        oval((s*51,689,37),(18,32,14),9,roll=s*21)
    # Fine central channel cut only in the front half.
    oval((-1,618,73),(2.6,45,6.5),2,cut=True)
    oval((-2,672,67),(2.1,35,7),1.5,cut=True)
    oval((-3,709,64),(1.9,26,7),1.4,cut=True)


def head():
    # Jaw angles and chin, an almost level gaze, squared temples and
    # cropped hair. The colour stays the same dark cast metal throughout.
    loft([(439,0,11,9,14),(444,0,12,28,30),(453,1,13,36,41),
          (469,1,14,38,45),(483,1,15,37,43),(494,1,16,36,42),
          (506,1,18,33,39),(517,1,20,29,36),(527,1,28,22,30),
          (534,1,38,14,20),(538,1,39,6,10)],3.5,power=2.45)
    oval((0,452,11),(38,14,44),2.3,power=2.5)
    oval((0,451,39),(34,5.3,17),1.6,roll=1,power=2.7)
    oval((1,520,53),(17,15,9),3)
    oval((1,528,55),(13,7,8),2.2)
    for s in (-1,1):
        oval((1+s*34,494,11),(6,11,7),2,roll=s*12)
        oval((1+s*39,493,13),(3.2,6,4.3),1.2,cut=True)
        oval((1+s*36,496,16),(2.6,4,3),1)
        oval((1+s*21,497,49),(12,10,6),4.2,roll=-s*27,yaw=s*27)
        oval((s*16,485,55.5),(13.8,6.1,6.1),2.4,cut=True,roll=-s*3,yaw=s*14)
        oval((s*15,478,54),(14.4,4.2,5.2),3.2,roll=-s*7,yaw=s*15,power=2.65)
        oval((s*16,486.6,51),(9.4,3.6,5.25),1.7,yaw=s*13)
        oval((s*16,484.3,54),(10.4,1.55,3.1),1.2,roll=s*1,yaw=s*13)
        oval((s*16,489,53.3),(10,1.6,3.1),1.4,yaw=s*15)
        oval((s*15.5,486.3,56.7),(2,1.7,2.1),.7,cut=True)
        oval((s*10,509,55),(6,14,5),2,roll=-s*24)
        oval((s*6,503,61.7),(4.2,3.7,4.7),1.4)
        oval((s*3,510,59),(1.6,5.6,2.4),1.7)
        oval((s*5.5,514.7,61.5),(7.4,2.25,3.3),1,roll=s*8)
    oval((0,489,57),(5.6,17.8,7.2),2.3,pitch=18)
    oval((0,501,64.3),(5.6,4.5,6.0),1.4)
    for s in (-1,1):
        oval((s*5.4,505,65),(2.4,1.4,3.3),.7,cut=True,roll=-s*16)
    oval((.5,519.2,61.6),(10,2.5,3.4),1.3)
    oval((.5,516.8,63.5),(12.2,1.05,3.2),.8,cut=True)
    oval((.5,523,64.2),(8,1.3,2.8),.75,cut=True)


def arms():
    for s in (-1,1):
        level = (s+1)*1.25
        rows = [(61,589,3,20,22),(81,590,5,32,37),(97,590,3,30,33),
                (115,598,-1,26,26),(135,612,-10,24,26),(160,626,-16,23,25),
                (181,635,-21,22,21),(196,639,-24,22,22),(210,639,-24,25,25),
                (234,639,-21,23,23),(261,638,-17,17,18),(282,635,-13,13,16),
                (296,631,-8,13,17),(307,626,-5,12,16)]
        loft(sorted((s*x,y+level,z,h,d) for x,y,z,h,d in rows),6,along=0)
        oval((s*97,589+level,8),(39,26,31),8,roll=s*31)
        oval((s*148,622+level,2),(50,14,13),4,roll=s*19,power=2.65)
        oval((s*146,634+level,-17),(55,13,20),4.5,roll=s*22,power=2.55)
        oval((s*197,644+level,-26),(18,17,20),4)
        oval((s*235,631+level,-6),(43,13,15),5,roll=-s*2,power=2.45)
        oval((s*232,649+level,-20),(46,11,20),4.5,roll=-s*11,power=2.45)
        # Thenar pad lies against the inner face of the post. Spread
        # separate digits in depth so the silhouette reads from both sides.
        oval((s*300,616+level,-5),(13,24,23),5,roll=s*12,power=2.55)
        oval((s*294,618+level,9),(11,14,12),3)
        for finger,(z,tip,w) in enumerate([(-22,574,4.7),(-12,561,5),(-1,555,5.4),(10,560,5)]):
            x = 306 - (finger==0)
            loft([(tip+level,s*(x+1),z,2,2),(tip+level+4,s*(x+1),z,4.8,w-.4),
                  (tip+level+15,s*(x-1),z,5.8,w),(590+level,s*(x-1),z,6.1,w+.55),
                  (608+level,s*(x-3),z,8,w+1)],1.15)
        oval((s*301,598+level,21),(8,23,7),2.6,roll=s*13,pitch=-24)
        oval((s*306,584+level,27),(5,11,6),2)


def legs():
    for s in (-1,1):
        fore = s>0
        rows = ([(791,39,12,27,37),(831,47,18,45,52),(867,54,34,48,51),
                 (919,67,51,42,45),(954,77,61,35,36),(972,79,62,33,36),
                 (993,82,63,31,32),(1038,88,59,35,36),(1087,94,66,28,29),
                 (1127,99,75,21,23),(1146,101,78,21,24),(1166,104,78,19,22)] if fore else
                [(781,46,-25,22,28),(825,53,-28,48,49),(872,61,-30,51,54),
                 (916,72,-29,47,47),(957,82,-22,36,38),(977,86,-21,34,34),
                 (1002,91,-30,33,32),(1038,97,-46,33,36),(1070,102,-57,29,32),
                 (1118,109,-74,19,22),(1137,110,-78,20,23),(1166,111,-77,19,22)])
        loft([(y,s*x,z,w,h) for y,x,z,w,h in rows],10,power=2.13)
        if fore:
            oval((65,892,69),(31,80,20),7,roll=-15,pitch=17)
            oval((51,929,61),(18,38,23),7,roll=-21,pitch=20)
            oval((94,896,55),(17,54,21),7,roll=-14,pitch=21)
            oval((78,965,89),(23,23,14),4,pitch=12)
            oval((70,1034,43),(19,46,23),6,roll=-5)
            oval((105,1031,48),(20,50,22),6,roll=-8)
            oval((84,1050,89),(13,66,8),5,roll=-8)
        else:
            oval((-84,913,6),(33,67,16),8,roll=14,pitch=7)
            oval((-84,970,3),(23,24,16),5)
            oval((-79,1033,-61),(16,44,22),7,roll=10,pitch=-19)
            oval((-111,1031,-60),(20,47,22),7,roll=12,pitch=-19)
            oval((-99,1055,-21),(11,69,9),6,roll=10,pitch=-20)
        xx,z = (101,76) if fore else (-111,-78)
        oval((xx,1151,z),(21,26,27),4)
        oval((xx+s*17,1138,z),(7,10,9),2.3)
        oval((xx-s*14,1141,z+3),(7,10,9),2.3)
        def fx(d):
            return xx + d*(.12 if fore else -.055)
        loft([(z+dz,fx(dz),y,w,h) for dz,y,w,h in [
            (-20,1158,15,19),(-7,1155,21,23),(12,1152,22,26),
            (34,1156,21,20),(50,1161,25,15),(64,1164,29,13),(76,1166,27,10)]],
             4,along=2,power=2.25)
        for i,(offset,l,r) in enumerate([(-19,99,7.8),(-5.5,100,6.1),(6.2,96,5.55),(16,90,4.9),(24.8,84,4.6)]):
            oval((fx(80)+s*offset,1167,z+(l+66)/2),(r,r+1,(l-66)/2),1.6,power=2.55)
            oval((fx(54)+s*offset*.83,1151+i*.9,z+49),(3.4,4,21),1.9,pitch=-21)
    # Both soles and both palms meet flat, machined planes.
    f,(x,y,z) = patch([(-330,330),(1150,1198),(-125,207)])
    np.maximum(f,y-1174,out=f)
    f,(x,y,z) = patch([(-330,330),(545,650),(-60,58)])
    np.maximum(f,np.abs(x)-310,out=f)


def close_creases(grid):
    # The diagonal sign case in a grid face would connect four quads at
    # one edge. Bridge the nearer pair inside the solid before indexing.
    for _ in range(12):
        count = 0
        for plane in (grid, grid.transpose(1,2,0), grid.transpose(2,0,1)):
            corners = [plane[:-1,:-1],plane[1:,:-1],plane[1:,1:],plane[:-1,1:]]
            a,b,c,d = [v<0 for v in corners]
            bad = np.nonzero((a==c) & (b==d) & (a!=b))
            if not len(bad[0]):
                continue
            count += len(bad[0])
            distances = np.stack([v[bad] for v in corners])
            indices = np.where(distances<0,np.inf,distances).argmin(axis=0)
            for i,v in enumerate(corners):
                v[tuple(x[indices==i] for x in bad)] = -.085
        if not count:
            return
    raise RuntimeError("unresolved saddle in facial detail")


def cells():
    # Indexed surface nets. Every shared sign-changing edge generates a
    # single quad. A rectilinear grid concentrates samples on the face.
    neg = field < 0
    active = np.zeros(tuple(n-1 for n in neg.shape), bool)
    for offset in product([0,1], repeat=3):
        active |= neg[tuple(slice(i, n-1+i) for i,n in zip(offset, neg.shape))] != neg[:-1,:-1,:-1]
    ijk = np.argwhere(active)
    ids = np.full(active.shape, -1, dtype=np.int32)
    ids[tuple(ijk.T)] = np.arange(len(ijk))
    p = np.zeros(ijk.shape)
    weights = np.zeros(len(p))
    faces = []
    eye = np.eye(3, dtype=np.int32)
    for k in range(3):
        u,v,w = eye[k],eye[(k+1)%3],eye[(k+2)%3]
        for corner in (0*v,v,w,v+w):
            a = ijk+corner
            f0,f1 = field[tuple(a.T)],field[tuple((a+u).T)]
            hit = (f0<0)!=(f1<0)
            ratio = f0[hit]/(f0[hit]-f1[hit])
            p[hit] += corner+u*ratio[:,None]
            weights[hit] += 1
        start = [slice(None)]*3
        end = start.copy()
        start[k],end[k] = slice(0,-1),slice(1,None)
        base = np.argwhere(neg[tuple(start)] != neg[tuple(end)])
        quad = np.array([ids[tuple((base-r).T)] for r in [0*v,v,v+w,w]]).T
        assert quad.min() >= 0, "unbounded surface"
        # The final vertical axis is inverted relative to photo coordinates.
        rev = neg[tuple(base.T)]
        quad[rev] = quad[rev,::-1]
        faces.extend([quad[:,[0,1,2]],quad[:,[0,2,3]]])
    pos = np.column_stack([ax[i]+(ax[i+1]-ax[i])*(d/weights) for ax,i,d in zip(axes,ijk.T,p.T)])
    return pos, np.concatenate(faces)


def unit(v):
    return v/np.maximum(1e-9, np.linalg.norm(v,axis=1))[:,None]


def relax(p,f):
    # Two light Taubin passes preserve eyelid and finger relief.
    a, b = f.ravel(), np.roll(f,1,1).ravel()
    counts = np.maximum(1,np.bincount(a,minlength=len(p)))[:,None]
    for amount in (.44,-.28,.38,-.24):
        s = np.column_stack([np.bincount(a,weights=coord[b],minlength=len(p)) for coord in p.T])
        p += amount*(s/counts-p)


def reduce_mesh(p, f, goal=57600):
    """Parallel independent edge collapses. Keep a denser sampling around
    fingers, eyes and toes, and forbid folds or a changed one-ring topology."""
    from scipy.sparse import csr_matrix
    while len(p)>goal:
        m = len(p)
        a,b,c = p[f].transpose(1,0,2)
        face = np.cross(b-a,c-a)
        n = unit(face)
        # Measure total point-to-tangent-plane error around each source.
        tri = f.ravel()
        other = np.roll(f,-1,1).ravel()
        Q = np.column_stack([np.bincount(tri,weights=np.repeat(n[:,i]*n[:,j],3),minlength=m)
                             for i,j in [(0,0),(1,1),(2,2),(0,1),(0,2),(1,2)]])
        a,b = tri,other
        dx,dy,dz = (p[b]-p[a]).T
        q0,q1,q2,q3,q4,q5 = Q[a].T
        err = q0*dx**2+q1*dy**2+q2*dz**2+2*(q3*dx*dy+q4*dx*dz+q5*dy*dz)
        score = (err+.012*(dx**2+dy**2+dz**2))
        x,y,z = p.T
        weight = np.ones(m)
        weight[(y<535) & (z>4)] = 7.0
        weight[(y>1136) | (np.abs(x)>284)] = 2.5
        score *= weight[a]
        adjacency = csr_matrix((np.ones(len(tri),dtype=np.int8),(tri,other)),shape=(m,m))
        links = (adjacency@adjacency).multiply(adjacency).tocsr()
        score[np.asarray(links[a,b]).ravel()!=2] = np.inf
        best = np.full(m,np.inf)
        np.minimum.at(best,a,score)
        dest = np.arange(m)
        choice = score==best[a]
        dest[a[choice]] = b[choice]
        # A replacement must retain the orientation of each surviving face.
        indices = np.roll(f,-2,1).ravel()
        cross = np.cross(p[b]-p[dest[a]],p[indices]-p[dest[a]])
        invalid = (np.sum(cross*np.repeat(n,3,axis=0),axis=1)
                  < .13*np.repeat(np.linalg.norm(face,axis=1),3))
        best[a[invalid & (dest[a]!=b) & (dest[a]!=indices)]] = np.inf
        low = np.full(m,np.inf)
        np.minimum.at(low,a,best[b])
        accepted = np.flatnonzero(best<low)
        if not len(accepted):
            raise RuntimeError("no safe simplification candidates")
        if len(accepted)>m-goal:
            accepted = accepted[np.argsort(best[accepted])[:m-goal]]
        idx = np.arange(m)
        idx[accepted] = dest[accepted]
        take = idx==np.arange(m)
        f = (np.cumsum(take)-1)[idx[f]].astype(np.int32)
        f = f[(f[:,0]!=f[:,1]) & (f[:,0]!=f[:,2]) & (f[:,1]!=f[:,2])]
        p = p[take]
    return p,f


def sample(pts):
    coords = [np.interp(col,ax,np.arange(len(ax))) for col,ax in zip(pts.T,axes)]
    return map_coordinates(field,coords,order=1)


def bake(points, faces):
    # Normals from the sculpt, not the reduced triangle count. Occlusion
    # records recessed planes and undercuts, never a fixed sun direction.
    e = np.eye(3)
    norm = unit(np.column_stack([sample(points+v*1.35)-sample(points-v*1.35) for v in e]))
    ao = np.zeros(len(points))
    for r,w in [(3.,.17),(9.,.22),(20.,.21)]:
        ahead = sample(points+norm*r)
        ao += w*np.clip(1-ahead/r,0,1)
    # A reduction of the tool marks into small irregular planar patches.
    # Keep each patch tangent to the cast, and preserve the contact planes.
    from scipy.spatial import cKDTree
    rng = np.random.default_rng(2012)
    x,y,z = points.T
    amount = np.where((y < 540) | (np.abs(x)>278),.30,.67)
    amount *= np.clip(np.minimum(1174-y,310-np.abs(x))*.42,0.,1.)
    for spacing,scale in [(13.,.7),(5.,.36)]:
        cells = np.unique(np.floor(points/spacing).astype(np.int32),axis=0)
        sites = (cells+rng.uniform(.06,.94,cells.shape))*spacing
        nearest = cKDTree(sites).query(points)[1]
        plane = unit(np.array([np.bincount(nearest,weights=a,minlength=len(cells)) for a in norm.T]).T)
        chisel = plane[nearest]-norm
        chisel *= np.minimum(1.,.19/np.maximum(1e-6,np.linalg.norm(chisel,axis=1)))[:,None]
        norm = unit(norm+amount[:,None]*scale*chisel)
        ao += rng.uniform(-.040,.040,len(cells))[nearest]*amount
    # The eyelids are thinner than the finite-difference stencil. At narrow
    # folds constrain the smoothed normals by the actual one-ring tangents
    # after coordinate quantisation. Reverse the photo-space winding here.
    a,b,c = (np.round(points*32)/32)[faces].transpose(1,0,2)
    geometric = unit(np.cross(c-a,b-a))
    for _ in range(6):
        alignment = (norm[faces].mean(axis=1)*geometric).sum(axis=1)
        tight = alignment < .18
        if not tight.any():
            break
        correction = geometric[tight]*(.24-alignment[tight,None])
        np.add.at(norm,faces[tight],correction[:,None,:])
        norm = unit(norm)
    assert alignment.min() > .1, 'check undercut surface orientation'
    return norm,np.clip(1-ao,.35,1.)


def save(path,p,f,n,ao):
    p[:,1] = 1174-p[:,1]
    n[:,1] *= -1
    assert np.max(np.abs(p)) < 1024 and np.isfinite(p).all()
    assert f.max() < len(p) and f.min() >= 0
    with path.open('wb') as file:
        file.write(struct.pack('<4sII',b'CHG1',len(p),len(f)))
        file.write(np.round(p*32).astype('<i2').tobytes())
        file.write(np.round(np.column_stack([n*127,ao*255])).astype('i2').astype('u1').tobytes())
        file.write(f.astype('<u2' if len(p)<65536 else '<u4').tobytes())
    print(f'{path.name}: {len(p):,} vertices, {len(f):,} triangles, {path.stat().st_size:,} bytes')


if __name__ == '__main__':
    torso()
    head()
    arms()
    legs()
    # Smooth very fine creases that would undersample the isosurface.
    detail,_ = patch([(-50,50),(438,540),(-11,84)])
    detail[:] = gaussian_filter(detail,.64)
    close_creases(detail)
    p,f = cells()
    print('sampled', len(p), len(f), flush=True)
    relax(p,f)
    p,f = reduce_mesh(p,f)
    n,ao = bake(p,f)
    save(Path(__file__).resolve().parents[1]/'public/data/chuang.bin',p,f,n,ao)
