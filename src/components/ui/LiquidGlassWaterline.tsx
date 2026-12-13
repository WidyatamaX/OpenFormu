import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { useOptionalThemeContext } from "../../theme";

export interface WaterlineBox {
  /** Center X in container-local CSS pixels */
  readonly cx: number;
  /** Center Y in container-local CSS pixels */
  readonly cy: number;
  /** Full width in CSS pixels */
  readonly w: number;
  /** Full height in CSS pixels */
  readonly h: number;
  /** Corner radius in CSS pixels */
  readonly r: number;
}

export interface LiquidGlassWaterlineHandle {
  /** Resize / sync card and snap droplet to active box cleanly (renders 1 resting frame, 0 idle rAF). */
  readonly syncLayout: (
    cardWidth: number,
    cardHeight: number,
    cardRadius: number,
    box: WaterlineBox,
  ) => void;
  /** Track head 1:1 with finger during active drag (zero React setState per frame). */
  readonly setHeadImmediate: (box: WaterlineBox, velocityPxPerSec: number) => void;
  /** Launch Nimbus two-body spring + satellite droplets + arrival ripple on release or tap. */
  readonly flowTo: (
    box: WaterlineBox,
    options?: {
      readonly initialVx?: number;
      readonly initialVy?: number;
      readonly isDragRelease?: boolean;
    },
  ) => void;
  /** Emit a localized water ripple at container-local coordinates. */
  readonly rippleAt: (x: number, y: number, amp?: number) => void;
}

export interface LiquidGlassWaterlineProps {
  /** Axis of travel for the droplet pill ("horizontal" for mobile bottom nav, "vertical" for desktop sidebar). */
  readonly orientation?: "horizontal" | "vertical";
  /** Force dark-surface glass calibration (e.g. dark sidebar chrome in light mode) for WCAG AA+ contrast. */
  readonly forceDarkSurface?: boolean;
  /** Optional className applied to the overlay canvas. */
  readonly className?: string;
  /** Notifies parent when WebGL context initializes or falls back (e.g. context lost / unsupported). */
  readonly onWebGLReady?: (ready: boolean) => void;
}

const VERT_SRC = `attribute vec2 aPos;
void main(){gl_Position=vec4(aPos,0.,1.);}`;

