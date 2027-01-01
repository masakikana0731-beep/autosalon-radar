#!/usr/bin/env python3
"""2つの appearances.json（スペース書き出し vs GitHub側）の件数・updatedAtを比べる。

使い方: python3 tools/sync_check.py <A.json> <B.json>
一致すれば終了コード0、不一致は1。
"""
import json, sys
from pathlib import Path

def load(p):
    d = json.loads(Path(p).read_text(encoding="utf-8"))
    return len(d.get("appearances", [])), d.get("updatedAt")

a, b = sys.argv[1], sys.argv[2]
ca, ua = load(a); cb, ub = load(b)
print(f"A {a}: {ca}件 updatedAt={ua}")
print(f"B {b}: {cb}件 updatedAt={ub}")
ok = ca == cb
print("一致" if ok else "不一致: 件数が違う。新しい方を正として同期すること")
sys.exit(0 if ok else 1)
