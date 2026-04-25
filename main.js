import * as THREE from 'https://unpkg.com/three@0.164.1/build/three.module.js';

const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'low-power' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x010104);

const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.1, 2000);
camera.position.set(0, 4, 18);

const ambient = new THREE.AmbientLight(0x9090ff, 0.25);
scene.add(ambient);

const starLight = new THREE.PointLight(0xaad0ff, 1.1, 450);
starLight.position.set(0, 20, 0);
scene.add(starLight);

const clock = new THREE.Clock();
const movement = {
  forward: false,
  backward: false,
  left: false,
  right: false,
  up: false,
  down: false,
};

const sectorSize = 120;
const loadRadius = 2;
const maxViewDistance = 520;
const sectors = new Map();

const pooled = {
  stars: new THREE.SphereGeometry(0.35, 6, 6),
  planet: new THREE.IcosahedronGeometry(3, 1),
  blackHole: new THREE.SphereGeometry(2.8, 10, 10),
};

const materials = {
  stars: new THREE.MeshBasicMaterial({ color: 0xffffff }),
  planetA: new THREE.MeshStandardMaterial({ color: 0x3f69d9, roughness: 0.9, metalness: 0.05 }),
  planetB: new THREE.MeshStandardMaterial({ color: 0xb87a46, roughness: 1, metalness: 0 }),
  blackHole: new THREE.MeshBasicMaterial({ color: 0x101010 }),
  ring: new THREE.MeshBasicMaterial({ color: 0x6a40c5, transparent: true, opacity: 0.35 }),
};