// Ported from Nimbus UI "Waterline" SDF metaball droplet shader with dynamic palette RGB tint (`uTint`),
// horizontal + vertical orientation (`uVertical`), early-out (`dp > 3.0`), and active-count loop bounds.
const WATERLINE_FRAG_SRC = `precision highp float;
uniform vec2 uRes;uniform float uDpr;uniform float uTime;uniform vec4 uCard;uniform float uCardR;
uniform vec4 uBox[2];uniform float uBoxR[2];uniform vec4 uSat[4];uniform vec4 uRip[6];uniform vec3 uMouse;uniform vec3 uFront;
uniform int uSatCount;uniform int uRipCount;uniform float uVertical;
uniform float uDark;uniform float uAmb;uniform float uTintMix;uniform vec3 uTint;
float sdRB(vec2 p,vec2 b,float r){vec2 q=abs(p)-b+r;return length(max(q,0.))+min(max(q.x,q.y),0.)-r;}
float smin(float a,float b,float k){float h=clamp(.5+.5*(b-a)/k,0.,1.);return mix(b,a,h)-k*h*(1.-h);}
float dropD(vec2 p){float d=1e4;
 for(int i=0;i<2;i++){vec4 B=uBox[i];if(B.z>.5){vec2 q=p;
  if(i==0&&uFront.y>.005){
   if(uVertical>.5){float f=exp(-pow(q.y-uFront.x,2.)/200.);q.y+=f*uFront.y*(sin(q.x*.2+uTime*7.)+.5*sin(q.x*.37-uTime*5.));}
   else{float f=exp(-pow(q.x-uFront.x,2.)/200.);q.x+=f*uFront.y*(sin(q.y*.2+uTime*7.)+.5*sin(q.y*.37-uTime*5.));}
  }
  d=smin(d,sdRB(q-B.xy,B.zw,uBoxR[i]),12.);}}
 for(int i=0;i<4;i++){if(i>=uSatCount)break;vec4 S=uSat[i];if(S.z>.5){d=smin(d,length(p-S.xy)-S.z,12.);}}
 return d;}
float cardD(vec2 p){vec2 h=uCard.zw*.5;return sdRB(p-uCard.xy-h,h,uCardR);}
float lens(float d,float w){float t=clamp(-d/w,0.,1.);return sqrt(1.-(1.-t)*(1.-t));}
float waves(vec2 p){float w=0.;
 for(int i=0;i<6;i++){if(i>=uRipCount)break;vec4 R=uRip[i];if(R.w>0.){float x=length(p-R.xy)-R.z*240.;w+=R.w*exp(-R.z*1.7)*sin(x*.3)*exp(-x*x/700.);}}
 if(uMouse.z>.005){vec2 m=p-uMouse.xy;w+=uMouse.z*3.6*exp(-dot(m,m)/1400.);}
 if(uAmb>.002){w+=uAmb*(sin(p.x*.04+p.y*.02+uTime*1.1)*.45+sin(p.x*.11-uTime*.8+p.y*.13)*.25);}
 return w;}
float H(vec2 p){float dc=cardD(p);return lens(dc,18.)*2.4+lens(dropD(p),11.)*7.5+waves(p)*smoothstep(0.,9.,-dc);}
float caus(vec2 p,float t){vec2 q=p;float c=0.;for(int i=0;i<3;i++){q+=vec2(sin(q.y*1.1+t),cos(q.x*1.3-t*.7))*.6;c+=1./(1.+16.*abs(sin(q.x)*sin(q.y)));}return c/3.;}
void main(){
 vec2 p=vec2(gl_FragCoord.x,uRes.y*uDpr-gl_FragCoord.y)/uDpr;
 float dp=cardD(p);if(dp>3.0){gl_FragColor=vec4(0.);return;}
 float dd=dropD(p);
 float h0=H(p);vec3 n=normalize(vec3(h0-H(p+vec2(1.,0.)),h0-H(p+vec2(0.,1.)),1.));
 vec3 V=vec3(0.,0.,1.);
 float spec=pow(max(dot(reflect(-normalize(vec3(-.45,-.8,.85)),n),V),0.),70.);
 float spec2=pow(max(dot(reflect(-normalize(vec3(.6,.75,.7)),n),V),0.),22.)*.3;
 float fres=clamp((1.-n.z)*4.,0.,1.);
 vec3 irid=.5+.5*cos(6.2831*(vec3(0.,.33,.67)+fres*.85+p.x*.0028+p.y*.0015+uTime*.035));
 float pm=smoothstep(1.,-1.,dp);float dm=smoothstep(1.,-1.,dd)*smoothstep(1.,-2.,dp);
 float sh=smoothstep(9.,-9.,dropD(p-vec2(0.,4.)))*(1.-dm)*pm*(.09+.06*uDark+.05*uTintMix);
 vec3 c=uTint*.32*sh;float a=sh;
 float pa=clamp(pm*(fres*.22+spec*.45+spec2*.5),0.,1.);
 c=mix(vec3(1.),irid,.35*fres)*pa+c*(1.-pa);a=pa+a*(1.-pa);
 float th=lens(dd,11.);
 float cs=caus((p+n.xy*th*18.)*.085,uTime*.9);
 vec3 lightTint=mix(vec3(.88,.94,.98),uTint,.22);
 vec3 darkTint=mix(vec3(.65,.78,.92),uTint,.42);
 vec3 tint=mix(lightTint,darkTint,uDark);
 float rim=dm*(1.-smoothstep(0.,8.,-dd));
 float cres=dm*smoothstep(.12,.55,dot(n.xy,normalize(vec2(.55,.85))))*smoothstep(0.,3.,-dd);
 float body=.5+.5*clamp(-n.y*3.,-1.,1.);
 float da=dm*(.22+.12*body)*(1.-.28*uDark);vec3 dc=mix(tint,vec3(1.),body*.58);
 vec3 activeWater=mix(mix(uTint,vec3(1.),.42),uTint,clamp(.5-n.y*2.+th*.3,0.,1.));
 dc=mix(dc,activeWater,uTintMix*.48);da=mix(da,dm*(.38+.14*uDark),uTintMix);
 float la=rim*.20;vec3 lc=mix(uTint*.72,mix(uTint,vec3(1.),.32),uDark);dc=lc*la+dc*da*(1.-la);da=la+da*(1.-la);
 la=clamp(cres*.65+smoothstep(.6,1.,cs)*(.22+.20*uTintMix)*th*dm,0.,1.);dc=vec3(1.)*la+dc*(1.-la);da=la+da*(1.-la);
 la=clamp(dm*(spec*1.15+spec2*.48),0.,1.);dc=vec3(1.)*la+dc*(1.-la);da=la+da*(1.-la);
 la=dm*smoothstep(-2.,0.,dd)*.38;dc=mix(vec3(1.),irid,.28)*la+dc*(1.-la);da=la+da*(1.-la);
 c=dc+c*(1.-da);a=da+a*(1.-da);
 gl_FragColor=vec4(c,a);
}`;

const MAX_DPR_DESKTOP = 1.5;
const MAX_DPR_COARSE = 1.25;
const MAX_SATS = 4;
const MAX_RIPS = 6;
const RIPPLE_DURATION_SEC = 1.9;
const TAIL_LAG_MS = 90;

