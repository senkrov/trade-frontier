import * as THREE from 'three';
import {
  DYNAMIC_SHADOW_LAYER,
  FOLIAGE_SHADOW_LAYER,
  SHADOW_CASTER_LAYER,
  createQuackShadowDepthMaterial,
  type QuackSharedUniforms,
} from './quackShader';
import {
  buildGraphicsQualityProfile,
  probeWebGLHardware,
  type GraphicsQualityProfile,
  type HardwareCapabilitySnapshot,
} from './qualityController';

export { SHADOW_CASTER_LAYER, FOLIAGE_SHADOW_LAYER, DYNAMIC_SHADOW_LAYER };

/** Crisp mobile/desktop device-pixel-ratio cap for the native hi-res painterly path. */
export const MAX_RENDER_DPR = 2.5;
/** Default hardware MSAA sample count for HD mode. */
export const SCENE_MSAA_SAMPLES = 4;

const FULLSCREEN_VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/** Quarter-res threshold + 5-tap Dual-Kawase downsample extract pass for warm dusk/night lights. */
const BLOOM_EXTRACT_FRAGMENT_SHADER = /* glsl */ `
layout(location = 0) out vec4 outBloom;

uniform sampler2D tSource;
uniform vec2 uTexelSize;

varying vec2 vUv;

vec3 extractWarmGlow(vec3 s) {
  float luma = dot(s, vec3(0.299, 0.587, 0.114));
  float lumaGate = smoothstep(0.68, 0.87, luma);
  float warmGate = smoothstep(0.14, 0.28, s.r - s.b);
  float redGate  = smoothstep(0.75, 0.89, s.r);
  return s * (lumaGate * warmGate * redGate);
}

void main() {
  vec2 hp = uTexelSize * 0.75;
  vec3 c  = extractWarmGlow(texture(tSource, vUv).rgb) * 4.0;
  c += extractWarmGlow(texture(tSource, vUv + vec2(-hp.x, -hp.y)).rgb);
  c += extractWarmGlow(texture(tSource, vUv + vec2( hp.x, -hp.y)).rgb);
  c += extractWarmGlow(texture(tSource, vUv + vec2(-hp.x,  hp.y)).rgb);
  c += extractWarmGlow(texture(tSource, vUv + vec2( hp.x,  hp.y)).rgb);
  outBloom = vec4(c / 8.0, 1.0);
}
`;

/** Dual-Kawase downsample/upsample blur pass (1/16th to 1/64th screen pixel count — ultra fast!). */
const BLOOM_KAWASE_FRAGMENT_SHADER = /* glsl */ `
layout(location = 0) out vec4 outBloom;

uniform sampler2D tSource;
uniform vec2 uTexelSize;
uniform float uSpread;

varying vec2 vUv;

void main() {
  vec2 d = uTexelSize * uSpread;
  vec3 sum = texture(tSource, vUv + vec2(-d.x * 2.0, 0.0)).rgb;
  sum += texture(tSource, vUv + vec2(-d.x,  d.y)).rgb * 2.0;
  sum += texture(tSource, vUv + vec2( 0.0,  d.y * 2.0)).rgb;
  sum += texture(tSource, vUv + vec2( d.x,  d.y)).rgb * 2.0;
  sum += texture(tSource, vUv + vec2( d.x * 2.0, 0.0)).rgb;
  sum += texture(tSource, vUv + vec2( d.x, -d.y)).rgb * 2.0;
  sum += texture(tSource, vUv + vec2( 0.0, -d.y * 2.0)).rgb;
  sum += texture(tSource, vUv + vec2(-d.x, -d.y)).rgb * 2.0;
  outBloom = vec4(sum / 12.0, 1.0);
}
`;

/**
 * Lean final composite pass:
 * - Resolves MSAA scene target with a clean single-tap blit
 * - Blends silky Quarter-Res Dual-Kawase warm lantern/window halo (`HD` at Dusk/Night only)
 * - Clamps strictly within `[#121617, maxSceneCeil]`
 */
