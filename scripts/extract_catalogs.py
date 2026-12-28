#!/usr/bin/env python3
"""Reproducible catalogs. Only explicit table values are automated; prose is retained."""
import argparse
import hashlib
import json
import re
from decimal import Decimal
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'docs/source-rules.md'
text = SOURCE.read_text()
lines = text.splitlines()

AVAILABILITY = {
    '7+': 'uncommon', '9+': 'rare', '10+': 'very-rare',
    'Обычный': 'common',
    'Необычный': 'uncommon',
    'Редкий': 'rare',
    'Очень редкий': 'very-rare',
    'Недоступный': 'unavailable',
}


def slug(name):
    return re.sub(r'[^\w]+', '-', name.lower()).strip('-')


def heading_title(s):
    s = re.sub(r'\s*\{#[^}]+\}\s*$', '', s).strip()
    return re.sub(r'\s+', ' ', s).strip()


def cell(s):
    return re.sub(r'\s+', ' ', s.strip())


def clean(s):
    s = s.replace('<br>', '\n')
    s = re.sub(r'[†*\\]', '', s)
    s = '\n'.join(re.sub(r'[ \t]+', ' ', line).strip() for line in s.splitlines())
    return s.strip()


def table(start, end):
    rows = []
    for i in range(start, end):
        if lines[i].startswith('|'):
            row = [cell(x) for x in lines[i].strip('|').split('|')]
            if not all(re.fullmatch(r'[-: ]+', x) for x in row):
                rows.append((i + 1, row))
    return rows


headings = [
    (i, len(m[1]), heading_title(m[2]))
    for i, s in enumerate(lines)
    if (m := re.match(r'^(#{1,5}) (.+)$', s))
]


def heading_index(depth, title, start=0):
    wanted = re.sub(r'\s+', ' ', title).strip()
    for i, d, t in headings:
        if i >= start and d == depth and t == wanted:
            return i
    raise KeyError('#' * depth + ' ' + title)


def line_of(markup, start=0):
    depth, title = markup.split(' ', 1)
    return heading_index(len(depth), title, start)


sections = []
for n, (i, depth, title) in enumerate(headings):
    end = headings[n + 1][0] if n + 1 < len(headings) else len(lines)
    sections.append(dict(id=slug(title), title=title, depth=depth, line=i + 1,
                         body='\n'.join(lines[i + 1:end]).strip()))


def section(title, depth=None, start=0):
    wanted = re.sub(r'\s+', ' ', title).strip()
    candidates = [
        item for item in sections
        if item['line'] - 1 >= start and (depth is None or item['depth'] == depth)
    ]
    for item in candidates:
        if item['title'] == wanted:
            return item
    for item in candidates:
        if item['title'].casefold() == wanted.casefold():
            return item
    raise KeyError(title)


def bullet(body, label):
    match = re.search(r'\*\*' + re.escape(label) + r':\*\*\s*(.+)', body)
    if not match:
        raise KeyError(label)
    return match[1].strip().rstrip('.')


group_titles = {'common': 'Общие Чары', 'special': 'Особые Чары', 'light': 'Чары Света',
                'dark': 'Чары Тьмы', 'song': 'Песни фэйри', 'rune': 'Руны фэйри'}
spells = []
for group, title in group_titles.items():
    start = line_of('#### ' + title)
    end = next((i for i in range(start + 1, len(lines)) if re.match(r'^#{2,4} ', lines[i])), len(lines))
    first_body = next(i for i in range(start, end) if lines[i].startswith('##### '))
    rows = table(start, first_body)[1:]
    for order, (line, row) in enumerate(rows):
        assert len(row) == 4, (line, row)
        name, costs, prep, save = row
        matching = section(name, 5, start)
        cost_values = list(map(int, re.findall(r'\d+', costs)))
        prep_values = list(map(int, re.findall(r'\d+', prep)))
        saves = list(map(int, re.findall(r'\d+', save)))
        assert cost_values and prep_values, (line, name)
        modes = [dict(cost=v, rounds=prep_values[min(i, len(prep_values)-1)],
                      save=saves[min(i, len(saves)-1)] if saves else None)
                 for i, v in enumerate(cost_values)]
        raw = matching['body']
        distance = re.search(r'\*\*Дальность\*\* (.+?)(?: /|\n|$)', raw)
        duration = re.search(r'\*\*Длительность\*\* (.+?)(?:\n|$)', raw)
        spells.append(dict(id=group + ':' + slug(name), name=name, group=group, order=order + 1,
                           modes=modes, line=matching['line'], body=raw,
                           distance=distance[1] if distance else 'По выбранному режиму',
                           duration=duration[1] if duration else 'По описанию'))
