// Dragon Bloom - Main Game Controller & Strict State Machine
(function () {
  const CFG = window.DRAGON_CONFIG;
  const STORAGE_KEY = 'dragon_bloom_pet_v1';

  const DEFAULT_STATE = {
    name: 'לוּמי',
    sparks: 25,
    xp: 0,
    energy: 84,
    joy: 86,
    flame: 82,
    world: 'firefly-forest',
    unlockedWorlds: ['firefly-forest'],
    unlockedDecos: ['fireflies'],
    activeDecos: ['fireflies'],
    bestScore: 0,
    lastVisit: Date.now()
  };

  class DragonBloomApp {
    constructor() {
      this.sound = new window.DragonSoundEngine();
      this.save = this.loadSave();
      this.applyGentleReturnDecay();

      // DOM refs
      this.stage = document.getElementById('stageWrap');
      this.actor = document.getElementById('dragonActor');
      this.hitbox = document.getElementById('dragonHitbox');
      this.bubble = document.getElementById('dragonBubble');
      this.vA = document.getElementById('dragonVA');
      this.vB = document.getElementById('dragonVB');
      this.activeSlot = this.vA;
      this.standbySlot = this.vB;

      // Motion & State Machine
      this.currentClip = null;
      this.currentFlip = false;
      this.mode = 'idle'; // idle | walk | run | turn | cheer | fire | sleep | wake
      this.facingLeft = false;
      this.x = 0;
      this.targetX = 0;
      this.pendingMoveMode = 'walk';
      this.stateTimer = null;
      this.bubbleTimer = null;
      this.lastFrameAt = performance.now();

      // Mini-games state
      this.sparkGameActive = false;
      this.sparkScore = 0;
      this.sparkTimeLeft = 30;
      this.sparkEntities = [];
      this.sparkSpawnAcc = 0;
      this.sparkClockTimer = null;

      this.breathActive = false;
      this.breathTimers = [];

      // Pending friend gift
      this.pendingGift = null;

      this.initUI();
      this.applyWorldAndDecos();
      this.centerDragon();
      this.playClip('idle-calm', false);
      this.showBubble('שלום! אני ' + this.save.name + '. טוב שבאת!', 4200);
      this.checkIncomingGift();
      this.startLoop();
    }

    // --- Persistence (Zero-Shame) ---
    loadSave() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          return Object.assign({}, DEFAULT_STATE, parsed);
        }
      } catch (_) {}
      return Object.assign({}, DEFAULT_STATE);
    }

    persist() {
      this.save.lastVisit = Date.now();
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.save));
      } catch (_) {}
      this.renderHud();
    }

    applyGentleReturnDecay() {
      // אפס ענישה: גם אם עבר זמן, המדדים יורדים רק בעדינות עד 40% לכל היותר
      const hours = Math.max(0, (Date.now() - (this.save.lastVisit || Date.now())) / 3600000);
      if (hours > 1) {
        const drop = Math.min(30, Math.floor(hours * 2.5));
        this.save.energy = Math.max(40, this.save.energy - drop);
        this.save.joy = Math.max(45, this.save.joy - Math.floor(drop * 0.8));
        this.save.flame = Math.max(45, this.save.flame - Math.floor(drop * 0.6));
      }
    }

    // --- Helper: pick random clip by category (modular!) ---
    pickClip(category) {
      const matches = Object.keys(CFG.animations).filter((k) => CFG.animations[k].category === category);
      if (!matches.length) return 'idle-calm';
      return matches[Math.floor(Math.random() * matches.length)];
    }

    pickLine(group) {
      const list = CFG.affirmations[group] || CFG.affirmations.pet;
      return list[Math.floor(Math.random() * list.length)];
    }

    // --- STRICT 1:1 CLIP + SOUND ENGINE ---
    playClip(clipKey, flip = this.facingLeft) {
      const anim = CFG.animations[clipKey] || CFG.animations['idle-calm'];
      const actualKey = CFG.animations[clipKey] ? clipKey : 'idle-calm';

      if (this.currentClip === actualKey && this.currentFlip === flip) {
        this.activeSlot.loop = anim.loop;
        this.activeSlot.play().catch(() => {});
        return;
      }

      this.currentClip = actualKey;
      this.currentFlip = flip;

      // סנכרון קשיח: קודם מפסיקים קול קודם ומפעילים את הקול התואם בדיוק להנפשה החדשה
      this.sound.playForState(anim.sound);

      const nextVid = this.standbySlot;
      const prevVid = this.activeSlot;
      nextVid.loop = anim.loop;
      nextVid.classList.toggle('flip', flip);

      const swapIn = () => {
        nextVid.currentTime = 0;
        nextVid.play().catch(() => {});
        nextVid.classList.add('active');
        prevVid.classList.remove('active');
        this.activeSlot = nextVid;
        this.standbySlot = prevVid;
        setTimeout(() => {
          if (!prevVid.classList.contains('active')) prevVid.pause();
        }, 200);
      };

      if (nextVid.dataset.clip === actualKey && nextVid.readyState >= 2) {
        swapIn();
      } else {
        nextVid.dataset.clip = actualKey;
        nextVid.onloadeddata = () => {
          nextVid.onloadeddata = null;
          swapIn();
        };
        nextVid.src = anim.file;
        nextVid.load();
      }
    }

    clearStateTimer() {
      if (this.stateTimer) {
        clearTimeout(this.stateTimer);
        this.stateTimer = null;
      }
    }

    enterIdle(preferredClip) {
      this.clearStateTimer();
      this.mode = 'idle';
      this.updateSleepButton();
      this.playClip(preferredClip || this.pickClip('idle'), this.facingLeft);
    }

    // --- Movement with Real 3D Turn ---
    moveDragonTo(targetX, moveMode = 'walk') {
      if (this.mode === 'fire' || this.mode === 'cheer' || this.mode === 'wake') return;
      if (this.mode === 'sleep') {
        this.wakeDragon();
        return;
      }
      const rect = this.stage.getBoundingClientRect();
      const pad = Math.min(115, rect.width * 0.22);
      const clamped = Math.max(pad, Math.min(rect.width - pad, targetX));
      this.targetX = clamped;

      if (Math.abs(this.targetX - this.x) < 26) {
        if (!this.sparkGameActive) this.enterIdle();
        return;
      }

      const goLeft = this.targetX < this.x;
      this.pendingMoveMode = moveMode;

      // במשחק תפיסת הניצוצות מסתובבים מיידית לתגובה מהירה; בטיול רגיל עושים סיבוב תלת-ממדי מלא
      if (goLeft !== this.facingLeft && !this.sparkGameActive) {
        this.clearStateTimer();
        this.mode = 'turn';
        const turnFlip = this.facingLeft;
        this.facingLeft = goLeft;
        this.playClip('turn', turnFlip);
        this.stateTimer = setTimeout(() => {
          if (this.mode !== 'turn') return;
          this.mode = this.pendingMoveMode;
          this.playClip(this.mode === 'run' ? 'run-joy' : 'walk', this.facingLeft);
        }, CFG.animations.turn.durationMs - 150);
      } else {
        this.facingLeft = goLeft;
        this.mode = moveMode;
        this.playClip(moveMode === 'run' ? 'run-joy' : 'walk', this.facingLeft);
      }
    }

    centerDragon() {
      const rect = this.stage.getBoundingClientRect();
      this.x = rect.width / 2;
      this.targetX = this.x;
      this.actor.style.left = this.x + 'px';
    }

    // --- Core Care Actions ---
    petDragon() {
      this.sound.ensureContext();
      if (this.sparkGameActive || this.breathActive) return;
      if (this.mode === 'sleep') {
        this.wakeDragon();
        return;
      }
      this.sound.playPetPurr();
      this.addProgress({ joy: 8, flame: 3, sparks: 2, xp: 4 });
      this.spawnBurst('+2 ניצוצות', this.x, this.stage.clientHeight - 230);
      this.showBubble(this.pickLine('pet'), 3800);

      if (this.mode === 'idle') {
        this.playClip(Math.random() < 0.5 ? 'idle-1' : 'idle-2', this.facingLeft);
      }
    }

    feedDragon() {
      this.sound.ensureContext();
      if (this.sparkGameActive || this.breathActive) return;
      if (this.mode === 'sleep') {
        this.wakeDragon(() => this.feedDragon());
        return;
      }
      const rect = this.stage.getBoundingClientRect();
      const target = this.x > rect.width * 0.5 ? rect.width * 0.28 : rect.width * 0.72;
      this.showBubble('פרי אור! רץ לתפוס!', 2400);
      this.moveDragonTo(target, 'run');

      // כשמגיע - חוגג ומתחזק
      const checkArrival = setInterval(() => {
        if (this.mode !== 'run' && this.mode !== 'turn') {
          clearInterval(checkArrival);
          if (this.mode === 'idle') {
            this.celebrate(this.pickLine('feed'), { energy: 14, joy: 10, flame: 6, sparks: 4, xp: 8 });
          }
        }
      }, 200);
      setTimeout(() => clearInterval(checkArrival), 6500);
    }

    celebrate(message, rewards) {
      this.clearStateTimer();
      this.mode = 'cheer';
      this.playClip('cheer', this.facingLeft);
      if (rewards) {
        this.addProgress(rewards);
        if (rewards.sparks) {
          this.spawnBurst('+' + rewards.sparks + ' ניצוצות', this.x, this.stage.clientHeight - 240);
        }
      }
      this.showBubble(message || this.pickLine('cheer'), 4400);
      this.stateTimer = setTimeout(() => {
        if (this.mode === 'cheer') this.enterIdle();
      }, CFG.animations.cheer.durationMs);
    }

    toggleSleep() {
      this.sound.ensureContext();
      if (this.sparkGameActive || this.breathActive) return;
      if (this.mode === 'sleep') {
        this.wakeDragon();
      } else {
        this.clearStateTimer();
        this.mode = 'sleep';
        this.updateSleepButton();
        this.playClip(Math.random() < 0.5 ? 'sleep-curled' : 'sleep-rest', this.facingLeft);
        this.addProgress({ energy: 16, xp: 4 });
        this.showBubble(this.pickLine('sleep'), 4000);
      }
    }

    wakeDragon(onDone) {
      this.clearStateTimer();
      this.mode = 'wake';
      this.updateSleepButton();
      this.playClip('wake', this.facingLeft);
      this.showBubble(this.pickLine('wake'), 3800);
      this.stateTimer = setTimeout(() => {
        this.enterIdle('idle-1');
        if (typeof onDone === 'function') onDone();
      }, CFG.animations.wake.durationMs);
    }

    updateSleepButton() {
      const lbl = document.getElementById('sleepBtnLabel');
      const sub = document.getElementById('sleepBtnSub');
      if (this.mode === 'sleep') {
        lbl.textContent = 'להעיר';
        sub.textContent = 'בוקר טוב';
      } else {
        lbl.textContent = 'מנוחה';
        sub.textContent = 'שינה רגועה';
      }
    }

    // --- Burn the Worry (Mystical Fire Feature!) ---
    triggerBurnWorry() {
      this.sound.ensureContext();
      const inp = document.getElementById('worryInput');
      const text = (inp.value || '').trim() || 'עומס מיותר';
      inp.value = '';
      this.closeModals();

      const runFire = () => {
        this.clearStateTimer();
        this.mode = 'fire';
        this.updateSleepButton();

        const card = document.getElementById('worryEmberCard');
        card.textContent = text;
        card.className = 'worry-ember-card visible';

        // מפעיל אש מיסטית (fire-1 או fire-2) בסנכרון מלא עם סאונד האש
        const fireClip = this.pickClip('fire');
        this.playClip(fireClip, this.facingLeft);

        setTimeout(() => {
          card.classList.add('burning');
          for (let i = 0; i < 6; i++) {
            setTimeout(() => {
              const rx = this.stage.clientWidth * (0.35 + Math.random() * 0.3);
              const ry = this.stage.clientHeight * (0.22 + Math.random() * 0.16);
              this.spawnBurst('✦', rx, ry);
            }, i * 110);
          }
        }, 1150);

        this.stateTimer = setTimeout(() => {
          card.className = 'worry-ember-card';
          this.addProgress({ flame: 15, joy: 10, sparks: 12, xp: 15 });
          this.spawnBurst('+12 ניצוצות', this.x, this.stage.clientHeight - 245);
          this.enterIdle('idle-calm');
          this.showBubble(this.pickLine('afterFire'), 5200);
        }, CFG.animations[fireClip].durationMs);
      };

      if (this.mode === 'sleep') {
        this.wakeDragon(runFire);
      } else {
        runFire();
      }
    }

    // --- Mini-Game 1: Spark Catch (30s Arcade) ---
    startSparkGame() {
      this.sound.ensureContext();
      this.closeModals();
      this.stopBreathExercise();
      if (this.mode === 'sleep') {
        this.enterIdle();
      }

      this.sparkGameActive = true;
      this.sparkScore = 0;
      this.sparkTimeLeft = 30;
      this.sparkEntities = [];
      this.sparkSpawnAcc = 0;

      document.getElementById('gameHud').classList.add('active');
      document.getElementById('gameTimer').textContent = '30';
      document.getElementById('gameScore').textContent = '0';
      document.getElementById('stageHint').textContent = 'הקישו ימינה או שמאלה על הבמה כדי לתפוס את הניצוצות!';

      clearInterval(this.sparkClockTimer);
      this.sparkClockTimer = setInterval(() => {
        this.sparkTimeLeft--;
        document.getElementById('gameTimer').textContent = String(Math.max(0, this.sparkTimeLeft));
        if (this.sparkTimeLeft <= 0) {
          this.stopSparkGame(true);
        }
      }, 1000);
    }

    stopSparkGame(completed = false) {
      if (!this.sparkGameActive) return;
      this.sparkGameActive = false;
      clearInterval(this.sparkClockTimer);
      document.getElementById('gameHud').classList.remove('active');
      document.getElementById('stageHint').textContent = 'לחצו על הדרקון לליטוף, או על הבמה כדי להזמין אותו אליכם';

      this.sparkEntities.forEach((s) => s.el.remove());
      this.sparkEntities = [];

      const earned = Math.max(5, this.sparkScore * 2);
      if (this.sparkScore > this.save.bestScore) {
        this.save.bestScore = this.sparkScore;
      }

      if (completed) {
        this.celebrate(
          'תפסת ' + this.sparkScore + ' ניצוצות! +' + earned + ' ניצוצות לאוסף!',
          { joy: 15, flame: 10, sparks: earned, xp: Math.max(10, this.sparkScore * 2) }
        );
      } else {
        this.enterIdle();
      }
    }

    // --- Mini-Game 2: Dragon Breath (4-4-6 Calming) ---
    startBreathExercise() {
      this.sound.ensureContext();
      this.closeModals();
      this.stopSparkGame(false);
      this.clearStateTimer();

      this.breathActive = true;
      this.mode = 'idle';
      this.playClip('idle-calm', this.facingLeft);

      const overlay = document.getElementById('breathOverlay');
      const orb = document.getElementById('breathOrb');
      overlay.classList.add('active');
      this.showBubble('בוא ננשום ביחד לאט...', 3200);

      let cycles = 0;
      const runCycle = () => {
        if (!this.breathActive) return;
        orb.textContent = 'שאיפה';
        orb.className = 'breath-orb inhale';
        this.sound.playSparkle(440);

        const t1 = setTimeout(() => {
          if (!this.breathActive) return;
          orb.textContent = 'החזקה';
          orb.className = 'breath-orb hold';
        }, 4000);

        const t2 = setTimeout(() => {
          if (!this.breathActive) return;
          orb.textContent = 'נשיפה איטית';
          orb.className = 'breath-orb exhale';
          this.sound.playSparkle(330);
        }, 8000);

        const t3 = setTimeout(() => {
          if (!this.breathActive) return;
          cycles++;
          if (cycles >= 2) {
            this.stopBreathExercise(true);
          } else {
            runCycle();
          }
        }, 14000);

        this.breathTimers.push(t1, t2, t3);
      };

      runCycle();
    }

    stopBreathExercise(completed = false) {
      if (!this.breathActive) return;
      this.breathActive = false;
      this.breathTimers.forEach((t) => clearTimeout(t));
      this.breathTimers = [];
      document.getElementById('breathOverlay').classList.remove('active');

      if (completed) {
        this.addProgress({ energy: 18, flame: 12, joy: 10, sparks: 15, xp: 14 });
        this.spawnBurst('+15 ניצוצות', this.x, this.stage.clientHeight - 240);
        this.showBubble(this.pickLine('afterBreath'), 4800);
        this.sound.playPetPurr();
      }
    }

    // --- Progress & HUD ---
    addProgress({ energy = 0, joy = 0, flame = 0, sparks = 0, xp = 0 }) {
      const clamp = (v) => Math.max(20, Math.min(100, Math.round(v)));
      this.save.energy = clamp(this.save.energy + energy);
      this.save.joy = clamp(this.save.joy + joy);
      this.save.flame = clamp(this.save.flame + flame);
      this.save.sparks = Math.max(0, this.save.sparks + sparks);

      const oldStage = this.getCurrentStage().title;
      this.save.xp = Math.max(0, this.save.xp + xp);
      const newStage = this.getCurrentStage().title;

      this.persist();

      if (newStage !== oldStage) {
        setTimeout(() => {
          this.celebrate('עליתי שלב! מעכשיו אני: ' + newStage + '!', { sparks: 20 });
        }, 1200);
      }
    }

    getCurrentStage() {
      let current = CFG.stages[0];
      for (const s of CFG.stages) {
        if (this.save.xp >= s.minXp) current = s;
      }
      return current;
    }

    renderHud() {
      document.getElementById('petNameInput').value = this.save.name;
      document.getElementById('stagePill').textContent = this.getCurrentStage().title;
      document.getElementById('sparksCount').textContent = String(this.save.sparks);

      document.getElementById('energyVal').textContent = this.save.energy + '%';
      document.getElementById('energyBar').style.width = this.save.energy + '%';
      document.getElementById('joyVal').textContent = this.save.joy + '%';
      document.getElementById('joyBar').style.width = this.save.joy + '%';
      document.getElementById('flameVal').textContent = this.save.flame + '%';
      document.getElementById('flameBar').style.width = this.save.flame + '%';

      document.getElementById('soundToggleBtn').textContent = this.sound.enabled ? 'קול: פעיל' : 'קול: מושתק';
      document.getElementById('bestScoreLabel').textContent = String(this.save.bestScore || 0);
      document.getElementById('shopSparksLabel').textContent = String(this.save.sparks);
    }

    // --- Worlds & Decorations Shop ---
    applyWorldAndDecos() {
      document.body.className = 'world-' + (this.save.world || 'firefly-forest');
      const layer = document.getElementById('ambientLayer');
      const campfire = document.getElementById('campfireGlow');
      Array.from(layer.children).forEach((ch) => {
        if (ch !== campfire) ch.remove();
      });

      const active = this.save.activeDecos || [];
      campfire.classList.toggle('on', active.includes('campfire'));

      if (active.includes('fireflies')) {
        for (let i = 0; i < 16; i++) {
          const el = document.createElement('div');
          el.className = 'particle-firefly';
          el.style.left = Math.random() * 96 + '%';
          el.style.top = (15 + Math.random() * 68) + '%';
          el.style.animationDelay = (Math.random() * 7).toFixed(2) + 's';
          el.style.animationDuration = (6 + Math.random() * 5).toFixed(2) + 's';
          layer.appendChild(el);
        }
      }
      if (active.includes('lanterns')) {
        for (let i = 0; i < 6; i++) {
          const el = document.createElement('div');
          el.className = 'particle-lantern';
          el.style.left = (8 + i * 16 + Math.random() * 6) + '%';
          el.style.animationDelay = (i * 2.5).toFixed(1) + 's';
          layer.appendChild(el);
        }
      }
      if (active.includes('starfall')) {
        for (let i = 0; i < 24; i++) {
          const el = document.createElement('div');
          el.className = 'particle-star';
          el.style.left = Math.random() * 98 + '%';
          el.style.top = (4 + Math.random() * 45) + '%';
          el.style.animationDelay = (Math.random() * 3.5).toFixed(2) + 's';
          layer.appendChild(el);
        }
      }
    }

    renderShop() {
      const wList = document.getElementById('worldsShopList');
      wList.innerHTML = '';
      CFG.worlds.forEach((w) => {
        const owned = this.save.unlockedWorlds.includes(w.id);
        const isCurrent = this.save.world === w.id;
        const row = document.createElement('div');
        row.className = 'shop-item' + (isCurrent ? ' active-item' : '');
        row.innerHTML =
          '<div class="swatch-strip">' +
          w.preview.map((c) => '<span style="background:' + c + '"></span>').join('') +
          '</div>' +
          '<div class="shop-info"><div class="shop-name">' + w.name + '</div><div class="shop-sub">' + w.desc + '</div></div>';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = isCurrent ? 'secondary-btn' : 'primary-btn';
        btn.style.padding = '7px 12px';
        btn.style.fontSize = '12px';
        if (isCurrent) {
          btn.textContent = 'פעיל';
          btn.disabled = true;
        } else if (owned) {
          btn.textContent = 'בחר';
          btn.onclick = () => {
            this.save.world = w.id;
            this.persist();
            this.applyWorldAndDecos();
            this.renderShop();
            this.sound.playSparkle(740);
          };
        } else {
          btn.textContent = w.cost + ' ניצוצות';
          btn.onclick = () => {
            if (this.save.sparks < w.cost) {
              this.showBubble('חסרים עוד ' + (w.cost - this.save.sparks) + ' ניצוצות. שחקו קצת כדי לצבור!', 3200);
              return;
            }
            this.save.sparks -= w.cost;
            this.save.unlockedWorlds.push(w.id);
            this.save.world = w.id;
            this.persist();
            this.applyWorldAndDecos();
            this.renderShop();
            this.closeModals();
            this.celebrate('פתחנו עולם חדש: ' + w.name + '!');
          };
        }
        row.appendChild(btn);
        wList.appendChild(row);
      });

      const dList = document.getElementById('decosShopList');
      dList.innerHTML = '';
      CFG.decorations.forEach((d) => {
        const owned = this.save.unlockedDecos.includes(d.id);
        const on = this.save.activeDecos.includes(d.id);
        const row = document.createElement('div');
        row.className = 'shop-item' + (on ? ' active-item' : '');
        row.innerHTML =
          '<div class="shop-info"><div class="shop-name">' + d.name + '</div><div class="shop-sub">' + d.desc + '</div></div>';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = on ? 'secondary-btn' : 'primary-btn';
        btn.style.padding = '7px 12px';
        btn.style.fontSize = '12px';
        if (owned) {
          btn.textContent = on ? 'כבה' : 'הפעל';
          btn.onclick = () => {
            if (on) {
              this.save.activeDecos = this.save.activeDecos.filter((x) => x !== d.id);
            } else {
              this.save.activeDecos.push(d.id);
            }
            this.persist();
            this.applyWorldAndDecos();
            this.renderShop();
            this.sound.playSparkle(620);
          };
        } else {
          btn.textContent = d.cost + ' ניצוצות';
          btn.onclick = () => {
            if (this.save.sparks < d.cost) {
              this.showBubble('חסרים עוד ' + (d.cost - this.save.sparks) + ' ניצוצות!', 3000);
              return;
            }
            this.save.sparks -= d.cost;
            this.save.unlockedDecos.push(d.id);
            this.save.activeDecos.push(d.id);
            this.persist();
            this.applyWorldAndDecos();
            this.renderShop();
            this.sound.playSparkle(880);
          };
        }
        row.appendChild(btn);
        dList.appendChild(row);
      });
    }

    // --- Friend Gift Link Sharing (Zero-Backend) ---
    buildGiftUrl() {
      const sender = (document.getElementById('shareSenderInput').value || '').trim() || this.save.name;
      const msg = (document.getElementById('shareMsgInput').value || '').trim() || CFG.giftTemplates[0];
      const payload = JSON.stringify({ f: sender, d: this.save.name, m: msg });
      const b64 = btoa(unescape(encodeURIComponent(payload)));
      const base = location.origin + location.pathname;
      return base + '?gift=' + encodeURIComponent(b64);
    }

    updateSharePreview() {
      const url = this.buildGiftUrl();
      document.getElementById('shareLinkPreview').textContent = url;
      const msg = (document.getElementById('shareMsgInput').value || '').trim() || CFG.giftTemplates[0];
      const waText = 'שלחתי לך מתנת להבה מדרקון הפריחה שלי! "' + msg + '" - פתח כאן: ' + url;
      document.getElementById('waShareBtn').href = 'https://wa.me/?text=' + encodeURIComponent(waText);
    }

    copyGiftLink() {
      const url = this.buildGiftUrl();
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(() => {
          this.showBubble('הקישור הועתק! אפשר להדביק ולשלוח לחבר.', 3200);
        }).catch(() => {});
      }
      this.closeModals();
    }

    checkIncomingGift() {
      const params = new URLSearchParams(location.search);
      const raw = params.get('gift');
      if (!raw) return;
      try {
        const json = decodeURIComponent(escape(atob(raw)));
        const data = JSON.parse(json);
        if (data && data.m) {
          this.pendingGift = data;
          document.getElementById('giftReceivedSender').textContent =
            'מאת ' + (data.f || 'חבר') + (data.d ? ' והדרקון ' + data.d : '');
          document.getElementById('giftReceivedMsg').textContent = '"' + data.m + '"';
          this.openModal('giftReceivedModal');
          // ניקוי הפרמטר מהכתובת כדי שלא יחזור בכל רענון
          if (history.replaceState) {
            history.replaceState(null, '', location.pathname);
          }
        }
      } catch (_) {}
    }

    claimFriendGift() {
      this.sound.ensureContext();
      this.closeModals();
      this.pendingGift = null;
      this.celebrate('איזו מתנה כיפית! קיבלנו +25 ניצוצות מחבר!', {
        sparks: 25,
        joy: 15,
        flame: 12,
        xp: 15
      });
    }

    // --- UI Helpers ---
    toggleSound() {
      this.sound.setEnabled(!this.sound.enabled);
      this.renderHud();
      if (this.sound.enabled) {
        this.sound.playSparkle(700);
      }
    }

    showBubble(msg, ms = 3600) {
      this.bubble.textContent = msg;
      this.bubble.classList.add('show');
      clearTimeout(this.bubbleTimer);
      this.bubbleTimer = setTimeout(() => {
        this.bubble.classList.remove('show');
      }, ms);
    }

    spawnBurst(text, x, y) {
      const el = document.createElement('div');
      el.className = 'pop-burst';
      el.textContent = text;
      el.style.left = x + 'px';
      el.style.top = y + 'px';
      this.stage.appendChild(el);
      setTimeout(() => el.remove(), 980);
    }

    openModal(id) {
      this.closeModals();
      if (id === 'shopModal') this.renderShop();
      if (id === 'shareModal') this.updateSharePreview();
      const m = document.getElementById(id);
      if (m) m.classList.add('open');
    }

    closeModals() {
      document.querySelectorAll('.modal-backdrop.open').forEach((m) => m.classList.remove('open'));
    }

    initUI() {
      this.renderHud();
      this.updateSleepButton();

      // עריכת שם הדרקון
      const nameInp = document.getElementById('petNameInput');
      nameInp.addEventListener('change', () => {
        const v = nameInp.value.trim();
        this.save.name = v || 'לוּמי';
        this.persist();
      });

      // לחיצה על הדרקון -> ליטוף
      this.hitbox.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!this.sparkGameActive) this.petDragon();
      });

      // לחיצה על הבמה -> הזמנת הדרקון למקום
      this.stage.addEventListener('click', (e) => {
        this.sound.ensureContext();
        const rect = this.stage.getBoundingClientRect();
        const clickX = e.clientX - rect.left;
        if (this.sparkGameActive) {
          this.moveDragonTo(clickX, 'run');
        } else if (!this.breathActive) {
          this.moveDragonTo(clickX, 'walk');
        }
      });

      // מקלדת למשחק הניצוצות במחשב
      window.addEventListener('keydown', (e) => {
        if (!this.sparkGameActive) return;
        if (e.key === 'ArrowLeft') this.moveDragonTo(this.x - 160, 'run');
        if (e.key === 'ArrowRight') this.moveDragonTo(this.x + 160, 'run');
      });

      // שבבי דאגות מוכנות
      const wWrap = document.getElementById('quickWorriesWrap');
      CFG.quickWorries.forEach((w) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'chip-btn';
        b.textContent = w;
        b.onclick = () => { document.getElementById('worryInput').value = w; };
        wWrap.appendChild(b);
      });

      // שבבי ברכות לשיתוף
      const gWrap = document.getElementById('giftTemplatesWrap');
      CFG.giftTemplates.forEach((t) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'chip-btn';
        b.textContent = t;
        b.onclick = () => {
          document.getElementById('shareMsgInput').value = t;
          this.updateSharePreview();
        };
        gWrap.appendChild(b);
      });

      document.getElementById('shareSenderInput').addEventListener('input', () => this.updateSharePreview());
      document.getElementById('shareMsgInput').addEventListener('input', () => this.updateSharePreview());

      window.addEventListener('resize', () => {
        const rect = this.stage.getBoundingClientRect();
        this.x = Math.max(90, Math.min(rect.width - 90, this.x));
        this.actor.style.left = this.x + 'px';
      });
    }

    // --- Animation & Mini-Game Loop ---
    startLoop() {
      const tick = (now) => {
        const dt = Math.min(0.05, (now - this.lastFrameAt) / 1000);
        this.lastFrameAt = now;

        // תנועת הדרקון
        if (this.mode === 'walk' || this.mode === 'run') {
          const speed = this.mode === 'run' ? 285 : 135;
          const diff = this.targetX - this.x;
          if (Math.abs(diff) <= speed * dt + 2) {
            this.x = this.targetX;
            this.actor.style.left = this.x + 'px';
            if (!this.sparkGameActive) {
              this.enterIdle();
            } else {
              this.mode = 'idle';
              this.playClip('idle-1', this.facingLeft);
            }
          } else {
            this.x += Math.sign(diff) * speed * dt;
            this.actor.style.left = this.x + 'px';
          }
        }

        // לולאת מיני-משחק ניצוצות נופלים
        if (this.sparkGameActive) {
          this.sparkSpawnAcc += dt;
          if (this.sparkSpawnAcc >= 0.72) {
            this.sparkSpawnAcc = 0;
            const rect = this.stage.getBoundingClientRect();
            const sx = 45 + Math.random() * (rect.width - 90);
            const el = document.createElement('div');
            el.className = 'falling-spark';
            el.style.left = sx + 'px';
            el.style.top = '10px';
            this.stage.appendChild(el);
            this.sparkEntities.push({ el, x: sx, y: 10, vy: 155 + Math.random() * 85 });
          }

          const stageH = this.stage.clientHeight;
          const catchY = stageH - 170;
          for (let i = this.sparkEntities.length - 1; i >= 0; i--) {
            const s = this.sparkEntities[i];
            s.y += s.vy * dt;
            s.el.style.top = s.y + 'px';

            if (s.y >= catchY - 35 && s.y <= stageH - 40 && Math.abs(s.x - this.x) < 75) {
              s.el.remove();
              this.sparkEntities.splice(i, 1);
              this.sparkScore++;
              document.getElementById('gameScore').textContent = String(this.sparkScore);
              this.sound.playSparkle(680 + (this.sparkScore % 5) * 65);
              this.spawnBurst('+1', s.x, s.y);
            } else if (s.y > stageH) {
              s.el.remove();
              this.sparkEntities.splice(i, 1);
            }
          }
        }

        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }
  }

  window.app = new DragonBloomApp();
})();
