// 游戏静态数据：难度、密室主题（房间/热点）、知识包题库。
// 新增乐园游戏时，在这里加数据、在 room.js 加玩法模块即可，房间/大厅/同步层不用动。

export const DIFFICULTIES = {
  easy:   { id: 'easy',   name: '简单', mechanisms: 4, passwordDigits: 3, hints: 99, scoreMul: 1,   timeLimitSec: 0 },
  normal: { id: 'normal', name: '普通', mechanisms: 6, passwordDigits: 4, hints: 5,  scoreMul: 1.5, timeLimitSec: 0 },
  hard:   { id: 'hard',   name: '困难', mechanisms: 7, passwordDigits: 5, hints: 3,  scoreMul: 2,   timeLimitSec: 0 },
  hell:   { id: 'hell',   name: '地狱', mechanisms: 8, passwordDigits: 6, hints: 1,  scoreMul: 3,   timeLimitSec: 720 },
};

export const PLAYER_COLORS = ['#b5654d', '#7d8c74', '#6d8299', '#a98ba6', '#c19a4b', '#7a6a8a'];

export const QUICK_PHRASES = ['我找到线索了！', '这题我来！', '等一下，先想想', '密码快齐了', '好厉害！', '救命，我卡住了', '冲冲冲！', '别慌，慢慢来'];

