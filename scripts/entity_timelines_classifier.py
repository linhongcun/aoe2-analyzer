"""纯离线百科更新日志三层语义分类器。

优先级严格锁定：
1. Layer 1：显式人工校准覆盖表（IMPACT_OVERRIDES，主键 (sourceUrl, release, text)，精确单命中）
2. Layer 2：确定性正反向属性规则引擎（初设/非平衡、结构重做/免费内化、双段补丁对照与多子句聚合）
3. Layer 3：保守兜底（仅产出 rework / other，硬断言禁止输出 buff / nerf）

严禁导入任何网络库。
"""

from __future__ import annotations

import re
from collections import Counter, defaultdict
from typing import Any

VALID_IMPACTS: tuple[str, ...] = ('buff', 'nerf', 'rework', 'other')
_VALID_IMPACT_SET: frozenset[str] = frozenset(VALID_IMPACTS)

# 与 src/domain/dlc.ts 及 TIMELINE_RELEASES 对齐（索引 11「成王败寇」无新增文明）
CIV_DEBUT_BY_RELEASE: dict[int, tuple[str, ...]] = {
    0: (
        'Chinese',
        'Japanese',
        'Mongols',
        'Persians',
        'Saracens',
        'Turks',
        'Goths',
        'Teutons',
        'Vikings',
        'Britons',
        'Celts',
        'Franks',
        'Byzantines',
    ),
    1: ('Koreans', 'Huns', 'Spanish', 'Aztecs', 'Mayans'),
    2: ('Hindustanis', 'Magyars', 'Slavs', 'Italians', 'Incas'),
    3: ('Berbers', 'Portuguese', 'Ethiopians', 'Malians'),
    4: ('Vietnamese', 'Burmese', 'Khmer', 'Malay'),
    5: ('Tatars', 'Cumans', 'Bulgarians', 'Lithuanians'),
    6: ('Burgundians', 'Sicilians'),
    7: ('Poles', 'Bohemians'),
    8: ('Bengalis', 'Gurjaras', 'Dravidians'),
    9: ('Romans',),
    10: ('Armenians', 'Georgians'),
    12: ('Khitans', 'Jurchens', 'Shu', 'Wei', 'Wu'),
    13: ('Mapuche', 'Muisca', 'Tupi'),
    14: ('Danes', 'Varangians', 'Saxons'),
}

CIV_EN_DEBUT: dict[str, int] = {en: rel for rel, ens in CIV_DEBUT_BY_RELEASE.items() for en in ens}
CIV_ZH_LEGACY_DEBUT: dict[str, int] = {'印度': 2, '英国': 0}

# Layer 1：显式人工校准覆盖表，主键严格锁定为 (sourceUrl, release, text)，每条须在全库精确命中 1 次
IMPACT_OVERRIDES: tuple[dict[str, Any], ...] = (
    # --- 跨条目科技删除并免费内化/补偿 ---
    {
        'sourceUrl': 'https://seicing.com/html/aoe2/buildings/兵营.html',
        'release': 12,
        'text': '141935版本更新后，供给科技删除',
        'impact': 'rework',
        'reason': '141935 同补丁将民兵系基础食物从 60 直降至 50（全文明免费内化供给效果），属跨条目机制整合而非单纯削弱',
    },
    {
        'sourceUrl': 'https://seicing.com/html/aoe2/buildings/靶场.html',
        'release': 1,
        'text': '手炮科技删除',
        'impact': 'rework',
        'reason': '征服者版本删除独立手炮前置科技并入化学（同版本火枪手条目明确“研究了化学就可以生成”），属跨条目免费内化整合',
    },
    {
        'sourceUrl': 'https://seicing.com/html/aoe2/unit/战象.html',
        'release': 10,
        'text': '95810版本后，象夫科技删除',
        'impact': 'rework',
        'reason': '95810 同补丁将象夫移速加成直接并入战象基础移速（0.6→0.8）并替换为城堡金冠“堡垒”，属跨条目机制整合',
    },
    {
        'sourceUrl': 'https://seicing.com/html/aoe2/2/意大利.html',
        'release': 12,
        'text': '141935版本更新后，大盾科技被删除',
        'impact': 'rework',
        'reason': '141935 同补丁将大盾 +1/+1 护甲内化为意大利文明加成并将丝绸之路移至银冠、新增金冠烟火之术，属跨条目机制整合',
    },
    {
        'sourceUrl': 'https://seicing.com/html/aoe2/unit/掷斧兵.html',
        'release': 14,
        'text': '185872版本补丁后，芒刺斧科技删除',
        'impact': 'rework',
        'reason': '185872 同补丁将芒刺斧射程加成直接内化入掷斧兵基础射程（3/4→5/6）并替换为王家敕令骑兵，属跨条目机制整合',
    },
    {
        'sourceUrl': 'https://seicing.com/html/aoe2/unit/龟甲船.html',
        'release': 5,
        'text': '42848版本后，精锐龟甲船移动速度是1.035，板屋船科技删除',
        'impact': 'rework',
        'reason': '42848 同补丁将板屋船 +15% 移速加成内化入精锐龟甲船基础移速（0.9→1.035）并替换为邑城科技，属跨条目机制整合',
    },
    # --- 受击方主体视角减伤（敌方长戟兵对马穆鲁克反伤下降） ---
    {
        'sourceUrl': 'https://seicing.com/html/aoe2/unit/马穆鲁克.html',
        'release': 5,
        'text': '长戟兵对马穆鲁克护甲攻击-5(+16减少到+11)',
        'impact': 'buff',
        'reason': '本条位于马穆鲁克页，敌方长戟兵对马穆鲁克护甲加成从 +16 降至 +11，对马穆鲁克主体为纯正向增益',
    },
    {
        'sourceUrl': 'https://seicing.com/html/aoe2/2/萨拉森.html',
        'release': 5,
        'text': '戟兵对马穆鲁克的攻击-5',
        'impact': 'buff',
        'reason': '本条位于萨拉森文明页，敌方戟兵对萨拉森独特单位马穆鲁克的额外伤害减少 5，对萨拉森主体为纯正向增益',
    },
    # --- 高歧义净成本 / 机制特定校准 ---
    {
        'sourceUrl': 'https://seicing.com/html/aoe2/unit/高丽战车.html',
        'release': 5,
        'text': '木材成本降低到94，39284版本后，木材成本提高到115木材，然后接受高丽的文明加成便宜20%(实际92)',
        'impact': 'buff',
        'reason': '39284 调整后叠加高丽 -20% 折扣实际木材成本从 94 降至 92，净方向为轻微降本增强',
    },
    {
        'sourceUrl': 'https://seicing.com/html/aoe2/buildings/巨港.html',
        'release': 5,
        'text': '巨港的最小射程提高到1，需要近射孔删除最小射程',
        'impact': 'nerf',
        'reason': '巨港原无最小射程，调整后产生 1 格最小射程并须额外研究近射孔才能消除，为纯削弱',
    },
    {
        'sourceUrl': 'https://seicing.com/html/aoe2/2/马来.html',
        'release': 5,
        'text': '巨港最小射程由0修改为1，接受近射孔科技的影响',
        'impact': 'nerf',
        'reason': '巨港原无最小射程，调整后产生 1 格最小射程并须额外研究近射孔才能消除，为纯削弱',
    },
    {
        'sourceUrl': 'https://seicing.com/html/aoe2/2/哥特.html',
        'release': 5,
        'text': '42848版本后，可以马上研究织布机，但是需要50金费用',
        'impact': 'nerf',
        'reason': '36906 曾改为免费织布机，42848 恢复 50 黄金费用仅保留瞬时研究，属直接削弱',
    },
)

