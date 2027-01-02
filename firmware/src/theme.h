// 見た目の設定（テーマ）。色・大きさ・表示する項目をここに集める。
// 既定値は今の見た目（0.3.4）と同じ。スマホやPCから {"theme": {...}} を送ると、
// 書き込み直さずに変えられる（本体の /theme.json に保存。{"theme": null} で既定に戻す）。
// キーの一覧は docs/ui-theme.md。
#pragma once
#include <stdint.h>
#include <ArduinoJson.h>

struct C3 { uint8_t r, g, b; };

struct Theme {
  // ---- レーダーの背景 ----
  C3 bgCenter = {0, 26, 9};      // 円の中心の地の色（外へ向かって bgEdge へ）
  C3 bgEdge = {0, 10, 3};
  C3 grid = {0, 95, 30};         // リング外周・30度目盛り
  C3 gridDim = {0, 55, 18};      // 内側のリング・十字・5度目盛り
  C3 north = {130, 255, 150};    // 「N」
  C3 ringLabel = {60, 190, 90};  // 距離の文字
  C3 ringLabelBg = {0, 18, 6};
  // ---- スイープ ----
  C3 sweep = {40, 255, 90};      // 尾の光
  C3 sweepLine = {170, 255, 190};
  float sweepSec = 4.0f;         // 1周の秒数
  float sweepTrail = 60.0f;      // 尾の長さ（度）
  float sweepGlow = 0.40f;       // 尾の明るさ（0〜1）
  // ---- 会場の枠 ----
  C3 hallEdge = {40, 220, 130};
  C3 hallHere = {0, 120, 60};    // 今いるホールの塗り
  C3 hallLabel = {70, 190, 120};
  C3 hallLabelHere = {90, 220, 130};
  C3 booth = {0, 110, 55};
  int boothMaxRange = 200;       // このレンジ(m)以下でブースを描く
  // ---- ブース（data/booths.json の区画）とホールの色分け ----
  bool zoneColors = false;       // true: 公式マップと同じ地区ごとの色（西=赤・中央=緑・東=青・北=橙）で塗る
  C3 zoneDeep[4] = {{192, 32, 43}, {12, 122, 82}, {11, 79, 168}, {180, 95, 0}};      // ブースの上面（ホール1-3/4-6/7-8/9-11）
  C3 zoneLight[4] = {{255, 141, 141}, {98, 216, 166}, {125, 182, 255}, {255, 179, 71}};  // 縁・ホールの枠
  float boothLift = 2.0f;        // ブースを立体に見せる高さ（m、0で平ら）
  int boothTextRange = 100;      // このレンジ(m)以下でロゴ（と社名）を載せる
  bool boothNames = false;       // ロゴのないブースに社名の文字を載せるか
  // ---- 下に敷く地図（OpenStreetMap、data/basemap.json） ----
  C3 mapBuilding = {0, 22, 15};      // 建物の塗り
  C3 mapBuildingEdge = {0, 52, 34};  // 建物の縁
  C3 mapRoad = {0, 42, 28};
  C3 mapRoadMajor = {0, 66, 44};
  C3 mapPath = {0, 32, 22};
  C3 mapRail = {70, 95, 82};
  C3 mapWater = {0, 18, 42};
  C3 mapPark = {0, 28, 12};
  C3 mapParking = {0, 22, 16};
  // ---- 上下の情報パネル ----
  float panelShade = 0.35f;      // パネルの下の明るさ（0=真っ黒、1=そのまま）
  C3 panelEdge = {0, 120, 70};
  // ---- ビーコン・記号 ----
  C3 fav[4] = {{150, 150, 150}, {70, 150, 255}, {255, 110, 190}, {255, 45, 45}};  // Lv0灰 / Lv1青 / Lv2ピンク / Lv3赤
  C3 seenMark = {90, 255, 120};
  C3 me = {255, 255, 255};
  C3 meRing = {200, 255, 200};
  C3 arrow = {140, 255, 160};    // 次の出番の方向矢印
  int blipR = 10;                // ビーコンの大きさ（半径px）
  float seenDim = 0.5f;          // 見た済みの明るさ
  // ---- 文字 ----
  C3 text = {255, 255, 255};
  C3 textSub = {200, 210, 200};  // リストの2行目
  C3 textDim = {150, 170, 150};  // 「データ未受信」など
  C3 where = {170, 200, 170};    // 最下部の現在地
  C3 title = {120, 255, 140};    // 画面の見出し
  C3 warn = {255, 200, 0};       // デモ表示・時計未設定
  C3 batOk = {160, 220, 160};
  C3 batLow = {255, 80, 80};
  C3 bleOn = {90, 180, 255};
  C3 bleOff = {100, 125, 100};
  C3 setting = {255, 220, 120};  // 状態画面の操作行
  C3 popupEdge = {90, 255, 120};
  C3 popupBg = {0, 30, 10};
  C3 toastBg = {40, 40, 0};
  C3 toastText = {255, 230, 120};
  int sizeClock = 28;            // 文字の大きさ（px、16〜40）
  int sizeName = 24;             // 次の出番の名前
  int sizeLine = 20;             // 次の出番の2行目・リストの名前
  int sizeSmall = 16;
  // ---- 表示する項目 ----
  bool showNorth = true;
  bool showTicks = true;         // 外周の目盛り
  bool showHalls = true;         // ホール枠
  bool showHallLabels = true;
  bool showRingLabels = true;
  bool showClock = true;
  bool showStatusRow = true;     // 電池・BT
  bool showNext = true;          // 下部の次の出番
  bool showNearest = true;       // 「近: 〜」
  bool showWhere = true;         // 最下部の現在地
  bool showCount = true;         // 同じ場所の件数
  bool showMap = true;           // 下に地図を敷く
  bool showRipple = true;        // 自分の位置から広がる波紋
};

extern Theme theme;
extern uint32_t themeVersion;  // 変わるたびに増える（描画側が背景や文字画像を作り直す）

// 本体のボタンで切り替える見た目のセット。中身は theme.cpp の THEME_PRESETS（JSON）で、ここを直せば変えられる。
// 0=緑（標準・0.3.4と同じ）。スマホから送った見た目は「カスタム」として最後に加わる。
extern const int NPRESETS;
const char* presetName(int i);
void presetTheme(int i, Theme& t);

// obj のキーだけ既定値から上書きする。不明なキーは無視し、names に読めたキー数を返す。
int applyTheme(JsonObjectConst obj, Theme& t);
void resetTheme();
