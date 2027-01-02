#include "theme.h"
#include <string.h>
#include <stdlib.h>

Theme theme;
uint32_t themeVersion = 1;

void resetTheme() {
  theme = Theme();
  themeVersion++;
}

// "#28ff5a" / "28ff5a" / [40,255,90] を受け付ける
static bool readColor(JsonVariantConst v, C3& out) {
  if (v.is<const char*>()) {
    const char* s = v.as<const char*>();
    if (*s == '#') s++;
    if (strlen(s) != 6) return false;
    char* end;
    long n = strtol(s, &end, 16);
    if (*end) return false;
    out = {(uint8_t)(n >> 16), (uint8_t)(n >> 8), (uint8_t)n};
    return true;
  }
  JsonArrayConst a = v.as<JsonArrayConst>();
  if (!a.isNull() && a.size() == 3) {
    out = {(uint8_t)(a[0] | 0), (uint8_t)(a[1] | 0), (uint8_t)(a[2] | 0)};
    return true;
  }
  return false;
}

template <typename T>
static bool readNum(JsonVariantConst v, T& out, T lo, T hi) {
  if (!v.is<float>() && !v.is<int>()) return false;
  T x = v.as<T>();
  out = x < lo ? lo : (x > hi ? hi : x);
  return true;
}

static bool readBool(JsonVariantConst v, bool& out) {
  if (!v.is<bool>()) return false;
  out = v.as<bool>();
  return true;
}

int applyTheme(JsonObjectConst o, Theme& t) {
  int n = 0;
#define COL(k) n += readColor(o[#k], t.k)
#define NUM(k, lo, hi) n += readNum(o[#k], t.k, (decltype(t.k))(lo), (decltype(t.k))(hi))
#define FLAG(k) n += readBool(o[#k], t.k)
  COL(bgCenter); COL(bgEdge); COL(grid); COL(gridDim); COL(north); COL(ringLabel); COL(ringLabelBg);
  COL(sweep); COL(sweepLine);
  NUM(sweepSec, 1, 30); NUM(sweepTrail, 5, 180); NUM(sweepGlow, 0, 1);
  COL(hallEdge); COL(hallHere); COL(hallLabel); COL(hallLabelHere); COL(booth);
  NUM(boothMaxRange, 0, 800);
  COL(mapBuilding); COL(mapBuildingEdge); COL(mapRoad); COL(mapRoadMajor); COL(mapPath); COL(mapRail);
  COL(mapWater); COL(mapPark); COL(mapParking); NUM(panelShade, 0, 1); COL(panelEdge);
  COL(seenMark); COL(me); COL(meRing); COL(arrow);
  NUM(blipR, 6, 16); NUM(seenDim, 0.1, 1);
  COL(text); COL(textSub); COL(textDim); COL(where); COL(title); COL(warn);
  COL(batOk); COL(batLow); COL(bleOn); COL(bleOff); COL(setting);
  COL(popupEdge); COL(popupBg); COL(toastBg); COL(toastText);
  NUM(sizeClock, 16, 40); NUM(sizeName, 16, 40); NUM(sizeLine, 16, 40); NUM(sizeSmall, 12, 24);
  FLAG(zoneColors); NUM(boothLift, 0, 6); NUM(boothTextRange, 0, 200); FLAG(boothNames);
  FLAG(showNorth); FLAG(showTicks); FLAG(showHalls); FLAG(showHallLabels); FLAG(showRingLabels);
  FLAG(showClock); FLAG(showStatusRow); FLAG(showNext); FLAG(showNearest); FLAG(showWhere); FLAG(showCount); FLAG(showMap); FLAG(showRipple);
#undef COL
#undef NUM
#undef FLAG
  // お気に入りの色は {"fav": ["#999999", "#4696ff", "#ff6ebe", "#ff2d2d"]}（Lv0〜3）
  JsonArrayConst fav = o["fav"].as<JsonArrayConst>();
  if (!fav.isNull())
    for (size_t i = 0; i < fav.size() && i < 4; i++) n += readColor(fav[i], t.fav[i]);
  return n;
}

