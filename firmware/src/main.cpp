// autosalon-radar: M5Stack StopWatch 用 ドラゴンレーダー風ファームウェア
// 東京オートサロン2027（2027-01-15〜17 幕張メッセ）当日用。
//
// 画面: 北が上で固定の緑レーダー。中心=現在地、スイープが回り、お気に入りのビーコンが光る。
// 色=お気に入り（Lv1青/Lv2ピンク/Lv3赤）、形=出番までの時間（★出演中/▲30分以内/●1時間以内/○それ以降/?未発表）。
// 見た済みはチェック。データはスマホからBLEで受け取りLittleFSに保存、切れても最後のデータで表示を続ける。
//
// 操作:
//   A(黄)クリック: 距離レンジ切替    A長押し: 現在地を手動で選ぶ（ホールを順送り）
//   B(青)クリック: 表示フィルタ切替  B長押し: 画面切替（レーダー→次の出番→状態/設定）
//   タッチ: ビーコンをタップで詳細。左右フリックで画面切替。
//   電源ボタン: 1回で起動/リセット、2回で電源OFF（本体仕様）
#include <M5Unified.h>
#include <LittleFS.h>
#include <ArduinoJson.h>
#include <algorithm>
#include <sys/time.h>
#include "model.h"
#include "ble_link.h"
#include "psram_alloc.h"
#include "venue_default.h"
#include "basemap_default.h"
#include "booths_default.h"
#include "app.h"

const char* FW_VERSION = "0.9.0";

// ---------------- 状態（宣言は app.h） ----------------
Venue venue;
std::vector<Item> items;
Location loc;
bool demoMode = false;
int64_t dataSavedAt = 0;  // 最後にデータを受け取った時刻(UTC)
String lastMsg;           // 画面上部に一時表示するメッセージ
uint32_t lastMsgUntil = 0;
Settings settings;
Screen screen = Screen::Radar;
int W = 466, H = 466, CX = 233, CY = 233;
std::vector<int> popupIdx;
uint32_t popupUntil = 0;
int popupSel = 0;
int trackId = -1;
static const float WALK_M_PER_MIN = 40;  // 歩く速さ（web/model.js の WALK_M_PER_MIN と同じ）
static const int DEPART_MARGIN_MIN = 5;  // そろそろ出発の余裕（仮決め）
static uint32_t lastBuzzMs = 0;

static M5Canvas canvas(&M5.Display);

// 省電力
static bool displayOn = true;
static bool dimmed = false;
static uint32_t lastInteract = 0;
static const uint32_t DIM_MS = 15000;
static const uint32_t OFF_MS = 30000;
static bool faceUpPrev = true;

// 手動現在地の候補
static std::vector<String> manualCandidates;
static int manualPos = -1;


// ハードウェア依存の値（ui.cpp から使う）
int hwBatteryLevel() { return M5.Power.getBatteryLevel(); }
int hwBatteryMv() { return M5.Power.getBatteryVoltage(); }
bool hwCharging() { return M5.Power.isCharging() == m5::Power_Class::is_charging; }
bool hwBleConnected() { return ble::connected(); }
String hwBleName() { return ble::deviceName(); }

// ---------------- 保存 ----------------
static bool writeFileAtomic(const char* path, const uint8_t* data, size_t len) {
  String tmp = String(path) + ".tmp";
  File f = LittleFS.open(tmp, "w");
  if (!f) return false;
  size_t w = f.write(data, len);
  f.close();
  if (w != len) { LittleFS.remove(tmp); return false; }
  LittleFS.remove(path);
  return LittleFS.rename(tmp, path);
}

static char* readFile(const char* path, size_t* len) {
  File f = LittleFS.open(path, "r");
  if (!f) return nullptr;
  size_t n = f.size();
  char* buf = (char*)heap_caps_malloc(n + 1, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT);
  if (!buf) { f.close(); return nullptr; }
  f.read((uint8_t*)buf, n);
  buf[n] = 0;
  f.close();
  *len = n;
  return buf;
}

static void saveSettings() {
  JsonDocument d;
  d["rangeM"] = settings.rangeM;
  d["filter"] = settings.filterMin;
  d["bright"] = settings.brightIdx;
  d["chargeFast"] = settings.chargeFast;
  d["autoOff"] = settings.autoOff;
  d["sweep"] = settings.sweep;
  d["theme"] = settings.themeIdx;
  d["track"] = trackId;
  d["standbyClock"] = settings.standbyClock;
  String s;
  serializeJson(d, s);
  writeFileAtomic("/settings.json", (const uint8_t*)s.c_str(), s.length());
}

static void loadSettings() {
  size_t n;
  char* b = readFile("/settings.json", &n);
  if (!b) return;
  JsonDocument d;
  if (!deserializeJson(d, b, n)) {
    if (d["rangeM"].is<float>()) settings.rangeM = constrain(d["rangeM"].as<float>(), RANGE_MIN, RANGE_MAX);
    else {  // 0.8.0 までは段階の番号（50/100/200/400/800m）で保存していた
      const float OLD[] = {50, 100, 200, 400, 800};
      settings.rangeM = OLD[constrain((int)(d["range"] | 2), 0, 4)];
    }
    settings.filterMin = constrain((int)(d["filter"] | 1), 0, 3);
    settings.brightIdx = constrain((int)(d["bright"] | 1), 0, NBRIGHTS - 1);
    settings.chargeFast = d["chargeFast"] | true;
    settings.autoOff = d["autoOff"] | true;
    settings.sweep = d["sweep"] | true;
    settings.standbyClock = d["standbyClock"] | true;
    trackId = d["track"] | -1;
    settings.themeIdx = constrain((int)(d["theme"] | 0), 0, NPRESETS);
  }
  heap_caps_free(b);
}

