// PCで画面の見た目を確認するためのプレビュー。実機と同じ ui.cpp / model.cpp で描き、PPM画像に書き出す。
// 使い方: make && ./preview ../../../data/appearances.json out/
// 実データは読むだけで書き換えない。デモは架空データ。
#include <M5GFX.h>
#include "app.h"
#include "venue_default.h"
#include "basemap_default.h"
#include "booths_default.h"
#include <fstream>
#include <sstream>
#include <cstdlib>

extern int64_t g_previewNow;
static uint32_t g_ms = 0;
uint32_t millis() { return g_ms; }

const char* FW_VERSION = "preview";
Settings settings;
Venue venue;
std::vector<Item> items;
Location loc;
bool demoMode = false;
int64_t dataSavedAt = 0;
String lastMsg;
uint32_t lastMsgUntil = 0;
std::vector<int> popupIdx;
uint32_t popupUntil = 0;
int trackId = -1;
int popupSel = 0;
int W = 466, H = 466, CX = 233, CY = 233;

int hwBatteryLevel() { return 78; }
int hwBatteryMv() { return 3950; }
bool hwCharging() { return false; }
bool hwBleConnected() { return true; }
String hwBleName() { return "AS-Radar-PREV"; }

static void save(M5Canvas& s, const std::string& path) {
  std::ofstream f(path, std::ios::binary);
  f << "P6\n" << W << " " << H << "\n255\n";
  for (int y = 0; y < H; y++)
    for (int x = 0; x < W; x++) {
      int dx = x - CX, dy = y - CY;
      bool in = dx * dx + dy * dy <= (W / 2) * (W / 2);  // 丸い画面の外は黒
      auto c = s.readPixelRGB(x, y);
      unsigned char px[3] = {(unsigned char)(in ? c.R8() : 30), (unsigned char)(in ? c.G8() : 30), (unsigned char)(in ? c.B8() : 30)};
      f.write((char*)px, 3);
    }
  printf("wrote %s\n", path.c_str());
}

static void setLoc(const char* id) {
  const Rect* r = venue.findAny(id);
  loc.valid = true;
  loc.src = LocSrc::PhoneArea;
  loc.areaId = id;
  loc.x = r->cx();
  loc.y = r->cy();
  loc.updatedAt = g_previewNow - 180;
}

static void demo() {
  items.clear();
  struct D { const char* n; const char* hall; int fav; int startMin; bool seen; };
  const D ds[] = {
      {"デモ本命(架空)", "6", 3, -5, false}, {"デモ好き(架空)", "8", 2, 20, false},
      {"デモ気になる(架空)", "2", 1, 50, false}, {"デモ本命2(架空)", "11", 3, 150, false},
      {"デモ未発表(架空)", "1", 2, 99999, false}, {"デモ見た済(架空)", "5", 3, 25, true},
  };
  int id = 9001;
  for (auto& d : ds) {
    Item it;
    it.id = id++;
    it.name = d.n;
    it.booth = "デモブース";
    it.hallId = d.hall;
    it.fav = d.fav;
    it.seen = d.seen;
    if (d.startMin != 99999) { it.startEpoch = g_previewNow + d.startMin * 60; it.start = "--:--"; }
    items.push_back(it);
  }
  placeItems(items, venue);
}

