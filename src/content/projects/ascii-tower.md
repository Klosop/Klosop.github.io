---
title: Ascent (ASCII Tower)
summary: A one-thumb vertical roguelike. Climb, bump-fight and loot while the fire rises beneath you.
status: in-progress
cover: /projects/ascii-tower.jpg
year: 2026
tags: [TypeScript, Roguelike, Mobile, Pixel art]
category: [Game, Roguelike, Mobile]
bay: true
role: Solo
repo: https://github.com/Klosop/ascii-tower
demo: https://klosop.github.io/ascii-tower/
order: 0
---

## What it is
A turn-based roguelike on an 11-tile-wide tower, controlled with swipes. Every move counts, because fire climbs from below. Five enemy types (runners, archers with line lasers, charging brutes, lightning shamans), chests, a merchant in safe zones, dash and kick skills, and emeralds that carry over between runs.

## What I built
- The whole game is rendered as text in a single `<pre>`.
- A CDDA-style tileset layer: every ASCII object has a tile ID, and a pixel-art skin draws sprites over the same game state, falling back to ASCII for any tile without a sprite. Press **T** to switch.
- Procedural chiptune music and sound effects generated with the Web Audio API, so there are no audio files. The music shifts mood in safe zones and speeds up as the fire closes in.

## Where it stands
Playable on a phone or desktop, with sound. Pixel tileset: 45 sprites, switch with T. Music: press M.