const COMPOSITE_FRAGMENT_SHADER = /* glsl */ `
layout(location = 0) out vec4 outFragColor;

uniform sampler2D tColor;
uniform sampler2D tBloom;
uniform float uEnableBloom;
uniform float uSoftGlowStrength;
uniform float uWarmGlow;

varying vec2 vUv;

void main() {
  vec3 voidColor = vec3(18.0 / 255.0, 22.0 / 255.0, 23.0 / 255.0); // #121617
  vec3 finalColor = texture(tColor, vUv).rgb;

  // Silky Quarter-Res Dual-Kawase Dusk & Night warm lantern/window halo (1 bilinear tap!)
  if (uEnableBloom > 0.5 && uSoftGlowStrength > 0.01 && uWarmGlow > 0.03) {
    vec3 bloom = texture(tBloom, vUv).rgb * vec3(1.0, 0.88, 0.68);
    float strength = uSoftGlowStrength * uWarmGlow * 0.68;
    finalColor += bloom * strength * (1.0 - clamp(finalColor * 0.62, vec3(0.0), vec3(0.85)));
  }

  vec3 maxSceneCeil = vec3(0.965, 0.960, 0.945);
  finalColor = clamp(finalColor, voidColor, maxSceneCeil);
  outFragColor = vec4(finalColor, 1.0);
}
`;

interface GpuTimerQueryExt {
  readonly TIME_ELAPSED_EXT: number;
  readonly GPU_DISJOINT_EXT: number;
}

export interface ShadowBlitContext {
  readonly gl: Pick<
    WebGL2RenderingContext,
    | 'READ_FRAMEBUFFER'
    | 'DRAW_FRAMEBUFFER'
    | 'DEPTH_BUFFER_BIT'
    | 'NEAREST'
    | 'SCISSOR_TEST'
    | 'NO_ERROR'
    | 'bindFramebuffer'
    | 'blitFramebuffer'
    | 'isEnabled'
    | 'enable'
    | 'disable'
    | 'getError'
  >;
  readonly bindFramebuffer?: (target: number, framebuffer: WebGLFramebuffer | null) => void;
  readonly srcFbo: WebGLFramebuffer | null | undefined;
  readonly dstFbo: WebGLFramebuffer | null | undefined;
  readonly srcWidth: number;
  readonly srcHeight: number;
  readonly dstWidth: number;
  readonly dstHeight: number;
  readonly verifyGlError: boolean;
}

export interface ShadowBlitResult {
  readonly blitted: boolean;
  readonly fallbackReason?: string;
}

/**
 * Drift-free shadow-map rasterization pacer:
 * - Immediate (`0ms` lag) on first frame, camera/light frustum motion (`forceRefresh`),
 *   explicit scene invalidation (`invalidate()`), context restore, or twilight re-entry.
 * - Stationary camera: paces shadow-map re-rasterization cleanly to `intervalSec`
 *   (`1/30s` = `30Hz` in `HD`, `1/24s` = `24Hz` in `Eco`), cutting 120Hz stationary
 *   `4096²` shadow fill-rate by `75%` with zero shadow sliding during pan/zoom.
 */
export class ShadowPassPacer {
  private invalidated = true;
  private wasActive = false;
  private accumSec = 0;
  private renderedCount = 0;

  public get totalRenderedPasses(): number {
    return this.renderedCount;
  }

  public invalidate(): void {
    this.invalidated = true;
  }

  public reset(): void {
    this.invalidated = true;
    this.wasActive = false;
    this.accumSec = 0;
  }

  public shouldRender(
    dtSeconds: number,
    intervalSec: number,
    forceRefresh: boolean,
    shadowsActive: boolean,
  ): boolean {
    if (!shadowsActive) {
      this.wasActive = false;
      return false;
    }

    const safeDt = Number.isFinite(dtSeconds) && dtSeconds > 0 ? dtSeconds : 0;
    this.accumSec += safeDt;

    if (forceRefresh || this.invalidated || !this.wasActive || !(intervalSec > 0)) {
      this.invalidated = false;
      this.wasActive = true;
      this.accumSec = 0;
      this.renderedCount += 1;
      return true;
    }

    // 1.5ms vsync jitter tolerance keeps 30Hz locked cleanly on 60Hz/120Hz displays
    if (this.accumSec + 0.0015 >= intervalSec) {
      this.wasActive = true;
      this.accumSec = Math.min(intervalSec * 0.5, Math.max(0, this.accumSec - intervalSec));
      this.renderedCount += 1;
      return true;
    }

    return false;
  }
}

