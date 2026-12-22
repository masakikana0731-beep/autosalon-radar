#include "ble_link.h"
#include <NimBLEDevice.h>
#include <esp_heap_caps.h>

namespace ble {

static const uint32_t MAX_MESSAGE = 256 * 1024;

static NimBLEServer* server = nullptr;
static NimBLECharacteristic* statusChr = nullptr;
static volatile bool isConnected = false;
static String name;
static volatile uint32_t lastRx = 0;

// 受信中バッファ（BLEタスク側だけが触る）
static uint8_t* rxBuf = nullptr;
static uint32_t rxTotal = 0, rxGot = 0;
static uint8_t rxKind = 0;

// 受信完了バッファ（メインループへ渡す）
static portMUX_TYPE mux = portMUX_INITIALIZER_UNLOCKED;
static char* doneBuf = nullptr;
static size_t doneLen = 0;
static uint8_t doneKind = 0;

// 接続直後に状態キャラクタリスティックを読んだときの値（メインループが setIdleStatus で更新）
static char idleBuf[320] = "{\"st\":\"idle\"}";

static uint32_t crc32(const uint8_t* p, size_t n) {
  uint32_t c = 0xFFFFFFFFu;
  for (size_t i = 0; i < n; i++) {
    c ^= p[i];
    for (int k = 0; k < 8; k++) c = (c >> 1) ^ (0xEDB88320u & (0u - (c & 1u)));
  }
  return ~c;
}

static uint32_t rd32(const uint8_t* p) { return p[0] | (p[1] << 8) | (p[2] << 16) | ((uint32_t)p[3] << 24); }

static void resetRx() {
  if (rxBuf) heap_caps_free(rxBuf);
  rxBuf = nullptr;
  rxTotal = rxGot = 0;
}

static void status(const char* st, const char* msg) {
  notifyStatus(String("{\"st\":\"") + st + "\",\"msg\":\"" + msg + "\"}");
}

class ServerCB : public NimBLEServerCallbacks {
  void onConnect(NimBLEServer*) override {
    isConnected = true;
    char tmp[sizeof(idleBuf)];
    portENTER_CRITICAL(&mux);
    memcpy(tmp, idleBuf, sizeof(tmp));
    portEXIT_CRITICAL(&mux);
    if (statusChr) statusChr->setValue((const uint8_t*)tmp, strlen(tmp));
  }
  void onDisconnect(NimBLEServer*) override {
    isConnected = false;
    resetRx();  // 途中で切れた受信は捨てる。保存済みの前回データはそのまま使う
    NimBLEDevice::startAdvertising();
  }
};

class RxCB : public NimBLECharacteristicCallbacks {
  void onWrite(NimBLECharacteristic* c) override {
    NimBLEAttValue v = c->getValue();
    const uint8_t* p = v.data();
    size_t n = v.length();
    if (n < 1) return;
    lastRx = millis();
    switch (p[0]) {
      case 0x01: {  // BEGIN [u32 len][u8 種類（省略時0）]  種類: 0=JSON / 1=待機画面の画像
        resetRx();
        if (n < 5) { status("err", "BEGIN短い"); return; }
        rxKind = n >= 6 ? p[5] : 0;
        if (rxKind > KIND_STANDBY_IMAGE) { status("err", "不明なデータの種類"); return; }
        uint32_t len = rd32(p + 1);
        if (len == 0 || len > MAX_MESSAGE) { status("err", "サイズ不正"); return; }
        rxBuf = (uint8_t*)heap_caps_malloc(len + 1, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT);
        if (!rxBuf) { status("err", "メモリ不足"); return; }
        rxTotal = len;
        rxGot = 0;
        break;
      }
      case 0x02: {  // CHUNK [u32 offset][data]
        if (!rxBuf || n < 5) { status("err", "BEGINなし"); return; }
        uint32_t off = rd32(p + 1);
        size_t dn = n - 5;
        if (off == rxGot - dn && off + dn == rxGot) return;  // 直前の再送は無視
        if (off != rxGot || off + dn > rxTotal) { status("err", "順番ずれ"); resetRx(); return; }
        memcpy(rxBuf + off, p + 5, dn);
        rxGot += dn;
        break;
      }
      case 0x03: {  // END [u32 crc32]
        if (!rxBuf || n < 5) { status("err", "BEGINなし"); return; }
        if (rxGot != rxTotal) { status("err", "長さ不一致"); resetRx(); return; }
        if (crc32(rxBuf, rxTotal) != rd32(p + 1)) { status("err", "CRC不一致"); resetRx(); return; }
        rxBuf[rxTotal] = 0;
        portENTER_CRITICAL(&mux);
        bool busy = doneBuf != nullptr;
        if (!busy) {
          doneBuf = (char*)rxBuf;
          doneLen = rxTotal;
          doneKind = rxKind;
        }
        portEXIT_CRITICAL(&mux);
        if (busy) { status("err", "処理中（前の受信を反映し終えてから送り直してください）"); resetRx(); return; }
        rxBuf = nullptr;
        rxTotal = rxGot = 0;
        status("recv", "受信完了・反映中");
        break;
      }
      case 0x10:  // PING
        status("ok", "ping");
        break;
      default:
        status("err", "不明な種類");
    }
  }
};

void begin(const char* deviceName) {
  name = deviceName;
  NimBLEDevice::init(deviceName);
  NimBLEDevice::setMTU(517);
  server = NimBLEDevice::createServer();
  server->setCallbacks(new ServerCB());
  NimBLEService* svc = server->createService(SERVICE_UUID);
  NimBLECharacteristic* rx = svc->createCharacteristic(RX_UUID, NIMBLE_PROPERTY::WRITE | NIMBLE_PROPERTY::WRITE_NR);
  rx->setCallbacks(new RxCB());
  statusChr = svc->createCharacteristic(STATUS_UUID, NIMBLE_PROPERTY::READ | NIMBLE_PROPERTY::NOTIFY);
  statusChr->setValue("{\"st\":\"idle\"}");
  svc->start();
  NimBLEAdvertising* adv = NimBLEDevice::getAdvertising();
  adv->addServiceUUID(SERVICE_UUID);
  adv->setScanResponse(true);
  adv->start();
}

bool connected() { return isConnected; }

void setIdleStatus(const String& json) {
  if (json.length() >= sizeof(idleBuf)) return;
  portENTER_CRITICAL(&mux);
  memcpy(idleBuf, json.c_str(), json.length() + 1);
  portEXIT_CRITICAL(&mux);
}

char* takeMessage(size_t* len, uint8_t* kind) {
  portENTER_CRITICAL(&mux);
  char* p = doneBuf;
  *len = doneLen;
  *kind = doneKind;
  doneBuf = nullptr;
  doneLen = 0;
  portEXIT_CRITICAL(&mux);
  return p;
}

void notifyStatus(const String& json) {
  if (!statusChr) return;
  statusChr->setValue((const uint8_t*)json.c_str(), json.length());
  if (isConnected) statusChr->notify();
}

String deviceName() { return name; }
uint32_t lastRxMillis() { return lastRx; }

}  // namespace ble
