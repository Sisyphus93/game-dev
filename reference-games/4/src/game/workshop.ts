import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { bakeAO, candle, colored, finalize, lathe, sculptBox, skull, taperedTube } from "./geometry";
import { makeFlame } from "./level";
import { LAYER_STATIC, NOISE_GLSL, type Materials } from "./materials";
import { Rng, TAU, kelvin } from "./math";
import type { TextureLib } from "./textures";

/** The giant room around the diorama: every azimuth holds something vast and out of focus. */
export class Workshop {
  readonly root = new THREE.Group();
  private sky: THREE.ShaderMaterial;
  private window: THREE.ShaderMaterial;
  private head = new THREE.Group();
  private glints: THREE.MeshBasicMaterial;

  constructor(scene: THREE.Scene, mats: Materials, tex: TextureLib) {
    scene.add(this.root);
    const rng = new Rng(909);
    const add = <T extends THREE.Object3D>(o: T, shadows = false) => {
      o.traverse((c) => {
        if (c instanceof THREE.Mesh) {
          c.castShadow = shadows;
          c.receiveShadow = true;
        }
      });
      this.root.add(o);
      return o;
    };
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
      const o = new THREE.Mesh(g, m);
      o.position.set(x, y, z);
      return o;
    };

    // room darkness
    this.sky = new THREE.ShaderMaterial({
      uniforms: { uDawn: { value: 0 } },
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        uniform float uDawn; varying vec3 vDir;
        ${NOISE_GLSL}
        void main(){
          float h = vDir.y;
          vec3 night = mix(vec3(0.010,0.008,0.009), vec3(0.008,0.012,0.022), smoothstep(-0.1,0.6,h));
          night += vec3(0.010,0.016,0.028) * pow(max(dot(vDir, normalize(vec3(0.8,0.42,-0.42))), 0.0), 4.0);
          vec3 dawn = mix(vec3(0.42,0.22,0.11), vec3(0.22,0.19,0.27), smoothstep(-0.1,0.7,h));
          dawn += vec3(1.6,0.75,0.25) * pow(max(dot(vDir, normalize(vec3(0.8,0.3,-0.45))), 0.0), 5.0);
          vec3 c = mix(night, dawn, uDawn);
          c *= 0.82 + 0.36*vnoise(vDir*7.0);
          gl_FragColor = vec4(c, 1.0);
        }
      `,
      side: THREE.BackSide,
    });
    this.root.add(new THREE.Mesh(new THREE.SphereGeometry(330, 32, 20), this.sky));

    // workbench and the model-maker's plinths
    const bench = colored(new THREE.PlaneGeometry(420, 420).rotateX(-Math.PI / 2), 1);
    add(mesh(bench, mats.bench, 0, -6.4, -20));
    const plinth = (w: number, h: number, d: number, x: number, y: number, z: number) => {
      add(mesh(sculptBox(w, h, d, { seg: 1.2, noise: 0.03, seed: Math.floor(z) }), mats.wood, x, y, z));
      add(mesh(sculptBox(w + 0.8, 0.45, d + 0.8, { seg: 1.2, noise: 0.02, seed: Math.floor(x + z) }), mats.wood, x, y - h / 2 + 0.1, z));
    };
    plinth(26.6, 3.4, 46.8, 0, -4.9, 17);
    plinth(25, 3.4, 42, 0, -4.9, -27.6);
    plinth(25, 3.4, 24, 0, -4.9, -60.6);

    // shelving along both long walls
    const jarGeo = lathe([[0.001, 0], [1.5, 0.05], [1.7, 0.5], [1.7, 4.2], [1.0, 4.9], [1.05, 5.6], [0.9, 5.7]], 20, 3);
    const jarMat = new THREE.MeshStandardMaterial({ color: 0x2c3a3c, roughness: 0.08, metalness: 0.2, transparent: true, opacity: 0.6, vertexColors: true });
    const jars: THREE.Matrix4[] = [];
    const books: THREE.Matrix4[] = [];
    const q = new THREE.Quaternion();
    const m4 = (x: number, y: number, z: number, ry: number, sx: number, sy: number, sz: number, rz = 0) =>
      new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q.setFromEuler(new THREE.Euler(0, ry, rz)).clone(), new THREE.Vector3(sx, sy, sz));
    for (const x of [-62, 62]) {
      for (const y of [-6.4, 7, 22, 38]) {
        add(mesh(sculptBox(9, 1.3, 170, { seg: 0.25, noise: 0.05 }), mats.wood, x, y, -30));
        if (x > 0 && y > 6 && y < 40) continue;
        for (let z = -108; z < 52; z += rng.range(4.2, 9)) {
          if (rng.next() < 0.55) {
            const s = rng.range(0.6, 1.25);
            jars.push(m4(x + rng.range(-2, 2), y + 0.65, z, rng.range(0, TAU), s, s * rng.range(0.8, 1.3), s));
          } else {
            const h = rng.range(5, 10);
            books.push(m4(x + rng.range(-1, 1), y + 0.65 + h / 2, z, 0, rng.range(5, 7), h, rng.range(1.1, 2.4), rng.next() < 0.2 ? 0.18 : 0));
          }
        }
      }
      for (const z of [-112, -64, -16, 32, 55]) add(mesh(sculptBox(9.5, 52, 2, { seg: 0.25 }), mats.wood, x, 18, z));
    }
    const jarMesh = new THREE.InstancedMesh(jarGeo, jarMat, jars.length);
    jars.forEach((mm, i) => jarMesh.setMatrixAt(i, mm));
    add(jarMesh);
    const bookGeo = colored(new THREE.BoxGeometry(1, 1, 1), 1);
    const bookMesh = new THREE.InstancedMesh(bookGeo, new THREE.MeshStandardMaterial({ roughness: 0.75, vertexColors: true }), books.length);
    const c = new THREE.Color();
    books.forEach((mm, i) => {
      bookMesh.setMatrixAt(i, mm);
      const hue = [0.0, 0.07, 0.11, 0.33, 0.6][rng.int(0, 4)];
      bookMesh.setColorAt(i, c.setHSL(hue, 0.35, rng.range(0.05, 0.14)));
    });
    add(bookMesh);
    // preserved lights in jars: soft bokeh sources
    for (let i = 0; i < 16; i++) {
      const x = i % 2 ? 61 : -61;
      const y = [-6.4, 7, 22][i % 3] + 3.2;
      const z = rng.range(-100, 40);
      const f = makeFlame(0.9, 1.6, 4, kelvin(1900), 0.5, 6, i);
      f.group.position.set(x, y, z);
      this.root.add(f.group);
    }

    // giant spools of thread
    const spool = (x: number, z: number, color: number, s: number) => {
      const g = new THREE.Group();
      const wood = colored(new THREE.CylinderGeometry(3.6, 3.6, 0.9, 32), 1);
      const core = colored(new THREE.CylinderGeometry(2.7, 2.7, 7, 40, 24), 1);
      g.add(mesh(wood, mats.wood, 0, 0.45, 0));
      g.add(mesh(wood, mats.wood, 0, 8.35, 0));
      const threadMat = new THREE.MeshStandardMaterial({ color, roughness: 0.55, vertexColors: true });
      g.add(mesh(core, threadMat, 0, 4.4, 0));
      for (let i = 0; i < 40; i++) {
        const t = mesh(colored(new THREE.TorusGeometry(2.72, 0.07, 5, 48).rotateX(Math.PI / 2), 1), threadMat, 0, 1.1 + i * 0.165, 0);
        g.add(t);
      }
      g.position.set(x, -6.4, z);
      g.scale.setScalar(s);
      add(g);
    };
    spool(-30, 18, 0x5d0f16, 1.3);
    spool(-36, 4, 0x0f2440, 1);
    spool(33, -74, 0x3a2e12, 1.5);
    spool(27, 46, 0x1d3020, 1.1);

    // scissors lying open
    const scissors = new THREE.Group();
    const steel = new THREE.MeshStandardMaterial({ color: 0x3a3c40, metalness: 0.95, roughness: 0.28, vertexColors: true });
    for (const s of [-1, 1]) {
      const arm = new THREE.Group();
      const blade = new THREE.ConeGeometry(1.4, 22, 4);
      blade.rotateZ(-Math.PI / 2);
      blade.translate(11, 0, 0);
      blade.scale(1, 0.25, 1);
      arm.add(mesh(colored(blade, 1), steel, 0, 0, 0));
      const loop = colored(new THREE.TorusGeometry(3.2, 0.75, 10, 36).rotateX(Math.PI / 2), 1);
      arm.add(mesh(loop, steel, -10, 0, s * 2.2));
      const shank = colored(new THREE.BoxGeometry(9, 0.6, 1.2), 1);
      const sh = mesh(shank, steel, -4.2, 0, s * 0.8);
      sh.rotation.y = s * 0.18;
      arm.add(sh);
      arm.rotation.y = s * 0.22;
      scissors.add(arm);
    }
    scissors.position.set(30, -5.8, 14);
    scissors.rotation.y = 1.9;
    add(scissors);

    // guttered giant candles
    const big = candle(2.4, 14, 77);
    for (const [x, z, h, lit] of [
      [-28, -52, 1.2, 1],
      [-34, 42, 0.8, 0],
      [29, -26, 0.6, 1],
      [38, 30, 1.0, 0],
      [-44, -86, 1.5, 0],
      [14, 62, 0.7, 1],
    ]) {
      const m = mesh(big, mats.tallow, x, -6.4, z);
      m.scale.set(1, h, 1);
      add(m);
      if (lit) {
        const f = makeFlame(1.4, 3.0, 4.2, kelvin(1850), 0.45, 11, x);
        f.group.position.set(x, -6.4 + 14 * h + 0.2, z);
        this.root.add(f.group);
      }
    }
    // a skull the size of a house, specimens for study
    const sk = mesh(skull(30), mats.bone, -34, -2.6, -24);
    sk.scale.setScalar(22);
    sk.rotation.set(-0.15, 1.3, 0.2);
    add(sk);

    // the great window: moonlight (and later, morning)
    this.window = new THREE.ShaderMaterial({
      uniforms: { uDawn: { value: 0 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        uniform float uDawn; varying vec2 vUv;
        ${NOISE_GLSL}
        void main(){
          vec2 p = vUv;
          vec3 night = mix(vec3(0.07,0.12,0.22), vec3(0.015,0.03,0.08), p.y);
          float moon = smoothstep(0.075, 0.068, length((p - vec2(0.62,0.7)) * vec2(1.0,1.3)));
          float crater = vnoise(vec3(p*55.0, 1.0));
          night += moon * vec3(2.6,2.9,3.3) * (0.75 + 0.35*crater);
          night += vec3(0.25,0.32,0.45) * exp(-length(p - vec2(0.62,0.7))*7.0);
          float cloud = vnoise(vec3(p*vec2(4.0,9.0), 2.0))*0.6 + vnoise(vec3(p*vec2(11.0,23.0), 5.0))*0.4;
          night *= 1.0 - smoothstep(0.45,0.8,cloud) * 0.55 * (1.0 - moon);
          vec3 dawn = mix(vec3(3.2,1.35,0.38), vec3(0.5,0.45,0.75), smoothstep(0.0,0.9,p.y));
          dawn += vec3(4.0,2.4,0.9) * smoothstep(0.2,0.0,length((p - vec2(0.45,0.16))*vec2(1.0,1.35)));
          dawn *= 0.85 + 0.3*cloud;
          gl_FragColor = vec4(mix(night, dawn, uDawn), 1.0);
        }
      `,
    });
    const win = new THREE.Group();
    win.add(new THREE.Mesh(new THREE.PlaneGeometry(46, 58), this.window));
    const bar = (w: number, h: number, x: number, y: number) => {
      const b = new THREE.Mesh(colored(new THREE.BoxGeometry(w, h, 1.6), 1), mats.iron);
      b.position.set(x, y, 0.6);
      win.add(b);
    };
    for (let i = -2; i <= 2; i++) bar(i === -2 || i === 2 ? 3 : 1.1, 60, i * 11.5, 0);
    for (let j = -3; j <= 3; j++) bar(49, j === -3 || j === 3 ? 3 : 0.9, 0, j * 9.6);
    win.position.set(94, 40, -52);
    win.lookAt(0, 10, -20);
    this.root.add(win);

