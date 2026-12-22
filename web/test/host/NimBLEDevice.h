// テスト用の最小NimBLE互換ヘッダ。firmware/src/ble_link.cpp をPCで動かすためのもの。実機では使わない。
#pragma once
#include <Arduino.h>
#include <string>
#include <cstdio>
#include <vector>
typedef int portMUX_TYPE;
#define portMUX_INITIALIZER_UNLOCKED 0
#define portENTER_CRITICAL(x)
#define portEXIT_CRITICAL(x)
namespace NIMBLE_PROPERTY { enum { WRITE = 1, WRITE_NR = 2, READ = 4, NOTIFY = 8 }; }
struct NimBLEAttValue { std::vector<uint8_t> v; const uint8_t* data() const { return v.data(); } size_t length() const { return v.size(); } };
struct NimBLECharacteristic;
struct NimBLECharacteristicCallbacks { virtual void onWrite(NimBLECharacteristic*) {} virtual ~NimBLECharacteristicCallbacks() {} };
struct NimBLECharacteristic {
  NimBLEAttValue val; NimBLECharacteristicCallbacks* cb = nullptr;
  void setCallbacks(NimBLECharacteristicCallbacks* c) { cb = c; }
  NimBLEAttValue getValue() { return val; }
  void setValue(const uint8_t* p, size_t n) { val.v.assign(p, p + n); }
  void setValue(const char* s) { setValue((const uint8_t*)s, strlen(s)); }
  void notify() { printf("N %.*s\n", (int)val.v.size(), (const char*)val.v.data()); }
};
struct NimBLEServer;
struct NimBLEServerCallbacks { virtual void onConnect(NimBLEServer*) {} virtual void onDisconnect(NimBLEServer*) {} virtual ~NimBLEServerCallbacks() {} };
extern std::vector<NimBLECharacteristic*> g_chr;
extern NimBLEServerCallbacks* g_server;
struct NimBLEService {
  NimBLECharacteristic* createCharacteristic(const char*, int) { g_chr.push_back(new NimBLECharacteristic()); return g_chr.back(); }
  void start() {}
};
struct NimBLEServer { void setCallbacks(NimBLEServerCallbacks* c) { g_server = c; } NimBLEService* createService(const char*) { return new NimBLEService(); } };
struct NimBLEAdvertising { void addServiceUUID(const char*) {} void setScanResponse(bool) {} void start() {} };
struct NimBLEDevice {
  static void init(const char*) {} static void setMTU(int) {} static void startAdvertising() {}
  static NimBLEServer* createServer() { return new NimBLEServer(); }
  static NimBLEAdvertising* getAdvertising() { static NimBLEAdvertising a; return &a; }
};
