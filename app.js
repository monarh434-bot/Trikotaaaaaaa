(() => {
  'use strict';

  const CFG = window.APP_CONFIG || {};
  const targetScore = CFG.targetScore || 5;
  const queuePollMs = CFG.queuePollMs || 2200;
  const statePushMs = CFG.statePushMs || 70;
  const queueBaseRange = CFG.queueBaseRange || 80;

  const skins = [
    { id: 'blaze', name: 'Blaze', role: 'Скоростной нападающий', desc: 'Баланс скорости и силы удара.', colorA: '#ff8e47', colorB: '#ffbf6f', accent: '#ff6f2c', price: 0 },
    { id: 'misty', name: 'Misty', role: 'Лёгкий дриблер', desc: 'Мягкое управление и точный отскок.', colorA: '#73c8ff', colorB: '#a0edff', accent: '#56a7ff', price: 150 },
    { id: 'pepper', name: 'Pepper', role: 'Мощный форвард', desc: 'Сильные удары и агрессивный стиль.', colorA: '#7f6cff', colorB: '#aa9dff', accent: '#5c46f0', price: 220 },
    { id: 'mint', name: 'Mint', role: 'Лёгкий защитник', desc: 'Чуть быстрее возвращается в позицию.', colorA: '#54d89a', colorB: '#a8f5ca', accent: '#26b46c', price: 190 }
  ];

  const els = {
    app: document.getElementById('app'),
    topbar: document.getElementById('topbar'),
    bottomNav: document.getElementById('bottomNav'),
    screens: [...document.querySelectorAll('.screen')],
    navButtons: [...document.querySelectorAll('[data-nav]')],
    hudElo: document.getElementById('hudElo'),
    hudCoins: document.getElementById('hudCoins'),
    summaryElo: document.getElementById('summaryElo'),
    summaryWins: document.getElementById('summaryWins'),
    summaryLosses: document.getElementById('summaryLosses'),
    homeSkinPreview: document.getElementById('homeSkinPreview'),
    homeSkinName: document.getElementById('homeSkinName'),
    homeSkinRole: document.getElementById('homeSkinRole'),
    lastResult: document.getElementById('lastResult'),
    queueStatusHome: document.getElementById('queueStatusHome'),
    queueStatusPlay: document.getElementById('queueStatusPlay'),
    queueRange: document.getElementById('queueRange'),
    profileIdText: document.getElementById('profileIdText'),
    skinsGrid: document.getElementById('skinsGrid'),
    leaderboardList: document.getElementById('leaderboardList'),
    playerNameInput: document.getElementById('playerNameInput'),
    soundToggle: document.getElementById('soundToggle'),
    vibrationToggle: document.getElementById('vibrationToggle'),
    btnSaveSettings: document.getElementById('btnSaveSettings'),
    btnOnline: document.getElementById('btnOnline'),
    btnCancelOnline: document.getElementById('btnCancelOnline'),
    btnBot: document.getElementById('btnBot'),
    btnTraining: document.getElementById('btnTraining'),
    btnExitGame: document.getElementById('btnExitGame'),
    btnPauseGame: document.getElementById('btnPauseGame'),
    btnResumeGame: document.getElementById('btnResumeGame'),
    btnExitOverlay: document.getElementById('btnExitOverlay'),
    matchTitle: document.getElementById('matchTitle'),
    matchSubtitle: document.getElementById('matchSubtitle'),
    leftAvatar: document.getElementById('leftAvatar'),
    rightAvatar: document.getElementById('rightAvatar'),
    leftName: document.getElementById('leftName'),
    rightName: document.getElementById('rightName'),
    leftElo: document.getElementById('leftElo'),
    rightElo: document.getElementById('rightElo'),
    leftScore: document.getElementById('leftScore'),
    rightScore: document.getElementById('rightScore'),
    canvas: document.getElementById('gameCanvas'),
    goalFlash: document.getElementById('goalFlash'),
    overlay: document.getElementById('overlay'),
    overlayTitle: document.getElementById('overlayTitle'),
    overlayText: document.getElementById('overlayText')
  };
  const ctx = els.canvas.getContext('2d');

  let supabase = null;
  try {
    if (window.supabase && CFG.supabaseUrl && CFG.supabaseAnonKey) {
      supabase = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey);
    }
  } catch (e) {
    console.warn('Supabase init failed', e);
  }

  const profileKey = 'cat_hockey_elo_profile_v3';
  const defaultProfile = {
    id: `player_${cryptoRandom()}`,
    name: `Player ${Math.floor(100 + Math.random() * 900)}`,
    elo: CFG.defaultElo || 1000,
    wins: 0,
    losses: 0,
    draws: 0,
    coins: CFG.defaultCoins || 250,
    skinId: 'blaze',
    soundEnabled: true,
    vibrationEnabled: true,
    lastResult: 'ещё не сыграно'
  };

  let profile = loadProfile();
  let queueTimer = null;
  let onlineStateTimer = null;
  let matchChannel = null;
  let currentMatch = null;
  let audioCtx = null;
  let lastPushedAt = 0;

  const game = {
    mode: 'bot',
    running: false,
    paused: false,
    playerSide: 'bottom',
    isHost: true,
    loopId: 0,
    lastTs: 0,
    speedMul: 1,
    pointerActive: false,
    player: null,
    enemy: null,
    puck: null,
    remoteState: null,
    score: { player: 0, enemy: 0 },
    targetScore,
    maxPlayerY: 0,
    minPlayerY: 0,
    enemyMinY: 0,
    enemyMaxY: 0,
    opponentMeta: null,
    pendingFinish: false
  };

  init();

  function init() {
    setupCanvasSize();
    window.addEventListener('resize', setupCanvasSize);
    bindUi();
    renderSkins();
    syncUi();
    showScreen('home');
    loadLeaderboard();
    registerPresenceCleanup();
  }

  function bindUi() {
    els.navButtons.forEach(btn => btn.addEventListener('click', () => showScreen(btn.dataset.nav)));
    els.btnSaveSettings.addEventListener('click', saveSettingsFromForm);
    els.btnBot.addEventListener('click', () => startLocalGame('bot'));
    els.btnTraining.addEventListener('click', () => startLocalGame('training'));
    els.btnOnline.addEventListener('click', startMatchmaking);
    els.btnCancelOnline.addEventListener('click', cancelMatchmaking);
    els.btnExitGame.addEventListener('click', leaveGameToMenu);
    els.btnPauseGame.addEventListener('click', togglePause);
    els.btnResumeGame.addEventListener('click', resumeGame);
    els.btnExitOverlay.addEventListener('click', leaveGameToMenu);

    const startPointer = evt => {
      initAudio();
      game.pointerActive = true;
      movePlayerFromEvent(evt);
    };
    const movePointer = evt => {
      if (!game.pointerActive || !game.running || game.paused) return;
      evt.preventDefault?.();
      movePlayerFromEvent(evt);
    };
    const endPointer = () => {
      game.pointerActive = false;
      if (game.player) {
        game.player.vx *= 0.2;
        game.player.vy *= 0.2;
      }
    };

    els.canvas.addEventListener('touchstart', startPointer, { passive: false });
    els.canvas.addEventListener('touchmove', movePointer, { passive: false });
    els.canvas.addEventListener('touchend', endPointer, { passive: true });
    els.canvas.addEventListener('mousedown', startPointer);
    window.addEventListener('mousemove', movePointer);
    window.addEventListener('mouseup', endPointer);
  }

  function showScreen(name) {
    els.screens.forEach(s => s.classList.toggle('active', s.dataset.screen === name));
    document.querySelectorAll('.tab-btn').forEach(btn => btn.classList.toggle('active', btn.dataset.nav === name));
    if (name === 'game') {
      els.app.classList.add('in-game');
    } else {
      els.app.classList.remove('in-game');
    }
    if (name === 'leaderboard') loadLeaderboard();
  }

  function renderSkins() {
    els.skinsGrid.innerHTML = '';
    skins.forEach(skin => {
      const card = document.createElement('button');
      card.className = 'skin-card' + (skin.id === profile.skinId ? ' active' : '');
      card.innerHTML = `
        <div class="avatar-big" style="background: linear-gradient(180deg, ${skin.colorA}, ${skin.colorB})"></div>
        <div class="meta">
          <div class="skin-name">${escapeHtml(skin.name)}</div>
          <div class="skin-desc">${escapeHtml(skin.role)} • ${escapeHtml(skin.desc)}</div>
        </div>
        <div class="skin-badge">${skin.price === 0 ? 'базовый' : skin.price + ' 🪙'}</div>
      `;
      card.addEventListener('click', () => {
        if (skin.price > 0 && profile.coins < skin.price && profile.skinId !== skin.id) {
          toast('Не хватает монет на этот скин');
          return;
        }
        if (skin.price > 0 && profile.skinId !== skin.id) {
          profile.coins -= skin.price;
        }
        profile.skinId = skin.id;
        saveProfile();
        renderSkins();
        syncUi();
      });
      els.skinsGrid.appendChild(card);
    });
  }

  function syncUi() {
    const skin = currentSkin();
    els.hudElo.textContent = Math.round(profile.elo);
    els.hudCoins.textContent = profile.coins;
    els.summaryElo.textContent = Math.round(profile.elo);
    els.summaryWins.textContent = profile.wins;
    els.summaryLosses.textContent = profile.losses;
    els.lastResult.textContent = profile.lastResult || 'ещё не сыграно';
    els.queueStatusHome.textContent = queueTimer ? 'поиск соперника…' : 'не в поиске';
    els.queueStatusPlay.textContent = queueTimer ? 'поиск соперника…' : 'не в очереди';
    els.queueRange.textContent = `±${searchRange()} ELO`;
    els.profileIdText.textContent = profile.id;
    els.playerNameInput.value = profile.name;
    els.soundToggle.checked = profile.soundEnabled;
    els.vibrationToggle.checked = profile.vibrationEnabled;
    els.homeSkinName.textContent = skin.name;
    els.homeSkinRole.textContent = skin.role;
    styleCatAvatar(els.homeSkinPreview, skin);
  }

  function saveSettingsFromForm() {
    profile.name = (els.playerNameInput.value || '').trim() || profile.name;
    profile.soundEnabled = !!els.soundToggle.checked;
    profile.vibrationEnabled = !!els.vibrationToggle.checked;
    saveProfile();
    syncUi();
    upsertProfile();
    toast('Профиль сохранён');
  }

  async function loadLeaderboard() {
    if (!supabase) {
      els.leaderboardList.innerHTML = '<div>Supabase не подключён. Локальная игра работает, но онлайн-рейтинг недоступен.</div>';
      return;
    }
    try {
      const { data, error } = await supabase
        .from('player_profiles')
        .select('id,name,elo,wins,skin_id')
        .order('elo', { ascending: false })
        .limit(25);
      if (error) throw error;
      els.leaderboardList.innerHTML = (data || []).map((row, i) => {
        const skin = skins.find(s => s.id === row.skin_id) || skins[0];
        return `
          <div class="leaderboard-item">
            <div style="display:flex;align-items:center;gap:10px;min-width:0;">
              <div class="place">${i + 1}</div>
              <div class="avatar-mini" style="background: linear-gradient(180deg, ${skin.colorA}, ${skin.colorB})"></div>
              <div style="min-width:0;">
                <strong>${escapeHtml(row.name || 'Player')}</strong>
                <div class="label">Побед: ${row.wins || 0}</div>
              </div>
            </div>
            <strong>${Math.round(row.elo || 1000)}</strong>
          </div>
        `;
      }).join('') || '<div>Пока пусто.</div>';
    } catch (e) {
      console.warn(e);
      els.leaderboardList.innerHTML = '<div>Не удалось загрузить рейтинг. Проверь SQL схему в Supabase.</div>';
    }
  }

  async function upsertProfile() {
    if (!supabase) return;
    try {
      const skin = currentSkin();
      const payload = {
        id: profile.id,
        name: profile.name,
        elo: Math.round(profile.elo),
        wins: profile.wins,
        losses: profile.losses,
        draws: profile.draws,
        coins: profile.coins,
        skin_id: skin.id,
        skin_payload: skin,
        updated_at: new Date().toISOString()
      };
      const { error } = await supabase.from('player_profiles').upsert(payload);
      if (error) throw error;
    } catch (e) {
      console.warn('upsertProfile failed', e);
    }
  }

  function startLocalGame(mode) {
    cleanupRealtime();
    initGameState(mode, {
      opponentName: mode === 'training' ? 'Training Bot' : 'Bot Nova',
      opponentElo: mode === 'training' ? 900 : 1020,
      opponentSkin: mode === 'training' ? skins[1] : skins[2],
      side: 'bottom',
      host: true
    });
    showScreen('game');
    startLoop();
  }

  function initGameState(mode, options) {
    const side = options.side || 'bottom';
    const ownSkin = currentSkin();
    const oppSkin = options.opponentSkin || skins[1];
    game.mode = mode;
    game.running = true;
    game.paused = false;
    game.isHost = options.host !== false;
    game.playerSide = side;
    game.speedMul = mode === 'training' ? (CFG.trainingMultiplier || 1.25) : 1;
    game.lastTs = 0;
    game.pendingFinish = false;
    game.player = makeMallet(210, 650, ownSkin);
    game.enemy = makeMallet(210, 110, oppSkin);
    game.puck = { x: 210, y: 380, r: 16, vx: 0, vy: 0, trail: [] };
    game.score = { player: 0, enemy: 0 };
    game.opponentMeta = {
      name: options.opponentName || 'Соперник',
      elo: options.opponentElo || 1000,
      skin: oppSkin
    };

    game.player.minY = 420;
    game.player.maxY = 760 - game.player.r - 10;
    game.enemy.minY = 10 + game.enemy.r;
    game.enemy.maxY = 340;

    els.matchTitle.textContent = mode === 'online' ? '1 на 1 онлайн' : mode === 'training' ? 'Тренировка скорости' : 'Матч против бота';
    els.matchSubtitle.textContent = mode === 'training' ? 'ускоренная физика и сильный удар' : 'до 5 голов';
    els.leftName.textContent = profile.name;
    els.leftElo.textContent = `ELO ${Math.round(profile.elo)}`;
    els.rightName.textContent = game.opponentMeta.name;
    els.rightElo.textContent = `ELO ${Math.round(game.opponentMeta.elo)}`;
    styleCatAvatar(els.leftAvatar, ownSkin);
    styleCatAvatar(els.rightAvatar, oppSkin);
    updateScoreUi();
    hideOverlay();
    clearGoalFlash();
  }

  function startLoop() {
    stopLoop();
    game.loopId = requestAnimationFrame(loop);
  }

  function stopLoop() {
    if (game.loopId) cancelAnimationFrame(game.loopId);
    game.loopId = 0;
  }

  function loop(ts) {
    if (!game.running) return;
    if (game.paused) {
      renderArena();
      game.loopId = requestAnimationFrame(loop);
      return;
    }
    if (!game.lastTs) game.lastTs = ts;
    const dt = Math.min(0.022, (ts - game.lastTs) / 1000);
    game.lastTs = ts;

    if (game.mode === 'bot' || game.mode === 'training') updateBot(dt);
    if (game.mode === 'online') updateOnline(dt);
    if (game.mode !== 'online' || game.isHost) stepPuck(dt);
    renderArena();
    game.loopId = requestAnimationFrame(loop);
  }

  function updateBot(dt) {
    const difficulty = game.mode === 'training' ? 0.78 : (CFG.botDifficulty || 0.9);
    const anticipateX = game.puck.x + clamp(game.puck.vx * 0.05, -55, 55);
    const targetY = clamp(140 + (game.puck.y - 120) * 0.34, game.enemy.minY + 30, game.enemy.maxY - 30);
    smoothMove(game.enemy, anticipateX, targetY, dt, 7.2 * difficulty);
    resolveMalletPuck(game.enemy, dt);
  }

  function updateOnline(dt) {
    resolveMalletPuck(game.player, dt);
    if (game.isHost) {
      if (game.remoteState) {
        const remote = game.playerSide === 'bottom' ? game.remoteState.top : game.remoteState.bottom;
        if (remote) {
          game.enemy.x = lerp(game.enemy.x, remote.x, 0.38);
          game.enemy.y = lerp(game.enemy.y, remote.y, 0.38);
          game.enemy.vx = remote.vx || 0;
          game.enemy.vy = remote.vy || 0;
        }
      }
      resolveMalletPuck(game.enemy, dt);
    } else if (game.remoteState) {
      const st = game.remoteState;
      game.puck.x = lerp(game.puck.x, st.puck.x, 0.34);
      game.puck.y = lerp(game.puck.y, st.puck.y, 0.34);
      game.puck.vx = st.puck.vx;
      game.puck.vy = st.puck.vy;
      const remote = game.playerSide === 'bottom' ? st.top : st.bottom;
      if (remote) {
        game.enemy.x = lerp(game.enemy.x, remote.x, 0.4);
        game.enemy.y = lerp(game.enemy.y, remote.y, 0.4);
      }
      syncScoreFromOnline(st.score);
      if (st.finished && !game.pendingFinish) {
        const result = st.winnerId ? (st.winnerId === profile.id ? 'win' : 'lose') : 'draw';
        finishGame(result, false);
      }
    }
    pushOnlineStateThrottled();
  }

  function stepPuck(dt) {
    const puck = game.puck;
    puck.x += puck.vx * dt;
    puck.y += puck.vy * dt;
    puck.vx *= 0.995;
    puck.vy *= 0.995;
    const capX = 1320 * game.speedMul;
    const capY = 1500 * game.speedMul;
    puck.vx = clamp(puck.vx, -capX, capX);
    puck.vy = clamp(puck.vy, -capY, capY);
    if (Math.abs(puck.vx) + Math.abs(puck.vy) < 18) {
      puck.vx *= 0.97;
      puck.vy *= 0.97;
    }

    const sideWall = 420 - puck.r;
    if (puck.x < puck.r) {
      puck.x = puck.r;
      puck.vx = Math.abs(puck.vx) * 0.98;
      playSound('wall');
    }
    if (puck.x > sideWall) {
      puck.x = sideWall;
      puck.vx = -Math.abs(puck.vx) * 0.98;
      playSound('wall');
    }

    const goalLeft = 138;
    const goalRight = 282;
    const inGoal = puck.x > goalLeft && puck.x < goalRight;

    if (puck.y <= puck.r) {
      if (inGoal) {
        awardGoal('player');
        return;
      }
      puck.y = puck.r;
      puck.vy = Math.abs(puck.vy) * 0.98;
      playSound('wall');
    }
    if (puck.y >= 760 - puck.r) {
      if (inGoal) {
        awardGoal('enemy');
        return;
      }
      puck.y = 760 - puck.r;
      puck.vy = -Math.abs(puck.vy) * 0.98;
      playSound('wall');
    }

    resolveMalletPuck(game.player, dt);
  }

  function awardGoal(side) {
    if (!game.running) return;
    if (side === 'player') game.score.player += 1;
    else game.score.enemy += 1;

    if (game.mode === 'online' && game.playerSide === 'top') {
      const s = game.score.player;
      game.score.player = game.score.enemy;
      game.score.enemy = s;
    }
    updateScoreUi();
    showGoalFlash();
    playSound('goal');
    vibrate(16);

    if (game.score.player >= game.targetScore || game.score.enemy >= game.targetScore) {
      finishGame(game.score.player > game.score.enemy ? 'win' : 'lose', true);
    } else {
      resetPuck(side === 'player' ? -1 : 1);
    }
  }

  function resetPuck(direction = 1) {
    game.puck.x = 210;
    game.puck.y = 380;
    game.puck.vx = (Math.random() - 0.5) * 280;
    game.puck.vy = direction * (320 + Math.random() * 120);
    game.puck.trail = [];
  }

  function resolveMalletPuck(mallet, dt) {
    const dx = game.puck.x - mallet.x;
    const dy = game.puck.y - mallet.y;
    const dist = Math.hypot(dx, dy) || 1;
    const minDist = game.puck.r + mallet.r;
    if (dist >= minDist) return;

    const nx = dx / dist;
    const ny = dy / dist;
    const overlap = minDist - dist;
    game.puck.x += nx * overlap;
    game.puck.y += ny * overlap;

    const velocityIntoNormal = mallet.vx * nx + mallet.vy * ny;
    const force = Math.max(0, velocityIntoNormal) + mallet.swing;
    const baseImpulse = 680 + force * 0.9;
    const angleBoost = 1 + Math.min(0.45, Math.abs(mallet.vx) / 900 + Math.abs(mallet.vy) / 900);
    const impulse = baseImpulse * angleBoost * game.speedMul;
    game.puck.vx += nx * impulse * dt * 18 + mallet.vx * 0.22;
    game.puck.vy += ny * impulse * dt * 18 + mallet.vy * 0.22;

    const speed = Math.hypot(game.puck.vx, game.puck.vy);
    const maxSpeed = (game.mode === 'training' ? 1620 : 1450) * game.speedMul;
    if (speed > maxSpeed) {
      const ratio = maxSpeed / speed;
      game.puck.vx *= ratio;
      game.puck.vy *= ratio;
    }
    playSound('hit');
    vibrate(8);
  }

  function movePlayerFromEvent(evt) {
    if (!game.player) return;
    const rect = els.canvas.getBoundingClientRect();
    const point = evt.touches ? evt.touches[0] : evt;
    const x = ((point.clientX - rect.left) / rect.width) * 420;
    const y = ((point.clientY - rect.top) / rect.height) * 760;
    const prevX = game.player.x;
    const prevY = game.player.y;
    game.player.x = clamp(x, game.player.r + 8, 420 - game.player.r - 8);
    game.player.y = clamp(y, game.player.minY, game.player.maxY);
    game.player.vx = (game.player.x - prevX) * 9.2;
    game.player.vy = (game.player.y - prevY) * 9.2;
    game.player.swing = Math.min(920, Math.hypot(game.player.vx, game.player.vy));
  }

  function smoothMove(mallet, tx, ty, dt, speed) {
    const nx = mallet.x + (tx - mallet.x) * Math.min(1, dt * speed);
    const ny = mallet.y + (ty - mallet.y) * Math.min(1, dt * speed);
    mallet.vx = (nx - mallet.x) / Math.max(dt, 0.001);
    mallet.vy = (ny - mallet.y) / Math.max(dt, 0.001);
    mallet.swing = Math.min(700, Math.hypot(mallet.vx, mallet.vy) * 0.75);
    mallet.x = clamp(nx, mallet.r + 8, 420 - mallet.r - 8);
    mallet.y = clamp(ny, mallet.minY, mallet.maxY);
  }

  function renderArena() {
    ctx.clearRect(0, 0, 420, 760);
    drawRink();
    drawGoals();
    drawFaceoffs();
    drawPuckTrail();
    drawMallet(game.enemy);
    drawMallet(game.player);
    drawPuck();
  }

  function drawRink() {
    const grad = ctx.createLinearGradient(0, 0, 0, 760);
    grad.addColorStop(0, '#f1fbff');
    grad.addColorStop(1, '#dbf5ff');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 420, 760);
    ctx.strokeStyle = 'rgba(86, 156, 194, 0.40)';
    ctx.lineWidth = 6;
    roundedRect(ctx, 8, 8, 404, 744, 28);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 96, 106, 0.38)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(18, 380);
    ctx.lineTo(402, 380);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(210, 380, 58, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(82, 132, 219, 0.32)';
    ctx.stroke();
  }

  function drawGoals() {
    drawGoalMouth(138, 0);
    drawGoalMouth(138, 742);
  }

  function drawGoalMouth(x, y) {
    ctx.fillStyle = 'rgba(255,255,255,0.86)';
    ctx.fillRect(x, y, 144, 18);
    ctx.strokeStyle = 'rgba(86, 156, 194, 0.52)';
    ctx.strokeRect(x, y, 144, 18);
  }

  function drawFaceoffs() {
    ctx.strokeStyle = 'rgba(255, 96, 106, 0.30)';
    ctx.lineWidth = 3;
    [[110,150],[310,150],[110,610],[310,610]].forEach(([x, y]) => {
      ctx.beginPath();
      ctx.arc(x, y, 46, 0, Math.PI * 2);
      ctx.stroke();
    });
  }

  function drawPuckTrail() {
    const trail = game.puck.trail;
    const speed = Math.hypot(game.puck.vx, game.puck.vy);
    trail.unshift({ x: game.puck.x, y: game.puck.y, a: Math.min(0.32, speed / 3600) });
    if (trail.length > 9) trail.pop();
    trail.forEach((p, i) => {
      ctx.fillStyle = `rgba(39,39,39,${p.a * (1 - i / trail.length)})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(4, 12 - i), 0, Math.PI * 2);
      ctx.fill();
    });
  }

  function drawPuck() {
    const g = ctx.createRadialGradient(game.puck.x - 4, game.puck.y - 6, 2, game.puck.x, game.puck.y, 18);
    g.addColorStop(0, '#444');
    g.addColorStop(1, '#0b0b0b');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(game.puck.x, game.puck.y, game.puck.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  function drawMallet(mallet) {
    if (!mallet) return;
    const grad = ctx.createLinearGradient(mallet.x - mallet.r, mallet.y - mallet.r, mallet.x + mallet.r, mallet.y + mallet.r);
    grad.addColorStop(0, mallet.colorA);
    grad.addColorStop(1, mallet.colorB);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(mallet.x, mallet.y, mallet.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.96)';
    ctx.beginPath();
    ctx.arc(mallet.x, mallet.y + 4, mallet.r * 0.62, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = mallet.accent;
    ctx.beginPath();
    ctx.arc(mallet.x - 8, mallet.y, 4, 0, Math.PI * 2);
    ctx.arc(mallet.x + 8, mallet.y, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ff8365';
    ctx.beginPath();
    ctx.arc(mallet.x, mallet.y + 9, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(45,33,68,0.9)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(mallet.x, mallet.y + 11, 9, 0.1 * Math.PI, 0.9 * Math.PI);
    ctx.stroke();
  }

  async function finishGame(result, persistResult) {
    if (game.pendingFinish) return;
    game.pendingFinish = true;
    game.running = false;
    stopLoop();

    const title = result === 'win' ? 'Победа!' : result === 'lose' ? 'Поражение' : 'Ничья';
    showOverlay(title, result === 'win' ? 'Ты забрал матч и поднял рейтинг.' : result === 'lose' ? 'Соперник оказался сильнее.' : 'Рейтинг почти не изменился.');

    if (persistResult) {
      if (game.mode === 'online' && currentMatch) {
        await finalizeOnlineResult(result);
      } else {
        await applyResult(result, game.mode !== 'training', game.opponentMeta.elo);
      }
    }
  }

  async function finalizeOnlineResult(result) {
    const winnerId = result === 'draw' ? null : (result === 'win' ? profile.id : getOpponentId());
    try {
      if (supabase && currentMatch) {
        const nextState = structuredClone(currentMatch.state || defaultOnlineState());
        nextState.finished = true;
        nextState.winnerId = winnerId;
        nextState.score = normalizedOnlineScore();
        nextState.updatedAt = Date.now();
        await supabase.from('matches').update({ status: 'finished', winner_id: winnerId, state: nextState, updated_at: new Date().toISOString() }).eq('id', currentMatch.id);
      }
    } catch (e) {
      console.warn('finalizeOnlineResult failed', e);
    }
    const oppElo = currentMatch ? (currentMatch.player_one_id === profile.id ? currentMatch.player_two_elo : currentMatch.player_one_elo) : 1000;
    await applyResult(result, true, oppElo);
  }

  async function applyResult(result, affectElo, opponentElo) {
    let delta = 0;
    if (affectElo) {
      delta = calculateEloDelta(profile.elo, opponentElo, result);
      profile.elo = Math.max(100, Math.round(profile.elo + delta));
    }
    if (result === 'win') {
      profile.wins += 1;
      profile.coins += affectElo ? 35 : 18;
    } else if (result === 'lose') {
      profile.losses += 1;
      profile.coins += 10;
    } else {
      profile.draws += 1;
      profile.coins += 18;
    }
    profile.lastResult = `${result === 'win' ? 'победа' : result === 'lose' ? 'поражение' : 'ничья'} • ${affectElo ? (delta >= 0 ? '+' : '') + delta + ' ELO' : 'без ELO'}`;
    saveProfile();
    syncUi();
    renderSkins();
    await upsertProfile();
    loadLeaderboard();
  }

  function calculateEloDelta(myElo, oppElo, result) {
    const actual = result === 'win' ? 1 : result === 'draw' ? 0.5 : 0;
    const expected = 1 / (1 + Math.pow(10, (oppElo - myElo) / 400));
    const k = myElo < 1200 ? 34 : myElo < 1800 ? 28 : 22;
    return Math.round(k * (actual - expected));
  }

  async function startMatchmaking() {
    if (!supabase) {
      toast('Supabase не подключён. Онлайн сейчас недоступен.');
      return;
    }
    await upsertProfile();
    syncUi();
    showScreen('play');
    try {
      await supabase.from('matchmaking_queue').delete().eq('player_id', profile.id);
      await supabase.from('matchmaking_queue').insert({
        player_id: profile.id,
        player_name: profile.name,
        elo: Math.round(profile.elo),
        skin_id: profile.skinId
      });
      if (queueTimer) clearInterval(queueTimer);
      queueTimer = setInterval(tryFindMatch, queuePollMs);
      syncUi();
      tryFindMatch();
    } catch (e) {
      console.warn(e);
      toast('Не удалось запустить поиск');
    }
  }

  async function tryFindMatch() {
    if (!supabase) return;
    try {
      const min = Math.round(profile.elo - searchRange());
      const max = Math.round(profile.elo + searchRange());
      const { data, error } = await supabase
        .from('matchmaking_queue')
        .select('*')
        .neq('player_id', profile.id)
        .gte('elo', min)
        .lte('elo', max)
        .order('created_at', { ascending: true })
        .limit(1);
      if (error) throw error;
      if (!data || !data.length) {
        els.queueRange.textContent = `±${searchRange()} ELO`;
        return;
      }

      const opponent = data[0];
      const host = profile.id < opponent.player_id;
      const row = {
        status: 'live',
        host_player_id: host ? profile.id : opponent.player_id,
        player_one_id: host ? profile.id : opponent.player_id,
        player_two_id: host ? opponent.player_id : profile.id,
        player_one_name: host ? profile.name : opponent.player_name,
        player_two_name: host ? opponent.player_name : profile.name,
        player_one_elo: host ? Math.round(profile.elo) : opponent.elo,
        player_two_elo: host ? opponent.elo : Math.round(profile.elo),
        player_one_skin: host ? profile.skinId : opponent.skin_id,
        player_two_skin: host ? opponent.skin_id : profile.skinId,
        state: defaultOnlineState()
      };
      const { data: created, error: createError } = await supabase.from('matches').insert(row).select().single();
      if (createError) throw createError;
      await supabase.from('matchmaking_queue').delete().in('player_id', [profile.id, opponent.player_id]);
      clearQueue();
      await openOnlineMatch(created);
    } catch (e) {
      console.warn('tryFindMatch failed', e);
    }
  }

  async function cancelMatchmaking() {
    clearQueue();
    if (!supabase) return;
    try {
      await supabase.from('matchmaking_queue').delete().eq('player_id', profile.id);
    } catch (e) {
      console.warn(e);
    }
  }

  function clearQueue() {
    if (queueTimer) clearInterval(queueTimer);
    queueTimer = null;
    syncUi();
  }

  function searchRange() {
    return queueTimer ? Math.min(300, queueBaseRange + Math.floor(Date.now() / 5000 % 8) * 20) : queueBaseRange;
  }

  async function openOnlineMatch(row) {
    cleanupRealtime(false);
    currentMatch = row;
    const myIsP1 = row.player_one_id === profile.id;
    const oppSkin = skins.find(s => s.id === (myIsP1 ? row.player_two_skin : row.player_one_skin)) || skins[1];
    initGameState('online', {
      opponentName: myIsP1 ? row.player_two_name : row.player_one_name,
      opponentElo: myIsP1 ? row.player_two_elo : row.player_one_elo,
      opponentSkin: oppSkin,
      side: 'bottom',
      host: row.host_player_id === profile.id
    });
    game.remoteState = row.state;
    showScreen('game');

    matchChannel = supabase.channel(`match-${row.id}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'matches', filter: `id=eq.${row.id}` }, payload => {
        currentMatch = payload.new;
        game.remoteState = payload.new.state;
      })
      .subscribe();

    if (onlineStateTimer) clearInterval(onlineStateTimer);
    onlineStateTimer = setInterval(pushOnlineStateThrottled, statePushMs);
    startLoop();
  }

  function pushOnlineStateThrottled() {
    if (!supabase || !currentMatch || !game.running || game.mode !== 'online') return;
    if (Date.now() - lastPushedAt < statePushMs - 5) return;
    lastPushedAt = Date.now();
    pushOnlineState();
  }

  async function pushOnlineState() {
    if (!currentMatch || !game.running) return;
    try {
      const state = structuredClone(currentMatch.state || defaultOnlineState());
      state.bottom = {
        x: game.player.x, y: game.player.y, vx: game.player.vx, vy: game.player.vy
      };
      if (game.remoteState && !game.isHost) state.top = game.remoteState.top || state.top;
      if (game.remoteState && game.isHost) state.top = { x: game.enemy.x, y: game.enemy.y, vx: game.enemy.vx, vy: game.enemy.vy };
      if (game.isHost) {
        state.puck = { x: game.puck.x, y: game.puck.y, vx: game.puck.vx, vy: game.puck.vy };
        state.score = normalizedOnlineScore();
      }
      state.finished = false;
      state.updatedAt = Date.now();
      const { error } = await supabase.from('matches').update({ state, updated_at: new Date().toISOString() }).eq('id', currentMatch.id);
      if (error) throw error;
    } catch (e) {
      console.warn('pushOnlineState failed', e);
    }
  }

  function normalizedOnlineScore() {
    return { bottom: game.score.player, top: game.score.enemy };
  }

  function syncScoreFromOnline(score) {
    if (!score) return;
    const next = { player: score.bottom, enemy: score.top };
    if (next.player !== game.score.player || next.enemy !== game.score.enemy) {
      game.score = next;
      updateScoreUi();
    }
  }

  function defaultOnlineState() {
    return {
      puck: { x: 210, y: 380, vx: 0, vy: 0 },
      bottom: { x: 210, y: 650, vx: 0, vy: 0 },
      top: { x: 210, y: 110, vx: 0, vy: 0 },
      score: { bottom: 0, top: 0 },
      winnerId: null,
      finished: false,
      updatedAt: Date.now()
    };
  }

  function getOpponentId() {
    if (!currentMatch) return null;
    return currentMatch.player_one_id === profile.id ? currentMatch.player_two_id : currentMatch.player_one_id;
  }

  function updateScoreUi() {
    els.leftScore.textContent = game.score.player;
    els.rightScore.textContent = game.score.enemy;
  }

  function leaveGameToMenu() {
    cleanupRealtime();
    hideOverlay();
    showScreen('home');
    syncUi();
  }

  function togglePause() {
    if (!game.running) return;
    game.paused = !game.paused;
    if (game.paused) showOverlay('Пауза', 'Матч остановлен.');
    else hideOverlay();
  }

  function resumeGame() {
    game.paused = false;
    hideOverlay();
    if (game.running && !game.loopId) startLoop();
  }

  function showOverlay(title, text) {
    els.overlayTitle.textContent = title;
    els.overlayText.textContent = text;
    els.overlay.classList.remove('hidden');
  }

  function hideOverlay() {
    els.overlay.classList.add('hidden');
  }

  function showGoalFlash() {
    els.goalFlash.classList.remove('hidden');
    setTimeout(clearGoalFlash, 520);
  }

  function clearGoalFlash() {
    els.goalFlash.classList.add('hidden');
  }

  function makeMallet(x, y, skin) {
    return {
      x, y,
      r: 32,
      colorA: skin.colorA,
      colorB: skin.colorB,
      accent: skin.accent,
      vx: 0,
      vy: 0,
      swing: 0,
      minY: 0,
      maxY: 760
    };
  }

  function currentSkin() {
    return skins.find(s => s.id === profile.skinId) || skins[0];
  }

  function styleCatAvatar(el, skin) {
    el.style.background = `linear-gradient(180deg, ${skin.colorA}, ${skin.colorB})`;
  }

  function saveProfile() {
    localStorage.setItem(profileKey, JSON.stringify(profile));
  }

  function loadProfile() {
    try {
      const raw = localStorage.getItem(profileKey);
      return raw ? { ...defaultProfile, ...JSON.parse(raw) } : { ...defaultProfile };
    } catch {
      return { ...defaultProfile };
    }
  }

  function cleanupRealtime(removeQueue = true) {
    stopLoop();
    game.running = false;
    game.paused = false;
    game.pendingFinish = false;
    if (onlineStateTimer) clearInterval(onlineStateTimer);
    onlineStateTimer = null;
    if (matchChannel && supabase) {
      supabase.removeChannel(matchChannel);
    }
    matchChannel = null;
    currentMatch = null;
    game.remoteState = null;
    if (removeQueue) cancelMatchmaking();
  }

  function registerPresenceCleanup() {
    window.addEventListener('beforeunload', () => {
      try {
        if (supabase) {
          supabase.from('matchmaking_queue').delete().eq('player_id', profile.id);
        }
      } catch {}
    });
  }

  function initAudio() {
    if (!profile.soundEnabled || audioCtx) return;
    try {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    } catch (e) {
      console.warn('audio init failed', e);
    }
  }

  function playSound(type) {
    if (!profile.soundEnabled || !audioCtx) return;
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    const map = {
      hit: { f: 420, d: 0.045, t: 'square' },
      wall: { f: 240, d: 0.035, t: 'triangle' },
      goal: { f: 740, d: 0.16, t: 'sine' }
    };
    const cfg = map[type] || map.hit;
    osc.type = cfg.t;
    osc.frequency.setValueAtTime(cfg.f, now);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.11, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, now + cfg.d);
    osc.start(now);
    osc.stop(now + cfg.d + 0.02);
  }

  function vibrate(ms) {
    if (profile.vibrationEnabled && navigator.vibrate) navigator.vibrate(ms);
  }

  function setupCanvasSize() {
    const arena = document.querySelector('.arena');
    if (!arena) return;
    const topReserve = 206;
    const bottomReserve = 84;
    const available = Math.max(420, window.innerHeight - topReserve - bottomReserve);
    arena.style.height = `${Math.min(760, available)}px`;
  }

  function roundedRect(context, x, y, w, h, r) {
    context.beginPath();
    context.moveTo(x + r, y);
    context.arcTo(x + w, y, x + w, y + h, r);
    context.arcTo(x + w, y + h, x, y + h, r);
    context.arcTo(x, y + h, x, y, r);
    context.arcTo(x, y, x + w, y, r);
    context.closePath();
  }

  function toast(text) {
    showOverlay('Сообщение', text);
    setTimeout(() => {
      if (!game.running || game.paused) return;
      hideOverlay();
    }, 900);
  }

  function lerp(a, b, t) { return a + (b - a) * t; }
  function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }
  function escapeHtml(v) { return String(v).replace(/[&<>"']/g, s => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[s])); }
  function cryptoRandom() {
    if (window.crypto && crypto.getRandomValues) {
      const buf = new Uint32Array(2);
      crypto.getRandomValues(buf);
      return Array.from(buf).map(n => n.toString(36)).join('').slice(0, 10);
    }
    return Math.random().toString(36).slice(2, 12);
  }
})();
