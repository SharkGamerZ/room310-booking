#!/usr/bin/env python3
"""Check the diorama (toy) glbs written by toy_room.py, toy_people.py, toy_props.py.

Plain python3, standard library only. Run from the repo root:

  python3 -I scripts/room3d/diorama/check.py [public/room3d/diorama]

Asserts: every file exists and parses, the room has the node contract of the
theme scene (walls and their -low stubs, floor, desks, chairs 1-10, monitors,
tree), only the three room materials (baked, glow, glass) are used and every
room primitive carries COLOR_0, triangle budgets hold (room < 110000, person
< 8000, whole scene of ten seated people < 190000), each person has the rig
nodes (torso, head, arm-l, arm-r, legs) and modelled face parts (toy-eye, iris, shine, brow, nose, mouth, blush materials on the head), the seated
head top sits 0.55 to 1.3 m above the seat origin, the person-prop manifest
points at files that exist, and the room bbox is the real 6.0 x 3.8 m plus the
door recess and the base plinth.
Prints "OK: diorama assets pass every check" on success.
"""
import json
import os
import struct
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
DIR = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else os.path.join(ROOT, "public", "room3d", "diorama")

ROOM_BUDGET = 110000
PERSON_BUDGET = 8000
SCENE_BUDGET = 190000
PEOPLE = ["lorenzo", "matteo", "chiara", "francesco", "vladimiro", "elia",
          "marco", "andrea", "taha", "desensi", "pontarelli", "saverio", "guest"]
ROOM_NODES = (["wall-n", "wall-e", "wall-s", "wall-w", "wall-n-low", "wall-e-low",
               "wall-s-low", "wall-w-low", "floor", "tree", "plumjuice", "printer",
               "coat-rack", "drawers", "pedestals", "plinth"] +
              ["desk-" + c for c in "ABCDE"] +
              ["chair-%d" % i for i in range(1, 11)] +
              ["monitor-%d" % i for i in (1, 2, 3, 4, 5, 6, 7, 8, 10)])
ROOM_MATERIALS = {"baked", "glow", "glass"}
RIG = ["torso", "head", "arm-l", "arm-r", "legs"]
FACE = ["toy-eye", "toy-eye-iris", "toy-eye-shine", "toy-brow", "toy-nose", "toy-mouth", "toy-blush"]

errors = []


def fail(message):
    errors.append(message)
    print("FAIL " + message)


def read_glb(path):
    with open(path, "rb") as handle:
        data = handle.read()
    magic, version, length = struct.unpack_from("<4sII", data, 0)
    if magic != b"glTF" or version != 2 or length != len(data):
        raise ValueError("not a well-formed glTF 2 binary")
    clen, _ = struct.unpack_from("<I4s", data, 12)
    return json.loads(data[20:20 + clen].decode("utf-8"))


def tris(doc):
    total = 0
    for node in doc["nodes"]:
        if "mesh" in node:
            for prim in doc["meshes"][node["mesh"]]["primitives"]:
                total += doc["accessors"][prim["indices"]]["count"] // 3
    return total


def node_tris(doc, node):
    if "mesh" not in node:
        return 0
    return sum(doc["accessors"][p["indices"]]["count"] // 3
               for p in doc["meshes"][node["mesh"]]["primitives"])


