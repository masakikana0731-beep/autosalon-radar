#!/usr/bin/env python3
"""スペースの listappearances 出力を data/appearances.json 形式へ変換する。

使い方:
  python3 tools/export_appearances.py <listappearances出力JSON> [出力先]
入力は配列、または {"appearances": [...]} / {"result": [...]} 形式に対応。
既存 data/appearances.json の version/event/note は引き継ぐ。
"""
import json, sys
from datetime import datetime, timezone, timedelta
from pathlib import Path

FIELDS = ["id", "personName", "boothName", "boothNumber", "hall", "eventDate",
          "startTime", "endTime", "eventTitle", "favoriteLevel", "status",
          "sourceUrl", "note", "lat", "lng"]

src = Path(sys.argv[1])
root = Path(__file__).parent.parent
dst = Path(sys.argv[2]) if len(sys.argv) > 2 else root / "data/appearances.json"
raw = json.loads(src.read_text(encoding="utf-8"))
rows = raw if isinstance(raw, list) else raw.get("appearances") or raw.get("result") or []
old = json.loads(dst.read_text(encoding="utf-8")) if dst.exists() else {}
jst = timezone(timedelta(hours=9))
out = {
    "version": old.get("version", 1),
    "event": old.get("event", "東京オートサロン2027"),
    "updatedAt": datetime.now(jst).isoformat(timespec="seconds"),
    "note": old.get("note", ""),
    "appearances": [{k: r.get(k) for k in FIELDS} for r in rows],
}
dst.write_text(json.dumps(out, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(f"{dst}: {len(rows)}件を書き出し updatedAt={out['updatedAt']}")
