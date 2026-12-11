import React, { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { Eraser } from 'lucide-react';

/**
 * Unterschriftenfeld für Finger oder Stift. Über die Ref: toFile(name) liefert ein PNG, clear() leert das Feld.
 */
const SignaturePad = forwardRef(function SignaturePad({ label = 'Unterschrift', onChange, disabled = false }, ref) {
  const canvasRef = useRef(null);
  const drawing = useRef(false);
  const inked = useRef(false);

  function context() {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#111827';
    return ctx;
  }

  function resize() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ratio = Math.max(1, window.devicePixelRatio || 1);
    const { width, height } = canvas.getBoundingClientRect();
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, height);
    inked.current = false;
    onChange?.(false);
  }

  useEffect(() => {
    resize();
    // Größe nur beim Öffnen festlegen; spätere Änderungen würden die Unterschrift löschen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const point = event => {
    const rect = canvasRef.current.getBoundingClientRect();
    return [event.clientX - rect.left, event.clientY - rect.top];
  };

  function start(event) {
    if (disabled) return;
    event.preventDefault();
    canvasRef.current.setPointerCapture?.(event.pointerId);
    drawing.current = true;
    const ctx = context();
    const [x, y] = point(event);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 0.01, y + 0.01);
    ctx.stroke();
  }

  function move(event) {
    if (!drawing.current) return;
    event.preventDefault();
    const ctx = context();
    const [x, y] = point(event);
    ctx.lineTo(x, y);
    ctx.stroke();
    if (!inked.current) { inked.current = true; onChange?.(true); }
  }

  function end() { drawing.current = false; }

  useImperativeHandle(ref, () => ({
    clear: resize,
    isEmpty: () => !inked.current,
    toFile: async (name = 'unterschrift.png') => {
      const blob = await new Promise(resolve => canvasRef.current.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('Unterschrift konnte nicht gespeichert werden.');
      return new File([blob], name, { type: 'image/png', lastModified: Date.now() });
    }
  }));

  return <div className="signature-pad">
    <div className="signature-pad-head"><span>{label}</span>
      <button type="button" className="text-button" onClick={resize} disabled={disabled}><Eraser size={15} aria-hidden="true"/> Löschen</button>
    </div>
    <canvas ref={canvasRef} className="signature-canvas" role="img" aria-label={`${label}: mit dem Finger im Feld unterschreiben`}
      onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onPointerLeave={end}/>
    <small className="signature-hint">Bitte hier mit dem Finger unterschreiben</small>
  </div>;
});

export default SignaturePad;