// 热点：label 显示在场景上，text 是探索时的氛围描述。
// 具体是线索/道具/机关由服务器开局时按难度随机分配，text 只写氛围、不剧透结果。
export const THEMES = {
  'red-mansion': {
    id: 'red-mansion', name: '红嫁衣古宅', emoji: '🏮',
    intro: '新娘阿绣在婚礼前夜失踪，古宅大门从里面反锁。你们要在天亮前找出她留下的数字线索，打开后院古井旁的暗门。',
    items: ['铜钥匙', '红盖头', '银簪子', '旧婚书', '绣花鞋'],
    rooms: [
      { name: '宅门前院', image: 'assets/rooms/red-main-gate.webp', desc: '红灯笼还亮着，喜字贴了一半，地上散落着迎亲的鞭炮纸。', hotspots: [
        { label: '大红灯笼', x: 22, y: 30, text: '灯笼里的蜡烛刚熄不久，灯罩内侧有人用指甲划了记号。' },
        { label: '石狮子', x: 72, y: 62, text: '石狮子嘴里含着石球，底座缝隙里塞着一张被雨打湿的纸。' },
        { label: '迎亲花轿', x: 50, y: 55, text: '花轿帘子半掀，座位上只有一双绣花鞋，人却不见了。' } ] },
      { name: '阿绣的喜房', image: 'assets/rooms/red-wedding-room.webp', desc: '龙凤烛烧到一半，梳妆台上胭脂未合，铜镜蒙着一层雾气。', hotspots: [
        { label: '梳妆台', x: 30, y: 55, text: '抽屉夹层里压着阿绣的字条，字迹匆忙，像是匆匆写下的。' },
        { label: '龙凤烛', x: 62, y: 42, text: '烛泪凝成的形状很奇怪，烛台底部刻着小小的刻痕。' },
        { label: '嫁衣衣柜', x: 82, y: 50, text: '嫁衣整整齐齐挂着，衣襟里缝着一个小小的暗袋。' } ] },
      { name: '祠堂', image: 'assets/rooms/red-ancestral-hall.webp', desc: '牌位森森，长明灯幽幽，族谱摊开在供桌上，停在某一页。', hotspots: [
        { label: '供桌族谱', x: 48, y: 58, text: '族谱某一页被折了角，页边有人添了批注。' },
        { label: '长明灯', x: 24, y: 45, text: '灯油里漂着一小片纸，捞起来字迹还看得清。' },
        { label: '牌位之后', x: 74, y: 40, text: '最边上的牌位后面，墙砖有一块是松动的。' } ] },
      { name: '后院古井', image: 'assets/rooms/red-backyard-well.webp', desc: '月光洒在井台上，暗门就嵌在井边的老墙里，门上是数字锁。', hotspots: [
        { label: '古井井台', x: 40, y: 60, text: '井绳上系着一截红绳，绳结的打法像是在计数。' },
        { label: '老槐树', x: 76, y: 38, text: '树洞里藏着一个油纸包，包得严严实实。' },
        { label: '暗门门环', x: 58, y: 52, text: '门环上挂着阿绣的银铃，铃身内侧刻着字。' } ] },
    ],
  },
  hospital: {
    id: 'hospital', name: '午夜废弃医院', emoji: '🏥',
    intro: '废弃多年的医院午夜亮起了灯。你们被锁在里面，唯一的出口是后门的电子锁——密码散落在各个科室的记录里。',
    items: ['门禁卡', '听诊器', '旧病历夹', '手电筒', '护士帽'],
    rooms: [
      { name: '门诊走廊', image: 'assets/rooms/hospital-corridor.webp', desc: '轮椅停在走廊中间，墙上的科室牌歪歪斜斜，灯管一闪一闪。', hotspots: [
        { label: '科室指示牌', x: 30, y: 35, text: '指示牌背面用记号笔写了一串编号，像是值班表。' },
        { label: '旧轮椅', x: 62, y: 65, text: '轮椅坐垫下压着一张挂号单，日期是停业那天。' },
        { label: '墙上挂钟', x: 82, y: 28, text: '挂钟停在某个时刻，秒针还在轻轻抖动。' } ] },
      { name: '病案室', image: 'assets/rooms/hospital-records-room.webp', desc: '铁皮柜一排排立着，病历袋落满灰，只有一格是干净的。', hotspots: [
        { label: '病历铁皮柜', x: 35, y: 50, text: '抽屉标签的编号顺序被人动过，其中一格明显是新换的。' },
        { label: '登记簿', x: 60, y: 62, text: '登记簿最后一页写着一行字，又被划掉了大半。' },
        { label: '碎纸机', x: 84, y: 68, text: '碎纸机里卡着半张纸，边缘的字还拼得出来。' } ] },
      { name: '药房', image: 'assets/rooms/hospital-pharmacy.webp', desc: '药架上瓶瓶罐罐整齐排列，唯独一排药瓶的标签朝向不对。', hotspots: [
        { label: '药瓶货架', x: 38, y: 45, text: '几只药瓶的标签上，批号被人用笔圈了出来。' },
        { label: '取药窗口', x: 68, y: 50, text: '窗口玻璃上贴着一张处方笺，药名写得龙飞凤舞。' },
        { label: '冷藏柜', x: 86, y: 60, text: '冷藏柜早就断电了，柜门内侧贴着温度记录表。' } ] },
      { name: '手术室', image: 'assets/rooms/hospital-operating-room.webp', desc: '无影灯还亮着，手术台上器械摆得整整齐齐，像刚结束一台手术。', hotspots: [
        { label: '无影灯', x: 50, y: 30, text: '灯罩边缘贴着一张小标签，写着设备编号。' },
        { label: '器械托盘', x: 42, y: 62, text: '托盘里的器械数目对不上清单，少了一件、多了一张纸条。' },
        { label: '麻醉机', x: 78, y: 55, text: '麻醉机的记录纸还挂着，曲线在某一处陡然变化。' } ] },
      { name: '太平间', image: 'assets/rooms/hospital-morgue.webp', desc: '冷藏格一格格关着，只有一格的把手上系着红绳。气氛有点凉。', hotspots: [
        { label: '冷藏格编号牌', x: 36, y: 48, text: '编号牌的数字顺序里，藏着一个不属于这里的编号。' },
        { label: '值班记录台', x: 64, y: 64, text: '记录台抽屉里有一本交接班本，最后一页被撕走了。' },
        { label: '系红绳的格子', x: 82, y: 42, text: '红绳系得很紧，绳头压着一张折起的纸。' } ] },
      { name: '后门通道', image: 'assets/rooms/hospital-back-door.webp', desc: '后门就在眼前，电子锁的屏幕亮着，等待输入密码。', hotspots: [
        { label: '保安值班桌', x: 30, y: 60, text: '值班桌上摊着巡逻记录，时间一栏被人改过。' },
        { label: '墙上消防箱', x: 66, y: 45, text: '消防箱里没有灭火器，只有一把钥匙和一张卡片。' },
        { label: '电子锁旁的对讲机', x: 84, y: 52, text: '对讲机里传出滋滋声，频道数字停在一个奇怪的位置。' } ] },
    ],
  },
  tomb: {
    id: 'tomb', name: '神秘古墓', emoji: '🗿',
    intro: '探险队误入千年古墓，石门在身后落下。墓主留下的数字机关散布各室，集齐线索才能开启出口石门。',
    items: ['青铜钥匙', '夜明珠', '探险手记', '罗盘', '玉佩'],
    rooms: [
      { name: '墓道甬道', image: 'assets/rooms/tomb-passage.webp', desc: '壁画斑驳，火把的光在石壁上跳动，脚下是刻着纹路的青石板。', hotspots: [
        { label: '壁画', x: 28, y: 42, text: '壁画里的人物手指着某个方向，指尖下有小字。' },
        { label: '青石板', x: 55, y: 72, text: '一块石板比周围低了半寸，边缘有撬动的痕迹。' },
        { label: '火把架', x: 80, y: 40, text: '火把架底座刻着一圈符号，其中几个被磨得发亮。' } ] },
      { name: '主墓室', image: 'assets/rooms/tomb-sarcophagus.webp', desc: '石棺居中，长明灯千年未熄，棺盖上的浮雕栩栩如生。', hotspots: [
        { label: '石棺浮雕', x: 50, y: 55, text: '浮雕的星图里，有几颗星被刻得格外深。' },
        { label: '长明灯台', x: 24, y: 60, text: '灯台底座是空的，里面塞着一卷帛书。' },
        { label: '陪葬陶俑', x: 78, y: 58, text: '陶俑手里捧着的不是兵器，而是一块刻字的陶片。' } ] },
      { name: '机关室', image: 'assets/rooms/tomb-mechanism.webp', desc: '齿轮与锁链纵横交错，墙上是九宫格石盘，机关随时可能启动。', hotspots: [
        { label: '九宫格石盘', x: 42, y: 48, text: '石盘上的数字可以转动，盘面有长期摩挲的痕迹。' },
        { label: '青铜齿轮组', x: 70, y: 55, text: '齿轮的齿数各不相同，最大的一枚上刻着铭文。' },
        { label: '锁链绞盘', x: 86, y: 70, text: '绞盘的刻度停在某个位置，链条上系着布条。' } ] },
      { name: '藏宝室', image: 'assets/rooms/tomb-treasure.webp', desc: '金银器皿堆满石台，但探险队的规矩是：只带走线索，不动宝藏。', hotspots: [
        { label: '青铜鼎', x: 36, y: 58, text: '鼎腹内壁刻着铭文，记录着墓主生平的某个年份。' },
        { label: '玉器石台', x: 62, y: 62, text: '玉璧按大小排成一列，缺口处放着一张兽皮图。' },
        { label: '漆木箱', x: 84, y: 66, text: '木箱没有锁，里面是竹简和一枚印章。' } ] },
      { name: '祭坛', image: 'assets/rooms/tomb-altar.webp', desc: '祭坛上烛火摇曳，星图穹顶在头顶缓缓显现。', hotspots: [
        { label: '祭坛星图', x: 50, y: 35, text: '星图的连线指向出口，沿途标着数字。' },
        { label: '青铜香炉', x: 32, y: 62, text: '香灰里埋着一枚铜钱，钱文清晰可辨。' },
        { label: '石碑', x: 76, y: 55, text: '石碑上的祭文里，有几个字被朱砂点过。' } ] },
      { name: '出口石门', image: 'assets/rooms/tomb-exit.webp', desc: '巨大的石门挡住去路，门上的数字盘是唯一的开启方式。', hotspots: [
        { label: '石门数字盘', x: 52, y: 50, text: '数字盘可以逐位拨动，盘边刻着开门者的名字。' },
        { label: '门侧石兽', x: 24, y: 62, text: '石兽口中含着一颗石珠，珠面刻着小字。' },
        { label: '地面凹槽', x: 78, y: 74, text: '凹槽的形状和某件器物完全吻合，槽底有刻痕。' } ] },
    ],
  },
  'space-station': {
    id: 'space-station', name: '失控太空站', emoji: '🛰️',
    intro: '太空站主控系统离线，逃生舱的启动密码被拆散存放在各舱段。氧气充足，但你们想赶在下一次轨道阴影前离开。',
    items: ['权限手环', '维修扳手', '数据芯片', '应急口粮', '星图平板'],
    rooms: [
      { name: '实验室', image: 'assets/rooms/space-lab.webp', desc: '培养舱的指示灯规律闪烁，实验日志停在最后一页。', hotspots: [
        { label: '实验日志终端', x: 34, y: 52, text: '日志最后一行是站长留的备注，提到了密码的分存方式。' },
        { label: '培养舱', x: 64, y: 48, text: '培养舱编号牌下贴着一张手写便签。' },
        { label: '样品冷藏柜', x: 85, y: 58, text: '冷藏柜的温度曲线记录里，有一段人为标记。' } ] },
      { name: '生活舱', image: 'assets/rooms/space-dormitory.webp', desc: '宇航员的个人物品还漂浮在半空，照片墙上全是笑脸。', hotspots: [
        { label: '照片墙', x: 30, y: 40, text: '照片背面写着日期，其中一张的日期被圈了出来。' },
        { label: '储物柜', x: 58, y: 55, text: '没锁的储物柜里有一本纸质日记，夹着书签。' },
        { label: '舷窗', x: 84, y: 36, text: '舷窗边刻着一行小字，是上一批乘组留下的。' } ] },
      { name: '工程舱', image: 'assets/rooms/space-engineering.webp', desc: '管线纵横，维修面板半开着，工具整齐地磁吸在墙上。', hotspots: [
        { label: '维修面板', x: 40, y: 50, text: '面板内侧贴着管线图，图上有手写的编号。' },
        { label: '工具墙', x: 68, y: 45, text: '少了一把扳手，空位下压着一张工单。' },
        { label: '备用电源柜', x: 86, y: 62, text: '电源柜的电压表停在一个读数上，柜门有划痕标记。' } ] },
      { name: '逃生舱', image: 'assets/rooms/space-escape-pod.webp', desc: '逃生舱座椅排成一列，启动面板等待输入密码。', hotspots: [
        { label: '启动面板', x: 52, y: 48, text: '面板旁贴着启动检查清单，最后一项被打了问号。' },
        { label: '座椅储物袋', x: 28, y: 64, text: '储物袋里有应急手册，某页折了角。' },
        { label: '通讯终端', x: 80, y: 52, text: '终端里存着一条未发送的讯息，落款是站长。' } ] },
    ],
  },
  'magic-castle': {
    id: 'magic-castle', name: '魔法城堡', emoji: '🏰',
    intro: '老法师把城堡大门的咒语数字藏进了各间屋子。集齐线索、答对机关题，城堡大门就会为你们敞开。',
    items: ['魔法钥匙', '水晶球', '咒语卷轴', '猫头鹰羽毛', '星尘瓶'],
    rooms: [
      { name: '城堡门厅', image: 'assets/rooms/castle-entrance-hall.webp', desc: '悬浮蜡烛照亮门厅，盔甲骑士的头盔朝着你们的方向微微转动。', hotspots: [
        { label: '盔甲骑士', x: 26, y: 55, text: '骑士的盾牌背面刻着一行小字，像是某种提示。' },
        { label: '悬浮蜡烛', x: 55, y: 30, text: '蜡烛排成某种队形，其中一支的火焰是蓝色的。' },
        { label: '挂毯', x: 80, y: 45, text: '挂毯描绘着城堡的历史，边角绣着数字纹样。' } ] },
      { name: '图书馆', image: 'assets/rooms/castle-library.webp', desc: '书架高耸入云，一本魔法书自己翻着页，停在某一章。', hotspots: [
        { label: '自动翻页的魔法书', x: 42, y: 55, text: '书页停在咒语数字那一章，页脚有老法师的批注。' },
        { label: '旋转楼梯', x: 72, y: 50, text: '楼梯扶手上刻着台阶编号，其中一级被磨得发亮。' },
        { label: '猫头鹰栖架', x: 86, y: 35, text: '猫头鹰留下一根羽毛，羽毛下压着小纸条。' } ] },
      { name: '魔药实验室', image: 'assets/rooms/castle-potion-lab.webp', desc: '坩埚咕嘟咕嘟冒着泡，药瓶在架子上轻轻碰撞，发出清脆声响。', hotspots: [
        { label: '咕嘟坩埚', x: 38, y: 60, text: '药液表面浮现出字迹，又慢慢散开。' },
        { label: '药瓶架', x: 66, y: 45, text: '药瓶标签上的配方比例，有几处被改过。' },
        { label: '配方黑板', x: 85, y: 40, text: '黑板上的公式推导到一半，粉笔停在某个数字上。' } ] },
      { name: '观星台', image: 'assets/rooms/castle-observatory.webp', desc: '巨大的望远镜指向星空，星图在穹顶缓缓旋转。', hotspots: [
        { label: '天文望远镜', x: 48, y: 45, text: '望远镜的刻度盘停在一个角度，镜筒上刻着字。' },
        { label: '星图穹顶', x: 30, y: 28, text: '星图里有几颗星被金线连了起来，形状像数字。' },
        { label: '老法师的书桌', x: 76, y: 62, text: '书桌抽屉里有一封没寄出的信，信封上写着收信人。' } ] },
    ],
  },
};

