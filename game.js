// ============================================================
// REEL GOLF — Game Engine & Canvas Renderer (game.js)
// ============================================================
(() => {
  'use strict';

  const cv = document.getElementById('cv');
  if (!cv) return;
  const ctx = cv.getContext('2d');
  const stampEl = document.getElementById('stamp');

  let W = 0, H = 0, DPR = 1;
  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth;
    H = window.innerHeight;
    cv.width = W * DPR;
    cv.height = H * DPR;
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  }
  window.addEventListener('resize', resize);
  resize();

  function hasUpgrade(key) {
    return (window.RG_API && typeof window.RG_API.hasUpgrade === 'function')
      ? window.RG_API.hasUpgrade(key)
      : false;
  }

  // ---------- world constants ----------
  const YARD = 9;                 // px per yard (world units)
  const DOCK_X = 60;              // tee position (world x)
  const MAX_LINE_YD = 225;        // spool capacity
  const GRAV = 420;               // px/s^2
  const BALL_R = 5;

  // ---------- game state ----------
  const S = {};

  function newRound() {
    S.score = 0;
    S.balls = 3;
    S.bestDist = 0;
    S.fishCaught = 0;
    S.snaps = 0;                // balls lost to snapped line this round
    S.roundCatches = [];
    S.everRing2x = false;
    nextBall();
  }

  function nextBall() {
    S.phase = 'ready';          // ready|charge|flight|reel|snapped|landed|over
    S.power = 0;
    S.holding = false;
    S.wind = (Math.random() * 16 - 8);           // mph, + = tailwind
    S.ball = { x: DOCK_X, y: 0, vx: 0, vy: 0 };  // y measured up from water surface
    S.distYd = 0;
    S.lineOutYd = 0;
    S.tension = 0;
    S.shotMult = 1;
    S.banked = false;
    S.msg = '';
    S.cam = 0;
    S.zoom = 1;                 // world zoom about the waterline (<1 while reeling a long line)
    S.rodT = -1;                // club->rod morph: -1 = club, 0..1 = morphing, 1 = rod
    S.reelSpin = 0;             // reel handle angle
    S.splashT = 0;
    S.fish = null;
    S.toast = null;
    S.swingT = SWING_DUR;
    S.contactDone = true;
    S.lockedPower = 0;
    S.contactFrac = 0.6;
    S.time = 0;
    S.trail = [];
    // target rings: 2 rings at random distances
    S.rings = [];
    const r1 = 45 + Math.random() * 45;
    const r2 = 100 + Math.random() * 55;
    S.rings.push({ yd: r1, r: 7 });
    S.rings.push({ yd: r2, r: 7 });
  }

  function toast(text) {
    S.toast = { text, t: 1.8 };
  }

  // fish tiers by distance. name/bonus and the distance cut-offs are re-checked
  // by the server's submit_round: changing them needs a migration (see CLAUDE.md).
  // stamina/pull/runT/restT are client-only feel and safe to tune.
  function makeFish(distYd) {
    let tier;
    if (distYd < 60)  tier = { name: 'PERCH', bonus: 50, stamina: 3, pull: 26, runT: 1.4, restT: 2.2, color: '#7FA65A' };
    else if (distYd < 110) tier = { name: 'BASS', bonus: 150, stamina: 5, pull: 40, runT: 1.8, restT: 2.0, color: '#5A8FA6' };
    else tier = { name: 'PIKE', bonus: 400, stamina: 8, pull: 56, runT: 2.2, restT: 1.7, color: '#A6705A' };
    return { ...tier, st: tier.stamina, mode: 'rest', mt: tier.restT * FISH_TUNE.firstRestMult,
      runAge: 0, slackT: 0, landed: false };
  }

  // ---------- fight tuning ----------
  // All tension numbers are "tension points per second" on a 0-100 meter
  // (120 with braided line). Values marked GUESS are a first pass at a gentler
  // fight and should be tuned by playing. Old values are noted for comparison.
  const FISH_TUNE = {
    // Shaking the hook. Old: 18%/s chance whenever tension < 25, which is
    // exactly what happens when you "LET GO" on a run as the hint says.
    // Now the fish can only throw the hook if you leave it slack while it is
    // RESTING (i.e. you are not reeling when told to), after a grace period.
    slackTension: 20,        // below this the line counts as slack (GUESS)
    slackGraceSecs: 1.5,     // slack time while resting before it can drop (GUESS)
    slackDropRate: 0.35,     // chance per second once past the grace (GUESS)
    // Running fish
    runWarnSecs: 0.5,        // hint warns this long before a run starts (GUESS)
    runRampSecs: 0.4,        // holding-tension ramps up over this long at the start of a run, so reaction time isn't fatal (GUESS)
    holdRunMult: 1.6,        // tension/s while holding on a run = pull * this. Old 1.9 (PIKE 106/s, now 90/s) (GUESS)
    releaseRunDrain: 30,     // tension/s drained while letting go on a run... (GUESS)
    releaseRunPullMult: 0.2, // ...minus pull * this. Old: 28 - pull*0.35 (PIKE drained only 8/s, now 19/s) (GUESS)
    // Resting fish
    restReelTension: 10,     // tension/s while reeling a resting fish. Old 14 (GUESS)
    restSlackDrain: 30,      // tension/s drained when not reeling a resting fish (unchanged)
    // Tired fish ("HAUL IT IN")
    tiredReelTension: 9,     // tension/s while reeling a tired fish. Old 20 + 8 weight = 28/s (GUESS)
    tiredSlackDrain: 34,     // unchanged
    // Bite
    biteTensionCap: 45,      // tension is eased to at most this on a bite (GUESS)
    firstRestMult: 1.0,      // first rest lasts restT * this. Old 0.6 (GUESS)
    dockBounceTension: 12,   // tension added when an untired fish is pulled to the dock. Old 24 (GUESS)
  };

  // ---------- input ----------
  function press() {
    const overlay = document.getElementById('overlay');
    const shopOverlay = document.getElementById('shopOverlay');
    if ((overlay && !overlay.classList.contains('hidden')) ||
        (shopOverlay && !shopOverlay.classList.contains('hidden'))) {
      return;
    }
    S.holding = true;
    if (S.phase === 'ready') {
      S.phase = 'charge';
      S.power = 0;
    }
  }

  // swing pose angles (canvas: 0=right, +down, -up)
  const A_ADDRESS = 1.0, A_END = -1.3;
  function topAngle(p) { return A_ADDRESS + easeOut(Math.min(1, p / 100)) * 2.9; }
  function easeOut(t) { return 1 - (1 - t) * (1 - t); }
  function tensionFrac() {   // 0..1 of the snap point (braided line snaps at 120)
    return Math.min(1, S.tension / (hasUpgrade('braided_line') ? 120 : 100));
  }
  function easeOutBack(t) { const c = 1.7, u = t - 1; return 1 + (c + 1) * u * u * u + c * u * u; }
  function mixHex(h1, h2, k) {
    const a = parseInt(h1.slice(1), 16), b = parseInt(h2.slice(1), 16);
    const ch = s => Math.round(((a >> s) & 255) + (((b >> s) & 255) - ((a >> s) & 255)) * k);
    return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
  }

  function release() {
    S.holding = false;
    if (S.phase === 'charge') {
      S.lockedPower = S.power;
      const aTop = topAngle(S.lockedPower);
      S.contactFrac = Math.sqrt(Math.max(0.15, (aTop - A_ADDRESS) / (aTop - A_END)));
      S.swingT = 0;
      S.contactDone = false;
      S.phase = 'downswing';
    }
  }

  cv.addEventListener('pointerdown', e => { e.preventDefault(); press(); });
  window.addEventListener('pointerup', () => release());
  window.addEventListener('keydown', e => { if (e.code === 'Space' && !e.repeat) { e.preventDefault(); press(); } });
  window.addEventListener('keyup', e => { if (e.code === 'Space') { e.preventDefault(); release(); } });

  // ---------- swing ----------
  const SWING_DUR = 0.22;          // downswing length (s)
  const ROD_MORPH_DUR = 0.6;       // club -> rod transform length (s)
  const A_ROD = -0.62;             // rod angle while reeling (up and out over the water)
  const ZOOM_MIN = 0.55;           // furthest the camera zooms out while reeling
  const VIEW_LEFT = 8;             // world x kept on screen to show the angler (dock starts at 0)
  const VIEW_PAD_R = 70;           // world px kept right of the ball (fish shadow)
  const CONTACT_AT = 0.62;         // fraction of downswing where club meets ball

  function contact() {
    const p = S.lockedPower;
    // red zone 85-100; snap chance ramps 0 -> 85%
    if (p > 85) {
      const chance = (p - 85) / 15 * 0.85;
      if (Math.random() < chance) { return snapLine('SWUNG TOO HARD'); }
    }
    const rodMult = hasUpgrade('graphite_rod') ? 1.10 : 1.0;
    const speed = (190 + Math.pow(p / 100, 1.25) * 560) * rodMult;   // px/s
    const ang = -Math.PI / 4.4;
    S.ball.x = DOCK_X;
    S.ball.y = 30;  // tee height above water
    S.ball.vx = Math.cos(ang) * speed;
    S.ball.vy = Math.sin(ang) * speed;
    S.phase = 'flight';
  }

  // ---------- snap ----------
  function snapLine(reason) {
    S.phase = 'snapped';
    S.msg = reason;
    S.balls--;
    S.snaps++;
    if (stampEl) {
      stampEl.classList.remove('show');
      void stampEl.offsetWidth;
      stampEl.classList.add('show');
    }
    setTimeout(() => {
      if (stampEl) stampEl.classList.remove('show');
      if (S.balls <= 0) gameOver(); else nextBall();
    }, 1400);
  }

  function landBall() {
    S.phase = 'landed';
    let pts = Math.round(S.distYd) * S.shotMult;
    let fishPts = 0;
    if (S.fish && S.fish.st <= 0) {
      fishPts = S.fish.bonus;
      S.fishCaught++;
      S.roundCatches.push({ species: S.fish.name, distance_yd: Math.round(S.distYd), bonus_points: fishPts });
    }
    if (S.shotMult > 1) S.everRing2x = true;
    S.score += pts + fishPts;
    S.msg = `+${pts}${fishPts ? ' +' + fishPts + ' ' + S.fish.name : ''}`;
    S.balls--;
    setTimeout(() => { if (S.balls <= 0) gameOver(); else nextBall(); }, 1500);
  }

  function gameOver() {
    S.phase = 'over';
    const summary = {
      score: S.score,
      bestDist: S.bestDist,
      fishCaught: S.fishCaught,
      catches: S.roundCatches,
      ring2x: S.everRing2x,
      snaps: S.snaps,
    };
    const earnedCoins = Math.floor(S.score / 10);

    // Resolves to null (nothing submitted), { ok, id } or { ok, error }.
    const submission = window.RG_API
      ? Promise.resolve(window.RG_API.submitRound(summary)).catch(() => ({ ok: false, error: 'Round not saved' }))
      : Promise.resolve(null);

    if (window.RG_GAME && typeof window.RG_GAME.onGameOver === 'function') {
      window.RG_GAME.onGameOver(summary, earnedCoins, submission);
    }
  }

  // ---------- update ----------
  let last = performance.now();
  function update(dt) {
    S.time += dt;

    if (S.phase === 'charge') {
      S.power += dt * 62;                       // ~1.6s to 100
      if (S.power >= 104) { S.power = 104; snapLine('OVERWOUND'); }
    }

    // downswing animation; ball launches at the computed contact frame
    if ((S.phase === 'downswing' || S.phase === 'flight') && S.swingT < SWING_DUR) {
      S.swingT += dt;
      if (S.phase === 'downswing' && !S.contactDone && S.swingT >= SWING_DUR * S.contactFrac) {
        S.contactDone = true;
        contact();
      }
      if (S.phase === 'downswing' && S.swingT >= SWING_DUR && !S.contactDone) {
        S.contactDone = true;
        contact();
      }
    }

    if (S.phase === 'flight') {
      S.ball.vx += (S.wind * 4.2) * dt;           // wind drift
      S.ball.vy += GRAV * dt;                   // vy positive = falling
      S.ball.x += S.ball.vx * dt;
      S.ball.y -= S.ball.vy * dt;               // y = height above water
      if (S.ball.y <= 0) {
        S.ball.y = 0;
        S.distYd = Math.max(0, (S.ball.x - DOCK_X) / YARD);
        if (S.distYd > MAX_LINE_YD) { snapLine('OUT OF LINE — SPOOLED'); return; }
        S.bestDist = Math.max(S.bestDist, S.distYd);
        S.lineOutYd = S.distYd;
        // ring check
        S.shotMult = 1;
        for (const r of S.rings) {
          if (Math.abs(S.distYd - r.yd) <= r.r) { S.shotMult = 2; r.hit = true; }
        }
        S.splashT = 0.5;
        S.rodT = 0;                               // start the club -> rod morph
        S.phase = 'reel';
        S.tension = 12;
      }
    }

    if (S.splashT > 0) S.splashT -= dt;
    if (S.toast) { S.toast.t -= dt; if (S.toast.t <= 0) S.toast = null; }

    if (S.phase === 'reel') {
      const T = FISH_TUNE;
      if (S.fish && S.fish.st > 0) {
        const fz = S.fish;
        fz.mt -= dt;
        if (fz.mt <= 0) {
          fz.mode = (fz.mode === 'rest') ? 'run' : 'rest';
          fz.mt = (fz.mode === 'run') ? fz.runT * (0.8 + Math.random() * 0.5) : fz.restT * (0.8 + Math.random() * 0.5);
          fz.runAge = 0;
        }
        if (fz.mode === 'run') {
          fz.runAge += dt;
          fz.slackT = 0;
          S.lineOutYd += (fz.pull / 10) * dt;               // fish takes line
          const ramp = Math.min(1, fz.runAge / T.runRampSecs);
          S.tension += (S.holding
            ? fz.pull * T.holdRunMult * ramp
            : fz.pull * T.releaseRunPullMult - T.releaseRunDrain) * dt;
          if (S.lineOutYd > MAX_LINE_YD) return snapLine('SPOOLED BY THE ' + fz.name);
        } else { // rest
          if (S.holding) fz.st -= dt;                    // tire it out while reeling
          S.tension += (S.holding ? T.restReelTension : -T.restSlackDrain) * dt;
          // a resting fish left on a slack line can shake the hook
          fz.slackT = (!S.holding && S.tension < T.slackTension) ? fz.slackT + dt : 0;
          if (fz.slackT > T.slackGraceSecs && Math.random() < dt * T.slackDropRate) {
            toast('THE ' + fz.name + ' DROPPED IT');
            S.fish = null;
          }
        }
      } else if (S.fish) {
        // tired fish: haul it in
        S.tension += (S.holding ? T.tiredReelTension : -T.tiredSlackDrain) * dt;
      } else {
        // no fish: plain reeling
        S.tension += (S.holding ? 20 : -34) * dt;
      }

      // reeling in
      const lf = S.fish;
      if (S.holding) {
        const drag = (lf && lf.st > 0 && lf.mode === 'run') ? 0.15 : 1;
        const reelSpeed = hasUpgrade('titanium_reel') ? 11.5 : 9.5;
        S.lineOutYd -= reelSpeed * drag * dt;
      }
      // hook check: chance per yard reeled, only if no fish yet
      const biteRate = hasUpgrade('super_bait') ? 0.28 : 0.22;
      if (!lf && S.holding && Math.random() < dt * biteRate && S.lineOutYd > 8) {
        S.fish = makeFish(S.distYd);
        S.tension = Math.min(S.tension, FISH_TUNE.biteTensionCap);
        toast('SOMETHING GRABBED IT');
      }

      const maxTension = hasUpgrade('braided_line') ? 120 : 100;
      S.tension = Math.max(6, S.tension);
      if (S.tension >= maxTension) return snapLine(lf ? 'THE ' + lf.name + ' BROKE OFF' : 'REELED TOO HOT');

      if (S.lineOutYd <= 0) {
        if (lf && lf.st > 0) { S.lineOutYd = 6; S.tension += FISH_TUNE.dockBounceTension; }
        else { S.lineOutYd = 0; landBall(); }
      }
    }

    if (S.rodT >= 0 && S.rodT < 1) S.rodT = Math.min(1, S.rodT + dt / ROD_MORPH_DUR);
    if (S.phase === 'reel' && S.holding) S.reelSpin += dt * 16;

    // camera: while the line is out, zoom out (down to ZOOM_MIN) so the angler and the
    // ball both stay on screen; past that, follow the ball and show the angler inset.
    // a snapped line after the splash: hold the camera where it was for the snap beat
    if (S.phase === 'snapped' && S.rodT >= 0) return;
    const reeling = (S.phase === 'reel' || S.phase === 'landed');
    const followX = reeling ? DOCK_X + S.lineOutYd * YARD : S.ball.x;
    let zTarget = 1;
    if (reeling) {
      const span = (followX + VIEW_PAD_R) - VIEW_LEFT;
      zTarget = Math.max(ZOOM_MIN, Math.min(1, W / span));
    }
    S.zoom += (zTarget - S.zoom) * Math.min(1, dt * 3);
    const viewW = W / S.zoom;
    let camTarget = Math.max(0, followX - viewW * 0.5);
    if (reeling) {
      camTarget = Math.min(camTarget, VIEW_LEFT);                  // keep the angler in view...
      camTarget = Math.max(camTarget, followX + VIEW_PAD_R - viewW); // ...unless the ball would leave it
    }
    S.cam += (camTarget - S.cam) * Math.min(1, dt * 4);
  }

  // ---------- draw ----------
  function waterY() { return H * 0.62; }

  function draw() {
    const wy = waterY();
    // sky — dusk
    let g = ctx.createLinearGradient(0, 0, 0, wy);
    g.addColorStop(0, '#2E1E4E');
    g.addColorStop(0.55, '#8C3B52');
    g.addColorStop(1, '#E08A4E');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, wy);

    // sun
    ctx.fillStyle = 'rgba(255,214,150,.9)';
    ctx.beginPath();
    ctx.arc(W * 0.72, wy - 40, 26, 0, Math.PI * 2);
    ctx.fill();

    // far pines (parallax)
    ctx.fillStyle = 'rgba(22,40,31,.55)';
    const pOff = -S.cam * 0.2;
    for (let i = 0; i < Math.ceil(W / 70) + 3; i++) {
      const px = ((i * 70 + pOff) % (W + 140)) - 70;
      tri(px, wy, 34, 58);
    }
    // water
    g = ctx.createLinearGradient(0, wy, 0, H);
    g.addColorStop(0, '#0F4C52');
    g.addColorStop(1, '#072E33');
    ctx.fillStyle = g;
    ctx.fillRect(0, wy, W, H - wy);
    // sun glitter
    ctx.strokeStyle = 'rgba(255,201,120,.25)';
    for (let i = 0; i < 8; i++) {
      const yy = wy + 8 + i * 10;
      ctx.beginPath();
      ctx.moveTo(W * 0.72 - 40 + Math.sin(S.time * 2 + i) * 8, yy);
      ctx.lineTo(W * 0.72 + 40 + Math.sin(S.time * 2 + i) * 8, yy);
      ctx.stroke();
    }

    const cam = S.cam;
    const wx = x => x - cam;
    const z = S.zoom || 1;
    const viewW = W / z;
    // world layer: zoom about the waterline so the horizon stays put
    ctx.save();
    ctx.translate(0, wy); ctx.scale(z, z); ctx.translate(0, -wy);

    // yard markers every 25 yd
    ctx.fillStyle = 'rgba(247,243,231,.35)';
    ctx.font = Math.round(14 / Math.max(0.75, z)) + 'px ui-monospace,monospace';
    ctx.textAlign = 'center';
    for (let ydm = 25; ydm <= MAX_LINE_YD; ydm += 25) {
      const sx = wx(DOCK_X + ydm * YARD);
      if (sx > -40 && sx < viewW + 40) {
        ctx.fillRect(sx - 1, wy - 6, 2, 6);
        ctx.fillText(ydm, sx, wy + 18);
      }
    }

    // rings
    for (const r of S.rings) {
      const sx = wx(DOCK_X + r.yd * YARD);
      if (sx < -80 || sx > viewW + 80) continue;
      ctx.strokeStyle = r.hit ? '#FFC978' : 'rgba(247,243,231,.8)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(sx, wy + 6, r.r * YARD, 8, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.lineWidth = 1;
    }

    // dock
    const dsx = wx(0);
    ctx.fillStyle = '#6E3F22';
    ctx.fillRect(dsx, wy - 14, 110, 10);
    ctx.fillStyle = '#8F5B36';
    for (let i = 0; i < 7; i++) ctx.fillRect(dsx + 2 + i * 15, wy - 14, 12, 10);
    ctx.fillStyle = '#5A331B';
    ctx.fillRect(dsx + 14, wy - 4, 8, 40);
    ctx.fillRect(dsx + 86, wy - 4, 8, 40);

    // ball position (needed first: the rod bends toward it)
    const preSwing = (S.phase === 'ready' || S.phase === 'charge' || S.phase === 'downswing');
    const ballWX = (S.phase === 'reel' || S.phase === 'landed') ? DOCK_X + S.lineOutYd * YARD : S.ball.x;
    const ballWY = (S.phase === 'flight') ? wy - S.ball.y : preSwing ? wy - 30 : wy + 4;
    const bsx = wx(ballWX), bsy = ballWY;

    // golfer / angler
    const gx = wx(DOCK_X - 18);
    const { tipX, tipY } = drawAngler(gx, wy, bsx, bsy);

    // tee peg
    if (preSwing) {
      ctx.strokeStyle = '#5A331B'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(bsx, bsy + 5); ctx.lineTo(bsx, wy - 14); ctx.stroke();
      ctx.lineWidth = 1;
    }

    // fishing line
    if (S.phase !== 'snapped') {
      const anchorX = tipX, anchorY = tipY;
      const t = tensionFrac();
      const sag = (S.phase === 'reel') ? Math.max(2, 40 * (1 - t)) : 22;
      const vib = (t > 0.7) ? Math.sin(S.time * 70) * (t - 0.7) * 14 : 0;
      ctx.strokeStyle = t > 0.85 ? '#FF6B4A' : 'rgba(247,243,231,.85)';
      ctx.lineWidth = 1.4 / Math.max(0.75, z);           // stay visible when zoomed out
      ctx.beginPath();
      ctx.moveTo(anchorX, anchorY);
      ctx.quadraticCurveTo((anchorX + bsx) / 2, Math.max(anchorY, bsy) + sag + vib, bsx, bsy);
      ctx.stroke();
    }

    // splash
    if (S.splashT > 0) {
      ctx.strokeStyle = 'rgba(247,243,231,' + (S.splashT * 1.6) + ')';
      const rr = (0.5 - S.splashT) * 80 + 8;
      ctx.beginPath(); ctx.ellipse(bsx, wy + 6, rr, rr * 0.3, 0, 0, Math.PI * 2); ctx.stroke();
    }

    // fish shadow
    if (S.phase === 'reel' && S.fish) {
      const f = S.fish;
      const fy = wy + 22 + Math.sin(S.time * 5) * 4;
      ctx.fillStyle = f.st <= 0 ? 'rgba(180,180,180,.5)' : hexA(f.color, .75);
      ctx.beginPath();
      ctx.ellipse(bsx + (f.mode === 'run' ? 18 : 10), fy, 16 + f.bonus / 40, 6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(bsx + 30 + f.bonus / 40, fy);
      ctx.lineTo(bsx + 40 + f.bonus / 40, fy - 6 + Math.sin(S.time * 10) * 4);
      ctx.lineTo(bsx + 40 + f.bonus / 40, fy + 6);
      ctx.closePath(); ctx.fill();
    }

    // ball trail for neon ball
    if (hasUpgrade('neon_ball') && S.phase === 'flight') {
      if (!S.trail) S.trail = [];
      S.trail.push({ x: bsx, y: bsy });
      if (S.trail.length > 10) S.trail.shift();
    } else if (S.phase !== 'flight') {
      S.trail = [];
    }
    if (S.trail && S.trail.length) {
      for (let i = 0; i < S.trail.length; i++) {
        const pt = S.trail[i];
        const a = ((i + 1) / S.trail.length) * 0.45;
        ctx.fillStyle = `rgba(57, 255, 20, ${a})`;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, BALL_R * (0.3 + 0.7 * (i / S.trail.length)), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // ball
    if (hasUpgrade('neon_ball')) {
      ctx.shadowBlur = 12;
      ctx.shadowColor = '#39FF14';
      ctx.fillStyle = '#39FF14';
    } else {
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#F7F3E7';
    }
    ctx.beginPath(); ctx.arc(bsx, bsy, BALL_R / Math.max(0.75, z), 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.restore(); // end world layer

    // angler inset: when a long line pushes the angler off the left edge, show them in a
    // small window so the reel and rod stay visible (mainly portrait phones)
    const anglerScreenX = (gx - 16) * z;
    const insetA = Math.max(0, Math.min(1, -anglerScreenX / 30));
    if (insetA > 0 && S.rodT >= 0 && (S.phase === 'reel' || S.phase === 'landed' || S.phase === 'snapped')) {
      drawAnglerInset(wy, insetA);
    }

    drawHUD(wy);
  }

  // Stick-figure golfer. Draws the club, or (once the ball has splashed down) morphs it
  // into a bent fishing rod with a reel. pullX/pullY is where the line goes (the ball).
  // Returns the club head / rod tip, where the fishing line is tied.
  function drawAngler(gx, wy, pullX, pullY) {
    const hipY = wy - 32, footY = wy - 13, shX = gx + 2, shY = wy - 47;

    let clubA;
    if (S.phase === 'ready') {
      clubA = A_ADDRESS + Math.sin(S.time * 2) * 0.03;
    } else if (S.phase === 'charge') {
      clubA = topAngle(S.power);
    } else if (S.phase === 'downswing' || (S.phase === 'flight' && S.swingT < SWING_DUR)) {
      const aTop = topAngle(S.lockedPower);
      const pp = Math.min(1, S.swingT / SWING_DUR);
      clubA = aTop + (A_END - aTop) * (pp * pp);
    } else {
      clubA = A_END;
    }

    // m: 0 = club, 1 = rod
    const m = S.rodT < 0 ? 0 : S.rodT;
    const mBack = easeOutBack(m);
    const t = tensionFrac();
    const reeling = m > 0 && (S.phase === 'reel' || S.phase === 'landed');
    // rod angle: settles from the follow-through to the fishing pose (with a little
    // overshoot), then dips toward the water as tension rises
    const rodA = A_ROD + (reeling ? t * 0.35 : 0);
    const ang = m > 0 ? clubA + (rodA - clubA) * mBack : clubA;

    const leanClub = Math.max(-6, Math.min(6, (clubA - A_ADDRESS) * 1.6));
    const leanRod = reeling ? 2 + t * 6 + (S.holding ? 1.5 : 0) : 0;   // lean back against the pull
    const shx = shX - (leanClub + (leanRod - leanClub) * m);

    ctx.strokeStyle = '#0E1B14';
    ctx.fillStyle = '#0E1B14';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    // legs
    ctx.beginPath();
    ctx.moveTo(gx, hipY); ctx.lineTo(gx - 7, footY);
    ctx.moveTo(gx, hipY); ctx.lineTo(gx + 7, footY);
    // torso
    ctx.moveTo(gx, hipY); ctx.lineTo(shx, shY);
    ctx.stroke();
    // head
    ctx.beginPath(); ctx.arc(shx + 1, shY - 9, 6.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillRect(shx + 1, shY - 14, 9, 3);

    const dirX = Math.cos(ang), dirY = Math.sin(ang);
    const gripX = shx + dirX * 9, gripY = shY + dirY * 9;
    // arms
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(shx - 3, shY + 2); ctx.lineTo(gripX, gripY);
    ctx.moveTo(shx + 3, shY + 1); ctx.lineTo(gripX, gripY);
    ctx.stroke();

    if (m <= 0) {
      // golf club
      const tipX = shx + dirX * 32, tipY = shY + dirY * 32;
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(gripX, gripY); ctx.lineTo(tipX, tipY); ctx.stroke();
      ctx.beginPath(); ctx.arc(tipX, tipY, 3, 0, Math.PI * 2); ctx.fill();
      ctx.lineWidth = 1;
      return { tipX, tipY };
    }

    // fishing rod: shaft grows from club length to rod length, butt sticks out behind the grip
    const grow = easeOut(m);
    const len = 23 + grow * 25;                        // grip -> tip (club was 23)
    const butt = grow * 6;
    const strX = gripX + dirX * len, strY = gripY + dirY * len;
    // bend: the tip is pulled toward the line, more with tension
    let ux = pullX - strX, uy = pullY - strY;
    const ul = Math.hypot(ux, uy) || 1; ux /= ul; uy /= ul;
    const bend = reeling ? len * (0.12 + t * 0.38) * m : 0;
    const tipX = strX + ux * bend, tipY = strY + uy * bend;
    const ctrlX = gripX + dirX * len * 0.6, ctrlY = gripY + dirY * len * 0.6;

    // shimmer while transforming: the shaft flashes gold
    const flash = Math.sin(Math.PI * Math.min(1, m * 1.15));
    ctx.strokeStyle = flash > 0.05 ? mixHex('#0E1B14', '#FFC978', flash) : '#0E1B14';
    ctx.lineWidth = 3.2;                               // thick butt section
    ctx.beginPath();
    ctx.moveTo(gripX - dirX * butt, gripY - dirY * butt);
    ctx.lineTo(gripX + dirX * len * 0.3, gripY + dirY * len * 0.3);
    ctx.stroke();
    ctx.lineWidth = 2;                                 // tapering blank
    ctx.beginPath();
    ctx.moveTo(gripX + dirX * len * 0.25, gripY + dirY * len * 0.25);
    ctx.quadraticCurveTo(ctrlX, ctrlY, tipX, tipY);
    ctx.stroke();
    // club head shrinks away as the rod appears
    if (m < 0.6) {
      ctx.fillStyle = ctx.strokeStyle;
      ctx.beginPath(); ctx.arc(tipX, tipY, 3 * (1 - m / 0.6), 0, Math.PI * 2); ctx.fill();
    }
    // reel: spool hangs below the rod just ahead of the grip, handle spins while reeling
    const nX = -dirY, nY = dirX;                       // normal (below the rod for this pose)
    const rs = 4.5 * easeOutBack(Math.min(1, m * 1.4));
    if (rs > 0.3) {
      const rx = gripX + dirX * 4 + nX * 5, ry = gripY + dirY * 4 + nY * 5;
      ctx.lineWidth = 1.5; ctx.strokeStyle = '#0E1B14';
      ctx.beginPath(); ctx.moveTo(gripX + dirX * 4, gripY + dirY * 4); ctx.lineTo(rx, ry); ctx.stroke();
      ctx.fillStyle = '#0E1B14';
      ctx.beginPath(); ctx.arc(rx, ry, rs, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#FFC978';
      ctx.beginPath(); ctx.arc(rx, ry, rs * 0.4, 0, Math.PI * 2); ctx.fill();
      const ha = S.reelSpin;
      const hx = rx + Math.cos(ha) * rs * 1.5, hy = ry + Math.sin(ha) * rs * 1.5;
      ctx.strokeStyle = '#0E1B14'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(rx, ry); ctx.lineTo(hx, hy); ctx.stroke();
      ctx.fillStyle = '#F7F3E7';
      ctx.beginPath(); ctx.arc(hx, hy, 1.4, 0, Math.PI * 2); ctx.fill();
    }
    // sparkles around the rod mid-transform
    if (m < 1) {
      const sa = Math.sin(Math.PI * m);
      ctx.strokeStyle = 'rgba(255,214,150,' + (0.9 * sa).toFixed(3) + ')';
      ctx.lineWidth = 1.5;
      for (let i = 0; i < 6; i++) {
        const f = (i + 0.5) / 6;
        const px = gripX + dirX * len * f, py = gripY + dirY * len * f;
        const a = i * 2.1 + m * 6;
        const r0 = 3 + m * 6, r1 = r0 + 4 * sa;
        ctx.beginPath();
        ctx.moveTo(px + Math.cos(a) * r0, py + Math.sin(a) * r0);
        ctx.lineTo(px + Math.cos(a) * r1, py + Math.sin(a) * r1);
        ctx.stroke();
      }
    }
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#0E1B14'; ctx.fillStyle = '#0E1B14';
    return { tipX, tipY };
  }

  // Small framed view of the angler on the dock, used when the main camera has had to
  // leave them behind. a = opacity (fades in as they leave the screen).
  function drawAnglerInset(wy, a) {
    const bw = 124, bh = 112, bx = 12, by = Math.min(wy + 30, H - bh - 10);
    ctx.save();
    ctx.globalAlpha = a;
    roundRect(bx, by, bw, bh, 10);
    ctx.save();
    ctx.clip();
    const iwy = by + bh - 16;                          // inset waterline
    const g = ctx.createLinearGradient(0, by, 0, iwy);   // same dusk sky, so the silhouette reads
    g.addColorStop(0, '#8C3B52'); g.addColorStop(1, '#E08A4E');
    ctx.fillStyle = g; ctx.fillRect(bx, by, bw, iwy - by);
    ctx.fillStyle = '#0F4C52'; ctx.fillRect(bx, iwy, bw, bh);
    ctx.fillStyle = '#6E3F22'; ctx.fillRect(bx, iwy - 14, 64, 10);   // dock
    const gx = bx + 30;
    // the line leaves the inset toward the ball (off to the right, low)
    const pullX = bx + bw + 120, pullY = iwy + 4;
    const { tipX, tipY } = drawAngler(gx, iwy, pullX, pullY);
    if (S.phase !== 'snapped') {
      const t = tensionFrac();
      ctx.strokeStyle = t > 0.85 ? '#FF6B4A' : 'rgba(247,243,231,.85)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(tipX, tipY);
      ctx.quadraticCurveTo((tipX + bx + bw) / 2, tipY + 10 + 20 * (1 - t), bx + bw, iwy + 2);
      ctx.stroke();
    }
    ctx.restore();                                     // drop the clip, then draw the frame
    roundRect(bx, by, bw, bh, 10);
    ctx.strokeStyle = 'rgba(247,243,231,.45)'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.restore();
  }

  function tri(x, y, w, h) {
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + w / 2, y - h); ctx.lineTo(x + w, y); ctx.closePath(); ctx.fill();
  }
  function hexA(hex, a) {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`;
  }

  function drawHUD(wy) {
    ctx.textAlign = 'left';
    // score
    ctx.fillStyle = '#F7F3E7'; ctx.font = '30px Staatliches, Arial Narrow, sans-serif';
    ctx.fillText(S.score, 18, 40);
    ctx.font = '12px ui-monospace,monospace'; ctx.fillStyle = 'rgba(247,243,231,.6)';
    ctx.fillText('POINTS', 18, 56);

    // balls remaining
    for (let i = 0; i < S.balls; i++) {
      ctx.fillStyle = '#F7F3E7';
      ctx.beginPath(); ctx.arc(30 + i * 20, 76, 6, 0, Math.PI * 2); ctx.fill();
    }

    // wind
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(247,243,231,.85)'; ctx.font = '14px ui-monospace,monospace';
    const wdir = S.wind >= 0 ? '\u2192' : '\u2190';
    ctx.fillText('WIND ' + wdir + ' ' + Math.abs(S.wind).toFixed(0) + ' MPH', W - 18, 34);

    // distance readout
    if (S.phase === 'flight' || S.phase === 'reel') {
      const d = (S.phase === 'flight') ? (S.ball.x - DOCK_X) / YARD : S.lineOutYd;
      ctx.fillText(Math.max(0, d).toFixed(0) + ' YD OUT', W - 18, 54);
      if (S.shotMult > 1 && S.phase === 'reel') { ctx.fillStyle = '#FFC978'; ctx.fillText('RING! 2\u00D7 SHOT', W - 18, 74); }
    }

    ctx.textAlign = 'center';

    // power meter
    if (S.phase === 'charge' || S.phase === 'ready') {
      const mw = Math.min(340, W - 80), mx = (W - mw) / 2, my = H - 64;
      ctx.fillStyle = 'rgba(7,26,22,.7)'; roundRect(mx - 6, my - 6, mw + 12, 26, 8); ctx.fill();
      ctx.fillStyle = 'rgba(247,243,231,.18)'; ctx.fillRect(mx, my, mw * 0.85, 14);
      ctx.fillStyle = 'rgba(196,80,46,.55)';  ctx.fillRect(mx + mw * 0.85, my, mw * 0.15, 14);
      const pw = Math.min(1, S.power / 100) * mw;
      ctx.fillStyle = S.power > 85 ? '#FF6B4A' : '#FFC978';
      ctx.fillRect(mx, my, pw, 14);
      ctx.fillStyle = 'rgba(247,243,231,.8)'; ctx.font = '13px ui-monospace,monospace';
      ctx.fillText(S.phase === 'ready' ? 'HOLD TO SWING' : 'RELEASE TO HIT \u00B7 RED = SNAP RISK', W / 2, my - 12);
    }

    // tension meter
    if (S.phase === 'reel') {
      const mw = Math.min(340, W - 80), mx = (W - mw) / 2, my = H - 64;
      ctx.fillStyle = 'rgba(7,26,22,.7)'; roundRect(mx - 6, my - 6, mw + 12, 26, 8); ctx.fill();
      ctx.fillStyle = 'rgba(247,243,231,.18)'; ctx.fillRect(mx, my, mw, 14);
      const maxTension = hasUpgrade('braided_line') ? 120 : 100;
      const t = Math.min(1, S.tension / maxTension);
      ctx.fillStyle = t > 0.85 ? '#FF6B4A' : t > 0.6 ? '#E08A4E' : '#7FA65A';
      ctx.fillRect(mx, my, mw * t, 14);
      ctx.fillStyle = 'rgba(247,243,231,.85)'; ctx.font = '13px ui-monospace,monospace';
      let hint = 'HOLD TO REEL \u00B7 TENSION SNAPS AT FULL';
      if (S.fish && S.fish.st > 0) hint = S.fish.mode === 'run'
        ? S.fish.name + ' RUNNING \u2014 LET GO!'
        : (S.fish.mt <= FISH_TUNE.runWarnSecs
          ? S.fish.name + ' ABOUT TO RUN \u2014 EASE OFF'
          : S.fish.name + ' RESTING \u2014 REEL NOW');
      if (S.fish && S.fish.st <= 0) hint = S.fish.name + ' TIRED \u2014 HAUL IT IN';
      ctx.fillText(hint, W / 2, my - 12);
    }

    // toast
    if (S.toast) {
      const a = Math.min(1, S.toast.t / 0.4);
      ctx.fillStyle = 'rgba(255,201,120,' + a + ')';
      ctx.font = '26px Staatliches, Arial Narrow, sans-serif';
      ctx.fillText(S.toast.text, W / 2, H * 0.28);
    }

    // landed message
    if (S.phase === 'landed' && S.msg) {
      ctx.fillStyle = '#FFC978'; ctx.font = '42px Staatliches, Arial Narrow, sans-serif';
      ctx.fillText(S.msg, W / 2, H * 0.34);
    }
    if (S.phase === 'snapped' && S.msg) {
      ctx.fillStyle = 'rgba(247,243,231,.9)'; ctx.font = '15px ui-monospace,monospace';
      ctx.fillText(S.msg, W / 2, H * 0.52);
    }
  }

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  // ---------- loop ----------
  function frame(now) {
    const dt = Math.min(0.033, (now - last) / 1000);
    last = now;
    if (S.phase) update(dt);
    if (S.phase) draw();
    requestAnimationFrame(frame);
  }
  newRound();
  requestAnimationFrame(frame);

  const RG_GAME = {
    S,
    newRound,
    nextBall,
    toast,
    onGameOver: null
  };

  if (typeof window !== 'undefined') {
    window.RG_GAME = RG_GAME;
  }
})();