/**
 * Safely copies cached static shadow depth (`srcFbo` -> `dstFbo`) via hardware WebGL2
 * `gl.blitFramebuffer(..., DEPTH_BUFFER_BIT, NEAREST)`, saving/restoring `SCISSOR_TEST`
 * and synchronizing both `READ_FRAMEBUFFER` (`null`) and `DRAW_FRAMEBUFFER` (`dstFbo`)
 * so Three.js `WebGLState` stays 100% consistent on ANGLE, Desktop & Android WebView.
 */
export function tryBlitWebGL2DepthFramebuffer(ctx: ShadowBlitContext): ShadowBlitResult {
  const { gl, srcFbo, dstFbo, srcWidth, srcHeight, dstWidth, dstHeight, verifyGlError } = ctx;
  if (typeof gl.blitFramebuffer !== 'function') {
    return { blitted: false, fallbackReason: 'no_blit_api' };
  }
  if (!srcFbo || !dstFbo || srcFbo === dstFbo) {
    return { blitted: false, fallbackReason: 'invalid_fbo' };
  }
  if (srcWidth <= 0 || srcHeight <= 0 || srcWidth !== dstWidth || srcHeight !== dstHeight) {
    return { blitted: false, fallbackReason: 'size_mismatch' };
  }

  const bindFbo = ctx.bindFramebuffer ?? ((t: number, fb: WebGLFramebuffer | null) => gl.bindFramebuffer(t, fb));
  const wasScissorEnabled = Boolean(gl.isEnabled(gl.SCISSOR_TEST));

  if (verifyGlError) {
    // Drain any unrelated prior GL errors once before verifying the initial hardware blit
    let guard = 0;
    while (guard < 8 && gl.getError() !== gl.NO_ERROR) {
      guard += 1;
    }
  }

  let ok = true;
  let fallbackReason: string | undefined;
  try {
    if (wasScissorEnabled) {
      gl.disable(gl.SCISSOR_TEST);
    }
    bindFbo(gl.READ_FRAMEBUFFER, srcFbo);
    bindFbo(gl.DRAW_FRAMEBUFFER, dstFbo);
    gl.blitFramebuffer(
      0,
      0,
      srcWidth,
      srcHeight,
      0,
      0,
      dstWidth,
      dstHeight,
      gl.DEPTH_BUFFER_BIT,
      gl.NEAREST,
    );
    if (verifyGlError) {
      const err = gl.getError();
      if (err !== gl.NO_ERROR) {
        ok = false;
        fallbackReason = `gl_error_${err}`;
      }
    }
  } catch {
    ok = false;
    fallbackReason = 'blit_exception';
  } finally {
    bindFbo(gl.READ_FRAMEBUFFER, null);
    bindFbo(gl.DRAW_FRAMEBUFFER, dstFbo);
    if (wasScissorEnabled) {
      gl.enable(gl.SCISSOR_TEST);
    }
  }

  return ok ? { blitted: true } : { blitted: false, fallbackReason };
}

/**
 * Adaptive Studio-HD / Eco Native Painterly WebGL2 Pipeline:
 * - Single clean `R8 + DEPTH_COMPONENT24` hardware `sampler2DShadow` target (`LOAD_OP_CLEAR` every shadow pass,
 *   zero dual-FBO `blitFramebuffer`, zero sampler-to-FBO feedback loops, 100% VBO wind parity)
 * - HD:  4096² 5-tap hardware PCF + RGBA8 4x MSAA + Quarter-Res Kawase Dusk/Night Bloom
 * - Eco: 2048² 1-tap hardware PCF + RGBA8 2x MSAA (DPR <= 1.75) + single-tap composite blit
 */
export class NativePainterlyPipeline {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly hardware: HardwareCapabilitySnapshot;
  public rtWidth = 1280;
  public rtHeight = 720;

  private readonly canvas: HTMLCanvasElement;
  private cssWidth = 1280;
  private cssHeight = 720;
  private rawDpr = 1;
  private effectiveDpr = 1;
  private profile: GraphicsQualityProfile;

  private sceneTarget: THREE.WebGLRenderTarget;
  private shadowTarget: THREE.WebGLRenderTarget;
  private bloomTargetA: THREE.WebGLRenderTarget | null = null;
  private bloomTargetB: THREE.WebGLRenderTarget | null = null;

  private readonly unifiedShadowDepthMaterial: THREE.ShaderMaterial;
  private readonly bloomExtractMaterial: THREE.ShaderMaterial;
  private readonly bloomKawaseMaterial: THREE.ShaderMaterial;
  private readonly compositeMaterial: THREE.ShaderMaterial;

