import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

/**
 * A step by step walkthrough that points at parts of the page.
 *
 * Each step names a [data-tour="..."] element to highlight. A step whose
 * element is not on the page (a menu hidden on a phone, say) is shown as a
 * centred card instead of being skipped, so the words still get read.
 * `onDone` fires when the last step is closed or the tour is skipped.
 */
export default function Tour({ steps, open, onDone, onStep }) {
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState(null);
  const step = steps[index];
  // Kept in a ref so a parent passing a fresh function each render does not re-run the step.
  const onStepRef = useRef(onStep);
  onStepRef.current = onStep;

  const measure = useCallback(() => {
    if (!open || !step?.target) return setRect(null);
    const element = document.querySelector(`[data-tour="${step.target}"]`);
    if (!element) return setRect(null);
    const box = element.getBoundingClientRect();
    if (box.width === 0 && box.height === 0) return setRect(null);
    setRect({ top: box.top - 6, left: box.left - 6, width: box.width + 12, height: box.height + 12 });
  }, [open, step]);

  useEffect(() => {
    if (open) setIndex(0);
  }, [open]);

  useEffect(() => {
    if (!open || !step) return;
    onStepRef.current?.(step, index);
    const element = step.target ? document.querySelector(`[data-tour="${step.target}"]`) : null;
    element?.scrollIntoView({ block: "center", behavior: "smooth" });
    // The step's callback may switch tabs; measure once the page has drawn.
    const timer = setTimeout(measure, 320);
    return () => clearTimeout(timer);
  }, [open, step, index, measure]);

  useLayoutEffect(() => {
    if (!open) return;
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [open, measure]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event) => {
      if (event.key === "Escape") onDone?.();
      if (event.key === "ArrowRight") setIndex((i) => Math.min(steps.length - 1, i + 1));
      if (event.key === "ArrowLeft") setIndex((i) => Math.max(0, i - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onDone, steps.length]);

  if (!open || !step) return null;

  const last = index === steps.length - 1;
  const cardStyle = rect
    ? placeCard(rect)
    : { top: "50%", left: "50%", transform: "translate(-50%, -50%)" };

  return (
    <>
      {rect ? (
        <div className="tour-spot" style={rect} />
      ) : (
        <div className="modal-backdrop" style={{ zIndex: 110 }} />
      )}
      <div className="tour-card" style={cardStyle} role="dialog" aria-modal="true" aria-labelledby="tour-title">
        <h3 id="tour-title">{step.title}</h3>
        <div className="muted" style={{ fontSize: "0.95rem" }}>{step.body}</div>
        <div className="row between" style={{ marginTop: 16 }}>
          <div className="tour-dots" aria-label={`Step ${index + 1} of ${steps.length}`}>
            {steps.map((s, i) => <span key={s.title} className={i === index ? "on" : ""} />)}
          </div>
          <div className="row">
            {!last && <button type="button" className="btn link small" onClick={onDone}>Skip</button>}
            {index > 0 && <button type="button" className="btn ghost small" onClick={() => setIndex(index - 1)}>Back</button>}
            <button type="button" className="btn small" onClick={() => (last ? onDone?.() : setIndex(index + 1))}>
              {last ? "Got it" : "Next"}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

function placeCard(rect) {
  const width = Math.min(340, window.innerWidth - 24);
  const below = rect.top + rect.height + 12;
  const fitsBelow = below + 200 < window.innerHeight;
  const top = fitsBelow ? below : Math.max(12, rect.top - 212);
  const left = Math.min(Math.max(12, rect.left), window.innerWidth - width - 12);
  return { top, left };
}
