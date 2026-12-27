import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import postFragment from './shaders/post.frag.glsl';

const COLORS = {
  ink: 0x141723,
  cyan: 0x36d8f2,
  pink: 0xff3e9d,
  gold: 0xffca50,
  white: 0xe9f5ff
};

const CHARACTER_STYLE = {
  doris: { coat: 0x9167b6, trim: 0xf5b5dc, skin: 0xe8bb9d, hair: 0xd4d4e2, accessory: 'bag' },
  barry: { coat: 0x238957, trim: 0xffb84a, skin: 0xd59475, hair: 0x603d2b, accessory: 'plank' },
  martin: { coat: 0x9ab0cf, trim: 0xe94e76, skin: 0xc88d69, hair: 0x302a32, accessory: 'case' },
  fern: { coat: 0xd1704a, trim: 0x42d8b2, skin: 0x824c39, hair: 0x27212d, accessory: 'beads' },
  lorna: { coat: 0x3471bd, trim: 0xf0aa34, skin: 0xf0bd99, hair: 0xe8d5b6, accessory: 'helmet' },
  zak: { coat: 0xa9c52d, trim: 0x22c4c9, skin: 0x9a694d, hair: 0x322920, accessory: 'helmet' }
};

const clamp = (v, low, high) => Math.max(low, Math.min(high, v));

function makeFabricTexture(style, seed) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = `#${style.coat.toString(16).padStart(6, '0')}`;
  ctx.fillRect(0, 0, 256, 256);
  ctx.globalAlpha = 0.11;
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 1;
  for (let i = 0; i < 38; i++) {
    const x = (i * 67 + seed * 31) % 256;
    const y = (i * 97 + seed * 53) % 256;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 90, y - 46);
    ctx.stroke();
  }
  ctx.globalAlpha = 0.68;
  ctx.fillStyle = `#${style.trim.toString(16).padStart(6, '0')}`;
  ctx.fillRect(18, 24 + seed % 4 * 3, 220, 8);
  ctx.fillStyle = 'rgba(8,12,26,.34)';
  for (let y = 0; y < 256; y += 16) ctx.fillRect(0, y, 256, 1);
  ctx.globalAlpha = 1;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function makeSurfaceTexture(base, accent, seed) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = `#${base.toString(16).padStart(6, '0')}`;
  ctx.fillRect(0, 0, 256, 256);
  let state = seed >>> 0;
  const random = () => ((state = (state * 1664525 + 1013904223) >>> 0) / 4294967296);
  ctx.globalAlpha = .16;
  ctx.fillStyle = `#${accent.toString(16).padStart(6, '0')}`;
  for (let i = 0; i < 420; i++) {
    const size = 1 + random() * 5;
    ctx.fillRect(random() * 256, random() * 256, size, size);
  }
  ctx.globalAlpha = .22;
  ctx.strokeStyle = '#d7f4ff';
  ctx.lineWidth = 1;
  for (let y = 12; y < 256; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(3, 2);
  texture.anisotropy = 4;
  return texture;
}

function standard(color, extra = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: 0.52,
    metalness: 0.08,
    ...extra
  });
}

function makeBox(scene, width, height, depth, color, position, options = {}) {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(width, height, depth),
    standard(color, options.material)
  );
  mesh.position.set(...position);
  mesh.castShadow = options.shadow !== false;
  mesh.receiveShadow = true;
  scene.add(mesh);
  return mesh;
}

function makeNeon(scene, text, color, position, width = 280) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  let fontSize = 140;
  do {
    ctx.font = `900 ${fontSize}px Segoe UI, Arial, sans-serif`;
    if (ctx.measureText(text).width <= 944) break;
    fontSize -= 6;
  } while (fontSize > 32);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowBlur = 14;
  ctx.shadowColor = `#${color.toString(16).padStart(6, '0')}`;
  ctx.lineJoin = 'round';
  ctx.lineWidth = 9;
  ctx.strokeStyle = 'rgba(8,12,26,.92)';
  ctx.strokeText(text, 512, 128);
  ctx.fillStyle = '#f3fbff';
  ctx.fillText(text, 512, 128);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(width, width * .25),
    new THREE.MeshBasicMaterial({ map: texture, transparent: true, toneMapped: false })
  );
  sign.position.set(...position);
  scene.add(sign);
  return sign;
}

function linkMesh(parent, material, radius) {
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * .78, radius, 1, 12, 1),
    material
  );
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function setLink(mesh, a, b) {
  const start = new THREE.Vector3(a.x, -a.y, 0);
  const end = new THREE.Vector3(b.x, -b.y, 0);
  const delta = end.clone().sub(start);
  mesh.position.copy(start).add(end).multiplyScalar(.5);
  mesh.scale.set(58, delta.length(), 58);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize());
}

function segmentGeometry(index) {
  return [
    [1, 2, .23], [1, 3, .115], [3, 4, .095], [1, 5, .115], [5, 6, .095],
    [2, 7, .135], [7, 8, .11], [2, 9, .135], [9, 10, .11]
  ][index];
}

