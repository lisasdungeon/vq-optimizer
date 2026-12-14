# Vortex Quantum

Foundry VTT 14 module for RNK Vortex Quantum. GM Hub optimizer for the table,
plus a Quantum Bridge client for both remote VQ seats.

This public GitHub drop is a temporary install path.

## Install

In Foundry: Add-on Modules → Install Module → Manifest URL:

```
https://github.com/RNK-Enterprise/vq-optimizer/releases/latest/download/module.json
```

Enable **Vortex Quantum** in the world. The folder name must stay `vq-optimizer`.

## Hub

GM only. Token tool (gauge) or Configure Settings → Vortex Quantum → Open GM Hub.
Console: `vqOptimizer.openHub()`.

Apply Lean, Balanced, or Strict writes client performance settings on every
connected player. Scene weather, cycle, and animated lights stay GM. Hold
baseline on a scene, apply, wait for the pacing window to fill, then export
the PDF for a same-scene before/after.

## Quantum Bridge (optional)

World settings:

- VQ seat 1 URL
- VQ seat 2 URL
- Quantum Bridge secret (GM only; must match `VQ_BRIDGE_SECRET` on the remote host)

The hub and table optimizer run without those URLs. Seats use HTTP/2 paths
`/quantum-bridge/status`, `/quantum-bridge/components`, and
`/quantum-bridge/process`.

## Profiles

- **Lean:** Performance Low, 30 FPS cap, animations off, chat keep 50
- **Balanced:** Performance Medium, 60 FPS cap, animations on, chat keep 200
- **Strict:** tightest GPU budget, for tables that still hitch after Lean (24 FPS, Lean writes, chat keep 25)

Power user is the hub toggle that reveals Apply Strict.

## License

RNK Enterprise proprietary. See `LICENSE`.