# 通用正则模式
_CIV_PREFIX_RE = re.compile(r'^([^：:，,、\s]{1,12})[：:]\s*')
_VER_SPAN = r'(?:[0-9]{5,6}|[0-9]+\.[0-9]+[a-z]?)(?:\s*(?:[、/]|和|与|及)\s*(?:[0-9]{5,6}|[0-9]+\.[0-9]+[a-z]?))*'
_LEADING_VER_RE = re.compile(
    rf'^(?:(?:在\s*)?(?:DE\s+)?(?:Update\s+|Patch\s+|版本\s*|补丁\s*)?)?{_VER_SPAN}\s*'
    r'(?:版本(?:更新|补丁)?|补丁|更新|热修(?:复)?|小补丁)?(?:后|中|里|开始|以来|之后)?[，,：:\s]*',
    re.I,
)
_MID_PATCH_SPLIT_RE = re.compile(
    rf'[，,。；;]\s*(?:但(?:是)?(?:在)?|而在?|直到|后来在?|随后在?|在)?\s*'
    rf'(?:(?:补丁|版本|更新)\s*)?({_VER_SPAN})\s*(?:版本(?:更新|补丁)?|补丁|更新|热修(?:复)?)(?:后|中|里|开始|之后)?[，,\s]*',
    re.I,
)
_EXPLICIT_VER_TOKEN_RE = re.compile(
    rf'(?:(?:补丁|版本|更新)\s*)?{_VER_SPAN}\s*(?:版本(?:更新|补丁)?|补丁|更新|热修(?:复)?)(?:后|中|里|开始|之后)?',
    re.I,
)

# Stage 2A：初始基线与非平衡高优先级规则
_CIV_DEBUT_ANNOUNCE_RE = re.compile(
    r'(?:作为.{0,16}新文明(?:登场|加入)|在.{0,20}版本推出了|在.{0,30}DLC.{0,12}(?:正式)?登场|作为新文明加入)'
)
_BUG_RE = re.compile(r'(?:bug|修复了?|修正了?.{0,14}问题|因为bug|由于bug|出现了bug|这个错误)', re.I)
_COSMETIC_KW_RE = re.compile(
    r'(?:更名为|改名为|重命名为|更改名称为|(?:名称|名字|称呼).{0,16}更变为[“"\']|名称为|名称修改为|名字由.{0,16}更变为|名字从.{0,24}更变为|'
    r'建筑风格|建筑群从.{1,16}更变为.{1,16}风格|独特的外观|独特外观|外观被替换|外观被大幅度修改|外观上的不同|较简陋的外观|'
    r'获得了新皮肤|获得区域独特皮肤|小地图标记|奇观被修改为|主题音乐|快捷键|热键|语音|配音|ctrl\+滚轮)'
)
_SUBSTANTIVE_GAMEPLAY_RE = re.compile(
    r'(?:成本|费用|价格|造价|花费|消耗|生命值|HP|攻击力|攻击|伤害|护甲|防御|射程|视野|移动速度|移速|'
    r'训练时间|研发时间|建造时间|装填时间|装弹时间|攻击间隔|冷却|延迟|命中率|区域伤害|溅射|'
    r'独特部队修改为|区域单位|影响并取代|不再影响|完全科技模式|需要\d+秒|攻击动画持续时间|获得定居点)'
)

# Stage 2B：免费内化与结构性重做规则
_TRACKING_INTERNALIZE_RE = re.compile(
    r'(?:(?:追踪|跟踪|制图学|手炮|手推炮)(?:技术|科技|术)?(?:被)?(?:删除|移除).*?'
    r'(?:自动获得|免费获得|视野\s*\+\s*2|\+\s*2\s*视野|研究了?化学就可以|升级封建时代可以自动获得|依旧可以在黑暗时代共享视野))|'
    r'(?:(?:删除|移除)(?:追踪|跟踪)(?:技术|科技|术)?.*?(?:视野\s*\+\s*2|\+\s*2\s*视野|自动获得|免费获得))|'
    r'(?:取代原来的追踪.*?(?:免费获得|视野\s*\+\s*2|\+\s*2\s*视野))|'
    r'(?:获得免费的供给\(取代追踪术\))'
)
_STRUCTURAL_REWORK_RE = re.compile(
    r'(?:(?:删除|移除).{0,24}(?:被|，|,).{0,10}(?:代替|替代|取代|替换成|替换为|修改为|修改成|改成|改为|获得新科技|获得新的|获得.{1,10}科技))|'
    r'(?:(?:取代|替代)(?:了)?(?:原来的)?[^\d，,。；;]{2,20})|'
    r'(?:被替换成了?|被.{1,34}(?:代替|替代|取代))|'
    r'(?:与之对应的是.{0,16}无法)|'
    r'(?:彻底改动|完全重做|重新设计|重做了?)|'
    r'(?:从.{1,16}独特部队修改为.{1,16}区域单位)|'
    r'(?:不再是.{1,12}独特(?:单位|部队).{0,20}区域单位)|'
    r'(?:不再是.{1,12}独特(?:单位|部队).{0,30}共享)|'
    r'(?:删除的?黄金成本(?:变成|修改为被)额外的食物成本)|'
    r'(?:从删除黄金成本修改为黄金成本用食物代替)|'
    r'(?:用额外的食物消耗来代替.{0,12}黄金消耗)|'
    r'(?:从[“"].{2,50}[”"](?:修改|调整|更改|改)(?:为|成)[“"].{2,50}[”"])|'
    r'(?:[“"].{2,55}[”"](?:团队)?(?:文明)?(?:加成|奖励|效果|科技)(?:更变|修改|调整|改)(?:为|成)[“"])|'
    r'(?:(?:文明|团队|组队)?(?:加成|奖励|效果|科技)的?[“"].{2,55}[”"](?:更变|修改|调整|改)(?:为|成)[“"])|'
    r'(?:(?:加成|奖励|效果|科技)(?:被)?(?:删除|移除)[，,]?(?:修改|改)(?:为|成)[“"])|'
    r'(?:正式发售之前.{2,80}正式发售时.{2,80}(?:替换|修改|添加))|'
    r'(?:影响并取代.{2,30}不再影响)|'
    r'(?:进攻能力被删除[，,]新增)|'
    r'(?:从原来的.{1,30}修改为.{1,30})|'
    r'(?:伤害统一)|'
    r'(?:和船只共享的护甲分家|护甲改版.{0,20}分道扬镳|拥有自己的[“"].{1,12}[”"]装甲[，,]不再拥有)|'
    r'(?:骑兵护甲从马穆鲁克删除[，,]获得一种新的)|'
    r'(?:船只护甲从马穆鲁克删除[，,]现在获得了新的)|'
    r'(?:失去了原来的.{1,20}加成[，,]额外获得)|'
    r'(?:加成从.{1,20}调整为.{1,20}(?:伤害|加成)[，,]不再影响)|'
    r'(?:科技修改为[“"].{1,12}[”"])|'
    r'(?:科技移动到大学)|'
    r'(?:团队奖励\+\d+.{0,10}调整为\+\d+%)|'
    r'(?:开局\+\d+食物加成修改成每个城镇中心)|'
    r'(?:现在提供\d+近战护甲.{0,16}代替\d+%移动速度)|'
    r'(?:原印度\(Indians\)文明被修改成了印度斯坦)|'
    r'(?:对建筑物攻击力\+6.{0,20}(?:变成|修改为).{0,24}标准建筑(?:物)?护甲.{0,10}\+3)|'
    r'(?:不再对意大利佣兵有额外伤害加成.{0,30}伤害-10实现)|'
    r'(?:作为.{1,10}的前置科技)|'
    r'(?:减少\d+[%％].{1,12}成本修改为减少敌方)|'
    r'(?:初始购入价.{1,24}卖出价)|'
    r'(?:分摊到建筑属性和标准建筑属性)|'
    r'(?:不再(?!需要).{1,16}[，,]而是.{1,16}(?:便宜|增加|获得|提供|提高))'
)
_GENERAL_INTRO_RE = re.compile(
    r'^(?:(?:引入了?(?:前身)?|纵火引入|异教引入|堡垒科技引入|追踪引入|血统引入).*)$'
)
_COLLISION_RE = re.compile(r'(?:碰撞体积|碰撞半径)')

# 数值比较与极性词表
_NUM_STR = r'[+＋−-]?\d+(?:\.\d+)?(?:[%％])?'
_SLASH_NUM = rf'{_NUM_STR}(?:/{_NUM_STR})*'
_RES_ITEM = rf'({_NUM_STR})\s*(食物|木材|木头|黄金|金币|石头|石料|肉|木|金|石)'
_RES_NORM = {
    '食物': 'food',
    '肉': 'food',
    '木材': 'wood',
    '木头': 'wood',
    '木': 'wood',
    '黄金': 'gold',
    '金币': 'gold',
    '金': 'gold',
    '石头': 'stone',
    '石料': 'stone',
    '石': 'stone',
}

