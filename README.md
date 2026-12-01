# SIGNAL//WALL

An animated desktop wallpaper for **[Lively Wallpaper](https://github.com/rocksdanister/lively)** on Windows, and **[Plash](https://github.com/sindresorhus/Plash)** on macOS. Its colours follow the album art of whatever you're playing, and it's designed to stay calm in the background rather than pull your attention.

![Vice Sunset scene](docs/scene-vice.png)

- 🎨 **Colours follow your music.** Every new song re-themes the whole desktop from its album cover. It works with the Spotify app, web browsers and most media players, with no login or account needed.
- 🌆 **Four scenes**, rotating automatically every 30 minutes or locked to your favourite. Switch scenes with the **SCENE buttons on the wallpaper** itself:

  | | |
  |---|---|
  | ![Arena](docs/scene-arena.png) **Arena**: a slow-motion neon car-soccer stadium | ![Glyph Rain](docs/scene-rain.png) **Glyph Rain**: drifting digital code rain |
  | ![Vice Sunset](docs/scene-vice.png) **Vice Sunset**: synthwave palms and skyline | ![Circuit](docs/scene-circuit.png) **Circuit**: data pulses on a circuit board |

- 🔊 **Audio visualizer** with four styles and adjustable sensitivity.
- 🕒 **Clock, now-playing card and system stats** (CPU, GPU, RAM, network).
- 🖥️ **Built for ultrawide** (3440×1440) and scales down cleanly to 16:9 and laptop screens.

---

## Install on Windows (about 2 minutes)

**You need:** Windows 10 or 11, and Lively Wallpaper (free). Get Lively from the [Microsoft Store](https://apps.microsoft.com/detail/9ntm2qc6qws7) or its [GitHub page](https://github.com/rocksdanister/lively/releases).

1. **Download** [**SIGNAL-WALL.zip**](https://github.com/mnmilford/my-lively-wallpaper/releases/latest/download/SIGNAL-WALL.zip). Don't unzip it.
2. **Open Lively** and **drag the zip onto its window**. If dragging doesn't work, click **+ Add Wallpaper**, then **Browse**, and pick the zip.
3. **Click the SIGNAL//WALL tile** to set it as your wallpaper.
4. **Play some music.** Within a second or two the now-playing card fills in and the colours shift to match the album.

That's it.

### Switch scenes

Click **AUTO**, **RAIN**, **ARENA**, **VICE** or **CIRCUIT** on the SCENE card at the bottom of the wallpaper's right-hand column. Your pick is remembered when you restart. In Auto, the card shows which scene is currently up.

### Customise

In Lively, right-click the SIGNAL//WALL tile and choose **Customise**:

| Section | Options |
|---|---|
| Scene | Auto-rotate or pick one, how often to rotate, motion intensity, show or hide the on-wallpaper scene buttons |
| Colour | Fade speed, or override the main accent colour |
| Now playing | Source: Auto, Windows media, Demo (no music needed) or Off |
| HUD | Size, clock (24h and seconds), now-playing card, system stats, status line, taskbar margin |
| Audio visualizer | Style (mirrored bars, spectrum with peak caps, smooth wave, halo behind the album art), sensitivity, auto gain, smoothing, bar count, height, opacity |
| Performance | Frame-rate cap (30fps by default) and render resolution |

### Updating

Download the latest zip again, drag it into Lively, then right-click the old tile and **Delete** it.

### Troubleshooting

- **The card says "Play something to sync colours" while music is playing.** The wallpaper reads Windows' media controls. Check that your player shows up in the Windows volume or media flyout. Spotify, browsers and most modern players do this automatically.
- **The visualizer barely moves.** Turn on **Status line** in Customise.
  - If it shows `AUDIO LIVE`, raise **Sensitivity**, or make sure **Auto gain** is on.
  - If it shows `AUDIO NONE`, Lively isn't sending audio to the wallpaper. Check Lively's own audio settings.
- **The SCENE buttons don't respond to clicks.** In Lively, open **Settings**, then **Wallpaper**, and set **Wallpaper Input** to **Mouse**. Lively only forwards clicks to the wallpaper with that on. You can also switch scenes from Customise.
- **It uses too much GPU.** Lower **Frame-rate cap** or **Render resolution** in Customise. Lively also pauses the wallpaper automatically when a fullscreen app or game is running.
- **The bottom of the HUD sits under the taskbar.** Raise **Bottom margin** in Customise.

---

## Install on Mac (Plash)

**You need:** macOS 12 or later, [Plash](https://apps.apple.com/app/plash/id1494023538) (free), and Spotify or Apple Music.

1. **Install Plash** from the Mac App Store.
2. **Open Terminal** and paste this line, then press Return:
   ```bash
   curl -fsSL https://raw.githubusercontent.com/mnmilford/my-lively-wallpaper/main/mac/get.sh | bash
   ```
   This downloads [**SIGNAL-WALL-mac.zip**](https://github.com/mnmilford/my-lively-wallpaper/releases/latest/download/SIGNAL-WALL-mac.zip), installs a small helper that starts at login, and adds the wallpaper to Plash. If you'd rather not paste a command: download the zip, unzip it, type `bash ` in Terminal, drag `install.sh` into the window and press Return.
3. **Play something** in Spotify or Music. The first time, macOS asks whether **signalwall-helper** may control Spotify (or Music). Click **Allow**. That's how it reads the song and cover.

How it works: the helper serves the wallpaper at `http://127.0.0.1:8787/` (only this Mac can reach it) and answers "what's playing?" by asking the Spotify and Music apps directly. It never opens them and needs no account.

- **Switch scenes:** turn on **Browsing Mode** in Plash's menu bar menu, then click the SCENE buttons. You can leave it on.
- **Options** go in the wallpaper's address. In Plash, edit the website and add parameters, for example `?hudScale=1.2&scene=vice`:

  | Parameter | What it does |
  |---|---|
  | `hudScale=1.2` | HUD size (0.5–2.5). If the cards would run into the Dock, they shrink to fit. |
  | `bottomInset=80` | Space kept clear at the bottom for the Dock, in pixels. Leave it out if your Dock is hidden. |
  | `scene=vice` | `auto`, `rain`, `arena`, `vice` or `circuit` |
  | `batterySaver=0` | Don't lower the frame rate on battery |
  | `visualizer=1` | Show the visualizer anyway (on the Mac it only has an idle wave for now) |

  More are listed under *Preview without Lively* below.
- **System card:** CPU, GPU, memory, network and battery. On a laptop screen it sits in the bottom-left corner.
- **Battery saver:** on battery the wallpaper drops to 20fps, and to 15fps in Low Power Mode.
- **Not on the Mac (yet):** the audio visualizer is hidden because there's no audio feed, and music playing in a web browser isn't picked up.
- **Covers stay grey or the status line says `NOT ALLOWED`:** open **System Settings > Privacy & Security > Automation** and turn on Spotify / Music under **signalwall-helper**.
- **Update:** run the same Terminal line again. **Uninstall:** `bash ~/Library/Application\ Support/SIGNAL-WALL/uninstall.sh`, then delete the website in Plash.

---

## For developers

<details>
<summary>How it works, project layout, previewing and releasing</summary>

### How it works

- **Track info:** Lively's `--system-nowplaying` hook calls `livelyCurrentTrack(json)` with the title, artist and album art (base64) from Windows' media session. Nothing talks to Spotify directly, and nothing needs a server.
- **Audio:** `--audio` calls `livelyAudioListener(array)` with 128 FFT values. These are normalised by auto gain, then drawn by the visualizer.
- **System stats:** `--system-information` calls `livelySystemInformation(json)`.
- **Mac:** `mac/helper/main.swift` is a dependency-free Swift server on `127.0.0.1:8787`. It serves `wallpaper/`, and `GET /api/now-playing` returns the Spotify / Music track (read through each app's AppleScript dictionary) with the cover at a same-origin `/api/art` URL, so the colour engine can read its pixels. The page's `mac` source polls it every 2s; `source=auto` picks it when the page is served by the helper. `GET /api/system` (`mac/helper/system.swift`) adds CPU, GPU, memory, network, battery and Low Power Mode, which `js/mac.js` feeds into the system card and the battery saver.
- **Settings:** `LivelyProperties.json` builds the Customise panel, and changes arrive through `livelyPropertyListener(name, value)`.
- **Colour engine** (`js/color.js`):
  - The cover is downscaled to 48×48 and grouped into 8 colour clusters (k-means).
  - Clusters are scored by chroma × population × closeness to mid-lightness.
  - The results become a palette of a dark background, three glowing accents and a text colour.
  - Palettes ease in over about 2s.
- **Calm by design:**
  - Music only nudges motion by about ±15%, through a slow mood envelope.
  - Only the visualizer moves at beat speed.
  - Brief pauses don't reset the colours.
  - Nothing blinks, and the HUD drifts a few pixels over 20 minutes to protect OLED panels.

### Layout

```
wallpaper/                  <- this folder IS the Lively package (zipped by the tools/workflow)
  index.html, css/style.css
  js/config.js              defaults + URL params + event bus
  js/color.js               album-art palette engine
  js/nowplaying.js          Lively track source + demo mode
  js/scenes.js              rain, arena, vice, circuit
  js/hud.js                 clock, now-playing card, stats, visualizer
  js/main.js                render loop, palette easing, scene switching, Lively hooks
  js/mac.js                 Mac helper extras: system stats, battery saver
  assets/*.svg              original silhouettes (palm, car, skyline, ball, emblem)
  thumbnail.jpg             Lively library thumbnail
  LivelyInfo.json, LivelyProperties.json
mac/helper/main.swift       Mac helper: local server + Spotify / Music reader (Info.plist is embedded in it)
mac/helper/system.swift     Mac helper: system stats and power state
mac/build.sh                builds dist/SIGNAL-WALL-mac.zip (universal helper + wallpaper + install scripts)
mac/install.sh, uninstall.sh, get.sh, README.txt   what Mac users run
tools/package-lively.ps1    builds dist/SIGNAL-WALL.zip locally
.github/workflows/release.yml   builds + publishes both zips when a v* tag is pushed
docs/                       screenshots for this README
```

### Preview without Lively

Open `wallpaper/index.html` in any browser. Outside Lively it runs in **demo mode**: fictional tracks with generated covers cycle every 14s, so you can watch the colours change. URL params override the defaults, for example:

`index.html?scene=arena&source=demo&vizStyle=wave&seconds=1&status=1`

There are console helpers too:
- `SW.debug.scene('vice')` switches scene.
- `SW.debug.step(90)` renders 90 frames, which is handy when the tab is in the background.
- `SW.vizDebug()` shows the visualizer's gain and bar levels.

### Build and release

```powershell
.\tools\package-lively.ps1          # -> dist\SIGNAL-WALL.zip, drag into Lively to test
```

```bash
mac/build.sh                        # -> dist/SIGNAL-WALL-mac.zip (needs Xcode or Command Line Tools)
dist/mac/SIGNAL-WALL-mac/signalwall-helper --check      # print what's playing and exit
dist/mac/SIGNAL-WALL-mac/signalwall-helper --root wallpaper   # serve this checkout at http://127.0.0.1:8787/
```

To publish a release that the Download link above picks up:

```powershell
git tag v1.0.0
git push origin v1.0.0
```

The workflow stamps the version into `LivelyInfo.json` and the Mac helper, builds both packages and attaches `SIGNAL-WALL.zip` and `SIGNAL-WALL-mac.zip` to a new GitHub Release.

</details>

## License

[MIT](LICENSE): free to use, modify and share, including in your own wallpapers, as long as the copyright notice comes along.

All artwork is original. The scenes are inspired by car-soccer games, hacker films, synthwave and Vice City-style sunsets, but use no official logos, characters or game art. The fonts (Orbitron, Rajdhani and JetBrains Mono) are loaded from Google Fonts under the SIL Open Font License and aren't bundled in this repo.
