import { passage } from './config';
import { clamp } from './scene';

export function connectCamera(
  stage: HTMLElement,
  draw: (position: number) => void,
  settle: () => void,
) {
  const input = passage.input;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let position = 0, target = 0, end = 0, frame = 0, previousTime = 0;
  let paused = false;
  let suppressClick = false;
  let touch: { id: number; x: number; y: number; lastY: number; moved: boolean } | null = null;

  function stop() {
    cancelAnimationFrame(frame);
    frame = 0;
    previousTime = 0;
    target = position;
    settle();
  }

  function available() {
    return !paused && !document.hidden;
  }

  function animate(time: number) {
    frame = 0;
    if (!available()) { stop(); return; }
    const dt = previousTime ? Math.min((time - previousTime) / 1000, .032) : 1 / 60;
    previousTime = time;
    const difference = target - position;
    const limit = input.maxSpeed * dt;
    const step = difference * (1 - Math.exp(-input.damping * dt));
    position += clamp(step, -limit, limit);
    if (Math.abs(target - position) < input.stopDistance) {
      position = target;
      draw(position);
      stop();
    } else {
      draw(position);
      frame = requestAnimationFrame(animate);
    }
  }

  function advance(amount: number, maxLead: number = input.maxLead) {
    if (!available() || !end) return;
    if (motion.matches) {
      position = clamp(position + amount, 0, end);
      draw(position);
      stop();
      return;
    }
    // Drop queued momentum on reversal to give trackpads and touch immediate feedback.
    if ((target - position) * amount < 0) target = position;
    target = clamp(clamp(target + amount, position - maxLead, position + maxLead), 0, end);
    if (target !== position && !frame) frame = requestAnimationFrame(animate);
  }

  function wheel(event: WheelEvent) {
    if (!available() || !end || event.ctrlKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
    event.preventDefault();
    const unit = event.deltaMode === 1 ? input.linePixels : event.deltaMode === 2 ? stage.clientHeight : 1;
    advance(clamp(event.deltaY * unit, -input.wheelLimit, input.wheelLimit) * input.wheel);
  }

  function touchStart(event: PointerEvent) {
    if (event.pointerType !== 'touch') { suppressClick = false; return; }
    if (!available()) return;
    if (!event.isPrimary) { touch = null; suppressClick = true; stop(); return; }
    suppressClick = false;
    touch = { id: event.pointerId, x: event.clientX, y: event.clientY, lastY: event.clientY, moved: false };
    stop();
  }

  function touchMove(event: PointerEvent) {
    if (!touch || touch.id !== event.pointerId || !available()) return;
    if (!touch.moved) {
      if (Math.hypot(event.clientX - touch.x, event.clientY - touch.y) < input.touchThreshold) return;
      touch.moved = true;
      suppressClick = true;
      stage.setPointerCapture(event.pointerId);
    }
    advance((touch.lastY - event.clientY) * input.touch, input.touchMaxLead);
    touch.lastY = event.clientY;
  }

  function touchEnd(event: PointerEvent) {
    // The cover loses its implicit capture when the stage takes over the drag.
    if (event.type === 'lostpointercapture' && event.target !== stage) return;
    if (touch?.id === event.pointerId) touch = null;
  }

  function click(event: MouseEvent) {
    if (!available() || (suppressClick && event.detail !== 0)) {
      event.preventDefault();
      event.stopPropagation();
      suppressClick = false;
    }
  }

  function visibility() {
    touch = null;
    stop();
  }

  stage.addEventListener('wheel', wheel, { passive: false });
  stage.addEventListener('pointerdown', touchStart);
  stage.addEventListener('pointermove', touchMove);
  stage.addEventListener('pointerup', touchEnd);
  stage.addEventListener('pointercancel', touchEnd);
  stage.addEventListener('lostpointercapture', touchEnd);
  stage.addEventListener('click', click, true);
  document.addEventListener('visibilitychange', visibility);
  window.addEventListener('blur', visibility);
  motion.addEventListener('change', visibility);

  return {
    advance,
    get position() { return position; },
    reset(limit: number, redraw: boolean) {
      stop();
      end = limit;
      position = redraw && available() && !motion.matches ? input.redrawLead : 0;
      target = 0;
      draw(position);
      if (position) frame = requestAnimationFrame(animate);
    },
    setPaused(value: boolean) {
      paused = value;
      if (paused) visibility();
    },
    dispose() {
      cancelAnimationFrame(frame);
      stage.removeEventListener('wheel', wheel);
      stage.removeEventListener('pointerdown', touchStart);
      stage.removeEventListener('pointermove', touchMove);
      stage.removeEventListener('pointerup', touchEnd);
      stage.removeEventListener('pointercancel', touchEnd);
      stage.removeEventListener('lostpointercapture', touchEnd);
      stage.removeEventListener('click', click, true);
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('blur', visibility);
      motion.removeEventListener('change', visibility);
    },
  };
}
