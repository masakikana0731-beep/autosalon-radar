// 画面の描画。ハードウェアに触らないので、PCのプレビュー（tools/preview）でも同じコードで描ける。
#include "app.h"
#include <algorithm>
#include <math.h>
#include <time.h>
#include <esp_heap_caps.h>

const float RANGES[] = {5, 10, 15, 20, 30, 40, 50, 75, 100, 150, 200, 300, 400, 600, 800};
const float RANGE_MIN = 5, RANGE_MAX = 800;
bool zoomDragging = false;
int rangeStepIdx(float m) {
  int best = 0;
  for (int i = 1; i < (int)(sizeof(RANGES) / sizeof(RANGES[0])); i++) if (fabsf(logf(RANGES[i] / m)) < fabsf(logf(RANGES[best] / m))) best = i;
  return best;
}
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
  const C3& c = theme.fav[fav <= 3 ? fav : 0];  // 既定: Lv0灰 / Lv1青 / Lv2ピンク / Lv3赤（theme.h）
  r = c.r; g = c.g; b = c.b;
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
  if (d < 50) return String((int)roundf(d)) + "m";  // 近い距離のズームでも0mに丸めない
  return String((int)(roundf(d / 10) * 10)) + "m";
}

// ---------------- レーダー画面 ----------------
std::vector<Blip> blips;

