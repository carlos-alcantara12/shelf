import { useEffect } from "react";

const RADIUS = 260; // alcance (px) da influência do cursor sobre as lombadas
const MAX_TILT = 16; // inclinação máxima (graus) no eixo Y
const MAX_LIFT = 0; // sem levantar: o livro continua apoiado na prateleira

/**
 * Inclinação "magnética" das lombadas: conforme o mouse passa pela estante, cada livro gira
 * levemente em direção ao cursor, sem sair da prateleira, como dedos correndo pelas lombadas.
 * Escreve variáveis CSS direto nos elementos (sem re-render) e usa um único requestAnimationFrame.
 */
export function useShelfParallax(containerRef, enabled) {
  useEffect(() => {
    const root = containerRef.current;
    if (!root || !enabled) return undefined;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return undefined;
    if (!window.matchMedia("(hover: hover)").matches) return undefined;

    let frame = 0;
    let pointer = null;

    const reset = () => {
      root.querySelectorAll(".lib-slot").forEach((slot) => {
        slot.style.setProperty("--tilt", "0deg");
        slot.style.setProperty("--lift", "0px");
        slot.style.setProperty("--glow", "0");
      });
    };

    const paint = () => {
      frame = 0;
      if (!pointer) return reset();
      root.querySelectorAll(".lib-row").forEach((row) => {
        const rowBox = row.getBoundingClientRect();
        // Só a prateleira sob o cursor reage com força total; as outras recebem um eco suave.
        const rowCenter = rowBox.top + rowBox.height / 2;
        const vertical = Math.max(0, 1 - Math.abs(pointer.y - rowCenter) / (rowBox.height * 1.1));
        row.querySelectorAll(".lib-slot").forEach((slot) => {
          const box = slot.getBoundingClientRect();
          const dx = pointer.x - (box.left + box.width / 2);
          const near = Math.max(0, 1 - Math.abs(dx) / RADIUS) * vertical;
          const eased = near * near * (3 - 2 * near); // smoothstep
          const direction = Math.sign(dx) || 0;
          slot.style.setProperty("--tilt", `${(direction * eased * MAX_TILT).toFixed(2)}deg`);
          slot.style.setProperty("--lift", `${(-eased * eased * MAX_LIFT).toFixed(2)}px`);
          slot.style.setProperty("--glow", eased.toFixed(3));
        });
      });
    };

    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(paint);
    };
    const onMove = (event) => {
      if (event.pointerType !== "mouse") return;
      pointer = { x: event.clientX, y: event.clientY };
      schedule();
    };
    const onLeave = () => {
      pointer = null;
      schedule();
    };

    root.addEventListener("pointermove", onMove);
    root.addEventListener("pointerleave", onLeave);
    return () => {
      root.removeEventListener("pointermove", onMove);
      root.removeEventListener("pointerleave", onLeave);
      window.cancelAnimationFrame(frame);
      reset();
    };
  }, [containerRef, enabled]);
}