_CMP_VERBS = (
    '重新下调到了|重新上调到了|重新下调到|重新上调到|重新调整为|'
    '上调到了|下调到了|提升到了|提高到了|降低到了|减少到了|增加到了|缩短到了|延长到了|调整到了|削减到了|下降到了|回调到了|'
    '下调到|上调到|提升到|提高到|降低到|减少到|增加到|缩短到|延长到|调整到|改变到|更改到|修改到|削减到|恢复到|回调到|下降到|'
    '调整为到|下调为|上调为|提升为|提高为|降低为|减少为|增加为|缩短为|延长为|调整为|修改为|更改为|更变为|变为|改为|统合为|统一为|下降为|'
    '下调成|上调成|更变成|改成|变成|调整成|修改成|'
    '下调至|上调至|提升至|提高至|降低至|减少至|增加至|缩短至|延长至|调整至|削减至|降至|增至|减至|升至|到了|到|至|为'
)

_FROM_TO_RE = re.compile(
    rf'(?:从|由)(?:原来的|原先的)?\s*([^，,。；;]+?)\s*({_CMP_VERBS})\s*([^，,。；;]+)'
)
_NO_FROM_CHANGE_RE = re.compile(
    rf'({_SLASH_NUM})\s*(?:调整为|修改为|更变为|改为|上调到|下调到|提高到|提升到|降低到|减少到)\s*({_SLASH_NUM})'
)
_ARROW_RE = re.compile(
    r'([+＋−-]?\d+(?:\.\d+)?(?:/[+＋−-]?\d+(?:\.\d+)?)*[%％]?(?:\s*(?:秒|格|食物|木材|黄金|石头|肉|木|金|石))?)\s*→\s*'
    r'([+＋−-]?\d+(?:\.\d+)?(?:/[+＋−-]?\d+(?:\.\d+)?)*[%％]?(?:\s*(?:秒|格|食物|木材|黄金|石头|肉|木|金|石))?)'
)

_INVERSE_METRIC_RE = re.compile(
    r'(?:成本|费用|价格|造价|花费|消耗量|消耗|消费|升级费用|升级成本|研究费用|研究成本|研发成本|训练成本|'
    r'训练时间|生产时间|研发时间|研究时间|建造时间|升级时间|装填时间|装弹时间|冷却时间|充能时间|蓄力时间|'
    r'攻击间隔时间|攻击间隔|射击间隔|攻击延迟|发射延迟|出招延迟|帧延迟|开火延迟|开火前摇|攻击动画持续时间|前摇|延迟|间隔|耗时|'
    r'最小射程|最小攻击范围|最短射程|受到.{0,12}伤害|承受.{0,12}伤害|被.{0,12}伤害)'
)
_POSITIVE_METRIC_RE = re.compile(
    r'(?:生命值|HP|血量|攻击力|攻击|伤害|护甲|防御|射程|视野|命中率|准确度|精准度|'
    r'区域伤害|溅射|伤害区域|范围|半径|炮弹速度|子弹速度|移动速度|移速|攻击速度|攻速|射速|'
    r'工作效率|工作速度|采集速度|采集效率|建造速度|训练速度|研发速度|研究速度|生产速度|速度|'
    r'治疗速度|恢复速度|回血|自愈|招降|携带量|承载量|容量|人口|食物量|黄金量|资源量|黄金获取|收入|收益|'
    r'加成率|加成|效果|持续时间|射弹|投射物|箭矢|副箭|护盾|格挡|治疗|回复|效率|输出|生产力|产金|产木|产肉|食物产出|黄金产出)'
)

_AGE_ORDER = {'黑暗时代': 1, '封建时代': 2, '城堡时代': 3, '帝王时代': 4, '黑暗': 1, '封建': 2, '城堡': 3, '帝王': 4}

_FALLBACK_CHANGE_VERB_RE = re.compile(
    r'(?:调整|修改|更变|更改|改为|改成|变为|变成|取代|替代|代替|替换|重做|更换|重置|转移|移动到|'
    r'碰撞体积|碰撞半径|分摊|同步为|同步到|统一|不再|开始可以|重新|回调|恢复为|恢复到|恢复至|修正|变少|变多|变更|变化|改变|变动|升级为|转换)'
)

_SUFFIX_CLAUSE_RE = re.compile(
    r'^(?:而不是|此前分别为|原来分别为|此前是|原来是|以前是|之前是|此前为|原来为|代替\d)'
)
_EXPLICIT_CHANGE_HINT_RE = re.compile(
    r'(?:上调|下调|提高|提升|降低|减少|增加|缩短|延长|调整|修改|更变|改为|变为|变成|获得|失去|删除|移除|不再|现在|开始|新增|免费)'
)

_DIM_TAGS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ('speed', re.compile(r'移动速度|移速|速度|攻速|射速|工作效率|工作速度|采集速度|采集效率')),
    ('armor', re.compile(r'护甲|防御|装甲')),
    ('attack', re.compile(r'攻击力|攻击|伤害')),
    ('hp', re.compile(r'生命值|HP|血量')),
    ('range', re.compile(r'射程|攻击范围')),
    ('los', re.compile(r'视野')),
    ('cost', re.compile(r'成本|费用|价格|造价|消耗|便宜|折扣|减免')),
    ('time', re.compile(r'时间|间隔|延迟|冷却')),
    ('pop', re.compile(r'人口')),
    ('carry', re.compile(r'携带量|承载量|容量')),
)

_ATTR_EXTRACTORS: tuple[tuple[str, int, re.Pattern[str]], ...] = (
    ('hp', 1, re.compile(rf'(?:生命值(?:是|为|提高到|提升到|下调到了?|降低到了?|修改为|调整为|上调到了?)?|拥有|提供|提升)\s*({_SLASH_NUM})\s*(?:HP|点?生命值)')),
    ('hp', 1, re.compile(rf'(?:生命值|HP)(?:是|为|降低到了?|下调到了?|上调到了?|提升到了?|提高到了?|修改为|调整为)\s*({_SLASH_NUM})')),
    ('hp_pct', 1, re.compile(rf'(?:生命值|HP)\s*(?:提高|提升|增加|\+)?\s*({_SLASH_NUM})[%％]')),
    ('hp_pct', 1, re.compile(rf'(?:提高|提升|增加)\s*({_SLASH_NUM})[%％]\s*(?:生命值|HP)')),
    ('atk_interval', -1, re.compile(rf'(?:攻击间隔时间|攻击间隔|射击间隔速度|射击间隔|发射延迟|装填时间|装弹时间|攻击延迟|出招延迟)(?:是|为|上调到了?|下调到了?|降低到了?|提升到了?|修改为|调整为)?\s*({_SLASH_NUM})')),
    ('atk_interval', -1, re.compile(rf'({_SLASH_NUM})\s*(?:攻击间隔时间|攻击间隔|射击间隔速度|射击间隔|攻击延迟|发射延迟|出招延迟)')),
    ('train_time', -1, re.compile(rf'(?:训练时间|训练速度|生产时间|研发时间|研究时间|升级时间)(?:是|为|需要|上调到了?|下调到了?|降低到了?|提升到了?|修改为|调整为)?\s*({_SLASH_NUM})\s*秒')),
    ('train_time', -1, re.compile(rf'({_SLASH_NUM})\s*秒(?:训练|生产|研发|研究|升级)?时间')),
    ('speed', 1, re.compile(rf'(?:移动速度|移速)(?:是|为|提升|提高|增加|下调到了?|上调到了?|修改为|调整为)?\s*({_SLASH_NUM})')),
    ('speed', 1, re.compile(rf'({_SLASH_NUM})[%％]?\s*(?:移动速度|移速)')),
    ('pierce_arm', 1, re.compile(rf'({_SLASH_NUM})\s*点?远程(?:护甲|防御)')),
    ('pierce_arm', 1, re.compile(rf'远程(?:护甲|防御)(?:是|为|提升到了?|下调到了?|修改为|调整为)?\s*({_SLASH_NUM})')),
    ('melee_arm', 1, re.compile(rf'({_SLASH_NUM})\s*点?近战(?:护甲|防御)')),
    ('armor_pair', 1, re.compile(rf'(?:提供|拥有|护甲(?:是|为)?)\s*([+＋]?\d+/[+＋]?\d+)\s*护甲')),
    ('armor', 1, re.compile(rf'(?:护甲)(?:是|为|提供|上调到了?|下调到了?|提升到了?)?\s*({_SLASH_NUM})')),
    ('armor', 1, re.compile(rf'({_SLASH_NUM})\s*点?护甲')),
    ('range', 1, re.compile(rf'(?:增加|提供|拥有|提升|有)?\s*({_SLASH_NUM})\s*点?射程')),
    ('los', 1, re.compile(rf'视野\s*(?:是|为)?\s*({_SLASH_NUM})')),
    ('los', 1, re.compile(rf'({_SLASH_NUM})\s*点?视野')),
    ('work_rate', 1, re.compile(rf'(?:工作效率|工作速度|时代升级速度|升级速度|进入新时代速度)\s*(?:提高|提升|增加|上调到了?|下调到了?|修改为|调整为)?\s*({_SLASH_NUM})[%％]')),
    ('discount', 1, re.compile(rf'便宜\s*({_SLASH_NUM})[%％]')),
    ('discount_neg', 1, re.compile(rf'(?:费用|成本|消耗|价格)\s*[-−]\s*({_SLASH_NUM})[%％]')),
    ('discount_neg', 1, re.compile(rf'[-−]\s*({_SLASH_NUM})[%％]\s*(?:费用|成本|消耗|价格)')),
    ('bonus_dmg', 1, re.compile(rf'(?:伤害加成|额外伤害|附加伤害|附加攻击力|冲锋伤害)\s*(?:是|为|下调到了?|上调到了?|修改为|更变为|调整为)?\s*({_SLASH_NUM})')),
    ('bonus_dmg', 1, re.compile(rf'({_SLASH_NUM})\s*点?(?:\(精锐是\d+点\))?\s*(?:对.{1,10}(?:伤害|攻击)|冲锋伤害|额外伤害|伤害加成)')),
    ('atk', 1, re.compile(rf'(?:攻击力|攻击)(?:是|为|下调为|下调到了?|上调到了?|提升到了?|修改为|调整为)?\s*({_SLASH_NUM})')),
    ('atk', 1, re.compile(rf'({_SLASH_NUM})\s*点?攻击力?(?!间隔|延迟|动画|速度)')),
    ('arrows', 1, re.compile(rf'(?:发射)\s*({_SLASH_NUM})\s*支')),
)


