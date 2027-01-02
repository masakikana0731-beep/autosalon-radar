# Data Plan

Core data is user/agent-entered appearance records stored via the artifact's
own actions; no live external feed is fetched at open.

## Venue map layout (added 2026-12-16)

The schematic hall layout (halls 1-8 west to east; north halls 9-11 with
hall 9 double-size south of halls 10 and 11) is drawn from Makuhari Messe's
official facility guidance, checked 2026-12-16:

- https://www.m-messe.co.jp/organizers/guide/exhibitionhall/guide_exibition9-11
- https://www.m-messe.co.jp/saved/files/document/pdf/1029/1/Makuhari%20Messe%20Facility%20Guide.pdf

Booth pin positions inside a hall are an approximation scattered from the
booth number; the UI labels them as approximate (概算) and links the official
guide. Pins are derived at render time from stored hall/booth fields, so new
registrations appear on the map without extra data entry.

## Official floor map image (added 2026-12-16, replacing schematic)

At the user's request the schematic was replaced with Makuhari Messe's
official floor-map image, copied into owned storage at
`client/src/assets/makuhari-floormap.svg` (unmodified; legend area is
cropped out at render time via CSS):

- Source page: https://www.m-messe.co.jp/facility/#floorMap
  (フロアマップ・館内設備, checked 2026-12-16)
- Image file: https://www.m-messe.co.jp/static/images/facility/floormap.svg
  (viewBox 1500x1000; map area x 0-1200, legend x 1200-1500)

