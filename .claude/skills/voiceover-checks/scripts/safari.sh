#!/bin/bash
# bash safari.sh <address of the page> <port to listen on> <steps.js>
#
# The command listen.sh runs for a pass in Safari: serves the page with the
# steps in it (safari-proxy.mjs), opens it in a window of its own, waits for the
# end of the steps and closes that window. Example address: http://localhost:5173/basic.html
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
[ $# -eq 3 ] || { sed -n '2,7p' "$0"; exit 2; }
[[ $1 =~ ^http://localhost:([0-9]+)(/[^?#]*)$ ]] || { echo "not http://localhost:<port>/<path>: $1"; exit 2; }
SERVER=${BASH_REMATCH[1]}; PAGE=${BASH_REMATCH[2]}
WINDOW=
node "$HERE/safari-proxy.mjs" "$SERVER" "$2" "$3" & PROXY=$!
finish() {
  trap - EXIT
  [ -n "$WINDOW" ] && osascript -e "tell application \"Safari\" to close (every window whose id is $WINDOW)"
  kill $PROXY 2> /dev/null
}
trap finish EXIT
trap 'exit 143' TERM INT
sleep 1
touch "$VO_OWN"
WINDOW=$(osascript -e "tell application \"Safari\"
  make new document with properties {URL:\"http://localhost:$2$PAGE?vo\"}
  set bounds of front window to {0, 40, 1200, 740}
  activate
  return id of front window
end tell") || exit 1
while ! grep -q '"kind":"done"' "$VO_LOG"; do sleep 0.5; done
! grep -q '"kind":"FAILED"' "$VO_LOG"