interface SpringBody {
  x: number;
  y: number;
  w: number;
  h: number;
  r: number;
  vx: number;
  vy: number;
  vw: number;
  vh: number;
}

interface SatelliteDroplet {
  active: boolean;
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  k: number;
}

interface RippleWave {
  active: boolean;
  x: number;
  y: number;
  age: number;
  amp: number;
}

interface GlState {
  gl: WebGLRenderingContext;
  program: WebGLProgram;
  buffer: WebGLBuffer;
  uRes: WebGLUniformLocation | null;
  uDpr: WebGLUniformLocation | null;
  uTime: WebGLUniformLocation | null;
  uCard: WebGLUniformLocation | null;
  uCardR: WebGLUniformLocation | null;
  uBox: WebGLUniformLocation | null;
  uBoxR: WebGLUniformLocation | null;
  uSat: WebGLUniformLocation | null;
  uRip: WebGLUniformLocation | null;
  uMouse: WebGLUniformLocation | null;
  uFront: WebGLUniformLocation | null;
  uSatCount: WebGLUniformLocation | null;
  uRipCount: WebGLUniformLocation | null;
  uVertical: WebGLUniformLocation | null;
  uDark: WebGLUniformLocation | null;
  uAmb: WebGLUniformLocation | null;
  uTintMix: WebGLUniformLocation | null;
  uTint: WebGLUniformLocation | null;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function parseCssColorToRgb01(raw: string): [number, number, number] {
  const trimmed = raw.trim();
  if (trimmed.startsWith("#")) {
    const hex = trimmed.slice(1);
    if (hex.length === 3) {
      const r = parseInt(hex[0]! + hex[0]!, 16) / 255;
      const g = parseInt(hex[1]! + hex[1]!, 16) / 255;
      const b = parseInt(hex[2]! + hex[2]!, 16) / 255;
      if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) return [r, g, b];
    } else if (hex.length >= 6) {
      const r = parseInt(hex.slice(0, 2), 16) / 255;
      const g = parseInt(hex.slice(2, 4), 16) / 255;
      const b = parseInt(hex.slice(4, 6), 16) / 255;
      if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) return [r, g, b];
    }
  }
  const rgbMatch = trimmed.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i);
  if (rgbMatch) {
    return [
      clamp(Number(rgbMatch[1]) / 255, 0, 1),
      clamp(Number(rgbMatch[2]) / 255, 0, 1),
      clamp(Number(rgbMatch[3]) / 255, 0, 1),
    ];
  }
  return [0.22, 0.56, 0.94];
}

function readPrimaryTintRgb(): [number, number, number] {
  if (typeof document === "undefined" || typeof window === "undefined") {
    return [0.22, 0.56, 0.94];
  }
  const raw = window.getComputedStyle(document.documentElement).getPropertyValue("--color-primary");
  return parseCssColorToRgb01(raw);
}

function compileShader(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, src);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function initWebGL(canvas: HTMLCanvasElement): GlState | null {
  if (typeof WebGLRenderingContext === "undefined") return null;
  let gl: WebGLRenderingContext | null;
  try {
    gl = canvas.getContext("webgl", {
      alpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: true,
      preserveDrawingBuffer: false,
      powerPreference: "low-power",
    });
  } catch {
    return null;
  }
  if (!gl) return null;

  const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, WATERLINE_FRAG_SRC);
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    return null;
  }

  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return null;
  }
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }

  const buffer = gl.createBuffer();
  if (!buffer) {
    gl.deleteProgram(program);
    return null;
  }

  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const aPos = gl.getAttribLocation(program, "aPos");
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
  gl.useProgram(program);

  return {
    gl,
    program,
    buffer,
    uRes: gl.getUniformLocation(program, "uRes"),
    uDpr: gl.getUniformLocation(program, "uDpr"),
    uTime: gl.getUniformLocation(program, "uTime"),
    uCard: gl.getUniformLocation(program, "uCard"),
    uCardR: gl.getUniformLocation(program, "uCardR"),
    uBox: gl.getUniformLocation(program, "uBox[0]"),
    uBoxR: gl.getUniformLocation(program, "uBoxR[0]"),
    uSat: gl.getUniformLocation(program, "uSat[0]"),
    uRip: gl.getUniformLocation(program, "uRip[0]"),
    uMouse: gl.getUniformLocation(program, "uMouse"),
    uFront: gl.getUniformLocation(program, "uFront"),
    uSatCount: gl.getUniformLocation(program, "uSatCount"),
    uRipCount: gl.getUniformLocation(program, "uRipCount"),
    uVertical: gl.getUniformLocation(program, "uVertical"),
    uDark: gl.getUniformLocation(program, "uDark"),
    uAmb: gl.getUniformLocation(program, "uAmb"),
    uTintMix: gl.getUniformLocation(program, "uTintMix"),
    uTint: gl.getUniformLocation(program, "uTint"),
  };
}

