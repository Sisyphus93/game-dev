// The giant bedroom that holds the diorama: table, moonlit window, sleeping Ada, toys.
import * as THREE from "three";
import { DEG, mulberry32, polar } from "../math";
import { TABLE } from "../sim/layout";
import { flameGeometry, flameMaterial, glowMaterial, kelvinColor, WINDOW_CENTER, WINDOW_HALF, type Materials } from "../render/materials";
import { canvasTexture } from "../render/textures";
import { boxUV, lumpyBox, lumpyCylinder, taperTube, tint } from "./geo";
import type { LightSource } from "./build";

export class Room {
  readonly group = new THREE.Group();
  private blanket!: THREE.Mesh;
  private lids: THREE.Object3D[] = [];
  private stitches: THREE.Object3D[] = [];
  private adaHeadObj: THREE.Object3D | null = null;
  private eyes: THREE.Object3D[] = [];
  private skyMat!: THREE.MeshBasicMaterial;
  private dawnSky!: THREE.MeshBasicMaterial;
  private rnd = mulberry32(99);
  readonly adaFace = new THREE.Vector3();
  readonly lights: LightSource[] = [];

  constructor(private mat: Materials) {
    this.table();
    this.walls();
    this.window();
    this.bed();
    this.props();
  }

  private mesh(geo: THREE.BufferGeometry, mat: THREE.Material, color?: THREE.ColorRepresentation, uv = 0.4, shadow = false) {
    let g = geo.index ? geo.toNonIndexed() : geo;
    if (uv > 0) g = boxUV(g, uv);
    if (color !== undefined) tint(g, color, 0.1, 0.25, 2);
    else if (!g.attributes.color) tint(g, 0xffffff, 0, 0);
    const m = new THREE.Mesh(g, mat);
    m.castShadow = shadow;
    m.receiveShadow = true;
    return m;
  }

  private table() {
    const M = this.mat;
    const top = this.mesh(new THREE.CylinderGeometry(TABLE.r, TABLE.r, 1.4, 96, 1), M.tableWood, 0xbfa08a, 0.085);
    top.position.y = TABLE.top - 0.7;
    this.group.add(top);
    const edge = this.mesh(new THREE.TorusGeometry(TABLE.r, 0.34, 10, 128), M.tableWood, 0x9a7a66, 0.2);
    edge.rotation.x = Math.PI / 2;
    edge.position.y = TABLE.top - 0.34;
    this.group.add(edge);
    const skirt = this.mesh(new THREE.CylinderGeometry(TABLE.r - 2, TABLE.r - 2, 2.5, 64, 1, true), M.tableWood, 0x6a5044, 0.2);
    skirt.position.y = TABLE.top - 2.6;
    this.group.add(skirt);
  }