function makePropVisual(item) {
  const group = new THREE.Group();
  const { w, h } = item;
  const depth = Math.max(12, w * .22);
  const box = (width, height, thickness, color, position, material = {}) => {
    const mesh = makeBox(group, width, height, thickness, color, position, { material });
    return mesh;
  };
  if (item.kind === 'cone') {
    box(w * 1.12, 8, depth * .72, 0x25283a, [0, -h * .43, 0]);
    const mesh = new THREE.Mesh(new THREE.ConeGeometry(w * .4, h * .82, 12), standard(0xff6945, { roughness: .4 }));
    mesh.position.y = h * .04;
    mesh.castShadow = true;
    group.add(mesh);
    box(w * .63, 8, depth * .8, 0xf3f4ed, [0, 0, depth * .08]);
  } else if (item.kind === 'monitor') {
    box(w * .9, h * .66, depth * .7, 0x22283a, [0, h * .09, 0], { metalness: .4, roughness: .3 });
    box(w * .75, h * .49, 2, 0x4de2f5, [0, h * .1, depth * .38], { emissive: 0x13abc9, emissiveIntensity: .55, roughness: .22 });
    box(w * .12, h * .2, depth * .3, 0x8997a8, [0, -h * .32, 0], { metalness: .55 });
    box(w * .56, h * .08, depth * .55, 0xb5c5d7, [0, -h * .45, 0], { metalness: .4 });
  } else if (item.kind === 'trolley') {
    box(w * .82, h * .42, depth * .82, 0x778ba0, [0, h * .12, 0], { metalness: .72, roughness: .27 });
    box(w * .72, 3, depth * .88, 0xc3d0db, [0, h * .34, 0], { metalness: .7 });
    for (const side of [-1, 1]) {
      const handle = box(4, h * .76, 4, 0xd4dee8, [side * w * .39, -h * .08, 0], { metalness: .72 });
      handle.rotation.z = side * -.11;
      const wheel = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), standard(0x202638, { roughness: .82 }));
      wheel.scale.set(6, 6, 6);
      wheel.position.set(side * w * .3, -h * .42, depth * .4);
      group.add(wheel);
    }
    box(w * .22, h * .09, 2, 0xffc54e, [0, h * .13, depth * .46], { emissive: 0xb46a10, emissiveIntensity: .2 });
  } else if (item.kind === 'chair') {
    box(w * .8, h * .17, depth * .8, 0xc74969, [0, -h * .02, 0]);
    box(w * .75, h * .48, depth * .36, 0x283552, [0, h * .29, -depth * .2]);
    box(7, h * .32, 7, 0xb4c2d0, [0, -h * .27, 0], { metalness: .6 });
    box(w * .88, 5, 5, 0xa8b6c5, [0, -h * .44, 0], { metalness: .65 });
  } else if (item.kind === 'cooler') {
    box(w * .86, h * .94, depth * .72, 0xe4edf4, [0, 0, 0], { roughness: .32 });
    box(w * .68, h * .35, 3, 0x7ee6ed, [0, h * .18, depth * .38], { emissive: 0x168d9f, emissiveIntensity: .22 });
    box(w * .48, h * .1, 3, 0x323e55, [0, -h * .2, depth * .39]);
    box(w * .58, 4, depth * .8, 0xf5b44b, [0, -h * .48, 0], { emissive: 0x71420e, emissiveIntensity: .15 });
  } else if (item.kind === 'drinks') {
    box(w * .92, h * .72, depth * .85, 0xc0d1df, [0, -h * .09, 0], { metalness: .3, roughness: .36 });
    for (const [i, color] of [0xff536c, 0xffc54e, 0x55d7cb].entries()) {
      const can = new THREE.Mesh(new THREE.CylinderGeometry(w * .1, w * .1, h * .42, 12), standard(color, { metalness: .32, roughness: .25 }));
      can.position.set((i - 1) * w * .25, h * .3, depth * .38);
      can.castShadow = true;
      group.add(can);
    }
  } else if (item.kind === 'case') {
    box(w * .92, h * .82, depth * .7, 0x9a5636, [0, -h * .04, 0], { roughness: .4 });
    box(w * .52, h * .07, depth * .74, 0xe0ac58, [0, -h * .02, depth * .38], { metalness: .25 });
    box(w * .28, h * .18, depth * .4, 0x30364a, [0, h * .47, 0]);
    box(w * .1, h * .13, 2, 0xf0c35c, [0, -h * .04, depth * .4], { emissive: 0x8d5110, emissiveIntensity: .3 });
  } else if (item.kind === 'sofa') {
    box(w * .92, h * .58, depth, 0x9f3352, [0, -h * .03, 0]);
    box(w * .72, h * .48, depth * .68, 0xd75070, [0, h * .32, -depth * .08]);
    for (const side of [-1, 1]) box(w * .16, h * .84, depth, 0xb53a5d, [side * w * .4, 0, 0]);
  } else {
    box(w * .95, h * .92, depth * .86, 0xc58b52, [0, 0, 0], { roughness: .78 });
    box(w * .12, h * .92, depth * .9, 0xf1d5a2, [0, 0, depth * .44]);
  }
  return group;
}

