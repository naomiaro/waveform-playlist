"""python3 heard.py <output folder of listen.sh>: what the caption panel said, between the steps."""
import glob
import json
import os
import subprocess
import sys

BATCH = 200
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
with open(os.path.join(folder, "log.jsonl")) as log:
    steps = [(e["at"], e["kind"], e["text"]) for e in map(json.loads, log)]
start = min(at for at, _, _ in heard + steps)
for at, kind, text in sorted(heard + steps):
    print(f"{(at - start) / 1000:8.2f} {kind:<7} {text}")
