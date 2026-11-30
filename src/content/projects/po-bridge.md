---
title: PO Bridge
summary: Turns a parts shop's purchase-order spreadsheet into Accurate 5 import files, entirely in the browser.
status: shipped
cover: /projects/po-bridge.jpg
year: 2026
tags: [Python, Pyodide, WebAssembly, XML, Excel]
category: [Business, Tool, Automation]
role: Solo, built for a real shop
repo: https://github.com/Klosop/po-bridge
demo: https://klosop.github.io/po-bridge/
featured: true
order: 9
---

## What it is
The shop exported its purchase orders from its point-of-sale system as Excel, then retyped every line into Accurate 5 accounting software. PO Bridge reads the report and writes the XML that Accurate imports directly.

## What I built
- A standard-library Python converter, including its own `.xlsx` reader and writer, so it needs no Excel and no pip packages.
- Header detection by label, so it still works when the shop's report splits its headers across two rows. It skips category and subtotal rows and zero quantities, and turns *Reorder Qty* into a separate repurchase order.
- An item-master generator that creates missing items by cloning the accounts, unit and warehouse from a template item.
- Three front ends over one codebase: a command-line menu, a Tk desktop `.exe`, and a web app that runs the same Python in the browser with Pyodide, so the shop's files never leave the computer.

## Where it stands
In use. The web demo comes with made-up sample files.
