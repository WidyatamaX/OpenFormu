import { useOptionalThemeContext } from "../../theme";
import { cn } from "../../utils/cn";

export interface AnimatedTextSwapProps {
  readonly text: string;
  readonly className?: string;
  /** Allow multi-line wrapping instead of single-line ellipsis truncation (e.g. long European nav labels). */
  readonly multiline?: boolean;
}

/**
 * Komponen teks anti-hardcut & anti-flicker (120 FPS):
 * - Memakai 1 DOM node tunggal ber-key `{text}` + animasi GPU (`opacity` + `translate3d`) 180ms
 *   sehingga perubahan bahasa/label selalu mulus tanpa duplikasi node atau jeda reflow.
 */
export function AnimatedTextSwap({ text, className, multiline = false }: AnimatedTextSwapProps) {
  const themeCtx = useOptionalThemeContext();
  const useGpuFlip =
    themeCtx?.uiMode !== "profesional" && (themeCtx?.motionEngine ?? "gpu_flip") === "gpu_flip";

  return (
    <span
      key={useGpuFlip ? text : undefined}
      className={cn(
        multiline
          ? "block whitespace-normal"
          : "inline-block max-w-full truncate align-bottom whitespace-nowrap",
        useGpuFlip && "gpu-text-crossfade",
        className,
      )}
    >
      {text}
    </span>
  );
}
