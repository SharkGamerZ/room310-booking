"""Shared people library for the character part build and the legacy habbo export (task T2).

Imported as `lib.<module>` with scripts/characters on sys.path. Modules that touch Blender
(mesh, materials, glasses, arm, hair, legacy_atlas, sdk) import bpy and only load inside it;
palette, tex, face and body are standard library only.
"""
