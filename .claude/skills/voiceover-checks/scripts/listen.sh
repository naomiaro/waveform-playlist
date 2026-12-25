#!/bin/bash
# bash listen.sh <empty output folder> <command> [arguments...]
#
# Turns VoiceOver on, takes pictures of its caption panel while the command
# drives a page, and turns VoiceOver off again. Then: python3 heard.py <output folder>
#
# REGION=x,y,width,height  the caption panel, in points. The default, 80,770,680,170,
#                          fits a screen about 980 points high; else look at a picture
# QUIET=60                 the Mac must have been unused for so many seconds
# LIMIT=540                ends the run after so many seconds, VoiceOver's start included
#
# The command gets VO_LOG (one JSON line per step: at, kind, text) and VO_OWN: a
# file to touch before it sends a key through the system, so that the key is not
# taken for a person's.
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
[ $# -ge 2 ] || { sed -n '2,16p' "$0"; exit 2; }
mkdir -p "$1" || exit 2
OUT=$(cd "$1" && pwd); shift
[ -z "$(ls -A "$OUT")" ] || { echo "not empty: $OUT"; exit 2; }
REGION=${REGION:-80,770,680,170}; QUIET=${QUIET:-60}; LIMIT=${LIMIT:-540}
export VO_LOG=$OUT/log.jsonl VO_OWN=$OUT/own
JOBS=(); STARTED=

now() { perl -MTime::HiRes=time -e 'printf "%d", time * 1000'; }
note() { printf '{"at":%s,"kind":"%s","text":"%s"}\n' "$(now)" "$1" "$(printf %s "$2" | tr -d '"\\\n')" >> "$VO_LOG"; }
is_on() { pgrep -x VoiceOver > /dev/null; }
toggle() { touch "$VO_OWN"; osascript -e 'tell application "System Events" to key code 96 using command down'; }

finish() {
  trap - EXIT; trap '' INT TERM
  for job in ${JOBS[@]+"${JOBS[@]}"}; do pkill -P "$job" 2> /dev/null; kill "$job" 2> /dev/null; done
  # Stopped before it came up: it may still come.
  if [ "$STARTED" = starting ]; then for _ in $(seq 20); do is_on && break; sleep 0.5; done; fi
  if [ -n "$STARTED" ] && is_on; then
    toggle
    for _ in $(seq 20); do is_on || break; sleep 0.5; done
  fi
  if [ -n "$STARTED" ]; then is_on && echo 'VOICEOVER IS STILL ON: Command-F5 turns it off' || echo 'VoiceOver is off'; fi
}
trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

for tool in caption-text idle-seconds; do swiftc -O -o "$OUT/$tool" "$HERE/$tool.swift" || exit 2; done
screencapture -x -t jpg -R"$REGION" "$OUT/test.jpg" || { echo 'no Screen Recording permission for this terminal'; exit 2; }
rm "$OUT/test.jpg"

is_on && { echo 'VoiceOver is on already: it is the user'\''s. Not started.'; exit 3; }
idle=$("$OUT/idle-seconds")
[ "$idle" -ge "$QUIET" ] || { echo "the Mac was used $idle s ago. Not started."; exit 3; }
ioreg -n Root -d1 | grep -q '"IOConsoleLocked" = Yes' && { echo 'the screen is locked. Not started.'; exit 3; }
pmset -g assertions | grep -q 'audio-in' && { echo 'a microphone is in use (a call?). Not started.'; exit 3; }

END=$(($(date +%s) + LIMIT))
caffeinate -di & JOBS+=($!)
STARTED=starting
toggle || exit 3
# At a first start the "VoiceOver Quickstart" window comes first, and VoiceOver about 10 s later.
for _ in $(seq 60); do is_on && break; sleep 0.5; done
is_on || { echo 'VoiceOver did not start in 30 s. Is its Quickstart window open?'; exit 3; }
STARTED=on
sleep 8

watch_for_a_person() {
  while sleep 1; do
    if [ "$(date +%s)" -gt "$END" ]; then note LIMIT "$LIMIT s"; echo 'time limit'; kill -TERM $$; return; fi
    [ -n "$(find "$VO_OWN" -mtime -3s 2> /dev/null)" ] && continue
    if [ "$("$OUT/idle-seconds")" -lt 2 ]; then
      note PERSON 'someone used the Mac'; echo 'someone used the Mac: stopping'; kill -TERM $$; return
    fi
  done
}
note_the_front_app() {
  local front last=
  while sleep 0.3; do
    front=$(lsappinfo front)
    front="$(lsappinfo info -only name "$front" | cut -d'"' -f2 | head -1) $(lsappinfo info -only pid "$front" | grep -oE 'pid"? ?= ?[0-9]+' | tr -dc 0-9)"
    [ "$front" = "$last" ] || { note front "$front"; last=$front; }
  done
}
take_pictures() {
  while sleep 0.3; do
    screencapture -x -t jpg -R"$REGION" "$OUT/$(now).jpg"
  done
}
sleep 3 # the key that started VoiceOver is not a person's
watch_for_a_person 2> /dev/null & JOBS+=($!)
note_the_front_app 2> /dev/null & JOBS+=($!)
take_pictures 2> /dev/null & JOBS+=($!)

"$@" & COMMAND=$!; JOBS+=($COMMAND)
wait $COMMAND; code=$?
sleep 2
exit $code