static void buildBlips(int64_t now) {
  blips.clear();
  float range = settings.rangeM;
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

// ---------------- なめらか描画（アンチエイリアス） ----------------
// 線・円・記号・文字の縁のギザギザを減らすため、画素ごとに覆われる割合で色を混ぜて描く。
// 背景（円・リング・十字）は起動時に1回だけ描いておき、毎フレームはコピーするだけにする。

static inline C3 c3(uint8_t r, uint8_t g, uint8_t b) { return {r, g, b}; }
static inline C3 c3k(C3 c, float k) { k = constrain(k, 0.0f, 1.0f); return {(uint8_t)(c.r * k), (uint8_t)(c.g * k), (uint8_t)(c.b * k)}; }
static inline uint16_t c565(C3 c) { return lgfx::color565(c.r, c.g, c.b); }

static uint16_t* PB = nullptr;  // 描画先スプライトの画素（RGB565、上位下位バイト入れ替え済み）
static int PW = 0, PH = 0;

static void bindTarget(M5Canvas& g) {
  PB = (uint16_t*)g.getBuffer();
  PW = g.width();
  PH = g.height();
}

static inline void unpack(uint16_t raw, int& r, int& g, int& b) {
  uint16_t v = (uint16_t)((raw >> 8) | (raw << 8));
  r = (v >> 8) & 0xF8; r |= r >> 5;
  g = (v >> 3) & 0xFC; g |= g >> 6;
  b = (v << 3) & 0xF8; b |= b >> 5;
}
static inline uint16_t pack(int r, int g, int b) {
  uint16_t v = (uint16_t)(((r & 0xF8) << 8) | ((g & 0xFC) << 3) | (b >> 3));
  return (uint16_t)((v >> 8) | (v << 8));
}

static uint8_t* distLut = nullptr;      // 中心からの距離(px、255で頭打ち)
static int clipR = 0;                    // >0 のとき中心からこの半径の外には描かない

// 形の「覆う割合」だけを記録するモード（記号は1回だけ計算して使い回す）
static uint8_t* MB = nullptr;
static int MW = 0, MH = 0;

// 前のフレームで描いた範囲だけを背景から戻す（全画面のコピーはPSRAMで遅いため）
struct DRect { int x0, y0, x1, y1; };
static std::vector<DRect> dirtyCur;
static uint16_t* frameBuf = nullptr;
static void markDirty(int x0, int y0, int x1, int y1) {
  if (MB || !frameBuf || PB != frameBuf) return;
  x0 = max(0, x0); y0 = max(0, y0); x1 = min(PW - 1, x1); y1 = min(PH - 1, y1);
  if (x0 > x1 || y0 > y1) return;
  dirtyCur.push_back({x0, y0, x1, y1});
}

// a: 0〜1 の不透明度で上に重ねる
static inline void blend(int x, int y, C3 c, float a) {
  if (a <= 0.003f) return;
  if (a > 1) a = 1;
  if (MB) {
    if ((unsigned)x >= (unsigned)MW || (unsigned)y >= (unsigned)MH) return;
    uint8_t& m = MB[y * MW + x];
    m = (uint8_t)(m + a * (255 - m));
    return;
  }
  if ((unsigned)x >= (unsigned)PW || (unsigned)y >= (unsigned)PH) return;
  if (clipR > 0 && distLut && distLut[y * PW + x] > clipR) return;
  uint16_t& p = PB[y * PW + x];
  int r, g, b;
  unpack(p, r, g, b);
  p = pack(r + (c.r - r) * a, g + (c.g - g) * a, b + (c.b - b) * a);
}
// 光らせる（加算）
static inline void addLight(int x, int y, C3 c, float a) {
  if (MB) { blend(x, y, c, a); return; }
  if (a <= 0.003f || (unsigned)x >= (unsigned)PW || (unsigned)y >= (unsigned)PH) return;
  uint16_t& p = PB[y * PW + x];
  int r, g, b;
  unpack(p, r, g, b);
  p = pack(min(255, (int)(r + c.r * a)), min(255, (int)(g + c.g * a)), min(255, (int)(b + c.b * a)));
}

static void aaDisc(float cx, float cy, float r, C3 c, float alpha = 1) {
  int x0 = floorf(cx - r - 1), x1 = ceilf(cx + r + 1), y0 = floorf(cy - r - 1), y1 = ceilf(cy + r + 1);
  markDirty(x0, y0, x1, y1);
  for (int y = y0; y <= y1; y++)
    for (int x = x0; x <= x1; x++) {
      float d = hypotf(x - cx, y - cy);
      blend(x, y, c, constrain(r + 0.5f - d, 0.0f, 1.0f) * alpha);
    }
}

static void aaRing(float cx, float cy, float r, float w, C3 c, float alpha = 1) {
  float ro = r + w / 2 + 1;
  int x0 = floorf(cx - ro), x1 = ceilf(cx + ro), y0 = floorf(cy - ro), y1 = ceilf(cy + ro);
  markDirty(x0, y0, x1, y1);
  for (int y = y0; y <= y1; y++)
    for (int x = x0; x <= x1; x++) {
      float d = fabsf(hypotf(x - cx, y - cy) - r);
      blend(x, y, c, constrain(w / 2 + 0.5f - d, 0.0f, 1.0f) * alpha);
    }
}

static void aaLine(float xa, float ya, float xb, float yb, float w, C3 c, float alpha = 1) {
  float hw = w / 2;
  int x0 = floorf(min(xa, xb) - hw - 1), x1 = ceilf(max(xa, xb) + hw + 1);
  int y0 = floorf(min(ya, yb) - hw - 1), y1 = ceilf(max(ya, yb) + hw + 1);
  float dx = xb - xa, dy = yb - ya, L2 = dx * dx + dy * dy;
  markDirty(x0, y0, x1, y1);
  x0 = max(x0, 0); x1 = min(x1, PW - 1); y0 = max(y0, 0); y1 = min(y1, PH - 1);
  float L = sqrtf(L2), rr = hw + 1.5f;
  for (int y = y0; y <= y1; y++) {
    // 斜めの長い線でも、その行で線に近い範囲だけを調べる（外接四角を全部なめると遅い）
    int xs = x0, xe = x1;
    if (fabsf(dy) > 0.01f * L) {
      float xc = xa + dx * (y - ya) / dy, half = rr * L / fabsf(dy);
      xs = max(x0, (int)floorf(xc - half)); xe = min(x1, (int)ceilf(xc + half));
    }
    for (int x = xs; x <= xe; x++) {
      float t = L2 > 0 ? constrain(((x - xa) * dx + (y - ya) * dy) / L2, 0.0f, 1.0f) : 0;
      float d = hypotf(x - (xa + t * dx), y - (ya + t * dy));
      blend(x, y, c, constrain(hw + 0.5f - d, 0.0f, 1.0f) * alpha);
    }
  }
}

// 多角形を縁のぼかしなしで塗る（地図の建物など数が多いもの用。縁は aaLine で描く）
static void fillPolyFlat(const float* px, const float* py, int n, C3 c, float alpha) {
  float miny = 1e9, maxy = -1e9;
  for (int i = 0; i < n; i++) { miny = min(miny, py[i]); maxy = max(maxy, py[i]); }
  int y0 = max(0, (int)ceilf(miny - 0.5f)), y1 = min(PH - 1, (int)floorf(maxy - 0.5f));
  float xs[64];
  for (int y = y0; y <= y1; y++) {
    float qy = y + 0.5f;
    int m = 0;
    for (int i = 0, j = n - 1; i < n && m < 64; j = i++)
      if ((py[i] > qy) != (py[j] > qy)) xs[m++] = px[i] + (qy - py[i]) * (px[j] - px[i]) / (py[j] - py[i]);
    std::sort(xs, xs + m);
    for (int k = 0; k + 1 < m; k += 2) {
      int xa = max(0, (int)ceilf(xs[k] - 0.5f)), xb = min(PW - 1, (int)floorf(xs[k + 1] - 0.5f));
      for (int x = xa; x <= xb; x++) blend(x, y, c, alpha);
    }
  }
}

// 角の丸い四角の中を暗くする（地図の上に文字を置くパネル用）
static void shadePanel(int x0, int y0, int x1, int y1, int r, float k) {
  markDirty(x0, y0, x1, y1);
  int kk = (int)(k * 256);
  for (int y = max(0, y0); y <= min(PH - 1, y1); y++) {
    int dyc = y < y0 + r ? y0 + r - y : (y > y1 - r ? y - (y1 - r) : 0);
    int inset = dyc ? r - (int)sqrtf((float)(r * r - dyc * dyc)) : 0;
    uint16_t* row = PB + y * PW;
    for (int x = max(0, x0 + inset); x <= min(PW - 1, x1 - inset); x++) {
      int rr, gg, bb;
      unpack(row[x], rr, gg, bb);
      row[x] = pack((rr * kk) >> 8, (gg * kk) >> 8, (bb * kk) >> 8);
    }
  }
}

// 多角形（凸でなくてよい）を 4x4 の小さな点で覆う割合を数えて塗る
static void aaPoly(const float* px, const float* py, int n, C3 c, float alpha = 1) {
  float minx = 1e9, maxx = -1e9, miny = 1e9, maxy = -1e9;
  for (int i = 0; i < n; i++) { minx = min(minx, px[i]); maxx = max(maxx, px[i]); miny = min(miny, py[i]); maxy = max(maxy, py[i]); }
  minx = max(minx, 0.0f); miny = max(miny, 0.0f); maxx = min(maxx, (float)(PW - 1)); maxy = min(maxy, (float)(PH - 1));  // 画面の外は数えない
  if (minx > maxx || miny > maxy) return;
  markDirty(floorf(minx), floorf(miny), ceilf(maxx), ceilf(maxy));
  for (int y = floorf(miny); y <= ceilf(maxy); y++)
    for (int x = floorf(minx); x <= ceilf(maxx); x++) {
      int hit = 0;
      for (int sy = 0; sy < 4; sy++)
        for (int sx = 0; sx < 4; sx++) {
          float qx = x - 0.375f + sx * 0.25f, qy = y - 0.375f + sy * 0.25f;
          bool in = false;
          for (int i = 0, j = n - 1; i < n; j = i++)
            if (((py[i] > qy) != (py[j] > qy)) && (qx < (px[j] - px[i]) * (qy - py[i]) / (py[j] - py[i]) + px[i])) in = !in;
          hit += in;
        }
      if (hit) blend(x, y, c, hit / 16.0f * alpha);
    }
}

static void aaGlow(float cx, float cy, float R, C3 c, float strength) {
  int x0 = floorf(cx - R), x1 = ceilf(cx + R), y0 = floorf(cy - R), y1 = ceilf(cy + R);
  for (int y = y0; y <= y1; y++)
    for (int x = x0; x <= x1; x++) {
      float k = 1.0f - hypotf(x - cx, y - cy) / R;
      if (k > 0) addLight(x, y, c, strength * k * k);
    }
}

// ---------------- 形の使い回し ----------------
struct Mask { int key, w, h; uint8_t* a; };
static std::vector<Mask> masks;

// draw(cx, cy) で描いた形の覆う割合を、size×size の表に記録して覚えておく
template <class F>
static const Mask& getMask(int key, int size, F draw) {
  for (auto& m : masks) if (m.key == key) return m;
  Mask m{key, size, size, (uint8_t*)heap_caps_malloc(size * size, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT)};
  memset(m.a, 0, size * size);
  MB = m.a; MW = size; MH = size;
  draw(size / 2.0f, size / 2.0f);
  MB = nullptr;
  masks.push_back(m);
  return masks.back();
}

static void drawMask(int cx, int cy, const Mask& m, C3 c, float mul = 1, bool additive = false) {
  int x0 = cx - m.w / 2, y0 = cy - m.h / 2;
  markDirty(x0, y0, x0 + m.w - 1, y0 + m.h - 1);
  int ia = (int)(mul * 256);
  for (int y = 0; y < m.h; y++) {
    int py = y0 + y;
    if ((unsigned)py >= (unsigned)PH) continue;
    const uint8_t* row = m.a + y * m.w;
    for (int x = 0; x < m.w; x++) {
      int a = row[x];
      if (!a) continue;
      int px = x0 + x;
      if ((unsigned)px >= (unsigned)PW) continue;
      if (clipR > 0 && distLut && distLut[py * PW + px] > clipR) continue;
      a = (a * ia) >> 8;
      if (!a) continue;
      uint16_t& p = PB[py * PW + px];
      int r, g, b;
      unpack(p, r, g, b);
      if (additive) p = pack(min(255, r + ((c.r * a) >> 8)), min(255, g + ((c.g * a) >> 8)), min(255, b + ((c.b * a) >> 8)));
      else p = pack(r + (((c.r - r) * a) >> 8), g + (((c.g - g) * a) >> 8), b + (((c.b - b) * a) >> 8));
    }
  }
}

// ---------------- なめらか文字 ----------------
// 日本語フォントは点の有無だけの字形なので、2倍の大きさで描いてから縮小し、縁を中間色にする。
// 縮小は黒地に対して行い、透明色=黒で重ねる（レーダーは黒に近い地なので縁が自然になじむ）。
// 毎回作ると遅いので、文字列・大きさ・色ごとに作った画像を覚えておく。
struct TxtEntry { String key; M5Canvas* spr; uint32_t used; };
static std::vector<TxtEntry> tcache;
static uint32_t tclock = 0;
static const size_t TCACHE_MAX = 40;

static const lgfx::IFont* fontFor(int size, float& zoom) {
  if (size <= 16) { zoom = size / 32.0f; return &fonts::lgfxJapanGothicP_32; }
  zoom = size / 40.0f;
  return &fonts::lgfxJapanGothicP_40;
}

static M5Canvas* textSprite(const String& s, int size, C3 c) {
  String key = String(size) + "|" + String((int)c565(c)) + "|" + s;
  for (auto& e : tcache)
    if (e.key == key) { e.used = ++tclock; return e.spr; }
  float zoom;
  const lgfx::IFont* f = fontFor(size, zoom);
  M5Canvas big;
  big.setPsram(true);
  big.setColorDepth(16);
  big.setFont(f);
  int bw = max(4, (int)big.textWidth(s) + 6), bh = big.fontHeight() + 6;
  if (!big.createSprite(bw, bh)) return nullptr;
  big.fillScreen(TFT_BLACK);
  big.setTextColor(c565(c));
  big.setTextDatum(textdatum_t::top_left);
  big.drawString(s, 3, 3);
  M5Canvas* small = new M5Canvas();
  small->setPsram(true);
  small->setColorDepth(16);
  int sw = max(2, (int)ceilf(bw * zoom)), sh = max(2, (int)ceilf(bh * zoom));
  if (!small->createSprite(sw, sh)) { delete small; return nullptr; }
  small->fillScreen(TFT_BLACK);
  big.setPivot(bw / 2.0f, bh / 2.0f);
  big.pushRotateZoomWithAA(small, sw / 2.0f, sh / 2.0f, 0, zoom, zoom);
  big.deleteSprite();
  if (tcache.size() >= TCACHE_MAX) {
    auto old = std::min_element(tcache.begin(), tcache.end(), [](const TxtEntry& a, const TxtEntry& b) { return a.used < b.used; });
    old->spr->deleteSprite();
    delete old->spr;
    tcache.erase(old);
  }
  tcache.push_back({key, small, ++tclock});
  return small;
}

enum Align { AL_LEFT, AL_CENTER, AL_RIGHT };

static int txtWidth(const String& s, int size) {
  float zoom;
  const lgfx::IFont* f = fontFor(size, zoom);
  M5Canvas tmp;
  tmp.setFont(f);
  return (int)(tmp.textWidth(s) * zoom);
}

// (x, y) は align の位置・文字の縦中央
static void txt(M5Canvas& g, const String& s, int x, int y, int size, C3 c, Align al = AL_LEFT) {
  if (s.isEmpty()) return;
  M5Canvas* sp = textSprite(s, size, c);
  if (!sp) return;
  float zoom;
  fontFor(size, zoom);
  int pad = (int)roundf(3 * zoom);
  int w = sp->width() - 2 * pad;
  int left = al == AL_LEFT ? x : (al == AL_CENTER ? x - w / 2 : x - w);
  markDirty(left - pad, y - sp->height() / 2, left - pad + sp->width() - 1, y - sp->height() / 2 + sp->height() - 1);
  sp->pushSprite(&g, left - pad, y - sp->height() / 2, TFT_BLACK);
}

// ---------------- 背景（1回だけ作る） ----------------
static M5Canvas* baseLayer = nullptr;   // レーダー背景
static M5Canvas* plainLayer = nullptr;  // リスト・設定画面の背景
static uint16_t* angLut = nullptr;      // 中心から見た方位（1周=65536）

static uint32_t builtTheme = 0;  // 背景を作ったときのテーマ

static void clearTextCache() {
  for (auto& e : tcache) { e.spr->deleteSprite(); delete e.spr; }
  tcache.clear();
}

static void buildLayers(M5Canvas& g) {
  int w = g.width(), h = g.height();
  const C3 GRID = theme.grid, GRID_DIM = theme.gridDim;
  auto mk = [&](M5Canvas*& p) {
    if (!p) {
      p = new M5Canvas();
      p->setPsram(true);
      p->setColorDepth(16);
      p->createSprite(w, h);
    }
    p->fillScreen(TFT_BLACK);
  };
  mk(baseLayer);
  mk(plainLayer);
  builtTheme = themeVersion;
  bool lutNew = !angLut;
  if (!angLut) angLut = (uint16_t*)heap_caps_malloc(w * h * 2, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT);
  if (!distLut) distLut = (uint8_t*)heap_caps_malloc(w * h, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT);
  if (lutNew) for (int y = 0; y < h; y++)
    for (int x = 0; x < w; x++) {
      float dx = x - CX, dy = y - CY;
      float a = atan2f(dx, -dy);  // 北=0、時計回り
      if (a < 0) a += 2 * PI;
      if (angLut) angLut[y * w + x] = (uint16_t)(a / (2 * PI) * 65535.0f);
      if (distLut) distLut[y * w + x] = (uint8_t)min(255.0f, sqrtf(dx * dx + dy * dy));
    }

  // レーダー背景: 中心ほどわずかに明るい深緑の円、リング、十字、目盛り
  bindTarget(*baseLayer);
  for (int y = 0; y < h; y++)
    for (int x = 0; x < w; x++) {
      float d = hypotf(x - CX, y - CY);
      float k = 1.0f - d / R_OUTER;
      const C3 &a = theme.bgEdge, &b = theme.bgCenter;
      C3 c = {(uint8_t)(a.r + (b.r - a.r) * k), (uint8_t)(a.g + (b.g - a.g) * k), (uint8_t)(a.b + (b.b - a.b) * k)};
      blend(x, y, c, constrain(R_OUTER + 0.5f - d, 0.0f, 1.0f));
    }
  // 外周の枠（計器のベゼル）: レンジ端の外側を一段暗くする
  for (int y = 0; y < h; y++)
    for (int x = 0; x < w; x++) {
      float d = hypotf(x - CX, y - CY);
      if (d > R_PLOT + 1 && d < R_OUTER + 1) blend(x, y, c3(0, 0, 0), 0.55f * constrain(d - R_PLOT - 1, 0.0f, 1.0f) * constrain(R_OUTER + 0.5f - d, 0.0f, 1.0f));
    }
  // 距離の輪: 内側は点線、レンジ端は実線
  for (int k = 1; k <= 3; k++) {
    float r = R_PLOT * k / 4.0f;
    int nd = (int)(2 * PI * r / 6);  // 約6pxごとの点
    for (int i = 0; i < nd; i++) {
      float a = i * 2 * PI / nd;
      aaDisc(CX + r * sinf(a), CY - r * cosf(a), 0.8f, GRID_DIM);
    }
  }
  aaRing(CX, CY, R_PLOT, 1.2f, GRID);
  aaRing(CX, CY, R_OUTER - 1, 2.0f, GRID);
  // 十字は中心を空けた破線
  for (int sgn = -1; sgn <= 1; sgn += 2)
    for (int d = 16; d < R_PLOT - 4; d += 12) {
      aaLine(CX + sgn * d, CY, CX + sgn * (d + 6), CY, 1.0f, GRID_DIM);
      aaLine(CX, CY + sgn * d, CX, CY + sgn * (d + 6), 1.0f, GRID_DIM);
    }
  if (theme.showTicks) for (int i = 0; i < 72; i++) {  // 5度ごとの目盛り（30度ごとに長く）
    float a = i * 5 * DEG_TO_RAD, len = (i % 6 == 0) ? 9 : 4;
    float sx = sinf(a), sy = -cosf(a);
    aaLine(CX + sx * (R_OUTER - 4), CY + sy * (R_OUTER - 4), CX + sx * (R_OUTER - 4 - len), CY + sy * (R_OUTER - 4 - len), i % 6 == 0 ? 1.6f : 1.0f, i % 6 == 0 ? GRID : GRID_DIM);
  }
  if (theme.showNorth) {  // 方位の文字（北は目立たせ、三角を添える）
    const int rl = R_PLOT + 14;
    float px[3] = {(float)CX, (float)CX - 6, (float)CX + 6}, py[3] = {(float)CY - R_OUTER + 3, (float)CY - R_OUTER + 12, (float)CY - R_OUTER + 12};
    aaPoly(px, py, 3, theme.north);
    txt(*baseLayer, "N", CX, CY - rl, 16, theme.north, AL_CENTER);
    txt(*baseLayer, "E", CX + rl, CY, 16, theme.ringLabel, AL_CENTER);
    txt(*baseLayer, "S", CX, CY + rl, 16, theme.ringLabel, AL_CENTER);
    txt(*baseLayer, "W", CX - rl, CY, 16, theme.ringLabel, AL_CENTER);
  }

  bindTarget(*plainLayer);
  aaRing(CX, CY, R_OUTER - 1, 2.2f, GRID);
}

static void drawVenue(M5Canvas& g, float range);
static bool layerChanged = false;
static const uint16_t* layerBuf = nullptr;  // 今のフレームの背景
static bool fullFrame = false;              // このフレームで背景を全部戻したか
static DRect prevSweep = {0, 0, -1, -1};     // 前のフレームでスイープを描いた範囲
static M5Canvas* radarLayer = nullptr;  // レーダー背景＋会場の枠（現在地・レンジが変わったときだけ描き直す）
static String radarKey;

static void beginFrame(M5Canvas& g, bool radar) {
  if (!baseLayer || builtTheme != themeVersion) {  // 初回とテーマが変わったとき
    clearTextCache();
    buildLayers(g);
    radarKey = "";
    prevSweep = {0, 0, -1, -1};
    layerChanged = true;
  }
  M5Canvas* layer = plainLayer;
  static float builtRange = 0;
  float zoomPrev = 0;  // >0: 指でズーム中。描き直さず、前に描いた層をこの倍率で見せる
  if (radar) {
    float range = settings.rangeM;
    String key = String((int)(loc.x * 10)) + "," + String((int)(loc.y * 10)) + "," + loc.areaId + "," + String((int)loc.valid) + "," + String((int)venue.areas.size()) + "," + String((int)venue.booths.size()) + "," + String((int)(venue.northDeg * 10)) + "," + String(basemapLines()) + "," + String((int)basemapMatchesVenue()) + "," + String(boothMapCount());
    if (!radarLayer) {
      radarLayer = new M5Canvas();
      radarLayer->setPsram(true);
      radarLayer->setColorDepth(16);
      radarLayer->createSprite(g.width(), g.height());
      radarKey = "";
    }
    String keyR = key + "," + String((int)(range * 10));
    if (zoomDragging && radarKey.indexOf(key + ",") == 0 && builtRange > 0) {
      if (keyR != radarKey) zoomPrev = builtRange / range;
    } else if (keyR != radarKey) {
      key = keyR;
      builtRange = range;
      memcpy(radarLayer->getBuffer(), baseLayer->getBuffer(), (size_t)g.width() * g.height() * 2);
      bindTarget(*radarLayer);
      uint32_t tb0 = micros();
      drawVenue(*radarLayer, range);
      radarBuildUs = micros() - tb0;
      radarBuilds++;
      radarKey = key;
      layerChanged = true;
    }
    if (zoomPrev > 0) layerChanged = true;  // ズーム中は毎回全体を描く
    layer = radarLayer;
  }
  static M5Canvas* lastLayer = nullptr;
  uint16_t* dst = (uint16_t*)g.getBuffer();
  const uint16_t* src = (const uint16_t*)layer->getBuffer();
  int w = g.width();
  if (zoomPrev > 0) {
    // 前に描いた層を拡大縮小して専用の層に描き、円の外（枠・目盛り）は元の背景に戻す
    static M5Canvas* zoomLayer = nullptr;
    if (!zoomLayer) {
      zoomLayer = new M5Canvas();
      zoomLayer->setPsram(true);
      zoomLayer->setColorDepth(16);
      zoomLayer->createSprite(g.width(), g.height());
    }
    uint16_t* zb = (uint16_t*)zoomLayer->getBuffer();
    const uint16_t* bb = (const uint16_t*)baseLayer->getBuffer();
    size_t npx = (size_t)w * g.height();
    memcpy(zb, bb, npx * 2);
    radarLayer->setPivot(CX, CY);
    radarLayer->pushRotateZoom(zoomLayer, CX, CY, 0, zoomPrev, zoomPrev);
    if (distLut) for (size_t i = 0; i < npx; i++) if (distLut[i] > R_PLOT) zb[i] = bb[i];
    memcpy(dst, zb, npx * 2);
    src = zb;
  } else if (layer != lastLayer || layerChanged || dst != frameBuf) {
    memcpy(dst, src, (size_t)w * g.height() * 2);  // 画面が切り替わったときだけ全体を戻す
  } else {
    for (auto& r : dirtyCur)
      for (int y = r.y0; y <= r.y1; y++) memcpy(dst + y * w + r.x0, src + y * w + r.x0, (size_t)(r.x1 - r.x0 + 1) * 2);
  }
  fullFrame = (layer != lastLayer || layerChanged || dst != frameBuf);
  if (fullFrame) prevSweep = {0, 0, -1, -1};
  layerBuf = src;
  lastLayer = layer;
  layerChanged = false;
  dirtyCur.clear();
  bindTarget(g);
  frameBuf = dst;
}

// スイープの光（尾を引いて減衰）。画素ごとに方位を表から引いて色を決めるので段差が出ない
static void drawSweep(float sweepDeg) {
  if (!angLut || !distLut) return;
  const float TRAIL = theme.sweepTrail;
  const C3 col = theme.sweep, lc = theme.sweepLine;
  float a1 = sweepDeg * DEG_TO_RAD, a0 = (sweepDeg - TRAIL) * DEG_TO_RAD;
  // 扇形を囲む範囲だけ調べる
  float xs[4] = {0, R_PLOT * sinf(a0), R_PLOT * sinf(a1), R_PLOT * sinf((a0 + a1) / 2)};
  float ys[4] = {0, -R_PLOT * cosf(a0), -R_PLOT * cosf(a1), -R_PLOT * cosf((a0 + a1) / 2)};
  float minx = 0, maxx = 0, miny = 0, maxy = 0;
  for (int i = 0; i < 4; i++) { minx = min(minx, xs[i]); maxx = max(maxx, xs[i]); miny = min(miny, ys[i]); maxy = max(maxy, ys[i]); }
  for (int q = 0; q < 4; q++) {  // 軸をまたぐときは縁まで広げる
    float qa = q * 90.0f;
    float rel = fmodf(sweepDeg - qa + 720.0f, 360.0f);
    if (rel <= TRAIL) {
      if (q == 0) miny = -R_PLOT;
      if (q == 1) maxx = R_PLOT;
      if (q == 2) maxy = R_PLOT;
      if (q == 3) minx = -R_PLOT;
    }
  }
  int x0 = max(0, (int)(CX + minx) - 1), x1 = min(PW - 1, (int)(CX + maxx) + 1);
  int y0 = max(0, (int)(CY + miny) - 1), y1 = min(PH - 1, (int)(CY + maxy) + 1);
  // 前のフレームの範囲も合わせて、背景から直接「背景＋光」を書く（戻す処理と光を足す処理を1回で済ませる）
  DRect cur = {x0, y0, x1, y1};
  if (prevSweep.x1 >= prevSweep.x0) {
    x0 = min(x0, prevSweep.x0); y0 = min(y0, prevSweep.y0);
    x1 = max(x1, prevSweep.x1); y1 = max(y1, prevSweep.y1);
  }
  prevSweep = cur;
  uint32_t s16 = (uint32_t)(fmodf(sweepDeg, 360.0f) / 360.0f * 65536.0f) & 0xFFFF;
  const uint32_t trail16 = (uint32_t)(TRAIL / 360.0f * 65536.0f);
  // 後ろへの距離→明るさ(0〜255)の表
  static uint8_t fade[257];
  static uint32_t fadeTheme = 0;
  if (fadeTheme != themeVersion) {
    for (int i = 0; i <= 256; i++) { float k = 1.0f - i / 256.0f; fade[i] = (uint8_t)(theme.sweepGlow * k * k * k * 255); }
    fadeTheme = themeVersion;
  }
  for (int y = y0; y <= y1; y++) {
    int dy = y - CY;
    if (dy * dy > R_PLOT * R_PLOT) continue;
    int half = (int)sqrtf((float)(R_PLOT * R_PLOT - dy * dy));
    int xa = max(x0, CX - half), xb = min(x1, CX + half);
    const uint16_t* al = angLut + y * PW;
    uint16_t* prow = PB + y * PW;
    const uint16_t* lrow = layerBuf + y * PW;
    const uint8_t* drow = distLut + y * PW;
    for (int x = xa; x <= xb; x++) {
      uint32_t behind = (s16 - al[x]) & 0xFFFF;  // 走査線からどれだけ後ろか
      uint16_t bg = lrow[x];
      int a = behind > trail16 ? 0 : fade[(behind << 8) / trail16];
      // 走査線そのもの（なめらかな細い線）: 線までの距離 ≒ 中心からの距離 × 角度の差
      uint32_t near16 = behind < 32768 ? behind : 65536 - behind;
      int edge = 0;
      if (near16 < 1200) {
        float perp = drow[x] * (near16 * (6.2831853f / 65536.0f));
        float cov = 1.3f - perp;  // 線幅 約1.6px
        if (cov > 0) edge = cov >= 1 ? 255 : (int)(cov * 255);
      }
      if (!a && !edge) { prow[x] = bg; continue; }
      int r, g, b;
      unpack(bg, r, g, b);
      r = min(255, r + ((col.r * a) >> 8)); g = min(255, g + ((col.g * a) >> 8)); b = min(255, b + ((col.b * a) >> 8));
      if (edge) { r += ((lc.r - r) * edge) >> 8; g += ((lc.g - g) * edge) >> 8; b += ((lc.b - b) * edge) >> 8; }
      prow[x] = pack(r, g, b);
    }
  }
}

// ---------------- 記号 ----------------
static void drawStar(float x, float y, float r, C3 c) {
  float px[10], py[10];
  for (int i = 0; i < 10; i++) {
    float a = (-90 + i * 36) * DEG_TO_RAD;
    float rr = (i % 2 == 0) ? r : r * 0.45f;
    px[i] = x + rr * cosf(a);
    py[i] = y + rr * sinf(a);
  }
  aaPoly(px, py, 10, c);
}

static void drawCheck(float x, float y, C3 c) {
  const Mask& m = getMask(6000, 20, [&](float cx, float cy) {
    aaLine(cx - 6, cy, cx - 2, cy + 4.5f, 2.6f, c);
    aaLine(cx - 2, cy + 4.5f, cx + 7, cy - 6, 2.6f, c);
  });
  drawMask((int)x, (int)y, m, c);
}

// 形=出番までの時間。大きさはどれも同じ（r）
static void drawShapeRaw(float x, float y, Shape s, C3 c, float r, bool blinkOn) {
  switch (s) {
    case Shape::Live:
      if (blinkOn) drawStar(x, y, r + 2, c);
      aaRing(x, y, r + 5, 1.5f, c);
      aaRing(x, y, r + 8.5f, 1.5f, c, blinkOn ? 1.0f : 0.5f);
      break;
    case Shape::Soon30: {
      float px[3] = {x, x - r, x + r}, py[3] = {y - r - 1, y + r - 2, y + r - 2};
      aaPoly(px, py, 3, c);
      break;
    }
    case Shape::Soon60:
      aaDisc(x, y, r - 2, c);
      break;
    case Shape::Later:
      aaRing(x, y, r - 3, 2.6f, c);
      break;
    case Shape::Unknown: {
      float e = r - 2;
      aaLine(x - e, y - e, x + e, y - e, 1.6f, c);
      aaLine(x + e, y - e, x + e, y + e, 1.6f, c);
      aaLine(x + e, y + e, x - e, y + e, 1.6f, c);
      aaLine(x - e, y + e, x - e, y - e, 1.6f, c);
      break;
    }
    case Shape::Ended:
      aaDisc(x, y, 3, c);
      break;
  }
}

static void drawShape(M5Canvas& g, float x, float y, Shape s, C3 c, float r, bool blinkOn) {
  int ri = (int)r;
  bool bl = (s == Shape::Live) && blinkOn;
  int key = 1000 + (int)s * 100 + ri * 2 + (bl ? 1 : 0);
  int size = 2 * ri + 26;
  const Mask& m = getMask(key, size, [&](float cx, float cy) { drawShapeRaw(cx, cy, s, c, r, bl); });
  drawMask((int)roundf(x), (int)roundf(y), m, c);
  if (s == Shape::Unknown) txt(g, "?", x, y, theme.sizeSmall, c3(c.r & 0xE0, c.g & 0xE0, c.b & 0xE0), AL_CENTER);  // 色を丸めて文字画像の作り直しを減らす
}

static void drawGlow(int x, int y, int R, C3 c, float strength) {
  const Mask& m = getMask(5000 + R, 2 * R + 2, [&](float cx, float cy) { aaGlow(cx, cy, R, c, 1.0f); });
  drawMask(x, y, m, c, strength, true);
}

static void drawArrow(float x, float y, float bearingDeg, float len, C3 c) {
  float a = bearingDeg * DEG_TO_RAD;
  float dx = sinf(a), dy = -cosf(a);
  float tx = x + dx * len / 2, ty = y + dy * len / 2;
  float bx = x - dx * len / 2, by = y - dy * len / 2;
  aaLine(bx, by, tx - dx * 3, ty - dy * 3, 2.2f, c);
  float px = -dy, py = dx;
  float xs[3] = {tx + dx * 4, tx - dx * 5 + px * 6, tx - dx * 5 - px * 6};
  float ys[3] = {ty + dy * 4, ty - dy * 5 + py * 6, ty - dy * 5 - py * 6};
  aaPoly(xs, ys, 3, c);
}

static C3 favC3(uint8_t fav) {
  uint8_t r, g, b;
  favRGB(fav, r, g, b);
  return {r, g, b};
}

// ---------------- 会場の枠（地図の代わり） ----------------
// data/venue.json のホールの長方形を、現在地を中心・北を上にしてレーダーに重ねる。画像は使わない。
static void mapToScreen(float x, float y, float scale, float& sx, float& sy) {
  float dx = x - loc.x, dy = y - loc.y;
  float t = venue.northDeg * DEG_TO_RAD, c = cosf(t), s = sinf(t);
  sx = CX + (dx * c - dy * s) * scale;
  sy = CY + (dx * s + dy * c) * scale;
}

// ---------------- 下に敷く地図（OpenStreetMap） ----------------
// data/basemap.json（firmware/tools/make_basemap.py で作る）を読み、venue と同じ地図座標の線・多角形として持つ。
// 出典: © OpenStreetMap contributors（ODbL）。公式の会場マップではない。
enum BmLayer : uint8_t { BM_PARK, BM_WATER, BM_PARKING, BM_BUILDING, BM_PATH, BM_ROAD, BM_ROAD_MAJOR, BM_RAIL, BM_N };
struct BmLine { uint8_t layer; uint32_t off; uint16_t n; int16_t x0, y0, x1, y1; };
static std::vector<BmLine> bmLines;
static bool bmHasGeo = false;
static double bmLat0 = 0, bmLng0 = 0;
static float bmNorth = 0;
static int16_t* bmPts = nullptr;
static uint32_t bmCount = 0;

static int bmLayerOf(const char* k, int len) {
  static const char* names[] = {"park", "water", "parking", "building", "path", "road", "road_major", "rail"};
  for (int i = 0; i < BM_N; i++)
    if ((int)strlen(names[i]) == len && !strncmp(names[i], k, len)) return i;
  return -1;
}

// 形式が決まっているので、JSONライブラリを使わずに数字だけ拾う（数万点でもメモリをほとんど使わない）
bool parseBasemap(const char* s, size_t len) {
  bmLines.clear();
  if (bmPts) { heap_caps_free(bmPts); bmPts = nullptr; }
  bmCount = 0;
  const char* e = s + len;
  const char* p = strstr(s, "\"layers\"");
  if (!p) return false;
  // 地図を作ったときの会場の原点と向き（"layers" より前にある）。会場データと違えば描かない
  auto numAfter = [&](const char* key, double& out) {
    const char* k = strstr(s, key);
    if (!k || k > p) return false;
    k += strlen(key);
    while (k < p && (*k == ' ' || *k == ':')) k++;
    out = strtod(k, nullptr);
    return true;
  };
  double d;
  bmHasGeo = numAfter("\"lat0\"", bmLat0) && numAfter("\"lng0\"", bmLng0);
  bmNorth = numAfter("\"northDeg\"", d) ? (float)d : 0;
  // 1回目で点の数を数え、2回目で詰める
  for (int pass = 0; pass < 2; pass++) {
    uint32_t nPts = 0;
    const char* q = p + 8;
    while (q < e && *q != '{') q++;
    q++;
    int depth = 0, layer = -1;
    BmLine cur{};
    while (q < e) {
      char ch = *q;
      if (depth == 0 && ch == '"') {
        const char* k = ++q;
        while (q < e && *q != '"') q++;
        layer = bmLayerOf(k, q - k);
        q++;
        continue;
      }
      if (depth == 0 && ch == '}') break;
      if (ch == '[') {
        depth++;
        if (depth == 2) { cur = BmLine{(uint8_t)max(layer, 0), nPts, 0, 32767, 32767, -32768, -32768}; }
        q++;
        continue;
      }
      if (ch == ']') {
        if (depth == 2 && layer >= 0 && cur.n >= 2 && pass == 1) bmLines.push_back(cur);
        depth--;
        q++;
        continue;
      }
      if (depth == 2 && (ch == '-' || (ch >= '0' && ch <= '9'))) {
        char* end;
        long x = strtol(q, &end, 10);
        q = end;
        while (q < e && (*q == ',' || *q == ' ')) q++;
        long y = strtol(q, &end, 10);
        q = end;
        if (layer >= 0) {
          if (pass == 1) {
            bmPts[nPts * 2] = (int16_t)x;
            bmPts[nPts * 2 + 1] = (int16_t)y;
            cur.x0 = min<int16_t>(cur.x0, x); cur.y0 = min<int16_t>(cur.y0, y);
            cur.x1 = max<int16_t>(cur.x1, x); cur.y1 = max<int16_t>(cur.y1, y);
          }
          nPts++;
          cur.n++;
        }
        continue;
      }
      q++;
    }
    if (pass == 0) {
      if (!nPts) return false;
      bmPts = (int16_t*)heap_caps_malloc(nPts * 4, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT);
      if (!bmPts) return false;
    }
    bmCount = nPts;
  }
  std::stable_sort(bmLines.begin(), bmLines.end(), [](const BmLine& a, const BmLine& b) { return a.layer < b.layer; });
  return !bmLines.empty();
}

int basemapLines() { return bmLines.size(); }

// 下地の地図が今の会場データと同じ原点・向きで作られているか（約10m・0.5度まで同じとみなす）
bool basemapMatchesVenue() {
  if (!bmHasGeo) return true;  // 原点の書いていない地図は会場の座標そのものとして扱う
  if (!venue.hasGeo) return false;
  return fabs(venue.lat0 - bmLat0) < 1e-4 && fabs(venue.lng0 - bmLng0) < 1e-4 && fabsf(venue.northDeg - bmNorth) < 0.5f;
}

static void drawBasemap(float scale) {
  if (!theme.showMap || bmLines.empty() || !loc.valid) return;
  if (!basemapMatchesVenue()) return;  // 別の場所の会場（GPSの試験用など）では幕張の地図を出さない
  float t = venue.northDeg * DEG_TO_RAD, c = cosf(t), sn = sinf(t);
  float reach = (R_PLOT + 4) / scale;  // 画面の円に入る地図の半径(m)
  static float px[512], py[512];
  for (auto& L : bmLines) {
    // 画面の円の外接四角（地図座標で、回転を考えて半径で判定）の外なら描かない
    if (L.x1 < loc.x - reach * 1.42f || L.x0 > loc.x + reach * 1.42f || L.y1 < loc.y - reach * 1.42f || L.y0 > loc.y + reach * 1.42f) continue;
    int n = min<int>(L.n, 512);
    const int16_t* q = bmPts + L.off * 2;
    float minx = 1e9, maxx = -1e9, miny = 1e9, maxy = -1e9;
    for (int i = 0; i < n; i++) {
      float dx = q[i * 2] - loc.x, dy = q[i * 2 + 1] - loc.y;
      px[i] = CX + (dx * c - dy * sn) * scale;
      py[i] = CY + (dx * sn + dy * c) * scale;
      minx = min(minx, px[i]); maxx = max(maxx, px[i]); miny = min(miny, py[i]); maxy = max(maxy, py[i]);
    }
    if (maxx < CX - R_PLOT || minx > CX + R_PLOT || maxy < CY - R_PLOT || miny > CY + R_PLOT) continue;
    bool closed = n > 3 && q[0] == q[(n - 1) * 2] && q[1] == q[(n - 1) * 2 + 1];
    bool tiny = (maxx - minx) < 1.5f && (maxy - miny) < 1.5f;
    switch (L.layer) {
      case BM_PARK: if (closed) fillPolyFlat(px, py, n, theme.mapPark, 0.9f); break;
      case BM_PARKING: if (closed) fillPolyFlat(px, py, n, theme.mapParking, 0.9f); break;
      case BM_WATER:
        if (closed) fillPolyFlat(px, py, n, theme.mapWater, 1.0f);
        else for (int i = 0; i + 1 < n; i++) aaLine(px[i], py[i], px[i + 1], py[i + 1], 1.4f, theme.mapWater, 1.0f);
        break;
      case BM_BUILDING:
        if (tiny) break;
        if (closed) fillPolyFlat(px, py, n, theme.mapBuilding, 1.0f);
        for (int i = 0; i + 1 < n; i++) aaLine(px[i], py[i], px[i + 1], py[i + 1], 1.0f, theme.mapBuildingEdge, 0.9f);
        break;
      case BM_PATH: {
        if (scale < 0.5f) break;  // 広いレンジでは歩道は描かない（ごちゃつくため）
        for (int i = 0; i + 1 < n; i++) aaLine(px[i], py[i], px[i + 1], py[i + 1], 0.8f, theme.mapPath, 0.8f);
        break;
      }
      case BM_ROAD: {
        float w = constrain(scale * 6.0f, 0.8f, 3.0f);
        for (int i = 0; i + 1 < n; i++) aaLine(px[i], py[i], px[i + 1], py[i + 1], w, theme.mapRoad, 0.9f);
        break;
      }
      case BM_ROAD_MAJOR: {
        float w = constrain(scale * 12.0f, 1.2f, 5.0f);
        for (int i = 0; i + 1 < n; i++) aaLine(px[i], py[i], px[i + 1], py[i + 1], w, theme.mapRoadMajor, 0.9f);
        break;
      }
      case BM_RAIL:
        for (int i = 0; i + 1 < n; i++) aaLine(px[i], py[i], px[i + 1], py[i + 1], 1.0f, theme.mapRail, 0.8f);
        break;
    }
  }
}

static String hallShort(const Rect& r) {
  if (r.id == "EV") return "EV";
  return r.id;
}


// ---------------- ブースの区画（data/booths.json） ----------------
// 公式の会場マップを見て測った区画（画像は入れていない）。スマホから来る venue.booths とは別に持つ
// （スマホは出演のあるブースだけを送るため）。近い距離では立体の箱に、さらに近いと社名・ロゴを載せる。
#include "logos_default.h"
struct BoothSign { float x0, y0, x1, y1; uint8_t zone; String id, name; const LogoImg* logo; };
static std::vector<BoothSign> boothMap;

static String shortCompany(String s) {
  const char* cut[] = {"株式会社", "有限会社", "(株)", "（株）", "(一社)", " Co.,Ltd.", " Co.,Ltd", " co.,ltd.", " Inc."};
  std::string t = s.c_str();
  for (auto c : cut) for (size_t p; (p = t.find(c)) != std::string::npos;) t.erase(p, strlen(c));
  while (!t.empty() && t.front() == ' ') t.erase(0, 1);
  while (!t.empty() && t.back() == ' ') t.pop_back();
  return String(t.c_str());
}

bool parseBoothMap(const char* json, size_t len) {
  boothMap.clear();
  if (!len) return false;
  JsonDocument d;
  if (deserializeJson(d, json, len)) return false;
  for (JsonObjectConst o : d["booths"].as<JsonArrayConst>()) {
    BoothSign b;
    b.x0 = o["x0"] | 0.0f; b.y0 = o["y0"] | 0.0f; b.x1 = o["x1"] | 0.0f; b.y1 = o["y1"] | 0.0f;
    int hall = String((const char*)(o["hall"] | "0")).toInt();
    b.zone = hall >= 9 ? 3 : hall >= 7 ? 2 : hall >= 4 ? 1 : 0;
    b.id = (const char*)(o["id"] | "");
    b.name = shortCompany((const char*)(o["name"] | ""));
    b.logo = nullptr;
    for (int i = 0; i < NLOGO_BOOTHS; i++) if (b.id == LOGO_BOOTHS[i].booth) b.logo = LOGO_BOOTHS[i].img;
    boothMap.push_back(b);
  }
  return !boothMap.empty();
}
int boothMapCount() { return boothMap.size(); }

static C3 mix(C3 a, C3 b, float k) { return {(uint8_t)(a.r + (b.r - a.r) * k), (uint8_t)(a.g + (b.g - a.g) * k), (uint8_t)(a.b + (b.b - a.b) * k)}; }

// 画像（RGB565）を、中心 (cx,cy)・角度 deg・倍率 zoom で重ねる（黒は透明）
static void pushRotated(M5Canvas& g, M5Canvas& spr, float cx, float cy, float deg, float zoom, bool transparentBlack = true) {
  spr.setPivot(spr.width() / 2.0f, spr.height() / 2.0f);
  if (transparentBlack) spr.pushRotateZoomWithAA(&g, cx, cy, deg, zoom, zoom, 0);
  else spr.pushRotateZoomWithAA(&g, cx, cy, deg, zoom, zoom);  // ロゴは黒も色として描く
}

static void drawBoothMap(M5Canvas& g, float scale, float range) {
  if (boothMap.empty() || range > theme.boothMaxRange || !basemapMatchesVenue()) return;
  float lift = constrain(theme.boothLift * scale, 0.0f, 8.0f);
  struct Vis { int i; float key; float px[4], py[4]; };
  std::vector<Vis> vis;
  for (int i = 0; i < (int)boothMap.size(); i++) {
    auto& b = boothMap[i];
    Vis v{i, 0};
    mapToScreen(b.x0, b.y0, scale, v.px[0], v.py[0]);
    mapToScreen(b.x1, b.y0, scale, v.px[1], v.py[1]);
    mapToScreen(b.x1, b.y1, scale, v.px[2], v.py[2]);
    mapToScreen(b.x0, b.y1, scale, v.px[3], v.py[3]);
    float mx = 0, my = -1e9, cx = 0, cy = 0;
    for (int k = 0; k < 4; k++) { cx += v.px[k] / 4; cy += v.py[k] / 4; my = max(my, v.py[k]); }
    (void)mx;
    if (hypotf(cx - CX, cy - CY) > R_PLOT + 30) continue;
    v.key = my;
    vis.push_back(v);
  }
  std::sort(vis.begin(), vis.end(), [](const Vis& a, const Vis& b) { return a.key < b.key; });  // 奥（画面の上）から描く
  float t = venue.northDeg;
  for (auto& v : vis) {
    auto& b = boothMap[v.i];
    C3 deep = theme.zoneColors ? theme.zoneDeep[b.zone] : theme.booth;
    C3 light = theme.zoneColors ? theme.zoneLight[b.zone] : theme.hallEdge;
    bool white = b.logo && range <= theme.boothTextRange;
    C3 top = white ? C3{240, 240, 240} : deep;
    float tx[4], ty[4];
    for (int k = 0; k < 4; k++) { tx[k] = v.px[k]; ty[k] = v.py[k] - lift; }
    if (lift >= 1) {  // 側面（暗い色）
      C3 side = mix(deep, {0, 0, 0}, 0.55f);
      for (int k = 0; k < 4; k++) {
        int j = (k + 1) % 4;
        float qx[4] = {v.px[k], v.px[j], tx[j], tx[k]}, qy[4] = {v.py[k], v.py[j], ty[j], ty[k]};
        fillPolyFlat(qx, qy, 4, side, 1.0f);
      }
    }
    fillPolyFlat(tx, ty, 4, top, 0.95f);
    for (int k = 0; k < 4; k++) aaLine(tx[k], ty[k], tx[(k + 1) % 4], ty[(k + 1) % 4], 1.0f, light, 0.85f);
    if (range > theme.boothTextRange) continue;
    // 上面の中心・長い辺の向き・大きさ（px）
    float cx = 0, cy = 0;
    for (int k = 0; k < 4; k++) { cx += tx[k] / 4; cy += ty[k] / 4; }
    if (hypotf(cx - CX, cy - CY) > R_PLOT - 16) continue;
    float wpx = fabsf(b.x1 - b.x0) * scale, hpx = fabsf(b.y1 - b.y0) * scale;
    float ang = wpx >= hpx ? t : t + 90;
    while (ang > 90) ang -= 180;
    while (ang < -90) ang += 180;
    float lon = max(wpx, hpx) - 4, sho = min(wpx, hpx) - 3;
    if (white) {
      M5Canvas spr;
      spr.setColorDepth(16);
      if (!spr.createSprite(b.logo->w, b.logo->h)) continue;
      spr.pushImage(0, 0, b.logo->w, b.logo->h, (const lgfx::rgb565_t*)b.logo->px);
      float z = min(lon * 0.9f / b.logo->w, sho * 0.9f / b.logo->h);
      float half = 0.5f * z * hypotf(b.logo->w, b.logo->h);
      if (z > 0.08f && hypotf(cx - CX, cy - CY) + half < R_PLOT - 2) pushRotated(g, spr, cx, cy, ang, z, false);
      spr.deleteSprite();
      continue;
    }
    if (!theme.boothNames || !b.name.length() || sho < 10) continue;  // 社名の文字（標準では出さず、ロゴだけ）
    const lgfx::IFont* f = sho >= 17 ? (const lgfx::IFont*)&fonts::lgfxJapanGothic_16 : (const lgfx::IFont*)&fonts::lgfxJapanGothic_12;
    M5Canvas spr;
    spr.setColorDepth(16);
    spr.setFont(f);
    int tw = spr.textWidth(b.name), th = spr.fontHeight();
    if (tw > lon || th > sho + 2) {
      if (f == &fonts::lgfxJapanGothic_12) continue;
      f = &fonts::lgfxJapanGothic_12;
      spr.setFont(f);
      tw = spr.textWidth(b.name); th = spr.fontHeight();
      if (tw > lon) continue;
    }
    if (hypotf(cx - CX, cy - CY) + 0.5f * hypotf(tw, th) > R_PLOT - 2) continue;  // 円の外にはみ出す文字は出さない
    if (!spr.createSprite(tw + 2, th + 2)) continue;
    spr.fillScreen(TFT_BLACK);
    spr.setTextColor(TFT_WHITE);
    spr.setTextDatum(textdatum_t::middle_center);
    spr.drawString(b.name, (tw + 2) / 2, (th + 2) / 2);
    pushRotated(g, spr, cx, cy, ang, 1.0f);
    spr.deleteSprite();
  }
}

static void drawVenue(M5Canvas& g, float range) {
  if (!loc.valid) return;
  float scale = R_PLOT / range;
  clipR = R_PLOT - 1;
  drawBasemap(scale);
  if (!theme.showHalls) { clipR = 0; return; }
  const C3 edge = theme.hallEdge, fillHere = theme.hallHere, boothC = theme.booth;
  auto rectPoly = [&](const Rect& r, float* px, float* py) {
    mapToScreen(r.x0, r.y0, scale, px[0], py[0]);
    mapToScreen(r.x1, r.y0, scale, px[1], py[1]);
    mapToScreen(r.x1, r.y1, scale, px[2], py[2]);
    mapToScreen(r.x0, r.y1, scale, px[3], py[3]);
  };
  auto hallZone = [](const Rect& r) { int h = r.id.toInt(); return h >= 9 ? 3 : h >= 7 ? 2 : h >= 4 ? 1 : 0; };
  for (auto& r : venue.areas) {  // ホールの床（カラフルなら地区の色で薄く、今いるホールは濃く）
    if (r.kind != "hall") continue;
    float px[4], py[4];
    rectPoly(r, px, py);
    bool here = r.id == loc.areaId;
    if (theme.zoneColors && r.id != "EV") fillPolyFlat(px, py, 4, theme.zoneDeep[hallZone(r)], here ? 0.42f : 0.2f);
    else if (here) fillPolyFlat(px, py, 4, fillHere, 0.28f);  // 縁は下の線で描くので中は平塗り（近い距離で画面より大きくなっても軽い）
  }
  drawBoothMap(g, scale, range);
  for (auto& r : venue.areas) {
    if (r.kind != "hall") continue;
    float px[4], py[4];
    rectPoly(r, px, py);
    float a = r.tentative ? 0.45f : 0.8f;                        // 位置が仮置きのホールは薄く
    C3 e = theme.zoneColors && r.id != "EV" ? theme.zoneLight[hallZone(r)] : edge;
    for (int i = 0; i < 4; i++) aaLine(px[i], py[i], px[(i + 1) % 4], py[(i + 1) % 4], 1.6f, e, a);
  }
  if (range <= theme.boothMaxRange && (boothMap.empty() || !basemapMatchesVenue()))  // 区画の地図がないときだけスマホから来たブースの枠を描く
    for (auto& r : venue.booths) {
      float px[4], py[4];
      rectPoly(r, px, py);
      for (int i = 0; i < 4; i++) aaLine(px[i], py[i], px[(i + 1) % 4], py[(i + 1) % 4], 1.0f, boothC, 0.6f);
    }
  clipR = 0;
  // ホール番号（円の内側に入るものだけ）
  if (theme.showHallLabels) for (auto& r : venue.areas) {
    if (r.kind != "hall") continue;
    float sx, sy;
    mapToScreen(r.cx(), r.cy(), scale, sx, sy);
    float d = hypotf(sx - CX, sy - CY);
    if (d > R_PLOT - 14 || d < 14) continue;
    txt(g, hallShort(r), sx, sy, theme.sizeSmall, r.id == loc.areaId ? theme.hallLabelHere : theme.hallLabel, AL_CENTER);
  }
}

String radarProfile;
uint32_t radarBuildUs = 0, radarBuilds = 0;  // 地図・会場の層を描き直した時間と回数（ログ用）

// ---------------- レーダー画面 ----------------
void drawRadar(M5Canvas& g, int64_t now) {
  uint32_t ms = millis();
  uint32_t tb = micros();
  beginFrame(g, true);
  uint32_t tc = micros();
  float range = settings.rangeM;

  float sweep = settings.sweep ? fmodf(ms / (theme.sweepSec * 1000.0f) * 360.0f, 360.0f) : -1;
  uint32_t t0 = micros();
  if (sweep >= 0) drawSweep(sweep);
  else if (prevSweep.x1 >= prevSweep.x0) {  // スイープを止めたときは前の光を消す
    for (int y = prevSweep.y0; y <= prevSweep.y1; y++) memcpy(PB + y * PW + prevSweep.x0, layerBuf + y * PW + prevSweep.x0, (size_t)(prevSweep.x1 - prevSweep.x0 + 1) * 2);
    prevSweep = {0, 0, -1, -1};
  }
  uint32_t t1 = micros();

  // ビーコン
  buildBlips(now);
  bool blink = (ms / 350) % 2;
  for (auto& bl : blips) {
    auto& it = items[bl.lead];
    Shape s = shapeOf(it, now);
    float glow = 1.0f, delta = 999;
    if (sweep >= 0) {
      delta = fmodf(sweep - bl.bearing + 360.0f, 360.0f);
      glow = 0.6f + 0.4f * max(0.0f, 1.0f - delta / 270.0f);
    }
    if (it.seen) glow *= theme.seenDim;
    C3 base = favC3(it.fav);
    C3 c = c3k(base, glow);
    if (delta < 40) drawGlow(bl.x, bl.y, 22, base, 0.55f * (1.0f - delta / 40.0f));  // 走査線が触れた瞬間に光る
    else drawGlow(bl.x, bl.y, 16, base, 0.12f * glow);
    const int br = theme.blipR;
    drawShape(g, bl.x, bl.y, s, c, br, blink);
    if (it.seen) drawCheck(bl.x + br + 2, bl.y - br, theme.seenMark);
    for (int m : bl.members)
      if (items[m].id == trackId) { aaRing(bl.x, bl.y, br + 12, 2, theme.text, blink ? 1.0f : 0.5f); markDirty(bl.x - br - 14, bl.y - br - 14, bl.x + br + 14, bl.y + br + 14); break; }
    if (theme.showCount && bl.members.size() > 1) txt(g, String((int)bl.members.size()), bl.x + br + 1, bl.y + br + 2, theme.sizeSmall, c3(220, 255, 220));
    if (bl.edge) {  // 範囲外: 外向きの小さい矢印
      float a = bl.bearing * DEG_TO_RAD;
      drawArrow(CX + (R_PLOT + 25) * sinf(a), CY - (R_PLOT + 25) * cosf(a), bl.bearing, 9, c);
    }
  }

  // 自分（中心）: 点と輪、ゆっくり広がる波紋
  if (theme.showRipple) {
    float ph = (ms % 2400) / 2400.0f;
    aaRing(CX, CY, 10 + 46 * ph, 1.4f, theme.meRing, 0.55f * (1 - ph) * (1 - ph));
  }
  aaDisc(CX, CY, 5, theme.me);
  aaRing(CX, CY, 9, 1.5f, theme.meRing);

  // リングの距離表示（記号に隠れないよう最後に、地を敷いて描く）
  // 北西（ビーコンが少ない側）のリングの内側に置く
  auto ringLabel = [&](const String& s, float r) {
    int x = CX - (r - 14) * 0.7071f, y = CY - (r - 14) * 0.7071f;
    int w = txtWidth(s, 16) + 8;
    markDirty(x - w / 2, y - 9, x + w / 2 + 1, y + 9);
    g.fillSmoothRoundRect(x - w / 2, y - 9, w, 18, 5, c565(theme.ringLabelBg));
    txt(g, s, x, y, 16, theme.ringLabel, AL_CENTER);
  };
  if (theme.showRingLabels) {
    ringLabel(String((int)roundf(range / 2)) + "m", R_PLOT / 2.0f);
    ringLabel(String((int)roundf(range)) + "m", R_PLOT);
  }

  // 上部: 時刻・電池・BLE
  struct tm t;
  localTm(t);
  char buf[32];
  if (clockValid()) snprintf(buf, sizeof(buf), "%02d:%02d", t.tm_hour, t.tm_min);
  else snprintf(buf, sizeof(buf), "--:--");
  const int S = theme.sizeSmall;
  // 上のパネル: 時刻を真ん中に、左に電池、右にBT（地図の上でも読めるよう下を暗くする）
  if (theme.showClock || theme.showStatusRow) shadePanel(CX - 104, 44, CX + 104, 84, 16, theme.panelShade);
  if (theme.showClock) txt(g, buf, CX, 64, theme.sizeClock, theme.text, AL_CENTER);
  int bat = hwBatteryLevel();
  if (theme.showStatusRow) {
    txt(g, String(bat) + "%" + (hwCharging() ? "+" : ""), CX - 70, 64, S, bat >= 0 && bat < 20 ? theme.batLow : theme.batOk, AL_CENTER);
    txt(g, hwBleConnected() ? "BT" : "BT-", CX + 72, 64, S, hwBleConnected() ? theme.bleOn : theme.bleOff, AL_CENTER);
  }
  String warn = demoMode ? "デモ表示" : (!clockValid() ? "時計未設定" : "");
  if (warn.length()) {
    int ww = txtWidth(warn, S) / 2 + 10;
    shadePanel(CX - ww, 90, CX + ww, 110, 9, theme.panelShade);
    txt(g, warn, CX, 100, S, theme.warn, AL_CENTER);
  }

  // 下部: 追いかけ中ならその人、そうでなければ次の出番と近いお気に入り
  int ti = -1;
  if (trackId >= 0)
    for (int i = 0; i < (int)items.size(); i++) if (items[i].id == trackId) { ti = i; break; }
  int ni = ti >= 0 ? -1 : nextUpIndex(now);
  int yy = 322;
  if (theme.showNext || ti >= 0) {  // 下のパネル（角の丸い暗い板＋上の縁に細い線）
    shadePanel(CX - 156, yy - 24, CX + 156, yy + 66, 18, theme.panelShade);
    aaLine(CX - 120, yy - 24, CX + 120, yy - 24, 1.2f, theme.panelEdge, 0.9f);
  }
  if (ti >= 0) {
    // 追いかけ中: 名前・大きな矢印・距離・出番まで。矢印は北が上（体の向きでは回らない）なので印を付ける
    auto& it = items[ti];
    C3 fc = favC3(it.fav);
    float bb, d;
    bool hasDir = bearingTo(it, bb, d);
    int ax = CX - 118, ay = yy + 26;
    if (hasDir && d >= 15) drawArrow(ax, ay, bb, 44, fc);
    else aaRing(ax, ay, 14, 3, fc);
    txt(g, "北↑", ax, ay - 34, theme.sizeSmall, theme.north, AL_CENTER);
    txt(g, "追跡 " + it.name, CX - 84, yy - 2, theme.sizeLine, fc);
    String line = hasDir ? distText(d) : String("場所不明");
    txt(g, line, CX - 84, yy + 28, theme.sizeName, theme.text);
    txt(g, remainText(it, now) + "  " + shortHall(it), CX - 84, yy + 56, theme.sizeSmall, theme.textSub);
  } else if (!theme.showNext) {
  } else if (ni >= 0) {
    auto& it = items[ni];
    C3 fc = favC3(it.fav);
    drawShape(g, CX - 140, yy + 2, shapeOf(it, now), fc, 9, blink);
    txt(g, it.name, CX - 122, yy + 2, theme.sizeName, fc);
    String line = remainText(it, now) + "  " + shortHall(it);
    float bb, d;
    bool hasDir = bearingTo(it, bb, d);
    if (hasDir) line += " " + distText(d);
    txt(g, line, CX - 122, yy + 31, theme.sizeLine, theme.text);
    if (hasDir && d >= 15) drawArrow(CX - 140, yy + 32, bb, 18, theme.arrow);
  } else {
    txt(g, items.empty() ? "データ未受信" : "時刻の決まった出番なし", CX, yy + 10, theme.sizeLine, theme.textDim, AL_CENTER);
  }
  int nn = nearestIndex(now, ni);
  if (theme.showNearest && ti < 0 && nn >= 0) {
    auto& it = items[nn];
    float bb, d;
    bearingTo(it, bb, d);
    txt(g, "近: " + it.name + " " + distText(d), CX - 110, yy + 59, S, favC3(it.fav));
  }

  // 最下部: 現在地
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
  if (theme.showWhere) {
    int ww = min(120, txtWidth(where, S) / 2 + 10);
    shadePanel(CX - ww, 398, CX + ww, 420, 10, theme.panelShade);
    txt(g, where, CX, 409, S, theme.where, AL_CENTER);
  }
  uint32_t te = micros();
  // 重さの内訳（100フレームの平均、ms×10）を実機のシリアルで見るため
  static uint32_t sCopy = 0, sSweep = 0, sRest = 0, n = 0;
  sCopy += tc - tb; sSweep += t1 - t0; sRest += (te - tb) - (tc - tb) - (t1 - t0);
  if (++n == 100) {
    radarProfile = "copy=" + String((int)(sCopy / 10000)) + " sweep=" + String((int)(sSweep / 10000)) + " rest=" + String((int)(sRest / 10000)) + " (x0.1ms)";
    sCopy = sSweep = sRest = n = 0;
  }
}

// ---------------- 次の出番リスト ----------------
void drawList(M5Canvas& g, int64_t now) {
  beginFrame(g, false);
  txt(g, "次の出番", CX, 40, 20, theme.title, AL_CENTER);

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
    C3 fc = c3k(favC3(it.fav), it.seen ? theme.seenDim : 1.0f);
    drawShape(g, x0 + 12, y + 10, shapeOf(it, now), fc, 9, blink);
    if (it.seen) drawCheck(x0 + 26, y + 2, theme.seenMark);
    txt(g, it.name, x0 + 34, y + 3, theme.sizeLine, fc);
    String line = remainText(it, now) + " " + shortHall(it);
    float bb, d;
    if (bearingTo(it, bb, d)) line += " " + distText(d);
    txt(g, line, x0 + 34, y + 27, theme.sizeSmall, theme.textSub);
  }
  if (idx.empty()) txt(g, "表示する出番なし", CX, CY, 20, theme.textDim, AL_CENTER);
}

