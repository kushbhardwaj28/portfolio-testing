# Still Water: Kush Bhardwaj's portfolio

A portfolio told as a fishing trip. The page opens on a wooden rowboat riding the swell on open sea,
with a short introduction hanging under the fishing line. Scrolling dives the camera down beside the
line, past fish, jellyfish and light rays, through About, Career, Skills and Projects, until the hook
settles on the sea floor next to a treasure chest at Contact. A depth meter on the right edge is the
navigation: click a stop, drag the knob, or use the keyboard.

Built with **React 19 + TypeScript + Vite** and **three.js**.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # type-check + production build into dist/
npm run preview    # serve the production build
npm run lint       # eslint
```

The build is a static site with relative asset paths, so `dist/` can be hosted anywhere
(GitHub Pages, Netlify, Vercel, S3, a sub-folder…).

## Editing the content

All copy lives in **`src/data/portfolio.json`** (typed by `src/data/types.ts`):

| Key        | What it holds |
|------------|---------------|
| `profile`  | Name and the intro card under the fishing line |
| `about`    | Paragraphs (optional bold `lead`) and the four quick facts |
| `career`   | Jobs, newest first. `start`/`end` are `"YYYY-MM"`; `end: null` marks the current role. Durations and tenure bars are computed. |
| `skills`   | Proficiency bars (`value` 0-100) and tags |
| `projects` | Project cards; `featured: true` highlights one, `link` makes the name a link |
| `contact`  | Email and profile links |

Each section's `label` is also its name on the depth meter.

## How it's put together

```
src/
  App.tsx                 page layout: ocean canvas, depth meter, sections
  data/                   portfolio.json + types
  lib/
    dive.ts               scroll → camera/hook/depth mapping, shared by the scene and the meter
    useSectionStops.ts    measures each section's scroll position and depth
    career.ts             durations and date labels
  components/
    Ocean.tsx             mounts the 3D scene behind the page
    DepthMeter.tsx        right-edge navigation (click, drag, keyboard)
    Intro.tsx             intro card, pinned under the fishing line
    Panel.tsx             glass panel shell used by every section
    sections/             About, Career, Skills, Projects, Contact
  scene/
    SeaScene.ts           renderer, lights, camera choreography, per-frame update
    water.ts              Gerstner-wave ocean shader with foam + matching CPU height function
    boat.ts               rowboat, fisher, oar and rod; rides the waves
    tackle.ts             line, bobber and hook
    sealife.ts            fish, jellyfish, kelp, rocks, sea floor, chest, light rays
    sky.ts                sky dome, clouds, distant ridges
```

### Tuning the scene

- **Waves**: edit `WAVE_DEFS` in `scene/water.ts`. The shader and the boat both read that table, so the boat keeps riding the surface it sits on.
- **Water colours and foam**: the uniforms and the foam terms in the fragment shader in `scene/water.ts`.
- **Dive pacing**: `CAM_BOTTOM`, `hookY` and `METRES_PER_UNIT` in `lib/dive.ts`. Section heights (`.sec` / `.sec.tall` in `styles.css`) set how long each section stays on screen.
- **Underwater mood**: `SHALLOW`, `DEEP` and the fog distances in `scene/SeaScene.ts`.

If WebGL isn't available, the 3D canvas is skipped and the page falls back to a CSS gradient, so the
content and navigation still work.

## Docker

```bash
docker build -t portfolio .
docker run -p 3000:3000 portfolio
```

The résumé linked from the Contact section is `public/KushBhardwajResume.pdf`.
