import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  isNativePlatformMock,
  selectionStartMock,
  selectionChangedMock,
  selectionEndMock,
  impactMock,
} = vi.hoisted(() => ({
  isNativePlatformMock: vi.fn<() => boolean>(() => false),
  selectionStartMock: vi.fn<() => Promise<void>>(() => Promise.resolve()),
  selectionChangedMock: vi.fn<() => Promise<void>>(() => Promise.resolve()),
  selectionEndMock: vi.fn<() => Promise<void>>(() => Promise.resolve()),
  impactMock: vi.fn<() => Promise<void>>(() => Promise.resolve()),
}));

vi.mock("@capacitor/core", () => ({
  Capacitor: {
    isNativePlatform: isNativePlatformMock,
  },
}));

vi.mock("@capacitor/haptics", () => ({
  ImpactStyle: {
    Light: "LIGHT",
    Medium: "MEDIUM",
    Heavy: "HEAVY",
  },
  Haptics: {
    selectionStart: selectionStartMock,
    selectionChanged: selectionChangedMock,
    selectionEnd: selectionEndMock,
    impact: impactMock,
  },
}));

import { hapticLight, hapticMedium, hapticSelection } from "../src/utils/haptics";

describe("Android / Capacitor haptics wrapper", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    isNativePlatformMock.mockReturnValue(false);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("is a silent no-op on Web / Desktop when Capacitor.isNativePlatform() is false", () => {
    hapticSelection();
    hapticLight();
    hapticMedium();

    expect(selectionStartMock).not.toHaveBeenCalled();
    expect(selectionChangedMock).not.toHaveBeenCalled();
    expect(selectionEndMock).not.toHaveBeenCalled();
    expect(impactMock).not.toHaveBeenCalled();
  });

  it("calls selectionStart -> selectionChanged -> selectionEnd in sequence on native platforms (required by Android Haptics.java)", async () => {
    isNativePlatformMock.mockReturnValue(true);
    const callOrder: string[] = [];
    selectionStartMock.mockImplementation(() => {
      callOrder.push("start");
      return Promise.resolve();
    });
    selectionChangedMock.mockImplementation(() => {
      callOrder.push("changed");
      return Promise.resolve();
    });
    selectionEndMock.mockImplementation(() => {
      callOrder.push("end");
      return Promise.resolve();
    });

    hapticSelection();
    await vi.waitFor(() => {
      expect(selectionEndMock).toHaveBeenCalledTimes(1);
    });

    expect(callOrder).toEqual(["start", "changed", "end"]);
  });

  it("triggers Light and Medium impact styles on native platforms and swallows native bridge errors", async () => {
    isNativePlatformMock.mockReturnValue(true);
    impactMock.mockRejectedValueOnce(new Error("bridge unavailable"));

    hapticLight();
    hapticMedium();

    await vi.waitFor(() => {
      expect(impactMock).toHaveBeenCalledTimes(2);
    });

    expect(impactMock).toHaveBeenNthCalledWith(1, { style: "LIGHT" });
    expect(impactMock).toHaveBeenNthCalledWith(2, { style: "MEDIUM" });
  });
});
