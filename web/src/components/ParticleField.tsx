import { useEffect, useRef } from "react";

/**
 * A light 2D take on the Nodal particle field: outlined triangles drifting in
 * the brand palette, nudged away from the pointer. Purely decorative, kept
 * faint so it never competes with content. Static when the user prefers
 * reduced motion, paused while the tab is hidden.
 */
const COLORS = ["#f2c230", "#8b5cf6", "#8b5cf6", "#2ed3b7", "#f5f2ff", "#9672ff"];

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  rot: number;
  spin: number;
  color: string;
  alpha: number;
}

export function ParticleField() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    let width = 0;
    let height = 0;
    let particles: Particle[] = [];
    let frame = 0;
    let last = performance.now();
    const pointer = { x: -9999, y: -9999 };

    let seed = 7;
    const rnd = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };

    function build() {
      seed = 7;
      const count = Math.round(Math.min(150, (width * height) / 9000));
      particles = Array.from({ length: count }, () => ({
        x: rnd() * width,
        y: rnd() * height,
        vx: (rnd() - 0.5) * 8,
        vy: (rnd() - 0.5) * 8 - 2,
        r: 2 + Math.pow(rnd(), 3) * 9,
        rot: rnd() * Math.PI * 2,
        spin: (rnd() - 0.5) * 0.6,
        color: COLORS[Math.floor(rnd() * COLORS.length)] ?? "#8b5cf6",
        alpha: 0.18 + rnd() * 0.42,
      }));
    }

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas!.width = Math.round(width * dpr);
      canvas!.height = Math.round(height * dpr);
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
      build();
      draw();
    }

    function triangle(p: Particle) {
      const c = ctx!;
      c.save();
      c.translate(p.x, p.y);
      c.rotate(p.rot);
      c.beginPath();
      for (let k = 0; k < 3; k++) {
        const a = -Math.PI / 2 + (k * Math.PI * 2) / 3;
        const px = Math.cos(a) * p.r;
        const py = Math.sin(a) * p.r;
        if (k === 0) c.moveTo(px, py);
        else c.lineTo(px, py);
      }
      c.closePath();
      c.globalAlpha = p.alpha * 0.14;
      c.fillStyle = p.color;
      c.fill();
      c.globalAlpha = p.alpha;
      c.strokeStyle = p.color;
      c.lineWidth = 1;
      c.stroke();
      c.restore();
    }

    function draw() {
      ctx!.clearRect(0, 0, width, height);
      ctx!.globalCompositeOperation = "lighter";
      for (const p of particles) triangle(p);
      ctx!.globalCompositeOperation = "source-over";
    }

    function step(now: number) {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      for (const p of particles) {
        const dx = p.x - pointer.x;
        const dy = p.y - pointer.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < 140 * 140 && d2 > 1) {
          const push = (1 - Math.sqrt(d2) / 140) * 60 * dt;
          p.x += (dx / Math.sqrt(d2)) * push;
          p.y += (dy / Math.sqrt(d2)) * push;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.spin * dt;
        if (p.x < -20) p.x = width + 20;
        if (p.x > width + 20) p.x = -20;
        if (p.y < -20) p.y = height + 20;
        if (p.y > height + 20) p.y = -20;
      }
      draw();
      frame = requestAnimationFrame(step);
    }

    function start() {
      if (reduce || frame) return;
      last = performance.now();
      frame = requestAnimationFrame(step);
    }

    function stop() {
      cancelAnimationFrame(frame);
      frame = 0;
    }

    const onVisibility = () => (document.hidden ? stop() : start());
    const onPointer = (e: PointerEvent) => {
      pointer.x = e.clientX;
      pointer.y = e.clientY;
    };
    const onLeave = () => {
      pointer.x = -9999;
      pointer.y = -9999;
    };

    resize();
    start();
    window.addEventListener("resize", resize);
    window.addEventListener("pointermove", onPointer, { passive: true });
    document.addEventListener("pointerleave", onLeave);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stop();
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onPointer);
      document.removeEventListener("pointerleave", onLeave);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  return <canvas ref={ref} className="field-canvas" aria-hidden="true" />;
}