assert len(spells) == 131, len(spells)
assert [sum(x['group'] == g for x in spells) for g in group_titles] == [29, 24, 19, 19, 20, 20]

gear = []
weapon_ids = ['crossbow','mace','polearm','javelins','club','dagger','spear','pike','longbow',
              'shortbow','compositebow','greatsword','shortsword','bastard','warhammer',
              'staff','sling','battleaxe','greataxe','handaxe','flail']
training = ['crossbow','mace','halberd','javelin','club','dagger','spear','pike','longbow',
            'shortbow','compositebow','greatsword','sword','sword','warhammer',
            'staff','sling','battleaxe','greataxe','handaxe','flail']
ranges = {'crossbow':[50,100,200], 'dagger':[5,10,15], 'handaxe':[5,10,15],
          'spear':[10,20,30], 'javelins':[10,20,30], 'longbow':[60,120,240],
          'shortbow':[30,60,120], 'compositebow':[50,100,200], 'sling':[30,60,120]}


def price(s):
    s = s.replace(' ', '').replace(',', '.')
    if 'бесплатно' in s:
        return 0
    n = re.search(r'\d+(?:\.\d+)?', s)
    if not n:
        return None
    factor = 10000 if 'зол' in s else 1 if 'бронз' in s else 100
    return int(Decimal(n[0]) * factor)


def add(identifier, name, category, cost, line, availability='common', **kwargs):
    gear.append(dict(id=identifier, name=clean(name), category=category, priceBronze=price(cost),
                     packSize=1, load=1, loadGroup='', line=line, body='',
                     availability=availability, **kwargs))


def availability_code(value):
    code = AVAILABILITY.get(cell(value))
    if not code:
        raise ValueError('Unknown availability: ' + value)
    return code


weapon_start = line_of('### Оружие')
armor_start = line_of('### Доспехи / Одежда')
weapon_rows = []
started = False
for line, row in table(weapon_start, armor_start):
    if row[0] == 'Наименование':
        started = True
        continue
    if not started:
        continue
    if len(row) != 4 or row[0] == 'Оружие':
        break
    weapon_rows.append((line, row))
assert len(weapon_rows) == len(weapon_ids) == 21, len(weapon_rows)
for (line, row), identifier, skill in zip(weapon_rows, weapon_ids, training):
    name, cost, body, availability = row
    heavy, light = '†' in name, '*' in name
    item = dict(id=identifier, name=clean(name), category='weapon', priceBronze=price(cost),
                packSize=10 if identifier == 'javelins' else 1, load=1,
                loadGroup='javelins' if identifier == 'javelins' else '', line=line,
                body=clean(body), availability=availability_code(availability),
                grade=2 if heavy else 0 if light else 1, training=skill,
                ranges=ranges.get(identifier),
                twoHanded=heavy or identifier in ['crossbow','shortbow','compositebow'],
                ranged=identifier in ['crossbow','shortbow','longbow','compositebow','sling'],
                piercing=identifier in ['crossbow','longbow','compositebow'],
                rate='Через раунд; заряжание — действие' if identifier == 'crossbow' else
                '2 с места; 1 в движении' if identifier == 'shortbow' else '1 за раунд')
    if identifier == 'mace':
        item['defensePenaltyVsArmor'] = 'superheavy'
    if identifier == 'bastard':
        item['versatileGrip'] = True
    gear.append(item)

