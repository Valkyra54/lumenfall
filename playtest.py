#!/usr/bin/env python3
"""LUMEN FALL playtest + screenshot runner.

Serves game/ with node serve.ts, renders the 4 staged screenshots at 1280x720
via Playwright, then autoplays the live game and checks it reaches wave 3+
with zero console errors. Also verifies main.ts writes byte-identical output
twice (dossier determinism).
"""
import hashlib
import json
import os
import subprocess
import sys
import time

WORKDIR = os.path.expanduser("~/workspace/makefun/lumenfall")
PORT = 8091
CHROME = os.path.expanduser(
    "~/workspace/tools/playwright/browsers/chromium-1255/chrome-linux/chrome"
)
VENV_PY = os.path.expanduser("~/workspace/tools/playwright/venv/bin/python")

sys.path.insert(0, os.path.expanduser("~/workspace/tools/playwright/venv/lib/python3.12/site-packages"))


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        h.update(f.read())
    return h.hexdigest()


def main():
    server = subprocess.Popen(
        ["node", "serve.ts", "--port", str(PORT)],
        cwd=WORKDIR,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        time.sleep(1.5)
        from playwright.sync_api import sync_playwright

        errors = []
        with sync_playwright() as pw:
            browser = pw.chromium.launch(
                executable_path=CHROME, args=["--no-sandbox", "--disable-gpu"]
            )
            page = browser.new_page(viewport={"width": 1280, "height": 720})
            page.on("console", lambda m: errors.append(f"console.{m.type}: {m.text}") if m.type in ("error",) else None)
            page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))

            # 1. Staged screenshots from shots.json (deterministic, seed 7).
            shots = json.load(open(os.path.join(WORKDIR, "shots.json")))
            for shot in shots:
                page.goto(f"http://localhost:{PORT}/{shot['query']}", wait_until="load")
                page.wait_for_function("window.__shotReady === true", timeout=15000)
                page.wait_for_timeout(150)
                out = os.path.join(WORKDIR, "screenshots", shot["name"])
                page.screenshot(path=out, type="jpeg", quality=85)
                size = os.path.getsize(out)
                status = "OK " if size <= 262144 else "OVER"
                print(f"shot {shot['name']}: {size} bytes {status}")
                assert size <= 262144, f"{shot['name']} over 256 KiB"

            # 2. Live autoplay: the scripted pilot plays the real game.
            # (Autoplay starts the fall itself; there is no key to press.)
            page.goto(f"http://localhost:{PORT}/?autoplay=1", wait_until="load")
            page.wait_for_timeout(500)
            state = page.evaluate("window.__lumen.engine.state")
            print("autoplay state:", state)
            assert state == "playing", f"expected playing, got {state}"

            # Let the pilot fall for 30s of wall time; wave 3 is 200m down.
            deadline = time.time() + 30
            best_wave = 1
            best_depth = 0
            while time.time() < deadline:
                page.wait_for_timeout(1000)
                snap = page.evaluate(
                    "({state: window.__lumen.engine.state, wave: window.__lumen.engine.wave,"
                    " depth: Math.floor(window.__lumen.engine.player.y / 40),"
                    " hull: window.__lumen.engine.hull, score: window.__lumen.engine.scoreBonus})"
                )
                best_wave = max(best_wave, snap["wave"])
                best_depth = max(best_depth, snap["depth"])
                print(f"  t+{30 - (deadline - time.time()):.0f}s state={snap['state']} wave={snap['wave']} depth={snap['depth']}m hull={snap['hull']}")
                if snap["wave"] >= 3:
                    break
            print(f"autoplay reached wave {best_wave}, depth {best_depth}m")
            assert best_wave >= 3, f"autoplay stalled at wave {best_wave}"

            # 2b. Idle-death acceptance: a fall with NO input after Space must
            # end before wave 4. A game that cannot kill a passive player has
            # no escalating threat (EVAL-v1 defect 1).
            idle = browser.new_page(viewport={"width": 1280, "height": 720})
            idle.on("console", lambda m: errors.append(f"console.{m.type}: {m.text}") if m.type in ("error",) else None)
            idle.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
            idle.goto(f"http://localhost:{PORT}/", wait_until="load")
            idle.wait_for_timeout(400)
            idle.keyboard.press("Space")
            idle.wait_for_timeout(500)
            assert idle.evaluate("window.__lumen.engine.state") == "playing"
            idle_dead_wave = None
            idle_dead_depth = 0
            idle_dead_t = None
            idle_start = time.time()
            deadline = time.time() + 45
            while time.time() < deadline:
                idle.wait_for_timeout(1000)
                snap = idle.evaluate(
                    "({state: window.__lumen.engine.state, wave: window.__lumen.engine.wave,"
                    " depth: Math.floor(window.__lumen.engine.player.y / 40),"
                    " hull: window.__lumen.engine.hull, gems: window.__lumen.engine.gems})"
                )
                print(f"  idle t+{45 - (deadline - time.time()):.0f}s state={snap['state']} wave={snap['wave']} depth={snap['depth']}m hull={snap['hull']} gems={snap['gems']}")
                if snap["state"] == "dead":
                    idle_dead_wave = snap["wave"]
                    idle_dead_depth = snap["depth"]
                    idle_dead_t = time.time() - idle_start
                    break
            assert idle_dead_wave is not None, "idle player never died (no threat)"
            assert idle_dead_wave < 4, f"idle player reached wave {idle_dead_wave} (must die before wave 4)"
            print(f"idle death: wave {idle_dead_wave}, depth {idle_dead_depth}m, after {idle_dead_t:.1f}s")
            idle.close()

            # 3. Live input + instant restart: a real key press starts the fall,
            # a real collision ends it, and R starts a fresh fall at once.
            page2 = browser.new_page(viewport={"width": 1280, "height": 720})
            page2.on("console", lambda m: errors.append(f"console.{m.type}: {m.text}") if m.type in ("error",) else None)
            page2.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
            page2.goto(f"http://localhost:{PORT}/", wait_until="load")
            page2.wait_for_timeout(400)
            assert page2.evaluate("window.__lumen.engine.state") == "title"
            page2.keyboard.press("Space")
            page2.wait_for_timeout(500)
            assert page2.evaluate("window.__lumen.engine.state") == "playing", "Space did not start the fall"
            print("live input: Space starts the fall OK")
            # Walk the player onto the nearest mine below and let the engine
            # kill it through its own collision code. Wave 1 spawns no mines,
            # so one is placed in the shaft when none is in reach — the
            # collision it triggers is still the engine's own.
            page2.evaluate(
                "(() => { const e = window.__lumen.engine; e.hull = 1; e.invuln = 0;"
                " let m = null;"
                " for (const x of e.world.mines) { if (x.y > e.player.y && (!m || x.y < m.y)) m = x; }"
                " if (m) { const mx = m.baseX + Math.sin(e.time * m.speed + m.phase) * m.sway;"
                " e.player.x = mx; e.player.y = m.y - 8; }"
                " else { e.world.mines.push({ x: e.player.x, y: e.player.y + 30, r: 16,"
                " baseX: e.player.x, sway: 0, phase: 0, speed: 1 }); } })()"
            )
            page2.wait_for_timeout(600)
            dead = page2.evaluate("window.__lumen.engine.state")
            cause = page2.evaluate("window.__lumen.engine.deathCause")
            print(f"live input: forced collision -> state={dead} cause={cause}")
            assert dead == "dead", f"expected dead after mine collision, got {dead}"
            page2.keyboard.press("r")
            page2.wait_for_timeout(400)
            snap2 = page2.evaluate(
                "({state: window.__lumen.engine.state, hull: window.__lumen.engine.hull})"
            )
            print(f"live input: R restarts -> {snap2}")
            assert snap2["state"] == "playing" and snap2["hull"] == 3, "R did not restart cleanly"

            # 3b. Shield absorb + pause: buy a shield with S, let a mine eat
            # it (hull must not drop, the cyan absorb flash must be real),
            # then freeze the fall with P and resume with P.
            page2.evaluate("window.__lumen.engine.hull = 5")
            page2.keyboard.press("s")
            page2.wait_for_timeout(200)
            assert page2.evaluate("window.__lumen.engine.shield") is True, "S did not buy a shield"
            hull_after_buy = page2.evaluate("window.__lumen.engine.hull")
            assert hull_after_buy == 2, f"shield cost wrong: hull {hull_after_buy} after buying at 5"
            page2.evaluate(
                "(() => { const e = window.__lumen.engine; e.invuln = 0;"
                " e.world.mines.push({ x: e.player.x, y: e.player.y + 30, r: 16,"
                " baseX: e.player.x, sway: 0, phase: 0, speed: 1 }); })()"
            )
            page2.wait_for_timeout(250)
            snap3 = page2.evaluate(
                "({state: window.__lumen.engine.state, shield: window.__lumen.engine.shield,"
                " hull: window.__lumen.engine.hull, shieldFlash: window.__lumen.engine.shieldFlash})"
            )
            print(f"shield absorb: {snap3}")
            assert snap3["shield"] is False and snap3["state"] == "playing" and snap3["hull"] == hull_after_buy, "shield did not absorb the hit"
            assert snap3["shieldFlash"] > 0.1, "no shield absorb flash"
            depth_before = page2.evaluate("window.__lumen.engine.player.y")
            page2.keyboard.press("p")
            page2.wait_for_timeout(200)
            assert page2.evaluate("window.__lumen.engine.paused") is True, "P did not pause"
            page2.wait_for_timeout(600)
            depth_paused = page2.evaluate("window.__lumen.engine.player.y")
            assert abs(depth_paused - depth_before) < 1, f"fall moved while paused ({depth_before} -> {depth_paused})"
            page2.keyboard.press("p")
            page2.wait_for_timeout(200)
            assert page2.evaluate("window.__lumen.engine.paused") is False, "P did not resume"
            print("pause: P freezes and resumes the fall OK")

            # 3c. DIVE RUSH: no pulse for 1.5 s arms it (HUD + speed lines),
            # gems pay double while armed, and a pulse or a hit resets it.
            # Runs in the gentle opening, where the only scoring event is the
            # gem this test places by hand.
            page3 = browser.new_page(viewport={"width": 1280, "height": 720})
            page3.on("console", lambda m: errors.append(f"console.{m.type}: {m.text}") if m.type in ("error",) else None)
            page3.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
            page3.goto(f"http://localhost:{PORT}/", wait_until="load")
            page3.wait_for_timeout(400)
            page3.keyboard.press("Space")
            page3.wait_for_timeout(300)
            page3.evaluate("window.__lumen.engine.hull = 5")
            deadline = time.time() + 4
            while not page3.evaluate("window.__lumen.engine.rushActive"):
                if time.time() > deadline:
                    raise AssertionError("rush did not arm after 1.5 s without a pulse")
                page3.wait_for_timeout(250)
            print("rush: armed after 1.5 s without a pulse OK")

            def place_gem(pg):
                pg.evaluate(
                    "(() => { const e = window.__lumen.engine; e.chain = 0;"
                    " e.world.gems = [];"  # only the placed gem can pay in this window
                    " e.world.gems.push({ x: e.player.x, y: e.player.y + 10, r: 12,"
                    " taken: false, phase: 0 }); })()"
                )

            def read_rush(pg):
                return pg.evaluate(
                    "({rush: window.__lumen.engine.rushActive,"
                    " gems: window.__lumen.engine.gems,"
                    " bonus: window.__lumen.engine.scoreBonus,"
                    " chain: window.__lumen.engine.chain,"
                    " hull: window.__lumen.engine.hull})"
                )

            def gem_pays(pg, expected):
                # A fresh gem arc can spawn a collectible gem in the same
                # window; retry from a new baseline instead of flaking.
                for _attempt in range(3):
                    before = read_rush(pg)
                    place_gem(pg)
                    deadline = time.time() + 1
                    after = before
                    while time.time() < deadline:
                        after = read_rush(pg)
                        if after["gems"] == before["gems"] + 1:
                            break
                        pg.wait_for_timeout(100)
                    if after["gems"] != before["gems"] + 1:
                        continue
                    if after["bonus"] - before["bonus"] == expected:
                        return
                    print(f"  gem window noisy (delta {after['bonus'] - before['bonus']}), retrying")
                raise AssertionError(
                    f"gem did not pay {expected} (last delta "
                    f"{after['bonus'] - before['bonus']})"
                )

            # Gem pays double while the rush is armed (50 x 2, chain 0 -> x1).
            gem_pays(page3, 100)
            print("rush: gem pays 100 (2x) while armed OK")

            # One pulse resets the rush; the next gem pays the plain 50.
            page3.keyboard.press("Space")
            page3.wait_for_timeout(250)
            assert page3.evaluate("window.__lumen.engine.rushActive") is False, "pulse did not reset the rush"
            gem_pays(page3, 50)
            print("rush: pulse resets it, gem pays 50 again OK")
            # The hit-reset leg is covered deterministically by test-rush.mjs
            # (a live re-arm after the opening would be luck, not a test:
            # random ledges keep resetting the timer).
            page3.close()
            browser.close()

        print("console/page errors:", len(errors))
        for err in errors[:10]:
            print("  ", err)
        assert not errors, f"{len(errors)} console/page errors"

        # 3d. Deterministic engine tests for DIVE RUSH (Node, fixed 1/60 s
        # steps): rush arms, gem 2x, pulse reset, hit reset, idle death.
        r = subprocess.run(["node", "test-rush.mjs"], cwd=WORKDIR,
                           capture_output=True, text=True, timeout=60)
        print(r.stdout, end="")
        assert r.returncode == 0, f"test-rush.mjs failed: {r.stderr[:2000]}"
        print("rush unit tests: PASS")

        # 4. main.ts determinism: two runs, identical dossier bytes.
        for tag in ("out1", "out2"):
            env = dict(os.environ, MAKEFUN_OUTPUT_DIR=os.path.join(WORKDIR, tag))
            r = subprocess.run(["node", "main.ts"], cwd=WORKDIR, env=env,
                               capture_output=True, text=True, timeout=120)
            assert r.returncode == 0, f"main.ts {tag} failed: {r.stderr[:2000]}"
        d1 = sha256(os.path.join(WORKDIR, "out1", "dossier.json"))
        d2 = sha256(os.path.join(WORKDIR, "out2", "dossier.json"))
        print("dossier sha256 run1:", d1[:16], "run2:", d2[:16], "identical:", d1 == d2)
        assert d1 == d2, "dossier not byte-identical across runs"
        print("PLAYTEST PASS")
    finally:
        server.terminate()
        try:
            server.wait(timeout=5)
        except subprocess.TimeoutExpired:
            server.kill()


if __name__ == "__main__":
    main()
