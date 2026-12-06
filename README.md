<p align="center"><img src=".claude-plugin/icon.png" width="140" alt="usage-buddy, a voxel critter with headphones"></p>

<h1 align="center">usage-buddy</h1>

<p align="center"><b>Your Claude usage, kept by a small 3D critter that lives on your message box.</b></p>

<p align="center">
  <a href="https://github.com/ArnavParmaj/usage-buddy/releases"><img src="https://img.shields.io/github/v/release/ArnavParmaj/usage-buddy?color=d97757&label=release" alt="Latest release"></a>
  <a href="https://github.com/ArnavParmaj/usage-buddy/actions/workflows/ci.yml"><img src="https://github.com/ArnavParmaj/usage-buddy/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-5DCAA5" alt="MIT license"></a>
  <img src="https://img.shields.io/badge/Claude%20Code-2.1.335%2B-7F77DD" alt="Claude Code 2.1.335 or later">
</p>

<p align="center"><img src="assets/screens/hero.png" width="760" alt="The buddy resting on Claude Code's message box, with 5h, 7d and ctx bars along the box"></p>

Three bars sit along your message box, and a ray-marched voxel critter rests at its right end:

- **5h**: how much of your 5-hour plan window you've used, and when it resets
- **7d**: the same for the weekly window
- **ctx**: how full this conversation's context window is

The critter reacts to those numbers. It's chill at low usage, taps along while Claude works, sweats past 80%, falls asleep at the limit (with a countdown to the reset), and throws a party when a window resets.

**Private by design:** no network calls, no keychain, no unofficial API. It only listens to the numbers Claude Code already reports.

## Install

```bash
claude plugin install usage-buddy --marketplace ArnavParmaj/usage-buddy
```

Or, at the prompt of a Claude Code session, type `/plugin install usage-buddy --marketplace ArnavParmaj/usage-buddy`. Answer `y` to add the marketplace and pick user scope to get the buddy in every session.

In the desktop app, click **+** next to the prompt box, then **Plugins** and **Add marketplace** with `ArnavParmaj/usage-buddy`, then **Add plugin**.

It appears in the desktop app's Code tab and in the terminal's fullscreen layout, the two places Claude Code offers a corner beside the prompt.

## It reacts to your usage

| Sweating at 86% | Asleep at the limit |
|:-:|:-:|
| <img src="assets/screens/sweating.png" alt="A yellow critter with glasses sweating, the 5h bar amber at 86%"> | <img src="assets/screens/asleep.png" alt="A lilac critter in a beanie asleep, the 5h bar red at 100% with a countdown"> |

| chill | working | warm | sweating | limit hit |
|:-:|:-:|:-:|:-:|:-:|
| <img src="assets/mood-chill.png" width="110"> | <img src="assets/mood-busy.png" width="110"> | <img src="assets/mood-warm.png" width="110"> | <img src="assets/mood-sweat.png" width="110"> | <img src="assets/mood-asleep.png" width="110"> |

Bars turn amber past 80% and red at the limit. At 90% of the 5-hour window you also get a one-time toast.

## Make it yours

Type `/buddy` and a settings band pops up above the message box. Pick a size, palette or any colour, a hat, body fill, animation, background, which bars show, and where they sit. The buddy is the live preview, and your look is kept for every session.

<p align="center"><img src="assets/screens/settings.png" width="760" alt="The /buddy settings band open above the message box"></p>

The bars go where you like: along the box (the default), beside, under or above the critter, side by side or stacked.

| Stacked beside | In a row under |
|:-:|:-:|
| <img src="assets/screens/stacked-beside.png" alt="Bars stacked beside a lilac critter with a sprout"> | <img src="assets/screens/bars-under.png" alt="Bars in a row under a mint critter with a bow"> |

Eight hats, four palettes, or any colour you type:

<p>
<img src="assets/look-clay-phones.png" width="96">
<img src="assets/look-mint-beanie.png" width="96">
<img src="assets/look-lilac-sprout.png" width="96">
<img src="assets/look-sunny-none.png" width="96">
<img src="assets/look-clay-cap.png" width="96">
<img src="assets/look-lilac-crown.png" width="96">
<img src="assets/look-mint-bow.png" width="96">
<img src="assets/look-sunny-glasses.png" width="96">
</p>