supply_start = line_of('### Снаряжение / Провизия / Услуги')
tools_start = line_of('### Профессиональные инструменты')
arm_rows = [r for r in table(armor_start, supply_start) if len(r[1]) == 6]
assert arm_rows and arm_rows[0][1][0] == 'Наименование', arm_rows[:1]
arm_rows = arm_rows[1:]
assert len(arm_rows) == 9, len(arm_rows)
armor_ids = ['armor-light','armor-medium','armor-heavy','armor-plate']
cloth_ids = ['coat','coat-fine','jacket','jacket-fine','shirt-linen','shirt-silk','trousers','trousers-fine','shoes']
boots_ids = ['boots','gloves','hat']
for idx, (line, row) in enumerate(arm_rows):
    lname, lcost, lavail, rname, rcost, ravail = row
    left_availability = availability_code(lavail)
    right_availability = availability_code(ravail)
    if idx < 4:
        add(armor_ids[idx], lname, 'armor', lcost, line, availability=left_availability,
            defense=idx + 1, grade=min(idx, 2))
        gear[-1]['load'] = idx + 1
    elif idx == 4:
        for identifier, n, p, defense, grade in [
            ('buckler','Баклер','6',1,0),
            ('shield','Щит','12',1,1),
            ('shield-heavy','Тяжёлый щит','20',2,2),
        ]:
            add(identifier, n, 'shield', p, line, availability=left_availability,
                defense=defense, grade=grade)
            gear[-1]['load'] = 2 if grade == 2 else 1
    elif idx == 5:
        add('horse-armor', lname, 'animal-armor', lcost, line,
            availability=left_availability, defense=3, grade=2)
        gear[-1]['load'] = 4
    else:
        add(boots_ids[idx - 6], lname, 'clothing', lcost, line,
            availability=left_availability)
    add(cloth_ids[idx], rname, 'clothing', rcost, line,
        availability=right_availability)

supply_ids = [
    'backpack','sack','rope','torches','lamp','oil','lantern','firesteel','waterskin',
    'blanket','pole','cutlery','writing','chain','quiver','boltcase','arrows','bolts','javelins',
    'stones','bedroll','tent','crowbar','saw','hammer','spikes','pitons','kaltrops','ration-tinned',
    'ration','fodder','beer','wine-diluted','wine','bread','stew','meat','bed-common','straw-bed',
    'room-double','room-single','dinner',
]
supply_rows = table(supply_start, tools_start)
assert supply_rows and supply_rows[0][1][0] == 'Наименование'
supply_rows = supply_rows[1:]
assert len(supply_rows) == len(supply_ids) == 42, (len(supply_rows), len(supply_ids))
provisions_ids = {
    'ration-tinned','ration','fodder','beer','wine-diluted','wine','bread','stew','meat',
}
service_ids = set(supply_ids[supply_ids.index('bed-common'):])
for (line, row), identifier in zip(supply_rows, supply_ids):
    if identifier == 'javelins':
        # Same item appears in both source tables; one canonical identity.
        assert len(row) == 3, (line, row)
        load = row[2]
        assert re.fullmatch(r'\d+', load), (line, load)
        javelins = next(x for x in gear if x['id'] == 'javelins')
        # The weapon table owns the javelins description; only load comes from here.
        javelins.update(load=int(load), loadText=load)
        continue
    assert len(row) == 3, (line, row)
    name, cost, load = row
    category = 'service' if identifier in service_ids else 'provisions' if identifier in provisions_ids else 'gear'
    add(identifier, name, category, cost, line)
    entry = gear[-1]
    entry['loadText'] = load
    entry['body'] = load
    sizes = {'torches':6,'arrows':20,'bolts':30,'stones':20,'spikes':12,'pitons':8,
             'kaltrops':12,'ration':7,'ration-tinned':7}
    entry['packSize'] = sizes.get(identifier, 1)
    # Services are not carried and keep zero load.
    if category == 'service':
        entry['load'] = 0
    elif identifier == 'oil' and load == 'до 3 за 1 предмет':
        entry['load'] = 1
    elif load == '—':
        entry['load'] = None
        entry['loadDash'] = True
    elif re.fullmatch(r'\d+', load):
        entry['load'] = int(load)
    elif identifier in ['backpack', 'sack', 'waterskin', 'quiver', 'boltcase']:
        entry['load'] = 1  # The "used" copy is free; the table describes the spare capacity.
    else:
        raise ValueError('Unknown load value: ' + load)
    groups = {'ration':'rations','ration-tinned':'rations','arrows':'arrows','quiver':'arrows',
              'bolts':'bolts','boltcase':'bolts','waterskin':'waterskin','sack':'sack'}
    entry['loadGroup'] = groups.get(identifier, identifier if entry['packSize'] > 1 else '')
    if identifier == 'meat':
        entry['name'] = 'Мясо солёное'
        add('meat-smoked', 'Мясо копчёное', 'provisions', '5 бронзы', line)
        gear[-1]['load'] = None
        gear[-1]['loadDash'] = True
        gear[-1]['body'] = load
        gear[-1]['loadText'] = load

