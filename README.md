<p align="center"><img src=".claude-plugin/icon.png" width="160" alt="usage-buddy, a voxel critter with headphones"></p>

# usage-buddy

A small 3D voxel critter that sits in the corner of Claude Code, just above the message box, and shows your usage as it changes:

- **5h**: how much of your 5-hour plan window you've used, and when it resets
- **7d**: the same for the weekly window
- **ctx**: how full the current conversation's context window is

The critter reacts to those numbers. It's chill at low usage, taps along while Claude is working, gets warm past 50%, sweats past 80%, falls asleep at the limit (with a countdown to the reset), and throws a party when a window resets.

| chill | working | warm | sweating | limit hit |
|:-:|:-:|:-:|:-:|:-:|
| <img src="assets/mood-chill.png" width="110"> | <img src="assets/mood-busy.png" width="110"> | <img src="assets/mood-warm.png" width="110"> | <img src="assets/mood-sweat.png" width="110"> | <img src="assets/mood-asleep.png" width="110"> |

## Install

At the prompt of a Claude Code terminal session:

```
/plugin install usage-buddy --marketplace ArnavParmaj/usage-buddy
```

Answer `y` to add the marketplace, then pick a scope (user scope puts the buddy in every session).

From a shell:

```bash
claude plugin install usage-buddy --marketplace ArnavParmaj/usage-buddy
```

In the desktop app: click **+** next to the prompt box, then **Plugins**, **Add marketplace** with `ArnavParmaj/usage-buddy`, then **Add plugin**.

It shows up in the desktop app's Code tab and in the terminal's fullscreen layout. Those are the two places Claude Code offers the corner beside the prompt.

## Make it yours

Type `/buddy` and a settings band pops up above the message box: size, palette or any colour, hat, body fill, animation, background, which bars show, and where they sit. Changes apply as you pick, and the buddy beside the prompt is the live preview. **Done** puts the band away; your look is kept for every session.

Everything in the band also works as a typed command:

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
| `/buddy bars box\|under\|beside\|above` | Where the bars go: along the message box's left (default), or under, beside or above the critter |
| `/buddy bars row\|stack\|auto` | Bars side by side, one per row, or a row when there's room (default) |
| `/buddy bg dark\|light\|#rrggbb` | The window's background, which edges blend into |
| `/buddy reset` | Back to the default look |
| `/buddy hide` / `/buddy show` | Tuck it away or bring it back |

Commands combine: `/buddy color mint hat beanie`.

<p>
<img src="assets/look-clay-phones.png" width="110">
<img src="assets/look-mint-beanie.png" width="110">
<img src="assets/look-lilac-sprout.png" width="110">
<img src="assets/look-sunny-none.png" width="110">
<img src="assets/look-clay-cap.png" width="110">
<img src="assets/look-lilac-crown.png" width="110">
<img src="assets/look-mint-bow.png" width="110">
<img src="assets/look-sunny-glasses.png" width="110">
</p>

## How it gets the numbers

The buddy uses no unofficial API, reads no keychain and makes no network calls. Claude Code's mod API reports the same rate-limit windows and context fill that Claude Code itself shows (`session.measure` and `$.session.usage()`), so the buddy just listens.

What that means in practice:

- **"Live" means after each reply.** Claude Code updates the numbers when a response comes back, or when a window moves by a whole percent. The reset countdown ticks on its own every second.
- **API-key sessions have no plan windows.** With an API key instead of a Pro or Max plan, the 5h and 7d bars show `--` and only `ctx` fills.
- **New sessions start from the last reading.** Its bars show in grey until the first reply brings a fresh one.
- **At 90%** of the 5-hour window you get a one-time toast.

## How the 3D works

The critter is ray-marched in software: a handful of rounded boxes (signed distance fields), lit with soft shading and ambient occlusion, sampled several times per pixel at the edges.

How it's drawn depends on where it runs:

- **Desktop app:** as small filled boxes, about half a character wide and a quarter tall, placed edge to edge. Boxes leave no gap between text rows, so the critter draws as one solid piece, and its edges blend into the window's background (`/buddy bg` if yours isn't Claude's dark theme).
- **Terminal:** as block characters, each cell split into 2×2 quadrants (`▘▝▖▗▀▄▌▐…`) with a foreground and background colour.

Each mood is a short animation loop: a frame is traced once (about 2–3 ms in the mod runtime) and replayed from a cache after that, and recolouring for a new palette or fill level reuses the traced frames. It runs at ~15 fps, pauses when the window isn't focused, and holds still if you've asked for reduced motion.

## Develop

```bash
git clone https://github.com/ArnavParmaj/usage-buddy && cd usage-buddy
claude --plugin-dir .                 # run Claude Code with the mod loaded from here
claude plugin validate .              # what the engine would accept or refuse
claude plugin test .                  # tests/*.test.tsx
bun scripts/snapshot.ts               # regenerate the icon and README images
```

| File | What it is |
|---|---|
| `hooks/register.tsx` | Hooks: listens for usage, draws the corner and the settings band, `/buddy` |
| `hooks/buddy.tsx` | The corner's client: animation clock, frame cache, critter and bars |
| `hooks/render.ts` | The 3D renderer (pure, no engine calls) |
| `hooks/mood.ts` | Readings to mood, bars, countdowns (pure) |
| `types/index.d.ts` | The mod's state contract |

Built against Claude Code 2.1.335. The mod API is early access and can change between releases.

## License

MIT. usage-buddy is a fan project, not affiliated with or endorsed by Anthropic.