export const PACKS = {
  english: {
    id: 'english', name: '英语', emoji: '🔤',
    questions: [
      { q: '“apple” 是什么意思？', options: ['香蕉', '苹果', '葡萄', '橙子'], answer: 1, explain: 'apple 是苹果；banana 香蕉、grape 葡萄、orange 橙子。' },
      { q: '“I ___ a student.” 空格填哪个？', options: ['is', 'are', 'am', 'be'], answer: 2, explain: '主语 I 搭配 am：I am a student.' },
      { q: '“library” 是什么地方？', options: ['医院', '图书馆', '车站', '市场'], answer: 1, explain: 'library 是图书馆；hospital 医院、station 车站、market 市场。' },
      { q: '“She ___ to school every day.” 空格填哪个？', options: ['go', 'goes', 'going', 'gone'], answer: 1, explain: '主语 she 是第三人称单数，动词加 -es：goes。' },
      { q: '“yesterday” 是什么意思？', options: ['明天', '今天', '昨天', '后天'], answer: 2, explain: 'yesterday 昨天；today 今天；tomorrow 明天。' },
      { q: '“big” 的反义词是？', options: ['tall', 'small', 'long', 'fast'], answer: 1, explain: 'big 大，small 小，是一对反义词。' },
      { q: '“How much is it?” 是在问什么？', options: ['几点钟', '多远', '多少钱', '多少人'], answer: 2, explain: 'How much 问价格：多少钱。' },
      { q: '“child” 的复数形式是？', options: ['childs', 'childes', 'children', 'childrens'], answer: 2, explain: 'child 的复数是不规则变化 children。' },
      { q: '“I have lived here ___ 2020.” 空格填哪个？', options: ['for', 'since', 'from', 'at'], answer: 1, explain: 'since + 时间点（2020 年），for + 时间段。' },
      { q: '“borrow” 和 “lend” 的区别是？', options: ['borrow 是借出，lend 是借入', 'borrow 是借入，lend 是借出', '两个意思完全一样', 'borrow 只能借钱'], answer: 1, explain: 'borrow 向别人借（借入），lend 借给别人（借出）。' },
      { q: '“The book ___ by him yesterday.” 空格填哪个？', options: ['wrote', 'was written', 'writes', 'writing'], answer: 1, explain: '书是被写的，用被动语态 was written。' },
      { q: '“weather” 是什么意思？', options: ['天气', '季节', '温度计', '天气预报员'], answer: 0, explain: 'weather 是天气。' },
      { q: '“He is taller ___ his brother.” 空格填哪个？', options: ['then', 'than', 'that', 'to'], answer: 1, explain: '比较级后面用 than：比他哥哥高。' },
      { q: '“breakfast” 是哪一餐？', options: ['午餐', '晚餐', '早餐', '夜宵'], answer: 2, explain: 'breakfast 早餐；lunch 午餐；dinner 晚餐。' },
      { q: '“If it ___ tomorrow, we will stay home.” 空格填哪个？', options: ['rains', 'will rain', 'rained', 'rain'], answer: 0, explain: 'if 条件句：主将从现，从句用一般现在时 rains。' },
      { q: '“expensive” 是什么意思？', options: ['便宜的', '昂贵的', '漂亮的', '重要的'], answer: 1, explain: 'expensive 昂贵的，反义词 cheap 便宜的。' },
    ],
  },
  design: {
    id: 'design', name: '平面设计', emoji: '🎨',
    questions: [
      { q: 'PS 里把白底产品图快速去底、正片叠底适合什么情况？', options: ['产品是深色、白底干净时', '产品是白色时', '背景很花时', '任何情况都行'], answer: 0, explain: '正片叠底让白色变透明、深色保留，适合深色产品配干净白底。' },
      { q: 'RGB 和 CMYK 的主要区别是？', options: ['RGB 用于印刷，CMYK 用于屏幕', 'RGB 用于屏幕，CMYK 用于印刷', '两者完全一样', 'CMYK 颜色更鲜艳'], answer: 1, explain: '屏幕显示用 RGB 光色，印刷用 CMYK 油墨色。' },
      { q: 'PS 中蒙版的作用是？', options: ['永久删除像素', '非破坏性地控制图层显隐', '给图层上色', '压缩文件'], answer: 1, explain: '蒙版用黑白灰控制显隐，不删原图，随时可改。' },
      { q: '互补色搭配时，常用的面积比例是？', options: ['5:5 平均分', '7:3 主次分明', '9:1 几乎不用副色', '随便'], answer: 1, explain: '互补色 7:3 主次分明，既有对比又不打架。' },
      { q: 'CDR 里把两个图形合并成一个轮廓，用哪个功能？', options: ['群组', '焊接（合并）', '对齐', '锁定'], answer: 1, explain: '焊接把多个图形轮廓真正合并为一个。' },
      { q: 'AI（Illustrator）里钢笔工具画曲线时，拖动产生的是？', options: ['锚点', '方向线（手柄）', '路径段', '填充色'], answer: 1, explain: '拖动产生方向线，控制曲线弯曲方向和程度。' },
      { q: '电商主图最常见的尺寸比例是？', options: ['16:9', '1:1 或 3:4', '9:16', '21:9'], answer: 1, explain: '电商主图多为 1:1 方图或 3:4 竖图。' },
      { q: '“出血线”在印刷设计里指什么？', options: ['颜色溢出', '裁切边缘外预留的延伸区域', '文字描边', '图片边框'], answer: 1, explain: '出血是裁切外预留约 3mm，防止切出白边。' },
      { q: '莫兰迪色系的特点是？', options: ['高饱和、鲜艳', '低饱和、带灰调、柔和', '只有黑白', '荧光色为主'], answer: 1, explain: '莫兰迪色低饱和带灰调，看起来高级柔和。' },
      { q: 'PS 里曲线工具主要调什么？', options: ['形状', '明暗和对比', '文字', '图层顺序'], answer: 1, explain: '曲线通过映射明暗调整曝光和对比。' },
      { q: '矢量图和位图最大的区别是？', options: ['矢量放大不模糊，位图放大变糊', '位图文件更小', '矢量只能黑白', '没区别'], answer: 0, explain: '矢量是数学路径，任意缩放清晰；位图是像素点。' },
      { q: '排版里“行距”一般建议是字号的多少倍？', options: ['1 倍', '1.2–1.5 倍', '3 倍', '越小越好'], answer: 1, explain: '正文行距 1.2–1.5 倍字号最易读。' },
      { q: 'CDR 中按哪个键可以快速编辑节点？', options: ['F5', 'F10', 'F7', 'F2'], answer: 1, explain: 'F10 是形状工具，编辑节点常用。' },
      { q: '图片分辨率用于印刷通常需要？', options: ['72 dpi', '150 dpi', '300 dpi', '10 dpi'], answer: 2, explain: '印刷品通常 300 dpi，屏幕 72 dpi 就够。' },
      { q: '“留白”在设计中的作用是？', options: ['浪费版面', '给画面呼吸感、突出主体', '显得没做完', '只能用白色'], answer: 1, explain: '留白让主体突出、画面透气，不等于纯白。' },
      { q: 'PS 混合模式“滤色”会让画面？', options: ['变暗', '变亮，黑色变透明', '变灰', '反相'], answer: 1, explain: '滤色提亮，黑色变透明，适合光效素材。' },
    ],
  },
  life: {
    id: 'life', name: '生活常识', emoji: '🏠',
    questions: [
      { q: '油锅起火时，正确做法是？', options: ['浇水灭火', '盖上锅盖隔绝空气', '端起锅跑', '用扇子扇'], answer: 1, explain: '油火不能浇水（会爆燃），盖锅盖隔绝氧气最安全。' },
      { q: '冰箱冷藏室最适合的温度大约是？', options: ['-18℃', '0–4℃', '10℃', '20℃'], answer: 1, explain: '冷藏 0–4℃，冷冻 -18℃。' },
      { q: '被蜜蜂蜇了，第一步应该？', options: ['挤压伤口', '拔出毒刺并清洗', '涂酱油', '热敷'], answer: 1, explain: '先拔毒刺（刮出）、清洗冷敷；过敏严重及时就医。' },
      { q: '一天中人体需要喝多少水比较合适（一般成人）？', options: ['500ml', '约 1500–1700ml', '5 升', '不用喝水'], answer: 1, explain: '膳食指南建议成人每天饮水约 1500–1700ml。' },
      { q: '微波炉里不能放哪种容器？', options: ['陶瓷碗', '玻璃碗', '金属碗', '微波专用塑料盒'], answer: 2, explain: '金属会反射微波产生火花，不能进微波炉。' },
      { q: '感冒发烧时，物理降温可以用？', options: ['酒精擦全身', '温水擦浴、多喝水', '捂汗', '冰水泡澡'], answer: 1, explain: '温水擦浴、多喝水；酒精擦浴不推荐，尤其儿童。' },
      { q: '鸡蛋应该怎样存放更新鲜？', options: ['大头朝下', '大头朝上冷藏', '洗干净再放', '常温晒太阳'], answer: 1, explain: '大头朝上冷藏，气室在上更保鲜；不要先水洗。' },
      { q: '乘电梯遇到故障被困，应该？', options: ['扒门自救', '按警铃或打电话求助、等待', '跳起来', '大声哭喊'], answer: 1, explain: '用警铃/电话求助，耐心等待救援，不要扒门。' },
      { q: '切辣椒辣手，用什么缓解比较好？', options: ['热水冲', '用食用油或牛奶涂抹', '用力搓', '涂牙膏'], answer: 1, explain: '辣椒素溶于油脂，食用油/牛奶能带走它。' },
      { q: '中国居民膳食指南建议每天吃盐不超过？', options: ['15 克', '10 克', '5 克', '不限'], answer: 2, explain: '建议每天食盐不超过 5 克。' },
      { q: '手机充电时发烫，正确做法是？', options: ['边充边玩大型游戏', '摘掉手机壳、停止使用散热', '放冰箱降温', '继续充不用管'], answer: 1, explain: '摘壳散热、暂停使用；异常发烫要停用检查。' },
      { q: '绿叶菜怎样炒更保营养？', options: ['久煮', '急火快炒', '先切好放半天', '加很多水煮'], answer: 1, explain: '急火快炒减少维生素流失。' },
      { q: '家里闻到燃气味，第一步是？', options: ['开灯检查', '关阀门、开窗、不碰电器开关', '点火试试', '打电话在屋里'], answer: 1, explain: '先关阀开窗通风，避免火花，到室外再打电话。' },
      { q: '久坐办公，多久起来活动一次比较好？', options: ['不用活动', '每 30–60 分钟', '每 4 小时', '下班再说'], answer: 1, explain: '每 30–60 分钟起身活动几分钟，护腰护颈。' },
      { q: '剩米饭保存，正确做法是？', options: ['常温放一天', '尽快冷藏、吃前彻底加热', '放阳台', '反复加热多次'], answer: 1, explain: '尽快冷藏防细菌，吃前彻底热透，只热一次。' },
      { q: '防晒霜 SPF 50 中的 SPF 指？', options: ['防水等级', '防晒伤（UVB）能力指标', '美白程度', '保质期'], answer: 1, explain: 'SPF 是防 UVB 晒伤的指标，PA 看防 UVA。' },
    ],
  },
};

