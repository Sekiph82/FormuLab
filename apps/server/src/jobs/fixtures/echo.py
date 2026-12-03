import json, sys
req = json.loads(sys.stdin.read())
print("step 1 of 2", file=sys.stderr, flush=True)
print("step 2 of 2", file=sys.stderr, flush=True)
sys.stdout.write(json.dumps({"status": "ok", "echo": req}))
