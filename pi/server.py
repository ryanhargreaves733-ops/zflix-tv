#!/usr/bin/env python3
"""Gflix on the Pi (port 8794): the bedroom TV's copy of the Gflix web app, plus everything the TV can't do on its own.

Why a Pi side: Google refuses a sign-in inside a video address, so a TV with no server has to download the film in
pieces and feed them to the player itself (MSE + mp4box), which is heavy on a TV's small memory. Here the TV's own
player gets a plain address, /drive/<fileId>?s=<session>, and this server fetches the film from Google Drive with the
TV's sign-in (handed over with POST /api/token, kept in memory only), passing Range requests through so seeking works.
The Drive side is the phone app's engine in miniature: 4 MB blocks, up to 4 connections at once, reading ahead of
where the TV is (up to ~380 MB) into a memory cache, so the connections' speeds add up and dips are absorbed.

Also: Room Glow colours from the bedroom lights (/api/theme), what's playing into Home Assistant (sensor.gflix, for
Ghost), Radarr/Sonarr requests and their progress (/api/request, /api/requests), sidecar subtitles as WebVTT (/srt),
OpenSubtitles through the Pi (/os/...), a connection test (/api/speed) and the TV's error log (/api/log).
Nothing here ever logs a token or key.
"""
import asyncio, base64, collections, hashlib, json, os, re, time
from pathlib import Path

import aiohttp
from aiohttp import web

PORT = 8794
HERE = Path(__file__).resolve().parent
WWW = HERE / "www"
LOG = HERE / "tv.log"
HA = "http://127.0.0.1:8123"
HA_TOKEN_F = Path.home() / ".config/ghost/ha_token"
ARR_F = Path.home() / ".config/gflix/arr.json"
LIGHTS = ["light.bedroom_bedroom_main", "light.bedroom_light_strip"]
TV_ENTITY = "media_player.living_room_tv"                    # the Hisense (HA's "Bedroom TV" since the swap)
DRIVE = "https://www.googleapis.com/drive/v3/files/"
BLOCK = 4 * 1024 * 1024          # one Drive request
CONNS = 4                        # Drive connections at once per film
AHEAD = 96                       # blocks read ahead of the TV (384 MB)
CACHE_MAX = 768 * 1024 * 1024    # memory given to blocks, all films together
FILE_ID = re.compile(r"^[A-Za-z0-9_-]{10,200}$")
SESSION = re.compile(r"^[A-Za-z0-9_-]{8,64}$")

routes = web.RouteTableDef()
tokens = {}                      # session -> [token, when handed over]
meta = {}                        # fileId -> {"size", "mime"}
cache = collections.OrderedDict()  # (fileId, block) -> bytes, least recently used first
cache_bytes = 0
BUSY = {"until": 0.0, "logged": 0.0}   # Drive said 403/429 lately: fewer connections until it calms down
inflight = {}                    # (fileId, block) -> Future
films = {}                       # fileId -> {"want": block the TV is on, "at": time, "task": prefetcher, "s": session}
_http = None
CMDS = []                        # commands for the TV app from Home Assistant (Ghost runs its scripts), oldest first
CMD_EVENT = None
LIGHTS_STATE = {"on": False, "sent_at": 0.0, "last": None, "saved": None}
AMB_SCENE = "gflix_lights_before"


def log(msg):
    def write():
        try:
            if LOG.exists() and LOG.stat().st_size > 1024 * 1024:
                os.replace(LOG, str(LOG) + ".old")
            with open(LOG, "a") as f:
                f.write(time.strftime("%d %H:%M:%S ") + str(msg).replace("\n", " ")[:2000] + "\n")
        except OSError:
            pass
    return asyncio.get_running_loop().run_in_executor(None, write)


def http():
    global _http
    if _http is None:
        _http = aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=None, sock_connect=15, sock_read=60),
                                      connector=aiohttp.TCPConnector(limit=16, ttl_dns_cache=600))
    return _http


def J(d, status=200):
    return web.json_response(d, status=status, headers={"Cache-Control": "no-store"})