tool_ids = ['tools-healer','tools-smith','tools-jeweler','tools-carpenter','tools-locksmith',
            'tools-cartographer','hunting-kit','alchemy-kit','flute','lyre','drum']
tool_rows = table(tools_start, line_of('### Животные / Транспорт'))[1:]
assert len(tool_rows) == len(tool_ids) == 11, len(tool_rows)
for (line, row), identifier in zip(tool_rows, tool_ids):
    assert len(row) == 4, (line, row)
    name, cost, load, body = row
    add(identifier, name, 'tools', cost, line)
    gear[-1].update(load=None if load == '—' else int(load), body=body)
    if load == '—':
        gear[-1].update(loadDash=True, loadText=load)

animal_start = line_of('### Животные / Транспорт')
animal_end = line_of('#### Команды животных')
animal_ids = ['mule','draft-horse','warhorse','camel','elephant','elephant-armored','cart','wagon']
animal_rows = table(animal_start, animal_end)
assert animal_rows and animal_rows[0][1][0] == 'Наименование'
animal_rows = [r for r in animal_rows[1:] if len(r[1]) == 6]
assert len(animal_rows) == len(animal_ids) == 8, len(animal_rows)
for (line, row), identifier in zip(animal_rows, animal_ids):
    name, cost, capacity, speed, feed, water = row
    add(identifier, name, 'transport' if identifier in ['cart','wagon'] else 'animal', cost, line)
    body = 'Вместимость ' + capacity + '; гексов/день ' + speed + '; корм ' + feed + '; вода ' + water
    if identifier == 'elephant-armored':
        body += '; броня: Нагрузка 20 отдельно'
    gear[-1].update(load=0, capacity=int(re.search(r'\d+', capacity)[0]),
                    speed=int(re.search(r'\d+', speed)[0]),
                    feed=int(feed) if feed.isdigit() else 0,
                    water=int(water) if water.isdigit() else 0, body=body)
    if identifier == 'elephant-armored':
        gear[-1]['armorLoad'] = 20

# Legacy transport retained for old saves and the existing sailing rules.
# New ships from the 3.3.22 vessel table are intentionally not added.
gear.append(dict(
    id='boat', name='Небольшая лодка по реке', category='transport', priceBronze=2500,
    packSize=1, load=0, loadGroup='', line=line_of('##### Дневные переходы судов') + 1,
    body='Вместимость 40. На вёслах 3 гекса в день, по течению 4, против течения 2.',
    availability='common', capacity=40, speed=3, feed=0, water=0,
))

