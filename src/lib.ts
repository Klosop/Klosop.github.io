import { getCollection } from 'astro:content';

export const statusLabel: Record<string, string> = {
  'shipped': 'Shipped',
  'in-progress': 'In progress',
  'prototype': 'Prototype',
  'paused': 'Paused',
  'archived': 'Archived',
};

/** LED class per status: green shipped, amber in progress, signal prototype, dark paused. */
export const statusLed: Record<string, string> = {
  'shipped': 'on',
  'in-progress': 'amber',
  'prototype': 'sig',
  'paused': '',
  'archived': '',
};

export async function getProjects() {
  const all = await getCollection('projects', ({ data }) => !data.draft);
  return all.sort((a, b) =>
    Number(b.data.featured) - Number(a.data.featured) ||
    b.data.order - a.data.order ||
    b.data.year - a.data.year);
}

/** WebP variants generated next to each cover JPG (see public/projects). */
export function coverSources(cover?: string) {
  if (!cover) return null;
  const base = cover.replace(/\.jpg$/, '');
  return { thumb: `${base}-240.webp`, small: `${base}-720.webp`, large: `${base}.webp`, fallback: cover };
}

/** Categories across all projects, most used first, with counts. */
export function categoryCounts(projects: { data: { category: string[] } }[]) {
  const counts = new Map<string, number>();
  for (const p of projects) for (const c of p.data.category) counts.set(c, (counts.get(c) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

export const slugify = (s: string) =>
  s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-');
