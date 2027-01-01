# PCプレビュー（Linux/macOS、SDL2の開発ヘッダが必要）。M5GFX と ArduinoJson のソースの場所を指定する。
#   make M5GFX=~/Arduino/libraries/M5GFX ARDUINOJSON=~/Arduino/libraries/ArduinoJson
#   ./preview ../../../data/appearances.json out/
M5GFX ?= $(HOME)/ard/libraries/M5GFX
ARDUINOJSON ?= $(HOME)/ard/libraries/ArduinoJson
SRC = ../../src
LG = $(M5GFX)/src/lgfx
CXXFLAGS = -O1 -std=c++17 -Ihost -I$(SRC) -I$(M5GFX)/src -I$(ARDUINOJSON)/src -DLGFX_SDL -w
CFLAGS = -O1 -I$(M5GFX)/src -w
LGFX_CPP = $(M5GFX)/src/M5GFX.cpp $(LG)/v1/lgfx_v1.cpp $(LG)/v1/lgfx_v1_panel.cpp $(LG)/v1/lgfx_fonts.cpp $(LG)/v1/LGFXBase.cpp $(LG)/v1/lgfx_v1_platforms.cpp $(LG)/v1/lgfx_v1_touch.cpp
LGFX_C = $(LG)/utility/lgfx_tjpgd.c $(LG)/utility/lgfx_pngle.c $(LG)/utility/lgfx_qoi.c $(LG)/utility/lgfx_miniz.c $(LG)/utility/lgfx_qrcode.c $(LG)/Fonts/IPA/lgfx_font_japan.c $(wildcard $(LG)/Fonts/efont/*.c)

preview: preview.cpp $(SRC)/ui.cpp $(SRC)/model.cpp $(SRC)/theme.cpp $(SRC)/*.h build/lgfx.a
	$(CXX) $(CXXFLAGS) preview.cpp $(SRC)/ui.cpp $(SRC)/model.cpp $(SRC)/theme.cpp build/lgfx.a -lSDL2 -lpthread -o $@

build/lgfx.a: $(LGFX_CPP) $(LGFX_C)
	mkdir -p build
	for f in $(LGFX_CPP); do $(CXX) $(CXXFLAGS) -c $$f -o build/$$(basename $$f).o || exit 1; done
	for f in $(LGFX_C); do $(CC) $(CFLAGS) -c $$f -o build/$$(basename $$f).o || exit 1; done
	ar rcs $@ build/*.o
