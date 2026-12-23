import { useCallback, useState } from 'react';
import { DepthMeter } from './components/DepthMeter';
import { EnvironmentPanel } from './components/EnvironmentPanel';
import { Intro } from './components/Intro';
import { Ocean } from './components/Ocean';
import { About } from './components/sections/About';
import { Career } from './components/sections/Career';
import { Contact } from './components/sections/Contact';
import { Projects } from './components/sections/Projects';
import { Skills } from './components/sections/Skills';
import { portfolio } from './data';
import { useEnvironment } from './lib/useEnvironment';
import { useSectionStops, type StopDef } from './lib/useSectionStops';

/** Depth meter stops, top to bottom. Ids match the section elements. */
const STOPS: StopDef[] = [
  { id: 'home', label: 'Surface' },
  { id: 'about', label: portfolio.about.label },
  { id: 'career', label: portfolio.career.label },
  { id: 'skills', label: portfolio.skills.label },
  { id: 'projects', label: portfolio.projects.label },
  { id: 'contact', label: portfolio.contact.label },
];

export function App() {
  const [anchor, setAnchor] = useState<{ x: number; y: number } | null>(null);
  const onLineAnchor = useCallback((x: number, y: number) => setAnchor({ x, y }), []);
  const layout = useSectionStops(STOPS);
  const { env, source, live, update, reset, startLiveWeather, followClock } = useEnvironment();

  return (
    <>
      <Ocean onLineAnchor={onLineAnchor} environment={env} />
      <DepthMeter layout={layout} />
      <EnvironmentPanel env={env} source={source} live={live} onChange={update} onReset={reset} onLiveWeather={startLiveWeather} onFollowClock={followClock} />
      <main>
        <section className="hero" id="home" aria-label="Introduction">
          <Intro profile={portfolio.profile} anchor={anchor} />
        </section>
        <About data={portfolio.about} />
        <Career data={portfolio.career} />
        <Skills data={portfolio.skills} />
        <Projects data={portfolio.projects} />
        <Contact data={portfolio.contact} name={portfolio.profile.name} />
      </main>
    </>
  );
}
