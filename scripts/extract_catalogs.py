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


def slug(name):
    return re.sub(r'[^\w]+', '-', name.lower()).strip('-')


def clean(s):
    return re.sub(r'[†*\\]', '', s).strip().replace('<br>', '\n')


def table(start, end):
    rows = []
    for i in range(start, end):
        if lines[i].startswith('|'):
            row = [x.strip() for x in lines[i].strip('|').split('|')]
            if not all(re.fullmatch(r'[-: ]+', x) for x in row):
                rows.append((i + 1, row))
    return rows


def line_of(title):
    return next(i for i, s in enumerate(lines) if s == title)


headings = [(i, len(m[1]), m[2]) for i, s in enumerate(lines)
            if (m := re.match(r'^(#{1,5}) (.+)$', s))]
sections = []
for n, (i, depth, title) in enumerate(headings):
    end = headings[n + 1][0] if n + 1 < len(headings) else len(lines)
    sections.append(dict(id=slug(title), title=title, depth=depth, line=i + 1,
                         body='\n'.join(lines[i + 1:end]).strip()))

group_titles = {'common': 'Общие Чары', 'special': 'Особые Чары', 'light': 'Чары Света',
                'dark': 'Чары Тьмы', 'song': 'Песни фэйри', 'rune': 'Руны фэйри'}
spells = []
for group, title in group_titles.items():
    start = line_of('#### ' + title)
    end = next((i for i in range(start + 1, len(lines)) if re.match(r'^#{2,4} ', lines[i])), len(lines))
    first_body = next(i for i in range(start, end) if lines[i].startswith('##### '))
    rows = table(start, first_body)[1:]
    for order, (line, row) in enumerate(rows):
        name, costs, prep, save = row
        section = next(x for x in sections if x['title'] == name and start < x['line'] <= end)
        cost_values = list(map(int, re.findall(r'\d+', costs)))
        prep_values = list(map(int, re.findall(r'\d+', prep)))
        saves = list(map(int, re.findall(r'\d+', save)))
        modes = [dict(cost=v, rounds=prep_values[min(i, len(prep_values)-1)],
                      save=saves[min(i, len(saves)-1)] if saves else None)
                 for i, v in enumerate(cost_values)]
        raw = section['body']
        distance = re.search(r'\*\*Дальность\*\* (.+?)(?: /|\n|$)', raw)
        duration = re.search(r'\*\*Длительность\*\* (.+?)(?:\n|$)', raw)
        spells.append(dict(id=group + ':' + slug(name), name=name, group=group, order=order + 1,
                           modes=modes, line=section['line'], body=raw,
                           distance=distance[1] if distance else 'По выбранному режиму',
                           duration=duration[1] if duration else 'По описанию'))
assert len(spells) == 125, len(spells)
assert [sum(x['group'] == g for x in spells) for g in group_titles] == [28, 23, 17, 17, 20, 20]

gear = []
weapon_ids = ['crossbow','mace','polearm','javelins','club','dagger','spear','pike','longbow',
              'shortbow','compositebow','greatsword','shortsword','bastard','warhammer','poleaxe',
              'staff','sling','battleaxe','greataxe','handaxe','flail']
