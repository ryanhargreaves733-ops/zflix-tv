# Gflix (the Hisense / VIDAA app, rebuilt from Zflix TV on 2026-12-10)

Same code, served two ways:

| | Ryan's bedroom Hisense | Bro's TV |
|---|---|---|
| Address | `http://192.168.0.167:8794/?app=1` (the Pi) | `https://ryanhargreaves733-ops.github.io/zflix-tv/?app=1` |
| Player | the TV's own player; the Pi relays Google Drive (`pi/server.py`: 4 connections, 4 MB blocks, 384 MB read-ahead) | MSE + mp4box in the page (`player.js` ZPlayer, 90 s kept) |
| Colours | Room Glow from the bedroom lights (`/api/theme`), or Poster Glow / Blue Dream | Poster Glow / Blue Dream |
| Ghost / HA | yes: `script.gflix_open`, `script.gflix_command`, `sensor.gflix` | no |
| Requests, downloads, subtitles, ambient lights | yes (Radarr/Sonarr on the laptop, OpenSubtitles, HA lights) | no |

Pi: `~/gflix/server.py` + `~/gflix/www/` (this folder minus `pi/`), user service `gflix.service`, log `~/gflix/tv.log`.
Deploy: `rsync -a --delete --exclude .git --exclude pi ./ pi:~/gflix/www/ && scp pi/server.py pi:~/gflix/ && ssh pi systemctl --user restart gflix`.
Radarr/Sonarr keys for requests: `~/.config/gflix/arr.json` on the Pi (copied from the laptop's config.xml files).

Home Assistant: `input_text.gflix_command` ("cmd|arg|nonce") is what the scripts set; the Pi watches it over HA's websocket and
hands the command to the TV app's long-poll (`/api/cmd/wait`). `script.gflix_command` launches the app itself (with `?play=`)
when `sensor.gflix` hasn't reported in 150 s. The Ghost brain's prompt (HA-App/brain/ghostbrain.py) describes the same.

Files: `app.js` (pages, focus, player UI, features), `player.js` (GRelay + ZPlayer), `theme.js`/`ghost.js` (the Ghost app's look
and Ghost himself, from ~/MusicApp/web), `scan.js` (Drive scanner + TMDB), `link.html` (phone link page), `config.js` (keys).
