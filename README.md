# zflix-tv

Gflix for TVs that only have a web browser, as a static website. It plays the films and TV shows stored in your own
Google Drive: the page signs in to Google, reads the Drive folders itself, fetches posters and details from TMDB and
plays the file in the page. There is no server behind it; the site is only files.

The site is published with GitHub Pages straight from this repository's `main` branch.

| Page | What it is |
|---|---|
| `/` (`index.html`) | The TV app. Driven with a TV remote's arrow keys. |
| `/link.html` | Opened on a phone to sign a TV in: the TV shows a code, the phone signs in to Google and hands the sign-in to the TV, sealed with a key made from that code. |
| `/roku/` (`roku/index.html`) | The same hand-over for the Roku app: type the Roku's 6-digit code, sign in to Google, pick the film and TV-show folders. |
| `/help.html` | Help for the TV app. |

## Files

| File | What it does |
|---|---|
| `app.js` | The app: start-up, sign-in, the library, every screen, the remote's focus, the player's controls. |
| `scan.js` | The Drive scanner: reads the folder tree and works out which file is which film or episode, then matches each to TMDB. |
| `player.js` | Playback. Fetches the MP4 from Drive in pieces and feeds the browser's video element through Media Source Extensions, using mp4box (`mp4box.all.min.js`, licence in `mp4box-LICENSE.txt`). |
| `more.js` | Loaded after `app.js` and wraps parts of it: X-Ray on pause (cast, who is in this scene), title pages with cast and "more like this", Top 10 and trending rows, the player's Options menu, subtitles. |
| `theme.js`, `ghost.js` | The look: colours, the moving background, and Ghost, the mascot. |
| `sw.js` | The service worker. |
| `config.js` | The values the pages need: the Google OAuth client id and the TMDB key. Both are the kind that are public by design in a web page. |
| `app.css`, `assets/`, `*.jpg`, `icon.png`, `tile.png` | Styling and pictures. |
| `GFLIX.md` | Notes from the app's build: how the same code was also served from a Raspberry Pi in one home, and the feature list of version 1.1. |

## How sign-in works

Google sign-in uses OAuth with PKCE, redirecting only to this site's own `link.html`. A TV cannot type or show a
Google sign-in comfortably, so the sign-in is done on a phone and passed to the TV: both sides derive a key from the
short code on the TV's screen, the phone encrypts the sign-in with it and posts it to a public relay, and the TV
collects and opens it. The relay only ever sees the sealed message.

## Running your own copy

1. Fork or copy the repository and switch on GitHub Pages for it.
2. In Google Cloud: create a project, switch on the Drive API, create an OAuth client of type "Web application",
   and add your site's address as an authorised JavaScript origin and `https://<your site>/link.html` as an
   authorised redirect address. While the project is in testing, add each person's Google account as a test user.
3. Get a TMDB API key.
4. Put the client id and the TMDB key in `config.js`.

## What the videos must be

The browser plays MP4 with H.264 video and AAC sound. Other formats in Drive are listed but will not play on most TVs.

The apps for other devices (Android, Fire TV, Linux, Roku) are in a separate repository.