int main(int argc, char** argv) {
  setenv("TZ", "JST-9", 1);
  tzset();
  std::string outDir = argc > 2 ? argv[2] : "out/";
  String err;
  parseVenue(VENUE_DEFAULT_JSON, strlen(VENUE_DEFAULT_JSON), venue, err);
  printf("basemap: %d\n", parseBasemap(BASEMAP_DEFAULT_JSON, strlen(BASEMAP_DEFAULT_JSON)) ? basemapLines() : 0);
  printf("booths: %d\n", parseBoothMap(BOOTHS_DEFAULT_JSON, strlen(BOOTHS_DEFAULT_JSON)) ? boothMapCount() : 0);
  g_previewNow = jstToUtcEpoch("2027-01-15", "13:40");

  M5Canvas s;
  s.setColorDepth(16);
  s.createSprite(W, H);

  presetTheme(0, theme); themeVersion++;  // 本体の標準（用意したセットの最初）
  // 1) デモ（架空データ）: 中ホール4にいる想定
  demo();
  demoMode = true;
  setLoc("4");
  g_ms = 1200;
  drawRadar(s, g_previewNow); drawOverlay(s, g_previewNow); save(s, outDir + "radar_demo.ppm");
  zoomDragging = true; settings.rangeM = 120; drawRadar(s, g_previewNow); save(s, outDir + "radar_zoom_drag.ppm");
  settings.rangeM = 330; drawRadar(s, g_previewNow); save(s, outDir + "radar_zoom_drag_out.ppm");
  zoomDragging = false; settings.rangeM = 120; drawRadar(s, g_previewNow); save(s, outDir + "radar_zoom_120.ppm");
  settings.rangeM = 5; drawRadar(s, g_previewNow); save(s, outDir + "radar_zoom_5.ppm");
  setLoc("7"); settings.rangeM = 75; drawRadar(s, g_previewNow); save(s, outDir + "radar_h7_75.ppm");
  settings.rangeM = 30; drawRadar(s, g_previewNow); save(s, outDir + "radar_h7_30.ppm"); setLoc("4");
  settings.rangeM = 400;
  g_ms = 2600;
  drawRadar(s, g_previewNow); save(s, outDir + "radar_demo_400m.ppm");
  settings.rangeM = 50;
  drawRadar(s, g_previewNow); save(s, outDir + "radar_demo_50m.ppm");
  settings.rangeM = 100;
  drawRadar(s, g_previewNow); save(s, outDir + "radar_demo_100m.ppm");
  setLoc("7");
  settings.rangeM = 50;
  drawRadar(s, g_previewNow); save(s, outDir + "radar_demo_50m_h7.ppm");
  setLoc("4");
  settings.rangeM = 200;
  drawList(s, g_previewNow); save(s, outDir + "list_demo.ppm");
  popupIdx = {0};
  popupUntil = g_ms + 1000;
  drawRadar(s, g_previewNow); drawOverlay(s, g_previewNow); save(s, outDir + "popup_demo.ppm");
  popupIdx.clear();
  drawStatus(s, g_previewNow); save(s, outDir + "status_demo.ppm");

  // 重なった6人の吹き出しで5人目を選んでいるところ（2人目を追いかけ中）
  trackId = items[1].id;
  popupIdx = {0, 1, 2, 3, 4, 5}; popupSel = 4; popupUntil = g_ms + 5000;
  drawRadar(s, g_previewNow); drawOverlay(s, g_previewNow); save(s, outDir + "popup_many.ppm");
  popupIdx.clear(); popupSel = 0;

  // 追いかけ中（デモの2人目）
  trackId = items[1].id;
  g_ms = 1200;
  drawRadar(s, g_previewNow); drawOverlay(s, g_previewNow); save(s, outDir + "radar_track.ppm");

  // 差分で戻す描画が、毎回全部描いたときと同じになるか確かめる（追いかけ中の表示も含めて）
  {
    settings.rangeM = 200;
    M5Canvas a, b;
    a.setColorDepth(16); a.createSprite(W, H);
    b.setColorDepth(16); b.createSprite(W, H);
    int64_t T = 1000 + 61 * 137;
    g_ms = T; drawRadar(b, g_previewNow); drawOverlay(b, g_previewNow);  // 全体を描いた正解
    for (int f = 0; f <= 60; f++) { g_ms = 1000 + f * 137; if (f == 30) { popupIdx = {0}; popupUntil = g_ms + 500; } drawRadar(a, g_previewNow); drawOverlay(a, g_previewNow); }
    g_ms = T; drawRadar(a, g_previewNow); drawOverlay(a, g_previewNow);  // 前のフレームとの差分で描いたもの
    int diff = 0;
    for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) if (a.readPixel(x, y) != b.readPixel(x, y)) diff++;
    printf("dirty-check: %d pixels differ\n", diff);
    popupIdx.clear();
  }
  trackId = -1;

  // 本体のボタンで切り替える見た目のセット（theme.cpp）を1枚ずつ描く。描き終えたら標準に戻す
  {
    settings.rangeM = 200;
    for (int i = 0; i < NPRESETS; i++) {
      presetTheme(i, theme); themeVersion++;
      g_ms = 1200;
      drawRadar(s, g_previewNow); save(s, outDir + "theme" + std::to_string(i) + "_radar.ppm");
      drawList(s, g_previewNow); save(s, outDir + "theme" + std::to_string(i) + "_list.ppm");
      settings.rangeM = 50; drawRadar(s, g_previewNow); save(s, outDir + "theme" + std::to_string(i) + "_radar50.ppm"); settings.rangeM = 200;
      printf("theme %d: %s\n", i, presetName(i));
    }
    settings.themeIdx = 1;
    drawStatus(s, g_previewNow); save(s, outDir + "status_theme.ppm");
    settings.themeIdx = 0;
    presetTheme(0, theme); themeVersion++;
    g_ms = 1200;
    drawRadar(s, g_previewNow); drawOverlay(s, g_previewNow); save(s, outDir + "radar_demo_again.ppm");
    g_ms = 1000 + 61 * 137;  // 実データの描画を前と同じ時刻にそろえる
  }

  // 待機画面: out/standby_test.jpg / standby_test_prog.jpg があれば読んで描く
  for (const char* fn : {"standby_test.jpg", "standby_test_prog.jpg", "standby_test.png"}) {
    std::ifstream f(outDir + fn, std::ios::binary);
    if (!f) continue;
    std::string b((std::istreambuf_iterator<char>(f)), std::istreambuf_iterator<char>());
    String err;
    bool ok = setWallpaper((const uint8_t*)b.data(), b.size(), err);
    printf("standby %s: %s %s\n", fn, ok ? "ok" : "NG", err.c_str());
    if (ok) { drawStandby(s, g_previewNow); save(s, outDir + std::string(fn) + ".ppm"); }
  }
  clearWallpaper();
  g_ms = 1000 + 61 * 137;

  // 2) 実データ（読むだけ）
  if (argc > 1) {
    std::ifstream f(argv[1]);
    std::stringstream ss;
    ss << f.rdbuf();
    std::string js = ss.str();
    std::vector<Item> fresh;
    if (parseAppearances(js.c_str(), js.size(), fresh, err)) {
      items = fresh;
      placeItems(items, venue);
      demoMode = false;
      setLoc("1");
      g_previewNow = jstToUtcEpoch("2027-01-15", "14:40");
      settings.rangeM = 400;
      drawRadar(s, g_previewNow); save(s, outDir + "radar_real.ppm");
      drawList(s, g_previewNow); save(s, outDir + "list_real.ppm");
      int placed = 0;
      for (auto& it : items) placed += it.hasPos;
      printf("real: %d items, %d placed\n", (int)items.size(), placed);
    } else {
      printf("parse error: %s\n", err.c_str());
    }
  }
  return 0;
}