// 每主题收敛为 4 间顺序房间；每间补 2 个热点，保证地狱档
// （8 机关 + 6 位密码线索 + 2 道具 = 16）也有足够热点可分配。
THEMES.hospital.rooms = THEMES.hospital.rooms.filter((r) =>
  ['门诊走廊', '病案室', '药房', '后门通道'].includes(r.name));
THEMES.tomb.rooms = THEMES.tomb.rooms.filter((r) =>
  ['墓道甬道', '主墓室', '机关室', '出口石门'].includes(r.name));

const EXTRA_HOTSPOTS = {
  'red-mansion': [
    [['月洞门', '月洞门边的砖雕里嵌着一小块木牌，字迹被摸得发亮。'], ['青砖墙缝', '墙缝里塞着一截红线，线头系着小小的结。']],
    [['妆奁小匣', '妆奁底层压着一张描红纸，笔画停在半途。'], ['窗棂影子', '窗纸上的人影轮廓旁，有人用炭笔描了边。']],
    [['供桌香炉', '香灰被仔细拨开过，炉底刻着小字。'], ['梁上牌匾', '牌匾背面落满灰，只有一处被擦干净。']],
    [['井边石槽', '石槽的水痕里浮着一片花瓣，槽壁有刻痕。'], ['墙根陶罐', '陶罐里没有水，罐底压着一张油纸。']],
  ],
  hospital: [
    [['公告栏', '公告栏的通知层层叠叠，最底下那张写着值班安排。'], ['消毒柜', '消毒柜的记录本夹在柜门边，页角卷起。']],
    [['档案推车', '推车上剩一份档案，封皮编号被红笔圈出。'], ['窗边绿植', '绿植花盆底下压着一张便签，字迹潦草。']],
    [['处方打印机', '打印机卡着半张处方，打印时间停在午夜。'], ['药师值班牌', '值班牌翻到背面，写着交接注意事项。']],
    [['雨伞架', '伞架里只剩一把伞，伞柄上刻着名字缩写。'], ['门禁读卡器', '读卡器的指示灯还亮着，旁边的记录贴纸写满了字。']],
  ],
  tomb: [
    [['石灯座', '石灯座的凹槽里积着灰，灰下压着一枚陶片。'], ['甬道壁龛', '壁龛里供着小陶俑，俑身刻着细密的纹路。']],
    [['陪葬漆盒', '漆盒的夹层里有一片帛，帛上绘着星图一角。'], ['棺椁铜环', '铜环被拉动过，环座下露出暗格一角。']],
    [['水银槽', '干涸的水银槽边刻着警示铭文，槽底有划痕。'], ['石制算盘', '算盘珠子停在某个数上，像是有人算到一半。']],
    [['门楣兽首', '兽首口中衔着铜牌，牌面刻着字。'], ['台阶刻痕', '台阶边缘的刻痕深浅不一，像是计数标记。']],
  ],
  'space-station': [
    [['离心机', '离心机的转速记录停在异常值，旁贴着检修单。'], ['样本标签墙', '标签墙上有一张标签是新贴的，编号与众不同。']],
    [['健身器械', '器械的计数器停在一个数字，扶手上系着腕带。'], ['留言白板', '白板上写满排班表，角落有一行小字。']],
    [['电缆桥架', '桥架里有一根电缆被单独标记，标签写着编号。'], ['气闸指示灯', '指示灯的闪烁节奏很规律，像在传递信号。']],
    [['宇航服柜', '柜门内侧贴着检查表，某项被反复勾选。'], ['应急灯', '应急灯的电池仓里塞着一张折叠的纸。']],
  ],
  'magic-castle': [
    [['会说话的画像', '画像里的人眨了眨眼，画框下沿刻着小字。'], ['旋转楼梯口', '楼梯口的地毯下压着一封信，火漆印还没拆。']],
    [['禁书区铁链', '铁链上挂着小牌子，写着借阅记录。'], ['羽毛笔墨水瓶', '墨水瓶旁的羊皮纸写了一半，停在数字处。']],
    [['蒸馏器', '蒸馏器的刻度管里残留着蓝色液体，管壁有标记。'], ['草药吊篮', '吊篮里晾着草药，标签上写着采摘日期。']],
    [['星盘', '星盘的指针停在某个星座，盘面刻着度数。'], ['猫头鹰信筒', '信筒里有一卷没送出的信，封口系着银线。']],
  ],
};
const EXTRA_POS = [[14, 74], [88, 76]];
for (const [themeId, perRoom] of Object.entries(EXTRA_HOTSPOTS)) {
  THEMES[themeId].rooms.forEach((room, ri) => {
    (perRoom[ri] || []).forEach(([label, text], i) => {
      room.hotspots.push({ label, x: EXTRA_POS[i][0], y: EXTRA_POS[i][1], text });
    });
  });
}
