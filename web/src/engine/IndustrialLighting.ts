import * as T from 'three';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';

/** Depth discontinuities on opposite sides of a pixel cancel on a sloped plane.
 * Limit the sampling radius in metres to avoid halos from the distant skyline. */
export function installContactShadows(composer: EffectComposer, camera: T.PerspectiveCamera) {
  for (const buffer of [composer.renderTarget1, composer.renderTarget2]) {
    buffer.depthTexture = new T.DepthTexture(buffer.width, buffer.height);
  }
  const pass = new ShaderPass({
    uniforms: {
      tDiffuse: { value: null },
      tDepth: { value: null },
      amount: { value: 0 },
      planes: { value: new T.Vector2(camera.near, camera.far) },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() { vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }
    `,
    fragmentShader: `
      uniform sampler2D tDiffuse, tDepth;
      uniform float amount;
      uniform vec2 planes;
      varying vec2 vUv;
      float depthAt(vec2 uv) {
        float z = texture2D(tDepth, uv).x;
        return planes.x * planes.y / (planes.y - z * (planes.y-planes.x));
      }
      void main() {
        vec4 base = texture2D(tDiffuse,vUv);
        float z = depthAt(vUv);
        if(z < 1900.0) {
          vec2 size = vec2(textureSize(tDepth,0));
          vec2 dir = vec2(0.924,0.383);
          float occlusion = 0.;
          for(int i=0;i<8;i++) {
            float px = 1.7+float(i)*1.45;
            float radius = max(0.09,px*z*0.85/size.y);
            vec2 d = dir*px/size;
            vec2 diff = (z - vec2(depthAt(vUv+d),depthAt(vUv-d))) / radius;
            vec2 horizon = diff * inversesqrt(1.0+diff*diff);
            horizon *= 1.0-smoothstep(vec2(2.0),vec2(9.0),abs(diff));
            occlusion += max(0.,horizon.x+horizon.y-0.055);
            dir = mat2(0.383,0.924,-0.924,0.383)*dir;
          }
          float fade = 1.0-smoothstep(650.0,1900.0,z);
          base.rgb *= 1.0-amount*fade*min(0.57,occlusion*0.14);
        }
        gl_FragColor = base;
      }
    `,
  });
  pass.enabled = false;
  composer.addPass(pass);
  return pass;
}

/** One shared oblique reflection pass for the dominant visible body of water. */
export class WaterReflection {
  private target = new T.WebGLRenderTarget(1, 1, { type: T.HalfFloatType, depthBuffer: true });
  private eye = new T.PerspectiveCamera();
  private plane = new T.Plane();
  private normal = new T.Vector3(0, 1, 0);
  private forward = new T.Vector3();
  private viewDirection = new T.Vector3();
  private clip = new T.Vector4();
  private corner = new T.Vector4();
  private lastView = new T.Matrix4();
  private lastTime = -Infinity;
  private lastPosition = new T.Vector3();

  render(
    renderer: T.WebGLRenderer,
    scene: T.Scene,
    camera: T.PerspectiveCamera,
    water: T.ShaderMaterial,
    precipitation: T.Group,
    level: number | null,
  ) {
    const u = water.uniforms;
    if (level === null || camera.position.y < level + 1) {
      u.uMirrorLevel.value = -100;
      return;
    }
    const aerial = camera.position.y - level > 390;
    const width = Math.min(720, Math.round(renderer.domElement.width * (aerial ? 0.28 : 0.38)));
    const height = Math.max(1, Math.round(width / camera.aspect));
    // Reuse the old projection with its texture between captures. Refresh
    // immediately after a camera cut, resize or change in dominant water body.
    const time = u.uTime.value;
    const still = this.lastView.equals(camera.matrixWorld);
    const refresh = still ? (aerial ? 0.32 : 0.17) : aerial ? 0.1 : 0;
    const aligned =
      this.lastPosition.distanceToSquared(camera.position) < 100 &&
      this.eye
        .getWorldDirection(this.forward)
        .reflect(this.normal)
        .dot(camera.getWorldDirection(this.viewDirection)) > 0.999;
    if (
      u.uMirrorLevel.value === level &&
      this.target.width === width &&
      this.target.height === height &&
      (still || aligned) &&
      time - this.lastTime < refresh
    )
      return;
    this.lastTime = time;
    this.lastPosition.copy(camera.position);
    this.lastView.copy(camera.matrixWorld);
    this.target.setSize(Math.max(width, 1), height);
    const eye = this.eye;
    eye.position.copy(camera.position);
    eye.position.y = 2 * level - camera.position.y;
    camera.getWorldDirection(this.forward).reflect(this.normal);
    eye.up.set(0, 1, 0).applyQuaternion(camera.quaternion).reflect(this.normal);
    eye.lookAt(this.forward.add(eye.position));
    eye.updateMatrixWorld();
    eye.projectionMatrix.copy(camera.projectionMatrix);
    // Replace the near plane with the water plane. Otherwise the terrain below
    // a lake can obscure the entire reflected shoreline.
    this.plane.set(this.normal, -level - 0.03).applyMatrix4(eye.matrixWorldInverse);
    const n = this.plane.normal,
      c = this.clip.set(n.x, n.y, n.z, this.plane.constant);
    const p = eye.projectionMatrix.elements;
    const q = this.corner.set(Math.sign(c.x) / p[0], Math.sign(c.y) / p[5], -1, (1 + p[10]) / p[14]);
    c.multiplyScalar(2 / c.dot(q));
    p[2] = c.x;
    p[6] = c.y;
    p[10] = c.z + 1;
    p[14] = c.w;
    eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert();
    u.uMirrorMatrix.value.multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse);
    u.uMirror.value = this.target.texture;
    u.uMirrorLevel.value = level;
    const oldTarget = renderer.getRenderTarget(),
      shadows = renderer.shadowMap.autoUpdate;
    const drops = precipitation.visible,
      visible = water.visible,
      background = scene.background;
    try {
      renderer.shadowMap.autoUpdate = false;
      water.visible = false;
      precipitation.visible = false;
      scene.background = u.uFogColor.value;
      renderer.setRenderTarget(this.target);
      renderer.clear();
      renderer.render(scene, eye);
    } finally {
      renderer.setRenderTarget(oldTarget);
      scene.background = background;
      precipitation.visible = drops;
      water.visible = visible;
      renderer.shadowMap.autoUpdate = shadows;
    }
  }

  dispose() {
    this.target.dispose();
  }
}
