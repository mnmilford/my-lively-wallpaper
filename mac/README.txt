SIGNAL//WALL for macOS (Plash)
==============================

1. Install Plash (free) from the Mac App Store.
2. Open Terminal, type "bash " (with a space), drag install.sh from this folder into the
   Terminal window, and press Return.
3. Play something in Spotify or Music. When macOS asks whether "signalwall-helper" may
   control Spotify (or Music), click Allow.

The installer starts a small helper that runs at login and serves the wallpaper at
http://127.0.0.1:8787/ (this Mac only). It reads the current song and cover from the
Spotify or Music app. It never opens those apps and doesn't need a login.

Tips
- Click the SCENE buttons: turn on Plash > Browsing Mode, click, then turn it off again.
- Options go in the URL in Plash, e.g. http://127.0.0.1:8787/?bottomInset=80&scene=vice
- Covers look grey? Check System Settings > Privacy & Security > Automation >
  signalwall-helper.
- Not available on the Mac: the audio visualiser (it shows a gentle idle wave) and system
  stats. Songs playing in a web browser aren't picked up.

Uninstall: bash ~/Library/Application\ Support/SIGNAL-WALL/uninstall.sh
