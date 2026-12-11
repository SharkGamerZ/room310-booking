"""The Part mesh builder, extracted from export.py (task T2).

One Part is one flat-colour mesh and one glTF node. Boxes, rounded boxes,
cylinders, lumps, prisms, tubes and free meshes, plus the atlas UV helpers
(`uv_box`, `uv_along`, `decal`). Runs inside Blender.
"""

import math

import bpy
import bmesh
from mathutils import Matrix, Vector

from .materials import material
from .tex import TEX_CELLS, TEX_SIZE


class Part:
    """One flat-colour mesh, one glTF node."""

    def __init__(self, name, cells=None, atlas_size=None):
        self.name = name
        self.bm = bmesh.new()
        self.groups = []
        self.origin = None
        self.last_faces = []
        self.last_bounds = None
        # atlas cells and size for uv_box, uv_along and decal: the legacy 128 x 128 atlas by
        # default, the 128 x 384 character atlas for parts built by build_parts.py
        self.cells = TEX_CELLS if cells is None else cells
        self.tex_w, self.tex_h = (TEX_SIZE, TEX_SIZE) if atlas_size is None else atlas_size

    def group_index(self, group):
        if group not in self.groups:
            self.groups.append(group)
        return self.groups.index(group)

    def append(self, tmp, group):
        index = self.group_index(group)
        vmap = {}
        for v in tmp.verts:
            vmap[v] = self.bm.verts.new(v.co)
        added = []
        for f in tmp.faces:
            nf = self.bm.faces.new([vmap[v] for v in f.verts])
            nf.material_index = index
            added.append(nf)
        self.last_faces = added
        tmp.free()

    def box(self, name, lo, hi, group, M=None, bevel=0.0, bevel_top=False, rv=0.0, rt=0.0,
            rb=0.0, seg=1, cuts=None, facing=None):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        lo, hi = Vector(lo), Vector(hi)
        for v in bm.verts:
            v.co = Vector((lo.x if v.co.x < 0 else hi.x,
                           lo.y if v.co.y < 0 else hi.y,
                           lo.z if v.co.z < 0 else hi.z))
        if bevel > 0:
            rv, seg = bevel, 1
            if bevel_top:
                rt = bevel
        if rv > 0:
            edges = [e for e in bm.edges if abs(e.verts[0].co.z - e.verts[1].co.z) > 1e-6]
            if edges:
                bmesh.ops.bevel(bm, geom=edges,
                                offset=min(rv, (hi.x - lo.x) / 2 - 0.01, (hi.y - lo.y) / 2 - 0.01),
                                segments=seg, profile=0.5, affect='EDGES', clamp_overlap=True)
        if rt > 0:
            edges = [e for e in bm.edges
                     if abs(e.verts[0].co.z - hi.z) < 1e-4 and abs(e.verts[1].co.z - hi.z) < 1e-4]
            if edges:
                bmesh.ops.bevel(bm, geom=edges, offset=rt, segments=seg, profile=0.5,
                                affect='EDGES', clamp_overlap=True)
        if rb > 0:
            edges = [e for e in bm.edges
                     if abs(e.verts[0].co.z - lo.z) < 1e-4 and abs(e.verts[1].co.z - lo.z) < 1e-4]
            if edges:
                bmesh.ops.bevel(bm, geom=edges, offset=rb, segments=seg, profile=0.5,
                                affect='EDGES', clamp_overlap=True)
        if cuts:
            for clo, chi in cuts:
                for axis in range(3):
                    for value in (clo[axis], chi[axis]):
                        no = Vector((0, 0, 0))
                        no[axis] = 1
                        co = Vector((0, 0, 0))
                        co[axis] = value
                        geom = list(bm.verts) + list(bm.edges) + list(bm.faces)
                        bmesh.ops.bisect_plane(bm, geom=geom, plane_co=co, plane_no=no)
                dead = []
                for f in bm.faces:
                    c = f.calc_center_median()
                    if all(clo[a] - 1e-3 < c[a] < chi[a] + 1e-3 for a in range(3)):
                        dead.append(f)
                if dead:
                    bmesh.ops.delete(bm, geom=dead, context='FACES')
        if M is not None:
            bmesh.ops.transform(bm, matrix=M, verts=bm.verts)
        self.last_bounds = self._bm_bounds(bm)
        self.append(bm, group)

    @staticmethod
    def _bm_bounds(bm):
        lo = [math.inf, math.inf, math.inf]
        hi = [-math.inf, -math.inf, -math.inf]
        for vert in bm.verts:
            for axis in range(3):
                lo[axis] = min(lo[axis], vert.co[axis])
                hi[axis] = max(hi[axis], vert.co[axis])
        return lo, hi

    def cyl(self, name, c, r, h, group, M=None, seg=8, r2=None):
        bm = bmesh.new()
        bmesh.ops.create_cone(
            bm, cap_ends=True, segments=seg, radius1=r,
            radius2=r if r2 is None else r2, depth=h,
            matrix=Matrix.Translation(Vector(c) + Vector((0, 0, h / 2)))
            @ Matrix.Rotation(math.pi / seg, 4, 'Z'))
        if M is not None:
            bmesh.ops.transform(bm, matrix=M, verts=bm.verts)
        self.append(bm, group)

    def lump(self, name, c, r, group, M=None, scale=(1.0, 1.0, 1.0), rot=0.0):
        """A low-poly rounded clump: an icosphere squashed into an ellipsoid.

        Twenty flat faces give a lumpy silhouette for the hair; the pixel pass
        reads the facet normals as the light and shade of a curl.
        """
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1.0)
        S = Matrix.Diagonal((r * scale[0], r * scale[1], r * scale[2], 1.0))
        R = Matrix.Rotation(rot, 4, 'Z')
        T = Matrix.Translation(Vector(c))
        bmesh.ops.transform(bm, matrix=T @ R @ S, verts=bm.verts)
        if M is not None:
            bmesh.ops.transform(bm, matrix=M, verts=bm.verts)
        self.append(bm, group)

    def prism(self, name, pts, y0, y1, group, M=None):
        """A flat panel extruded along Y, from a closed 2D outline in XZ."""
        bm = bmesh.new()
        front = [bm.verts.new((x, y1, z)) for x, z in pts]
        back = [bm.verts.new((x, y0, z)) for x, z in pts]
        bm.faces.new(front)
        bm.faces.new(list(reversed(back)))
        for i in range(len(pts)):
            j = (i + 1) % len(pts)
            bm.faces.new((back[i], back[j], front[j], front[i]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        if M is not None:
            bmesh.ops.transform(bm, matrix=M, verts=bm.verts)
        self.append(bm, group)

    def mesh(self, name, verts, faces, group, M=None):
        """An arbitrary open or closed surface, faces wound outwards."""
        bm = bmesh.new()
        vs = [bm.verts.new(v) for v in verts]
        for face in faces:
            bm.faces.new([vs[i] for i in face])
        if M is not None:
            bmesh.ops.transform(bm, matrix=M, verts=bm.verts)
        self.append(bm, group)

    def tube(self, name, rings, group, M=None, closed=True, caps=True):
        """A swept wire through `rings`, each ring a closed polygon.

        The faces are recalculated outwards, so a path may turn either way.
        Used for the modelled glasses rims and temples (four-point rings) and
        for the short-sleeved arms (eight-point rings).
        """
        bm = bmesh.new()
        vs = [[bm.verts.new(point) for point in ring] for ring in rings]
        n = len(rings)
        segments = n if closed else n - 1
        for i in range(segments):
            a, b = vs[i], vs[(i + 1) % n]
            m = min(len(a), len(b))
            for k in range(m):
                k2 = (k + 1) % m
                bm.faces.new((a[k], a[k2], b[k2], b[k]))
        if not closed and caps:
            bm.faces.new(vs[0])
            bm.faces.new(list(reversed(vs[-1])))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        if M is not None:
            bmesh.ops.transform(bm, matrix=M, verts=bm.verts)
        self.append(bm, group)

    def bounds(self, group):
        """Object-space bounds of every vertex that belongs to one group."""
        index = self.group_index(group)
        lo = [math.inf, math.inf, math.inf]
        hi = [-math.inf, -math.inf, -math.inf]
        for face in self.bm.faces:
            if face.material_index != index:
                continue
            for vert in face.verts:
                for axis in range(3):
                    lo[axis] = min(lo[axis], vert.co[axis])
                    hi[axis] = max(hi[axis], vert.co[axis])
        return lo, hi

    def uv_box(self, group, cells, bounds=None, vrange=None, faces=None):
        """Box/planar projection of a whole box group onto atlas cells.

        `cells` maps front/back/side/top/bottom to TEX_CELLS names. Front is
        -Y in the person root frame (the model faces +Z in three.js), so the
        same projection works for the torso, the sleeves and the head.
        `bounds` pins the projection to one box instead of the whole group,
        `vrange` maps the cell's V axis onto a slice of the atlas, and `faces`
        limits the projection to the faces of one box, so several boxes can
        share one material and sample different slices.
        """
        uv_layer = self.bm.loops.layers.uv.verify()
        index = self.group_index(group)
        self.bm.normal_update()
        if bounds is None:
            lo, hi = self.bounds(group)
        else:
            lo, hi = bounds
        size = [max(1e-6, hi[i] - lo[i]) for i in range(3)]
        targets = faces if faces is not None else self.bm.faces
        for face in targets:
            if faces is None and face.material_index != index:
                continue
            normal = face.normal
            ax = max(range(3), key=lambda i: abs(normal[i]))
            sign = normal[ax] >= 0
            if ax == 1 and not sign:
                key, cell, uu, vv = 'front', cells['front'], 0, 2
            elif ax == 1:
                key, cell, uu, vv = 'back', cells['back'], 0, 2
            elif ax == 2 and sign:
                key, cell, uu, vv = 'top', cells['top'], 0, 1
            elif ax == 2:
                key, cell, uu, vv = 'bottom', cells['bottom'], 0, 1
            else:
                key, cell, uu, vv = 'side', cells['side'], 1, 2
            x0, y0, x1, y1 = self.cells[cell]
            for loop in face.loops:
                co = loop.vert.co
                u = (co[uu] - lo[uu]) / size[uu]
                v = (co[vv] - lo[vv]) / size[vv]
                if key == 'back':
                    u = 1.0 - u
                u = min(1.0, max(0.0, u))
                v = min(1.0, max(0.0, v))
                if vrange is not None:
                    v = vrange[0] + v * (vrange[1] - vrange[0])
                loop[uv_layer].uv = ((x0 + u * (x1 - x0)) / self.tex_w,
                                     (y0 + v * (y1 - y0)) / self.tex_h)

    def uv_along(self, cell, p0, p1, vrange, bounds=None, faces=None):
        """Map a limb box onto one atlas cell along the limb's own length.

        V runs from `p0` (vrange[0]) to `p1` (vrange[1]), two points on the
        limb axis in the part's space, whatever way the limb points: a
        hanging arm and a seated forearm lying along the desk both sample
        the cell from the wrist to the elbow. U wraps across the face on the
        axis least aligned with the limb, so marks go round the arm.
        """
        uv_layer = self.bm.loops.layers.uv.verify()
        lo, hi = bounds if bounds is not None else self.last_bounds
        size = [max(1e-6, hi[i] - lo[i]) for i in range(3)]
        p0, p1 = Vector(p0), Vector(p1)
        d = p1 - p0
        dd = max(1e-6, d.length_squared)
        x0, y0, x1, y1 = self.cells[cell]
        self.bm.normal_update()
        for face in (faces if faces is not None else self.last_faces):
            normal = face.normal
            ax = max(range(3), key=lambda i: abs(normal[i]))
            others = [i for i in range(3) if i != ax]
            uu = min(others, key=lambda i: abs(d[i]))
            for loop in face.loops:
                co = loop.vert.co
                t = min(1.0, max(0.0, (co - p0).dot(d) / dd))
                u = min(1.0, max(0.0, (co[uu] - lo[uu]) / size[uu]))
                v = vrange[0] + t * (vrange[1] - vrange[0])
                loop[uv_layer].uv = ((x0 + u * (x1 - x0)) / self.tex_w,
                                     (y0 + v * (y1 - y0)) / self.tex_h)

    def decal(self, name, x0, x1, z0, z1, y, group, cell, M=None, sub=None,
              flip_u=False):
        """A flat, single-quad decal on the local +Y face, with the cell's UVs.

        Parts are built in the person frame before the -90 degree root turn,
        so local +Y is the character's front (world -Y after the transform).
        `sub` samples one sub-rectangle of the cell, `flip_u` un-mirrors text.
        """
        uv_layer = self.bm.loops.layers.uv.verify()
        index = self.group_index(group)
        points = [Vector((x0, y, z0)), Vector((x0, y, z1)),
                  Vector((x1, y, z1)), Vector((x1, y, z0))]
        if M is not None:
            points = [M @ point for point in points]
        verts = [self.bm.verts.new(point) for point in points]
        face = self.bm.faces.new(verts)
        face.material_index = index
        cx0, cy0, cx1, cy1 = self.cells[cell]
        if sub is not None:
            u0, v0, u1, v1 = sub
            cx0, cx1 = cx0 + u0 * (cx1 - cx0), cx0 + u1 * (cx1 - cx0)
            cy0, cy1 = cy0 + v0 * (cy1 - cy0), cy0 + v1 * (cy1 - cy0)
        corners = ((1, 0), (1, 1), (0, 1), (0, 0))
        if flip_u:
            corners = ((0, 0), (0, 1), (1, 1), (1, 0))
        for loop, (u, v) in zip(face.loops, corners):
            loop[uv_layer].uv = ((cx0 + u * (cx1 - cx0)) / self.tex_w,
                                 (cy0 + v * (cy1 - cy0)) / self.tex_h)

    def gltf_triangles(self, uv_groups=()):
        """Triangles per material group as glTF corners, for the deterministic part writer.

        The mesh is in Blender centimetres; corners come out in glTF metres, Y up
        (x, z, -y), flat face normals, and texture coordinates (v flipped, as the
        glTF exporter does) for the groups listed in `uv_groups`. Returns
        [(group, [[corner, corner, corner], ...]), ...] in first-use order of the groups.
        """
        bm = self.bm.copy()
        # FIXED splits every quad along the same diagonal as Blender's glTF exporter did for the legacy
        # glbs; BEAUTY picks another diagonal for non-planar quads, which changes the flat shading
        bmesh.ops.triangulate(bm, faces=list(bm.faces), quad_method='FIXED',
                              ngon_method='BEAUTY')
        bm.normal_update()
        uv_layer = bm.loops.layers.uv.active
        out = {group: [] for group in self.groups}
        for face in bm.faces:
            group = self.groups[face.material_index]
            n = face.normal
            if n.length < 1e-9:
                continue
            corners = []
            for loop in face.loops:
                co = loop.vert.co
                u = v = None
                if uv_layer is not None and group in uv_groups:
                    uv = loop[uv_layer].uv
                    u, v = uv.x, 1.0 - uv.y
                corners.append((co.x * 0.01, co.z * 0.01, -co.y * 0.01, n.x, n.z, -n.y, u, v))
            out[group].append(corners)
        bm.free()
        return [(group, out[group]) for group in self.groups]

    def to_object(self, scale=0.01):
        if scale != 1.0:
            bmesh.ops.scale(self.bm, vec=(scale, scale, scale), verts=self.bm.verts)
        me = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(me)
        self.bm.free()
        for group in self.groups:
            me.materials.append(material(group))
        for poly in me.polygons:
            poly.use_smooth = False
        me.update()
        ob = bpy.data.objects.new(self.name, me)
        bpy.context.scene.collection.objects.link(ob)
        if self.origin is not None:
            ob.location = Vector(self.origin) * scale
        return ob


def rbx(part_obj, key, M, lo, hi, group, r=2.0, seg=1, rt=None, rb=0.0, **kw):
    part_obj.box(key, lo, hi, group, M=M, rv=r, rt=r if rt is None else rt, rb=rb, seg=seg, **kw)