assert len({x['id'] for x in gear}) == len(gear)
assert len(gear) == 103, len(gear)
assert not any(x['id'] == 'poleaxe' for x in gear)
by_id = {x['id']: x for x in gear}
assert by_id['polearm']['name'] == 'Глефа' and by_id['polearm']['grade'] == 2
assert by_id['polearm']['availability'] == 'uncommon'
assert by_id['greatsword']['name'] == 'Меч, большой'
assert by_id['shortsword']['name'] == 'Меч, одноручный'
assert by_id['bastard']['name'] == 'Меч, полуторный'
assert by_id['ration-tinned']['name'].startswith('Сушёный паёк')
assert by_id['kaltrops']['name'] == 'Кальтропы, 12 шт.' and by_id['kaltrops']['packSize'] == 12
assert by_id['fodder']['name'] == 'Фураж, 1 предмет'
assert by_id['javelins']['load'] == 2 and by_id['javelins']['packSize'] == 10
assert by_id['wine']['load'] == 1 and by_id['wine-diluted']['load'] == 1
assert by_id['oil']['packSize'] == 1 and by_id['oil']['priceBronze'] == 30
assert by_id['oil']['loadText'] == 'до 3 за 1 предмет'
assert by_id['flute']['loadDash'] and by_id['flute']['body'] == 'Духовой инструмент.'
assert by_id['beer']['loadDash'] and by_id['meat-smoked']['loadDash']
assert not by_id['bed-common'].get('loadDash') and by_id['bed-common']['load'] == 0
assert all(x.get('availability') for x in gear)

course_map = {
    'Грамотность': ('literacy',150,True), 'Арифметика': ('arithmetic',60,True),
    'Иностранный язык': ('language',180,True), 'Область знаний': ('lore',720,True),
    'Плавание': ('swim',60,False), 'Верховая езда': ('riding',42,False),
    'Владение Щитом': ('shield-training',180,False), 'Кавалерийский бой': ('cavalry',720,False),
    'Борьба': ('wrestling',300,False), 'Кулачный бой': ('unarmed',540,False),
    'Егерь': ('ranger',1080,False), 'Моряк': ('sailor',1080,False), 'Кузнец': ('smith',1080,False),
    'Оружейник': ('armorer',1800,False), 'Инженер': ('engineer',1800,False),
    'Ювелир': ('jeweler',3600,False), 'Животновод': ('breeder',720,False),
    'Горняк': ('miner',1080,False), 'Лекарь': ('healer',720,False), 'Купец': ('merchant',1080,False),
    'Заклинатель': ('sorcery',1080,False),
}
app4 = line_of('## ПРИЛОЖЕНИЕ IV. Об образовании')
courses = []
for name, (identifier, days, intellectual) in course_map.items():
    s = section(name, start=app4)
    method = bullet(s['body'], 'Способ обучения')
    requirements = bullet(s['body'], 'Требования')
    courses.append(dict(id=identifier, name=name, days=days, intellectual=intellectual,
                        method=method, requirements=requirements, body=s['body'],
                        line=s['line'], category='Магия' if identifier == 'sorcery' else
                        'Профессии' if identifier in ['ranger','sailor','smith','armorer','engineer','jeweler','breeder','miner','healer','merchant'] else
                        'Общее образование' if intellectual else 'Физическая и военная подготовка'))

weapon_courses = [
    ('club','Дубина',3), ('dagger','Кинжал',6), ('javelin','Дротик',6), ('staff','Боевой посох',6),
    ('mace','Булава',6), ('spear','Обычное копьё',8), ('sword','Одноручный меч',12),
    ('handaxe','Ручной топор',12), ('battleaxe','Одноручный боевой топор',12),
    ('warhammer','Боевой молот',12), ('flail','Цеп',12), ('poleaxe','Полэкс',12),
    ('halberd','Глефа',12), ('pike','Длинное копьё или пика',14),
    ('greatsword','Двуручный меч',18), ('greataxe','Двуручный топор',18),
    ('crossbow','Арбалет',12), ('sling','Праща',24), ('shortbow','Короткий лук',36),
    ('longbow','Длинный лук',36), ('compositebow','Составной лук',36),
]
weapon_source = section('Владение оружием', start=app4)
for identifier, name, months in weapon_courses:
    matches = [g['name'] for g in gear if g.get('training') == identifier]
    if matches and identifier != 'javelin':
        name = ' / '.join(matches)
    courses.append(dict(id='weapon:' + identifier, name='Владение: ' + name, days=months * 30,
                        intellectual=False, method='Оба способа',
                        requirements='Оружие и наставник или безопасная практика',
                        body=weapon_source['body'], line=weapon_source['line'],
                        category='Оружие', weapon=identifier))