function stepBody(body: SpringBody, target: WaterlineBox, k: number, c: number, dt: number): void {
  const ax = (target.cx - body.x) * k - body.vx * c;
  const ay = (target.cy - body.y) * k - body.vy * c;
  const aw = (target.w - body.w) * k - body.vw * c;
  const ah = (target.h - body.h) * k - body.vh * c;
  body.vx += ax * dt;
  body.vy += ay * dt;
  body.vw += aw * dt;
  body.vh += ah * dt;
  body.x += body.vx * dt;
  body.y += body.vy * dt;
  body.w = Math.max(8, body.w + body.vw * dt);
  body.h = Math.max(8, body.h + body.vh * dt);
  body.r += (target.r - body.r) * Math.min(1, dt * 18);
}

/**
 * Reusable Nimbus "Waterline" WebGL SDF Liquid Glass droplet engine.
 * - Strictly self-stopping rAF loop: renders ONLY while dragging, springing, rippling, or settling,
 *   then halts (`raf = 0`, 0% idle CPU/GPU, `uAmb = 0` at rest).
 * - Dynamically tinted from the active palette's `--color-primary` RGB (cached on theme change, never per frame).
 * - Caps DPR <= 1.75, pauses off-screen via IntersectionObserver, and degrades cleanly on `webglcontextlost`.
 */
export const LiquidGlassWaterline = forwardRef<
  LiquidGlassWaterlineHandle,
  LiquidGlassWaterlineProps
