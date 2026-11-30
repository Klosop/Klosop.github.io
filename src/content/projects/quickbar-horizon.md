---
title: Quickbar Horizon
summary: A Steam Deck-style quick menu for Windows handhelds, built to be driven entirely with a controller.
status: in-progress
cover: /projects/quickbar-horizon.jpg
year: 2026
tags: [Tauri, Rust, React, TypeScript, Design tokens]
category: [Tool, Handheld, Desktop app]
role: Solo
repo: https://github.com/Klosop/quickbar-horizon
demo: https://klosop.github.io/quickbar-horizon/
featured: true
order: 8
---

## What it is
Hold the controller's Guide button and a quick-access overlay slides in: volume, brightness, Wi-Fi, Bluetooth, power modes, media controls, notifications and performance stats, all reachable with the D-pad.

## What I built
- A Rust backend (Tauri 2) that talks to Windows: audio endpoints, WMI brightness, radios, power schemes, media sessions, and the Game Bar's Guide-button binding. Slow system calls run off the main thread.
- One design system shared by two native apps. Design tokens, icons and the settings contract generate the code for both Windows (TS/CSS/Rust) and Android (Kotlin), and a check fails the build if the generated files drift.
- A screenshot test harness covering 75 UI states.
- **Web demo:** the real UI running in your browser against a simulated PC. It responds to a keyboard or a real controller through the Gamepad API.

## Where it stands
The Windows app works day to day. The Android version is in progress.
