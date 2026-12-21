// 画面の描画。ハードウェアに触らないので、PCのプレビュー（tools/preview）でも同じコードで描ける。
#include "app.h"
#include <algorithm>
#include <math.h>
#include <time.h>

const float RANGES[] = {50, 100, 200, 400, 800};
const int NRANGES = sizeof(RANGES) / sizeof(RANGES[0]);
const uint8_t BRIGHTS[] = {40, 80, 140, 220};
const int NBRIGHTS = sizeof(BRIGHTS) / sizeof(BRIGHTS[0]);

// ---------------- 色 ----------------
uint16_t rgb(uint8_t r, uint8_t g, uint8_t b) { return lgfx::color565(r, g, b); }
uint16_t scale565(uint8_t r, uint8_t g, uint8_t b, float k) {
  k = constrain(k, 0.0f, 1.0f);
  return rgb(r * k, g * k, b * k);
}
void favRGB(uint8_t fav, uint8_t& r, uint8_t& g, uint8_t& b) {
  switch (fav) {
    case 1: r = 70; g = 150; b = 255; break;   // 青
    case 2: r = 255; g = 110; b = 190; break;  // ピンク
    case 3: r = 255; g = 45; b = 45; break;    // 赤
    default: r = 150; g = 150; b = 150; break; // 灰（お気に入りなし）
  }
}

void localTm(struct tm& out) {
  time_t t = (time_t)nowUtc();
  localtime_r(&t, &out);  // TZ=JST-9
}

String areaLabel(const String& id) {
  const Rect* r = venue.findAny(id);
  if (!r) return id.isEmpty() ? "不明" : id;
  if (r->name.length()) return r->name;
  return (r->kind == "booth" ? "ブース" : "") + r->id;
}

// ---------------- 描画部品 ----------------
static void drawStar(LovyanGFX& g, int x, int y, int r, uint16_t c) {
  float px[10], py[10];
  for (int i = 0; i < 10; i++) {
    float a = (-90 + i * 36) * DEG_TO_RAD;
    float rr = (i % 2 == 0) ? r : r * 0.45f;
    px[i] = x + rr * cosf(a);
    py[i] = y + rr * sinf(a);
  }
  for (int i = 0; i < 10; i++) {
    int j = (i + 1) % 10;
    g.fillTriangle(x, y, px[i], py[i], px[j], py[j], c);
  }
}

static void drawCheck(LovyanGFX& g, int x, int y, uint16_t c) {
  for (int t = -1; t <= 1; t++) {
    g.drawLine(x - 6, y + t, x - 2, y + 4 + t, c);
    g.drawLine(x - 2, y + 4 + t, x + 7, y - 6 + t, c);
  }
}

// 形=出番までの時間。大きさはどれも同じ（r）
static void drawShape(LovyanGFX& g, int x, int y, Shape s, uint16_t c, int r, bool blinkOn) {
  switch (s) {
    case Shape::Live:
      if (blinkOn) drawStar(g, x, y, r + 2, c);
      g.drawCircle(x, y, r + 5, c);
      g.drawCircle(x, y, r + 8, c);
      break;
    case Shape::Soon30:
      g.fillTriangle(x, y - r - 1, x - r, y + r - 2, x + r, y + r - 2, c);
      break;
    case Shape::Soon60:
      g.fillCircle(x, y, r - 2, c);
      break;
    case Shape::Later:
      g.drawCircle(x, y, r - 2, c);
      g.drawCircle(x, y, r - 3, c);
      g.drawCircle(x, y, r - 4, c);
      break;
    case Shape::Unknown:
      g.drawRect(x - r + 2, y - r + 2, 2 * r - 4, 2 * r - 4, c);
      g.setFont(&fonts::FreeSansBold9pt7b);
      g.setTextDatum(textdatum_t::middle_center);
      g.setTextColor(c);
      g.drawString("?", x, y + 1);
      break;
    case Shape::Ended:
      g.fillCircle(x, y, 3, c);
      break;
  }
}

