# PlatformIO pre-script: data/venue.json を src/venue_default.h に埋め込む。
# 当日オフラインでも会場範囲を持てるように、ビルド時に既定値としてファームへ入れる。
import json, os
Import("env")  # noqa: F821

proj = env.subst("$PROJECT_DIR")  # noqa: F821
src = os.path.normpath(os.path.join(proj, "..", "data", "venue.json"))
dst = os.path.join(proj, "src", "venue_default.h")
with open(src, encoding="utf-8") as f:
    data = json.load(f)  # 壊れたJSONならここでビルドを止める
compact = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
body = '// 自動生成: tools/gen_venue.py が data/venue.json から作る。手で編集しない。\n#pragma once\nstatic const char VENUE_DEFAULT_JSON[] = R"VENUE(' + compact + ')VENUE";\n'
old = open(dst, encoding="utf-8").read() if os.path.exists(dst) else ""
if old != body:
    with open(dst, "w", encoding="utf-8", newline="\n") as f:
        f.write(body)
    print("venue_default.h を更新:", src)
