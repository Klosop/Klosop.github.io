---
title: Trupest
summary: A trick-taking card game with a server-authoritative rules engine. Play against bots in the browser.
status: prototype
cover: /projects/trupest.jpg
year: 2026
tags: [Vue, TypeScript, Fastify, WebSockets]
category: [Game, Card game, Multiplayer]
role: Web demo port. The game is by Zephaniah D.A.
repo: https://github.com/Klosop/trupest
demo: https://klosop.github.io/trupest/
order: 6
---

## What it is
TRUPEST is a four-seat trick-taking card game (bidding, trump selection, tricks, best of 3) for friends playing in their browsers. Game design, rules engine, server and client are by **Zephaniah D.A.** ([ephanpdk/trupest](https://github.com/ephanpdk/trupest)).

## What I built
The offline web demo. The real game needs a WebSocket server, which GitHub Pages can't host. So the build runs the server's own `Room`, rules engine and bots inside the browser behind a local transport that speaks the same messages, with a small synchronous SHA-256/HMAC shim standing in for Node's `crypto`. The server code is unchanged and its 45 tests still pass.

## Where it stands
Playable against 3 bots. Multiplayer needs the server version.
