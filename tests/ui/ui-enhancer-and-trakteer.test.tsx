import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../../src/App";
import { MobileBottomNav } from "../../src/components/layout/MobileBottomNav";
import { MobileNavDrawer } from "../../src/components/layout/MobileNavDrawer";
import { SettingsPage } from "../../src/components/settings/SettingsPage";
import { TRAKTEER_SUPPORT_URL } from "../../src/components/ui/TrakteerSupportButton";
import { DEFAULT_PREFERENCES } from "../../src/data/mock-state";
import { OPENFORMU_PALETTE_CATALOG, THEME_STORAGE_KEYS, ThemeProvider } from "../../src/theme";
import { validateUserPreferences } from "../../src/utils/validators";

describe("UI Enhancer (5 Palettes Stepper), Simplified Engine & Trakteer Integration", () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.removeAttribute("data-theme");
    document.documentElement.removeAttribute("data-mode");
    document.documentElement.removeAttribute("data-ui-mode");
    document.documentElement.removeAttribute("data-ui-enhancer");
    document.documentElement.removeAttribute("data-engine-mode");
    document.documentElement.removeAttribute("data-motion-engine");
  });

  afterEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it("mengaktifkan mode Enhanced secara default pada seluruh 6 palet dan menyediakan pemilih 3 mode (Standar, Enhance, Profesional)", async () => {
    const user = userEvent.setup();
    const onUpdate = vi.fn();

    render(
      <ThemeProvider>
        <SettingsPage preferences={DEFAULT_PREFERENCES} onUpdate={onUpdate} />
      </ThemeProvider>,
    );

    expect(OPENFORMU_PALETTE_CATALOG).toHaveLength(6);
    expect(OPENFORMU_PALETTE_CATALOG[0]?.id).toBe("template-04");
    expect(document.documentElement.getAttribute("data-theme")).toBe("template-04");
    expect(document.documentElement.getAttribute("data-mode")).toBe("dark");
    expect(document.documentElement.getAttribute("data-ui-mode")).toBe("enhanced");
    expect(document.documentElement.getAttribute("data-ui-enhancer")).toBe("true");
    expect(document.documentElement.getAttribute("data-engine-mode")).toBe("ultra");
    expect(document.documentElement.getAttribute("data-motion-engine")).toBe("gpu_flip");

    const nextBtn = screen.getByRole("button", { name: /Tema berikutnya/i });
    const seenPalettes = new Set<string>();
    for (let i = 0; i < OPENFORMU_PALETTE_CATALOG.length; i++) {
      const current = document.documentElement.getAttribute("data-theme")!;
      seenPalettes.add(current);
      expect(document.documentElement.getAttribute("data-ui-mode")).toBe("enhanced");
      expect(document.documentElement.getAttribute("data-ui-enhancer")).toBe("true");
      if (i < OPENFORMU_PALETTE_CATALOG.length - 1) {
        await user.click(nextBtn);
      }
    }
    expect(seenPalettes.size).toBe(6);

    const radioGroup = screen.getByRole("radiogroup", { name: /Mode Tampilan Antarmuka/i });
    expect(radioGroup).toBeInTheDocument();

    const biasaRadio = screen.getByRole("radio", { name: /^Standar/i });
    const enhancedRadio = screen.getByRole("radio", { name: /^Enhance/i });
    const profRadio = screen.getByRole("radio", { name: /^Profesional/i });

    expect(enhancedRadio).toHaveAttribute("aria-checked", "true");
    expect(biasaRadio).toHaveAttribute("aria-checked", "false");
    expect(profRadio).toHaveAttribute("aria-checked", "false");

    await user.click(biasaRadio);
    expect(document.documentElement.getAttribute("data-ui-mode")).toBe("biasa");
    expect(document.documentElement.getAttribute("data-ui-enhancer")).toBe("false");
    expect(window.localStorage.getItem(THEME_STORAGE_KEYS.uiMode)).toBe("biasa");
    expect(window.localStorage.getItem(THEME_STORAGE_KEYS.uiEnhancer)).toBe("false");
    expect(onUpdate).toHaveBeenLastCalledWith(
      expect.objectContaining({ uiMode: "biasa", uiEnhancer: false }),
    );

    await user.click(profRadio);
    expect(document.documentElement.getAttribute("data-ui-mode")).toBe("profesional");
    expect(document.documentElement.getAttribute("data-ui-enhancer")).toBe("false");
    expect(window.localStorage.getItem(THEME_STORAGE_KEYS.uiMode)).toBe("profesional");
    expect(window.localStorage.getItem(THEME_STORAGE_KEYS.uiEnhancer)).toBe("false");
    expect(onUpdate).toHaveBeenLastCalledWith(
      expect.objectContaining({ uiMode: "profesional", uiEnhancer: false }),
    );
    expect(document.querySelector(".lucide-sparkles")).toBeNull();

    // Navigasi keyboard ArrowLeft / ArrowRight & Space/Enter pada radiogroup
    profRadio.focus();
    await user.keyboard("{ArrowRight}");
    expect(document.documentElement.getAttribute("data-ui-mode")).toBe("biasa");
    expect(document.activeElement).toBe(biasaRadio);

    await user.keyboard("{ArrowRight}");
    expect(document.documentElement.getAttribute("data-ui-mode")).toBe("enhanced");
    expect(document.documentElement.getAttribute("data-ui-enhancer")).toBe("true");
    expect(document.activeElement).toBe(enhancedRadio);

    await user.keyboard("{ArrowLeft}");
    expect(document.documentElement.getAttribute("data-ui-mode")).toBe("biasa");
    expect(document.activeElement).toBe(biasaRadio);

    profRadio.focus();
    await user.keyboard(" ");
    expect(document.documentElement.getAttribute("data-ui-mode")).toBe("profesional");

    enhancedRadio.focus();
    await user.keyboard("{Enter}");
    expect(document.documentElement.getAttribute("data-ui-mode")).toBe("enhanced");
  });

  it("menyederhanakan pengaturan animasi menjadi satu toggle Efek Visual & Animasi tanpa teks deskripsi", async () => {
    const user = userEvent.setup();
    const onUpdate = vi.fn();

    render(
      <ThemeProvider>
        <SettingsPage preferences={DEFAULT_PREFERENCES} onUpdate={onUpdate} />
      </ThemeProvider>,
    );

    expect(screen.queryByLabelText("Intensitas Blur Kaca")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Intensitas Glow")).not.toBeInTheDocument();
    expect(screen.queryByText(/Pilih tampilan animasi halus/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: /^Smooth$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: /^Ringan$/i })).not.toBeInTheDocument();

    const heading = screen.getByRole("heading", { name: /^Efek Visual & Animasi$/i });
    expect(heading).toBeInTheDocument();
    const card =
      heading.closest("div.glass-card, div[class*='rounded']") ??
      heading.parentElement?.parentElement;
    expect(card?.querySelector("p")).toBeNull();

    const toggle = screen.getByRole("switch", { name: /^Efek Visual & Animasi$/i });
    expect(toggle).toHaveAttribute("aria-checked", "true");

    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-checked", "false");
    expect(document.documentElement.getAttribute("data-engine-mode")).toBe("crisp");
    expect(document.documentElement.getAttribute("data-motion-engine")).toBe("css_native");
    expect(document.documentElement.style.getPropertyValue("--ui-blur-px")).toBe("0px");

    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-checked", "true");
    expect(document.documentElement.getAttribute("data-engine-mode")).toBe("ultra");
    expect(document.documentElement.getAttribute("data-motion-engine")).toBe("gpu_flip");
    expect(document.documentElement.style.getPropertyValue("--ui-blur-px")).toBe("12px");
  });

  it("mempertahankan penuh Efek Visual & Animasi (Liquid Glass + GPU motion) pada platform Android", () => {
    const uaSpy = vi
      .spyOn(window.navigator, "userAgent", "get")
      .mockReturnValue("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36");

    try {
      render(
        <ThemeProvider>
          <SettingsPage preferences={DEFAULT_PREFERENCES} onUpdate={vi.fn()} />
        </ThemeProvider>,
      );

      expect(document.documentElement.getAttribute("data-theme")).toBe("template-04");
      expect(document.documentElement.getAttribute("data-mode")).toBe("light");
      expect(document.documentElement.getAttribute("data-ui-mode")).toBe("enhanced");
      expect(document.documentElement.getAttribute("data-engine-mode")).toBe("ultra");
      expect(document.documentElement.getAttribute("data-motion-engine")).toBe("gpu_flip");
      expect(document.documentElement.style.getPropertyValue("--ui-blur-px")).toBe("12px");
      expect(screen.getByRole("switch", { name: /^Efek Visual & Animasi$/i })).toHaveAttribute(
        "aria-checked",
        "true",
      );
    } finally {
      uaSpy.mockRestore();
    }
  });

  it("menampilkan tombol dukungan Trakteer dengan tautan https://trakteer.id/reza_widyatamax tanpa teks cendol di Sidebar maupun SettingsPage", async () => {
    const user = userEvent.setup();
    render(<App />);

    expect(TRAKTEER_SUPPORT_URL).toBe("https://trakteer.id/reza_widyatamax");
    const sidebarTrakteer = screen.getByRole("link", { name: /Dukung via Trakteer/i });
    expect(sidebarTrakteer).toHaveAttribute("href", "https://trakteer.id/reza_widyatamax");
    expect(sidebarTrakteer).toHaveAttribute("target", "_blank");
    expect(sidebarTrakteer).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.queryByText(/Traktir cendol/i)).not.toBeInTheDocument();
    expect(sidebarTrakteer.getAttribute("title") ?? "").not.toMatch(/cendol/i);

    // Buka halaman Pengaturan dan pastikan kartu Trakteer juga tersedia di sana
    await user.click(screen.getAllByRole("button", { name: /Pengaturan/i })[0]!);
    const trakteerLinks = screen.getAllByRole("link", { name: /Dukung via Trakteer/i });
    expect(trakteerLinks.length).toBeGreaterThanOrEqual(2);
    for (const link of trakteerLinks) {
      expect(link).toHaveAttribute("href", "https://trakteer.id/reza_widyatamax");
      expect(link).toHaveAttribute("rel", "noopener noreferrer");
    }
  });

  it("memvalidasi opsi uiMode, uiEnhancer, renderingEngine, motionEngine, glassBlurPx & glowIntensityPct di validateUserPreferences", () => {
    const valid = validateUserPreferences({
      language: "id",
      theme: "light",
      uiMode: "profesional",
      uiEnhancer: false,
      renderingEngine: "balanced",
      motionEngine: "gpu_flip",
      glassBlurPx: 16,
      glowIntensityPct: 110,
    });
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.data.uiMode).toBe("profesional");
      expect(valid.data.uiEnhancer).toBe(false);
      expect(valid.data.renderingEngine).toBe("balanced");
      expect(valid.data.motionEngine).toBe("gpu_flip");
      expect(valid.data.glassBlurPx).toBe(16);
      expect(valid.data.glowIntensityPct).toBe(110);
    }

    const clamped = validateUserPreferences({
      language: "en",
      theme: "dark",
      uiMode: "__proto__",
      renderingEngine: "invalid",
      motionEngine: "invalid",
      glassBlurPx: 999,
      glowIntensityPct: -20,
    });
    expect(clamped.ok).toBe(true);
    if (clamped.ok) {
      expect(clamped.data.uiMode).toBeUndefined();
      expect(clamped.data.renderingEngine).toBeUndefined();
      expect(clamped.data.motionEngine).toBeUndefined();
      expect(clamped.data.glassBlurPx).toBeUndefined();
      expect(clamped.data.glowIntensityPct).toBeUndefined();
    }
  });

  it("MobileBottomNav: mengembalikan lensa Liquid Glass ke slot aktif ketika scrub dilepas di slot Menu (tidak nyangkut)", () => {
    const onNavigate = vi.fn();
    const onOpenDrawer = vi.fn();

    const { container } = render(
      <ThemeProvider defaultUiMode="enhanced">
        <MobileBottomNav
          route="formulation"
          onNavigate={onNavigate}
          onOpenDrawer={onOpenDrawer}
          language="id"
        />
      </ThemeProvider>,
    );

    const capsule = container.querySelector(".liquid-nav-capsule") as HTMLDivElement;
    const lens = container.querySelector(".liquid-nav-lens") as HTMLSpanElement;
    expect(capsule).toBeTruthy();
    expect(lens).toBeTruthy();

    vi.spyOn(capsule, "getBoundingClientRect").mockReturnValue({
      left: 0,
      top: 0,
      right: 368,
      bottom: 56,
      width: 368,
      height: 56,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    const formulationBtn = container.querySelector(
      '[data-nav-route="formulation"]',
    ) as HTMLButtonElement;
    const ingredientsBtn = container.querySelector(
      '[data-nav-route="ingredients"]',
    ) as HTMLButtonElement;
    const recipesBtn = container.querySelector('[data-nav-route="recipes"]') as HTMLButtonElement;
    const menuBtn = container.querySelector(
      '[data-nav-drawer-trigger="true"]',
    ) as HTMLButtonElement;
    expect(formulationBtn).toBeTruthy();
    expect(ingredientsBtn).toBeTruthy();
    expect(recipesBtn).toBeTruthy();
    expect(menuBtn).toBeTruthy();

    // Simulate real Android touch starting on child `<button>` (Formulasi), with bubbling lostpointercapture
    fireEvent.pointerDown(formulationBtn, {
      pointerId: 1,
      pointerType: "touch",
      isPrimary: true,
      clientX: 46,
      clientY: 28,
    });
    // Sweeping across slot 1 (Bahan) highlights Bahan via zero-rerender DOM attribute (no mid-drag React navigation stall)
    fireEvent.pointerMove(window, {
      pointerId: 1,
      pointerType: "touch",
      isPrimary: true,
      clientX: 138,
      clientY: 28,
    });
    // Even if Android emits a bubbling lostpointercapture from the child button, the drag MUST stay alive
    formulationBtn.dispatchEvent(new Event("lostpointercapture", { bubbles: true }));
    expect(capsule.dataset.dragging).toBe("true");
    expect(ingredientsBtn.dataset.dragHover).toBe("true");
    expect(onNavigate).not.toHaveBeenCalled();

    // Sweeping over slot 3 (Menu) highlights Menu without prematurely opening the drawer
    fireEvent.pointerMove(window, {
      pointerId: 1,
      pointerType: "touch",
      isPrimary: true,
      clientX: 322,
      clientY: 28,
    });
    expect(capsule.dataset.dragging).toBe("true");
    expect(menuBtn.dataset.dragHover).toBe("true");
    expect(onOpenDrawer).not.toHaveBeenCalled();

    // Releasing on slot 3 opens drawer cleanly and returns lens to active slot (not stuck on Menu)
    fireEvent.pointerUp(window, {
      pointerId: 1,
      pointerType: "touch",
      isPrimary: true,
      clientX: 322,
      clientY: 28,
    });
    expect(onOpenDrawer).toHaveBeenCalledTimes(1);
    expect(capsule.dataset.dragging).toBeUndefined();
    expect(menuBtn.dataset.dragHover).toBeUndefined();
    expect(lens.style.transform).toMatch(/translate3d\(/);

    // Dragging Formulasi -> Resep and releasing commits Resep once, and suppresses Android's trailing ghost click on Formulasi
    onNavigate.mockClear();
    fireEvent.pointerDown(formulationBtn, {
      pointerId: 2,
      pointerType: "touch",
      isPrimary: true,
      clientX: 46,
      clientY: 28,
    });
    fireEvent.pointerMove(window, {
      pointerId: 2,
      pointerType: "touch",
      isPrimary: true,
      clientX: 230,
      clientY: 10, // thumb drifted above the 48px capsule
    });
    expect(recipesBtn.dataset.dragHover).toBe("true");
    fireEvent.pointerUp(window, {
      pointerId: 2,
      pointerType: "touch",
      isPrimary: true,
      clientX: 230,
      clientY: 10,
    });
    expect(onNavigate).toHaveBeenCalledTimes(1);
    expect(onNavigate).toHaveBeenCalledWith("recipes");

    // Trailing Android synthetic ghost click on starting button must be suppressed (no harsh snap-back!)
    fireEvent.click(formulationBtn);
    expect(onNavigate).toHaveBeenCalledTimes(1);

    // Even if Android OS fires pointercancel after the user slid past >50% onto Bahan, settle cleanly to Bahan
    onNavigate.mockClear();
    fireEvent.pointerDown(formulationBtn, {
      pointerId: 3,
      pointerType: "touch",
      isPrimary: true,
      clientX: 46,
      clientY: 28,
    });
    fireEvent.pointerMove(window, {
      pointerId: 3,
      pointerType: "touch",
      isPrimary: true,
      clientX: 138,
      clientY: 28,
    });
    fireEvent.pointerCancel(window, {
      pointerId: 3,
      pointerType: "touch",
      isPrimary: true,
      clientX: 138,
      clientY: 28,
    });
    expect(onNavigate).toHaveBeenCalledTimes(1);
    expect(onNavigate).toHaveBeenCalledWith("ingredients");
    expect(capsule.dataset.dragging).toBeUndefined();
  });

  it("MobileNavDrawer: menonaktifkan tab focus pada 8 tombol bahasa saat akordeon bahasa tertutup", async () => {
    const user = userEvent.setup();
    render(
      <ThemeProvider defaultUiMode="enhanced">
        <MobileNavDrawer
          open
          onClose={vi.fn()}
          route="formulation"
          onNavigate={vi.fn()}
          language="id"
          theme="light"
          onToggleTheme={vi.fn()}
          onToggleLanguage={vi.fn()}
          onSelectLanguage={vi.fn()}
        />
      </ThemeProvider>,
    );

    const accordion = document.querySelector(".mi-accordion-body") as HTMLDivElement;
    expect(accordion).toBeTruthy();
    expect(accordion.getAttribute("data-open")).toBe("false");
    expect(accordion.getAttribute("aria-hidden")).toBe("true");
    const langButtons = Array.from(accordion.querySelectorAll("button"));
    expect(langButtons.length).toBe(8);
    expect(langButtons.every((b) => b.tabIndex === -1)).toBe(true);

    await user.click(screen.getByRole("button", { name: /Bahasa: ID/i }));
    expect(accordion.getAttribute("data-open")).toBe("true");
    expect(accordion.getAttribute("aria-hidden")).toBe("false");
    expect(langButtons.every((b) => b.tabIndex === 0)).toBe(true);
  });
});
