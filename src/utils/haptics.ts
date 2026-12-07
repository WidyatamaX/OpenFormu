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

/** Subtle selection tick on Android / iOS Capacitor for tab & option switches (no-op on Web/Desktop). */
export function hapticSelection(): void {
  if (!canTriggerNativeHaptics()) return;
  void Haptics.selectionChanged().catch(() => {});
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
