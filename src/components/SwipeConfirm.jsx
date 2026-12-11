import React, { useRef, useState } from 'react';
import { ChevronsRight } from 'lucide-react';

const CONFIRM_AT = 0.85;

/**
 * Bestätigung durch Wischen nach rechts, damit nichts versehentlich ausgelöst wird.
 * Tastatur: Griff fokussieren und Enter/Leertaste drücken.
 */
export default function SwipeConfirm({ label, onConfirm, disabled = false, busyLabel }) {
  const trackRef = useRef(null);
  const start = useRef(null);
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);

  const maxOffset = () => {
    const track = trackRef.current;
    if (!track) return 1;
    const handle = track.querySelector('.swipe-handle');
    return Math.max(1, track.clientWidth - (handle?.offsetWidth || 56) - 8);
  };

  function down(event) {
    if (disabled) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    start.current = event.clientX - offset;
    setDragging(true);
  }

  function move(event) {
    if (!dragging || start.current === null) return;
    setOffset(Math.min(maxOffset(), Math.max(0, event.clientX - start.current)));
  }

  function up() {
    if (!dragging) return;
    setDragging(false);
    start.current = null;
    if (offset / maxOffset() >= CONFIRM_AT) {
      setOffset(maxOffset());
      onConfirm();
      window.setTimeout(() => setOffset(0), 600);
    } else setOffset(0);
  }

  const progress = Math.min(1, offset / maxOffset());

  return <div ref={trackRef} className={`swipe-confirm${disabled ? ' disabled' : ''}`} style={{ '--swipe-progress': progress }}>
    <span className="swipe-label" aria-hidden="true">{disabled && busyLabel ? busyLabel : label}</span>
    <button type="button" className="swipe-handle" disabled={disabled}
      aria-label={`${label} (Enter drücken oder nach rechts wischen)`}
      style={{ transform: `translateX(${offset}px)`, transition: dragging ? 'none' : 'transform .2s ease' }}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
      onClick={event => { if (event.detail === 0) onConfirm(); }}>
      <ChevronsRight size={26} aria-hidden="true"/>
    </button>
  </div>;
}
