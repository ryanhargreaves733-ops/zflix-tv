#!/usr/bin/env python3
"""Gflix 1.1: teach Ghost the new commands. Run against a ghostbrain.py (the Pi's ~/GhostBrain/ghostbrain.py and the
laptop's ~/HA-App/brain/ghostbrain.py), then restart ghost-brain on the Pi. Only to run once the new Gflix is live."""
import sys, pathlib
p = pathlib.Path(sys.argv[1]).expanduser()
s = p.read_text()
old = ("subs (subtitles on/off), skip (skip the intro), surprise (you pick something they haven't seen), home, search <words>.")
new = ("subs (subtitles on/off; subs <language> such as \"subs spanish\" finds them online; subs off; subs bigger/smaller; "
       "subs later/earlier), skip (skip the intro), audio (audio tracks menu), episodes (this season's list), options (the player's menu), "
       "xray (pause and open X-Ray: who's in it), actor <name> (that actor's films; works in X-Ray and on its own), similar (more like this), "
       "sleep <minutes, or \"end\"> (sleep timer: pauses, saves, lights off, TV to standby; sleep off cancels), aspect <fit|fill|zoom> (picture), "
       "autoplay <on|off> (next episode by itself), info (playback stats on/off), request <title> (asks Radarr or Sonarr for a film or show "
       "Ryan doesn't have), surprise (you pick something they haven't seen), home, movies, tv, collections, trending, requests, settings, search <words>.")
assert s.count(old) == 1, "prompt line not found (already patched?)"
s = s.replace(old, new)
p.write_text(s)
print("patched", p)