military = section('Военная служба', start=app4)
for name, months in [('Пеший копейщик',24), ('Арбалетчик',24), ('Лучник',48)]:
    courses.append(dict(
        id={'Пеший копейщик':'soldier-spear','Арбалетчик':'soldier-crossbow',
            'Лучник':'soldier-bow'}[name],
        name=name, days=months * 30, intellectual=False, method='Оба способа',
        requirements='Служба и упражнения', body=military['body'],
        line=military['line'], category='Профессии'))

for identifier, name, days, source_name in [
    ('veterinary','Ветеринария знакомых животных',480,'Лекарь'),
    ('animal-training','Дрессировка',360,'Дрессировка'),
    ('ship-role','Управление судном: выбранная роль',180,'Моряк'),
]:
    s = section(source_name, start=app4)
    if identifier == 'animal-training':
        method = bullet(s['body'], 'Способ обучения')
        requirements = bullet(s['body'], 'Требования')
        body = s['body']
        line = s['line']
    else:
        method = 'Оба способа'
        requirements = 'Наставник, выбранная область и необходимая практика'
        body = s['body']
        line = s['line']
    courses.append(dict(id=identifier, name=name, days=days, intellectual=False,
                        method=method, requirements=requirements, body=body,
                        line=line, category='Ремёсла и занятия'))

craft_start = line_of('### Ремёсла и занятия')
craft_end = line_of('### Сверхъестественное обучение')


def duration_days(text_value):
    match = re.search(r'(\d+)(?:[–-]\d+)?\s*(год\w*|лет|месяц\w*|недел\w*)', text_value)
    if not match:
        raise ValueError('Unknown duration: ' + text_value)
    amount, unit = int(match[1]), match[2]
    if unit.startswith('год') or unit == 'лет':
        return amount * 360
    if unit.startswith('месяц'):
        return amount * 30
    if unit.startswith('недел'):
        return amount * 7
    raise ValueError('Unknown duration unit: ' + text_value)


craft_sections = [
    s for s in sections
    if craft_start < s['line'] - 1 < craft_end and s['depth'] == 5
    and s['title'] != 'Прочее занятие'
]
for s in craft_sections:
    name = s['title']
    duration = bullet(s['body'], 'Средний срок') if '**Средний срок:**' in s['body'] else bullet(s['body'], 'Срок обучения')
    method = bullet(s['body'], 'Способ обучения')
    requirements = bullet(s['body'], 'Требования')
    craft_id = 'аптекарь' if name == 'Аптекарь (алхимик)' else slug(name)
    courses.append(dict(id='craft:' + craft_id, name=name, days=duration_days(duration),
                        intellectual=False, method=method, requirements=requirements,
                        body=s['body'], line=s['line'], category='Ремёсла и занятия'))

assert len({x['id'] for x in courses}) == len(courses)
assert len(courses) == 71, len(courses)
course_by_id = {x['id']: x for x in courses}
assert course_by_id['animal-training']['name'] == 'Дрессировка'
assert course_by_id['weapon:poleaxe']['name'] == 'Владение: Полэкс'
assert course_by_id['weapon:halberd']['name'] == 'Владение: Глефа'
assert course_by_id['craft:каменщик']['days'] == 1080
assert course_by_id['craft:кораблестроитель']['days'] == 1080
assert course_by_id['craft:контрабандист']['days'] == 120
assert course_by_id['craft:слежка']['days'] == 90

magic = []
for category, title, end_title in [
    ('amulet','Амулеты','Талисманы'),
    ('talisman','Талисманы','Артефакты кампании'),
]:
    start = line_of('#### ' + title)
    end = line_of(('#### ' if category == 'amulet' else '### ') + end_title)
    for s in sections:
        if start < s['line'] - 1 <= end and s['depth'] == 5:
            magic.append(dict(id=category + ':' + slug(s['title']), name=s['title'],
                              category=category, body=s['body'], line=s['line']))
assert len(magic) == 36, len(magic)

