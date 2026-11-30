import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';

// One Markdown file per project in src/content/projects/.
// Files starting with "_" (like _template.md) are ignored.
const projects = defineCollection({
  loader: glob({ pattern: '**/[^_]*.md', base: './src/content/projects' }),
  schema: z.object({
    title: z.string(),
    summary: z.string(),                       // one line, shown on the card
    status: z.enum(['shipped', 'in-progress', 'prototype', 'paused', 'archived']),
    year: z.number(),
    tags: z.array(z.string()).default([]),     // tech stack ("parts")
    category: z.array(z.string()).default([]), // what it is: Simulation, Game, Business, Tool, Café…
    bay: z.boolean().default(false),           // large showcase card at the top of Work
    role: z.string().optional(),               // e.g. "Solo", "Frontend on a team of 3"
    cover: z.string().optional(),              // path under /public, e.g. /projects/foo/cover.png
    repo: z.string().url().optional(),
    demo: z.string().url().optional(),
    featured: z.boolean().default(false),      // pinned to the top of the home page
    draft: z.boolean().default(false),         // hidden from the site when true
    order: z.number().default(0),              // higher = earlier among same featured level
  }),
});

export const collections = { projects };
