import { useEffect, useRef } from 'react';
import { SeaScene } from '../scene/SeaScene';

interface Props {
  onLineAnchor: (x: number, y: number) => void;
}

/** Fixed full-screen canvas holding the 3D sea, plus the wet-lens overlay used at the surface. */
export function Ocean({ onLineAnchor }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fxRef = useRef<HTMLDivElement>(null);
  const anchorRef = useRef(onLineAnchor);
  anchorRef.current = onLineAnchor;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let sea: SeaScene | null = null;
    try {
      sea = new SeaScene(canvas, {
        surfaceFx: fxRef.current,
        onLineAnchor: (x, y) => anchorRef.current(x, y),
        reduceMotion: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
      });
      sea.start();
    } catch (err) {
      // No WebGL: the page still works over the CSS gradient background.
      console.warn('3D scene unavailable', err);
      canvas.style.display = 'none';
    }
    return () => sea?.dispose();
  }, []);

  return (
    <>
      <canvas ref={canvasRef} className="ocean" aria-hidden="true" />
      <div ref={fxRef} className="surfacefx" aria-hidden="true" />
    </>
  );
}
