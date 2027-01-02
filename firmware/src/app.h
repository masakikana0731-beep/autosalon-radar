// 本体（main.cpp）と描画（ui.cpp）で共有する状態の宣言。
#pragma once
#include "model.h"
#include "theme.h"
#include <vector>
#include <time.h>

#include <M5GFX.h>

struct Settings {
  float rangeM = 200;        // レーダーの半径(m)。ボタンでは RANGES の段階、画面を長押ししてなぞると段階の間も選べる
  uint8_t filterMin = 1;     // 表示するお気に入りレベルの下限（0=全部）
  uint8_t brightIdx = 1;     // BRIGHTS の添字
  bool chargeFast = true;    // true: 充電425mA / false: 185mA（工場出荷）
  bool autoOff = true;       // 腕を下げたら/無操作で消灯
  bool sweep = true;         // スイープアニメーション
  bool standbyClock = true;  // 待機画面に時刻と次の出番を重ねる
  uint8_t themeIdx = 0;
};

enum class Screen : uint8_t { Radar, List, Status };

struct Blip {
  int x, y;
  int lead;                  // 代表として描く出演の添字
  std::vector<int> members;  // 同じ位置の出演
  float bearing;
  bool edge;                 // レンジ外（縁に張り付け）
};

extern const char* FW_VERSION;
extern Settings settings;
extern Venue venue;
extern std::vector<Item> items;
extern Location loc;
extern bool demoMode;
extern int64_t dataSavedAt;
extern String lastMsg;
extern uint32_t lastMsgUntil;
extern std::vector<int> popupIdx;
extern uint32_t popupUntil;
extern int popupSel;  // 吹き出しの中で選んでいる人（popupIdx の添字）。A長押し・Bはこの人に効く
bool popupActive();
bool inPopupBox(int x, int y);  // 最後に描いた吹き出しの枠の中か   // 吹き出しが出ていて、番号が今の items の範囲内か
extern int trackId;  // 追いかけ中の出演のid（-1 = なし）
extern std::vector<Blip> blips;
extern int W, H, CX, CY;
extern String radarProfile;
extern uint32_t radarBuildUs, radarBuilds;  // 地図・会場の層を描き直した時間と回数
extern bool hasCustomTheme;  // スマホから送った見た目が保存されているか  // 描画の重さの内訳（シリアル表示用）

extern const float RANGES[];
extern const int NRANGES;
extern const float RANGE_MIN, RANGE_MAX;
extern bool zoomDragging;  // 指でなめらかにズーム中（地図は描き直さず拡大縮小して見せる）
int rangeStepIdx(float m);  // いちばん近い段階
extern const uint8_t BRIGHTS[];
extern const int NBRIGHTS;
static const int R_OUTER = 226;  // 画面の円
static const int R_PLOT = 196;   // レンジ端の半径
static const uint16_t C_BG = 0x0000;

// ハードウェア依存（本体は main.cpp、PCプレビューは tools/preview で実装）
int hwBatteryLevel();
int hwBatteryMv();
bool hwCharging();
bool hwBleConnected();
String hwBleName();

// ui.cpp
uint16_t rgb(uint8_t r, uint8_t g, uint8_t b);
uint16_t scale565(uint8_t r, uint8_t g, uint8_t b, float k);
void favRGB(uint8_t fav, uint8_t& r, uint8_t& g, uint8_t& b);
void localTm(struct tm& out);
String areaLabel(const String& id);
bool bearingTo(const Item& it, float& bearing, float& dist);
void drawRadar(M5Canvas& g, int64_t now);
void drawList(M5Canvas& g, int64_t now);
void drawStatus(M5Canvas& g, int64_t now);
void drawOverlay(M5Canvas& g, int64_t now);
bool hasWallpaper();
void clearWallpaper();
bool setWallpaper(const uint8_t* data, size_t len, String& err);  // 待機画面の画像（JPEG/PNG）
void drawStandby(M5Canvas& g, int64_t now);
bool parseBasemap(const char* json, size_t len);  // 下に敷く地図（data/basemap.json の形式）
int basemapLines();
bool basemapMatchesVenue();
bool parseBoothMap(const char* json, size_t len);  // ブースの区画（data/booths.json の形式）
int boothMapCount();