static void saveLocation() {
  JsonDocument d;
  d["src"] = (int)loc.src;
  d["area"] = loc.areaId;
  d["x"] = loc.x;
  d["y"] = loc.y;
  d["valid"] = loc.valid;
  d["at"] = loc.updatedAt;
  d["acc"] = loc.accuracy;
  String s;
  serializeJson(d, s);
  writeFileAtomic("/location.json", (const uint8_t*)s.c_str(), s.length());
}

static void loadLocation() {
  size_t n;
  char* b = readFile("/location.json", &n);
  if (!b) return;
  JsonDocument d;
  if (!deserializeJson(d, b, n)) {
    loc.src = (LocSrc)(int)(d["src"] | 0);
    loc.areaId = (const char*)(d["area"] | "");
    loc.x = d["x"] | 0.0f;
    loc.y = d["y"] | 0.0f;
    loc.valid = d["valid"] | false;
    loc.updatedAt = d["at"] | (int64_t)0;
    loc.accuracy = d["acc"] | -1.0f;
  }
  heap_caps_free(b);
}

// ---------------- 時計 ----------------
static void setClock(int64_t utc, bool writeRtc) {
  struct timeval tv = {(time_t)utc, 0};
  settimeofday(&tv, nullptr);
  if (writeRtc) {
    time_t t = (time_t)utc;
    struct tm g;
    gmtime_r(&t, &g);
    M5.Rtc.setDateTime(&g);  // RTCはUTCで持つ
  }
}

static void clockFromRtc() {
  auto dt = M5.Rtc.getDateTime();
  if (dt.date.year < 2025) return;  // 未設定
  int64_t days = daysFromCivil(dt.date.year, dt.date.month, dt.date.date);
  setClock(days * 86400 + dt.time.hours * 3600 + dt.time.minutes * 60 + dt.time.seconds, false);
}

// ---------------- 現在地 ----------------
static void setLocationXY(float x, float y, LocSrc src) {
  loc.x = x;
  loc.y = y;
  loc.src = src;
  loc.valid = true;
  loc.updatedAt = nowUtc();
  const Rect* r = venue.rectAt(x, y);
  loc.areaId = r ? r->id : "";
}

static bool setLocationArea(const String& id, LocSrc src) {
  const Rect* r = venue.findAny(id);
  if (!r) return false;
  loc.x = r->cx();
  loc.y = r->cy();
  loc.src = src;
  loc.valid = true;
  loc.areaId = r->id;
  loc.updatedAt = nowUtc();
  return true;
}

static void buildManualCandidates() {
  manualCandidates.clear();
  for (auto& r : venue.areas)
    if (r.kind == "hall") manualCandidates.push_back(r.id);
}

// ---------------- メッセージ ----------------
static void toast(const String& s, uint32_t ms = 2500) {
  lastMsg = s;
  lastMsgUntil = millis() + ms;
  Serial.println("[msg] " + s);
}

// ---------------- 通知（バイブ） ----------------
struct Buzz { uint16_t onMs, offMs; };
static Buzz buzzQ[8];
static int buzzN = 0, buzzI = 0;
static uint32_t buzzNext = 0;
static bool buzzOn = false;

static void buzz(int count, uint16_t onMs, uint16_t offMs = 150) {
  buzzN = min(count, 8);
  for (int i = 0; i < buzzN; i++) buzzQ[i] = {onMs, offMs};
  buzzI = 0;
  buzzOn = false;
  buzzNext = millis();
}

static void buzzTick() {
  if (buzzI >= buzzN || (int32_t)(millis() - buzzNext) < 0) return;
  if (!buzzOn) {
    M5.Power.setVibration(200);
    buzzOn = true;
    buzzNext = millis() + buzzQ[buzzI].onMs;
  } else {
    M5.Power.setVibration(0);
    buzzOn = false;
    buzzNext = millis() + buzzQ[buzzI].offMs;
    buzzI++;
  }
}

static void wake();

