import { Capacitor } from "@capacitor/core";
import { Haptics, ImpactStyle } from "@capacitor/haptics";

function canTriggerNativeHaptics(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

/**
 * Subtle selection tick on Android / iOS Capacitor for tab & option switches (no-op on Web/Desktop).
 * Calls selectionStart -> selectionChanged -> selectionEnd because Android Haptics.java ignores
 * selectionChanged() unless selectionStarted is true, and iOS requires selectionEnd() to release
 * the Taptic Engine generator cleanly.
 */
export function hapticSelection(): void {
  if (!canTriggerNativeHaptics()) return;
  void (async () => {
    try {
      await Haptics.selectionStart();
      await Haptics.selectionChanged();
      await Haptics.selectionEnd();
    } catch {
      // Ignore unavailable native haptics bridge errors
    }
  })();
}

/** Light impact tap on Android / iOS Capacitor for switches & secondary controls (no-op on Web/Desktop). */
export function hapticLight(): void {
  if (!canTriggerNativeHaptics()) return;
  void Haptics.impact({ style: ImpactStyle.Light }).catch(() => {});
}

/** Medium impact confirmation on Android / iOS Capacitor for primary solve/save CTA (no-op on Web/Desktop). */
export function hapticMedium(): void {
  if (!canTriggerNativeHaptics()) return;
  void Haptics.impact({ style: ImpactStyle.Medium }).catch(() => {});
}