class FighterVisual {
  constructor(scene, def, side) {
    this.group = new THREE.Group();
    this.group.renderOrder = 2;
    this.side = side;
    this.style = CHARACTER_STYLE[def.id] || CHARACTER_STYLE.doris;
    this.material = standard(0xffffff, { map: makeFabricTexture(this.style, side + def.id.length) });
    this.trim = standard(this.style.trim, { metalness: .4, roughness: .28, emissive: this.style.trim, emissiveIntensity: .08 });
    this.skin = standard(this.style.skin);
    this.dark = standard(COLORS.ink, { roughness: .76 });
    this.hair = standard(this.style.hair, { roughness: .85 });
    this.shoe = standard(0x242330, { roughness: .72 });
    this.links = [];
    this.joints = [];
    this.renderPoints = Array.from({ length: 11 }, () => new THREE.Vector2());
    this.group.add(new THREE.Mesh(new THREE.SphereGeometry(1, 20, 16), this.skin));
    this.head = this.group.children[0];
    this.torsoRoot = new THREE.Group();
    this.torso = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 16), this.material);
    this.torso.castShadow = true;
    this.torsoRoot.add(this.torso);
    const tieShape = new THREE.Shape();
    tieShape.moveTo(-4, 10);
    tieShape.lineTo(4, 10);
    tieShape.lineTo(3, -5);
    tieShape.lineTo(0, -10);
    tieShape.lineTo(-3, -5);
    tieShape.closePath();
    const tie = new THREE.Mesh(new THREE.ShapeGeometry(tieShape), this.trim);
    tie.position.set(0, 0, 17.8);
    this.torsoRoot.add(tie);
    for (const sideSign of [-1, 1]) {
      const lapel = new THREE.Mesh(new THREE.BoxGeometry(5, 18, 1), this.trim);
      lapel.position.set(sideSign * 6, 3, 17.4);
      lapel.rotation.z = sideSign * .2;
      this.torsoRoot.add(lapel);
      const button = new THREE.Mesh(new THREE.SphereGeometry(1.5, 8, 8), this.trim);
      button.position.set(sideSign * 3, -8, 17.8);
      this.torsoRoot.add(button);
    }
    this.emblem = new THREE.Mesh(new THREE.BoxGeometry(8, 7, 1), this.trim);
    this.emblem.position.set(10, -2, 17.8);
    this.torsoRoot.add(this.emblem);
    this.group.add(this.torsoRoot);
    for (let i = 0; i < 9; i++) {
      const [a, b, radius] = segmentGeometry(i);
      this.links.push({ a, b, mesh: linkMesh(this.group, i < 1 ? this.material : i < 5 ? this.trim : this.material, radius) });
    }
    for (const index of [3, 5, 4, 6, 7, 9, 8, 10]) {
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 10), index === 4 || index === 6 ? this.skin : index === 8 || index === 10 ? this.shoe : this.trim);
      mesh.scale.setScalar(index === 8 || index === 10 ? 8 : index === 4 || index === 6 ? 5.5 : 6);
      mesh.castShadow = true;
      this.group.add(mesh);
      this.joints.push({ index, mesh });
    }
    this.shoes = [8, 10].map(() => {
      const shoe = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 10), this.shoe);
      shoe.scale.set(12, 7, 8);
      shoe.castShadow = true;
      this.group.add(shoe);
      return shoe;
    });
    this.hairMesh = new THREE.Mesh(new THREE.SphereGeometry(.84, 14, 10), this.hair);
    this.hairMesh.scale.set(22, 11, 18);
    this.group.add(this.hairMesh);
    this.headgear = null;
    this.hairAccent = null;
    if (this.style.accessory === 'helmet') {
      this.headgear = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 12), standard(this.style.trim, { metalness: .52, roughness: .3, emissive: this.style.trim, emissiveIntensity: .08 }));
      this.headgear.scale.set(def.id === 'zak' ? 22 : 24, def.id === 'zak' ? 13 : 10, 20);
      this.group.add(this.headgear);
    } else if (def.id === 'doris' || def.id === 'fern') {
      this.hairAccent = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), this.hair);
      this.hairAccent.scale.set(def.id === 'doris' ? 8 : 7, 8, 7);
      this.group.add(this.hairAccent);
    }
    this.eyeMaterial = new THREE.MeshBasicMaterial({ color: 0x10121a });
    this.eyes = [-1, 1].map(() => {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(1, 8, 8), this.eyeMaterial);
      eye.scale.set(2.1, 2.6, 1.4);
      this.group.add(eye);
      return eye;
    });
    this.brows = [-1, 1].map(() => {
      const brow = new THREE.Mesh(new THREE.BoxGeometry(5, 1.6, 1), this.dark);
      this.group.add(brow);
      return brow;
    });
    this.mouth = new THREE.Mesh(new THREE.BoxGeometry(4, 1.4, 1), this.dark);
    this.group.add(this.mouth);
    this.weapon = null;
    this.bagStraps = [];
    if (def.weapon === 'plank') {
      this.weapon = new THREE.Mesh(new THREE.BoxGeometry(1, 16, 12), standard(0xc78c52, { roughness: .78 }));
      this.weapon.castShadow = true;
      this.group.add(this.weapon);
    } else if (def.weapon === 'bag' || def.weapon === 'case') {
      this.weapon = new THREE.Group();
      const bag = def.weapon === 'bag';
      const body = makeBox(this.weapon, bag ? 36 : 42, bag ? 29 : 32, 14, bag ? 0xa62e48 : 0x8d5031, [0, 0, 0]);
      body.material.roughness = .42;
      makeBox(this.weapon, bag ? 34 : 30, 9, 15, bag ? 0xc94a60 : 0xc48a4c, [0, bag ? 11 : 5, 0]);
      if (bag) {
        makeBox(this.weapon, 4, 6, 2, 0xf3c654, [0, -2, 8]);
        for (let i = 0; i < 2; i++) {
          const strap = new THREE.Mesh(new THREE.CylinderGeometry(.8, .8, 1, 6), this.trim);
          this.weapon.add(strap);
          this.bagStraps.push(strap);
        }
      } else {
        for (const sideSign of [-1, 1]) makeBox(this.weapon, 3, 13, 4, 0xe4b967, [sideSign * 13, 20, 0]);
        makeBox(this.weapon, 10, 5, 3, 0xe5c16b, [0, 1, 8]);
      }
      this.group.add(this.weapon);
    }
    this.shadow = new THREE.Mesh(
      new THREE.CircleGeometry(1, 32),
      new THREE.MeshBasicMaterial({ color: side ? COLORS.cyan : COLORS.pink, transparent: true, opacity: .14, depthWrite: false })
    );
    this.shadow.scale.set(57, 11, 1);
    this.shadow.position.z = .8;
    this.group.add(this.shadow);
    scene.add(this.group);
  }

  update(fighter, t, previous, alpha = 1) {
    const points = fighter.p;
    for (let i = 0; i < points.length; i++) {
      const before = previous && previous[i];
      this.renderPoints[i].set(
        before ? THREE.MathUtils.lerp(before.x, points[i].x, alpha) : points[i].x,
        before ? THREE.MathUtils.lerp(before.y, points[i].y, alpha) : points[i].y
      );
    }
    this.group.position.set(0, 0, fighter.side ? 8 : 10);
    this.group.scale.set(1, 1, 1);
    for (const { a, b, mesh } of this.links) setLink(mesh, this.renderPoints[a], this.renderPoints[b]);
    for (const { index, mesh } of this.joints) mesh.position.set(this.renderPoints[index].x, -this.renderPoints[index].y, 0);
    const head = this.renderPoints[0], chest = this.renderPoints[1], hip = this.renderPoints[2];
    this.head.position.set(head.x, -head.y, 0);
    this.head.scale.set(21 * fighter.s, 25 * fighter.s, 18 * fighter.s);
    this.hairMesh.position.set(head.x, -head.y + 8 * fighter.s, -1);
    if (this.headgear) this.headgear.position.set(head.x, -head.y + 9 * fighter.s, 1);
    if (this.hairAccent) this.hairAccent.position.set(head.x - fighter.fs * 10 * fighter.s, -head.y + 12 * fighter.s, -2);
    this.torsoRoot.position.set((chest.x + hip.x) * .5, -(chest.y + hip.y) * .5, -.1);
    const torsoDelta = new THREE.Vector3(hip.x - chest.x, -(hip.y - chest.y), 0);
    this.torso.scale.set(fighter.d.id === 'barry' ? 25 : 21, torsoDelta.length() + 12, 17);
    this.torsoRoot.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), torsoDelta.normalize());
    this.shadow.position.x = hip.x;
    this.shadow.material.opacity = fighter.state === 'down' || fighter.state === 'ko' ? .21 : .14;
    this.shadow.scale.x = 57 * fighter.s + Math.min(18, Math.abs(fighter.comV()[0]) * .018);
    this.emblem.rotation.z = Math.sin(t * 2 + fighter.side) * .035;
    for (let i = 0; i < this.shoes.length; i++) {
      const index = i ? 10 : 8, foot = this.renderPoints[index], knee = this.renderPoints[i ? 9 : 7];
      this.shoes[i].position.set(foot.x + fighter.fs * 5, -foot.y - 4, 2);
      this.shoes[i].rotation.z = Math.atan2(-(foot.y - knee.y), foot.x - knee.x);
    }
    this.eyes.forEach((eye, i) => {
      eye.position.set(head.x + fighter.fs * (i ? 11 : 5), -head.y, 18);
    });
    this.brows.forEach((brow, i) => {
      brow.position.set(head.x + fighter.fs * (i ? 11 : 5), -head.y - 5, 18);
      brow.rotation.z = fighter.state === 'hurt' ? .24 : -.08;
    });
    this.mouth.position.set(head.x + fighter.fs * 12, -head.y + 7, 18);
    this.mouth.scale.y = fighter.state === 'hit' || fighter.state === 'sig' ? 2 : 1;
    if (this.weapon && fighter.d.weapon === 'plank' && fighter.w.length > 1) {
      const [a, b] = fighter.w;
      const delta = new THREE.Vector3(b.x - a.x, -(b.y - a.y), 0);
      this.weapon.position.set((a.x + b.x) * .5, -(a.y + b.y) * .5, 22);
      this.weapon.scale.set(delta.length(), 1, 1);
      this.weapon.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), delta.normalize());
    } else if (this.weapon && fighter.w.length) {
      const hand = this.renderPoints[4], item = fighter.w[0];
      this.weapon.position.set(item.x, -item.y, 22);
      this.weapon.rotation.z = Math.atan2(-(item.y - hand.y), item.x - hand.x) - Math.PI / 2;
      this.bagStraps.forEach((strap, index) => {
        const start = new THREE.Vector3(hand.x, -hand.y, 22);
        const end = new THREE.Vector3(item.x + (index ? 12 : -12), -item.y + 9, 22);
        const delta = end.clone().sub(start);
        strap.position.copy(start).add(end).multiplyScalar(.5);
        strap.scale.set(1, delta.length(), 1);
        strap.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize());
      });
    }
  }

  dispose() {
    const materials = new Set();
    this.group.traverse(object => {
      if (!object.isMesh) return;
      object.geometry.dispose();
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) materials.add(material);
    });
    for (const material of materials) {
      if (material.map) material.map.dispose();
      material.dispose();
    }
  }
}

