// =========================================================================
// APEX GT v5 — COLLISION PHYSICS (OBB SAT + GUARDRAIL SLIDE),
//              iOS ZOOM LOCK, & ANALOG / BUTTON STEERING CONTROLLER
// =========================================================================

/**
 * Prevents iOS Safari double-tap-to-zoom, pinch-zoom, and long-press callouts
 * across the entire game viewport and touch controls.
 */
export function installIOSZoomLock() {
  const block = e => {
    if (e.cancelable) e.preventDefault();
  };

  // Block iOS Safari pinch/gesture zoom
  document.addEventListener('gesturestart', block, { passive: false });
  document.addEventListener('gesturechange', block, { passive: false });
  document.addEventListener('gestureend', block, { passive: false });
  document.addEventListener('dblclick', block, { passive: false });

  // Block rapid double-tap zoom on iOS WebKit while keeping single taps functional
  let lastTouchEnd = 0;
  document.addEventListener('touchend', e => {
    const now = performance.now();
    if (now - lastTouchEnd <= 350) {
      if (e.cancelable) e.preventDefault();
    }
    lastTouchEnd = now;
  }, { passive: false });

  // Prevent multi-finger pinch on canvas
  document.addEventListener('touchmove', e => {
    if (e.touches && e.touches.length > 1 && e.cancelable) {
      e.preventDefault();
    }
  }, { passive: false });
}

/**
 * Binds both the analog touch steering slider and the left/right button pads,
 * plus multi-touch pedals (GAS, BRK, HBK) with zero iOS zoom or dropped touches.
 */
export function initTouchControls(state, markInteracted) {
  // 1. Multi-touch pointer-captured pedal buttons
  function bindButton(id, keyName) {
    const el = document.getElementById(id);
    if (!el) return;
    const activePointers = new Set();
    const update = () => {
      const down = activePointers.size > 0;
      state.keys[keyName] = down ? 1 : 0;
      el.classList.toggle('pressed', down);
    };
    el.addEventListener('pointerdown', e => {
      if (e.cancelable) e.preventDefault();
      markInteracted();
      try { el.setPointerCapture(e.pointerId); } catch (_) {}
      activePointers.add(e.pointerId);
      update();
    }, { passive: false });

    const release = e => {
      if (e.cancelable) e.preventDefault();
      activePointers.delete(e.pointerId);
      update();
    };
    el.addEventListener('pointerup', release, { passive: false });
    el.addEventListener('pointercancel', release, { passive: false });
    el.addEventListener('lostpointercapture', release);
    // Block native touchstart double-tap zoom on iOS buttons
    el.addEventListener('touchstart', e => { if (e.cancelable) e.preventDefault(); }, { passive: false });
  }

  bindButton('t-left', 'left');
  bindButton('t-right', 'right');
  bindButton('t-gas', 'throttle');
  bindButton('t-brake', 'brake');
  bindButton('t-hb', 'handbrake');

  // 2. Real Rotatable Steering Wheel (unwrapped continuous atan2 angle tracking)
  const wheelWrap = document.getElementById('steer-wheel-wrap');
  const wheelSvg = document.getElementById('steer-wheel-svg');

  if (wheelWrap && wheelSvg) {
    const MAX_WHEEL_DEG = 145;
    let steerPointerId = null;
    let prevAngleRad = 0;
    let wheelDeg = 0;

    const syncWheel = () => {
      wheelSvg.style.transform = `rotate(${wheelDeg.toFixed(1)}deg)`;
      let norm = wheelDeg / MAX_WHEEL_DEG;
      norm = Math.max(-1, Math.min(1, norm));
      if (Math.abs(wheelDeg) < 3.5) norm = 0;
      // Car physics expects +1 = left, -1 = right
      state.analogSteer = -norm;
    };

    const getPointerAngle = (clientX, clientY) => {
      const rect = wheelWrap.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      const dx = clientX - cx;
      const dy = clientY - cy;
      return { ang: Math.atan2(dy, dx), dist: Math.hypot(dx, dy) };
    };

    const resetWheel = () => {
      steerPointerId = null;
      wheelDeg = 0;
      state.analogSteer = 0;
      wheelWrap.classList.remove('active');
      wheelSvg.style.transform = 'rotate(0deg)';
    };

    wheelWrap.addEventListener('pointerdown', e => {
      if (e.cancelable) e.preventDefault();
      markInteracted();
      steerPointerId = e.pointerId;
      try { wheelWrap.setPointerCapture(e.pointerId); } catch (_) {}
      wheelWrap.classList.add('active');
      const { ang, dist } = getPointerAngle(e.clientX, e.clientY);
      prevAngleRad = ang;
      // If user taps left/right rim directly without dragging yet, give subtle immediate nudge
      if (dist >= 18) {
        syncWheel();
      }
    }, { passive: false });

    wheelWrap.addEventListener('pointermove', e => {
      if (e.pointerId !== steerPointerId) return;
      if (e.cancelable) e.preventDefault();
      const { ang, dist } = getPointerAngle(e.clientX, e.clientY);
      if (dist < 14) {
        prevAngleRad = ang;
        return;
      }
      let delta = ang - prevAngleRad;
      while (delta > Math.PI) delta -= Math.PI * 2;
      while (delta < -Math.PI) delta += Math.PI * 2;
      prevAngleRad = ang;

      wheelDeg = Math.max(-MAX_WHEEL_DEG, Math.min(MAX_WHEEL_DEG, wheelDeg + delta * (180 / Math.PI)));
      syncWheel();
    }, { passive: false });

    const endSteer = e => {
      if (e.pointerId !== steerPointerId) return;
      if (e.cancelable) e.preventDefault();
      resetWheel();
    };
    wheelWrap.addEventListener('pointerup', endSteer, { passive: false });
    wheelWrap.addEventListener('pointercancel', endSteer, { passive: false });
    wheelWrap.addEventListener('lostpointercapture', () => resetWheel());
    wheelWrap.addEventListener('touchstart', e => { if (e.cancelable) e.preventDefault(); }, { passive: false });
  }

  // Safety reset on window blur / tab switch so keys never stick
  window.addEventListener('blur', () => {
    state.keys.throttle = 0;
    state.keys.brake = 0;
    state.keys.left = 0;
    state.keys.right = 0;
    state.keys.handbrake = 0;
    state.analogSteer = 0;
  });
}