// ---------------- 状態・設定 ----------------
void drawStatus(M5Canvas& g, int64_t now) {
  beginFrame(g, false);
  txt(g, "状態・設定", CX, 46, 20, theme.title, AL_CENTER);
  struct tm t;
  localTm(t);
  char buf[64];
  int y = 86;
  C3 col = theme.text;
  auto line = [&](const String& s) { txt(g, s, CX, y, 16, col, AL_CENTER); y += 26; };
  line("FW " + String(FW_VERSION) + "  " + hwBleName());
  if (basemapLines() > 0) { col = theme.ringLabel; line("地図 © OpenStreetMap contributors"); col = theme.text; }
  if (clockValid()) { snprintf(buf, sizeof(buf), "%04d-%02d-%02d %02d:%02d JST", t.tm_year + 1900, t.tm_mon + 1, t.tm_mday, t.tm_hour, t.tm_min); line(buf); }
  else line("時計未設定（スマホ接続で合わせる）");
  line(demoMode ? "データ: なし（デモ表示中）" : "データ: " + String((int)items.size()) + "件");
  if (dataSavedAt > 0 && clockValid()) line("最終受信 " + String((int)((now - dataSavedAt) / 60)) + "分前");
  line(String("BLE: ") + (hwBleConnected() ? "接続中" : "待機（広告中）"));
  int bat = hwBatteryLevel();
  line("電池 " + String(bat) + "%  " + String(hwBatteryMv() / 10 * 10) + "mV" + (hwCharging() ? " 充電中" : ""));
  col = theme.setting;
  line(String("[A長押し] 見た目 ") + presetName(settings.themeIdx));
  line(String("[A] 明るさ ") + String(settings.brightIdx + 1) + "/" + String(NBRIGHTS));
  line(String("[B] 充電電流 ") + (settings.chargeFast ? "425mA" : "185mA"));
  line(String("[タップ上半分] 自動消灯 ") + (settings.autoOff ? "ON" : "OFF"));
  line(String("[タップ下半分] スイープ ") + (settings.sweep ? "ON" : "OFF"));
  col = theme.textDim;
  line("B長押しで戻る");
}

