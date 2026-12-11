"""source_hash of a part: sha256 over the part file and the lib modules it imports (transitively).

Shared by build_parts.py (writes it into parts/index.json) and check_parts.py (compares it), so a
forgotten rebuild after editing a part or the SDK is caught. Pure standard library.
"""

import ast
import hashlib
import os

LIB_DIR = os.path.dirname(os.path.abspath(__file__))
FRAMEWORK = {'sdk', 'glbwriter', 'body', 'atlas', 'colour'}


def _lib_imports(source, relative_to_lib):
    """Names of lib modules a source file imports (`from lib.x import`, `from .x import`, `from lib import x`)."""
    found = set()
    try:
        tree = ast.parse(source)
    except SyntaxError:
        return found
    for node in ast.walk(tree):
        if isinstance(node, ast.ImportFrom):
            if node.level == 1 and relative_to_lib:
                if node.module:
                    found.add(node.module.split('.')[0])
                else:
                    found.update(alias.name for alias in node.names)
            elif node.module == 'lib':
                found.update(alias.name for alias in node.names)
            elif node.module and node.module.startswith('lib.'):
                found.add(node.module.split('.')[1])
        elif isinstance(node, ast.Import):
            for alias in node.names:
                if alias.name.startswith('lib.'):
                    found.add(alias.name.split('.')[1])
    return found


def source_hash(part_path):
    with open(part_path, 'rb') as handle:
        data = handle.read()
    digest = hashlib.sha256()
    digest.update(data)
    seen = set()
    # the build framework shapes every output, so it is always part of the hash
    todo = sorted(_lib_imports(data.decode('utf-8'), False) | FRAMEWORK)
    while todo:
        name = todo.pop(0)
        if name in seen:
            continue
        seen.add(name)
        path = os.path.join(LIB_DIR, name + '.py')
        if not os.path.exists(path):
            continue
        with open(path, 'rb') as handle:
            module = handle.read()
        digest.update(b'\0' + name.encode() + b'\0' + module)
        todo.extend(sorted(_lib_imports(module.decode('utf-8'), True) - seen))
    return digest.hexdigest()