static void checkNotifications() {
  if (!clockValid() || demoMode) return;
  int64_t now = nowUtc();
  for (auto& it : items) {
    if (it.fav < 3 || it.seen || it.startEpoch < 0) continue;
    int64_t rem = it.startEpoch - now;
    // 各しきい値の直後2分間だけ鳴らす（時計合わせ直後にまとめて鳴らないように）
    if (!(it.notified & 1) && rem <= 1800 && rem > 1680) { it.notified |= 1; buzz(2, 120); lastBuzzMs = millis(); wake(); toast(it.name + " あと30分"); return; }
    if (!(it.notified & 2) && rem <= 600 && rem > 480) { it.notified |= 2; buzz(3, 120); lastBuzzMs = millis(); wake(); toast(it.name + " あと10分"); return; }
    if (!(it.notified & 4) && rem <= 0 && rem > -120) { it.notified |= 4; buzz(1, 700); lastBuzzMs = millis(); wake(); toast(it.name + " 出演開始"); return; }
  }
  // そろそろ出発: 残り時間が「直線距離÷歩く速さ＋余裕」を切ったら1回だけ震える。
  // 対象は本命と追いかけ中の人（見た済みを除く）。ほかの通知と続けて鳴らないよう20秒あける
  if (!loc.valid || millis() - lastBuzzMs < 20000) return;
  for (auto& it : items) {
    if (it.seen || it.startEpoch < 0 || !it.hasPos || (it.notified & 8)) continue;
    if (it.fav < 3 && it.id != trackId) continue;
    float b, d;
    if (!bearingTo(it, b, d)) continue;
    int walkMin = (int)ceilf(d / WALK_M_PER_MIN);
    int64_t rem = it.startEpoch - now;
    int64_t th = (int64_t)(walkMin + DEPART_MARGIN_MIN) * 60;
    // しきい値を切ってから10分以内で、開始まで1分以上あるときだけ（時計合わせ直後にまとめて鳴らないように）
    if (rem <= th && rem > th - 600 && rem > 60) {
      it.notified |= 8;
      buzz(1, 400);
      lastBuzzMs = millis();
      wake();
      toast(it.name + " そろそろ出発（歩いて約" + String(walkMin) + "分）", 5000);
      return;
    }
  }
}

// ---------------- データ反映 ----------------
static void loadDemo() {
  // 表示確認用の架空データ（実データは上書きしない。何も受け取っていないときだけ使う）
  demoMode = true;
  popupIdx.clear();  // 番号が変わるので吹き出しは閉じる
  items.clear();
  int64_t now = clockValid() ? nowUtc() : 0;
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
    it.hallText = String("ホール") + d.hall;
    it.fav = d.fav;
    it.seen = d.seen;
    if (d.startMin != 99999) {
      it.startEpoch = now + d.startMin * 60;
      it.start = "--:--";
    }
    items.push_back(it);
  }
  placeItems(items, venue);
  if (!loc.valid) {  // デモ表示用の仮の現在地（本体やスマホで決めたものではないので、元は none・時刻0）
    setLocationArea("4", LocSrc::None);
    loc.updatedAt = 0;
  }
}

// データを受け直すと id が振り直されることがあるので、同じ人かどうかは名前・ブース・日時で見る
static bool samePerson(const Item& a, const Item& b) { return a.name == b.name && a.booth == b.booth; }
static bool sameSlot(const Item& a, const Item& b) { return samePerson(a, b) && a.date == b.date && a.start == b.start; }

static void applyItems(std::vector<Item>&& fresh) {
  // 同じ人・同じ出番の通知済みフラグは引き継ぐ（再受信で二重に鳴らさない）
  for (auto& n : fresh)
    for (auto& o : items)
      if (sameSlot(o, n) && o.startEpoch == n.startEpoch) { n.notified = o.notified; break; }
  // 追いかけ中の人を、受け直したデータの中で探し直す（同じ出番→同じ人で1件だけ、の順）
  bool boot = items.empty();
  bool hadTrack = false;
  Item tracked;
  if (trackId >= 0 && !demoMode)
    for (auto& o : items) if (o.id == trackId) { tracked = o; hadTrack = true; break; }
  popupIdx.clear();  // 番号が変わるので吹き出しは閉じる（古い番号で範囲外を読まないように）
  items = std::move(fresh);
  placeItems(items, venue);
  if (trackId >= 0) {
    int found = -1;
    if (hadTrack) {
      for (auto& it : items) if (sameSlot(it, tracked)) { found = it.id; break; }
      if (found < 0) {
        int n = 0;
        for (auto& it : items) if (samePerson(it, tracked)) { found = it.id; n++; }
        if (n != 1) found = -1;  // 同じ人が複数回出るのにどの回か分からないときは解除
      }
    }
    if (boot)  // 起動時: 保存した出演データと保存した trackId は対応しているので id のまま使う
      for (auto& it : items) if (it.id == trackId) { found = it.id; break; }
    if (found >= 0) trackId = found;
    else {
      // 前のデータに見つからない（デモ表示中に追いかけていた等）ときは、解除する
      trackId = -1;
      toast("追いかけ中の人が見つからないので解除", 3000);
    }
    saveSettings();
  }
  if (demoMode && loc.src == LocSrc::None) loc.valid = false;  // デモ用の仮の現在地は本物のデータでは使わない
  demoMode = false;
}

static bool loadStoredData() {
  size_t n;
  char* b = readFile("/appearances.json", &n);
  if (!b) return false;
  std::vector<Item> fresh;
  String err;
  bool ok = parseAppearances(b, n, fresh, err);
  heap_caps_free(b);
  if (!ok) { toast("保存データ読込失敗: " + err, 5000); return false; }
  applyItems(std::move(fresh));
  File f = LittleFS.open("/appearances.json", "r");
  if (f) { dataSavedAt = f.getLastWrite(); f.close(); }
  return true;
}