Hall rectangles used for pin placement were measured from the SVG's own
hall polygons (halls 8→1 left to right across the top, halls 9-11
below — the official map's orientation, north roughly down). Pin
positions inside a hall remain an approximation scattered from the
booth number; the UI labels them as approximate (概算) and links the
official page. Zoom crops (全体 / ホール1〜8 / 北ホール9〜11) are CSS
crops of the same owned image.

## Main stage pin + 木村楓 registration (added 2026-12-16)

The Race Ambassador Award ceremony is announced for 2027-01-16 on the
Tokyo Auto Salon 2027 main stage, start time unannounced:

- https://www.galsparadise.com/news/26raa_finalist20

The main stage is outside halls 1-11. In 2026 the same ceremony ran in
the event hall (イベントホール), so main-stage pins stand on the
Makuhari Event Hall building in the official floor-map SVG (outline
measured from the SVG path, roughly x 629-839, y 254-413, beside the
yellow 幕張イベントホール label):

- https://carview.yahoo.co.jp/news/detail/60a83171dd518dd81245468f26b28ce80263bf36/
- https://news.nicovideo.jp/watch/nw18810502

Registration convention: boothName メインステージ, hall イベントホール.
木村楓 is registered for the ceremony at favorite level 3 (本命, red)
via a post-submit `importAppearances` call; with no start time yet she
shows as the small always-on favorite dot, switching to ●▲★ once a
time is announced and approaches, per the existing beacon rules.

## Map zoom/pan + GPS current location (added 2026-12-16)

Free pinch/drag/wheel/button zoom over the same owned official floor-map
image; preset crops (全体 / ホール1〜8 / 北ホール9〜11 / メインステージ)
are canned views. Pins counter-scale so their tap target stays constant.

GPS: browser `navigator.geolocation.watchPosition`, started only from
the 現在地を表示 / 追従 buttons. The schematic map is rotated roughly
180 degrees, so latitude/longitude is mapped onto SVG coordinates with
an affine transform fitted at build time (2026-12-16) from the
OpenStreetMap node coordinates of halls 1-11 against their rectangles
measured in the official SVG: residual RMS about 6 m, max about 11 m at
hall centers. Hall coordinates (OpenStreetMap, © OpenStreetMap
contributors, ODbL; http://www.openstreetmap.org/copyright), e.g.
hall 1: 35.6484666, 140.0324904; hall 8: 35.6457837, 140.0361825;
hall 9: 35.6493129, 140.0361282; hall 11: 35.6501621, 140.0370754.
The UI labels the marker 概算 (schematic map + indoor GPS drift),
shows the accuracy circle and ±meters, and reports out-of-map /
permission-denied / unavailable states without blocking the map.
Follow mode re-centers on each fix; manual pan/pinch/wheel/preset
turns it off.

## List ordering, no date grouping (added 2026-12-17)

At the user's request the list is one flat list with no date headings,
dividers, or gaps (most companions are there every day). Date chips are
only a filter: choosing a day shows who is here that day — rows dated
that day plus undated rows — and drops only rows dated a different day.
The basic order is favorites on top (higher level first), everyone else
below, gojuon (50音) name order within each level; other sort modes
(50音のみ / ブース順 / ホール順 / 時間順) remain selectable.

Kanji names store no reading and `localeCompare("ja")` orders kanji by
JIS code rather than reading, so the gojuon sort key uses a client-side
surname-reading table (sort key only, never displayed; unknown surnames
fall back to kanji order at the end of their tier, latin names after
the gojuon rows, unannounced performers last). Two stage-name readings
in the table were checked 2026-12-17: 叶園 = かその
(https://bestcarweb.jp/news/entame/714025) and 鐘海 = かねみ
(https://rabbitstyle.co.jp/model/).

## Dummy-time beacon test + hall schedule timeline (added 2026-12-17)

Dummy-time test mode (map): display-only copies of the registered booth
groups get made-up appearance slots anchored to a 10:00 baseline so every
beacon state shows at once (ongoing / within 30 min / within 60 min /
later / unannounced / finished-hidden / favorite dot). Stored data is
never written; editing is disabled on dummy cards so a fake time cannot
be saved over a real registration. If the registrations cannot show
every state (e.g. no favorite yet), a temporary dummy favorite level is
lent to a booth and the UI says so.

Schedule view: a per-hall timeline built from the same registered rows.
Only rows with an announced date and start time for the selected day are
placed on the timeline; unannounced rows for that day (including a start
time with no date) are listed separately per hall as 時間未発表 and are
never slotted in by guesswork. Official event-information pages linked
per day (checked 2026-12-17, official site top page links the event
pages; day1 shows 1.15 FRI, day2 1.16 SAT, day3 1.17 SUN):

- https://www.tokyoautosalon.jp/2027/
- https://www.tokyoautosalon.jp/2027/event/day1/
- https://www.tokyoautosalon.jp/2027/event/day2/
- https://www.tokyoautosalon.jp/2027/event/day3/

## Hall-column timetable frame + favorites first row (added 2026-12-17)

At the user's request the schedule tab was rebuilt after last year's
official timetable page (checked 2026-12-17; 1.10 SAT 9:00-19:00,
time ruler 09:00/30/.../19:00 on the left, one column per venue —
イベントホール / 屋外イベント会場 / 国際会議場 — with event blocks
placed by start time):

- https://www.tokyoautosalon.jp/2026/event/day2/index.html

The frame is always rendered (event hall/main stage first, then halls
1-11; extra named-place / hall-unconfirmed columns only when data
needs them) and scrolls sideways, with a sticky time ruler and sticky
hall header. Only rows with an announced date AND start time for the
selected day enter the frame; unannounced rows stay in the separate
時間未発表 list below, never slotted by guesswork.

Favorites are always listed by name in the first row above the frame
(that day's favorites plus undated ones, from all registrations,
ignoring search/status filters), whether or not a time is announced.
A favorite's name chip (and its block in the frame) glows in its level
color while the event is ongoing (★) or starts within 30 (▲) / 60 (●)
minutes of the reference moment. The reference moment is live now on
the event day and otherwise the selected day at a slider-chosen
baseline time (default 10:00), linked the same way as the map's
baseline slider.

## Schedule columns grouped by area （西/中/東/北/イベントホール） (added 2026-12-17)

At the user's request, with last year's venue map as reference (image
supplied by the user 2026-12-17: top band reads 東ホール8・7 / 中ホール6・5・4 /
西ホール3・2・1, 北ホール9・10・11 on the side), the schedule frame's columns
are grouped by the big area divisions — 西ホール1〜3, 中ホール4〜6,
東ホール7〜8, 北ホール9〜11, イベントホール（メインステージ）— with a
two-tier sticky header: the area band on top, small hall-number columns
under it, area boundaries marked with a thick colored rule running down
the frame. The 時間未発表 list below uses the same area headings.
Horizontal scroll, favorites first row, and approaching-event glow are
unchanged. Area colors echo the reference map (west red, center green,
east blue, north amber, event hall pink), softened via color-mix with
the theme surface so all four color patterns stay readable.

## Schedule columns grouped by hall name, thin number lanes (added 2026-12-17)

At the user's request the schedule frame's columns are grouped by hall
name （西ホール / 中ホール / 東ホール / 北ホール / イベントホール）, and
the hall-number subdivisions inside each group are thin lanes of 44px —
about a quarter of the previous 172px hall column — so each hall-name
group is roughly one old column wide. Numbered-lane blocks are compact
(start time + wrapped name; end time and booth are in the tap detail).
The event hall has no number subdivision and keeps a three-lane width
with full blocks; other named places get two lanes. Horizontal scroll,
the favorites first row, and the approaching-event glow are unchanged.

## Tap detail as a small popup (added 2026-12-17)

At the user's request, tapping a schedule block / favorite chip /
unannounced row or a map beacon no longer expands a big card in the
page flow (which scrolled and shifted the whole screen). It shows a
narrow fixed popup card at the bottom of the screen with only the
name, slot, how-soon wording, and booth/hall; the page behind it
never moves, and tapping another block/beacon swaps the card in
place. The full detail (favorite level, note, source, edit/delete)
opens from the popup's small 詳しく entry as an overlay sheet. The
map no longer auto-selects a booth or shows a panel/detail section
under the map.

## 作戦タブ（回る順プラン＋見たチェック） (added 2026-12-20)

At the user's request to evolve the app, a 作戦 (plan) tab was added,
built from all favorites regardless of search/status filters. Per day:
timed favorites in start order with overlap warnings (an unannounced
end counts as one hour, stated in the UI) and the gap/move to the next
slot; everyone without an announced time as a numbered booth tour in
walking order （西→中→東→北→イベントホール, booth number inside a
hall). Before the event the banner lists the 本命 slots across all
days; on the day itself it shows the ongoing/next timed favorite
（次はここ). The 見た check is persisted (`visited_at`, migration 0004,
`setVisited` action); imports and edits never clear it. Progress is
shown per day. No new external source.

## Beacon placement rules rework + radar mode (added 2026-12-20)

At the user's request to rethink how beacons are placed, plus a
"Dragon Radar"-style mode. No new external source; everything derives
from the stored rows, the official floor-map image, and GPS.

Placement: a pin's in-hall position now depends only on booth identity
(hall + booth-number grid cell in reading order, name-hash jitter
inside the cell; name-hash cell when no booth number). It no longer
depends on list order, filters, or which other beacons are visible,
so beacons never jump when the view changes. Still labeled 概算.

Display rules: stacking is by urgency (★▲● top, favorite dot above
plain ○/？, ✓ done at the bottom); zoomed out, ○/？ shrink to blips
without badges; the favorite dot carries a mini ○/？ badge for the
next slot and dims once every favorite slot has finished; a booth
where everything is 見た済み becomes a ✓ beacon (dummy-time test
ignores visited so every state still shows).

Radar mode (toggle remembered in localStorage): the map image gets a
dark green tint, a sweep beam rotates around the GPS position (venue
center without a fix) with 100/200/300 m rings at the schematic scale
(about 0.57 m per map unit), each beacon flashes as the beam passes
its angle, and the nearest reactions are listed by rough distance and
map direction (prominent first, then favorites; 見た済み excluded).
Distances/directions are labeled as estimates from the approximate
pin positions and GPS. Reduced-motion disables the sweep/blink.