def tok_for(session):
    t = tokens.get(session)
    return t[0] if t else None


# ---------------------------------------------------------------- the app's files
@routes.get("/")
async def index(req):
    """index.html with each file's link stamped with when it last changed, so the TV never keeps an old copy."""
    html = (WWW / "index.html").read_text()
    def stamp(m):
        p = WWW / m.group(1)
        return "%s?v=%d" % (m.group(1), int(p.stat().st_mtime) if p.exists() else 0)
    html = re.sub(r'((?:[a-z0-9_/-]+)\.(?:js|css))\?v=\d+', stamp, html)
    return web.Response(text=html, content_type="text/html", headers={"Cache-Control": "no-store"})


@routes.get("/api/hello")
async def hello(_):
    return J({"app": "gflix", "pi": True})


# ---------------------------------------------------------------- the TV's sign-in, kept in memory
@routes.post("/api/token")
async def token(req):
    d = await req.json()
    s, t = str(d.get("s", "")), str(d.get("t", ""))
    if not SESSION.match(s) or not (20 < len(t) < 4096):
        raise web.HTTPBadRequest()
    tokens[s] = [t, time.time()]
    for k in [k for k, v in tokens.items() if time.time() - v[1] > 6 * 3600]:
        del tokens[k]
    return J({"ok": True})


# ---------------------------------------------------------------- linking: the TV page is plain http here, so it has no WebCrypto; the Pi does the maths
# (the same scheme as the phone and Fire Stick link: topic = sha256("zflix-topic:"+code), key = sha256("zflix-link:"+code), AES-GCM)
@routes.post("/api/link/topic")
async def link_topic(req):
    d = await req.json()
    code = str(d.get("code") or "")
    if not re.match(r"^\d{10}$", code):
        raise web.HTTPBadRequest()
    return J({"topic": "zflix-" + hashlib.sha256(("zflix-topic:" + code).encode()).hexdigest()[:24]})


@routes.post("/api/link/open")
async def link_open(req):
    """Opens the phone's sealed sign-in for the TV (nothing kept, nothing logged)."""
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    d = await req.json()
    code, sealed = str(d.get("code") or ""), str(d.get("sealed") or "")
    if not re.match(r"^\d{10}$", code) or not sealed:
        raise web.HTTPBadRequest()
    try:
        raw = base64.b64decode(re.sub(r"\s+", "", sealed))
        key = hashlib.sha256(("zflix-link:" + code).encode()).digest()
        text = AESGCM(key).decrypt(raw[:12], raw[12:], None).decode()
    except Exception:
        raise web.HTTPBadRequest(text="That code didn't open it")
    return web.Response(text=text, content_type="application/json", headers={"Cache-Control": "no-store"})


# ---------------------------------------------------------------- Drive files for the TV's player
async def file_meta(fid, tok):
    if fid in meta:
        return meta[fid]
    async with http().get(DRIVE + fid + "?fields=size,mimeType,name&supportsAllDrives=true",
                          headers={"Authorization": "Bearer " + tok}) as r:
        if r.status != 200:
            await log("drive meta %s: %d %s" % (fid, r.status, (await r.text())[:300].replace("\n", " ")))
            raise web.HTTPBadGateway(text="Drive said %d" % r.status)
        j = await r.json()
    mime = j.get("mimeType") or "video/mp4"
    if (j.get("name") or "").lower().endswith((".mp4", ".m4v")):
        mime = "video/mp4"
    meta[fid] = {"size": int(j.get("size") or 0), "mime": mime}
    return meta[fid]


def remember(key, data):
    global cache_bytes
    if key in cache:
        cache_bytes -= len(cache.pop(key))
    cache[key] = data
    cache_bytes += len(data)
    while cache_bytes > CACHE_MAX and cache:
        _, old = cache.popitem(last=False)
        cache_bytes -= len(old)


