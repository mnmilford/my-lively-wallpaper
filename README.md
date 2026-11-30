# SIGNAL//WALL

A web wallpaper for **Lively Wallpaper** (Windows) that also runs in **Plash** (macOS). Its colours follow the album art of whatever Spotify is playing. It has four scenes, all original art "inspired by" the themes rather than copied from them:

| Scene | Inspired by | What's on screen |
|---|---|---|
| `rain` | The Matrix / hacker culture | Slow digital glyph rain in the album colours |
| `arena` | Rocket League / car soccer | A neon stadium in slow motion: up to two cars glide past with soft ribbon trails, a ball floats, and dust drifts through the light beams. **A new track gives a gentle goal glow, a floor ripple and rising embers.** |
| `vice` | GTA 6 / Vice City / synthwave | Sliced sunset, coastal skyline, slowly swaying palms, neon grid, distant tail-lights |
| `circuit` | General tech | PCB traces with a few slow data pulses around a central chip |

`auto` rotates scenes every 30 minutes by default, switching at the next track boundary. Set `autoMinutes=0` to rotate on every track change instead.

**Calm by design.** This is a background, so:
- Nothing flashes or jumps.
- Music only nudges motion and glow by about ±15%, through a slow 2.5-second "mood" envelope. Only the visualizer reacts at beat speed.
- Brief gaps (ads, pauses, skips) are held for 15 seconds, so colors don't bounce.
- The HUD has no blinking or ticking elements: seconds and the status line are off by default.
- The HUD drifts a few pixels over 20 minutes to protect OLED panels from burn-in.

---

## 1. Research summary: what has to exist

### How the wallpaper gets "now playing"

| Option | Platform | Auth | Album art for colour | Progress bar | Verdict |
|---|---|---|---|---|---|
| **Lively `livelyCurrentTrack`** (Windows media session) | Windows only | none | ✅ base64 thumbnail, no CORS problems | ❌ not provided | **Primary on Windows.** Zero setup; works with the Spotify desktop app. |
| **Spotify Web API via droplet relay** | anywhere | one-time OAuth on the server | ✅ via `/api/art` same-origin proxy | ✅ | **Primary on Mac/Plash**, optional on Windows |
| Spotify Web API directly in the page (PKCE) | anywhere | OAuth inside the wallpaper webview | needs CORS-safe images | ✅ | Not recommended: logging in inside Lively or Plash is awkward, and every device needs its own token |

Key facts found:

