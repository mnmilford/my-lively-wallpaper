# SIGNAL//WALL

An animated desktop wallpaper for **Windows** (with [Lively Wallpaper](https://github.com/rocksdanister/lively)) and **Mac** (with [Plash](https://github.com/sindresorhus/Plash)). Its colours follow the album art of whatever you're playing, and it's designed to stay calm in the background rather than pull your attention.

**Install:** [Windows](#install-on-windows-about-2-minutes) · [Mac](#install-on-mac-plash)

![Vice Sunset scene](docs/scene-vice.png)

- 🎨 **Colours follow your music.** Every new song re-themes the whole desktop from its album cover, with no login or account needed.
- 🌆 **Four scenes**, rotating automatically every 30 minutes or locked to your favourite. Switch scenes with the **SCENE buttons on the wallpaper** itself:

  | | |
  |---|---|
  | ![Arena](docs/scene-arena.png) **Arena**: a slow-motion neon car-soccer stadium | ![Glyph Rain](docs/scene-rain.png) **Glyph Rain**: drifting digital code rain |
  | ![Vice Sunset](docs/scene-vice.png) **Vice Sunset**: synthwave palms and skyline | ![Circuit](docs/scene-circuit.png) **Circuit**: data pulses on a circuit board |

- 🔊 **Audio visualizer** that moves with whatever's playing, with four styles and adjustable sensitivity.
- 🕒 **Clock, now-playing card and system stats** (CPU, GPU, RAM, network, and battery on a Mac laptop).
- 🖥️ **Built for ultrawide** (3440×1440) and scales down cleanly to 16:9 and laptop screens. The HUD size is adjustable.

### Windows or Mac?

The wallpaper is the same on both. What differs is the app that puts it on your desktop:

| | Windows | Mac |
|---|---|---|
| Runs in | Lively Wallpaper (free) | Plash (free) plus a small SIGNAL//WALL helper |
| Now playing | Spotify, browsers and most players (Windows media controls) | Spotify and Apple Music |
| Audio visualizer | ✓ | ✓ (macOS 14.2 or later) |
| System stats | CPU, GPU, RAM, network | CPU, GPU, RAM, network, battery |
| Settings | Lively's **Customise** panel | The **gear** on the wallpaper opens a settings page |
| Saves battery | Lively pauses behind fullscreen apps | Lower frame rate on battery and in Low Power Mode |
| Install | Drag a zip into Lively | One line in Terminal |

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

**You need:** macOS 12 or later (14.2 or later for the audio visualizer), [Plash](https://apps.apple.com/app/plash/id1494023538) (free), and Spotify or Apple Music.

1. **Install Plash** from the Mac App Store and open it once.
2. **Open Terminal** (in Applications > Utilities), paste this line and press Return:
   ```bash
   curl -fsSL https://raw.githubusercontent.com/mnmilford/my-lively-wallpaper/main/mac/get.sh | bash
   ```
   It downloads [**SIGNAL-WALL-mac.zip**](https://github.com/mnmilford/my-lively-wallpaper/releases/latest/download/SIGNAL-WALL-mac.zip), installs the SIGNAL//WALL helper so it starts at login, and adds the wallpaper to Plash. No password or admin rights needed.
3. **Play something** in Spotify or Music. macOS asks two questions the first time. Click **Allow** for both:
   - whether **signalwall-helper** may control Spotify (or Music), so it can read the song and cover;
   - whether it may record system audio, so the visualizer can move with the music.
4. In Plash's menu bar menu, turn on **Browsing Mode** so the wallpaper's buttons respond to clicks. You can leave it on.

If you'd rather not paste a command: download the zip, unzip it, type `bash ` (with a space) in Terminal, drag `install.sh` from the folder into the window and press Return.

### Settings

Click the **gear** next to the scene name under the clock. The settings page opens in your browser (at `http://127.0.0.1:8787/settings.html`, which you can also bookmark). It has the same options as Lively's Customise panel (see the table under *Customise* above), plus:

| Mac setting | What it does |
|---|---|
| Visualizer reacts to the Mac's sound | Turn off to stop the helper listening to system audio |
| Battery saver | Drops to 20fps on battery, and 15fps in Low Power Mode |
| Frame cap on battery | The battery frame rate (10–60fps) |

Changes reach the wallpaper within a couple of seconds. A changed setting is marked with a dot, and **↺** puts it back to the default. Settings are kept when you update.

### Switch scenes

Click **AUTO**, **RAIN**, **ARENA**, **VICE** or **CIRCUIT** on the SCENE card (Browsing Mode needs to be on), or pick one on the settings page.

### Options in the address (optional)

You can also set options in the wallpaper's address in Plash (edit the website and add parameters), for example `http://127.0.0.1:8787/?hudScale=1.2&scene=vice`. Anything you change on the settings page wins over these.

| Parameter | What it does |
|---|---|
| `hudScale=1.2` | HUD size (0.5–2.5). If the cards would run into the Dock, they shrink to fit. |
| `bottomInset=80` | Space kept clear at the bottom for the Dock, in pixels. Leave it out if your Dock is hidden. |
| `scene=vice` | `auto`, `rain`, `arena`, `vice` or `circuit` |
| `batterySaver=0` | Don't lower the frame rate on battery |

More are listed under *Preview without Lively* in the developer notes.

### Updating and uninstalling

- **Update:** run the same Terminal line again. Your settings, your Plash entry and the permissions you allowed are kept. (Updating from v1.3.0 or earlier asks for the audio permission one last time.)
- **Uninstall:**
  ```bash
  bash ~/Library/Application\ Support/SIGNAL-WALL/uninstall.sh
  ```
  Then delete the website in Plash.

### Privacy

The helper only listens on `127.0.0.1`, so nothing outside your Mac can reach it, and other websites can't change its settings. It reads the current song from the Spotify and Music apps (it never opens them) and turns system audio into 128 volume levels for the visualizer. No sound, song or setting leaves your Mac.

### Troubleshooting

- **The card says "Nothing playing" or covers stay grey.** Open **System Settings > Privacy & Security > Automation** and turn on Spotify / Music under **signalwall-helper**. The now-playing card only reads Spotify and Apple Music, not music in a web browser.
- **The visualizer doesn't move.** Open **System Settings > Privacy & Security > Screen & System Audio Recording** and allow **signalwall-helper** under **System Audio Recording Only**. If it's already on, turn it off and on again. That's needed once when updating from v1.3.0 or earlier, which were signed differently. The settings page's **Audio** status should then read `LIVE` while music plays. Needs macOS 14.2 or later.
- **The gear or scene buttons don't respond.** Turn on **Browsing Mode** in Plash's menu.
- **The cards are too small or too big.** Change **HUD size** on the settings page.
- **The wallpaper is blank or says it can't connect.** The helper isn't running. Run the install line again. Its log is at `~/Library/Logs/SIGNAL-WALL.log`.

---

## For developers

<details>
<summary>How it works, project layout, previewing and releasing</summary>

### How it works

- **Track info:** Lively's `--system-nowplaying` hook calls `livelyCurrentTrack(json)` with the title, artist and album art (base64) from Windows' media session. Nothing talks to Spotify directly, and nothing needs a server.
- **Audio:** `--audio` calls `livelyAudioListener(array)` with 128 FFT values. These are normalised by auto gain, then drawn by the visualizer.
- **System stats:** `--system-information` calls `livelySystemInformation(json)`.
- **Mac:** `mac/helper/main.swift` is a dependency-free Swift server on `127.0.0.1:8787`. It serves `wallpaper/`, and `GET /api/now-playing` returns the Spotify / Music track (read through each app's AppleScript dictionary) with the cover at a same-origin `/api/art` URL, so the colour engine can read its pixels. The page's `mac` source polls it every 2s; `source=auto` picks it when the page is served by the helper. `GET /api/system` (`mac/helper/system.swift`) adds CPU, GPU, memory, network, battery and Low Power Mode, which `js/mac.js` feeds into the system card and the battery saver. `GET /api/audio` (`audio.swift`) streams 128 spectrum levels from a Core Audio process tap as Server-Sent Events, and `js/mac.js` passes them to `livelyAudioListener` just like Lively's `--audio`. `settings.html` / `js/settings.js` build the settings page from `LivelyProperties.json`; the helper stores changes (`/api/settings`, `settings.swift`) and the wallpaper applies them through the same `SW.applyProperty` path as Lively. Requests that change something need an `X-SignalWall: 1` header, so other websites can't make them.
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
  js/mac.js                 Mac helper extras: settings, gear, audio, system stats, battery saver
  settings.html, js/settings.js   Mac settings page (left out of the Lively zip)
  assets/*.svg              original silhouettes (palm, car, skyline, ball, emblem)
  thumbnail.jpg             Lively library thumbnail
  LivelyInfo.json, LivelyProperties.json
mac/helper/main.swift       Mac helper: local server + Spotify / Music reader (Info.plist is embedded in it)
mac/helper/system.swift     Mac helper: system stats and power state
mac/helper/audio.swift      Mac helper: system audio tap + FFT for the visualizer
mac/helper/settings.swift   Mac helper: settings saved by the settings page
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

**Mac signing:** release and pull-request builds sign the helper with the project's self-signed certificate, "SIGNAL-WALL Code Signing" (repo secrets `MAC_SIGN_P12` and `MAC_SIGN_PASSWORD`, imported by `mac/ci-import-cert.sh`). Every build then has the same code identity, so macOS keeps the permissions people allowed across updates. Keep that certificate: signing with a different one makes everyone allow audio again. Local `mac/build.sh` runs without it are ad-hoc signed, which works but doesn't keep permissions between builds. Pull requests that touch `mac/` or `wallpaper/` get a signed `SIGNAL-WALL-mac` artifact from the *Mac build* workflow.

</details>

## License

[MIT](LICENSE): free to use, modify and share, including in your own wallpapers, as long as the copyright notice comes along.

All artwork is original. The scenes are inspired by car-soccer games, hacker films, synthwave and Vice City-style sunsets, but use no official logos, characters or game art. The fonts (Orbitron, Rajdhani and JetBrains Mono) are loaded from Google Fonts under the SIL Open Font License and aren't bundled in this repo.