static void drawArrow(LovyanGFX& g, int x, int y, float bearingDeg, int len, uint16_t c) {
  float a = bearingDeg * DEG_TO_RAD;
  float dx = sinf(a), dy = -cosf(a);
  int tx = x + dx * len / 2, ty = y + dy * len / 2;
  int bx = x - dx * len / 2, by = y - dy * len / 2;
  g.drawLine(bx, by, tx, ty, c);
  g.drawLine(bx + 1, by, tx + 1, ty, c);
  float px = -dy, py = dx;
  g.fillTriangle(tx + dx * 4, ty + dy * 4, tx - dx * 5 + px * 6, ty - dy * 5 + py * 6, tx - dx * 5 - px * 6, ty - dy * 5 - py * 6, c);
}

// 現在地から見た方位（真北基準・度）と距離(m)
bool bearingTo(const Item& it, float& bearing, float& dist) {
  if (!it.hasPos || !loc.valid) return false;
  float dx = it.x - loc.x, dy = it.y - loc.y;
  dist = sqrtf(dx * dx + dy * dy);
  bearing = atan2f(dx, -dy) * RAD_TO_DEG + venue.northDeg;
  while (bearing < 0) bearing += 360;
  while (bearing >= 360) bearing -= 360;
  return true;
}

static bool passFilter(const Item& it) { return it.fav >= settings.filterMin; }

static int shapeRank(Shape s) {
  switch (s) {
    case Shape::Live: return 0;
    case Shape::Soon30: return 1;
    case Shape::Soon60: return 2;
    case Shape::Later: return 3;
    case Shape::Unknown: return 4;
    default: return 5;
  }
}

// 次の出番（見た済みを除き、出演中→開始が近い順）
static int nextUpIndex(int64_t now) {
  int best = -1;
  for (int i = 0; i < (int)items.size(); i++) {
    auto& it = items[i];
    if (!passFilter(it) || it.seen || it.fav == 0) continue;
    Shape s = shapeOf(it, now);
    if (s == Shape::Ended || s == Shape::Unknown) continue;
    if (best < 0) { best = i; continue; }
    auto& b = items[best];
    Shape bs = shapeOf(b, now);
    if (shapeRank(s) < shapeRank(bs) || (shapeRank(s) == shapeRank(bs) && (it.startEpoch < b.startEpoch || (it.startEpoch == b.startEpoch && it.fav > b.fav)))) best = i;
  }
  return best;
}