// ---------------- ポップアップ・メッセージ ----------------
static int popupY0 = 0, popupY1 = -1;  // 最後に描いた吹き出しの縦の範囲（横は CX±176）

bool inPopupBox(int x, int y) { return popupActive() && abs(x - CX) <= 176 && y >= popupY0 && y <= popupY1; }

bool popupActive() {
  if (popupIdx.empty() || (int32_t)(popupUntil - millis()) <= 0) return false;
  for (int i : popupIdx) if (i < 0 || i >= (int)items.size()) return false;
  if (popupSel < 0 || popupSel >= (int)popupIdx.size()) popupSel = 0;
  return true;
}

void drawOverlay(M5Canvas& g, int64_t now) {
  bindTarget(g);
  if (popupActive()) {
    // 3人まで見せる。4人以上なら選んでいる人が見える範囲をずらして出し、何人中何人目かを出す
    int total = popupIdx.size();
    int n = min<int>(total, 3);
    int first = constrain(popupSel - 1, 0, total - n);
    int h = 20 + n * 52 + 24 + (total > 1 ? 20 : 0);
    int y0 = CY - h / 2;
    popupY0 = y0; popupY1 = y0 + h;
    markDirty(CX - 177, y0 - 2, CX + 177, y0 + h + 2);
    g.fillSmoothRoundRect(CX - 176, y0 - 1, 352, h + 2, 13, c565(theme.popupEdge));
    g.fillSmoothRoundRect(CX - 175, y0, 350, h, 12, c565(theme.popupBg));
    for (int k = 0; k < n; k++) {
      int idx = first + k;
      auto& it = items[popupIdx[idx]];
      int y = y0 + 24 + k * 52;
      if (total > 1 && idx == popupSel) {  // 選んでいる人に印
        float px[3] = {(float)CX - 172, (float)CX - 164, (float)CX - 172}, py[3] = {(float)y - 7, (float)y, (float)y + 7};
        aaPoly(px, py, 3, theme.setting);
      }
      txt(g, (it.id == trackId ? "◎" : "") + it.name + (it.seen ? "（見た）" : ""), CX - 160, y, 20, favC3(it.fav));
      String s = remainText(it, now) + " " + (it.start.length() ? it.start + " " : "") + shortHall(it) + " " + it.booth;
      txt(g, s, CX - 160, y + 24, 16, theme.text);
    }
    auto& sel = items[popupIdx[popupSel]];
    if (total > 1) txt(g, String(popupSel + 1) + "/" + String(total) + "人  ここをタップで次の人", CX, y0 + h - 38, 16, theme.textSub, AL_CENTER);
    txt(g, String("A長押し:ここに着いた  B:") + (sel.id == trackId ? "追跡やめる" : "追いかける"), CX, y0 + h - 16, 16, theme.setting, AL_CENTER);
  }
  if ((int32_t)(lastMsgUntil - millis()) > 0) {
    int w = min<int>(txtWidth(lastMsg, 16) + 24, 380);
    markDirty(CX - w / 2 - 1, 97, CX + w / 2 + 1, 129);
    g.fillSmoothRoundRect(CX - w / 2, 98, w, 30, 8, c565(theme.toastBg));
    txt(g, lastMsg, CX, 113, 16, theme.toastText, AL_CENTER);
  }
}