/**
 * Computes responsive, speed-mapped steering angle with smooth analog feel
 * and crisp counter-steer snap.
 */
export function computeSteeringAngle(car, state, config, dt, vForward, vLeft, absSpeed) {
  const digitalSteer = state.keys.left - state.keys.right;
  const hasAnalog = Math.abs(state.analogSteer || 0) > 0.001;
  const rawSteer = hasAnalog ? state.analogSteer : digitalSteer;

  // Crisp turn-in, ultra-fast snap when counter-steering or centering
  const isCountering = rawSteer !== 0 && Math.sign(rawSteer) !== Math.sign(car.steerInput) && Math.abs(car.steerInput) > 0.08;
  let steerAttack;
  if (hasAnalog) {
    steerAttack = 22.0; // Direct 1:1 finger tracking on slider
  } else if (rawSteer === 0) {
    steerAttack = 14.5; // Fast self-centering
  } else if (isCountering) {
    steerAttack = 15.0; // Instant counter-steer catch
  } else {
    steerAttack = 9.2 / (1 + absSpeed * 0.011); // Crisp & controllable at high speed
  }

  car.steerInput += (rawSteer - car.steerInput) * Math.min(1, dt * steerAttack);

  // Progressive curve: fine precision near center, strong authority at full lock
  const absIn = Math.abs(car.steerInput);
  const curvedSteer = Math.sign(car.steerInput) * (0.58 * absIn + 0.42 * absIn * absIn);

  // Speed-sensitive max lock (higher cornering authority than v4 without instability)
  const maxLockAtSpeed = config.maxSteerAngle / (1 + Math.pow(absSpeed / 31.0, 1.25));

  // Subtle self-aligning caster torque + drift counter-steer assist when TCS is ON
  const driftAssistGain = state.tcsEnabled ? 0.34 : 0.16;
  const slipRatioYaw = absSpeed > 7
    ? Math.max(-0.26, Math.min(0.26, -Math.atan2(vLeft, Math.abs(vForward)) * driftAssistGain))
    : 0;

  return curvedSteer * maxLockAtSpeed + (rawSteer === 0 ? slipRatioYaw : slipRatioYaw * 0.35);
}

