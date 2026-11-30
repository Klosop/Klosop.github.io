import { getCollection } from 'astro:content';

export const statusLabel: Record<string, string> = {
  'shipped': 'Shipped',
  'in-progress': 'In progress',
  'prototype': 'Prototype',
  'paused': 'Paused',
  'archived': 'Archived',
};

export async function getProjects() {
  const all = await getCollection('projects', ({ data }) => !data.draft);
  return all.sort((a, b) =>
    Number(b.data.featured) - Number(a.data.featured) ||
    b.data.order - a.data.order ||
    b.data.year - a.data.year);
}