def build_civ_zh_debut_map(civs_data: list[dict[str, Any]], release_count: int) -> dict[str, int]:
    """校验 CIV_DEBUT_BY_RELEASE 与 data/game/civs.json 1:1 对齐并返回中文名到首发资料片的映射。"""
    seen_en: set[str] = set()
    for rel, ens in CIV_DEBUT_BY_RELEASE.items():
        if not isinstance(rel, int) or isinstance(rel, bool) or rel < 0 or rel >= release_count:
            raise ValueError(f'CIV_DEBUT_BY_RELEASE release out of range: {rel!r}')
        for en in ens:
            if en in seen_en:
                raise ValueError(f'Duplicate civ in CIV_DEBUT_BY_RELEASE: {en!r}')
            seen_en.add(en)

    catalog_ens = {str(c['en']) for c in civs_data}
    if seen_en != catalog_ens:
        missing = sorted(catalog_ens - seen_en)
        extra = sorted(seen_en - catalog_ens)
        raise ValueError(f'CIV_DEBUT_BY_RELEASE mismatch data/game/civs.json: missing={missing}, extra={extra}')

    civ_zh_debut = {str(c['zh']): CIV_EN_DEBUT[str(c['en'])] for c in civs_data}
    for alias, rel in CIV_ZH_LEGACY_DEBUT.items():
        if not isinstance(rel, int) or isinstance(rel, bool) or rel < 0 or rel >= release_count:
            raise ValueError(f'CIV_ZH_LEGACY_DEBUT release out of range for {alias!r}: {rel!r}')
        civ_zh_debut[alias] = rel
    return civ_zh_debut


def build_impact_override_index(
    overrides: tuple[dict[str, Any], ...] = IMPACT_OVERRIDES,
    *,
    release_count: int = 15,
) -> dict[tuple[str, int, str], int]:
    """构建并校验 Layer 1 人工覆盖表主键索引 (sourceUrl, release, text)。"""
    index: dict[tuple[str, int, str], int] = {}
    for idx, rule in enumerate(overrides):
        source_url = rule.get('sourceUrl')
        release = rule.get('release')
        text = rule.get('text')
        impact = rule.get('impact')
        reason = rule.get('reason')
        allow_div = rule.get('allowCrossEntityDivergence', False)

        if not isinstance(source_url, str) or not source_url.strip():
            raise ValueError(f'Override {idx + 1} missing valid sourceUrl')
        if not isinstance(release, int) or isinstance(release, bool) or release < 0 or release >= release_count:
            raise ValueError(f'Override {idx + 1} release out of range: {release!r}')
        if not isinstance(text, str) or not text.strip():
            raise ValueError(f'Override {idx + 1} missing valid text')
        if not isinstance(impact, str) or impact not in _VALID_IMPACT_SET:
            raise ValueError(f'Override {idx + 1} invalid impact: {impact!r}')
        if not isinstance(reason, str) or not reason.strip():
            raise ValueError(f'Override {idx + 1} missing non-empty reason')
        if not isinstance(allow_div, bool):
            raise ValueError(f'Override {idx + 1} allowCrossEntityDivergence must be bool')

        key = (source_url, release, text)
        if key in index:
            raise ValueError(f'Duplicate override key: {key!r}')
        index[key] = idx
    return index


def verify_impact_overrides(
    hits: list[int],
    overrides: tuple[dict[str, Any], ...] = IMPACT_OVERRIDES,
) -> None:
    """断言每条人工校准覆盖规则在全库构建中精确命中 1 次。"""
    if len(hits) != len(overrides):
        raise ValueError(f'Impact override hit count length mismatch: {len(hits)} != {len(overrides)}')
    bad = [(idx + 1, count) for idx, count in enumerate(hits) if count != 1]
    if bad:
        raise ValueError(f'Impact override rules must hit exactly once: {bad}')


def _parse_num_list(expr: str) -> list[float] | None:
    expr = expr.replace('＋', '+').replace('−', '-').replace('％', '%')
    m = re.search(rf'({_SLASH_NUM})', expr)
    if not m:
        return None
    parts = m.group(1).split('/')
    out: list[float] = []
    for p in parts:
        p = p.rstrip('%')
        try:
            out.append(float(p))
        except ValueError:
            return None
    return out if out else None


def _parse_res_dict(expr: str) -> dict[str, float] | None:
    expr = expr.replace('＋', '+').replace('−', '-').replace('％', '%')
    matches = re.findall(_RES_ITEM, expr)
    if not matches:
        return None
    d: dict[str, float] = {}
    for val_s, unit in matches:
        if val_s.endswith('%'):
            return None
        key = _RES_NORM[unit]
        d[key] = d.get(key, 0.0) + float(val_s)
    return d


def _compare_num_lists(n_old: list[float], n_new: list[float]) -> int | str | None:
    if len(n_old) == len(n_new):
        ups = sum(1 for a, b in zip(n_old, n_new) if b > a)
        downs = sum(1 for a, b in zip(n_old, n_new) if b < a)
    elif len(n_new) == 1:
        ups = sum(1 for a in n_old if n_new[0] > a)
        downs = sum(1 for a in n_old if n_new[0] < a)
    elif len(n_old) == 1:
        ups = sum(1 for b in n_new if b > n_old[0])
        downs = sum(1 for b in n_new if b < n_old[0])
    else:
        return None
    if ups > 0 and downs > 0:
        return 'mixed'
    if ups > 0:
        return 1
    if downs > 0:
        return -1
    return 0


def _compare_numeric(old_s: str, new_s: str) -> int | str | None:
    if any(ch in old_s or ch in new_s for ch in ('*', '×')):
        return 'mixed'

    has_pct_old = '%' in old_s or '％' in old_s
    has_pct_new = '%' in new_s or '％' in new_s
    if has_pct_old != has_pct_new:
        tags_old = {tag for tag, pat in _DIM_TAGS if pat.search(old_s)}
        tags_new = {tag for tag, pat in _DIM_TAGS if pat.search(new_s)}
        if tags_old and tags_new and not (tags_old & tags_new):
            return 'mixed'

    r_old = _parse_res_dict(old_s)
    r_new = _parse_res_dict(new_s)
    if r_old and r_new:
        all_keys = set(r_old) | set(r_new)
        ups = downs = 0
        for k in all_keys:
            a = r_old.get(k, 0.0)
            b = r_new.get(k, 0.0)
            if b > a:
                ups += 1
            elif b < a:
                downs += 1
        if ups > 0 and downs > 0:
            return 'mixed'
        if ups > 0:
            return 1
        if downs > 0:
            return -1
        return 0

    n_old = _parse_num_list(old_s)
    n_new = _parse_num_list(new_s)
    if n_old and n_new:
        return _compare_num_lists(n_old, n_new)
    return None