export class PettyRenderer {
  constructor(canvas, fallbackCanvas) {
    this.canvas = canvas;
    this.fallbackCanvas = fallbackCanvas;
    this.ready = false;
    this.profile = 'cinematic';
    this.fighters = [];
    this.props = [];
    this.stageGroup = new THREE.Group();
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x111522);
    this.scene.fog = new THREE.FogExp2(0x121827, .00018);
    this.scene.add(this.stageGroup);
    this.camera = new THREE.OrthographicCamera(-600, 600, 400, -400, .1, 5000);
    this.camera.position.set(0, 0, 1800);
    this.camera.lookAt(0, 0, 0);
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance'
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.resize();
    this.createComposer();
    this.addLights();
    this.ready = true;
    this.setActive(true);
    canvas.addEventListener('webglcontextlost', event => {
      event.preventDefault();
      this.ready = false;
      this.setActive(false);
    });
    canvas.addEventListener('webglcontextrestored', () => {
      this.createComposer();
      this.resize();
      this.ready = true;
      this.setActive(true);
    });
    addEventListener('resize', () => this.resize());
  }

  createComposer() {
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), .24, .42, .86);
    this.composer.addPass(this.bloom);
    this.post = new ShaderPass({
      uniforms: {
        tDiffuse: { value: null },
        uResolution: { value: new THREE.Vector2(innerWidth, innerHeight) },
        uTime: { value: 0 },
        uImpact: { value: 0 }
      },
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: postFragment
    });
    this.composer.addPass(this.post);
    this.composer.addPass(new OutputPass());
  }

  addLights() {
    this.scene.add(new THREE.HemisphereLight(0x9bd9ff, 0x241c35, .68));
    const key = new THREE.DirectionalLight(0xffe7c1, 2.1);
    key.position.set(-460, 620, 500);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.left = -1100;
    key.shadow.camera.right = 1100;
    key.shadow.camera.top = 760;
    key.shadow.camera.bottom = -760;
    key.shadow.bias = -.0002;
    this.scene.add(key);
    const cyan = new THREE.PointLight(COLORS.cyan, 420, 1200, 2);
    cyan.position.set(-430, 150, 120);
    this.scene.add(cyan);
    const pink = new THREE.PointLight(COLORS.pink, 330, 950, 2);
    pink.position.set(430, 120, 80);
    this.scene.add(pink);
  }

  setActive(active) {
    this.canvas.style.display = active ? 'block' : 'none';
    if (this.fallbackCanvas) this.fallbackCanvas.style.display = 'block';
    document.body.classList.toggle('webgl-active', active);
  }

  resize() {
    if (!this.renderer) return;
    this.profile = matchMedia('(max-width: 760px)').matches || (navigator.deviceMemory || 8) <= 4 ? 'performance' : 'cinematic';
    const dpr = Math.min(devicePixelRatio || 1, this.profile === 'performance' ? 1 : 1.65);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(innerWidth, innerHeight, false);
    if (this.composer) {
      this.composer.setPixelRatio(dpr);
      this.composer.setSize(innerWidth, innerHeight);
    }
    if (this.post) this.post.uniforms.uResolution.value.set(innerWidth * dpr, innerHeight * dpr);
  }

  clearStage() {
    for (const light of this.stageGroup.userData.lights || []) {
      this.scene.remove(light, light.target);
    }
    this.stageGroup.userData.lights = [];
    this.stageGroup.userData.headlights = [];
    this.stageGroup.userData.thermostat = null;
    for (const child of [...this.stageGroup.children]) {
      child.traverse(object => {
        if (!object.isMesh) return;
        object.geometry.dispose();
        if (Array.isArray(object.material)) object.material.forEach(material => material.dispose());
        else {
          if (object.material.map) object.material.map.dispose();
          if (!object.userData.shared) object.material.dispose();
        }
      });
    }
    this.stageGroup.clear();
  }

  buildStage(stage) {
    this.clearStage();
    const palettes = {
      park: [0x101522, 0x171826],
      office: [0x0d172b, 0x141b2c],
      plane: [0x1b1228, 0x211a2d]
    };
    this.scene.background.setHex(palettes[stage.id][0]);
    this.scene.fog.color.setHex(palettes[stage.id][1]);
    this.farGroup = new THREE.Group();
    this.stageGroup.add(this.farGroup);
    const span = Math.max(1800, stage.half * 2 + 500);
    const floor = makeBox(this.stageGroup, span, 620, 35, 0x1d2638, [0, -310, -70], { shadow: false, material: { roughness: .82 } });
    floor.receiveShadow = true;
    makeBox(this.stageGroup, span, 18, 48, 0x55d7f0, [0, -8, -38], { shadow: false, material: { emissive: 0x158db2, emissiveIntensity: .45 } });
    for (let i = -10; i <= 10; i++) {
      const x = i * 115;
      makeBox(this.stageGroup, 2, 600, 2, 0x48536b, [x, -320, -48], { shadow: false, material: { emissive: 0x101a31, emissiveIntensity: .3 } });
      if (i % 2 === 0) makeBox(this.stageGroup, 92, 3, 3, 0x27c8e4, [x, -220 - (i % 4) * 38, -44], { shadow: false, material: { emissive: 0x0787ba, emissiveIntensity: .5 } });
    }
    const neonColor = stage.id === 'office' ? COLORS.cyan : stage.id === 'plane' ? COLORS.pink : COLORS.gold;
    if (stage.id === 'park') {
      for (let i = -5; i <= 5; i++) {
        const height = 170 + (i * i * 17 % 120);
        makeBox(this.farGroup, 145, height, 22, i % 2 ? 0x202b43 : 0x293750, [i * 190, height * .44, -180], { shadow: false });
        for (let row = 0; row < 3; row++) {
          makeBox(this.farGroup, 20, 28, 4, 0x28bcd4, [i * 190 - 44 + row * 40, height * .42, -165], { shadow: false, material: { emissive: 0x137f99, emissiveIntensity: .35 } });
        }
      }
      makeBox(this.farGroup, 1060, 350, 55, 0xffffff, [90, 172, -112], { material: { map: makeSurfaceTexture(0x6c2838, 0x9b4350, 19), roughness: .8 } });
      makeBox(this.farGroup, 1100, 24, 62, 0xe04d42, [90, 352, -108], { material: { emissive: 0x771a29, emissiveIntensity: .28 } });
      makeBox(this.stageGroup, 280, 74, 70, 0xd1aa29, [-640, 44, -102], { material: { metalness: .22, roughness: .3 } });
      makeBox(this.stageGroup, 170, 44, 54, 0x182238, [-640, 101, -101], { material: { roughness: .2, metalness: .3 } });
      makeBox(this.stageGroup, 238, 7, 72, 0xffd55a, [-640, 13, -58], { shadow: false, material: { emissive: 0x8d6213, emissiveIntensity: .14 } });
      for (const wheelX of [-725, -555]) {
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(22, 22, 8, 16), standard(0x171b28, { roughness: .84 }));
        wheel.rotation.x = Math.PI / 2;
        wheel.position.set(wheelX, 15, -56);
        this.stageGroup.add(wheel);
      }
      makeBox(this.stageGroup, 24, 12, 5, 0xffefb1, [-505, 52, -61], { shadow: false, material: { emissive: 0xff9e32, emissiveIntensity: 1.2 } });
      makeBox(this.stageGroup, 24, 12, 5, 0xffefb1, [-775, 52, -61], { shadow: false, material: { emissive: 0xff9e32, emissiveIntensity: 1.2 } });
      for (let i = 0; i < 8; i++) {
        makeBox(this.stageGroup, 95, 120, 8, i % 2 ? 0x218aa8 : 0x145475, [-380 + i * 135, 28, -75], { material: { metalness: .45, roughness: .24, emissive: 0x063c58, emissiveIntensity: .35 } });
        makeBox(this.stageGroup, 5, 120, 10, 0xffdbaa, [-313 + i * 135, 28, -66], { shadow: false, material: { emissive: 0x9d451a, emissiveIntensity: .2 } });
      }
      makeNeon(this.farGroup, 'BULK & BASKET', neonColor, [90, 225, -69], 390);
    } else if (stage.id === 'office') {
      makeBox(this.farGroup, 1500, 520, 42, 0xffffff, [0, 170, -115], { material: { map: makeSurfaceTexture(0x1b253b, 0x4b6380, 53), roughness: .68 } });
      for (let i = -5; i <= 5; i++) {
        const x = i * 132;
        makeBox(this.farGroup, 105, 285, 10, 0x287a9c, [x, 210, -82], { material: { metalness: .36, roughness: .2, emissive: 0x0b526f, emissiveIntensity: .4 } });
        makeBox(this.farGroup, 6, 285, 14, 0xd0f2ff, [x + 51, 210, -74], { shadow: false, material: { emissive: 0x64cdeb, emissiveIntensity: .65 } });
        makeBox(this.farGroup, 128, 15, 22, 0xffd27d, [x, 495, -68], { material: { emissive: 0xffa528, emissiveIntensity: .9 } });
      }
      makeBox(this.farGroup, 220, 148, 35, 0x334059, [0, 390, -62]);
      const thermostat = makeBox(this.farGroup, 170, 88, 8, 0x95efff, [0, 405, -39], { shadow: false, material: { emissive: 0x18b3de, emissiveIntensity: 1.2 } });
      this.stageGroup.userData.thermostat = thermostat.material;
      makeNeon(this.farGroup, '21°  //  HUMAN RESOURCES', neonColor, [0, 407, -31], 230);
      for (const x of [-540, -270, 270, 540]) {
        makeBox(this.stageGroup, 150, 12, 42, 0xe0e9f2, [x, 7, -18]);
        makeBox(this.stageGroup, 7, 110, 8, 0x75839b, [x - 58, -47, -17]);
        makeBox(this.stageGroup, 7, 110, 8, 0x75839b, [x + 58, -47, -17]);
      }
    } else {
      makeBox(this.farGroup, 1500, 570, 45, 0xffffff, [0, 186, -120], { material: { map: makeSurfaceTexture(0x29223a, 0x574260, 87), roughness: .72 } });
      for (let i = -5; i <= 5; i++) {
        const x = i * 132;
        makeBox(this.stageGroup, 106, 142, 16, 0x3485b2, [x, 290, -88], { material: { emissive: 0x135b80, emissiveIntensity: .36, metalness: .28 } });
        makeBox(this.stageGroup, 6, 138, 18, 0xf5b950, [x, 290, -78], { shadow: false, material: { emissive: 0x8d4e0d, emissiveIntensity: .38 } });
        makeBox(this.stageGroup, 85, 17, 8, i % 2 ? 0x753a75 : 0x28405f, [x, 65, -58]);
        makeBox(this.stageGroup, 98, 5, 10, 0xc7d3e8, [x, 76, -50], { shadow: false });
        makeBox(this.farGroup, 84, 104, 4, 0x4bbcd8, [x, 294, -64], { shadow: false, material: { emissive: 0x167e9c, emissiveIntensity: .32, roughness: .2 } });
        makeBox(this.farGroup, 90, 5, 8, 0xb5dce7, [x, 349, -62], { shadow: false, material: { emissive: 0x389cb3, emissiveIntensity: .22 } });
      }
      makeNeon(this.farGroup, 'ROW 23  /  PLEASE REMAIN SEATED', neonColor, [0, 470, -50], 540);
      makeBox(this.stageGroup, 1450, 8, 55, 0xf2c45a, [0, -25, -20], { material: { emissive: 0xad6c14, emissiveIntensity: .6 } });
    }
    const pools = stage.id === 'plane' ? [COLORS.pink, COLORS.cyan] : [COLORS.cyan, COLORS.pink, COLORS.gold];
    pools.forEach((color, i) => {
      const light = new THREE.SpotLight(color, 650, 1250, Math.PI / 5, .65, 1.4);
      light.position.set(i % 2 ? 360 : -360, 520, 300);
      light.target.position.set(i % 2 ? 180 : -180, 0, 0);
      light.castShadow = i === 0;
      light.userData.baseIntensity = light.intensity;
      this.scene.add(light, light.target);
      this.stageGroup.userData.lights ||= [];
      this.stageGroup.userData.lights.push(light);
    });
    if (stage.id === 'park') {
      const headlights = [];
      for (const x of [-775, -505]) {
        const light = new THREE.SpotLight(0xffd38b, 0, 520, Math.PI / 9, .6, 1.8);
        light.position.set(x, 54, -53);
        light.target.position.set(x + 240, 18, -54);
        light.userData.headlight = true;
        this.scene.add(light, light.target);
        this.stageGroup.userData.lights.push(light);
        headlights.push(light);
      }
      this.stageGroup.userData.headlights = headlights;
    }
    this.stageId = stage.id;
  }

  syncFighters(world, time, alpha) {
    if (this.fighters.length !== 2 || this.fighters[0].id !== world.f[0].d.id || this.fighters[1].id !== world.f[1].d.id) {
      this.fighters.forEach(f => {
        this.scene.remove(f.visual.group);
        f.visual.dispose();
      });
      this.fighters = world.f.map((fighter, side) => ({
        id: fighter.d.id,
        visual: new FighterVisual(this.scene, fighter.d, side)
      }));
    }
    world.f.forEach((fighter, index) => this.fighters[index].visual.update(fighter, time, world.renderPrev && world.renderPrev[index], alpha));
  }

  syncProps(world) {
    for (const prop of this.props) {
      this.scene.remove(prop.mesh);
      prop.mesh.traverse(object => {
        if (object.isMesh) {
          object.geometry.dispose();
          object.material.dispose();
        }
      });
    }
    this.props.length = 0;
    for (const item of world.props) {
      const mesh = makePropVisual(item);
      this.scene.add(mesh);
      this.props.push({ source: item, mesh });
    }
  }

  updateProps(world) {
    if (this.props.length !== world.props.length || this.props.some((prop, i) => prop.source !== world.props[i])) this.syncProps(world);
    for (const { source, mesh } of this.props) {
      mesh.visible = true;
      const p = source.p;
      const x = p.reduce((sum, point) => sum + point.x, 0) / p.length;
      const y = p.reduce((sum, point) => sum + point.y, 0) / p.length;
      const vx = p[1].x - p[0].x;
      const vy = p[1].y - p[0].y;
      mesh.position.set(x, -y, -4);
      mesh.rotation.z = Math.atan2(-vy, vx);
    }
  }

  render(world, cam, marks, time, floorRatio = .8, alpha = 1) {
    if (!this.ready || !world) return false;
    if (this.stageId !== world.sg.id) this.buildStage(world.sg);
    if (this.farGroup) this.farGroup.position.x = cam.x * .68;
    if (this.stageGroup.userData.thermostat) {
      const difference = world.f[0].dig - world.f[1].dig;
      const color = difference > 8 ? 0xff956d : difference < -8 ? 0x72c7ff : 0x95efff;
      this.stageGroup.userData.thermostat.color.setHex(color);
      this.stageGroup.userData.thermostat.emissive.setHex(color);
    }
    const alarm = clamp((marks?.alarm || 0) / 3.2, 0, 1);
    (this.stageGroup.userData.headlights || []).forEach((light, index) => {
      light.intensity = alarm * (index ? 560 : 780);
    });
    const width = this.canvas.clientWidth || innerWidth;
    const height = this.canvas.clientHeight || innerHeight;
    const ratio = Math.min(devicePixelRatio || 1, this.profile === 'performance' ? 1 : 1.65);
    const punch = cam.punch || 0;
    const zoom = cam.z * (1 + punch) * ratio;
    const viewHeight = this.canvas.height / Math.max(.001, zoom);
    const viewWidth = viewHeight * width / height;
    const fy = this.canvas.height * floorRatio;
    const viewX = THREE.MathUtils.lerp(cam.x, cam.hx || 0, Math.min(.6, punch * 1.8)) - (cam.sx || 0);
    const viewY = -(cam.y + (cam.hy || 0) * punch / (1 + punch)) + (fy - this.canvas.height / 2) / zoom + (cam.sy || 0);
    this.camera.left = -viewWidth / 2;
    this.camera.right = viewWidth / 2;
    this.camera.top = viewHeight / 2;
    this.camera.bottom = -viewHeight / 2;
    this.camera.position.set(viewX, viewY, 1800);
    this.camera.rotation.z = cam.tilt || 0;
    this.camera.updateProjectionMatrix();
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!reducedMotion) {
      (this.stageGroup.userData.lights || []).forEach((light, index) => {
        if (!light.userData.headlight) light.intensity = light.userData.baseIntensity * (.97 + .035 * Math.sin(time * 1.2 + index * 1.7));
      });
    }
    this.post.uniforms.uTime.value = reducedMotion ? 0 : time;
    this.post.uniforms.uImpact.value = reducedMotion ? 0 : clamp((marks?.dim || 0) * 5, 0, 1);
    this.bloom.strength = this.profile === 'performance' ? .12 : marks?.dim > 0 ? .5 : .22;
    this.composer.render();
    return true;
  }

  dispose() {
    this.fighters.forEach(f => f.visual.dispose());
    this.renderer.dispose();
    this.composer.dispose();
  }
}

window.PettyGraphics = PettyRenderer;
