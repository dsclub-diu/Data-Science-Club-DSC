/**
 * Three.js hero engine, ported from reference/hero.html.
 *
 * Sequence (t = seconds since start):
 *   0.2–2.8   particles assemble into the club logo
 *   2.75–4.45 crisp logo texture crossfades in over the particles, then out
 *   4.4–7.2   logo shatters and re-forms as the mural brain + circuit lines
 *   ≥6.5      page scroll (through the hero section) dissolves the brain and
 *             regroups the particles into "IN DATA we trust"; scrolling up reverses it
 *   handoff   once the artwork is fully formed, the fixed site watermark (same image,
 *             same size, same centre) takes over and the canvas hides; further scroll
 *             shrinks/fades the watermark to its faint resting state. Scrolling back
 *             reverses: watermark grows back to full, then the canvas resumes.
 *
 * Changes from the reference, all non-visual:
 *   - real page scroll drives the story (no wheel/touch/key "virtual" scroll)
 *   - assets are files in /public/brand; dark-mode "lifted" images are precomputed
 *   - theme comes from next-themes via setTheme()
 *   - pauses rendering while the hero is off-screen; full dispose() on unmount
 */
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { HERO_ASSETS } from "./assets";
import { FRAGMENT_SHADER, VERTEX_SHADER } from "./shaders";

export type HeroUiState = { ready: boolean; hint: boolean };

export type HeroEngineOptions = {
  /** A fresh canvas owned by this engine instance (never reused across mounts). */
  canvas: HTMLCanvasElement;
  /** The tall hero section; its scroll position drives the dissolve. */
  scrollRoot: HTMLElement;
  dark: boolean;
  reduceMotion: boolean;
  mobile: boolean;
  /** performance.now() when the loader appeared (it stays up at least 1.3s). */
  loaderStart: number;
  onProgress: (p: number) => void;
  /** Scene is rendering the settled logo; the loader can fade out. */
  onStart: () => void;
  onUi: (state: HeroUiState) => void;
  /**
   * Called (on change) with the watermark handoff state. While `handedOff` the
   * canvas is hidden and the site watermark shows the artwork; `t` is 0 at full
   * hero size/opacity and 1 at the resting watermark state.
   */
  onHandoff: (state: HeroHandoffState) => void;
  onError: (err: unknown) => void;
};

export type HeroHandoffState = {
  handedOff: boolean;
  /** 0 = hero artwork (full opacity), 1 = resting watermark. */
  t: number;
  /** Like t but for size; stays 0 with reduced motion (fade only, no shrink). */
  sizeT: number;
};

export type HeroEngine = {
  setTheme: (dark: boolean) => void;
  replay: () => void;
  /** Page scroll offset (px) at which the end artwork is fully formed. */
  endScrollOffset: () => number;
  dispose: () => void;
};

/** Scroll distance (in viewport heights) over which the story plays. */
export const SCROLL_SPAN_VH = 0.42;
/** Further scroll (in viewport heights) over which the artwork settles into the watermark. */
export const FADE_SPAN_VH = 0.336;
/** Intro (loader -> logo -> brain) length in seconds; the scroll story starts after it. */
const INTRO_END = 6.5;
/** Fraction of the remaining distance the smoothed scroll covers per 60 fps frame. */
const SCROLL_FOLLOW = 0.12;

type Sampled = { w: number; h: number; n: number; px: Float32Array; order: Uint32Array };
type BrainPoint = { p: number[]; c: number[]; h: number; side: number };
type Attrs = {
  pos: Float32Array;
  tgt: Float32Array;
  info: Float32Array;
  size: Float32Array;
  tone: Float32Array;
  col: Float32Array;
};