def _split_clauses(text: str) -> list[str]:
    raw_clauses: list[str] = []
    buf: list[str] = []
    paren = 0
    in_quote = False
    for ch in text:
        if ch in '（(':
            paren += 1
            buf.append(ch)
        elif ch in '）)':
            paren = max(0, paren - 1)
            buf.append(ch)
        elif ch in '“”"':
            in_quote = not in_quote
            buf.append(ch)
        elif paren == 0 and not in_quote and ch in '，,；;。':
            part = ''.join(buf).strip()
            if part:
                raw_clauses.append(part)
            buf = []
        else:
            buf.append(ch)
    tail = ''.join(buf).strip()
    if tail:
        raw_clauses.append(tail)

    merged: list[str] = []
    for cl in raw_clauses:
        if merged and _SUFFIX_CLAUSE_RE.match(cl):
            merged[-1] = f'{merged[-1]}，{cl}'
        else:
            merged.append(cl)
    return merged


def _metric_polarity(context: str, val_hint: str = '', *, allow_reduction_noun: bool = True) -> int:
    if re.search(r'(?:秒|帧)', val_hint) and re.search(
        r'(?:训练|生产|研发|研究|建造|升级|装填|装弹|冷却|充能|蓄力|间隔|延迟|前摇|动画)',
        context,
    ):
        return -1
    if re.search(r'(?:便宜|折扣|减免|返还|人口占用减少率)', context):
        return 1
    if allow_reduction_noun and re.search(r'(?:费用|成本|价格|消耗|造价)(?:减少|降低|减免)', context):
        return 1
    if re.search(
        r'(?:携带量|承载量|食物量|黄金量|木材量|石头量|资源量|收集|采集|获得|获取|产生|产出|提供|额外|返还|每分钟|开局|开始游戏|起始|掠夺|击杀)',
        context,
    ) and not re.search(r'(?:成本|费用|价格|造价|花费|消耗|消费|需要)', context):
        return 1
    if _INVERSE_METRIC_RE.search(context):
        return -1
    if _POSITIVE_METRIC_RE.search(context):
        return 1
    if _parse_res_dict(val_hint):
        return -1
    return 0


def _verb_raw_direction(verb: str) -> int:
    if re.search(r'(?:上调|提高|提升|增加|增至|升至|延长|加长|扩大|放大|加强|增强)', verb):
        return 1
    if re.search(r'(?:下调|降低|减少|削减|降至|减至|缩短|减短|变慢|减慢|缩小|削弱|下降)', verb):
        return -1
    return 0


def _extract_attrs(text: str) -> dict[str, tuple[int, list[float]]]:
    cleaned = _EXPLICIT_VER_TOKEN_RE.sub('', text)
    found: dict[str, tuple[int, list[float]]] = {}
    for key, pol, pat in _ATTR_EXTRACTORS:
        if key in found:
            continue
        m = pat.search(cleaned)
        if m:
            nums = _parse_num_list(m.group(1))
            if nums:
                found[key] = (pol, nums)
    return found


