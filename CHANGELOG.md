# Changelog

## 1.2.4

- Lean / Balanced / Strict write-set lives on Vortex Quantum seats as `foundry.table-class.v1` (`foundry-table` organ). Hub inspect and Apply POST `/quantum-bridge/process`. Face keeps measure, Foundry writes, table push, and the PDF.
- Apply no longer uses a local class table. Players and late joiners receive the seat class targets (`tableWrites`), not the GM client's leftover diffs.

## 1.2.3

- Lisa's Dungeon GitHub host. Foundry manifest and download URLs point at lisasdungeon/vq-optimizer.

## 1.2.2

- Public GitHub release with Foundry manifest and download URLs.
- Live sample headline is window FPS (mean elapsedMS over the last 120 frames). Last tick (PIXI ticker.FPS) and cap (ticker.maxFPS) are labeled separately.
- Frame window resets on scene load and after apply. Caption says how many frames, how many seconds, and whether it is warming or at cap.
- Hold baseline stores this scene's pacing. The next PDF on the same scene id prints Window FPS / frame / 1% low / jitter / heap / view vs that hold. Different scene ids are called out so two maps cannot pass as a before/after pair.

## 1.2.1

- PDF and hub profile lines that differ from Now say `currently <value>` (example: `Balanced: 60  currently 20`).
- Profile glossary on the PDF and hub: Lean (30 FPS), Balanced (60 FPS), Strict (24 FPS tightest GPU budget).
- Buyer-facing name for the hardest cut is Strict. Power user remains the hub toggle that reveals Apply Strict.

## 1.2.0

- Apply Lean, Balanced, or Power writes client performance settings on every connected player. Scene weather, cycle, and lights stay GM.
- Late joiners follow the world table profile. Each player snapshots their own client keys on first apply; Restore rolls those back even after a refresh.
- Table clients table in the hub: user, FPS, jitter, ping, heap, profile. Opening the hub asks the table for a sample.

## 1.1.0

- GM Hub on its own left scene-control group (gauge icon) and under Configure Settings as Open GM Hub.
- Live FPS, heap, chat count, and scene weight.
- Full report of every optimization write plus live canvas keys, this scene, world load, and extra core settings found on this Foundry. Each row shows Now, Lean, Balanced, FPS, and heap.
- Apply Lean, Apply Balanced, Restore snapshot.
- Power user toggle: Apply Power (FPS 24, chat keep 25), Power column, per-row writes, raw keys.
- Hub body scrolls (`.vq-body`) with a visible scrollbar. Meters stay pinned.
- Live pacing: frame time, frame jitter, 1% low FPS, spikes, ping, net jitter.
- Prune chat to the keep count.
- Export a readable PDF of the same report.

## 1.0.0

- Foundry API module for both Vortex Quantum seats.
- Client uses Quantum Bridge paths `/quantum-bridge/status`, `/quantum-bridge/components`, and `/quantum-bridge/process`.
- Dual-seat load pick by `inFlight`; second seat is the retry target.
- World settings for remote VQ1/VQ2 bridge URLs and optional bridge secret.
