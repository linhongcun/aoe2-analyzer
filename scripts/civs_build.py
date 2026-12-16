# 从 aoe2techtree 的游戏文本生成 data/game/civs.json；文明类型/参考开局来自 data/sources/civ_meta.json
import json,re,os
T=os.environ['AOE_CACHE']+'/';d=json.load(open(T+'data.json'));e=json.load(open(T+'en.json'));z=json.load(open(T+'zh.json'))
R=json.load(open('data/sources/civ_meta.json'))
CORRECTIONS=json.load(open('data/sources/civ_text_corrections.json'))
CIV_TYPES={'cav','arch','inf','naval','monk','siege','def','eco'}
DAT_CIV_ALIASES={
    'British': 'Britons',
    'French': 'Franks',
    'Byzantine': 'Byzantines',
    'Mayan': 'Mayans',
}
ARCH_SET_MIN=1
ARCH_SET_MAX=13

def resolve_arch_sets(dat_civs,catalog_civs):
    if not isinstance(dat_civs,list):
        raise ValueError('dat Civs payload must be a list')
    expected=set(catalog_civs)
    arch_by_civ={}
    for row in dat_civs:
        if not isinstance(row,dict) or not isinstance(row.get('Name'),str):
            raise ValueError(f'invalid dat civ row: {row!r}')
        en=DAT_CIV_ALIASES.get(row['Name'],row['Name'])
        if en not in expected:
            continue
        if en in arch_by_civ:
            raise ValueError(f'{en}: duplicate dat civilization mapping for IconSet')
        icon_set=row.get('IconSet')
        if isinstance(icon_set,bool) or not isinstance(icon_set,int) or not (ARCH_SET_MIN<=icon_set<=ARCH_SET_MAX):
            raise ValueError(f'{en}: invalid dat IconSet {icon_set!r} (expected int {ARCH_SET_MIN}..{ARCH_SET_MAX})')
        arch_by_civ[en]=icon_set
    missing=sorted(expected-set(arch_by_civ))
    if missing:
        raise ValueError(f'missing dat IconSet for civilizations: {", ".join(missing)}')
    return arch_by_civ

def load_dat_civs():
    fixture=os.environ.get('AOE_DAT_CIVS_JSON')
    if fixture:
        with open(fixture,encoding='utf-8') as f:
            return json.load(f)
    from dat_source import load as load_dat
    return load_dat()['Civs']
def validate_meta(meta,civs):
    if len(civs)==56 and len(meta)!=56:
        raise ValueError('civ_meta.json must contain exactly 56 civilizations')
    if set(meta)!=set(civs):
        raise ValueError('civ_meta.json civilization keys differ from aoe2techtree civs')
    for key,row in meta.items():
        if not isinstance(row,dict) or set(row)!={'ty','op'}:
            raise ValueError(f'{key}: civ_meta.json entries must contain exactly ty and op')
        ty=row['ty']
        if not isinstance(ty,list) or not 1<=len(ty)<=3 or len(set(ty))!=len(ty) or any(item not in CIV_TYPES for item in ty):
            raise ValueError(f'{key}: civ_meta.json ty must be 1-3 unique known civilization types')
        if not isinstance(row['op'],str) or not row['op'].strip():
            raise ValueError(f'{key}: civ_meta.json op must be a non-empty string')
validate_meta(R,d['civs'])
def strip(s): return re.sub(r'<[^>]+>','',s).strip()
def parse(h):
    h=h.replace('<br>\n','\n').replace('<br>','\n');p=re.split(r'<b>[^<]*</b>',h)
    # 加成条目可能跨行（如 "...in Dark/Feudal/\nCastle/Imperial Age"）：非 • 开头的后续行并入上一条
    bon=[]
    for x in p[0].split('\n')[1:]:
        t=strip(x)
        if not t: continue
        if t.startswith('•'): bon.append(t[1:].strip())
        elif bon: bon[-1]=bon[-1]+(' ' if bon[-1][-1:].isascii() and t[:1].isascii() and not bon[-1].endswith('/') else '')+t
    ut=[strip(x)[1:].strip() for x in p[2].split('\n') if x.strip().startswith('•')]
    return strip(p[0].split('\n')[0]),strip(p[1]).replace('\n',' '),ut,bon,strip(p[3]).replace('\n',' ')