// -------------------------------------------------------------------------
// 2D Oriented Bounding Box (OBB) Separating Axis Theorem (SAT) Collision
// -------------------------------------------------------------------------
const CAR_HALF_W = 0.98; // Ferrari 458 Italia half-width (1.96m total)
const CAR_HALF_L = 2.26; // Ferrari 458 Italia half-length (4.52m total)

function obbProjectRadius(ax, az, ux, uz, vx, vz, hw, hl) {
  return hw * Math.abs(ax * ux + az * uz) + hl * Math.abs(ax * vx + az * vz);
}

/**
 * Exact 2D OBB vs OBB SAT collision test.
 * Returns null if separated, or { nx, nz, depth, contactX, contactZ } pointing from B -> A.
 */
function testCarOBB(ax, az, aHeading, bx, bz, bHeading) {
  const aFx = Math.sin(aHeading), aFz = Math.cos(aHeading);
  const aRx = Math.cos(aHeading), aRz = -Math.sin(aHeading);

  const bFx = Math.sin(bHeading), bFz = Math.cos(bHeading);
  const bRx = Math.cos(bHeading), bRz = -Math.sin(bHeading);

  const dx = ax - bx;
  const dz = az - bz;

  // Quick bounding-circle reject (2 * hypot(0.98, 2.26) = 4.93m)
  if (dx * dx + dz * dz > 26.0) return null;

  const axes = [
    [aRx, aRz], [aFx, aFz],
    [bRx, bRz], [bFx, bFz]
  ];

  let minOverlap = Infinity;
  let bestNx = 0, bestNz = 0;

  for (let i = 0; i < 4; i++) {
    const lx = axes[i][0], lz = axes[i][1];
    const dist = Math.abs(dx * lx + dz * lz);
    const rA = obbProjectRadius(lx, lz, aRx, aRz, aFx, aFz, CAR_HALF_W, CAR_HALF_L);
    const rB = obbProjectRadius(lx, lz, bRx, bRz, bFx, bFz, CAR_HALF_W, CAR_HALF_L);
    const overlap = (rA + rB) - dist;
    if (overlap <= 0) return null;
    if (overlap < minOverlap) {
      minOverlap = overlap;
      const dir = (dx * lx + dz * lz) >= 0 ? 1 : -1;
      bestNx = lx * dir;
      bestNz = lz * dir;
    }
  }

  return {
    nx: bestNx,
    nz: bestNz,
    depth: minOverlap,
    contactX: (ax + bx) * 0.5,
    contactZ: (az + bz) * 0.5
  };
}

/**
 * Resolves barrier / tunnel wall collisions AND exact OBB car-to-car collisions
 * against all active AI Ferraris inside the physics step.
 *
 * callbacks: { onImpact(intensity, contactPos, normalVec) }
 */