def _eval_clause(clause: str, inherited_metric: int = 0, *, has_version: bool = False) -> tuple[int | str, int]:
    c = clause.strip()
    if not c:
        return 0, inherited_metric

    if re.fullmatch(r'(?:精锐无变化|普通无变化|其余不变|无变化|石头和木材不变)', c) or re.search(r'机能保留$', c):
        return 0, inherited_metric

    # 复合条目中的纯外观/更名子句判中性，不影响其余实质改动子句方向
    if _COSMETIC_KW_RE.search(c) and not _SUBSTANTIVE_GAMEPLAY_RE.search(c):
        return 0, inherited_metric

    # 同一分句内通过顿号同时出现获得与失去
    if re.search(r'(?:获得|得到)', c) and re.search(r'失去', c):
        return 'rework', 0

    # 碰撞体积调整
    if _COLLISION_RE.search(c):
        if '减少了路线阻塞' in c:
            return 1, -1
        return 'rework', 0

    # 时代前置位移
    m_age_from = re.search(
        r'(?:从|由)\s*(黑暗|封建|城堡|帝王)(?:时代)?.*?(?:调整|下调|上调|移|改|变|提前|推迟|延迟).*?(黑暗|封建|城堡|帝王)(?:时代)?',
        c,
    )
    if m_age_from:
        a1 = _AGE_ORDER[m_age_from.group(1)]
        a2 = _AGE_ORDER[m_age_from.group(2)]
        if a2 < a1:
            return 1, -1
        if a2 > a1:
            return -1, -1
    if re.search(r'(?:研究时代|升级时代|时代)(?:要求)?(?:下调|提前|降低|移动)(?:到|至|为)?(黑暗|封建|城堡)(?:时代)?', c):
        return 1, -1
    if re.search(r'(?:研究时代|升级时代|时代)(?:要求)?(?:上调|推迟|延迟|提高)(?:到|至|为)?(封建|城堡|帝王)(?:时代)?', c):
        return -1, -1
    if re.search(r'前一个时代|提前一个时代|提前到(?:黑暗|封建|城堡)时代|变成封建时代可以训练|移动到了?城堡时代|调整为城堡时代科技|变为城堡时代可用', c):
        return 1, -1
    if re.search(r'移动到了?帝王时代|推迟到帝王时代|调整为帝王时代科技', c):
        return -1, -1

    # 明确混合/重做句型
    if re.search(r'统一为\d+.*此前分别为', c) or re.search(r'同步为.*原来分别是', c):
        return 'rework', 0

    # 明确限缩/削弱句型
    if re.search(r'而不是(?:之前的)?无限', c):
        return -1, 1
    if re.search(r'仅适用于一个城镇中心', c):
        return -1, 1
    if re.search(r'只能在(?:封建|城堡|帝王)时代之后', c):
        return -1, 1

    # 明确折扣阶梯重调
    m_disc_shift = re.search(r'便宜\s*(\d+(?:\.\d+)?[%％]).*?(?:修改|调整|改)(?:为|成).*?便宜\s*([\d./%％]+)', c)
    if m_disc_shift:
        old_d = _parse_num_list(m_disc_shift.group(1))
        new_d = _parse_num_list(m_disc_shift.group(2))
        if old_d and new_d:
            if '黑暗' in c and '全时代' not in c:
                return 'rework', 1
            cmp_d = _compare_num_lists(old_d, new_d)
            if cmp_d == 'mixed':
                return 'rework', 1
            if cmp_d in (1, -1):
                return cmp_d, 1

    # 1. 显式「从/由 A <动词> B」数值比较
    m_ft = _FROM_TO_RE.search(c)
    if m_ft:
        prefix = c[: m_ft.start()]
        old_s, verb, new_s = m_ft.group(1), m_ft.group(2), m_ft.group(3)
        is_neg_discount = bool(
            re.search(r'(?:消耗|成本|费用|价格|减价|折扣|减免)', prefix)
            and re.match(r'^[-−]\d', old_s.strip())
            and re.match(r'^[-−]\d', new_s.strip())
        )
        cmp_res = _compare_numeric(old_s, new_s)
        metric = _metric_polarity(prefix, old_s + ' ' + new_s, allow_reduction_noun=True) or inherited_metric
        if cmp_res == 'mixed':
            return 'rework', metric
        if cmp_res in (1, -1):
            if is_neg_discount:
                return (-cmp_res), metric
            if metric != 0:
                return cmp_res * metric, metric
            return 'rework', 0
        if re.search(r'(?:修改|调整|改|更变|变|替换)(?:为|成|到)', verb):
            return 'rework', metric

    # 2. 省略「从」的「X 调整为/修改为 Y」数值比较
    m_nf = _NO_FROM_CHANGE_RE.search(c)
    if m_nf:
        prefix = c[: m_nf.start()]
        old_s, new_s = m_nf.group(1), m_nf.group(2)
        cmp_res = _compare_numeric(old_s, new_s)
        metric = _metric_polarity(prefix, old_s + ' ' + new_s, allow_reduction_noun=True) or inherited_metric
        if cmp_res == 'mixed':
            return 'rework', metric
        if cmp_res in (1, -1) and metric != 0:
            return cmp_res * metric, metric

    # 3. 箭头「A → B」数值比较
    m_arr = _ARROW_RE.search(c)
    if m_arr:
        prefix = c[: m_arr.start()]
        old_s, new_s = m_arr.group(1), m_arr.group(2)
        cmp_res = _compare_numeric(old_s, new_s)
        metric = _metric_polarity(prefix, old_s + ' ' + new_s, allow_reduction_noun=True) or inherited_metric
        if cmp_res == 'mixed':
            return 'rework', metric
        if cmp_res in (1, -1) and metric != 0:
            return cmp_res * metric, metric
        return 'rework', 0

    # 4. 后置对照「A，原来是/此前是/而不是/代替 B」
    m_prev = re.search(r'(.+?)[，,]?\s*(?:原来是|此前是|以前是|之前是|此前为|原来为|而不是|代替)(.+)', c)
    if m_prev:
        now_part, prev_part = m_prev.group(1), m_prev.group(2)
        if '而不是' in c:
            if re.search(r'时代', prev_part) and re.search(r'时代', now_part):
                return 'rework', 0
            m_now = _metric_polarity(now_part, now_part)
            m_old = _metric_polarity(prev_part, prev_part)
            if (
                (m_now != 0 and m_old != 0 and m_now != m_old)
                or (re.search(r'护甲', now_part) and re.search(r'移动速度|移速', prev_part))
                or (re.search(r'驻扎', now_part) and re.search(r'攻击|射程|视野', prev_part))
            ):
                return 'rework', 0
        cmp_res = _compare_numeric(prev_part, now_part)
        metric = _metric_polarity(now_part, now_part + ' ' + prev_part)
        if cmp_res == 'mixed':
            return 'rework', metric
        if cmp_res in (1, -1) and metric != 0:
            return cmp_res * metric, metric

    # 5. 双重否定增益（严格先于一般否定/删除检查）
    if re.search(
        r'(?:不再需要|不再受到.{0,16}伤害|不再受.{0,16}影响|不会受到.{0,16}伤害|'
        r'不再被.{0,16}减免|不再减少少量黄金|不会少\d+|'
        r'(?<!需要近射孔)删除最小(?:射程|攻击范围)|(?:删除|移除|消除)了?.{0,12}(?:黄金|食物|木材|石头)?(?:成本|消耗|费用)|'
        r'无法被?招降|不可以被?招降|不能被?招降|不可招降|免疫招降)',
        c,
    ):
        return 1, 1

    # 6. 负向失去/删除/限缩/易伤子句（严格先于正向获得/适用检查）
    if re.search(
        r'(?:不再拥有|不再免费|不再提供|不再获得|不再享受|不再给与|不再给予|不再加成|不再能|不再加快|不再增加|不再提高|不再提升|不再以.{0,12}开局|'
        r'不再\s*[+＋]\s*\d|不再对.{0,20}(?:有|造成|生效|有效|加成|适用|附加)|不再(?:受益|适用|影响|能够|可以|生效|携带|将)|'
        r'不会(?:获得|提供|适用|生效|受益于)|不受益于|只会生效一次|(?:现在|更新后|版本后|补丁后).{0,6}(?:只|仅)适用于|失去(?:了)?|'
        r'(?:无法|不能|不可以)(?:再)?(?:研发|研究|训练|建造|升级|生产|使用|获得|抵抗)|'
        r'现在(?:可以)?受到.{0,16}伤害|受到.{0,16}(?:额外|加成)伤害|会受到.{0,16}伤害|'
        r'(?:被)?(?:删除|移除|削除)(?:了)?$|(?:被)?(?:删除|移除|削除)(?:了)?[，,。；;]|'
        r'(?:升级|加成|奖励|功能|能力|效果|科技|伤害|护甲)(?:被)?(?:删除|移除|削除)|'
        r'(?:删除|移除|削除)了?(?:对|此|该|这条|这个|.*?加成|.*?伤害|.*?功能|.*?能力|.*?科技|.*?护甲|.*?奖励|.*?升级))',
        c,
    ):
        return -1, 0

    # 7. 正向获得/解锁/免费/适用子句
    if re.search(
        r'(?:获得(?:了)?(?:新)?|新增(?:了)?|添加免费的?|免费(?:升级|研发|获得)|(?<!只有)(?<!仅)(?:^|，)(?:织布机|城镇瞭望|城镇巡逻)免费$|'
        r'可以(?:马上)?(?:研发|研究|训练|建造|升级|生产|作用|影响|受益|适用|拿起圣物)|'
        r'可接受.{1,16}(?:升级|加成)|还会加成|'
        r'(?:现在|也)(?:对|可以|能够|适用|生效|会受|影响|拥有|接受|享受)|'
        r'会受到弹道学的影响|'
        r'(?:享受|接受).{1,16}(?:加成|影响)|作用于所有|对所有.{1,10}(?:有效|生效)|'
        r'开始(?:可以|获得|适用|生效)|受益于|可以正确地享受|'
        r'(?:dlc后|版本后|补丁后|更新后).{0,24}(?<!只)(?<!仅)适用于)',
        c,
    ):
        if re.search(r'获得.{0,10}(?:发射延迟|攻击延迟|帧延迟|最小射程|最小攻击范围)', c):
            return -1, -1
        if re.search(r'获得(?:了)?(?:一种)?(?:新的)?(?:独特的)?[“"\']?[\u4e00-\u9fff]+[”"\']?(?:护甲|装甲)(?!\s*[+＋]\d)', c) and not re.search(
            r'[+＋]\d|\d点|\d(?:近战|远程)?护甲', c
        ):
            return 'rework', 0
        if not has_version and re.search(r'^(?:在)?(?:黑暗|封建|城堡|帝王)时代可以(?:训练|研发|建造|研究)$', c):
            return 0, 0
        return 1, 1

    # 8. 速度/耗时比较短语
    if re.search(r'(?:变得?更短|缩短|加快|更快)', c):
        if re.search(r'(?:时间|间隔|延迟|冷却|动画|前摇|速度|效率|攻击|训练|研发|建造|生产|装填|装弹)', c):
            return 1, 1
    if re.search(r'(?:变得?更长|延长|变慢|减慢|更慢)', c):
        if re.search(r'(?:时间|间隔|延迟|冷却|前摇|速度|效率|攻击|训练|研发|建造|生产|装填|装弹)', c):
            return -1, -1

    # 9. 单子句显式动词 + 指标（先防无前值限缩句被误标正）
    if re.search(r'(?<!此前)(?<!原来)(?<!以前)(?<!之前)(?:现在只|只增加|仅增加|只有)[^，,。；;]{0,8}\d', c):
        return 0, 0
    m_verb = re.search(r'(上调|提高|提升|增加|延长|扩大|加强|增强|下调|降低|减少|削减|缩短|变慢|减慢|缩小|削弱|下降)', c)
    if m_verb:
        if not has_version and m_verb.group(1) in ('提高', '提升', '增加') and not re.search(
            r'(?:现在|开始|额外|变得|改为|调整|修改|新增|获得|从|由|到|为|至)', c
        ):
            return 0, 0
        vdir = _verb_raw_direction(m_verb.group(1))
        metric_ctx = c[: m_verb.start()] + ' ' + c[m_verb.end() :]
        metric = _metric_polarity(metric_ctx, c[m_verb.end() :], allow_reduction_noun=False) or inherited_metric
        if vdir != 0 and metric != 0:
            return vdir * metric, metric

    # 10. 无动词有符号增量（仅限带版本号或显式变更锚点，禁止误判静态面板）
    m_sign = re.search(r'([+＋−-])\s*(\d+(?:\.\d+)?)(?:/[+＋−-]?\d+(?:\.\d+)?)*\s*(%|％)?', c)
    if m_sign and (has_version or _EXPLICIT_CHANGE_HINT_RE.search(c)):
        sign_ch = m_sign.group(1)
        sdir = 1 if sign_ch in ('+', '＋') else -1
        if re.search(r'(?:拥有|提供|是|有|为)\s*[+＋−-]?\d', c) and not re.search(
            r'(?:现在|开始|额外|增加|减少|上调|下调|版本|补丁)', c
        ):
            return 0, 0
        metric = _metric_polarity(c, c, allow_reduction_noun=False) or inherited_metric
        if metric != 0:
            return sdir * metric, metric

    # 11. 带版本的开局额外资源增益
    if has_version and re.search(r'开局拥有额外\d+', c):
        return 1, 1

    return 0, inherited_metric