  private readonly postScene: THREE.Scene;
  private readonly postCamera: THREE.OrthographicCamera;
  private readonly postQuad: THREE.Mesh;

  private readonly sharedUniforms: QuackSharedUniforms;
  private readonly tmpDrawSize = new THREE.Vector2();
  private readonly clearVoidColor = new THREE.Color().setRGB(
    18 / 255,
    22 / 255,
    23 / 255,
    THREE.LinearSRGBColorSpace,
  );

  private contextLost = false;
  private readonly onContextLostBound: (ev: Event) => void;
  private readonly onContextRestoredBound: () => void;

  // Non-blocking WebGL2 hardware GPU timer query ring (when supported by driver)
  private gpuTimerExt: GpuTimerQueryExt | null = null;
  private readonly pendingQueries: WebGLQuery[] = [];
  private lastGpuElapsedMs: number | null = null;
  private readonly shadowPacer = new ShadowPassPacer();

  constructor(canvas: HTMLCanvasElement, sharedUniforms: QuackSharedUniforms) {
    this.canvas = canvas;
    this.sharedUniforms = sharedUniforms;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      powerPreference: 'high-performance',
      stencil: false,
      depth: false,
    });
    this.renderer.autoClear = false;
    this.renderer.shadowMap.enabled = false;
    canvas.style.imageRendering = 'auto';

    this.hardware = probeWebGLHardware(this.renderer);
    this.profile = buildGraphicsQualityProfile('hd', 'hd', this.hardware, false);

    if (this.hardware.supportsGpuTimerQuery) {
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      this.gpuTimerExt = gl.getExtension('EXT_disjoint_timer_query_webgl2') as GpuTimerQueryExt | null;
    }

    this.unifiedShadowDepthMaterial = createQuackShadowDepthMaterial(sharedUniforms, true);

    this.shadowTarget = this.createShadowTarget(this.profile.shadowMapRes);
    this.sharedUniforms.uShadowMap.value = this.shadowTarget.depthTexture;
    this.sharedUniforms.uShadowEnabled.value = 1.0;
    this.sharedUniforms.uShadowMapRes.value = this.profile.shadowMapRes;
    this.sharedUniforms.uShadowQuality.value = this.profile.shadowHighQualityPcf ? 1.0 : 0.0;

    this.sceneTarget = this.createSceneTarget(
      this.rtWidth,
      this.rtHeight,
      this.profile.msaaSamples,
      this.profile.useHdrFloatBuffer,
    );

    this.bloomExtractMaterial = new THREE.ShaderMaterial({
      name: 'BloomExtractKawase',
      glslVersion: THREE.GLSL3,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tSource: { value: this.sceneTarget.texture },
        uTexelSize: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
      },
      vertexShader: FULLSCREEN_VERTEX_SHADER,
      fragmentShader: BLOOM_EXTRACT_FRAGMENT_SHADER,
    });

    this.bloomKawaseMaterial = new THREE.ShaderMaterial({
      name: 'BloomKawaseBlur',
      glslVersion: THREE.GLSL3,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tSource: { value: null },
        uTexelSize: { value: new THREE.Vector2(1 / 320, 1 / 180) },
        uSpread: { value: 1.0 },
      },
      vertexShader: FULLSCREEN_VERTEX_SHADER,
      fragmentShader: BLOOM_KAWASE_FRAGMENT_SHADER,
    });

    this.compositeMaterial = new THREE.ShaderMaterial({
      name: 'PainterlyComposite',
      glslVersion: THREE.GLSL3,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tColor: { value: this.sceneTarget.texture },
        tBloom: { value: null },
        uEnableBloom: { value: 0 },
        uSoftGlowStrength: { value: 0.72 },
        uWarmGlow: sharedUniforms.uWarmGlow,
      },
      vertexShader: FULLSCREEN_VERTEX_SHADER,
      fragmentShader: COMPOSITE_FRAGMENT_SHADER,
    });

    this.postScene = new THREE.Scene();
    this.postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const quadGeo = new THREE.PlaneGeometry(2, 2);
    this.postQuad = new THREE.Mesh(quadGeo, this.compositeMaterial);
    this.postQuad.frustumCulled = false;
    this.postScene.add(this.postQuad);

    this.syncAuxTargets();

    this.onContextLostBound = (ev: Event) => {
      ev.preventDefault();
      this.contextLost = true;
      this.pendingQueries.length = 0;
      this.lastGpuElapsedMs = null;
    };
    this.onContextRestoredBound = () => {
      this.handleContextRestored();
    };
    canvas.addEventListener('webglcontextlost', this.onContextLostBound, false);
    canvas.addEventListener('webglcontextrestored', this.onContextRestoredBound, false);
  }

  public get isContextLost(): boolean {
    return this.contextLost;
  }

  public get latestGpuElapsedMs(): number | null {
    return this.lastGpuElapsedMs;
  }

  public get pixelRatio(): number {
    return this.effectiveDpr;
  }

  public get activeProfile(): GraphicsQualityProfile {
    return this.profile;
  }

  public get isShadowBlitActive(): boolean {
    return false;
  }

  private handleContextRestored(): void {
    this.contextLost = false;
    try {
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      this.gpuTimerExt = this.hardware.supportsGpuTimerQuery
        ? (gl.getExtension('EXT_disjoint_timer_query_webgl2') as GpuTimerQueryExt | null)
        : null;
    } catch {
      this.gpuTimerExt = null;
    }

    this.sharedUniforms.uShadowMap.value = null;
    this.shadowTarget.dispose();
    this.sceneTarget.dispose();
    this.bloomTargetA?.dispose();
    this.bloomTargetB?.dispose();
    this.bloomTargetA = null;
    this.bloomTargetB = null;

    this.shadowTarget = this.createShadowTarget(this.profile.shadowMapRes);
    this.sharedUniforms.uShadowMap.value = this.shadowTarget.depthTexture;
    this.sceneTarget = this.createSceneTarget(
      this.rtWidth,
      this.rtHeight,
      this.profile.msaaSamples,
      this.profile.useHdrFloatBuffer,
    );
    this.compositeMaterial.uniforms.tColor!.value = this.sceneTarget.texture;
    this.bloomExtractMaterial.uniforms.tSource!.value = this.sceneTarget.texture;
    this.syncAuxTargets();
    this.shadowPacer.reset();
  }

  private createShadowTarget(res: number): THREE.WebGLRenderTarget {
    const shadowDepthTex = new THREE.DepthTexture(res, res, THREE.UnsignedIntType);
    shadowDepthTex.compareFunction = THREE.LessEqualCompare;
    shadowDepthTex.minFilter = THREE.LinearFilter;
    shadowDepthTex.magFilter = THREE.LinearFilter;
    shadowDepthTex.wrapS = THREE.ClampToEdgeWrapping;
    shadowDepthTex.wrapT = THREE.ClampToEdgeWrapping;
    shadowDepthTex.generateMipmaps = false;

    const rt = new THREE.WebGLRenderTarget(res, res, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      format: THREE.RedFormat,
      type: THREE.UnsignedByteType,
      depthBuffer: true,
      stencilBuffer: false,
      depthTexture: shadowDepthTex,
    });
    rt.texture.generateMipmaps = false;
    return rt;
  }

  private createSceneTarget(
    width: number,
    height: number,
    desiredSamples: number,
    useHdrFloat: boolean,
  ): THREE.WebGLRenderTarget {
    const maxS = this.renderer.capabilities.maxSamples || 0;
    const samples = Math.max(0, Math.min(desiredSamples, maxS));
    const rt = new THREE.WebGLRenderTarget(width, height, {
      samples,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      type: useHdrFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
      depthBuffer: true,
      stencilBuffer: false,
    });
    rt.texture.name = 'PainterlyScene_MSAA';
    rt.texture.wrapS = THREE.ClampToEdgeWrapping;
    rt.texture.wrapT = THREE.ClampToEdgeWrapping;
    rt.texture.generateMipmaps = false;
    return rt;
  }

  private syncAuxTargets(): void {
    const qW = Math.max(64, Math.round(this.rtWidth * 0.25));
    const qH = Math.max(64, Math.round(this.rtHeight * 0.25));
    const eW = Math.max(32, Math.round(this.rtWidth * 0.125));
    const eH = Math.max(32, Math.round(this.rtHeight * 0.125));

    if (this.profile.enableKawaseBloom) {
      const bType = this.profile.useHdrFloatBuffer ? THREE.HalfFloatType : THREE.UnsignedByteType;
      if (!this.bloomTargetA || this.bloomTargetA.texture.type !== bType) {
        this.bloomTargetA?.dispose();
        this.bloomTargetA = new THREE.WebGLRenderTarget(qW, qH, {
          minFilter: THREE.LinearFilter,
          magFilter: THREE.LinearFilter,
          type: bType,
          depthBuffer: false,
          stencilBuffer: false,
        });
        this.bloomTargetA.texture.generateMipmaps = false;
      } else if (this.bloomTargetA.width !== qW || this.bloomTargetA.height !== qH) {
        this.bloomTargetA.setSize(qW, qH);
      }

      if (!this.bloomTargetB || this.bloomTargetB.texture.type !== bType) {
        this.bloomTargetB?.dispose();
        this.bloomTargetB = new THREE.WebGLRenderTarget(eW, eH, {
          minFilter: THREE.LinearFilter,
          magFilter: THREE.LinearFilter,
          type: bType,
          depthBuffer: false,
          stencilBuffer: false,
        });
        this.bloomTargetB.texture.generateMipmaps = false;
      } else if (this.bloomTargetB.width !== eW || this.bloomTargetB.height !== eH) {
        this.bloomTargetB.setSize(eW, eH);
      }

      this.compositeMaterial.uniforms.tBloom!.value = this.bloomTargetA.texture;
      this.compositeMaterial.uniforms.uEnableBloom!.value = 1.0;
    } else {
      this.compositeMaterial.uniforms.uEnableBloom!.value = 0.0;
      this.compositeMaterial.uniforms.tBloom!.value = null;
      this.bloomKawaseMaterial.uniforms.tSource!.value = null;
      if (this.bloomTargetA) {
        this.bloomTargetA.dispose();
        this.bloomTargetA = null;
      }
      if (this.bloomTargetB) {
        this.bloomTargetB.dispose();
        this.bloomTargetB = null;
      }
    }
  }

  public applyQualityProfile(next: GraphicsQualityProfile): void {
    const prev = this.profile;
    this.profile = next;

    // 1. Rebuild unified shadow target if resolution changed (2048 <-> 4096)
    if (next.shadowMapRes !== prev.shadowMapRes) {
      this.sharedUniforms.uShadowMap.value = null;
      this.shadowTarget.dispose();
      this.shadowTarget = this.createShadowTarget(next.shadowMapRes);
      this.sharedUniforms.uShadowMap.value = this.shadowTarget.depthTexture;
      this.sharedUniforms.uShadowMapRes.value = next.shadowMapRes;
    }
    this.sharedUniforms.uShadowQuality.value = next.shadowHighQualityPcf ? 1.0 : 0.0;

    // 2. Rebuild scene MSAA target if sample count or format changed
    if (
      next.msaaSamples !== prev.msaaSamples ||
      next.useHdrFloatBuffer !== prev.useHdrFloatBuffer
    ) {
      this.sceneTarget.dispose();
      this.sceneTarget = this.createSceneTarget(
        this.rtWidth,
        this.rtHeight,
        next.msaaSamples,
        next.useHdrFloatBuffer,
      );
      this.compositeMaterial.uniforms.tColor!.value = this.sceneTarget.texture;
      this.bloomExtractMaterial.uniforms.tSource!.value = this.sceneTarget.texture;
    }

    // 3. Re-evaluate DPR & render-target dimensions cleanly with zero reload
    this.resize(this.cssWidth, this.cssHeight, this.rawDpr, true);
    this.syncAuxTargets();
    this.shadowPacer.invalidate();
  }

  public invalidateShadows(): void {
    this.shadowPacer.invalidate();
  }

  public resize(cssWidth: number, cssHeight: number, dpr = 1, forceSync = false): void {
    this.cssWidth = Math.max(1, Math.floor(cssWidth));
    this.cssHeight = Math.max(1, Math.floor(cssHeight));
    this.rawDpr = Math.max(0.75, dpr);

    const ssaaBoost = this.rawDpr <= 1.15 ? this.profile.desktopSsaaScale : 1.0;
    const heightCapDpr = this.profile.maxBufferHeight / this.cssHeight;
    const desiredDpr = Math.max(
      0.5,
      Math.min(this.profile.maxDpr, this.rawDpr * ssaaBoost, heightCapDpr),
    );
    this.effectiveDpr = desiredDpr;

    this.renderer.setPixelRatio(this.effectiveDpr);
    this.renderer.setSize(this.cssWidth, this.cssHeight, false);

    this.renderer.getDrawingBufferSize(this.tmpDrawSize);
    let nextW = Math.max(240, this.tmpDrawSize.x);
    let nextH = Math.max(240, this.tmpDrawSize.y);
    if (nextH > this.profile.maxBufferHeight) {
      const scale = this.profile.maxBufferHeight / nextH;
      nextH = this.profile.maxBufferHeight;
      nextW = Math.max(240, Math.round(nextW * scale));
    }

    if (!forceSync && nextW === this.rtWidth && nextH === this.rtHeight) return;

    this.rtWidth = nextW;
    this.rtHeight = nextH;
    this.sceneTarget.setSize(nextW, nextH);
    (this.bloomExtractMaterial.uniforms.uTexelSize!.value as THREE.Vector2).set(1 / nextW, 1 / nextH);
    this.syncAuxTargets();
  }

  private pollGpuTimerQueries(gl: WebGL2RenderingContext): void {
    if (!this.gpuTimerExt || this.pendingQueries.length === 0) return;
    const disjoint = Boolean(gl.getParameter(this.gpuTimerExt.GPU_DISJOINT_EXT));
    if (disjoint) {
      while (this.pendingQueries.length > 0) {
        gl.deleteQuery(this.pendingQueries.shift()!);
      }
      return;
    }
    while (this.pendingQueries.length > 0) {
      const q = this.pendingQueries[0]!;
      const ready = Boolean(gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE));
      if (!ready) break;
      this.pendingQueries.shift();
      const elapsedNs = Number(gl.getQueryParameter(q, gl.QUERY_RESULT));
      gl.deleteQuery(q);
      if (Number.isFinite(elapsedNs) && elapsedNs > 0) {
        this.lastGpuElapsedMs = elapsedNs / 1e6;
      }
    }
  }

  /**
   * Unbinds `shadowTarget.depthTexture` from hardware sampler units (`TEXTURE0..5`) via
   * Three.js's state tracker *after* `setRenderTarget(shadowTarget)` (including Frame-1 FBO setup)
   * and *before* `clear` + `render`, eliminating 100% of WebGL2 FBO-to-sampler feedback loops.
   */
  private unbindShadowSamplerUnits(gl: WebGL2RenderingContext): void {
    const stateApi = this.renderer.state as unknown as {
      bindTexture?: (webglType: number, webglTexture: WebGLTexture | null, webglSlot?: number) => void;
    };
    if (typeof stateApi.bindTexture === 'function') {
      for (let slot = 0; slot < 6; slot += 1) {
        stateApi.bindTexture(gl.TEXTURE_2D, null, gl.TEXTURE0 + slot);
      }
    }
  }

  public render(
    scene: THREE.Scene,
    mainCamera: THREE.OrthographicCamera,
    shadowCamera: THREE.OrthographicCamera,
    dtSeconds = 0.016,
    forceShadowRefresh = false,
  ): void {
    if (this.contextLost) return;

    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (typeof gl.isContextLost === 'function' && gl.isContextLost()) {
      this.contextLost = true;
      return;
    }

    this.pollGpuTimerQueries(gl);

    let activeQuery: WebGLQuery | null = null;
    if (this.gpuTimerExt && this.pendingQueries.length < 4) {
      const q = gl.createQuery();
      if (q) {
        try {
          gl.beginQuery(this.gpuTimerExt.TIME_ELAPSED_EXT, q);
          activeQuery = q;
        } catch {
          gl.deleteQuery(q);
          activeQuery = null;
        }
      }
    }

    // Pass 1: Single Clean `LOAD_OP_CLEAR` Unified Shadow Pass
    // Immediate (`0ms`) on camera/sun motion or scene invalidation; paced to 30Hz (HD) / 24Hz (Eco) when stationary.
    const shadowsActive = this.sharedUniforms.uShadowStrength.value > 0.001;
    if (
      this.shadowPacer.shouldRender(
        dtSeconds,
        this.profile.shadowUpdateIntervalSec,
        forceShadowRefresh,
        shadowsActive,
      )
    ) {
      const prevOverride = scene.overrideMaterial;
      const prevShadowMask = shadowCamera.layers.mask;

      shadowCamera.layers.mask =
        (1 << SHADOW_CASTER_LAYER) |
        (1 << DYNAMIC_SHADOW_LAYER) |
        (1 << FOLIAGE_SHADOW_LAYER);
      scene.overrideMaterial = this.unifiedShadowDepthMaterial;

      this.renderer.setRenderTarget(this.shadowTarget);
      this.unbindShadowSamplerUnits(gl);
      this.renderer.clear(false, true, false);
      this.renderer.render(scene, shadowCamera);

      shadowCamera.layers.mask = prevShadowMask;
      scene.overrideMaterial = prevOverride;
    }

    // Pass 2: Native MSAA Scene Pass (`RGBA8` 4x in HD, `RGBA8` 2x in Eco)
    this.renderer.setRenderTarget(this.sceneTarget);
    this.renderer.setClearColor(this.clearVoidColor, 1);
    this.renderer.clear(true, true, false);
    this.renderer.render(scene, mainCamera);

    // Pass 3 (HD at Dusk/Night only): Quarter-Res Dual-Kawase Warm Bloom
    const warmGlow = this.sharedUniforms.uWarmGlow.value;
    const bloomActive =
      this.profile.enableKawaseBloom &&
      warmGlow > 0.03 &&
      this.bloomTargetA !== null &&
      this.bloomTargetB !== null;

    if (bloomActive && this.bloomTargetA && this.bloomTargetB) {
      this.postQuad.material = this.bloomExtractMaterial;
      this.renderer.setRenderTarget(this.bloomTargetA);
      this.renderer.render(this.postScene, this.postCamera);

      this.bloomKawaseMaterial.uniforms.tSource!.value = this.bloomTargetA.texture;
      (this.bloomKawaseMaterial.uniforms.uTexelSize!.value as THREE.Vector2).set(
        1 / this.bloomTargetA.width,
        1 / this.bloomTargetA.height,
      );
      this.bloomKawaseMaterial.uniforms.uSpread!.value = 1.15;
      this.postQuad.material = this.bloomKawaseMaterial;
      this.renderer.setRenderTarget(this.bloomTargetB);
      this.renderer.render(this.postScene, this.postCamera);

      this.bloomKawaseMaterial.uniforms.tSource!.value = this.bloomTargetB.texture;
      (this.bloomKawaseMaterial.uniforms.uTexelSize!.value as THREE.Vector2).set(
        1 / this.bloomTargetB.width,
        1 / this.bloomTargetB.height,
      );
      this.bloomKawaseMaterial.uniforms.uSpread!.value = 1.0;
      this.renderer.setRenderTarget(this.bloomTargetA);
      this.renderer.render(this.postScene, this.postCamera);
    }
    this.compositeMaterial.uniforms.uEnableBloom!.value = bloomActive ? 1.0 : 0.0;

    // Pass 4: Final Composite to Canvas
    this.postQuad.material = this.compositeMaterial;
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.postScene, this.postCamera);

    if (activeQuery && this.gpuTimerExt) {
      try {
        gl.endQuery(this.gpuTimerExt.TIME_ELAPSED_EXT);
        this.pendingQueries.push(activeQuery);
      } catch {
        gl.deleteQuery(activeQuery);
      }
    }
  }

  public dispose(): void {
    this.canvas.removeEventListener('webglcontextlost', this.onContextLostBound, false);
    this.canvas.removeEventListener('webglcontextrestored', this.onContextRestoredBound, false);
    if (this.gpuTimerExt && this.pendingQueries.length > 0) {
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      for (const q of this.pendingQueries) {
        gl.deleteQuery(q);
      }
      this.pendingQueries.length = 0;
    }
    this.sharedUniforms.uShadowMap.value = null;
    this.compositeMaterial.uniforms.tColor!.value = null;
    this.compositeMaterial.uniforms.tBloom!.value = null;
    this.bloomExtractMaterial.uniforms.tSource!.value = null;
    this.bloomKawaseMaterial.uniforms.tSource!.value = null;
    this.sceneTarget.dispose();
    this.shadowTarget.dispose();
    this.bloomTargetA?.dispose();
    this.bloomTargetB?.dispose();
    this.unifiedShadowDepthMaterial.dispose();
    this.bloomExtractMaterial.dispose();
    this.bloomKawaseMaterial.dispose();
    this.compositeMaterial.dispose();
    this.postQuad.geometry.dispose();
    this.renderer.dispose();
  }
}
