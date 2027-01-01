/* ================= 猜猜我是谁（独立派对游戏，不使用知识包） =================
   每位玩家头顶一张自己看不见、其他人能看见的词牌（候选板 24 张、不重复）。
   词组类型六类（影视剧/动物/植物/食物/动漫卡通/职业）可单选多选全选，
   每类 24 词，多选时按类均衡抽满 24 张并标明类型。
   轮到自己二选一：自由提是非问题（自己打字或口头问，其他玩家点
   是/不是/不知道投票，多数决定；电脑按关键词识别属性回答）或直接猜。
   猜对完成计分，猜错扣 15 分且本轮结束；每人最多 15 个回合，超限揭晓。
   联机走同桌协议：房主权威 + 种子发牌 + 动作日志重演，断线可恢复；
   自己身份绝不渲染进 DOM（候选板含全部词属正常玩法信息）。
   电脑决策只用自己的问答记录 + 能看见的他人身份，不读自己头顶牌。 */
(function(root){
"use strict";
root.ParkTable = root.ParkTable || {};

/* 属性：mammal哺乳 bird鸟 insect昆虫 fly会飞 wings有翅膀 swim会游泳
   water主要生活在水里 legs4四条腿 legs2两条腿 noLegs没腿 horns有角/鹿角
   tail有尾巴 big体型大 small体型小 carn食肉 herb食草 omni杂食 land陆地生活
   beak有喙 longEars长耳朵 stripes条纹 spots斑点 shell有壳 hibernate冬眠
   bw黑白配色 mane鬃毛 pouch育儿袋 */
var ANIMALS = [
  { id:"rabbit",  name:"兔子",   emoji:"🐰", a:{mammal:1,legs4:1,tail:1,small:1,herb:1,land:1,longEars:1} },
  { id:"hippo",   name:"河马",   emoji:"🦛", a:{mammal:1,swim:1,water:1,legs4:1,tail:1,big:1,herb:1} },
  { id:"koala",   name:"考拉",   emoji:"🐨", a:{mammal:1,legs4:1,small:1,herb:1,land:1,pouch:1} },
  { id:"snail",   name:"蜗牛",   emoji:"🐌", a:{noLegs:1,small:1,herb:1,land:1,shell:1} },
  { id:"lion",    name:"狮子",   emoji:"🦁", a:{mammal:1,legs4:1,tail:1,big:1,carn:1,land:1,mane:1} },
  { id:"ladybug", name:"瓢虫",   emoji:"🐞", a:{insect:1,fly:1,wings:1,small:1,carn:1,land:1,spots:1,shell:1} },
  { id:"spider",  name:"蜘蛛",   emoji:"🕷️", a:{small:1,carn:1,land:1} },
  { id:"deer",    name:"驯鹿",   emoji:"🦌", a:{mammal:1,legs4:1,tail:1,big:1,herb:1,land:1,horns:1} },
  { id:"croc",    name:"鳄鱼",   emoji:"🐊", a:{swim:1,water:1,legs4:1,tail:1,big:1,carn:1} },
  { id:"rhino",   name:"犀牛",   emoji:"🦏", a:{mammal:1,legs4:1,tail:1,big:1,herb:1,land:1,horns:1,noseHorn:1} },
  { id:"mouse",   name:"老鼠",   emoji:"🐭", a:{mammal:1,legs4:1,tail:1,small:1,omni:1,land:1} },
  { id:"zebra",   name:"斑马",   emoji:"🦓", a:{mammal:1,legs4:1,tail:1,big:1,herb:1,land:1,stripes:1,bw:1,mane:1} },
  { id:"bee",     name:"蜜蜂",   emoji:"🐝", a:{insect:1,fly:1,wings:1,small:1,herb:1,land:1,stripes:1} },
  { id:"ostrich", name:"鸵鸟",   emoji:"🐦", a:{bird:1,legs2:1,tail:1,big:1,omni:1,land:1,beak:1,wings:1} },
  { id:"peacock", name:"孔雀",   emoji:"🦚", a:{bird:1,fly:1,wings:1,legs2:1,tail:1,omni:1,land:1,beak:1} },
  { id:"chicken", name:"鸡",     emoji:"🐔", a:{bird:1,wings:1,legs2:1,tail:1,small:1,omni:1,land:1,beak:1} },
  { id:"owl",     name:"猫头鹰", emoji:"🦉", a:{bird:1,fly:1,wings:1,legs2:1,tail:1,small:1,carn:1,land:1,beak:1} },
  { id:"gorilla", name:"大猩猩", emoji:"🦍", a:{mammal:1,legs2:1,big:1,herb:1,land:1} },
  { id:"seahorse",name:"海马",   emoji:"🐴", a:{swim:1,water:1,noLegs:1,tail:1,small:1,carn:1} },
  { id:"pig",     name:"猪",     emoji:"🐷", a:{mammal:1,legs4:1,tail:1,omni:1,land:1} },
  { id:"bear",    name:"熊",     emoji:"🐻", a:{mammal:1,legs4:1,tail:1,big:1,omni:1,land:1,hibernate:1} },
  { id:"jelly",   name:"水母",   emoji:"🪼", a:{swim:1,water:1,noLegs:1,small:1,carn:1} },
  { id:"cow",     name:"奶牛",   emoji:"🐄", a:{mammal:1,legs4:1,tail:1,big:1,herb:1,land:1,horns:1,spots:1,bw:1} },
  { id:"panda",   name:"大熊猫", emoji:"🐼", a:{mammal:1,legs4:1,tail:1,big:1,herb:1,land:1,bw:1} }
];

var CATEGORIES = [
  { id:"film",   name:"影视剧",   icon:"🎬" },
  { id:"animal", name:"动物",     icon:"🐰" },
  { id:"plant",  name:"植物",     icon:"🌿" },
  { id:"food",   name:"食物",     icon:"🍜" },
  { id:"anime",  name:"动漫卡通", icon:"🎨" },
  { id:"job",    name:"职业",     icon:"💼" }
];
function catById(id){ for(var i=0;i<CATEGORIES.length;i++) if(CATEGORIES[i].id===id) return CATEGORIES[i]; return null; }
function normCats(cats){
  var out = CATEGORIES.map(function(c){ return c.id; })
    .filter(function(id){ return Array.isArray(cats) && cats.indexOf(id) >= 0; });
  return out.length ? out : ["animal"];
}
/* 标签：cn国产 foreign国外 movie电影 tv电视剧 ancient古装 modern现代
   anim动画作品 live真人 war战争 scifi科幻 flower花 tree树 edible可食用
   aquatic水生 succulent多肉 veg蔬菜 vine藤本 sweet甜 spicy辣 sour酸
   staple主食 drink饮品 fruit水果 meat荤菜 soup汤 snack小吃 cold凉的
   japan日本 west欧美 animalChar动物形象 humanChar人物形象 robotChar机器人
   indoor室内 outdoor室外 tools用工具 uniform制服 rescue救人 teach教学
   medical医疗 drive驾驶 cookJob做饭 artJob艺术表演 sport体育 */
function W(id,name,emoji,tags){
  var a = {}; (tags || "").split(" ").forEach(function(t){ if(t) a[t] = 1; });
  return { id:id, name:name, emoji:emoji, a:a };
}
var FILMS = [
  W("xiyouji","西游记","📺","cn tv ancient live"),
  W("hongloumeng","红楼梦","🌸","cn tv ancient live"),
  W("sanguo","三国演义","⚔️","cn tv ancient live war"),
  W("shuihu","水浒传","🏹","cn tv ancient live"),
  W("zhenhuan","甄嬛传","👑","cn tv ancient live"),
  W("langyabang","琅琊榜","📜","cn tv ancient live"),
  W("huanzhu","还珠格格","🦋","cn tv ancient live"),
  W("jiare","家有儿女","🏠","cn tv modern live"),
  W("wulin","武林外传","🍶","cn tv ancient live"),
  W("liangjian","亮剑","🎖️","cn tv war live"),
  W("zhanlang","战狼2","🐺","cn movie modern war live"),
  W("liulang","流浪地球","🌍","cn movie modern scifi live"),
  W("nezha-film","哪吒之魔童降世","🔥","cn movie ancient anim"),
  W("dasheng","大圣归来","🐵","cn movie ancient anim"),
  W("xiongchumo","熊出没","🐻","cn tv modern anim"),
  W("xiyangyang","喜羊羊与灰太狼","🐑","cn tv modern anim"),
  W("titanic","泰坦尼克号","🚢","foreign movie live"),
  W("harrypotter","哈利·波特","🪄","foreign movie modern live"),
  W("avengers","复仇者联盟","🦸","foreign movie modern live"),
  W("frozen","冰雪奇缘","❄️","foreign movie anim"),
  W("coco","寻梦环游记","🎸","foreign movie modern anim"),
  W("zootopia","疯狂动物城","🦊","foreign movie modern anim"),
  W("friends","老友记","☕","foreign tv modern live"),
  W("got","权力的游戏","🐉","foreign tv ancient live war")
];
var PLANTS = [
  W("rose","玫瑰","🌹","flower"),
  W("sunflower","向日葵","🌻","flower edible"),
  W("lotus","荷花","🪷","flower aquatic edible"),
  W("peony","牡丹","🌺","flower"),
  W("chrys","菊花","🌼","flower"),
  W("plum","梅花","🌸","flower tree"),
  W("bamboo","竹子","🎋","edible"),
  W("pine","松树","🌲","tree"),
  W("willow","柳树","🌳","tree"),
  W("ginkgo","银杏","🍂","tree edible"),
  W("sakura","樱花","🌸","flower tree"),
  W("osmanthus","桂花","🌼","flower tree edible"),
  W("cactus","仙人掌","🌵","succulent"),
  W("succulent","多肉","🪴","succulent"),
  W("aloe","芦荟","🪴","succulent"),
  W("waterweed","水草","🌿","aquatic"),
  W("kelp","海带","🌿","aquatic edible"),
  W("cabbage","白菜","🥬","veg edible"),
  W("carrot","胡萝卜","🥕","veg edible"),
  W("potato","土豆","🥔","veg edible"),
  W("tomato","西红柿","🍅","veg edible"),
  W("appletree","苹果树","🍎","tree edible"),
  W("bananatree","香蕉树","🍌","edible"),
  W("grapevine","葡萄藤","🍇","vine edible")
];
var FOODS = [
  W("hotpot","火锅","🍲","spicy soup meat"),
  W("malatang","麻辣烫","🌶️","spicy soup snack"),
  W("jiaozi","饺子","🥟","staple meat"),
  W("baozi","包子","🥟","staple"),
  W("noodles","面条","🍜","staple soup"),
  W("rice","米饭","🍚","staple"),
  W("mantou","馒头","🍞","staple"),
  W("cake","蛋糕","🍰","sweet snack"),
  W("icecream","冰淇淋","🍦","sweet cold snack"),
  W("milktea","奶茶","🧋","sweet drink cold"),
  W("cola","可乐","🥤","sweet drink cold"),
  W("coffee","咖啡","☕","drink"),
  W("watermelon","西瓜","🍉","fruit sweet cold"),
  W("apple","苹果","🍎","fruit sweet"),
  W("banana","香蕉","🍌","fruit sweet"),
  W("strawberry","草莓","🍓","fruit sweet"),
  W("grapes","葡萄","🍇","fruit sweet"),
  W("pizza","披萨","🍕","staple meat snack"),
  W("burger","汉堡","🍔","staple meat snack"),
  W("sushi","寿司","🍣","staple meat cold"),
  W("skewers","烤串","🍢","spicy meat snack"),
  W("hongshaorou","红烧肉","🥩","meat"),
  W("suanlafen","酸辣粉","🍜","spicy sour soup snack staple"),
  W("doufunao","豆腐脑","🥣","soup snack")
];
var ANIME = [
  W("wukong","孙悟空","🐵","cn animalChar"),
  W("nezha","哪吒","🔥","cn humanChar"),
  W("huluwa","葫芦娃","🎃","cn humanChar"),
  W("heimao","黑猫警长","🐱","cn animalChar"),
  W("xiyang","喜羊羊","🐑","cn animalChar"),
  W("xiongda","熊大","🐻","cn animalChar"),
  W("doraemon","哆啦A梦","🤖","japan robotChar animalChar"),
  W("pikachu","皮卡丘","⚡","japan animalChar"),
  W("conan","柯南","🔍","japan humanChar"),
  W("luffy","路飞","🏴‍☠️","japan humanChar"),
  W("naruto","鸣人","🍥","japan humanChar"),
  W("xiaoxin","蜡笔小新","🖍️","japan humanChar"),
  W("xiaowanzi","樱桃小丸子","🍒","japan humanChar"),
  W("totoro","龙猫","🌳","japan animalChar"),
  W("mickey","米老鼠","🐭","west animalChar"),
  W("donald","唐老鸭","🦆","west animalChar"),
  W("snoopy","史努比","🐶","west animalChar"),
  W("spiderman","蜘蛛侠","🕷️","west humanChar"),
  W("batman","蝙蝠侠","🦇","west humanChar"),
  W("superman","超人","🦸","west humanChar"),
  W("elsa","艾莎","❄️","west humanChar"),
  W("minion","小黄人","🍌","west humanChar"),
  W("spongebob","海绵宝宝","🧽","west animalChar"),
  W("patrick","派大星","⭐","west animalChar")
];
var JOBS = [
  W("doctor","医生","🩺","indoor uniform medical rescue tools"),
  W("nurse","护士","💉","indoor uniform medical rescue"),
  W("teacher","教师","👩‍🏫","indoor teach"),
  W("police","警察","👮","uniform outdoor rescue"),
  W("firefighter","消防员","🧯","uniform outdoor rescue tools"),
  W("chef","厨师","👨‍🍳","indoor tools cookJob uniform"),
  W("driver","司机","🚗","drive tools"),
  W("pilot","飞行员","✈️","uniform drive tools"),
  W("farmer","农民","👨‍🌾","outdoor tools"),
  W("fisherman","渔民","🎣","outdoor tools"),
  W("builder","建筑工人","👷","outdoor tools uniform"),
  W("electrician","电工","🔌","tools"),
  W("programmer","程序员","💻","indoor tools"),
  W("painter","画家","🎨","indoor tools artJob"),
  W("singer","歌手","🎤","indoor artJob"),
  W("actor","演员","🎭","artJob"),
  W("athlete","运动员","🏃","outdoor sport"),
  W("referee","裁判","🏁","outdoor sport uniform"),
  W("courier","快递员","📦","outdoor drive"),
  W("delivery","外卖员","🛵","outdoor drive"),
  W("barber","理发师","💇","indoor tools"),
  W("dentist","牙医","🦷","indoor medical uniform tools"),
  W("scientist","科学家","🔬","indoor tools"),
  W("astronaut","宇航员","🚀","uniform tools")
];
var WORD_BANKS = { film:FILMS, animal:ANIMALS, plant:PLANTS,
  food:FOODS, anime:ANIME, job:JOBS };
var WORDS = [];
CATEGORIES.forEach(function(c){
  WORD_BANKS[c.id].forEach(function(w){
    w.cat = c.id; w.a["cat_" + c.id] = 1; WORDS.push(w);
  });
});
function wordById(id){ for(var i=0;i<WORDS.length;i++) if(WORDS[i].id===id) return WORDS[i]; return null; }
/* 按所选类型均衡抽 24 张候选板（单选=该类全部 24 张） */
function boardFor(cats, seed){
  cats = normCats(cats);
  var rng = mulberry32((seed >>> 0) || 1);
  function shuffled(arr){
    arr = arr.slice();
    for(var i = arr.length - 1; i > 0; i--){
      var j = Math.floor(rng() * (i + 1)), t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }
  var base = Math.floor(24 / cats.length), extra = 24 % cats.length;
  var board = [];
  cats.forEach(function(id, i){
    board = board.concat(shuffled(WORD_BANKS[id]).slice(0, base + (i < extra ? 1 : 0)));
  });
  return shuffled(board);
}
var QUESTIONS = [
  { key:"mammal", text:"我是哺乳动物吗？" },
  { key:"bird", text:"我是鸟类吗？" },
  { key:"insect", text:"我是昆虫吗？" },
  { key:"fly", text:"我会飞吗？" },
  { key:"wings", text:"我有翅膀吗？" },
  { key:"swim", text:"我会游泳吗？" },
  { key:"water", text:"我主要生活在水里吗？" },
  { key:"land", text:"我主要在陆地上生活吗？" },
  { key:"legs4", text:"我有四条腿吗？" },
  { key:"legs2", text:"我有两条腿吗？" },
  { key:"noLegs", text:"我没有腿吗？" },
  { key:"horns", text:"我头上有角或鹿角吗？" },
  { key:"noseHorn", text:"我的角长在鼻子上吗？" },
  { key:"tail", text:"我有尾巴吗？" },
  { key:"big", text:"我的体型很大吗？" },
  { key:"small", text:"我的体型很小吗？" },
  { key:"carn", text:"我是肉食动物吗？" },
  { key:"herb", text:"我是草食动物吗？" },
  { key:"omni", text:"我是杂食动物吗？" },
  { key:"beak", text:"我有喙（尖嘴）吗？" },
  { key:"longEars", text:"我有长长的耳朵吗？" },
  { key:"stripes", text:"我身上有条纹吗？" },
  { key:"spots", text:"我身上有斑点吗？" },
  { key:"shell", text:"我有壳吗？" },
  { key:"hibernate", text:"我会冬眠吗？" },
  { key:"bw", text:"我是黑白配色的吗？" },
  { key:"mane", text:"我有鬃毛吗？" },
  { key:"pouch", text:"我有育儿袋吗？" },
  { key:"cat_film", text:"我是影视剧吗？" },
  { key:"cat_animal", text:"我是动物吗？" },
  { key:"cat_plant", text:"我是植物吗？" },
  { key:"cat_food", text:"我是食物吗？" },
  { key:"cat_anime", text:"我是动漫卡通吗？" },
  { key:"cat_job", text:"我是职业吗？" },
  { key:"cn", text:"我是国产的吗？" },
  { key:"foreign", text:"我是国外的吗？" },
  { key:"movie", text:"我是电影吗？" },
  { key:"tv", text:"我是电视剧吗？" },
  { key:"ancient", text:"我是古装的吗？" },
  { key:"modern", text:"我是现代的吗？" },
  { key:"anim", text:"我是动画作品吗？" },
  { key:"live", text:"我是真人演的吗？" },
  { key:"war", text:"我和战争有关吗？" },
  { key:"scifi", text:"我是科幻的吗？" },
  { key:"flower", text:"我会开花吗？" },
  { key:"tree", text:"我是树吗？" },
  { key:"edible", text:"我可以吃吗？" },
  { key:"aquatic", text:"我长在水里吗？" },
  { key:"succulent", text:"我是多肉植物吗？" },
  { key:"veg", text:"我是蔬菜吗？" },
  { key:"vine", text:"我是藤本植物吗？" },
  { key:"sweet", text:"我是甜的吗？" },
  { key:"spicy", text:"我是辣的吗？" },
  { key:"sour", text:"我是酸的吗？" },
  { key:"staple", text:"我是主食吗？" },
  { key:"drink", text:"我是喝的吗？" },
  { key:"fruit", text:"我是水果吗？" },
  { key:"meat", text:"我是荤菜吗？" },
  { key:"soup", text:"我带汤吗？" },
  { key:"snack", text:"我是小吃吗？" },
  { key:"cold", text:"我是凉的吗？" },
  { key:"japan", text:"我是日本的吗？" },
  { key:"west", text:"我是欧美的吗？" },
  { key:"animalChar", text:"我是动物形象吗？" },
  { key:"humanChar", text:"我是人物形象吗？" },
  { key:"robotChar", text:"我是机器人吗？" },
  { key:"indoor", text:"我主要在室内工作吗？" },
  { key:"outdoor", text:"我主要在室外工作吗？" },
  { key:"tools", text:"我工作要用工具吗？" },
  { key:"uniform", text:"我穿制服吗？" },
  { key:"rescue", text:"我的工作是救人的吗？" },
  { key:"teach", text:"我的工作是教书的吗？" },
  { key:"medical", text:"我和医疗有关吗？" },
  { key:"drive", text:"我工作要开车或驾驶吗？" },
  { key:"cookJob", text:"我的工作是做饭的吗？" },
  { key:"artJob", text:"我和艺术表演有关吗？" },
  { key:"sport", text:"我和体育有关吗？" }
];
function animalById(id){ return wordById(id); }
function questionByKey(k){ for(var i=0;i<QUESTIONS.length;i++) if(QUESTIONS[i].key===k) return QUESTIONS[i]; return null; }
/* 自由提问关键词识别：电脑据此按真实属性回答；顺序重要（鼻上角先于角、
   没腿先于腿、黑白先于斑点）。识别不了返回 null，电脑答没听懂。 */
var KEYWORDS = [
  ["noseHorn", /鼻子[^。？?]*角|角[^。？?]*鼻子/],
  ["noLegs", /没有腿|没腿|无腿|没有脚/],
  ["legs4", /四条腿|4\s*条腿|四只脚|四足/],
  ["legs2", /两条腿|2\s*条腿|两只脚|双腿|两足/],
  ["mammal", /哺乳/],
  ["bird", /鸟/],
  ["insect", /昆虫|虫子|虫类/],
  ["fly", /会飞|能飞|飞翔|飞行|飞起来/],
  ["wings", /翅膀/],
  ["swim", /游泳|会游|能游/],
  ["water", /水里|水中|水生|海洋|海里|河里|湖里|水下/],
  ["land", /陆地|陆上|陆生/],
  ["horns", /角/],
  ["tail", /尾巴/],
  ["big", /体型大|个子大|很大|大型|庞大|个头大/],
  ["small", /体型小|个子小|很小|小型|迷你|个头小/],
  ["carn", /吃肉|肉食|食肉/],
  ["herb", /吃草|草食|食草|吃植物|吃叶子|吃竹子/],
  ["omni", /杂食|什么都吃/],
  ["beak", /喙|尖嘴|鸟嘴/],
  ["longEars", /耳朵/],
  ["bw", /黑白/],
  ["stripes", /条纹|条子/],
  ["spots", /斑点|圆点|花斑/],
  ["shell", /壳/],
  ["hibernate", /冬眠/],
  ["mane", /鬃毛|鬃/],
  ["pouch", /育儿袋|口袋|袋子|有袋/],
  ["ancient", /古装|古代/],
  ["modern", /现代/],
  ["movie", /电影/],
  ["tv", /电视剧|电视/],
  ["anim", /动画片|动画作品/],
  ["live", /真人/],
  ["war", /战争|打仗|军事/],
  ["scifi", /科幻/],
  ["flower", /开花|花朵|是花/],
  ["tree", /是树|树木|长成树/],
  ["aquatic", /长在水里|水生植物/],
  ["succulent", /多肉/],
  ["veg", /蔬菜/],
  ["vine", /藤/],
  ["sweet", /甜/],
  ["spicy", /辣/],
  ["sour", /酸/],
  ["staple", /主食/],
  ["drink", /喝的|饮品|饮料/],
  ["fruit", /水果/],
  ["meat", /荤|有肉/],
  ["soup", /带汤|有汤|汤的/],
  ["snack", /小吃|零食/],
  ["cold", /凉的|冰的|冷的/],
  ["japan", /日本/],
  ["west", /欧美|美国|西方/],
  ["robotChar", /机器人/],
  ["animalChar", /动物形象/],
  ["humanChar", /人物形象|人形|是人吗/],
  ["indoor", /室内/],
  ["outdoor", /室外|户外/],
  ["uniform", /制服/],
  ["rescue", /救人/],
  ["teach", /教书|教学|教学生/],
  ["medical", /医疗|治病|看病/],
  ["drive", /开车|驾驶/],
  ["cookJob", /做饭|做菜|下厨/],
  ["artJob", /艺术|表演/],
  ["sport", /体育|运动/],
  ["tools", /工具/],
  ["edible", /可以吃|能吃|可食用/],
  ["cn", /国产|中国的/],
  ["foreign", /国外|外国/],
  ["cat_film", /影视剧|影视|剧吗/],
  ["cat_animal", /是动物|动物吗/],
  ["cat_plant", /植物/],
  ["cat_food", /食物|吃的吗/],
  ["cat_anime", /动漫|卡通/],
  ["cat_job", /职业|工作吗/]
];
function recognizeQuestion(text){
  var t = String(text || "");
  for(var i = 0; i < KEYWORDS.length; i++)
    if(KEYWORDS[i][1].test(t)) return KEYWORDS[i][0];
  return null;
}
function mulberry32(seed){
  var a = seed >>> 0;
  return function(){
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    var t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function escFn(s){
  if(typeof esc === "function") return esc(s);
  return String(s == null ? "" : s).replace(/&/g,"&amp;").replace(/</g,"&lt;")
    .replace(/>/g,"&gt;").replace(/"/g,"&quot;");
}
function sound(kind){
  try{
    if(localStorage.getItem("park-celebrate-muted") === "1") return;
    var AC = window.AudioContext || window.webkitAudioContext;
    if(!AC) return;
    var ctx = sound._ctx || (sound._ctx = new AC());
    var o = ctx.createOscillator(), g = ctx.createGain();
    o.connect(g); g.connect(ctx.destination);
    var f = kind === "good" ? [660,880,990] : kind === "bad" ? [220,180] : [520];
    o.type = "sine";
    f.forEach(function(fr,i){ o.frequency.setValueAtTime(fr, ctx.currentTime + i*0.09); });
    g.gain.setValueAtTime(0.08, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + f.length*0.09 + 0.05);
    o.start(); o.stop(ctx.currentTime + f.length*0.09 + 0.08);
  }catch(e){}
}
var MAX_TURNS = 15;

function createEngine(ctx){
  ctx = ctx || {};
  var seats = (ctx.seats || []).map(function(s,i){
    return { name:String(s.name || ("玩家"+(i+1))), human:!!s.human,
             id:s.id == null ? null : s.id };
  });
  var n = seats.length;
  var mySeat = (typeof ctx.mySeat === "number" && ctx.mySeat >= 0 && ctx.mySeat < n)
    ? Math.floor(ctx.mySeat) : -1;
  var cfg = ctx.cfg || {};
  var turnSec = [0,30,60,90].indexOf(cfg.whoSec|0) >= 0 ? (cfg.whoSec|0) : 60;
  var cats = normCats(cfg.whoCats);
  var boardWords = boardFor(cats, ctx.seed);
  var rng = mulberry32(((ctx.seed >>> 0) || 1) ^ 0x9e3779b9);
  var deck = boardWords.map(function(w){ return w.id; });
  for(var i = deck.length - 1; i > 0; i--){
    var j = Math.floor(rng() * (i + 1)), t = deck[i]; deck[i] = deck[j]; deck[j] = t;
  }
  var identity = deck.slice(0, n); /* seat -> word id，从候选板抽不重复 */
  var st = seats.map(function(){ return {
    done:false, gaveUp:false, rank:0, questions:0, wrong:0, turns:0,
    asked:{}, qa:[], wrongGuesses:{}, score:0
  }; });
  var current = 0, finishedCount = 0, over = false, log = [];
  var pending = null; /* {seat,text,qKey,voters:[],answers:{seat:yes/no/unknown}} */
  var totals = seats.map(function(_, i){
    return (cfg.totals && cfg.totals[i]) | 0; }); /* 此前各局累计分 */
  var deadline = 0, local = { crossed:{}, guessPick:null, notesOpen:false, draft:"",
    zoom:false, handover:false, reactFx:null, boardMode:"cross" };
  /* crossed 按视角座位分别存（同屏每人一份笔记） */
  var crossedBy = seats.map(function(){ return {}; });
  function viewSeat(){ return cfg.sameScreen ? current : mySeat; }
  function armTimer(){ deadline = turnSec > 0 && !over ? Date.now() + turnSec*1000 : 0; }
  armTimer();
  function nextSeat(from){
    for(var k = 1; k <= n; k++){
      var s = (from + k) % n;
      if(!st[s].done) return s;
    }
    return -1;
  }
  function finishSeat(seat, correct){
    st[seat].done = true;
    st[seat].gaveUp = !correct;
    finishedCount++;
    if(correct){
      st[seat].rank = finishedCount;
      var rankBonus = [30,20,10,5,0,0][finishedCount-1] || 0;
      st[seat].score = Math.max(20, 120 - st[seat].questions*10
        - st[seat].wrong*15) + rankBonus;
    } else {
      st[seat].score = Math.max(0, 30 - st[seat].wrong*15);
    }
    if(finishedCount >= n){ over = true; current = -1; deadline = 0; }
    else { current = nextSeat(seat); armTimer(); }
    local.guessPick = null;
    if(cfg.sameScreen && !over && seats[current].human) local.handover = true;
  }
  function passTurn(seat){
    st[seat].turns++;
    if(st[seat].turns >= MAX_TURNS){
      log.push({ seat:seat, kind:"giveup",
        text:seats[seat].name + " 用完 " + MAX_TURNS + " 个回合，揭晓！" });
      finishSeat(seat, false);
      return;
    }
    current = nextSeat(seat);
    armTimer();
    local.guessPick = null;
    if(cfg.sameScreen && !over && seats[current].human) local.handover = true;
  }
  function ansLabel(a){ return a === "yes" ? "是" : a === "no" ? "不是" : "不知道"; }
  function resolvePending(){
    if(!pending) return;
    var p = pending; pending = null;
    var yes = 0, no = 0, detail = [];
    p.voters.forEach(function(v){
      var a = p.answers[v] || "unknown";
      if(a === "yes") yes++; else if(a === "no") no++;
      detail.push(seats[v].name + "：" + ansLabel(a));
    });
    var ans = yes > no ? true : no > yes ? false : null;
    var s = st[p.seat];
    s.questions++;
    if(p.qKey) s.asked[p.qKey] = 1;
    s.qa.push({ q:p.qKey, text:p.text, ans:ans });
    log.push({ seat:p.seat, kind:"ask",
      text:seats[p.seat].name + " 问：「" + p.text + "」→ "
        + (ans === null ? "大家不确定 🤔" : ans ? "是 ✅" : "不是 ❌")
        + "（" + detail.join("、") + "）" });
    sound(ans ? "good" : "bad");
    passTurn(p.seat);
  }
  function apply(action){
    if(over || !action) return false;
    if(action.t === "answer"){
      if(!pending) return false;
      var voter = action.seat;
      if(pending.voters.indexOf(voter) < 0) return false;
      if(["yes","no","unknown"].indexOf(action.ans) < 0) return false;
      if(cfg.sameScreen){
        pending.voters.forEach(function(v){ pending.answers[v] = action.ans; });
      } else {
        if(pending.answers[voter]) return false;
        pending.answers[voter] = action.ans;
      }
      if(pending.voters.every(function(v){ return pending.answers[v]; }))
        resolvePending();
      return true;
    }
    if(action.seat !== current) return false;
    if(pending && action.t !== "timeout") return false;
    var seat = action.seat, s = st[seat];
    if(action.t === "ask"){
      var text = String(action.text == null ? "" : action.text).trim().slice(0, 60);
      var qKey = questionByKey(action.q) ? action.q : recognizeQuestion(text);
      if(!text && qKey) text = questionByKey(qKey).text;
      if(!text) text = "（口头提问）";
      var voters = seats.map(function(_, i){ return i; })
        .filter(function(i){ return i !== seat; });
      var answers = {}, humanVoters = 0;
      voters.forEach(function(v){
        if(seats[v].human){ humanVoters++; return; }
        answers[v] = qKey
          ? (animalById(identity[seat]).a[qKey] ? "yes" : "no") : "unknown";
      });
      if(!humanVoters && !qKey){
        log.push({ seat:seat, kind:"confused",
          text:text === "（口头提问）"
            ? "🤖 单人模式没人听口头问题，打字问电脑吧（不消耗回合）。"
            : "🤖 电脑没听懂「" + text + "」，换个问法吧（不消耗回合）。" });
        sound("bad");
        return true; /* 保留输入框草稿方便改问法 */
      }
      local.draft = "";
      pending = { seat:seat, text:text, qKey:qKey, voters:voters, answers:answers };
      if(!humanVoters) resolvePending();
      return true;
    }
    if(action.t === "guess"){
      var g = animalById(action.animal);
      if(!g || s.wrongGuesses[action.animal]) return false;
      if(action.animal === identity[seat]){
        log.push({ seat:seat, kind:"win",
          text:"🎉 " + seats[seat].name + " 猜对了，就是「" + g.name + "」！" });
        sound("good");
        finishSeat(seat, true);
      } else {
        s.wrong++; s.wrongGuesses[action.animal] = 1;
        log.push({ seat:seat, kind:"wrong",
          text:seats[seat].name + " 猜「" + g.name + "」……不对，扣 15 分。" });
        sound("bad");
        passTurn(seat);
      }
      return true;
    }
    if(action.t === "timeout"){
      if(pending){
        log.push({ seat:seat, kind:"timeout",
          text:"⏰ 回答时间到，按已投的票结算。" });
        resolvePending();
        return true;
      }
      log.push({ seat:seat, kind:"timeout",
        text:"⏰ " + seats[seat].name + " 超时，跳过这一回合。" });
      passTurn(seat);
      return true;
    }
    return false;
  }
  /* 电脑候选集：只用自己的问答 + 看得见的他人身份 + 猜错记录 */
  function candidates(seat){
    var s = st[seat];
    return boardWords.filter(function(a){
      if(s.wrongGuesses[a.id]) return false;
      for(var i = 0; i < n; i++)
        if(i !== seat && identity[i] === a.id) return false;
      return s.qa.every(function(r){
        return !r.q || r.ans === null || !!a.a[r.q] === r.ans; });
    });
  }
  function aiAction(){
    if(over || current < 0 || pending) return null;
    var seat = current, s = st[seat], cands = candidates(seat);
    if(!cands.length){
      var pool = boardWords.filter(function(a){
        if(s.wrongGuesses[a.id]) return false;
        for(var i = 0; i < n; i++)
          if(i !== seat && identity[i] === a.id) return false;
        return true;
      });
      if(pool.length) return { t:"guess", seat:seat, animal:pool[0].id };
      return { t:"timeout", seat:seat };
    }
    if(cands.length === 1 || (cands.length === 2 && s.questions >= 5)
        || s.turns >= MAX_TURNS - 1)
      return { t:"guess", seat:seat, animal:cands[0].id };
    var best = null, bestScore = -1;
    QUESTIONS.forEach(function(q){
      if(s.asked[q.key]) return;
      var yes = cands.filter(function(a){ return a.a[q.key]; }).length;
      if(yes === 0 || yes === cands.length) return;
      var score = Math.min(yes, cands.length - yes);
      if(score > bestScore){ bestScore = score; best = q; }
    });
    if(!best) return { t:"guess", seat:seat, animal:cands[0].id };
    return { t:"ask", seat:seat, q:best.key, text:best.text };
  }
  function done(){
    if(!over) return null;
    var order = seats.map(function(_,i){ return i; }).sort(function(a,b){
      return st[b].score - st[a].score || st[a].questions - st[b].questions;
    });
    var lines = order.map(function(seat,i){
      var a = animalById(identity[seat]);
      return "第 " + (i+1) + " 名 " + seats[seat].name + "：头顶是 "
        + a.emoji + "「" + a.name + "」· 提问 " + st[seat].questions
        + " 次 · 猜错 " + st[seat].wrong + " 次 · 本局 ★" + st[seat].score
        + " · 累计 ★" + (totals[seat] + st[seat].score)
        + (st[seat].gaveUp ? "（未猜出）" : "");
    });
    return { title:"🎭 猜猜我是谁 · 结算",
      scores:st.map(function(s){ return s.score; }), lines:lines };
  }
  /* ---------- 渲染 ---------- */
  var lastPanel = null, lastSend = null, tickTimer = null;
  function seatCard(seat){
    var vs = viewSeat(), a = animalById(identity[seat]), s = st[seat];
    var isMe = seat === vs, hide = isMe && !s.done && !over;
    var card = hide
      ? '<div class="who-forehead unknown" aria-label="你头顶的词牌，未知">❓</div>'
        + '<div class="who-seat-animal">？？？</div>'
      : '<div class="who-forehead">' + a.emoji + '</div>'
        + '<div class="who-seat-animal">' + escFn(a.name) + '</div>';
    return '<div class="who-seat' + (seat === current && !over ? " now" : "")
      + (s.done ? " done" : "") + '" data-who-seat="' + seat + '">'
      + card
      + '<div class="who-seat-name">' + escFn(seats[seat].name)
      + (isMe ? "（我）" : "") + (seats[seat].human ? "" : " 🤖") + '</div>'
      + '<div class="who-seat-meta">'
      + (s.done ? (s.gaveUp ? "未猜出" : "已猜对 🏆") + " · 本局 ★" + s.score
                : "提问 " + s.questions + " · 猜错 " + s.wrong)
      + (totals[seat] ? " · 累计 ★" + (totals[seat] + s.score) : "")
      + '</div></div>';
  }
  function pendingHtml(){
    var p = pending;
    var rows = p.voters.map(function(v){
      var a = p.answers[v];
      return '<span class="who-vote' + (a ? " cast" : "") + '">'
        + escFn(seats[v].name) + (seats[v].human ? "" : " 🤖") + "："
        + (a ? ansLabel(a) : "等待回答…") + '</span>';
    }).join("");
    var canAnswer = false, answerSeat = -1;
    if(cfg.sameScreen){ canAnswer = true; answerSeat = p.voters[0]; }
    else if(mySeat >= 0 && p.voters.indexOf(mySeat) >= 0 && !p.answers[mySeat]){
      canAnswer = true; answerSeat = mySeat;
    }
    var btns = canAnswer
      ? '<div class="who-answer-row"><span>'
        + (cfg.sameScreen ? "大家一起回答：" : "你的回答：") + '</span>'
        + [["yes","✅ 是"],["no","❌ 不是"],["unknown","🤔 不知道"]].map(function(x){
            return '<button type="button" class="btn who-answer" data-who-answer="'
              + x[0] + '" data-who-voter="' + answerSeat + '">' + x[1] + '</button>';
          }).join("") + '</div>'
      : '<p class="hint">'
        + (mySeat === p.seat ? "等大家回答…多数决定结果。"
            : "你已回答，等其他人…") + '</p>';
    return '<div class="who-pending"><div class="who-act-head">'
      + escFn(seats[p.seat].name) + ' 问：「' + escFn(p.text) + '」</div>'
      + '<div class="who-votes">' + rows + '</div>' + btns + '</div>';
  }
  function render(el, sendAction){
    lastPanel = el; lastSend = sendAction;
    var vs = viewSeat();
    var myTurn = !over && current >= 0 && seats[current].human
      && (cfg.sameScreen || current === mySeat) && !local.handover;
    var remain = deadline ? Math.max(0, Math.ceil((deadline - Date.now())/1000)) : null;
    var crossed = crossedBy[vs >= 0 ? vs : 0] || {};
    var remainCount = boardWords.filter(function(a){ return !crossed[a.id]; }).length;
    var board = boardWords.map(function(a){
      var off = !!crossed[a.id];
      return '<button type="button" class="who-tile' + (off ? " off" : "")
        + (local.guessPick === a.id ? " pick" : "") + '" data-who-tile="' + a.id
        + '" aria-pressed="' + (off ? "true" : "false") + '">'
        + '<span class="who-tile-emoji">' + a.emoji + '</span>'
        + '<span>' + escFn(a.name) + '</span>'
        + '<span class="who-tile-cat">' + escFn(catById(a.cat).name) + '</span></button>';
    }).join("");
    var myQa = vs >= 0 ? st[vs].qa.map(function(r){
      return '<div class="who-qa-row"><span>' + escFn(r.text) + '</span><b class="'
        + (r.ans === null ? "unk" : r.ans ? "yes" : "no") + '">'
        + (r.ans === null ? "大家不确定 🤔" : r.ans ? "是 ✅" : "不是 ❌") + '</b></div>';
    }).join("") : "";
    var logHtml = log.slice(-8).map(function(l){
      return '<div class="who-log-row">' + escFn(l.text) + '</div>';
    }).join("");
    el.innerHTML =
      '<div class="who-wrap">'
      + '<div class="who-top"><span class="who-turn">'
      + (over ? "🏁 本局结束"
          : pending ? "🎭 " + escFn(seats[pending.seat].name) + " 提问中，等大家回答"
          : "🎭 " + escFn(seats[current].name) + " 正在"
            + (seats[current].human ? "提问 / 猜测" : "思考…"))
      + '</span>'
      + (remain != null && !over
          ? '<span class="who-clock' + (remain <= 10 ? " low" : "")
            + '" data-who-clock>' + remain + ' 秒</span>' : "")
      + '<span class="who-sub">词组：'
      + cats.map(function(id){ return catById(id).name; }).join("、")
      + ' · 独立派对游戏</span></div>'
      + (local.reactFx ? '<div class="who-react-fx">' + escFn(local.reactFx) + '</div>' : "")
      + '<div class="who-seats">' + seats.map(function(_,i){ return seatCard(i); }).join("") + '</div>'
      + '<div class="who-board-head"><b>候选词牌</b>'
      + '<span>剩余候选 ' + remainCount + ' / 24 · 点牌划掉/恢复（个人笔记）</span>'
      + '<span class="who-tools">'
      + '<button type="button" class="btn ghost sm" data-who-mode="cross" aria-pressed="'
      + (local.boardMode === "cross") + '">✏️ 划掉模式</button>'
      + '<button type="button" class="btn ghost sm" data-who-mode="guess" aria-pressed="'
      + (local.boardMode === "guess") + '">🎯 猜测模式</button>'
      + '<button type="button" class="btn ghost sm" data-who-notes>📝 笔记</button>'
      + '<button type="button" class="btn ghost sm" data-who-zoom>🔍 放大看牌</button>'
      + '</span></div>'
      + '<div class="who-board">' + board + '</div>'
      + (local.notesOpen
          ? '<div class="who-notes"><h4>📝 我的问答笔记</h4>'
            + (myQa || '<p class="hint">还没提过问题。</p>')
            + '<h4>牌桌动态</h4>' + (logHtml || '<p class="hint">暂无。</p>') + '</div>'
          : '<div class="who-log">' + logHtml + '</div>')
      + '<div class="who-actions">'
      + (over ? '<p class="hint">结算中…</p>'
        : pending ? pendingHtml()
        : myTurn
          ? '<div class="who-act-head">轮到你了：自己想一个是非问题问大家，或直接猜你是谁</div>'
            + '<div class="who-ask-row">'
            + '<input type="text" class="who-ask-input" data-who-input maxlength="60"'
            + ' placeholder="比如：我是哺乳动物吗？（也可留空，口头问）" value="'
            + escFn(local.draft) + '" aria-label="输入你的问题">'
            + '<button type="button" class="btn rose" data-who-askbtn>问好了，请大家回答</button></div>'
            + '<div class="who-guess-row">'
            + '<span>' + (local.guessPick
                ? "已选「" + escFn(animalById(local.guessPick).name) + "」"
                : "切到🎯猜测模式点候选牌选中，再点猜测") + '</span>'
            + '<button type="button" class="btn rose" data-who-guess'
            + (local.guessPick ? "" : " disabled") + '>🎯 猜我就是它</button></div>'
            + '<p class="hint">大家点「是 / 不是 / 不知道」投票，多数决定；猜对按提问数计分（问得越少分越高），猜错扣 15 分并轮到下一位；每人最多 ' + MAX_TURNS + ' 个回合。</p>'
          : '<p class="hint">' + (current >= 0
              ? "等 " + escFn(seats[current].name) + " 行动…你可以先划掉候选牌做笔记。"
              : "") + '</p>')
      + '<div class="who-reacts"><span>表情</span>'
      + ["😂","👏","🤔","🎉","😱"].map(function(e){
          return '<button type="button" class="who-react" data-who-react="'
            + e + '" aria-label="发送表情 ' + e + '">' + e + '</button>';
        }).join("") + '</div>'
      + '</div>'
      + (local.zoom
          ? '<div class="who-zoom-mask" data-who-zoom-close><div class="who-zoom">'
            + '<h3>候选词牌（点任意处关闭）</h3><div class="who-board big">' + board
            + '</div></div></div>' : "")
      + (local.handover && !over
          ? '<div class="who-handover"><div class="who-handover-card">'
            + '<div class="who-handover-emoji">🎭</div>'
            + '<h3>请把设备传给 ' + escFn(seats[current].name) + '</h3>'
            + '<p>其他人请不要偷看哦——你的词牌只有别人能看见。</p>'
            + '<button type="button" class="btn rose" data-who-ready>我是 '
            + escFn(seats[current].name) + '，开始</button></div></div>' : "")
      + '</div>';
    bind(el, sendAction);
    startTick(el, sendAction);
  }
  function bind(el, sendAction){
    el.querySelectorAll("[data-who-tile]").forEach(function(b){
      b.onclick = function(){
        var vs = viewSeat(); if(vs < 0) return;
        var id = b.dataset.whoTile;
        if(local.boardMode === "guess"){
          local.guessPick = local.guessPick === id ? null : id;
        } else {
          crossedBy[vs][id] = !crossedBy[vs][id];
          if(!crossedBy[vs][id]) delete crossedBy[vs][id];
          if(local.guessPick === id && crossedBy[vs][id]) local.guessPick = null;
        }
        render(el, sendAction);
      };
    });
    var inp = el.querySelector("[data-who-input]");
    if(inp){
      inp.oninput = function(){ local.draft = inp.value; };
      inp.onkeydown = function(e){
        if(e.key === "Enter"){ e.preventDefault();
          sendAction({ t:"ask", seat:current, text:inp.value }); }
      };
    }
    var ab = el.querySelector("[data-who-askbtn]");
    if(ab) ab.onclick = function(){
      sendAction({ t:"ask", seat:current, text:inp ? inp.value : "" });
    };
    el.querySelectorAll("[data-who-answer]").forEach(function(b){
      b.onclick = function(){
        sendAction({ t:"answer", seat:+b.dataset.whoVoter, ans:b.dataset.whoAnswer });
      };
    });
    var gb = el.querySelector("[data-who-guess]");
    if(gb) gb.onclick = function(){
      if(local.guessPick)
        sendAction({ t:"guess", seat:current, animal:local.guessPick });
    };
    el.querySelectorAll("[data-who-mode]").forEach(function(b){
      b.onclick = function(){ local.boardMode = b.dataset.whoMode; render(el, sendAction); };
    });
    var nb = el.querySelector("[data-who-notes]");
    if(nb) nb.onclick = function(){ local.notesOpen = !local.notesOpen; render(el, sendAction); };
    var zb = el.querySelector("[data-who-zoom]");
    if(zb) zb.onclick = function(){ local.zoom = true; render(el, sendAction); };
    var zm = el.querySelector("[data-who-zoom-close]");
    if(zm) zm.onclick = function(){ local.zoom = false; render(el, sendAction); };
    var rb = el.querySelector("[data-who-ready]");
    if(rb) rb.onclick = function(){
      local.handover = false; armTimer(); render(el, sendAction);
    };
    el.querySelectorAll("[data-who-react]").forEach(function(b){
      b.onclick = function(){
        var e = b.dataset.whoReact;
        showReact((viewSeat() >= 0 ? seats[viewSeat()].name : "观众") + " " + e);
        if(cfg.onReact) cfg.onReact(e);
      };
    });
  }
  function showReact(text){
    local.reactFx = text;
    if(lastPanel && lastSend) render(lastPanel, lastSend);
    setTimeout(function(){
      local.reactFx = null;
      if(lastPanel && lastSend && document.body.contains(lastPanel))
        render(lastPanel, lastSend);
    }, 1800);
  }
  function startTick(el, sendAction){
    if(tickTimer) clearInterval(tickTimer);
    if(over || !deadline) return;
    tickTimer = setInterval(function(){
      if(!document.body.contains(el)){ clearInterval(tickTimer); return; }
      var remain = Math.max(0, Math.ceil((deadline - Date.now())/1000));
      var clock = el.querySelector("[data-who-clock]");
      if(clock){
        clock.textContent = remain + " 秒";
        clock.classList.toggle("low", remain <= 10);
      }
      if(remain <= 0 && !over && current >= 0 && !local.handover){
        clearInterval(tickTimer);
        if(cfg.onTimeout) cfg.onTimeout(current);
      }
    }, 250);
  }
  if(cfg.sameScreen && seats[0].human) local.handover = true;
  return {
    apply: apply,
    actor: function(){ return over ? -1 : current; },
    aiAction: aiAction,
    done: done,
    progressText: function(){
      return "已猜对 " + st.filter(function(s){ return s.done && !s.gaveUp; }).length
        + "/" + n + " 人";
    },
    myScore: function(){ return mySeat >= 0 ? st[mySeat].score : 0; },
    render: render,
    showReact: showReact,
    /* 测试/调试用（不渲染到 UI） */
    _state: function(){
      return { identity:identity.slice(), current:current, over:over,
        pending:pending ? { seat:pending.seat, text:pending.text,
          qKey:pending.qKey, voters:pending.voters.slice(),
          answers:Object.assign({}, pending.answers) } : null,
        totals:totals.slice(), cats:cats.slice(),
        board:boardWords.map(function(w){ return w.id; }),
        st:st.map(function(s){ return { done:s.done, gaveUp:s.gaveUp,
          questions:s.questions, wrong:s.wrong, turns:s.turns, score:s.score,
          qa:s.qa.slice() }; }),
        candidates:function(seat){
          return candidates(seat).map(function(a){ return a.id; });
        } };
    }
  };
}
root.ParkTable.whoami = createEngine;
root.ParkWhoAmI = { ANIMALS:ANIMALS, QUESTIONS:QUESTIONS, CATEGORIES:CATEGORIES,
  WORDS:WORDS, WORD_BANKS:WORD_BANKS, boardFor:boardFor, normCats:normCats,
  animalById:animalById, wordById:wordById, create:createEngine,
  recognize:recognizeQuestion };

/* ---------- 本地模式：单人（你+3电脑）/ 同屏（2-4真人轮流交接） ---------- */
function startLocalSetup(mp){
  var panel = document.querySelector("#gamePanel");
  var selected = ["animal"];
  function draw(){
    panel.innerHTML = '<div class="who-wrap"><div class="who-actions who-setup">'
      + '<div class="who-act-head">🎭 猜猜我是谁 · 选词组类型（可单选、多选）</div>'
      + '<div class="who-cat-row">'
      + CATEGORIES.map(function(c){
          var on = selected.indexOf(c.id) >= 0;
          return '<button type="button" class="who-cat' + (on ? " on" : "")
            + '" data-who-cat="' + c.id + '" aria-pressed="' + on + '">'
            + c.icon + " " + c.name + (on ? " ✓" : "") + '</button>';
        }).join("")
      + '<button type="button" class="who-cat" data-who-cat-all>全选</button></div>'
      + '<p class="hint">已选 ' + selected.length + ' 类'
      + (selected.length ? "：" + selected.map(function(id){
          return catById(id).name; }).join("、") : "，至少选一类才能开始")
      + '。候选板 24 张，多选按类均衡抽取。</p>'
      + '<div class="row-btns"><button type="button" class="btn rose" data-who-start'
      + (selected.length ? "" : " disabled") + '>开始游戏</button></div>'
      + '</div></div>';
    panel.querySelectorAll("[data-who-cat]").forEach(function(b){
      b.onclick = function(){
        var id = b.dataset.whoCat, i = selected.indexOf(id);
        if(i >= 0) selected.splice(i, 1); else selected.push(id);
        draw();
      };
    });
    panel.querySelector("[data-who-cat-all]").onclick = function(){
      selected = CATEGORIES.map(function(c){ return c.id; }); draw();
    };
    panel.querySelector("[data-who-start]").onclick = function(){
      if(selected.length) startLocal(mp, null, normCats(selected));
    };
  }
  draw();
}
function startLocal(mp, totals, cats){
  var panel = document.querySelector("#gamePanel");
  var seats, mySeat = 0, sameScreen = false;
  if(mp){
    sameScreen = true;
    seats = (window.state && state.players && state.players.length
      ? state.players : [{name:"玩家1"},{name:"玩家2"}])
      .map(function(p){ return { name:p.name, human:true, id:null }; });
  } else {
    var aiNames = ["兔子·跳跳","熊猫·圆圆","浣熊·阿浣"];
    seats = [{ name:(window.state && state.myName) || "我", human:true, id:null }]
      .concat(aiNames.map(function(nm){ return { name:nm + "（电脑）", human:false, id:null }; }));
  }
  totals = seats.map(function(_, i){ return (totals && totals[i]) | 0; });
  var engine = createEngine({ seed:Math.floor(Math.random()*4294967295),
    seats:seats, mySeat:mySeat,
    cfg:{ sameScreen:sameScreen, whoSec:60, totals:totals, whoCats:normCats(cats),
      onTimeout:function(seat){ act({ t:"timeout", seat:seat }); } } });
  function act(action){
    if(!engine.apply(action)) return;
    engine.render(panel, act);
    var d = engine.done();
    if(d){
      var newTotals = totals.map(function(t, i){ return t + (d.scores[i] || 0); });
      if(typeof showResult === "function"){
        showResult(panel, d.title, d.scores[mySeat] || 0, d.lines,
          function(){ startLocal(mp, newTotals, cats); });
        var rb = panel.querySelector("#replayBtn");
        if(rb) rb.textContent = "下一局";
      }
      return;
    }
    maybeAI();
  }
  function maybeAI(){
    var actor = engine.actor();
    if(actor < 0 || seats[actor].human) return;
    setTimeout(function(){
      if(!document.body.contains(panel)) return;
      if(engine.actor() !== actor || seats[actor].human) return;
      var a = engine.aiAction();
      if(a) act(a);
    }, 900);
  }
  engine.render(panel, act);
  maybeAI();
}
root.gameWhoAmI = function(){ startLocalSetup(false); };
root.gameWhoAmIMP = function(){ startLocalSetup(true); };
})(window);