>(function LiquidGlassWaterline(
  { orientation = "horizontal", forceDarkSurface = false, className, onWebGLReady },
  ref,
) {
  const themeCtx = useOptionalThemeContext();
  const paletteId = themeCtx?.paletteId ?? "template-04";
  const resolvedMode = themeCtx?.resolvedMode ?? "light";
  const isVertical = orientation === "vertical";

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const glRef = useRef<GlState | null>(null);
  const onWebGLReadyRef = useRef(onWebGLReady);
  const isVerticalRef = useRef(isVertical);
  const visibleRef = useRef(true);
  const rafIdRef = useRef(0);
  const lastTsRef = useRef(0);
  const simTimeRef = useRef(0);

  const cardRef = useRef({ w: 0, h: 0, r: 24, dpr: 1 });
  const tintRef = useRef<[number, number, number]>([0.22, 0.56, 0.94]);
  const darkRef = useRef(forceDarkSurface || resolvedMode === "dark" ? 1 : 0);

  const targetRef = useRef<WaterlineBox>({ cx: 0, cy: 0, w: 0, h: 0, r: 22 });
  const headRef = useRef<SpringBody>({ x: 0, y: 0, w: 0, h: 0, r: 22, vx: 0, vy: 0, vw: 0, vh: 0 });
  const tailRef = useRef<SpringBody>({ x: 0, y: 0, w: 0, h: 0, r: 22, vx: 0, vy: 0, vw: 0, vh: 0 });
  const tailLagUntilRef = useRef(0);
  const draggingRef = useRef(false);
  const activeGlowRef = useRef(0);
  const frontWaveRef = useRef({ x: 0, amp: 0 });
  const mouseRef = useRef({ x: 0, y: 0, strength: 0 });
  const pendingRippleRef = useRef<{ armed: boolean; amp: number }>({ armed: false, amp: 0 });

  const satsRef = useRef<SatelliteDroplet[]>(
    Array.from({ length: MAX_SATS }, () => ({
      active: false,
      x: 0,
      y: 0,
      r: 0,
      vx: 0,
      vy: 0,
      k: 85,
    })),
  );
  const ripsRef = useRef<RippleWave[]>(
    Array.from({ length: MAX_RIPS }, () => ({
      active: false,
      x: 0,
      y: 0,
      age: 0,
      amp: 0,
    })),
  );
  const ripCursorRef = useRef(0);

  // Pre-allocated typed arrays to keep rAF frames zero-allocation
  const boxArrRef = useRef(new Float32Array(8));
  const boxRArrRef = useRef(new Float32Array(2));
  const satArrRef = useRef(new Float32Array(MAX_SATS * 4));
  const ripArrRef = useRef(new Float32Array(MAX_RIPS * 4));

  const drawFrameRef = useRef<() => void>(() => {});
  const wakeLoopRef = useRef<() => void>(() => {});

  useEffect(() => {
    onWebGLReadyRef.current = onWebGLReady;
  }, [onWebGLReady]);

  useEffect(() => {
    isVerticalRef.current = isVertical;
  }, [isVertical]);

  useEffect(() => {
    const drawFrame = () => {
      const state = glRef.current;
      const card = cardRef.current;
      if (!state || card.w <= 0 || card.h <= 0) return;
      const { gl } = state;

      const head = headRef.current;
      const tail = tailRef.current;
      const vertical = isVerticalRef.current;
      const dist = Math.hypot(head.x - tail.x, head.y - tail.y);
      const gap = dist - (Math.min(head.w, head.h) + Math.min(tail.w, tail.h)) * 0.5;
      const thin = clamp((gap + 40) / 60, 0, 1);

      const headHw = Math.max(4, head.w * 0.5 * (1 - (vertical ? 0.1 : 0.25) * thin));
      const headHh = Math.max(4, head.h * 0.5 * (1 - (vertical ? 0.25 : 0.1) * thin));
      const tailHw = Math.max(3, tail.w * 0.5 * (1 - (vertical ? 0.22 : 0.55) * thin));
      const tailHh = Math.max(3, tail.h * 0.5 * (1 - (vertical ? 0.55 : 0.22) * thin));

      const boxArr = boxArrRef.current;
      boxArr[0] = head.x;
      boxArr[1] = head.y;
      boxArr[2] = headHw;
      boxArr[3] = headHh;
      boxArr[4] = tail.x;
      boxArr[5] = tail.y;
      boxArr[6] = tailHw;
      boxArr[7] = tailHh;

      const boxRArr = boxRArrRef.current;
      boxRArr[0] = Math.min(head.r, headHw, headHh);
      boxRArr[1] = Math.min(tail.r, tailHw, tailHh);

      // Pack active satellites densely at 0..satCount-1 so the GPU skips empty loop iterations
      const satArr = satArrRef.current;
      const sats = satsRef.current;
      let satCount = 0;
      for (let i = 0; i < MAX_SATS; i += 1) {
        const s = sats[i]!;
        if (s.active && s.r > 0.45) {
          const o = satCount * 4;
          satArr[o] = s.x;
          satArr[o + 1] = s.y;
          satArr[o + 2] = s.r;
          satArr[o + 3] = 1;
          satCount += 1;
        }
      }

      // Pack active ripples densely at 0..ripCount-1 so the GPU skips empty loop iterations
      const ripArr = ripArrRef.current;
      const rips = ripsRef.current;
      let ripCount = 0;
      for (let i = 0; i < MAX_RIPS; i += 1) {
        const r = rips[i]!;
        if (r.active && r.amp > 0.01) {
          const o = ripCount * 4;
          ripArr[o] = r.x;
          ripArr[o + 1] = r.y;
          ripArr[o + 2] = r.age;
          ripArr[o + 3] = r.amp;
          ripCount += 1;
        }
      }

      gl.viewport(0, 0, Math.round(card.w * card.dpr), Math.round(card.h * card.dpr));
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(state.program);

      gl.uniform2f(state.uRes, card.w, card.h);
      gl.uniform1f(state.uDpr, card.dpr);
      gl.uniform1f(state.uTime, simTimeRef.current);
      gl.uniform4f(state.uCard, 0, 0, card.w, card.h);
      gl.uniform1f(state.uCardR, card.r);
      gl.uniform4fv(state.uBox, boxArr);
      gl.uniform1fv(state.uBoxR, boxRArr);
      if (satCount > 0) gl.uniform4fv(state.uSat, satArr);
      if (ripCount > 0) gl.uniform4fv(state.uRip, ripArr);
      gl.uniform1i(state.uSatCount, satCount);
      gl.uniform1i(state.uRipCount, ripCount);
      gl.uniform1f(state.uVertical, vertical ? 1 : 0);
      gl.uniform3f(state.uMouse, mouseRef.current.x, mouseRef.current.y, mouseRef.current.strength);
      gl.uniform3f(state.uFront, frontWaveRef.current.x, frontWaveRef.current.amp, 0);
      gl.uniform1f(state.uDark, darkRef.current);
      // Zero idle ambient wave (uAmb = 0 when settled so loop stops cleanly at 0% idle GPU)
      const amb = activeGlowRef.current > 0.04 ? activeGlowRef.current * 0.25 : 0;
      gl.uniform1f(state.uAmb, amb);
      gl.uniform1f(state.uTintMix, activeGlowRef.current);
      gl.uniform3f(state.uTint, tintRef.current[0], tintRef.current[1], tintRef.current[2]);

      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };

    const pushRipple = (x: number, y: number, amp: number) => {
      const idx = ripCursorRef.current % MAX_RIPS;
      ripCursorRef.current = idx + 1;
      const rip = ripsRef.current[idx]!;
      rip.active = true;
      rip.x = x;
      rip.y = y;
      rip.age = 0;
      rip.amp = clamp(amp, 0.1, 1.2);
    };

    const stepLoop = (now: number) => {
      rafIdRef.current = 0;
      if (!visibleRef.current || !glRef.current) return;

      const dt = clamp((now - lastTsRef.current) / 1000 || 0.016, 0.004, 0.032);
      lastTsRef.current = now;
      simTimeRef.current += dt;

      const target = targetRef.current;
      const head = headRef.current;
      const tail = tailRef.current;

      if (!draggingRef.current) {
        stepBody(head, target, 210, 25, dt);
      }

      // Nimbus tail body: k=60, c=13 with 90ms lag factor (0.04 while lagged)
      const tailDt = now < tailLagUntilRef.current ? dt * 0.04 : dt;
      stepBody(tail, { cx: head.x, cy: head.y, w: head.w, h: head.h, r: head.r }, 60, 13, tailDt);

      // Leading-edge wave proportional to primary-axis speed
      const vertical = isVerticalRef.current;
      const primarySpeed = vertical ? head.vy : head.vx;
      const frontEdge = vertical
        ? head.y + Math.sign(primarySpeed || 1) * head.h * 0.48
        : head.x + Math.sign(primarySpeed || 1) * head.w * 0.48;
      const targetFrontAmp = clamp(Math.abs(primarySpeed) / 420, 0, 1.85);
      frontWaveRef.current.x = frontEdge;
      frontWaveRef.current.amp +=
        (targetFrontAmp - frontWaveRef.current.amp) * Math.min(1, dt * 16);

      // Arrival ripple when head first reaches target after a jump
      if (
        !draggingRef.current &&
        pendingRippleRef.current.armed &&
        Math.hypot(head.x - target.cx, head.y - target.cy) < 10
      ) {
        pushRipple(target.cx, target.cy, pendingRippleRef.current.amp);
        pendingRippleRef.current.armed = false;
      }

      // Update satellite droplets pulled toward head (k = 60..130, c = 9)
      let anySatActive = false;
      const sats = satsRef.current;
      for (let i = 0; i < MAX_SATS; i += 1) {
        const s = sats[i]!;
        if (!s.active) continue;
        const ax = (head.x - s.x) * s.k - s.vx * 9;
        const ay = (head.y - s.y) * s.k - s.vy * 9;
        s.vx += ax * dt;
        s.vy += ay * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        const dHead = Math.hypot(head.x - s.x, head.y - s.y);
        if (dHead < Math.min(head.w, head.h) * 0.42) {
          s.r *= Math.exp(-dt * 14);
        } else {
          s.r *= Math.exp(-dt * 2.2);
        }
        if (s.r < 0.45) {
          s.active = false;
          s.r = 0;
        } else {
          anySatActive = true;
        }
      }

      // Advance ripples
      let anyRipActive = false;
      const rips = ripsRef.current;
      for (let i = 0; i < MAX_RIPS; i += 1) {
        const r = rips[i]!;
        if (!r.active) continue;
        r.age += dt;
        if (r.age >= RIPPLE_DURATION_SEC) {
          r.active = false;
          r.amp = 0;
        } else {
          anyRipActive = true;
        }
      }

      // Decay mouse impulse & active tint boost
      mouseRef.current.strength *= Math.exp(-dt * 8);
      const motionEnergy =
        draggingRef.current ||
        Math.abs(head.vx) > 25 ||
        Math.abs(head.vy) > 25 ||
        Math.abs(head.vh) > 15 ||
        Math.hypot(head.x - tail.x, head.y - tail.y) > 4
          ? 1
          : 0;
      activeGlowRef.current +=
        (motionEnergy - activeGlowRef.current) * Math.min(1, dt * (motionEnergy ? 14 : 6));

      const headSettled =
        !draggingRef.current &&
        Math.abs(head.x - target.cx) < 0.2 &&
        Math.abs(head.y - target.cy) < 0.2 &&
        Math.abs(head.w - target.w) < 0.2 &&
        Math.abs(head.h - target.h) < 0.2 &&
        Math.abs(head.vx) < 2 &&
        Math.abs(head.vy) < 2 &&
        Math.abs(head.vw) < 2 &&
        Math.abs(head.vh) < 2;
      const tailSettled =
        Math.abs(tail.x - head.x) < 0.25 &&
        Math.abs(tail.y - head.y) < 0.25 &&
        Math.abs(tail.w - head.w) < 0.25 &&
        Math.abs(tail.h - head.h) < 0.25 &&
        Math.abs(tail.vx) < 2 &&
        Math.abs(tail.vy) < 2;
      const effectsSettled =
        !anySatActive &&
        !anyRipActive &&
        frontWaveRef.current.amp < 0.02 &&
        mouseRef.current.strength < 0.01 &&
        activeGlowRef.current < 0.015;

      if (headSettled && tailSettled && effectsSettled) {
        // Snap exact resting state, render 1 clean final frame, and halt rAF completely (0% idle CPU/GPU)
        head.x = target.cx;
        head.y = target.cy;
        head.w = target.w;
        head.h = target.h;
        head.r = target.r;
        head.vx = head.vy = head.vw = head.vh = 0;
        tail.x = target.cx;
        tail.y = target.cy;
        tail.w = target.w;
        tail.h = target.h;
        tail.r = target.r;
        tail.vx = tail.vy = tail.vw = tail.vh = 0;
        frontWaveRef.current.amp = 0;
        mouseRef.current.strength = 0;
        activeGlowRef.current = 0;
        drawFrame();
        return;
      }

      drawFrame();
      rafIdRef.current = window.requestAnimationFrame(stepLoop);
    };

    const wakeLoop = () => {
      if (rafIdRef.current || !visibleRef.current || !glRef.current) return;
      if (typeof window === "undefined" || typeof window.requestAnimationFrame !== "function") {
        drawFrame();
        return;
      }
      lastTsRef.current = performance.now();
      rafIdRef.current = window.requestAnimationFrame(stepLoop);
    };

    drawFrameRef.current = drawFrame;
    wakeLoopRef.current = wakeLoop;
  }, []);

  // Update palette RGB & light/dark uniform cache ONLY when theme/palette changes (zero per-frame style reads)
  useEffect(() => {
    darkRef.current = forceDarkSurface || resolvedMode === "dark" ? 1 : 0;
    tintRef.current = readPrimaryTintRgb();
    if (glRef.current && cardRef.current.w > 0) {
      drawFrameRef.current();
    }
  }, [paletteId, resolvedMode, forceDarkSurface]);

  // Initialize WebGL, IntersectionObserver, and webglcontextlost recovery
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof window === "undefined") return undefined;

    const glState = initWebGL(canvas);
    if (!glState) {
      onWebGLReadyRef.current?.(false);
      return undefined;
    }

    glRef.current = glState;
    tintRef.current = readPrimaryTintRgb();
    onWebGLReadyRef.current?.(true);

    const handleContextLost = (event: Event) => {
      event.preventDefault();
      if (rafIdRef.current) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = 0;
      }
      glRef.current = null;
      onWebGLReadyRef.current?.(false);
    };

    const handleContextRestored = () => {
      const restored = initWebGL(canvas);
      if (!restored) {
        onWebGLReadyRef.current?.(false);
        return;
      }
      glRef.current = restored;
      tintRef.current = readPrimaryTintRgb();
      onWebGLReadyRef.current?.(true);
      drawFrameRef.current();
    };

    canvas.addEventListener("webglcontextlost", handleContextLost, false);
    canvas.addEventListener("webglcontextrestored", handleContextRestored, false);

    let io: IntersectionObserver | null = null;
    if (typeof IntersectionObserver === "function") {
      io = new IntersectionObserver(
        (entries) => {
          const visible = entries[0]?.isIntersecting ?? true;
          visibleRef.current = visible;
          if (!visible && rafIdRef.current) {
            window.cancelAnimationFrame(rafIdRef.current);
            rafIdRef.current = 0;
          } else if (visible && glRef.current && cardRef.current.w > 0) {
            drawFrameRef.current();
          }
        },
        { threshold: 0 },
      );
      io.observe(canvas);
    }

    return () => {
      io?.disconnect();
      canvas.removeEventListener("webglcontextlost", handleContextLost);
      canvas.removeEventListener("webglcontextrestored", handleContextRestored);
      if (rafIdRef.current) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = 0;
      }
      const cur = glRef.current;
      if (cur) {
        cur.gl.deleteBuffer(cur.buffer);
        cur.gl.deleteProgram(cur.program);
        try {
          cur.gl.getExtension("WEBGL_lose_context")?.loseContext();
        } catch {
          // Ignore headless/jsdom WebGL extension errors during unmount cleanup
        }
        glRef.current = null;
      }
    };
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      syncLayout(cardWidth, cardHeight, cardRadius, box) {
        const canvas = canvasRef.current;
        if (!canvas || cardWidth <= 0 || cardHeight <= 0) return;

        const isCoarsePointer =
          typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
        const dpr = Math.min(
          window.devicePixelRatio || 1,
          isCoarsePointer ? MAX_DPR_COARSE : MAX_DPR_DESKTOP,
        );
        const nextPixelW = Math.max(1, Math.round(cardWidth * dpr));
        const nextPixelH = Math.max(1, Math.round(cardHeight * dpr));
        if (canvas.width !== nextPixelW || canvas.height !== nextPixelH) {
          canvas.width = nextPixelW;
          canvas.height = nextPixelH;
        }

        cardRef.current = { w: cardWidth, h: cardHeight, r: cardRadius, dpr };
        targetRef.current = box;

        const wasUninitialized = headRef.current.w <= 0;
        if (wasUninitialized || (!draggingRef.current && !rafIdRef.current)) {
          headRef.current = {
            x: box.cx,
            y: box.cy,
            w: box.w,
            h: box.h,
            r: box.r,
            vx: 0,
            vy: 0,
            vw: 0,
            vh: 0,
          };
          tailRef.current = { ...headRef.current };
          drawFrameRef.current();
        }
      },

      setHeadImmediate(box, velocityPxPerSec) {
        draggingRef.current = true;
        targetRef.current = box;
        const head = headRef.current;
        if (head.w <= 0) {
          head.w = box.w;
          head.h = box.h;
          head.r = box.r;
          tailRef.current = { ...head, x: box.cx, y: box.cy };
        }
        head.x = box.cx;
        head.y = box.cy;
        head.w = box.w;
        head.h = box.h;
        head.r = box.r;
        if (isVerticalRef.current) {
          head.vx = 0;
          head.vy = clamp(velocityPxPerSec, -2600, 2600);
        } else {
          head.vx = clamp(velocityPxPerSec, -2600, 2600);
          head.vy = 0;
        }
        mouseRef.current = {
          x: box.cx,
          y: box.cy,
          strength: clamp(Math.abs(velocityPxPerSec) / 900, 0.15, 0.85),
        };
        wakeLoopRef.current();
      },

      flowTo(box, options) {
        draggingRef.current = false;
        const head = headRef.current;
        const tail = tailRef.current;
        const prevX = head.x;
        const prevY = head.y;
        targetRef.current = box;

        if (head.w <= 0) {
          headRef.current = {
            x: box.cx,
            y: box.cy,
            w: box.w,
            h: box.h,
            r: box.r,
            vx: 0,
            vy: 0,
            vw: 0,
            vh: 0,
          };
          tailRef.current = { ...headRef.current };
          drawFrameRef.current();
          return;
        }

        if (options?.initialVx !== undefined) {
          head.vx = clamp(options.initialVx, -2600, 2600);
        }
        if (options?.initialVy !== undefined) {
          head.vy = clamp(options.initialVy, -2600, 2600);
        }

        const vertical = isVerticalRef.current;
        const dist = Math.hypot(box.cx - prevX, box.cy - prevY);
        const splitThreshold = Math.min(head.w, head.h) + Math.min(tail.w, tail.h) + 6;
        const didSplit = dist > splitThreshold;

        tailLagUntilRef.current = performance.now() + TAIL_LAG_MS;
        pendingRippleRef.current = {
          armed: dist > 12 || Boolean(options?.isDragRelease),
          amp: didSplit ? 0.95 : 0.48,
        };

        if (didSplit) {
          // Spawn 3 Nimbus satellite droplets along the jump path pulled to head (k = 60..130, c = 9)
          const tPositions = [0.3, 0.55, 0.8];
          const radii = [7.5, 6.2, 5.0];
          const stiffness = [70, 95, 125];
          const sats = satsRef.current;
          for (let i = 0; i < 3; i += 1) {
            const t = tPositions[i]!;
            const s = sats[i]!;
            s.active = true;
            if (vertical) {
              s.x = prevX + (box.cx - prevX) * t + (i === 1 ? -4 : 3.5);
              s.y = prevY + (box.cy - prevY) * t;
              s.vx = i === 1 ? -22 : 18;
              s.vy = (box.cy - prevY) * 0.45;
            } else {
              s.x = prevX + (box.cx - prevX) * t;
              s.y = prevY + (box.cy - prevY) * t + (i === 1 ? -3.5 : 2.5);
              s.vx = (box.cx - prevX) * 0.45;
              s.vy = i === 1 ? -22 : 18;
            }
            s.r = radii[i]!;
            s.k = stiffness[i]!;
          }
        }

        wakeLoopRef.current();
      },

      rippleAt(x, y, amp = 0.55) {
        const idx = ripCursorRef.current % MAX_RIPS;
        ripCursorRef.current = idx + 1;
        const rip = ripsRef.current[idx]!;
        rip.active = true;
        rip.x = x;
        rip.y = y;
        rip.age = 0;
        rip.amp = clamp(amp, 0.1, 1.1);
        wakeLoopRef.current();
      },
    }),
    [],
  );

  return (
    <canvas ref={canvasRef} aria-hidden="true" data-waterline-canvas="true" className={className} />
  );
});
