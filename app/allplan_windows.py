"""Reprise des annotations de menuiserie explicitement présentes dans le DWG."""
import re
import unicodedata

from ezdxf import bbox
from ezdxf.math import Vec2


NUMBER = r'\d+(?:[,.]\d+)?'
UNIT = r'(?:mm|cm|m)\b'
REFERENCE = r'brut(?:e)?|fini(?:e)?'
SILL = re.compile(
    rf'\b(?:allege|al\.?)\s*(?:\(?(?:sol\s+)?(?P<before>{REFERENCE})\)?\s*)?'
    rf'[:=]?\s*(?P<value>{NUMBER})\s*(?P<unit>{UNIT})?'
    rf'(?:\s+\(?(?:sol\s+)?(?P<after>{REFERENCE})\)?)?(?![\d,.]|\s*[x×])'
)
SILL_CONTINUATION = re.compile(
    rf'\b(?P<before>{REFERENCE})\s*[:=]?\s*(?P<value>{NUMBER})\s*(?P<unit>{UNIT})?'
)
SIZE = re.compile(rf'(?<![\d,.])({NUMBER})\s*({UNIT})?\s*[x×]\s*({NUMBER})\s*({UNIT})?')
WIDTH = re.compile(rf'\b(?:l|largeur)\s*[:=]?\s*({NUMBER})\s*({UNIT})?')
HEIGHT = re.compile(rf'\b(?:h|hauteur)\s*[:=]?\s*({NUMBER})\s*({UNIT})?')
WINDOW = re.compile(r'\b(?:fenetres?|chassis|windows?|menuiseries?)\b')
WINDOW_TAG = re.compile(r'\b(?:repere\s*[:=]?\s*)?((?:fen|f|men)[- ]?\d+[a-z]?)\b')
WINDOW_LAYERS = {'A-GLAZ', 'A-GLAZ-CURT', 'A-GLAZ-CWMG', 'A-WINDOW', 'A-WIND', 'FENETRES'}


def normalized(text):
    return ''.join(c for c in unicodedata.normalize('NFKD', text.casefold()) if not unicodedata.combining(c))


def sill_note(text):
    values = []
    matches = list(SILL.finditer(text))
    if matches:
        last = matches[-1].end()
        continuation = SILL_CONTINUATION.match(text, last + len(re.match(r'[\s/;+&]*', text[last:])[0]))
        if continuation:
            matches.append(continuation)
    for match in matches:
        groups = match.groupdict()
        ref = groups['before'] or groups.get('after')
        name = ' brute' if ref and ref.startswith('brut') else ' finie' if ref else ''
        value = groups['value'].replace('.', ',')
        unit = ' '+groups['unit'] if groups['unit'] else ' (unité à vérifier)'
        qualifier = '' if ref else ' (réf. à vérifier)'
        label = f'AL{name} {value}{unit}{qualifier}'
        if label not in values:
            values.append(label)
    return ' / '.join(values)


def size_note(text):
    match = SIZE.search(text)
    if not match:
        fields = []
        for prefix, pattern in (('L',WIDTH),('H',HEIGHT)):
            field = pattern.search(text)
            fields.append(f"{prefix} {field[1].replace('.',',')} {field[2] or '(unité à vérifier)'}" if field else '')
        return tuple(fields)
    width, width_unit, height, height_unit = match.groups()
    unit = height_unit or width_unit
    width, height = width.replace('.', ','), height.replace('.', ',')
    unit = unit or '(unité à vérifier)'
    return f'L {width} {width_unit or unit}', f'H {height} {height_unit or unit}'


def window_inserts(entities, nested=False):
    for entity in entities:
        name = normalized(entity.dxf.name).replace('_',' ')
        if re.search(r'\bportes?\b|\bdoors?\b', name):
            continue
        if WINDOW.search(name) or entity.dxf.layer.upper() in WINDOW_LAYERS:
            yield entity
        elif nested or name.startswith(('mur ', '*')):
            children = (child for child in entity.virtual_entities() if child.dxftype() == 'INSERT')
            yield from window_inserts(children, nested=True)


def window_key(text):
    match = WINDOW_TAG.search(text)
    return re.sub(r'[- ]','',match[1]) if match else None


def window_description(window):
    attributes = ' '.join(f'{a.dxf.tag} {a.dxf.text}' for a in window.attribs)
    return normalized(f'{window.dxf.name} {attributes}').replace('_',' ')


def unambiguous(values):
    distinct = {value for value in values if value}
    return next(iter(distinct)) if len(distinct)==1 else ''


