// BLE受信: スマホ（AndroidのChrome、Web Bluetooth）から共通JSONを分割して受け取る。
// 詳しい形式は docs/ble-protocol.md。
#pragma once
#include <Arduino.h>

namespace ble {

// サービスとキャラクタリスティックのUUID（スマホ側と同じ値を使う）
static const char* SERVICE_UUID = "6a1f0001-8e2b-4c1a-9a57-2e0a5ad0a1e7";
static const char* RX_UUID      = "6a1f0002-8e2b-4c1a-9a57-2e0a5ad0a1e7";  // write
static const char* STATUS_UUID  = "6a1f0003-8e2b-4c1a-9a57-2e0a5ad0a1e7";  // read/notify

void begin(const char* deviceName);
bool connected();
// 受信完了したJSONがあれば取り出す（呼び出し側が free() する）。なければ nullptr
char* takeMessage(size_t* len);
void notifyStatus(const String& json);
String deviceName();
uint32_t lastRxMillis();  // 最後に何か受け取った millis()。未受信なら0

}  // namespace ble
