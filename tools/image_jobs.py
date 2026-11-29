#!/usr/bin/env python3
"""Run a batch of Codex image jobs through tools/codex_image.sh.

usage: image_jobs.py <jobs.json> [--stage N] [--only id,id] [--jobs 4] [--not-before "YYYY-MM-DD HH:MM"] [--force]

jobs.json = {"jobs": [{"id", "stage", "prompt", "out", "refs": [...]}, ...]}
- Skips a job whose output PNG already exists (unless --force), so a stopped batch can simply be run again.
- Waits until --not-before (local time) before starting, then probes with the first job; while the Codex usage
  limit is still on it waits 5 minutes and tries again (up to 8 times).
- Stops the whole batch on a usage-limit error mid-way; other failures are retried once.
Writes one log line per event to stdout and <jobs.json dir>/image_jobs.log.
"""
import argparse, json, os, subprocess, sys, time, datetime
from concurrent.futures import ThreadPoolExecutor, as_completed

HERE = os.path.dirname(os.path.abspath(__file__))
TOOL = os.path.join(HERE, 'codex_image.sh')

def log(msg, fh):
    line = f"{datetime.datetime.now():%H:%M:%S} {msg}"
    print(line, flush=True); fh.write(line + '\n'); fh.flush()

def run(job):
    missing = [r for r in job.get('refs', []) if not os.path.isfile(r)]
    if missing:
        return job, 'missing-refs', 'missing refs: ' + ', '.join(missing)
    os.makedirs(os.path.dirname(job['out']), exist_ok=True)
    p = subprocess.run([TOOL, job['prompt'], job['out'], *job.get('refs', [])], capture_output=True, text=True)
    out = (p.stdout + p.stderr).strip()
    if p.returncode == 0 and os.path.isfile(job['out']):
        return job, 'ok', out.splitlines()[-1] if out else 'ok'
    if 'usage limit' in out.lower():
        return job, 'limit', out.splitlines()[-1]
    return job, 'fail', out[-400:]

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('jobs'); ap.add_argument('--stage', type=int); ap.add_argument('--only')
    ap.add_argument('--jobs', dest='n', type=int, default=4); ap.add_argument('--not-before'); ap.add_argument('--force', action='store_true')
    a = ap.parse_args()
    jobs = json.load(open(a.jobs))['jobs']
    if a.stage is not None: jobs = [j for j in jobs if j.get('stage', 1) == a.stage]
    if a.only: keep = set(a.only.split(',')); jobs = [j for j in jobs if j['id'] in keep]
    if not a.force: jobs = [j for j in jobs if not os.path.isfile(j['out'])]
    fh = open(os.path.join(os.path.dirname(os.path.abspath(a.jobs)), 'image_jobs.log'), 'a')
    log(f"batch: {len(jobs)} jobs ({', '.join(j['id'] for j in jobs)})", fh)
    if not jobs: return 0
    if a.not_before:
        t = datetime.datetime.strptime(a.not_before, '%Y-%m-%d %H:%M')
        while datetime.datetime.now() < t:
            time.sleep(min(60, max(1, (t - datetime.datetime.now()).total_seconds())))
    # probe with the first job until the limit is gone
    for attempt in range(9):
        job, status, msg = run(jobs[0])
        log(f"[{status}] {job['id']}: {msg}", fh)
        if status != 'limit': break
        if attempt == 8: log('still limited, giving up', fh); return 2
        time.sleep(300)
    done = {jobs[0]['id']: status}
    rest = jobs[1:]
    stop = False
    with ThreadPoolExecutor(max_workers=a.n) as ex:
        futs = {ex.submit(run, j): j for j in rest}
        for f in as_completed(futs):
            job, status, msg = f.result()
            log(f"[{status}] {job['id']}: {msg}", fh)
            done[job['id']] = status
            if status == 'limit': stop = True
    if stop:
        log('usage limit hit mid-batch; run again later (finished images are kept)', fh)
    retry = [j for j in jobs if done.get(j['id']) == 'fail']
    if retry and not stop:
        log(f"retrying {len(retry)} failed job(s) once", fh)
        with ThreadPoolExecutor(max_workers=a.n) as ex:
            for job, status, msg in ex.map(run, retry):
                log(f"[{status}] {job['id']} (retry): {msg}", fh); done[job['id']] = status
    ok = sum(1 for s in done.values() if s == 'ok')
    log(f"done: {ok}/{len(jobs)} ok", fh)
    return 0 if ok == len(jobs) else 1

if __name__ == '__main__':
    sys.exit(main())