<sub>Scenes are drawn by the mod's own renderer over a mock of the desktop app (`bun scripts/scenes.ts`).</sub>

### Commands

Everything in the band also works as a typed command, and commands combine: `/buddy color mint hat crown size l`.

| Command | What it does |
|---|---|
| `/buddy` | Opens the settings band and prints the full reading: both windows, reset times, context |
| `/buddy size s\|m\|l` | Small 14×7, medium 16×8 (default), large 20×10 cells; steps down if the corner is short |
| `/buddy color clay\|mint\|lilac\|sunny` | Colour palette |
| `/buddy color #rrggbb` / `/buddy gear #rrggbb` | Any body colour, any headphone/hat colour |
| `/buddy hat phones\|beanie\|sprout\|cap\|crown\|bow\|glasses\|none` | Accessory |
| `/buddy fill on\|off` | The body itself fills up with your 5-hour usage |
| `/buddy motion on\|off` | Animate, or hold still |
| `/buddy bar 5h\|7d\|ctx on\|off` | Show or hide one bar |
| `/buddy bars box\|under\|beside\|above` | Where the bars go: along the message box (default), or under, beside or above the critter |
| `/buddy bars row\|stack\|auto` | Bars side by side, one per row, or a row when there's room (default) |
| `/buddy bg dark\|light\|#rrggbb` | The window's background, which edges blend into |
| `/buddy reset` | Back to the default look |
| `/buddy hide` / `/buddy show` | Tuck it away or bring it back |

## How it gets the numbers

Claude Code's mod API reports the same rate-limit windows and context fill that Claude Code itself shows (`session.measure` and `$.session.usage()`), so the buddy just listens.

- **"Live" means after each reply.** Claude Code updates the numbers when a response comes back, or when a window moves by a whole percent. The reset countdown ticks on its own every second.
- **API-key sessions have no plan windows.** With an API key instead of a Pro or Max plan, the 5h and 7d bars show `--` and only `ctx` fills.
- **New sessions start from the last reading.** Its bars show in grey until the first reply brings a fresh one.

## How the 3D works

The critter is ray-marched in software: a handful of rounded boxes (signed distance fields), lit with soft shading and ambient occlusion, sampled several times per pixel at the edges.

- **Desktop app:** drawn as small filled boxes, about half a character wide and a quarter tall, placed edge to edge, so the critter is one solid piece whose edges blend into the window's background (`/buddy bg` if yours isn't Claude's dark theme).
- **Terminal:** drawn as block characters, each cell split into 2×2 quadrants (`▘▝▖▗▀▄▌▐…`) with a foreground and background colour.

Each mood is a short animation loop: a frame is traced once (about 2–3 ms) and replayed from a cache after that. It runs at ~15 fps, pauses when the window isn't focused, and holds still if you've asked for reduced motion.

## Develop

```bash
git clone https://github.com/ArnavParmaj/usage-buddy && cd usage-buddy
claude --plugin-dir .                 # run Claude Code with the mod loaded from here
claude plugin validate .              # what the engine would accept or refuse
claude plugin test .                  # tests/*.test.tsx
bun scripts/snapshot.ts               # regenerate the icon and critter images
bun scripts/scenes.ts                 # regenerate the README scenes (needs Chrome)
```

| File | What it is |
|---|---|
| `hooks/register.tsx` | Hooks: listens for usage, lays out the corner, draws the settings band, `/buddy` |
| `hooks/buddy.tsx` | The corner's client: animation clock, frame cache, critter and bars |
| `hooks/render.ts` | The 3D renderer (pure, no engine calls) |
| `hooks/mood.ts` | Readings to mood, bars, countdowns (pure) |
| `types/index.d.ts` | The mod's state contract |

Built against Claude Code 2.1.335. The mod API is early access and can change between releases.

## License

MIT. usage-buddy is a fan project, not affiliated with or endorsed by Anthropic.
