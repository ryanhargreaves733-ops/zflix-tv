#!/bin/bash
# Gflix 1.1 switch-over (morning, on Ryan's go): Pi www, Pi server, GitHub Pages, Ghost's prompt, then relaunch the TV.
set -e
cd ~/drive-cinema/zflix-tv
echo "1/6 TV files → Pi www"
rsync -a --delete --exclude .git --exclude pi --exclude '*.jpg' --exclude '*.bak-*' ./ pi:~/gflix/www/
echo "2/6 Pi server (sleep endpoint, OpenSubtitles key on the Pi) + restart gflix (interrupts playback)"
scp pi/server.py pi:~/gflix/server.py
ssh pi "systemctl --user restart gflix && sleep 2 && systemctl --user is-active gflix && curl -s localhost:8794/api/subs/ready"
echo
echo "3/6 GitHub Pages (bro's TV)"
git add -A && git commit -qm "Gflix 1.1: X-Ray v2, actor pages, Top 10, player options, subtitles v2, clock, sleep timer

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>" || true
git push
echo "4/6 Ghost's prompt (Pi + laptop copy) and restart ghost-brain"
python3 pi/ghost-prompt-1.1.py ~/HA-App/brain/ghostbrain.py || true
scp pi/ghost-prompt-1.1.py pi:/tmp/ && ssh pi "python3 /tmp/ghost-prompt-1.1.py ~/GhostBrain/ghostbrain.py && systemctl --user restart ghost-brain" || true
echo "5/6 relaunch Gflix on the Hisense (HA script gflix_command reload, falls back to gflix_open)"
echo "   → run in HA: script.gflix_command cmd=reload (or script.gflix_open)"
echo "6/6 done: ~/gflix/www-next on the Pi can be removed"
