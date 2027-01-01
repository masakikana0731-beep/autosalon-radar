import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
AlertTriangle,
CalendarClock,
Check,
ChevronRight,
Clock,
ExternalLink,
Eye,
Flag,
Footprints,
FlaskConical,
Heart,
List,
LocateFixed,
Box,
Map as MapIcon,
MapPin,
Maximize2,
Minus,
Navigation,
Pause,
Pencil,
Play,
Plus,
Radio,
RotateCcw,
Search,
SkipForward,
Star,
Target,
Trash2,
Undo2,
Watch,
X,
} from "lucide-react";
import { api, type Item } from "./api";
import { symbol } from "../radar.js";
import { toAF } from "../venue3d.js";
import { M_PER_UNIT, Slot, VenueBase, hallRect, toMap, toVenue, useCore } from "./stage";
import { core } from "../app.js";

type Status = Item["status"];
type DateFilter = "all" | "undated" | string;
type StatusFilter = "all" | Status;
// Basic order is favName: favorites (higher level first) on top, then
// everyone else, each tier in gojuon (50音) name order. Date is only a
// filter condition, never a list grouping.
type SortMode = "favName" | "name" | "booth" | "hall" | "time";

const EVENT_DATES = [
  { value: "2027-01-15", short: "1/15", weekday: "金", label: "1月15日（金）" },
  { value: "2027-01-16", short: "1/16", weekday: "土", label: "1月16日（土）" },
  { value: "2027-01-17", short: "1/17", weekday: "日", label: "1月17日（日）" },
] as const;

function dateLabel(value: string | null): string {
  if (!value) return "日付未定";
  const known = EVENT_DATES.find((d) => d.value === value);
  if (known) return known.label;
  const [, m = "", d = ""] = value.split("-");
  return `${Number(m)}月${Number(d)}日`;
}

