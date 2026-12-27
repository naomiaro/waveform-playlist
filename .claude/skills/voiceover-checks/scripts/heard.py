"""python3 heard.py <output folder of listen.sh>: what the caption panel said, between the steps."""
import glob
import json
import os
import subprocess
import sys

BATCH = 200
# Longer without a picture than this, and a caption can have come and gone unseen.
GAP_MS = 2500
folder = sys.argv[1]
pictures = sorted(glob.glob(os.path.join(folder, "*.jpg")))
heard = []
for i in range(0, len(pictures), BATCH):
    run = subprocess.run(
        [os.path.join(folder, "caption-text"), *pictures[i : i + BATCH]],
        capture_output=True,
        text=True,
        check=True,
    )
    for line in run.stdout.splitlines():
        name, _, text = line.partition(" ")
        if not heard or heard[-1][2] != text:
            heard.append((int(name.removesuffix(".jpg")), "HEARD", text))
times = [int(os.path.basename(p).removesuffix(".jpg")) for p in pictures]
gaps = [(a, b) for a, b in zip(times, times[1:]) if b - a > GAP_MS]
with open(os.path.join(folder, "log.jsonl")) as log:
    steps = [(e["at"], e["kind"], e["text"]) for e in map(json.loads, log)]
start = min(at for at, _, _ in heard + steps)
lost = [
    (a, "GAP", f"{(a - start) / 1000:.0f}-{(b - start) / 1000:.0f} no pictures: what was said then is not known")
    for a, b in gaps
]
for at, kind, text in sorted(heard + steps + lost):
    print(f"{(at - start) / 1000:8.2f} {kind:<7} {text}")