static void loadVenue() {
  String err;
  size_t n;
  char* b = readFile("/venue.json", &n);
  if (b) {
    bool ok = parseVenue(b, n, venue, err);
    heap_caps_free(b);
    if (ok) return;
    toast("保存した会場データが壊れているため既定値を使用", 4000);
  }
  parseVenue(VENUE_DEFAULT_JSON, strlen(VENUE_DEFAULT_JSON), venue, err);
}

// 見た目。settings.themeIdx が用意したセットならそれを、カスタムなら /theme.json を既定値に重ねて使う
bool hasCustomTheme = false;
static Theme customTheme;

static void loadCustomTheme() {
  size_t n;
  char* b = readFile("/theme.json", &n);
  if (!b) return;
  JsonDocument d(psramAllocator());
  if (!deserializeJson(d, b, n) && d.is<JsonObjectConst>()) {
    customTheme = Theme();
    applyTheme(d.as<JsonObjectConst>(), customTheme);
    hasCustomTheme = true;
  } else toast("保存した見た目が壊れているため使わない", 4000);
  heap_caps_free(b);
}

static void applyThemeIdx() {
  if (settings.themeIdx >= NPRESETS && !hasCustomTheme) settings.themeIdx = 0;
  if (settings.themeIdx >= NPRESETS) theme = customTheme;
  else presetTheme(settings.themeIdx, theme);
  themeVersion++;
}

static const char* themeName() { return presetName(settings.themeIdx); }

// ---------------- 待機画面の画像 ----------------
// スマホから送られた JPEG/PNG を /standby.img にそのまま保存し、起動時に読み直す
static const char* STANDBY_PATH = "/standby.img";

static void loadStandby() {
  size_t n;
  char* b = readFile(STANDBY_PATH, &n);
  if (!b) return;
  String err;
  if (!setWallpaper((const uint8_t*)b, n, err)) toast("待機画面の画像を読めない: " + err, 4000);
  heap_caps_free(b);
}

// 現在地を決めた元（スマホが古い通知で現在地を戻さないよう、時刻と一緒に返す）
static const char* locSrcName() {
  switch (loc.src) {
    case LocSrc::Manual: return "watch";
    case LocSrc::None: return "none";
    default: return "phone";
  }
}

static void addLoc(JsonDocument& d) {
  d["area"] = loc.areaId;
  d["locAt"] = loc.updatedAt;  // UTC秒（本体の時計が未設定のときは信用できない）
  d["locSrc"] = locSrcName();
}

// 接続直後に状態を読まれたときの返事（スマホ側が、このファームで使える機能を知るため）
static void updateIdleStatus() {
  JsonDocument d;
  d["st"] = "idle";
  d["fw"] = FW_VERSION;
  JsonArray caps = d["caps"].to<JsonArray>();
  caps.add("theme");
  caps.add("standby");
  caps.add("watchLocation");
  d["standby"] = hasWallpaper();
  d["items"] = demoMode ? 0 : (int)items.size();
  addLoc(d);
  String s;
  serializeJson(d, s);
  ble::setIdleStatus(s);
}

static void replyStatus(const char* st, const String& msg) {
  JsonDocument d;
  d["st"] = st;
  d["msg"] = msg;
  d["items"] = demoMode ? 0 : (int)items.size();
  addLoc(d);
  d["fw"] = FW_VERSION;
  d["standby"] = hasWallpaper();
  String s;
  serializeJson(d, s);
  ble::notifyStatus(s);
  Serial.println("[status] " + s);
  updateIdleStatus();
}

// 本体の操作で現在地を変えたとき、スマホに知らせる（送信の返事 st:"ok" と区別するため st:"loc"）
static void notifyWatchLocation() {
  JsonDocument d;
  d["st"] = "loc";
  addLoc(d);
  d["x"] = loc.x;
  d["y"] = loc.y;
  String s;
  serializeJson(d, s);
  ble::notifyStatus(s);
  Serial.println("[status] " + s);
  updateIdleStatus();
}

static void handleStandbyImage(const uint8_t* data, size_t len) {
  String err;
  if (!setWallpaper(data, len, err)) { replyStatus("err", "待機画面: " + err); toast("待機画面: " + err, 3000); return; }
  if (!writeFileAtomic(STANDBY_PATH, data, len)) { replyStatus("err", "待機画面: 保存失敗（表示は電源を切るまで）"); return; }
  toast("受信: 待機画面の画像");
  replyStatus("ok", "待機画面");
}

