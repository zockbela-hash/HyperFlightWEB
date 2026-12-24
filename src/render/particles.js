// Faceted low-poly particle, explosion, water ring, and 6.5s Mushroom Cloud renderer.

import * as THREE from 'three';

const PARTICLE_COLORS = {
  fire: new THREE.Color(0xff7a18),
  smoke: new THREE.Color(0x94a3b8),
  debris: new THREE.Color(0x475569),
  splash: new THREE.Color(0xdcf5ff),
  dirt: new THREE.Color(0x8b5a2b),
  contrail: new THREE.Color(0xf8fbff),
};

export class LowPolyFX {
  constructor(maxParticles = 380) {
    this.group = new THREE.Group();
    this.maxParticles = maxParticles;

    // Instanced faceted icosahedrons for all non-ring particles
    const geo = new THREE.IcosahedronGeometry(0.75, 0);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
    });
    this.inst = new THREE.InstancedMesh(geo, mat, maxParticles);
    this.inst.frustumCulled = false;
    this.inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.inst.count = 0;
    this.group.add(this.inst);

    // Pool for expanding water rings
    this.ringMeshes = [];
    this.ringGeo = new THREE.RingGeometry(0.75, 1.0, 12);
    this.ringGeo.rotateX(-Math.PI / 2);

    // Pools for explosions & mushroom clouds
    this.explosionMeshes = new Map();
    this.mushroomMeshes = new Map();

    this._dummy = new THREE.Object3D();
    this._color = new THREE.Color();
    this._fireHot = new THREE.Color(0xfff099);
    this._fireCool = new THREE.Color(0xdc2626);
  }

  getRingMesh(idx) {
    if (!this.ringMeshes[idx]) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xe6faff,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const m = new THREE.Mesh(this.ringGeo, mat);
      this.group.add(m);
      this.ringMeshes[idx] = m;
    }
    return this.ringMeshes[idx];
  }

  buildMushroomGroup() {
    const g = new THREE.Group();

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.75, 1.0, 18),
      new THREE.MeshBasicMaterial({
        color: 0xe0f7ff,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.6;
    g.add(ring);

    const stemParts = [];
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(
        new THREE.CylinderGeometry(1.0, 1.15, 1.8, 7),
        new THREE.MeshStandardMaterial({
          color: 0xffaa33,
          flatShading: true,
          emissive: 0xff5500,
          emissiveIntensity: 0.55,
          transparent: true,
          opacity: 0.92,
        }),
      );
      g.add(m);
      stemParts.push(m);
    }

    const capDefs = [
      { dy: -4.0, baseR: 22.0, baseRy: 4.5 },
      { dy: 0.0, baseR: 28.0, baseRy: 6.0 },
      { dy: 5.0, baseR: 21.0, baseRy: 5.0 },
      { dy: 9.0, baseR: 12.0, baseRy: 3.5 },
    ];
    const capParts = capDefs.map((def) => {
      const geo = new THREE.IcosahedronGeometry(1.0, 1);
      const m = new THREE.Mesh(
        geo,
        new THREE.MeshStandardMaterial({
          color: 0xffd066,
          flatShading: true,
          emissive: 0xff6600,
          emissiveIntensity: 0.7,
          transparent: true,
          opacity: 0.95,
        }),
      );
      g.add(m);
      return { mesh: m, ...def };
    });

    g.userData = { ring, stemParts, capParts };
    return g;
  }

  update(sim) {
    let instIdx = 0;
    let ringIdx = 0;

    for (const pt of sim.particles) {
      const ratio = Math.max(0, pt.life / Math.max(0.01, pt.maxLife));
      const ageFrac = 1.0 - ratio;

      if (pt.kind === 'ring') {
        const rm = this.getRingMesh(ringIdx++);
        rm.visible = true;
        rm.position.set(pt.pos[0], 0.35, -pt.pos[2]);
        const radius = 1.8 + ageFrac * (pt.maxLife > 0.7 ? 24.0 : pt.maxLife > 0.45 ? 12.0 : 5.5);
        rm.scale.set(radius, 1, radius);
        rm.material.opacity = ratio * 0.85;
        continue;
      }

      if (instIdx >= this.maxParticles) continue;

      this._dummy.position.set(pt.pos[0], pt.pos[1], -pt.pos[2]);
      let scale = 0.7;
      if (pt.kind === 'smoke') {
        scale = 0.7 + ageFrac * 2.1;
        this._color.copy(PARTICLE_COLORS.smoke).multiplyScalar(0.55 + ratio * 0.55);
      } else if (pt.kind === 'fire') {
        scale = 0.65 + (1.0 - Math.abs(ageFrac - 0.3)) * 1.1;
        this._color.copy(this._fireHot).lerp(this._fireCool, ageFrac);
      } else if (pt.kind === 'contrail') {
        scale = 0.32 + ageFrac * 0.55;
        this._color.copy(PARTICLE_COLORS.contrail).multiplyScalar(0.65 + ratio * 0.35);
      } else if (pt.kind === 'splash') {
        scale = 0.45 + ratio * 0.75;
        this._color.copy(PARTICLE_COLORS.splash);
      } else {
        scale = 0.42 + ratio * 0.5;
        this._color.copy(PARTICLE_COLORS[pt.kind] || PARTICLE_COLORS.debris);
      }

      this._dummy.scale.setScalar(scale * Math.max(0.25, ratio + 0.15));
      this._dummy.rotation.set(ageFrac * 3.0, ageFrac * 2.2, pt.id * 0.7);
      this._dummy.updateMatrix();
      this.inst.setMatrixAt(instIdx, this._dummy.matrix);
      this.inst.setColorAt(instIdx, this._color);
      instIdx++;
    }

    this.inst.count = instIdx;
    this.inst.instanceMatrix.needsUpdate = true;
    if (this.inst.instanceColor) this.inst.instanceColor.needsUpdate = true;

    for (let i = ringIdx; i < this.ringMeshes.length; i++) {
      this.ringMeshes[i].visible = false;
    }

    // Explosions (layered faceted fireballs)
    const activeExp = new Set();
    for (const ex of sim.explosions) {
      activeExp.add(ex.id);
      let mesh = this.explosionMeshes.get(ex.id);
      if (!mesh) {
        mesh = new THREE.Mesh(
          new THREE.IcosahedronGeometry(1.0, 1),
          new THREE.MeshBasicMaterial({
            color: 0xffe066,
            transparent: true,
            opacity: 0.95,
          }),
        );
        const inner = new THREE.Mesh(
          new THREE.IcosahedronGeometry(0.62, 0),
          new THREE.MeshBasicMaterial({
            color: 0xffffff,
            transparent: true,
            opacity: 0.95,
          }),
        );
        mesh.add(inner);
        mesh.userData = { inner };
        this.explosionMeshes.set(ex.id, mesh);
        this.group.add(mesh);
      }
      const prog = 1.0 - ex.timer / Math.max(0.01, ex.maxTimer);
      const r = ex.radius * (0.45 + Math.pow(prog, 0.45) * 1.45);
      mesh.position.set(ex.pos[0], ex.pos[1], -ex.pos[2]);
      mesh.scale.setScalar(r);
      mesh.rotation.set(prog * 2.5, prog * 3.1, 0);
      mesh.material.color.copy(this._fireHot).lerp(this._fireCool, prog);
      mesh.material.opacity = Math.max(0, 1.0 - prog * prog);
      mesh.userData.inner.material.opacity = Math.max(0, 1.0 - prog * 1.8);
    }
    for (const [id, mesh] of this.explosionMeshes.entries()) {
      if (!activeExp.has(id)) {
        this.group.remove(mesh);
        mesh.geometry.dispose();
        mesh.material.dispose();
        mesh.userData.inner.geometry.dispose();
        mesh.userData.inner.material.dispose();
        this.explosionMeshes.delete(id);
      }
    }

    // 6.5s 3D Mushroom Clouds (Battleship Titan detonation!)
    const activeMc = new Set();
    for (const mc of sim.mushroomClouds) {
      activeMc.add(mc.id);
      let g = this.mushroomMeshes.get(mc.id);
      if (!g) {
        g = this.buildMushroomGroup();
        this.mushroomMeshes.set(mc.id, g);
        this.group.add(g);
      }
      g.position.set(mc.pos[0], 0, -mc.pos[2]);
      const prog = 1.0 - mc.timer / mc.maxTimer;
      const grow = Math.min(1.0, prog * 2.4);
      const stemTop = 4.0 + grow * 40.0 + prog * 10.0;
      const fade = Math.max(0.0, (prog - 0.72) / 0.28);

      const { ring, stemParts, capParts } = g.userData;
      if (prog < 0.45) {
        ring.visible = true;
        const rr = 12.0 + prog * 110.0;
        ring.scale.set(rr, rr, 1);
        ring.material.opacity = (1.0 - prog / 0.45) * 0.85;
      } else {
        ring.visible = false;
      }

      for (let i = 0; i < stemParts.length; i++) {
        const sm = stemParts[i];
        const sy = 2.5 + (stemTop - 4.0) * (i / 5.0);
        const sr = 5.5 + (i === 0 ? 2.0 : 0.0) + prog * 3.0;
        sm.position.set(0, sy, 0);
        sm.scale.set(sr, 5.2, sr);
        if (prog < 0.25) {
          sm.material.color.setHex(0xfff0aa);
          sm.material.emissive.setHex(0xff8800);
          sm.material.emissiveIntensity = 0.8;
        } else if (fade < 0.4) {
          sm.material.color.setHex(0xd97706);
          sm.material.emissive.setHex(0xb45309);
          sm.material.emissiveIntensity = 0.35;
        } else {
          sm.material.color.setHex(0x64748b);
          sm.material.emissive.setHex(0x1e293b);
          sm.material.emissiveIntensity = 0.05;
        }
        sm.material.opacity = Math.max(0, 1.0 - fade * 0.9);
      }

      for (let i = 0; i < capParts.length; i++) {
        const cp = capParts[i];
        const rw = cp.baseR * (0.45 + grow * 0.55 + prog * 0.25);
        const ryw = cp.baseRy * (0.5 + grow * 0.5);
        cp.mesh.position.set(0, stemTop + cp.dy, 0);
        cp.mesh.scale.set(rw, ryw * 1.4, rw);
        cp.mesh.rotation.y = prog * (0.6 + i * 0.2);

        if (prog < 0.22) {
          cp.mesh.material.color.setHex(0xffffcc);
          cp.mesh.material.emissive.setHex(0xffaa00);
          cp.mesh.material.emissiveIntensity = 0.9;
        } else if (prog < 0.65) {
          cp.mesh.material.color.setHex(i === 0 ? 0x991b1b : i === 3 ? 0xfef08a : 0xf97316);
          cp.mesh.material.emissive.setHex(i === 0 ? 0x450a0a : 0xea580c);
          cp.mesh.material.emissiveIntensity = i === 0 ? 0.25 : 0.6;
        } else {
          cp.mesh.material.color.setHex(i % 2 === 0 ? 0x64748b : 0x94a3b8);
          cp.mesh.material.emissive.setHex(0x7c2d12);
          cp.mesh.material.emissiveIntensity = Math.max(0, (1.0 - prog) * 0.4);
        }
        cp.mesh.material.opacity = Math.max(0, 1.0 - fade * 0.85);
      }
    }
    for (const [id, g] of this.mushroomMeshes.entries()) {
      if (!activeMc.has(id)) {
        this.group.remove(g);
        this.mushroomMeshes.delete(id);
      }
    }
  }
}
