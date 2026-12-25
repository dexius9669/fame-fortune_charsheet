"""Canonical content pins for bundled C4 templates (not a remote freshness check)."""
import copy
import hashlib
import json
from pathlib import Path
import xml.etree.ElementTree as ET

LOCK = Path(__file__).with_name('drawio-template-lock.json')


def canonical(element):
    value = [element.tag, sorted(element.attrib.items()), (element.text or '').strip(),
             [canonical(child) for child in element]]
    return value


def parts(xml):
    tree = ET.fromstring(xml)
    model = tree.find('.//mxGraphModel')
    graph = tree.find('.//mxGraphModel/root')
    if model is None or graph is None:
        raise ValueError('uncompressed mxGraphModel/root required')
    # Viewport offsets and diagram labels do not change the drawing template.
    head = {k: v for k, v in model.attrib.items() if k not in ('dx', 'dy')}
    cells = {e.get('id'): e for e in graph if e.get('id')}
    ids = {'170', '203'}
    if not ids.issubset(cells):
        raise ValueError('required legend groups 170/203 are missing')
    while True:
        children = {key for key, e in cells.items() if e.get('parent') in ids or
                    (e.find('mxCell') is not None and e.find('mxCell').get('parent') in ids)}
        if children <= ids:
            break
        ids |= children
    legend = []
    for key in sorted(ids):
        element = copy.deepcopy(cells[key])
        if key in ('170', '203'):
            geo = element.find('mxGeometry')
            if geo is not None:
                geo.attrib.pop('x', None)
                geo.attrib.pop('y', None)
        legend.append(canonical(element))
    return {'head': head, 'legend': legend}


def digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def check(head, legend, foot, reference_dir=None):
    errors = []
    try:
        pins = json.loads(LOCK.read_text())['sha256']
        current = parts(head + legend + foot)
        for key in ('head', 'legend'):
            if digest(current[key]) != pins[key]:
                errors.append(f'bundled {key}: canonical template hash differs from reviewed lock')
        if reference_dir is not None:
            for filename, key in [('legend-drawio.xml', 'legend'), ('example-context-drawio.drawio', 'head')]:
                try:
                    found = parts((Path(reference_dir) / filename).read_text())
                    if digest(found[key]) != pins[key]:
                        errors.append(f'{filename}: canonical {key} differs from reviewed lock')
                except (OSError, ValueError, ET.ParseError) as exc:
                    errors.append(f'{filename}: reference cannot be checked: {exc}')
    except (OSError, ValueError, KeyError, ET.ParseError) as exc:
        errors.append(f'template integrity unavailable: {exc}')
    return errors