// BLEで受け取った1メッセージを処理する
static void handleMessage(char* buf, size_t len) {
  JsonDocument doc(psramAllocator());
  auto e = deserializeJson(doc, buf, len);
  if (e) { ble::notifyStatus(String("{\"st\":\"err\",\"msg\":\"JSON ") + e.c_str() + "\"}"); toast("受信JSONエラー"); return; }
  JsonObjectConst root = doc.as<JsonObjectConst>();
  String summary;

  if (root["clock"].is<int64_t>() || root["clock"].is<double>()) {
    int64_t t = root["clock"].as<int64_t>();
    if (t > 1735689600) { setClock(t, true); summary += "時計 "; }
  }
  if (root["venue"].is<JsonObjectConst>()) {
    Venue nv;
    String err;
    if (parseVenueObj(root["venue"], nv, err)) {
      venue = std::move(nv);
      String s;
      serializeJson(root["venue"], s);
      writeFileAtomic("/venue.json", (const uint8_t*)s.c_str(), s.length());
      buildManualCandidates();
      placeItems(items, venue);
      summary += "会場 ";
    }
  }
  if (root["theme"].is<JsonObjectConst>()) {
    // 送られたキーだけ既定値から変える（前回送ったテーマには重ねない＝送った内容がそのまま今の見た目）
    customTheme = Theme();
    int n = applyTheme(root["theme"], customTheme);
    hasCustomTheme = true;
    String s;
    serializeJson(root["theme"], s);
    writeFileAtomic("/theme.json", (const uint8_t*)s.c_str(), s.length());
    settings.themeIdx = NPRESETS;  // 送った見た目に切り替える（本体のボタンで用意したセットにも戻せる）
    applyThemeIdx();
    saveSettings();
    summary += "見た目カスタム(" + String(n) + "項目) ";
  } else if (root.containsKey("theme") && root["theme"].isNull()) {
    hasCustomTheme = false;
    LittleFS.remove("/theme.json");
    settings.themeIdx = 0;
    applyThemeIdx();
    saveSettings();
    summary += "見た目を標準に ";
  }
  if (root["standby"].is<JsonObjectConst>()) {
    JsonObjectConst sb = root["standby"];
    if (sb["clock"].is<bool>()) settings.standbyClock = sb["clock"];
    saveSettings();
    summary += String("待機画面の時計") + (settings.standbyClock ? "あり " : "なし ");
  } else if (root.containsKey("standby") && root["standby"].isNull()) {
    clearWallpaper();
    LittleFS.remove(STANDBY_PATH);
    summary += "待機画面の画像を消去 ";
  }
  if (root["appearances"].is<JsonArrayConst>()) {
    std::vector<Item> fresh;
    String err;
    if (parseAppearancesArr(root["appearances"], fresh, err)) {
      // 保存は appearances だけを共通JSON形式で（時計・現在地は別ファイル）
      JsonDocument out(psramAllocator());
      out["version"] = root["version"] | 1;
      out["updatedAt"] = root["updatedAt"];
      out["appearances"] = root["appearances"];
      String s;
      serializeJson(out, s);
      bool saved = writeFileAtomic("/appearances.json", (const uint8_t*)s.c_str(), s.length());
      size_t cnt = fresh.size();
      applyItems(std::move(fresh));
      dataSavedAt = nowUtc();
      summary += "出演" + String(cnt) + "件" + (saved ? "" : "(保存失敗)") + " ";
    }
  }
  JsonObjectConst l = root["location"];
  if (!l.isNull()) {
    bool ok = false;
    if (l["area"].is<const char*>()) ok = setLocationArea(l["area"].as<const char*>(), LocSrc::PhoneArea);
    else if (l["booth"].is<const char*>()) ok = setLocationArea(l["booth"].as<const char*>(), LocSrc::PhoneArea);
    else if (l["x"].is<float>() && l["y"].is<float>()) { setLocationXY(l["x"], l["y"], LocSrc::PhoneXY); ok = true; }
    else if (l["lat"].is<double>() && l["lng"].is<double>() && venue.hasGeo) {
      // GPSは補助。屋内ではずれる前提で、地図座標へ換算して範囲判定だけ行う
      double lat = l["lat"], lng = l["lng"];
      float dyNorth = (lat - venue.lat0) * 111320.0;
      float dxEast = (lng - venue.lng0) * 111320.0 * cos(venue.lat0 * DEG_TO_RAD);
      float a = -venue.northDeg * DEG_TO_RAD;  // 真北基準→地図基準
      float mx = dxEast * cos(a) - (-dyNorth) * sin(a);
      float my = dxEast * sin(a) + (-dyNorth) * cos(a);
      setLocationXY(mx, my, LocSrc::PhoneGps);
      loc.accuracy = l["acc"] | -1.0f;
      ok = true;
    }
    if (ok) { saveLocation(); summary += "現在地 "; }
    else summary += "現在地不明 ";
  }
  if (summary.isEmpty()) summary = "変更なし";
  // 時計と現在地だけの受信（GPSで歩きながら何度も来る）は画面に出さない。返事は送る
  String rest = summary;
  rest.replace("時計 ", "");
  rest.replace("現在地 ", "");
  if (!rest.isEmpty()) toast("受信: " + summary);
  replyStatus("ok", summary);
}

static void wake();
// 開発・実機確認用（ボタンを押せない遠隔確認のため）。
// "!wake" 画面を点ける ／ "!range N" 距離の段階を N(0〜7、0が10m) にして点ける（地図の描き直し時間がログに出る）
static void serialCommand(const String& cmd) {
  if (cmd.startsWith("!wake")) { wake(); Serial.println("cmd: wake"); }
  else if (cmd.startsWith("!range ")) {
    int r = cmd.substring(7).toInt();
    if (r >= 0 && r < NRANGES) { settings.rangeM = RANGES[r]; wake(); Serial.printf("cmd: range %d (%dm)\n", r, (int)RANGES[r]); }
  } else Serial.println("cmd: unknown");
}