traditions = []
for title in ['Дварф','Тролль','Фея','Эльф']:
    s = section(title, 4)
    song = re.search(r'\*\*Песни:\*\* (.+)', s['body'])
    rune = re.search(r'\*\*Руны:\*\* (.+)', s['body'])
    traditions.append(dict(id=slug(title), name=title, songs=song[1] if song else '',
                           runes=rune[1] if rune else '', body=s['body'], line=s['line']))
assert len(traditions) == 4

materials_start = line_of('### Природные магические материалы')
materials_end = line_of('### Артефакты кампании')
availability_start = line_of('#### Доступность природных магических материалов')
availability_end = line_of('#### Определение природного магического материала')
material_availability = {}
for line, row in table(availability_start, availability_end)[1:]:
    assert len(row) == 3, (line, row)
    material_availability[row[0].lower()] = dict(unawakened=row[1], awakened=row[2])
category_start = line_of('#### Определение природного магического материала')
category_end = line_of('#### Пробуждение природных магических свойств')
category_by_name = {}
category_codes = {'1': 'plant', '2': 'animal', '3': 'mineral'}
for line, row in table(category_start, category_end)[1:]:
    assert len(row) == 4, (line, row)
    for index, code in category_codes.items():
        category_by_name[row[int(index)].lower()] = code
awakening_start = line_of('#### Пробуждение природных магических свойств')
material_sections = [
    s for s in sections
    if awakening_start < s['line'] - 1 < materials_end and s['depth'] == 4
]
# Совместимость с прежними записями.
legacy_material_ids = {
    'беитириус', 'белена', 'белый-кремень', 'бирюза',
    'волчья-шкура', 'корень-кадиши', 'лазурит', 'лисья-шкура',
    'лунная-роза', 'лунная-трава', 'портулак', 'пух-птенца-рух',
    'рябина', 'сердце-чибиса', 'шкура-беитира', 'яд-гигантского-паука',
}
assert len(material_sections) == 19
natural_materials = []
for s in material_sections:
    name = s['title']
    if slug(name) not in legacy_material_ids:
        continue
    key = name.lower()
    if key not in category_by_name:
        raise KeyError('Unknown natural material category: ' + name)
    requires = not (
        'Пробуждать эту силу не нужно' in s['body']
        or 'не требует зачарования' in s['body']
    )
    natural_materials.append(dict(
        id=slug(name), name=name, category=category_by_name[key],
        availability=material_availability.get(key),
        awakeningRequired=requires, body=s['body'], line=s['line'],
    ))
assert {x['id'] for x in natural_materials} == legacy_material_ids
assert len(natural_materials) == 16, len(natural_materials)
assert len({x['id'] for x in natural_materials}) == len(natural_materials)
assert {x['category'] for x in natural_materials} == {'plant', 'animal', 'mineral'}
assert next(x for x in natural_materials if x['name'] == 'Пух птенца Рух')['awakeningRequired'] is False
assert next(x for x in natural_materials if x['name'] == 'Бирюза')['availability'] == {
    'unawakened': '10+', 'awakened': '12',
}

inheritance_sword = section('Мечи', 3)['body']
result = dict(
    version='3.3.24',
    sourceHeader=next(line for line in lines if line.startswith('Версия 3.3.24')),
    sourceSha256=hashlib.sha256(SOURCE.read_bytes()).hexdigest(),
    spells=spells,
    gear=gear,
    courses=courses,
    magicItems=magic,
    traditions=traditions,
    naturalMaterials=natural_materials,
    inheritanceSwordBody=inheritance_sword,
)
output = ROOT / 'src/data/catalogs.json'
serialized = json.dumps(result, ensure_ascii=False, indent=2) + '\n'
parser = argparse.ArgumentParser()
parser.add_argument('--check', action='store_true')
args = parser.parse_args()
if args.check:
    assert output.read_text() == serialized, 'Catalogs differ: run python3 scripts/extract_catalogs.py'
else:
    output.write_text(serialized)
print(json.dumps({k: len(result[k]) for k in [
    'spells', 'gear', 'courses', 'magicItems', 'traditions', 'naturalMaterials',
]}, ensure_ascii=False))