// ---------------- 待機画面（スマホから送った画像） ----------------
// しばらく操作しないと（暗転するとき）この画面になる。画像は JPEG（プログレッシブ不可）か PNG。
// 受け取ったときに1回だけ画面の大きさに合わせて展開しておき、毎回はコピーするだけ。
static M5Canvas* wallpaper = nullptr;

bool hasWallpaper() { return wallpaper != nullptr; }

void clearWallpaper() {
  if (!wallpaper) return;
  wallpaper->deleteSprite();
  delete wallpaper;
  wallpaper = nullptr;
}

bool setWallpaper(const uint8_t* data, size_t len, String& err) {
  bool png = len > 8 && data[0] == 0x89 && data[1] == 'P' && data[2] == 'N' && data[3] == 'G';
  bool jpg = len > 3 && data[0] == 0xFF && data[1] == 0xD8;
  if (!png && !jpg) { err = "JPEGかPNGではない"; return false; }
  M5Canvas* sp = new M5Canvas();
  sp->setPsram(true);
  sp->setColorDepth(16);
  if (!sp->createSprite(W, H)) { delete sp; err = "メモリ不足"; return false; }
  sp->fillScreen(TFT_BLACK);
  // 縦横の短い方に合わせて縮小・拡大し、中央に置く（はみ出た分は切れる）
  bool ok = png ? sp->drawPng(data, len, 0, 0, W, H, 0, 0, 0.0f, 0.0f, textdatum_t::middle_center)
                : sp->drawJpg(data, len, 0, 0, W, H, 0, 0, 0.0f, 0.0f, textdatum_t::middle_center);
  if (!ok) { sp->deleteSprite(); delete sp; err = png ? "PNGを読めない" : "JPEGを読めない（プログレッシブ形式は不可）"; return false; }
  clearWallpaper();
  wallpaper = sp;
  layerChanged = true;
  return true;
}