// USBシリアルからも同じJSONを1行で受け付ける（開発・確実用。BLEと同じ処理に流す）
static void serialTick() {
  static char* buf = nullptr;
  static size_t n = 0;
  static const size_t CAP = 256 * 1024;  // シリアルはJSONだけ（画像はBLEで送る）
  while (Serial.available()) {
    if (!buf) buf = (char*)heap_caps_malloc(CAP + 1, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT);
    if (!buf) return;
    int c = Serial.read();
    if (c == '\n' || c == '\r') {
      if (n > 0 && buf[0] == '{') {
        buf[n] = 0;
        Serial.printf("serial json %u bytes\n", (unsigned)n);
        handleMessage(buf, n);
      }
      else if (n > 0 && buf[0] == '!') serialCommand(String(buf, n));  // 開発用の短い命令
      n = 0;
    } else if (n < CAP) {
      buf[n++] = (char)c;
    }
  }
}

// ---------------- 充電電流 ----------------
// StopWatchの充電電流は M5PM1 の G3(CHG_PROG) で決まる: LOW=425mA / ハイインピーダンス=185mA（工場出荷）
// https://docs.m5stack.com/en/core/StopWatch 。電池容量(450mAh)はファームでは増えない。
static void applyChargeCurrent() {
  auto& pm = M5.Power.M5pm1;
  pm.setGPIOPull(m5::M5PM1_Class::gpio3, m5::M5PM1_Class::pull_none);
  pm.setGPIOMode(m5::M5PM1_Class::gpio3, m5::M5PM1_Class::input);
  pm.setGPIOOutput(m5::M5PM1_Class::gpio3, false);
  pm.setGPIODrive(m5::M5PM1_Class::gpio3, m5::M5PM1_Class::push_pull);
  pm.setGPIOFunction(m5::M5PM1_Class::gpio3, m5::M5PM1_Class::gpio);
  if (settings.chargeFast) pm.setGPIOMode(m5::M5PM1_Class::gpio3, m5::M5PM1_Class::output);
}

// ---------------- 省電力 ----------------
static void applyBrightness() {
  uint8_t b = BRIGHTS[settings.brightIdx];
  if (dimmed) b = max<int>(10, b / 3);
  M5.Display.setBrightness(b);
}

static void wake() {
  lastInteract = millis();
  if (!displayOn) {
    M5.Display.wakeup();
    displayOn = true;
  }
  if (dimmed) dimmed = false;
  applyBrightness();
}

static void sleepDisplay() {
  if (!displayOn) return;
  M5.Display.setBrightness(0);
  M5.Display.sleep();
  displayOn = false;
}

// 文字盤が上を向いているか（腕を上げて見ている状態の目安）。
// 軸の向きは実機で未確認。シリアルに加速度を出すので、実機確認で符号が逆なら直す。
static bool faceUp() {
  float ax, ay, az;
  if (!M5.Imu.getAccel(&ax, &ay, &az)) return true;  // IMUが読めなければ消灯判断に使わない
  return az > 0.55f;
}

static void powerTick() {
  uint32_t idle = millis() - lastInteract;
  bool up = faceUp();
  // 一度も「上向き」を検出していないときは腕下げ判定を使わない（軸の符号が想定と逆でも勝手に消えないように）
  static bool seenUp = false;
  if (up) seenUp = true;
  if (up && !faceUpPrev) wake();  // 腕を上げたら点灯
  faceUpPrev = up;
  if (!seenUp) up = true;
  if (!settings.autoOff) {
    if (displayOn && !dimmed && idle > DIM_MS) { dimmed = true; applyBrightness(); }
    return;
  }
  if (displayOn && !up && idle > 4000) { sleepDisplay(); return; }  // 腕を下げたら消灯
  if (displayOn && idle > OFF_MS) { sleepDisplay(); return; }
  if (displayOn && !dimmed && idle > DIM_MS) { dimmed = true; applyBrightness(); }
}

// ---------------- 入力 ----------------
static void nextScreen(int dir) {
  int s = ((int)screen + dir + 3) % 3;
  screen = (Screen)s;
  popupIdx.clear();
}

