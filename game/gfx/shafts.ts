// Slanted beams of light with dust drifting through them.
import { AdditiveBlending, Color, DoubleSide, Mesh, PlaneGeometry, ShaderMaterial, type Vector3 } from "three";
import type { Stage } from "./stage.ts";

export class Shafts {
  private meshes: Mesh<PlaneGeometry, ShaderMaterial>[] = [];
  constructor(stage: Stage, count = 4) {
    const geo = new PlaneGeometry(1, 1);
    geo.translate(0, 0.5, 0);
    for (let i = 0; i < count; i++) {
      const m = new ShaderMaterial({
        transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending,
        uniforms: { uTime: stage.uniforms.uTime, uSeed: { value: i * 3.7 }, uCol: { value: new Color() }, uRight: { value: stage.right } },
        vertexShader: `uniform vec3 uRight; varying vec2 vUv;
void main(){ vUv=uv; vec4 o=modelMatrix*vec4(0.,0.,0.,1.); float w=length(modelMatrix[0].xyz)*(0.75+0.25*(1.-uv.y)), h=length(modelMatrix[1].xyz);
  vec3 p=o.xyz+uRight*position.x*w+vec3(-0.46,1.,0.1)*position.y*h; gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`,
        fragmentShader: `uniform float uTime,uSeed; uniform vec3 uCol; varying vec2 vUv;
void main(){
  float x=abs(vUv.x-.5)*2., edge=smoothstep(1.,.35,x);
  float streak=.72+.28*sin(vUv.x*23.+uSeed*5.+sin(uTime*.25+uSeed)*2.);
  float a=edge*streak*smoothstep(0.,.12,vUv.y)*smoothstep(1.,.25,vUv.y)*(.85+.15*sin(uTime*.6+uSeed));
  gl_FragColor=vec4(uCol*a,1.);
}`,
      });
      const mesh = new Mesh(geo, m);
      mesh.frustumCulled = false;
      mesh.visible = false;
      stage.scene.add(mesh);
      this.meshes.push(mesh);
    }
  }
  place(spots: { at: Vector3; width: number; height: number }[], color: number, power: number) {
    this.meshes.forEach((m, i) => {
      const s = spots[i];
      m.visible = !!s;
      if (!s) return;
      m.position.copy(s.at);
      m.scale.set(s.width, s.height, 1);
      (m.material.uniforms.uCol!.value as Color).set(color).multiplyScalar(power);
    });
  }
}