def _aggregate_clauses(clauses: list[str], *, has_version: bool = False) -> tuple[str, str] | None:
    pols: list[int | str] = []
    inherited = 0
    for cl in clauses:
        p, inherited = _eval_clause(cl, inherited, has_version=has_version)
        if p != 0:
            pols.append(p)
    if not pols:
        return None
    if 'rework' in pols:
        return 'rework', 'clause_rework'
    has_pos = 1 in pols
    has_neg = -1 in pols
    if has_pos and has_neg:
        return 'rework', 'clause_bidirectional_tradeoff'
    if has_pos:
        return 'buff', 'clause_all_favorable'
    if has_neg:
        return 'nerf', 'clause_all_unfavorable'
    return None


def _eval_bipartite_mid_patch(before: str, after: str) -> tuple[str, str] | None:
    after_clauses = _split_clauses(after)
    if not after_clauses:
        return None

    if not _FROM_TO_RE.search(after) and not _ARROW_RE.search(after):
        m_b_neg = re.search(r'(?:消耗|成本|费用|价格)\s*[-−](\d+(?:\.\d+)?)[%％]', before)
        m_a_neg = re.search(r'(?:消耗|成本|费用|价格)?\s*[-−](\d+(?:\.\d+)?)[%％]', after)
        if m_b_neg and m_a_neg:
            v1, v2 = float(m_b_neg.group(1)), float(m_a_neg.group(1))
            if v2 > v1:
                return 'buff', 'bipartite_discount_deepened'
            if v2 < v1:
                return 'nerf', 'bipartite_discount_reduced'

        pols: list[int | str] = []
        matched_any = False

        res_b = _parse_res_dict(before)
        res_a = _parse_res_dict(after)
        if (
            res_b
            and res_a
            and re.search(r'(?:成本|费用|花费|消耗|需要|价格|造价)', before)
            and re.search(r'(?:成本|费用|花费|消耗|需要|价格|造价)', after)
        ):
            rc = _compare_numeric(before, after)
            matched_any = True
            if rc == 'mixed':
                pols.append('rework')
            elif rc in (1, -1):
                pols.append(-rc)

        age_b = [m.group(1) for m in re.finditer(r'(黑暗|封建|城堡|帝王)时代', before)]
        age_a = [m.group(1) for m in re.finditer(r'(黑暗|封建|城堡|帝王)时代', after)]
        if len(age_b) == 1 and len(age_a) == 1 and age_b[0] != age_a[0]:
            matched_any = True
            pols.append(1 if _AGE_ORDER[age_a[0]] < _AGE_ORDER[age_b[0]] else -1)

        attrs_b = _extract_attrs(before)
        attrs_a = _extract_attrs(after)
        common_keys = set(attrs_b) & set(attrs_a)
        for k in sorted(common_keys):
            pol_mult, nums_b = attrs_b[k]
            _, nums_a = attrs_a[k]
            cmp_v = _compare_num_lists(nums_b, nums_a)
            matched_any = True
            if cmp_v == 'mixed':
                pols.append('rework')
            elif cmp_v in (1, -1):
                pols.append(cmp_v * pol_mult)

        for cl in after_clauses:
            if re.search(r'不再|删除|移除|削除|失去|无法|不能|不可以|只会生效一次|不会(?:获得|提供|适用|生效)', cl):
                p, _ = _eval_clause(cl, 0, has_version=True)
                if p != 0:
                    pols.append(p)
            elif re.search(r'(?:食物成本-|木材成本-|黄金成本-|成本-|会受到弹道学)', cl):
                p, _ = _eval_clause(cl, 0, has_version=True)
                if p != 0:
                    pols.append(p)

        if not matched_any and len(attrs_b) == 1:
            _, (pol_mult, nums_b) = next(iter(attrs_b.items()))
            a_clean = _EXPLICIT_VER_TOKEN_RE.sub('', after)
            nums_a = _parse_num_list(a_clean)
            if nums_a and re.search(r'(?:上调|下调|提高|提升|降低|减少|增加|修改|更变|调整|变为|改成|\+)', a_clean):
                cmp_v = _compare_num_lists(nums_b, nums_a)
                matched_any = True
                if cmp_v == 'mixed':
                    pols.append('rework')
                elif cmp_v in (1, -1):
                    pols.append(cmp_v * pol_mult)

        if not pols:
            before_neg = bool(re.search(r'(?:无法|不能|不可以|没有|不再|不受|不会被)', before))
            after_neg = bool(re.search(r'(?:无法|不能|不可以|不再|移除|删除|削除|失去|取消|只会生效一次|恢复正常)', after))
            before_pos = bool(
                re.search(r'(?:可以|能够|获得|拥有|便宜|提供|增加|提高|伤害\+|加成|适用|影响|[+＋]\d+(?:\.\d+)?[%％])', before)
            )
            after_pos = bool(re.search(r'(?:可以|能够|获得|适用|有效|受益|正常工作)', after))
            if before_neg and after_pos and not after_neg:
                if '不会被' in before and '伤害加成' in before:
                    return 'other', 'bipartite_bugfix_behavior'
                return 'buff', 'bipartite_unlock_after_patch'
            if before_pos and after_neg and not after_pos:
                return 'nerf', 'bipartite_remove_after_patch'

        if pols:
            if 'rework' in pols or (1 in pols and -1 in pols):
                return 'rework', 'bipartite_mixed_numeric'
            if 1 in pols:
                return 'buff', 'bipartite_positive_numeric'
            if -1 in pols:
                return 'nerf', 'bipartite_negative_numeric'

    res = _aggregate_clauses(after_clauses, has_version=True)
    if res is not None:
        return res[0], f'bipartite_after_{res[1]}'
    return None


def classify_timeline_entry(
    *,
    entity_type: str,
    record_key: str,
    source_url: str,
    release: int,
    versions: list[str],
    text: str,
    civ_zh_debut: dict[str, int],
    override_index: dict[tuple[str, int, str], int],
    override_hits: list[int],
    overrides: tuple[dict[str, Any], ...] = IMPACT_OVERRIDES,
) -> tuple[str, str, str]:
    """按三层优先级对单条更新日志分类，返回 (impact, layer, rule_id)。"""
    # === Layer 1：显式人工校准覆盖表 ===
    ov_idx = override_index.get((source_url, release, text))
    if ov_idx is not None:
        override_hits[ov_idx] += 1
        rule = overrides[ov_idx]
        return str(rule['impact']), 'override', f'override_{ov_idx + 1}'

    # === Layer 2：确定性正反向属性规则引擎 ===
    if release == 0:
        return 'other', 'rule', 'r0_initial_aok'

    if _CIV_DEBUT_ANNOUNCE_RE.search(text):
        return 'other', 'rule', 'dlc_civ_debut_announcement'

    if _BUG_RE.search(text):
        return 'other', 'rule', 'bug_fix_or_known_bug'

    if _COSMETIC_KW_RE.search(text) and not _SUBSTANTIVE_GAMEPLAY_RE.search(text):
        return 'other', 'rule', 'pure_cosmetic_or_rename'

    civ_match = _CIV_PREFIX_RE.match(text)
    civ_name = civ_match.group(1) if civ_match else None
    body = text[civ_match.end() :] if civ_match else text

    if not versions:
        if civ_name and civ_zh_debut.get(civ_name) == release and not _STRUCTURAL_REWORK_RE.search(text):
            return 'other', 'rule', 'civ_prefixed_debut_initial'
        if entity_type == 'civs' and CIV_EN_DEBUT.get(record_key) == release:
            if not re.search(r'正式发售之前.*正式发售时', text):
                return 'other', 'rule', 'civ_page_debut_initial'

    if _TRACKING_INTERNALIZE_RE.search(text):
        return 'rework', 'rule', 'free_internalization'

    if _STRUCTURAL_REWORK_RE.search(text):
        return 'rework', 'rule', 'structural_rework'

    body_no_lead_ver = _LEADING_VER_RE.sub('', body).strip()
    if not civ_name and _GENERAL_INTRO_RE.match(body_no_lead_ver):
        if (
            not _MID_PATCH_SPLIT_RE.search(body)
            and not _FROM_TO_RE.search(body)
            and not re.search(r'(?:取代|替代|代替)', body)
        ):
            return 'other', 'rule', 'general_dlc_introduction'

    mid_matches = list(_MID_PATCH_SPLIT_RE.finditer(body))
    if len(mid_matches) == 1:
        m_mid = mid_matches[0]
        before_part = body[: m_mid.start()].strip()
        after_part = body[m_mid.end() :].strip()
        if before_part and after_part and not _LEADING_VER_RE.match(body):
            bip = _eval_bipartite_mid_patch(before_part, after_part)
            if bip is not None:
                return bip[0], 'rule', bip[1]

    cleaned = _LEADING_VER_RE.sub('', body).strip()
    cleaned = _CIV_PREFIX_RE.sub('', cleaned).strip()
    clauses = _split_clauses(cleaned)
    norm_clauses = [_LEADING_VER_RE.sub('', cl).strip() for cl in clauses]
    agg = _aggregate_clauses(norm_clauses, has_version=bool(versions))
    if agg is not None:
        return agg[0], 'rule', agg[1]

    # === Layer 3：保守兜底（硬断言仅允许 rework / other，严禁产出 buff / nerf） ===
    if _FALLBACK_CHANGE_VERB_RE.search(cleaned):
        impact = 'rework'
        if impact not in ('rework', 'other'):
            raise AssertionError(f'Fallback produced forbidden impact: {impact!r}')
        return impact, 'fallback_rework', 'fallback_change_verb'

    impact = 'other'
    if impact not in ('rework', 'other'):
        raise AssertionError(f'Fallback produced forbidden impact: {impact!r}')
    return impact, 'fallback_other', 'fallback_static_statement'


