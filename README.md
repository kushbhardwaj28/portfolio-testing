# Still Water: Kush Bhardwaj's portfolio

A portfolio told as a fishing trip. The page opens on a wooden rowboat riding the swell on open sea,
with a short introduction hanging under the fishing line. Scrolling dives the camera down beside the
line, past fish, jellyfish and light rays, through About, Career, Skills and Projects, until the hook
settles on the sea floor next to a treasure chest at Contact. A minimal, text-free depth meter on the right
edge is the navigation: click a dot, drag the knob, or use the keyboard.

Built with **React 19 + TypeScript + Vite** and **three.js**.

### The ocean

The sea is a GPU FFT simulation (Tessendorf's method):

- **Three FFT cascades** (swell 250 m, waves 40 m, ripples 9 m tiles at 256²) add up for detail at every distance.
- **JONSWAP spectrum** with directional spreading, set directly by dominant wavelength and wind speed.
- **Choppy waves and foam**: horizontal displacement sharpens crests. Whitecaps appear where the surface folds over
  (the Jacobian of the displacement) and linger and fade afterwards, broken up by procedural surface foam.
  Around the boat, a local ripple simulation reacts to the waves moving against the hull: it sends ripples outward
  and churns foam where water slaps or climbs the hull. The bobber makes its own rings.
- **Refraction**: the scene under the surface is rendered separately each frame; the water looks through it, bent by the
  wave normals, and dims and tints what it sees by the thickness of water in between (reds fade first).
- **Subsurface scattering**: sunlight glows teal through thin wave crests, strongest looking toward the sun.
- **Infinite water**: a single camera-following grid whose cells grow toward the horizon, with each vertex sampling a mip
  matched to its cell size, so there are no seams or aliasing.
- **Underwater**: the surface seen from below refracts the sky inside Snell's window, with total internal reflection outside it.
  Caustics computed from the simulated surface's curvature play across the fish and rocks, fading out with depth
  so the deep sea floor stays dark.
- The boat and bobber float on a CPU sum of the spectrum's strongest components, so they ride the same waves the GPU draws.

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

## Conditions (time of day, wind, fish)

The settings (gear) button in the bottom-left corner opens live controls:

- **Time of day**: moves the sun (rising left, setting right) and blends the sky, light, fog and water through night,
  twilight, golden hour and day. At night there are stars and a moon, and very little light reaches underwater.
- **Wind speed and direction**: reshape the wave spectrum. The dominant wavelength grows with wind speed (≈ 0.6·U²), so
  light air gives a glassy sea and strong wind a long, heavy swell with whitecaps. The boat rides whatever the sea does,
  and the clouds drift with the wind.
- **Fish**: how many fish swim in each school. Schools are boids flocks that steer together and dart away from the hook.

- **Cloud cover**: greys the sky toward overcast, fills it with cloud, dims the sun, its glints and the light underwater.

**Where the values come from** (shown at the top of the panel):

- **Following your clock** (default): time of day tracks the visitor's local clock. No permission needed.
- **Live**: "Use my local weather" asks for the visitor's location once, then takes current wind speed, wind direction
  and cloud cover from [Open-Meteo](https://open-meteo.com/) (free, no API key), and maps real sunrise and sunset
  onto the scene's day so dawn and dusk match outside. Only coordinates rounded to ~1 km are sent. Weather refreshes
  every 15 minutes, and a later visit resumes live weather automatically if location permission is already granted.
- **Set by hand**: moving any slider switches to manual. "Follow my clock", "Use my local weather" and "Reset" switch back.

All of it lives in one `EnvironmentSettings` object (`src/scene/environment/settings.ts`, applied by
`SeaScene.setEnvironment`). The visitor's choices are remembered in their browser. Defaults are in `DEFAULT_ENVIRONMENT`.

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
    useEnvironment.ts     conditions state: clock / live weather / manual, saved per browser
    weather.ts            Open-Meteo client and real-sun → scene-time mapping
    career.ts             durations and date labels
  components/
    Ocean.tsx             mounts the 3D scene behind the page
    DepthMeter.tsx        right-edge navigation (click, drag, keyboard)
    Intro.tsx             intro card, pinned under the fishing line
    Panel.tsx             glass panel shell used by every section
    sections/             About, Career, Skills, Projects, Contact
  scene/
    SeaScene.ts           renderer, lights, camera choreography, per-frame update
    ocean/
      settings.ts         every ocean parameter (JONSWAP, cascades, foam) with defaults
      spectrum.ts         JONSWAP + directional spreading → initial spectrum h0(k) per cascade
      OceanSimulation.ts  GPU FFT: spectrum evolution, Stockham inverse FFT, foam/caustic assembly
      OceanSurface.ts     infinite camera-following LOD grid; reflection, subsurface glow, foam, refraction
      caustics.ts         projects caustics from the simulated surface onto underwater materials
      HullInteraction.ts  ripple + foam simulation around the boat, driven by waves against the hull
      index.ts            Ocean: ties it together + CPU height sampler for floating objects
    palette.ts            sky colours shared by the sky dome and the ocean
    boat.ts               rowboat, fisher, oar and rod; rides the waves
    tackle.ts             line, bobber and hook
    sealife.ts            fish, jellyfish, kelp, rocks, sea floor, chest, light rays
    sky.ts                sky dome with sun glow, clouds, ridges, stars and moon
    environment/          settings (time, wind, cloud, fish) and the time-of-day atmosphere model
    flock.ts              boids schools
    jellyfish.ts          pulse-swimming jellyfish
    fish.ts               the low-poly fish model
```

### Tuning the scene

- **Sea state**: `DEFAULT_OCEAN` in `scene/ocean/settings.ts`. `dominantWavelength` sets the size of the main swell,
  `windSpeed` how energetic the sea is, `windDirection`/`spread` where the waves travel, `choppiness` how sharp the crests are,
  and `foam` how readily waves break and how long the foam lingers. The boat rides the same spectrum, so it stays in sync.
- **Water colours, glow and glints**: the uniforms in `scene/ocean/OceanSurface.ts`.
- **Caustics**: `uCausticStrength` in `scene/ocean/caustics.ts`.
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