def elevation_schedule(documents, keys):
    schedule = {}
    for doc in documents:
        for entity in doc.modelspace().query('TEXT MTEXT INSERT'):
            text = window_description(entity) if entity.dxftype()=='INSERT' else normalized(entity.plain_text())
            key = window_key(text)
            if key in keys:
                schedule.setdefault(key,[]).append((sill_note(text),*size_note(text)))
    return schedule


def window_width_dimension(window, center, width, dimensions, metres):
    if not .2 <= width/metres <= 5:
        return ''
    direction = Vec2.from_deg_angle(window.dxf.rotation)
    normal = direction.orthogonal()
    widths = set()
    for angle, first, last in dimensions:
        if abs(direction.det(angle)) > .02:
            continue
        sides = sorted((direction.dot(first-center),direction.dot(last-center)))
        if abs(sides[0]+width/2) > .04*metres or abs(sides[1]-width/2) > .04*metres:
            continue
        if max(abs(normal.dot(point-center)) for point in (first,last)) > .65*metres:
            continue
        widths.add(round((sides[1]-sides[0])/metres,3))
    if len(widths)==1:
        return f'L {next(iter(widths)):g} m'.replace('.',',')
    return ''


def opening_notes(architecture, impact=False, elevations=None):
    layout = architecture.modelspace()
    metres = 1 if architecture.units == 6 else 1000
    windows = []
    for window in window_inserts(layout.query('INSERT')):
        bounds = bbox.extents([window])
        if bounds.has_data:
            windows.append((Vec2(bounds.center), window))

    window_keys = [window_key(window_description(window)) for _,window in windows]
    keys = set(window_keys) - {None}
    facade = elevation_schedule(elevations(),keys) if elevations and keys else {}
    dimensions = []
    for entity in layout.query('DIMENSION'):
        if entity.dimtype not in (0,1) or entity.dxf.text not in ('','<>'):
            continue
        first,last = Vec2(entity.dxf.defpoint2),Vec2(entity.dxf.defpoint3)
        if first.isclose(last):
            continue
        direction = Vec2.from_deg_angle(entity.dxf.angle) if entity.dimtype==0 else (last-first).normalize()
        dimensions.append((direction,first,last))
    attached = [[] for _ in windows]
    unmatched = []
    schedule = {}
    for entity in layout.query('TEXT MTEXT'):
        text = normalized(entity.plain_text())
        tag = window_key(text)
        sill = sill_note(text)
        size = size_note(text) if WINDOW.search(text) or tag or sill else ('','')
        if not (sill or any(size)):
            continue
        if tag:
            schedule.setdefault(tag,[]).append((sill,*size))
        position = Vec2(entity.dxf.insert)
        candidates = sorted((center.distance(position),i) for i,(center,_) in enumerate(windows)
                            if center.distance(position) <= 1.2*metres
                            and (not tag or tag==window_keys[i] or (tag not in keys and not window_keys[i])))
        if candidates and (len(candidates)==1 or candidates[1][0]-candidates[0][0] > .12*metres):
            attached[candidates[0][1]].append((sill,*size))
        elif sill and not tag:
            unmatched.append((position,(sill,),entity.get_rotation() if entity.dxftype()=='MTEXT' else entity.dxf.rotation))

    notes = unmatched
    for (center,window), annotations in zip(windows,attached):
        text = window_description(window)
        tag = window_key(text)
        width,height = size_note(text)
        own = (sill_note(text),width,height)
        sources = (annotations,schedule.get(tag,[]))
        sill,width,height = (
            own[i] or next((value for rows in sources
                            if (value:=unambiguous(row[i] for row in rows))), '')
            for i in range(3)
        )
        geometric_width = abs(window.dxf.xscale)*bbox.extents(window.block()).size.x
        width = width or window_width_dimension(window,center,geometric_width,dimensions,metres)
        sill = sill or unambiguous(row[0] for row in facade.get(tag,[]))
        width = width or unambiguous(row[1] for row in facade.get(tag,[]))
        height = height or unambiguous(row[2] for row in facade.get(tag,[]))
        if impact:
            lines = (sill or 'AL',)
        else:
            if not width and .2 <= geometric_width/metres <= 5:
                width = f'L plan {geometric_width/metres:.2f} m'.replace('.',',')
            lines = (width or 'L à vérifier',height or 'H à vérifier',sill or 'AL à vérifier')
        notes.append((center,lines,window.dxf.rotation))
    return notes
