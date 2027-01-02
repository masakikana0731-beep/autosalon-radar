"""企業ロゴを本体に埋め込むヘッダ src/logos_default.h を作る。

ロゴは各社の商標（入手元と扱いは web/logos/README.md）。本体でもブースの目印として
そのままの形・色で縮小して使うだけで、作りなおしたり似せて描いたりしない。
使い方:
  node tools/render_logos.js <web/logos> /tmp/logos_png
  python tools/make_logos.py /tmp/logos_png [web/signs.js]
ブース番号とファイルの対応は web/signs.js の LOGO から読む（渡さなければ下の LOGO）。
1つ約8KB（最大64px）。全ブース分（約400）でも約3MBで、アプリ領域6.5MBに収まる見込み。
"""
import os, sys
from PIL import Image

LOGO = {"718": "subaru", "709": "suzuki", "712": "bmw", "707": "brabus", "715": "caterham", "807": "volkswagen",
        "633": "mazda", "517": "autobacs", "432": "honda", "338": "isuzu", "216": "nissan", "111": "mitsubishi",
        "1031": "daihatsu"}
MAXPX = 64

def read_signs(path):
    import re
    t = open(path, encoding="utf-8").read()
    m = re.search(r"const LOGO = \{(.*?)\};", t, re.S)
    return {k: os.path.splitext(v)[0] for k, v in re.findall(r"'?(\d+)'?\s*:\s*'([^']+)'", m.group(1))}


def main():
    src = sys.argv[1]
    global LOGO
    if len(sys.argv) > 2:
        LOGO = read_signs(sys.argv[2])
    here = os.path.dirname(os.path.abspath(__file__))
    out = os.path.join(here, "..", "src", "logos_default.h")
    names = sorted(set(LOGO.values()))
    lines = ["// tools/make_logos.py で作る。手で直さない。ロゴは各社の商標（web/logos/README.md）。",
             "#pragma once", "#include <stdint.h>",
             "struct LogoImg { const char* name; uint16_t w, h; const uint16_t* px; };  // px は RGB565（白地）"]
    for n in names:
        im = Image.open(os.path.join(src, n + ".png")).convert("RGB")
        g = im.convert("L").point(lambda v: 255 if v < 245 else 0)
        bb = g.getbbox()
        im = im.crop(bb)
        k = MAXPX / max(im.size)
        im = im.resize((max(1, round(im.size[0] * k)), max(1, round(im.size[1] * k))), Image.LANCZOS)
        w, h = im.size
        vals = []
        for r, gg, b in im.getdata():
            vals.append("0x%04x" % (((r >> 3) << 11) | ((gg >> 2) << 5) | (b >> 3)))
        lines.append("static const uint16_t LOGO_%s[%d] = {%s};" % (n.upper(), w * h, ",".join(vals)))
        lines.append("static const LogoImg LOGOIMG_%s = {\"%s\", %d, %d, LOGO_%s};" % (n.upper(), n, w, h, n.upper()))
    lines.append("struct LogoBooth { const char* booth; const LogoImg* img; };")
    lines.append("static const LogoBooth LOGO_BOOTHS[] = {" + ", ".join('{"%s", &LOGOIMG_%s}' % (b, n.upper()) for b, n in LOGO.items()) + "};")
    lines.append("static const int NLOGO_BOOTHS = sizeof(LOGO_BOOTHS) / sizeof(LOGO_BOOTHS[0]);")
    open(out, "w").write("\n".join(lines) + "\n")
    print("wrote", out, os.path.getsize(out), "bytes")

main()