training = ['crossbow','mace','halberd','throw-javelin','club','dagger','spear','pike','longbow',
            'shortbow','compositebow','greatsword','sword','sword','warhammer','poleaxe',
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


def add(identifier, name, category, cost, line, **kwargs):
    gear.append(dict(id=identifier, name=clean(name), category=category, priceBronze=price(cost),
                     packSize=1, load=1, loadGroup='', line=line, body='', **kwargs))


rows = table(line_of('### Оружие'), line_of('### Доспехи / Одежда'))
rows = [r for r in rows[1:] if len(r[1]) == 3 and r[1][0] not in ['Оружие']][:22]
for (line, row), identifier, skill in zip(rows, weapon_ids, training):
    name, cost, body = row
    heavy, light = '†' in name, '*' in name
    item = dict(id=identifier, name=clean(name), category='weapon', priceBronze=price(cost),
                packSize=10 if identifier == 'javelins' else 1, load=1,
                loadGroup='javelins' if identifier == 'javelins' else '', line=line, body=clean(body),
                grade=2 if heavy else 0 if light else 1, training=skill, ranges=ranges.get(identifier),
                twoHanded=heavy or identifier in ['crossbow','shortbow','compositebow'],
                ranged=identifier in ['crossbow','shortbow','longbow','compositebow','sling'],
                piercing=identifier in ['crossbow','longbow','compositebow'],
                rate='Через раунд; заряжание — действие' if identifier == 'crossbow' else
                '2 с места; 1 в движении' if identifier == 'shortbow' else '1 за раунд')
    gear.append(item)

arm_start, arm_end = line_of('### Доспехи / Одежда'), line_of('### Снаряжение / Провизия / Услуги')
arm_rows = [r for r in table(arm_start, arm_end)[1:] if len(r[1]) == 4]
armor_ids = ['armor-light','armor-medium','armor-heavy','armor-plate']
cloth_ids = ['coat','coat-fine','jacket','jacket-fine','shirt-linen','shirt-silk','trousers','trousers-fine','shoes']
for idx, (line, row) in enumerate(arm_rows):
    name, cost, clothing, cloth_cost = row
    if idx < 4:
        add(armor_ids[idx], name, 'armor', cost, line, defense=idx+1, grade=min(idx,2))
        gear[-1]['load'] = idx+1
    elif idx == 4:
        for identifier, n, p, defense, grade in [('buckler','Баклер','6',1,0),('shield','Щит','12',1,1),('shield-heavy','Тяжёлый щит','20',2,2)]:
            add(identifier,n,'shield',p,line,defense=defense,grade=grade)
            gear[-1]['load'] = 2 if grade == 2 else 1
    elif idx == 5:
        add('horse-armor',name,'animal-armor',cost,line,defense=3,grade=2)
        gear[-1]['load'] = 4
    else:
        add(['boots','gloves','hat'][idx-6],name,'clothing',cost,line)
    add(cloth_ids[idx],clothing,'clothing',cloth_cost,line)

supply_ids=['backpack','sack','rope','torches','lamp','oil','lantern','firesteel','waterskin',
            'blanket','pole','cutlery','writing','chain','quiver','boltcase','arrows','bolts','javelins',
            'stones','bedroll','tent','crowbar','saw','hammer','spikes','pitons','ration-tinned',
            'ration','beer','wine-diluted','wine','bread','stew','meat','bed-common','straw-bed',
            'room-double','room-single','dinner']
start, end=line_of('### Снаряжение / Провизия / Услуги'),line_of('### Профессиональные инструменты')
supply_rows=table(start,end)[1:]
assert len(supply_rows)==len(supply_ids), len(supply_rows)
for (line,row), identifier in zip(supply_rows,supply_ids):
    if identifier == 'javelins':
        continue  # Same item appears in both source tables; one canonical identity.
    name,cost,load=row
    category='service' if identifier in supply_ids[35:] else 'provisions' if identifier in supply_ids[27:35] else 'gear'
    add(identifier,name,category,cost,line)
    entry=gear[-1]
    entry['loadText']=load
    entry['body']=load
    sizes={'torches':6,'arrows':20,'bolts':30,'stones':20,'spikes':12,'pitons':8,'ration':7,'ration-tinned':7}
    entry['packSize']=sizes.get(identifier,1)
    entry['load']=0 if category=='service' else 2 if identifier in ['pole','tent'] else 1
    if identifier in ['bread','stew','meat','beer','wine','wine-diluted']:
        entry['load']=None  # Actual transport container/ration conversion is a Referee decision.
    groups={'ration':'rations','ration-tinned':'rations','arrows':'arrows','quiver':'arrows',
            'bolts':'bolts','boltcase':'bolts','waterskin':'waterskin','sack':'sack'}
    entry['loadGroup']=groups.get(identifier,identifier if entry['packSize']>1 else '')
    if identifier == 'meat':
        entry['name']='Мясо солёное'
        add('meat-smoked','Мясо копчёное','provisions','5 бронзы',line)
        gear[-1]['load']=None
        gear[-1]['body']=load

tool_ids=['tools-healer','tools-smith','tools-jeweler','tools-carpenter','tools-locksmith',
          'tools-cartographer','hunting-kit','alchemy-kit','flute','lyre','drum']
for (line,row),identifier in zip(table(end,line_of('### Животные / Транспорт'))[1:],tool_ids):
    name,cost,load,body=row
    add(identifier,name,'tools',cost,line)
    gear[-1].update(load=int(load),body=body)

animal_ids=['mule','draft-horse','warhorse','camel','elephant','elephant-armored','cart','wagon','boat']
animal_rows=[r for r in table(line_of('### Животные / Транспорт'),line_of('### Изготовление Магических предметов'))[1:] if len(r[1])==6]
for (line,row),identifier in zip(animal_rows,animal_ids):
    name,cost,capacity,speed,feed,water=row
    add(identifier,name,'transport' if identifier in ['cart','wagon','boat'] else 'animal',cost,line)
    gear[-1].update(load=0,capacity=int(re.search(r'\d+',capacity)[0]),speed=int(re.search(r'\d+',speed)[0]),
                    feed=int(feed) if feed.isdigit() else 0, water=int(water) if water.isdigit() else 0,
                    body='Вместимость '+capacity+'; гексов/день '+speed+'; корм '+feed+'; вода '+water)

assert len({x['id'] for x in gear})==len(gear)
course_map={'Грамотность':('literacy',150,True),'Арифметика':('arithmetic',60,True),
            'Иностранный язык':('language',180,True),'Область знаний':('lore',720,True),
            'Плавание':('swim',60,False),'Верховая езда':('riding',42,False),
            'Владение Щитом':('shield-training',180,False),'Кавалерийский бой':('cavalry',720,False),
            'Борьба':('wrestling',300,False),'Кулачный бой':('unarmed',540,False),
            'Егерь':('ranger',1080,False),'Моряк':('sailor',1080,False),'Кузнец':('smith',1080,False),
            'Оружейник':('armorer',1800,False),'Инженер':('engineer',1800,False),
            'Ювелир':('jeweler',3600,False),'Животновод':('breeder',720,False),
            'Горняк':('miner',1080,False),'Лекарь':('healer',720,False),'Купец':('merchant',1080,False),
            'Заклинатель':('sorcery',1080,False)}
courses=[]
app4=line_of('## ПРИЛОЖЕНИЕ IV. Об образовании')
for name,(identifier,days,intellectual) in course_map.items():
    s=next(x for x in sections if x['title']==name and x['line']>app4)
    method=re.search(r'\*\*Способ обучения:\*\* (.+)',s['body'])
    requirements=re.search(r'\*\*Требования:\*\* (.+)',s['body'])
    courses.append(dict(id=identifier,name=name,days=days,intellectual=intellectual,
                        method=method[1] if method else 'По программе',
                        requirements=requirements[1] if requirements else '',
                        body=s['body'],line=s['line'],category='Магия' if identifier=='sorcery' else
                        'Профессии' if identifier in ['ranger','sailor','smith','armorer','engineer','jeweler','breeder','miner','healer','merchant'] else
                        'Общее образование' if intellectual else 'Физическая и военная подготовка'))

weapon_courses=[('club','Дубина',3),('dagger','Кинжал',6),('staff','Боевой посох',6),('mace','Булава',6),
                ('spear','Обычное копьё',8),('sword','Одноручный меч',12),('handaxe','Ручной топор',12),
                ('battleaxe','Одноручный боевой топор',12),('warhammer','Боевой молот',12),('flail','Цеп',12),
                ('poleaxe','Полэкс',12),('halberd','Алебарда',12),('pike','Длинное копьё или пика',14),
                ('greatsword','Двуручный меч',18),('greataxe','Двуручный топор',18),('crossbow','Арбалет',12),
                ('sling','Праща',24),('shortbow','Короткий лук',36),('longbow','Длинный лук',36),('compositebow','Составной лук',36)]
weapon_source=next(x for x in sections if x['title']=='Владение оружием' and x['line']>app4)
for identifier,name,months in weapon_courses:
    matches = [g['name'] for g in gear if g.get('training') == identifier]
    if matches:
        name = ' / '.join(matches)
    courses.append(dict(id='weapon:'+identifier,name='Владение: '+name,days=months*30,
                        intellectual=False,method='Оба способа',requirements='Оружие и наставник или безопасная практика',
                        body=weapon_source['body'],line=weapon_source['line'],category='Оружие',weapon=identifier))
for identifier,name in [('dagger','кинжал'),('handaxe','ручной топор'),('spear','копьё'),('javelin','дротик')]:
    gear_id = 'javelins' if identifier == 'javelin' else identifier
    name = next(g['name'] for g in gear if g['id'] == gear_id)
    courses.append(dict(id='weapon:throw-'+identifier,name='Метание: '+name,days=180,intellectual=False,
                        method='Оба способа',requirements='Метательное оружие, наставник или безопасная практика',
                        body=weapon_source['body'],line=weapon_source['line'],category='Оружие',weapon='throw-'+identifier))
for name,months in [('Пеший копейщик',24),('Арбалетчик',24),('Лучник',48)]:
    s=next(x for x in sections if x['title']=='Военная служба')
    courses.append(dict(id={'Пеший копейщик':'soldier-spear','Арбалетчик':'soldier-crossbow','Лучник':'soldier-bow'}[name],
                        name=name,days=months*30,intellectual=False,method='Оба способа',requirements='Служба и упражнения',
                        body=s['body'],line=s['line'],category='Профессии'))
for identifier,name,days,source_name in [('veterinary','Ветеринария знакомых животных',480,'Лекарь'),
                                        ('animal-training','Дрессировка знакомых домашних животных',360,'Животновод'),
                                        ('ship-role','Управление судном: выбранная роль',180,'Моряк')]:
    s=next(x for x in sections if x['title']==source_name and x['line']>app4)
    courses.append(dict(id=identifier,name=name,days=days,intellectual=False,method='Оба способа',
                        requirements='Наставник, выбранная область и необходимая практика',body=s['body'],line=s['line'],category='Ремёсла и занятия'))
craft_start=line_of('### Ремёсла и занятия')
for line,row in table(craft_start,line_of('### Сверхъестественное обучение')):
    if len(row)!=4 or row[0] in ['Ремесло','Занятие']:
        continue
    name,method,req,body=row
    n=re.search(r'(\d+)(?:–\d+)? (года|лет|месяц\w*|недел\w*)',method)
    if name=='Прочее занятие':
        continue
    assert n,(name,method)
    days=int(n[1])*(360 if n[2] in ['года','лет'] else 7 if n[2].startswith('недел') else 30)
    courses.append(dict(id='craft:'+slug(name),name=name,days=days,intellectual=False,method=method.split(',')[0],
                        requirements=req,body=body,line=line,category='Ремёсла и занятия'))

magic=[]
for category,title,end_title in [('amulet','Амулеты','Талисманы'),('talisman','Талисманы','Артефакты кампании')]:
    start=line_of('#### '+title)
    end=line_of(('#### ' if category=='amulet' else '### ')+end_title)
    for s in sections:
        if start < s['line'] <= end and s['depth']==5:
            magic.append(dict(id=category+':'+slug(s['title']),name=s['title'],category=category,
                              body=s['body'],line=s['line']))
assert len(magic)==36,len(magic)

traditions=[]
for title in ['Дварф','Тролль','Фея','Эльф']:
    s=next(x for x in sections if x['title']==title and x['depth']==4)
    song=re.search(r'\*\*Песни:\*\* (.+)',s['body'])
    rune=re.search(r'\*\*Руны:\*\* (.+)',s['body'])
    traditions.append(dict(id=slug(title),name=title,songs=song[1] if song else '',
                           runes=rune[1] if rune else '',body=s['body'],line=s['line']))

result=dict(version='3.3.16',sourceHeader='3.3.16; 11.12.2026',sourceSha256=hashlib.sha256(SOURCE.read_bytes()).hexdigest(),
            spells=spells,gear=gear,courses=courses,magicItems=magic,traditions=traditions,sections=sections)
output=ROOT/'src/data/catalogs.json'
runtime = {k: v for k, v in result.items() if k != 'sections'}
runtime['inheritanceSwordBody'] = next(x['body'] for x in sections if x['title'] == 'Мечи' and x['depth'] == 3)
serialized=json.dumps(runtime,ensure_ascii=False,indent=2)+'\n'
reference_output=ROOT/'src/data/sections.json'
reference_serialized=json.dumps(sections,ensure_ascii=False,indent=2)+'\n'
parser=argparse.ArgumentParser()
parser.add_argument('--check',action='store_true')
args=parser.parse_args()
if args.check:
    assert output.read_text()==serialized,'Catalogs differ: run python3 scripts/extract_catalogs.py'
    assert reference_output.read_text()==reference_serialized,'Reference differs: run python3 scripts/extract_catalogs.py'
else:
    output.write_text(serialized)
    reference_output.write_text(reference_serialized)
print(json.dumps({k:len(result[k]) for k in ['spells','gear','courses','magicItems','traditions','sections']},ensure_ascii=False))
