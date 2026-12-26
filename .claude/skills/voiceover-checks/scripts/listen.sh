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
# taken for a person's. Never `kill -9` this script: TERM and Ctrl-C clean up.
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
[ $# -ge 2 ] || { sed -n '2,14p' "$0"; exit 2; }
mkdir -p "$1" || exit 2
OUT=$(cd "$1" && pwd); shift
[ -z "$(ls -A "$OUT")" ] || { echo "not empty: $OUT"; exit 2; }
REGION=${REGION:-80,770,680,170}; QUIET=${QUIET:-60}; LIMIT=${LIMIT:-540}
export VO_LOG=$OUT/log.jsonl VO_OWN=$OUT/own
LOCK=/tmp/voiceover-checks.lock # one for all sessions, whatever their TMPDIR
STARTED=; WATCHER=; AWAKE=; COMMAND=
trap '' PIPE # a closed output must not end the script before it has cleaned up

now() { perl -MTime::HiRes=time -e 'printf "%d", time * 1000'; }
note() { printf '{"at":%s,"kind":"%s","text":"%s"}\n' "$(now)" "$1" "$(printf %s "$2" | tr -d '"\\\n')" >> "$VO_LOG"; }
is_on() { pgrep -x VoiceOver > /dev/null; }
# Command-F5. It is a toggle: look at is_on before each press, and wait for the effect after it.
toggle() {
  touch "$VO_OWN"
  perl -e 'alarm 15; exec @ARGV' osascript -e 'tell application "System Events" to key code 96 using command down'
  local code=$?
  touch "$VO_OWN" # the key can land seconds after the first touch
  return $code
}
# wait_until <half seconds> <command>...: false when the time is up
wait_until() {
  local left=$1; shift
  while ! "$@"; do [ $((left -= 1)) -ge 0 ] || return 1; sleep 0.5; done
}
is_off() { ! is_on; }
ended() { ! kill -0 "$1" 2> /dev/null; }

turn_off() {
  # Stopped before it came up: it may still come. A first start took 11 s.
  [ "$STARTED" = on ] || wait_until 90 is_on || {
    echo 'VoiceOver has not come up, but it still may: check pgrep -x VoiceOver'; return; }
  # The person who came back may have pressed Command-F5 already.
  if grep -q '"kind":"PERSON"' "$VO_LOG" 2> /dev/null; then wait_until 8 is_off; fi
  # A second press only when the first one was surely lost: pressed too early it turns it on again.
  for _ in 1 2; do
    if is_on; then toggle; wait_until 60 is_off; fi
  done
  is_on && echo 'VOICEOVER IS STILL ON: Command-F5 turns it off' || echo 'VoiceOver is off'
}
finish() {
  trap - EXIT; trap '' INT TERM HUP
  local job children=
  [ -z "$WATCHER" ] || kill "$WATCHER" 2> /dev/null
  for job in $COMMAND $(cat "$OUT/jobs" 2> /dev/null); do
    children="$children $(pgrep -P "$job")"
    kill "$job" 2> /dev/null
  done
  [ -z "$STARTED" ] || turn_off
  # The command has had time to close its window: now what it left.
  for job in $COMMAND $(cat "$OUT/jobs" 2> /dev/null); do wait_until 8 ended "$job" || kill -9 "$job" 2> /dev/null; done
  for job in $children; do kill "$job" 2> /dev/null; done
  [ -z "$AWAKE" ] || kill "$AWAKE" 2> /dev/null # last: the Mac must not go to sleep with VoiceOver on
  rm -rf "$LOCK"
}

# Leaves the folder empty, for the next try.
refuse() { echo "$1 Not started."; rm -f "$OUT/caption-text" "$OUT/idle-seconds"; exit 3; }

for tool in caption-text idle-seconds; do swiftc -O -o "$OUT/$tool" "$HERE/$tool.swift" || exit 2; done
screencapture -x -t jpg -R"$REGION" "$OUT/test.jpg" || { echo 'no Screen Recording permission for this terminal'; exit 2; }
rm "$OUT/test.jpg"

if [ -f "$LOCK/pid" ] && ! ps -o command= -p "$(cat "$LOCK/pid")" | grep -q 'listen\.sh'; then rm -rf "$LOCK"; fi
mkdir "$LOCK" 2> /dev/null || refuse "another listen.sh is running (if not, remove $LOCK)."
echo $$ > "$LOCK/pid"
trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM HUP

is_on && refuse 'VoiceOver is on already: it is the user'\''s.'
idle=$("$OUT/idle-seconds")
[ "$idle" -ge "$QUIET" ] || refuse "the Mac was used $idle s ago."
ioreg -n Root -d1 | grep -q '"IOConsoleLocked" = Yes' && refuse 'the screen is locked.'
pmset -g assertions | grep -q 'audio-in' && refuse 'a microphone is in use (a call?).'

END=$(($(date +%s) + LIMIT))
running() { kill -0 $$ 2> /dev/null; }
# The last touch of the Mac is a person's when it came later than our own last key.
person_is_back() {
  local idle; idle=$("$OUT/idle-seconds")
  [ "$idle" -lt 4 ] && [ $(($(date +%s) - idle)) -gt $(($(stat -f %m "$VO_OWN") + 1)) ]
}
stop() { note "$1" "$2"; kill -TERM $$; echo "$2: stopping"; }
# Ends with the script, which stops it. If the script is gone without that (kill -9), cleans up in its place.
watch() {
  while running && sleep 1; do
    if [ "$(date +%s)" -gt "$END" ]; then stop LIMIT "time limit ($LIMIT s)"; break; fi
    # Twice: a key of ours may have landed just before its second touch.
    if person_is_back && sleep 1 && person_is_back; then stop PERSON 'someone used the Mac'; break; fi
  done
  while running; do sleep 1; done
  if [ "$(cat "$LOCK/pid")" = $$ ]; then finish; fi
}
note_the_front_app() {
  local front last=
  while running && sleep 0.3; do
    front=$(lsappinfo front)
    front="$(lsappinfo info -only name "$front" | cut -d'"' -f2 | head -1) $(lsappinfo info -only pid "$front" | grep -oE 'pid"? ?= ?[0-9]+' | tr -dc 0-9)"
    [ "$front" = "$last" ] || { note front "$front"; last=$front; }
  done
}
take_pictures() {
  while running && sleep 0.3; do
    screencapture -x -t jpg -R"$REGION" "$OUT/$(now).jpg"
  done
}
in_background() { "$@" & echo $! >> "$OUT/jobs"; }

touch "$VO_OWN"
caffeinate -di & AWAKE=$!
STARTED=starting
watch 2> /dev/null & WATCHER=$!
toggle || exit 3
# At a first start the "VoiceOver Quickstart" window comes first, and VoiceOver about 10 s later.
wait_until 60 is_on || { echo 'VoiceOver did not start in 30 s. Is its Quickstart window open?'; exit 3; }
STARTED=on
wait_until 22 false
in_background note_the_front_app 2> /dev/null
in_background take_pictures 2> /dev/null

"$@" & COMMAND=$!
echo $COMMAND >> "$OUT/jobs"
wait $COMMAND; code=$?
wait_until 4 false
is_on || { echo 'VoiceOver went off during the pass: listen again.'; code=1; }
exit $code