void drawStandby(M5Canvas& g, int64_t now) {
  bindTarget(g);
  memcpy(g.getBuffer(), wallpaper->getBuffer(), (size_t)g.width() * g.height() * 2);
  layerChanged = true;  // 次にレーダー等へ戻ったときは背景を全部描き直す
  dirtyCur.clear();
  if (!settings.standbyClock) return;
  // 下の方に時刻と次の出番（画像の上なので暗い帯を敷く）
  struct tm t;
  localTm(t);
  char buf[16];
  if (clockValid()) snprintf(buf, sizeof(buf), "%02d:%02d", t.tm_hour, t.tm_min);
  else snprintf(buf, sizeof(buf), "--:--");
  int ni = nextUpIndex(now);
  int h = ni >= 0 ? 76 : 50;
  int y0 = 372 - h / 2;
  for (int y = y0; y < y0 + h; y++)  // 半透明の黒（画素を半分の明るさに）
    for (int x = CX - 150; x < CX + 150; x++) {
      uint16_t& p = PB[y * PW + x];
      int r, gg, b;
      unpack(p, r, gg, b);
      p = pack(r * 2 / 5, gg * 2 / 5, b * 2 / 5);
    }
  txt(g, buf, CX, y0 + 24, 40, theme.text, AL_CENTER);
  if (ni >= 0) {
    auto& it = items[ni];
    txt(g, it.name + "  " + remainText(it, now), CX, y0 + 58, theme.sizeSmall, favC3(it.fav), AL_CENTER);
  }
}