/** Throws if the renderer can't be created (e.g. no WebGL context for this canvas). */
export function createHeroEngine(o: HeroEngineOptions): HeroEngine {
  THREE.ColorManagement.enabled = false;
  const { canvas, mobile } = o;
  // Size to the canvas host, not window.inner*: innerWidth includes the scrollbar,
  // and the end artwork must line up exactly with the fixed watermark.
  const host = canvas.parentElement;
  const vw = () => host?.clientWidth || innerWidth;
  const vh = () => host?.clientHeight || innerHeight;
  const reduce = o.reduceMotion;
  let disposed = false;
  let dark = o.dark;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5)); // capped for every device
  renderer.setSize(vw(), vh(), false);
  renderer.setClearColor(0x07080c, 1);

  const scene = new THREE.Scene();
  const FOV = 40,
    CAMZ = 6,
    camera = new THREE.PerspectiveCamera(FOV, vw() / vh(), 0.1, 100);
  camera.position.set(0, 0, CAMZ);
  const visH = (d = CAMZ) => 2 * d * Math.tan(THREE.MathUtils.degToRad(FOV / 2));
  const visW = (d = CAMZ) => visH(d) * camera.aspect;
  const rnd = Math.random;
  const hash = (a: number, b: number, c: number) => {
    const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
    return s - Math.floor(s);
  };
  function unit() {
    let x, y, z, d;
    do {
      x = rnd() * 2 - 1;
      y = rnd() * 2 - 1;
      z = rnd() * 2 - 1;
      d = x * x + y * y + z * z;
    } while (d > 1 || d < 1e-4);
    d = Math.sqrt(d);
    return [x / d, y / d, z / d];
  }

  // ---------- brain: every pixel of the mural's mosaic brain ----------
  // bytes per pixel: x, y, r, g, b, depth (distance from the outline, for a gentle 3D dome)
  const PX = 2.4 / 253;
  const CELL = PX;
  function buildBrain(bin: Uint8Array): BrainPoint[] {
    const n = bin.length / 6,
      out: BrainPoint[] = [];
    for (let i = 0; i < n; i++) {
      const k = i * 6,
        x = bin[k],
        y = bin[k + 1],
        d = bin[k + 5] / 255;
      out.push({
        p: [(x - 122) * PX, -(y - 121) * PX + 0.05, d * 0.45 - 0.1],
        c: [bin[k + 2] / 255, bin[k + 3] / 255, bin[k + 4] / 255],
        h: hash(x, y, 7),
        side: x < 122 ? -1 : 1,
      });
    }
    return out;
  }

  // ---------- image targets: logo (intro) and "In data we trust" (end) ----------
  // Redrawn at 3x with smooth scaling so edges follow the real curves.
  const UP = 3;
  const loadImage = (src: string) =>
    new Promise<HTMLImageElement>((res, rej) => {
      const im = new Image();
      im.decoding = "async";
      im.onload = () => res(im);
      im.onerror = () => rej(new Error(`Failed to load ${src}`));
      im.src = src;
    });
  async function sampleImg(src: string): Promise<Sampled> {
    const im = await loadImage(src);
    const w = im.width * UP,
      h = im.height * UP,
      c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const g = c.getContext("2d")!;
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = "high";
    g.drawImage(im, 0, 0, w, h);
    const d = g.getImageData(0, 0, w, h).data,
      list: number[] = [];
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const k = (y * w + x) * 4,
          r = d[k] / 255,
          gg = d[k + 1] / 255,
          b = d[k + 2] / 255,
          mx = Math.max(r, gg, b),
          mn = Math.min(r, gg, b);
        if ((mx - mn) / (mx + 1e-6) > 0.3 || mx < 0.62) list.push(x, y, d[k], d[k + 1], d[k + 2]);
      }
    const n = list.length / 5,
      px = Float32Array.from(list),
      order = new Uint32Array(n);
    for (let i = 0; i < n; i++) order[i] = i;
    for (let i = n - 1; i > 0; i--) {
      const j = (rnd() * (i + 1)) | 0;
      const t = order[i];
      order[i] = order[j];
      order[j] = t;
    }
    return { w, h, n, px, order };
  }
  let LOGO: Sampled, END: Sampled;
  const imgFit = (img: Sampled, fw: number, fh: number) => Math.min((visW() * fw) / img.w, (visH() * fh) / img.h);
  function fillImg(img: Sampled, s: number, pos: Float32Array, col: Float32Array, count: number, offset: number) {
    for (let i = 0; i < count; i++) {
      const j = img.order[(i + offset) % img.n] * 5,
        px = img.px;
      pos[i * 3] = (px[j] + rnd() - img.w / 2) * s;
      pos[i * 3 + 1] = -(px[j + 1] + rnd() - img.h / 2) * s;
      pos[i * 3 + 2] = (rnd() - 0.5) * 0.01;
      col[i * 3] = px[j + 2] / 255;
      col[i * 3 + 1] = px[j + 3] / 255;
      col[i * 3 + 2] = px[j + 4] / 255;
    }
  }

  // ---------- circuit lines radiating from the brain, like the mural ----------
  type Seg = { p: number[][]; off: number; L: number };
  function traces(scale: number) {
    const segs: Seg[] = [],
      vw = (visW() / 2) * 0.97,
      vh = (visH() / 2) * 0.93,
      rx = 1.12 * scale,
      ry = 0.95 * scale,
      cy = 0.12 * scale,
      T = mobile ? 16 : 28;
    for (let i = 0; i < T; i++) {
      const vert = i < 6,
        side = i % 2 ? 1 : -1;
      let p: number[][];
      if (vert) {
        const x0 = (rnd() * 1.4 - 0.7) * rx,
          y0 = cy + ry * Math.sqrt(Math.max(0, 1 - (x0 / rx) ** 2)) * 0.92,
          L1 = 0.15 + rnd() * 0.3,
          j = 0.12 + rnd() * 0.25;
        p = [
          [x0, y0],
          [x0, y0 + L1],
          [x0 + side * j, y0 + L1 + j],
          [x0 + side * j, Math.min(vh, y0 + L1 + j + 0.3 + rnd() * 1.2)],
        ];
      } else {
        const y0 = cy + (rnd() * 1.6 - 0.95) * ry,
          x0 = side * rx * Math.sqrt(Math.max(0, 1 - ((y0 - cy) / ry) ** 2)) * 0.9;
        const L1 = 0.12 + rnd() * 0.5,
          j = (rnd() * 0.35 + 0.08) * (rnd() < 0.5 ? -1 : 1),
          L2 = 0.3 + rnd() * 2.4;
        p = [
          [x0, y0],
          [x0 + side * L1, y0],
          [x0 + side * (L1 + Math.abs(j)), y0 + j],
          [side * Math.min(vw, Math.abs(x0) + L1 + Math.abs(j) + L2), y0 + j],
        ];
      }
      segs.push({ p, off: rnd(), L: 0 });
    }
    segs.forEach((s) => {
      let L = 0;
      for (let k = 1; k < s.p.length; k++) L += Math.hypot(s.p[k][0] - s.p[k - 1][0], s.p[k][1] - s.p[k - 1][1]);
      s.L = L;
    });
    const total = segs.reduce((a, s) => a + s.L, 0);
    return {
      sample(): number[] {
        let r = rnd() * total,
          s = segs[0];
        for (const q of segs) {
          if (r < q.L) {
            s = q;
            break;
          }
          r -= q.L;
        }
        if (rnd() < 0.14) {
          const e = s.p[s.p.length - 1],
            a = rnd() * Math.PI * 2;
          return [e[0] + Math.cos(a) * 0.05, e[1] + Math.sin(a) * 0.05, 1, s.off];
        }
        let d = rnd() * s.L,
          acc = 0;
        for (let k = 1; k < s.p.length; k++) {
          const a = s.p[k - 1],
            b = s.p[k],
            l = Math.hypot(b[0] - a[0], b[1] - a[1]);
          if (d <= l) {
            const u = d / l;
            return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, (acc + d) / s.L, s.off];
          }
          d -= l;
          acc += l;
        }
        const e = s.p[s.p.length - 1];
        return [e[0], e[1], 1, s.off];
      },
    };
  }

  // ---------- materials ----------
  const U = {
    uTime: { value: 0 },
    uAssemble: { value: 0 },
    uShatter: { value: 0 },
    uSplit: { value: 0 },
    uScale: { value: 1 },
    uPx: { value: 1 },
    uVisW: { value: 1 },
    uRot: { value: new THREE.Matrix3() },
    uSweep: { value: -99 },
    uCell: { value: CELL },
    uMono: { value: 0 },
    uEnd: { value: 0 },
    uLogoPx: { value: 0.01 },
    uEndPx: { value: 0.01 },
    uLogoKO: { value: 1.5 },
    uLogoKG: { value: 1.1 },
    uEndKO: { value: 1.5 },
    uEndKG: { value: 1.1 },
    uLogoFade: { value: 0 },
    uEndFade: { value: 0 },
    uDark: { value: 1 },
  };
  // Spread shares the same uniform objects between both materials (intended).
  const matOpaque = new THREE.ShaderMaterial({
    uniforms: { ...U, uOpaque: { value: 1 } },
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
  });
  const matGlow = new THREE.ShaderMaterial({
    uniforms: { ...U, uOpaque: { value: 0 } },
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const geoA = new THREE.BufferGeometry(),
    geoB = new THREE.BufferGeometry();
  const cubes = new THREE.Points(geoA, matOpaque),
    glow = new THREE.Points(geoB, matGlow);
  cubes.frustumCulled = glow.frustumCulled = false;
  glow.renderOrder = 2;
  scene.add(cubes, glow);

  // Sharp versions of the logo and the artwork, crossfaded in once the particles settle.
  const textures: THREE.Texture[] = [];
  const mkTex = (src: HTMLImageElement) => {
    const t = new THREE.Texture(src);
    t.colorSpace = THREE.NoColorSpace;
    t.anisotropy = 8;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.needsUpdate = true;
    textures.push(t);
    return t;
  };
  type Plane = {
    m: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
    light?: THREE.Texture;
    dark?: THREE.Texture;
    ready: Promise<void>;
  };
  function texPlane(lightSrc: string, darkSrc: string): Plane {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthTest: false, depthWrite: false }),
    );
    m.renderOrder = 3;
    m.visible = false;
    scene.add(m);
    const pl: Plane = { m, ready: Promise.resolve() };
    pl.ready = Promise.all([loadImage(lightSrc), loadImage(darkSrc)]).then(([l, d]) => {
      pl.light = mkTex(l);
      pl.dark = mkTex(d);
    });
    return pl;
  }
  const logoPlane = texPlane(HERO_ASSETS.logo, HERO_ASSETS.logoDark);
  const endPlane = texPlane(HERO_ASSETS.end, HERO_ASSETS.endDark);

  // ---------- post: bloom ----------
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(vw(), vh()), mobile ? 0.3 : 0.38, 0.4, 0.88);
  composer.addPass(bloom);
  const clampPass = new ShaderPass({
    uniforms: { tDiffuse: { value: null } },
    vertexShader: `varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `uniform sampler2D tDiffuse;varying vec2 vUv;void main(){vec3 c=texture2D(tDiffuse,vUv).rgb;gl_FragColor=vec4(min(c,vec3(1.)),1.);}`,
  });
  composer.addPass(clampPass);

  function applyTheme() {
    U.uDark.value = dark ? 1 : 0;
    renderer.setClearColor(dark ? 0x07080c : 0xf5f6f8, 1);
    bloom.strength = dark ? (mobile ? 0.3 : 0.38) : 0;
    matGlow.blending = dark ? THREE.AdditiveBlending : THREE.NormalBlending;
    matGlow.needsUpdate = true;
    for (const pl of [logoPlane, endPlane])
      if (pl.light) {
        pl.m.material.map = (dark ? pl.dark : pl.light) ?? null;
        pl.m.material.needsUpdate = true;
      }
  }

  // ---------- particles ----------
  const uScale = () => Math.min((visH() * 0.78) / 2.4, (visW() * 0.86) / 2.6);
  // Fewer particles on phones/small screens.
  const NG = mobile ? 60000 : 150000;
  const attrs = (n: number): Attrs => ({
    pos: new Float32Array(n * 3),
    tgt: new Float32Array(n * 3),
    info: new Float32Array(n * 4),
    size: new Float32Array(n),
    tone: new Float32Array(n),
    col: new Float32Array(n * 3),
  });
  let imgOff = 0;
  function commit(g: THREE.BufferGeometry, a: Attrs, n: number) {
    g.setAttribute("position", new THREE.BufferAttribute(a.pos, 3));
    g.setAttribute("aTarget", new THREE.BufferAttribute(a.tgt, 3));
    g.setAttribute("aInfo", new THREE.BufferAttribute(a.info, 4));
    g.setAttribute("aSize", new THREE.BufferAttribute(a.size, 1));
    g.setAttribute("aTone", new THREE.BufferAttribute(a.tone, 1));
    g.setAttribute("aCol", new THREE.BufferAttribute(a.col, 3));
    const tp = new Float32Array(n * 3),
      tc = new Float32Array(n * 3),
      ep = new Float32Array(n * 3),
      ec = new Float32Array(n * 3);
    const ls = imgFit(LOGO, 0.84, 0.5),
      es = imgFit(END, 0.82, 0.62);
    logoPlane.m.scale.set(LOGO.w * ls, LOGO.h * ls, 1);
    endPlane.m.scale.set(END.w * es, END.h * es, 1);
    const cov = (img: Sampled, m: number) => Math.max(1.3, Math.sqrt(img.n / n) * m);
    U.uLogoPx.value = ls;
    U.uEndPx.value = es;
    if (n === NG) {
      U.uLogoKG.value = cov(LOGO, 2.6);
      U.uEndKG.value = cov(END, 2.6);
    } else {
      U.uLogoKO.value = cov(LOGO, 3.4);
      U.uEndKO.value = cov(END, 3.4);
    }
    fillImg(LOGO, ls, tp, tc, n, imgOff);
    fillImg(END, es, ep, ec, n, imgOff);
    imgOff += n;
    g.setAttribute("aText", new THREE.BufferAttribute(tp, 3));
    g.setAttribute("aTCol", new THREE.BufferAttribute(tc, 3));
    g.setAttribute("aEnd", new THREE.BufferAttribute(ep, 3));
    g.setAttribute("aECol", new THREE.BufferAttribute(ec, 3));
  }
  const startPos = (a: Attrs, i: number) => {
    const [dx, dy, dz] = unit(),
      R = 7 + rnd() * 9;
    a.pos.set([dx * R, dy * R * 0.7, dz * R * 0.6 - 3], i * 3);
  };
  let brain: BrainPoint[] = [];
  function build() {
    geoA.dispose(); // free the previous GPU buffers on rebuild
    geoB.dispose();
    imgOff = 0;
    const sc = uScale(),
      tr = traces(sc);
    // opaque layer: one point per brain pixel
    const nA = brain.length,
      A = attrs(nA);
    brain.forEach((v, i) => {
      startPos(A, i);
      A.tgt.set(v.p, i * 3);
      A.info.set([0, rnd(), v.side, 0], i * 4);
      A.size[i] = 1.45;
      A.tone[i] = v.h;
      A.col.set(v.c, i * 3);
    });
    commit(geoA, A, nA);
    // glowing layer: sparkles on the brain, circuit lines, dust
    const B = attrs(NG);
    for (let i = 0; i < NG; i++) {
      startPos(B, i);
      const k = rnd(),
        r = rnd();
      if (k < 0.2) {
        const v = brain[(rnd() * nA) | 0];
        B.tgt.set([v.p[0], v.p[1], v.p[2] + 0.03 + rnd() * 0.08], i * 3);
        B.info.set([3, r, v.side, 0], i * 4);
        B.size[i] = 0.25 + rnd() * 0.2;
      } else if (k < 0.7) {
        const t = tr.sample();
        B.tgt.set([t[0], t[1], -0.3], i * 3);
        B.info.set([1, r, 0, t[2]], i * 4);
        B.size[i] = 0.28;
        B.tone[i] = t[3];
      } else {
        B.tgt.set([(rnd() - 0.5) * visW() * 1.3, (rnd() - 0.5) * visH() * 1.3, -1 - rnd() * 4], i * 3);
        B.info.set([2, r, 0, 0], i * 4);
        B.size[i] = 0.18 + rnd() * 0.2;
      }
    }
    commit(geoB, B, NG);
  }

  function resize() {
    camera.aspect = vw() / vh();
    camera.updateProjectionMatrix();
    renderer.setSize(vw(), vh(), false);
    composer.setSize(vw(), vh());
    U.uScale.value = uScale();
    U.uVisW.value = visW();
    U.uPx.value = (vh() * renderer.getPixelRatio()) / (2 * Math.tan(THREE.MathUtils.degToRad(FOV / 2)));
  }
  let lastW = vw(),
    lastH = vh(),
    rt: ReturnType<typeof setTimeout> | undefined;
  let built = false;
  const onResize = () => {
    resize();
    clearTimeout(rt);
    rt = setTimeout(() => {
      if (built && (Math.abs(vw() - lastW) > 80 || Math.abs(vh() - lastH) > 200)) {
        lastW = vw();
        lastH = vh();
        build();
      }
    }, 300);
  };
  addEventListener("resize", onResize);

  // ---------- timeline, scroll, pointer ----------
  let t0 = performance.now(),
    mx = 0,
    my = 0,
    smx = 0,
    smy = 0,
    // Smoothed scroll position (viewports past the hero top). It is the ONLY eased
    // value; everything else is derived from it with the same functions in both
    // directions, so scrolling up replays the same frames backwards.
    ps = 0,
    split = 0,
    wmT = 0, // watermark settle progress (0 = hero artwork, 1 = resting watermark)
    handedOff = false;
  const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
  const onPointer = (e: PointerEvent) => {
    mx = (e.clientX / innerWidth) * 2 - 1;
    my = (e.clientY / innerHeight) * 2 - 1;
  };
  addEventListener("pointermove", onPointer, { passive: true });

  /** Scroll past the hero's top, in viewport heights. */
  const scrolledVh = () => -o.scrollRoot.getBoundingClientRect().top / innerHeight;


  const sm = (a: number, b: number, x: number) => {
    x = clamp01((x - a) / (b - a));
    return x * x * (3 - 2 * x);
  };
  const rot = new THREE.Matrix4(),
    eu = new THREE.Euler();
  let lastNow = performance.now();
  let raf = 0;
  // The loop stops while the tab is hidden and once the artwork has fully settled
  // into the watermark (the canvas is hidden then); scrolling or returning resumes it.
  let started = false,
    paused = false;
  const resume = () => {
    if (!started || !paused || disposed || document.hidden) return;
    paused = false;
    lastNow = performance.now();
    raf = requestAnimationFrame(frame);
  };
  const pause = () => {
    cancelAnimationFrame(raf);
    paused = true;
  };
  const onVisibility = () => (document.hidden ? started && pause() : resume());
  document.addEventListener("visibilitychange", onVisibility);
  addEventListener("scroll", resume, { passive: true });
  let ui: HeroUiState = { ready: false, hint: false };
  let sent: HeroHandoffState = { handedOff: false, t: -1, sizeT: -1 };
  function emitHandoff() {
    const t = Math.round(wmT * 1e4) / 1e4,
      sizeT = reduce ? 0 : t;
    if (handedOff === sent.handedOff && t === sent.t && sizeT === sent.sizeT) return;
    sent = { handedOff, t, sizeT };
    canvas.style.visibility = handedOff ? "hidden" : "visible";
    o.onHandoff(sent);
  }
  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.25, (now - lastNow) / 1000);
    lastNow = now;
    const k2 = 1 - Math.exp(-dt * 2.5); // pointer parallax smoothing only
    const T = now / 1000,
      t = reduce ? 99 : (now - t0) / 1000;
    U.uTime.value = T;
    U.uAssemble.value = clamp01((t - 0.2) / 2.6);
    U.uShatter.value = clamp01((t - 4.4) / 2.8);
    U.uSweep.value = t > 2.6 && t < 4.6 ? THREE.MathUtils.lerp(-visW() / 2, visW() / 2, (t - 2.6) / 2) : -99;
    // One scalar eases toward the scroll target (frame-rate independent, same
    // rule up and down); every stage below is a pure function of it, with no
    // latches. Only the intro runs on time; until it ends the target is 0.
    const sv = t < INTRO_END ? 0 : scrolledVh();
    ps += (sv - ps) * (1 - Math.pow(1 - SCROLL_FOLLOW, dt * 60));
    if (Math.abs(sv - ps) < 1e-4) ps = sv;
    // Stage 1 (brain -> "IN DATA we trust"): linear here; its sub-stages are
    // smoothstepped below (uSplit, uEnd, end-art fade). Stage 2 (artwork ->
    // watermark): smoothstep.
    split = clamp01(ps / SCROLL_SPAN_VH);
    wmT = sm(0, 1, (ps - SCROLL_SPAN_VH) / FADE_SPAN_VH);
    // At split = 1 the crisp end artwork is fully shown (ef = 1), identical to the
    // watermark at wmT = 0, so the swap is invisible in both directions.
    handedOff = split >= 1;
    o.scrollRoot.style.setProperty("--hero-hint", String(1 - sm(0, 0.05, split)));
    emitHandoff();
    smx += (mx - smx) * k2;
    smy += (my - smy) * k2;
    const mo = reduce ? 0 : 1;
    U.uSplit.value = sm(0, 0.5, split);
    U.uEnd.value = sm(0.38, 1, split);
    const lf = reduce ? 0 : sm(2.75, 3.25, t) * (1 - sm(4.2, 4.45, t)),
      ef = sm(0.86, 0.985, split);
    U.uLogoFade.value = lf;
    U.uEndFade.value = ef;
    logoPlane.m.material.opacity = lf;
    logoPlane.m.visible = lf > 0.001;
    endPlane.m.material.opacity = ef;
    endPlane.m.visible = ef > 0.001;
    eu.set((0.04 + smy * 0.12) * mo, (Math.sin(T * 0.22) * 0.22 + smx * 0.3) * mo, 0);
    rot.makeRotationFromEuler(eu);
    U.uRot.value.setFromMatrix4(rot);
    // Intro-only (time): the controls appear once. Past the handoff the whole
    // stage is hidden, so no scroll-dependent fade is needed here.
    const ready = t > INTRO_END + 0.3,
      hint = ready && split < 0.05;
    if (ready !== ui.ready || hint !== ui.hint) {
      ui = { ready, hint };
      o.onUi(ui);
    }
    // Nothing to draw while hidden behind the watermark handoff or off-screen.
    if (!handedOff) composer.render();
    // Fully settled into the watermark and not moving: nothing left to animate.
    else if (wmT >= 1 && ps === sv) pause();
  }

  // ---------- load, then start exactly where the loader is: the settled, sharp logo ----------
  o.onProgress(0.55);
  Promise.all([
    sampleImg(HERO_ASSETS.logoSample),
    sampleImg(HERO_ASSETS.endSample),
    fetch(HERO_ASSETS.brain).then((r) => {
      if (!r.ok) throw new Error(`Failed to load ${HERO_ASSETS.brain}`);
      return r.arrayBuffer();
    }),
    logoPlane.ready,
    endPlane.ready,
  ])
    .then(([logo, end, brainBuf]) => {
      if (disposed) return;
      LOGO = logo;
      END = end;
      brain = buildBrain(new Uint8Array(brainBuf));
      o.onProgress(0.85);
      const wait = Math.max(0, 1300 - (performance.now() - o.loaderStart));
      setTimeout(() => {
        if (disposed) return;
        resize();
        build();
        built = true;
        applyTheme();
        o.onProgress(1);
        // Loaded already scrolled into the page (reload / back navigation): skip the
        // intro so the frame matches the scroll position straight away.
        const skipIntro = scrolledVh() > 0.01;
        ps = skipIntro ? scrolledVh() : 0; // start at the scroll position, don't ease in over content
        t0 = performance.now() - (reduce ? 0 : skipIntro ? INTRO_END * 1000 + 500 : 3300);
        lastNow = performance.now();
        raf = requestAnimationFrame(frame);
        started = true;
        requestAnimationFrame(() => requestAnimationFrame(() => !disposed && o.onStart()));
      }, wait);
    })
    .catch((err) => !disposed && o.onError(err));

  return {
    setTheme(next) {
      dark = next;
      applyTheme();
    },
    replay() {
      t0 = performance.now();
    },
    endScrollOffset: () => innerHeight * SCROLL_SPAN_VH,
    dispose() {
      disposed = true;
      cancelAnimationFrame(raf);
      clearTimeout(rt);
      removeEventListener("resize", onResize);
      removeEventListener("pointermove", onPointer);
      removeEventListener("scroll", resume);
      document.removeEventListener("visibilitychange", onVisibility);
      geoA.dispose();
      geoB.dispose();
      matOpaque.dispose();
      matGlow.dispose();
      for (const pl of [logoPlane, endPlane]) {
        pl.m.geometry.dispose();
        pl.m.material.dispose();
      }
      textures.forEach((t) => t.dispose());
      bloom.dispose();
      clampPass.dispose();
      composer.dispose();
      // No forceContextLoss(): the canvas is discarded with this instance and the
      // browser reclaims the context; forcing loss only produced "Context Lost" noise.
      renderer.dispose();
    },
  };
}
