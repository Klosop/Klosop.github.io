---
title: Gray Lab Reservation
summary: Room booking for a coffee shop, with QRIS deposits that confirm themselves when the payment lands.
status: in-progress
cover: /projects/graylab-reservation.jpg
year: 2026
tags: [Next.js, TypeScript, Supabase, Drizzle, Tailwind]
category: [Business, Café, Web app]
role: Solo
demo: https://graylab-reservation.vercel.app/
featured: true
order: 10
---

## What it is
A reservation site for Gray Lab Coffee's private meeting room and indoor smoking room. Guests pick a space, a date and one to three 2-hour blocks, then pay a 50% deposit.

## What I built
- **Payments that confirm themselves.** Each booking gets a unique 3-digit code added to the deposit, and the app injects that exact amount into the shop's QRIS code (EMVCo tag 54 + CRC16), so the guest's banking app pre-fills it. A free Android automation on the cashier phone forwards merchant payment notifications to a webhook, which matches the amount and confirms the booking. The guest's page flips to *Confirmed* on its own.
- **Business rules on the server.** Fixed blocks in Jakarta time, a 15-minute cleaning wrap-up shown as usable time, minimum food & drinks spend per block, and a 15-minute checkout hold with a 3-minute grace period enforced by the server.
- Bilingual (Indonesian / English), admin settings, audit log, and `.ics` calendar invites.

## Where it stands
Live demo on Vercel. The source is private because it's built for a real business.