async def fetch_block(fid, n, size, session):
    """One block from Drive (shared by whoever wants it); retried a few times, waiting for a fresh sign-in on 401."""
    key = (fid, n)
    if key in cache:
        cache.move_to_end(key)
        return cache[key]
    fut = inflight.get(key)
    if fut:
        return await fut
    fut = inflight[key] = asyncio.get_running_loop().create_future()
    try:
        a, b = n * BLOCK, min(size, (n + 1) * BLOCK) - 1
        last = None
        for attempt in range(14):
            tok = tok_for(session)
            if not tok:
                raise web.HTTPForbidden(text="No sign-in for this session")
            try:
                async with http().get(DRIVE + fid + "?alt=media&supportsAllDrives=true",
                                      headers={"Authorization": "Bearer " + tok, "Range": "bytes=%d-%d" % (a, b)}) as r:
                    if r.status in (200, 206):
                        data = await r.read()
                        if len(data) == b - a + 1:
                            remember(key, data)
                            fut.set_result(data)
                            return data
                        last = "short read %d" % len(data)
                    elif r.status == 401:
                        last = "401"
                        await asyncio.sleep(2)              # the TV renews its sign-in and hands it over again
                    elif r.status in (403, 429) or r.status >= 500:
                        last = str(r.status)
                        body = (await r.text())[:200].replace("\n", " ")
                        if time.time() - BUSY.get("logged", 0) > 30:
                            BUSY["logged"] = time.time()
                            await log("drive %d on block %d: %s" % (r.status, n, body))
                        BUSY["until"] = time.time() + min(20, 2 * (attempt + 1))    # Drive is rate-limiting: the read-ahead eases off
                        await asyncio.sleep(min(10, 0.8 * (1.6 ** attempt)))
                    else:
                        raise web.HTTPBadGateway(text="Drive said %d" % r.status)
            except (aiohttp.ClientError, asyncio.TimeoutError) as e:
                last = repr(e)[:80]
                await asyncio.sleep(0.5 * (attempt + 1))
        raise web.HTTPBadGateway(text="Drive stopped sending (%s)" % last)
    except BaseException as e:
        if not fut.done():
            fut.set_exception(e)
        raise
    finally:
        inflight.pop(key, None)


async def prefetcher(fid):
    """Keeps the blocks after where the TV is coming in, up to 4 at once; stops once the TV has gone quiet."""
    f = films[fid]
    try:
        while time.time() - f["at"] < 90:
            size = (meta.get(fid) or {}).get("size", 0)
            total = (size + BLOCK - 1) // BLOCK
            running = [k for k in inflight if k[0] == fid]
            started = 0
            conns = 1 if time.time() < BUSY["until"] else CONNS
            for n in range(f["want"], min(total, f["want"] + AHEAD)):
                if len(running) + started >= conns:
                    break
                if (fid, n) in cache or (fid, n) in inflight:
                    continue
                asyncio.get_running_loop().create_task(_quiet(fetch_block(fid, n, size, f["s"])))
                started += 1
            await asyncio.sleep(0.15)
    finally:
        f["task"] = None


async def _quiet(coro):
    try:
        await coro
    except Exception:
        pass