static void handleInput() {
  bool any = false;
  bool wasOff = !displayOn;
  if (M5.BtnA.wasPressed() || M5.BtnB.wasPressed()) any = true;
  auto td = M5.Touch.getDetail();
  if (td.wasPressed()) any = true;
  if (any) wake();
  if (wasOff) return;  // 消灯中の最初の操作は点灯だけ

  if (screen == Screen::Status) {
    if (M5.BtnA.wasHold()) {  // 見た目を切り替える（用意したセット → カスタム（あれば）→ 最初へ）
      int n = NPRESETS + (hasCustomTheme ? 1 : 0);
      settings.themeIdx = (settings.themeIdx + 1) % n;
      applyThemeIdx();
      saveSettings();
      toast(String("見た目: ") + themeName(), 1500);
    }
    if (M5.BtnA.wasClicked()) { settings.brightIdx = (settings.brightIdx + 1) % NBRIGHTS; applyBrightness(); saveSettings(); }
    if (M5.BtnB.wasClicked()) { settings.chargeFast = !settings.chargeFast; applyChargeCurrent(); saveSettings(); toast(String("充電電流 ") + (settings.chargeFast ? "425mA" : "185mA")); }
    if (td.wasClicked()) {
      if (td.y < CY) settings.autoOff = !settings.autoOff;
      else settings.sweep = !settings.sweep;
      saveSettings();
    }
  } else {
    bool popup = screen == Screen::Radar && popupActive();
    Item* pit = popup ? &items[popupIdx[popupSel]] : nullptr;
    if (M5.BtnA.wasClicked()) {  // 次に広い段階へ（いちばん広いの次はいちばん近く）
      int i = 0;
      while (i < NRANGES && RANGES[i] <= settings.rangeM * 1.01f) i++;
      settings.rangeM = RANGES[i % NRANGES];
      saveSettings();
      toast("レンジ " + String((int)settings.rangeM) + "m", 1200);
    }
    if (pit && M5.BtnB.wasClicked()) {  // 吹き出し中のB: この人を追いかける／やめる
      if (trackId == pit->id) { trackId = -1; toast("追いかけ解除", 1500); }
      else { trackId = pit->id; toast("追いかける: " + pit->name, 1500); }
      saveSettings();
      popupIdx.clear();
    } else if (M5.BtnB.wasClicked()) {
      settings.filterMin = (settings.filterMin + 3) % 4;  // 1→0→3→2→1
      saveSettings();
      const char* names[] = {"全部", "気になる以上", "好き以上", "本命のみ"};
      toast(String("表示: ") + names[settings.filterMin], 1200);
    }
    if (pit && M5.BtnA.wasHold()) {  // 吹き出し中のA長押し: ここに着いた（現在地をこの人の場所に）
      if (!pit->hasPos) toast("この人は場所が未発表なので使えない", 2500);
      else {
        setLocationXY(pit->x, pit->y, LocSrc::Manual);  // ブースが分かればその中心、なければホールの中心
        saveLocation();
        notifyWatchLocation();
        toast("ここに着いた: " + areaLabel(loc.areaId), 2000);
      }
      popupIdx.clear();
    } else if (M5.BtnA.wasHold()) {
      if (manualCandidates.empty()) buildManualCandidates();
      if (!manualCandidates.empty()) {
        if (manualPos < 0) {
          for (int i = 0; i < (int)manualCandidates.size(); i++) if (manualCandidates[i] == loc.areaId) manualPos = i;
        }
        manualPos = (manualPos + 1) % manualCandidates.size();
        setLocationArea(manualCandidates[manualPos], LocSrc::Manual);
        saveLocation();
        notifyWatchLocation();
        toast("現在地(手動): " + areaLabel(loc.areaId), 1500);
      }
    }
    // 画面を長押ししたまま上下になぞる: なめらかにズーム（上へ=寄る、下へ=引く）。離したら地図を描き直して保存
    static float zoomStart = 0;
    if (screen == Screen::Radar && td.isHolding()) {
      if (!zoomDragging) { zoomDragging = true; zoomStart = settings.rangeM; }
      settings.rangeM = constrain(zoomStart * expf((td.y - td.base_y) / 140.0f), RANGE_MIN, RANGE_MAX);
    } else if (zoomDragging) {
      zoomDragging = false;
      saveSettings();
      toast("レンジ " + String((int)roundf(settings.rangeM)) + "m", 1200);
    }
    if (screen == Screen::Radar && td.wasClicked() && inPopupBox(td.x, td.y)) {
      // 吹き出しの枠内のタップ: 次の人を選ぶ（1人だけなら表示を延ばすだけ）。下に隠れたビーコンを押さずに済むように
      popupSel = (popupSel + 1) % popupIdx.size();
      popupUntil = millis() + 10000;
    } else if (screen == Screen::Radar && td.wasClicked()) {
      int best = -1, bd = 36 * 36;
      for (int i = 0; i < (int)blips.size(); i++) {
        int dx = blips[i].x - td.x, dy = blips[i].y - td.y;
        if (dx * dx + dy * dy < bd) { bd = dx * dx + dy * dy; best = i; }
      }
      if (best >= 0) {
        std::vector<int> m = blips[best].members;
        auto lead = std::find(m.begin(), m.end(), blips[best].lead);  // 代表の人を先頭に
        if (lead != m.end()) std::iter_swap(m.begin(), lead);
        if (popupActive() && popupIdx == m) {
          popupSel = (popupSel + 1) % m.size();  // 同じ所をもう一度タップ: 次の人を選ぶ
          popupUntil = millis() + 10000;          // 選んでいる間は長めに出す
        } else {
          popupIdx = m;
          popupSel = 0;
          popupUntil = millis() + (m.size() > 1 ? 10000 : 5000);
        }
      }
      else popupIdx.clear();
    }
  }
  if (M5.BtnB.wasHold()) nextScreen(1);
  if (td.wasFlicked() && abs(td.distanceX()) > 60) nextScreen(td.distanceX() < 0 ? 1 : -1);
}

