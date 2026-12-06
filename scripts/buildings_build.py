# 建筑：aoe2techtree data.json（属性）+ 每文明 trees（可用性、生产/研究项目、说明 id、图标）→ data/game/buildings.json
import json,glob,math,os,re,io,urllib.request
from attack_classes import ATTACK_CLASS_NAMES
T=os.environ['AOE_CACHE']+'/';d=json.load(open(T+'data.json'));e=json.load(open(T+'en.json'));z=json.load(open(T+'zh.json'))
civn={v['internal_name'].upper():k for k,v in d['civs'].items()};civn['HINDUSTANIS']='Hindustanis'
DB=d['data']['Building'];ARM={}
def attack_classes(attacks):
    rows = []
    for entry in attacks:
        class_id = entry['Class']
        row = {'classId': class_id, 'amount': entry['Amount']}
        if class_id in ATTACK_CLASS_NAMES:
            row['label'] = ATTACK_CLASS_NAMES[class_id]
        rows.append(row)
    return rows

def armour_classes(armours):
    if not isinstance(armours,list):
        raise ValueError('building Armours must be an array')
    rows=[];seen=set()
    for entry in armours:
        if not isinstance(entry,dict):
            raise ValueError('building Armours rows must be objects')
        class_id=entry.get('Class');amount=entry.get('Amount')
        if type(class_id) is not int or class_id < 0:
            raise ValueError('building Armours Class must be a non-negative integer')
        if class_id in seen:
            raise ValueError('building Armours Class IDs must be unique')
        if type(amount) not in (int,float) or not math.isfinite(amount):
            raise ValueError('building Armours Amount must be finite')
        seen.add(class_id)
        row={'classId':class_id,'amount':amount}
        if class_id in ATTACK_CLASS_NAMES:
            row['label']=ATTACK_CLASS_NAMES[class_id]
        rows.append(row)
    return rows

def legacy_base_armour(armours):
    if armours is None:
        return 0
    return next((row['amount'] for row in armours if row['classId']==11),0)

def clean(s):
    s=re.sub(r'<[^>]+>','',re.sub(r'<br>\s*','\n',s)).split('‹DEFAULT›')[0].strip()
    ls=[x.strip() for x in s.split('\n') if x.strip()]
    if ls and ('‹cost›' in ls[0]): ls=ls[1:]  # 去掉“建造 X（费用）”首行
    return '\n'.join(ls).replace('‹hp›','').strip()
info={}
for f in sorted(glob.glob(T+'trees/*.json')):
    civ=civn[os.path.basename(f)[:-5]];t=json.load(open(f));M={x['id']:x for x in t['units_techs']}
    ents=[(b,True) for b in t['buildings']]+[(x,False) for x in t['units_techs'] if x.get('use_type')=='Building']
    for b,hasgrid in ents:
        bid=b['node_id']
        if str(bid) not in DB: continue
        o=info.setdefault(bid,dict(en=b['name'],nid=b['name_string_id'],hid=b['help_string_id'],pic=b['picture_index'],age=b['age_id'],civs=set(),u=set(),t=set()))
        if b['node_status']!='NotAvailable': o['civs'].add(civ)
        if hasgrid and b['grid']:
            for row in b['grid']:
                for k in row:
                    if not (k and k in M):
                        continue
                    cell = M[k]
                    use_type = cell.get('use_type')
                    if use_type == 'Unit':
                        o['u'].add(cell['node_id'])
                    elif use_type == 'Tech':
                        o['t'].add(cell['node_id'])
                    elif use_type == 'Building':
                        continue
                    else:
                        raise ValueError(f'unknown grid cell use_type {use_type!r} for {k} in {civ} building {bid}')
info.pop(621,None)  # 城堡时代城镇中心变体，与 109 合并
farm_source={civ for civ,v in d['civs'].items() if 50 in v['Building']}
farm_tree=info.get(50,{}).get('civs',set())
if farm_tree!=farm_source:
    raise ValueError('farm availability mismatch: tree-only=%s source-only=%s'%(sorted(farm_tree-farm_source),sorted(farm_source-farm_tree)))
L=[]
for bid,o in info.items():
    s=DB[str(bid)]
    armours=armour_classes(s['Armours']) if 'Armours' in s else None
    L.append(dict(id=bid,en=o['en'],zh=re.sub(r'<br>\s*','',z.get(str(o['nid']),o['en'])),age=o['age'],pic=o['pic'],cost=s['Cost'],hp=s['HP'],ma=s['MeleeArmor'],pa=s['PierceArmor'],barm=legacy_base_armour(armours),
      bt=s['TrainTime'],gar=s['GarrisonCapacity'],atk=s['Attack'],rng=s['Range'],minr=s['MinRange'],rof=s['ReloadTime'],los=s['LineOfSight'],
      pop=(lambda m:int(m.group(1)) if m else 0)(re.search(r'[Pp]rovides\s+\+?(\d+)\s+population',e.get(str(o['hid']-79000),''))),desc=clean(z.get(str(o['hid']-79000),'')),descEn=clean(e.get(str(o['hid']-79000),'')),civs=sorted(o['civs']),units=sorted(o['u']),techs=sorted(o['t'])))
    if armours is not None:
        L[-1]['armours']=armours
    if s.get('Attacks') is not None:
        L[-1]['atks'] = attack_classes(s['Attacks'])
L.sort(key=lambda x:(x['age'],x['id']))
json.dump(L,open('data/game/buildings.json','w'),ensure_ascii=False)
os.makedirs('public/img/buildings',exist_ok=True)
from PIL import Image
for b in L:
    p=f"public/img/buildings/{b['pic']}.webp"
    if not os.path.exists(p):
        im=Image.open(io.BytesIO(urllib.request.urlopen(f"https://raw.githubusercontent.com/SiegeEngineers/aoe2techtree/{os.environ.get('AOE_TT_REF','master')}/img/Building/{b['pic']}.png").read())).convert('RGBA');im.thumbnail((64,64));im.save(p,'WEBP',quality=85)
print('buildings',len(L),'no-civ',[b['en'] for b in L if not b['civs']])
