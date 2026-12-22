# StopWatchの受信部分をPCで動かし、スマホツールが送るデータを読ませて確かめる。
#   make ARDUINOJSON=~/Arduino/libraries/ArduinoJson   →  node test.mjs
ARDUINOJSON ?= $(HOME)/ard/libraries/ArduinoJson
SRC = ../../firmware/src
watch: host/watch.cpp host/NimBLEDevice.h $(SRC)/ble_link.cpp $(SRC)/model.cpp
	$(CXX) -std=c++17 -O1 -w -Ihost -I../../firmware/tools/preview/host -I$(SRC) -I$(ARDUINOJSON)/src host/watch.cpp $(SRC)/ble_link.cpp $(SRC)/model.cpp -o $@