  private walls() {
    const wallTex = this.mat.wallpaper.map!;
    const g = new THREE.CylinderGeometry(84, 84, 90, 64, 1, true);
    const uv = g.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 26, uv.getY(i) * 5);
    const wall = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: wallTex, side: THREE.BackSide, color: new THREE.Color(0x222033) }));
    wall.position.y = 18;
    this.group.add(wall);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(84, 48), new THREE.MeshBasicMaterial({ color: 0x07060a }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -27;
    this.group.add(floor);
  }

  private skyTexture(dawn: boolean) {
    const rnd = mulberry32(dawn ? 7 : 8);
    return canvasTexture(256, 340, (g) => {
      const grad = g.createLinearGradient(0, 0, 0, 340);
      if (dawn) {
        grad.addColorStop(0, "#3d4f8a");
        grad.addColorStop(0.55, "#e0907a");
        grad.addColorStop(1, "#ffd59a");
      } else {
        grad.addColorStop(0, "#0b1330");
        grad.addColorStop(0.6, "#21386a");
        grad.addColorStop(1, "#3d5c8c");
      }
      g.fillStyle = grad;
      g.fillRect(0, 0, 256, 340);
      if (!dawn) {
        for (let i = 0; i < 160; i++) {
          g.fillStyle = `rgba(220,230,255,${rnd() * 0.8})`;
          g.fillRect(rnd() * 256, rnd() * 240, rnd() < 0.1 ? 2 : 1, rnd() < 0.1 ? 2 : 1);
        }
      }
      for (let i = 0; i < 60; i++) {
        const x = rnd() * 300 - 20;
        const y = 90 + rnd() * 200;
        const rr = 14 + rnd() * 36;
        const cg = g.createRadialGradient(x, y, 0, x, y, rr);
        cg.addColorStop(0, dawn ? "rgba(255,190,170,0.22)" : "rgba(120,150,210,0.16)");
        cg.addColorStop(1, "rgba(0,0,0,0)");
        g.fillStyle = cg;
        g.fillRect(x - rr, y - rr, rr * 2, rr * 2);
      }
      // rooftops of a real town outside
      g.fillStyle = dawn ? "#3a2838" : "#060915";
      let x = 0;
      while (x < 256) {
        const w = 14 + rnd() * 30;
        const h = 18 + rnd() * 34;
        g.fillRect(x, 340 - h, w, h);
        g.beginPath();
        g.moveTo(x, 340 - h);
        g.lineTo(x + w / 2, 340 - h - 14);
        g.lineTo(x + w, 340 - h);
        g.fill();
        x += w;
      }
    });
  }

  private window() {
    const g = new THREE.Group();
    g.position.copy(WINDOW_CENTER);
    g.lookAt(0, 0, 0);
    const w = WINDOW_HALF.x * 2;
    const h = WINDOW_HALF.y * 2;
    this.skyMat = new THREE.MeshBasicMaterial({ map: this.skyTexture(false), color: new THREE.Color(1.25, 1.3, 1.45) });
    const sky = new THREE.Mesh(new THREE.PlaneGeometry(w, h), this.skyMat);
    sky.position.z = -1;
    g.add(sky);
    this.dawnSky = new THREE.MeshBasicMaterial({ map: this.skyTexture(true), color: new THREE.Color(2.1, 1.7, 1.5), transparent: true, opacity: 0, depthWrite: false });
    const dawn = new THREE.Mesh(new THREE.PlaneGeometry(w, h), this.dawnSky);
    dawn.position.z = -0.9;
    g.add(dawn);
    const moon = new THREE.Mesh(new THREE.CircleGeometry(3.6, 48), glowMaterial(kelvinColor(7600), 3.2));
    moon.position.set(3.5, 3, -0.6);
    g.add(moon);
    const halo = canvasTexture(128, 128, (c) => {
      const gr = c.createRadialGradient(64, 64, 8, 64, 64, 64);
      gr.addColorStop(0, "rgba(190,210,255,0.7)");
      gr.addColorStop(1, "rgba(190,210,255,0)");
      c.fillStyle = gr;
      c.fillRect(0, 0, 128, 128);
    });
    const haloMesh = new THREE.Mesh(new THREE.PlaneGeometry(18, 18), new THREE.MeshBasicMaterial({ map: halo, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    haloMesh.position.set(3.5, 3, -0.55);
    g.add(haloMesh);
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x2b1e1c, roughness: 0.6 });
    const bar = (bw: number, bh: number, x: number, y: number, t = 0.9) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, t), frameMat);
      m.position.set(x, y, 0);
      g.add(m);
    };
    for (let i = 0; i <= 3; i++) bar(i === 0 || i === 3 ? 2.4 : 1.0, h + 2, -w / 2 + (i * w) / 3, 0);
    for (let j = 0; j <= 4; j++) bar(w + 2.4, j === 0 || j === 4 ? 2.4 : 0.9, 0, -h / 2 + (j * h) / 4);
    bar(w + 8, 1.6, 0, -h / 2 - 1.8, 3);
    const curtainMat = new THREE.MeshStandardMaterial({ color: 0x3a1622, roughness: 1, side: THREE.DoubleSide });
    for (const s of [-1, 1]) {
      const c = new THREE.PlaneGeometry(9, h + 12, 36, 20);
      const p = c.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i);
        const y = p.getY(i);
        const pinch = 1 - Math.max(0, 1 - Math.abs(y + 6) / 9) * 0.45;
        p.setXYZ(i, x * pinch + s * (1 - pinch) * 3, y, Math.sin(x * 2.3) * 0.7 + Math.sin(x * 4.1 + y * 0.1) * 0.25);
      }
      c.computeVertexNormals();
      const m = new THREE.Mesh(c, curtainMat);
      m.position.set(s * (w / 2 + 4), -2, 1.4);
      g.add(m);
    }
    this.group.add(g);
  }

  private bed() {
    const M = this.mat;
    const bed = new THREE.Group();
    const [bx, , bz] = polar(47, 108);
    bed.position.set(bx, -6, bz);
    bed.rotation.y = 108 * DEG + Math.PI; // local +z faces the table
    this.group.add(bed);
    const add = (m: THREE.Object3D, x: number, y: number, z: number) => {
      m.position.set(x, y, z);
      bed.add(m);
      return m;
    };
    add(this.mesh(lumpyBox(34, 4, 18, 0.15, 3, 0.8, 0.5), M.wood, 0x6a4636, 0.12), 0, -1, 0);
    add(this.mesh(lumpyBox(33, 3.4, 17, 0.25, 4, 1.4, 0.6), M.paper, 0x8a8694, 0.1), 0, 2.4, 0);
    add(this.mesh(lumpyBox(1.8, 19, 20, 0.2, 5, 0.8, 0.5), M.wood, 0x5a3a2c, 0.12), -17.6, 4.5, 0);
    for (const z of [-9.5, 9.5]) add(this.mesh(new THREE.SphereGeometry(1.4, 16, 12), M.wood, 0x7a5040, 0.2), -17.6, 15, z);
    add(this.mesh(lumpyBox(9, 2.6, 13, 0.35, 6, 1.2, 0.7), M.paper, 0xb8b4c4, 0.14), -11.5, 5.2, 0);
    // Ada
    const head = this.adaHead(add);
    this.adaHeadObj = head;
    // the quilt over her
    const q = new THREE.PlaneGeometry(24, 19, 80, 60);
    q.rotateX(-Math.PI / 2);
    const p = q.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const z = p.getZ(i);
      const body = Math.exp(-(z * z) / 12) * Math.exp(-((x - 0) * (x - 0)) / 110) * 4.2;
      const shoulder = Math.exp(-((x + 9) ** 2) / 8) * Math.exp(-(z * z) / 20) * 1.2;
      const fold = Math.sin(x * 0.9 + z * 0.4) * 0.25 + Math.sin(z * 1.7 - x * 0.3) * 0.18;
      const edge = Math.max(0, Math.abs(z) - 8) * -2.6;
      p.setY(i, body + shoulder + fold + edge);
    }
    q.computeVertexNormals();
    const uv = q.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 3, uv.getY(i) * 2.5);
    tint(q, 0xffffff, 0, 0);
    this.blanket = new THREE.Mesh(q, this.mat.quilt);
    this.blanket.position.set(3.5, 4.3, 0);
    bed.add(this.blanket);
    bed.updateMatrixWorld(true);
    head.localToWorld(this.adaFace.set(0, 0.2, 3.7));
    // a bedside night-light
    const [nx, , nz] = polar(36, 127);
    this.lights.push({ pos: new THREE.Vector3(nx, 6, nz), color: kelvinColor(2400), intensity: 60, range: 40, seed: 5, active: true, priority: 0.2 });
  }

  private adaHead(add: (m: THREE.Object3D, x: number, y: number, z: number) => THREE.Object3D) {
    const skin = new THREE.MeshStandardMaterial({ color: 0xc99a86, roughness: 0.75, emissive: 0x140807 });
    const lidMat = new THREE.MeshStandardMaterial({ color: 0xbd8a7a, roughness: 0.7, emissive: 0x100605 });
    const lashMat = new THREE.MeshStandardMaterial({ color: 0x2a140e, roughness: 0.6 });
    const hairMat = new THREE.MeshStandardMaterial({ color: 0x3a2014, roughness: 0.48, side: THREE.DoubleSide });
    const head = new THREE.Group();
    add(head, -10.6, 8.6, 0.6);
    head.rotation.set(-0.48, 0, 0.1);
    const skull = new THREE.Mesh(new THREE.SphereGeometry(3.4, 48, 36), skin);
    skull.scale.set(1, 1.04, 0.96);
    head.add(skull);
    // hair: a ridged cap over the crown and back of the head (face is at +z)
    const ridged = (g: THREE.SphereGeometry) => {
      const p = g.attributes.position as THREE.BufferAttribute;
      const v = new THREE.Vector3();
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i);
        const a = Math.atan2(v.x, v.z);
        const k = 1 + Math.sin(a * 46 + v.y * 2.4) * 0.008 + Math.sin(a * 13 - v.y * 3.1) * 0.012;
        p.setXYZ(i, v.x * k, v.y * k * 1.04, v.z * k * 0.97);
      }
      g.computeVertexNormals();
      return g;
    };
    const crown = new THREE.Mesh(ridged(new THREE.SphereGeometry(3.55, 96, 20, 0, Math.PI * 2, 0, Math.PI * 0.27)), hairMat);
    crown.rotation.x = -0.18;
    head.add(crown);
    head.add(new THREE.Mesh(ridged(new THREE.SphereGeometry(3.52, 96, 32, Math.PI * 0.86, Math.PI * 1.28, Math.PI * 0.2, Math.PI * 0.52)), hairMat));
    // locks sweeping from the parting, down past the cheeks and onto the pillow
    const onSphere = (theta: number, phi: number, r: number) => new THREE.Vector3(-r * Math.cos(phi) * Math.sin(theta), r * Math.cos(theta) * 1.04, r * Math.sin(phi) * Math.sin(theta) * 0.97);
    for (let i = 0; i < 56; i++) {
      const s = i % 2 === 0 ? 1 : -1;
      const u = this.rnd();
      const back = this.rnd() * 0.9;
      const p0 = onSphere(Math.PI * (0.05 + u * 0.12), Math.PI / 2 + s * 0.3 + s * back * 1.4, 3.6);
      const p1 = onSphere(Math.PI * (0.3 + u * 0.08), Math.PI / 2 + s * (0.85 + back * 1.3), 3.72);
      const p2 = onSphere(Math.PI * (0.55 + u * 0.1), Math.PI / 2 + s * (1.2 + back * 1.1), 3.75);
      const p3 = p2.clone().multiply(new THREE.Vector3(1.18 + this.rnd() * 0.25, 1, 1.0)).add(new THREE.Vector3(s * this.rnd(), -1.6 - this.rnd() * 1.4, (this.rnd() - 0.5) * 1.2 - 0.6));
      head.add(new THREE.Mesh(taperTube([p0, p1, p2, p3], 0.17 + this.rnd() * 0.12, 0.03, 6, 22, 0.35, i), hairMat));
    }
    for (const s of [-1, 1]) {
      const eye = new THREE.Group();
      eye.position.set(s * 1.22, 0.1, 2.93);
      const white = new THREE.Mesh(new THREE.SphereGeometry(0.44, 24, 18), new THREE.MeshStandardMaterial({ color: 0xd6d2ca, roughness: 0.18 }));
      const iris = new THREE.Mesh(new THREE.SphereGeometry(0.22, 20, 14), new THREE.MeshStandardMaterial({ color: 0x3f6474, roughness: 0.08, emissive: 0x0a1a20 }));
      iris.position.z = 0.4;
      iris.scale.z = 0.35;
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.1, 14, 10), new THREE.MeshStandardMaterial({ color: 0x07070a, roughness: 0.05 }));
      pupil.position.z = 0.47;
      pupil.scale.z = 0.4;
      const glint = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), glowMaterial(0xffffff, 1.6));
      glint.position.set(0.08, 0.1, 0.5);
      eye.add(white, iris, pupil, glint);
      head.add(eye);
      this.eyes.push(eye);
      // lid hinged on the eye centre, closed over the whole front of the eyeball
      const lid = new THREE.Group();
      lid.position.copy(eye.position);
      const shell = new THREE.Mesh(new THREE.SphereGeometry(0.53, 24, 18, 0, Math.PI), lidMat);
      shell.scale.set(1.12, 0.98, 1.06);
      const lash = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.055, 6, 24, Math.PI * 0.8), lashMat);
      lash.rotation.z = Math.PI * 1.1;
      lash.position.set(0, -0.02, 0.28);
      lid.add(shell, lash);
      head.add(lid);
      this.lids.push(lid);
      const brow = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.07, 6, 18, Math.PI * 0.6), lashMat);
      brow.position.set(s * 1.28, 0.65, 3.08);
      brow.rotation.z = Math.PI * 0.2;
      head.add(brow);
      const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.55, 16, 12), new THREE.MeshStandardMaterial({ color: 0xc4766c, roughness: 0.8, transparent: true, opacity: 0.55 }));
      cheek.position.set(s * 1.75, -0.8, 2.7);
      cheek.scale.set(1, 0.7, 0.35);
      cheek.lookAt(cheek.position.clone().multiplyScalar(2));
      head.add(cheek);
    }
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.4, 16, 12), skin);
    nose.position.set(0, -0.55, 3.2);
    nose.scale.set(0.75, 1.0, 0.9);
    head.add(nose);
    const mouth = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.09, 8, 18, Math.PI * 0.55), new THREE.MeshStandardMaterial({ color: 0x8a3a44, roughness: 0.5 }));
    mouth.position.set(0, -1.02, 3.1);
    mouth.rotation.set(0.25, 0, Math.PI * 1.22);
    head.add(mouth);
    // red stitches sealing her eyes: the Seamstress's work
    const stitchMat = glowMaterial(0xc01828, 1.1);
    for (const s of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        const st = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.6, 0.06), stitchMat);
        st.position.set(s * 1.22 - 0.33 + i * 0.22, 0.02, 3.55);
        st.rotation.z = i % 2 ? 0.55 : -0.55;
        head.add(st);
        this.stitches.push(st);
      }
    }
    return head;
  }

  private props() {
    const M = this.mat;
    // toy blocks spelling ADA
    const letters = ["A", "D", "A"];
    const cols = ["#8a2838", "#2a5670", "#7a6228"];
    letters.forEach((ch, i) => {
      const tex = canvasTexture(128, 128, (g) => {
        g.fillStyle = "#d9c7a0";
        g.fillRect(0, 0, 128, 128);
        g.strokeStyle = cols[i];
        g.lineWidth = 12;
        g.strokeRect(8, 8, 112, 112);
        g.fillStyle = cols[i];
        g.font = "bold 82px Georgia, serif";
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillText(ch, 64, 70);
      });
      const b = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.6, 2.6), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 }));
      const [x, , z] = polar(23.2, 138 + i * 7);
      b.position.set(x, TABLE.top + 1.3 + (i === 1 ? 2.6 : 0), z);
      if (i === 1) {
        const [x0, , z0] = polar(23.2, 138);
        const [x2, , z2] = polar(23.2, 152);
        b.position.set((x0 + x2) / 2, TABLE.top + 3.9, (z0 + z2) / 2);
      }
      b.rotation.y = (138 + i * 7) * DEG + (this.rnd() - 0.5) * 0.4;
      b.castShadow = b.receiveShadow = true;
      this.group.add(b);
    });
    // the open sewing box
    const box = new THREE.Group();
    const [sx, , sz] = polar(22.5, -102);
    box.position.set(sx, TABLE.top, sz);
    box.rotation.y = -102 * DEG;
    this.group.add(box);
    const put = (m: THREE.Object3D, x: number, y: number, z: number) => {
      m.position.set(x, y, z);
      box.add(m);
      return m;
    };
    for (const [w, h, d, x, y, z] of [
      [8, 0.3, 5, 0, 0.15, 0],
      [8, 2.2, 0.3, 0, 1.2, 2.5],
      [8, 2.2, 0.3, 0, 1.2, -2.5],
      [0.3, 2.2, 5, 4, 1.2, 0],
      [0.3, 2.2, 5, -4, 1.2, 0],
    ]) put(this.mesh(lumpyBox(w, h, d, 0.04, w + z, 0.1, 1.5), M.wood, 0x6b3f30, 0.3, true), x, y, z);
    put(this.mesh(new THREE.BoxGeometry(7.6, 0.1, 4.6), M.felt, 0x6a1a2a, 0.4), 0, 0.35, 0);
    const lid = this.mesh(lumpyBox(8.2, 0.4, 5.2, 0.04, 8, 0.1, 1.5), M.wood, 0x5a3428, 0.3, true);
    put(lid, 0, 4.4, 3.4);
    lid.rotation.x = -1.95;
    for (let i = 0; i < 6; i++) {
      const col = [0x9c1f2e, 0x1f5a6e, 0xb59a4a, 0x4a2a6a, 0xd8cfc0, 0x2f6a44][i];
      const spool = new THREE.Group();
      spool.add(this.mesh(new THREE.CylinderGeometry(0.62, 0.62, 1.1, 24), M.thread, col, 0.8, true));
      for (const s of [-1, 1]) {
        const f = this.mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.18, 24), M.wood, 0xc9a070, 0.8, true);
        f.position.y = s * 0.62;
        spool.add(f);
      }
      put(spool, -2.8 + (i % 3) * 1.8, 1.0 + (i > 2 ? 0.0 : 0), -1.1 + Math.floor(i / 3) * 2.1);
      if (i === 4) spool.rotation.z = Math.PI / 2;
    }
    for (let i = 0; i < 7; i++) {
      const n = this.mesh(new THREE.CylinderGeometry(0.03, 0.09, 6 + this.rnd() * 3, 8), M.thimble, 0xffffff, 1.5, true);
      put(n, 1.8 + this.rnd() * 1.6, 2.6, -1.4 + this.rnd() * 2.8);
      n.rotation.set((this.rnd() - 0.5) * 0.7, 0, (this.rnd() - 0.5) * 0.9);
    }
    // giant scissors lying on the table
    const scis = new THREE.Group();
    const [cx, , cz] = polar(23.5, -62);
    scis.position.set(cx, TABLE.top + 0.25, cz);
    scis.rotation.y = 0.5;
    for (const s of [-1, 1]) {
      const blade = this.mesh(lumpyCylinder(0.04, 0.42, 6.5, 8, 0, 1, 1), M.thimble, 0xffffff, 1, true);
      blade.rotation.set(0, 0, Math.PI / 2);
      blade.rotation.y = s * 0.17;
      blade.position.set(-2.6, 0, s * 0.55);
      scis.add(blade);
      const ring = this.mesh(new THREE.TorusGeometry(1.05, 0.26, 10, 28), M.brass, 0xc9a86a, 0.8, true);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(2.4, 0, s * 1.35);
      scis.add(ring);
    }
    scis.add(this.mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.6, 12), M.iron, 0xffffff, 1, true));
    this.group.add(scis);
    // a tall candle stub at the table's edge
    const [kx, , kz] = polar(23, 76);
    const candle = this.mesh(lumpyCylinder(1.1, 1.3, 6.5, 24, 0.1, 4, 8), M.wax, 0xe6d4ac, 0.5, true);
    candle.position.set(kx, TABLE.top + 3.25, kz);
    this.group.add(candle);
    for (let i = 0; i < 14; i++) {
      const a = this.rnd() * 6.3;
      const len = 0.6 + this.rnd() * 3;
      const drip = this.mesh(new THREE.CapsuleGeometry(0.14 + this.rnd() * 0.1, len, 4, 8), M.wax, 0xf0e0b8, 1);
      drip.position.set(kx + Math.cos(a) * 1.13, TABLE.top + 6.5 - len / 2 - 0.1, kz + Math.sin(a) * 1.13);
      this.group.add(drip);
    }
    const flame = new THREE.Mesh(flameGeometry(), flameMaterial());
    flame.position.set(kx, TABLE.top + 6.6, kz);
    flame.scale.setScalar(1.3);
    this.group.add(flame);
    this.lights.push({ pos: new THREE.Vector3(kx, TABLE.top + 7.6, kz), color: kelvinColor(1900), intensity: 45, range: 24, seed: 11, active: true, priority: 0.6 });
    // alarm clock stopped at 3:33
    const clock = new THREE.Group();
    const [ax, , az] = polar(40, 45);
    clock.position.set(ax, 0, az);
    clock.lookAt(0, 0, 0);
    const face = canvasTexture(256, 256, (g) => {
      g.fillStyle = "#e6dcc2";
      g.beginPath();
      g.arc(128, 128, 126, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#2a1c18";
      g.font = "bold 26px Georgia, serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      for (let i = 1; i <= 12; i++) g.fillText(String(i), 128 + Math.sin((i / 12) * 6.283) * 96, 128 - Math.cos((i / 12) * 6.283) * 96);
      g.strokeStyle = "#2a1c18";
      g.lineCap = "round";
      const hand = (a: number, l: number, w: number) => {
        g.lineWidth = w;
        g.beginPath();
        g.moveTo(128, 128);
        g.lineTo(128 + Math.sin(a) * l, 128 - Math.cos(a) * l);
        g.stroke();
      };
      hand(((3.55) / 12) * 6.283, 56, 9);
      hand((33 / 60) * 6.283, 84, 5);
    });
    const body = this.mesh(new THREE.CylinderGeometry(6, 6, 3, 40), M.brass, 0x9a6a48, 0.2);
    body.rotation.x = Math.PI / 2;
    clock.add(body);
    const dial = new THREE.Mesh(new THREE.CircleGeometry(5.3, 48), new THREE.MeshStandardMaterial({ map: face, roughness: 0.4, emissive: 0x15120c }));
    dial.position.z = 1.55;
    clock.add(dial);
    for (const s of [-1, 1]) {
      const b = this.mesh(new THREE.SphereGeometry(2.2, 20, 14, 0, Math.PI * 2, 0, Math.PI / 2), M.brass, 0xc9a45c, 0.3);
      b.position.set(s * 4.2, 5.6, 0);
      b.rotation.z = -s * 0.55;
      clock.add(b);
      const leg = this.mesh(new THREE.CylinderGeometry(0.4, 0.3, 3, 8), M.brass, 0x8a6a40, 0.4);
      leg.position.set(s * 4.2, -5.6, 0);
      leg.rotation.z = s * 0.45;
      clock.add(leg);
    }
    this.group.add(clock);
    // a rocking horse, only a silhouette
    const horse = new THREE.Group();
    const [hx, , hz] = polar(52, -128);
    horse.position.set(hx, -8, hz);
    horse.lookAt(0, -8, 0);
    horse.rotateY(Math.PI / 2);
    const dk = new THREE.MeshStandardMaterial({ color: 0x1b1218, roughness: 0.7 });
    const part = (g: THREE.BufferGeometry, x: number, y: number, z: number, rz = 0) => {
      const m = new THREE.Mesh(g, dk);
      m.position.set(x, y, z);
      m.rotation.z = rz;
      horse.add(m);
    };
    part(new THREE.CapsuleGeometry(4, 8, 6, 16), 0, 12, 0, Math.PI / 2);
    part(new THREE.CapsuleGeometry(2, 7, 6, 12), 7, 17, 0, -0.6);
    part(new THREE.CapsuleGeometry(1.7, 4, 6, 12), 10.5, 20.5, 0, -1.9);
    for (const z of [-2.5, 2.5]) {
      part(new THREE.CylinderGeometry(0.9, 0.7, 10, 8), 4.5, 5, z, 0.35);
      part(new THREE.CylinderGeometry(0.9, 0.7, 10, 8), -4.5, 5, z, -0.35);
      part(new THREE.TorusGeometry(14, 0.7, 8, 40, Math.PI * 0.42), 0, 13.6, z, Math.PI * 1.29);
    }
    this.group.add(horse);
    // stacked storybooks
    const [ux, , uz] = polar(24, -146);
    let y = TABLE.top;
    for (let i = 0; i < 4; i++) {
      const h = 0.8 + this.rnd() * 0.5;
      const b = this.mesh(lumpyBox(6 - i * 0.5, h, 4.4 - i * 0.3, 0.06, i + 30, 0.15, 1.5), M.felt, [0x5a2030, 0x23485a, 0x5a4a20, 0x2f2050][i], 0.4, true);
      b.position.set(ux, y + h / 2, uz);
      b.rotation.y = -146 * DEG + (this.rnd() - 0.5) * 0.5;
      this.group.add(b);
      y += h;
    }
  }

  /** stepped = stop-motion time; wake 0..1 drives the finale. */
  update(stepped: number, wake: number) {
    const breath = Math.sin(stepped * 1.25);
    this.blanket.scale.y = 1 + breath * 0.035;
    this.blanket.position.y = 4.3 + breath * 0.12;
    const open = Math.max(0, Math.min(1, (wake - 0.55) / 0.3));
    for (const st of this.stitches) st.visible = wake < 0.45;
    for (const e of this.eyes) e.visible = open > 0.02;
    for (const l of this.lids) {
      l.rotation.x = -open * 1.45;
      l.scale.setScalar(1 - open * 0.08);
    }
    if (this.adaHeadObj) this.adaHeadObj.rotation.x = -0.48 - open * 0.12 + breath * 0.012;
    this.dawnSky.opacity = Math.max(0, Math.min(1, wake * 1.4));
  }
}
