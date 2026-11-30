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

/** Catalog number shown on each cartridge, stable by list position. */
export const catalogNo = (i: number) => `KL-${String(i + 1).padStart(2, '0')}`;
