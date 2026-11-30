(() => {
  "use strict";

  const WIDTH = 430;
  const HEIGHT = 620;
  const WALL = 24;
  const FLOOR = 600;
  const DANGER_Y = 108;
  const GRAVITY = 0.32;
  const RESTITUTION = 0.16;
  const SURFACE_FRICTION = 0.55;
  const WALL_FRICTION = 0.62;
  const FRUIT_FRICTION = 0.62;
  const LINEAR_DAMPING = 0.995;
  const ANGULAR_DAMPING = 0.993;
  const SQUASH_DURATION = 0.16;
  const MAX_SQUASH = 0.07;
  const SQUASH_PER_SPEED = 0.007;
  const MIN_SQUASH_IMPACT = 1.5;
  const COMBO_WINDOW = 1.5;
  const MAX_COMBO_MULTIPLIER = 5;
  const MAX_DROP_LEVEL = 2;
  const FRUITS = [
    { name: "Cherry", emoji: "🍒", asset: "assets/cherry.svg", radius: 17, color: "#f77d75" },
    { name: "Strawberry", emoji: "🍓", asset: "assets/strawberry.svg", radius: 24, color: "#f17e6f" },
    { name: "Grape", emoji: "🍇", asset: "assets/grape.svg", radius: 32, color: "#a889d9" },
    { name: "Orange", emoji: "🍊", asset: "assets/orange.svg", radius: 42, color: "#ffad4e" },
    { name: "Lemon", emoji: "🍋", asset: "assets/lemon.svg", radius: 54, color: "#f7d15b" },
    { name: "Pear", emoji: "🍐", asset: "assets/pear.svg", radius: 68, color: "#a8cf71" },
    { name: "Peach", emoji: "🍑", asset: "assets/peach.svg", radius: 84, color: "#fa9a7a" },
    { name: "Pineapple", emoji: "🍍", asset: "assets/pineapple.svg", radius: 102, color: "#f2bc4c" },
    { name: "Melon", emoji: "🍈", asset: "assets/melon.svg", radius: 122, color: "#95c67a" },
    { name: "Watermelon", emoji: "🍉", asset: "assets/watermelon.svg", radius: 145, color: "#ef7771" }
  ];

  const fruitImages = FRUITS.map((fruit) => {
    const image = new Image();
    image.addEventListener("error", () => {
      console.error(`Unable to load fruit illustration: ${fruit.asset}`);
    });
    image.src = fruit.asset;
    return image;
  });

  const canvas = document.getElementById("game-canvas");
  const context = canvas.getContext("2d");
  const scoreElement = document.getElementById("score");
  const bestElement = document.getElementById("best-score");
  const nextFruitElement = document.getElementById("next-fruit");
  const nextNameElement = document.getElementById("next-name");
  const overlay = document.getElementById("game-overlay");
  const finalScoreElement = document.getElementById("final-score");
  const soundButton = document.getElementById("sound-button");

  let fruits = [];
  let effects = [];
  let score = 0;
  let combo = 0;
  let comboTimer = 0;
  let audioContext = null;
  let soundEnabled = true;
  let best = Number(localStorage.getItem("fruit-drop-best")) || 0;
  let currentLevel = 0;
  let nextLevel = 0;
  let aimX = WIDTH / 2;
  let dropCooldown = 0;
  let dangerTime = 0;
  let gameOver = false;
  let lastFrameTime = 0;
  let accumulator = 0;

  const randomDropLevel = () => Math.floor(Math.random() * (MAX_DROP_LEVEL + 1));
  const makeFruit = (level, x, y, vx = 0, vy = 0, rotation = 0, angularVelocity = 0) => ({
    level,
    x,
    y,
    vx,
    vy,
    rotation,
    angularVelocity,
    popTime: 0,
    squash: 0,
    squashAngle: 0,
    squashTime: 0,
    radius: FRUITS[level].radius
  });

  function updateScore() {
    scoreElement.textContent = String(score);
    bestElement.textContent = String(best);
  }

  function updateNextFruit() {
    const fruit = FRUITS[nextLevel];
    const image = new Image();
    image.className = "next-fruit-image";
    image.alt = fruit.name;
    const face = document.createElement("span");
    face.className = "next-fruit-face";
    face.setAttribute("aria-hidden", "true");
    [-1, 1].forEach((side) => {
      const eye = document.createElement("span");
      eye.className = `next-fruit-eye ${side < 0 ? "next-fruit-eye-left" : "next-fruit-eye-right"}`;
      const pupil = document.createElement("span");
      pupil.className = "next-fruit-pupil";
      const glint = document.createElement("span");
      glint.className = "next-fruit-glint";
      pupil.appendChild(glint);
      eye.appendChild(pupil);
      face.appendChild(eye);
    });
    const leftCheek = document.createElement("span");
    leftCheek.className = "next-fruit-cheek next-fruit-cheek-left";
    const rightCheek = document.createElement("span");
    rightCheek.className = "next-fruit-cheek next-fruit-cheek-right";
    const mouth = document.createElement("span");
    mouth.className = "next-fruit-mouth";
    face.append(leftCheek, rightCheek, mouth);
    image.addEventListener("error", () => {
      nextFruitElement.textContent = fruit.emoji;
      console.error(`Unable to load fruit illustration: ${fruit.asset}`);
    });
    image.src = fruit.asset;
    nextFruitElement.replaceChildren(image, face);
    nextNameElement.textContent = fruit.name;
  }

  function updateSoundButton() {
    soundButton.textContent = soundEnabled ? "🔊" : "🔇";
    soundButton.setAttribute("aria-label", soundEnabled ? "Mute sound effects" : "Enable sound effects");
    soundButton.setAttribute("aria-pressed", String(soundEnabled));
    soundButton.title = soundEnabled ? "Mute sound effects" : "Enable sound effects";
  }

  function getAudioContext() {
    if (!audioContext) {
      const AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextConstructor) {
        soundEnabled = false;
        soundButton.disabled = true;
        soundButton.textContent = "×";
        soundButton.setAttribute("aria-label", "Sound effects are not supported");
        soundButton.title = "Sound effects are not supported by this browser";
        return null;
      }

      try {
        audioContext = new AudioContextConstructor();
      } catch (error) {
        soundEnabled = false;
        updateSoundButton();
        console.error("Could not initialize sound effects.", error);
        return null;
      }
    }

    if (audioContext.state === "suspended") {
      audioContext.resume().catch((error) => {
        soundEnabled = false;
        updateSoundButton();
        console.error("Could not start sound effects.", error);
      });
    }
    return audioContext;
  }

  function playTone(audio, frequency, endFrequency, duration, waveform, volume, delay = 0) {
    const startTime = audio.currentTime + delay;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = waveform;
    oscillator.frequency.setValueAtTime(frequency, startTime);
    oscillator.frequency.exponentialRampToValueAtTime(endFrequency, startTime + duration);
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.exponentialRampToValueAtTime(volume, startTime + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
    oscillator.connect(gain);
    gain.connect(audio.destination);
    oscillator.start(startTime);
    oscillator.stop(startTime + duration);
  }

  function playSound(type, comboCount = 0) {
    if (!soundEnabled) return;
    const audio = getAudioContext();
    if (!audio) return;

    if (type === "drop") {
      playTone(audio, 210, 115, 0.11, "sine", 0.045);
      return;
    }

    playTone(audio, 460, 710, 0.13, "sine", 0.05);
    playTone(audio, 650, 980, 0.16, "triangle", 0.04, 0.07);
    if (comboCount > 1) {
      const pitch = 880 + Math.min(comboCount, 5) * 65;
      playTone(audio, pitch, pitch * 1.35, 0.2, "sine", 0.045, 0.12);
    }
  }

  function applyFloorFriction(fruit, impactSpeed) {
    const mass = fruit.radius * fruit.radius;
    const inertia = 0.5 * mass * fruit.radius * fruit.radius;
    const slipSpeed = fruit.vx - fruit.angularVelocity * fruit.radius;
    const effectiveInverseMass = 1 / mass + fruit.radius * fruit.radius / inertia;
    const normalImpulse = mass * (GRAVITY + impactSpeed);
    const maximumImpulse = SURFACE_FRICTION * normalImpulse;
    const frictionImpulse = Math.max(
      -maximumImpulse,
      Math.min(maximumImpulse, -slipSpeed / effectiveInverseMass)
    );

    fruit.vx += frictionImpulse / mass;
    fruit.angularVelocity -= fruit.radius * frictionImpulse / inertia;
  }

  function applyWallFriction(fruit, impactSpeed, side) {
    const mass = fruit.radius * fruit.radius;
    const inertia = 0.5 * mass * fruit.radius * fruit.radius;
    const direction = side === "left" ? -1 : 1;
    const slipSpeed = fruit.vy + direction * fruit.angularVelocity * fruit.radius;
    const effectiveInverseMass = 1 / mass + fruit.radius * fruit.radius / inertia;
    const maximumImpulse = WALL_FRICTION * mass * impactSpeed;
    const frictionImpulse = Math.max(
      -maximumImpulse,
      Math.min(maximumImpulse, -slipSpeed / effectiveInverseMass)
    );

    fruit.vy += frictionImpulse / mass;
    fruit.angularVelocity += direction * fruit.radius * frictionImpulse / inertia;
  }

  function startGame() {
    fruits = [];
    effects = [];
    score = 0;
    combo = 0;
    comboTimer = 0;
    currentLevel = randomDropLevel();
    nextLevel = randomDropLevel();
    aimX = WIDTH / 2;
    dropCooldown = 0;
    dangerTime = 0;
    gameOver = false;
    overlay.hidden = true;
    updateScore();
    updateNextFruit();
  }

  function dropFruit() {
    if (gameOver || dropCooldown > 0) return;
    const radius = FRUITS[currentLevel].radius;
    const x = Math.max(WALL + radius, Math.min(WIDTH - WALL - radius, aimX));
    fruits.push(makeFruit(currentLevel, x, radius + 43));
    playSound("drop");
    currentLevel = nextLevel;
    nextLevel = randomDropLevel();
    dropCooldown = 0.28;
    updateNextFruit();
  }

  function setAimFromPointer(event) {
    const bounds = canvas.getBoundingClientRect();
    aimX = (event.clientX - bounds.left) * (WIDTH / bounds.width);
    const radius = FRUITS[currentLevel].radius;
    aimX = Math.max(WALL + radius, Math.min(WIDTH - WALL - radius, aimX));
  }

  function applyFruitSquash(fruit, impactSpeed, angle) {
    if (impactSpeed < MIN_SQUASH_IMPACT) return;
    const amount = Math.min(MAX_SQUASH, impactSpeed * SQUASH_PER_SPEED);
    if (amount >= fruit.squash) {
      fruit.squash = amount;
      fruit.squashAngle = angle;
    }
    fruit.squashTime = SQUASH_DURATION;
  }

  function resolveCollision(first, second) {
    const dx = second.x - first.x;
    const dy = second.y - first.y;
    const distance = Math.hypot(dx, dy);
    const minimumDistance = first.radius + second.radius;
    if (distance >= minimumDistance) return false;

    const safeDistance = distance || 0.001;
    const nx = dx / safeDistance;
    const ny = dy / safeDistance;
    const overlap = minimumDistance - safeDistance;
    const firstMass = first.radius * first.radius;
    const secondMass = second.radius * second.radius;
    const inverseFirstMass = 1 / firstMass;
    const inverseSecondMass = 1 / secondMass;
    const inverseMassSum = inverseFirstMass + inverseSecondMass;

    first.x -= nx * overlap * (inverseFirstMass / inverseMassSum);
    first.y -= ny * overlap * (inverseFirstMass / inverseMassSum);
    second.x += nx * overlap * (inverseSecondMass / inverseMassSum);
    second.y += ny * overlap * (inverseSecondMass / inverseMassSum);

    const relativeVelocity = (second.vx - first.vx) * nx + (second.vy - first.vy) * ny;
    let normalImpulse = 0;
    if (relativeVelocity < 0) {
      const impactSpeed = -relativeVelocity;
      const impactAngle = Math.atan2(ny, nx);
      applyFruitSquash(first, impactSpeed, impactAngle);
      applyFruitSquash(second, impactSpeed, impactAngle);
      normalImpulse = -(1 + RESTITUTION) * relativeVelocity / inverseMassSum;
      first.vx -= normalImpulse * inverseFirstMass * nx;
      first.vy -= normalImpulse * inverseFirstMass * ny;
      second.vx += normalImpulse * inverseSecondMass * nx;
      second.vy += normalImpulse * inverseSecondMass * ny;
    }

    const tangentX = -ny;
    const tangentY = nx;
    const relativeTangentVelocity =
      (second.vx - first.vx) * tangentX +
      (second.vy - first.vy) * tangentY -
      first.angularVelocity * first.radius -
      second.angularVelocity * second.radius;
    const firstInertia = 0.5 * firstMass * first.radius * first.radius;
    const secondInertia = 0.5 * secondMass * second.radius * second.radius;
    const effectiveInverseMass =
      inverseMassSum +
      first.radius * first.radius / firstInertia +
      second.radius * second.radius / secondInertia;
    const supportImpulse = Math.max(normalImpulse, GRAVITY / inverseMassSum);
    const maximumFrictionImpulse = FRUIT_FRICTION * supportImpulse;
    const frictionImpulse = Math.max(
      -maximumFrictionImpulse,
      Math.min(maximumFrictionImpulse, -relativeTangentVelocity / effectiveInverseMass)
    );

    first.vx -= frictionImpulse * inverseFirstMass * tangentX;
    first.vy -= frictionImpulse * inverseFirstMass * tangentY;
    second.vx += frictionImpulse * inverseSecondMass * tangentX;
    second.vy += frictionImpulse * inverseSecondMass * tangentY;
    first.angularVelocity -= first.radius * frictionImpulse / firstInertia;
    second.angularVelocity -= second.radius * frictionImpulse / secondInertia;

    return true;
  }

  function mergeFruits(firstIndex, secondIndex) {
    const first = fruits[firstIndex];
    const second = fruits[secondIndex];
    const level = first.level + 1;
    const firstMass = first.radius * first.radius;
    const secondMass = second.radius * second.radius;
    const mass = firstMass + secondMass;
    const x = (first.x * firstMass + second.x * secondMass) / mass;
    const y = (first.y * firstMass + second.y * secondMass) / mass;
    const vx = (first.vx * firstMass + second.vx * secondMass) / mass;
    const momentumVy = (first.vy * firstMass + second.vy * secondMass) / mass;
    const vy = momentumVy - 1.1;
    const firstInertia = 0.5 * firstMass * first.radius * first.radius;
    const secondInertia = 0.5 * secondMass * second.radius * second.radius;
    const mergedRadius = FRUITS[level].radius;
    const mergedInertia = 0.5 * mergedRadius * mergedRadius * mergedRadius * mergedRadius;
    const angularMomentum =
      firstInertia * first.angularVelocity +
      secondInertia * second.angularVelocity +
      firstMass * ((first.x - x) * (first.vy - momentumVy) - (first.y - y) * (first.vx - vx)) +
      secondMass * ((second.x - x) * (second.vy - momentumVy) - (second.y - y) * (second.vx - vx));
    const merged = makeFruit(
      level,
      x,
      y,
      vx,
      vy,
      (first.rotation + second.rotation) / 2,
      Math.max(-0.28, Math.min(0.28, angularMomentum / mergedInertia))
    );

    fruits.splice(secondIndex, 1);
    fruits.splice(firstIndex, 1);
    merged.popTime = 0.22;
    fruits.push(merged);
    combo = comboTimer > 0 ? Math.min(combo + 1, MAX_COMBO_MULTIPLIER) : 1;
    comboTimer = COMBO_WINDOW;
    const points = level * 10 * combo;
    score += points;
    createMergeEffect(x, y, level, points, combo);
    playSound("merge", combo);
    if (score > best) {
      best = score;
      localStorage.setItem("fruit-drop-best", String(best));
    }
    updateScore();
  }

  function createMergeEffect(x, y, level, points, comboCount) {
    const color = FRUITS[level].color;
    const particleColors = [color, FRUITS[level - 1].color, "#fff3d4", "#ffc76b"];
    const burstStrength = Math.min(comboCount - 1, 5);
    effects.push({
      type: "ring",
      x,
      y,
      radius: FRUITS[level].radius,
      color,
      age: 0,
      duration: 0.34 + burstStrength * 0.035
    });
    effects.push({
      type: "label",
      x,
      y: y - FRUITS[level].radius,
      text: `+${points}`,
      age: 0,
      duration: 0.72
    });

    if (comboCount > 1) {
      effects.push({
        type: "combo",
        x,
        y: y - FRUITS[level].radius - 23,
        text: comboCount === MAX_COMBO_MULTIPLIER
          ? `COMBO x${comboCount} MAX!`
          : `COMBO x${comboCount}!`,
        age: 0,
        duration: 0.95
      });
    }

    const particleCount = 14 + burstStrength * 2;
    for (let index = 0; index < particleCount; index += 1) {
      const angle = (Math.PI * 2 * index) / particleCount + (Math.random() - 0.5) * 0.24;
      const speed = 1.8 + Math.random() * 2.8 + burstStrength * 0.3;
      effects.push({
        type: "particle",
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 1.1,
        radius: 2 + Math.random() * 2.5,
        color: particleColors[Math.floor(Math.random() * particleColors.length)],
        rotation: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 0.24,
        age: 0,
        duration: 0.38 + Math.random() * 0.24
      });
    }
  }

  function updateEffects(delta) {
    for (let index = effects.length - 1; index >= 0; index -= 1) {
      const effect = effects[index];
      effect.age += delta;
      if (effect.type === "particle") {
        effect.vy += 0.12 * delta * 60;
        effect.x += effect.vx * delta * 60;
        effect.y += effect.vy * delta * 60;
        effect.vx *= 0.985;
        effect.rotation += effect.spin * delta * 60;
      } else if (effect.type === "label" || effect.type === "combo") {
        effect.y -= (effect.type === "combo" ? 0.7 : 0.55) * delta * 60;
      }
      if (effect.age >= effect.duration) effects.splice(index, 1);
    }
  }

  function updatePhysics(delta) {
    dropCooldown = Math.max(0, dropCooldown - delta);
    comboTimer = Math.max(0, comboTimer - delta);
    if (comboTimer === 0) combo = 0;
    updateEffects(delta);

    fruits.forEach((fruit) => {
      fruit.popTime = Math.max(0, fruit.popTime - delta);
      fruit.squashTime = Math.max(0, fruit.squashTime - delta);
      fruit.vy += GRAVITY * delta * 60;
      fruit.vx *= LINEAR_DAMPING;
      fruit.vy = Math.min(fruit.vy, 12);
      fruit.rotation += fruit.angularVelocity * delta * 60;
      fruit.angularVelocity *= ANGULAR_DAMPING;
      fruit.x += fruit.vx * delta * 60;
      fruit.y += fruit.vy * delta * 60;

      if (fruit.x - fruit.radius < WALL) {
        fruit.x = WALL + fruit.radius;
        const impactSpeed = Math.abs(fruit.vx);
        applyFruitSquash(fruit, impactSpeed, 0);
        fruit.vx = Math.abs(fruit.vx) * 0.25;
        applyWallFriction(fruit, impactSpeed, "left");
      } else if (fruit.x + fruit.radius > WIDTH - WALL) {
        fruit.x = WIDTH - WALL - fruit.radius;
        const impactSpeed = Math.abs(fruit.vx);
        applyFruitSquash(fruit, impactSpeed, Math.PI);
        fruit.vx = -Math.abs(fruit.vx) * 0.25;
        applyWallFriction(fruit, impactSpeed, "right");
      }

      if (fruit.y + fruit.radius > FLOOR) {
        fruit.y = FLOOR - fruit.radius;
        const impactSpeed = Math.abs(fruit.vy);
        applyFruitSquash(fruit, impactSpeed, -Math.PI / 2);
        fruit.vy = -impactSpeed * RESTITUTION;
        if (Math.abs(fruit.vy) < 0.7) fruit.vy = 0;
        applyFloorFriction(fruit, impactSpeed);
      }
    });

    for (let firstIndex = 0; firstIndex < fruits.length; firstIndex += 1) {
      for (let secondIndex = firstIndex + 1; secondIndex < fruits.length; secondIndex += 1) {
        const first = fruits[firstIndex];
        const second = fruits[secondIndex];
        const dx = second.x - first.x;
        const dy = second.y - first.y;
        const touching = Math.hypot(dx, dy) < first.radius + second.radius;
        if (!touching) continue;

        if (first.level === second.level && first.level < FRUITS.length - 1) {
          mergeFruits(firstIndex, secondIndex);
          firstIndex = fruits.length;
          break;
        }
        resolveCollision(first, second);
      }
    }

    const overflowing = fruits.some((fruit) =>
      fruit.y - fruit.radius < DANGER_Y && Math.abs(fruit.vy) < 0.8
    );
    dangerTime = overflowing ? dangerTime + delta : 0;
    if (dangerTime > 1.2) endGame();
  }

  function endGame() {
    if (gameOver) return;
    gameOver = true;
    finalScoreElement.textContent = String(score);
    overlay.hidden = false;
  }

  function drawRoundedRect(x, y, width, height, radius) {
    context.beginPath();
    context.moveTo(x + radius, y);
    context.arcTo(x + width, y, x + width, y + height, radius);
    context.arcTo(x + width, y + height, x, y + height, radius);
    context.arcTo(x, y + height, x, y, radius);
    context.arcTo(x, y, x + width, y, radius);
    context.closePath();
  }

  function drawBoard() {
    context.clearRect(0, 0, WIDTH, HEIGHT);
    drawRoundedRect(7, 7, WIDTH - 14, HEIGHT - 14, 19);
    const background = context.createLinearGradient(0, 10, 0, HEIGHT);
    background.addColorStop(0, "#fffaf1");
    background.addColorStop(1, "#f7ead5");
    context.fillStyle = background;
    context.fill();

    context.fillStyle = "#e9d8bd";
    context.fillRect(7, 7, WALL - 7, HEIGHT - 14);
    context.fillRect(WIDTH - WALL, 7, WALL - 7, HEIGHT - 14);
    context.fillRect(WALL, FLOOR, WIDTH - WALL * 2, HEIGHT - FLOOR - 7);
    context.fillStyle = "#ddc6a5";
    context.fillRect(WALL, FLOOR, WIDTH - WALL * 2, 5);

    context.save();
    context.setLineDash([5, 6]);
    context.strokeStyle = "rgba(224, 132, 89, 0.58)";
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(WALL + 2, DANGER_Y);
    context.lineTo(WIDTH - WALL - 2, DANGER_Y);
    context.stroke();
    context.restore();

    drawMergeRings();

    if (!gameOver) {
      const radius = FRUITS[currentLevel].radius;
      const x = Math.max(WALL + radius, Math.min(WIDTH - WALL - radius, aimX));
      context.save();
      context.globalAlpha = 0.3;
      context.setLineDash([3, 5]);
      context.strokeStyle = "#b98e64";
      context.lineWidth = 1.5;
      context.beginPath();
      context.moveTo(x, 52);
      context.lineTo(x, FLOOR - 8);
      context.stroke();
      context.restore();
      drawFruit({ level: currentLevel, x, y: radius + 43, radius }, 0.68);
    }

    fruits.forEach((fruit) => drawFruit(fruit, 1));
    drawMergeParticlesAndLabels();

    context.strokeStyle = "#e3d0b4";
    context.lineWidth = 2;
    drawRoundedRect(7, 7, WIDTH - 14, HEIGHT - 14, 19);
    context.stroke();
  }

  function drawFruit(fruit, alpha) {
    const details = FRUITS[fruit.level];
    const image = fruitImages[fruit.level];
    const popProgress = fruit.popTime > 0 ? 1 - fruit.popTime / 0.22 : 1;
    const popScale = fruit.popTime > 0
      ? 0.72 + popProgress * 0.28 + Math.sin(popProgress * Math.PI) * 0.16
      : 1;
    const squashProgress = fruit.squashTime / SQUASH_DURATION;
    const squash = fruit.squash * Math.sin(squashProgress * Math.PI / 2);
    context.save();
    context.globalAlpha = alpha;
    context.translate(fruit.x, fruit.y);
    context.rotate(fruit.squashAngle);
    context.scale(1 - squash, 1 + squash);
    context.rotate((fruit.rotation || 0) - fruit.squashAngle);
    context.scale(popScale, popScale);
    context.shadowColor = "rgba(108, 72, 39, 0.17)";
    context.shadowBlur = 7;
    context.shadowOffsetY = 3;
    context.beginPath();
    context.arc(0, 0, fruit.radius, 0, Math.PI * 2);
    context.fillStyle = details.color;
    context.fill();
    context.shadowColor = "transparent";
    context.shadowBlur = 0;
    context.shadowOffsetY = 0;
    context.save();
    context.beginPath();
    context.arc(0, 0, fruit.radius, 0, Math.PI * 2);
    context.clip();
    if (image.complete && image.naturalWidth > 0) {
      const size = fruit.radius * 2;
      context.drawImage(image, -size / 2, -size / 2, size, size);
      drawFruitFace();
    } else {
      drawFallbackFruit(fruit, details);
    }
    context.restore();
    context.restore();
  }

  function drawFruitFace() {
    context.save();
    context.fillStyle = "#fffaf0";
    context.strokeStyle = "#513c46";
    context.lineWidth = 1.1;

    [-5.25, 5.25].forEach((eyeX) => {
      context.beginPath();
      context.ellipse(eyeX, -1, 4.1, 5.2, 0, 0, Math.PI * 2);
      context.fill();
      context.stroke();

      context.beginPath();
      context.ellipse(eyeX + 1, 0, 2, 3.1, 0, 0, Math.PI * 2);
      context.fillStyle = "#403440";
      context.fill();

      context.beginPath();
      context.arc(eyeX + 0.4, -1.7, 0.9, 0, Math.PI * 2);
      context.fillStyle = "#fff";
      context.fill();
      context.fillStyle = "#fffaf0";
    });

    context.fillStyle = "rgba(255, 155, 169, 0.68)";
    context.beginPath();
    context.ellipse(-10.5, 5, 2.4, 1.5, 0, 0, Math.PI * 2);
    context.ellipse(10.5, 5, 2.4, 1.5, 0, 0, Math.PI * 2);
    context.fill();

    context.beginPath();
    context.moveTo(-4.5, 8);
    context.quadraticCurveTo(0, 12, 4.5, 8);
    context.strokeStyle = "#513c46";
    context.lineWidth = 1.25;
    context.lineCap = "round";
    context.stroke();
    context.restore();
  }

  function drawFallbackFruit(fruit, details) {
    context.beginPath();
    context.arc(0, 0, fruit.radius, 0, Math.PI * 2);
    const gradient = context.createRadialGradient(
      -fruit.radius * 0.35,
      -fruit.radius * 0.4,
      fruit.radius * 0.08,
      0,
      0,
      fruit.radius
    );
    gradient.addColorStop(0, "#fffdf8");
    gradient.addColorStop(0.32, details.color);
    gradient.addColorStop(1, details.color);
    context.fillStyle = gradient;
    context.fill();
    context.shadowColor = "transparent";
    context.lineWidth = 2;
    context.strokeStyle = "rgba(255, 255, 255, 0.83)";
    context.stroke();
    context.font = `${fruit.radius * 1.35}px "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(details.emoji, 0, fruit.radius * 0.035);
  }

  function drawMergeRings() {
    effects.forEach((effect) => {
      if (effect.type !== "ring") return;
      const progress = effect.age / effect.duration;
      context.save();
      context.globalAlpha = 1 - progress;
      context.strokeStyle = effect.color;
      context.lineWidth = 3 * (1 - progress) + 1;
      context.beginPath();
      context.arc(effect.x, effect.y, effect.radius * (0.45 + progress * 1.3), 0, Math.PI * 2);
      context.stroke();
      context.restore();
    });
  }

  function drawMergeParticlesAndLabels() {
    effects.forEach((effect) => {
      const progress = effect.age / effect.duration;
      context.save();
      context.globalAlpha = 1 - progress;

      if (effect.type === "particle") {
        context.translate(effect.x, effect.y);
        context.rotate(effect.rotation);
        context.fillStyle = effect.color;
        context.beginPath();
        context.moveTo(0, -effect.radius);
        context.lineTo(effect.radius * 0.45, 0);
        context.lineTo(0, effect.radius);
        context.lineTo(-effect.radius * 0.45, 0);
        context.closePath();
        context.fill();
      } else if (effect.type === "label" || effect.type === "combo") {
        context.font = effect.type === "combo"
          ? '900 15px "Trebuchet MS", "Segoe UI", sans-serif'
          : '800 16px "Trebuchet MS", "Segoe UI", sans-serif';
        context.textAlign = "center";
        context.textBaseline = "middle";
        context.lineWidth = effect.type === "combo" ? 4 : 3;
        context.strokeStyle = "rgba(255, 250, 241, 0.95)";
        context.strokeText(effect.text, effect.x, effect.y);
        context.fillStyle = effect.type === "combo" ? "#e78340" : "#765037";
        context.fillText(effect.text, effect.x, effect.y);
      }

      context.restore();
    });
  }

  function frame(timestamp) {
    if (!lastFrameTime) lastFrameTime = timestamp;
    const elapsed = Math.min((timestamp - lastFrameTime) / 1000, 0.05);
    lastFrameTime = timestamp;

    if (!gameOver) {
      accumulator += elapsed;
      const step = 1 / 60;
      while (accumulator >= step) {
        updatePhysics(step);
        accumulator -= step;
      }
    }

    drawBoard();
    requestAnimationFrame(frame);
  }

  canvas.addEventListener("pointermove", setAimFromPointer);
  canvas.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    canvas.setPointerCapture(event.pointerId);
    setAimFromPointer(event);
  });
  canvas.addEventListener("pointerup", (event) => {
    event.preventDefault();
    setAimFromPointer(event);
    dropFruit();
  });
  soundButton.addEventListener("click", () => {
    soundEnabled = !soundEnabled;
    updateSoundButton();
  });
  window.addEventListener("keydown", (event) => {
    if (event.code === "Space" && !gameOver) {
      event.preventDefault();
      dropFruit();
    } else if (event.code === "ArrowLeft") {
      aimX = Math.max(WALL + FRUITS[currentLevel].radius, aimX - 18);
    } else if (event.code === "ArrowRight") {
      aimX = Math.min(WIDTH - WALL - FRUITS[currentLevel].radius, aimX + 18);
    }
  });
  document.getElementById("reset-button").addEventListener("click", startGame);
  document.getElementById("play-again-button").addEventListener("click", startGame);

  bestElement.textContent = String(best);
  updateSoundButton();
  startGame();
  requestAnimationFrame(frame);
})();
