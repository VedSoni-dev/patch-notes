// Camera, lights, shake and the final look.
import {
  AmbientLight, Color, DataTexture, DirectionalLight, HalfFloatType, HemisphereLight, FloatType, PCFShadowMap,
  PerspectiveCamera, PointLight, Raycaster, RedFormat, Scene, Vector2, Vector3, WebGLRenderer, WebGLRenderTarget, Plane,
} from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { gentle } from "../core/gentle.ts";
import { clamp, damp } from "../core/math.ts";
import { makeAtlas } from "./atlas.ts";
import { BoxBatch, type BatchUniforms } from "./batch.ts";

const VIEW = new Vector3(1, 1.22, 1).normalize();

const GRADE = {
  uniforms: { tDiffuse: { value: null }, uHurt: { value: 0 }, uFade: { value: 0 }, uAspect: { value: 1.7 }, uCalm: { value: 0 } },
  vertexShader: "varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
  fragmentShader: `
uniform sampler2D tDiffuse; uniform float uHurt; uniform float uFade; uniform float uAspect; uniform float uCalm; varying vec2 vUv;
vec3 film(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
void main(){
  vec2 d=vUv-.5;
  float split=uHurt*.006*(1.-uCalm);
  vec3 c=vec3(texture2D(tDiffuse,vUv+d*split).r,texture2D(tDiffuse,vUv).g,texture2D(tDiffuse,vUv-d*split).b);
  c=film(c*1.05);
  float l=dot(c,vec3(.2126,.7152,.0722));
  c=mix(vec3(l),c,1.06-.24*uCalm);
  c=mix(c,c*.8+.022,uCalm);
  c=mix(c*vec3(.95,.98,1.07),c*vec3(1.04,1.,.95),smoothstep(.02,.5,l));
  float v=length(d*vec2(uAspect/1.6,1.));
  c*=1.-(.55-.25*uCalm)*smoothstep(.38,.92,v);
  c=mix(c,vec3(.55,.02,.05),uHurt*(.6-.35*uCalm)*smoothstep(.25,.85,v));
  float wipe=step(fract(sin(dot(floor(vUv*vec2(uAspect,1.)*22.),vec2(12.9,78.2)))*43758.5)*.8+vUv.y*.2,uFade);
  c=mix(c,vec3(.02,.014,.028),wipe);
  c=mix(c*12.92,1.055*pow(max(c,vec3(0.)),vec3(1./2.4))-.055,step(.0031308,c));
  gl_FragColor=vec4(c,1.);
}`,
};

interface Flash { light: PointLight; life: number; max: number; power: number }

export class Stage {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(30, 1, 1, 90);
  readonly renderer: WebGLRenderer;
  readonly world: BoxBatch; // rebuilt per room
  readonly live: BoxBatch; // rebuilt every frame
  readonly uniforms: BatchUniforms;
  readonly right = new Vector3();
  readonly up = new Vector3();
  readonly focus = new Vector3();
  readonly lamps: PointLight[] = [];
  readonly heroLight = new PointLight(0xffd9a0, 9, 8, 1.5);
  /** How far away the camera sits. */
  distance = 23.5;
  fade = 1;
  fadeTarget = 0;
  hurt = 0;
  private trauma = 0;
  private kickX = 0;
  private kickZ = 0;
  private punch = 0;
  private time = 0;
  private sun = new DirectionalLight(0xffe3c4, 1.95);
  private hemi = new HemisphereLight(0x8f9fd0, 0x5a4640, 0.8);
  private flashes: Flash[] = [];
  private composer: EffectComposer;
  private grade: ShaderPass;
  private bloom: UnrealBloomPass;
  private w: number;
  private h: number;
  private dpr: number;
  private quality = 1;
  private slow = 0;