// 近いお気に入り（見た済み・終了を除く）
static int nearestIndex(int64_t now, int exclude) {
  int best = -1;
  float bd = 1e9;
  for (int i = 0; i < (int)items.size(); i++) {
    auto& it = items[i];
    if (i == exclude || !passFilter(it) || it.seen || it.fav == 0) continue;
    if (shapeOf(it, now) == Shape::Ended) continue;
    float b, d;
    if (!bearingTo(it, b, d)) continue;
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

static String distText(float d) {
  if (d < 15) return "すぐ近く";
  return String((int)(roundf(d / 10) * 10)) + "m";
}

// ---------------- レーダー画面 ----------------
std::vector<Blip> blips;

static void buildBlips(int64_t now) {
  blips.clear();
  float range = RANGES[settings.rangeIdx];
  for (int i = 0; i < (int)items.size(); i++) {
    auto& it = items[i];
    if (!passFilter(it)) continue;
    Shape s = shapeOf(it, now);
    if (s == Shape::Ended && it.fav == 0) continue;  // 終了は非表示（お気に入りは小さい点で残す）
    float b, d;
    if (!bearingTo(it, b, d)) continue;
    bool edge = d > range;
    float r = edge ? R_PLOT + 14 : d / range * R_PLOT;
    int x = CX + r * sinf(b * DEG_TO_RAD);
    int y = CY - r * cosf(b * DEG_TO_RAD);
    // 同じ位置（同じブース・ホール）はひとまとめ
    Blip* hit = nullptr;
    for (auto& bl : blips)
      if (abs(bl.x - x) < 6 && abs(bl.y - y) < 6) { hit = &bl; break; }
    if (!hit) { blips.push_back({x, y, i, {}, b, edge}); hit = &blips.back(); }
    hit->members.push_back(i);
    auto& lead = items[hit->lead];
    Shape ls = shapeOf(lead, now);
    // 代表: 見ていない＞出番が近い＞お気に入りが高い
    bool better = (lead.seen && !it.seen) ||
                  (lead.seen == it.seen && (shapeRank(s) < shapeRank(ls) || (shapeRank(s) == shapeRank(ls) && it.fav > lead.fav)));
    if (better) hit->lead = i;
  }
}

void drawRadar(LovyanGFX& g, int64_t now) {
  uint32_t ms = millis();
  g.fillScreen(C_BG);

  // 円とリング
  const uint16_t gridC = rgb(0, 80, 20), gridDim = rgb(0, 45, 12), labelC = rgb(0, 150, 50);
  g.fillCircle(CX, CY, R_OUTER, rgb(0, 14, 4));
  g.drawCircle(CX, CY, R_OUTER, gridC);
  g.drawCircle(CX, CY, R_OUTER - 1, gridC);
  float range = RANGES[settings.rangeIdx];
  for (int k = 1; k <= 4; k++) g.drawCircle(CX, CY, R_PLOT * k / 4, k == 4 ? gridC : gridDim);
  g.drawFastHLine(CX - R_OUTER, CY, 2 * R_OUTER, gridDim);
  g.drawFastVLine(CX, CY - R_OUTER, 2 * R_OUTER, gridDim);

  // スイープ（4秒で1周、尾を引いて減衰）
  float sweep = settings.sweep ? fmodf(ms / 4000.0f * 360.0f, 360.0f) : -1;
  if (sweep >= 0) {
    const int slices = 14;
    for (int i = 0; i < slices; i++) {
      float a1 = sweep - i * 4.5f, a0 = a1 - 4.5f;
      float k = 1.0f - (float)i / slices;
      g.fillArc(CX, CY, R_PLOT, 0, a0 - 90, a1 - 90, scale565(30, 200, 70, 0.45f * k * k));
    }
    float a = sweep * DEG_TO_RAD;
    g.drawLine(CX, CY, CX + R_PLOT * sinf(a), CY - R_PLOT * cosf(a), rgb(140, 255, 160));
  }

  // リングの距離表示
  g.setFont(&fonts::lgfxJapanGothicP_16);
  g.setTextDatum(textdatum_t::top_right);
  g.setTextColor(labelC);
  g.drawString(String((int)(range / 2)) + "m", CX + R_PLOT / 2 - 3, CY + 4);
  g.drawString(String((int)range) + "m", CX + R_PLOT - 3, CY + 4);

  // 北
  g.setTextDatum(textdatum_t::middle_center);
  g.setFont(&fonts::FreeSansBold12pt7b);
  g.setTextColor(rgb(120, 255, 140));
  g.drawString("N", CX, 16);

  // ビーコン
  buildBlips(now);
  bool blink = (ms / 350) % 2;
  for (auto& bl : blips) {
    auto& it = items[bl.lead];
    Shape s = shapeOf(it, now);
    float glow = 1.0f;
    if (sweep >= 0) {
      float delta = fmodf(sweep - bl.bearing + 360.0f, 360.0f);
      glow = 0.55f + 0.45f * max(0.0f, 1.0f - delta / 270.0f);
    }
    if (it.seen) glow *= 0.5f;
    uint8_t r, gg, b;
    favRGB(it.fav, r, gg, b);
    uint16_t c = scale565(r, gg, b, glow);
    if (sweep >= 0 && fmodf(sweep - bl.bearing + 360.0f, 360.0f) < 20) g.fillCircle(bl.x, bl.y, 15, scale565(r, gg, b, 0.25f));  // 走査線が触れた瞬間の光
    drawShape(g, bl.x, bl.y, s, c, 10, blink);
    if (it.seen) drawCheck(g, bl.x + 12, bl.y - 10, rgb(90, 255, 120));
    if (bl.members.size() > 1) {
      g.setFont(&fonts::Font0);
      g.setTextDatum(textdatum_t::top_left);
      g.setTextColor(rgb(220, 255, 220));
      g.drawString(String((int)bl.members.size()), bl.x + 10, bl.y + 6);
    }
    if (bl.edge) {  // 範囲外: 外向きの小さい三角
      float a = bl.bearing * DEG_TO_RAD;
      int ex = CX + (R_PLOT + 27) * sinf(a), ey = CY - (R_PLOT + 27) * cosf(a);
      drawArrow(g, ex, ey, bl.bearing, 8, c);
    }
  }

  // 自分（中心）
  g.fillCircle(CX, CY, 5, TFT_WHITE);
  g.drawCircle(CX, CY, 9, rgb(200, 255, 200));

  // 上部: 時刻・電池・BLE
  struct tm t;
  localTm(t);
  char buf[32];
  g.setFont(&fonts::lgfxJapanGothicP_24);
  g.setTextDatum(textdatum_t::middle_center);
  g.setTextColor(TFT_WHITE);
  if (clockValid()) snprintf(buf, sizeof(buf), "%02d:%02d", t.tm_hour, t.tm_min);
  else snprintf(buf, sizeof(buf), "--:--");
  g.drawString(buf, CX, 52);
  g.setFont(&fonts::lgfxJapanGothicP_16);
  int bat = hwBatteryLevel();
  g.setTextColor(bat >= 0 && bat < 20 ? rgb(255, 80, 80) : rgb(160, 220, 160));
  g.drawString(String(bat) + "%" + (hwCharging() ? "+" : ""), CX - 78, 64);
  g.setTextColor(hwBleConnected() ? rgb(80, 170, 255) : rgb(90, 110, 90));
  g.drawString(hwBleConnected() ? "BT接続" : "BT待機", CX + 78, 64);
  if (demoMode) { g.setTextColor(rgb(255, 200, 0)); g.drawString("デモ表示", CX, 80); }
  else if (!clockValid()) { g.setTextColor(rgb(255, 200, 0)); g.drawString("時計未設定", CX, 80); }

  // 下部: 次の出番と近いお気に入り
  int ni = nextUpIndex(now);
  int yy = 322;
  g.drawFastHLine(CX - 150, yy - 22, 300, gridC);
  if (ni >= 0) {
    auto& it = items[ni];
    uint8_t r, gg, b;
    favRGB(it.fav, r, gg, b);
    Shape s = shapeOf(it, now);
    drawShape(g, CX - 140, yy + 2, s, rgb(r, gg, b), 9, blink);
    g.setFont(&fonts::lgfxJapanGothicP_24);
    g.setTextDatum(textdatum_t::middle_left);
    g.setTextColor(rgb(r, gg, b), C_BG);
    g.drawString(it.name, CX - 122, yy + 2);
    g.setFont(&fonts::lgfxJapanGothicP_20);
    g.setTextColor(TFT_WHITE, C_BG);
    String line = remainText(it, now) + "  " + shortHall(it);
    float bb, d;
    bool hasDir = bearingTo(it, bb, d);
    if (hasDir) line += " " + distText(d);
    g.drawString(line, CX - 122, yy + 30);
    if (hasDir && d >= 15) drawArrow(g, CX - 140, yy + 32, bb, 18, rgb(140, 255, 160));
  } else {
    g.setFont(&fonts::lgfxJapanGothicP_20);
    g.setTextDatum(textdatum_t::middle_center);
    g.setTextColor(rgb(150, 170, 150));
    g.drawString(items.empty() ? "データ未受信" : "時刻の決まった出番なし", CX, yy + 10);
  }
  int nn = nearestIndex(now, ni);
  if (nn >= 0) {
    auto& it = items[nn];
    float bb, d;
    bearingTo(it, bb, d);
    uint8_t r, gg, b;
    favRGB(it.fav, r, gg, b);
    g.setFont(&fonts::lgfxJapanGothicP_16);
    g.setTextDatum(textdatum_t::middle_left);
    g.setTextColor(rgb(r, gg, b), C_BG);
    g.drawString("近: " + it.name + " " + distText(d), CX - 110, yy + 58);
  }

  // 最下部: 現在地
  g.setFont(&fonts::lgfxJapanGothicP_16);
  g.setTextDatum(textdatum_t::middle_center);
  String where;
  if (!loc.valid) where = "現在地未設定（A長押し）";
  else {
    where = "現在地 " + areaLabel(loc.areaId);
    if (loc.src == LocSrc::Manual) where += "(手動)";
    else if (loc.src == LocSrc::PhoneGps) where += "(GPS概算)";
    if (clockValid() && loc.updatedAt > 0) {
      int64_t ago = (now - loc.updatedAt) / 60;
      if (ago >= 1) where += " " + String((int)ago) + "分前";
    }
  }
  g.setTextColor(rgb(170, 200, 170), C_BG);
  g.drawString(where, CX, 432);
}

// ---------------- 次の出番リスト ----------------
void drawList(LovyanGFX& g, int64_t now) {
  g.fillScreen(C_BG);
  g.drawCircle(CX, CY, R_OUTER, rgb(0, 80, 20));
  g.setFont(&fonts::lgfxJapanGothicP_20);
  g.setTextDatum(textdatum_t::middle_center);
  g.setTextColor(rgb(120, 255, 140));
  g.drawString("次の出番", CX, 40);

  std::vector<int> idx;
  for (int i = 0; i < (int)items.size(); i++) {
    auto& it = items[i];
    if (!passFilter(it) || shapeOf(it, now) == Shape::Ended) continue;
    idx.push_back(i);
  }
  std::sort(idx.begin(), idx.end(), [&](int a, int b) {
    auto& A = items[a];
    auto& B = items[b];
    if (A.seen != B.seen) return !A.seen;
    int ra = shapeRank(shapeOf(A, now)), rb = shapeRank(shapeOf(B, now));
    if (ra != rb) return ra < rb;
    if (A.startEpoch != B.startEpoch) return A.startEpoch < B.startEpoch;
    return A.fav > B.fav;
  });
  bool blink = (millis() / 350) % 2;
  int y = 84;
  const int rowH = 54;
  for (size_t k = 0; k < idx.size() && k < 6; k++, y += rowH) {
    auto& it = items[idx[k]];
    int half = (int)sqrtf(max(0.0f, (float)R_OUTER * R_OUTER - (float)(y + 10 - CY) * (y + 10 - CY))) - 16;
    int x0 = CX - half;
    uint8_t r, gg, b;
    favRGB(it.fav, r, gg, b);
    float k2 = it.seen ? 0.5f : 1.0f;
    drawShape(g, x0 + 12, y + 10, shapeOf(it, now), scale565(r, gg, b, k2), 9, blink);
    if (it.seen) drawCheck(g, x0 + 26, y + 2, rgb(90, 255, 120));
    g.setFont(&fonts::lgfxJapanGothicP_20);
    g.setTextDatum(textdatum_t::middle_left);
    g.setTextColor(scale565(r, gg, b, k2));
    g.drawString(it.name, x0 + 34, y + 2);
    g.setFont(&fonts::lgfxJapanGothicP_16);
    g.setTextColor(rgb(200, 210, 200));
    String line = remainText(it, now) + " " + shortHall(it);
    float bb, d;
    if (bearingTo(it, bb, d)) line += " " + distText(d);
    g.drawString(line, x0 + 34, y + 26);
  }
  if (idx.empty()) {
    g.setTextDatum(textdatum_t::middle_center);
    g.setTextColor(rgb(150, 170, 150));
    g.drawString("表示する出番なし", CX, CY);
  }
}

// ---------------- 状態・設定 ----------------
void drawStatus(LovyanGFX& g, int64_t now) {
  g.fillScreen(C_BG);
  g.drawCircle(CX, CY, R_OUTER, rgb(0, 80, 20));
  g.setFont(&fonts::lgfxJapanGothicP_20);
  g.setTextDatum(textdatum_t::middle_center);
  g.setTextColor(rgb(120, 255, 140));
  g.drawString("状態・設定", CX, 46);
  g.setFont(&fonts::lgfxJapanGothicP_16);
  g.setTextColor(TFT_WHITE);
  struct tm t;
  localTm(t);
  char buf[64];
  int y = 86;
  auto line = [&](const String& s) { g.drawString(s, CX, y); y += 26; };
  line("FW " + String(FW_VERSION) + "  " + hwBleName());
  if (clockValid()) { snprintf(buf, sizeof(buf), "%04d-%02d-%02d %02d:%02d:%02d JST", t.tm_year + 1900, t.tm_mon + 1, t.tm_mday, t.tm_hour, t.tm_min, t.tm_sec); line(buf); }
  else line("時計未設定（スマホ接続で合わせる）");
  line(demoMode ? "データ: なし（デモ表示中）" : "データ: " + String((int)items.size()) + "件");
  if (dataSavedAt > 0 && clockValid()) line("最終受信 " + String((int)((now - dataSavedAt) / 60)) + "分前");
  line(String("BLE: ") + (hwBleConnected() ? "接続中" : "待機（広告中）"));
  int bat = hwBatteryLevel();
  line("電池 " + String(bat) + "%  " + String(hwBatteryMv()) + "mV" + (hwCharging() ? " 充電中" : ""));
  g.setTextColor(rgb(255, 220, 120));
  line(String("[A] 明るさ ") + String(settings.brightIdx + 1) + "/" + String(NBRIGHTS));
  line(String("[B] 充電電流 ") + (settings.chargeFast ? "425mA" : "185mA"));
  line(String("[タップ上半分] 自動消灯 ") + (settings.autoOff ? "ON" : "OFF"));
  line(String("[タップ下半分] スイープ ") + (settings.sweep ? "ON" : "OFF"));
  g.setTextColor(rgb(150, 170, 150));
  line("B長押しで戻る");
}

// ---------------- ポップアップ・メッセージ ----------------
void drawOverlay(LovyanGFX& g, int64_t now) {
  if (!popupIdx.empty() && (int32_t)(popupUntil - millis()) > 0) {
    int n = min<int>(popupIdx.size(), 3);
    int h = 20 + n * 52;
    int y0 = CY - h / 2;
    g.fillRoundRect(CX - 175, y0, 350, h, 12, rgb(0, 30, 10));
    g.drawRoundRect(CX - 175, y0, 350, h, 12, rgb(90, 255, 120));
    for (int k = 0; k < n; k++) {
      auto& it = items[popupIdx[k]];
      uint8_t r, gg, b;
      favRGB(it.fav, r, gg, b);
      int y = y0 + 14 + k * 52;
      g.setFont(&fonts::lgfxJapanGothicP_20);
      g.setTextDatum(textdatum_t::top_left);
      g.setTextColor(rgb(r, gg, b));
      g.drawString(it.name + (it.seen ? "（見た）" : ""), CX - 160, y);
      g.setFont(&fonts::lgfxJapanGothicP_16);
      g.setTextColor(TFT_WHITE);
      String s = remainText(it, now) + " " + (it.start.length() ? it.start + " " : "") + shortHall(it) + " " + it.booth;
      g.drawString(s, CX - 160, y + 24);
    }
  }
  if ((int32_t)(lastMsgUntil - millis()) > 0) {
    g.setFont(&fonts::lgfxJapanGothicP_16);
    int w = min<int>(g.textWidth(lastMsg) + 24, 380);
    g.fillRoundRect(CX - w / 2, 98, w, 30, 8, rgb(40, 40, 0));
    g.setTextDatum(textdatum_t::middle_center);
    g.setTextColor(rgb(255, 230, 120));
    g.drawString(lastMsg, CX, 113);
  }
}

