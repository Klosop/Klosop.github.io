// Everything about *you* lives here. The home page and /cv read from this file.
// Fill in what you have; leave arrays empty to hide a section.

export const profile = {
  name: 'Klosop',
  role: 'Sandboxes, simulations & tools',
  location: '',         // optional, e.g. 'Indonesia'; hidden when empty
  tagline: 'I make stuff. Mostly sandboxes and simulations where everything works the way it would in real life.',
  about: [
    "I love tech, and I have a love-hate relationship with software. What I like making most is sandboxes and simulations: things you can poke at, where the details hold up. A gun where you actually seat the magazine and rack the slide. A car with a dashboard where every switch works. A coffee game where you can brew a cup the way a real coffee snob would.",
    "The games I keep coming back to are Breath of the Wild and Tears of the Kingdom, because their worlds run on rules: fire cooks food, metal conducts electricity, and things just interact. That's the kind of thing I try to build, even in small projects. Below are finished tools, playable prototypes and a few unfinished experiments.",
  ],
  email: 'itsklosop@gmail.com',            // your public email, e.g. 'you@example.com' — shown as a link when set
  links: [
    { label: 'GitHub', href: 'https://github.com/Klosop' },
  ] as { label: string; href: string }[],
  cvPdf: '',            // e.g. '/cv.pdf' if you drop a PDF in /public
};

export const skills: { group: string; items: string[] }[] = [
  // { group: 'Languages', items: ['TypeScript', 'Python'] },
  // { group: 'Tools', items: ['Git', 'Docker'] },
];

export const experience: {
  title: string; org: string; start: string; end?: string; points: string[];
}[] = [
  // { title: 'Developer', org: 'Company', start: '2024', end: 'Present', points: ['What you did'] },
];

export const education: { title: string; org: string; start: string; end?: string; note?: string }[] = [
  // { title: 'BSc Computer Science', org: 'University', start: '2020', end: '2024' },
];