  constructor(canvas: OffscreenCanvas, w: number, h: number, dpr: number) {
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    const r = (this.renderer = new WebGLRenderer({ canvas: canvas as unknown as HTMLCanvasElement, antialias: false, powerPreference: "high-performance" }));
    r.shadowMap.enabled = true;
    r.shadowMap.type = PCFShadowMap;
    this.uniforms = {
      uAtlas: { value: makeAtlas() },
      uHeights: { value: new DataTexture(new Float32Array(1), 1, 1, RedFormat, FloatType) },
      uRect: { value: [0, 0, 1, 1] },
      uTime: { value: 0 },
      uAbyss: { value: new Color(0x101c2c) },
    };
    this.world = new BoxBatch(20000, this.uniforms, false);
    this.live = new BoxBatch(14000, this.uniforms, true);
    this.scene.background = new Color(0x0b131f);
    this.scene.add(this.world.mesh, this.live.mesh);
    this.scene.add(this.hemi, new AmbientLight(0x6f6a86, 0.5));
    const s = this.sun;
    s.castShadow = true;
    s.shadow.mapSize.set(2048, 2048);
    Object.assign(s.shadow.camera, { left: -17, right: 17, top: 17, bottom: -17, near: 1, far: 70 });
    s.shadow.bias = -0.0006;
    s.shadow.normalBias = 0.06;
    this.scene.add(s, s.target, this.heroLight);
    for (let i = 0; i < 8; i++) {
      const l = new PointLight(0xffa75c, 0, 13, 1.7);
      this.lamps.push(l);
      this.scene.add(l);
    }
    for (let i = 0; i < 3; i++) {
      const light = new PointLight(0xffffff, 0, 9, 1.6);
      this.flashes.push({ light, life: 0, max: 1, power: 0 });
      this.scene.add(light);
    }
    const target = new WebGLRenderTarget(4, 4, { type: HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(r, target);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new Vector2(4, 4), 0.26, 0.5, 1.15);
    this.composer.addPass(this.bloom);
    this.grade = new ShaderPass(GRADE);
    this.composer.addPass(this.grade);
    this.camera.position.copy(VIEW).multiplyScalar(this.distance);
    this.camera.lookAt(0, 0, 0);
    this.camera.updateMatrixWorld();
    this.camera.matrixWorld.extractBasis(this.right, this.up, new Vector3());
    this.resize(w, h, dpr);
  }

  /** Tells the shaders how tall every cell is. `rect` is the corner and size in cells. */
  setHeights(data: Float32Array, rect: [number, number, number, number]) {
    this.uniforms.uHeights.value.dispose();
    const t = new DataTexture(data, rect[2], rect[3], RedFormat, FloatType);
    t.needsUpdate = true;
    this.uniforms.uHeights.value = t;
    this.uniforms.uRect.value = rect;
  }
  setMood(m: { sky: number; deep: number; sun: number; fill: number; ground: number }) {
    this.uniforms.uAbyss.value.set(m.deep);
    (this.scene.background as Color).set(m.sky);
    this.sun.color.set(m.sun);
    this.hemi.color.set(m.fill);
    this.hemi.groundColor.set(m.ground);
  }

  resize(w: number, h: number, dpr: number) {
    this.w = Math.max(2, w);
    this.h = Math.max(2, h);
    this.dpr = dpr;
    const pr = clamp(Math.min(dpr, 1.5) * this.quality, 0.5, 2);
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(this.w, this.h, false);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(this.w, this.h);
    const aspect = this.w / this.h;
    this.camera.aspect = aspect;
    this.camera.fov = aspect < 1.4 ? 30 * Math.min(1.7, 1.4 / aspect) : 30;
    this.camera.updateProjectionMatrix();
    this.grade.uniforms.uAspect!.value = aspect;
  }

  /** Screen shake. Stacks, and falls off quadratically so small hits stay small. */
  shake(amount: number, dirX = 0, dirZ = 0) {
    if (gentle.on) return;
    this.trauma = clamp(this.trauma + amount);
    this.kickX += dirX * amount * 0.9;
    this.kickZ += dirZ * amount * 0.9;
  }
  /** A quick zoom towards the action. */
  zoom(amount: number) {
    if (gentle.on) return;
    this.punch = Math.max(this.punch, amount);
  }
  flash(x: number, y: number, z: number, color: number, power: number, life = 0.18) {
    const f = this.flashes.reduce((a, b) => (a.life < b.life ? a : b));
    f.light.color.set(color);
    f.light.position.set(x, y, z);
    // Dimmer and slower, so it reads as a glow instead of a strobe.
    f.life = f.max = gentle.on ? Math.max(life, 0.45) : life;
    f.power = gentle.on ? power * 0.25 : power;
  }

  follow(x: number, y: number, z: number, dt: number) {
    this.focus.y = damp(this.focus.y, y, 5, dt);
    this.ground.constant = -(y + 0.7);
    this.focus.x = damp(this.focus.x, x, 6, dt);
    this.focus.z = damp(this.focus.z, z, 6, dt);
  }

  private ray = new Raycaster();
  private ground = new Plane(new Vector3(0, 1, 0), -0.7);
  private hit = new Vector3();
  /** Pointer position (-1..1) to a point on the floor. */
  pick(nx: number, ny: number): Vector3 {
    this.ray.setFromCamera(new Vector2(nx, ny), this.camera);
    this.ray.ray.intersectPlane(this.ground, this.hit);
    return this.hit;
  }
  project(x: number, y: number, z: number) {
    const v = new Vector3(x, y, z).project(this.camera);
    return { x: v.x, y: v.y };
  }

  render(dt: number) {
    this.time += dt;
    this.uniforms.uTime.value = this.time;
    this.adapt(dt);
    if (gentle.on) this.trauma = this.punch = this.kickX = this.kickZ = 0;
    this.trauma = Math.max(0, this.trauma - dt * 1.9);
    this.punch = damp(this.punch, 0, 9, dt);
    this.kickX = damp(this.kickX, 0, 14, dt);
    this.kickZ = damp(this.kickZ, 0, 14, dt);
    const s = this.trauma * this.trauma * 0.55;
    const t = this.time * 34;
    const ox = Math.sin(t * 1.1) * s;
    const oy = Math.sin(t * 1.37 + 2) * s;
    const { camera: c, focus: f } = this;
    c.position.copy(f).addScaledVector(VIEW, this.distance * (1 - this.punch * 0.07));
    c.position.addScaledVector(this.right, ox).addScaledVector(this.up, oy);
    c.position.x += this.kickX;
    c.position.z += this.kickZ;
    // Snap the shadow camera to whole texels so shadows don't crawl.
    const step = 34 / 2048;
    this.sun.target.position.set(Math.round(f.x / step) * step, f.y, Math.round(f.z / step) * step);
    this.sun.position.copy(this.sun.target.position).add(SUN);
    for (const x of this.flashes) {
      x.life = Math.max(0, x.life - dt);
      x.light.intensity = x.power * (x.life / x.max) ** 2;
    }
    this.fade = this.fade < this.fadeTarget ? Math.min(this.fadeTarget, this.fade + dt * 2.6) : Math.max(this.fadeTarget, this.fade - dt * 1.8);
    this.hurt = damp(this.hurt, 0, 4, dt);
    this.grade.uniforms.uHurt!.value = this.hurt;
    this.grade.uniforms.uCalm!.value = gentle.on ? 1 : 0;
    this.bloom.strength = gentle.on ? 0.08 : 0.26;
    this.grade.uniforms.uFade!.value = this.fade * 1.05;
    this.composer.render(dt);
  }

  /** Lowers the resolution if the machine can't keep up. */
  private adapt(dt: number) {
    if (this.time < 3) return;
    this.slow = damp(this.slow, dt > 1 / 50 ? 1 : 0, 1, dt);
    if (this.slow > 0.75 && this.quality > 0.55) {
      this.quality *= 0.82;
      this.slow = 0;
      this.resize(this.w, this.h, this.dpr);
    }
  }
}
const SUN = new Vector3(-13, 21, 3);