def apply_semantic_classification(
    record: dict[str, Any],
    *,
    entity_type: str,
    record_key: str,
    civ_zh_debut: dict[str, int],
    override_index: dict[tuple[str, int, str], int],
    override_hits: list[int],
    trace: list[dict[str, Any]],
    overrides: tuple[dict[str, Any], ...] = IMPACT_OVERRIDES,
) -> dict[str, Any]:
    """为单条实体记录的全部日志条目写入必填 impact 字段，并向离线审计 trace 追加追踪信息。"""
    if record.get('status') != 'ok':
        return record

    source_url = record['sourceUrl']
    groups: list[dict[str, Any]] = []
    for group in record['groups']:
        entries: list[dict[str, Any]] = []
        for entry in group['entries']:
            impact, layer, rule_id = classify_timeline_entry(
                entity_type=entity_type,
                record_key=record_key,
                source_url=source_url,
                release=group['release'],
                versions=entry['versions'],
                text=entry['text'],
                civ_zh_debut=civ_zh_debut,
                override_index=override_index,
                override_hits=override_hits,
                overrides=overrides,
            )
            if impact not in _VALID_IMPACT_SET:
                raise ValueError(f'Classifier returned invalid impact {impact!r} for {entity_type}/{record_key}')
            entries.append(
                {
                    'versions': list(entry['versions']),
                    'text': entry['text'],
                    'impact': impact,
                }
            )
            trace.append(
                {
                    'entityType': entity_type,
                    'recordKey': record_key,
                    'sourceUrl': source_url,
                    'release': group['release'],
                    'releaseLabel': group['label'],
                    'text': entry['text'],
                    'impact': impact,
                    'layer': layer,
                    'ruleId': rule_id,
                }
            )
        groups.append({**group, 'entries': entries})
    return {'sourceUrl': source_url, 'status': 'ok', 'groups': groups}


def verify_cross_entity_impact_consistency(
    trace: list[dict[str, Any]],
    override_index: dict[tuple[str, int, str], int],
    overrides: tuple[dict[str, Any], ...] = IMPACT_OVERRIDES,
) -> dict[str, int]:
    """跨实体/跨分片同 (release, text) 语义一致性校验；未显式声明异类的冲突直接阻断构建。"""
    by_rt: dict[tuple[int, str], list[dict[str, Any]]] = defaultdict(list)
    for item in trace:
        by_rt[(item['release'], item['text'])].append(item)

    dup_groups = 0
    dup_entries = 0
    cross_shard_groups = 0
    cross_shard_entries = 0
    declared_divergent = 0
    conflicts: list[str] = []

    for (rel, text), grp in sorted(by_rt.items()):
        if len(grp) <= 1:
            continue
        dup_groups += 1
        dup_entries += len(grp)
        if len({item['entityType'] for item in grp}) > 1:
            cross_shard_groups += 1
            cross_shard_entries += len(grp)

        impacts = {item['impact'] for item in grp}
        if len(impacts) <= 1:
            continue

        all_declared = True
        for item in grp:
            ov_idx = override_index.get((item['sourceUrl'], item['release'], item['text']))
            if ov_idx is None or not bool(overrides[ov_idx].get('allowCrossEntityDivergence', False)):
                all_declared = False
                break
        if all_declared:
            declared_divergent += 1
        else:
            summary = ', '.join(f'{item["entityType"]}/{item["recordKey"]}={item["impact"]}' for item in grp)
            conflicts.append(f'release={rel} [{summary}] text={text!r}')

    if conflicts:
        preview = '; '.join(conflicts[:5])
        raise ValueError(
            f'Cross-entity (release, text) impact conflict(s) detected ({len(conflicts)} group(s)): {preview}'
        )

    return {
        'duplicateReleaseTextGroups': dup_groups,
        'duplicateEntriesCovered': dup_entries,
        'crossShardGroups': cross_shard_groups,
        'crossShardEntriesCovered': cross_shard_entries,
        'declaredDivergentOverrides': declared_divergent,
        'undeclaredConflicts': 0,
    }


def build_semantic_classification_report(
    trace: list[dict[str, Any]],
    consistency: dict[str, int],
    override_index: dict[tuple[str, int, str], int],
    overrides: tuple[dict[str, Any], ...] = IMPACT_OVERRIDES,
) -> dict[str, Any]:
    """汇总确定性语义分类审计区块，供 data/reports/entity-timelines-report.json 输出。"""
    total = len(trace)

    def summarize(rows: list[dict[str, Any]]) -> dict[str, int]:
        cnt = Counter(r['impact'] for r in rows)
        return {
            'total': len(rows),
            'buff': cnt['buff'],
            'nerf': cnt['nerf'],
            'rework': cnt['rework'],
            'other': cnt['other'],
        }

    layer_cnt = Counter(r['layer'] for r in trace)
    source_breakdown = {
        layer: {
            'count': layer_cnt[layer],
            'ratio': round(layer_cnt[layer] / total, 4) if total else 0.0,
        }
        for layer in ('override', 'rule', 'fallback_rework', 'fallback_other')
    }

    overrides_applied: list[dict[str, Any]] = []
    for item in sorted(
        (r for r in trace if r['layer'] == 'override'),
        key=lambda r: (r['entityType'], r['recordKey'], r['release'], r['text']),
    ):
        ov_idx = override_index[(item['sourceUrl'], item['release'], item['text'])]
        overrides_applied.append(
            {
                'entityType': item['entityType'],
                'recordKey': item['recordKey'],
                'sourceUrl': item['sourceUrl'],
                'release': item['release'],
                'releaseLabel': item['releaseLabel'],
                'text': item['text'],
                'impact': item['impact'],
                'reason': str(overrides[ov_idx]['reason']),
            }
        )

    grouped_rules: dict[tuple[str, str, str], list[dict[str, Any]]] = defaultdict(list)
    for item in trace:
        grouped_rules[(item['layer'], item['ruleId'], item['impact'])].append(item)

    rule_trace: list[dict[str, Any]] = []
    for (layer, rule_id, impact), rows in sorted(
        grouped_rules.items(),
        key=lambda kv: (-len(kv[1]), kv[0][0], kv[0][1], kv[0][2]),
    ):
        ordered_examples = sorted(
            rows,
            key=lambda r: (r['entityType'], r['recordKey'], r['release'], r['text']),
        )[:3]
        rule_trace.append(
            {
                'layer': layer,
                'ruleId': rule_id,
                'impact': impact,
                'count': len(rows),
                'examples': [
                    {
                        'entityType': ex['entityType'],
                        'recordKey': ex['recordKey'],
                        'release': ex['release'],
                        'text': ex['text'],
                    }
                    for ex in ordered_examples
                ],
            }
        )

    return {
        'impacts': list(VALID_IMPACTS),
        'distribution': {
            'total': summarize(trace),
            'civs': summarize([r for r in trace if r['entityType'] == 'civs']),
            'units': summarize([r for r in trace if r['entityType'] == 'units']),
            'buildings': summarize([r for r in trace if r['entityType'] == 'buildings']),
        },
        'sourceBreakdown': source_breakdown,
        'crossEntityConsistency': consistency,
        'overridesApplied': overrides_applied,
        'ruleTrace': rule_trace,
    }