export function resolveAllCollisions(car, aiCars, state, config, postInfo, callbacks) {
  const halfW = config.trackWidth * 0.5;
  const inTunnel = car.trackT >= config.tunnelStartT && car.trackT <= config.tunnelEndT;

  // 1. Guardrail & Tunnel Wall Collision (tighter inside mountain tunnel)
  const wallMargin = inTunnel ? (halfW + 0.55) : (halfW + config.shoulderWidth - 0.15);
  const effectiveLimit = wallMargin - CAR_HALF_W * 0.72;

  if (Math.abs(postInfo.lateral) > effectiveLimit) {
    const sign = Math.sign(postInfo.lateral);
    const nx = -postInfo.right.x * sign; // Points inward toward track center
    const nz = -postInfo.right.z * sign;

    // Push cleanly back inside barrier
    car.x = postInfo.centerX + postInfo.right.x * sign * effectiveLimit;
    car.z = postInfo.centerZ + postInfo.right.z * sign * effectiveLimit;

    // Velocity into the wall (positive when moving outward into wall)
    const vIntoWall = -(car.vx * nx + car.vz * nz);
    const speedAlongWall = car.vx * postInfo.tangent.x + car.vz * postInfo.tangent.z;

    if (vIntoWall > 0.2) {
      // Elastic restitution + tangential scrape preservation so car slides smoothly along guardrail
      const restitution = Math.min(0.42, 0.16 + vIntoWall * 0.012);
      car.vx += nx * vIntoWall * (1 + restitution);
      car.vz += nz * vIntoWall * (1 + restitution);

      // Gentle friction scrape along wall (keeps momentum instead of dead-stopping)
      const scrapeDamp = Math.max(0.84, 0.965 - vIntoWall * 0.008);
      car.vx *= scrapeDamp;
      car.vz *= scrapeDamp;

      // Subtle yaw self-alignment with wall tangent so nose never wedges into guardrail
      const wallHeading = Math.atan2(postInfo.tangent.x, postInfo.tangent.z) + (speedAlongWall < 0 ? Math.PI : 0);
      let hDiff = wallHeading - car.heading;
      while (hDiff > Math.PI) hDiff -= Math.PI * 2;
      while (hDiff < -Math.PI) hDiff += Math.PI * 2;
      car.heading += hDiff * Math.min(0.18, 0.04 + vIntoWall * 0.01);
      car.yawRate *= 0.45;

      const intensity = Math.min(1.0, (vIntoWall + Math.abs(speedAlongWall) * 0.12) / 18.0);
      if (intensity > 0.12 && callbacks && callbacks.onImpact) {
        callbacks.onImpact(
          intensity,
          { x: car.x - nx * CAR_HALF_W, y: car.y + 0.55, z: car.z - nz * CAR_HALF_W },
          { x: nx, y: 0.25, z: nz }
        );
      }
    }
  }

  // 2. Exact OBB Car-to-Car Collision against AI Ferraris
  if (!state.trafficEnabled || !aiCars || aiCars.length === 0) return;

  for (let i = 0; i < aiCars.length; i++) {
    const ai = aiCars[i];
    if (!ai.mesh || !ai.mesh.visible) continue;

    const hit = testCarOBB(
      car.x, car.z, car.heading,
      ai.mesh.position.x, ai.mesh.position.z, ai.mesh.rotation.y
    );
    if (!hit) continue;

    // Separate player out of AI car cleanly
    const sep = hit.depth + 0.04;
    car.x += hit.nx * sep;
    car.z += hit.nz * sep;

    // AI velocity vector
    const aiSin = Math.sin(ai.mesh.rotation.y);
    const aiCos = Math.cos(ai.mesh.rotation.y);
    const aiVx = aiSin * ai.speed;
    const aiVz = aiCos * ai.speed;

    // Relative velocity along collision normal
    const rvx = car.vx - aiVx;
    const rvz = car.vz - aiVz;
    const velAlongNormal = rvx * hit.nx + rvz * hit.nz;

    if (velAlongNormal < 0) {
      const restitution = 0.42;
      const impulse = -(1 + restitution) * velAlongNormal;

      // Apply impulse to player Ferrari (70% player, 30% AI reaction)
      car.vx += hit.nx * impulse * 0.72;
      car.vz += hit.nz * impulse * 0.72;

      // Slight scrape damping
      car.vx *= 0.92;
      car.vz *= 0.92;

      // Realistic rotational torque from off-center corner bump
      const rx = hit.contactX - car.x;
      const rz = hit.contactZ - car.z;
      const cross = rx * hit.nz - rz * hit.nx;
      car.yawRate += Math.max(-2.2, Math.min(2.2, cross * impulse * 0.09));

      // Push AI Ferrari's speed & lane realistically in reaction!
      const aiPushForward = -(hit.nx * aiSin + hit.nz * aiCos) * impulse * 0.35;
      ai.speed = Math.max(8, Math.min(ai.maxSpeed * 1.15, ai.speed + aiPushForward));
      const aiRightX = aiCos, aiRightZ = -aiSin;
      const aiPushLat = -(hit.nx * aiRightX + hit.nz * aiRightZ) * Math.min(1.8, impulse * 0.14);
      ai.lane = Math.max(-4.4, Math.min(4.4, ai.lane + aiPushLat));

      const intensity = Math.min(1.0, Math.abs(velAlongNormal) / 22.0 + 0.18);
      if (callbacks && callbacks.onImpact) {
        callbacks.onImpact(
          intensity,
          { x: hit.contactX, y: car.y + 0.6, z: hit.contactZ },
          { x: hit.nx, y: 0.35, z: hit.nz }
        );
      }
    }
  }
}
