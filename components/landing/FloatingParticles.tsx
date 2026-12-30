
"use client";

import { useEffect, useRef } from "react";

type FloatingParticlesProps = {
  particleCount?: number;
  splitPosition?: number;
  className?: string;
};

export default function FloatingParticles({
  particleCount,
  splitPosition = 0.5,
  className = "",
}: FloatingParticlesProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const splitRef = useRef(splitPosition);

  // Keep the split position updated without restarting the animation.
  splitRef.current = Math.max(0, Math.min(1, splitPosition));

  useEffect(() => {
    const canvas = canvasRef.current;

    if (!canvas) return;

    const context = canvas.getContext("2d");

    if (!context) return;

    const ctx: CanvasRenderingContext2D = context;

    let animationId = 0;
    let width = 0;
    let height = 0;

    const particles: Particle[] = [];

    class Particle {
      x = 0;
      y = 0;
      size = 0;
      speedX = 0;
      speedY = 0;
      alpha = 0;

      constructor() {
        this.reset();
      }

      reset() {
        this.x = Math.random() * width;
        this.y = Math.random() * height;
        this.size = Math.random() * 2.2 + 0.6;
        this.speedY = -(Math.random() * 0.5 + 0.15);
        this.speedX = (Math.random() - 0.5) * 0.4;
        this.alpha = Math.random() * 0.6 + 0.2;
      }

      update() {
        this.y += this.speedY;
        this.x += this.speedX;

        if (
          this.y < 0 ||
          this.x < 0 ||
          this.x > width
        ) {
          this.reset();
          this.y = height;
        }
      }

      draw() {
        const splitY = height * splitRef.current;

        ctx.beginPath();
        ctx.arc(
          this.x,
          this.y,
          this.size,
          0,
          Math.PI * 2
        );

        if (this.y < splitY) {
          // Gaming zone: Cyan / Purple
          ctx.fillStyle =
            this.x % 2 > 1
              ? `rgba(0, 243, 255, ${this.alpha})`
              : `rgba(188, 19, 254, ${this.alpha})`;
        } else {
          // Cafe zone: Amber / Gold
          ctx.fillStyle = `rgba(255, 175, 40, ${this.alpha})`;
        }

        ctx.fill();
      }
    }

    function resizeCanvas() {
      const rect = canvas!.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      width = rect.width;
      height = rect.height;

      canvas!.width = Math.round(width * dpr);
      canvas!.height = Math.round(height * dpr);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const targetCount =
        particleCount ??
        Math.min(45, Math.floor(width / 25));

      while (particles.length < targetCount) {
        particles.push(new Particle());
      }

      if (particles.length > targetCount) {
        particles.length = targetCount;
      }
    }

    function animate() {
      ctx.clearRect(0, 0, width, height);

      for (const particle of particles) {
        particle.update();
        particle.draw();
      }

      animationId = requestAnimationFrame(animate);
    }

    resizeCanvas();

    window.addEventListener("resize", resizeCanvas);

    animationId = requestAnimationFrame(animate);

    return () => {
      window.removeEventListener("resize", resizeCanvas);
      cancelAnimationFrame(animationId);
    };
  }, [particleCount]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 h-full w-full ${className} z-40`}
    />
  );
}
