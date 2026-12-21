#include "model.h"
#include "psram_alloc.h"
#include <ArduinoJson.h>
#include <sys/time.h>
#include <time.h>

static const int64_t JST_OFFSET = 9 * 3600;

// ---------------- Venue ----------------
const Rect* Venue::findArea(const String& id) const {
  for (auto& r : areas) if (r.id == id) return &r;
  return nullptr;
}

const Rect* Venue::findBooth(const String& boothNo, const String& hallId) const {
  if (boothNo.isEmpty()) return nullptr;
  const Rect* any = nullptr;
  for (auto& r : booths) {
    if (r.id != boothNo) continue;
    if (!hallId.isEmpty() && r.hall == hallId) return &r;
    if (!any) any = &r;
  }
  return any;
}

const Rect* Venue::rectAt(float x, float y) const {
  const Rect* best = nullptr;
  for (auto& r : booths)
    if (r.contains(x, y) && (!best || r.area() < best->area())) best = &r;
  if (best) return best;
  for (auto& r : areas)
    if (r.contains(x, y) && (!best || r.area() < best->area())) best = &r;
  return best;
}

const Rect* Venue::findAny(const String& id) const {
  for (auto& r : booths) if (r.id == id) return &r;
  return findArea(id);
}

// ---------------- 時刻 ----------------
int64_t daysFromCivil(int y, int m, int d) {
  y -= m <= 2;
  const int64_t era = (y >= 0 ? y : y - 399) / 400;
  const unsigned yoe = (unsigned)(y - era * 400);
  const unsigned doy = (153 * (m + (m > 2 ? -3 : 9)) + 2) / 5 + d - 1;
  const unsigned doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
  return era * 146097 + (int64_t)doe - 719468;
}

int parseDateDay(const String& date) {
  int y, m, d;
  if (date.length() < 10 || sscanf(date.c_str(), "%d-%d-%d", &y, &m, &d) != 3) return -1;
  return (int)daysFromCivil(y, m, d);
}

int64_t jstToUtcEpoch(const String& date, const String& hhmm) {
  int day = parseDateDay(date);
  int h, mi;
  if (day < 0 || hhmm.length() < 4 || sscanf(hhmm.c_str(), "%d:%d", &h, &mi) != 2) return -1;
  return (int64_t)day * 86400 + h * 3600 + mi * 60 - JST_OFFSET;
}

#if defined(ARDUINO)
int64_t nowUtc() {
  struct timeval tv;
  gettimeofday(&tv, nullptr);
  return tv.tv_sec;
}
#else
int64_t g_previewNow = 0;  // PCプレビュー用の仮の現在時刻
int64_t nowUtc() { return g_previewNow; }
#endif

bool clockValid() { return nowUtc() > 1735689600; }  // 2025-01-01以降なら合わせ済みとみなす

int todayJstDay() { return (int)((nowUtc() + JST_OFFSET) / 86400); }

String hallIdFromText(const String& hall) {
  if (hall.isEmpty()) return "";
  if (hall.indexOf("イベント") >= 0) return "EV";
  String digits;
  for (size_t i = 0; i < hall.length(); i++) {
    char c = hall[i];
    if (c >= '0' && c <= '9') digits += c;
    else if (digits.length()) break;
  }
  if (digits.length()) return digits;
  if (hall.indexOf("西") >= 0) return "W";
  if (hall.indexOf("中") >= 0) return "C";
  if (hall.indexOf("東") >= 0) return "E";
  if (hall.indexOf("北") >= 0) return "N";
  return "";
}

Shape shapeOf(const Item& it, int64_t now) {
  if (it.startEpoch < 0) {
    // 時刻未発表。出演日が過ぎていれば終了扱い
    if (it.dateDay >= 0 && clockValid() && it.dateDay < todayJstDay()) return Shape::Ended;
    return Shape::Unknown;
  }
  int64_t end = it.endEpoch > it.startEpoch ? it.endEpoch : it.startEpoch + 30 * 60;
  if (now >= end) return Shape::Ended;
  if (now >= it.startEpoch) return Shape::Live;
  int64_t rem = it.startEpoch - now;
  if (rem <= 30 * 60) return Shape::Soon30;
  if (rem <= 60 * 60) return Shape::Soon60;
  return Shape::Later;
}

String remainText(const Item& it, int64_t now) {
  switch (shapeOf(it, now)) {
    case Shape::Live: return "出演中";
    case Shape::Ended: return "終了";
    case Shape::Unknown: return "時間未発表";
    default: break;
  }
  int64_t mins = (it.startEpoch - now + 59) / 60;
  if (mins < 60) return "あと" + String((int)mins) + "分";
  if (mins < 12 * 60) return "あと" + String((int)(mins / 60)) + "時間" + String((int)(mins % 60)) + "分";
  // 半日以上先は日付と時刻で出す（例: 1/16 13:30）
  int m = it.date.length() >= 10 ? it.date.substring(5, 7).toInt() : 0;
  int d = it.date.length() >= 10 ? it.date.substring(8, 10).toInt() : 0;
  return String(m) + "/" + String(d) + " " + it.start;
}

