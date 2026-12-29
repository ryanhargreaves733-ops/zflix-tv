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
(29 Dec 2026: the `pi/` folder is no longer in this repository. It moved to the private `gflix` repository, folder `older-pi-scripts/`.)
Radarr/Sonarr keys for requests: `~/.config/gflix/arr.json` on the Pi (copied from the laptop's config.xml files).

Home Assistant: `input_text.gflix_command` ("cmd|arg|nonce") is what the scripts set; the Pi watches it over HA's websocket and
hands the command to the TV app's long-poll (`/api/cmd/wait`). `script.gflix_command` launches the app itself (with `?play=`)
when `sensor.gflix` hasn't reported in 150 s. The Ghost brain's prompt (HA-App/brain/ghostbrain.py) describes the same.

Files: `app.js` (pages, focus, player UI, features), `player.js` (GRelay + ZPlayer), `theme.js`/`ghost.js` (the Ghost app's look
and Ghost himself, from ~/MusicApp/web), `scan.js` (Drive scanner + TMDB), `link.html` (phone link page), `config.js` (keys).

## 1.1 (built overnight 10–11 Dec 2026, staged in ~/gflix/www-next on the Pi; live only when Ryan says go: `pi/go-live.sh`)

Everything new lives in `more.js` (loaded after app.js; it wraps openTitle, rowsFor, navHtml, drawP, P.key, P.act, command, seekBy, fitEps, showRows) plus five small hooks in app.js (`titleExtras`, `settingsExtras`, the SETS rail entry, `osOK`, the speed command) and new CSS at the end of app.css.

- **X-Ray v2** (pause): live TMDB cast incl. guest stars, "In this scene" from the subtitle cues, facts/crew/tagline, More like this. ▲ from the bar focuses it: ◀ ▶ actors, OK → actor page (bio, age, filmography with IN GFLIX badges) → OK on a credit → Play/Open if owned, else **Request in Radarr/Sonarr** + where it streams (GB). BACK steps back, then to the bar.
- **Title page**: TMDB logo artwork for the title, Cast row (OK → full actor page with their films), More like this (TMDB recommendations; owned ones are your cards, others open where-to-watch/Request), More in <collection>.
- **Home**: Top 10 on each service today (numbered), Trending this week, SETS (collections) on the rail; Films/Shows pages get the Popular-on rows; clock top right on every page. Who's watching? at start when there is more than one profile (skipped for `?play=` launches; Settings → Ask who's watching).
- **Player**: cog = Options (Audio, Subtitles, Next episode, Episodes, Quality for films with several copies, Start from the beginning, Speed 0.75–2, Picture fit/fill/zoom, Sleep timer incl. end of video → lights off + TV standby via Pi `/api/sleep`, Autoplay next on/off, Skip step 5/10/15/30, Skip intro +85 s, Ambient lights, Playback info, Mark as watched and exit). ▼ with the bar hidden opens it. Clock + "Ends at" in the top right; Up Next card 45 s before the end (OK plays it when the bar is hidden); Still watching? after 90 min without a key; ◀ ▶ jumps grow while you keep pressing; 0–9 jump to 0–90 %; INFO = stats; RED/GREEN ∓60 s; film facts while loading; done at 92 %.
- **Subtitles v2**: tracks from `.srt/.vtt` files next to the video in Drive (`/srt/{id}`), OpenSubtitles through the Pi with the Pi's own key (`~/.config/gflix/os.json`, injected by server.py) or the one from the phone app's settings (`S.auth.settings.osKey` or the sync file's `arr.osKey`); the phone's release-name scoring picks the file; menu with Find online (12 languages), Size, Timing ±0.5 s.
- **Ghost/HA commands added**: subs <language|off|bigger|smaller|later|earlier>, audio, episodes, options, xray, actor <name>, similar, sleep <min|end|off>, aspect <fit|fill|zoom>, autoplay <on|off>, info, request <title>, collections, trending. `pi/ghost-prompt-1.1.py` updates Ghost's prompt (run by go-live.sh).
- Local test: `.claude/launch.json` gflix-static → http://localhost:8812/?pi=1 with an injected library (see the session notes); the Pi APIs 404 there.