- **Lively web API** ([Web Guide V – System Data](https://github.com/rocksdanister/lively/wiki/Web-Guide-V-:-System-Data), [Web Guide IV – Interaction](https://github.com/rocksdanister/lively/wiki/Web-Guide-IV-:-Interaction)):
  - The `--system-nowplaying` flag calls `livelyCurrentTrack(json)`. The payload has `Title`, `Artist`, `AlbumTitle`, `AlbumArtist`, `Genres`, `Thumbnail` (raw base64, no `data:` prefix) and more. It sends `null` when nothing is playing.
  - `--audio` calls `livelyAudioListener(arr)` with 128 values, usually 0–1. The visualizer uses this.
  - `--system-information` calls `livelySystemInformation(json)` with `CurrentCpu`, `CurrentGpu3D`, `TotalRam`, `CurrentRamAvail`, `CurrentNetDown/Up` (bytes/s) and the CPU/GPU names.
  - `--pause-event true` calls `livelyWallpaperPlaybackChanged(json)` with `{IsPaused}`. JavaScript keeps running during a pause, so the page stops its own loop.
  - `LivelyProperties.json` generates the settings UI: slider, checkbox, dropdown (returns an index), color, textbox, button, label and folderDropdown. Changes arrive through `livelyPropertyListener(name, val)`.
- **Spotify Web API, February 2026 changes** ([announcement](https://developer.spotify.com/blog/2026-02-06-update-on-developer-access-and-platform-security), [migration guide](https://developer.spotify.com/documentation/web-api/tutorials/february-2026-migration-guide)). A Development Mode app now **needs Spotify Premium on the owner's account**, allows **one Client ID per developer** and **up to 5 users**. A personal wallpaper fits within that. The relay only uses `GET /v1/me/player/currently-playing` (scopes `user-read-currently-playing user-read-playback-state`). Audio-features and audio-analysis (BPM, energy) are not available to new apps, so beat-reactivity comes from Lively's audio array instead.
- **macOS:** Lively is Windows-only. [Plash](https://github.com/sindresorhus/Plash) (free, open source) shows any URL as the desktop background. The MacBook Neo panel is **2408×1506** ([Apple specs](https://support.apple.com/126322)). At default scaling that is roughly a 1204×753 CSS viewport (16:10). Your ultrawide is 3440×1440 (21.5:9).

### Recommended architecture

```
 Windows (Lively)                                  DigitalOcean droplet (nginx + Let's Encrypt)
 ┌───────────────────────────────┐                 ┌──────────────────────────────────────────┐
 │ signalwall-local.zip           │                 │ node server/server.js  (no npm deps)       │
 │  index.html + js + assets      │                 │  /            -> wallpaper/ (static)       │
 │  livelyCurrentTrack ◄── Windows│                 │  /api/now-playing -> Spotify Web API       │
 │  livelyAudioListener ◄── audio │   (optional)    │  /api/art?u=  -> cover proxy (same-origin) │
 │  source=auto: Lively first ────┼───────────────► │  /auth/login  -> one-time Spotify OAuth    │
 └───────────────────────────────┘                 └──────────────────────────────────────────┘
                                                                ▲
 macOS (Plash) ── https://wall.example.com/?key=VIEW_KEY ───────┘
```

**Why a local Lively package and not only "Add URL"?** The Lively hooks are turned on by `Arguments` in `LivelyInfo.json`. A plain URL wallpaper may not carry those flags. There are two options:
- `signalwall-local.zip`: the full code is inside the package. This is the most reliable option.
- `signalwall-remote.zip`: a launcher that redirects to the droplet, so you only update code in one place. **Check on first install** that the hooks still fire after the redirect: the status line in the bottom-left should read `SRC LIVELY`.

## 2. Layout and scaling

- Everything is sized from **viewport height**. The root `font-size: clamp(12px, 0.9vh + 0.25vw, 24px)` gives about 21.6px at 3440×1440 and 12px on the MacBook Neo.
- The HUD sits in the **right-hand column**: clock at the top, now-playing card, then system stats at the bottom (hidden below 820px tall). The visualizer is bottom-centre and the status line bottom-left. The top-left stays clear for desktop icons.
- Each scene's focal point (sun, goal, chip) sits at 43% of the width on ultrawide, 40% at 16:9 and 36% at 16:10, so the card never covers it.
- The bottom ~5vh is left clear for the taskbar or Dock.

## 3. Colour engine (`js/color.js`)

1. The cover is downscaled to 48×48, then grouped into 8 colour clusters with k-means using perceptual RGB weights.
2. Each cluster gets a vibrancy score: `√population × chroma^1.1 × closeness to mid-lightness`. It uses chroma `(max−min)/255` rather than HSL saturation, because saturation blows up near black and white, so JPEG noise in a black area would otherwise count as vivid.
3. Roles are assigned:
   - **a1** is the most vibrant cluster.
   - **a2** and **a3** are the next most vibrant clusters with distinct hues (fallbacks rotate the hue).
   - **bg** is the hue of the most common saturated colour at about 5% lightness, and **bg2** is the same at about 13%.
   - **ink** is near-white, tinted with a1.
4. Accents are clamped to 55–68% lightness and at least 55% saturation, so they glow on a dark background. Dark yellows are moved to brown to avoid olive mud.
   - Near-monochrome covers keep their faint tint, taken from a chroma-weighted average hue.
   - Truly grey covers get a neutral silver accent.
   - Artist text uses a lightened accent (`--a1t`) for contrast.
5. The palette eases in over `colorSpeed` seconds. CSS variables are updated at about 15Hz, and canvas scenes read the live palette every frame. Expensive static layers re-render about three times a second during a fade and cross-fade between renders, so the change looks smooth.

## 4. Run it locally

```powershell
node signalwall/server/server.js
```
Then open `http://127.0.0.1:8787/`. With no Spotify credentials the page runs in **demo mode**: six fictional tracks with generated covers cycle every 14s, so you can watch the colours change. URL params override defaults (handy for Plash):

`?scene=vice|arena|rain|circuit|auto  &autoMinutes=30  &source=auto|lively|relay|demo|off  &fps=30  &quality=0.75  &intensity=0.8  &clock24=0  &seconds=1  &stats=0  &status=1  &drift=0  &bottomInset=80  &key=VIEW_KEY  &relay=https://wall.example.com`

On the Mac, use `bottomInset` to keep the visualizer clear of the Dock (try about 80).

**Audio visualizer** (Lively `--audio`; on the Mac there's no audio feed, so it shows a gentle idle wave):

| Setting | URL param | What it does |
|---|---|---|
| Style | `vizStyle=mirror\|spectrum\|wave\|ring` | Mirrored bars (bass in the centre), spectrum bars with falling peak caps, a smooth wave, or a halo of rays bursting from behind the album art |
| Sensitivity | `vizSensitivity=1.5` | Gain multiplier, 0.25–5 |
| Auto gain | `vizAutoGain=1` | Normalises to the recent peak (decays over about 5s), so quiet and loud tracks both fill the bars. A small noise gate keeps silence flat. |
| Smoothing | `vizSmoothing=0.5` | 0 = snappy, 1 = very fluid |
| Bar count | `vizBars=64` | 16–128 |
| Height / Opacity | `vizHeight=1`, `vizOpacity=0.7` | Size and strength of the bottom visualizer |

Turn on the status line to see `AUDIO LIVE`, `STALLED` or `NONE`, which shows whether Lively's audio feed is arriving. In the console, `SW.vizDebug()` shows the current gain peak and bar levels.

In the console, `SW.debug.scene('arena')` switches scene and `SW.debug.step(90)` renders 90 frames.

## 5. Install in Lively (Windows)

```powershell
./signalwall/tools/package-lively.ps1 -RemoteUrl https://wall.example.com/
```
Drag `dist/signalwall-local.zip` onto the Lively window. Open the wallpaper's **Customise** panel for scene, colour fade, accent override, HUD toggles, fps cap and render resolution.
If Spotify's track info doesn't show up, make sure Spotify's "Show desktop overlay when using media keys" / Windows media controls are on. Some players need this, according to Lively's docs.

## 6. Deploy the relay to the droplet

1. Create an app at https://developer.spotify.com/dashboard (Web API). Add the redirect URI `https://wall.example.com/auth/callback`. Spotify requires HTTPS, except for loopback IPs.
2. On the droplet:
   ```bash
   sudo useradd -r -s /usr/sbin/nologin signalwall
   sudo mkdir -p /opt/signalwall && sudo chown signalwall: /opt/signalwall
   # copy signalwall/{server,wallpaper} to /opt/signalwall
   cp server/.env.example server/.env && chmod 600 server/.env   # fill in client id/secret, ADMIN_KEY, VIEW_KEY
   sudo mkdir -p /opt/signalwall/server/data && sudo chown signalwall: /opt/signalwall/server/data
   sudo cp server/deploy/signalwall.service /etc/systemd/system/ && sudo systemctl enable --now signalwall
   sudo cp server/deploy/nginx-signalwall.conf /etc/nginx/sites-available/signalwall   # edit server_name
   sudo ln -s /etc/nginx/sites-available/signalwall /etc/nginx/sites-enabled/ && sudo certbot --nginx -d wall.example.com
   ```
   Node 18 or later is required; there are no npm packages.
3. Visit `https://wall.example.com/auth/login?key=ADMIN_KEY` once and approve. The refresh token is saved to `server/data/tokens.json`.
4. On the Mac, set Plash to `https://wall.example.com/?key=VIEW_KEY`.

How the relay behaves:
- It caches Spotify responses for 2.5s and honours `429 Retry-After`.
- After an error it backs off for 15s.
- Every outbound call has an 8s timeout.
- It only proxies images from Spotify's CDN hosts.
- `/api/*` requires `VIEW_KEY` when one is set. **Set one**: without it, anyone with the URL can see what you're listening to.
- The client schedules its next poll for just after the current song should end, and polls every 15s when nothing is playing.

Note: `?key=` values (both `ADMIN_KEY` and `VIEW_KEY`) end up in nginx access logs. Either turn off `access_log` for this site, or treat `VIEW_KEY` as low-value. The relay also accepts an `X-View-Key` header for clients that can send one.

## 7. Files

```
wallpaper/            the page (also the Lively package root)
  index.html, css/style.css
  js/config.js        defaults, URL params, event bus
  js/color.js         palette extraction + presets
  js/nowplaying.js    Lively / relay / demo sources
  js/scenes.js        rain, arena, vice, circuit (+ sprite tinting, cached static layers)
  js/hud.js           clock, now-playing card, stats, visualiser
  js/main.js          loop, fps cap, palette easing, scene switching, Lively hooks
  assets/*.svg        original silhouettes: palm, rocket car, skyline, ball, emblem
  LivelyInfo.json, LivelyProperties.json
server/               zero-dependency relay + deploy/ (systemd, nginx)
tools/package-lively.ps1
```

## 8. Not verified yet / next steps

- [ ] Install in real Lively and confirm the hooks fire, especially multi-flag `Arguments` and the remote redirect launcher.
- [ ] Check whether `--audio` works with `"Type": 1` (web) or needs Lively's web-audio type on the installed version.
- [ ] Bundle the fonts locally (woff2 in `assets/`) so the offline package doesn't depend on Google Fonts. They load non-blocking for now and fall back to system fonts.
- [ ] End-to-end Spotify relay with real credentials. Only the not-configured paths have been tested so far.
- [ ] Thumbnail/preview image for the Lively library (`Thumbnail` is blank for now).
- [ ] Measure the GPU cost on the real 3440×1440 screen at 30fps. In the test browser, scene draw times were 3–11 ms per frame.
- Ideas: per-genre scene choice (Lively's payload includes `Genres`), lyric ticker, game-launch detection to switch scene, and more motifs (controller glyphs, an RGB keyboard wave).

> Personal-use note: all art here is original. Don't ship official logos or game art in a shared package. For your own desktop you can drop your own images into `assets/` and draw them in a scene.
