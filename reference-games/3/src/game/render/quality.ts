export type Tier = "low" | "medium" | "high";

export interface Quality {
  tier: Tier;
  /** internal resolution relative to CSS pixels */
  scale: number;
  minScale: number;
  msaa: number;
  shadow: number;
  ao: number;
  fogSteps: number;
  fogScale: number;
  dofTaps: number;
  foliage: number;
  swarm: number;
  texture: number;
  giRays: number;
  lamps: number;
}

export const TIERS: Record<Tier, Quality> = {
  low: { tier: "low", scale: 0.8, minScale: 0.42, msaa: 0, shadow: 1024, ao: 0, fogSteps: 12, fogScale: 0.25, dofTaps: 22, foliage: 0.35, swarm: 32, texture: 512, giRays: 20, lamps: 3 },
  medium: { tier: "medium", scale: 1, minScale: 0.5, msaa: 2, shadow: 1536, ao: 8, fogSteps: 20, fogScale: 0.4, dofTaps: 36, foliage: 0.65, swarm: 48, texture: 1024, giRays: 28, lamps: 4 },
  high: { tier: "high", scale: 1.25, minScale: 0.55, msaa: 4, shadow: 2048, ao: 12, fogSteps: 30, fogScale: 0.5, dofTaps: 56, foliage: 1, swarm: 64, texture: 1024, giRays: 36, lamps: 5 },
};

export function pickTier(gl: WebGL2RenderingContext | WebGLRenderingContext, touch: boolean): Tier {
  const q = new URLSearchParams(location.search).get("q") as Tier | null;
  if (q && q in TIERS) return q;
  let name = "";
  try {
    const e = gl.getExtension("WEBGL_debug_renderer_info");
    if (e) name = String(gl.getParameter(e.UNMASKED_RENDERER_WEBGL));
  } catch {
    /* privacy mode */
  }
  if (/swiftshader|llvmpipe|software|basic render/i.test(name)) return "low";
  if (touch) return /apple gpu|adreno \(tm\) (7|8)/i.test(name) ? "medium" : "low";
  if (/intel|iris|uhd/i.test(name) && !/arc/i.test(name)) return "medium";
  return "high";
}
