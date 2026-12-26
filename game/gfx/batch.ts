// Draws thousands of boxes in one call. Everything in the game is made of these.
import { gentle } from "../core/gentle.ts";
import {
  BoxGeometry, Color, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, Matrix4,
  MeshLambertMaterial, StaticDrawUsage, type DataTexture, type Texture,
} from "three";
import { Tile, TILE_COUNT } from "./atlas.ts";

export type Rgb = readonly [number, number, number];
const cache = new Map<number, Rgb>();
/** Hex colour to linear rgb, cached. */
export function rgb(hex: number): Rgb {
  let c = cache.get(hex);
  if (!c) {
    const k = new Color(hex);
    cache.set(hex, (c = [k.r, k.g, k.b]));
  }
  return c;
}

export interface BatchUniforms {
  uAtlas: { value: DataTexture };
  /** Height of the ground in every cell, used to darken corners and light edges. */
  uHeights: { value: Texture };
  uRect: { value: [number, number, number, number] };
  uAbyss: { value: Color };
  uTime: { value: number };
}

export class BoxBatch {
  readonly mesh: InstancedMesh;
  count = 0;
  private mat: Float32Array;
  private col: Float32Array;
  private info: Float32Array;
  private colAttr: InstancedBufferAttribute;
  private infoAttr: InstancedBufferAttribute;

