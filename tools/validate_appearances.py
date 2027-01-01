#!/usr/bin/env python3
"""data/appearances.json の検証ツール。

使い方: python3 tools/validate_appearances.py [path]
チェック: 必須キー、型、重複（名前+ブース+日+開始時刻）、出典URL有無、
favoriteLevel範囲、時刻形式。問題があれば終了コード1。
"""
import json, re, sys
from pathlib import Path

path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).parent.parent / "data/appearances.json"
data = json.loads(path.read_text(encoding="utf-8"))
errors, warnings = [], []

for key in ("version", "event", "updatedAt", "appearances"):
    if key not in data:
        errors.append(f"トップレベルに {key} がない")
apps = data.get("appearances", [])
seen = {}
time_re = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")
date_re = re.compile(r"^\d{4}-\d{2}-\d{2}$")
for i, a in enumerate(apps):
    label = f"[{i}] {a.get('personName') or '(名前未発表)'} / {a.get('boothName')}"
    for key in ("id", "personName", "boothName", "eventDate", "favoriteLevel", "status", "sourceUrl"):
        if key not in a:
            errors.append(f"{label}: {key} がない")
    if a.get("favoriteLevel") not in (0, 1, 2, 3):
        errors.append(f"{label}: favoriteLevel={a.get('favoriteLevel')} は範囲外")
    if a.get("status") not in ("confirmed", "unconfirmed"):
        warnings.append(f"{label}: status={a.get('status')}")
    if not a.get("sourceUrl"):
        warnings.append(f"{label}: sourceUrl が空")
    for k in ("startTime", "endTime"):
        if a.get(k) and not time_re.match(str(a[k])):
            errors.append(f"{label}: {k}={a[k]} は HH:MM 形式でない")
    if a.get("eventDate") and not date_re.match(str(a["eventDate"])):
        errors.append(f"{label}: eventDate={a['eventDate']} は YYYY-MM-DD 形式でない")
    dup_key = (a.get("personName"), a.get("boothName"), a.get("eventDate"), a.get("startTime"))
    if dup_key in seen:
        errors.append(f"{label}: 重複（先行 index {seen[dup_key]}）")
    seen[dup_key] = i

print(f"{path}: {len(apps)}件 / updatedAt={data.get('updatedAt')}")
for w in warnings:
    print("警告:", w)
for e in errors:
    print("エラー:", e)
print("OK" if not errors else f"NG: エラー{len(errors)}件")
sys.exit(1 if errors else 0)
