# PlatformIO pre-script: data/venue.json を src/venue_default.h に、data/basemap.json を src/basemap_default.h に、
# data/booths.json を src/booths_default.h に埋め込む。
# 当日オフラインでも会場範囲と地図を持てるように、ビルド時に既定値としてファームへ入れる。
import json, os
try:
    Import("env")  # noqa: F821
    proj = env.subst("$PROJECT_DIR")  # noqa: F821
except NameError:  # PlatformIO 以外（手で python tools/gen_venue.py）から呼んだとき
    proj = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))


def embed(json_name, header, var, tag, required):
    src = os.path.normpath(os.path.join(proj, "..", "data", json_name))
    dst = os.path.join(proj, "src", header)
    if os.path.exists(src):
        with open(src, encoding="utf-8") as f:
            data = json.load(f)  # 壊れたJSONならここでビルドを止める
        compact = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    elif required:
        raise SystemExit(src + " がない")
    else:
        compact = ""
    # 文字列リテラルは長すぎるとコンパイラが受け付けないので、区切りの多い生文字列を並べて連結する
    parts = [compact[i:i + 60000] for i in range(0, len(compact), 60000)] or [""]
    lits = "\n".join('R"' + tag + '(' + p + ')' + tag + '"' for p in parts)
    body = ("// 自動生成: tools/gen_venue.py が data/" + json_name + " から作る。手で編集しない。\n#pragma once\n"
            "static const char " + var + "[] =\n" + lits + ";\n")
    old = open(dst, encoding="utf-8").read() if os.path.exists(dst) else ""
    if old != body:
        with open(dst, "w", encoding="utf-8", newline="\n") as f:
            f.write(body)
        print(header + " を更新:", src)


embed("venue.json", "venue_default.h", "VENUE_DEFAULT_JSON", "VENUE", True)
embed("booths.json", "booths_default.h", "BOOTHS_DEFAULT_JSON", "BOOTH", False)
embed("basemap.json", "basemap_default.h", "BASEMAP_DEFAULT_JSON", "BMAP", False)
