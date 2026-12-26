// Slash arcs and shockwave rings, drawn as chunky glowing pixels.
import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, DoubleSide, Mesh, ShaderMaterial, type Scene } from "three";
import { gentle } from "../core/gentle.ts";
import { ease } from "../core/math.ts";

const SEG = 48;
function strip() {
  const uv = new Float32Array((SEG + 1) * 4);
  const idx: number[] = [];
  for (let i = 0; i <= SEG; i++) {
    uv.set([i / SEG, 0, i / SEG, 1], i * 4);
    if (i < SEG) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array((SEG + 1) * 6), 3));
  g.setAttribute("uv", new BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

interface Arc { mesh: Mesh<BufferGeometry, ShaderMaterial>; t: number; life: number; ring: boolean; r0: number; r1: number }

export interface Slash {
  x: number; y: number; z: number; yaw: number;
  from: number; to: number; // angles around the hero, 0 is straight ahead
  inner: number; outer: number;
  color: number; power?: number; life?: number;
  tilt?: number; // rolls the arc's plane. PI/2 makes it vertical.
}

export class Arcs {
  /** Floor height, set by the room. Heights passed in are measured from it. */
  ground: (x: number, z: number) => number = () => 0;
  private pool: Arc[] = [];
  constructor(scene: Scene) {
    const g = strip();
    for (let i = 0; i < 20; i++) {
      const m = new ShaderMaterial({
        transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending,
        uniforms: { a0: { value: 0 }, a1: { value: 1 }, r0: { value: 1 }, r1: { value: 2 }, p: { value: 0 }, ring: { value: 0 }, col: { value: new Color() } },
        vertexShader: `uniform float a0,a1,r0,r1; varying vec2 vUv;
void main(){ vUv=uv; float a=mix(a0,a1,uv.x), r=mix(r0,r1,uv.y); gl_Position=projectionMatrix*modelViewMatrix*vec4(sin(a)*r,0.,cos(a)*r,1.); }`,
        fragmentShader: `uniform float p,ring,a0,a1,r0,r1; uniform vec3 col; varying vec2 vUv;
void main(){
  float along=max(8.,floor(abs(a1-a0)*r1*7.)), across=max(3.,floor((r1-r0)*8.));
  vec2 q=(floor(vUv*vec2(along,across))+.5)/vec2(along,across);
  float n=fract(sin(dot(floor(vUv*vec2(along,across)),vec2(41.3,289.1)))*4373.1);
  float a;
  if(ring>.5){ a=(1.-p)*smoothstep(.0,.8,q.y)*step(p*.9,n+.25); }
  else {
    float head=min(1.,p*2.6), d=head-q.x;
    a=step(0.,d)*pow(clamp(1.-d/1.05,0.,1.),1.6)*smoothstep(-.1,.75,q.y)*(1.-smoothstep(.45,1.,p));
    a*=step(p*1.3-.45,n);
    a+=step(0.,d)*step(d,.08)*(1.-p)*.7*q.y;
  }
  if(a<.02) discard;
  gl_FragColor=vec4(col*a,1.);
}`,
      });
      const mesh = new Mesh(g, m);
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.rotation.order = "YXZ";
      scene.add(mesh);
      this.pool.push({ mesh, t: 1, life: 1, ring: false, r0: 0, r1: 1 });
    }
  }
  private take(): Arc {
    return this.pool.reduce((a, b) => (a.t / a.life > b.t / b.life ? a : b));
  }
  slash(s: Slash) {
    const a = this.take();
    a.t = 0;
    a.life = s.life ?? 0.26;
    a.ring = false;
    const u = a.mesh.material.uniforms;
    u.a0!.value = s.from; u.a1!.value = s.to; u.r0!.value = s.inner; u.r1!.value = s.outer; u.ring!.value = 0; u.p!.value = 0;
    (u.col!.value as Color).set(s.color).multiplyScalar((s.power ?? 1.25) * (gentle.on ? 0.45 : 1));
    a.mesh.position.set(s.x, s.y + this.ground(s.x, s.z), s.z);
    a.mesh.rotation.set(0, s.yaw, s.tilt ?? 0);
    a.mesh.visible = true;
  }
  ring(x: number, z: number, radius: number, color: number, life = 0.4, power = 1.6, y = 0.08) {
    const a = this.take();
    a.t = 0;
    a.life = life;
    a.ring = true;
    a.r1 = radius;
    const u = a.mesh.material.uniforms;
    u.a0!.value = 0; u.a1!.value = Math.PI * 2; u.ring!.value = 1; u.p!.value = 0; u.r0!.value = 0; u.r1!.value = 0.01;
    (u.col!.value as Color).set(color).multiplyScalar(power * (gentle.on ? 0.4 : 1));
    a.mesh.position.set(x, y + this.ground(x, z), z);
    a.mesh.rotation.set(0, 0, 0);
    a.mesh.visible = true;
  }
  step(dt: number) {
    for (const a of this.pool) {
      if (!a.mesh.visible) continue;
      a.t += dt;
      if (a.t >= a.life) {
        a.mesh.visible = false;
        continue;
      }
      const p = a.t / a.life;
      const u = a.mesh.material.uniforms;
      u.p!.value = p;
      if (a.ring) {
        const r = a.r1 * ease.outCubic(p);
        u.r1!.value = r;
        u.r0!.value = Math.max(0, r - 0.55 * (1 - p) - 0.1);
      }
    }
  }
}