def check_room():
    path = os.path.join(DIR, "room.glb")
    if not os.path.exists(path):
        fail("missing room.glb")
        return 0
    doc = read_glb(path)
    names = {n.get("name") for n in doc["nodes"]}
    for name in ROOM_NODES:
        if name not in names:
            fail("room.glb: missing node " + name)
    used = set()
    for node in doc["nodes"]:
        if "mesh" not in node:
            continue
        for prim in doc["meshes"][node["mesh"]]["primitives"]:
            used.add(doc["materials"][prim["material"]]["name"])
            if "COLOR_0" not in prim["attributes"]:
                fail("room.glb: %s has a primitive without COLOR_0" % node.get("name"))
    extra = used - ROOM_MATERIALS
    if extra:
        fail("room.glb: unexpected materials %s" % sorted(extra))
    total = tris(doc)
    if total > ROOM_BUDGET:
        fail("room.glb: %d tris over the budget %d" % (total, ROOM_BUDGET))
    lo = [1e9] * 3
    hi = [-1e9] * 3
    for node in doc["nodes"]:
        if "mesh" not in node:
            continue
        for prim in doc["meshes"][node["mesh"]]["primitives"]:
            acc = doc["accessors"][prim["attributes"]["POSITION"]]
            for i in range(3):
                lo[i] = min(lo[i], acc["min"][i])
                hi[i] = max(hi[i], acc["max"][i])
    if not (hi[0] - lo[0] < 6.4 and -0.4 < lo[0] and hi[0] > 5.9):
        fail("room.glb: x extent %.2f..%.2f is not the 6 m room" % (lo[0], hi[0]))
    if hi[2] > 5.0 or hi[1] < 2.5 or hi[1] > 3.0:
        fail("room.glb: bbox y/z out of range (y max %.2f, z max %.2f)" % (hi[1], hi[2]))
    print("room.glb: %d tris, %d bytes" % (total, os.path.getsize(path)))
    return total


def check_person(key):
    path = os.path.join(DIR, "people", key + ".glb")
    if not os.path.exists(path):
        fail("missing people/%s.glb" % key)
        return 0
    doc = read_glb(path)
    names = {n.get("name") for n in doc["nodes"]}
    for name in RIG:
        if name not in names:
            fail("%s: missing rig node %s" % (key, name))
    head_node = next((n for n in doc["nodes"] if n.get("name") == "head"), None)
    head_mats = set()
    if head_node is not None and "mesh" in head_node:
        for prim in doc["meshes"][head_node["mesh"]]["primitives"]:
            head_mats.add(doc["materials"][prim["material"]]["name"])
    for name in FACE:
        if name not in head_mats:
            fail("%s: the head has no modelled %s" % (key, name))
    total = tris(doc)
    if total > PERSON_BUDGET:
        fail("%s: %d tris over the budget %d" % (key, total, PERSON_BUDGET))
    head = next((n for n in doc["nodes"] if n.get("name") == "head"), None)
    if head is None or "translation" not in head:
        fail("%s: head has no neck translation" % key)
    else:
        scale = head.get("scale", [1, 1, 1])[1]
        top = head["translation"][1] + 0.52 * scale
        if not 0.55 <= top <= 1.3:
            fail("%s: head top %.2f m above the seat is out of range" % (key, top))
    for node in doc["nodes"]:
        if "mesh" in node:
            for prim in doc["meshes"][node["mesh"]]["primitives"]:
                if "NORMAL" not in prim["attributes"]:
                    fail("%s: %s has no normals (the toon lights need them)" % (key, node.get("name")))
                    return total
    return total


def check_props():
    path = os.path.join(DIR, "props", "manifest.json")
    if not os.path.exists(path):
        fail("missing props/manifest.json")
        return
    with open(path) as handle:
        manifest = json.load(handle)
    for person, entries in manifest.get("people", {}).items():
        for entry in entries:
            if not os.path.exists(os.path.join(DIR, "props", entry["file"])):
                fail("props: %s lists a missing file %s" % (person, entry["file"]))
            else:
                read_glb(os.path.join(DIR, "props", entry["file"]))
    if "koi" not in manifest:
        fail("props: manifest lost the koi sheet")


def main():
    room = check_room()
    people = [check_person(key) for key in PEOPLE]
    check_props()
    scene = room + sum(sorted(people)[-10:])
    print("people: %s" % ", ".join("%s %d" % (k, t) for k, t in zip(PEOPLE, people)))
    print("full scene (room + 10 biggest people): %d tris (budget %d)" % (scene, SCENE_BUDGET))
    if scene > SCENE_BUDGET:
        fail("scene %d tris over the budget %d" % (scene, SCENE_BUDGET))
    if errors:
        print("%d check(s) failed" % len(errors))
        sys.exit(1)
    print("OK: diorama assets pass every check")


main()
