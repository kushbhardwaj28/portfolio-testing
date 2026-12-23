import { useEffect, useRef } from 'react';
import type { EnvironmentSettings } from '../scene/environment/settings';
import { SeaScene } from '../scene/SeaScene';

interface Props {
  onLineAnchor: (x: number, y: number) => void;
  environment: EnvironmentSettings;
}

/** Fixed full-screen canvas holding the 3D sea. */
export function Ocean({ onLineAnchor, environment }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const anchorRef = useRef(onLineAnchor);
  anchorRef.current = onLineAnchor;
  const seaRef = useRef<SeaScene | null>(null);
  const envRef = useRef(environment);
  envRef.current = environment;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let sea: SeaScene | null = null;
    try {
      sea = new SeaScene(canvas, {
        onLineAnchor: (x, y) => anchorRef.current(x, y),
        reduceMotion: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
      });
      sea.setEnvironment(envRef.current);
      sea.start();
      seaRef.current = sea;
    } catch (err) {
      // No WebGL: the page still works over the CSS gradient background.
      console.warn('3D scene unavailable', err);
      canvas.style.display = 'none';
    }
    return () => { seaRef.current = null; sea?.dispose(); };
  }, []);

  useEffect(() => { seaRef.current?.setEnvironment(environment); }, [environment]);

  return <canvas ref={canvasRef} className="ocean" aria-hidden="true" />;
}
