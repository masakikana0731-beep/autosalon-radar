// データモデル: 会場の範囲（長方形）、出演（appearances）、現在地。
// 表示と計算はすべて本体側で行い、通信が切れても最後に保存したデータで動き続ける。
#pragma once
#include <Arduino.h>
#include <vector>

struct Rect {
  String id, kind, group, hall, name;
  float x0 = 0, y0 = 0, x1 = 0, y1 = 0;
  bool tentative = false;
  float cx() const { return (x0 + x1) * 0.5f; }
  float cy() const { return (y0 + y1) * 0.5f; }
  float area() const { return fabsf((x1 - x0) * (y1 - y0)); }
  bool contains(float x, float y) const {
    return x >= min(x0, x1) && x <= max(x0, x1) && y >= min(y0, y1) && y <= max(y0, y1);
  }
};

struct Venue {
  float northDeg = 0;     // 地図の上方向が向いている方位（真北から時計回りの度）。例: 地図の上が北東なら45
  bool hasGeo = false;    // GPS補助に使う原点の緯度経度があるか
  double lat0 = 0, lng0 = 0;
  std::vector<Rect> areas;   // ホール・まとまり
  std::vector<Rect> booths;  // ブース

  const Rect* findArea(const String& id) const;
  const Rect* findBooth(const String& boothNo, const String& hallId) const;
  // (x,y) を含む最も小さい範囲（ブース優先）
  const Rect* rectAt(float x, float y) const;
  const Rect* findAny(const String& id) const;  // ブースidかエリアid
};

enum class Shape : uint8_t { Live, Soon30, Soon60, Later, Unknown, Ended };

struct Item {
  int id = 0;
  String name, booth, boothNo, hallText, hallId, title, date, start;
  int64_t startEpoch = -1;  // UTC秒。未発表なら -1
  int64_t endEpoch = -1;
  int dateDay = -1;          // 出演日（1970-01-01からの日数、JST）。不明なら -1
  uint8_t fav = 0;
  bool seen = false;
  bool hasPos = false;
  bool posIsBooth = false;
  float x = 0, y = 0;
  uint8_t notified = 0;      // bit0:30分前 bit1:10分前 bit2:開始
};

enum class LocSrc : uint8_t { None, PhoneArea, PhoneXY, PhoneGps, Manual };

struct Location {
  LocSrc src = LocSrc::None;
  String areaId;   // 判定した「今いるエリア」
  float x = 0, y = 0;
  bool valid = false;
  int64_t updatedAt = 0;  // UTC秒
  float accuracy = -1;    // GPSのときの精度(m)
};

// ---- 時刻ユーティリティ（JST固定） ----
int64_t daysFromCivil(int y, int m, int d);
int64_t jstToUtcEpoch(const String& date, const String& hhmm);  // 失敗で -1
int parseDateDay(const String& date);                            // 失敗で -1
bool clockValid();
int64_t nowUtc();
int todayJstDay();
String hallIdFromText(const String& hall);

Shape shapeOf(const Item& it, int64_t now);
String remainText(const Item& it, int64_t now);  // 「あと42分」など
String shortHall(const Item& it);                 // 「東8」「北」など

// ---- 読み込み・保存 ----
bool parseVenue(const char* json, size_t len, Venue& out, String& err);
// 共通JSON形式（appearances配列を持つオブジェクト）を読み込む
bool parseAppearances(const char* json, size_t len, std::vector<Item>& out, String& err);
// BLEで受け取ったJSONの一部から読む
#include <ArduinoJson.h>
bool parseVenueObj(JsonObjectConst root, Venue& out, String& err);
bool parseAppearancesArr(JsonArrayConst arr, std::vector<Item>& out, String& err);
void placeItems(std::vector<Item>& items, const Venue& v);