// ---------------- 見た目のセット ----------------
// 既定値（theme.h）に重ねるキーだけ書く。キーは docs/ui-theme.md。
struct Preset { const char* name; const char* json; };
static const Preset THEME_PRESETS[] = {
  {"カラフル", R"({"bgCenter":"#0a1226","bgEdge":"#02040c","grid":"#4a6a9c","gridDim":"#2a3a5c","north":"#ff6060",
    "ringLabel":"#a0b8e0","ringLabelBg":"#060c1c","sweep":"#00c8ff","sweepLine":"#c0f0ff","hallEdge":"#c8d2e6",
    "hallHere":"#3a5aa0","hallLabel":"#c0c8dc","hallLabelHere":"#ffe070","booth":"#5070b0","zoneColors":true,
    "mapBuilding":"#1e2230","mapBuildingEdge":"#3c4258","mapRoad":"#363a48","mapRoadMajor":"#5a5c6e","mapPath":"#2a2c38",
    "mapRail":"#7a6e90","mapWater":"#0a2a62","mapPark":"#123e1e","mapParking":"#24242e","panelEdge":"#00c8ff",
    "title":"#80dcff","arrow":"#ffd860","me":"#ffffff","meRing":"#ffe070","seenMark":"#60ff90","where":"#c8d2e6",
    "batOk":"#8ce6a0","bleOff":"#687890","textSub":"#d2d8e6","textDim":"#96a0b4","popupEdge":"#00c8ff","popupBg":"#081024",
    "toastBg":"#102040","toastText":"#c0f0ff"})"},
  {"緑", "{}"},
  {"琥珀", R"({"grid":"#5a3c00","gridDim":"#332200","bgCenter":"#1e1400","bgEdge":"#080500","north":"#ffc864",
    "ringLabel":"#d09030","ringLabelBg":"#1a1000","sweep":"#ffa020","sweepLine":"#ffe0a0","hallEdge":"#a06a10",
    "hallHere":"#805008","hallLabel":"#a07028","hallLabelHere":"#ffc060","title":"#ffc864","arrow":"#ffd080",
    "meRing":"#ffe0b0","seenMark":"#ffd060","batOk":"#e0c090","where":"#d0b890","popupEdge":"#ffb040","popupBg":"#201400",
    "mapBuilding":"#221600","mapBuildingEdge":"#5a3c00","mapRoad":"#462e00","mapRoadMajor":"#6e4800","mapPath":"#372400",
    "mapRail":"#645540","mapWater":"#000e1e","mapPark":"#161400","mapParking":"#1a1200","panelEdge":"#a06a10"})"},
  {"青", R"({"grid":"#004a78","gridDim":"#002a46","bgCenter":"#001428","bgEdge":"#00050c","north":"#80d8ff",
    "ringLabel":"#40a8e0","ringLabelBg":"#000e1c","sweep":"#20a0ff","sweepLine":"#b0e4ff","hallEdge":"#1070b0",
    "hallHere":"#0a5890","hallLabel":"#3088c0","hallLabelHere":"#80d0ff","title":"#80d8ff","arrow":"#a0e0ff",
    "meRing":"#c0e8ff","seenMark":"#60e0ff","batOk":"#a0c8e0","where":"#a0c0d8","popupEdge":"#40b0ff","popupBg":"#00142a",
    "mapBuilding":"#001628","mapBuildingEdge":"#14466e","mapRoad":"#0a3255","mapRoadMajor":"#1e5082","mapPath":"#0a2841",
    "mapRail":"#505a6e","mapWater":"#000c32","mapPark":"#001a1e","mapParking":"#00121e","panelEdge":"#1070b0"})"},
  {"見やすさ重視", R"({"grid":"#00a040","gridDim":"#005020","sweepGlow":0.3,"hallEdge":"#00c060","hallLabel":"#40d080",
    "blipR":13,"sizeClock":32,"sizeName":30,"sizeLine":24,"showTicks":false,"showNearest":false,"showCount":false,
    "textSub":"#ffffff","where":"#ffffff"})"},
};
const int NPRESETS = sizeof(THEME_PRESETS) / sizeof(THEME_PRESETS[0]);

const char* presetName(int i) { return (i >= 0 && i < NPRESETS) ? THEME_PRESETS[i].name : "カスタム"; }

void presetTheme(int i, Theme& t) {
  t = Theme();
  if (i < 0 || i >= NPRESETS) return;
  JsonDocument d;
  if (!deserializeJson(d, THEME_PRESETS[i].json)) applyTheme(d.as<JsonObjectConst>(), t);
}
