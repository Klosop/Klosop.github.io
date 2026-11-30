---
title: Apex Black Box Solver
summary: Works out the hidden formulas behind a game's hacking minigame from a handful of test inputs.
status: shipped
cover: /projects/apex-black-box-solver.jpg
year: 2026
tags: [JavaScript, Python, Solver]
category: [Tool, Gaming]
role: Solo
repo: https://github.com/Klosop/apex-black-box-solver
demo: https://klosop.github.io/apex-black-box-solver/
order: 5
---

## What it is
In *Project Apex*, the hacking device is a black box: you see inputs and outputs, never the formula. This tool suggests which inputs to try, reads back the outputs you observe, fits candidate formulas, and ranks the input settings most likely to hit the target.

## What I built
- A solver that fits four formula families (affine, interaction, square, scaled square) and ranks candidates with a confidence level.
- Every run is saved as a versioned JSON record. The 32 recorded runs form a regression set: a replay script re-solves all of them after each change, so improvements never break past successes.
- A hacking-terminal UI with no build step and no dependencies.

## Where it stands
Done and in use. Fan-made, not affiliated with the game.