@routes.get("/drive/{fid}")
async def drive(req):
    fid, session = req.match_info["fid"], req.query.get("s", "")
    if not FILE_ID.match(fid) or not tok_for(session):
        raise web.HTTPForbidden(text="No sign-in for this session")
    m = await file_meta(fid, tok_for(session))
    size = m["size"]
    rng = req.headers.get("Range", "")
    mm = re.match(r"bytes=(\d*)-(\d*)", rng)
    if mm and (mm.group(1) or mm.group(2)):
        a = int(mm.group(1)) if mm.group(1) else max(0, size - int(mm.group(2)))
        b = int(mm.group(2)) if mm.group(1) and mm.group(2) else size - 1
        b = min(b, size - 1)
        if a >= size:
            return web.Response(status=416, headers={"Content-Range": "bytes */%d" % size})
        status = 206
    else:
        a, b, status = 0, size - 1, 200
    headers = {"Content-Type": m["mime"], "Accept-Ranges": "bytes", "Content-Length": str(b - a + 1), "Cache-Control": "no-store"}
    if status == 206:
        headers["Content-Range"] = "bytes %d-%d/%d" % (a, b, size)
    resp = web.StreamResponse(status=status, headers=headers)
    await resp.prepare(req)
    if req.method == "HEAD":
        return resp
    f = films.setdefault(fid, {"want": 0, "at": 0, "task": None, "s": session})
    f["s"] = session
    try:
        for n in range(a // BLOCK, b // BLOCK + 1):
            f["want"], f["at"] = n, time.time()
            if not f["task"]:
                f["task"] = asyncio.get_running_loop().create_task(prefetcher(fid))
            data = await fetch_block(fid, n, size, session)
            lo = a - n * BLOCK if n == a // BLOCK else 0
            hi = b - n * BLOCK + 1 if n == b // BLOCK else len(data)
            await resp.write(data[lo:hi])
        await resp.write_eof()
    except (ConnectionResetError, asyncio.CancelledError, aiohttp.ClientConnectionError):
        pass                                             # the TV seeked or closed the player: normal
    except web.HTTPException as e:
        await log("drive %s: %s" % (fid, e.text))
    except Exception as e:
        await log("drive %s: %r" % (fid, e))
    return resp


@routes.get("/api/speed")
async def speed(req):
    """How fast Drive delivers to the Pi right now: 24 MB on one connection, then 24 MB on four (the player's way)."""
    fid, session = req.query.get("id", ""), req.query.get("s", "")
    tok = tok_for(session)
    if not FILE_ID.match(fid) or not tok:
        raise web.HTTPForbidden()
    m = await file_meta(fid, tok)
    out = {}
    for conns in (1, 4):
        n0 = (m["size"] // BLOCK) // 2 + conns * 10
        t0 = time.time()
        for k in range(n0, n0 + 6):
            cache.pop((fid, k), None)
        if conns == 1:
            for k in range(n0, n0 + 6):
                await fetch_block(fid, k, m["size"], session)
        else:
            await asyncio.gather(*[fetch_block(fid, k, m["size"], session) for k in range(n0, n0 + 6)])
        out["%d" % conns] = round(6 * BLOCK * 8 / 1e6 / max(0.01, time.time() - t0), 1)   # Mbit/s
    return J(out)


# ---------------------------------------------------------------- Home Assistant: Room Glow colours in, what's playing out
async def ha(method, path, body=None):
    tok = HA_TOKEN_F.read_text().strip()
    async with http().request(method, HA + path, json=body, headers={"Authorization": "Bearer " + tok},
                              timeout=aiohttp.ClientTimeout(total=10)) as r:
        return await r.json() if r.content_type == "application/json" else None


@routes.get("/api/theme")
async def theme(_):
    """The bedroom lights that are on, brightest first: [[r,g,b], ...] (Room Glow takes its colours from them)."""
    out = []
    for ent in LIGHTS:
        try:
            s = await ha("GET", "/api/states/" + ent)
        except Exception:
            continue
        if not s or s.get("state") != "on":
            continue
        a = s.get("attributes") or {}
        rgb, bri = a.get("rgb_color"), a.get("brightness") or 255
        if rgb and len(rgb) == 3:
            out.append({"rgb": rgb, "bri": bri, "name": a.get("friendly_name") or ent})
    out.sort(key=lambda x: -x["bri"])
    return J({"lights": [x["rgb"] for x in out], "names": [x["name"] for x in out]})


@routes.post("/api/now")
async def now(req):
    """What the TV is doing -> sensor.gflix in Home Assistant (state playing / paused / idle, the title as attributes)."""
    d = await req.json()
    state = d.get("state") or "idle"
    attrs = {"friendly_name": "Gflix", "icon": "mdi:movie-open-play", "title": d.get("title") or "", "episode": d.get("episode") or "",
             "position": int(d.get("pos") or 0), "duration": int(d.get("dur") or 0), "file": d.get("file") or "", "page": d.get("page") or ""}
    try:
        await ha("POST", "/api/states/sensor.gflix", {"state": state, "attributes": attrs})
    except Exception as e:
        await log("now -> HA: %r" % e)
    return J({"ok": True})


# ---------------------------------------------------------------- commands for the TV (from Home Assistant scripts, which Ghost runs)
@routes.post("/api/cmd")
async def cmd(req):
    """{"cmd": "play"|"open"|"pause"|"resume"|"toggle"|"stop"|"next"|"seek"|"restart"|"speed"|"subs"|"skip"|"surprise"|"home"|"search"|..., "arg": "..."}"""
    d = await req.json()
    c = str(d.get("cmd") or "")[:30]
    if not c:
        raise web.HTTPBadRequest()
    CMDS.append({"cmd": c, "arg": str(d.get("arg") or "")[:200], "at": time.time()})
    del CMDS[:-20]
    CMD_EVENT.set()
    await log("cmd %s %s" % (c, d.get("arg") or ""))
    return J({"ok": True, "queued": len(CMDS)})


@routes.get("/api/cmd/wait")
async def cmd_wait(_):
    """The TV app's long-poll: answers at once with what's queued, else waits up to 25 s. Commands older than a minute are dropped."""
    if not CMDS:
        CMD_EVENT.clear()
        try:
            await asyncio.wait_for(CMD_EVENT.wait(), 25)
        except asyncio.TimeoutError:
            pass
    out = [c for c in CMDS if time.time() - c["at"] < 60]
    CMDS.clear()
    return J({"cmds": out})


# ---------------------------------------------------------------- ambient lights: the bedroom lights follow the film (the TV samples the picture)
@routes.post("/api/lights")
async def lights(req):
    d = await req.json()
    rgb, bri = d.get("rgb"), int(d.get("bri") or 0)
    if not (isinstance(rgb, list) and len(rgb) == 3):
        raise web.HTTPBadRequest()
    st = LIGHTS_STATE
    if not st["on"]:                                     # first colour: remember how the lights are now
        try:
            await ha("POST", "/api/services/scene/create", {"scene_id": AMB_SCENE, "snapshot_entities": LIGHTS})
        except Exception as e:
            await log("lights snapshot: %r" % e)
        st["on"], st["last"] = True, None
    if time.time() - st["sent_at"] < 0.4:                # no faster than the lights can take
        return J({"ok": True, "skipped": True})
    rgb = [max(0, min(255, int(x))) for x in rgb]
    bri = max(0, min(255, bri))
    if st["last"] and sum(abs(a - b) for a, b in zip(st["last"][0], rgb)) < 18 and abs(st["last"][1] - bri) < 10:
        return J({"ok": True, "same": True})
    st["sent_at"], st["last"] = time.time(), (rgb, bri)
    try:
        if bri < 12:
            await ha("POST", "/api/services/light/turn_on", {"entity_id": LIGHTS, "brightness": 3, "rgb_color": rgb})
        else:
            await ha("POST", "/api/services/light/turn_on", {"entity_id": LIGHTS, "rgb_color": rgb, "brightness": bri})
    except Exception as e:
        await log("lights: %r" % e)
    return J({"ok": True})


@routes.post("/api/lights/off")
async def lights_off(_):
    """The film stopped: the lights back to how they were."""
    st = LIGHTS_STATE
    if st["on"]:
        st["on"] = False
        try:
            await ha("POST", "/api/services/scene/turn_on", {"entity_id": "scene." + AMB_SCENE})
        except Exception as e:
            await log("lights restore: %r" % e)
    return J({"ok": True})


@routes.post("/api/sleep")
async def sleep_now(_):
    """The sleep timer went off: the lights back to how they were, then off, and the TV to standby a moment later."""
    st = LIGHTS_STATE
    try:
        if st["on"]:
            st["on"] = False
            await ha("POST", "/api/services/scene/turn_on", {"entity_id": "scene." + AMB_SCENE})
            await asyncio.sleep(1)
        await ha("POST", "/api/services/light/turn_off", {"entity_id": LIGHTS})
    except Exception as e:
        await log("sleep lights: %r" % e)

    async def tv_off():
        await asyncio.sleep(3)
        try:
            await ha("POST", "/api/services/media_player/turn_off", {"entity_id": TV_ENTITY})
        except Exception as e:
            await log("sleep tv off: %r" % e)
    asyncio.ensure_future(tv_off())
    return J({"ok": True})


# ---------------------------------------------------------------- Radarr / Sonarr: requests and their progress
def arr_conf(movie):
    try:
        c = json.loads(ARR_F.read_text())[("radarr" if movie else "sonarr")]
        return c["url"], c["key"]
    except Exception:
        return None, None


async def arr(movie, method, path, body=None):
    url, key = arr_conf(movie)
    if not key:
        raise web.HTTPServiceUnavailable(text=("Radarr" if movie else "Sonarr") + " isn't set up on the Pi")
    try:
        async with http().request(method, url + "/api/v3/" + path, json=body, headers={"X-Api-Key": key},
                                  timeout=aiohttp.ClientTimeout(total=25)) as r:
            txt = await r.text()
            if r.status == 401:
                raise web.HTTPBadGateway(text=("Radarr" if movie else "Sonarr") + " refused its key")
            if r.status >= 400:
                msg = txt
                try:
                    j = json.loads(txt)
                    if isinstance(j, list) and j:
                        msg = j[0].get("errorMessage", txt)
                except ValueError:
                    pass
                raise web.HTTPBadGateway(text=("Radarr" if movie else "Sonarr") + ": " + msg[:140])
            return json.loads(txt) if txt else None
    except aiohttp.ClientError:
        raise web.HTTPBadGateway(text="Can't reach " + ("Radarr" if movie else "Sonarr") + " on the laptop. Is it on?")


async def tvdb_for(tmdb_id):
    key = json.loads((WWW / "config.js").read_text().split("var ZF=", 1)[1].rstrip().rstrip(";")).get("tmdbKey", "")
    async with http().get("https://api.themoviedb.org/3/tv/%d/external_ids?api_key=%s" % (tmdb_id, key)) as r:
        j = await r.json()
    return int(j.get("tvdb_id") or 0)


@routes.post("/api/request")
async def request(req):
    """Adds a film to Radarr or a show to Sonarr (first 1080p/any profile, first root folder, monitored) and starts the search."""
    d = await req.json()
    movie, tmdb_id = d.get("type") == "movie", int(d.get("tmdb") or 0)
    if not tmdb_id:
        raise web.HTTPBadRequest()
    if movie:
        have = await arr(True, "GET", "movie?tmdbId=%d" % tmdb_id)
        if have:
            return J({"message": "Already in Radarr ✓" if have[0].get("hasFile") else "In Radarr · waiting for a download", "tracked": not have[0].get("hasFile")})
    else:
        tvdb = await tvdb_for(tmdb_id)
        if not tvdb:
            raise web.HTTPBadGateway(text="Couldn't find this show's TVDB id for Sonarr")
        have = await arr(False, "GET", "series?tvdbId=%d" % tvdb)
        if have:
            return J({"message": "Already in Sonarr ✓", "tracked": True})
    profiles, roots = await arr(movie, "GET", "qualityprofile"), await arr(movie, "GET", "rootfolder")
    if not profiles or not roots:
        raise web.HTTPBadGateway(text=("Radarr" if movie else "Sonarr") + " has no quality profile or root folder set up")
    profile = profiles[0]["id"]
    for p in profiles:
        n = (p.get("name") or "").lower()
        if n == "any" or "1080" in n:
            profile = p["id"]
            break
    root = roots[0]["path"]
    if movie:
        m = await arr(True, "GET", "movie/lookup/tmdb?tmdbId=%d" % tmdb_id)
        m.update({"qualityProfileId": profile, "rootFolderPath": root, "monitored": True, "minimumAvailability": "released",
                  "addOptions": {"searchForMovie": True}})
        await arr(True, "POST", "movie", m)
        return J({"message": "Requested in Radarr ✓ — searching now", "tracked": True})
    look = await arr(False, "GET", "series/lookup?term=tvdb:%d" % tvdb)
    if not look:
        raise web.HTTPBadGateway(text="Sonarr couldn't find this show")
    s = look[0]
    s.update({"qualityProfileId": profile, "rootFolderPath": root, "monitored": True, "seasonFolder": True,
              "addOptions": {"monitor": "all", "searchForMissingEpisodes": True}})
    await arr(False, "POST", "series", s)
    return J({"message": "Requested in Sonarr ✓ — searching now", "tracked": True})


@routes.get("/api/requests")
async def requests_(_):
    """What Radarr and Sonarr are downloading right now: title, progress, time left (the phone app's Requests row)."""
    out = []
    for movie in (True, False):
        try:
            q = await arr(movie, "GET", "queue?pageSize=50&includeMovie=true&includeSeries=true&includeEpisode=true")
        except web.HTTPException:
            continue
        for it in (q or {}).get("records", []):
            size, left = float(it.get("size") or 0), float(it.get("sizeleft") or 0)
            title = (it.get("movie") or {}).get("title") or (it.get("series") or {}).get("title") or it.get("title") or ""
            ep = it.get("episode") or {}
            if ep:
                title += " S%02dE%02d" % (ep.get("seasonNumber") or 0, ep.get("episodeNumber") or 0)
            out.append({"title": title, "pct": round(100 * (1 - left / size)) if size else 0, "state": it.get("status") or "",
                        "timeleft": it.get("timeleft") or "", "kind": "movie" if movie else "show", "tmdb": (it.get("movie") or {}).get("tmdbId") or (it.get("series") or {}).get("tmdbId")})
    return J({"items": out})


# ---------------------------------------------------------------- subtitles
def srt_to_vtt(text):
    text = text.replace("\r", "")
    text = re.sub(r"(\d{2}:\d{2}:\d{2}),(\d{3})", r"\1.\2", text)
    text = re.sub(r"^\d+\s*$\n", "", text, flags=re.M)      # cue numbers
    return "WEBVTT\n\n" + text.strip() + "\n"


@routes.get("/srt/{fid}")
async def srt(req):
    """A subtitle file in the Drive (SRT or VTT) as WebVTT for the TV's player."""
    fid, session = req.match_info["fid"], req.query.get("s", "")
    tok = tok_for(session)
    if not FILE_ID.match(fid) or not tok:
        raise web.HTTPForbidden()
    async with http().get(DRIVE + fid + "?alt=media&supportsAllDrives=true", headers={"Authorization": "Bearer " + tok}) as r:
        if r.status != 200:
            raise web.HTTPBadGateway(text="Drive said %d" % r.status)
        raw = await r.read()
    for enc in ("utf-8-sig", "utf-8", "cp1252", "latin-1"):
        try:
            text = raw.decode(enc)
            break
        except UnicodeDecodeError:
            continue
    body = text if text.lstrip().startswith("WEBVTT") else srt_to_vtt(text)
    return web.Response(text=body, content_type="text/vtt", headers={"Cache-Control": "no-store"})


OS_CONF = Path.home() / ".config/gflix/os.json"


def os_conf():
    """The Pi's own OpenSubtitles key and optional account (never logged)."""
    try:
        return json.loads(OS_CONF.read_text())
    except Exception:
        return {}


@routes.get("/api/subs/ready")
async def subs_ready(_):
    """Does this Pi have an OpenSubtitles key for the TV to use?"""
    c = os_conf()
    return J({"key": bool(c.get("key")), "account": bool(c.get("user"))})


@routes.route("*", "/os/{path:.*}")
async def opensubs(req):
    """OpenSubtitles.com's API through the Pi (the TV's page can't call it straight). The key and login come from the TV."""
    hdr = {k: v for k, v in req.headers.items() if k in ("Api-Key", "Authorization", "Content-Type", "Accept")}
    hdr["User-Agent"] = "Gflix v1"
    body = await req.read() if req.can_read_body else None
    # 2026-12-11: the TV needs no key of its own any more: the Pi holds one (~/.config/gflix/os.json: key, and user/pass
    # when an account should raise the daily download limit), the same way the phone app ships its free key
    osc = os_conf()
    if not hdr.get("Api-Key") and osc.get("key"):
        hdr["Api-Key"] = osc["key"]
    if req.match_info["path"] == "login" and osc.get("user"):
        try:
            d = json.loads(body or b"{}")
        except Exception:
            d = {}
        if not d.get("username"):
            body = json.dumps({"username": osc["user"], "password": osc.get("pass", "")}).encode()
            hdr["Content-Type"] = "application/json"
    async with http().request(req.method, "https://api.opensubtitles.com/api/v1/" + req.match_info["path"], params=req.query, data=body,
                              headers=hdr, timeout=aiohttp.ClientTimeout(total=30)) as r:
        data = await r.read()
        return web.Response(body=data, status=r.status, content_type=r.content_type, headers={"Cache-Control": "no-store"})


@routes.get("/vtt")
async def vtt_from_url(req):
    """A downloaded OpenSubtitles file (any https address they give) as WebVTT."""
    url = req.query.get("u", "")
    if not url.startswith("https://"):
        raise web.HTTPBadRequest()
    async with http().get(url, timeout=aiohttp.ClientTimeout(total=30)) as r:
        raw = await r.read()
    for enc in ("utf-8-sig", "utf-8", "cp1252", "latin-1"):
        try:
            text = raw.decode(enc)
            break
        except UnicodeDecodeError:
            continue
    body = text if text.lstrip().startswith("WEBVTT") else srt_to_vtt(text)
    return web.Response(text=body, content_type="text/vtt", headers={"Cache-Control": "no-store"})


# ---------------------------------------------------------------- the TV's log
@routes.post("/api/log")
async def tvlog(req):
    d = await req.json()
    await log(json.dumps(d)[:1500] if not isinstance(d, str) else d)
    return J({"ok": True})


async def ha_watch():
    """Home Assistant's websocket: every change of input_text.gflix_command ("cmd|arg|nonce", set by the HA scripts Ghost
    runs) becomes a command for the TV app. Reconnects when HA restarts."""
    while True:
        try:
            tok = HA_TOKEN_F.read_text().strip()
            async with http().ws_connect(HA.replace("http", "ws") + "/api/websocket", heartbeat=30) as ws:
                await ws.receive_json()
                await ws.send_json({"type": "auth", "access_token": tok})
                r = await ws.receive_json()
                if r.get("type") != "auth_ok":
                    raise RuntimeError("HA refused the token")
                await ws.send_json({"id": 1, "type": "subscribe_trigger", "trigger": {"platform": "state", "entity_id": "input_text.gflix_command"}})
                async for msg in ws:
                    if msg.type != aiohttp.WSMsgType.TEXT:
                        break
                    j = json.loads(msg.data)
                    if j.get("type") != "event":
                        continue
                    val = (((j.get("event") or {}).get("variables") or {}).get("trigger") or {}).get("to_state") or {}
                    parts = (val.get("state") or "").split("|")
                    if parts[0] and parts[0] not in ("unknown", "unavailable"):
                        CMDS.append({"cmd": parts[0][:30], "arg": (parts[1] if len(parts) > 1 else "")[:200], "at": time.time()})
                        del CMDS[:-20]
                        CMD_EVENT.set()
                        await log("ha cmd %s %s" % (parts[0], parts[1] if len(parts) > 1 else ""))
        except Exception as e:
            await log("ha watch: %r" % e)
        await asyncio.sleep(5)


async def on_start(app):
    global CMD_EVENT
    CMD_EVENT = asyncio.Event()
    asyncio.get_running_loop().create_task(ha_watch())
    await log("started")


def main():
    app = web.Application(client_max_size=256 * 1024)
    app.add_routes(routes)
    app.router.add_static("/", WWW, show_index=False, name="www")
    app.on_startup.append(on_start)
    web.run_app(app, host="0.0.0.0", port=PORT, access_log=None)


if __name__ == "__main__":
    main()
