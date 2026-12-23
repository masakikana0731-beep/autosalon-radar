// PCの中のStopWatch役。受信は本物の firmware/src/ble_link.cpp、中身の読み取りは本物の model.cpp。
// 画面・保存と返事の文（main.cpp の handleMessage）だけは、ここに短く書き写した代役。
// 標準入力: H <時刻> <id>=本体で現在地を変える / C=接続 / D=切断 / R=状態を読む / L=メインループ1回 / W <hex>=書き込み / S <時刻>=全員の判定を出す
#include <NimBLEDevice.h>
#include <ArduinoJson.h>
#include <iostream>
#include <fstream>
#include "model.h"
#include "ble_link.h"
std::vector<NimBLECharacteristic*> g_chr;
NimBLEServerCallbacks* g_server = nullptr;
extern int64_t g_previewNow;
uint32_t millis() { return 0; }
static Venue venue; static std::vector<Item> items; static String area; static int64_t now = 0, locAt = 0; static const char* locSrc = "none"; static bool image = false; static size_t imageLen = 0;
static String state(const char* st, const String& msg) {
  JsonDocument d; d["st"] = st;
  if (msg.length()) d["msg"] = msg.c_str();
  d["fw"] = "0.5.0-test"; d["items"] = (int)items.size(); d["area"] = area.c_str(); d["standby"] = image; d["locAt"] = locAt; d["locSrc"] = locSrc;
  if (!msg.length()) { d["caps"].add("theme"); d["caps"].add("standby"); d["caps"].add("watchLocation"); }
  std::string s; serializeJson(d, s); return String(s);
}
static void loopOnce() {
  size_t n; uint8_t kind; char* p = ble::takeMessage(&n, &kind);
  if (!p) return;
  String err, sum;
  if (kind == ble::KIND_STANDBY_IMAGE) {
    image = n > 3 && (uint8_t)p[0] == 0xFF && (uint8_t)p[1] == 0xD8; imageLen = n;
    ble::notifyStatus(state(image ? "ok" : "err", image ? "待機画面" : "待機画面: 読めない"));
  } else {
    JsonDocument doc;
    if (deserializeJson(doc, p, n)) { ble::notifyStatus("{\"st\":\"err\",\"msg\":\"JSON\"}"); return; }
    JsonObjectConst r = doc.as<JsonObjectConst>();
    if (r["clock"].is<int64_t>()) now = r["clock"], sum += "時計 ";
    if (r["venue"].is<JsonObjectConst>() && parseVenueObj(r["venue"], venue, err)) sum += "会場 ";
    if (r["theme"].is<JsonObjectConst>()) sum += "見た目 ";
    if (r["standby"].isNull() && r.containsKey("standby")) { image = false; sum += "消去 "; }
    if (r["appearances"].is<JsonArrayConst>() && parseAppearancesArr(r["appearances"], items, err)) sum += "出演 ";
    JsonObjectConst l = r["location"];
    if (!l.isNull()) {
      locAt = now; locSrc = "phone";
      const char* id = l["area"].is<const char*>() ? l["area"].as<const char*>() : l["booth"].as<const char*>();
      const Rect* a = id ? venue.findAny(id) : nullptr;
      if (l["lat"].is<double>() && venue.hasGeo) {  // main.cpp のGPS換算（northDeg=0の場合）
        float y = -(l["lat"].as<double>() - venue.lat0) * 111320.0, x = (l["lng"].as<double>() - venue.lng0) * 111320.0 * cos(venue.lat0 * DEG_TO_RAD);
        a = venue.rectAt(x, y);
        area = a ? a->id : "";
        sum += "現在地 ";
      } else
      if (a) { area = a->id; sum += "現在地 "; } else sum += "現在地不明 ";
    }
    placeItems(items, venue);
    ble::notifyStatus(state("ok", sum));
  }
  free(p);
}
int main(int, char** av) {
  std::ifstream f(av[1]); std::string vj((std::istreambuf_iterator<char>(f)), {}); String err;
  if (!parseVenue(vj.c_str(), vj.size(), venue, err)) { fprintf(stderr, "venue %s\n", err.c_str()); return 1; }
  ble::begin("AS-Radar-TEST");
  std::string line;
  while (std::getline(std::cin, line)) {
    char c = line.empty() ? ' ' : line[0];
    if (c == 'C') { ble::setIdleStatus(state("idle", "")); g_server->onConnect(nullptr); }
    if (c == 'D') g_server->onDisconnect(nullptr);
    if (c == 'R') { auto v = g_chr[1]->getValue(); printf("R %.*s\n", (int)v.length(), (const char*)v.data()); }
    if (c == 'L') loopOnce();
    if (c == 'H') {  // 本体の操作で現在地を変える: H <時刻> <id>
      size_t sp = line.find(' ', 2); locAt = std::stoll(line.substr(2)); area = line.substr(sp + 1).c_str(); locSrc = "watch";
      JsonDocument d; d["st"] = "loc"; d["area"] = area.c_str(); d["locAt"] = locAt; d["locSrc"] = locSrc;
      std::string s; serializeJson(d, s); ble::notifyStatus(String(s));
    }
    if (c == 'W') {
      std::vector<uint8_t> b;
      for (size_t i = 2; i + 1 < line.size(); i += 2) b.push_back((uint8_t)std::stoi(line.substr(i, 2), nullptr, 16));
      g_chr[0]->setValue(b.data(), b.size()); g_chr[0]->cb->onWrite(g_chr[0]);
    }
    if (c == 'S') {
      g_previewNow = std::stoll(line.substr(2));
      for (auto& i : items) printf("I %d|%d|%s|%s|%s|%d|%.0f|%.0f\n", i.id, (int)shapeOf(i, g_previewNow), remainText(i, g_previewNow).c_str(), shortHall(i).c_str(), i.hallId.c_str(), i.hasPos, i.x, i.y);
    }
    puts("."); fflush(stdout);
  }
}
