// Faceted low-poly sky dome, sunlit 3D sun disc, and wrapping triangulated clouds.

import * as THREE from 'three';
import { SUN_DIR } from '../core/constants.js';
import { facetize } from './lowpoly.js';

export class LowPolySky {
  constructor() {
    this.group = new THREE.Group();

    // Faceted gradient sky sphere (rotates with world horizon -> flips seamlessly during loops!)
    const domeGeo = new THREE.IcosahedronGeometry(680, 3).toNonIndexed();
    const pos = domeGeo.attributes.position;
    const colors = new Float32Array(pos.count * 3);

    const zenith = new THREE.Color(0x0d4185);
    const midSky = new THREE.Color(0x2d8ee0);
    const horizon = new THREE.Color(0xbce8ff);
    const deepBelow = new THREE.Color(0x0c4a82);
    const tmp = new THREE.Color();

    for (let i = 0; i < pos.count; i += 3) {
      const avgY = ((pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3) / 680;
      const jitter = ((Math.sin(i * 9.37) * 43758.5) % 1) * 0.018 - 0.009;
      if (avgY >= 0) {
        const t = Math.pow(Math.min(1, avgY), 0.72);
        if (t < 0.45) {
          tmp.copy(horizon).lerp(midSky, t / 0.45);
        } else {
          tmp.copy(midSky).lerp(zenith, (t - 0.45) / 0.55);
        }
      } else {
        tmp.copy(horizon).lerp(deepBelow, Math.min(1, -avgY * 2.2));
      }
      tmp.offsetHSL(0, 0, jitter);
      for (let k = 0; k < 3; k++) {
        const idx = (i + k) * 3;
        colors[idx] = tmp.r;
        colors[idx + 1] = tmp.g;
        colors[idx + 2] = tmp.b;
      }
    }
    domeGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const domeMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      color: 0xffffff,
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
    });
    this.domeMat = domeMat;
    this.dome = new THREE.Mesh(domeGeo, domeMat);
    // Rotate only around Y so horizon color gradient stays strictly level
    this.dome.rotation.y = 0.42;
    this.group.add(this.dome);

    // Stratosphere / Deep-Space Starfield (fades in smoothly above 240m -> full space above 700m!)
    const starCount = 420;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const u = Math.sin(i * 12.9898) * 43758.5453;
      const v = Math.sin(i * 78.233) * 24634.6345;
      const theta = (u - Math.floor(u)) * Math.PI * 2;
      const phi = Math.acos(Math.max(-0.15, Math.min(1, (v - Math.floor(v)) * 1.15 - 0.15)));
      const r = 630;
      starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPos[i * 3 + 1] = r * Math.cos(phi);
      starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    this.starMat = new THREE.PointsMaterial({
      color: 0xe2f1ff,
      size: 3.4,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0,
      fog: false,
      depthWrite: false,
    });
    this.stars = new THREE.Points(starGeo, this.starMat);
    this.stars.visible = false;
    this.group.add(this.stars);

    // Thin glowing blue atmospheric horizon band visible from upper stratosphere / space
    const bandGeo = new THREE.CylinderGeometry(610, 610, 48, 32, 1, true);
    this.atmosMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      side: THREE.BackSide,
      transparent: true,
      opacity: 0,
      fog: false,
      depthWrite: false,
    });
    this.atmosBand = new THREE.Mesh(bandGeo, this.atmosMat);
    this.atmosBand.position.y = -32;
    this.atmosBand.visible = false;
    this.group.add(this.atmosBand);

    // Fixed 3D low-poly sun in SUN_DIR
    this.sunThreeDir = new THREE.Vector3(SUN_DIR[0], SUN_DIR[1], -SUN_DIR[2]).normalize();
    const sunGroup = new THREE.Group();
    const sunCore = new THREE.Mesh(
      new THREE.IcosahedronGeometry(26, 1),
      new THREE.MeshBasicMaterial({ color: 0xfff7c2, fog: false }),
    );
    const sunHalo = new THREE.Mesh(
      new THREE.IcosahedronGeometry(42, 1),
      new THREE.MeshBasicMaterial({
        color: 0xffd27a,
        transparent: true,
        opacity: 0.28,
        fog: false,
        depthWrite: false,
      }),
    );
    sunGroup.add(sunHalo, sunCore);
    sunGroup.position.copy(this.sunThreeDir).multiplyScalar(540);
    this.group.add(sunGroup);

    // Shared faceted cloud prototype builder
    this.cloudMeshes = new Map();
    this.cloudsContainer = new THREE.Group();
    this._dayCol = new THREE.Color(0xffffff);
    this._spaceCol = new THREE.Color(0x060b18);
  }

  buildCloudMesh(scale = 1.0, seed = 1) {
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      flatShading: true,
      roughness: 0.94,
      metalness: 0.0,
      emissive: 0xd9f0ff,
      emissiveIntensity: 0.28,
    });

    const puffs = [
      { x: 0, y: 0, z: 0, r: 9.5, sx: 1.5, sy: 0.58, sz: 1.15 },
      { x: -7.5, y: -0.9, z: 1.5, r: 6.5, sx: 1.25, sy: 0.55, sz: 1.0 },
      { x: 7.8, y: -0.8, z: -1.2, r: 6.8, sx: 1.3, sy: 0.55, sz: 1.05 },
      { x: 2.0, y: 2.8, z: 0.8, r: 5.8, sx: 1.15, sy: 0.65, sz: 1.0 },
      { x: -3.2, y: 2.1, z: -1.8, r: 4.8, sx: 1.1, sy: 0.6, sz: 0.95 },
    ];

    for (let i = 0; i < puffs.length; i++) {
      const pf = puffs[i];
      const geo = facetize(new THREE.IcosahedronGeometry(pf.r, 1), 0xf4f9ff, 0.035, seed + i * 17);
      const m = new THREE.Mesh(geo, mat);
      m.position.set(pf.x, pf.y, pf.z);
      m.scale.set(pf.sx, pf.sy, pf.sz);
      m.rotation.set(((seed + i) % 5) * 0.12, ((seed + i * 3) % 7) * 0.4, 0);
      g.add(m);
    }

    g.scale.setScalar(scale);
    return g;
  }

  update(camThreePos, simClouds, scene = null) {
    this.group.position.copy(camThreePos);

    // Smooth Stratosphere / Space visual transition above 240m!
    const alt = Math.max(0, camThreePos.y);
    const spaceFactor = Math.max(0, Math.min(1, (alt - 240) / 520));
    this.domeMat.color.copy(this._dayCol).lerp(this._spaceCol, spaceFactor);
    this.stars.visible = spaceFactor > 0.04;
    if (this.stars.visible) {
      this.starMat.opacity = Math.min(0.95, spaceFactor * 1.15);
    }
    this.atmosBand.visible = spaceFactor > 0.12;
    if (this.atmosBand.visible) {
      this.atmosMat.opacity = Math.min(0.42, (spaceFactor - 0.12) * 0.55);
      this.atmosBand.position.y = -28 - spaceFactor * 85;
    }
    if (scene?.fog) {
      scene.fog.color.setHex(0x88c9f2).lerp(this._spaceCol, spaceFactor);
    }

    for (const c of simClouds) {
      let mesh = this.cloudMeshes.get(c.id);
      if (!mesh) {
        mesh = this.buildCloudMesh(c.scale, c.seed);
        this.cloudMeshes.set(c.id, mesh);
        this.cloudsContainer.add(mesh);
      }
      mesh.position.set(c.pos[0], c.pos[1], -c.pos[2]);
    }
  }
}
