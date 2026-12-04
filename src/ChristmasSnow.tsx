import React, {useEffect, useRef} from 'react';
import {mountChristmasSnow} from './christmasSnowCanvas.ts';

interface ChristmasSnowProps {
  enabled: boolean;
}

export default function ChristmasSnow({enabled}: ChristmasSnowProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const controllerRef = useRef<ReturnType<typeof mountChristmasSnow> | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctrl = mountChristmasSnow({canvas});
    controllerRef.current = ctrl;
    return () => {
      ctrl.destroy();
      controllerRef.current = null;
    };
  }, []);

  useEffect(() => {
    controllerRef.current?.setEnabled(enabled, true);
  }, [enabled]);

  return (
    <canvas
      ref={canvasRef}
      id="christmas-snow"
      data-testid="christmas-snow"
      aria-hidden="true"
      className="fixed inset-0 w-full h-full pointer-events-none z-[25]"
    />
  );
}