function seededRandom(seed) {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

function sectorKey(sx, sy, sz) {
  return `${sx}|${sy}|${sz}`;
}

function buildSector(sx, sy, sz) {
  const key = sectorKey(sx, sy, sz);
  if (sectors.has(key)) return;

  const group = new THREE.Group();
  group.userData.kind = 'sector';
  group.position.set(sx * sectorSize, sy * sectorSize, sz * sectorSize);

  const baseSeed = sx * 73856093 ^ sy * 19349663 ^ sz * 83492791;

  const starCount = 14 + Math.floor(seededRandom(baseSeed + 1) * 16);
  for (let i = 0; i < starCount; i += 1) {
    const s = baseSeed + i * 7.71;
    const star = new THREE.Mesh(pooled.stars, materials.stars);
    star.position.set(
      (seededRandom(s + 11) - 0.5) * sectorSize,
      (seededRandom(s + 29) - 0.5) * sectorSize,
      (seededRandom(s + 47) - 0.5) * sectorSize,
    );
    const scale = 0.4 + seededRandom(s + 77) * 1.7;
    star.scale.setScalar(scale);
    group.add(star);
  }

  const planetChance = seededRandom(baseSeed + 111);
  if (planetChance > 0.45) {
    const planet = new THREE.Mesh(
      pooled.planet,
      planetChance > 0.75 ? materials.planetA : materials.planetB,
    );
    planet.position.set(
      (seededRandom(baseSeed + 7) - 0.5) * (sectorSize * 0.8),
      (seededRandom(baseSeed + 8) - 0.5) * (sectorSize * 0.8),
      (seededRandom(baseSeed + 9) - 0.5) * (sectorSize * 0.8),
    );
    planet.scale.setScalar(0.55 + seededRandom(baseSeed + 10) * 1.6);
    group.add(planet);
  }

  const blackHoleChance = seededRandom(baseSeed + 121);
  if (blackHoleChance > 0.92) {
    const blackHole = new THREE.Mesh(pooled.blackHole, materials.blackHole);
    blackHole.position.set(
      (seededRandom(baseSeed + 17) - 0.5) * (sectorSize * 0.9),
      (seededRandom(baseSeed + 18) - 0.5) * (sectorSize * 0.9),
      (seededRandom(baseSeed + 19) - 0.5) * (sectorSize * 0.9),
    );

    const ring = new THREE.Mesh(new THREE.TorusGeometry(5.2, 0.25, 8, 24), materials.ring);
    ring.rotation.x = Math.PI * 0.5;
    blackHole.add(ring);

    group.add(blackHole);
  }

  sectors.set(key, group);
  scene.add(group);
}

function unloadFarSectors(center) {
  for (const [key, group] of sectors.entries()) {
    const sx = Math.round(group.position.x / sectorSize);
    const sy = Math.round(group.position.y / sectorSize);
    const sz = Math.round(group.position.z / sectorSize);

    if (
      Math.abs(sx - center.x) > loadRadius + 1 ||
      Math.abs(sy - center.y) > loadRadius + 1 ||
      Math.abs(sz - center.z) > loadRadius + 1
    ) {
      scene.remove(group);
      sectors.delete(key);
    }
  }
}

function updateSectorStreaming() {
  const center = {
    x: Math.round(camera.position.x / sectorSize),
    y: Math.round(camera.position.y / sectorSize),
    z: Math.round(camera.position.z / sectorSize),
  };

  for (let x = -loadRadius; x <= loadRadius; x += 1) {
    for (let y = -loadRadius; y <= loadRadius; y += 1) {
      for (let z = -loadRadius; z <= loadRadius; z += 1) {
        buildSector(center.x + x, center.y + y, center.z + z);
      }
    }
  }

  unloadFarSectors(center);
}

const frustum = new THREE.Frustum();
const viewProjection = new THREE.Matrix4();
function cullByView() {
  camera.updateMatrixWorld();
  viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  frustum.setFromProjectionMatrix(viewProjection);

  const camPos = camera.position;
  for (const group of sectors.values()) {
    const inFrustum = frustum.intersectsBox(
      new THREE.Box3(
        new THREE.Vector3(-sectorSize / 2, -sectorSize / 2, -sectorSize / 2).add(group.position),
        new THREE.Vector3(sectorSize / 2, sectorSize / 2, sectorSize / 2).add(group.position),
      ),
    );
    const dist = camPos.distanceTo(group.position);
    group.visible = inFrustum && dist < maxViewDistance;
  }
}

function updateMovement(dt) {
  const speed = 32;
  const dir = new THREE.Vector3(
    Number(movement.right) - Number(movement.left),
    Number(movement.up) - Number(movement.down),
    Number(movement.backward) - Number(movement.forward),
  );

  if (dir.lengthSq() === 0) return;

  dir.normalize().multiplyScalar(speed * dt);
  camera.position.add(dir);
}

function hookControls() {
  const mapKey = {
    ArrowUp: 'forward',
    ArrowDown: 'backward',
    ArrowLeft: 'left',
    ArrowRight: 'right',
    w: 'forward',
    s: 'backward',
    a: 'left',
    d: 'right',
    q: 'up',
    e: 'down',
  };

  window.addEventListener('keydown', (e) => {
    const key = mapKey[e.key];
    if (key) movement[key] = true;
  });

  window.addEventListener('keyup', (e) => {
    const key = mapKey[e.key];
    if (key) movement[key] = false;
  });

  document.querySelectorAll('[data-move]').forEach((button) => {
    const moveKey = button.dataset.move;
    const start = () => {
      movement[moveKey] = true;
    };
    const end = () => {
      movement[moveKey] = false;
    };

    button.addEventListener('touchstart', start, { passive: true });
    button.addEventListener('touchend', end, { passive: true });
    button.addEventListener('touchcancel', end, { passive: true });
    button.addEventListener('mousedown', start);
    button.addEventListener('mouseup', end);
    button.addEventListener('mouseleave', end);
  });
}

hookControls();
updateSectorStreaming();

function animate() {
  const dt = Math.min(clock.getDelta(), 0.05);
  updateMovement(dt);
  updateSectorStreaming();
  cullByView();

  renderer.render(scene, camera);
  requestAnimationFrame(animate);
}
animate();

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});