String shortHall(const Item& it) {
  const String& h = it.hallId;
  if (h.isEmpty()) return it.boothNo.isEmpty() ? "場所未発表" : ("#" + it.boothNo);
  if (h == "EV") return "イベントH";
  if (h == "W") return "西";
  if (h == "C") return "中";
  if (h == "E") return "東";
  if (h == "N") return "北";
  int n = h.toInt();
  if (n >= 1 && n <= 3) return "西" + h;
  if (n >= 4 && n <= 6) return "中" + h;
  if (n >= 7 && n <= 8) return "東" + h;
  if (n >= 9 && n <= 11) return "北" + h;
  return "H" + h;
}

// ---------------- JSON ----------------
static String str(JsonVariantConst v) {
  if (v.isNull()) return "";
  if (v.is<const char*>()) return String(v.as<const char*>());
  if (v.is<long>()) return String(v.as<long>());
  return "";
}

static void readRect(JsonObjectConst o, Rect& r) {
  r.id = str(o["id"]);
  r.kind = str(o["kind"]);
  r.group = str(o["group"]);
  r.hall = str(o["hall"]);
  r.name = str(o["name"]);
  r.x0 = o["x0"] | 0.0f;
  r.y0 = o["y0"] | 0.0f;
  r.x1 = o["x1"] | 0.0f;
  r.y1 = o["y1"] | 0.0f;
  r.tentative = o["tentative"] | false;
}

bool parseVenueObj(JsonObjectConst root, Venue& out, String& err) {
  if (!root["areas"].is<JsonArrayConst>()) { err = "venue: areasがない"; return false; }
  Venue v;
  v.northDeg = root["northDeg"] | 0.0f;
  JsonObjectConst geo = root["geo"];
  if (!geo.isNull() && geo["lat0"].is<double>() && geo["lng0"].is<double>()) {
    v.hasGeo = true;
    v.lat0 = geo["lat0"];
    v.lng0 = geo["lng0"];
  }
  for (JsonObjectConst o : root["areas"].as<JsonArrayConst>()) { Rect r; readRect(o, r); if (r.id.length()) v.areas.push_back(r); }
  for (JsonObjectConst o : root["booths"].as<JsonArrayConst>()) { Rect r; readRect(o, r); r.kind = "booth"; if (r.id.length()) v.booths.push_back(r); }
  out = std::move(v);
  return true;
}

bool parseVenue(const char* json, size_t len, Venue& out, String& err) {
  JsonDocument doc(psramAllocator());
  auto e = deserializeJson(doc, json, len);
  if (e) { err = String("venue JSON: ") + e.c_str(); return false; }
  return parseVenueObj(doc.as<JsonObjectConst>(), out, err);
}

bool parseAppearancesArr(JsonArrayConst arr, std::vector<Item>& out, String& err) {
  std::vector<Item> items;
  items.reserve(arr.size());
  for (JsonObjectConst o : arr) {
    Item it;
    it.id = o["id"] | 0;
    it.name = str(o["personName"]);
    it.booth = str(o["boothName"]);
    it.boothNo = str(o["boothNumber"]);
    it.hallText = str(o["hall"]);
    it.hallId = hallIdFromText(it.hallText);
    it.title = str(o["eventTitle"]);
    it.date = str(o["eventDate"]);
    it.start = str(o["startTime"]);
    it.dateDay = parseDateDay(it.date);
    it.startEpoch = jstToUtcEpoch(it.date, it.start);
    it.endEpoch = jstToUtcEpoch(it.date, str(o["endTime"]));
    int f = o["favoriteLevel"] | 0;
    it.fav = (uint8_t)constrain(f, 0, 3);
    it.seen = o["seen"] | false;
    if (it.name.isEmpty()) it.name = it.booth;
    items.push_back(std::move(it));
  }
  out = std::move(items);
  return true;
}

bool parseAppearances(const char* json, size_t len, std::vector<Item>& out, String& err) {
  JsonDocument doc(psramAllocator());
  auto e = deserializeJson(doc, json, len);
  if (e) { err = String("JSON: ") + e.c_str(); return false; }
  JsonArrayConst arr = doc["appearances"];
  if (arr.isNull()) { err = "appearancesがない"; return false; }
  return parseAppearancesArr(arr, out, err);
}

void placeItems(std::vector<Item>& items, const Venue& v) {
  for (auto& it : items) {
    const Rect* r = v.findBooth(it.boothNo, it.hallId);
    it.posIsBooth = r != nullptr;
    if (!r && it.hallId.length()) r = v.findArea(it.hallId);
    it.hasPos = r != nullptr;
    if (r) { it.x = r->cx(); it.y = r->cy(); }
  }
}