arch_by_civ=resolve_arch_sets(load_dat_civs(),d['civs'])
out=[]
for k,v in d['civs'].items():
    ez=parse(e[str(v['help_string_id'])]);zz=parse(z[str(v['help_string_id'])]);r=R[k]
    corrections=CORRECTIONS.get(k,{})
    if not isinstance(corrections,dict):
        raise ValueError(f'{k} corrections entry is invalid; review civ_text_corrections.json')
    bonuses=zz[3]
    if 'bon' in corrections:
        bon_map=corrections['bon']
        if not isinstance(bon_map,dict):
            raise ValueError(f'{k} bonus corrections are invalid; review civ_text_corrections.json')
        for index,correction in bon_map.items():
            if not isinstance(correction,dict) or not isinstance(correction.get('original'),str):
                raise ValueError(f'{k} bonus {index} correction is invalid; review civ_text_corrections.json')
            i=int(index)
            if not 0<=i<len(bonuses) or bonuses[i]!=correction['original']:
                raise ValueError(f'{k} bonus {index} source changed; review civ_text_corrections.json')
            corrected=correction.get('corrected')
            if not isinstance(corrected,str) or not corrected.strip():
                raise ValueError(f'{k} bonus {index} corrected text is empty; review civ_text_corrections.json')
            bonuses[i]=corrected

    def apply_team_correction(text,key,label):
        if key not in corrections:
            return text
        correction=corrections[key]
        if not isinstance(correction,dict) or not isinstance(correction.get('original'),str):
            raise ValueError(f'{k} {label} correction is invalid; review civ_text_corrections.json')
        if text!=correction['original']:
            raise ValueError(f'{k} {label} source changed; review civ_text_corrections.json')
        corrected=correction.get('corrected')
        if not isinstance(corrected,str) or not corrected.strip():
            raise ValueError(f'{k} {label} corrected text is empty; review civ_text_corrections.json')
        return corrected

    tb=apply_team_correction(zz[4],'tb','team-bonus')
    tb_en=apply_team_correction(ez[4],'tbEn','team-bonus-en')

    def nm(i):
        text=zz[2][i]
        key='ct' if i==0 else 'it'
        if key in corrections:
            correction=corrections[key]
            if not isinstance(correction,dict) or not isinstance(correction.get('original'),str):
                raise ValueError(f'{k} unique-tech correction is invalid; review civ_text_corrections.json')
            # 原文明介绍必须完全匹配；上游有更新时须重新审查，不能静默覆盖新文本。
            if text!=correction['original']:
                raise ValueError(f'{k} unique-tech source changed; review civ_text_corrections.json')
            if 'corrected' in correction:
                if any(field in correction for field in ('name_string_id','help_string_id','name_only')):
                    raise ValueError(f'{k} unique-tech correction mode is ambiguous; review civ_text_corrections.json')
                corrected=correction['corrected']
                if not isinstance(corrected,str) or not corrected.strip():
                    raise ValueError(f'{k} unique-tech corrected text is empty; review civ_text_corrections.json')
                if corrected==correction['original'] or '｜' in corrected or '|' in corrected:
                    raise ValueError(f'{k} unique-tech correction is invalid; review civ_text_corrections.json')
                text=corrected
            else:
                if 'name_string_id' not in correction:
                    raise ValueError(f'{k} unique-tech correction is invalid; review civ_text_corrections.json')
                name=strip(re.sub(r'<br>\s*','',z[str(correction['name_string_id'])]))
                if not name:
                    raise ValueError(f'{k} unique-tech name is empty; review civ_text_corrections.json')
                if correction.get('name_only'):
                    _,separator,description=text.partition(' (')
                    if not separator:
                        raise ValueError(f'{k} unique-tech description separator changed; review civ_text_corrections.json')
                    text=name+separator+description
                else:
                    if 'help_string_id' not in correction:
                        raise ValueError(f'{k} unique-tech correction is invalid; review civ_text_corrections.json')
                    help_text=z[str(correction['help_string_id'])].split('<br>',1)[1]
                    text=name+' ('+strip(help_text).removesuffix('。')+')'
        return text+'｜'+ez[2][i].split(' (')[0]
    out.append(dict(en=k,zh=z[str(v['name_string_id'])],ty=r['ty'],archSet=arch_by_civ[k],desc=zz[0],uu=zz[1]+'（'+ez[1]+'）',ct=nm(0),it=nm(1),bon=bonuses,bonEn=ez[3],tb=tb,tbEn=tb_en,op=r['op']))
json.dump(out,open('data/game/civs.json','w'),ensure_ascii=False);print('civs',len(out))