function todayKey(): string {
  const now = new Date();
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${mm}-${dd}`;
}

function countdownText(): string {
  const start = new Date("2027-01-15T00:00:00");
  const today = new Date(`${todayKey()}T00:00:00`);
  const diff = Math.round((start.getTime() - today.getTime()) / 86_400_000);
  if (diff > 0) return `開催まであと${diff}日`;
  if (diff >= -2) return `開催中・${1 - diff}日目`;
  return "開催終了";
}

function personLabel(item: Item): string {
  return item.personName ?? "出演者未発表";
}

// Favorite levels: the beacon color encodes the level (cool -> hot).
type FavLevel = 0 | 1 | 2 | 3;
const FAV_LEVELS: { level: FavLevel; label: string; color: string }[] = [
  { level: 0, label: "なし", color: "#64748b" },
  { level: 1, label: "気になる", color: "#2f7fb8" },
  { level: 2, label: "好き", color: "#c94f7c" },
  { level: 3, label: "本命", color: "#cf3434" },
];

function favLevelOf(item: Item): FavLevel {
  const n = Math.round(item.favoriteLevel ?? (item.isFavorite ? 2 : 0));
  return (n < 0 ? 0 : n > 3 ? 3 : n) as FavLevel;
}

function favMeta(level: FavLevel) {
  return FAV_LEVELS[level] ?? { level: 0 as FavLevel, label: "なし", color: "#64748b" };
}

// Gojuon (50音) name order. Kanji names have no reading stored, and
// localeCompare("ja") orders kanji by JIS code, not by reading
// (相沢 would land near the end), so the sort key uses a surname
// reading table: longest matching surname prefix -> kana reading,
// kana names as-is, latin names after the gojuon rows, and a name
// whose surname is not in the table falls back to kanji order at the
// end of its tier. Readings are only a sort key, never displayed.
const SURNAME_READINGS: Record<string, string> = {
  一之瀬: "いちのせ", 五百木: "いおき", 日下部: "くさかべ", 百合川: "ゆりかわ",
  佐々木: "ささき", 八乙女: "やおとめ", 長谷川: "はせがわ", 五十嵐: "いがらし",
  相沢: "あいざわ", 愛染: "あいぜん", 愛宮: "あいみや", 赤城: "あかぎ",
  赤木: "あかぎ", 赤羽: "あかばね", 赤松: "あかまつ", 安達: "あだち",
  安藤: "あんどう", 安田: "やすだ", 阿部: "あべ", 阿比留: "あびる",
  阿澄: "あすみ", 青木: "あおき", 新井: "あらい", 新木: "あらき",
  有栖: "ありす", 逢坂: "おうさか", 池永: "いけなが", 池田: "いけだ",
  生田: "いくた", 生井: "なまい", 石川: "いしかわ", 石井: "いしい",
  石田: "いしだ", 石原: "いしはら", 石橋: "いしばし", 石黒: "いしぐろ",
  石塚: "いしづか", 和泉: "いずみ", 岩井: "いわい", 岩田: "いわた",
  岩本: "いわもと", 岩崎: "いわさき", 岩下: "いわした", 岩瀬: "いわせ",
  岩城: "いわき", 井上: "いのうえ", 伊藤: "いとう", 市川: "いちかわ",
  一色: "いっしき", 飯田: "いいだ", 今井: "いまい", 上野: "うえの",
  上田: "うえだ", 上原: "うえはら", 上島: "うえしま", 上村: "かみむら",
  内田: "うちだ", 遠藤: "えんどう", 荏崎: "えざき", 大川: "おおかわ",
  大野: "おおの", 大塚: "おおつか", 大西: "おおにし", 大和: "やまと",
  大島: "おおしま", 大谷: "おおたに", 大橋: "おおはし", 大森: "おおもり",
  大久保: "おおくぼ", 太田: "おおた", 岡田: "おかだ", 岡本: "おかもと",
  岡村: "おかむら", 岡野: "おかの", 岡崎: "おかざき", 岡部: "おかべ",
  小川: "おがわ", 小野: "おの", 小島: "こじま", 小松: "こまつ",
  小山: "こやま", 小湊: "こみなと", 小林: "こばやし", 小枝: "こえだ",
  小田: "おだ", 小西: "こにし", 小池: "こいけ", 小泉: "こいずみ",
  織田: "おだ", 央川: "おうかわ", 香月: "かづき", 叶園: "かその",
  鐘海: "かねみ", 桂月: "かつき", 河村: "かわむら", 河野: "こうの",
  川口: "かわぐち", 川上: "かわかみ", 川島: "かわしま", 川田: "かわだ",
  川崎: "かわさき", 川西: "かわにし", 川本: "かわもと", 加藤: "かとう",
  金子: "かねこ", 金田: "かねだ", 金井: "かない", 喜瀬: "きせ",
  木村: "きむら", 木下: "きのした", 木田: "きだ", 木本: "きもと",
  木原: "きはら", 木内: "きうち", 霧島: "きりしま", 菊地: "きくち",
  菊池: "きくち", 北村: "きたむら", 北川: "きたがわ", 北山: "きたやま",
  北野: "きたの", 北島: "きたじま", 北原: "きたはら", 北田: "きただ",
  久保: "くぼ", 工藤: "くどう", 黒田: "くろだ", 黒木: "くろき",
  黒川: "くろかわ", 黒沢: "くろさわ", 越: "こし", 結: "ゆい",
  後藤: "ごとう", 近藤: "こんどう", 小玉: "こだま", 斎藤: "さいとう",
  斉藤: "さいとう", 齋藤: "さいとう", 佐藤: "さとう", 佐野: "さの",
  坂本: "さかもと", 酒井: "さかい", 桜田: "さくらだ", 桜木: "さくらぎ",
  櫻木: "さくらぎ", 桜: "さくら", 早麻: "はやま", 早乙女: "さおとめ",
  澤田: "さわだ", 沢田: "さわだ", 才川: "さいかわ", 柴田: "しばた",
  清水: "しみず", 島田: "しまだ", 下田: "しもだ", 下山: "しもやま",
  下村: "しもむら", 下川: "しもかわ", 下野: "しもの", 下島: "しもじま",
  白石: "しらいし", 白田: "しらた", 白井: "しらい", 白木: "しらき",
  白川: "しらかわ", 城戸: "きど", 菅原: "すがわら", 菅田: "すがた",
  杉山: "すぎやま", 杉本: "すぎもと", 鈴木: "すずき", 瀬名: "せな",
  世森: "よもり", 高橋: "たかはし", 髙橋: "たかはし", 高田: "たかだ",
  高木: "たかぎ", 高野: "たかの", 高月: "たかつき", 高山: "たかやま",
  竹岡: "たけおか", 竹内: "たけうち", 田中: "たなか", 田村: "たむら",
  谷口: "たにぐち", 玉置: "たまき", 橘: "たちばな", 千葉: "ちば", 知念: "ちねん",
  寺地: "てらち", 出田: "いでた", 遠宮: "とおみや", 友野: "ともの",
  中村: "なかむら", 中島: "なかじま", 中野: "なかの", 中山: "なかやま",
  中田: "なかた", 中本: "なかもと", 中川: "なかがわ", 中西: "なかにし",
  奈波: "ななみ", 夏川: "なつかわ", 南野: "みなみの", 南川: "みなみかわ",
  南山: "みなみやま", 西村: "にしむら", 西田: "にしだ", 西川: "にしかわ",
  西山: "にしやま", 西本: "にしもと", 西岡: "にしおか", 西野: "にしの",
  西原: "にしはら", 西島: "にしじま", 西尾: "にしお", 西口: "にしぐち",
  根岸: "ねぎし", 野口: "のぐち", 野村: "のむら", 野田: "のだ",
  野中: "のなか", 野島: "のじま", 野沢: "のざわ", 野原: "のはら",
  野崎: "のざき", 橋本: "はしもと", 長谷: "はせ", 浜田: "はまだ",
  早川: "はやかわ", 林田: "はやしだ", 林: "はやし", 原田: "はらだ",
  原: "はら", 春霞: "はるか", 東山: "ひがしやま", 東野: "ひがしの",
  東田: "ひがしだ", 東原: "ひがしはら", 東: "ひがし", 平野: "ひらの",
  平田: "ひらた", 平山: "ひらやま", 平井: "ひらい", 平岡: "ひらおか",
  平川: "ひらかわ", 平島: "ひらしま", 平松: "ひらまつ", 広川: "ひろかわ",
  廣川: "ひろかわ", 福田: "ふくだ", 福島: "ふくしま", 藤田: "ふじた",
  藤井: "ふじい", 藤原: "ふじわら", 藤本: "ふじもと", 藤岡: "ふじおか",
  藤川: "ふじかわ", 藤野: "ふじの", 藤村: "ふじむら", 藤沢: "ふじさわ",
  古川: "ふるかわ", 古田: "ふるた", 古山: "ふるやま", 古賀: "こが",
  古谷: "ふるや", 星野: "ほしの", 本田: "ほんだ", 堀内: "ほりうち",
  堀田: "ほった", 堀江: "ほりえ", 前田: "まえだ", 益田: "ますだ",
  増田: "ますだ", 松本: "まつもと", 松田: "まつだ", 松井: "まつい",
  松尾: "まつお", 松山: "まつやま", 松岡: "まつおか", 松下: "まつした",
  松浦: "まつうら", 松原: "まつばら", 松島: "まつしま", 松永: "まつなが",
  松野: "まつの", 松村: "まつむら", 丸山: "まるやま", 馬渡: "まわたり",
  三浦: "みうら", 水瀬: "みなせ", 水野: "みずの", 水神: "みずかみ",
  水田: "みずた", 水谷: "みずたに", 水島: "みずしま", 美輪: "みわ",
  宮瀬: "みやせ", 宮崎: "みやざき", 宮本: "みやもと", 宮越: "みやこし",
  宮田: "みやた", 宮村: "みやむら", 宮野: "みやの", 宮原: "みやはら",
  宮島: "みやじま", 宮川: "みやがわ", 宮下: "みやした", 宮内: "みやうち",
  宮城: "みやぎ", 宮地: "みやじ", 宮坂: "みやさか", 宮武: "みやたけ",
  宮永: "みやなが", 宮脇: "みやわき", 宮前: "みやまえ", 宮里: "みやざと",
  村上: "むらかみ", 村田: "むらた", 村山: "むらやま", 村井: "むらい",
  村松: "むらまつ", 村野: "むらの", 村岡: "むらおか", 森田: "もりた",
  森本: "もりもと", 森山: "もりやま", 森: "もり", 百瀬: "ももせ",
  百田: "ももた", 矢沢: "やざわ",
  山本: "やまもと", 山田: "やまだ", 山口: "やまぐち", 山崎: "やまざき",
  山下: "やました", 山内: "やまうち", 山中: "やまなか", 山岡: "やまおか",
  山岸: "やまぎし", 雪野: "ゆきの", 梨愛: "りあ", 横山: "よこやま",
  吉田: "よしだ", 吉川: "よしかわ", 米倉: "よねくら", 和田: "わだ",
  渡辺: "わたなべ", 渡部: "わたなべ", 渡邉: "わたなべ", 渡邊: "わたなべ",
};
const SURNAME_PREFIXES = Object.keys(SURNAME_READINGS).sort(
  (a, b) => b.length - a.length,
);

function toHiragana(value: string): string {
  return value.replace(/[ァ-ヶ]/g, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) - 0x60),
  );
}

// [tier, key]: 0 = kana / known reading, 1 = kanji with no known
// reading, 2 = latin, 3 = performer unannounced (always last).
function nameSortKey(name: string | null): [number, string] {
  const trimmed = name?.trim() ?? "";
  if (!trimmed) return [3, ""];
  if (/^[ぁ-んァ-ヶ]/.test(trimmed)) return [0, toHiragana(trimmed)];
  for (const prefix of SURNAME_PREFIXES) {
    if (trimmed.startsWith(prefix)) {
      return [
        0,
        (SURNAME_READINGS[prefix] ?? "") + toHiragana(trimmed.slice(prefix.length)),
      ];
    }
  }
  if (/^[A-Za-z]/.test(trimmed)) return [2, trimmed.toLowerCase()];
  return [1, trimmed];
}

function comparePersonNames(a: Item, b: Item): number {
  const [tierA, keyA] = nameSortKey(a.personName);
  const [tierB, keyB] = nameSortKey(b.personName);
  return (
    tierA - tierB ||
    keyA.localeCompare(keyB, "ja") ||
    (a.personName ?? "").localeCompare(b.personName ?? "", "ja") ||
    a.boothName.localeCompare(b.boothName, "ja") ||
    a.id - b.id
  );
}

// カラーパターン4種。実際の色は theme.css の [data-theme] トークン側で、
// ここは切り替えUIのラベルとスウォッチ（地色×アクセント）だけ持つ。
type ColorTheme = "a" | "b" | "c" | "d";
const COLOR_THEMES: { id: ColorTheme; label: string; bg: string; accent: string }[] = [
  { id: "a", label: "生成り×くすみピンク", bg: "#f6efe3", accent: "#b85c72" },
  { id: "b", label: "白×ミント×ベビーブルー", bg: "#eef6f5", accent: "#1f8a76" },
  { id: "c", label: "ラベンダー×クリーム", bg: "#f3eef9", accent: "#7c5cbf" },
  { id: "d", label: "黒×ピンクのレース風", bg: "#171218", accent: "#d94f8a" },
];
const THEME_STORAGE_KEY = "autosalon2027-color-theme";

function storedTheme(): ColorTheme {
  try {
    const v = window.localStorage.getItem(THEME_STORAGE_KEY);
    return v === "b" || v === "c" || v === "d" ? v : "a";
  } catch {
    return "a";
  }
}

// Beacon rules (reworked 2026-12-20, "radar" edition):
// - Position is fixed by booth identity only (hall + booth number grid,
//   see pinPosition); filtering or other beacons hiding never moves it.
// - Shape + symbol encode how soon the appearance starts, relative to
//   a reference moment (real now on the day, a chosen baseline time
//   before); size is only a mild secondary cue. Color stays the
//   favorite level.
// - Only approaching/ongoing events stand out (★ ongoing, ▲ within
//   30 min, ● within 60 min) and they always stack above everything
//   else; ○ later and ? unannounced stay small and muted, and zoomed
//   out they shrink to plain blips so the map stays readable.
// - Favorites (level >= 1) are always on the map as a small dot
//   outside event time (they are at the booth even without an event),
//   with a mini ○/？ badge for the next slot; once every favorite slot
//   has finished the dot dims instead of shining forever.
// - A booth where everything is checked 見た済み becomes a ✓ beacon
//   (no pulse), so the map doubles as progress. Finished non-favorite
//   booths disappear.
// - Radar mode sweeps a beam around the GPS position (or venue
//   center); each beacon flashes as the beam passes it, and the
//   nearest reactions are listed by distance.
type UrgencyTier = "ongoing" | "soon30" | "soon60" | "later" | "past" | "unknown";

interface Urgency {
  kind: "ongoing" | "upcoming" | "past" | "unknown";
  tier: UrgencyTier;
  symbol: string;
  minutes: number | null; // minutes until start (negative once started)
  size: number; // beacon diameter in px (secondary cue only)
  opacity: number;
  label: string;
}

function formatWait(minutes: number): string {
  if (minutes < 60) return `あと${Math.max(1, Math.round(minutes))}分`;
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  if (h >= 24) return `あと${Math.floor(h / 24)}日${h % 24 ? `${h % 24}時間` : ""}`;
  return m ? `あと${h}時間${m}分` : `あと${h}時間`;
}

function itemUrgency(item: Item, reference: Date): Urgency {
  if (!item.eventDate || !item.startTime) {
    return {
      kind: "unknown",
      tier: "unknown",
      symbol: "？",
      minutes: null,
      size: 28,
      opacity: 0.6,
      label: "時間未発表",
    };
  }
  const start = new Date(`${item.eventDate}T${item.startTime}:00`);
  const end = item.endTime
    ? new Date(`${item.eventDate}T${item.endTime}:00`)
    : new Date(start.getTime() + 60 * 60_000);
  const minutes = (start.getTime() - reference.getTime()) / 60_000;
  if (reference >= start && reference < end) {
    return { kind: "ongoing", tier: "ongoing", symbol: "★", minutes, size: 48, opacity: 1, label: "進行中" };
  }
  if (minutes > 0) {
    const tier: UrgencyTier = minutes <= 30 ? "soon30" : minutes <= 60 ? "soon60" : "later";
    const symbol = tier === "soon30" ? "▲" : tier === "soon60" ? "●" : "○";
    const size = tier === "soon30" ? 44 : tier === "soon60" ? 40 : 28;
    const opacity = tier === "later" ? 0.6 : 1;
    return { kind: "upcoming", tier, symbol, minutes, size, opacity, label: `${formatWait(minutes)}で開始` };
  }
  return { kind: "past", tier: "past", symbol: "", minutes, size: 18, opacity: 1, label: "終了" };
}

// A booth beacon takes the shape/symbol of its most urgent appearance:
// ongoing first, then the soonest start, then unknown-time, then finished.
function groupUrgency(group: BoothGroup, reference: Date): Urgency {
  const rank = { ongoing: 0, upcoming: 1, unknown: 2, past: 3 } as const;
  const all = group.items.map((item) => itemUrgency(item, reference));
  all.sort((a, b) => {
    if (rank[a.kind] !== rank[b.kind]) return rank[a.kind] - rank[b.kind];
    if (a.kind === "upcoming") return (a.minutes ?? 0) - (b.minutes ?? 0);
    if (a.kind === "past") return (b.minutes ?? 0) - (a.minutes ?? 0);
    return 0;
  });
  return (
    all[0] ?? {
      kind: "unknown",
      tier: "unknown",
      symbol: "？",
      minutes: null,
      size: 28,
      opacity: 0.6,
      label: "時間未発表",
    }
  );
}

// How a booth beacon is drawn: prominent symbol/shape only while an
// event is approaching or ongoing; a small always-on dot when a favorite
// (level >= 1) is at the booth outside event time; small muted ○/？
// otherwise; a ✓ once everything at the booth is 見た済み; and nothing
// once every event has finished (no × beacon).
type BeaconTier = "ongoing" | "soon30" | "soon60" | "later" | "unknown" | "dot" | "done";

interface BeaconDisplay {
  mode: "prominent" | "dot" | "muted" | "done" | "hidden";
  tier: BeaconTier;
  size: number;
  opacity: number;
  symbol: string;
  label: string;
  // Mini badge on the beacon: ○/？ = the favorite's next slot is later /
  // unannounced, ✓ = some (not all) appearances here are 見た済み.
  subSymbol: string | null;
  urgency: Urgency;
}

// Stacking order on the map: what needs action now sits on top, the
// favorite dot above plain ○/？ blips (it used to be buried under them
// because z-index followed beacon size).
const BEACON_Z: Record<BeaconTier, number> = {
  ongoing: 52,
  soon30: 50,
  soon60: 48,
  dot: 44,
  unknown: 30,
  later: 28,
  done: 24,
};

function groupBeacon(
  group: BoothGroup,
  reference: Date,
  ignoreVisited = false,
): BeaconDisplay {
  const candidates = group.items.map((item) => ({ item, urgency: itemUrgency(item, reference) }));
  const visitedCount = ignoreVisited
    ? 0
    : group.items.filter((item) => item.visitedAt != null).length;
  if (group.items.length > 0 && visitedCount === group.items.length) {
    const urgency = groupUrgency(group, reference);
    return {
      mode: "done",
      tier: "done",
      size: 24,
      opacity: 0.85,
      symbol: "✓",
      label: "見た済み",
      subSymbol: null,
      urgency,
    };
  }
  const someVisited = visitedCount > 0;
  const prominentRank = { ongoing: 0, soon30: 1, soon60: 2 } as const;
  const prominent = candidates
    .filter(
      (c): c is { item: Item; urgency: Urgency & { tier: keyof typeof prominentRank } } =>
        c.urgency.tier === "ongoing" || c.urgency.tier === "soon30" || c.urgency.tier === "soon60",
    )
    .sort(
      (a, b) =>
        prominentRank[a.urgency.tier] - prominentRank[b.urgency.tier] ||
        (a.urgency.minutes ?? 0) - (b.urgency.minutes ?? 0),
    )[0];
  if (prominent) {
    return {
      mode: "prominent",
      tier: prominent.urgency.tier,
      size: prominent.urgency.size,
      opacity: 1,
      symbol: prominent.urgency.symbol,
      label: prominent.urgency.label,
      subSymbol: someVisited ? "✓" : null,
      urgency: prominent.urgency,
    };
  }
  const favorites = candidates.filter((c) => favLevelOf(c.item) >= 1);
  if (favorites.length > 0) {
    // Representative timing for the label: next event first, then
    // unannounced, then the most recently finished.
    const rank = { later: 0, unknown: 1, past: 2 } as Partial<Record<UrgencyTier, number>>;
    const rep = [...favorites].sort((a, b) => {
      const byRank = (rank[a.urgency.tier] ?? 3) - (rank[b.urgency.tier] ?? 3);
      if (byRank !== 0) return byRank;
      return a.urgency.tier === "past"
        ? (b.urgency.minutes ?? 0) - (a.urgency.minutes ?? 0)
        : (a.urgency.minutes ?? 0) - (b.urgency.minutes ?? 0);
    })[0];
    const urgency = rep?.urgency ?? groupUrgency(group, reference);
    // Every favorite slot finished: keep the dot (she may still be at
    // the booth) but dim it so it stops competing with live reactions.
    const allFinished = urgency.tier === "past";
    return {
      mode: "dot",
      tier: "dot",
      size: 18,
      opacity: allFinished ? 0.45 : 1,
      symbol: "・",
      label: allFinished
        ? "お気に入り・イベント終了（ブースにはいるかも）"
        : `お気に入り常時表示・イベント時間外（${urgency.label}）`,
      subSymbol: allFinished
        ? null
        : urgency.tier === "unknown"
          ? "？"
          : "○",
      urgency,
    };
  }
  const urgency = groupUrgency(group, reference);
  if (urgency.tier === "past") {
    return { mode: "hidden", tier: "dot", size: 18, opacity: 0, symbol: "", label: urgency.label, subSymbol: null, urgency };
  }
  return {
    mode: "muted",
    tier: urgency.tier === "unknown" ? "unknown" : "later",
    size: 24,
    opacity: 0.55,
    symbol: urgency.symbol,
    label: urgency.label,
    subSymbol: someVisited ? "✓" : null,
    urgency,
  };
}

function timingText(item: Item, reference: Date): string {
  const urgency = itemUrgency(item, reference);
  const prominent =
    urgency.tier === "ongoing" || urgency.tier === "soon30" || urgency.tier === "soon60";
  return prominent ? `${urgency.symbol} ${urgency.label}` : urgency.label;
}

// Wording for the tap popup (and the label chip on the tapped
// beacon): how far the slot is from the reference moment. Unannounced
// parts stay unannounced — a start time with no date cannot become
// "あと何分".
function timingDetail(item: Item, reference: Date): string {
  const urgency = itemUrgency(item, reference);
  if (urgency.kind === "ongoing") {
    if (item.eventDate && item.endTime) {
      const end = new Date(`${item.eventDate}T${item.endTime}:00`);
      const left = Math.max(1, Math.ceil((end.getTime() - reference.getTime()) / 60_000));
      return `★ 進行中（${item.endTime}まで・あと${left}分）`;
    }
    return "★ 進行中（終了時刻未発表）";
  }
  if (urgency.kind === "upcoming" && urgency.minutes != null) {
    return `${urgency.symbol} ${formatWait(urgency.minutes)}で開始`;
  }
  if (urgency.kind === "past") return "終了";
  if (!item.eventDate && item.startTime) return "？ 出演日未定";
  if (!item.eventDate && !item.startTime) return "？ 日時未発表";
  return "？ 時間未発表";
}

// Panel order: what is happening now / next first, then unannounced,
// then finished, so the "何分後か" answer is the first row.
function compareByTiming(a: Item, b: Item, reference: Date): number {
  const rank = { ongoing: 0, upcoming: 1, unknown: 2, past: 3 } as const;
  const ua = itemUrgency(a, reference);
  const ub = itemUrgency(b, reference);
  if (rank[ua.kind] !== rank[ub.kind]) return rank[ua.kind] - rank[ub.kind];
  if (ua.kind === "upcoming") return (ua.minutes ?? 0) - (ub.minutes ?? 0);
  if (ua.kind === "past") return (ub.minutes ?? 0) - (ua.minutes ?? 0);
  return comparePersonNames(a, b);
}

// --- ダミー時間テスト ---------------------------------------------------
// Test mode for the beacons: every booth group gets a made-up appearance
// slot (same slot for everyone at the booth, so the booth beacon reads
// clearly) chosen so that at the 10:00 baseline every display state is
// on the map at once — ★ ongoing, ▲ within 30 min, ● within 60 min,
// ○ later, ？ unannounced, finished hidden, and a favorite shown as the
// small always-on dot. Sliding the baseline then walks each booth
// through the states. This only transforms copies for display; stored
// data is never written, and turning it off returns to the real times.
type DummySlotKind = "ongoing" | "soon30" | "soon60" | "later" | "past" | "unknown";

const DUMMY_SLOTS: Record<
  Exclude<DummySlotKind, "unknown">,
  { start: string; end: string }[]
> = {
  ongoing: [
    { start: "09:30", end: "10:30" },
    { start: "09:45", end: "10:45" },
    { start: "09:15", end: "10:15" },
  ],
  soon30: [
    { start: "10:15", end: "11:00" },
    { start: "10:30", end: "11:15" },
    { start: "10:10", end: "10:50" },
  ],
  soon60: [
    { start: "10:45", end: "11:30" },
    { start: "11:00", end: "11:45" },
    { start: "10:40", end: "11:20" },
  ],
  later: [
    { start: "12:00", end: "12:45" },
    { start: "13:00", end: "13:45" },
    { start: "11:30", end: "12:15" },
    { start: "14:30", end: "15:15" },
    { start: "16:00", end: "16:45" },
  ],
  past: [
    { start: "08:30", end: "09:15" },
    { start: "08:00", end: "08:45" },
    { start: "09:00", end: "09:45" },
  ],
};

function dummyGroupCopy(
  group: BoothGroup,
  kind: DummySlotKind,
  variant: number,
  refDate: string,
  levelOverride: FavLevel | null,
): BoothGroup {
  const slot =
    kind === "unknown"
      ? null
      : (DUMMY_SLOTS[kind][variant % DUMMY_SLOTS[kind].length] ?? DUMMY_SLOTS[kind][0]);
  const items = group.items.map((item) => ({
    ...item,
    eventDate: refDate,
    startTime: slot?.start ?? null,
    endTime: slot?.end ?? null,
    ...(levelOverride != null
      ? { favoriteLevel: levelOverride, isFavorite: levelOverride >= 1 }
      : {}),
  }));
  return {
    ...group,
    items,
    ...(levelOverride != null
      ? { maxLevel: levelOverride, isFavorite: levelOverride >= 1 }
      : {}),
  };
}

interface DummyAssignment {
  placed: BoothGroup[];
  unplaced: BoothGroup[];
  // True only when the real registrations cannot show every state
  // (e.g. no favorite registered, so no dot) and a temporary dummy
  // favorite level had to be lent to a booth for the test.
  levelAdjusted: boolean;
}

function assignDummyGroups(
  placed: BoothGroup[],
  unplaced: BoothGroup[],
  refDate: string,
): DummyAssignment {
  const pool = [...placed, ...unplaced];
  const kindByKey = new Map<string, DummySlotKind>();
  const levelByKey = new Map<string, FavLevel>();
  let levelAdjusted = false;
  // Reserve one booth per display state first. ○/？/finished-hidden only
  // read as themselves on a non-favorite booth (a favorite becomes the
  // dot instead), and the dot needs a favorite outside event time.
  const take = (
    pred: (group: BoothGroup) => boolean,
    kind: DummySlotKind,
    fallbackLevel: FavLevel | null,
  ) => {
    const match = pool.find((g) => !kindByKey.has(g.key) && pred(g));
    if (match) {
      kindByKey.set(match.key, kind);
      return;
    }
    if (fallbackLevel != null) {
      const any = pool.find((g) => !kindByKey.has(g.key));
      if (any) {
        kindByKey.set(any.key, kind);
        levelByKey.set(any.key, fallbackLevel);
        levelAdjusted = true;
      }
    }
  };
  take((g) => g.maxLevel >= 1, "later", 2); // favorite dot
  take((g) => g.maxLevel === 0, "later", 0); // ○
  take((g) => g.maxLevel === 0, "unknown", 0); // ？
  take((g) => g.maxLevel === 0, "past", 0); // finished -> hidden
  take(() => true, "ongoing", null); // ★
  take(() => true, "soon30", null); // ▲
  take(() => true, "soon60", null); // ●
  const cycle: DummySlotKind[] = ["ongoing", "soon30", "soon60", "later", "unknown", "past"];
  let cycleIndex = 0;
  for (const group of pool) {
    if (!kindByKey.has(group.key)) {
      kindByKey.set(group.key, cycle[cycleIndex % cycle.length] ?? "unknown");
      cycleIndex += 1;
    }
  }
  const variantCounters = new Map<DummySlotKind, number>();
  const convert = (groups: BoothGroup[]) =>
    groups.map((group) => {
      const kind = kindByKey.get(group.key) ?? "unknown";
      const variant = variantCounters.get(kind) ?? 0;
      variantCounters.set(kind, variant + 1);
      return dummyGroupCopy(group, kind, variant, refDate, levelByKey.get(group.key) ?? null);
    });
  // Placed booths convert first so the map itself gets the first
  // (baseline-anchored) variant of each slot.
  const dummyPlaced = convert(placed);
  const dummyUnplaced = convert(unplaced);
  return { placed: dummyPlaced, unplaced: dummyUnplaced, levelAdjusted };
}

const URGENCY_LEGEND: { tier: BeaconTier; symbol: string; label: string }[] = [
  { tier: "ongoing", symbol: "★", label: "進行中" },
  { tier: "soon30", symbol: "▲", label: "30分以内" },
  { tier: "soon60", symbol: "●", label: "1時間以内" },
  { tier: "later", symbol: "○", label: "1時間より先（薄く）" },
  { tier: "unknown", symbol: "？", label: "時間未発表（薄く）" },
  { tier: "dot", symbol: "・", label: "お気に入り常時表示（○？は次の出番）" },
  { tier: "done", symbol: "✓", label: "見た済み" },
];

// One beacon glyph: silhouette and inner symbol both encode the tier, so
// it reads at a glance without comparing sizes. Fill color is the
// favorite level (hollow ○ keeps the color as its ring).
function BeaconMark({
  tier,
  size,
  color,
}: {
  tier: BeaconTier;
  size: number;
  color: string;
}) {
  const common = {
    width: size,
    height: size,
    viewBox: "0 0 100 100",
    "aria-hidden": true,
    focusable: false,
    style: { filter: "drop-shadow(0 1px 2px rgba(0,0,0,0.4))" },
  } as const;
  switch (tier) {
    case "ongoing":
      return (
        <svg {...common}>
          <polygon
            points="50,5 62,36 95,36 68,56 78,89 50,69 22,89 32,56 5,36 38,36"
            fill={color}
            stroke="#fff"
            strokeWidth={6}
            strokeLinejoin="round"
          />
          <circle cx={50} cy={52} r={8} fill="#fff" />
        </svg>
      );
    case "soon30":
      return (
        <svg {...common}>
          <polygon
            points="50,8 93,87 7,87"
            fill={color}
            stroke="#fff"
            strokeWidth={6}
            strokeLinejoin="round"
          />
          <polygon points="50,46 64,72 36,72" fill="#fff" />
        </svg>
      );
    case "soon60":
      return (
        <svg {...common}>
          <circle cx={50} cy={50} r={43} fill={color} stroke="#fff" strokeWidth={6} />
          <circle cx={50} cy={50} r={14} fill="#fff" />
        </svg>
      );
    case "later":
      return (
        <svg {...common}>
          <circle
            cx={50}
            cy={50}
            r={41}
            fill="#fff"
            fillOpacity={0.92}
            stroke={color}
            strokeWidth={10}
          />
          <circle cx={50} cy={50} r={15} fill="none" stroke={color} strokeWidth={8} />
        </svg>
      );
    case "unknown":
      return (
        <svg {...common}>
          <polygon
            points="50,6 94,50 50,94 6,50"
            fill={color}
            stroke="#fff"
            strokeWidth={6}
            strokeLinejoin="round"
          />
          <text
            x={50}
            y={54}
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={46}
            fontWeight={800}
            fill="#fff"
          >
            ?
          </text>
        </svg>
      );
    case "dot":
      return (
        <svg {...common}>
          <circle cx={50} cy={50} r={40} fill={color} stroke="#fff" strokeWidth={12} />
          <circle cx={50} cy={50} r={11} fill="#fff" />
        </svg>
      );
    case "done":
      return (
        <svg {...common}>
          <circle cx={50} cy={50} r={42} fill="#eef7f0" stroke={color} strokeWidth={7} />
          <polyline
            points="30,52 44,66 72,34"
            fill="none"
            stroke="#2e7d4f"
            strokeWidth={11}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
  }
}

const VIEW_STORAGE_KEY = "oshi-radar-view";
const VIEWS: { id: ViewMode; label: string; Icon: typeof List }[] = [
  { id: "list", label: "リスト", Icon: List },
  { id: "plan", label: "作戦", Icon: Target },
  { id: "map", label: "マップ", Icon: MapIcon },
  { id: "schedule", label: "スケジュール", Icon: CalendarClock },
  { id: "watch", label: "StopWatch", Icon: Watch },
];
type ViewMode = "list" | "plan" | "map" | "schedule" | "watch";

interface BoothGroup {
  key: string;
  boothName: string;
  hallLabel: string | null;
  hallNumber: number | null;
  // Where the pin stands: an exhibition hall, the main stage (event
  // hall, outside halls 1-11), or null while the place is unconfirmed.
  venue: "hall" | "mainStage" | null;
  boothNumber: string | null;
  items: Item[];
  isFavorite: boolean;
  maxLevel: FavLevel;
  hasUnconfirmed: boolean;
}

// 座標は data/venue.json から作る（stage.tsx）。上がホール9〜11、下がホール1〜8で、
// ホール1が左、8が右。3D地図・StopWatchと同じ向き。
const MAP_W = 1200;
const MAP_H = 1000;

type MapZoom = "all" | "halls18" | "halls911" | "stage";
const MAP_CROPS: Record<MapZoom, { x: number; y: number; w: number; h: number; label: string }> = {
  all: { x: 0, y: 0, w: 1200, h: 1000, label: "全体" },
  halls18: { x: 110, y: 700, w: 980, h: 300, label: "ホール1〜8" },
  halls911: { x: 330, y: 10, w: 340, h: 400, label: "9〜11" },
  stage: { x: 350, y: 510, w: 290, h: 220, label: "ステージ" },
};

// --- Free zoom / pan view -------------------------------------------------
// The visible map area is x 0-1200, y 0-1000 of the official SVG (the
// legend at x 1200-1500 is clipped out). A view is a scale plus the map
// coordinates at the container's top-left corner, so it survives resizes
// and preset crops are just canned views.
const MAP_VIEW_W = 1200;
const MAP_VIEW_H = 1000;
const MAP_MIN_SCALE = 1;
const MAP_MAX_SCALE = 7;

interface MapView {
  scale: number;
  vx: number; // map x at the container's left edge
  vy: number; // map y at the container's top edge
}

function clampMapView(view: MapView): MapView {
  const scale = Math.min(MAP_MAX_SCALE, Math.max(MAP_MIN_SCALE, view.scale));
  return {
    scale,
    vx: Math.min(MAP_VIEW_W - MAP_VIEW_W / scale, Math.max(0, view.vx)),
    vy: Math.min(MAP_VIEW_H - MAP_VIEW_H / scale, Math.max(0, view.vy)),
  };
}

function viewForCrop(crop: { x: number; y: number; w: number; h: number }): MapView {
  const scale = Math.min(MAP_VIEW_W / crop.w, MAP_VIEW_H / crop.h);
  return clampMapView({
    scale,
    vx: crop.x + crop.w / 2 - MAP_VIEW_W / scale / 2,
    vy: crop.y + crop.h / 2 - MAP_VIEW_H / scale / 2,
  });
}

function viewCenteredOn(mx: number, my: number, scale: number): MapView {
  return clampMapView({
    scale,
    vx: mx - MAP_VIEW_W / scale / 2,
    vy: my - MAP_VIEW_H / scale / 2,
  });
}

// --- GPS position on the schematic map ------------------------------------
// venue.json と同じ基準（ホール1〜8の建物の中心と向き）で、緯度経度を会場図の位置にする。
const METERS_PER_DEG_LAT = 110_940;
const METERS_PER_DEG_LNG = 90_400; // at Makuhari's latitude

function geoToMapPoint(lat: number, lng: number): { x: number; y: number } {
  const [a, f] = toAF([lng, lat]);
  return toMap(a + 258, 56.25 - f);
}

// Hall coordinates (OpenStreetMap) for the "nearest hall" readout and
// the distance-to-venue figure when the user is outside the map.
const HALL_GEO: { hall: number; lat: number; lng: number }[] = [
  { hall: 1, lat: 35.6484666, lng: 140.0324904 },
  { hall: 2, lat: 35.6481401, lng: 140.0329247 },
  { hall: 3, lat: 35.647763, lng: 140.0334379 },
  { hall: 4, lat: 35.6472387, lng: 140.0341136 },
  { hall: 5, lat: 35.6468848, lng: 140.0346304 },
  { hall: 6, lat: 35.6465435, lng: 140.0351141 },
  { hall: 7, lat: 35.6460937, lng: 140.0357359 },
  { hall: 8, lat: 35.6457837, lng: 140.0361825 },
  { hall: 9, lat: 35.6493129, lng: 140.0361282 },
  { hall: 10, lat: 35.6499082, lng: 140.0367997 },
  { hall: 11, lat: 35.6501621, lng: 140.0370754 },
];

function distanceMeters(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const dLat = (a.lat - b.lat) * METERS_PER_DEG_LAT;
  const dLng = (a.lng - b.lng) * METERS_PER_DEG_LNG;
  return Math.hypot(dLat, dLng);
}

function formatDistance(meters: number): string {
  if (meters < 1000) return `約${Math.max(10, Math.round(meters / 10) * 10)}m`;
  return `約${(meters / 1000).toFixed(meters < 10_000 ? 1 : 0)}km`;
}

interface GpsFix {
  lat: number;
  lng: number;
  accuracy: number; // meters
  at: Date;
}

type GpsStatus =
  | { kind: "idle" }
  | { kind: "requesting" }
  | { kind: "active"; fix: GpsFix }
  | { kind: "denied" }
  | { kind: "unavailable"; message: string }
  | { kind: "unsupported" };

function resolveHallNumber(item: Item): number | null {
  const fromHall = item.hall?.match(/(1[01]|[1-9])(?!\d)/);
  if (fromHall) return Number(fromHall[1]);
  // Booth numbers encode the hall: 904 -> hall 9, 1107 -> hall 11.
  const booth = item.boothNumber?.replace(/\D/g, "") ?? "";
  if (booth.length >= 4 && (booth.startsWith("10") || booth.startsWith("11"))) {
    return Number(booth.slice(0, 2));
  }
  if (booth.length === 3) return Number(booth[0]);
  return null;
}

// Main-stage appearances are registered with boothName メインステージ
// and/or hall イベントホール. A booth's own stage inside a numbered
// hall keeps its hall pin, so the stage venue only applies when no
// hall number resolves.
function resolveVenue(item: Item, hallNumber: number | null): BoothGroup["venue"] {
  if (hallNumber != null) return "hall";
  const place = `${item.hall ?? ""} ${item.boothName}`;
  if (/メインステージ|イベントホール/.test(place)) return "mainStage";
  return null;
}

function groupBooths(items: Item[]): BoothGroup[] {
  const groups = new Map<string, BoothGroup>();
  for (const item of items) {
    const hallNumber = resolveHallNumber(item);
    const venue = resolveVenue(item, hallNumber);
    const key = [
      item.boothName.trim().toLowerCase(),
      venue === "mainStage" ? "main-stage" : (hallNumber ?? item.hall ?? ""),
      item.boothNumber ?? "",
    ].join("|");
    const existing = groups.get(key);
    if (existing) {
      existing.items.push(item);
      existing.isFavorite ||= favLevelOf(item) >= 1;
      if (favLevelOf(item) > existing.maxLevel) existing.maxLevel = favLevelOf(item);
      existing.hasUnconfirmed ||= item.status === "unconfirmed";
    } else {
      groups.set(key, {
        key,
        boothName: item.boothName,
        hallLabel:
          item.hall ??
          (venue === "mainStage"
            ? "メインステージ（イベントホール）"
            : hallNumber
              ? `ホール${hallNumber}`
              : null),
        hallNumber,
        venue,
        boothNumber: item.boothNumber,
        items: [item],
        isFavorite: favLevelOf(item) >= 1,
        maxLevel: favLevelOf(item),
        hasUnconfirmed: item.status === "unconfirmed",
      });
    }
  }
  return [...groups.values()];
}

// Stable string hash (FNV-1a) for placement jitter: same booth, same
// spot, every render, regardless of filters or what else is visible.
function hashText(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

// Approximate in-hall position on a fixed grid. The booth sequence
// number (904 -> 4) picks the grid cell in reading order, so low booth
// numbers gather toward one side like a real floor; booths without a
// number (and main-stage programs) take a cell from their name hash.
// A small name-hash jitter inside the cell keeps same-cell booths from
// stacking exactly. Position depends only on the booth's identity —
// never on list order, filters, or which other beacons are showing —
// so a beacon never jumps when the view changes. Still an approximation
// of the real booth location, which the UI states next to the map.
const groupHallId = (group: BoothGroup) =>
  group.venue === "mainStage" ? "EV" : group.hallNumber != null ? String(group.hallNumber) : "";

function pinPosition(group: BoothGroup): { left: number; top: number } | null {
  const hallId = groupHallId(group);
  const rect = hallId ? hallRect(hallId) : undefined;
  if (!rect) return null;
  // 地図に場所を付けたブースは、その場所に立てる
  const own = core.venue().booths.find((b) => b.id === group.boothNumber && b.hall === hallId);
  if (own) {
    const p = toMap((own.x0 + own.x1) / 2, (own.y0 + own.y1) / 2);
    return { left: (p.x / MAP_W) * 100, top: (p.y / MAP_H) * 100 };
  }
  const cols = Math.min(8, Math.max(3, Math.round(rect.w / 26)));
  const rows = Math.min(8, Math.max(3, Math.round(rect.h / 26)));
  const cells = cols * rows;
  const boothDigits = Number(group.boothNumber?.replace(/\D/g, "") ?? "");
  const seq =
    group.hallNumber != null && Number.isFinite(boothDigits)
      ? boothDigits - group.hallNumber * 100
      : Number.NaN;
  const hash = hashText(`${group.boothName}|${group.boothNumber ?? ""}`);
  const cell =
    Number.isFinite(seq) && seq >= 1 && seq <= 99
      ? (seq - 1) % cells
      : hash % cells;
  const col = cell % cols;
  const row = Math.floor(cell / cols);
  // Jitter within the cell (±30% of a cell), seeded by the booth name
  // plus how many times the sequence wrapped around the grid.
  const wrap = Number.isFinite(seq) && seq >= 1 ? Math.floor((seq - 1) / cells) : 0;
  const jx = (((hash >> 8) % 61) / 100 - 0.3) * (wrap > 0 ? 1.4 : 1);
  const jy = (((hash >> 16) % 61) / 100 - 0.3) * (wrap > 0 ? 1.4 : 1);
  // 元版の並びは公式マップの向き（この図と180度逆）が前提なので、裏返す
  const fx = 0.9 - 0.8 * ((col + 0.5 + jx) / cols);
  const fy = 0.9 - 0.8 * ((row + 0.5 + jy) / rows);
  return {
    left: ((rect.x + rect.w * Math.min(0.92, Math.max(0.08, fx))) / MAP_W) * 100,
    top: ((rect.y + rect.h * Math.min(0.92, Math.max(0.08, fy))) / MAP_H) * 100,
  };
}

interface FormState {
  personName: string;
  boothName: string;
  hall: string;
  boothNumber: string;
  eventDate: string;
  startTime: string;
  endTime: string;
  eventTitle: string;
  note: string;
  sourceUrl: string;
  status: Status;
  favoriteLevel: FavLevel;
}

const EMPTY_FORM: FormState = {
  personName: "",
  boothName: "",
  hall: "",
  boothNumber: "",
  eventDate: "",
  startTime: "",
  endTime: "",
  eventTitle: "",
  note: "",
  sourceUrl: "",
  status: "unconfirmed",
  favoriteLevel: 0,
};

function formFromItem(item: Item): FormState {
  return {
    personName: item.personName ?? "",
    boothName: item.boothName,
    hall: item.hall ?? "",
    boothNumber: item.boothNumber ?? "",
    eventDate: item.eventDate ?? "",
    startTime: item.startTime ?? "",
    endTime: item.endTime ?? "",
    eventTitle: item.eventTitle ?? "",
    note: item.note ?? "",
    sourceUrl: item.sourceUrl ?? "",
    status: item.status,
    favoriteLevel: favLevelOf(item),
  };
}

const orNull = (v: string) => (v.trim() === "" ? null : v.trim());

export function App() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["appearances"],
    queryFn: () => api.listAppearances({}),
  });
  const items = useMemo(() => query.data?.items ?? [], [query.data]);

  const [search, setSearch] = useState("");
  const [dateFilter, setDateFilter] = useState<DateFilter>(() => {
    const today = todayKey();
    return EVENT_DATES.some((d) => d.value === today) ? today : "all";
  });
  const [favOnly, setFavOnly] = useState(false);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [sortMode, setSortMode] = useState<SortMode>("favName");
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    const saved = localStorage.getItem(VIEW_STORAGE_KEY) as ViewMode | null;
    return VIEWS.some((v) => v.id === saved) ? saved! : "list";
  });
  useEffect(() => {
    localStorage.setItem(VIEW_STORAGE_KEY, viewMode);
  }, [viewMode]);
  const openView = (view: ViewMode) => {
    setSelectedBoothKey(null);
    setViewMode(view);
    window.scrollTo(0, 0);
  };
  useCore();
  const pill = core.pill();
  const where = core.where();
  useEffect(() => {
    core.onGo = (view) => {
      setViewMode(view as ViewMode);
      window.scrollTo(0, 0);
    };
  }, []);
  const [selectedBoothKey, setSelectedBoothKey] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [formError, setFormError] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<Item | null>(null);
  const [pickOpen, setPickOpen] = useState(false);
  const [colorTheme, setColorTheme] = useState<ColorTheme>(storedTheme);

  useEffect(() => {
    document.documentElement.dataset.theme = colorTheme;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", COLOR_THEMES.find((t) => t.id === colorTheme)?.bg ?? "#f6efe3");
    core.redraw(); // 3D地図も同じ配色にする
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, colorTheme);
    } catch {
      // 保存できなくても表示の切り替え自体は効く。
    }
  }, [colorTheme]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 4000);
    return () => clearTimeout(t);
  }, [notice]);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["appearances"] });

  const setLevel = useMutation({
    mutationFn: ({ item, level }: { item: Item; level: FavLevel }) =>
      api.setFavoriteLevel({ id: item.id, favoriteLevel: level }),
    onMutate: async ({ item, level }) => {
      await queryClient.cancelQueries({ queryKey: ["appearances"] });
      const prev = queryClient.getQueryData<{ items: Item[] }>(["appearances"]);
      if (prev) {
        queryClient.setQueryData<{ items: Item[] }>(["appearances"], {
          items: prev.items.map((i) =>
            i.id === item.id
              ? { ...i, favoriteLevel: level, isFavorite: level >= 1 }
              : i,
          ),
        });
      }
      return { prev };
    },
    onError: (_error, _vars, context) => {
      if (context?.prev) queryClient.setQueryData(["appearances"], context.prev);
      setNotice("お気に入りレベルを変更できませんでした");
    },
    onSettled: invalidate,
  });


  const setVisited = useMutation({
    mutationFn: ({ item, visited }: { item: Item; visited: boolean }) =>
      api.setVisited({ id: item.id, visited }),
    onMutate: async ({ item, visited }) => {
      await queryClient.cancelQueries({ queryKey: ["appearances"] });
      const prev = queryClient.getQueryData<{ items: Item[] }>(["appearances"]);
      if (prev) {
        queryClient.setQueryData<{ items: Item[] }>(["appearances"], {
          items: prev.items.map((i) =>
            i.id === item.id
              ? { ...i, visitedAt: visited ? new Date().toISOString() : null }
              : i,
          ),
        });
      }
      return { prev };
    },
    onError: (_error, _vars, context) => {
      if (context?.prev) queryClient.setQueryData(["appearances"], context.prev);
      setNotice("見たチェックを変更できませんでした");
    },
    onSettled: invalidate,
  });

  const save = useMutation({
    mutationFn: async (state: FormState) => {
      const payload = {
        personName: orNull(state.personName),
        boothName: state.boothName.trim(),
        hall: orNull(state.hall),
        boothNumber: orNull(state.boothNumber),
        eventDate: orNull(state.eventDate),
        startTime: orNull(state.startTime),
        endTime: orNull(state.endTime),
        eventTitle: orNull(state.eventTitle),
        note: orNull(state.note),
        sourceUrl: orNull(state.sourceUrl),
        status: state.status,
        favoriteLevel: state.favoriteLevel,
      };
      return editingId == null
        ? await api.createAppearance(payload)
        : await api.updateAppearance({ id: editingId, ...payload });
    },
    onSuccess: () => {
      setFormOpen(false);
      setNotice(editingId == null ? "追加しました" : "更新しました");
      invalidate();
    },
    onError: (error) => setFormError(`保存できませんでした：${error.message}`),
  });

  const remove = useMutation({
    mutationFn: (item: Item) => api.deleteAppearance({ id: item.id }),
    onSuccess: (_data, item) => {
      setDeleteTarget(null);
      setNotice(`${personLabel(item)}（${item.boothName}）を削除しました`);
      invalidate();
    },
    onError: () => setNotice("削除できませんでした"),
  });

  // Search / favorite / status filters apply to every view. The date
  // chips are list-and-map semantics; the schedule view picks its own
  // day, so it uses this common filter without the date part.
  const matchesCommon = (item: Item): boolean => {
    if (favOnly && favLevelOf(item) < 1) return false;
    if (statusFilter !== "all" && item.status !== statusFilter) return false;
    const q = search.trim().toLowerCase().replace(/\s+/g, "");
    if (q) {
      const haystack = [
        item.personName ?? "",
        item.boothName,
        item.hall ?? "",
        item.boothNumber ?? "",
        item.eventTitle ?? "",
        item.note ?? "",
      ]
        .join("")
        .toLowerCase()
        .replace(/\s+/g, "");
      if (!haystack.includes(q)) return false;
    }
    return true;
  };
  const scheduleSource = items.filter(matchesCommon);

  const filtered = useMemo(() => {
    const matches = items.filter((item) => {
      if (dateFilter === "undated" && item.eventDate != null) return false;
      // A date chip means "who is here that day": most companions are
      // at their booth every day, so undated rows (no specific day
      // announced) stay in, and only rows dated a different day —
      // the ones who are not here that day — drop out.
      if (
        dateFilter !== "all" &&
        dateFilter !== "undated" &&
        item.eventDate != null &&
        item.eventDate !== dateFilter
      )
        return false;
      return matchesCommon(item);
    });
    if (sortMode === "favName") {
      // Basic order: favorites on top (higher level first), everyone
      // else below, gojuon name order within each level.
      return [...matches].sort(
        (a, b) => favLevelOf(b) - favLevelOf(a) || comparePersonNames(a, b),
      );
    }
    if (sortMode === "name") {
      return [...matches].sort(comparePersonNames);
    }
    if (sortMode === "hall") {
      // Booth place order: hall number, then booth number, then booth/name.
      return [...matches].sort(
        (a, b) =>
          (resolveHallNumber(a) ?? 99) - (resolveHallNumber(b) ?? 99) ||
          (a.boothNumber ?? "").localeCompare(b.boothNumber ?? "", "ja", { numeric: true }) ||
          a.boothName.localeCompare(b.boothName, "ja") ||
          comparePersonNames(a, b),
      );
    }
    if (sortMode === "booth") {
      return [...matches].sort(
        (a, b) =>
          a.boothName.localeCompare(b.boothName, "ja") ||
          (a.hall ?? "").localeCompare(b.hall ?? "", "ja") ||
          (a.boothNumber ?? "").localeCompare(b.boothNumber ?? "", "ja", { numeric: true }) ||
          comparePersonNames(a, b),
      );
    }
    // Time order keeps the server's date/time order as one flat list;
    // no date headings or gaps are inserted for it either.
    return matches;
  }, [items, search, dateFilter, favOnly, statusFilter, sortMode]);

  const boothGroups = useMemo(() => groupBooths(filtered), [filtered]);
  const placedGroups = boothGroups.filter((g) => g.venue != null);
  const unplacedGroups = boothGroups.filter((g) => g.venue == null);
  const favCount = items.filter((i) => favLevelOf(i) >= 1).length;
  const honmeiCount = items.filter((i) => favLevelOf(i) === 3).length;
  const unconfirmedCount = items.filter((i) => i.status === "unconfirmed").length;
  const visitedCount = items.filter((i) => i.visitedAt != null).length;
  const hasFilter =
    search.trim() !== "" || dateFilter !== "all" || favOnly || statusFilter !== "all";

  const openAdd = () => {
    setEditingId(null);
    setForm({
      ...EMPTY_FORM,
      eventDate:
        dateFilter !== "all" && dateFilter !== "undated" ? dateFilter : "",
    });
    setFormError("");
    setFormOpen(true);
  };

  const openEdit = (item: Item) => {
    setEditingId(item.id);
    setForm(formFromItem(item));
    setFormError("");
    setFormOpen(true);
  };

  const submitForm = (event: FormEvent) => {
    event.preventDefault();
    if (!form.boothName.trim()) {
      setFormError("ブース名を入れてください");
      return;
    }
    if (form.sourceUrl.trim() && !/^https?:\/\//.test(form.sourceUrl.trim())) {
      setFormError("出典URLは http(s):// から始まるURLを入れてください");
      return;
    }
    if (form.startTime && form.endTime && form.endTime <= form.startTime) {
      setFormError("終了時刻は開始時刻より後にしてください");
      return;
    }
    setFormError("");
    save.mutate(form);
  };

  const clearFilters = () => {
    setSearch("");
    setDateFilter("all");
    setFavOnly(false);
    setStatusFilter("all");
  };

  // The pick deck is a snapshot of the currently filtered rows, so the
  // date/search filters act as its scope (e.g. only 1/16).
  const openPick = () => {
    if (filtered.length === 0) {
      setNotice(
        items.length === 0
          ? "まだ登録がないので、まず追加してね"
          : "表示中の登録がありません。絞り込みを解除してから開いてね",
      );
      return;
    }
    setPickOpen(true);
  };

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <div className="mx-auto w-full max-w-5xl px-2.5">
        <header className="flex flex-wrap items-center gap-x-2.5 gap-y-1 pb-1.5 pt-2.5">
          <h1 className="text-lg font-extrabold leading-none">推しレーダー</h1>
          <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-xs font-bold text-[var(--accent-text)]">
            {countdownText().replace("開催まで", "")}
          </span>
          <div role="group" aria-label="カラーパターン" className="ml-auto flex items-center gap-1">
            {COLOR_THEMES.map((t) => (
              <button
                key={t.id}
                type="button"
                aria-label={`カラー${t.id.toUpperCase()} ${t.label}`}
                aria-pressed={colorTheme === t.id}
                title={`${t.id.toUpperCase()} ${t.label}`}
                onClick={() => setColorTheme(t.id)}
                className={`flex h-7 min-h-0 w-7 items-center justify-center rounded-full border text-[10px] font-extrabold ${
                  colorTheme === t.id
                    ? "border-[var(--accent)] ring-2 ring-[var(--accent)] ring-offset-1 ring-offset-[var(--bg)]"
                    : "border-[var(--border)]"
                }`}
                style={{
                  background: `linear-gradient(135deg, ${t.bg} 55%, ${t.accent} 55%)`,
                  color: t.id === "d" ? "#fff" : "var(--text)",
                }}
              >
                {t.id.toUpperCase()}
              </button>
            ))}
          </div>
          <div className="grid w-full grid-cols-2 gap-1.5">
            <button
              type="button"
              id="where"
              onClick={core.askWhere}
              className="flex h-11 min-w-0 items-center gap-1.5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-3 text-left"
            >
              <MapPin size={17} className="shrink-0 text-[var(--accent-text)]" aria-hidden="true" />
              <span className="min-w-0 leading-tight">
                <span className="block text-[11px] font-bold text-[var(--dim)]">現在地</span>
                <span id="whereName" className="block truncate text-sm font-extrabold">
                  {where.name || "ホールを選ぶ"}
                </span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => openView("watch")}
              className="flex h-11 min-w-0 items-center gap-1.5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-3 text-left"
            >
              <Watch size={17} className="shrink-0 text-[var(--accent-text)]" aria-hidden="true" />
              <span className="min-w-0 leading-tight">
                <span className="block text-[11px] font-bold text-[var(--dim)]">StopWatch</span>
                <span
                  id="pillText"
                  data-s={pill.s}
                  className={`block truncate text-sm font-extrabold ${
                    pill.s === "ok"
                      ? "text-[var(--ok)]"
                      : pill.s === "err" || pill.s === "lost"
                        ? "text-[var(--amber)]"
                        : ""
                  }`}
                >
                  {pill.text.replace("StopWatch ", "")}
                </span>
              </span>
            </button>
          </div>
          <p hidden={viewMode !== "list"} className="flex w-full flex-wrap gap-x-2 font-mono text-xs font-bold text-[var(--dim)]">
            <span>登録{items.length}件</span>
            <span>★{favCount}</span>
            {honmeiCount > 0 && <span className="text-[var(--accent-text)]">本命{honmeiCount}</span>}
            {visitedCount > 0 && <span className="text-[var(--ok)]">見た{visitedCount}</span>}
            {unconfirmedCount > 0 && <span className="text-[var(--amber)]">未確認{unconfirmedCount}</span>}
            {core.stale() && <span className="text-[var(--amber)]">保存してあるデータを表示中</span>}
          </p>
        </header>
      </div>

      {viewMode !== "watch" && viewMode !== "plan" && (
      <div className="sticky top-0 z-30 border-y border-[var(--border)] bg-[var(--bg)]/95 pt-safe backdrop-blur">
        <div className="mx-auto w-full max-w-5xl px-2.5 py-1.5">
          {(viewMode !== "map" || search) && (
          <div className="mb-1.5 flex gap-1.5">
            <label className="relative min-w-0 flex-1">
              <Search
                size={16}
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--dim)]"
              />
              <input
                aria-label="名前・ブース検索"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="名前・ブースで検索"
                className="h-11 w-full rounded-full border border-[var(--border)] bg-[var(--surface)] py-1 pl-8 pr-8 text-base outline-none focus:border-[var(--accent)]"
              />
              {search && (
                <button
                  type="button"
                  aria-label="検索をクリア"
                  onClick={() => setSearch("")}
                  className="absolute right-0.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-[var(--dim)]"
                >
                  <X size={15} />
                </button>
              )}
            </label>
            {viewMode === "list" && (
              <select
                aria-label="並び順"
                title="並び順（基本はお気に入りが上、その中は名前の50音順）"
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as SortMode)}
                className="h-11 w-[118px] shrink-0 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2 text-[13px] font-bold text-[var(--text)]"
              >
                <option value="favName">★上・50音順</option>
                <option value="name">50音順のみ</option>
                <option value="booth">ブース順</option>
                <option value="hall">ホール順</option>
                <option value="time">時間順</option>
              </select>
            )}
            <button
              type="button"
              onClick={openAdd}
              className="flex h-11 shrink-0 items-center gap-0.5 rounded-full bg-[var(--accent)] px-3 text-sm font-bold text-[var(--on-accent)]"
            >
              <Plus size={16} />
              追加
            </button>
          </div>
          )}

          <div className="noscroll -mx-2.5 flex items-center gap-1.5 overflow-x-auto px-2.5 [&>*]:shrink-0">
            <button
              type="button"
              aria-label="お気に入り選択モードを開く"
              onClick={openPick}
              className="flex h-9 min-h-0 items-center gap-1 whitespace-nowrap rounded-full border border-[var(--pink)] bg-[var(--surface)] px-3 text-[13px] font-bold text-[var(--pink)]"
            >
              <Heart size={13} fill="currentColor" />
              推しを選ぶ
            </button>
            {viewMode !== "schedule" && (
              <>
            <DateChip
              active={dateFilter === "all"}
              onClick={() => setDateFilter("all")}
              label="全日"
              ariaLabel="全日を表示"
            />
            {EVENT_DATES.map((d) => (
              <DateChip
                key={d.value}
                active={dateFilter === d.value}
                onClick={() => setDateFilter(d.value)}
                label={`${d.short}（${d.weekday}）`}
                ariaLabel={`${d.label}にいる人だけ表示（日付未定の人も含む）`}
                mono
              />
            ))}
            <DateChip
              active={dateFilter === "undated"}
              onClick={() => setDateFilter("undated")}
              label="未定"
              ariaLabel="出演日が未定の人だけ表示"
            />
              </>
            )}
            <button
              type="button"
              aria-label="お気に入りのみ表示"
              aria-pressed={favOnly}
              onClick={() => setFavOnly((v) => !v)}
              className={`flex h-9 min-h-0 items-center gap-0.5 rounded-full border px-3 text-[13px] font-bold ${
                favOnly
                  ? "border-[var(--gold)] bg-[var(--amber-bg)] text-[var(--gold)]"
                  : "border-[var(--border)] bg-[var(--surface)] text-[var(--dim)]"
              }`}
            >
              <Star size={11} fill={favOnly ? "currentColor" : "none"} />
              のみ
            </button>
            <div
              role="group"
              aria-label="確認状態で絞り込み"
              className="flex overflow-hidden rounded-full border border-[var(--border)] bg-[var(--surface)]"
            >
              {(
                [
                  ["all", "全状態"],
                  ["confirmed", "確認済"],
                  ["unconfirmed", "未確認"],
                ] as [StatusFilter, string][]
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={statusFilter === value}
                  onClick={() => setStatusFilter(value)}
                  className={`h-9 min-h-0 px-3 text-[13px] font-bold ${
                    statusFilter === value
                      ? value === "unconfirmed"
                        ? "bg-[var(--amber-bg)] text-[var(--amber)]"
                        : "bg-[var(--text)] text-[var(--bg)]"
                      : "text-[var(--dim)]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
      )}

      <main className="mx-auto w-full max-w-5xl px-2.5 pb-28">
        {notice && (
          <p
            role="status"
            className="mt-2 rounded-[var(--radius)] bg-[var(--text)] px-3 py-2 text-sm font-bold text-[var(--bg)]"
          >
            {notice}
          </p>
        )}

        {core.trial() && viewMode !== "map" && (
          <p className="mt-2 flex items-center gap-2 rounded-[var(--radius)] bg-[var(--amber-bg)] py-1.5 pl-3 pr-1.5 text-sm font-bold text-[var(--amber)]">
            <span className="flex-1">お試し中です。架空の人を表示しています。</span>
            <button
              type="button"
              onClick={core.endTrial}
              className="h-10 rounded-full bg-[var(--amber)] px-4 font-extrabold text-white"
            >
              終わる
            </button>
          </p>
        )}
        {viewMode === "watch" ? (
          <div className="mx-auto mt-2 max-w-xl">
            <Slot id="watch" />
          </div>
        ) : query.isPending ? (
          <p className="py-16 text-center text-[var(--dim)]">読み込み中…</p>
        ) : query.error ? (
          <div className="py-16 text-center">
            <p className="font-bold">データを読み込めませんでした</p>
            <button
              type="button"
              onClick={() => query.refetch()}
              className="mt-3 rounded-full bg-[var(--accent)] px-5 py-2 font-bold text-[var(--on-accent)]"
            >
              再読み込み
            </button>
          </div>
        ) : items.length === 0 ? (
          <div className="py-16 text-center">
            <p className="text-lg font-bold">まだ登録がありません</p>
            <p className="mt-2 text-sm text-[var(--dim)]">
              「追加」から登録できます。
            </p>
            <button
              type="button"
              onClick={openAdd}
              className="mt-4 rounded-full bg-[var(--accent)] px-5 py-2 font-bold text-[var(--on-accent)]"
            >
              最初の1件を追加
            </button>
          </div>
        ) : viewMode !== "plan" &&
          !(viewMode === "map" && (core.trial() || core.placing())) &&
          (viewMode === "schedule" ? scheduleSource.length : filtered.length) === 0 ? (
          <div className="py-16 text-center">
            <p className="text-lg font-bold">条件に合う登録がありません</p>
            <button
              type="button"
              onClick={clearFilters}
              className="mt-4 rounded-full border border-[var(--border)] bg-[var(--surface)] px-5 py-2 font-bold"
            >
              フィルタを解除
            </button>
          </div>
        ) : (
          <>
            <p className="mt-1.5 font-mono text-[11px] leading-none text-[var(--dim)]">
              {viewMode === "plan"
                ? items.filter((i) => favLevelOf(i) >= 1).length
                : viewMode === "schedule"
                  ? scheduleSource.length
                  : filtered.length}
              {viewMode === "plan" ? "人のお気に入りで作戦中 / 全" : "件 / 全"}
              {items.length}件
              {viewMode !== "plan" && hasFilter && dateFilter === "all"
                ? "（絞り込み中）"
                : ""}
              {viewMode !== "schedule" &&
              viewMode !== "plan" &&
              dateFilter !== "all" &&
              dateFilter !== "undated"
                ? `・${EVENT_DATES.find((d) => d.value === dateFilter)?.short ?? dateLabel(dateFilter)}にいる人（日付未定含む）`
                : viewMode !== "schedule" &&
                    viewMode !== "plan" &&
                    dateFilter === "undated"
                  ? "・出演日未定の人"
                  : ""}
              {viewMode === "list" ? "・行をタップで詳細" : ""}
            </p>
            {viewMode === "plan" ? (
              <PlanView
                items={items}
                onToggleVisited={(item) =>
                  setVisited.mutate({ item, visited: item.visitedAt == null })
                }
                onOpenPick={openPick}
                onGoList={() => openView("list")}
                onGoMap={() => openView("map")}
              />
            ) : viewMode === "schedule" ? (
              <ScheduleView
                items={scheduleSource}
                allItems={items}
                onToggleVisited={(item) =>
                  setVisited.mutate({ item, visited: item.visitedAt == null })
                }
                onSetLevel={(item, level) => setLevel.mutate({ item, level })}
                onEdit={openEdit}
                onDelete={setDeleteTarget}
              />
            ) : viewMode === "map" ? (
              <MapTab
                items={filtered}
                placedGroups={placedGroups}
                unplacedGroups={unplacedGroups}
                selectedBoothKey={selectedBoothKey}
                dateFilter={dateFilter}
                onSelect={setSelectedBoothKey}
                onToggleVisited={(item) =>
                  setVisited.mutate({ item, visited: item.visitedAt == null })
                }
                onSetLevel={(item, level) => setLevel.mutate({ item, level })}
                onEdit={openEdit}
                onDelete={setDeleteTarget}
              />
            ) : (
              <>
            {/* One flat list: no date headings, dividers, or gaps.
                Date only narrows who is shown via the chips above. */}
            <div className="mt-1.5 divide-y divide-[var(--border)] overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)]">
              {filtered.map((item) => (
                <AppearanceRow
                  key={item.id}
                  item={item}
                  onToggleVisited={() =>
                    setVisited.mutate({ item, visited: item.visitedAt == null })
                  }
                  onSetLevel={(level) => setLevel.mutate({ item, level })}
                  onEdit={() => openEdit(item)}
                  onDelete={() => setDeleteTarget(item)}
                />
              ))}
            </div>
            <p className="mt-4 text-center text-[11px] leading-relaxed text-[var(--dim)]">
              日付を選ぶと、その日にいる人（日付未定の人を含む）だけに絞ります。未発表の時間は推測せず「時間未発表」と表示。データはあゆみんが集めたものです。
            </p>
              </>
            )}
          </>
        )}
      </main>

      <nav
        aria-label="画面の切り替え"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--border)] bg-[var(--surface)] pb-safe"
      >
        <div className="mx-auto grid max-w-xl grid-cols-5">
          {VIEWS.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              data-t={id}
              aria-current={viewMode === id ? "page" : undefined}
              onClick={() => openView(id)}
              className={`flex h-16 min-w-0 flex-col items-center justify-center gap-0.5 text-[11px] font-bold ${
                viewMode === id ? "text-[var(--accent-text)]" : "text-[var(--dim)]"
              }`}
            >
              <span
                className={`flex h-7 w-12 items-center justify-center rounded-full ${
                  viewMode === id ? "bg-[var(--accent-soft)]" : ""
                }`}
              >
                <Icon size={21} aria-hidden="true" />
              </span>
              {label}
            </button>
          ))}
        </div>
      </nav>

      {pickOpen && (
        <PickMode
          sourceItems={filtered}
          allItems={items}
          notice={notice}
          onSetLevel={(item, level) => setLevel.mutate({ item, level })}
          onClose={(to) => {
            setPickOpen(false);
            if (to) setViewMode(to);
          }}
        />
      )}

      {formOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end bg-black/55 sm:items-center sm:justify-center"
          role="dialog"
          aria-modal="true"
          aria-label={editingId == null ? "出演を追加" : "出演を編集"}
        >
          <form
            onSubmit={submitForm}
            className="max-h-[94dvh] w-full overflow-y-auto rounded-t-3xl bg-[var(--surface)] px-5 pb-safe pt-4 sm:max-w-lg sm:rounded-3xl sm:pb-5"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-extrabold">
                {editingId == null ? "出演を追加" : "出演を編集"}
              </h2>
              <button
                type="button"
                aria-label="閉じる"
                onClick={() => setFormOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--surface2)]"
              >
                <X size={18} />
              </button>
            </div>

            <div className="mt-4 grid gap-3.5">
              <Field label="名前（出演者未発表なら空欄）">
                <input
                  aria-label="名前"
                  value={form.personName}
                  onChange={(e) => setForm({ ...form, personName: e.target.value })}
                  placeholder="例：橘香恋"
                  className={inputClass}
                />
              </Field>
              <Field label="ブース名・場所名 *">
                <input
                  aria-label="ブース名・場所名"
                  value={form.boothName}
                  onChange={(e) => setForm({ ...form, boothName: e.target.value })}
                  placeholder="例：ZENEW／メインステージ"
                  className={inputClass}
                />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="ホール">
                  <input
                    aria-label="ホール"
                    value={form.hall}
                    onChange={(e) => setForm({ ...form, hall: e.target.value })}
                    placeholder="例：北ホール9／イベントホール"
                    className={inputClass}
                  />
                </Field>
                <Field label="ブース番号">
                  <input
                    aria-label="ブース番号"
                    value={form.boothNumber}
                    onChange={(e) => setForm({ ...form, boothNumber: e.target.value })}
                    placeholder="例：904"
                    inputMode="numeric"
                    className={`${inputClass} font-mono`}
                  />
                </Field>
              </div>
              <Field label="出演日">
                <select
                  aria-label="出演日"
                  value={form.eventDate}
                  onChange={(e) => setForm({ ...form, eventDate: e.target.value })}
                  className={inputClass}
                >
                  <option value="">未定</option>
                  {EVENT_DATES.map((d) => (
                    <option key={d.value} value={d.value}>
                      {d.label}
                    </option>
                  ))}
                  {form.eventDate &&
                    !EVENT_DATES.some((d) => d.value === form.eventDate) && (
                      <option value={form.eventDate}>{dateLabel(form.eventDate)}</option>
                    )}
                </select>
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="登場・開始時刻">
                  <input
                    type="time"
                    aria-label="登場・開始時刻"
                    value={form.startTime}
                    onChange={(e) => setForm({ ...form, startTime: e.target.value })}
                    className={`${inputClass} font-mono`}
                  />
                </Field>
                <Field label="終了時刻">
                  <input
                    type="time"
                    aria-label="終了時刻"
                    value={form.endTime}
                    onChange={(e) => setForm({ ...form, endTime: e.target.value })}
                    className={`${inputClass} font-mono`}
                  />
                </Field>
              </div>
              <p className="-mt-1.5 text-xs text-[var(--dim)]">
                時刻が未発表のときは空欄のままにすると「時間未発表」で表示されます。
              </p>
              <Field label="イベント名（ステージ名など）">
                <input
                  aria-label="イベント名"
                  value={form.eventTitle}
                  onChange={(e) => setForm({ ...form, eventTitle: e.target.value })}
                  placeholder="例：トークショー"
                  className={inputClass}
                />
              </Field>
              <Field label="出典URL">
                <input
                  aria-label="出典URL"
                  value={form.sourceUrl}
                  onChange={(e) => setForm({ ...form, sourceUrl: e.target.value })}
                  placeholder="https://…"
                  inputMode="url"
                  className={inputClass}
                />
              </Field>
              <Field label="メモ">
                <textarea
                  aria-label="メモ"
                  value={form.note}
                  onChange={(e) => setForm({ ...form, note: e.target.value })}
                  placeholder="例：ブース番号未確認、撮影会あり"
                  rows={2}
                  className={`${inputClass} resize-none`}
                />
              </Field>

              <div className="flex flex-wrap items-center gap-2">
                <div
                  role="group"
                  aria-label="確認状態"
                  className="flex overflow-hidden rounded-full border border-[var(--border)]"
                >
                  {(
                    [
                      ["confirmed", "確認済み"],
                      ["unconfirmed", "未確認"],
                    ] as [Status, string][]
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={form.status === value}
                      onClick={() => setForm({ ...form, status: value })}
                      className={`px-4 py-2 text-sm font-bold ${
                        form.status === value
                          ? value === "confirmed"
                            ? "bg-[var(--ok-bg)] text-[var(--ok)]"
                            : "bg-[var(--amber-bg)] text-[var(--amber)]"
                          : "text-[var(--dim)]"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div
                  role="group"
                  aria-label="お気に入りレベル"
                  className="flex overflow-hidden rounded-full border border-[var(--border)]"
                >
                  {FAV_LEVELS.map((meta) => (
                    <button
                      key={meta.level}
                      type="button"
                      aria-pressed={form.favoriteLevel === meta.level}
                      aria-label={`お気に入りレベル${meta.level}（${meta.label}）`}
                      onClick={() => setForm({ ...form, favoriteLevel: meta.level })}
                      className="flex items-center gap-1 px-3 py-2 text-sm font-bold"
                      style={
                        form.favoriteLevel === meta.level
                          ? { backgroundColor: meta.color, color: "#fff" }
                          : { color: "var(--dim)" }
                      }
                    >
                      <span
                        aria-hidden="true"
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: meta.color }}
                      />
                      {meta.label}
                    </button>
                  ))}
                </div>
              </div>

              {formError && (
                <p role="alert" className="text-sm font-bold text-[var(--accent-text)]">
                  {formError}
                </p>
              )}

              <div className="flex gap-2 pb-2">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="rounded-full border border-[var(--border)] px-5 py-2.5 font-bold"
                >
                  キャンセル
                </button>
                <button
                  type="submit"
                  disabled={save.isPending}
                  className="flex-1 rounded-full bg-[var(--accent)] py-2.5 font-bold text-[var(--on-accent)] disabled:opacity-50"
                >
                  {save.isPending ? "保存中…" : editingId == null ? "追加する" : "更新する"}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-end bg-black/55 sm:items-center sm:justify-center"
          role="alertdialog"
          aria-modal="true"
          aria-label="削除の確認"
        >
          <div className="w-full rounded-t-3xl bg-[var(--surface)] px-5 pb-safe pt-5 sm:max-w-sm sm:rounded-3xl sm:pb-5">
            <h2 className="text-lg font-extrabold">削除しますか？</h2>
            <p className="mt-2 text-sm text-[var(--dim)]">
              {personLabel(deleteTarget)}（{deleteTarget.boothName}）の登録を削除します。元に戻せません。
            </p>
            <div className="mt-5 flex gap-2 pb-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="flex-1 rounded-full border border-[var(--border)] py-2.5 font-bold"
              >
                キャンセル
              </button>
              <button
                type="button"
                disabled={remove.isPending}
                onClick={() => remove.mutate(deleteTarget)}
                className="flex-1 rounded-full bg-[var(--accent)] py-2.5 font-bold text-[var(--on-accent)] disabled:opacity-50"
              >
                {remove.isPending ? "削除中…" : "削除する"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const inputClass =
  "w-full rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-3.5 py-2.5 text-base outline-none focus:border-[var(--accent)]";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-bold text-[var(--dim)]">{label}</span>
      {children}
    </label>
  );
}

function DateChip({
  active,
  onClick,
  label,
  ariaLabel,
  mono = false,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  ariaLabel?: string;
  mono?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={ariaLabel}
      aria-pressed={active}
      onClick={onClick}
      className={`h-9 min-h-0 whitespace-nowrap rounded-full border px-3 text-[13px] font-bold ${mono ? "font-mono" : ""} ${
        active
          ? "border-transparent bg-[var(--accent)] text-[var(--on-accent)]"
          : "border-[var(--border)] bg-[var(--surface)] text-[var(--dim)]"
      }`}
    >
      {label}
    </button>
  );
}


// --- タップ時の小さいポップアップ -------------------------------------
// Tapping a schedule block / map beacon used to expand a big card in
// the page flow, which scrolled and shifted the whole screen (user,
// 2026-12-17: 目にだるい). Now the tap shows only this narrow fixed
// card at the bottom of the screen — name, slot, how soon, booth/hall
// and nothing else — so the page behind it never moves. Tapping
// another block/beacon swaps the card's contents in place; the small
// 詳しく entry opens the full detail (level/edit/delete) as a sheet.
function compactSlot(item: Item): string {
  const known = EVENT_DATES.find((d) => d.value === item.eventDate);
  const date = item.eventDate
    ? (known?.short ?? dateLabel(item.eventDate))
    : "日付未定";
  const time = item.startTime
    ? `${item.startTime}${item.endTime ? `–${item.endTime}` : "〜"}`
    : "時間未発表";
  return `${date} ${time}`;
}

function TapPopup({
  item,
  place,
  timingLabel,
  extraCount = 0,
  dummy = false,
  onClose,
  onOpenDetail,
}: {
  item: Item;
  // Booth/hall line, e.g. "ZENEW · 北ホール9 ブース904".
  place: string;
  // あと何分 wording; null while the slot is unannounced (the slot
  // line already says 時間未発表, so no duplicate pill).
  timingLabel: string | null;
  extraCount?: number;
  dummy?: boolean;
  onClose: () => void;
  onOpenDetail: () => void;
}) {
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const level = favLevelOf(item);
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-16 z-40">
      <div className="pb-safe">
        <div className="flex justify-center px-3 pb-3">
          <div
            role="dialog"
            aria-label={`${personLabel(item)}の詳細ポップアップ`}
            className="tap-popup-in pointer-events-auto w-[300px] max-w-[calc(100vw-24px)] rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 shadow-[0_10px_32px_rgba(0,0,0,0.28)]"
          >
            <div className="flex items-start gap-1">
              <p className="min-w-0 flex-1 truncate text-[15px] font-extrabold leading-tight">
                {level >= 1 && (
                  <Star
                    size={13}
                    fill="currentColor"
                    aria-hidden="true"
                    className="mr-0.5 inline -translate-y-px"
                    style={{ color: favMeta(level).color }}
                  />
                )}
                {personLabel(item)}
                {extraCount > 0 && (
                  <span className="ml-1 text-[11px] font-bold text-[var(--dim)]">
                    他{extraCount}人
                  </span>
                )}
              </p>
              <button
                type="button"
                aria-label="ポップアップを閉じる"
                onClick={onClose}
                className="-mr-1 -mt-1 flex h-7 min-h-0 w-7 shrink-0 items-center justify-center rounded-full text-[var(--dim)]"
              >
                <X size={15} />
              </button>
            </div>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
              <span className="font-mono text-[13px] font-extrabold leading-tight">
                {compactSlot(item)}
              </span>
              {timingLabel && (
                <span className="rounded-full bg-[var(--accent-soft)] px-1.5 py-px text-[11px] font-extrabold leading-tight text-[var(--accent-text)]">
                  {timingLabel}
                </span>
              )}
              {item.status === "unconfirmed" && (
                <span className="rounded-full bg-[var(--amber-bg)] px-1.5 py-px text-[10px] font-extrabold leading-tight text-[var(--amber)]">
                  未確認
                </span>
              )}
              {dummy && (
                <span className="rounded-full bg-[var(--amber)] px-1.5 py-px text-[10px] font-extrabold leading-tight text-white">
                  ダミー時間
                </span>
              )}
            </p>
            <p className="mt-0.5 truncate text-xs font-bold leading-tight text-[var(--dim)]">
              {place}
            </p>
            <div className="mt-1 flex justify-end">
              <button
                type="button"
                aria-label={`${personLabel(item)}の詳しい詳細を開く`}
                onClick={onOpenDetail}
                className="flex h-9 min-h-0 items-center gap-0.5 rounded-full bg-[var(--surface2)] px-3 text-[13px] font-extrabold text-[var(--text)]"
              >
                詳しく
                <ChevronRight size={12} aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// The full detail behind the popup's 詳しく entry: a sheet over the
// page (level picker, note, source, edit/delete), so opening it also
// never scrolls or shifts the schedule/map underneath.
function DetailSheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div
      className="fixed inset-0 z-50 flex items-end bg-black/45 sm:items-center sm:justify-center"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="max-h-[88dvh] w-full overflow-y-auto rounded-t-3xl bg-[var(--bg)] px-3 pb-safe pt-2.5 sm:max-w-md sm:rounded-3xl sm:pb-3">
        <div className="flex items-center gap-2 px-1 pb-2">
          <h3 className="min-w-0 flex-1 truncate text-base font-extrabold">{title}</h3>
          <button
            type="button"
            aria-label="詳しい詳細を閉じる"
            onClick={onClose}
            className="flex h-8 min-h-0 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--surface)] text-[var(--dim)]"
          >
            <X size={16} />
          </button>
        </div>
        <div className="grid gap-2.5 pb-2">{children}</div>
      </div>
    </div>
  );
}

// --- スケジュール（エリア→ホール列タイムテーブル） -------------------
// Official event-information pages per day (checked 2026-12-17; see
// DATA-PLAN.md). The frame follows last year's official timetable
// (https://www.tokyoautosalon.jp/2026/event/day2/index.html): a time
// ruler on the left, columns grouped by hall name the way the venue
// map divides them (西ホール1〜3 / 中ホール4〜6 / 東ホール7〜8 /
// 北ホール9〜11 / イベントホール), each hall-name column subdivided
// by hall number into thin lanes (about a quarter of the old column
// width, per the user 2026-12-17), scrolled sideways, built even
// before any time is announced.
// Only rows with an announced
// date AND start time for the selected day are placed in the frame.
// Everyone else for that day (time unannounced, or a time with no
// date) is listed separately below as unannounced — never slotted in
// by guesswork. Favorites are always listed by name in the first row
// above the frame, glowing while their event is ongoing or starts
// within the hour of the reference moment.
const OFFICIAL_EVENT_URLS: Record<string, string> = {
  "2027-01-15": "https://www.tokyoautosalon.jp/2027/event/day1/",
  "2027-01-16": "https://www.tokyoautosalon.jp/2027/event/day2/",
  "2027-01-17": "https://www.tokyoautosalon.jp/2027/event/day3/",
};

function timeToMinutes(value: string): number {
  const [h = 0, m = 0] = value.split(":").map(Number);
  return h * 60 + m;
}

// Area grouping from last year's venue map (user-supplied reference,
// 2026-12-17): the big divisions are 西 / 中 / 東 (plus 北 and the
// event hall), and inside each area the halls are split small by
// number. Column order follows the areas west to east, then north,
// then the event hall.
const SCHEDULE_AREAS: {
  key: string;
  label: string;
  range: string;
  halls: number[];
  color: string;
}[] = [
  { key: "west", label: "西ホール", range: "1〜3", halls: [1, 2, 3], color: "#c25e5e" },
  { key: "center", label: "中ホール", range: "4〜6", halls: [4, 5, 6], color: "#5d9464" },
  { key: "east", label: "東ホール", range: "7〜8", halls: [7, 8], color: "#5b7fb8" },
  { key: "north", label: "北ホール", range: "9〜11", halls: [9, 10, 11], color: "#c08a2d" },
  { key: "event", label: "イベントホール", range: "メインステージ", halls: [], color: "#b85c72" },
];

function scheduleAreaOf(hallNumber: number) {
  return SCHEDULE_AREAS.find((area) => area.halls.includes(hallNumber)) ?? null;
}

interface ScheduleHall {
  key: string;
  label: string;
  // Small subdivision label inside the area band: the hall number,
  // or メインステージ for the event hall.
  shortLabel: string;
  areaKey: string;
  order: number;
  timed: Item[];
  unannounced: Item[];
}

function scheduleHallOf(
  item: Item,
): { key: string; label: string; shortLabel: string; areaKey: string; order: number } {
  const hallNumber = resolveHallNumber(item);
  const venue = resolveVenue(item, hallNumber);
  if (venue === "mainStage") {
    return {
      key: "stage",
      label: "イベントホール（メインステージ）",
      shortLabel: "メインステージ",
      areaKey: "event",
      order: 90,
    };
  }
  if (hallNumber != null) {
    const area = scheduleAreaOf(hallNumber);
    return {
      key: `hall${hallNumber}`,
      label: area ? `${area.label}${hallNumber}` : `ホール${hallNumber}`,
      shortLabel: String(hallNumber),
      areaKey: area?.key ?? "other",
      order: hallNumber,
    };
  }
  if (item.hall)
    return {
      key: `place-${item.hall}`,
      label: item.hall,
      shortLabel: item.hall,
      areaKey: "other",
      order: 95,
    };
  return {
    key: "unknown",
    label: "ホール未確認",
    shortLabel: "未確認",
    areaKey: "other",
    order: 99,
  };
}

function ScheduleView({
  items,
  allItems,
  onToggleVisited,
  onSetLevel,
  onEdit,
  onDelete,
}: {
  items: Item[];
  // The favorites row is always listed, so it reads from every
  // registration rather than the search/status-filtered set.
  allItems: Item[];
  onToggleVisited: (item: Item) => void;
  onSetLevel: (item: Item, level: FavLevel) => void;
  onEdit: (item: Item) => void;
  onDelete: (item: Item) => void;
}) {
  const today = todayKey();
  const [day, setDay] = useState<string>(() =>
    EVENT_DATES.some((d) => d.value === today) ? today : "2027-01-16",
  );
  const [popupId, setPopupId] = useState<number | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);

  // Reference moment for the glow / now-line, linked to a slider the
  // same way the map's baseline works: live now on the day itself,
  // otherwise the selected day at a chosen baseline time so the
  // approaching-event glow can be previewed before the event.
  const [baselineMinutes, setBaselineMinutes] = useState(600); // 10:00
  const [overrideLive, setOverrideLive] = useState(false);
  const live = day === today && !overrideLive;
  const baselineLabel = `${String(Math.floor(baselineMinutes / 60)).padStart(2, "0")}:${String(
    baselineMinutes % 60,
  ).padStart(2, "0")}`;
  const reference = live ? now : new Date(`${day}T${baselineLabel}:00`);
  const referenceMinutes = live
    ? now.getHours() * 60 + now.getMinutes()
    : baselineMinutes;
  const referenceLabel = live
    ? `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}（現在時刻）`
    : `${baselineLabel} 時点`;

  const timed = items
    .filter((item) => item.eventDate === day && item.startTime != null)
    .sort(
      (a, b) =>
        timeToMinutes(a.startTime ?? "99:99") - timeToMinutes(b.startTime ?? "99:99") ||
        favLevelOf(b) - favLevelOf(a) ||
        comparePersonNames(a, b),
    );
  // For this day but not placeable on the timeline: time unannounced,
  // or a start time whose date is unannounced. Rows dated another day
  // are simply not here that day and stay out entirely.
  const unannounced = items
    .filter(
      (item) =>
        (item.eventDate === day || item.eventDate == null) &&
        !(item.eventDate === day && item.startTime != null),
    )
    .sort((a, b) => favLevelOf(b) - favLevelOf(a) || comparePersonNames(a, b));

  const halls = new Map<string, ScheduleHall>();
  const hallFor = (item: Item): ScheduleHall => {
    const meta = scheduleHallOf(item);
    const existing = halls.get(meta.key);
    if (existing) return existing;
    const created: ScheduleHall = { ...meta, timed: [], unannounced: [] };
    halls.set(meta.key, created);
    return created;
  };
  for (const item of timed) hallFor(item).timed.push(item);
  for (const item of unannounced) hallFor(item).unannounced.push(item);

  // The frame is always there, modelled on last year's official
  // timetable (time ruler on the left, scrolled sideways): columns
  // are grouped by hall name — 西1〜3 / 中4〜6 / 東7〜8 / 北9〜11 /
  // イベントホール — with the hall-number subdivisions inside each
  // group kept thin, whether or not any appearance time has been
  // announced yet. Extra columns (another
  // named place, hall unconfirmed) only appear when data needs them,
  // grouped as その他 at the end.
  const frameColumns: ScheduleHall[] = SCHEDULE_AREAS.flatMap((area) =>
    area.key === "event"
      ? [
          {
            key: "stage",
            label: "イベントホール（メインステージ）",
            shortLabel: "メインステージ",
            areaKey: "event",
            order: 90,
            timed: [] as Item[],
            unannounced: [] as Item[],
          },
        ]
      : area.halls.map((hallNumber) => ({
          key: `hall${hallNumber}`,
          label: `${area.label}${hallNumber}`,
          shortLabel: String(hallNumber),
          areaKey: area.key,
          order: hallNumber,
          timed: [] as Item[],
          unannounced: [] as Item[],
        })),
  );
  for (const column of frameColumns) {
    const found = halls.get(column.key);
    if (found) {
      column.timed = found.timed;
      column.unannounced = found.unannounced;
      halls.delete(column.key);
    }
  }
  const columns = [...frameColumns, ...[...halls.values()].sort((a, b) => a.order - b.order)];
  const unannouncedHalls = columns.filter((hall) => hall.unannounced.length > 0);

  // Favorites first row: every favorite who is here this day (dated
  // this day, or undated = presumably every day), listed by name
  // whether or not a time is announced. A name glows while its event
  // is ongoing or starts within the hour, relative to the reference
  // moment above. One chip per person+booth, preferring the row that
  // carries this day's announced time.
  const favoriteByKey = new Map<string, Item>();
  for (const item of allItems) {
    if (favLevelOf(item) < 1) continue;
    if (item.eventDate != null && item.eventDate !== day) continue;
    const key = `${item.personName ?? ""}|${item.boothName}`;
    const score = (row: Item) =>
      (row.eventDate === day && row.startTime ? 4 : row.eventDate === day ? 2 : row.startTime ? 1 : 0) +
      favLevelOf(row) / 10;
    const existing = favoriteByKey.get(key);
    if (!existing || score(item) > score(existing)) favoriteByKey.set(key, item);
  }
  const glowRank = (item: Item): number => {
    const tier = itemUrgency(item, reference).tier;
    return tier === "ongoing"
      ? 0
      : tier === "soon30"
        ? 1
        : tier === "soon60"
          ? 2
          : tier === "later"
            ? 3
            : tier === "unknown"
              ? 4
              : 5;
  };
  const favorites = [...favoriteByKey.values()].sort(
    (a, b) =>
      glowRank(a) - glowRank(b) ||
      favLevelOf(b) - favLevelOf(a) ||
      (a.startTime ?? "99:99").localeCompare(b.startTime ?? "99:99") ||
      comparePersonNames(a, b),
  );
  const glowingCount = favorites.filter((item) => glowRank(item) <= 2).length;

  // Shared time axis across halls so blocks line up hall to hall.
  // Venue hours 9:00-19:00 (17th closes 18:00), widened if an
  // announced slot falls outside them.
  let axisStart = 9 * 60;
  let axisEnd = (day === "2027-01-17" ? 18 : 19) * 60;
  for (const item of timed) {
    if (item.startTime) {
      axisStart = Math.min(axisStart, Math.floor(timeToMinutes(item.startTime) / 60) * 60);
      axisEnd = Math.max(axisEnd, Math.ceil((timeToMinutes(item.startTime) + 60) / 60) * 60);
    }
    if (item.endTime) {
      axisEnd = Math.max(axisEnd, Math.ceil(timeToMinutes(item.endTime) / 60) * 60);
    }
  }
  const pxPerHour = 72;
  const trackHeight = ((axisEnd - axisStart) / 60) * pxPerHour;
  const hours: number[] = [];
  for (let h = axisStart / 60; h <= axisEnd / 60; h += 1) hours.push(h);
  const showReferenceLine =
    referenceMinutes >= axisStart && referenceMinutes <= axisEnd;
  const officialUrl = OFFICIAL_EVENT_URLS[day] ?? "https://www.tokyoautosalon.jp/2027/";
  const dayShort = EVENT_DATES.find((d) => d.value === day)?.short ?? dateLabel(day);

  // Lane-pack overlapping slots side by side inside their hall-number
  // subdivision. The subdivisions are thin — about a quarter of the
  // old 172px hall column (user, 2026-12-17) — so a whole hall-name
  // group （西ホール1〜3 etc.) is roughly one old column wide and all
  // five groups are a short sideways scroll. The event hall has no
  // number subdivision, so it keeps a full hall-name width and its
  // blocks stay readable horizontally; other named places get two
  // subdivision widths. A busy subdivision widens by whole lanes
  // instead of squeezing blocks below one lane each.
  const TIME_COL_W = 54;
  const SUBDIV_W = 44; // ≈ 172 / 4
  const placedColumns = columns.map((column) => {
    const laneEnds: number[] = [];
    const placed = column.timed.map((item) => {
      const start = timeToMinutes(item.startTime ?? "00:00");
      const end = Math.max(
        start + 55,
        item.endTime ? timeToMinutes(item.endTime) : start + 55,
      );
      let lane = laneEnds.findIndex((laneEnd) => laneEnd <= start);
      if (lane < 0) {
        lane = laneEnds.length;
        laneEnds.push(end);
      } else {
        laneEnds[lane] = end;
      }
      return { item, start, end, lane };
    });
    const laneCount = Math.max(1, laneEnds.length);
    const baseWidth =
      column.key === "stage"
        ? SUBDIV_W * 3
        : column.areaKey === "other"
          ? SUBDIV_W * 2
          : SUBDIV_W;
    return {
      column,
      placed,
      laneCount,
      width: Math.max(baseWidth, laneCount * SUBDIV_W),
      // Thin numbered lanes render compact blocks (start time + name
      // wrapped); the wider stage/other columns keep the full block.
      compact: column.areaKey !== "event" && column.areaKey !== "other",
    };
  });
  const gridWidth =
    TIME_COL_W + placedColumns.reduce((sum, entry) => sum + entry.width, 0);

  // Area bands for the two-tier header: consecutive columns sharing an
  // areaKey form one band （西 / 中 / 東 / 北 / イベントホール / その他）,
  // spanning exactly its small numbered columns below.
  const areaBands: {
    key: string;
    label: string;
    range: string;
    color: string;
    width: number;
    timedCount: number;
    unannouncedCount: number;
  }[] = [];
  for (const { column, width } of placedColumns) {
    const area = SCHEDULE_AREAS.find((a) => a.key === column.areaKey);
    const last = areaBands[areaBands.length - 1];
    if (last && last.key === column.areaKey) {
      last.width += width;
      last.timedCount += column.timed.length;
      last.unannouncedCount += column.unannounced.length;
    } else {
      areaBands.push({
        key: column.areaKey,
        label: area?.label ?? "その他",
        range: area?.range ?? "",
        color: area?.color ?? "#8a7f72",
        width,
        timedCount: column.timed.length,
        unannouncedCount: column.unannounced.length,
      });
    }
  }
  const areaColorOf = (areaKey: string) =>
    SCHEDULE_AREAS.find((a) => a.key === areaKey)?.color ?? "#8a7f72";
  const isAreaStart = (index: number) =>
    index === 0 || placedColumns[index - 1]?.column.areaKey !== placedColumns[index]?.column.areaKey;

  // Tap detail is the small fixed popup (TapPopup), never an in-flow
  // card: opening/closing/swapping it must not scroll or shift the
  // timetable. The full card lives behind its 詳しく entry.
  const popupItem =
    [...items, ...allItems].find((item) => item.id === popupId) ?? null;
  const togglePopup = (item: Item) => {
    setDetailOpen(false);
    setPopupId(popupId === item.id ? null : item.id);
  };
  const closePopup = () => {
    setDetailOpen(false);
    setPopupId(null);
  };

  return (
    <section aria-label="スケジュール" className="mt-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <h2 className="flex items-center gap-1.5 text-lg font-extrabold">
          <CalendarClock size={20} className="text-[var(--accent-text)]" aria-hidden="true" />
          タイムスケジュール
        </h2>
        <div role="group" aria-label="スケジュールの日" className="flex gap-1">
          {EVENT_DATES.map((d) => (
            <DateChip
              key={d.value}
              active={day === d.value}
              onClick={() => setDay(d.value)}
              label={`${d.short}（${d.weekday}）`}
              ariaLabel={`${d.label}のスケジュールを表示`}
              mono
            />
          ))}
        </div>
        <a
          href={officialUrl}
          target="_blank"
          rel="noreferrer"
          className="ml-auto flex items-center gap-1 rounded-full bg-[var(--accent)] px-3 py-1.5 text-xs font-extrabold text-[var(--on-accent)]"
        >
          公式スケジュール（{dayShort} イベント情報）
          <ExternalLink size={13} aria-hidden="true" />
        </a>
      </div>

      {/* お気に入り1行目: always listed by name, glowing while their
          event is ongoing or within the hour of the reference time. */}
      <div className="mt-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2">
        <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
          <span className="flex shrink-0 items-center gap-1 text-xs font-extrabold text-[var(--accent-text)]">
            <Star size={13} fill="currentColor" aria-hidden="true" />
            お気に入り
            <span className="font-mono text-[var(--dim)]">{favorites.length}人</span>
            {glowingCount > 0 && (
              <span className="rounded-full bg-[var(--accent)] px-1.5 py-px text-[10px] font-extrabold text-[var(--on-accent)]">
                近い {glowingCount}人
              </span>
            )}
          </span>
          {favorites.length === 0 ? (
            <span className="whitespace-nowrap text-xs font-bold text-[var(--dim)]">
              {dateLabel(day)}のお気に入りはまだいません（リストで★を付けるとここに名前が並びます）
            </span>
          ) : (
            favorites.map((item) => {
              const level = favLevelOf(item);
              const meta = favMeta(level);
              const urgency = itemUrgency(item, reference);
              const glowing =
                urgency.tier === "ongoing" ||
                urgency.tier === "soon30" ||
                urgency.tier === "soon60";
              const hallLabel =
                scheduleHallOf(item).key === "stage"
                  ? "メインステージ"
                  : scheduleHallOf(item).label;
              const sub =
                item.eventDate === day && item.startTime
                  ? `${item.startTime}${item.endTime ? `–${item.endTime}` : "〜"} ${hallLabel}`
                  : item.startTime
                    ? `${item.startTime}〜・日付未定 ${hallLabel}`
                    : `時間未発表 ${hallLabel}`;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-haspopup="dialog"
                  aria-label={`お気に入り ${personLabel(item)} ${item.boothName} ${sub}${glowing ? ` ${urgency.symbol} ${urgency.label}` : ""}の小さい詳細を${popupId === item.id ? "閉じる" : "ポップアップ表示"}`}
                  onClick={() => togglePopup(item)}
                  className={`shrink-0 rounded-full border-2 px-2.5 py-1 text-left ${
                    glowing ? "fav-glow" : ""
                  }`}
                  style={
                    {
                      borderColor: meta.color,
                      backgroundColor: glowing
                        ? "var(--accent-soft)"
                        : "var(--surface)",
                      "--glow-color": meta.color,
                    } as CSSProperties
                  }
                >
                  <span className="flex items-center gap-1 whitespace-nowrap text-[13px] font-extrabold leading-tight">
                    <Star
                      size={12}
                      style={{ color: meta.color }}
                      fill="currentColor"
                      aria-hidden="true"
                    />
                    {personLabel(item)}
                    {glowing && (
                      <span style={{ color: meta.color }}>
                        {urgency.symbol} {urgency.label}
                      </span>
                    )}
                  </span>
                  <span className="block whitespace-nowrap text-[10px] font-bold leading-tight text-[var(--dim)]">
                    {sub}
                  </span>
                </button>
              );
            })
          )}
        </div>
        <div className="mt-1.5 flex items-center gap-2.5 border-t border-[var(--border)] pt-1.5">
          <span className="shrink-0 text-xs font-bold">
            基準時刻{" "}
            <span className="font-mono font-extrabold">
              {dayShort} {referenceLabel}
            </span>
          </span>
          <span className="font-mono text-[11px] text-[var(--dim)]">8:00</span>
          <input
            type="range"
            aria-label="スケジュールの基準時刻"
            min={480}
            max={1140}
            step={30}
            value={live ? Math.min(1140, Math.max(480, referenceMinutes)) : baselineMinutes}
            onChange={(e) => {
              setBaselineMinutes(Number(e.target.value));
              if (day === today) setOverrideLive(true);
            }}
            className="min-w-0 flex-1 accent-[var(--accent)]"
          />
          <span className="font-mono text-[11px] text-[var(--dim)]">19:00</span>
          {day === today && overrideLive && (
            <button
              type="button"
              onClick={() => setOverrideLive(false)}
              className="shrink-0 rounded-full bg-[var(--accent)] px-2.5 py-1 text-[11px] font-extrabold text-[var(--on-accent)]"
            >
              現在時刻に戻す
            </button>
          )}
        </div>
        <p className="mt-1 text-[11px] leading-relaxed text-[var(--dim)]">
          基準時刻に進行中・1時間以内に始まるお気に入りは名前が光ります（★進行中 ▲30分以内 ●1時間以内）。当日は現在時刻で自動で光ります。
        </p>
      </div>

      <details className="mt-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3">
        <summary className="flex min-h-11 cursor-pointer items-center text-sm font-extrabold">
          時間が決まっている人 {timed.length}件・未発表 {unannounced.length}件（表の見方）
        </summary>
        <p className="pb-3 text-xs leading-relaxed text-[var(--dim)]">
        {dateLabel(day)}に開始時間が発表されている人だけを列に入れています（時間発表{" "}
        <span className="font-mono font-extrabold text-[var(--text)]">{timed.length}件</span>
        ）。列は西ホール・中ホール・東ホール・北ホール・イベントホールのホール名ごとにまとめ、その中をホール番号で細く分けています（ブロックを触ると小さいポップアップが出ます。画面は動きません）。時間未発表の人（
        <span className="font-mono font-extrabold text-[var(--text)]">{unannounced.length}件</span>
        ）は下に分けて表示し、時間は推測で入れていません。← 表は横にスクロールできます →
      </p>
      </details>
      {timed.length === 0 && (
        <p className="mt-1.5 rounded-xl border border-dashed border-[var(--amber-border)] bg-[var(--surface)] px-3 py-2 text-xs font-bold leading-relaxed text-[var(--amber)]">
          {dateLabel(day)}の出番時間はまだ発表されていません。枠だけ先に作ってあるので、発表されたら該当ホールの列にそのまま入ります。
        </p>
      )}

      {/* Hall-name timetable frame, after last year's official page and
          venue map: sticky time ruler on the left, sticky two-tier
          header on top (西/中/東/北/イベントホール band, thin hall-number
          subdivisions under it), scrolled sideways through the groups. */}
      <div
        role="region"
        aria-label="西・中・東・北・イベントホール別タイムスケジュール（横にスクロールできます）"
        tabIndex={0}
        className="mt-2 overflow-auto rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        style={{ maxHeight: "68dvh" }}
      >
        <div style={{ width: gridWidth }}>
          <div className="sticky top-0 z-20 flex bg-[var(--surface2)]">
            <div
              className="sticky left-0 z-30 flex shrink-0 items-center justify-center border-b border-r border-[var(--border)] bg-[var(--surface2)] px-1 py-2 text-center text-[10px] font-extrabold leading-tight text-[var(--dim)]"
              style={{ width: TIME_COL_W }}
            >
              時間＼
              <br />
              ホール名・
              <br />
              番号
            </div>
            <div className="flex shrink-0 flex-col">
              {/* Hall-name group: 西 / 中 / 東 / 北 / イベントホール.
                  The group is only as wide as its thin numbered lanes,
                  so the label stacks over its range/count line. */}
              <div className="flex" aria-hidden="true">
                {areaBands.map((band) => (
                  <div
                    key={band.key}
                    className="flex shrink-0 flex-col items-center justify-center overflow-hidden border-b px-1 py-1.5 text-center"
                    style={{
                      width: band.width,
                      borderLeft: `3px solid ${band.color}`,
                      borderBottomColor: "var(--border)",
                      backgroundColor: `color-mix(in srgb, ${band.color} 22%, var(--surface))`,
                    }}
                  >
                    <span className="max-w-full truncate text-[15px] font-extrabold leading-tight">
                      {band.label}
                    </span>
                    <span className="max-w-full truncate text-[10px] font-bold leading-tight text-[var(--dim)]">
                      {band.range && (
                        <span className="font-mono font-extrabold">{band.range}</span>
                      )}
                      {(band.timedCount > 0 || band.unannouncedCount > 0) && (
                        <>
                          {band.range ? " · " : ""}
                          {band.timedCount > 0 ? `出番${band.timedCount}` : ""}
                          {band.timedCount > 0 && band.unannouncedCount > 0 ? " · " : ""}
                          {band.unannouncedCount > 0 ? `未発表${band.unannouncedCount}` : ""}
                        </>
                      )}
                    </span>
                  </div>
                ))}
              </div>
              {/* Thin subdivision: just the hall number inside its
                  hall-name group (the group band above names the hall),
                  with a tiny count under it. */}
              <div className="flex">
                {placedColumns.map(({ column, width, compact }, index) => (
                  <div
                    key={column.key}
                    title={column.label}
                    className="shrink-0 overflow-hidden border-b border-[var(--border)] px-0.5 py-1 text-center"
                    style={{
                      width,
                      borderLeft: isAreaStart(index)
                        ? `3px solid ${areaColorOf(column.areaKey)}`
                        : "1px solid var(--border)",
                      backgroundColor: `color-mix(in srgb, ${areaColorOf(column.areaKey)} 9%, var(--surface2))`,
                    }}
                  >
                    <span className="flex items-center justify-center leading-tight">
                      {compact ? (
                        <span
                          className="flex h-5 min-w-5 items-center justify-center rounded-full px-1 font-mono text-[12px] font-extrabold text-white"
                          style={{ backgroundColor: areaColorOf(column.areaKey) }}
                        >
                          {column.shortLabel}
                        </span>
                      ) : (
                        <span className="truncate text-[12px] font-extrabold">
                          {column.shortLabel}
                        </span>
                      )}
                    </span>
                    <span className="block truncate text-[9px] font-bold leading-tight text-[var(--dim)]">
                      {compact
                        ? column.timed.length > 0 && column.unannounced.length > 0
                          ? `${column.timed.length}·未${column.unannounced.length}`
                          : column.timed.length > 0
                            ? `出番${column.timed.length}`
                            : column.unannounced.length > 0
                              ? `未${column.unannounced.length}`
                              : "—"
                        : column.timed.length > 0 && column.unannounced.length > 0
                          ? `出番${column.timed.length}件 · 時間未発表${column.unannounced.length}件`
                          : column.timed.length > 0
                            ? `出番${column.timed.length}件`
                            : column.unannounced.length > 0
                              ? `時間未発表${column.unannounced.length}件`
                              : "—"}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="relative flex" style={{ height: trackHeight }}>
            {hours.map((hour) => (
              <div key={hour} aria-hidden="true">
                <div
                  className="absolute border-t border-[var(--border)]"
                  style={{
                    left: TIME_COL_W,
                    right: 0,
                    top: ((hour * 60 - axisStart) / 60) * pxPerHour,
                  }}
                />
                {hour * 60 + 30 < axisEnd && (
                  <div
                    className="absolute border-t border-dashed border-[var(--border)] opacity-60"
                    style={{
                      left: TIME_COL_W,
                      right: 0,
                      top: ((hour * 60 + 30 - axisStart) / 60) * pxPerHour,
                    }}
                  />
                )}
              </div>
            ))}
            {showReferenceLine && (
              <div
                aria-hidden="true"
                className="absolute z-10 border-t-2 border-[#cf3434]"
                style={{
                  left: TIME_COL_W,
                  right: 0,
                  top: ((referenceMinutes - axisStart) / 60) * pxPerHour,
                }}
              />
            )}
            <div
              aria-hidden="true"
              className="sticky left-0 z-10 shrink-0 border-r border-[var(--border)] bg-[var(--surface)]"
              style={{ width: TIME_COL_W }}
            >
              {hours.map((hour) => (
                <div key={hour}>
                  <span
                    className="absolute right-1.5 font-mono text-[11px] font-extrabold text-[var(--dim)]"
                    style={{ top: ((hour * 60 - axisStart) / 60) * pxPerHour + 2 }}
                  >
                    {String(hour).padStart(2, "0")}:00
                  </span>
                  {hour * 60 + 30 < axisEnd && (
                    <span
                      className="absolute right-1.5 font-mono text-[10px] font-bold text-[var(--dim)] opacity-70"
                      style={{ top: ((hour * 60 + 30 - axisStart) / 60) * pxPerHour + 2 }}
                    >
                      30
                    </span>
                  )}
                </div>
              ))}
              {showReferenceLine && (
                <span
                  className="absolute right-1 rounded bg-[#cf3434] px-1 font-mono text-[10px] font-extrabold leading-tight text-white"
                  style={{
                    top: ((referenceMinutes - axisStart) / 60) * pxPerHour - 8,
                  }}
                >
                  {live ? "現在" : "基準"}
                </span>
              )}
            </div>

            {placedColumns.map(({ column, placed, laneCount, width, compact }, index) => (
              <div
                key={column.key}
                aria-label={`${column.label}の列`}
                className="relative shrink-0"
                style={{
                  width,
                  borderLeft: isAreaStart(index)
                    ? `3px solid ${areaColorOf(column.areaKey)}`
                    : "1px solid var(--border)",
                  backgroundColor: `color-mix(in srgb, ${areaColorOf(column.areaKey)} 4%, transparent)`,
                }}
              >
                {placed.map(({ item, start, end, lane }) => {
                  const level = favLevelOf(item);
                  const meta = favMeta(level);
                  const urgency = itemUrgency(item, reference);
                  const glowing =
                    level >= 1 &&
                    (urgency.tier === "ongoing" ||
                      urgency.tier === "soon30" ||
                      urgency.tier === "soon60");
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-haspopup="dialog"
                      aria-label={`${column.label} ${personLabel(item)} ${item.boothName} ${item.startTime}${item.endTime ? `から${item.endTime}` : "から、終了未発表"}${glowing ? ` ${urgency.symbol} ${urgency.label}` : ""}の小さい詳細を${popupId === item.id ? "閉じる" : "ポップアップ表示"}`}
                      onClick={() => togglePopup(item)}
                      className={`absolute overflow-hidden rounded-lg border-2 text-left ${
                        compact ? "px-0.5 py-1" : "px-1.5 py-1"
                      } ${glowing ? "fav-glow" : ""}`}
                      style={
                        {
                          top: ((start - axisStart) / 60) * pxPerHour + 2,
                          height: Math.max(54, ((end - start) / 60) * pxPerHour - 4),
                          left: `calc(${(lane / laneCount) * 100}% + 2px)`,
                          width: `calc(${100 / laneCount}% - 4px)`,
                          borderColor: meta.color,
                          borderStyle:
                            item.status === "unconfirmed" ? "dashed" : "solid",
                          backgroundColor:
                            level >= 1 ? "var(--accent-soft)" : "var(--surface)",
                          zIndex: popupId === item.id ? 15 : 5,
                          "--glow-color": meta.color,
                        } as CSSProperties
                      }
                    >
                      {compact ? (
                        <>
                          {/* Thin numbered lane: start time and the name
                              wrapped to fit; end time, booth and the
                              rest are in the small popup on tap (and in
                              the aria-label). */}
                          <span className="block text-center font-mono text-[10px] font-extrabold leading-tight">
                            {item.startTime}
                            {item.status === "unconfirmed" ? "?" : ""}
                          </span>
                          <span className="block break-all text-center text-[11px] font-extrabold leading-tight">
                            {personLabel(item)}
                            {level >= 1 && (
                              <Star
                                size={10}
                                className="ml-px inline"
                                style={{ color: meta.color }}
                                fill="currentColor"
                                aria-hidden="true"
                              />
                            )}
                            {glowing && (
                              <span style={{ color: meta.color }}>{urgency.symbol}</span>
                            )}
                          </span>
                        </>
                      ) : (
                        <>
                          <span className="block font-mono text-[11px] font-extrabold leading-tight">
                            {item.startTime}
                            {item.endTime ? `–${item.endTime}` : "〜終了未発表"}
                            {item.status === "unconfirmed" ? " · 未確認" : ""}
                          </span>
                          <span className="block truncate text-[13px] font-extrabold leading-tight">
                            {personLabel(item)}
                            {level >= 1 && (
                              <Star
                                size={12}
                                className="ml-0.5 inline"
                                style={{ color: meta.color }}
                                fill="currentColor"
                                aria-hidden="true"
                              />
                            )}
                            {glowing && (
                              <span style={{ color: meta.color }}> {urgency.symbol}</span>
                            )}
                          </span>
                          <span className="block truncate text-[11px] leading-tight text-[var(--dim)]">
                            {item.boothName}
                            {item.boothNumber ? ` · ${item.boothNumber}` : ""}
                            {item.eventTitle ? ` · ${item.eventTitle}` : ""}
                          </span>
                        </>
                      )}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>

      {popupItem && (
        <TapPopup
          item={popupItem}
          place={`${popupItem.boothName} · ${scheduleHallOf(popupItem).label}${
            popupItem.boothNumber ? ` ブース${popupItem.boothNumber}` : ""
          }`}
          timingLabel={
            popupItem.eventDate && popupItem.startTime
              ? timingDetail(popupItem, reference)
              : null
          }
          onClose={closePopup}
          onOpenDetail={() => setDetailOpen(true)}
        />
      )}
      {popupItem && detailOpen && (
        <DetailSheet
          title={`${personLabel(popupItem)}（${popupItem.boothName}）`}
          onClose={() => setDetailOpen(false)}
        >
          <AppearanceCard
            item={popupItem}
            timingLabel={timingText(popupItem, reference)}
            onToggleVisited={() => onToggleVisited(popupItem)}
            onSetLevel={(level) => onSetLevel(popupItem, level)}
            onEdit={() => {
              setDetailOpen(false);
              onEdit(popupItem);
            }}
            onDelete={() => {
              setDetailOpen(false);
              onDelete(popupItem);
            }}
          />
        </DetailSheet>
      )}

      <div className="mt-5">
        <h3 className="flex flex-wrap items-baseline gap-x-2 text-base font-extrabold">
          時間未発表
          <span className="font-mono text-xs font-bold text-[var(--dim)]">
            {unannounced.length}件 · 上の表には入れていません
          </span>
        </h3>
        {unannounced.length === 0 ? (
          <p className="mt-1.5 text-sm font-bold text-[var(--dim)]">
            {dateLabel(day)}分は全員の時間が発表されています。
          </p>
        ) : (
          unannouncedHalls.map((hall, hallIndex) => (
            <div key={hall.key}>
              {(hallIndex === 0 ||
                unannouncedHalls[hallIndex - 1]?.areaKey !== hall.areaKey) && (
                <h4
                  className="mt-4 flex items-baseline gap-1.5 text-sm font-extrabold"
                  style={{ color: areaColorOf(hall.areaKey) }}
                >
                  <span
                    aria-hidden="true"
                    className="inline-block h-3 w-3 shrink-0 translate-y-0.5 rounded-[4px]"
                    style={{ backgroundColor: areaColorOf(hall.areaKey) }}
                  />
                  {SCHEDULE_AREAS.find((a) => a.key === hall.areaKey)?.label ?? "その他"}
                  <span className="font-mono text-[11px] font-bold text-[var(--dim)]">
                    {SCHEDULE_AREAS.find((a) => a.key === hall.areaKey)?.range ?? ""}
                  </span>
                </h4>
              )}
              <div className="mt-2 rounded-[var(--radius)] border border-dashed border-[var(--amber-border)] bg-[var(--surface)] px-3.5 py-3">
              <h5 className="flex flex-wrap items-baseline gap-x-2 font-extrabold">
                {hall.label}
                <span className="font-mono text-xs font-bold text-[var(--dim)]">
                  {hall.unannounced.length}件
                </span>
              </h5>
              <ul className="mt-1.5 divide-y divide-[var(--border)]">
                {hall.unannounced.map((item) => {
                  const level = favLevelOf(item);
                  const chip =
                    item.startTime && item.eventDate == null
                      ? `${item.startTime}〜・日付未定`
                      : item.eventDate === day
                        ? `${dayShort}・時間未発表`
                        : "日付・時間未発表";
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        aria-haspopup="dialog"
                        aria-label={`${personLabel(item)} ${item.boothName} ${chip}の小さい詳細を${popupId === item.id ? "閉じる" : "ポップアップ表示"}`}
                        onClick={() => togglePopup(item)}
                        className="flex w-full items-center gap-2 py-2 text-left"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-extrabold">
                            {personLabel(item)}
                            {level >= 1 && (
                              <Star
                                size={13}
                                className="ml-1 inline"
                                style={{ color: favMeta(level).color }}
                                fill="currentColor"
                                aria-hidden="true"
                              />
                            )}
                          </span>
                          <span className="block break-words text-xs leading-snug text-[var(--dim)]">
                            {item.boothName}
                            {item.boothNumber ? ` · ブース${item.boothNumber}` : ""}
                            {item.eventTitle ? ` · ${item.eventTitle}` : ""}
                          </span>
                        </span>
                        {item.status === "unconfirmed" && (
                          <span className="shrink-0 rounded-full bg-[var(--amber-bg)] px-2 py-0.5 text-[11px] font-extrabold text-[var(--amber)]">
                            未確認
                          </span>
                        )}
                        <span className="shrink-0 rounded-full bg-[var(--amber-bg)] px-2 py-0.5 font-mono text-[11px] font-extrabold text-[var(--amber)]">
                          {chip}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              </div>
            </div>
          ))
        )}
      </div>

      <p className="mt-5 text-center text-xs leading-relaxed text-[var(--dim)]">
        公式の開催イベント情報：
        {EVENT_DATES.map((d, index) => (
          <span key={d.value}>
            {index > 0 ? " · " : " "}
            <a
              href={OFFICIAL_EVENT_URLS[d.value]}
              target="_blank"
              rel="noreferrer"
              className="font-bold text-[var(--accent-text)] underline"
            >
              {d.short}（{d.weekday}）
            </a>
          </span>
        ))}
        {" · 枠の参考："}
        <a
          href="https://www.tokyoautosalon.jp/2026/event/day2/index.html"
          target="_blank"
          rel="noreferrer"
          className="font-bold text-[var(--accent-text)] underline"
        >
          2026年公式スケジュール（2日目）
        </a>
        <br />
        検索・確認状態の絞り込みは表と時間未発表一覧に効きます（お気に入り1行目は常に全員表示）。ダミー時間テストはマップだけの表示で、ここの時間には影響しません。
      </p>
    </section>
  );
}

// --- 作戦（お気に入りの回る順プラン） ---------------------------------
// The day-of command view built from every favorite (search/status
// filters do not apply): timed appearances in start order with
// overlap warnings and the gap to the next one, then everyone whose
// time is unannounced as a hall-by-hall booth tour in walking order
// (西→中→東→北→イベントホール, booth number inside a hall). Each row
// carries the persisted 見た check, so progress survives reloads and
// the agent's imports. Unannounced times are never slotted by guess:
// those favorites stay in the booth tour until a time is announced.
function planPlaceLabel(item: Item): string {
  const hallNumber = resolveHallNumber(item);
  const venue = resolveVenue(item, hallNumber);
  const hall =
    venue === "mainStage"
      ? "イベントホール"
      : hallNumber != null
        ? `ホール${hallNumber}`
        : item.hall;
  const parts = [
    item.boothName,
    hall,
    item.boothNumber ? `ブース${item.boothNumber}` : null,
  ].filter((part): part is string => Boolean(part));
  return [...new Set(parts)].join(" · ");
}

// Assumed end for overlap/gap math when only a start is announced:
// one hour, the same assumption itemUrgency makes. The UI says so.
function planEndMinutes(item: Item): number {
  const start = timeToMinutes(item.startTime ?? "00:00");
  return item.endTime ? timeToMinutes(item.endTime) : start + 60;
}

function PlanRow({
  item,
  lead,
  conflictNames,
  onToggleVisited,
}: {
  item: Item;
  // Time range for timed rows, route number for the booth tour.
  lead: ReactNode;
  conflictNames?: string[];
  onToggleVisited: () => void;
}) {
  const level = favLevelOf(item);
  const visited = item.visitedAt != null;
  return (
    <div
      className={`flex items-center gap-2 px-2.5 py-2 ${visited ? "opacity-55" : ""}`}
    >
      <button
        type="button"
        aria-pressed={visited}
        aria-label={
          visited
            ? `${personLabel(item)}の見たチェックを外す`
            : `${personLabel(item)}を見たことにする`
        }
        onClick={onToggleVisited}
        className={`flex h-10 min-h-0 w-10 shrink-0 items-center justify-center rounded-full border-2 transition-colors ${
          visited
            ? "border-[var(--ok)] bg-[var(--ok)] text-white"
            : "border-[var(--border)] bg-[var(--surface)] text-[var(--dim)]"
        }`}
      >
        <Check size={19} strokeWidth={3} aria-hidden="true" />
      </button>
      <div className="w-[74px] shrink-0">{lead}</div>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 leading-tight">
          <span
            className={`truncate text-[15px] font-extrabold ${
              visited ? "line-through decoration-2" : ""
            }`}
          >
            {level >= 1 && (
              <Star
                size={13}
                fill="currentColor"
                aria-hidden="true"
                className="mr-0.5 inline -translate-y-px"
                style={{ color: favMeta(level).color }}
              />
            )}
            {personLabel(item)}
          </span>
          {level === 3 && (
            <span className="rounded-full bg-[#cf3434] px-1.5 py-px text-[10px] font-extrabold leading-tight text-white">
              本命
            </span>
          )}
          {item.status === "unconfirmed" && (
            <span className="rounded-full bg-[var(--amber-bg)] px-1.5 py-px text-[10px] font-extrabold leading-tight text-[var(--amber)]">
              未確認
            </span>
          )}
          {conflictNames && conflictNames.length > 0 && (
            <span className="flex items-center gap-0.5 rounded-full bg-[var(--amber-bg)] px-1.5 py-px text-[10px] font-extrabold leading-tight text-[var(--amber)]">
              <AlertTriangle size={10} aria-hidden="true" />
              {conflictNames.join("・")}とかぶる
            </span>
          )}
        </p>
        <p className="truncate text-xs font-bold leading-tight text-[var(--dim)]">
          {planPlaceLabel(item)}
          {item.eventTitle ? ` · ${item.eventTitle}` : ""}
        </p>
      </div>
    </div>
  );
}

function PlanView({
  items,
  onToggleVisited,
  onOpenPick,
  onGoList,
  onGoMap,
}: {
  items: Item[];
  onToggleVisited: (item: Item) => void;
  onOpenPick: () => void;
  onGoList: () => void;
  onGoMap: () => void;
}) {
  const today = todayKey();
  const [day, setDay] = useState<string>(() =>
    EVENT_DATES.some((d) => d.value === today) ? today : "2027-01-16",
  );
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);

  const favorites = items.filter((item) => favLevelOf(item) >= 1);
  const honmei = favorites
    .filter((item) => favLevelOf(item) === 3)
    .sort(
      (a, b) =>
        (a.eventDate ?? "9999").localeCompare(b.eventDate ?? "9999") ||
        (a.startTime ?? "99:99").localeCompare(b.startTime ?? "99:99") ||
        comparePersonNames(a, b),
    );
  // Who is here on the selected day: dated that day, plus undated
  // favorites (at their booth every day until a day is announced).
  const dayFavs = favorites.filter(
    (item) => item.eventDate === day || item.eventDate == null,
  );
  const timed = dayFavs
    .filter((item) => item.eventDate === day && item.startTime != null)
    .sort(
      (a, b) =>
        timeToMinutes(a.startTime ?? "99:99") -
          timeToMinutes(b.startTime ?? "99:99") ||
        favLevelOf(b) - favLevelOf(a) ||
        comparePersonNames(a, b),
    );
  const timedIds = new Set(timed.map((item) => item.id));
  const boothTour = dayFavs
    .filter((item) => !timedIds.has(item.id))
    .sort(
      (a, b) =>
        scheduleHallOf(a).order - scheduleHallOf(b).order ||
        (a.boothNumber ?? "").localeCompare(b.boothNumber ?? "", "ja", {
          numeric: true,
        }) ||
        favLevelOf(b) - favLevelOf(a) ||
        comparePersonNames(a, b),
    );
  const routeNumber = new Map(boothTour.map((item, i) => [item.id, i + 1]));

  // Overlaps among the day's timed favorites.
  const conflicts = new Map<number, string[]>();
  for (const a of timed) {
    for (const b of timed) {
      if (a.id >= b.id) continue;
      const overlap =
        timeToMinutes(a.startTime ?? "00:00") < planEndMinutes(b) &&
        timeToMinutes(b.startTime ?? "00:00") < planEndMinutes(a);
      if (!overlap) continue;
      conflicts.set(a.id, [...(conflicts.get(a.id) ?? []), personLabel(b)]);
      conflicts.set(b.id, [...(conflicts.get(b.id) ?? []), personLabel(a)]);
    }
  }

  const seenCount = dayFavs.filter((item) => item.visitedAt != null).length;
  const allSeen = dayFavs.length > 0 && seenCount === dayFavs.length;
  const timeUnannounced = dayFavs.filter(
    (item) => !(item.eventDate === day && item.startTime != null),
  ).length;
  const placeUnknown = dayFavs.filter((item) => {
    const hallNumber = resolveHallNumber(item);
    return hallNumber == null && resolveVenue(item, hallNumber) == null && !item.hall;
  }).length;
  const unconfirmed = dayFavs.filter((item) => item.status === "unconfirmed").length;

  // 次はここ: on the day itself, the ongoing or next timed favorite
  // (unseen first). Before the event the banner carries the 本命 slots.
  const isToday = day === today;
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const nextUp = isToday
    ? (timed.find(
        (item) =>
          item.visitedAt == null &&
          timeToMinutes(item.startTime ?? "99:99") <= nowMinutes &&
          nowMinutes < planEndMinutes(item),
      ) ??
      timed.find(
        (item) =>
          item.visitedAt == null &&
          timeToMinutes(item.startTime ?? "99:99") > nowMinutes,
      ) ??
      timed.find(
        (item) =>
          timeToMinutes(item.startTime ?? "99:99") <= nowMinutes &&
          nowMinutes < planEndMinutes(item),
      ) ??
      timed.find(
        (item) => timeToMinutes(item.startTime ?? "99:99") > nowMinutes,
      ) ??
      null)
    : null;
  const nextUpOngoing =
    nextUp != null &&
    timeToMinutes(nextUp.startTime ?? "99:99") <= nowMinutes &&
    nowMinutes < planEndMinutes(nextUp);

  if (favorites.length === 0) {
    return (
      <div className="mt-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-8 text-center">
        <Target size={28} className="mx-auto text-[var(--accent)]" aria-hidden="true" />
        <p className="mt-2 text-base font-extrabold">作戦はお気に入りから作るよ</p>
        <p className="mx-auto mt-1.5 max-w-sm text-sm leading-relaxed text-[var(--dim)]">
          気になる人に★を付けると、ここに「回る順」と「時間かぶり警告」と
          「見たチェック」が並ぶよ。まずは選択モードでざっくり選ぶのがおすすめ。
        </p>
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          <button
            type="button"
            onClick={onOpenPick}
            className="flex items-center gap-1 rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-extrabold text-[var(--on-accent)]"
          >
            <Heart size={15} fill="currentColor" aria-hidden="true" />
            お気に入り選択を開く
          </button>
          <button
            type="button"
            onClick={onGoList}
            className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-extrabold"
          >
            リストで★を付ける
          </button>
        </div>
      </div>
    );
  }

  const areaGroups = [...SCHEDULE_AREAS.map((area) => area.key), "other"]
    .map((areaKey) => ({
      areaKey,
      label:
        areaKey === "other"
          ? "場所未確認・その他"
          : (SCHEDULE_AREAS.find((area) => area.key === areaKey)?.label ?? areaKey),
      range: SCHEDULE_AREAS.find((area) => area.key === areaKey)?.range ?? "",
      color: SCHEDULE_AREAS.find((area) => area.key === areaKey)?.color ?? "#8a7a6a",
      rows: boothTour.filter((item) => scheduleHallOf(item).areaKey === areaKey),
    }))
    .filter((group) => group.rows.length > 0);

  return (
    <div className="mt-2">
      <div className="flex flex-wrap items-center gap-1">
        {EVENT_DATES.map((d) => (
          <DateChip
            key={d.value}
            active={day === d.value}
            onClick={() => setDay(d.value)}
            label={`${d.short}（${d.weekday}）${d.value === today ? " 今日" : ""}`}
            ariaLabel={`${d.label}の作戦を表示`}
            mono
          />
        ))}
        <span className="ml-auto font-mono text-[11px] font-bold text-[var(--dim)]">
          {countdownText()}
        </span>
      </div>

      {/* Progress for the selected day */}
      <div className="mt-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5">
        <p className="flex flex-wrap items-baseline gap-x-2 leading-tight">
          <span className="text-sm font-extrabold">
            {dateLabel(day)}のお気に入り {dayFavs.length}人
          </span>
          <span className="font-mono text-sm font-extrabold text-[var(--ok)]">
            見た {seenCount}/{dayFavs.length}
          </span>
          {allSeen && (
            <span className="text-sm font-extrabold text-[var(--accent-text)]">
              全員見た！おつかれさま
            </span>
          )}
        </p>
        <div
          role="progressbar"
          aria-label={`${dateLabel(day)}のお気に入りを見た進捗`}
          aria-valuemin={0}
          aria-valuemax={dayFavs.length}
          aria-valuenow={seenCount}
          className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-[var(--surface2)]"
        >
          <div
            className="h-full rounded-full bg-[var(--ok)] transition-[width] duration-300"
            style={{
              width: `${dayFavs.length ? (seenCount / dayFavs.length) * 100 : 0}%`,
            }}
          />
        </div>
        <p className="mt-1.5 flex flex-wrap gap-1">
          {timeUnannounced > 0 && (
            <span className="rounded-full bg-[var(--surface2)] px-2 py-0.5 text-[11px] font-extrabold text-[var(--dim)]">
              時間未発表 {timeUnannounced}人
            </span>
          )}
          {placeUnknown > 0 && (
            <span className="rounded-full bg-[var(--amber-bg)] px-2 py-0.5 text-[11px] font-extrabold text-[var(--amber)]">
              場所未確認 {placeUnknown}人
            </span>
          )}
          {unconfirmed > 0 && (
            <span className="rounded-full bg-[var(--amber-bg)] px-2 py-0.5 text-[11px] font-extrabold text-[var(--amber)]">
              未確認情報 {unconfirmed}件
            </span>
          )}
          {conflicts.size > 0 && (
            <span className="flex items-center gap-0.5 rounded-full bg-[var(--amber-bg)] px-2 py-0.5 text-[11px] font-extrabold text-[var(--amber)]">
              <AlertTriangle size={11} aria-hidden="true" />
              時間かぶり {conflicts.size}件
            </span>
          )}
          {timeUnannounced === 0 && placeUnknown === 0 && unconfirmed === 0 && (
            <span className="rounded-full bg-[var(--ok-bg)] px-2 py-0.5 text-[11px] font-extrabold text-[var(--ok)]">
              情報はそろってる
            </span>
          )}
        </p>
      </div>

      {/* 次はここ / 本命の出番 */}
      {isToday && nextUp ? (
        <div className="mt-2 rounded-[var(--radius)] bg-[var(--accent)] px-3.5 py-3 text-[var(--on-accent)]">
          <p className="flex items-center gap-1.5 text-xs font-extrabold leading-tight opacity-90">
            <Navigation size={13} aria-hidden="true" />
            {nextUpOngoing ? "いま進行中" : "次はここ"}
            <span className="font-mono">
              {nextUp.startTime}
              {nextUp.endTime ? `–${nextUp.endTime}` : "〜"}
            </span>
            {!nextUpOngoing && (
              <span>
                （{formatWait(timeToMinutes(nextUp.startTime ?? "99:99") - nowMinutes)}
                で開始）
              </span>
            )}
          </p>
          <p className="mt-0.5 truncate text-xl font-extrabold leading-tight">
            {personLabel(nextUp)}
          </p>
          <p className="truncate text-sm font-bold leading-tight opacity-90">
            {planPlaceLabel(nextUp)}
            {nextUp.eventTitle ? ` · ${nextUp.eventTitle}` : ""}
          </p>
        </div>
      ) : !isToday && day > today && honmei.length > 0 ? (
        <div className="mt-2 rounded-[var(--radius)] border border-[#cf3434]/40 bg-[var(--surface)] px-3.5 py-2.5">
          <p className="flex items-center gap-1.5 text-sm font-extrabold leading-tight text-[#cf3434]">
            <Star size={14} fill="currentColor" aria-hidden="true" />
            本命の出番（全日）
          </p>
          <ul className="mt-1 grid gap-0.5">
            {honmei.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-baseline gap-x-2 text-sm leading-tight"
              >
                <span className="font-extrabold">{personLabel(item)}</span>
                <span className="font-mono text-[13px] font-bold">
                  {compactSlot(item)}
                </span>
                <span className="truncate text-xs font-bold text-[var(--dim)]">
                  {planPlaceLabel(item)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {/* Timed appearances in start order */}
      <h2 className="mt-4 flex items-center gap-1.5 text-sm font-extrabold">
        <Clock size={15} className="text-[var(--accent-text)]" aria-hidden="true" />
        時間が決まってる出番
        <span className="font-mono text-xs font-bold text-[var(--dim)]">
          {timed.length}件
        </span>
      </h2>
      {timed.length === 0 ? (
        <p className="mt-1.5 rounded-[var(--radius)] border border-dashed border-[var(--border)] bg-[var(--surface)] px-3 py-3 text-sm font-bold text-[var(--dim)]">
          {dateLabel(day)}で時間が発表されてるお気に入りはまだいないよ。
          発表されたら自動でここに時間順に並ぶよ。
        </p>
      ) : (
        <div className="mt-1.5 divide-y divide-[var(--border)] overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)]">
          {timed.map((item, index) => {
            const prev = index > 0 ? timed[index - 1] : undefined;
            const gap = prev
              ? timeToMinutes(item.startTime ?? "99:99") - planEndMinutes(prev)
              : null;
            const prevHall = prev ? scheduleHallOf(prev) : null;
            const hall = scheduleHallOf(item);
            const moves = prevHall != null && prevHall.key !== hall.key;
            return (
              <div key={item.id}>
                {gap != null && gap >= 0 && (
                  <p className="flex items-center gap-1.5 bg-[var(--surface2)]/60 px-3 py-1 text-[11px] font-extrabold leading-tight text-[var(--dim)]">
                    <span aria-hidden="true">↓</span>
                    {gap === 0 ? "すぐ次" : `間隔${gap}分`}
                    {moves && prevHall
                      ? ` · 移動 ${prevHall.label} → ${hall.label}`
                      : " · 同じ場所"}
                    {moves && gap <= 15 && (
                      <span className="text-[var(--amber)]">移動きつめ</span>
                    )}
                  </p>
                )}
                <PlanRow
                  item={item}
                  conflictNames={conflicts.get(item.id)}
                  onToggleVisited={() => onToggleVisited(item)}
                  lead={
                    <span className="block font-mono leading-tight">
                      <span className="block text-[15px] font-extrabold">
                        {item.startTime}
                      </span>
                      <span className="block text-[11px] font-bold text-[var(--dim)]">
                        {item.endTime ? `–${item.endTime}` : "終了未発表"}
                      </span>
                    </span>
                  }
                />
              </div>
            );
          })}
        </div>
      )}
      {timed.some((item) => item.endTime == null) && (
        <p className="mt-1 text-[11px] font-bold text-[var(--dim)]">
          ※ 終了時刻が未発表の出番は1時間として、かぶり・間隔を判定してるよ。
        </p>
      )}

      {/* Booth tour for everyone without an announced time */}
      <h2 className="mt-4 flex items-center gap-1.5 text-sm font-extrabold">
        <Footprints size={15} className="text-[var(--accent-text)]" aria-hidden="true" />
        ブース巡り順
        <span className="font-mono text-xs font-bold text-[var(--dim)]">
          {boothTour.length}人
        </span>
        <button
          type="button"
          onClick={onGoMap}
          className="ml-auto flex h-6 min-h-0 items-center gap-0.5 rounded-full bg-[var(--surface2)] px-2 text-[11px] font-extrabold text-[var(--dim)]"
        >
          <MapIcon size={11} aria-hidden="true" />
          マップで見る
        </button>
      </h2>
      <p className="mt-0.5 text-[11px] font-bold leading-tight text-[var(--dim)]">
        時間未発表の人を西→中→東→北→イベントホールの順に並べた巡回ルート。
        見たら左の丸をタップ。
      </p>
      {boothTour.length === 0 ? (
        <p className="mt-1.5 rounded-[var(--radius)] border border-dashed border-[var(--border)] bg-[var(--surface)] px-3 py-3 text-sm font-bold text-[var(--dim)]">
          この日のお気に入りは全員、時間が決まってるよ。
        </p>
      ) : (
        areaGroups.map((group) => (
          <div key={group.areaKey} className="mt-2">
            <p
              className="flex items-center gap-1.5 text-xs font-extrabold leading-tight"
              style={{ color: group.color }}
            >
              <span
                aria-hidden="true"
                className="h-2.5 w-2.5 rounded-sm"
                style={{ backgroundColor: group.color }}
              />
              {group.label}
              {group.range && (
                <span className="font-mono font-bold text-[var(--dim)]">
                  {group.range}
                </span>
              )}
              <span className="font-mono font-bold text-[var(--dim)]">
                {group.rows.length}人
              </span>
            </p>
            <div className="mt-1 divide-y divide-[var(--border)] overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)]">
              {group.rows.map((item) => (
                <PlanRow
                  key={item.id}
                  item={item}
                  onToggleVisited={() => onToggleVisited(item)}
                  lead={
                    <span className="flex items-center gap-1">
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--surface2)] font-mono text-xs font-extrabold">
                        {routeNumber.get(item.id)}
                      </span>
                      {item.startTime && (
                        <span className="font-mono text-[11px] font-bold text-[var(--dim)]">
                          {item.startTime}〜
                        </span>
                      )}
                    </span>
                  }
                />
              ))}
            </div>
          </div>
        ))
      )}
      <p className="mt-4 text-center text-[11px] leading-relaxed text-[var(--dim)]">
        作戦はお気に入り全件から自動で作るよ（検索・絞り込みは関係なし）。
        見たチェックは保存されるから、当日そのまま使えるよ。
      </p>
    </div>
  );
}

function VenueMap({
  placedGroups,
  unplacedGroups,
  selectedBoothKey,
  dateFilter,
  onSelect,
  onToggleVisited,
  onSetLevel,
  onEdit,
  onDelete,
}: {
  placedGroups: BoothGroup[];
  unplacedGroups: BoothGroup[];
  selectedBoothKey: string | null;
  dateFilter: DateFilter;
  onSelect: (key: string | null) => void;
  onToggleVisited: (item: Item) => void;
  onSetLevel: (item: Item, level: FavLevel) => void;
  onEdit: (item: Item) => void;
  onDelete: (item: Item) => void;
}) {
  // Free zoom/pan view; the preset buttons are canned views and manual
  // gestures clear the preset highlight.
  const [preset, setPreset] = useState<MapZoom | null>("all");
  const [detailOpen, setDetailOpen] = useState(false);
  const handleSelect = (key: string | null) => {
    setDetailOpen(false);
    onSelect(key);
  };
  const [view, setView] = useState<MapView>(() => viewForCrop(MAP_CROPS.all));
  const viewRef = useRef(view);
  viewRef.current = view;
  const mapRef = useRef<HTMLDivElement | null>(null);
  const [containerW, setContainerW] = useState(0);
  const containerWRef = useRef(0);
  useEffect(() => {
    const el = mapRef.current;
    if (!el) return;
    const update = () => {
      containerWRef.current = el.clientWidth;
      setContainerW(el.clientWidth);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // GPS: started only from the button (permission prompt), watched until
  // stopped or the map unmounts. Follow mode re-centers on every fix;
  // any manual pan/pinch/wheel/preset turns it off.
  const [gps, setGps] = useState<GpsStatus>({ kind: "idle" });
  const [follow, setFollow] = useState(false);
  const followRef = useRef(false);
  followRef.current = follow;
  const watchIdRef = useRef<number | null>(null);
  const gpsFixRef = useRef<GpsFix | null>(null);

  const centerOnFix = (fix: GpsFix, scale?: number) => {
    const point = geoToMapPoint(fix.lat, fix.lng);
    // Outside the venue the marker is not on the map; do not yank the
    // view to a corner for a fix that cannot be shown.
    if (point.x < 0 || point.x > MAP_VIEW_W || point.y < 0 || point.y > MAP_VIEW_H) return;
    setPreset(null);
    setView((current) =>
      viewCenteredOn(point.x, point.y, scale ?? Math.max(current.scale, 2.2)),
    );
  };

  const stopGps = () => {
    if (watchIdRef.current != null && "geolocation" in navigator) {
      navigator.geolocation.clearWatch(watchIdRef.current);
    }
    watchIdRef.current = null;
    gpsFixRef.current = null;
    setFollow(false);
    setGps({ kind: "idle" });
  };

  const startGps = (withFollow: boolean) => {
    if (!("geolocation" in navigator)) {
      setGps({ kind: "unsupported" });
      return;
    }
    if (withFollow) setFollow(true);
    if (watchIdRef.current != null) {
      if (withFollow && gpsFixRef.current) centerOnFix(gpsFixRef.current);
      return;
    }
    setGps((current) => (current.kind === "active" ? current : { kind: "requesting" }));
    watchIdRef.current = navigator.geolocation.watchPosition(
      (position) => {
        const fix: GpsFix = {
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          accuracy: position.coords.accuracy,
          at: new Date(position.timestamp),
        };
        const firstFix = gpsFixRef.current == null;
        gpsFixRef.current = fix;
        setGps({ kind: "active", fix });
        if (followRef.current) centerOnFix(fix);
        else if (firstFix) centerOnFix(fix);
      },
      (error) => {
        if (error.code === error.PERMISSION_DENIED) {
          if (watchIdRef.current != null) {
            navigator.geolocation.clearWatch(watchIdRef.current);
            watchIdRef.current = null;
          }
          gpsFixRef.current = null;
          setFollow(false);
          setGps({ kind: "denied" });
        } else if (gpsFixRef.current == null) {
          setGps({
            kind: "unavailable",
            message:
              error.code === error.TIMEOUT
                ? "位置情報を取得できませんでした（時間切れ）。屋内では取得に時間がかかることがあります。もう一度お試しください。"
                : "位置情報を取得できませんでした。電波の届く場所で、もう一度お試しください。",
          });
        }
        // With an existing fix, keep showing it; the watch keeps trying.
      },
      { enableHighAccuracy: true, maximumAge: 5_000, timeout: 20_000 },
    );
  };

  useEffect(
    () => () => {
      if (watchIdRef.current != null && "geolocation" in navigator) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    },
    [],
  );

  const applyPreset = (value: MapZoom) => {
    setPreset(value);
    setFollow(false);
    setView(viewForCrop(MAP_CROPS[value]));
  };

  const resetView = () => applyPreset("all");

  // Zoom around a screen point (px from the container's top-left),
  // keeping the map point under it fixed.
  const zoomAt = (factor: number, focalX: number, focalY: number) => {
    const width = containerWRef.current;
    if (!width) return;
    const current = viewRef.current;
    const pxPerUnit = (current.scale * width) / MAP_VIEW_W;
    const mx = current.vx + focalX / pxPerUnit;
    const my = current.vy + focalY / pxPerUnit;
    const next = clampMapView({ ...current, scale: current.scale * factor });
    const nextPxPerUnit = (next.scale * width) / MAP_VIEW_W;
    setView(
      clampMapView({
        scale: next.scale,
        vx: mx - focalX / nextPxPerUnit,
        vy: my - focalY / nextPxPerUnit,
      }),
    );
    setPreset(null);
  };

  const zoomByButton = (factor: number) => {
    const width = containerWRef.current;
    if (!width) return;
    zoomAt(factor, width / 2, (width * MAP_VIEW_H) / MAP_VIEW_W / 2);
    if (followRef.current && gpsFixRef.current) {
      const fix = gpsFixRef.current;
      setView((current) => {
        const point = geoToMapPoint(fix.lat, fix.lng);
        if (point.x < 0 || point.x > MAP_VIEW_W || point.y < 0 || point.y > MAP_VIEW_H)
          return current;
        return viewCenteredOn(point.x, point.y, current.scale);
      });
    }
  };

  // Wheel zoom (non-passive so the page does not scroll while zooming).
  useEffect(() => {
    const el = mapRef.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = el.getBoundingClientRect();
      setFollow(false);
      zoomAt(
        Math.exp(-event.deltaY * 0.0016),
        event.clientX - rect.left,
        event.clientY - rect.top,
      );
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
    // zoomAt reads refs only, so one listener for the map's lifetime.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Drag pan + pinch zoom via pointer events. Moves are tracked on the
  // window (no pointer capture) so a plain tap on a pin still clicks it;
  // a real drag suppresses the click that follows.
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  const gestureRef = useRef<{
    startView: MapView;
    startPoints: { x: number; y: number }[];
    moved: boolean;
  } | null>(null);
  const suppressClickRef = useRef(false);

  const beginGesture = () => {
    gestureRef.current = {
      startView: viewRef.current,
      startPoints: [...pointersRef.current.values()],
      moved: false,
    };
  };

  const onMapPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest("[data-map-control]")) return;
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    beginGesture();
  };

  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      const pointers = pointersRef.current;
      if (!pointers.has(event.pointerId)) return;
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      const gesture = gestureRef.current;
      const width = containerWRef.current;
      const el = mapRef.current;
      if (!gesture || !width || !el) return;
      const points = [...pointers.values()];
      const start = gesture.startPoints;
      const startView = gesture.startView;
      const pxPerUnit = (startView.scale * width) / MAP_VIEW_W;
      if (points.length === 1 && start.length === 1) {
        const dx = (points[0]?.x ?? 0) - (start[0]?.x ?? 0);
        const dy = (points[0]?.y ?? 0) - (start[0]?.y ?? 0);
        if (!gesture.moved && Math.hypot(dx, dy) < 6) return;
        gesture.moved = true;
        suppressClickRef.current = true;
        setFollow(false);
        setPreset(null);
        setView(
          clampMapView({
            scale: startView.scale,
            vx: startView.vx - dx / pxPerUnit,
            vy: startView.vy - dy / pxPerUnit,
          }),
        );
      } else if (points.length >= 2 && start.length >= 2) {
        const dist = (a: { x: number; y: number }, b: { x: number; y: number }) =>
          Math.hypot(a.x - b.x, a.y - b.y);
        const startDist = dist(start[0] ?? { x: 0, y: 0 }, start[1] ?? { x: 0, y: 0 });
        if (startDist === 0) return;
        const center = {
          x: ((points[0]?.x ?? 0) + (points[1]?.x ?? 0)) / 2,
          y: ((points[0]?.y ?? 0) + (points[1]?.y ?? 0)) / 2,
        };
        const startCenter = {
          x: ((start[0]?.x ?? 0) + (start[1]?.x ?? 0)) / 2,
          y: ((start[0]?.y ?? 0) + (start[1]?.y ?? 0)) / 2,
        };
        if (
          !gesture.moved &&
          Math.abs(dist(points[0] ?? center, points[1] ?? center) - startDist) < 6 &&
          Math.hypot(center.x - startCenter.x, center.y - startCenter.y) < 6
        ) {
          return;
        }
        gesture.moved = true;
        suppressClickRef.current = true;
        setFollow(false);
        setPreset(null);
        const rect = el.getBoundingClientRect();
        const nextScale = clampMapView({
          ...startView,
          scale: (startView.scale * dist(points[0] ?? center, points[1] ?? center)) / startDist,
        }).scale;
        const mx = startView.vx + (startCenter.x - rect.left) / pxPerUnit;
        const my = startView.vy + (startCenter.y - rect.top) / pxPerUnit;
        const nextPxPerUnit = (nextScale * width) / MAP_VIEW_W;
        setView(
          clampMapView({
            scale: nextScale,
            vx: mx - (center.x - rect.left) / nextPxPerUnit,
            vy: my - (center.y - rect.top) / nextPxPerUnit,
          }),
        );
      }
    };
    const onUp = (event: PointerEvent) => {
      if (!pointersRef.current.delete(event.pointerId)) return;
      if (pointersRef.current.size > 0) {
        // One finger lifted mid-pinch: restart from the remaining point
        // so the map does not jump.
        beginGesture();
      } else {
        gestureRef.current = null;
        if (suppressClickRef.current) {
          setTimeout(() => {
            suppressClickRef.current = false;
          }, 120);
        }
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
    // Handlers read refs and setState only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onMapKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = 120 / viewRef.current.scale;
    const pan = (dx: number, dy: number) => {
      setFollow(false);
      setPreset(null);
      setView((current) =>
        clampMapView({ ...current, vx: current.vx + dx, vy: current.vy + dy }),
      );
    };
    if (event.key === "ArrowLeft") pan(-step, 0);
    else if (event.key === "ArrowRight") pan(step, 0);
    else if (event.key === "ArrowUp") pan(0, -step);
    else if (event.key === "ArrowDown") pan(0, step);
    else if (event.key === "+" || event.key === "=") zoomByButton(1.35);
    else if (event.key === "-") zoomByButton(1 / 1.35);
    else if (event.key === "0") resetView();
    else return;
    event.preventDefault();
  };

  // Reference moment for beacon shapes: real now on an event day,
  // otherwise the selected date at a baseline time the user can slide.
  const [baselineMinutes, setBaselineMinutes] = useState(600); // 10:00
  const [overrideLive, setOverrideLive] = useState(false);
  // Dummy-time test: display-only copies with made-up slots (see
  // assignDummyGroups). Stored data is never touched.
  const [dummyMode, setDummyMode] = useState(false);
  const [dummyPlaying, setDummyPlaying] = useState(false);
  // Radar mode: dark sweep beam around the GPS position (venue center
  // without a fix); beacons flash as the beam passes and the nearest
  // reactions are listed. The toggle is remembered like the theme.
  const [radarMode, setRadarMode] = useState(() => {
    try {
      return window.localStorage.getItem("autosalon2027-radar") === "1";
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      window.localStorage.setItem("autosalon2027-radar", radarMode ? "1" : "0");
    } catch {
      // 保存できなくても切り替え自体は効く。
    }
  }, [radarMode]);
  useEffect(() => {
    if (!dummyMode || !dummyPlaying) return;
    const t = setInterval(() => {
      setBaselineMinutes((m) => (m >= 1080 ? 480 : m + 30));
    }, 900);
    return () => clearInterval(t);
  }, [dummyMode, dummyPlaying]);
  const toggleDummyMode = () => {
    if (dummyMode) {
      setDummyMode(false);
      setDummyPlaying(false);
    } else {
      // Start at 10:00, the baseline the dummy slots are anchored to,
      // so every beacon state is visible at once.
      setBaselineMinutes(600);
      setOverrideLive(true);
      setDummyMode(true);
    }
  };
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);
  const today = todayKey();
  const isEventToday = EVENT_DATES.some((d) => d.value === today);
  const specificDate =
    dateFilter !== "all" && dateFilter !== "undated" ? dateFilter : null;
  const live =
    !dummyMode &&
    isEventToday &&
    !overrideLive &&
    (specificDate === null || specificDate === today);
  const refDate = specificDate ?? (isEventToday ? today : "2027-01-15");
  const baselineLabel = `${String(Math.floor(baselineMinutes / 60)).padStart(2, "0")}:${String(
    baselineMinutes % 60,
  ).padStart(2, "0")}`;
  const reference = live ? now : new Date(`${refDate}T${baselineLabel}:00`);
  const referenceLabel = live
    ? `${dateLabel(today)} ${String(now.getHours()).padStart(2, "0")}:${String(
        now.getMinutes(),
      ).padStart(2, "0")}（現在時刻）`
    : `${dateLabel(refDate)} ${baselineLabel} 時点`;
  const sliderValue = live
    ? Math.min(1080, Math.max(480, now.getHours() * 60 + now.getMinutes()))
    : baselineMinutes;

  const dummy = dummyMode ? assignDummyGroups(placedGroups, unplacedGroups, refDate) : null;
  const effectivePlaced = dummy?.placed ?? placedGroups;
  const effectiveUnplaced = dummy?.unplaced ?? unplacedGroups;

  const placedBeacons = effectivePlaced.map((group) => ({
    group,
    beacon: groupBeacon(group, reference, dummyMode),
  }));
  const unplacedBeacons = effectiveUnplaced.map((group) => ({
    group,
    beacon: groupBeacon(group, reference, dummyMode),
  }));
  // Live tally of what is on the map right now, so the dummy test (and
  // the real thing) can be checked without hunting for each symbol.
  const beaconCounts = (() => {
    const counts = { ongoing: 0, soon30: 0, soon60: 0, later: 0, unknown: 0, dot: 0, done: 0, hidden: 0 };
    for (const { beacon } of [...placedBeacons, ...unplacedBeacons]) {
      if (beacon.mode === "hidden") counts.hidden += 1;
      else counts[beacon.tier] += 1;
    }
    return counts;
  })();
  const visiblePlaced = placedBeacons.filter((b) => b.beacon.mode !== "hidden");
  const visibleUnplaced = unplacedBeacons.filter((b) => b.beacon.mode !== "hidden");
  const hiddenCount =
    placedBeacons.length - visiblePlaced.length +
    (unplacedBeacons.length - visibleUnplaced.length);
  // Only the tapped booth is selected (no auto-selection): its detail
  // is the small fixed popup, so tapping never moves the page.
  const selectedGroup = selectedBoothKey
    ? ([...effectivePlaced, ...effectiveUnplaced].find(
        (g) => g.key === selectedBoothKey,
      ) ?? null)
    : null;
  // Popup rows, soonest first: the first is the popup's headline.
  const selectedItems = selectedGroup
    ? [...selectedGroup.items].sort((a, b) => compareByTiming(a, b, reference))
    : [];
  const selectedHeadline = selectedItems[0]
    ? timingDetail(selectedItems[0], reference)
    : null;

  const pins = visiblePlaced.flatMap(({ group, beacon }) => {
    if (group.venue == null) return [];
    const pos = pinPosition(group);
    if (!pos) return [];
    // Hide pins outside the current view so they are not focusable
    // while invisible (small margin for the pin's own radius).
    const px = (pos.left / 100) * MAP_W;
    const py = (pos.top / 100) * MAP_H;
    const margin = 70 / view.scale;
    if (
      px < view.vx - margin ||
      px > view.vx + MAP_VIEW_W / view.scale + margin ||
      py < view.vy - margin ||
      py > view.vy + MAP_VIEW_H / view.scale + margin
    )
      return [];
    return [{ group, pos, beacon, urgency: beacon.urgency }];
  });

  // The tapped beacon also gets a small name/timing label chip next to
  // it on the map (the same minimal info as the bottom popup), so
  // the answer is visible at the tap point without covering the map.
  // Flip/clamp by where the pin falls in the current view so the chip
  // is not clipped by the map edge.
  const selectedPin = selectedGroup
    ? pins.find((pin) => pin.group.key === selectedGroup.key)
    : undefined;
  const chipScreen = selectedPin
    ? {
        x:
          ((selectedPin.pos.left / 100) * MAP_W - view.vx) /
          (MAP_VIEW_W / view.scale),
        y:
          ((selectedPin.pos.top / 100) * MAP_H - view.vy) /
          (MAP_VIEW_H / view.scale),
      }
    : null;
  const chipBelow = chipScreen != null && chipScreen.y < 0.24;
  const chipShiftX =
    chipScreen == null ? "-50%" : chipScreen.x < 0.22 ? "-12%" : chipScreen.x > 0.78 ? "-88%" : "-50%";

  const gpsFix = gps.kind === "active" ? gps.fix : null;
  const gpsPoint = gpsFix ? geoToMapPoint(gpsFix.lat, gpsFix.lng) : null;
  const gpsInMap =
    gpsPoint != null &&
    gpsPoint.x >= 0 &&
    gpsPoint.x <= MAP_VIEW_W &&
    gpsPoint.y >= 0 &&
    gpsPoint.y <= MAP_VIEW_H;
  const gpsInView =
    gpsPoint != null &&
    gpsPoint.x >= view.vx &&
    gpsPoint.x <= view.vx + MAP_VIEW_W / view.scale &&
    gpsPoint.y >= view.vy &&
    gpsPoint.y <= view.vy + MAP_VIEW_H / view.scale;
  const nearestHall =
    gpsFix != null
      ? HALL_GEO.map((hall) => ({ ...hall, distance: distanceMeters(gpsFix, hall) })).sort(
          (a, b) => a.distance - b.distance,
        )[0]
      : undefined;
  // Accuracy circle diameter in SVG units (M_PER_UNIT m per unit on the
  // schematic), capped so a very rough fix does not flood the map.
  const accuracyDiameterUnits = gpsFix
    ? Math.min(1400, (gpsFix.accuracy * 2) / M_PER_UNIT)
    : 0;

  // Radar sweep center: the GPS position when it lands on the map,
  // otherwise the venue center. Ring radii use the schematic scale
  // (M_PER_UNIT m per map unit), so distances are rough by design.
  const radarCenter =
    gpsPoint && gpsInMap ? gpsPoint : { x: MAP_VIEW_W / 2, y: MAP_VIEW_H / 2 };
  const RADAR_PERIOD_S = 4;
  // Flash phase for a beacon: it lights when the clockwise sweep,
  // starting from the top, reaches the beacon's angle around the center.
  const radarDelay = (pos: { left: number; top: number }) => {
    const dx = (pos.left / 100) * MAP_W - radarCenter.x;
    const dy = (pos.top / 100) * MAP_H - radarCenter.y;
    const fraction = ((Math.atan2(dx, -dy) / (2 * Math.PI)) % 1 + 1) % 1;
    return `${(-(1 - fraction) * RADAR_PERIOD_S).toFixed(2)}s`;
  };
  // Nearest reactions for radar mode: live/approaching first, then
  // favorites, then the rest, each by rough distance from the fix.
  const nearestReactions =
    radarMode && gpsFix && gpsPoint && gpsInMap
      ? pins
          .filter(({ beacon }) => beacon.mode !== "done")
          .map(({ group, pos, beacon }) => {
            const dx = (pos.left / 100) * MAP_W - gpsPoint.x;
            const dy = (pos.top / 100) * MAP_H - gpsPoint.y;
            const rank =
              beacon.mode === "prominent" ? 0 : beacon.mode === "dot" ? 1 : 2;
            return {
              group,
              beacon,
              rank,
              meters: Math.hypot(dx, dy) * M_PER_UNIT,
              angleDeg: (Math.atan2(dy, dx) * 180) / Math.PI,
            };
          })
          .sort((a, b) => a.rank - b.rank || a.meters - b.meters)
          .slice(0, 4)
      : [];
  const mapDirection = (angleDeg: number) => {
    const dirs = ["右", "右下", "下", "左下", "左", "左上", "上", "右上"];
    const index = Math.round(((angleDeg % 360) + 360) % 360 / 45) % 8;
    return dirs[index] ?? "右";
  };

  return (
    <section aria-label="会場図">
      <div className="flex flex-wrap items-center gap-1.5">
      <div
        role="group"
        aria-label="マップの表示範囲"
        className="flex w-fit max-w-full overflow-hidden rounded-full border border-[var(--border)] bg-[var(--surface)]"
      >
        {(Object.entries(MAP_CROPS) as [MapZoom, (typeof MAP_CROPS)[MapZoom]][]).map(
          ([value, cropOption]) => (
            <button
              key={value}
              type="button"
              aria-pressed={preset === value}
              onClick={() => applyPreset(value)}
              className={`whitespace-nowrap px-2.5 py-1.5 text-[13px] font-bold ${
                preset === value
                  ? "bg-[var(--accent)] text-[var(--on-accent)]"
                  : "text-[var(--dim)]"
              }`}
            >
              {cropOption.label}
            </button>
          ),
        )}
      </div>
        <button
          type="button"
          aria-pressed={radarMode}
          aria-label="レーダーモード"
          onClick={() => setRadarMode((v) => !v)}
          className={`flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-1.5 text-[13px] font-extrabold ${
            radarMode
              ? "border-transparent bg-[#14532d] text-[#bbf7d0]"
              : "border-[var(--border)] bg-[var(--surface)] text-[var(--dim)]"
          }`}
        >
          <Radio size={15} aria-hidden="true" />
          探知 {radarMode ? "ON" : "OFF"}
        </button>
      </div>

      <div
        ref={mapRef}
        role="application"
        aria-label="会場マップ。ドラッグで移動、ピンチまたはホイールで拡大縮小できます"
        tabIndex={0}
        onPointerDown={onMapPointerDown}
        onKeyDown={onMapKeyDown}
        className={`relative mx-auto mt-3 w-full max-w-3xl cursor-grab touch-none select-none overflow-hidden rounded-[var(--radius)] border outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] active:cursor-grabbing ${
          radarMode ? "border-[#14532d] bg-[#0b1f14]" : "border-[var(--border)] bg-[var(--map-ground)]"
        }`}
        style={{ aspectRatio: `${MAP_VIEW_W} / ${MAP_VIEW_H}` }}
      >
        <div
          className="absolute left-0 top-0"
          style={{
            width: `${(MAP_W / MAP_VIEW_W) * 100}%`,
            aspectRatio: `${MAP_W} / ${MAP_H}`,
            transformOrigin: "0 0",
            transform: `translate(${(-view.vx / MAP_VIEW_W) * (containerW || 1) * view.scale}px, ${
              (-view.vy / MAP_VIEW_W) * (containerW || 1) * view.scale
            }px) scale(${view.scale})`,
          }}
        >
          <VenueBase radar={radarMode} here={core.where().hall} ready={core.basemap() != null} />
          {radarMode && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute z-[15]"
              style={{
                // 300m ring diameter at the schematic scale (M_PER_UNIT m/unit).
                left: `${(radarCenter.x / MAP_W) * 100}%`,
                top: `${(radarCenter.y / MAP_H) * 100}%`,
                width: `${((600 / M_PER_UNIT) / MAP_W) * 100}%`,
                height: `${((600 / M_PER_UNIT) / MAP_H) * 100}%`,
                transform: "translate(-50%, -50%)",
              }}
            >
              {[1, 2 / 3, 1 / 3].map((fraction) => (
                <span
                  key={fraction}
                  className="absolute rounded-full border border-[#4ade80]/50"
                  style={{
                    inset: `${((1 - fraction) / 2) * 100}%`,
                  }}
                />
              ))}
              <span className="absolute left-1/2 top-0 h-full w-px -translate-x-1/2 bg-[#4ade80]/30" />
              <span className="absolute left-0 top-1/2 h-px w-full -translate-y-1/2 bg-[#4ade80]/30" />
              <span
                className="radar-sweep absolute inset-0 rounded-full"
                style={{
                  background:
                    "conic-gradient(from 0deg, rgba(74,222,128,0) 0deg, rgba(74,222,128,0.04) 240deg, rgba(74,222,128,0.28) 340deg, rgba(187,247,208,0.55) 359deg, rgba(74,222,128,0) 360deg)",
                }}
              />
              <span className="absolute left-1/2 top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#bbf7d0] shadow-[0_0_8px_2px_rgba(74,222,128,0.8)]" />
              {[100, 200, 300].map((meters) => (
                <span
                  key={meters}
                  className="absolute left-1/2 font-mono text-[10px] font-bold text-[#86efac]"
                  style={{
                    top: `${50 - (meters / 600) * 100}%`,
                    transform: `translate(4px, -50%) scale(${1 / view.scale})`,
                    transformOrigin: "0 50%",
                  }}
                >
                  {meters}m
                </span>
              ))}
            </div>
          )}
          {gpsFix && gpsPoint && gpsInMap && (
            <>
              {/* Accuracy circle: scales with the map (it is a ground
                  distance), unlike the dot and the pins. */}
              <span
                aria-hidden="true"
                className="pointer-events-none absolute rounded-full border-2 border-[#1a73e8]/70 bg-[#1a73e8]/15"
                style={{
                  left: `${(gpsPoint.x / MAP_W) * 100}%`,
                  top: `${(gpsPoint.y / MAP_H) * 100}%`,
                  width: `${(accuracyDiameterUnits / MAP_W) * 100}%`,
                  height: `${(accuracyDiameterUnits / MAP_H) * 100}%`,
                  transform: "translate(-50%, -50%)",
                  zIndex: 40,
                }}
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute flex items-center justify-center"
                style={{
                  left: `${(gpsPoint.x / MAP_W) * 100}%`,
                  top: `${(gpsPoint.y / MAP_H) * 100}%`,
                  width: 22,
                  height: 22,
                  transform: `translate(-50%, -50%) scale(${1 / view.scale})`,
                  zIndex: 70,
                }}
              >
                <span className="absolute h-[22px] w-[22px] rounded-full bg-[#1a73e8]/25 motion-safe:animate-ping" />
                <span className="relative h-4 w-4 rounded-full border-[3px] border-white bg-[#1a73e8] shadow-[0_1px_4px_rgba(0,0,0,0.45)]" />
              </span>
            </>
          )}
          {pins.map(({ group, pos, beacon }) => {
            const selected = selectedGroup?.key === group.key;
            const meta = favMeta(group.maxLevel);
            const location = [
              group.hallLabel,
              group.boothNumber ? `ブース${group.boothNumber}` : null,
            ]
              .filter(Boolean)
              .join(" ");
            // Zoomed out, plain ○/？ shrink to blips without badges so
            // approaching events and favorites stay readable; zooming
            // in (or radar mode, where every reaction counts) brings
            // them back to full size.
            const blip =
              beacon.mode === "muted" && view.scale < 1.7 && !radarMode && !selected;
            const size = blip ? 15 : beacon.size;
            const showBadges =
              !blip &&
              beacon.mode !== "dot" &&
              beacon.mode !== "done" &&
              (beacon.mode === "prominent" || view.scale >= 1.7 || selected);
            const hit = Math.max(size + 14, 44);
            return (
              <button
                key={group.key}
                type="button"
                aria-label={`${dummyMode ? "ダミー表示 " : ""}${group.boothName} ${location} 出演${group.items.length}件 お気に入りレベル${group.maxLevel}（${meta.label}） ${beacon.symbol}${beacon.label}${group.hasUnconfirmed ? " 未確認を含む" : ""}の詳細を表示`}
                aria-pressed={selected}
                onClick={() => {
                  // A drag that ends on a pin is a pan, not a tap.
                  if (suppressClickRef.current) {
                    suppressClickRef.current = false;
                    return;
                  }
                  handleSelect(selected ? null : group.key);
                }}
                style={{
                  left: `${pos.left}%`,
                  top: `${pos.top}%`,
                  width: hit,
                  height: hit,
                  zIndex: selected
                    ? 60
                    : BEACON_Z[beacon.tier] + (beacon.tier === "dot" ? group.maxLevel : 0),
                  opacity:
                    radarMode && beacon.mode === "muted" ? 0.95 : beacon.opacity,
                  // Counter-scale so the pin keeps a tappable size at
                  // any zoom level.
                  transform: `translate(-50%, -50%) scale(${1 / view.scale})`,
                }}
                className="absolute flex items-center justify-center rounded-full"
              >
                <span
                  className={`relative flex items-center justify-center ${
                    radarMode && beacon.mode !== "done" ? "radar-blip" : ""
                  }`}
                  style={{
                    width: size,
                    height: size,
                    ...(radarMode && beacon.mode !== "done"
                      ? { animationDelay: radarDelay(pos) }
                      : {}),
                  }}
                >
                  {beacon.tier === "ongoing" && (
                    <>
                      <span
                        aria-hidden="true"
                        className="absolute rounded-full border-[3px] opacity-70"
                        style={{
                          width: size + 8,
                          height: size + 8,
                          borderColor: meta.color,
                        }}
                      />
                      <span
                        aria-hidden="true"
                        className="absolute rounded-full border-[3px] motion-safe:animate-ping"
                        style={{
                          width: size + 8,
                          height: size + 8,
                          borderColor: meta.color,
                        }}
                      />
                      <span
                        aria-hidden="true"
                        className="absolute rounded-full border-[3px] motion-safe:animate-ping"
                        style={{
                          width: size + 8,
                          height: size + 8,
                          borderColor: meta.color,
                          animationDelay: "0.45s",
                        }}
                      />
                    </>
                  )}
                  {beacon.tier === "soon30" && (
                    <span
                      aria-hidden="true"
                      className="absolute rounded-full border-4 opacity-60"
                      style={{
                        width: size + 8,
                        height: size + 8,
                        borderColor: meta.color,
                      }}
                    />
                  )}
                  {selected && (
                    <span
                      aria-hidden="true"
                      className="absolute rounded-full border-4"
                      style={{
                        width: size + 16,
                        height: size + 16,
                        borderColor: "rgba(20,22,28,0.4)",
                      }}
                    />
                  )}
                  {group.hasUnconfirmed && showBadges && (
                    <span
                      aria-hidden="true"
                      className="absolute rounded-full border-2 border-dashed border-[var(--amber-border)]"
                      style={{
                        width: size + (selected ? 24 : 14),
                        height: size + (selected ? 24 : 14),
                      }}
                    />
                  )}
                  <BeaconMark tier={beacon.tier} size={size} color={meta.color} />
                  {beacon.subSymbol && !blip && (
                    <span
                      aria-hidden="true"
                      className="absolute -bottom-1.5 -right-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-white text-[10px] font-extrabold shadow"
                      style={{ color: beacon.subSymbol === "✓" ? "#2e7d4f" : meta.color }}
                    >
                      {beacon.subSymbol}
                    </span>
                  )}
                  {group.items.length > 1 && showBadges && (
                    <span
                      aria-hidden="true"
                      className="absolute -left-2 -top-2 rounded-full bg-white px-1 py-px font-mono text-[10px] font-extrabold shadow"
                      style={{ color: meta.color }}
                    >
                      ×{group.items.length}
                    </span>
                  )}
                  {group.maxLevel >= 1 && showBadges && (
                    <span className="absolute -right-2 -top-2 flex items-center gap-px rounded-full bg-white px-1 py-px text-[10px] font-extrabold shadow" style={{ color: meta.color }}>
                      <Star size={10} fill="currentColor" />
                      {group.maxLevel}
                    </span>
                  )}
                  {group.hasUnconfirmed && showBadges && !beacon.subSymbol && (
                    <span className="absolute -bottom-1.5 -right-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-[var(--amber)] text-[10px] font-extrabold text-white">
                      !
                    </span>
                  )}
                </span>
              </button>
            );
          })}
          {selectedPin && selectedGroup && selectedItems[0] && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute z-[65] max-w-[196px] rounded-xl border border-black/15 bg-white/95 px-2.5 py-1.5 shadow-md"
              style={{
                left: `${selectedPin.pos.left}%`,
                top: `${selectedPin.pos.top}%`,
                // Counter-scale like the pins; the px offset is divided
                // by the zoom because the layer scale multiplies it.
                transform: `translate(${chipShiftX}, ${
                  chipBelow
                    ? `${30 / view.scale}px`
                    : `calc(-100% - ${30 / view.scale}px)`
                }) scale(${1 / view.scale})`,
                transformOrigin: `${chipShiftX === "-50%" ? "50%" : chipShiftX === "-12%" ? "12%" : "88%"} ${
                  chipBelow ? "0%" : "100%"
                }`,
              }}
            >
              <p className="truncate text-xs font-extrabold leading-tight text-[#14161c]">
                {personLabel(selectedItems[0])}
                {selectedItems.length > 1 ? ` 他${selectedItems.length - 1}人` : ""}
              </p>
              <p className="truncate text-[11px] font-bold leading-tight text-[#59606e]">
                {selectedGroup.boothName}
                {selectedGroup.hallLabel ? ` · ${selectedGroup.hallLabel}` : ""}
              </p>
              {selectedHeadline && (
                <p className="truncate text-[11px] font-extrabold leading-tight text-[#14161c]">
                  {selectedHeadline}
                </p>
              )}
            </div>
          )}
        </div>
        <div
          data-map-control
          className="absolute right-2.5 top-2.5 z-[80] flex flex-col overflow-hidden rounded-xl border border-black/10 bg-white/95 shadow-md"
        >
          <button
            type="button"
            aria-label="マップを拡大"
            disabled={view.scale >= MAP_MAX_SCALE}
            onClick={() => zoomByButton(1.45)}
            className="flex h-11 w-11 items-center justify-center text-[#14161c] disabled:opacity-30"
          >
            <Plus size={22} />
          </button>
          <span
            aria-hidden="true"
            className="border-y border-black/10 py-0.5 text-center font-mono text-[10px] font-bold text-[#59606e]"
          >
            {Math.round(view.scale * 100)}%
          </span>
          <button
            type="button"
            aria-label="マップを縮小"
            disabled={view.scale <= MAP_MIN_SCALE}
            onClick={() => zoomByButton(1 / 1.45)}
            className="flex h-11 w-11 items-center justify-center text-[#14161c] disabled:opacity-30"
          >
            <Minus size={22} />
          </button>
          <button
            type="button"
            aria-label="マップを全体表示に戻す"
            onClick={resetView}
            className="flex h-11 w-11 items-center justify-center border-t border-black/10 text-[#14161c]"
          >
            <Maximize2 size={19} />
          </button>
        </div>
        {dummyMode && (
          <p className="pointer-events-none absolute left-2.5 top-2.5 z-[80] flex items-center gap-1.5 rounded-full bg-[var(--amber)] px-3 py-1.5 text-xs font-extrabold text-white shadow-md">
            <FlaskConical size={13} aria-hidden="true" />
            ダミー時間テスト中 {baselineLabel}
          </p>
        )}
        {radarMode && !dummyMode && (
          <p className="pointer-events-none absolute left-2.5 top-2.5 z-[80] flex items-center gap-1.5 rounded-full bg-[#14532d]/90 px-3 py-1.5 text-xs font-extrabold text-[#bbf7d0] shadow-md">
            <Radio size={13} aria-hidden="true" />
            レーダー探知中{gpsFix && gpsInMap ? "（中心＝現在地）" : "（中心＝会場中央）"}
          </p>
        )}
        {gpsFix && gpsInMap && (
          <p className="absolute bottom-2.5 left-2.5 z-[80] flex items-center gap-1.5 rounded-full bg-[#14161c]/85 px-3 py-1.5 text-xs font-extrabold text-white">
            <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full border-2 border-white bg-[#1a73e8]" />
            現在地（概算）±{Math.round(gpsFix.accuracy)}m
            {follow ? "・追従中" : ""}
          </p>
        )}
      </div>
      <div
        className={`mt-3 rounded-[var(--radius)] border bg-[var(--surface)] px-3.5 py-3 ${
          dummyMode ? "border-2 border-dashed border-[var(--amber-border)]" : "border-[var(--border)]"
        }`}
      >
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <p className="text-sm font-bold">
            基準時刻{" "}
            <span className="font-mono">
              {referenceLabel}
              {dummyMode ? "（ダミー）" : ""}
            </span>
          </p>
          {dummyMode ? (
            <span className="flex items-center gap-1 rounded-full bg-[var(--amber)] px-2.5 py-0.5 text-xs font-extrabold text-white">
              <FlaskConical size={12} aria-hidden="true" />
              ダミー表示中
            </span>
          ) : live ? (
            <span className="rounded-full bg-[var(--ok-bg)] px-2.5 py-0.5 text-xs font-extrabold text-[var(--ok)]">
              当日は現在時刻で自動更新
            </span>
          ) : isEventToday && overrideLive && (specificDate === null || specificDate === today) ? (
            <button
              type="button"
              onClick={() => setOverrideLive(false)}
              className="rounded-full bg-[var(--accent)] px-3 py-1 text-xs font-extrabold text-[var(--on-accent)]"
            >
              現在時刻に戻す
            </button>
          ) : (
            <span className="text-xs font-bold text-[var(--dim)]">
              日付チップで日を選ぶと、その日の基準時刻で見られます
            </span>
          )}
          <button
            type="button"
            aria-pressed={dummyMode}
            aria-label="ダミー時間テストモード"
            onClick={toggleDummyMode}
            className={`ml-auto flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-extrabold ${
              dummyMode
                ? "border-transparent bg-[var(--amber)] text-white"
                : "border-[var(--amber-border)] bg-[var(--amber-bg)] text-[var(--amber)]"
            }`}
          >
            <FlaskConical size={13} aria-hidden="true" />
            ダミー時間テスト {dummyMode ? "ON" : "OFF"}
          </button>
        </div>
        <div className="mt-1 flex items-center gap-2.5">
          <span className="font-mono text-xs text-[var(--dim)]">8:00</span>
          <input
            type="range"
            aria-label="基準時刻"
            min={480}
            max={1080}
            step={30}
            value={sliderValue}
            onChange={(e) => {
              setBaselineMinutes(Number(e.target.value));
              setDummyPlaying(false);
              if (isEventToday) setOverrideLive(true);
            }}
            className="min-w-0 flex-1 accent-[var(--accent)]"
          />
          <span className="font-mono text-xs text-[var(--dim)]">18:00</span>
          <span className="w-12 shrink-0 text-right font-mono text-base font-extrabold">
            {live
              ? `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`
              : baselineLabel}
          </span>
        </div>
        <p className="text-xs text-[var(--dim)]">
          スライダーを動かすと、その時刻に迫っている／進行中のイベントだけ★▲●で目立ちます。お気に入りはイベント時間外でも小さい点で常時表示され、終了したイベントは消えます。
        </p>
        {dummyMode && (
          <div className="mt-2.5 rounded-xl bg-[var(--amber-bg)] px-3 py-2.5">
            <p className="text-xs font-bold leading-relaxed text-[var(--amber)]">
              登録済みのブースに仮の出番時間を割り当てて表示しています（10:00時点で★▲●○？・終了非表示・お気に入りの点が全部出る配分）。実データは書き換えていません。スライダーや自動再生で基準時刻を動かすと記号が変わります。OFFで通常表示に戻ります。
              {dummy?.levelAdjusted
                ? "今の登録では点表示などの確認に足りない分、仮のお気に入りレベルも付けています。"
                : ""}
            </p>
            <ul
              aria-label="いま表示中のビーコンの内訳"
              className="mt-2 flex flex-wrap gap-1.5"
            >
              {(
                [
                  ["ongoing", "★", "進行中"],
                  ["soon30", "▲", "30分以内"],
                  ["soon60", "●", "1時間以内"],
                  ["later", "○", "1時間より先"],
                  ["unknown", "？", "時間未発表"],
                  ["dot", "・", "お気に入りの点"],
                ] as [BeaconTier, string, string][]
              ).map(([tier, symbol, label]) => (
                <li
                  key={tier}
                  className="flex items-center gap-1 rounded-full bg-[var(--surface)] px-2 py-0.5 text-[11px] font-extrabold"
                >
                  <BeaconMark tier={tier} size={16} color="#475569" />
                  <span aria-hidden="true">{symbol}</span>
                  {label}
                  <span className="font-mono">{beaconCounts[tier]}</span>
                </li>
              ))}
              <li className="flex items-center gap-1 rounded-full bg-[var(--surface)] px-2 py-0.5 text-[11px] font-extrabold text-[var(--dim)]">
                終了して非表示
                <span className="font-mono">{beaconCounts.hidden}</span>
              </li>
            </ul>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                aria-pressed={dummyPlaying}
                onClick={() => setDummyPlaying((v) => !v)}
                className="flex items-center gap-1 rounded-full bg-[var(--amber)] px-3 py-1 text-xs font-extrabold text-white"
              >
                {dummyPlaying ? (
                  <Pause size={13} aria-hidden="true" />
                ) : (
                  <Play size={13} aria-hidden="true" />
                )}
                {dummyPlaying ? "自動再生を止める" : "自動再生"}
              </button>
              {[480, 570, 600, 660, 720, 900, 1080].map((minutes) => {
                const label = `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
                return (
                  <button
                    key={minutes}
                    type="button"
                    aria-label={`基準時刻を${label}にする`}
                    aria-pressed={baselineMinutes === minutes}
                    onClick={() => {
                      setBaselineMinutes(minutes);
                      setDummyPlaying(false);
                    }}
                    className={`rounded-full px-2.5 py-1 font-mono text-xs font-extrabold ${
                      baselineMinutes === minutes
                        ? "bg-[var(--text)] text-[var(--bg)]"
                        : "bg-[var(--surface)] text-[var(--dim)]"
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {radarMode && (
        <div className="mt-3 rounded-[var(--radius)] border border-[#14532d] bg-[#0b1f14] px-3.5 py-3 text-[#dcfce7]">
          <h3 className="flex items-center gap-1.5 font-extrabold text-[#bbf7d0]">
            <Radio size={17} aria-hidden="true" />
            近い反応（進行中・迫っている順→お気に入り→その他、近い順）
          </h3>
          {nearestReactions.length > 0 ? (
            <ul className="mt-2 grid gap-1.5">
              {nearestReactions.map(({ group, beacon, meters, angleDeg }) => {
                const head = [...group.items].sort((a, b) =>
                  compareByTiming(a, b, reference),
                )[0];
                return (
                  <li key={group.key}>
                    <button
                      type="button"
                      aria-label={`${group.boothName} ${head ? personLabel(head) : ""} 現在地から概算${formatDistance(meters)} マップ上で${mapDirection(angleDeg)}方向 ${beacon.label}の詳細を表示`}
                      onClick={() =>
                        handleSelect(selectedGroup?.key === group.key ? null : group.key)
                      }
                      className="flex w-full items-center gap-2.5 rounded-xl bg-white/5 px-3 py-2 text-left"
                    >
                      <BeaconMark
                        tier={beacon.tier}
                        size={26}
                        color={favMeta(group.maxLevel).color}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-extrabold">
                          {head ? personLabel(head) : group.boothName}
                          {group.items.length > 1 ? ` 他${group.items.length - 1}人` : ""}
                        </span>
                        <span className="block truncate text-xs text-[#86efac]">
                          {group.boothName}
                          {group.hallLabel ? ` · ${group.hallLabel}` : ""}
                          {group.boothNumber ? ` ブース${group.boothNumber}` : ""} ·{" "}
                          {beacon.symbol}
                          {beacon.label}
                        </span>
                      </span>
                      <span className="flex shrink-0 items-center gap-1 font-mono text-sm font-extrabold text-[#bbf7d0]">
                        <Navigation
                          size={15}
                          aria-hidden="true"
                          style={{ transform: `rotate(${angleDeg + 90}deg)` }}
                        />
                        {formatDistance(meters)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="mt-1.5 text-sm leading-relaxed text-[#86efac]">
              {gpsFix && !gpsInMap
                ? "現在地が会場マップの外にあるため、距離は出せません。会場に近づくと反応一覧が出ます。"
                : "現在地を表示すると、近い反応を距離つきで並べます。今は会場中央を中心に掃引しています。"}
            </p>
          )}
          <p className="mt-2 text-xs leading-relaxed text-[#86efac]">
            距離と方向は、ピンの概算位置とGPSからの目安です（矢印はマップ上の方向）。掃引ビームが通るたびにビーコンが光ります。見た済みのブースは反応一覧から外れます。
          </p>
        </div>
      )}

      <div className="mt-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3.5 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="flex items-center gap-1.5 font-extrabold">
            <LocateFixed size={18} className="text-[#1a73e8]" />
            GPS現在地
          </h3>
          {gps.kind === "active" || gps.kind === "requesting" ? (
            <button
              type="button"
              onClick={stopGps}
              className="rounded-full border border-[var(--border)] px-3.5 py-1.5 text-sm font-bold text-[var(--dim)]"
            >
              GPS停止
            </button>
          ) : (
            <button
              type="button"
              onClick={() => startGps(false)}
              className="rounded-full bg-[#1a73e8] px-4 py-1.5 text-sm font-extrabold text-white"
            >
              現在地を表示
            </button>
          )}
          <button
            type="button"
            aria-pressed={follow}
            onClick={() => {
              if (follow) {
                setFollow(false);
              } else {
                startGps(true);
              }
            }}
            className={`flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-sm font-extrabold ${
              follow
                ? "border-transparent bg-[#1a73e8] text-white"
                : "border-[var(--border)] text-[var(--dim)]"
            }`}
          >
            <Navigation size={15} fill={follow ? "currentColor" : "none"} />
            現在地に追従 {follow ? "オン" : "オフ"}
          </button>
          {gpsFix && gpsInMap && !gpsInView && (
            <button
              type="button"
              onClick={() => centerOnFix(gpsFix)}
              className="rounded-full bg-[var(--surface2)] px-3.5 py-1.5 text-sm font-extrabold"
            >
              現在地へ移動
            </button>
          )}
        </div>
        {nearestHall && nearestHall.distance <= 120 && core.where().hall !== String(nearestHall.hall) && (
          <button
            type="button"
            onClick={() => core.setHere(String(nearestHall.hall))}
            className="mt-2 flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-extrabold text-[var(--on-accent)]"
          >
            <Watch size={15} aria-hidden="true" />
            ホール{nearestHall.hall}を現在地にする（StopWatchにも送る）
          </button>
        )}
        <p role="status" className="mt-2 text-sm font-bold leading-relaxed">
          {gps.kind === "idle" &&
            "「現在地を表示」を押すと、位置情報の許可を求めてマップ上に青い点で現在地を示します。"}
          {gps.kind === "requesting" && "位置情報を取得しています…"}
          {gps.kind === "unsupported" &&
            "この端末・ブラウザでは位置情報が使えません。マップ自体はそのまま使えます。"}
          {gps.kind === "denied" &&
            "位置情報が許可されませんでした。端末やブラウザの設定でこのアプリの位置情報を許可すると現在地を表示できます。マップ自体はそのまま使えます。"}
          {gps.kind === "unavailable" && `${gps.message}マップ自体はそのまま使えます。`}
          {gpsFix &&
            (gpsInMap
              ? `現在地を表示中（精度 ±${Math.round(gpsFix.accuracy)}m・${String(
                  gpsFix.at.getHours(),
                ).padStart(2, "0")}:${String(gpsFix.at.getMinutes()).padStart(2, "0")}:${String(
                  gpsFix.at.getSeconds(),
                ).padStart(2, "0")}時点）${
                  nearestHall && nearestHall.distance <= 120
                    ? `。いちばん近いのはホール${nearestHall.hall}付近（中心から${formatDistance(nearestHall.distance)}）です。`
                    : "。"
                }${gpsInView ? "" : "現在地は表示範囲の外にあります。"}`
              : `現在地は会場マップの範囲外です${
                  nearestHall
                    ? `（いちばん近いホール${nearestHall.hall}から${formatDistance(nearestHall.distance)}）`
                    : ""
                }。幕張メッセに着くとマップ上に青い点が現れます。`)}
        </p>
        <p className="mt-1 text-xs leading-relaxed text-[var(--dim)]">
          現在地は、OpenStreetMapの建物の位置に合わせて表示しています。屋内ではGPS自体もずれるため、ホール単位の目安として使ってください。追従をオンにすると移動に合わせてマップが現在地を中心に保ちます（手でドラッグ・ズームすると追従はオフになります）。
        </p>
      </div>

      <details className="mt-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3.5">
        <summary className="flex min-h-12 cursor-pointer items-center text-sm font-extrabold">
          記号と地図の見方
        </summary>
        <div className="pb-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="text-lg font-extrabold">会場図</h2>
        <p className="font-mono text-xs text-[var(--dim)]">
          ビーコン {visiblePlaced.length}か所
          {visibleUnplaced.length > 0
            ? ` / ホール未確認 ${visibleUnplaced.length}か所`
            : ""}
          {hiddenCount > 0 ? ` / 終了して非表示 ${hiddenCount}か所` : ""}
        </p>
      </div>
      <p className="mt-1 flex items-start gap-1.5 text-sm font-bold text-[var(--amber)]">
        <AlertTriangle size={16} className="mt-0.5 shrink-0" />
        ピンのホール内位置は、ブース番号順の格子配置による概算です（絞り込みで位置は動きません）。実際のブース位置とは異なる場合があります。メインステージのピンはイベントホールに立てています。
      </p>

      <p className="mt-1.5 text-center text-xs text-[var(--dim)]">
        ビーコンをタップすると、画面の下に小さいポップアップで誰の何かと何分後かが出ます（マップは動きません）。もう一度タップすると閉じます。ドラッグで移動、ピンチ／ホイール／＋−ボタンで拡大縮小できます。ピンの大きさはズームしても変わりません。
        <br />
        上が北ホール9〜11、下がホール1〜8です（3D地図・StopWatchと同じ向き。本当の北は右下の矢印）。
      </p>

      <div className="mt-3 grid gap-2.5 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3.5 py-3 text-sm font-bold sm:grid-cols-2">
        <div>
          <p className="text-xs font-extrabold text-[var(--dim)]">色＝お気に入りレベル（ブース内の最高レベル）</p>
          <ul className="mt-1.5 flex flex-wrap gap-x-3.5 gap-y-1.5" aria-label="色の凡例">
            {FAV_LEVELS.map((meta) => (
              <li key={meta.level} className="flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="flex h-6 w-6 items-center justify-center rounded-full text-white"
                  style={{ backgroundColor: meta.color }}
                >
                  {meta.level >= 1 ? (
                    <span className="flex items-center text-[10px] font-extrabold">
                      <Star size={10} fill="currentColor" />
                      {meta.level}
                    </span>
                  ) : (
                    <Radio size={12} />
                  )}
                </span>
                {meta.label}
              </li>
            ))}
          </ul>
        </div>
        <div>
          <p className="text-xs font-extrabold text-[var(--dim)]">
            記号・形＝イベントの迫り具合（基準時刻から）
          </p>
          <ul
            className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1.5"
            aria-label="記号と形の凡例"
          >
            {URGENCY_LEGEND.map((entry) => (
              <li key={entry.tier} className="flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="relative flex h-9 w-9 shrink-0 items-center justify-center"
                  style={{
                    opacity: entry.tier === "later" || entry.tier === "unknown" ? 0.6 : 1,
                  }}
                >
                  {entry.tier === "ongoing" && (
                    <span className="absolute h-9 w-9 rounded-full border-[3px] border-[#475569] opacity-70" />
                  )}
                  {entry.tier === "soon30" && (
                    <span className="absolute h-9 w-9 rounded-full border-4 border-[#475569] opacity-60" />
                  )}
                  <BeaconMark
                    tier={entry.tier}
                    size={
                      entry.tier === "dot"
                        ? 18
                        : entry.tier === "later" || entry.tier === "unknown"
                          ? 26
                          : 30
                    }
                    color="#475569"
                  />
                </span>
                <span>
                  <span aria-hidden="true" className="mr-0.5 font-extrabold">
                    {entry.symbol}
                  </span>
                  {entry.label}
                  {entry.tier === "ongoing" ? "（点滅する二重リング）" : ""}
                  {entry.tier === "soon30" ? "（太いリング）" : ""}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-1.5 text-xs font-bold text-[var(--dim)]">
            左上の数字バッジ＝出演登録数、右上の★数字＝お気に入りレベル、!と破線リング＝未確認を含む（バッジは拡大時と★▲●のときだけ出ます）
          </p>
        </div>
        <div className="sm:col-span-2">
          <p className="text-xs font-extrabold text-[var(--dim)]">ビーコンの建て方ルール</p>
          <ul className="mt-1.5 list-disc space-y-1 pl-5 text-xs font-bold leading-relaxed text-[var(--dim)]">
            <li>位置はホールとブース番号で決まる固定の格子配置（概算）。絞り込みや他のビーコンの表示・非表示で動きません。</li>
            <li>重なったら★▲●が一番上、次にお気に入りの点、○？は下。全体表示では○？が小さい点に間引かれ、拡大すると戻ります。</li>
            <li>お気に入りはイベント時間外でも点で常時表示し、次の出番が○（1時間より先）か？（未発表）かを小さいバッジで示します。全部終了すると点は薄くなります。</li>
            <li>全員見た済みのブースは✓になり、レーダーの反応一覧から外れます。終了した通常ブースは消えます。</li>
            <li>レーダーモードでは現在地（なければ会場中央）から掃引ビームが回り、通るたびにビーコンが光って、近い反応が距離つきで並びます。</li>
          </ul>
        </div>
      </div>

        </div>
      </details>

      {visibleUnplaced.length > 0 && (
        <div className="mt-4 rounded-[var(--radius)] border border-dashed border-[var(--amber-border)] bg-[var(--surface)] p-3.5">
          <h3 className="flex items-center gap-1.5 font-extrabold text-[var(--amber)]">
            <MapPin size={17} />
            ホール未確認のためピンが立てられません
          </h3>
          <div className="mt-2 flex flex-wrap gap-2">
            {visibleUnplaced.map(({ group, beacon }) => {
              const meta = favMeta(group.maxLevel);
              return (
                <button
                  key={group.key}
                  type="button"
                  aria-pressed={selectedGroup?.key === group.key}
                  aria-label={`${group.boothName} ホール未確認 出演${group.items.length}件 お気に入りレベル${group.maxLevel}（${meta.label}） ${beacon.symbol}${beacon.label}の詳細を表示`}
                  onClick={() =>
                    handleSelect(selectedGroup?.key === group.key ? null : group.key)
                  }
                  className={`flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-sm font-bold ${
                    selectedGroup?.key === group.key
                      ? "border-transparent bg-[var(--amber)] text-white"
                      : "border-[var(--amber-border)] bg-[var(--amber-bg)] text-[var(--amber)]"
                  }`}
                  style={{ opacity: beacon.opacity }}
                >
                  <BeaconMark
                    tier={beacon.tier}
                    size={beacon.mode === "dot" ? 18 : 26}
                    color={meta.color}
                  />
                  {group.boothName}
                  {group.maxLevel >= 1 && <span>{meta.label}</span>}
                  <span className="font-mono text-xs">×{group.items.length}</span>
                  <span className="text-xs">{beacon.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {selectedGroup && selectedItems[0] && (
        <TapPopup
          item={selectedItems[0]}
          place={`${selectedGroup.boothName} · ${selectedGroup.hallLabel ?? "ホール未確認"}${
            selectedGroup.boothNumber ? ` ブース${selectedGroup.boothNumber}` : ""
          }`}
          timingLabel={
            selectedItems[0].eventDate && selectedItems[0].startTime
              ? timingDetail(selectedItems[0], reference)
              : null
          }
          extraCount={selectedItems.length - 1}
          dummy={dummyMode}
          onClose={() => handleSelect(null)}
          onOpenDetail={() => setDetailOpen(true)}
        />
      )}
      {selectedGroup && detailOpen && (
        <DetailSheet
          title={`${selectedGroup.boothName} · ${selectedGroup.hallLabel ?? "ホール未確認"}${
            selectedGroup.boothNumber ? ` ブース${selectedGroup.boothNumber}` : ""
          }`}
          onClose={() => setDetailOpen(false)}
        >
          {selectedItems.map((item) => (
            <AppearanceCard
              key={item.id}
              item={item}
              dummy={dummyMode}
              timingLabel={timingText(item, reference)}
              onToggleVisited={() => onToggleVisited(item)}
              onSetLevel={(level) => onSetLevel(item, level)}
              onEdit={() => {
                setDetailOpen(false);
                onEdit(item);
              }}
              onDelete={() => {
                setDetailOpen(false);
                onDelete(item);
              }}
            />
          ))}
        </DetailSheet>
      )}

      <p className="mt-6 text-center text-xs leading-relaxed text-[var(--dim)]">
        地図 ©{" "}
        <a
          href="https://www.openstreetmap.org/copyright"
          target="_blank"
          rel="noreferrer"
          className="font-bold underline"
        >
          OpenStreetMap
        </a>{" "}
        の協力者。ホールの枠は建物と公式の寸法から描いた目安です。
        <br />
        ピンのホール内位置は概算のため、当日は公式の会場マップでブース位置を確認してください。
      </p>
    </section>
  );
}

function PlaceButtons({ item }: { item: Item }) {
  if (core.trial()) return null;
  const cls =
    "flex items-center gap-1 rounded-full bg-[var(--surface2)] px-3 py-1.5 text-sm font-bold";
  return (
    <>
      {item.hall && (
        <button type="button" className={cls} onClick={() => core.showOnMap(item)}>
          <Box size={14} aria-hidden="true" />
          3Dで見る
        </button>
      )}
      {item.boothNumber && (
        <button type="button" className={cls} onClick={() => core.place(item)}>
          <MapPin size={14} aria-hidden="true" />
          場所を付ける
        </button>
      )}
    </>
  );
}

// マップの画面。3D地図（実際の地図の上の会場）・会場図（元版のマップ）・レーダー（StopWatchと同じ絵）
const MAP_MODES = [
  { id: "real", label: "3D地図", Icon: Box },
  { id: "venue", label: "会場図", Icon: MapIcon },
  { id: "radar", label: "レーダー", Icon: Radio },
] as const;
const PIN_SHAPE: Partial<Record<UrgencyTier, string>> = {
  ongoing: "live",
  soon30: "soon30",
  soon60: "soon60",
  later: "later",
  unknown: "unknown",
};

function MapTab(props: Parameters<typeof VenueMap>[0] & { items: Item[] }) {
  const { items, placedGroups, unplacedGroups, selectedBoothKey, onSelect } = props;
  useCore();
  const trial = core.trial();
  const view = core.view();
  const mode = trial ? (view === "radar" ? "radar" : "real") : view;
  const sel = core.sel();
  const [detailOpen, setDetailOpen] = useState(false);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    core.onPin = (key) => {
      setDetailOpen(false);
      onSelect(key);
    };
  }, [onSelect]);

  // ブースの代表: 好きな順、同じなら出番の早い順（ビーコンの名前とポップアップでそろえる）
  const headFirst = (a: Item, b: Item) =>
    favLevelOf(b) - favLevelOf(a) || compareByTiming(a, b, now);
  const pins = useMemo(
    () =>
      placedGroups.flatMap((group) => {
        const pos = pinPosition(group);
        const shape = PIN_SHAPE[groupUrgency(group, now).tier];
        if (!pos || !shape || group.items.every((i) => i.visitedAt != null)) return [];
        const head = [...group.items].sort(headFirst)[0]!;
        const more = group.items.length > 1 ? ` 他${group.items.length - 1}人` : "";
        const name = group.maxLevel ? personLabel(head) : group.boothName;
        return [
          {
            key: group.key,
            hall: groupHallId(group),
            ...toVenue((pos.left / 100) * MAP_W, (pos.top / 100) * MAP_H),
            lv: group.maxLevel,
            svg: symbol(shape, group.maxLevel),
            name: name + more,
            label: `${group.boothName} ${personLabel(head)}${more}の詳細を表示`,
            sel: group.key === selectedBoothKey,
          },
        ];
      }),
    // core.version(): ブースの場所を付けたときも作り直す
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [placedGroups, now, selectedBoothKey, core.venue()],
  );
  useEffect(() => {
    if (mode === "real") core.setPins(pins);
  }, [pins, mode]);

  const group = selectedBoothKey
    ? [...placedGroups, ...unplacedGroups].find((g) => g.key === selectedBoothKey)
    : undefined;
  const people = group ? [...group.items].sort(headFirst) : [];
  const place = group
    ? `${group.boothName} · ${group.hallLabel ?? "ホール未確認"}${group.boothNumber ? ` ブース${group.boothNumber}` : ""}`
    : "";

  // 下の一覧: 地図で選んだホールの人。選んでいなければ、まだ見ていないお気に入りを出番の早い順に
  const area = sel?.kind === "hall" ? sel : null;
  const list = area
    ? items.filter((i) => {
        const n = resolveHallNumber(i);
        return (resolveVenue(i, n) === "mainStage" ? "EV" : trial ? i.hall?.replace(/\D/g, "") : String(n)) === area.id;
      })
    : items.filter(
        (i) => favLevelOf(i) >= 1 && i.visitedAt == null && itemUrgency(i, now).tier !== "past",
      );
  const rows = [...list].sort((a, b) =>
    area ? favLevelOf(b) - favLevelOf(a) || compareByTiming(a, b, now) : compareByTiming(a, b, now),
  );

  return (
    <section aria-label="マップ" className="mt-2">
      <div
        role="group"
        aria-label="マップの種類"
        className="mx-auto mb-2 grid max-w-xl overflow-hidden rounded-full border border-[var(--border)] bg-[var(--surface)]"
        style={{ gridTemplateColumns: `repeat(${trial ? 2 : 3}, 1fr)` }}
      >
        {MAP_MODES.filter((m) => !trial || m.id !== "venue").map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            data-v={id}
            aria-pressed={mode === id}
            onClick={() => {
              onSelect(null);
              core.show(id);
            }}
            className={`flex h-11 items-center justify-center gap-1.5 text-sm font-extrabold ${
              mode === id ? "bg-[var(--accent)] text-[var(--on-accent)]" : "text-[var(--dim)]"
            }`}
          >
            <Icon size={16} aria-hidden="true" />
            {trial && id === "real" ? "仮の地図" : label}
          </button>
        ))}
      </div>

      {mode === "venue" && !core.placing() ? (
        <VenueMap {...props} />
      ) : (
        <>
          <Slot id="home" />
          <div className="mt-3 flex min-h-11 items-center gap-2">
            <h2 id="homeTitle" className="text-base font-extrabold">
              {area ? `${area.name}（${rows.length}人）` : "次の出番"}
            </h2>
            {area && (
              <>
                {core.where().hall !== area.id && (
                  <button
                    type="button"
                    id="hereBtn"
                    onClick={() => core.setHere(area.id)}
                    className="ml-auto h-10 rounded-full bg-[var(--accent)] px-4 text-sm font-extrabold text-[var(--on-accent)]"
                  >
                    ここにいる
                  </button>
                )}
                <button
                  type="button"
                  aria-label="ホールの選択をやめる"
                  onClick={() => core.pick(area.id)}
                  className={`flex h-10 w-10 items-center justify-center rounded-full bg-[var(--surface2)] ${core.where().hall === area.id ? "ml-auto" : ""}`}
                >
                  <X size={17} />
                </button>
              </>
            )}
          </div>
          {rows.length === 0 ? (
            <p className="rounded-[var(--radius)] border border-dashed border-[var(--border)] bg-[var(--surface)] px-3 py-3 text-sm font-bold text-[var(--dim)]">
              {area
                ? "このホールと分かっている人は、今の絞り込みの中にはいません。"
                : "「推しを選ぶ」で★を付けると、ここに出番の早い順で並びます。"}
            </p>
          ) : (
            <div
              id="next"
              className="divide-y divide-[var(--border)] overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)]"
            >
              {rows.map((item) => (
                <AppearanceRow
                  key={item.id}
                  item={item}
                  hint={[item.startTime ? timingText(item, now) : "時間未発表", core.away(item)].filter(Boolean).join("・")}
                  onToggleVisited={() => props.onToggleVisited(item)}
                  onSetLevel={(level) => props.onSetLevel(item, level)}
                  onEdit={() => props.onEdit(item)}
                  onDelete={() => props.onDelete(item)}
                />
              ))}
            </div>
          )}
          {people[0] && (
            <TapPopup
              item={people[0]}
              place={place}
              timingLabel={
                people[0].eventDate && people[0].startTime ? timingDetail(people[0], now) : null
              }
              extraCount={people.length - 1}
              onClose={() => onSelect(null)}
              onOpenDetail={() => setDetailOpen(true)}
            />
          )}
          {people[0] && detailOpen && (
            <DetailSheet title={place} onClose={() => setDetailOpen(false)}>
              {people.map((item) => (
                <AppearanceCard
                  key={item.id}
                  item={item}
                  timingLabel={timingText(item, now)}
                  onToggleVisited={() => props.onToggleVisited(item)}
                  onSetLevel={(level) => props.onSetLevel(item, level)}
                  onEdit={() => {
                    setDetailOpen(false);
                    props.onEdit(item);
                  }}
                  onDelete={() => {
                    setDetailOpen(false);
                    props.onDelete(item);
                  }}
                />
              ))}
            </DetailSheet>
          )}
        </>
      )}
    </section>
  );
}

function LevelPicker({
  item,
  onSetLevel,
}: {
  item: Item;
  onSetLevel: (level: FavLevel) => void;
}) {
  const level = favLevelOf(item);
  const meta = favMeta(level);
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-x-1 gap-y-1">
      <span className="text-xs font-extrabold text-[var(--dim)]">お気に入り</span>
      <button
        type="button"
        aria-label={`${personLabel(item)}のお気に入りをなしにする`}
        aria-pressed={level === 0}
        onClick={() => onSetLevel(0)}
        className={`rounded-full px-2 py-1 text-xs font-extrabold ${
          level === 0
            ? "bg-[#64748b] text-white"
            : "bg-[var(--surface2)] text-[var(--dim)]"
        }`}
      >
        なし
      </button>
      {([1, 2, 3] as FavLevel[]).map((n) => {
        const filled = n <= level;
        return (
          <button
            key={n}
            type="button"
            aria-label={`${personLabel(item)}のお気に入りをレベル${n}（${favMeta(n).label}）にする`}
            aria-pressed={level === n}
            onClick={() => onSetLevel(n)}
            className="flex h-9 w-8 items-center justify-center rounded-full"
            style={{ color: filled ? meta.color : "var(--dim)" }}
          >
            <Star size={21} fill={filled ? "currentColor" : "none"} />
          </button>
        );
      })}
      {level >= 1 && (
        <span
          className="rounded-full px-2 py-0.5 text-xs font-extrabold text-white"
          style={{ backgroundColor: meta.color }}
        >
          {meta.label} Lv{level}
        </span>
      )}
    </div>
  );
}


// One-line list row: name / booth / place only. Everything else
// (出番, status, note, favorite level, edit/delete) lives in the
// tap-to-expand detail so the list stays scannable.
function AppearanceRow({
  item,
  hint,
  onToggleVisited,
  onSetLevel,
  onEdit,
  onDelete,
}: {
  item: Item;
  hint?: string; // 名前の下の小さい行（残り時間と、現在地からの向き・距離）
  onToggleVisited: () => void;
  onSetLevel: (level: FavLevel) => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const [open, setOpen] = useState(false);
  const level = favLevelOf(item);
  const unconfirmed = item.status === "unconfirmed";
  const hallNumber = resolveHallNumber(item);
  const place =
    [
      hallNumber != null ? `ホール${hallNumber}` : item.hall,
      item.boothNumber,
    ]
      .filter(Boolean)
      .join(" ") || null;
  const slotKnown = item.startTime != null;
  return (
    <div data-row={item.id}>
      <button
        type="button"
        aria-expanded={open}
        aria-label={`${personLabel(item)} ${item.boothName} ${place ?? "場所未確認"} の詳細を${open ? "閉じる" : "開く"}`}
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-11 w-full items-center gap-1.5 px-2.5 py-2 text-left"
      >
        {level >= 1 && (
          <Star
            size={13}
            fill="currentColor"
            aria-hidden="true"
            className="shrink-0"
            style={{ color: favMeta(level).color }}
          />
        )}
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-1.5">
            <span
              className={`${hint ? "max-w-[60%]" : "max-w-[50%]"} shrink-0 truncate text-[15px] font-extrabold leading-tight ${
                item.personName ? "" : "text-[var(--dim)]"
              }`}
            >
              {personLabel(item)}
            </span>
            <span className="min-w-0 flex-1 truncate text-sm font-bold leading-tight text-[var(--dim)]">
              {item.boothName}
            </span>
          </span>
          {hint && (
            <span className="mt-0.5 block truncate text-xs font-bold text-[var(--accent-text)]">{hint}</span>
          )}
        </span>
        {unconfirmed && (
          <span className="shrink-0 rounded border border-[var(--amber-border)] bg-[var(--amber-bg)] px-1 text-[10px] font-extrabold leading-tight text-[var(--amber)]">
            未
          </span>
        )}
        {place ? (
          <span className="shrink-0 font-mono text-xs font-bold leading-tight">
            {place}
          </span>
        ) : (
          <span className="shrink-0 text-xs font-bold leading-tight text-[var(--amber)]">
            場所未確認
          </span>
        )}
        {item.visitedAt != null && (
          <span
            aria-label="見た済み"
            className="flex shrink-0 items-center gap-0.5 rounded-full bg-[var(--ok-bg)] px-1.5 py-px text-[10px] font-extrabold leading-tight text-[var(--ok)]"
          >
            <Check size={10} aria-hidden="true" />
            見た
          </span>
        )}
        <ChevronRight
          size={15}
          aria-hidden="true"
          className={`shrink-0 text-[var(--dim)] transition-transform ${open ? "rotate-90" : ""}`}
        />
      </button>
      {open && (
        <div className="px-2.5 pb-2.5">
          <p
            className={`flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg px-2.5 py-1.5 ${
              slotKnown
                ? "bg-[var(--accent-soft)] text-[var(--accent-text)]"
                : "bg-[var(--amber-bg)] text-[var(--amber)]"
            }`}
          >
            <span className="flex items-center gap-1 text-xs font-extrabold">
              <Clock size={13} aria-hidden="true" />
              出番
            </span>
            <span className="font-mono text-sm font-extrabold leading-none">
              {item.eventDate ? dateLabel(item.eventDate) : "出演日未定"}
            </span>
            {item.startTime ? (
              <span className="font-mono text-lg font-extrabold leading-none">
                {item.startTime}
                {item.endTime && (
                  <span className="text-sm font-bold">–{item.endTime}</span>
                )}
              </span>
            ) : (
              <span className="text-sm font-extrabold leading-none">時間未発表</span>
            )}
            <span className="ml-auto flex items-center gap-1 text-xs font-extrabold">
              {unconfirmed ? (
                <>
                  <AlertTriangle size={12} aria-hidden="true" />
                  未確認
                </>
              ) : (
                <>
                  <Check size={12} aria-hidden="true" />
                  確認済み
                </>
              )}
            </span>
          </p>
          {(item.hall || item.boothNumber) && (
            <p className="mt-1.5 flex items-center gap-1 text-sm">
              <MapPin size={13} className="shrink-0 text-[var(--accent-text)]" />
              <span className="font-mono font-bold">
                {[item.hall, item.boothNumber ? `ブース${item.boothNumber}` : null]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </p>
          )}
          {item.eventTitle && (
            <p className="mt-1 flex items-center gap-1 text-sm font-bold">
              <Flag size={13} className="shrink-0 text-[var(--accent-text)]" />
              {item.eventTitle}
            </p>
          )}
          {item.note && <p className="mt-1 text-sm text-[var(--dim)]">{item.note}</p>}
          <LevelPicker item={item} onSetLevel={onSetLevel} />
          <div className="mt-1.5 flex flex-wrap items-center gap-1">
            <button
              type="button"
              aria-pressed={item.visitedAt != null}
              aria-label={
                item.visitedAt != null
                  ? `${personLabel(item)}の見たチェックを外す`
                  : `${personLabel(item)}を見たことにする`
              }
              onClick={onToggleVisited}
              className={`flex items-center gap-1 rounded-full px-3 py-1.5 text-sm font-extrabold ${
                item.visitedAt != null
                  ? "bg-[var(--ok-bg)] text-[var(--ok)]"
                  : "bg-[var(--surface2)] text-[var(--dim)]"
              }`}
            >
              <Eye size={14} aria-hidden="true" />
              {item.visitedAt != null ? "見た済み" : "見た"}
            </button>
            {item.sourceUrl && (
              <a
                href={item.sourceUrl}
                target="_blank"
                rel="noreferrer"
                aria-label={`${personLabel(item)}の出典を開く`}
                className="flex items-center gap-1 rounded-full bg-[var(--surface2)] px-3 py-1.5 text-sm font-bold"
              >
                <ExternalLink size={14} />
                出典
              </a>
            )}
            <PlaceButtons item={item} />
            <span className="flex-1" />
            <button
              type="button"
              aria-label={`${personLabel(item)}を編集`}
              onClick={onEdit}
              className="flex items-center gap-1 rounded-full px-3 py-1.5 text-sm font-bold text-[var(--dim)]"
            >
              <Pencil size={14} />
              編集
            </button>
            <button
              type="button"
              aria-label={`${personLabel(item)}を削除`}
              onClick={onDelete}
              className="flex items-center gap-1 rounded-full px-3 py-1.5 text-sm font-bold text-[var(--dim)]"
            >
              <Trash2 size={14} />
              削除
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// Every card carries its 出番 (appearance slot) as a strip across the
// top: 出演日 + 登場・イベント時間, always shown regardless of the
// date filter or sort order. Unannounced parts say so plainly
// (出演日未定 / 時間未発表) instead of being hidden or guessed.
function AppearanceCard({
  item,
  timingLabel,
  dummy = false,
  onToggleVisited,
  onSetLevel,
  onEdit,
  onDelete,
}: {
  item: Item;
  timingLabel?: string;
  // Dummy-time test copy: the slot shown is made up, so editing,
  // deleting, and level changes are disabled to keep the fake time
  // from ever being saved over the real registration.
  dummy?: boolean;
  onToggleVisited?: () => void;
  onSetLevel: (level: FavLevel) => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const unconfirmed = item.status === "unconfirmed";
  const location = [item.hall, item.boothNumber ? `ブース${item.boothNumber}` : null]
    .filter(Boolean)
    .join(" · ");
  const slotKnown = item.startTime != null;
  return (
    <article
      className={`rounded-[var(--radius)] border bg-[var(--surface)] p-3.5 ${
        unconfirmed
          ? "border-dashed border-[var(--amber-border)]"
          : "border-[var(--border)]"
      }`}
    >
      <p
        className={`flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl px-3 py-2 ${
          slotKnown
            ? "bg-[var(--accent-soft)] text-[var(--accent-text)]"
            : "bg-[var(--amber-bg)] text-[var(--amber)]"
        }`}
      >
        <span className="flex items-center gap-1 text-xs font-extrabold">
          <Clock size={14} aria-hidden="true" />
          出番
        </span>
        {dummy && (
          <span className="flex items-center gap-0.5 rounded-full bg-[var(--amber)] px-1.5 py-0.5 text-[10px] font-extrabold text-white">
            <FlaskConical size={10} aria-hidden="true" />
            ダミー
          </span>
        )}
        <span className="font-mono text-base font-extrabold leading-none">
          {item.eventDate ? dateLabel(item.eventDate) : "出演日未定"}
        </span>
        {item.startTime ? (
          <span className="font-mono text-xl font-extrabold leading-none">
            {item.startTime}
            {item.endTime && (
              <span className="text-base font-bold">–{item.endTime}</span>
            )}
          </span>
        ) : (
          <span className="text-base font-extrabold leading-none">時間未発表</span>
        )}
        {timingLabel && (
          <span className="ml-auto rounded-md bg-[var(--surface)] px-1.5 py-0.5 text-[11px] font-extrabold leading-tight text-[var(--text)]">
            {timingLabel}
          </span>
        )}
      </p>

      <div className="mt-2.5 min-w-0">
        <h3
          className={`text-lg font-extrabold leading-snug ${
            item.personName ? "" : "text-[var(--dim)]"
          }`}
        >
          {personLabel(item)}
        </h3>
        {!dummy && <LevelPicker item={item} onSetLevel={onSetLevel} />}

        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-bold">{item.boothName}</span>
          {unconfirmed ? (
            <span className="flex items-center gap-0.5 rounded-full bg-[var(--amber-bg)] px-2 py-0.5 text-xs font-extrabold text-[var(--amber)]">
              <AlertTriangle size={12} />
              未確認
            </span>
          ) : (
            <span className="flex items-center gap-0.5 rounded-full bg-[var(--ok-bg)] px-2 py-0.5 text-xs font-extrabold text-[var(--ok)]">
              <Check size={12} />
              確認済み
            </span>
          )}
        </p>

        <p className="mt-1 flex items-center gap-1 text-sm">
          <MapPin size={14} className="shrink-0 text-[var(--accent-text)]" />
          {location ? (
            <span className="font-mono font-bold">{location}</span>
          ) : (
            <span className="font-bold text-[var(--amber)]">ホール・ブース番号 未確認</span>
          )}
        </p>

        {item.eventTitle && (
          <p className="mt-1 flex items-center gap-1 text-sm font-bold">
            <Flag size={14} className="shrink-0 text-[var(--accent-text)]" />
            {item.eventTitle}
          </p>
        )}
        {item.note && <p className="mt-1 text-sm text-[var(--dim)]">{item.note}</p>}

        <div className="mt-2 flex flex-wrap items-center gap-1">
          {onToggleVisited && !dummy && (
            <button
              type="button"
              aria-pressed={item.visitedAt != null}
              aria-label={
                item.visitedAt != null
                  ? `${personLabel(item)}の見たチェックを外す`
                  : `${personLabel(item)}を見たことにする`
              }
              onClick={onToggleVisited}
              className={`flex items-center gap-1 rounded-full px-3 py-1.5 text-sm font-extrabold ${
                item.visitedAt != null
                  ? "bg-[var(--ok-bg)] text-[var(--ok)]"
                  : "bg-[var(--surface2)] text-[var(--dim)]"
              }`}
            >
              <Eye size={14} aria-hidden="true" />
              {item.visitedAt != null ? "見た済み" : "見た"}
            </button>
          )}
          {item.sourceUrl && (
            <a
              href={item.sourceUrl}
              target="_blank"
              rel="noreferrer"
              aria-label={`${personLabel(item)}の出典を開く`}
              className="flex items-center gap-1 rounded-full bg-[var(--surface2)] px-3 py-1.5 text-sm font-bold"
            >
              <ExternalLink size={14} />
              出典
            </a>
          )}
          {!dummy && <PlaceButtons item={item} />}
          <span className="flex-1" />
          {dummy ? (
            <span className="text-xs font-bold text-[var(--amber)]">
              ダミー表示中は編集・削除できません
            </span>
          ) : (
            <>
              <button
                type="button"
                aria-label={`${personLabel(item)}を編集`}
                onClick={onEdit}
                className="flex items-center gap-1 rounded-full px-3 py-1.5 text-sm font-bold text-[var(--dim)]"
              >
                <Pencil size={14} />
                編集
              </button>
              <button
                type="button"
                aria-label={`${personLabel(item)}を削除`}
                onClick={onDelete}
                className="flex items-center gap-1 rounded-full px-3 py-1.5 text-sm font-bold text-[var(--dim)]"
              >
                <Trash2 size={14} />
                削除
              </button>
            </>
          )}
        </div>
      </div>
    </article>
  );
}

// --- お気に入り選択モード -------------------------------------------------
// One big card at a time, sorted by level (unrated first). Four level
// buttons, or swipe the card: ←なし / ↓気になる / →好き / ↑本命.
// The deck is a snapshot of ids taken when the mode opens, so rating a
// card never reshuffles the remaining deck; levels save through the
// same setFavoriteLevel mutation the list and map use.
type PickDir = "left" | "down" | "right" | "up";
const LEVEL_BY_DIR: Record<PickDir, FavLevel> = {
  left: 0,
  down: 1,
  right: 2,
  up: 3,
};
const DIR_BY_LEVEL: Record<FavLevel, PickDir> = {
  0: "left",
  1: "down",
  2: "right",
  3: "up",
};
const DIR_VECTOR: Record<PickDir, { x: number; y: number }> = {
  left: { x: -1, y: 0 },
  down: { x: 0, y: 1 },
  right: { x: 1, y: 0 },
  up: { x: 0, y: -1 },
};

function PickMode({
  sourceItems,
  allItems,
  notice,
  onSetLevel,
  onClose,
}: {
  sourceItems: Item[];
  allItems: Item[];
  notice: string;
  onSetLevel: (item: Item, level: FavLevel) => void;
  onClose: (to?: ViewMode) => void;
}) {
  // Unrated (Lv0) first, stable within a level, so newly collected
  // registrations get sorted before re-checking existing favorites.
  const [sourceIds] = useState<number[]>(() =>
    [...sourceItems]
      .sort((a, b) => favLevelOf(a) - favLevelOf(b))
      .map((item) => item.id),
  );
  const [deckIds, setDeckIds] = useState<number[]>(sourceIds);
  const [index, setIndex] = useState(0);
  const [skippedIds, setSkippedIds] = useState<ReadonlySet<number>>(new Set());
  const [drag, setDrag] = useState<{ dx: number; dy: number } | null>(null);
  const [exit, setExit] = useState<{
    dx: number;
    dy: number;
    level: FavLevel | null; // null = skip
  } | null>(null);
  const dragStart = useRef<{ x: number; y: number } | null>(null);
  const exitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (exitTimer.current) clearTimeout(exitTimer.current);
    },
    [],
  );

  const byId = useMemo(() => new Map(allItems.map((item) => [item.id, item])), [allItems]);
  const total = deckIds.length;
  const currentId = deckIds[index];
  const current = currentId != null ? byId.get(currentId) : undefined;
  const nextId = deckIds[index + 1];
  const next = nextId != null ? byId.get(nextId) : undefined;
  const done = index >= total;

  // A row deleted elsewhere while the deck is open: step past it.
  useEffect(() => {
    if (!done && currentId != null && !current && !exit) {
      setIndex((i) => i + 1);
    }
  }, [done, currentId, current, exit]);

  const counts = useMemo(() => {
    const c: Record<FavLevel, number> = { 0: 0, 1: 0, 2: 0, 3: 0 };
    for (const item of allItems) c[favLevelOf(item)] += 1;
    return c;
  }, [allItems]);
  const honmeiNames = allItems
    .filter((item) => favLevelOf(item) === 3)
    .map((item) => personLabel(item));

  const advance = () => {
    setExit(null);
    setDrag(null);
    setIndex((i) => i + 1);
  };

  const commit = (level: FavLevel) => {
    if (!current || exit) return;
    onSetLevel(current, level);
    setSkippedIds((prev) => {
      if (!prev.has(current.id)) return prev;
      const copy = new Set(prev);
      copy.delete(current.id);
      return copy;
    });
    const v = DIR_VECTOR[DIR_BY_LEVEL[level]];
    setExit({ dx: v.x * 440, dy: v.y * 440, level });
    exitTimer.current = setTimeout(advance, 230);
  };

  const skip = () => {
    if (!current || exit) return;
    setSkippedIds((prev) => new Set(prev).add(current.id));
    setExit({ dx: 0, dy: 320, level: null });
    exitTimer.current = setTimeout(advance, 230);
  };

  const back = () => {
    if (exit || index === 0) return;
    setDrag(null);
    setIndex((i) => i - 1);
  };

  const restart = (ids: number[]) => {
    setDeckIds(ids);
    setIndex(0);
    setSkippedIds(new Set());
    setDrag(null);
    setExit(null);
  };

  // Keyboard: arrows pick a level, S skips, Z goes back.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && /INPUT|TEXTAREA|SELECT/.test(target.tagName)) return;
      if (e.key === "ArrowLeft") commit(0);
      else if (e.key === "ArrowDown") commit(1);
      else if (e.key === "ArrowRight") commit(2);
      else if (e.key === "ArrowUp") commit(3);
      else if (e.key === "s" || e.key === "S") skip();
      else if (e.key === "z" || e.key === "Z" || e.key === "Backspace") back();
      else if (e.key === "Escape") onClose();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (exit) return;
    if ((e.target as HTMLElement).closest("a,button")) return;
    dragStart.current = { x: e.clientX, y: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ dx: 0, dy: 0 });
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragStart.current) return;
    setDrag({ dx: e.clientX - dragStart.current.x, dy: e.clientY - dragStart.current.y });
  };
  const onPointerUp = () => {
    if (!dragStart.current) return;
    dragStart.current = null;
    const dx = drag?.dx ?? 0;
    const dy = drag?.dy ?? 0;
    const dir: PickDir =
      Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? "right" : "left") : dy >= 0 ? "down" : "up";
    if (Math.max(Math.abs(dx), Math.abs(dy)) >= 90) {
      commit(LEVEL_BY_DIR[dir]);
    } else {
      setDrag(null);
    }
  };

  // Stamp shown while dragging / flying out: the level about to apply.
  const dragDir: PickDir | null =
    drag && Math.max(Math.abs(drag.dx), Math.abs(drag.dy)) >= 28
      ? Math.abs(drag.dx) >= Math.abs(drag.dy)
        ? drag.dx >= 0
          ? "right"
          : "left"
        : drag.dy >= 0
          ? "down"
          : "up"
      : null;
  const stampLevel: FavLevel | null = exit ? exit.level : dragDir ? LEVEL_BY_DIR[dragDir] : null;
  const stampOpacity = exit
    ? 1
    : drag
      ? Math.min(1, Math.max(Math.abs(drag.dx), Math.abs(drag.dy)) / 90)
      : 0;

  const cardTransform = exit
    ? `translate(${exit.dx}px, ${exit.dy}px) rotate(${exit.dx / 18}deg)`
    : drag
      ? `translate(${drag.dx}px, ${drag.dy}px) rotate(${drag.dx / 18}deg)`
      : undefined;

  return (
    <div
      className="fixed inset-0 z-40 flex flex-col bg-[var(--bg)] text-[var(--text)]"
      role="dialog"
      aria-modal="true"
      aria-label="お気に入り選択モード"
    >
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col px-4 pb-safe pt-safe">
        <div className="flex items-center gap-2 pt-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--accent)] text-white">
            <Heart size={18} fill="currentColor" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="font-extrabold leading-tight">お気に入り選択モード</h2>
            <p className="text-xs text-[var(--dim)]">
              表示中の{sourceIds.length}件・未評価の子から表示
            </p>
          </div>
          <button
            type="button"
            aria-label="選択モードを閉じる"
            onClick={() => onClose()}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--surface)]"
          >
            <X size={18} />
          </button>
        </div>

        <div className="mt-3">
          <div className="flex items-baseline justify-between font-mono text-sm">
            <span className="font-bold">
              {done ? total : index + 1} / {total}人目
            </span>
            <span className="text-[var(--dim)]">
              {done ? "完了" : `残り${total - index - 1}人`}
              {skippedIds.size > 0 ? `・スキップ${skippedIds.size}件` : ""}
            </span>
          </div>
          <div
            className="mt-1.5 h-2 overflow-hidden rounded-full bg-[var(--surface2)]"
            role="progressbar"
            aria-label="振り分けの進捗"
            aria-valuemin={0}
            aria-valuemax={total}
            aria-valuenow={Math.min(index, total)}
          >
            <div
              className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-300"
              style={{ width: `${total ? (Math.min(index, total) / total) * 100 : 0}%` }}
            />
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5" aria-label="レベル別の人数（全登録）">
            {([3, 2, 1, 0] as FavLevel[]).map((level) => {
              const meta = favMeta(level);
              return (
                <span
                  key={level}
                  className="flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-extrabold text-white"
                  style={{ backgroundColor: meta.color }}
                >
                  {meta.label}
                  {level > 0 ? ` Lv${level}` : ""} {counts[level]}人
                </span>
              );
            })}
          </div>
        </div>

        {done ? (
          <div className="flex flex-1 flex-col items-center justify-center py-6 text-center">
            <span className="flex h-16 w-16 items-center justify-center rounded-full bg-[var(--accent)] text-white">
              <Check size={32} />
            </span>
            <h3 className="mt-4 text-2xl font-extrabold">振り分け完了！</h3>
            <p className="mt-2 text-sm leading-relaxed text-[var(--dim)]">
              本命{counts[3]}人・好き{counts[2]}人・気になる{counts[1]}人・なし{counts[0]}人
              <br />
              リストと会場マップの色にも反映されてるよ
            </p>
            {honmeiNames.length > 0 && (
              <div className="mt-4 flex max-w-full flex-wrap justify-center gap-1.5">
                {honmeiNames.map((name, i) => (
                  <span
                    key={`${name}-${i}`}
                    className="flex items-center gap-1 rounded-full bg-[#cf3434] px-3 py-1 text-sm font-extrabold text-white"
                  >
                    <Star size={13} fill="currentColor" />
                    {name}
                  </span>
                ))}
              </div>
            )}
            <div className="mt-6 grid w-full gap-2">
              {skippedIds.size > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    restart(deckIds.filter((id) => skippedIds.has(id)))
                  }
                  className="rounded-full bg-[var(--accent)] py-3 font-extrabold text-white"
                >
                  スキップした{skippedIds.size}件をもう一度
                </button>
              )}
              <button
                type="button"
                onClick={() => restart(sourceIds)}
                className="flex items-center justify-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] py-3 font-extrabold"
              >
                <RotateCcw size={16} />
                最初からやり直す
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onClose("list")}
                  className="flex items-center justify-center gap-1.5 rounded-full bg-[var(--accent)] py-3 font-extrabold text-[var(--on-accent)]"
                >
                  <List size={16} />
                  リストに戻る
                </button>
                <button
                  type="button"
                  onClick={() => onClose("map")}
                  className="flex items-center justify-center gap-1.5 rounded-full bg-[var(--text)] py-3 font-extrabold text-[var(--bg)]"
                >
                  <MapIcon size={16} />
                  マップで見る
                </button>
              </div>
              {total > 0 && (
                <button
                  type="button"
                  onClick={back}
                  className="py-1 text-sm font-bold text-[var(--dim)]"
                >
                  ← 最後の1人に戻る
                </button>
              )}
            </div>
          </div>
        ) : current ? (
          <>
            <div className="relative mt-3 min-h-0 flex-1">
              {next && (
                <div
                  aria-hidden="true"
                  className="absolute inset-x-2 bottom-0 top-3 rounded-3xl border border-[var(--border)] bg-[var(--surface)] opacity-60"
                >
                  <p className="px-5 pt-4 text-lg font-extrabold text-[var(--dim)]">
                    {personLabel(next)}
                  </p>
                  <p className="px-5 text-sm text-[var(--dim)]">{next.boothName}</p>
                </div>
              )}
              <div
                key={`${current.id}-${index}`}
                className="pick-card-in absolute inset-0 cursor-grab touch-none select-none overflow-hidden rounded-3xl border border-[var(--border)] bg-[var(--surface)] shadow-lg active:cursor-grabbing"
                style={{
                  transform: cardTransform,
                  opacity: exit && exit.level === null ? 0 : 1,
                  transition: drag && !exit ? "none" : "transform 230ms ease, opacity 230ms ease",
                }}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
              >
                <div
                  className="h-2"
                  style={{ backgroundColor: favMeta(favLevelOf(current)).color }}
                />
                <Star
                  aria-hidden="true"
                  className="pointer-events-none absolute -right-8 top-10 rotate-12"
                  size={190}
                  style={{ color: favMeta(favLevelOf(current)).color, opacity: 0.1 }}
                  fill="currentColor"
                />
                {stampLevel != null && (
                  <span
                    aria-hidden="true"
                    className="absolute left-1/2 top-14 z-10 -translate-x-1/2 -rotate-6 rounded-xl border-4 px-4 py-1 text-2xl font-extrabold"
                    style={{
                      color: favMeta(stampLevel).color,
                      borderColor: favMeta(stampLevel).color,
                      backgroundColor: "var(--surface)",
                      opacity: stampOpacity,
                    }}
                  >
                    {favMeta(stampLevel).label}
                    {stampLevel > 0 ? ` Lv${stampLevel}` : ""}
                  </span>
                )}
                <div className="relative flex h-full flex-col px-5 pb-5 pt-4">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="flex items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2.5 py-1 text-xs font-extrabold text-[var(--accent-text)]">
                      <Clock size={12} aria-hidden="true" />
                      出番
                    </span>
                    <span className="rounded-full bg-[var(--surface2)] px-2.5 py-1 font-mono text-xs font-extrabold">
                      {current.eventDate ? dateLabel(current.eventDate) : "出演日未定"}
                    </span>
                    {current.startTime ? (
                      <span className="rounded-full bg-[var(--surface2)] px-2.5 py-1 font-mono text-xs font-extrabold">
                        {current.startTime}
                        {current.endTime ? `–${current.endTime}` : ""}
                      </span>
                    ) : (
                      <span className="rounded-full bg-[var(--amber-bg)] px-2.5 py-1 text-xs font-extrabold text-[var(--amber)]">
                        時間未発表
                      </span>
                    )}
                    {current.status === "unconfirmed" ? (
                      <span className="flex items-center gap-0.5 rounded-full bg-[var(--amber-bg)] px-2.5 py-1 text-xs font-extrabold text-[var(--amber)]">
                        <AlertTriangle size={12} />
                        未確認
                      </span>
                    ) : (
                      <span className="flex items-center gap-0.5 rounded-full bg-[var(--ok-bg)] px-2.5 py-1 text-xs font-extrabold text-[var(--ok)]">
                        <Check size={12} />
                        確認済み
                      </span>
                    )}
                  </div>

                  <div className="flex min-h-0 flex-1 flex-col justify-center py-3">
                    <h3
                      className={`text-5xl font-extrabold leading-tight ${
                        current.personName ? "" : "text-[var(--dim)]"
                      }`}
                    >
                      {personLabel(current)}
                    </h3>
                    <p className="mt-3 text-xl font-extrabold">{current.boothName}</p>
                    <p className="mt-1.5 flex items-center gap-1 text-base">
                      <MapPin size={16} className="shrink-0 text-[var(--accent-text)]" />
                      {[current.hall, current.boothNumber ? `ブース${current.boothNumber}` : null]
                        .filter(Boolean)
                        .join(" · ") || (
                        <span className="font-bold text-[var(--amber)]">
                          ホール・ブース番号 未確認
                        </span>
                      )}
                    </p>
                    {current.eventTitle && (
                      <p className="mt-1.5 flex items-center gap-1 font-bold">
                        <Flag size={15} className="shrink-0 text-[var(--accent-text)]" />
                        {current.eventTitle}
                      </p>
                    )}
                    {current.note && (
                      <p className="mt-2 line-clamp-3 text-sm text-[var(--dim)]">
                        {current.note}
                      </p>
                    )}
                    {current.sourceUrl && (
                      <a
                        href={current.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={`${personLabel(current)}の出典を開く`}
                        className="mt-3 inline-flex w-fit items-center gap-1 rounded-full bg-[var(--surface2)] px-3 py-1.5 text-sm font-bold"
                      >
                        <ExternalLink size={14} />
                        出典
                      </a>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="rounded-full px-3 py-1 text-sm font-extrabold text-white"
                      style={{ backgroundColor: favMeta(favLevelOf(current)).color }}
                    >
                      現在：{favMeta(favLevelOf(current)).label}
                      {favLevelOf(current) > 0 ? ` Lv${favLevelOf(current)}` : ""}
                    </span>
                    <span className="text-right text-[11px] leading-tight text-[var(--dim)]">
                      スワイプでも選べる
                      <br />←なし ↓気になる →好き ↑本命
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-4 gap-2" role="group" aria-label="お気に入りレベルを選ぶ">
              {FAV_LEVELS.map((meta) => {
                const isCurrent = favLevelOf(current) === meta.level;
                return (
                  <button
                    key={meta.level}
                    type="button"
                    disabled={exit != null}
                    aria-label={`${personLabel(current)}を${meta.label}${meta.level > 0 ? ` Lv${meta.level}` : ""}にする`}
                    aria-pressed={isCurrent}
                    onClick={() => commit(meta.level)}
                    className="flex flex-col items-center justify-center gap-0.5 rounded-2xl border-2 py-2.5 disabled:opacity-60"
                    style={
                      isCurrent
                        ? { backgroundColor: meta.color, borderColor: meta.color, color: "#fff" }
                        : {
                            borderColor: meta.color,
                            backgroundColor: `${meta.color}1a`,
                            color: "var(--text)",
                          }
                    }
                  >
                    <span
                      className="flex h-5 items-center"
                      style={{ color: isCurrent ? "#fff" : meta.color }}
                      aria-hidden="true"
                    >
                      {meta.level === 0 ? (
                        <X size={18} strokeWidth={3} />
                      ) : (
                        Array.from({ length: meta.level }, (_, i) => (
                          <Star key={i} size={15} fill="currentColor" />
                        ))
                      )}
                    </span>
                    <span className="text-sm font-extrabold leading-none">{meta.label}</span>
                    <span className="font-mono text-[11px] font-bold leading-none opacity-80">
                      {meta.level > 0 ? `Lv${meta.level}` : "—"}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="mt-2 flex gap-2 pb-3">
              <button
                type="button"
                disabled={index === 0 || exit != null}
                onClick={back}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] py-2.5 font-extrabold disabled:opacity-40"
              >
                <Undo2 size={16} />
                戻る
              </button>
              <button
                type="button"
                disabled={exit != null}
                onClick={skip}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] py-2.5 font-extrabold disabled:opacity-60"
              >
                <SkipForward size={16} />
                スキップ
              </button>
            </div>
          </>
        ) : (
          <p className="flex flex-1 items-center justify-center text-[var(--dim)]">
            読み込み中…
          </p>
        )}

        {notice && (
          <p
            role="status"
            className="mb-3 rounded-[var(--radius)] bg-[var(--text)] px-4 py-2.5 text-sm font-bold text-[var(--bg)]"
          >
            {notice}
          </p>
        )}
      </div>
    </div>
  );
}
