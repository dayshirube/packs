"use strict";
// 文部科学省「日本食品標準成分表（八訂）増補2023年」第2章。2026-03-27訂正版。
// 配列は食品番号、可食部100g当たりの kcal・たんぱく質・脂質・炭水化物。Trは計算時に0gとした。
const FOOD_TABLE_URL = "https://www.mext.go.jp/a_menu/syokuhinseibun/mext_00001.html";
const FOOD = {
  "ごはん": ["01088", 156, 2.5, 0.3, 37.1],
  "鶏もも肉（皮なし）": ["11224", 113, 19, 5, 0],
  "卵": ["12004", 142, 12.2, 10.2, 0.4],
  "玉ねぎ": ["06153", 33, 1, 0.1, 8.4],
  "しょうゆ": ["17007", 76, 7.7, 0, 7.9],
  "みりん": ["16025", 241, 0.3, 0, 43.2],
  "砂糖": ["03003", 391, 0, 0, 99.3],
  "だし汁": ["17021", 2, 0.3, 0, 0.3],
  "牛もも薄切り": ["11075", 148, 19.6, 8.6, 0.4],
  "じゃがいも": ["02017", 59, 1.8, 0.1, 17.3],
  "にんじん": ["06214", 32, 0.7, 0.2, 8.8],
  "木綿豆腐": ["04032", 73, 7, 4.9, 1.5],
  "ゴーヤー": ["06205", 15, 1, 0.1, 3.9],
  "豚バラ肉": ["11129", 366, 14.4, 35.4, 0.1],
  "ごま油": ["14002", 890, 0, 100, 0],
  "塩": ["17012", 0, 0, 0, 0],
};
const SEASONINGS = new Set(["しょうゆ", "みりん", "砂糖", "だし汁", "ごま油", "塩"]);
const ALIASES = {
  "ごはん": ["ご飯", "白ご飯", "白米", "米"], "卵": ["たまご", "玉子", "鶏卵"],
  "鶏もも肉（皮なし）": ["鶏もも肉", "鶏もも", "とりもも肉"],
  "牛もも薄切り": ["牛もも肉", "牛薄切り肉", "牛肉"], "豚バラ肉": ["豚バラ", "豚ばら肉"],
  "玉ねぎ": ["たまねぎ", "玉葱"], "木綿豆腐": ["豆腐", "もめん豆腐"],
  "にんじん": ["人参"], "ゴーヤー": ["ゴーヤ", "にがうり", "苦瓜"],
  "じゃがいも": ["ジャガイモ", "馬鈴薯"], "しょうゆ": ["醤油", "しょう油", "濃口しょうゆ"],
  "だし汁": ["だし", "出汁", "和風だし"], "みりん": ["本みりん"], "砂糖": ["上白糖"], "塩": ["食塩"],
};
const PHOTOS = {
  oyakodon: {file:"oyakodon", author:"[puamelia]", license:"CC BY-SA 2.0", terms:"https://creativecommons.org/licenses/by-sa/2.0/", source:"https://commons.wikimedia.org/wiki/File:Oyakodon_by_-puamelia-.jpg"},
  nikujaga: {file:"nikujaga", author:"ノボホショコロトソ", license:"CC BY 4.0", terms:"https://creativecommons.org/licenses/by/4.0/", source:"https://commons.wikimedia.org/wiki/File:Nikujaga_肉じゃが.jpg"},
  champuru: {file:"champuru", author:"Ippei Suzuki", license:"CC BY 2.0", terms:"https://creativecommons.org/licenses/by/2.0/", source:"https://commons.wikimedia.org/wiki/File:Goya_Champuru_1.jpg"},
};
const PRESETS = [
  {
    id:"oyakodon", name:"鶏と玉ねぎの親子丼", minutes:15, photo:"oyakodon",
    items:[["ごはん",150],["鶏もも肉（皮なし）",80],["卵",50],["玉ねぎ",50],["だし汁",60],["しょうゆ",8],["みりん",8]],
    steps:["鶏肉を小さめの一口大に切り、玉ねぎを薄切りにする。","小鍋にだし汁、しょうゆ、みりんと玉ねぎを入れて温め、鶏肉を足して中心まで火を通す。","溶き卵を回し入れ、ふたをして好みの固さまで加熱し、ごはんにのせる。"],
    sourceTitle:"☆親子丼☆ ／ ☆栄養士のれしぴ☆（Cookpad）", url:"https://cookpad.com/jp/recipes/18442207",
    popularity:"参考レシピがCookpadの25周年集計で累計閲覧数の上位5品に選出（2023年発表）",
    popularityUrl:"https://news.cookpad.com/articles/50358",
  },
  {
    id:"nikujaga", name:"じゃがいもと牛肉の肉じゃが", minutes:30, photo:"nikujaga",
    video:{title:"至高の無水肉じゃが",author:"料理研究家リュウジのバズレシピ",source:"https://www.youtube.com/watch?v=h67vdKlPGzg",caption:"豚バラと野菜の水分で煮る別の作り方です。この画面の材料とPFCは、牛肉とだし汁で作る分量に対応します。"},
    items:[["じゃがいも",130],["牛もも薄切り",65],["にんじん",35],["玉ねぎ",50],["だし汁",120],["しょうゆ",12],["みりん",10],["砂糖",3]],
    steps:["じゃがいもとにんじんは食べやすい大きさに、玉ねぎはくし形に切る。","鍋に野菜、だし汁、みりん、砂糖、しょうゆを入れ、沸いたら牛肉を広げて加える。","落としぶたをして弱めの火で煮る。肉に火が通り、じゃがいもに竹串がすっと通れば盛り付ける。"],
    sourceTitle:"肉じゃが ／ なおモカ（Cookpad）", url:"https://cookpad.com/jp/recipes/17564487",
    popularity:"参考レシピが2024年のつくれぽ集計で1位（2025年発表）",
    popularityUrl:"https://news.cookpad.com/articles/59137",
  },
  {
    id:"champuru", name:"豆腐とゴーヤーのチャンプルー", minutes:20, photo:"champuru",
    items:[["木綿豆腐",100],["ゴーヤー",70],["豚バラ肉",40],["卵",50],["ごま油",3],["しょうゆ",4],["塩",0.4]],
    steps:["豆腐の水気を拭く。ゴーヤーは種とわたを取り除いて薄切りにし、豚肉は短く切る。","ごま油を熱したフライパンで豆腐に焼き色を付け、一度取り出す。豚肉とゴーヤーを炒める。","豚肉に火が通ったら豆腐を戻す。しょうゆと塩で味を付け、溶き卵を加えて火を通す。"],
    sourceTitle:"ゴーヤーチャンプルー ／ 土井善晴（みんなのきょうの料理）",
    url:"https://www.kyounoryouri.jp/recipe/605525_ゴーヤーチャンプルー.html",
    popularity:"参考レシピのマイレシピ登録401件（2026年12月2日確認）",
    popularityUrl:"https://www.kyounoryouri.jp/recipe/605525_ゴーヤーチャンプルー.html",
  },
].map(recipe => {
  const nutrition = {kcal:0, p:0, f:0, c:0};
  const ingredients = recipe.items.map(([name, grams]) => {
    const [, kcal, p, f, c] = FOOD[name];
    for (const [key, value] of Object.entries({kcal, p, f, c})) nutrition[key] += value * grams / 100;
    return {name, amount:grams + " g", seasoning:SEASONINGS.has(name)};
  });
  return {...recipe, ingredients, nutrition, basis:"日本食品標準成分表（八訂）増補2023年の材料別の値から概算。掲載分量は食卓の1人分。"};
});
