import json, sys, time
sys.stdin.read()
print("started", file=sys.stderr, flush=True)
time.sleep(30)
sys.stdout.write(json.dumps({"status": "ok"}))