  constructor(readonly capacity: number, uniforms: BatchUniforms, dynamic: boolean) {
    const geo = new BoxGeometry(1, 1, 1);
    this.col = new Float32Array(capacity * 3);
    this.info = new Float32Array(capacity * 3);
    const usage = dynamic ? DynamicDrawUsage : StaticDrawUsage;
    this.colAttr = new InstancedBufferAttribute(this.col, 3).setUsage(usage);
    this.infoAttr = new InstancedBufferAttribute(this.info, 3).setUsage(usage);
    geo.setAttribute("aCol", this.colAttr);
    geo.setAttribute("aInfo", this.infoAttr);
    const material = new MeshLambertMaterial();
    material.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, uniforms);
      s.vertexShader = s.vertexShader
        .replace("#include <common>", `#include <common>
attribute vec3 aCol; attribute vec3 aInfo; uniform float uTime;
varying vec3 vCol; varying vec3 vInfo; varying vec2 vTex; varying vec3 vWp; varying vec3 vNw;`)
        .replace("#include <begin_vertex>", `#include <begin_vertex>
{
  vec3 sc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
  vec3 lp = (position + 0.5) * sc * 0.999 + 0.0004;
  vec3 an = abs(normal);
  vTex = an.x > 0.5 ? lp.zy : an.y > 0.5 ? lp.xz : lp.xy;
  float side = mod(aInfo.x + 0.5, 32.0) - 0.5, top = floor((aInfo.x + 0.5) / 32.0) - 1.0;
  vCol = aCol; vInfo = vec3(an.y > 0.5 && top >= 0.0 ? top : side, aInfo.yz);
  if (abs(side - ${Tile.blade}.0) < 0.5) {
    float gust = sin(uTime * 1.7 + instanceMatrix[3].x * 0.7 + instanceMatrix[3].z * 0.5) + 0.4 * sin(uTime * 4.1 + instanceMatrix[3].z * 2.0);
    transformed.x += (position.y + 0.5) * gust * 0.05 / sc.x;
  }
  vWp = (instanceMatrix * vec4(transformed, 1.0)).xyz;
  vNw = normalize((instanceMatrix * vec4(normal / (sc * sc), 0.0)).xyz);
}`);
      s.fragmentShader = s.fragmentShader
        .replace("#include <common>", `#include <common>
uniform sampler2D uAtlas; uniform highp sampler2D uHeights; uniform vec4 uRect; uniform vec3 uAbyss; uniform float uTime;
varying vec3 vCol; varying vec3 vInfo; varying vec2 vTex; varying vec3 vWp; varying vec3 vNw;
float cellHeight(vec2 k) {
  if (k.x < 0.0 || k.y < 0.0 || k.x >= uRect.z || k.y >= uRect.w) return -50.0;
  return texelFetch(uHeights, ivec2(k), 0).r;
}
// x: how boxed in this point is. y: how close it is to an outer edge.
vec2 surround(vec3 p) {
  vec2 g = p.xz - uRect.xy, c = floor(g);
  float open = 1.0, rim = 0.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    if (i == 0 && j == 0) continue;
    vec2 k = c + vec2(i, j);
    float h = cellHeight(k), d = length(max(abs(g - k - 0.5) - 0.5, 0.0));
    open *= 1.0 - 0.6 * clamp((h - p.y) * 1.5, 0.0, 1.0) * exp(-d * 2.6);
    if (i == 0 || j == 0) rim = max(rim, step(h, p.y - 0.3) * step(d, 0.0626));
  }
  return vec2(open, rim);
}`)
        .replace("#include <color_fragment>", `#include <color_fragment>
{
  float tile = floor(vInfo.x + 0.5);
  vec2 q = vTex;
  bool water = abs(tile - ${Tile.water}.0) < 0.5, lava = abs(tile - ${Tile.lava}.0) < 0.5;
  if (water || lava) q = vWp.xz + floor(vec2(sin(vWp.z * 1.3 + uTime * 0.7), cos(vWp.x * 1.1 + uTime * 0.6)) * 5.0 + uTime * (water ? 2.0 : 0.8)) / 16.0;
  vec2 t = (floor(fract(q) * 16.0) + 0.5) / 16.0;
  vec3 tex = texture2D(uAtlas, vec2((tile + t.x) / ${TILE_COUNT}.0, t.y)).rgb * 2.0;
  if (vNw.y > 0.9 && !water && !lava) tex = mix(tex, vec3(0.92), 0.3); // calmer underfoot, so fighters stand out
  diffuseColor.rgb *= vCol * mix(tex, vec3(1.0), clamp(vInfo.y, 0.0, 1.0) * (lava ? 0.0 : 0.6));
  if (vNw.y > 0.9) {
    vec2 s = surround(vWp);
    if (water) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.78, 0.86), step(0.42, 1.0 - s.x + 0.08 * sin(uTime * 2.0 + vWp.x * 5.0 + vWp.z * 4.0)) * 0.6);
    else diffuseColor.rgb *= s.x${dynamic ? "" : " * (1.0 + 0.35 * s.y)"};
  } else {
    float below = cellHeight(floor(vWp.xz + vNw.xz * 0.3 - uRect.xy));
    ${dynamic ? "" : "diffuseColor.rgb *= mix(1.0, surround(vWp + vNw * 0.02).x, 0.8);"}
    if (below > -40.0 && abs(tile - ${Tile.blade}.0) > 0.5) diffuseColor.rgb *= mix(${dynamic ? "0.72" : "0.45"}, 1.0, smoothstep(0.0, 0.85, vWp.y - below));
  }
  diffuseColor.rgb /= 1.0 + vInfo.y * 3.0; // glowing things light themselves
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9), vInfo.z * 0.8);
}`)
        .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
totalEmissiveRadiance += (abs(vInfo.x - ${Tile.lava}.0) < 0.5 ? diffuseColor.rgb * (1.0 + vInfo.y * 3.0) : vCol) * vInfo.y + vec3(1.0, 0.92, 0.85) * vInfo.z * 0.16;`)
        .replace("#include <opaque_fragment>", `if (vInfo.y < 0.3) outgoingLight = mix(outgoingLight, uAbyss, 0.94 * smoothstep(0.6, 8.0, -vWp.y));
#include <opaque_fragment>`);
    };
    this.mesh = new InstancedMesh(geo, material, capacity);
    this.mesh.instanceMatrix.setUsage(usage);
    this.mat = this.mesh.instanceMatrix.array as Float32Array;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.count = 0;
  }

  begin() {
    this.count = 0;
  }

  /** A box in the local space of `m`: centre, size, colour, texture tile, glow and white flash. */
  add(m: Matrix4, x: number, y: number, z: number, sx: number, sy: number, sz: number, c: Rgb, tile = 0, glow = 0, flash = 0) {
    const i = this.count;
    if (i >= this.capacity) return;
    const e = m.elements;
    const a = this.mat;
    const o = i * 16;
    a[o] = e[0]! * sx; a[o + 1] = e[1]! * sx; a[o + 2] = e[2]! * sx; a[o + 3] = 0;
    a[o + 4] = e[4]! * sy; a[o + 5] = e[5]! * sy; a[o + 6] = e[6]! * sy; a[o + 7] = 0;
    a[o + 8] = e[8]! * sz; a[o + 9] = e[9]! * sz; a[o + 10] = e[10]! * sz; a[o + 11] = 0;
    a[o + 12] = e[0]! * x + e[4]! * y + e[8]! * z + e[12]!;
    a[o + 13] = e[1]! * x + e[5]! * y + e[9]! * z + e[13]!;
    a[o + 14] = e[2]! * x + e[6]! * y + e[10]! * z + e[14]!;
    a[o + 15] = 1;
    this.meta(i, c, tile, glow, flash);
  }

  /** An axis-aligned box in the world. */
  box(x: number, y: number, z: number, sx: number, sy: number, sz: number, c: Rgb, tile = 0, glow = 0, flash = 0) {
    this.add(IDENTITY, x, y, z, sx, sy, sz, c, tile, glow, flash);
  }

  private meta(i: number, c: Rgb, tile: number, glow: number, flash: number) {
    this.col[i * 3] = c[0]; this.col[i * 3 + 1] = c[1]; this.col[i * 3 + 2] = c[2];
    this.info[i * 3] = tile; this.info[i * 3 + 1] = gentle.on ? glow * 0.55 : glow; this.info[i * 3 + 2] = gentle.on ? flash * 0.3 : flash;
    this.count = i + 1;
  }

  end() {
    this.mesh.count = this.count;
    for (const [attr, n] of [[this.mesh.instanceMatrix, 16], [this.colAttr, 3], [this.infoAttr, 3]] as const) {
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, this.count * n);
      attr.needsUpdate = true;
    }
  }
}
const IDENTITY = new Matrix4();