// ---------------- setup / loop ----------------
void setup() {
  Serial.setRxBufferSize(64 * 1024);  // USBシリアルで大きなJSON（出演100件超で約40KB）を送っても欠けないように
  auto cfg = M5.config();
  cfg.serial_baudrate = 115200;
  cfg.internal_imu = true;
  cfg.internal_rtc = true;
  M5.begin(cfg);
  setenv("TZ", "JST-9", 1);
  tzset();

  W = M5.Display.width();
  H = M5.Display.height();
  CX = W / 2;
  CY = H / 2;
  Serial.printf("autosalon-radar %s board=%d display=%dx%d\n", FW_VERSION, (int)M5.getBoard(), W, H);

  M5.Display.setBrightness(BRIGHTS[1]);
  M5.Display.fillScreen(TFT_BLACK);
  M5.Display.setFont(&fonts::lgfxJapanGothicP_24);
  M5.Display.setTextDatum(textdatum_t::middle_center);
  M5.Display.setTextColor(rgb(120, 255, 140));
  M5.Display.drawString("オートサロン レーダー", CX, CY);

  if (!LittleFS.begin(true)) Serial.println("LittleFS mount failed");
  loadSettings();
  loadCustomTheme();
  applyThemeIdx();
  applyBrightness();
  applyChargeCurrent();
  clockFromRtc();
  loadVenue();
  if (parseBasemap(BASEMAP_DEFAULT_JSON, strlen(BASEMAP_DEFAULT_JSON))) Serial.printf("basemap: %d lines\n", basemapLines());
  if (parseBoothMap(BOOTHS_DEFAULT_JSON, strlen(BOOTHS_DEFAULT_JSON))) Serial.printf("booths: %d\n", boothMapCount());
  buildManualCandidates();
  loadLocation();
  if (!loadStoredData()) loadDemo();

  canvas.setPsram(true);
  canvas.setColorDepth(16);
  if (!canvas.createSprite(W, H)) Serial.println("canvas alloc failed");

  uint8_t mac[6];
  esp_read_mac(mac, ESP_MAC_BT);
  char name[24];
  snprintf(name, sizeof(name), "AS-Radar-%02X%02X", mac[4], mac[5]);
  loadStandby();
  ble::begin(name);
  updateIdleStatus();
  lastInteract = millis();
  Serial.printf("ready: items=%d demo=%d loc=%s\n", (int)items.size(), demoMode, loc.areaId.c_str());
}

void loop() {
  M5.update();
  buzzTick();

  size_t len;
  uint8_t kind;
  char* msg = ble::takeMessage(&len, &kind);
  if (msg) {
    if (kind == ble::KIND_STANDBY_IMAGE) handleStandbyImage((const uint8_t*)msg, len);
    else handleMessage(msg, len);
    heap_caps_free(msg);
  }

  serialTick();
  handleInput();

  static uint32_t lastSec = 0;
  if (millis() - lastSec >= 1000) {
    lastSec = millis();
    checkNotifications();
    powerTick();
    static uint32_t lastLog = 0;
    if (millis() - lastLog > 10000) {
      lastLog = millis();
      float ax, ay, az;
      M5.Imu.getAccel(&ax, &ay, &az);
      Serial.printf("acc %.2f %.2f %.2f bat=%d%% disp=%d ble=%d\n", ax, ay, az, (int)M5.Power.getBatteryLevel(), displayOn, ble::connected());
    }
  }

  if (!displayOn) {
    for (int i = 0; i < 8; i++) { serialTick(); delay(5); }  // 消灯中は描画しない（BLE受信と通知は続け、シリアルはこまめに読む）
    return;
  }

  static uint32_t lastFrame = 0;
  bool standby = dimmed && hasWallpaper();  // しばらく操作しないと待機画面（画像）にする
  uint32_t frameMs = standby ? 1000 : (dimmed ? 200 : 50);  // 通常20fps、暗転中5fps、待機画面1fps
  if (millis() - lastFrame < frameMs) { delay(2); return; }
  lastFrame = millis();

  int64_t now = nowUtc();
  uint32_t tFrame = micros();
  if (standby) drawStandby(canvas, now);
  else switch (screen) {
    case Screen::Radar: drawRadar(canvas, now); break;
    case Screen::List: drawList(canvas, now); break;
    case Screen::Status: drawStatus(canvas, now); break;
  }
  drawOverlay(canvas, now);
  uint32_t t1 = micros();
  canvas.pushSprite(0, 0);
  // 描画にかかった時間をシリアルに出す（実機での重さの確認用）
  static uint32_t lastBuilds = 0;
  if (radarBuilds != lastBuilds) { lastBuilds = radarBuilds; Serial.printf("radar layer build=%ums\n", (unsigned)(radarBuildUs / 1000)); }
  static uint32_t sumDraw = 0, sumPush = 0, nFrames = 0;
  sumDraw += t1 - tFrame;
  sumPush += micros() - t1;
  if (++nFrames == 100) {
    Serial.printf("frame draw=%ums push=%ums (avg of 100)\n", (unsigned)(sumDraw / 100000), (unsigned)(sumPush / 100000));
    if (radarProfile.length()) Serial.println("radar " + radarProfile);
    sumDraw = sumPush = nFrames = 0;
  }
}
