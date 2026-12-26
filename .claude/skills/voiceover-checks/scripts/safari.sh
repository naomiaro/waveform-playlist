#!/bin/bash
# bash safari.sh <address of the page> <port to listen on> <steps.js>
#
# The command listen.sh runs for a pass in Safari: serves the page with the
# steps in it (safari-proxy.mjs), opens it in a window of its own, waits for the
# end of the steps and closes that window. Example address: http://localhost:5173/basic.html
# A page that says nothing for 60 s ends the pass: no step may pause longer.
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
[ $# -eq 3 ] || { sed -n '2,7p' "$0"; exit 2; }
[[ $1 =~ ^http://localhost:([0-9]+)(/[^?#]*)$ ]] || { echo "not http://localhost:<port>/<path>: $1"; exit 2; }
SERVER=${BASH_REMATCH[1]}; SITE=http://localhost:$2; PAGE=$SITE${BASH_REMATCH[2]}?vo
SILENCE=60 # seconds without a line from the page: it cannot finish

# Runs AppleScript on the window that shows our site, and on no other.
in_our_window() {
  perl -e 'alarm 20; exec @ARGV' osascript -e "tell application \"Safari\"
    repeat 20 times
      repeat with candidate in windows
        try
          if URL of current tab of candidate starts with \"$SITE/\" then
            $1
            return \"done\"
          end if
        end try
      end repeat
      $2
      delay 0.5
    end repeat
  end tell
  return \"\""
}
from_the_page() { grep -cE '"kind":"(step|focus|wrote|done)"' "$VO_LOG"; }

node "$HERE/safari-proxy.mjs" "$SERVER" "$2" "$3" & PROXY=$!
finish() {
  trap - EXIT; trap '' TERM INT
  # Never a tab of the owner's, should there be one in the same window.
  in_our_window 'if (count of tabs of candidate) is 1 then
              close candidate
            else
              close current tab of candidate
            end if' 'return ""' > /dev/null
  kill $PROXY 2> /dev/null
}
trap finish EXIT
trap 'exit 143' TERM INT
sleep 1
kill -0 $PROXY 2> /dev/null || exit 1
touch "$VO_OWN"
osascript -e "tell application \"Safari\" to make new document with properties {URL:\"$PAGE\"}" > /dev/null || exit 1
[ "$(in_our_window 'set bounds of candidate to {0, 40, 1200, 740}
            set index of candidate to 1
            activate' '')" = done ] || { echo 'Safari did not open the page'; exit 1; }

lines=0; since=$(date +%s)
while ! grep -q '"kind":"done"' "$VO_LOG"; do
  sleep 0.5
  kill -0 $PROXY 2> /dev/null || { echo 'safari-proxy.mjs ended'; exit 1; }
  [ "$(from_the_page)" = "$lines" ] || { lines=$(from_the_page); since=$(date +%s); }
  [ $(($(date +%s) - since)) -lt $SILENCE ] || { echo "nothing from the page for $SILENCE s"; exit 1; }
done
! grep -q '"kind":"FAILED"' "$VO_LOG"
