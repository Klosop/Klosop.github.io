---
title: Coffee Café
summary: A cozy coffee-making sandbox where heat, extraction and spills are actually simulated.
status: paused
cover: /projects/coffee-cafe.jpg
year: 2026
tags: [Three.js, TypeScript, Simulation, Web Audio]
category: [Simulation, Game, Coffee]
bay: true
role: Solo
repo: https://github.com/Klosop/coffee-cafe
demo: https://klosop.github.io/coffee-cafe/
featured: true
order: 7
---

## What it is
A small 3D kitchen with a moka pot, pour-over, drip machine and siphon. Grab, grind, tamp, pour and brew with the mouse, then taste the result.

## What I built
- A simulation layer independent of the renderer: heat transfer, pressure, extraction (TDS and extraction yield) and spills. The taste note is scored from the simulated chemistry.
- Unit tests for the simulation, plus procedural and sampled audio.

## Where it stands
Paused as a 3D prototype. Development moved to a 2D pixel-art version that reuses the simulation.