    // the painting on the opposite wall
    const frame = new THREE.Group();
    frame.add(new THREE.Mesh(new THREE.PlaneGeometry(20, 30), mats.portrait));
    const gold = new THREE.MeshStandardMaterial({ color: 0x8a6a2c, metalness: 0.85, roughness: 0.35, vertexColors: true });
    for (const [w, h, x, y] of [
      [23, 2, 0, 15.8],
      [23, 2, 0, -15.8],
      [2, 33, -10.8, 0],
      [2, 33, 10.8, 0],
    ]) {
      const b = new THREE.Mesh(sculptBox(w, h, 1.2, { seg: 0.6, noise: 0.14, freq: 1.4 }), gold);
      b.position.set(x, y, 0.3);
      frame.add(b);
    }
    frame.position.set(-92, 30, -30);
    frame.lookAt(0, 16, -20);
    this.root.add(frame);

    // the Dollmaker, seated beyond the bench
    const skin = new THREE.MeshStandardMaterial({ color: 0x241d1a, roughness: 0.7, vertexColors: true });
    const coat = new THREE.MeshStandardMaterial({ color: 0x0b0a0d, roughness: 0.95, vertexColors: true });
    const torso = lathe([[0.001, 0], [30, 0], [28, 14], [22, 30], [9, 36], [6, 42], [0.001, 42]], 32, 5, 1.2);
    add(mesh(torso, coat, 0, -10, -136));
    const face = finalize(new THREE.SphereGeometry(12, 32, 24).scale(0.92, 1.12, 0.95), { ao: 0.3, aoHeight: 14 });
    this.head.add(mesh(face, skin, 0, 0, 0));
    const nose = finalize(new THREE.ConeGeometry(1.7, 5.5, 10), {});
    const n = mesh(nose, skin, 0, -1.5, 11.3);
    n.rotation.x = -0.25;
    this.head.add(n);
    const hair = finalize(new THREE.SphereGeometry(12.6, 40, 20, 0, TAU, 0, Math.PI * 0.5), {});
    const pos = hair.getAttribute("position");
    for (let i = 0; i < pos.count; i++) {
      const k = 1 + Math.sin(pos.getX(i) * 1.3) * Math.cos(pos.getZ(i) * 1.1) * 0.06;
      pos.setXYZ(i, pos.getX(i) * k, pos.getY(i) * 1.08 * k, pos.getZ(i) * k);
    }
    hair.computeVertexNormals();
    const h = mesh(hair, coat, 0, 2, -1);
    h.rotation.x = -0.35;
    this.head.add(h);
    this.glints = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.35, 0.5, 0.75) });
    const lensGeo = new THREE.CircleGeometry(2.55, 40);
    for (const s of [-1, 1]) {
      const rim = mesh(colored(new THREE.TorusGeometry(2.8, 0.22, 8, 48), 1), mats.iron, s * 4.1, 1.2, 11.6);
      this.head.add(rim);
      const lens = new THREE.Mesh(lensGeo, new THREE.MeshStandardMaterial({ color: 0x0a1018, metalness: 0.9, roughness: 0.05 }));
      lens.position.set(s * 4.1, 1.2, 11.55);
      this.head.add(lens);
      const glint = new THREE.Mesh(new THREE.CircleGeometry(0.34, 16), this.glints);
      glint.position.set(s * 4.1 + 0.9, 2.1, 11.62);
      this.head.add(glint);
    }
    const bridge = mesh(colored(new THREE.BoxGeometry(2.6, 0.3, 0.3), 1), mats.iron, 0, 1.6, 11.7);
    this.head.add(bridge);
    this.head.position.set(0, 42, -132);
    add(this.head);
    // hands resting on the bench, curled toward the little world
    for (const s of [-1, 1]) {
      const parts: THREE.BufferGeometry[] = [sculptBox(13, 5, 12, { seg: 0.7, bevel: 2, noise: 0.4, freq: 0.3 })];
      for (let f = 0; f < 4; f++) {
        const x = -4.8 + f * 3.2;
        parts.push(
          taperedTube(
            [new THREE.Vector3(x, 0.6, 5), new THREE.Vector3(x * 1.04, 3, 11), new THREE.Vector3(x * 1.07, 1.2, 16), new THREE.Vector3(x * 1.08, -1.6, 18)],
            1.7,
            1.15,
            10,
            22,
            f,
            0.14,
          ),
        );
      }
      parts.push(taperedTube([new THREE.Vector3(-s * 6, 0, 0), new THREE.Vector3(-s * 10, 1, 6), new THREE.Vector3(-s * 10, -1, 11)], 2, 1.3, 10, 14, 9, 0.14));
      const hand = mesh(mergeGeometries(parts)!, skin, s * 34, -3.6, -92);
      hand.rotation.y = -s * 0.3;
      add(hand);
      add(mesh(taperedTube([new THREE.Vector3(s * 34, -3, -96), new THREE.Vector3(s * 38, 6, -112), new THREE.Vector3(s * 24, 18, -130)], 6, 9, 14, 24, 3, 0.12), coat, 0, 0, 0));
    }

    // overhanging boughs and twine: defocused foreground as the camera passes
    const bark = mats.bark;
    const boughs: [number, number, number, number][] = [
      [-12.4, 4.4, 30.5, 1],
      [12.4, 4.9, 20, -1],
      [-12.4, 5.0, 4.5, 1],
    ];
    for (const [x, y, z, s] of boughs) {
      const pts = [
        new THREE.Vector3(x, y - 2.6, z),
        new THREE.Vector3(x + s * 2.6, y, z - 0.6),
        new THREE.Vector3(x + s * 6.2, y + 0.3, z + 0.4),
        new THREE.Vector3(x + s * 9.6, y - 0.5, z - 0.2),
      ];
      const parts = [taperedTube(pts, 0.34, 0.03, 8, 40, x + z)];
      for (let i = 0; i < 7; i++) {
        const t = 0.3 + i * 0.1;
        const p = new THREE.CatmullRomCurve3(pts).getPointAt(t);
        parts.push(taperedTube([p, p.clone().add(new THREE.Vector3(rng.range(-0.4, 0.4), rng.range(-1.1, -0.3), rng.range(-0.7, 0.7)))], 0.035, 0.008, 4, 6, i));
      }
      const b = mesh(mergeGeometries(parts)!, bark, 0, 0, 0);
      b.layers.enable(LAYER_STATIC);
      add(b, true);
    }
    // loose portrait sketches pinned flat on the bench
    for (let i = 0; i < 6; i++) {
      const sheet = bakeAO(new THREE.PlaneGeometry(7, 10, 2, 2).rotateX(-Math.PI / 2), { ao: 0 });
      const paper = new THREE.MeshStandardMaterial({ map: tex.portrait, color: 0x8d8576, roughness: 0.9 });
      const s = mesh(sheet, paper, (i % 2 ? 1 : -1) * rng.range(20, 30), -6.3 + i * 0.01, rng.range(-60, 45));
      s.rotation.y = rng.range(-0.7, 0.7);
      add(s);
    }
    // dust-laden twine from the rafters
    const twineMat = new THREE.MeshStandardMaterial({ color: 0x3a3128, roughness: 1, vertexColors: true });
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * TAU;
      const r = rng.range(19, 46);
      const x = Math.cos(a) * r;
      const z = -18 + Math.sin(a) * r * 1.3;
      const len = rng.range(16, 44);
      add(mesh(colored(new THREE.CylinderGeometry(0.06, 0.06, len, 4), 1), twineMat, x, 62 - len / 2, z));
      const weight = mesh(lathe([[0.001, -1], [0.6, -0.6], [0.45, 0.4], [0.1, 0.9]], 12, i), mats.brass, x, 62 - len - 0.6, z);
      add(weight);
    }
  }

  /** dawn: 0 night → 1 morning. */
  update(t: number, dawn: number, lookAt: THREE.Vector3) {
    this.sky.uniforms.uDawn.value = dawn;
    this.window.uniforms.uDawn.value = dawn;
    const dx = lookAt.x - this.head.position.x;
    const dz = lookAt.z - this.head.position.z;
    this.head.rotation.y = Math.atan2(dx, dz) * 0.7;
    this.head.rotation.x = 0.18 + Math.sin(t * 0.45) * 0.015 - dawn * 0.22;
    this.head.position.y = 42 + Math.sin(t * 0.45) * 0.35;
    this.glints.color.setRGB(0.35 + dawn * 2.2, 0.5 + dawn * 1.3, 0.75 + dawn * 0.2);
  }
}
