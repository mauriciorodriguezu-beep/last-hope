/* juego.js — Lógica y dibujo del juego. Los números de balance están en datos.js.
   Estructura:
     1. Preparación (camino, guardado)
     2. Estado de la partida (G)
     3. Reglas: torres, sinergias, enemigos, oleadas
     4. Simulación (avanzar)
     5. Dibujo con Phaser
     6. Interfaz HTML (HUD, panel, pantallas)                                  */
(function () {
  'use strict';

  // ───────────────────────── SONIDO Y MÚSICA ─────────────────────────
  // Todo se genera por código con Web Audio (sin archivos). Los efectos se "pintan" una vez en buffers al
  // iniciar el audio; la música es un secuenciador que programa notas un poco antes de que suenen.
  // El navegador solo deja sonar audio después de un toque del jugador: SON.iniciar() se llama en el primer toque.
  const SON = (() => {
    let ctx = null, gMaster, gMus, gSfx, gDuck, capas = {}, bufs = {}, ultimo = {}, ruido = null, panOk = false;
    // volMusica / volEfectos (0–1): deslizadores del menú (v0.35)
    const cfg = { musica: true, efectos: true, volMusica: 0.8, volEfectos: 0.8 };
    // Separación mínima (s) entre dos sonidos del mismo tipo, para que 20 torres no saturen
    const PAUSA = { bala: 0.06, muerte: 0.05, explosion: 0.07, plasma: 0.09, rayo: 0.09, misil: 0.08, hielo: 0.25, mina: 0.08, metal: 0.09, muerteRapida: 0.05, dronCae: 0.08, chispazo: 0.08 };
    const VOL = { bala: 0.22, plasma: 0.35, misil: 0.3, explosion: 0.45, rayo: 0.3, muerte: 0.25, hielo: 0.3, combo: 0.5, berserk: 0.5,
      fusion: 0.7, jefe: 0.5, oleada: 0.45, limpia: 0.45, vida: 0.5, construir: 0.5, mejorar: 0.4, vender: 0.4, victoria: 0.6, derrota: 0.6, mina: 0.3, grande: 0.7, metal: 0.22, muerteRapida: 0.22, dronCae: 0.35, chispazo: 0.3, alarma: 0.35 };
    // Sonidos que bajan la música un momento
    const DUCK = { grande: [0.4, 1.4], fusion: [0.35, 1.6], jefe: [0.55, 1.2], vida: [0.6, 0.5] };
    const tau = Math.PI * 2, R = () => Math.random() * 2 - 1, saw = ph => 2 * ((ph / tau) % 1) - 1;
    const midi = n => 440 * Math.pow(2, (n - 69) / 12);

    function pintar(dur, fn) {
      const sr = ctx.sampleRate, n = Math.floor(sr * dur), b = ctx.createBuffer(1, n, sr), d = b.getChannelData(0);
      const st = { lp: 0, ph: 0, ph2: 0 };
      for (let i = 0; i < n; i++) d[i] = Math.max(-1, Math.min(1, fn(i / sr, st, sr)));
      return b;
    }
    function crearEfectos() {
      bufs.bala = pintar(0.07, (t, s) => { s.lp += (R() - s.lp) * 0.5; return (s.lp * 0.7 + Math.sin(tau * 170 * t) * 0.5) * Math.exp(-t * 65); });
      bufs.plasma = pintar(0.32, (t, s, sr) => { s.ph += tau * (850 * Math.exp(-t * 7) + 170) / sr; return (Math.sin(s.ph) * 0.8 + Math.sin(s.ph * 2.01) * 0.25) * Math.exp(-t * 7) * Math.min(1, t * 200); });
      bufs.misil = pintar(0.4, (t, s, sr) => { s.lp += (R() - s.lp) * (0.05 + t * 0.4); s.ph += tau * (260 + 500 * t) / sr; return (s.lp * 1.6 + Math.sin(s.ph) * 0.2) * Math.min(1, t * 25) * Math.exp(-t * 4); });
      bufs.explosion = pintar(0.8, (t, s, sr) => { s.lp += (R() - s.lp) * 0.07; s.ph += tau * (40 + 70 * Math.exp(-t * 5)) / sr; return (s.lp * 2.6 * Math.exp(-t * 4.5) + Math.sin(s.ph) * 0.9 * Math.exp(-t * 6)); });
      bufs.grande = pintar(1.6, (t, s, sr) => { s.lp += (R() - s.lp) * 0.05; s.ph += tau * (30 + 60 * Math.exp(-t * 3)) / sr; return (s.lp * 3 * Math.exp(-t * 2.2) + Math.sin(s.ph) * Math.exp(-t * 2.8)); });
      bufs.mina = pintar(0.45, (t, s, sr) => { s.lp += (R() - s.lp) * 0.12; s.ph += tau * (60 + 90 * Math.exp(-t * 9)) / sr; return (s.lp * 2 * Math.exp(-t * 8) + Math.sin(s.ph) * 0.8 * Math.exp(-t * 9)); });
      let gate = 1;
      bufs.rayo = pintar(0.24, (t, s) => { if (Math.random() < 0.02) gate = Math.random() < 0.6 ? 1 : 0.15; return (R() * gate * 0.8 + Math.sin(tau * 2300 * t) * 0.15) * Math.exp(-t * 11); });
      bufs.muerte = pintar(0.15, (t, s, sr) => { s.ph += tau * (520 - 1400 * t) / sr; return (Math.sign(Math.sin(s.ph)) * 0.35 + R() * 0.25) * Math.exp(-t * 28); });
      bufs.hielo = pintar(0.55, t => ([1480, 1975, 2637].reduce((a, f, k) => a + Math.sin(tau * f * t) * (k === 0 ? 0.45 : 0.25), 0)) * (0.7 + 0.3 * Math.sin(tau * 18 * t)) * Math.exp(-t * 5) * Math.min(1, t * 80));
      bufs.combo = pintar(0.6, (t, s, sr) => { const sub = 1 + t * 0.5; return [587, 740, 880].reduce((a, f) => a + Math.sin(tau * f * sub * t) * 0.3, 0) * Math.min(1, t * 60) * Math.exp(-t * 4); });
      bufs.berserk = pintar(0.75, (t, s, sr) => { s.ph += tau * 110 / sr; s.ph2 += tau * 165 / sr; return Math.tanh(3 * (saw(s.ph) + saw(s.ph2) * 0.8)) * 0.55 * Math.exp(-t * 3.2) * Math.min(1, t * 90); });
      bufs.fusion = pintar(1.6, (t, s, sr) => {
        s.lp += (R() - s.lp) * Math.min(0.9, 0.02 + t * 0.5);
        const riser = t < 1 ? s.lp * t * 1.4 : 0;
        s.ph += tau * (t < 1 ? 200 + 600 * t : 45 + 80 * Math.exp(-(t - 1) * 6)) / sr;
        const boom = t >= 1 ? Math.sin(s.ph) * Math.exp(-(t - 1) * 4) + s.lp * 1.5 * Math.exp(-(t - 1) * 5) : Math.sin(s.ph) * 0.15 * t;
        return riser + boom;
      });
      bufs.jefe = pintar(1.4, (t, s, sr) => { s.ph += tau * ((Math.floor(t / 0.3) % 2) ? 330 : 440) / sr; return Math.tanh(2 * Math.sin(s.ph)) * 0.45 * Math.min(1, t * 30) * (t > 1.2 ? (1.4 - t) * 5 : 1); });
      bufs.oleada = pintar(0.8, (t, s, sr) => [38, 45, 50].reduce((a, n, k) => a + saw(tau * midi(n) * t * (1 + k * 0.002)) * 0.22, 0) * Math.min(1, t * 15) * Math.exp(-t * 2.8));
      bufs.limpia = pintar(0.5, t => Math.sin(tau * (t < 0.18 ? 880 : 1175) * t) * 0.6 * Math.exp(-((t < 0.18 ? t : t - 0.18)) * 9) * Math.min(1, t * 200));
      bufs.vida = pintar(0.38, t => Math.sign(Math.sin(tau * 110 * t)) * 0.4 * ((Math.floor(t / 0.09) % 2) ? 0.3 : 1) * Math.exp(-t * 3));
      bufs.construir = pintar(0.18, (t, s, sr) => { s.ph += tau * (160 - 500 * t) / sr; return Math.sin(s.ph) * 0.8 * Math.exp(-t * 18) + R() * 0.3 * Math.exp(-t * 90); });
      bufs.mejorar = pintar(0.2, (t, s, sr) => { s.ph += tau * (600 + 3000 * t) / sr; return Math.sin(s.ph) * 0.6 * Math.exp(-t * 14) * Math.min(1, t * 300); });
      bufs.vender = pintar(0.28, t => Math.sin(tau * (t < 0.1 ? 1050 : 790) * t) * 0.5 * Math.exp(-((t < 0.1 ? t : t - 0.1)) * 14));
      bufs.victoria = pintar(2.2, t => {
        const notas = [74, 78, 81, 86], i = Math.min(3, Math.floor(t / 0.18));
        let v = 0;
        for (let k = 0; k <= i; k++) v += Math.sin(tau * midi(notas[k]) * t) * 0.18 * Math.exp(-(t - k * 0.18) * (k === 3 ? 1.2 : 2.5));
        return v * Math.min(1, t * 100);
      });
      bufs.derrota = pintar(2.2, t => { const notas = [62, 60, 58, 57], i = Math.min(3, Math.floor(t / 0.42)); return (Math.sin(tau * midi(notas[i]) * t) * 0.4 + saw(tau * midi(notas[i] - 12) * t) * 0.12) * Math.exp(-(t - i * 0.42) * 1.8) * (t > 1.9 ? (2.2 - t) * 3.3 : 1); });
      // v0.35: muertes por tipo, golpe metálico y alarma
      bufs.muerteRapida = pintar(0.1, (t, s, sr) => { s.ph += tau * (900 - 2600 * t) / sr; return (Math.sign(Math.sin(s.ph)) * 0.3 + R() * 0.2) * Math.exp(-t * 40); });
      bufs.dronCae = pintar(0.7, (t, s, sr) => { s.ph += tau * (1300 * Math.exp(-t * 3) + 120) / sr; s.lp += (R() - s.lp) * 0.09; const caida = Math.sin(s.ph) * 0.35 * Math.exp(-t * 2.5) * (t < 0.45 ? 1 : 0); const golpe = t > 0.45 ? s.lp * 2.4 * Math.exp(-(t - 0.45) * 12) : 0; return caida + golpe; });
      bufs.chispazo = pintar(0.3, (t, s) => { if (Math.random() < 0.05) gate = Math.random() < 0.7 ? 1 : 0; return (R() * gate * 0.7 + Math.sin(tau * 3100 * t) * 0.25 * gate) * Math.exp(-t * 12); });
      bufs.metal = pintar(0.22, t => ([1210, 1873, 2490, 3320].reduce((a, f, k) => a + Math.sin(tau * f * t) * [0.4, 0.3, 0.2, 0.12][k], 0) + R() * 0.3 * Math.exp(-t * 80)) * Math.exp(-t * 18));
      bufs.alarma = pintar(0.5, t => Math.sign(Math.sin(tau * (t < 0.25 ? 880 : 660) * t)) * 0.3 * Math.min(1, t * 200) * (t > 0.45 ? (0.5 - t) * 20 : 1));
      ruido = pintar(0.25, () => R());
    }

    // v0.42 — Grabaciones reales (carpeta audio/, licencia CC0). El número es cuántas variantes hay de cada una: audio/bala1.mp3, bala2.mp3…
    // Se cargan después del primer toque; mientras tanto, o si un archivo falla, suena el efecto generado. ?sonido=antes deja solo los generados.
    const REALES = { bala: 3, plasma: 3, misil: 2, explosion: 3, grande: 1, mina: 2, rayo: 3, chispazo: 2, muerte: 3, muerteRapida: 3, dronCae: 1, hielo: 2, metal: 3, combo: 1, berserk: 1, fusion: 1, jefe: 1, vida: 1, construir: 2, mejorar: 1, vender: 2, limpia: 1 };
    const reales = {};
    // Fuerza con que se oye un sonido: tramo de 50 ms más intenso, sin los graves que un teléfono no reproduce
    function fuerza(b) {
      const d = b.getChannelData(0), sr = b.sampleRate, n = Math.floor(sr * 0.05), k = Math.exp(-tau * 200 / sr);
      let bajo = 0, suma = 0, max = 0, c = 0;
      for (let i = 0; i < d.length; i++) {
        bajo = d[i] + (bajo - d[i]) * k;
        const v = d[i] - bajo; suma += v * v;
        if (++c === n || i === d.length - 1) { max = Math.max(max, suma / n); suma = 0; c = 0; }
      }
      return Math.sqrt(max);
    }
    function cargarReales() {
      if (/[?&]sonido=antes/.test(location.search) || typeof fetch !== 'function') return;
      for (const nombre in REALES) for (let i = 1; i <= REALES[nombre]; i++) {
        fetch('audio/' + nombre + i + '.mp3').then(r => { if (!r.ok) throw 0; return r.arrayBuffer(); })
          .then(a => new Promise((si, no) => ctx.decodeAudioData(a, si, no)))
          .then(b => {
            // Queda tan fuerte como el generado que reemplaza, así la mezcla no cambia
            const d = b.getChannelData(0); let ini = 0;
            while (ini < d.length && Math.abs(d[ini]) < 0.015) ini++;   // silencio que algunos navegadores dejan al comienzo del mp3
            const g = Math.max(0.2, Math.min(1.8, fuerza(bufs[nombre]) / (fuerza(b) || 1)));
            (reales[nombre] = reales[nombre] || []).push({ b, g, ini: Math.max(0, ini / b.sampleRate - 0.002) });
          }).catch(() => { /* suena el generado */ });
      }
    }

    function iniciar() {
      if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try { ctx = new AC(); } catch (e) { return; }
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14; comp.ratio.value = 4;
      gMaster = ctx.createGain(); gMaster.gain.value = 0.75;
      gMaster.connect(comp); comp.connect(ctx.destination);
      // v0.35: la música pasa por gDuck (se agacha en las explosiones grandes) y música y efectos mandan algo a un eco
      gDuck = ctx.createGain(); gDuck.connect(gMaster);
      gMus = ctx.createGain(); gMus.connect(gDuck);
      gSfx = ctx.createGain(); gSfx.connect(gMaster);
      try {
        const conv = ctx.createConvolver(), sr = ctx.sampleRate, n = Math.floor(sr * 1.8), ir = ctx.createBuffer(2, n, sr);
        for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < n; i++) d[i] = R() * Math.pow(1 - i / n, 3.2) * (i < sr * 0.012 ? i / (sr * 0.012) : 1); }
        conv.buffer = ir;
        const envioS = ctx.createGain(); envioS.gain.value = 0.16; gSfx.connect(envioS); envioS.connect(conv);
        const envioM = ctx.createGain(); envioM.gain.value = 0.22; gMus.connect(envioM); envioM.connect(conv);
        const vuelta = ctx.createGain(); vuelta.gain.value = 0.55; conv.connect(vuelta); vuelta.connect(gMaster);
      } catch (e) { /* sin eco */ }
      panOk = typeof ctx.createStereoPanner === 'function';
      for (const k of ['pad', 'bajo', 'arp', 'bateria']) { capas[k] = ctx.createGain(); capas[k].gain.value = 0; capas[k].connect(gMus); }
      filtroPad = ctx.createBiquadFilter(); filtroPad.type = 'lowpass'; filtroPad.frequency.value = 900; filtroPad.connect(capas.pad);
      crearEfectos();
      cargarReales();
      aplicarCfg();
      siguientePaso = ctx.currentTime + 0.1;
      fijarIntensidad(0);
      setInterval(programar, 60);
    }
    function aplicarCfg() {
      if (!ctx) return;
      gMus.gain.setTargetAtTime(cfg.musica ? 0.4 * cfg.volMusica : 0, ctx.currentTime, 0.15);
      gSfx.gain.setTargetAtTime(cfg.efectos ? 0.75 * cfg.volEfectos : 0, ctx.currentTime, 0.05);
    }
    function agachar(prof, dur) {
      if (!gDuck) return;
      const t = ctx.currentTime;
      gDuck.gain.cancelScheduledValues(t);
      gDuck.gain.setTargetAtTime(prof, t, 0.03);
      gDuck.gain.setTargetAtTime(1, t + dur * 0.4, dur * 0.35);
    }
    // x: posición en el mapa, para oír el sonido a la izquierda o a la derecha
    // tono: 1 normal; menos de 1 suena más grave y grande (torres de fusión, explosiones amplias)
    function sfx(nombre, vol, x, tono) {
      if (!ctx || !cfg.efectos || !bufs[nombre] || ctx.state !== 'running') return;
      const ahora = ctx.currentTime;
      if (PAUSA[nombre] && ahora - (ultimo[nombre] || 0) < PAUSA[nombre]) return;
      ultimo[nombre] = ahora;
      const src = ctx.createBufferSource(), g = ctx.createGain();
      const L = reales[nombre], real = L && L[Math.floor(Math.random() * L.length)];
      src.buffer = real ? real.b : bufs[nombre];
      src.playbackRate.value = (0.92 + Math.random() * 0.16) * (tono || 1);   // un poco de variación
      g.gain.value = (VOL[nombre] || 0.4) * (vol == null ? 1 : vol) * (real ? real.g : 1);
      if (panOk && x != null && typeof W === 'number') {
        const pn = ctx.createStereoPanner();
        pn.pan.value = Math.max(-0.65, Math.min(0.65, (x / W - 0.5) * 1.3));
        src.connect(g); g.connect(pn); pn.connect(gSfx);
      } else { src.connect(g); g.connect(gSfx); }
      src.start(0, real ? real.ini : 0);
      if (DUCK[nombre] && cfg.musica) agachar(DUCK[nombre][0], DUCK[nombre][1]);
    }

    // ── Música: re menor, Dm – Bb – F – C (dos compases cada acorde), 92 pulsos por minuto ──
    let filtroPad = null, siguientePaso = 0, paso = 0, intensidad = -1, zumbido = null;   // -1: aún sin mezcla
    // v0.35 — Un tema por mapa (tonalidad, pulso, arpegio y batería propios) y un tema aparte para el Titán (intensidad 4)
    const TEMAS_MUS = {
      desierto: { bpm: 92, arp: 'square', patron: [0, 1, 2, 1, 2, 0, 1, 2], bateria: 'rock',
        acordes: [{ bajo: 38, pad: [62, 65, 69] }, { bajo: 34, pad: [58, 62, 65] }, { bajo: 41, pad: [60, 65, 69] }, { bajo: 36, pad: [60, 64, 67] }] },
      ciudad: { bpm: 100, arp: 'sawtooth', patron: [0, 2, 1, 2, 0, 2, 1, 0], bateria: 'rock', sincopa: true,
        acordes: [{ bajo: 40, pad: [64, 67, 71] }, { bajo: 36, pad: [64, 67, 72] }, { bajo: 38, pad: [62, 66, 69] }, { bajo: 35, pad: [62, 66, 71] }] },
      nieve: { bpm: 80, arp: 'triangle', patron: [0, 1, 2, 1, 0, 2, 1, 2], bateria: 'suave', campana: true,
        acordes: [{ bajo: 42, pad: [61, 66, 69] }, { bajo: 38, pad: [62, 66, 69] }, { bajo: 45, pad: [61, 64, 69] }, { bajo: 40, pad: [59, 64, 68] }] },
      selva: { bpm: 104, arp: 'square', patron: [0, 0, 2, 1, 0, 2, 1, 1], bateria: 'tribal',
        acordes: [{ bajo: 43, pad: [62, 67, 70] }, { bajo: 39, pad: [63, 67, 70] }, { bajo: 36, pad: [63, 67, 72] }, { bajo: 38, pad: [62, 66, 69] }] },
      terminus: { bpm: 112, arp: 'square', patron: [0, 1, 2, 1, 0, 2, 1, 2], bateria: 'electro',
        acordes: [{ bajo: 36, pad: [63, 67, 72] }, { bajo: 44, pad: [63, 68, 72] }, { bajo: 41, pad: [65, 68, 72] }, { bajo: 43, pad: [62, 67, 71] }] },
      titan: { bpm: 124, arp: 'sawtooth', patron: [0, 1, 2, 0, 1, 2, 0, 2], bateria: 'jefe',
        acordes: [{ bajo: 38, pad: [62, 65, 69] }, { bajo: 39, pad: [63, 67, 70] }, { bajo: 38, pad: [62, 65, 69] }, { bajo: 37, pad: [61, 64, 67] }] }
    };
    let temaMus = TEMAS_MUS.desierto, temaBase = 'desierto';
    function tema(nombre) { temaBase = TEMAS_MUS[nombre] ? nombre : 'desierto'; if (intensidad !== 4) temaMus = TEMAS_MUS[temaBase]; }
    // Volumen de cada capa según la intensidad: 0 menú, 1 entre oleadas, 2 combate, 3 jefe
    const MEZCLA = [
      { pad: 0.85, bajo: 0.12, arp: 0.16, bateria: 0 },
      { pad: 0.6, bajo: 0.25, arp: 0.18, bateria: 0 },
      { pad: 0.32, bajo: 0.38, arp: 0.22, bateria: 0.38 },
      { pad: 0.28, bajo: 0.48, arp: 0.28, bateria: 0.5 },
      { pad: 0.34, bajo: 0.55, arp: 0.3, bateria: 0.6 }
    ];
    function fijarIntensidad(n) {
      if (!ctx || n === intensidad) return;
      intensidad = n;
      temaMus = n === 4 ? TEMAS_MUS.titan : TEMAS_MUS[temaBase];
      const m = MEZCLA[n];
      for (const k in m) capas[k].gain.setTargetAtTime(m[k], ctx.currentTime, 1.2);
      filtroPad.frequency.setTargetAtTime(n >= 2 ? 1500 : 800, ctx.currentTime, 1.5);
    }
    function nota(destino, tipo, freq, t, dur, vol, ataque) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = tipo; o.frequency.value = freq;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vol, t + (ataque || 0.01));
      g.gain.setTargetAtTime(0, t + dur * 0.6, dur * 0.25);
      o.connect(g); g.connect(destino);
      o.start(t); o.stop(t + dur + 0.6);
    }
    function golpe(t, vol, tipo) {
      if (tipo === 'bombo' || tipo === 'tom') {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.setValueAtTime(tipo === 'tom' ? 210 : 120, t); o.frequency.exponentialRampToValueAtTime(tipo === 'tom' ? 95 : 42, t + 0.12);
        g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
        o.connect(g); g.connect(capas.bateria); o.start(t); o.stop(t + 0.3);
        return;
      }
      const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
      src.buffer = ruido; f.type = tipo === 'caja' ? 'bandpass' : 'highpass'; f.frequency.value = tipo === 'caja' ? 1800 : 7000;
      const dur = tipo === 'caja' ? 0.16 : 0.05;
      g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      src.connect(f); f.connect(g); g.connect(capas.bateria); src.start(t); src.stop(t + dur + 0.02);
    }
    function programar() {
      if (!ctx || ctx.state !== 'running') return;
      const m = MEZCLA[Math.max(0, intensidad)];
      const TM2 = temaMus, SEMI = 60 / TM2.bpm / 4, largo = intensidad === 4 ? 16 : 32;   // el tema del Titán cambia de acorde el doble de rápido
      while (siguientePaso < ctx.currentTime + 0.25) {
        const t = siguientePaso, s = paso % 16, ac = TM2.acordes[Math.floor(paso / largo) % 4];
        if (cfg.musica) {
          if (paso % largo === 0) for (const n of ac.pad) {   // colchón: dos sierras desafinadas por nota
            nota(filtroPad, 'sawtooth', midi(n), t, SEMI * largo, 0.09, 0.8);
            nota(filtroPad, 'sawtooth', midi(n) * 1.004, t, SEMI * largo, 0.09, 0.8);
          }
          const sub = TM2.sincopa ? (s === 3 || s === 11) : false;
          if (m.bajo > 0.01 && (s % 2 === 0 || sub)) nota(capas.bajo, 'triangle', midi(ac.bajo + (s === 6 || s === 14 ? 12 : 0)), t, SEMI * 1.6, 0.5);
          const arpOn = intensidad === 0 ? s % 4 === 0 : TM2.bateria === 'suave' ? s % 2 === 0 : true;
          if (m.arp > 0.01 && arpOn) {
            const f = midi(ac.pad[TM2.patron[s % 8]] + 12);
            nota(capas.arp, TM2.arp, f, t, SEMI * (TM2.campana ? 2.4 : 0.9), TM2.arp === 'triangle' ? 0.2 : TM2.arp === 'sawtooth' ? 0.08 : 0.12);
            if (TM2.campana && s % 4 === 0) nota(capas.arp, 'sine', f * 2, t, SEMI * 3, 0.07);
          }
          if (m.bateria > 0.01) {
            const st = TM2.bateria, fuerte = intensidad >= 3;
            if (st === 'electro') { if (s % 4 === 0) golpe(t, 0.9, 'bombo'); if (s === 4 || s === 12) golpe(t, 0.5, 'caja'); if (s % 4 === 2) golpe(t, 0.3, 'platillo'); else if (fuerte) golpe(t, 0.12, 'platillo'); }
            else if (st === 'tribal') { if (s === 0 || s === 6 || s === 10) golpe(t, 0.9, 'bombo'); if (s === 3 || s === 7 || s === 13 || (fuerte && s === 15)) golpe(t, 0.6, 'tom'); if (s === 12) golpe(t, 0.45, 'caja'); if (s % 4 === 2) golpe(t, 0.18, 'platillo'); }
            else if (st === 'suave') { if (s === 0 || (fuerte && s === 8)) golpe(t, 0.7, 'bombo'); if (s === 8 && !fuerte) golpe(t, 0.35, 'caja'); if (fuerte && (s === 4 || s === 12)) golpe(t, 0.4, 'caja'); if (s % 4 === 2) golpe(t, 0.12, 'platillo'); }
            else if (st === 'jefe') { if (s % 2 === 0) golpe(t, 0.9, 'bombo'); if (s === 4 || s === 12) golpe(t, 0.6, 'caja'); if (s === 14 || s === 15) golpe(t, 0.5, 'tom'); golpe(t, s % 2 ? 0.12 : 0.22, 'platillo'); }
            else {
              if (s === 0 || s === 8 || (intensidad === 3 && (s === 4 || s === 12)) || s === 10) golpe(t, 0.9, 'bombo');
              if (s === 4 || s === 12) golpe(t, 0.5, 'caja');
              if (s % 2 === 0 || intensidad === 3) golpe(t, s % 4 === 2 ? 0.25 : 0.15, 'platillo');
            }
          }
        }
        paso++;
        siguientePaso += SEMI;
      }
    }

    // Zumbido continuo mientras haya algún láser disparando
    function laser(activo) {
      if (!ctx) return;
      if (!zumbido) {
        const o = ctx.createOscillator(), o2 = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
        o.type = 'sawtooth'; o.frequency.value = 98; o2.type = 'sawtooth'; o2.frequency.value = 196.8;
        f.type = 'lowpass'; f.frequency.value = 1200; g.gain.value = 0;
        o.connect(f); o2.connect(f); f.connect(g); g.connect(gSfx);
        o.start(); o2.start();
        zumbido = g;
      }
      zumbido.gain.setTargetAtTime(activo && cfg.efectos ? 0.06 : 0, ctx.currentTime, 0.08);
    }
    function suspender(si) { if (ctx) { if (si) ctx.suspend(); else ctx.resume(); } }
    return { cfg, iniciar, aplicarCfg, sfx, fijarIntensidad, laser, suspender, tema, activo: () => !!ctx, reales: () => reales };
  })();


  // ───────────────────────── 1. PREPARACIÓN ─────────────────────────
  const D = DATOS;
  const C = D.celda, W = D.cols * C, H = D.filas * C;
  // Factor de nitidez: el lienzo se dibuja a más resolución en pantallas de alta densidad,
  // con tope de 1,5 millones de píxeles para no cargar de más a los teléfonos.
  const ESC = Math.max(1, Math.min(3, Math.ceil(window.devicePixelRatio || 1), Math.floor(Math.sqrt(1.5e6 / (W * H)) * 2) / 2));
  const $ = id => document.getElementById(id);
  // Nitidez de los textos del mapa. En modo compatible (canvas 2D) Phaser los agranda si se sube la resolución.
  const resTxt = m => (escena && escena.sys.game.renderer.type === Phaser.CANVAS) ? 1 : ESC * (m || 1);
  const tonoDe = t => D.torres[t.tipo] && D.torres[t.tipo].receta ? 0.78 : 1;   // las torres de fusión suenan más graves
  const cr = n => Math.floor(n).toLocaleString('es-CL');
  const dec = n => String(Math.round(n * 100) / 100).replace('.', ',');

  // Torres combo: su precio es factorPrecio × lo que valen las tres torres de su receta con todas sus mejoras
  const valorMax = tipo => {
    const d = D.torres[tipo];
    let v = d.costo;
    for (const id in d.atributos) for (const n of d.atributos[id].niveles) v += n.costo;
    return v;
  };
  for (const f of D.fusiones || []) {
    const d = D.torres[f.torre];
    d.receta = f.entre;
    d.costo = Math.round(D.fusion.factorPrecio * f.entre.reduce((s, x) => s + valorMax(x), 0) / 10) * 10;
    f.nombre = d.nombre;
    // Niveles de la torre de fusión: caros, cada uno multiplica el daño base (el Núcleo criogénico sube su efecto)
    const nf = D.fusion.niveles;
    if (nf && !(d.atributos && d.atributos.nivelFusion)) {
      const niveles = nf.mult.map((m, k) => {
        const n = { costo: Math.round(d.costo * nf.factorCosto[k] / 50) * 50 };
        for (const st of ['dano', 'danoSeg', 'arcoDano', 'danoMina']) if (d[st] != null) n[st] = Math.round(d[st] * m);
        if (d.fragil != null) { n.fragil = Math.min(1, Math.round(d.fragil * m * 100) / 100); n.congela = Math.round(d.congela * m * 10) / 10; }
        return n;
      });
      d.atributos = Object.assign({}, d.atributos, { nivelFusion: { nombre: 'Nivel', niveles } });
    }
  }

  // Escenario en juego. cargarMapa() lo cambia: recalcula el camino y repinta el fondo.
  let mapaId = null, MAPA = null, TOTAL_OLEADAS = 0;
  // Modo de juego: 'campana' (número fijo de oleadas, con jefe final) o 'infinito' (hasta perder)
  let modo = 'campana';
  function fijarTotal() { TOTAL_OLEADAS = modo === 'infinito' ? Infinity : (MAPA.totalOleadas || MAPA.oleadas.length); }
  // RUTAS: un recorrido por cada entrada (todas terminan en la base). PUNTOS/TRAMOS/LARGO son los de la primera.
  // TODOS: los tramos de todas las rutas (para dibujar el camino y no construir encima).
  let RUTAS = [], TODOS = [], PUNTOS = [], TRAMOS = [], LARGO = 0, CAMINO = new Set();
  let AIRE = null;   // ruta recta de los enemigos aéreos, de la entrada a la base
  function cargarMapa(id) {
    if (!D.mapas[id]) id = Object.keys(D.mapas)[0];
    mapaId = id; MAPA = D.mapas[id]; fijarTotal();
    SON.tema(MAPA.tema);   // v0.35: música propia del mapa
    // Caminos: uno o varios ("caminos" en datos.js). Puntos en px, tramos con su largo acumulado y celdas ocupadas
    CAMINO = new Set();
    RUTAS = (MAPA.caminos || [MAPA.camino]).map(cam => {
      const puntos = cam.map(([c, r]) => ({ x: c * C + C / 2, y: r * C + C / 2 }));
      const tramos = [];
      let largo = 0;
      for (let i = 0; i < puntos.length - 1; i++) {
        const a = puntos[i], b = puntos[i + 1];
        const l = Math.hypot(b.x - a.x, b.y - a.y);
        tramos.push({ a, b, l, ini: largo });
        largo += l;
      }
      for (let i = 0; i < cam.length - 1; i++) {
        let [c, r] = cam[i];
        const [c2, r2] = cam[i + 1];
        const dc = Math.sign(c2 - c), dr = Math.sign(r2 - r);
        for (;;) {
          CAMINO.add(c + ',' + r);
          if (c === c2 && r === r2) break;
          c += dc; r += dr;
        }
      }
      return { puntos, tramos, largo };
    });
    PUNTOS = RUTAS[0].puntos; TRAMOS = RUTAS[0].tramos; LARGO = RUTAS[0].largo;
    TODOS = RUTAS.flatMap(R => R.tramos);
    const a = PUNTOS[0], b = PUNTOS[PUNTOS.length - 1];
    AIRE = { a, b, l: Math.hypot(b.x - a.x, b.y - a.y), ang: Math.atan2(b.y - a.y, b.x - a.x) };
    if (escena) { pintarMapa(); zoomInicial(); if (VFX) vfxColor(); }
  }
  // Posición y recorrido total de un enemigo: los aéreos vuelan en línea recta, el resto sigue el camino
  // (solo vuelan recto los aéreos marcados con rutaRecta en datos.js; hoy ninguno)
  const recto = def => !!(def.aereo && def.rutaRecta);
  const largoDe = e => recto(e.def) ? AIRE.l : RUTAS[e.ruta || 0].largo;
  function posDe(e) {
    if (!recto(e.def)) return e.lado ? posEnLado(e.dist, e.ruta, e.lado) : posEn(e.dist, e.ruta);
    const k = Math.min(1, e.dist / AIRE.l);
    return { x: AIRE.a.x + (AIRE.b.x - AIRE.a.x) * k, y: AIRE.a.y + (AIRE.b.y - AIRE.a.y) * k };
  }
  // Punto del camino corrido "off" px hacia un costado; cerca de cada esquina mezcla las dos direcciones para no saltar
  function posEnLado(d, ruta, off) {
    const R = RUTAS[ruta || 0], T = R.tramos;
    for (let i = 0; i < T.length; i++) {
      const t = T[i];
      if (d <= t.ini + t.l || i === T.length - 1) {
        const k = Math.max(0, Math.min(1, (d - t.ini) / t.l)), ux = (t.b.x - t.a.x) / t.l, uy = (t.b.y - t.a.y) / t.l;
        let nx = -uy, ny = ux;
        const dd = d - t.ini, MZ = 10;
        if (i > 0 && dd < MZ) {
          const q = T[i - 1], vx = (q.b.x - q.a.x) / q.l, vy = (q.b.y - q.a.y) / q.l, w = 0.5 + 0.5 * dd / MZ;
          nx = nx * w + -vy * (1 - w); ny = ny * w + vx * (1 - w);
        } else if (i < T.length - 1 && t.l - dd < MZ) {
          const q = T[i + 1], vx = (q.b.x - q.a.x) / q.l, vy = (q.b.y - q.a.y) / q.l, w = 0.5 + 0.5 * (t.l - dd) / MZ;
          nx = nx * w + -vy * (1 - w); ny = ny * w + vx * (1 - w);
        }
        return { x: t.a.x + (t.b.x - t.a.x) * k + nx * off, y: t.a.y + (t.b.y - t.a.y) * k + ny * off };
      }
    }
    return posEn(d, ruta);
  }
  function posEn(d, ruta) {
    const R = RUTAS[ruta || 0];
    for (const t of R.tramos) {
      if (d <= t.ini + t.l) {
        const k = Math.max(0, (d - t.ini) / t.l);
        return { x: t.a.x + (t.b.x - t.a.x) * k, y: t.a.y + (t.b.y - t.a.y) * k };
      }
    }
    const u = R.puntos[R.puntos.length - 1];
    return { x: u.x, y: u.y };
  }

  // Guardado entre partidas (queda en el teléfono / navegador)
  const CLAVE = 'td_guardado_v1';
  function cargarGuardado() {
    const base = { bajasTotales: 0, victorias: 0, mejorVidas: 0, partidas: 0, completados: {}, mejor: {}, mapa: null, modo: 'campana', recordInfinito: {}, desbloqueadas: {} };
    let g = base;
    try { g = Object.assign(base, JSON.parse(localStorage.getItem(CLAVE) || '{}')); } catch (e) { /* sin guardado */ }
    // Quien ganó antes de que existieran varios escenarios tiene completado el primero
    if (g.victorias > 0 && !g.completados.desierto) { g.completados.desierto = true; g.mejor.desierto = g.mejorVidas; }
    return g;
  }
  // ── Partida en curso: se guarda sola cada vez que el campo queda limpio (al terminar una oleada) ──
  const CLAVE_PARTIDA = 'td_partida_v1';
  // MODO PRUEBA (?prueba en la dirección): todo abierto, créditos iniciales, vida y premio ajustables,
  // y nada se guarda (ni progreso, ni estadísticas, ni partida en curso).
  const PRUEBA = /[?&]prueba/.test(location.search);
  // Torres 3D (para todos desde v0.43; ?3d=no vuelve al 2D): cada torre básica se muestra con fotos de un modelo 3D (t3d/<tipo>.webp, cuadros de 144 px que cubren
  // 56 px de mapa; el centro del suelo queda en 0,5 / 0,561). Las que apuntan tienen 4 etapas × 32 ángulos; las demás,
  // una foto por etapa. boca: [distancia, altura] de la salida del disparo en el modelo. Con ?3d=no no se descarga nada.
  const T3D = { on: !/[?&]3d=no\b/.test(location.search), listo: false, l: [], n: 0, g: null, esc: 1.1, tipos: {
    ametralladora: { ang: 32, boca: e => [21.5 * (1 + e * 0.05), 6.4 + 4.3 * (1 + e * 0.05)] },
    plasma: { ang: 32, boca: e => [17.5 * (1 + e * 0.05), 6.4 + 4.4 * (1 + e * 0.05)] },
    misiles: { ang: 32, boca: e => [5.5, 18] },
    laser: { ang: 32, boca: e => [21 * (1 + e * 0.05), 6.4 + 4.6 * (1 + e * 0.05)] },
    crio: { ang: 1, boca: () => [0, 12] }, minas: { ang: 1, boca: () => [0, 11] }, rayo: { ang: 1, boca: e => [0, 18 + 2 * e] },
    // Fusionadas (v0.40): la etapa es el nivel de fusión; su hoja se descarga recién cuando hace falta
    rotativo: { ang: 32, combo: 1, boca: () => [22.1, 11.6] }, glacial: { ang: 32, combo: 1, boca: () => [18.5, 11.2] }, domo: { ang: 32, combo: 1, boca: () => [8.4, 17.2] },
    reactor: { ang: 32, combo: 1, boca: () => [19.5, 12] }, artilleria: { ang: 32, combo: 1, boca: () => [5.3, 19.6] }, criobomba: { ang: 32, combo: 1, boca: () => [5.5, 20] },
    nucleo: { ang: 1, combo: 1, boca: () => [0, 14] }, tesla: { ang: 1, combo: 1, boca: e => [0, 21.6 + 1.6 * e] }, prismatico: { ang: 1, combo: 1, centro: 1, boca: e => [0, 16 + e] }, minero: { ang: 1, combo: 1, boca: () => [0, 15] }
  }, ok: {}, pedido: {},
  // Enemigos y base (v0.41): px = lado del cuadro; ay = altura del suelo en el cuadro; n = fases de caminata; alt = cuánto sube la barra de vida
  uni: { soldado: { px: 108, ay: 0.5819, n: 4, alt: 5 }, corredor: { px: 108, ay: 0.5546, n: 4, alt: 1 }, blindado: { px: 118, ay: 0.5623, n: 1, alt: 2 }, dron: { px: 124, ay: 0.6195, n: 1, alt: 4 },
    infiltrador: { px: 98, ay: 0.5755, n: 1, alt: 1 }, calefactor: { px: 114, ay: 0.5782, n: 1, alt: 4 }, nodriza: { px: 154, ay: 0.5669, n: 1, alt: 4 }, saboteador: { px: 124, ay: 0.5956, n: 1, alt: 8 },
    jefe: { px: 196, ay: 0.5604, n: 1, alt: 6 }, jefeFinal: { px: 226, ay: 0.5782, n: 1, alt: 9 }, base: { px: 258, ay: 0.5344, n: 1 } }, le: [], ne: 0, gb: null, base: null };
  function cargar3D(ks) {   // pide las hojas que falten; mientras llegan, la torre se ve en 2D
    ks = ks.filter(k => !T3D.pedido[k]); if (!ks.length) return;
    for (const k of ks) {
      T3D.pedido[k] = 1; const id = 't3d_' + k;
      escena.load.once('filecomplete-spritesheet-' + id, () => {
        T3D.ok[k] = true; T3D.listo = true;
        if (k === 'base') { pintarMapa(); if (vfx) { vfx.relieveMapa = null; pintarRelieve(); } firmaDecor = ''; }   // el terreno se repinta sin la base plana
      });
      const lado = T3D.uni[k] ? T3D.uni[k].px : 144;
      escena.load.spritesheet(id, 't3d/' + k + '.webp', { frameWidth: lado, frameHeight: lado });
    }
    escena.load.start();
  }
  const es3D = t => {
    if (!T3D.on || !T3D.tipos[t.tipo]) return false;
    if (!T3D.pedido[t.tipo] && escena) cargar3D([t.tipo]);
    return !!T3D.ok[t.tipo];
  };
  function etapaDe(t) { const p = Math.min(1, (t.nivel || 0) / (maxMejoras(t.tipo) || 1)); return p >= 1 ? 3 : p >= 0.6 ? 2 : p >= 0.3 ? 1 : 0; }
  // Punto del mapa donde se ve la boca del cañón (cámara inclinada 35°: el suelo se acorta 0,82 y la altura sube 0,57)
  function boca3D(t, z, ang) {
    const a = ang == null ? (t.ang || 0) : ang, [r, y] = T3D.tipos[t.tipo].boca(etapaDe(t)), th = Math.atan2(Math.sin(a) / 0.819, Math.cos(a)), cs = Math.cos(th), sn = Math.sin(th);
    return { x: t.x + T3D.esc * (r * cs - (z || 0) * sn), y: t.y + T3D.esc * (0.819 * (r * sn + (z || 0) * cs) - 0.574 * y) };
  }
  // Salida de un haz láser: en 2D, a 16 px del centro; en 3D, la boca del modelo (o el cristal, si el haz va a otro lado)
  function salidaHaz(t, h) {
    const an = h.ang != null ? h.ang : t.ang;
    if (!es3D(t)) return { x: t.x + Math.cos(an) * 16, y: t.y + Math.sin(an) * 16 };
    if (T3D.tipos[t.tipo].centro) return boca3D(t);
    return Math.abs(Math.atan2(Math.sin(an - t.ang), Math.cos(an - t.ang))) < 0.2 ? boca3D(t) : { x: t.x, y: t.y - 11 };
  }
  function origen3D(x, y) {   // si un disparo parte del centro de una torre 3D, lo corre a su boca
    if (T3D.listo) for (const t of G.torres) if (Math.abs(t.x - x) < 3 && Math.abs(t.y - y) < 3 && es3D(t)) return boca3D(t);
    return { x, y };
  }
  const enemigo3Dlisto = e => T3D.on && !!T3D.ok[e.tipo] && !!T3D.uni[e.tipo] && !e.oculto;
  function enemigo3D(e) {
    const U = T3D.uni[e.tipo], meta = recto(e.def) ? AIRE.ang : anguloEn(e.dist, e.ruta);
    if (e.va == null) e.va = meta;
    e.va += Math.atan2(Math.sin(meta - e.va), Math.cos(meta - e.va)) * 0.25;   // giro suave en las curvas
    const o = T3D.le[T3D.ne] || (T3D.le[T3D.ne] = escena.add.image(0, 0, 't3d_' + e.tipo)); T3D.ne++;
    const i = ((Math.round(e.va / (Math.PI * 2) * 32) % 32) + 32) % 32, fase = U.n > 1 ? Math.floor(e.dist / (e.tipo === 'corredor' ? 5 : 4)) % U.n : 0;
    o.setTexture('t3d_' + e.tipo, fase * 32 + i).setOrigin(0.5, U.ay).setScale(56 / 144).setVisible(true)
      .setPosition(e.x, e.y + (e.def.aereo ? Math.sin(G.t * 4 + e.dist * 0.03) * 1.2 : 0)).setDepth((e.def.aereo ? 2.15 : 1.98) + e.y * 1e-5);
    if (e.congelado > 0) o.setTint(0x8fd4ff); else if (e.lento > 0) o.setTint(0xc4e6ff); else o.clearTint();
  }
  function base3D() {
    if (!T3D.ok.base) return;
    const fin = PUNTOS[PUNTOS.length - 1], c = baseCentral();
    if (!T3D.base) T3D.base = escena.add.image(0, 0, 't3d_base').setOrigin(0.5, T3D.uni.base.ay).setDepth(1.99);   // sobre los enemigos: entran por la puerta
    T3D.base.setFrame(c ? 1 : 0).setScale((c ? 0.92 : 1) * 56 / 144).setPosition(c ? fin.x : W - 19, fin.y);
  }
  function sprite3D(t, etapa, alfa) {
    const F = T3D.tipos[t.tipo], o = T3D.l[T3D.n] || (T3D.l[T3D.n] = escena.add.image(0, 0, 't3d_' + t.tipo).setOrigin(0.5, 0.561).setScale(T3D.esc * 56 / 144)); T3D.n++;
    const i = F.ang > 1 ? ((Math.round((t.ang || 0) / (Math.PI * 2) * F.ang) % F.ang) + F.ang) % F.ang : 0;
    o.setTexture('t3d_' + t.tipo, etapa * F.ang + i).setOrigin(0.5, 0.561).setVisible(true).setPosition(t.x, t.y).setAlpha(alfa).setDepth(2.05 + t.y * 1e-4);
    const g = T3D.g, hace = t.tFuego != null ? G.t - t.tFuego : 9, b = boca3D(t), late = (Math.sin(G.t * 5 + t.x) + 1) / 2;
    if (t.tipo === 'ametralladora' && hace < 0.06) {
      const e = 1 + etapa * 0.05;
      for (const z of [[0], [0], [-2.7, 2.7], [-3.9, 0, 3.9]][etapa]) { const q = boca3D(t, z * e); poli(g, q.x, q.y, t.ang, [[0, -3], [9, 0], [0, 3]], 0xfff3a0, 1); }
    } else if (t.tipo === 'plasma') g.fillStyle(hace < 0.12 ? 0xffffff : 0xd2b6ff, hace < 0.12 ? 0.95 : 0.25 + 0.3 * late).fillCircle(b.x, b.y, hace < 0.12 ? 5 : 2.6);
    else if (t.tipo === 'misiles' && hace < 0.15) { const a = t.ang, x = t.x - Math.cos(a) * 9, y = t.y - 8 - Math.sin(a) * 7; poli(g, x, y, a, [[0, -4], [-9, 0], [0, 4]], 0xffc24a, 0.9); }
    else if (t.tipo === 'laser' && t.haz && t.activa) { g.fillStyle(0xff6b5a, 0.6).fillCircle(b.x, b.y, 4.6); g.fillStyle(0xffffff, 1).fillCircle(b.x, b.y, 2.4); g.fillStyle(0xffffff, 0.5 + 0.3 * late).fillCircle(t.x - Math.cos(t.ang) * 1.5, t.y - 10.5 - Math.sin(t.ang), 1.8); }
    else if (t.tipo === 'rotativo' && hace < 0.1) { const k = 0.7 + 0.5 * Math.random(); poli(g, b.x, b.y, t.ang, [[0, -4 * k], [13 * k, 0], [0, 4 * k]], 0xfff3a0, 1); poli(g, b.x, b.y, t.ang, [[0, -2], [7 * k, 0], [0, 2]], 0xffffff, 1); }
    else if (t.tipo === 'glacial') g.fillStyle(hace < 0.15 ? 0xffffff : 0xbfeeff, hace < 0.15 ? 0.95 : 0.2 + 0.3 * late).fillCircle(b.x, b.y, hace < 0.15 ? 5.5 : 2.8);
    else if ((t.tipo === 'domo' || t.tipo === 'artilleria' || t.tipo === 'criobomba') && hace < 0.15) { const a = t.ang; poli(g, t.x - Math.cos(a) * 10, t.y - 9 - Math.sin(a) * 8, a, [[0, -6], [-12, 0], [0, 6]], t.tipo === 'criobomba' ? 0xbfeeff : 0xffc24a, 0.9); }
    else if (t.tipo === 'reactor') {
      g.fillStyle(0xffc0ec, (0.2 + 0.35 * late) * alfa).fillCircle(t.x, t.y - 8.5, 3 + late * 1.5);
      if (t.haz && t.activa) { g.fillStyle(0xff6b5a, 0.6).fillCircle(b.x, b.y, 5.5); g.fillStyle(0xffffff, 1).fillCircle(b.x, b.y, 2.8); }
    } else if (t.tipo === 'nucleo') g.fillStyle(0xffffff, (0.12 + 0.25 * late) * alfa).fillCircle(t.x - 1.5, t.y - 10, 3 + late);
    else if (t.tipo === 'prismatico' && t.haz && t.activa) { g.fillStyle(0xff6b5a, 0.45).fillCircle(b.x, b.y, 7); g.fillStyle(0xffffff, 0.95).fillCircle(b.x, b.y, 3 + late); }
    else if (t.tipo === 'tesla' && (hace < 0.15 || (t.activa && late > 0.5))) for (let k = 0; k < 5; k++) { const an = G.t * 11 + k * 1.257, r = 15; g.lineStyle(1.4, 0xfff07a, 0.9 * alfa).lineBetween(b.x, b.y, b.x + Math.cos(an) * r * 0.5, b.y + Math.sin(an + 0.3) * r * 0.42).lineBetween(b.x + Math.cos(an) * r * 0.5, b.y + Math.sin(an + 0.3) * r * 0.42, b.x + Math.cos(an) * r, b.y + Math.sin(an) * r * 0.82); }
    else if (t.tipo === 'rayo' && (hace < 0.15 || (t.activa && late > 0.7))) for (let k = 0; k < 4; k++) { const an = G.t * 13 + k * 1.57; g.lineStyle(1.3, 0xfff07a, 0.9 * alfa).lineBetween(b.x, b.y, b.x + Math.cos(an) * 10, b.y + Math.sin(an) * 8); }
  }
  // Efectos visuales (bloque VFX): activos para todos desde v0.28. ?vfx=no los apaga (para comparar o si algo falla).
  // Calidad: "alto" (todo) o "bajo" (sin brillo, viñeta ni color, y menos partículas); se elige en el menú y se
  // recuerda en td_graficos. ?vfx=bajo fuerza la baja.
  const VFX = !/[?&]vfx=no/.test(location.search);
  let VFX_BAJO = /[?&]vfx=bajo/.test(location.search);
  try { if (localStorage.getItem('td_graficos') === 'bajo') VFX_BAJO = true; } catch (e) { /* nada */ }
  const AJ = { creditos: 20000, vida: 100, premio: 100 };
  try { Object.assign(AJ, JSON.parse(localStorage.getItem('td_prueba') || '{}')); } catch (e) { /* nada */ }
  const multPrueba = k => PRUEBA ? AJ[k] / 100 : 1;
  // Premio de un enemigo: el de datos.js × élite/subjefe × premio del escenario × modo prueba
  // El recorte de premio del escenario ("premioMult") entra de a poco: nada hasta la oleada 10, completo desde la 40,
  // para no ahogar el comienzo y sí quitar la plata que sobra al final.
  const recortePremio = n => { const pm = MAPA.premioMult || 1; return 1 - (1 - pm) * Math.max(0, Math.min(1, (n - 10) / 30)); };
  const premioDe = e => Math.max(0, Math.round(e.def.premio * (e.pm || 1) * recortePremio(e.oleada) * multPrueba('premio')));
  // Valores de ritmo y bonos: el escenario puede traer los suyos en "ritmo"; si no, los de oleada
  const OL = k => (MAPA && MAPA.ritmo && MAPA.ritmo[k] != null) ? MAPA.ritmo[k] : D.oleada[k];
  // Azar repetible por partida: el mismo número para la misma semilla, oleada y uso
  function azarOleada(n, uso) {
    let h = ((G.semilla || 1) ^ Math.imul(n + 1, 0x9E3779B1) ^ Math.imul(uso + 7, 0x85EBCA6B)) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 0x7FEB352D) >>> 0; h = Math.imul(h ^ (h >>> 15), 0x846CA68B) >>> 0;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  function guardarPartida() {
    if (PRUEBA) return;
    if (G.fase !== 'jugando' || G.oleada === 0) return;
    const p = {
      v: 1, mapa: mapaId, modo, creditos: G.creditos, vidas: G.vidas, oleada: G.oleada, bajas: G.bajas,
      torres: G.torres.map(t => ({ tipo: t.tipo, x: t.x, y: t.y, niv: t.niv, invertido: t.invertido, prioridad: t.prioridad })),
      minas: G.minas.map(m => ({ x: m.x, y: m.y, i: G.torres.indexOf(m.torre), dano: m.dano, radio: m.radio, aturde: m.aturde })).filter(m => m.i >= 0),
      est: G.est, semilla: G.semilla,
      fecha: Date.now()
    };
    try { localStorage.setItem(CLAVE_PARTIDA, JSON.stringify(p)); } catch (e) { /* sin almacenamiento */ }
  }
  function leerPartida() {
    try {
      const p = JSON.parse(localStorage.getItem(CLAVE_PARTIDA) || 'null');
      return p && p.v === 1 && D.mapas[p.mapa] ? p : null;
    } catch (e) { return null; }
  }
  function borrarPartida() { try { localStorage.removeItem(CLAVE_PARTIDA); } catch (e) { /* nada */ } }
  function continuarPartida(p) {
    modo = p.modo === 'infinito' ? 'infinito' : 'campana';
    cargarMapa(p.mapa);
    fijarTotal();
    G.fase = 'jugando';
    G.creditos = p.creditos; G.vidas = p.vidas; G.oleada = p.oleada; G.bajas = p.bajas || 0;
    G.est = Object.assign(estNueva(), p.est || {});
    G.vistos = {}; G.avisoCombo = (p.torres || []).length > 1; G.semilla = p.semilla || 1;
    G.generando = false; G.salidas = []; G.bonoPend = {}; G.rutaSig = 0; G.pendientes = {};
    G.enemigos = []; G.efectos = []; G.proyectiles = []; G.enlaces = []; G.minas = [];
    G.pausa = true; G.tipoSel = null; G.puntoSel = null; G.torreSel = null; G.moviendo = null; G.t = 0;
    G.torres = [];
    for (const q of p.torres) {
      if (!D.torres[q.tipo]) continue;
      const t = { tipo: q.tipo, x: q.x, y: q.y, niv: q.niv || {}, nivel: 0, invertido: q.invertido, prioridad: q.prioridad || 'primero', enfria: 0, ang: -Math.PI / 2, tCong: 0, sin: [] };
      calcular(t);
      G.torres.push(t);
    }
    for (const m of p.minas || []) {
      const t = G.torres[m.i];
      if (t) G.minas.push({ x: m.x, y: m.y, torre: t, dano: m.dano, radio: m.radio, aturde: m.aturde || 0, t0: 0 });
    }
    recalcularSinergias();
    G.enCuenta = true; G.cuenta = OL('esperaSeg');
    G.guardado.mapa = mapaId; G.guardado.modo = modo;
    limpiarFlotantes();
    refrescarTodo();
    aviso('Partida recuperada: oleada ' + G.oleada + '. Toca ▶ para seguir');
  }

  function guardar() {
    if (PRUEBA) return;
    try { localStorage.setItem(CLAVE, JSON.stringify(G.guardado)); } catch (e) { /* sin almacenamiento: se juega igual */ }
  }

  // ───────────────────────── 2. ESTADO ─────────────────────────
  const G = {
    fase: 'menu',            // menu | jugando | victoria | derrota
    creditos: 0, vidas: 0,
    oleada: 0,               // oleadas lanzadas hasta ahora
    generando: false,        // todavía están saliendo enemigos de la oleada actual
    cola: [], tOleada: 0,
    cuenta: 0, enCuenta: false,
    pendientes: {},          // enemigos que faltan por resolver en cada oleada
    torres: [], enemigos: [], efectos: [], proyectiles: [], minas: [],
    vel: 1, pausa: false,
    tipoSel: null, puntoSel: null, torreSel: null, moviendo: null,
    bajas: 0, t: 0,
    est: estNueva(),
    guardado: cargarGuardado()
  };
  // Estadísticas de la partida en curso (se muestran al terminar y se guardan con la partida)
  function estNueva() {
    return { seg: 0, limpias: 0, ganado: 0, gConstruir: 0, gMejoras: 0, gMover: 0, gFusion: 0, vendido: 0,
      construidas: 0, mejoras: 0, fusiones: 0, primeraFusion: 0, berserks: 0, primerBerserk: 0, combos: 0,
      adelantos: 0, maxEnJuego: 0, vidasPerdidas: 0, jefes: 0, dano: {}, bajasTipo: {} };
  }

  function nuevaPartida() {
    borrarPartida();
    G.fase = 'jugando';
    G.creditos = PRUEBA ? AJ.creditos : D.inicio.creditos;
    G.vidas = D.inicio.vidas;
    G.oleada = 0; G.generando = false; G.salidas = []; G.bonoPend = {}; G.rutaSig = 0;
    G.cuenta = 0; G.enCuenta = false; G.pendientes = {};
    G.torres = []; G.enemigos = []; G.efectos = []; G.proyectiles = []; G.enlaces = []; G.minas = [];
    G.pausa = false; G.tipoSel = null; G.puntoSel = null; G.torreSel = null; G.moviendo = null;
    G.bajas = 0; G.t = 0; G.vistos = {}; G.avisoCombo = false; G.semilla = 1 + Math.floor(Math.random() * 2147483646); colaImp = []; impHasta = 0;
    G.est = estNueva();
    G.guardado.partidas++;
    guardar();
    limpiarFlotantes();
    refrescarTodo();
    if (RUTAS.length > 1) aviso('Atención: los enemigos llegan por ' + RUTAS.length + ' entradas');
  }

  // ───────────────────────── 3. REGLAS ─────────────────────────
  const NO_STAT = { atributos: 1, nombre: 1, corto: 1, costo: 1, desc: 1, nota: 1, combo: 1, receta: 1 };

  // Valores de una torre: base + los niveles comprados de cada atributo. niv = { atributo: nivel }
  function statsDe(tipo, niv) {
    const def = D.torres[tipo], s = {};
    for (const k in def) if (!NO_STAT[k]) s[k] = def[k];
    for (const id in def.atributos) {
      const n = (niv && niv[id]) || 0;
      for (let i = 0; i < n; i++) {
        const m = def.atributos[id].niveles[i];
        for (const k in m) if (!NO_STAT[k]) s[k] = m[k];
      }
    }
    return s;
  }
  // Valores finales: atributos + bonos permanentes de los combos que tiene la torre
  function statsTorre(tipo, niv, sin) {
    const s = statsDe(tipo, niv);
    for (const id of sin || []) {
      const sg = D.sinergias.find(x => x.id === id);
      if (sg.bono && sg.para === tipo && s[sg.bono.stat] != null) s[sg.bono.stat] = Math.round(s[sg.bono.stat] * sg.bono.mult * 1000) / 1000;
    }
    return s;
  }
  function calcular(t) {
    t.s = statsTorre(t.tipo, t.niv, t.sin);
    t.nivel = 0;
    for (const id in t.niv) t.nivel += t.niv[id];   // total de mejoras compradas (sube el daño de los combos)
    // Modo berserk: todas las mejoras compradas
    t.berserk = !!D.torres[t.tipo].berserk && t.nivel >= maxMejoras(t.tipo);
    if (t.bCarga == null) t.bCarga = 0;
  }

  // ── Colocación libre: las torres van en cualquier punto del campo ──
  const COLOC = D.colocacion, MEDIA = COLOC.tamTorre / 2;
  // Torre que está bajo el punto (x, y), si hay alguna
  function torreEn(x, y) {
    let mejor = null, md = Infinity;
    for (const t of G.torres) {
      const dx = Math.abs(x - t.x), dy = Math.abs(y - t.y);
      if (dx <= MEDIA + 2 && dy <= MEDIA + 2 && dx + dy < md) { md = dx + dy; mejor = t; }
    }
    return mejor;
  }
  // ¿Cabe una torre con centro en (x, y)? No puede salirse del campo, pisar el camino, la base ni otra torre
  // La base va en el borde derecho, salvo que el camino termine dentro del mapa (espiral): ahí es un búnker redondo
  const RADIO_BASE = 26;
  const baseCentral = () => { const f = PUNTOS[PUNTOS.length - 1]; return f.x < W - C && f.x > C && f.y > C && f.y < H - C; };
  // Escombros alrededor de los cruces ("vetoCruce" en datos.js = radio en px): ahí no se construye
  let vetoCache = null;
  function crucesVetados() {
    if (!MAPA.vetoCruce) return [];
    if (!vetoCache || vetoCache.id !== mapaId) vetoCache = { id: mapaId, p: celdasCruce().map(([c, f]) => ({ x: c * C + C / 2, y: f * C + C / 2 })) };
    return vetoCache.p;
  }
  function puedeConstruir(x, y) {
    if (x < MEDIA || y < MEDIA || x > W - MEDIA || y > H - MEDIA) return false;
    for (const q of crucesVetados()) if (Math.hypot(x - q.x, y - q.y) < MAPA.vetoCruce) return false;
    for (const t of TODOS) if (distSegmento(x, y, t.a.x, t.a.y, t.b.x, t.b.y) < COLOC.claroCamino) return false;
    const fin = PUNTOS[PUNTOS.length - 1];
    if (baseCentral()) { if (Math.hypot(x - fin.x, y - fin.y) < RADIO_BASE + MEDIA) return false; }
    else if (x > W - 24 - MEDIA && Math.abs(y - fin.y) < 24 + MEDIA) return false;
    for (const t of G.torres) if (t !== G.moviendo && Math.abs(x - t.x) < COLOC.tamTorre && Math.abs(y - t.y) < COLOC.tamTorre) return false;
    return true;
  }
  // Al mover, la propia torre no estorba
  function ajustarMover(x, y) { return ajustar(x, y); }
  // Si el punto tocado no sirve, busca el lugar válido más cercano (hasta 30 px)
  function ajustar(x, y) {
    x = Math.max(MEDIA, Math.min(W - MEDIA, x)); y = Math.max(MEDIA, Math.min(H - MEDIA, y));
    if (puedeConstruir(x, y)) return { x, y, ok: true };
    for (let r = 2; r <= 30; r += 2) {
      for (let i = 0; i < 24; i++) {
        const a = i * Math.PI / 12, nx = x + Math.cos(a) * r, ny = y + Math.sin(a) * r;
        if (puedeConstruir(nx, ny)) return { x: nx, y: ny, ok: true };
      }
    }
    return { x, y, ok: false };
  }
  // Dos torres forman combo si sus centros están a distCombo px o menos
  const contiguas = (a, b) => a !== b && Math.hypot(a.x - b.x, a.y - b.y) <= COLOC.distCombo;
  function sinergiaDe(tipoA, tipoB) {
    return D.sinergias.filter(sg =>
      (sg.entre[0] === tipoA && sg.entre[1] === tipoB) || (sg.entre[0] === tipoB && sg.entre[1] === tipoA));
  }

  // Arma los enlaces entre torres contiguas. Cada enlace tiene su combo y su barra de carga (0 a 1).
  function recalcularSinergias() {
    const previas = {};
    for (const en of G.enlaces || []) previas[en.clave] = en.carga;
    for (const t of G.torres) { t.sin = []; t.nEnl = 0; }
    G.enlaces = [];
    for (let i = 0; i < G.torres.length; i++) {
      for (let j = i + 1; j < G.torres.length; j++) {
        const a = G.torres[i], b = G.torres[j];
        if (!contiguas(a, b)) continue;
        for (const sg of sinergiaDe(a.tipo, b.tipo)) {
          for (const t of [a, b]) {
            if (t.tipo === sg.para && !t.sin.includes(sg.id)) t.sin.push(sg.id);
          }
          const clave = a.x + ',' + a.y + '|' + b.x + ',' + b.y + '|' + sg.id;
          G.enlaces.push({ a, b, torres: [a, b], sg, clave, carga: previas[clave] || 0, tDisparo: -9 });
          a.nEnl++; b.nEnl++;
        }
      }
    }
    // Tríos: tres torres pegadas entre sí (en triángulo) cuyos tipos son la receta de una torre combo
    const n = G.torres.length;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const a = G.torres[i], b = G.torres[j];
      if (!contiguas(a, b)) continue;
      for (let k = j + 1; k < n; k++) {
        const c = G.torres[k];
        if (!contiguas(a, c) || !contiguas(b, c)) continue;
        for (const sg of trioDe(a.tipo, b.tipo, c.tipo)) {
          const clave = [a, b, c].map(t => t.x + ',' + t.y).join('|') + '|' + sg.id;
          G.enlaces.push({ a, b, torres: [a, b, c], trio: true, sg, clave, carga: previas[clave] || 0, tDisparo: -9 });
        }
      }
    }
    for (const t of G.torres) calcular(t);   // los bonos dependen de las vecinas
    // Primer combo de la partida: aviso largo que explica qué es
    const nuevo = G.enlaces.find(en => !en.trio && !(en.clave in previas));
    if (nuevo && !G.avisoCombo && G.fase === 'jugando') {
      G.avisoCombo = true;
      aviso('¡Combo ' + nuevo.sg.nombre + '! Dos torres pegadas que combinan cargan juntas un ataque especial, sin necesitar mejoras.', true);
    }
  }
  // Fusiones cuya receta es este trío de tipos (sin importar el orden)
  const firma = tipos => tipos.slice().sort().join('+');
  function trioDe(ta, tb, tc) {
    const f = firma([ta, tb, tc]);
    return (D.fusiones || []).filter(sg => firma(sg.entre) === f);
  }
  // Una torre combo está desbloqueada si ya se fusionó alguna vez (o si datos.js abre todo para pruebas)
  const desbloqueada = tipo => !!(D.desbloquearTodo || PRUEBA || (G.guardado.desbloqueadas || {})[tipo]);
  // El trío está listo para fusionar cuando las tres torres tienen todas sus mejoras
  const listoFusion = en => en.torres.every(t => t.nivel >= maxMejoras(t.tipo));
  function fusionar(en) {
    const f = en.sg, def = D.torres[f.torre];
    if (!en.trio || !listoFusion(en) || G.creditos < def.costo || en.torres.some(t => !G.torres.includes(t))) return false;
    G.creditos -= def.costo;
    G.est.gFusion += def.costo; G.est.fusiones++;
    if (!G.est.primeraFusion) G.est.primeraFusion = Math.max(1, G.oleada);
    SON.sfx('fusion');
    const x = Math.round(en.torres.reduce((s, t) => s + t.x, 0) / 3), y = Math.round(en.torres.reduce((s, t) => s + t.y, 0) / 3);
    for (const t of en.torres) {
      G.torres.splice(G.torres.indexOf(t), 1);
      G.minas = G.minas.filter(m => m.torre !== t);
    }
    const nueva = { tipo: f.torre, x, y, niv: {}, nivel: 0, invertido: def.costo, prioridad: 'primero', enfria: 0, ang: -Math.PI / 2, tCong: 0, sin: [] };
    calcular(nueva);
    G.torres.push(nueva);
    recalcularSinergias();
    G.torreSel = nueva;
    G.efectos.push({ k: 'estallido', x, y, r: 46, t: 0, dur: 0.8, color: 0xff7ad9 });
    cartel(x, y - 28, def.nombre, '#ffe0f6', '#5a0d48');
    if (!(G.guardado.desbloqueadas || {})[f.torre]) {
      G.guardado.desbloqueadas = G.guardado.desbloqueadas || {};
      G.guardado.desbloqueadas[f.torre] = true;
      guardar();
      aviso(def.nombre + ' desbloqueada: en las próximas partidas puedes construirla directo (★)');
      armarBotonesTorre();
    }
    return true;
  }

  // Qué combos se activarían si se construye "tipo" en el punto (x, y)
  function sinergiasPrevistas(tipo, x, y) {
    const nombres = new Set();
    for (const t of G.torres) {
      if (t === G.moviendo || !contiguas({ x, y }, t)) continue;
      for (const sg of sinergiaDe(tipo, t.tipo)) nombres.add(sg.nombre + ' (' + sg.combo.texto + ')');
      for (const u of G.torres) {
        if (u === t || u === G.moviendo || !contiguas({ x, y }, u) || !contiguas(t, u)) continue;
        for (const sg of trioDe(tipo, t.tipo, u.tipo)) nombres.add('trío para fusionar en ' + sg.nombre);
      }
    }
    return [...nombres];
  }

  function construir(tipo, x, y) {
    const def = D.torres[tipo];
    x = Math.round(x); y = Math.round(y);
    if (!def || !puedeConstruir(x, y) || G.creditos < def.costo) return null;
    if (def.combo && !desbloqueada(tipo)) return null;
    G.creditos -= def.costo;
    G.est.gConstruir += def.costo; G.est.construidas++;
    SON.sfx('construir');
    const t = {
      tipo, x, y,
      niv: {}, nivel: 0, invertido: def.costo, prioridad: 'primero',
      enfria: 0, ang: -Math.PI / 2, tCong: 0, sin: []
    };
    calcular(t);
    t.tNace = G.t;   // v0.33: anillo de aparición al construir
    G.torres.push(t);
    recalcularSinergias();
    const nuevos = G.enlaces.filter(en => en.torres.includes(t) && !en.trio);
    const trios = G.enlaces.filter(en => en.torres.includes(t) && en.trio);
    if (trios.length) aviso('Trío armado: mejora las tres al máximo para fusionarlas en ' + trios[0].sg.nombre);
    else if (nuevos.length) aviso('Combo activo: ' + [...new Set(nuevos.map(en => en.sg.nombre))].join(' + '));
    return t;
  }

  // Cada atributo (daño, cadencia, alcance...) se mejora por separado
  function mejoraSiguiente(t, id) {
    const at = D.torres[t.tipo].atributos[id];
    return (at && at.niveles[t.niv[id] || 0]) || null;
  }
  function mejorar(t, id) {
    const m = mejoraSiguiente(t, id);
    if (!m || G.creditos < m.costo) return false;
    G.creditos -= m.costo;
    G.est.gMejoras += m.costo; G.est.mejoras++;
    SON.sfx('mejorar');
    t.invertido += m.costo;
    t.niv[id] = (t.niv[id] || 0) + 1;
    const antes = t.berserk;
    calcular(t);
    for (const en of G.enlaces) {
      if (en.trio && en.torres.includes(t) && listoFusion(en)) { aviso('¡Fusión disponible: ' + en.sg.nombre + '! Toca una de las tres torres'); break; }
    }
    if (t.berserk && !antes && !G.est.primerBerserk) G.est.primerBerserk = Math.max(1, G.oleada);
    if (t.berserk && !antes) { t.bCarga = 0; t.tBerserk = G.t; aviso('¡Modo berserk! ' + D.torres[t.tipo].nombre + ': ' + D.torres[t.tipo].berserk.nombre); }
    return true;
  }
  function maxMejoras(tipo) {
    let n = 0;
    for (const id in D.torres[tipo].atributos) n += D.torres[tipo].atributos[id].niveles.length;
    return n;
  }

  const valorVenta = t => Math.floor(t.invertido * D.venta);
  function vender(t) {
    const i = G.torres.indexOf(t);
    if (i < 0) return false;
    G.creditos += valorVenta(t);
    G.est.vendido += valorVenta(t);
    SON.sfx('vender');
    G.torres.splice(i, 1);
    G.minas = G.minas.filter(m => m.torre !== t);   // sus minas se retiran con ella
    if (G.torreSel === t) G.torreSel = null;
    recalcularSinergias();
    return true;
  }

  // Mover una torre: cuesta mover.factor de lo invertido en ella. Mantiene mejoras; sus combos se recalculan.
  const precioMover = t => Math.ceil(t.invertido * D.mover.factor);
  function moverTorre(t, x, y) {
    x = Math.round(x); y = Math.round(y);
    const p = precioMover(t);
    if (!G.torres.includes(t) || G.creditos < p) return false;
    G.moviendo = t;   // para que puedeConstruir no choque con la propia torre
    const ok = puedeConstruir(x, y);
    G.moviendo = null;
    if (!ok) return false;
    G.creditos -= p;
    G.est.gMover += p;
    SON.sfx('construir');
    t.x = x; t.y = y; t.pm = null;   // la minadora vuelve a calcular dónde sembrar
    recalcularSinergias();
    aviso(D.torres[t.tipo].nombre + ' movida · −' + cr(p) + 'cr');
    return true;
  }

  function cambiarPrioridad(t) {
    const ks = Object.keys(D.prioridades);
    t.prioridad = ks[(ks.indexOf(t.prioridad) + 1) % ks.length];
  }

  // Oleadas
  // Oleadas en juego: las que todavía tienen enemigos por salir o vivos
  const enJuego = () => Object.keys(G.pendientes).filter(k => G.pendientes[k] > 0).length;
  // Bono por adelantar. Sin oleadas en juego: segundos de cuenta regresiva ahorrados (se paga al llamar).
  // Con k oleadas en juego: k × bonoPorEnJuego, que se paga al limpiar la oleada llamada.
  function bonoAdelanto() {
    if (G.oleada === 0) return 0;
    const k = enJuego();
    return Math.round(k ? k * OL('bonoPorEnJuego') : Math.ceil(G.cuenta) * OL('bonoAdelantoPorSeg'));
  }
  function puedeIniciar() {
    return G.fase === 'jugando' && G.oleada < TOTAL_OLEADAS && enJuego() < D.oleada.maxEnJuego;
  }
  // Enemigos de la oleada n. Las primeras vienen escritas en datos.js; las demás se generan con una
  // pauta fija que crece con el número de oleada (bloque "generador" de datos.js).
  // Resumen de una oleada para el panel ("20 Androide · 12 Tanque autónomo · 1 Coloso"), guardado por número de oleada
  let resumenCache = { n: -1, mapa: null, txt: '' };
  function resumenOleada(n) {
    if (resumenCache.n === n && resumenCache.mapa === MAPA) return resumenCache.txt;
    const cuenta = {};
    try { for (const q of gruposDe(n)) cuenta[q.tipo] = (cuenta[q.tipo] || 0) + (q.n || 1); } catch (e) { /* nada */ }
    const txt = Object.keys(cuenta).sort((a, b) => (D.enemigos[b].jefe ? 1 : 0) - (D.enemigos[a].jefe ? 1 : 0) || cuenta[b] - cuenta[a])
      .map(k => cuenta[k] + ' ' + D.enemigos[k].nombre).join(' · ');
    resumenCache = { n, mapa: MAPA, txt };
    return txt;
  }
  function gruposDe(n) {
    const lista = MAPA.oleadas[n - 1];
    const final = modo !== 'infinito' && n === TOTAL_OLEADAS;
    const base = lista && (!final || lista.some(q => q.tipo === 'jefeFinal')) ? lista : generarOleada(n, final);
    return conEspeciales(conJefes(base, n), n);
  }
  // Jefes del escenario ("jefes" en datos.js): Colosos en cantidad variable en las oleadas de jefe y un
  // subjefe (Coloso con menos vida) a mitad de cada decena. La oleada final no cambia.
  // Antes de la oleada del Titán: aviso con su vida para que nadie llegue desprevenido
  function vidaEnemigo(tipo, n) {
    const def = D.enemigos[tipo];
    let escala = MAPA.escalaVida != null ? MAPA.escalaVida : D.oleada.escalaVida;
    if (tipo === 'jefeFinal' && MAPA.escalaJefeFinal != null) escala = MAPA.escalaJefeFinal;
    return def.vida * (1 + escala * (n - 1)) * multVida(n);
  }
  function avisoTitan() {
    const n = G.oleada + 1;
    if (modo !== 'campana' || !gruposDe(n).some(q => q.tipo === 'jefeFinal') || (G.vistos || {}).titan) return;
    G.vistos.titan = true;
    aviso('Se acerca el Titán: ' + cr(Math.round(vidaEnemigo('jefeFinal', n))) + ' de vida; si llega a la base te deja con 1 vida. Gasta tus créditos: mejoras de daño y torres de un solo objetivo (láser, rayo).', true);
  }
  function conJefes(grupos, n) {
    const j = MAPA.jefes;
    if (!j || grupos.some(q => q.tipo === 'jefeFinal')) return grupos;
    if (grupos.some(q => q.tipo === 'jefe')) {
      const [a, b] = j.colosos, k = n < 20 ? 1 : a + Math.floor(azarOleada(n, 1) * (b - a + 1));   // la oleada 10 trae uno solo
      return grupos.map(q => q.tipo === 'jefe' ? Object.assign({}, q, { n: Math.max(q.n, k), cada: Math.max(q.cada || 1, 5) }) : q);
    }
    if (j.subjefe && n % 10 === 5) return grupos.concat([{ tipo: 'jefe', n: 1, cada: 1, desde: 5, mult: n < 10 ? j.subjefe / 2 : j.subjefe, quita: n < 10 ? j.quitaPrimero : undefined }]);   // en la 5, con la mitad
    return grupos;
  }
  // Atacantes especiales del escenario: se suman a la oleada desde "desde", cada "cada" oleadas
  function conEspeciales(grupos, n) {
    const extra = [];
    (MAPA.especiales || []).forEach((q, i) => {
      if (n < q.desde || (n - q.desde) % q.cada) return;
      extra.push({ tipo: q.tipo, n: q.n + Math.floor((n - q.desde) / (q.mas || 1e9)), cada: 3.5, desde: 4 + i * 2.5 });
    });
    return extra.length ? grupos.concat(extra) : grupos;
  }
  function generarOleada(n, final) {
    const gen = D.generador, tipos = MAPA.enemigosGenerados || ['soldado', 'blindado'];
    const hay = t => tipos.includes(t);
    const g = Math.max(0.4, 1 + gen.crecimiento * (n - gen.base));   // cuánto más numerosa que la oleada "base"
    const R = x => Math.max(1, Math.round(x * g)), raiz = Math.sqrt(g);
    const rapido = hay('corredor') ? 'corredor' : 'soldado';
    const out = [];
    if (n % gen.jefeCada === 0) {
      // Oleada de jefe: escolta y uno o más jefes (en infinito se suma un jefe cada jefeExtraCada oleadas)
      const cuantos = final ? 1 : 1 + Math.max(0, Math.floor((n - gen.base) / gen.jefeExtraCada));
      out.push({ tipo: 'soldado', n: R(20), cada: 0.45, desde: 0 }, { tipo: 'blindado', n: R(12), cada: 1.2, desde: 3 },
        { tipo: final ? 'jefeFinal' : 'jefe', n: cuantos, cada: 6, desde: 8 });
      if (hay('corredor')) out.push({ tipo: 'corredor', n: R(12), cada: 0.4, desde: 11 });
      if (hay('dron')) out.push({ tipo: 'dron', n: R(12), cada: 0.5, desde: 12 });
      return out;
    }
    switch (n % 5) {
      case 1:   // enjambre de soldados
        out.push({ tipo: 'soldado', n: R(30), cada: Math.max(0.2, 0.34 / raiz), desde: 0 });
        if (hay('dron')) out.push({ tipo: 'dron', n: R(10), cada: 0.6, desde: 3 });
        break;
      case 2:   // columna blindada con apoyo
        out.push({ tipo: 'blindado', n: R(16), cada: Math.max(0.55, 1.1 / raiz), desde: 0 }, { tipo: rapido, n: R(14), cada: 0.45, desde: 3 });
        break;
      case 3:   // ataque rápido
        out.push({ tipo: rapido, n: R(22), cada: Math.max(0.2, 0.33 / raiz), desde: 0 });
        out.push(hay('dron') ? { tipo: 'dron', n: R(14), cada: 0.6, desde: 2 } : { tipo: 'blindado', n: R(10), cada: 1.2, desde: 2 });
        break;
      case 4:   // asalto pesado
        out.push({ tipo: 'blindado', n: R(18), cada: Math.max(0.55, 1.0 / raiz), desde: 0 }, { tipo: 'soldado', n: R(22), cada: 0.4, desde: 2 });
        if (hay('dron')) out.push({ tipo: 'dron', n: R(10), cada: 0.7, desde: 6 });
        break;
      default:  // de todo
        out.push({ tipo: 'soldado', n: R(26), cada: 0.35, desde: 0 }, { tipo: 'blindado', n: R(14), cada: 1.1, desde: 2 });
        if (hay('corredor')) out.push({ tipo: 'corredor', n: R(14), cada: 0.4, desde: 5 });
        if (hay('dron')) out.push({ tipo: 'dron', n: R(12), cada: 0.6, desde: 6 });
    }
    // "oleadasParejas" (datos.js): el enjambre de soldados y el ataque rápido eran mucho más livianos que el resto
    // y regalaban créditos; en esos escenarios llevan además una columna blindada
    if (MAPA.oleadasParejas && (n % 5 === 1 || n % 5 === 3)) out.push({ tipo: 'blindado', n: R(10), cada: Math.max(0.6, 1.2 / raiz), desde: 4 });
    return out;
  }
  // Multiplicador extra de vida: refuerzo desde cierta oleada y, en modo infinito, crecimiento acumulado
  function multVida(n) {
    const r = D.oleada.refuerzo, inf = D.infinito;
    let m = (1 + (MAPA.vidaExtra || 0)) * multPrueba('vida');   // dificultad extra fija del escenario (0.10 = +10% de vida)
    if (r && n >= r.desde) {
      // curva cuadrática: "extra" en la oleada "desde" y "extraEn" en la oleada "hasta"; después sigue creciendo
      const c = r.hasta > r.desde ? ((r.extraEn || r.extra) - r.extra) / ((r.hasta - r.desde) * (r.hasta - r.desde)) : 0;
      m *= 1 + r.extra + c * (n - r.desde) * (n - r.desde);
    }
    // Refuerzo propio del escenario: crece en curva desde 0 en la oleada "desde" hasta "extraEn" en la oleada "hasta"
    const rm = MAPA.refuerzo;
    if (rm && n > rm.desde) { const k = Math.min(n, rm.hasta) - rm.desde, L = rm.hasta - rm.desde; m *= 1 + rm.extraEn * (k * k) / (L * L) + (n > rm.hasta ? rm.extraEn * 2 * (n - rm.hasta) / L : 0); }
    if (modo === 'infinito' && inf && n > inf.desde) m *= Math.pow(1 + inf.extraPorOleada, n - inf.desde);
    return m;
  }
  const oleadaConJefe = n => gruposDe(n).some(g => D.enemigos[g.tipo].jefe);
  function iniciarOleada(conBono) {
    if (!puedeIniciar()) return false;
    let pendiente = 0;
    if (conBono) {
      if (enJuego()) { pendiente = bonoAdelanto(); G.est.adelantos++; }   // se cobra al limpiar esta oleada
      else { const b = bonoAdelanto(); G.creditos += b; G.est.ganado += b; G.est.gAdel = (G.est.gAdel || 0) + b; }
    }
    G.oleada++;
    if (pendiente) G.bonoPend[G.oleada] = pendiente;
    const grupos = gruposDe(G.oleada);
    const cola = [];
    let fin = 0;
    for (const g of grupos) {
      const t0 = g.desde != null ? g.desde : (fin > 0 ? fin + 1 : 0);
      for (let i = 0; i < g.n; i++) {
        const d = D.enemigos[g.tipo], el = MAPA.elites && D.elite && !d.jefe && !d.especial && G.oleada >= D.elite.desde
          && azarOleada(G.oleada * 1000 + cola.length, 2) < MAPA.elites;
        cola.push({ t: t0 + i * g.cada, tipo: g.tipo, mult: g.mult, elite: el, quita: g.quita });
      }
      fin = Math.max(fin, t0 + (g.n - 1) * g.cada);
    }
    cola.sort((a, b) => a.t - b.t);
    // Cada oleada sale por su cuenta: puede haber varias saliendo a la vez
    G.salidas.push({ oleada: G.oleada, cola, t: 0 });
    G.pendientes[G.oleada] = cola.length;
    G.generando = true;
    G.est.maxEnJuego = Math.max(G.est.maxEnJuego, enJuego());
    G.enCuenta = false; G.cuenta = 0;
    SON.sfx(oleadaConJefe(G.oleada) ? 'jefe' : 'oleada');
    if (oleadaConJefe(G.oleada)) {
      const gj = gruposDe(G.oleada), nj = gj.filter(q => q.tipo === 'jefe').reduce((s2, q) => s2 + q.n, 0);
      aviso(gj.some(q => q.tipo === 'jefeFinal') ? '¡El Titán de TERMINUS se acerca!' : gj.some(q => q.mult) ? '¡Un Coloso menor se acerca!' : nj > 1 ? '¡' + nj + ' Colosos se acercan!' : '¡Un Coloso se acerca!');
    }
    return true;
  }

  // "desde" (opcional): sale en ese punto del camino en vez de la entrada (crías de la Nodriza)
  function crearEnemigo(tipo, oleada, desde, extra) {
    const def = D.enemigos[tipo];
    let escala = MAPA.escalaVida != null ? MAPA.escalaVida : D.oleada.escalaVida;
    if (tipo === 'jefeFinal' && MAPA.escalaJefeFinal != null) escala = MAPA.escalaJefeFinal;   // el Titán puede crecer distinto
    const elite = !!(extra && extra.elite), mg = (extra && extra.mult) || 1;
    const vida = def.vida * (1 + escala * (oleada - 1)) * multVida(oleada) * (desde && desde.mult || 1) * mg * (elite ? D.elite.vida : 1);
    // Con varias entradas, los enemigos se reparten por turno entre ellas
    const ruta = desde ? desde.ruta : RUTAS.length > 1 ? (G.rutaSig++ % RUTAS.length) : 0;
    const e = { tipo, def, oleada, vida, vidaMax: vida, dist: desde ? desde.dist : 0, ruta, x: 0, y: 0, lento: 0, fragil: 0, congelado: 0, aturdido: 0, vivo: true,
      tEsp: Math.random() * 1.5, oculto: false, termico: 0, elite, pm: mg * (elite ? D.elite.premio : 1), quita: extra && extra.quita,
      lado: def.jefe ? 0 : (Math.random() * 2 - 1) * ANCHO_CAMINO * 0.24 };   // v0.36: carril propio dentro del camino, para que no se apilen
    if (elite && !(G.vistos || (G.vistos = {})).elite) {
      G.vistos.elite = true;
      aviso('¡Enemigo élite! El borde dorado indica ' + D.elite.vida + ' veces más vida y ' + D.elite.premio + ' veces el premio.', true);
    }
    const p = posDe(e);
    e.x = p.x; e.y = p.y;
    G.enemigos.push(e);
    if (def.especial && !desde && !(G.vistos || (G.vistos = {}))[tipo]) {
      G.vistos[tipo] = true;
      aviso('¡' + def.nombre + '! ' + def.aviso, true);
      SON.sfx('jefe', 0.6);
    }
    return e;
  }
  // Nodriza destruida: suelta sus crías repartidas un poco hacia atrás en el camino
  function soltarCrias(e) {
    const c = e.def.cria;
    G.pendientes[e.oleada] = (G.pendientes[e.oleada] || 0) + c.n;
    for (let i = 0; i < c.n; i++) crearEnemigo(c.tipo, e.oleada, { dist: Math.max(0, e.dist - i * 9), ruta: e.ruta, mult: c.vidaCria });
    G.efectos.push({ k: 'pulso', x: e.x, y: e.y, r: 34, t: 0, dur: 0.5, color: 0xff9a3a });
  }

  function resolverEnemigo(e) {
    e.vivo = false;
    if (--G.pendientes[e.oleada] === 0) {
      const extra = G.bonoPend[e.oleada] || 0;
      // El bono por oleada del escenario rige desde la oleada 10; antes, el normal (para no ahogar el comienzo)
      const bono = OL('bonoBase') + D.oleada.bonoPorOleada * Math.min(e.oleada, 10) + OL('bonoPorOleada') * Math.max(0, e.oleada - 10) + extra;
      G.creditos += bono;
      G.est.ganado += bono; G.est.limpias++;
      G.est.gOle = (G.est.gOle || 0) + bono - extra; G.est.gAdel = (G.est.gAdel || 0) + extra;
      SON.sfx('limpia');
      delete G.bonoPend[e.oleada];
      aviso('Oleada ' + e.oleada + ' superada · +' + bono + 'cr' + (extra ? ' (incluye ' + extra + ' por adelantar)' : ''));
      guardar();
    }
  }

  function aplicarDano(e, d, fuente) {
    if (!e.vivo) return;
    if (VFX) e.tGolpe = G.t;   // destello al recibir daño (prueba visual)
    const ef = Math.min(d, Math.max(0, e.vida));   // daño útil (sin contar el sobrante al matar)
    G.est.dano[fuente || 'otro'] = (G.est.dano[fuente || 'otro'] || 0) + ef;
    e.vida -= d;
    if (e.vida > 0 && (e.tipo === 'blindado' || e.tipo === 'jefe') && (fuente === 'ametralladora' || fuente === 'rotativo')) SON.sfx('metal', 1, e.x);   // bala contra blindaje
    if (e.vida <= 0) {
      const premio = premioDe(e);
      G.creditos += premio;
      G.est.ganado += premio; G.est.gEne = (G.est.gEne || 0) + premio;
      G.est.bajasTipo[e.tipo] = (G.est.bajasTipo[e.tipo] || 0) + 1;
      if (e.def.jefe) G.est.jefes++;
      G.bajas++;
      G.guardado.bajasTotales++;
      // v0.35: sonido de muerte según el tipo
      const sm = e.def.jefe ? 'grande' : e.tipo === 'dron' ? 'dronCae' : e.tipo === 'corredor' ? 'muerteRapida' : e.tipo === 'saboteador' ? 'chispazo'
        : e.tipo === 'blindado' || e.tipo === 'calefactor' || e.tipo === 'nodriza' ? 'explosion' : 'muerte';
      SON.sfx(sm, sm === 'explosion' || sm === 'grande' ? 0.6 : 1, e.x);
      if (e.def.jefe) { G.efectos.push({ k: 'explosion', x: e.x, y: e.y, t: 0, dur: 0.9, e: 3, jefe: true, muere: e.tipo, ang: e.va }); aviso('¡' + e.def.nombre + ' destruido! +' + premio + 'cr'); }
      else G.efectos.push(e.tipo === 'blindado' || e.tipo === 'dron' ? { k: 'explosion', x: e.x, y: e.y, t: 0, dur: 0.4, muere: e.tipo, ang: e.va } : { k: 'polvo', x: e.x, y: e.y, t: 0, dur: 0.3, muere: e.tipo, ang: e.va });
      flotar(e.x, e.y - 10, '+' + premio, premio);
      if (e.def.cria) soltarCrias(e);
      resolverEnemigo(e);
    }
  }

  // Multiplicador contra enemigos ralentizados o congelados que dan algunos combos (el mayor que tenga la torre)
  function bonoALentos(t) {
    let m = 1;
    for (const id of t.sin) {
      const sg = D.sinergias.find(x => x.id === id);
      if (sg.danoALentos && sg.para === t.tipo && sg.danoALentos > m) m = sg.danoALentos;
    }
    return m;
  }

  // Daño de un disparo normal: aplica resistencias, fragilidad y el bono contra enemigos frenados
  function danar(e, dano, t) {
    const s = t.s;
    let m = e.def.resist[s.tipoDano];
    if (m == null) m = 1;
    if (s.perforante && m < 1) m = 1;
    let d = dano * m * (1 + e.fragil);
    if (e.lento > 0 || e.congelado > 0) d *= bonoALentos(t);
    aplicarDano(e, d, t.tipo);
  }

  // ── Combos ──
  const trabajando = t => !!t.activa && !(t.apagada > 0);   // la torre tiene enemigos a tiro (y no está apagada)
  function distSegmento(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1, dy = y2 - y1;
    const k = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - x1 - dx * k, py - y1 - dy * k);
  }

  // Ataque especial de un enlace con la carga llena. Devuelve false si no había a quién atacar
  // (en ese caso la carga se conserva). Los combos ignoran las resistencias del enemigo.
  // Hay tres formas, según combo.tipo en datos.js: 'area', 'linea' y 'onda'.
  const CARTEL = { hielo: ['#e8fbff', '#0d3b55'], plasma: ['#f0e2ff', '#3a1f6b'], fuego: ['#fff3a0', '#5a3200'], rayo: ['#fffbd0', '#3d3a05'], laser: ['#ffe2e2', '#5a0d0d'] };
  const COLOR_COMBO = { hielo: 0x9fe8ff, plasma: 0xb98bff, fuego: 0xffd23f, rayo: 0xfff07a, laser: 0xff5050 };
  // Rayo: desde el primer objetivo salta al enemigo más cercano aún no tocado, hasta "saltos" veces
  function cadena(primero, saltos, radio, aire) {
    const out = [primero];
    let ult = primero;
    for (let i = 0; i < Math.round(saltos); i++) {
      let mejor = null, md = radio;
      for (const e of G.enemigos) {
        if (!apuntable(e) || out.includes(e) || (e.def.aereo && !aire)) continue;
        const d = Math.hypot(e.x - ult.x, e.y - ult.y);
        if (d <= md) { md = d; mejor = e; }
      }
      if (!mejor) break;
      out.push(mejor); ult = mejor;
    }
    return out;
  }
  function efectoCadena(x, y, lista, color) {
    for (const e of lista) {
      G.efectos.push({ k: 'chispa', x1: x, y1: y, x2: e.x, y2: e.y, t: 0, dur: 0.22, color, s: Math.random() * 1000 });
      x = e.x; y = e.y;
    }
  }

  // Minas: puntos del camino dentro del alcance de la torre (se guardan mientras no cambie el alcance)
  function puntosMinas(t) {
    if (t.pm && t.pmA === t.s.alcance) return t.pm;
    const r2 = t.s.alcance * t.s.alcance, out = [];
    for (let ri = 0; ri < RUTAS.length; ri++) {
      for (let d = 0; d <= RUTAS[ri].largo; d += 6) {
        const p = posEn(d, ri), dx = p.x - t.x, dy = p.y - t.y;
        if (dx * dx + dy * dy <= r2 && p.x >= 4 && p.x <= W - 4 && p.y >= 4 && p.y <= H - 4) out.push(p);
      }
    }
    t.pm = out; t.pmA = t.s.alcance;
    return out;
  }
  // Siembra hasta n minas de la torre t. "extra" (combos y berserk) permite pasar del máximo, hasta el doble.
  function sembrar(t, n, dano, extra) {
    const pts = puntosMinas(t);
    if (!pts.length) return 0;
    const mias = G.minas.filter(m => m.torre === t);
    const tope = Math.floor(t.s.maxMinas) * (extra ? 2 : 1);
    let k = 0;
    for (; k < n && mias.length < tope; k++) {
      // De varios puntos al azar, el más alejado de las minas que ya hay: así quedan repartidas
      let mejor = null, md = -1;
      for (let i = 0; i < 6; i++) {
        const p = pts[Math.floor(Math.random() * pts.length)];
        let dmin = 1e9;
        for (const m of mias) dmin = Math.min(dmin, Math.hypot(m.x - p.x, m.y - p.y));
        if (dmin > md) { md = dmin; mejor = p; }
      }
      const m = { x: mejor.x + (Math.random() - 0.5) * 8, y: mejor.y + (Math.random() - 0.5) * 8, torre: t, dano, radio: t.s.radio, aturde: t.s.aturde || 0, t0: G.t };
      G.minas.push(m); mias.push(m);
    }
    return k;
  }

  function lanzarCombo(en) {
    const { a, b, sg } = en, c = sg.combo, ts = en.torres;
    const fuerza = c.dano + c.danoPorMejora * ts.reduce((s, t) => s + t.nivel, 0);
    const deTipo = tipo => ts.find(t => t.tipo === tipo);
    const efecto = CARTEL[c.efecto] ? c.efecto : 'fuego', color = COLOR_COMBO[efecto];
    const golpear = e => {
      if (c.congela && !e.def.aereo && !e.def.noCongela) e.congelado = Math.max(e.congelado, c.congela);
      if (c.aturde && !e.def.jefe) e.aturdido = Math.max(e.aturdido, c.aturde);
      aplicarDano(e, fuerza * (1 + e.fragil), 'combo');
    };
    if (c.tipo === 'area') {
      // La torre "desde" dispara una carga que estalla sobre su objetivo y golpea todo lo que esté en el radio
      const tD = deTipo(c.desde);
      const obj = elegirObjetivo(tD);
      if (!obj) return false;
      const ox = obj.x, oy = obj.y;
      for (const e of G.enemigos) if (e.vivo && Math.hypot(e.x - ox, e.y - oy) <= c.radio) golpear(e);
      tD.ang = Math.atan2(oy - tD.y, ox - tD.x); tD.tFuego = G.t;
      G.efectos.push({ k: 'rayo', x1: tD.x, y1: tD.y, x2: ox, y2: oy, t: 0, dur: 0.25, color });
      G.efectos.push(efecto === 'hielo' ? { k: 'hielo', x: ox, y: oy, r: c.radio, t: 0, dur: 0.5 } : { k: 'estallido', x: ox, y: oy, r: c.radio, t: 0, dur: 0.5, color });
      cartel(ox, oy - Math.min(40, c.radio * 0.6), sg.nombre, CARTEL[efecto][0], CARTEL[efecto][1]);
    } else if (c.tipo === 'linea') {
      // Las torres del combo disparan un rayo que atraviesa a todos los enemigos en su línea
      let obj = null;
      for (const t of ts) if (!obj) obj = elegirObjetivo(t);
      if (!obj) return false;
      const ox = obj.x, oy = obj.y, tocados = new Set();
      for (const t of ts) {
        const ang = Math.atan2(oy - t.y, ox - t.x);
        const x2 = t.x + Math.cos(ang) * c.largo, y2 = t.y + Math.sin(ang) * c.largo;
        t.ang = ang; t.tFuego = G.t;
        for (const e of G.enemigos) if (e.vivo && distSegmento(e.x, e.y, t.x, t.y, x2, y2) <= c.ancho) tocados.add(e);
        G.efectos.push({ k: 'rayo', x1: t.x, y1: t.y, x2, y2, t: 0, dur: 0.28, color });
      }
      for (const e of tocados) golpear(e);
      cartel(ox, oy - 22, sg.nombre, CARTEL[efecto][0], CARTEL[efecto][1]);
    } else if (c.tipo === 'cadena') {
      // La torre de rayos lanza una descarga que salta entre enemigos cercanos
      const tD = deTipo(c.desde);
      const obj = elegirObjetivo(tD);
      if (!obj) return false;
      const lista = cadena(obj, c.saltos, c.radioSalto || 70, true);
      for (const e of lista) golpear(e);
      efectoCadena(tD.x, tD.y, lista, color);
      tD.ang = Math.atan2(obj.y - tD.y, obj.x - tD.x); tD.tFuego = G.t;
      cartel(obj.x, obj.y - 22, sg.nombre, CARTEL[efecto][0], CARTEL[efecto][1]);
    } else if (c.tipo === 'minas') {
      // La minadora siembra minas extra con el daño del combo
      const tD = deTipo(c.desde);
      if (!sembrar(tD, c.minas, fuerza, true)) return false;
      tD.tFuego = G.t;
      cartel(tD.x, tD.y - 24, sg.nombre, CARTEL[efecto][0], CARTEL[efecto][1]);
    } else {
      // Onda desde el centro de las torres del combo (solo enemigos en tierra)
      const mx = ts.reduce((s, t) => s + t.x, 0) / ts.length, my = ts.reduce((s, t) => s + t.y, 0) / ts.length;
      const dentro = G.enemigos.filter(e => e.vivo && !e.def.aereo && Math.hypot(e.x - mx, e.y - my) <= c.radio);
      if (!dentro.length) return false;
      for (const e of dentro) golpear(e);
      G.efectos.push(efecto === 'hielo' ? { k: 'hielo', x: mx, y: my, r: c.radio, t: 0, dur: 0.6 } : { k: 'estallido', x: mx, y: my, r: c.radio, t: 0, dur: 0.6, color });
      cartel(mx, my - 26, sg.nombre, CARTEL[efecto][0], CARTEL[efecto][1]);
    }
    return true;
  }

  // Ataque berserk de una torre con todas sus mejoras. Devuelve false si no tiene a quién disparar.
  function lanzarBerserk(t) {
    SON.sfx('berserk');
    const b = D.torres[t.tipo].berserk, s = t.s, r2 = s.alcance * s.alcance;
    const crio = t.tipo === 'crio';
    const aTiro = () => G.enemigos.filter(e => apuntable(e) && !(e.def.aereo && (crio || !s.antiaerea)) && (e.x - t.x) * (e.x - t.x) + (e.y - t.y) * (e.y - t.y) <= r2)
      .sort((p, q) => q.dist / largoDe(q) - p.dist / largoDe(p));
    let objs = aTiro();
    if (!objs.length) return false;
    if (crio) {
      for (const e of objs) {
        if (!e.def.noCongela) e.congelado = Math.max(e.congelado, b.congela);
        aplicarDano(e, b.dano * (1 + e.fragil), t.tipo);
      }
      G.efectos.push({ k: 'hielo', x: t.x, y: t.y, r: s.alcance, t: 0, dur: 0.7 });
    } else if (s.arma === 'bala') {
      for (let i = 0; i < b.balas; i++) {
        objs = objs.filter(e => e.vivo);
        if (!objs.length) break;
        const e = objs[i % objs.length];
        G.efectos.push({ k: 'traza', x1: t.x, y1: t.y, x2: e.x, y2: e.y, t: 0, dur: 0.16, h: false });
        danar(e, s.dano * b.multDano, t);
      }
    } else if (s.arma === 'mina') {
      sembrar(t, b.minas, s.dano * b.multDano, true);
    } else if (s.arma === 'laser') {
      t.bHasta = G.t + b.seg;   // el haz se potencia durante b.seg segundos (ver el disparo del láser)
    } else if (s.arma === 'rayo') {
      for (const e of objs) {
        if (!e.def.jefe) e.aturdido = Math.max(e.aturdido, b.aturde);
        danar(e, s.dano * b.multDano, t);
      }
      for (const e of objs) G.efectos.push({ k: 'chispa', x1: t.x, y1: t.y, x2: e.x, y2: e.y, t: 0, dur: 0.3, color: 0xfff07a, s: Math.random() * 1000 });
    } else if (s.arma === 'plasma') {
      const e = elegirObjetivo(t) || objs[0];
      G.proyectiles.push({ k: 'plasma', x: t.x, y: t.y, tx: e.x, ty: e.y, obj: e, vel: s.velProyectil, dano: s.dano * b.multDano, onda: b.onda, critico: true, torre: t, espera: 0 });
    } else {
      for (let i = 0; i < b.misiles; i++) {
        const e = objs[i % objs.length];
        G.proyectiles.push({ k: 'misil', x: t.x, y: t.y, tx: e.x, ty: e.y, obj: e, vel: s.velProyectil * 1.3, dano: s.dano * b.multDano, radio: s.radio, aturde: s.aturde || 0, torre: t, espera: i * 0.1, lado: i % 2 ? 1 : -1 });
      }
    }
    if (!crio) { t.ang = Math.atan2(objs.length ? objs[0].y - t.y : 0, objs.length ? objs[0].x - t.x : 1); t.tFuego = G.t; }
    cartel(t.x, t.y - 24, b.nombre, '#ffe1d6', '#6b1408');
    return true;
  }

  // Los n enemigos a tiro más cerca de la base, sin contar a "salvo"
  function otrosObjetivos(t, salvo, n) {
    const s = t.s, r2 = s.alcance * s.alcance, out = [];
    for (const e of G.enemigos) {
      if (!apuntable(e) || e === salvo || (e.def.aereo && !s.antiaerea)) continue;
      const dx = e.x - t.x, dy = e.y - t.y;
      if (dx * dx + dy * dy <= r2) out.push(e);
    }
    return out.sort((p, q) => (largoDe(p) - p.dist) - (largoDe(q) - q.dist)).slice(0, n);
  }

  function elegirObjetivo(t) {
    const s = t.s, r2 = s.alcance * s.alcance;
    let mejor = null, mv = -Infinity;
    for (const e of G.enemigos) {
      if (!apuntable(e) || (e.def.aereo && !s.antiaerea)) continue;
      const dx = e.x - t.x, dy = e.y - t.y;
      if (dx * dx + dy * dy > r2) continue;
      let v = 1e4 - (largoDe(e) - e.dist);   // el que está más cerca de la base (sirve con varias entradas)
      if (t.prioridad === 'fuerte') v += e.vida * 1e5;
      else if (t.prioridad === 'rapido') v += e.def.vel * 1e5;
      if (v > mv) { mv = v; mejor = e; }
    }
    return mejor;
  }

  // Atacantes especiales: camuflaje, onda de calor y pulso EMP. Las torres apagadas cuentan su tiempo aquí.
  function habilidades(dt) {
    for (const t of G.torres) if (t.apagada > 0) t.apagada -= dt;
    for (const e of G.enemigos) {
      if (!e.vivo) continue;
      if (e.termico > 0) { e.termico -= dt; e.congelado = 0; }
      const d = e.def;
      if (d.camuflaje) {
        // ciclo: visible "cada" segundos, invisible "dura" segundos (aturdido o congelado no puede camuflarse)
        e.tEsp += dt;
        const ciclo = d.camuflaje.cada + d.camuflaje.dura, k = e.tEsp % ciclo;
        e.oculto = k >= d.camuflaje.cada && !(e.aturdido > 0) && !(e.congelado > 0);
        continue;
      }
      if (e.congelado > 0 || e.aturdido > 0) continue;   // congelado o aturdido no usa su habilidad
      if (d.calor) {
        e.tEsp += dt;
        if (e.tEsp >= d.calor.cada) {
          e.tEsp = 0;
          for (const o of G.enemigos) if (o.vivo && !o.def.aereo && Math.hypot(o.x - e.x, o.y - e.y) <= d.calor.radio) { o.congelado = 0; o.termico = Math.max(o.termico || 0, d.calor.inmune); }
          G.efectos.push({ k: 'pulso', x: e.x, y: e.y, r: d.calor.radio, t: 0, dur: 0.55, color: 0xff7a1a });
          SON.sfx('hielo', 0.5);
        }
      } else if (d.emp) {
        e.tEsp += dt;
        if (e.tEsp >= d.emp.cada) {
          e.tEsp = 0;
          let n = 0;
          for (const t of G.torres) if (Math.hypot(t.x - e.x, t.y - e.y) <= d.emp.radio) { t.apagada = Math.max(t.apagada || 0, d.emp.dura); n++; }
          G.efectos.push({ k: 'pulso', x: e.x, y: e.y, r: d.emp.radio, t: 0, dur: 0.55, color: 0x4aa8ff });
          if (n) SON.sfx('rayo', 0.6);
        }
      }
    }
  }
  // Se puede apuntar a un enemigo si está vivo y no está camuflado
  const apuntable = e => e.vivo && !e.oculto;

  // ───────────────────────── 4. SIMULACIÓN ─────────────────────────
  // Avanza el juego dt segundos (dt pequeño; update() lo llama en pasos de 1/30 s como máximo)
  function avanzar(dt) {
    if (G.fase !== 'jugando') return;
    G.t += dt;

    // Salida de enemigos
    if (G.generando) {
      for (const sa of G.salidas) {
        sa.t += dt;
        while (sa.cola.length && sa.cola[0].t <= sa.t) { const c = sa.cola.shift(); crearEnemigo(c.tipo, sa.oleada, null, c); }
      }
      G.salidas = G.salidas.filter(sa => sa.cola.length);
      if (!G.salidas.length) G.generando = false;
    }

    // Efectos de las torres criogénicas (se recalculan en cada paso)
    for (const e of G.enemigos) { e.lento = 0; e.fragil = 0; if (e.congelado > 0) e.congelado -= dt; if (e.aturdido > 0) e.aturdido -= dt; }
    habilidades(dt);
    for (const t of G.torres) {
      if (t.tipo !== 'crio' && !t.s.lento) continue;   // la crío y las torres con aura de frío (cañón glacial)
      if (t.apagada > 0) { t.activa = false; continue; }   // apagada por un pulso EMP
      const s = t.s, r2 = s.alcance * s.alcance;
      let enRango = 0;
      for (const e of G.enemigos) {
        if (e.def.aereo) continue;
        const dx = e.x - t.x, dy = e.y - t.y;
        if (dx * dx + dy * dy > r2) continue;
        enRango++;
        if (e.termico > 0) continue;   // recién calentado por un Calefactor: el frío no le hace nada
        const lento = s.lento * (e.def.resFrio == null ? 1 : e.def.resFrio);   // el jefe resiste el frío
        if (lento > e.lento) e.lento = lento;
        if (s.fragil && s.fragil > e.fragil) e.fragil = s.fragil;
      }
      t.activa = enRango > 0;
      if (s.congela && s.cadaSeg) {
        t.tCong += dt;
        if (t.tCong >= s.cadaSeg && enRango > 0) {
          t.tCong = 0;
          for (const e of G.enemigos) {
            if (e.def.aereo) continue;
            const dx = e.x - t.x, dy = e.y - t.y;
            if (dx * dx + dy * dy <= r2 && !e.def.noCongela) e.congelado = s.congela;
          }
          G.efectos.push({ k: 'anillo', x: t.x, y: t.y, r: s.alcance, t: 0, dur: 0.45 });
          SON.sfx('hielo');
        }
      }
    }

    // Movimiento
    for (const e of G.enemigos) {
      if (e.congelado > 0 || e.aturdido > 0) continue;
      e.dist += e.def.vel * (1 - e.lento) * dt;
      if (e.dist >= largoDe(e)) {
        // El Titán que llega a la base deja al jugador con 1 vida (sobrevive, pero no es una victoria limpia)
        const titan = e.tipo === 'jefeFinal';
        const quita = titan ? Math.max(0, G.vidas - 1) : (e.quita || e.def.vidas || 1);
        if (titan) G.est.titanEscapo = true;
        G.vidas -= quita;
        G.tGolpeBase = G.t;
        G.est.vidasPerdidas += Math.min(quita, Math.max(0, G.vidas + quita));
        SON.sfx('vida');
        aviso(titan ? '¡El Titán llegó a la base! Te deja con 1 vida' : e.def.jefe ? '¡El ' + e.def.nombre + ' llegó a la base! −' + quita + ' vidas' : 'Un enemigo llegó a la base', titan);
        resolverEnemigo(e);
        continue;
      }
      const p = posDe(e);
      e.x = p.x; e.y = p.y;
    }

    // Minas: estallan cuando un enemigo de tierra pasa encima y dañan a todos los de tierra en su radio
    if (G.minas.length) {
      for (const m of G.minas) {
        let pisa = false;
        for (const e of G.enemigos) {
          if (e.vivo && !e.def.aereo && Math.abs(e.x - m.x) < 11 && Math.abs(e.y - m.y) < 11) { pisa = true; break; }
        }
        if (!pisa) continue;
        m.fin = true;
        for (const e of G.enemigos) {
          if (!e.vivo || e.def.aereo || Math.hypot(e.x - m.x, e.y - m.y) > m.radio) continue;
          if (m.aturde && !e.def.jefe) e.aturdido = Math.max(e.aturdido, m.aturde);
          danar(e, m.dano, m.torre);
        }
        G.efectos.push({ k: 'explosion', x: m.x, y: m.y, t: 0, dur: 0.4, e: m.radio / 22 });
        SON.sfx('mina');
      }
      G.minas = G.minas.filter(m => !m.fin);
    }

    // Disparo. Cada torre con arma apunta al objetivo que le toca según su prioridad.
    for (const t of G.torres) {
      const s = t.s;
      if (!s.arma) continue;
      if (t.apagada > 0) { t.activa = false; t.haz = null; t.hacesExtra = null; continue; }   // apagada por un pulso EMP
      t.enfria -= dt;
      if (s.arma === 'mina') {
        // La minadora siembra una mina cada "cadencia" segundos, haya o no enemigos, hasta su máximo
        t.activa = !!elegirObjetivo(t);
        if (t.enfria <= 0) {
          if (sembrar(t, 1, s.dano, false)) { t.tFuego = G.t; t.enfria = s.cadencia; }
          else t.enfria = 0;
        }
        continue;
      }
      if (s.arma === 'laser') {
        // Haz continuo del largo de su alcance: daña a todo lo que esté en la línea.
        // Apunta hacia donde el haz atraviesa más enemigos (a igualdad, al más avanzado).
        const furia = t.bHasta > G.t ? D.torres[t.tipo].berserk : null;
        const ancho = s.ancho * (furia ? furia.multAncho : 1), dps = s.danoSeg * (furia ? furia.multDano : 1);
        const r2 = s.alcance * s.alcance, cand = [];
        for (const o of G.enemigos) {
          if (!apuntable(o) || (o.def.aereo && !s.antiaerea)) continue;
          const dx = o.x - t.x, dy = o.y - t.y;
          if (dx * dx + dy * dy <= r2) cand.push(o);
        }
        t.activa = cand.length > 0; t.haz = null; t.hacesExtra = null;
        if (!cand.length) continue;
        const opciones = [];
        for (const o of cand) {
          const an = Math.atan2(o.y - t.y, o.x - t.x), ex = t.x + Math.cos(an) * s.alcance, ey = t.y + Math.sin(an) * s.alcance;
          let n = 0;
          for (const q of cand) if (distSegmento(q.x, q.y, t.x, t.y, ex, ey) <= ancho) n++;
          opciones.push({ an, v: n * 1e5 + 1e4 - (largoDe(o) - o.dist) });
        }
        opciones.sort((p, q) => q.v - p.v);
        // El láser prismático dispara varios haces, en direcciones distintas entre sí
        const angs = [];
        for (const op of opciones) {
          if (angs.length >= (s.haces || 1)) break;
          if (angs.every(a0 => Math.abs(Math.atan2(Math.sin(op.an - a0), Math.cos(op.an - a0))) > 0.4)) angs.push(op.an);
        }
        t.ang = angs[0];
        for (let i = 0; i < angs.length; i++) {
          const x2 = t.x + Math.cos(angs[i]) * s.alcance, y2 = t.y + Math.sin(angs[i]) * s.alcance;
          const h = { x2, y2, ancho, furia: !!furia, ang: angs[i] };
          if (i === 0) t.haz = h; else (t.hacesExtra = t.hacesExtra || []).push(h);
          for (const o of G.enemigos) {
            if (o.vivo && !(o.def.aereo && !s.antiaerea) && distSegmento(o.x, o.y, t.x, t.y, x2, y2) <= ancho) danar(o, dps * dt, t);
          }
        }
        if (s.arcoCada) {
          // Reactor de fusión: cada arcoCada s, un arco eléctrico que salta entre enemigos
          t.tArco = (t.tArco || 0) + dt;
          const vivos = cand.filter(o => o.vivo);
          if (t.tArco >= s.arcoCada && vivos.length) {
            t.tArco = 0;
            const lista = cadena(vivos[0], s.arcoSaltos, 75, true);
            for (const o of lista) danar(o, s.arcoDano, t);
            efectoCadena(t.x, t.y, lista, 0xff7ad9);
          }
        }
        continue;
      }
      const e = elegirObjetivo(t);
      t.activa = !!e;
      if (!e) { if (t.enfria < 0) t.enfria = 0; continue; }
      t.ang = Math.atan2(e.y - t.y, e.x - t.x);
      if (t.enfria > 0) continue;
      t.tFuego = G.t;
      if (s.arma === 'bala') {
        // Impacto inmediato (el cañón rotativo reparte el disparo entre varios objetivos)
        const objs = s.objetivos > 1 ? [e, ...otrosObjetivos(t, e, s.objetivos - 1)] : [e];
        SON.sfx('bala', 1, t.x, tonoDe(t));
        for (const o of objs) {
          G.efectos.push({ k: 'traza', x1: t.x, y1: t.y, x2: o.x, y2: o.y, t: 0, dur: 0.07, h: (o.lento > 0 || o.congelado > 0) && bonoALentos(t) > 1 });
          danar(o, s.dano, t);
        }
      } else if (s.arma === 'plasma') {
        t.tiros = (t.tiros || 0) + 1;
        const critico = !!s.critCada && t.tiros % s.critCada === 0;
        SON.sfx('plasma', 1, t.x, tonoDe(t));
        G.proyectiles.push({ k: 'plasma', x: t.x, y: t.y, tx: e.x, ty: e.y, obj: e, vel: s.velProyectil, dano: s.dano * (critico ? s.critMult : 1), onda: s.onda || 0, critico, torre: t, espera: 0, congela: s.congelaImpacto || 0 });
      } else if (s.arma === 'rayo') {
        const lista = cadena(e, s.saltos, s.radioSalto, s.antiaerea);
        let f = 1;
        for (const o of lista) {
          if (s.aturde && !o.def.jefe) o.aturdido = Math.max(o.aturdido, s.aturde);
          danar(o, s.dano * f, t);
          f *= s.caida;
        }
        efectoCadena(t.x, t.y, lista, 0xfff07a);
        SON.sfx('rayo', 1, t.x, tonoDe(t));
      } else if (s.arma === 'misil') {
        SON.sfx('misil', 1, t.x, tonoDe(t));
        for (let i = 0; i < (s.salva || 1); i++) {
          const o = i === 0 || !(s.salva > 2) ? e : (otrosObjetivos(t, e, s.salva - 1)[i - 1] || e);   // salvas grandes reparten objetivos
          G.proyectiles.push({ k: 'misil', x: t.x, y: t.y, tx: o.x, ty: o.y, obj: o, vel: s.velProyectil, dano: s.dano, radio: s.radio, aturde: (s.aturdePrimero && i > 0) ? 0 : (s.aturde || 0), torre: t, espera: i * 0.18, lado: i % 2 ? 1 : -1, multAire: s.multAire || 1, saltos: s.saltosImpacto || 0, congela: s.congelaImpacto || 0, minas: s.minasImpacto || 0 });
        }
      }
      t.enfria += s.cadencia;
      if (t.enfria < 0) t.enfria = 0;
    }

    // Proyectiles en vuelo: siguen a su objetivo; si muere, llegan al último lugar donde estuvo
    for (const p of G.proyectiles) {
      if (p.espera > 0) { p.espera -= dt; continue; }
      if (p.obj && p.obj.vivo) { p.tx = p.obj.x; p.ty = p.obj.y; }
      const dx = p.tx - p.x, dy = p.ty - p.y, d = Math.hypot(dx, dy), paso = p.vel * dt;
      p.ang = Math.atan2(dy, dx);
      if (d > paso) { p.x += dx / d * paso; p.y += dy / d * paso; continue; }
      p.fin = true; p.x = p.tx; p.y = p.ty;
      if (p.k === 'plasma') {
        const vivo = p.obj && p.obj.vivo;
        if (vivo) danar(p.obj, p.dano, p.torre);
        if (p.onda > 0) {
          for (const e of G.enemigos) {
            if (e.vivo && e !== p.obj && !e.def.aereo && Math.hypot(e.x - p.x, e.y - p.y) <= p.onda) danar(e, p.dano * 0.5, p.torre);
          }
        }
        if (p.congela) {
          // Plasma helado: congela todo lo que está en la onda (jefes no)
          for (const e of G.enemigos) {
            if (e.vivo && !e.def.aereo && !e.def.noCongela && Math.hypot(e.x - p.x, e.y - p.y) <= Math.max(14, p.onda)) e.congelado = Math.max(e.congelado, p.congela);
          }
          G.efectos.push({ k: 'hielo', x: p.x, y: p.y, r: Math.max(14, p.onda), t: 0, dur: 0.45 });
        }
        if (vivo || p.onda > 0) G.efectos.push({ k: 'estallido', x: p.x, y: p.y, r: Math.max(10, p.onda) * (p.critico ? 1.3 : 1), t: 0, dur: 0.28, color: 0xb98bff });
      } else {
        for (const e of G.enemigos) {
          if (!e.vivo || Math.hypot(e.x - p.x, e.y - p.y) > p.radio) continue;
          if (p.aturde && !e.def.jefe) e.aturdido = Math.max(e.aturdido, p.aturde);
          danar(e, p.dano * (e.def.aereo ? (p.multAire || 1) : 1), p.torre);
        }
        G.efectos.push({ k: 'explosion', x: p.x, y: p.y, t: 0, dur: 0.4, e: p.radio / 20 });
        SON.sfx('explosion', 1, p.x, p.torre ? tonoDe(p.torre) : 1);
        if (p.congela) {
          // Bombardero criogénico: congela todo lo de tierra en el radio (jefes no)
          for (const e of G.enemigos) {
            if (e.vivo && !e.def.aereo && !e.def.noCongela && Math.hypot(e.x - p.x, e.y - p.y) <= p.radio) e.congelado = Math.max(e.congelado, p.congela);
          }
          G.efectos.push({ k: 'hielo', x: p.x, y: p.y, r: p.radio, t: 0, dur: 0.5 });
        }
        if (p.minas && G.torres.includes(p.torre)) {
          // ...y deja minas donde estalla (hasta 12 de esta torre a la vez)
          const s2 = p.torre.s;
          for (let k = 0; k < p.minas && G.minas.filter(m => m.torre === p.torre).length < 12; k++) {
            G.minas.push({ x: p.x + (Math.random() - 0.5) * 16, y: p.y + (Math.random() - 0.5) * 16, torre: p.torre, dano: s2.danoMina, radio: s2.radioMina, aturde: 0, t0: G.t });
          }
        }
        if (p.saltos) {
          // Domo antiaéreo: al estallar descarga un rayo que salta desde el enemigo más cercano
          let primero = null, md = p.radio + 30;
          for (const e of G.enemigos) { const dd = Math.hypot(e.x - p.x, e.y - p.y); if (apuntable(e) && dd < md) { md = dd; primero = e; } }
          if (primero) {
            const lista = cadena(primero, p.saltos, 70, true);
            for (const e of lista) danar(e, p.dano * 0.5, p.torre);
            efectoCadena(p.x, p.y, lista, 0xfff07a);
          }
        }
      }
    }
    G.proyectiles = G.proyectiles.filter(p => !p.fin);

    // Combos: cada enlace carga mientras alguna de sus dos torres está trabajando.
    // Una torre con varias vecinas reparte su carga: cada enlace carga más lento.
    for (const en of G.enlaces) {
      if (en.trio || !en.torres.some(trabajando)) continue;   // los tríos no atacan: son la receta de una fusión
      // Los tríos no reparten carga; los combos de 2 sí (una torre con varias vecinas carga cada uno más lento)
      en.carga += dt / (en.sg.combo.cargaSeg * (en.trio ? 1 : Math.max(en.a.nEnl, en.b.nEnl)));
      if (en.carga >= 1) {
        if (lanzarCombo(en)) { G.est.combos++; en.carga = 0; en.tDisparo = G.t; SON.sfx('combo'); }
        else en.carga = 1;
      }
    }

    // Berserk: las torres con todas sus mejoras cargan un ataque propio mientras tienen enemigos a tiro
    for (const t of G.torres) {
      if (!t.berserk) continue;
      if (trabajando(t)) t.bCarga += dt / D.torres[t.tipo].berserk.cargaSeg;
      if (t.bCarga >= 1) {
        if (lanzarBerserk(t)) { G.est.berserks++; t.bCarga = 0; t.tBerserk = G.t; }
        else t.bCarga = 1;
      }
    }

    G.enemigos = G.enemigos.filter(e => e.vivo);
    for (const f of G.efectos) f.t += dt;
    G.efectos = G.efectos.filter(f => f.t < f.dur);

    // Fin de partida y cuenta regresiva
    if (G.vidas <= 0) { G.vidas = 0; terminar('derrota'); return; }
    if (!G.generando && !G.enemigos.length && G.oleada > 0) {
      if (G.oleada >= TOTAL_OLEADAS) { terminar('victoria'); return; }
      if (!G.enCuenta) { G.enCuenta = true; G.cuenta = OL('esperaSeg'); G.ultTic = 0; avisoTitan(); guardarPartida(); }
      else {
        G.cuenta -= dt;
        if (G.cuenta <= 0) iniciarOleada(false);
      }
    }
  }

  let esRecord = false;
  function terminar(resultado) {
    G.fase = resultado;
    SON.sfx(resultado === 'victoria' ? 'victoria' : 'derrota');
    borrarPartida();
    esRecord = false;
    if (resultado === 'victoria') {
      G.guardado.victorias++;
      G.guardado.mejorVidas = Math.max(G.guardado.mejorVidas, G.vidas);
      G.guardado.completados[mapaId] = true;
      G.guardado.mejor[mapaId] = Math.max(G.guardado.mejor[mapaId] || 0, G.vidas);
    }
    if (modo === 'infinito') {
      esRecord = G.oleada > (G.guardado.recordInfinito[mapaId] || 0);
      if (esRecord) G.guardado.recordInfinito[mapaId] = G.oleada;
    }
    guardar();
    G.tipoSel = null; G.puntoSel = null; G.torreSel = null;
    mostrarResumen();
  }

  // ───────────────────────── 5. DIBUJO (Phaser) ─────────────────────────
  // Paleta: desierto de día. Defensores en verde oliva y acero; atacantes en gris carbón y rojo.
  const COL = {
    arena: 0xd8b878, arenaClara: 0xe6cc94, arenaOscura: 0xc29e5e,
    ruta: 0xa98250, rutaBorde: 0x86633a, huella: 0x8a6739,
    losa: 0x928f85, losaBorde: 0x5d5a52, losaLuz: 0xbab7ab,
    oliva: 0x6b7a3e, olivaOsc: 0x39421f, acero: 0x2b2e30,
    hielo: 0xcfefff, crioAzul: 0x2f86ad, crioLuz: 0x7fd4f0,
    carbon: 0x4f4a48, carbonOsc: 0x2a2625, rojo: 0xa83232, rojoOsc: 0x4a1513,
    oro: 0xffd23f, sombra: 0x000000,
    plasma: 0x6a4fb0, plasmaOsc: 0x2f2350, plasmaLuz: 0xd2b6ff,
    misil: 0x56646e, misilOsc: 0x2b343b,
    alcance: { ametralladora: 0xffffff, crio: 0xdff6ff, plasma: 0xe9dcff, misiles: 0xffe9c9, minas: 0xf3e6b8, laser: 0xffd9d9, rayo: 0xfff7c2, rotativo: 0xffffff, glacial: 0xdff6ff, domo: 0xffe9c9, reactor: 0xffd9f3, nucleo: 0xdff6ff, artilleria: 0xffe9c9, tesla: 0xfff7c2, prismatico: 0xffd9d9, minero: 0xf3e6b8, criobomba: 0xdff6ff }
  };
  const ANCHO_CAMINO = 24;
  let gDecor = null, firmaDecor = '';
  let txtPrev = null, escena = null, gDin = null, gFondo = null, txtEntradas = [], txtBase = null, TM = null;
  let flotantes = [];

  // Números "al azar" repetibles: el terreno sale igual en cada partida
  function azar(semilla) {
    let a = semilla >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Polígono girado alrededor de (cx, cy). pts en coordenadas locales: x hacia adelante, y hacia la derecha
  function poli(g, cx, cy, ang, pts, color, alfa, borde, anchoBorde) {
    const cs = Math.cos(ang), sn = Math.sin(ang), out = [];
    for (const p of pts) out.push({ x: cx + p[0] * cs - p[1] * sn, y: cy + p[0] * sn + p[1] * cs });
    g.fillStyle(color, alfa).fillPoints(out, true);
    if (anchoBorde) g.lineStyle(anchoBorde, borde, alfa).strokePoints(out, true, true);
  }
  const caja = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  function anguloEn(d, ruta) {
    const tr = RUTAS[ruta || 0].tramos;
    for (const t of tr) if (d <= t.ini + t.l) return Math.atan2(t.b.y - t.a.y, t.b.x - t.a.x);
    const u = tr[tr.length - 1];
    return Math.atan2(u.b.y - u.a.y, u.b.x - u.a.x);
  }

  function flotar(x, y, txt, valor) {
    if (!escena) return;
    // Premios: si hay un número reciente cerca, se suma a ese en vez de encimar otro (v0.29)
    if (valor) {
      const cerca = flotantes.find(f => f.valor && f.t < 0.45 && Math.abs(f.x0 - x) < 26 && Math.abs(f.y0 - y) < 18);
      if (cerca) { cerca.valor += valor; cerca.o.setText('+' + cerca.valor); cerca.t = Math.min(cerca.t, 0.15); return; }
    }
    if (flotantes.length > 40) return;
    const o = escena.add.text(x, y, txt, {
      fontFamily: 'system-ui, sans-serif', fontSize: '11px', fontStyle: 'bold',
      color: '#fff0a0', stroke: '#4a3200', strokeThickness: 3
    }).setOrigin(0.5).setResolution(resTxt()).setDepth(5);
    flotantes.push({ o, t: 0, y0: y, x0: x, valor: valor || 0 });
  }
  // Cartel grande con el nombre del combo
  function cartel(x, y, txt, color, borde) {
    if (!escena) return;
    x = Math.max(70, Math.min(W - 70, x)); y = Math.max(16, y);
    const o = escena.add.text(x, y, '¡' + txt + '!', {
      fontFamily: 'system-ui, sans-serif', fontSize: '15px', fontStyle: 'bold',
      color, stroke: borde, strokeThickness: 4
    }).setOrigin(0.5).setResolution(resTxt()).setDepth(6);
    flotantes.push({ o, t: 0, y0: y, dur: 1.2, sube: 14 });
  }
  function limpiarFlotantes() { for (const f of flotantes) f.o.destroy(); flotantes = []; }

  function bandaCamino(g, ancho, color, alfa) {
    g.fillStyle(color, alfa);
    for (const t of TODOS) {
      const x1 = Math.min(t.a.x, t.b.x) - ancho / 2, y1 = Math.min(t.a.y, t.b.y) - ancho / 2;
      g.fillRect(x1, y1, Math.abs(t.b.x - t.a.x) + ancho, Math.abs(t.b.y - t.a.y) + ancho);
    }
  }

  // Aspecto del terreno según el escenario (campo "tema" de cada mapa en datos.js)
  const TEMAS = {
    desierto: {
      suelo: 0xd8b878, claro: 0xe6cc94, oscuro: 0xc29e5e, ondas: true,
      grano: [0x7a5a2c, 0xfff0c8], ruta: 0xa98250, rutaBorde: 0x86633a, huella: 0x8a6739, rutaGrano: [0x7a5a2c, 0xc9a66c],
      roca: 0x8c7b63, rocaLuz: 0xb7a686, mata: [0x6f7a3a, 0x8a7a3e], texto: '#5a3d1a', polvo: [0xe9d3a4, 0xb8935a]
    },
    nieve: {
      suelo: 0xe3ebf1, claro: 0xf8fcff, oscuro: 0xc3d2de, ondas: true,
      grano: [0x9db4c6, 0xffffff], ruta: 0x93a2af, rutaBorde: 0x6e7e8c, huella: 0x7b8a97, rutaGrano: [0x5f6f7d, 0xdfe8ef],
      roca: 0x5d6770, rocaLuz: 0xf4f9fc, mata: [0x7fb0cc, 0xa9cfe3], texto: '#3d5266', polvo: [0xffffff, 0xbcd0de]
    },
    selva: {
      suelo: 0x4f7a34, claro: 0x6b9a45, oscuro: 0x35592a, ondas: false, hojas: true,
      grano: [0x2a4a1c, 0x8fbf5a], ruta: 0x7a5a36, rutaBorde: 0x553d22, huella: 0x4a331c, rutaGrano: [0x3a2814, 0x9a7a4e],
      roca: 0x5f6a55, rocaLuz: 0x8a9a6e, mata: [0x2f5a1f, 0x8fc456], texto: '#eef7dc', polvo: [0x8a6a42, 0x5f7f3a]
    },
    terminus: {
      suelo: 0x1c2230, claro: 0x283044, oscuro: 0x10141e, ondas: false, terminus: true,
      grano: [0x0a0d14, 0x3a4660], ruta: 0x5d6678, rutaBorde: 0x38d6e8, huella: 0x4f586a, rutaGrano: [0x3a4252, 0x7c879b],
      roca: 0x3a4255, rocaLuz: 0x6a7690, mata: [0x38d6e8, 0xff4a5a], texto: '#9fe9f5', polvo: [0x6a7690, 0x2a3244]
    },
    ciudad: {
      suelo: 0x948f85, claro: 0xaba69a, oscuro: 0x757067, ondas: false, ciudad: true,
      grano: [0x4a463f, 0xd6d1c4], ruta: 0x6b6d71, rutaBorde: 0xb9b6ad, huella: 0x606266, rutaGrano: [0x34363a, 0x8d8f93],
      roca: 0x80796d, rocaLuz: 0xb8b2a4, mata: [0x5c6b3a, 0x7f8c4a], texto: '#2a2723', polvo: [0xcfc9bc, 0x7a746a]
    }
  };

  // Celdas donde el camino se cruza consigo mismo (tramos no consecutivos que pasan por la misma celda)
  function celdasCruce() {
    const out = [];
    for (const cam of (MAPA.caminos || [MAPA.camino])) {
      const vistos = {};
      for (let i = 0; i < cam.length - 1; i++) {
        let [c, r] = cam[i];
        const [c2, r2] = cam[i + 1], dc = Math.sign(c2 - c), dr = Math.sign(r2 - r);
        for (;;) {
          const k = c + ',' + r;
          if (vistos[k] != null && i - vistos[k] > 1) out.push([c, r]);
          if (vistos[k] == null) vistos[k] = i;
          if (c === c2 && r === r2) break;
          c += dc; r += dr;
        }
      }
    }
    return out;
  }

  // v0.36 — Textura del camino según el mapa: piedras en los bordes, charcos, nieve, grietas, tapas, placas de metal
  function detallesCamino(g, r, T) {
    const m = ANCHO_CAMINO / 2;
    for (let ri = 0; ri < RUTAS.length; ri++) {
      const R = RUTAS[ri];
      for (let d = 6; d < R.largo - 6; d += 9) {
        const p = posEn(d, ri), q = posEn(d + 1, ri), L = Math.hypot(q.x - p.x, q.y - p.y) || 1, ux = (q.x - p.x) / L, uy = (q.y - p.y) / L, nx = -uy, ny = ux;
        const borde = (r() < 0.5 ? -1 : 1) * (m - 1 + r() * 2.5);
        if (T.terminus) {
          if (d % 27 < 9) { g.lineStyle(1, 0x0c1018, 0.8).lineBetween(p.x + nx * (m - 3), p.y + ny * (m - 3), p.x - nx * (m - 3), p.y - ny * (m - 3)); }
          if (d % 45 < 9) for (const sgn of [-1, 1]) { g.fillStyle(0xd9a92e, 0.55).fillRect(p.x + nx * sgn * (m - 2.5) - 1.5, p.y + ny * sgn * (m - 2.5) - 1.5, 3, 3); }
          continue;
        }
        if (T.ciudad) {
          if (r() < 0.10) {   // grieta en el asfalto
            let x = p.x + nx * (r() - 0.5) * m, y = p.y + ny * (r() - 0.5) * m;
            g.lineStyle(0.9, 0x3c3a36, 0.7);
            for (let k = 0; k < 3; k++) { const a = r() * Math.PI * 2, l = 3 + r() * 4; g.lineBetween(x, y, x + Math.cos(a) * l, y + Math.sin(a) * l); x += Math.cos(a) * l; y += Math.sin(a) * l; }
          }
          if (r() < 0.025) { const x = p.x + nx * (r() - 0.5) * m * 0.8, y = p.y + ny * (r() - 0.5) * m * 0.8; g.fillStyle(0x3a3833, 0.9).fillCircle(x, y, 3.4); g.lineStyle(0.8, 0x6d6a62, 1).strokeCircle(x, y, 3.4); g.lineStyle(0.6, 0x6d6a62, 0.8).lineBetween(x - 2.4, y, x + 2.4, y); }
          if (r() < 0.02) { const x = p.x + nx * (r() - 0.5) * m, y = p.y + ny * (r() - 0.5) * m; g.fillStyle(0x4a4741, 0.85).fillEllipse(x, y, 7, 5); }
          continue;
        }
        // Tierra, arena o nieve: piedritas en los bordes
        if (r() < 0.55) { const t = 0.9 + r() * 1.6; g.fillStyle(r() < 0.5 ? T.roca : T.rocaLuz, 0.9).fillEllipse(p.x + nx * borde, p.y + ny * borde, t * 2, t * 1.5); }
        if (T.hojas && r() < 0.05) {   // charco con reflejo
          const x = p.x + nx * (r() - 0.5) * m, y = p.y + ny * (r() - 0.5) * m, a = 6 + r() * 6;
          g.fillStyle(0x4b6f6a, 0.7).fillEllipse(x, y, a * 1.5, a); g.fillStyle(0x9cc4bd, 0.35).fillEllipse(x - 1.5, y - 1.2, a * 0.8, a * 0.35);
        }
        if (MAPA.tema === 'nieve' && r() < 0.35) { const a = 3 + r() * 5; g.fillStyle(0xf4f8fb, 0.75).fillEllipse(p.x + nx * borde * 0.95, p.y + ny * borde * 0.95, a * 1.6, a); }
        if (MAPA.tema === 'desierto' && r() < 0.06) { const a = 5 + r() * 6; g.fillStyle(T.claro, 0.5).fillEllipse(p.x + nx * (r() - 0.5) * m, p.y + ny * (r() - 0.5) * m, a * 2, a * 0.8); }   // arena acumulada
      }
    }
  }

  // v0.36 — Elementos altos de cada escenario en celdas libres y algo alejadas del camino. Se dibujan en su propia capa
  // y se redibujan cuando cambian las torres: construir encima "despeja" el terreno (no bloquean nada).
  function decorCeldas() {
    const r = azar(777 + mapaId.length * 131), cand = [], fin = PUNTOS[PUNTOS.length - 1];
    const lejos = (c, f, n) => { for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) if (CAMINO.has((c + i) + ',' + (f + j))) return false; return true; };
    for (let c = 0; c < D.cols; c++) for (let f = 0; f < D.filas; f++) {
      if (!lejos(c, f, 1)) continue;
      const x = c * C + C / 2, y = f * C + C / 2;
      if (Math.hypot(x - fin.x, y - fin.y) < 70) continue;
      cand.push({ c, f, x, y, peso: (lejos(c, f, 2) ? 2 : 1) * r() });
    }
    cand.sort((a, b) => b.peso - a.peso);
    const elegidas = [], usadas = new Set();
    for (const q of cand) {
      if (elegidas.length >= 15) break;
      let junto = false;
      for (const e of elegidas) if (Math.abs(e.c - q.c) <= 1 && Math.abs(e.f - q.f) <= 1) { junto = true; break; }
      if (junto && r() < 0.6) continue;   // algunos grupos, pero en general separados
      elegidas.push(Object.assign(q, { v: r(), a: r() * Math.PI * 2, s: 0.85 + r() * 0.3, dx: (r() - 0.5) * 8, dy: (r() - 0.5) * 8 }));
    }
    return elegidas;
  }
  let celdasDecor = [];
  const DECOR_ESC = { selva: 1.45, nieve: 1.4, ciudad: 1.5, terminus: 1.5, desierto: 1.45 };
  function dibujarDecor() {
    const g = gDecor; if (!g) return;
    g.clear();
    const SD = VFX ? 0 : 1;   // con efectos, las sombras duras se reemplazan por las suaves (sombrasDecor)
    const ocup = new Set(G.torres.map(t => Math.floor(t.x / C) + ',' + Math.floor(t.y / C)));
    sombrasDecor(celdasDecor.filter(q => !ocup.has(q.c + ',' + q.f)));
    for (const q of celdasDecor) {
      if (ocup.has(q.c + ',' + q.f)) continue;
      const x = q.x + q.dx, y = q.y + q.dy, s = q.s, tema = MAPA.tema;
      const K = DECOR_ESC[tema] || 1.4;   // tamaño de los elementos (se dibujan en coordenadas pequeñas y se escalan)
      g.save(); g.translateCanvas(x, y); g.scaleCanvas(K, K); g.translateCanvas(-x, -y);
      if (tema === 'selva') {
        if (q.v < 0.75) {   // árbol: sombra alargada y copa de varias capas
          g.fillStyle(0x000000, 0.22 * SD).fillEllipse(x + 7 * s, y + 8 * s, 34 * s, 28 * s);
          for (const [ox, oy, rr, col] of [[-6, 3, 10, 0x2c5326], [6, 4, 9, 0x2c5326], [0, -6, 10, 0x2c5326], [-4, -2, 9, 0x3d7232], [5, -3, 8, 0x3d7232], [0, 2, 8, 0x3d7232], [-4, -5, 5, 0x5f9a45], [3, -6, 4, 0x6fae4f]])
            g.fillStyle(col, 1).fillCircle(x + ox * s, y + oy * s, rr * s);
        } else {   // arbusto con flores
          g.fillStyle(0x000000, 0.18 * SD).fillEllipse(x + 3, y + 4, 20 * s, 14 * s);
          for (const [ox, oy, rr] of [[-4, 1, 6], [4, 1, 6], [0, -3, 6]]) g.fillStyle(0x3a6a2e, 1).fillCircle(x + ox * s, y + oy * s, rr * s);
          for (let k = 0; k < 4; k++) g.fillStyle(k % 2 ? 0xe86a8a : 0xf2d34a, 1).fillCircle(x + Math.cos(q.a + k * 1.6) * 5 * s, y + Math.sin(q.a + k * 1.6) * 4 * s, 1.4);
        }
      } else if (tema === 'nieve') {
        if (q.v < 0.65) {   // pino nevado visto desde arriba
          g.fillStyle(0x000000, 0.18 * SD).fillEllipse(x + 6 * s, y + 7 * s, 28 * s, 24 * s);
          for (const [rr, col, n] of [[14, 0x274a3d, 9], [10, 0x346052, 8], [6, 0x40705f, 7]]) {
            const pts = []; for (let k = 0; k < n * 2; k++) { const an = q.a + k * Math.PI / n, rad = (k % 2 ? 0.55 : 1) * rr * s; pts.push({ x: x + Math.cos(an) * rad, y: y + Math.sin(an) * rad }); }
            g.fillStyle(col, 1).fillPoints(pts, true);
          }
          for (let k = 0; k < 5; k++) g.fillStyle(0xf4f8fb, 0.9).fillCircle(x + Math.cos(q.a * 2 + k * 1.3) * 7 * s, y + Math.sin(q.a * 2 + k * 1.3) * 7 * s, 2.2 * s);
          g.fillStyle(0xf4f8fb, 1).fillCircle(x - 1, y - 1, 2.4 * s);
        } else {   // bloque de hielo
          const pts = [[-11, -4], [-4, -10], [9, -7], [12, 3], [3, 10], [-9, 7]].map(([a, b]) => ({ x: x + a * s, y: y + b * s }));
          g.fillStyle(0x000000, 0.15 * SD).fillPoints(pts.map(p => ({ x: p.x + 4, y: p.y + 5 })), true);
          g.fillStyle(0xbfe3ef, 1).fillPoints(pts, true);
          g.lineStyle(1.2, 0x86bfd3, 1).strokePoints(pts, true);
          g.fillStyle(0xffffff, 0.75).fillPoints([pts[0], pts[1], { x: x + 2 * s, y: y - 3 * s }, { x: x - 5 * s, y: y }], true);
        }
      } else if (tema === 'ciudad') {
        if (q.v < 0.6) {   // auto abandonado
          const col = [0x8a3a32, 0x3a5a8a, 0xb0a060, 0x5a6a5a][Math.floor(q.v * 6.6) % 4];
          const cuerpo = [[-11, -6], [11, -6], [12, 6], [-11, 6]];
          poli(g, x + 3, y + 4, q.a, cuerpo, 0x000000, 0.22 * SD);
          poli(g, x, y, q.a, [[-12, -6], [12, -6], [12, 6], [-12, 6]], col, 1);
          poli(g, x, y, q.a, [[-5, -5], [5, -5], [5, 5], [-5, 5]], Phaser.Display.Color.ValueToColor(col).lighten(15).color, 1);
          poli(g, x, y, q.a, [[5, -5], [8, -4.5], [8, 4.5], [5, 5]], 0x2a3440, 1);   // parabrisas
          poli(g, x, y, q.a, [[-8, -4.5], [-5, -5], [-5, 5], [-8, 4.5]], 0x2a3440, 1);
          g.fillStyle(0x3a3833, 0.6).fillCircle(x + Math.cos(q.a + 2.4) * 9, y + Math.sin(q.a + 2.4) * 9, 2.5);   // escombro al lado
        } else if (q.v < 0.85) {   // barreras de hormigón
          for (let k = -1; k <= 1; k++) { const cx = x + Math.cos(q.a) * k * 9, cy = y + Math.sin(q.a) * k * 9; poli(g, cx + 2, cy + 3, q.a, [[-4.5, -3], [4.5, -3], [4.5, 3], [-4.5, 3]], 0x000000, 0.2 * SD); poli(g, cx, cy, q.a, [[-4.5, -3], [4.5, -3], [4.5, 3], [-4.5, 3]], 0xc9c4b8, 1); poli(g, cx, cy, q.a, [[-4.5, -0.8], [4.5, -0.8], [4.5, 0.8], [-4.5, 0.8]], 0xd9573a, 1); }
        } else {   // cráter
          g.fillStyle(0x4a463f, 0.8).fillEllipse(x, y, 24 * s, 18 * s);
          g.fillStyle(0x2f2c27, 0.9).fillEllipse(x + 1, y + 1, 15 * s, 11 * s);
          g.lineStyle(1.2, 0x6a655b, 0.8).strokeEllipse(x, y, 24 * s, 18 * s);
        }
      } else if (tema === 'terminus') {
        if (q.v < 0.55) {   // gabinete de servidores con luces
          poli(g, x + 3, y + 4, q.a > Math.PI ? 0 : Math.PI / 2, [[-10, -7], [10, -7], [10, 7], [-10, 7]], 0x000000, 0.35 * SD);
          const an = q.a > Math.PI ? 0 : Math.PI / 2;
          poli(g, x, y, an, [[-10, -7], [10, -7], [10, 7], [-10, 7]], 0x38d6e8, 0.5);
          poli(g, x, y, an, [[-9.2, -6.2], [9.2, -6.2], [9.2, 6.2], [-9.2, 6.2]], 0x2a3550, 1);
          for (let k = 0; k < 5; k++) { const ox = -7 + k * 3.5, c2 = Math.cos(an), s2 = Math.sin(an); g.fillStyle(k % 3 ? 0x38d6e8 : 0x5cff8a, 0.9).fillCircle(x + ox * c2, y + ox * s2, 0.9); g.fillStyle(0x0e131d, 1).fillRect(x + ox * c2 - 1, y + ox * s2 + (an ? 0 : 2.5) - 0.4 + (an ? 2.5 : 0) * 0, 2, 0.8); }
        } else if (q.v < 0.8) {   // haz de cables
          g.lineStyle(3, 0x0a0d14, 0.9);
          for (let k = -1; k <= 1; k++) { g.beginPath(); g.moveTo(x - 16, y + k * 3); for (let t = 1; t <= 8; t++) g.lineTo(x - 16 + t * 4, y + k * 3 + Math.sin(t * 0.8 + q.a + k) * 4); g.strokePath(); }
          g.lineStyle(1, 0xff4a5a, 0.5); g.beginPath(); g.moveTo(x - 16, y); for (let t = 1; t <= 8; t++) g.lineTo(x - 16 + t * 4, y + Math.sin(t * 0.8 + q.a) * 4); g.strokePath();
        } else {   // rejilla de ventilación
          g.fillStyle(0x000000, 0.3 * SD).fillRect(x - 9, y - 7, 20, 16);
          g.fillStyle(0x2a3144, 1).fillRect(x - 11, y - 9, 20, 16);
          g.lineStyle(1, 0x0f131c, 1); for (let k = 0; k < 5; k++) g.lineBetween(x - 9, y - 6 + k * 3, x + 7, y - 6 + k * 3);
          g.lineStyle(1, 0x38d6e8, 0.4).strokeRect(x - 11, y - 9, 20, 16);
        }
      } else {   // desierto
        if (q.v < 0.5) {   // rocas grandes
          for (const [ox, oy, sz] of [[0, 0, 11], [9, 5, 6], [-8, 6, 5]]) {
            const pts = Array.from({ length: 7 }, (_, k) => { const an = q.a + k * 0.9, rad = sz * s * (0.75 + 0.25 * Math.sin(k * 2.3 + q.a)); return { x: x + ox + Math.cos(an) * rad, y: y + oy + Math.sin(an) * rad * 0.8 }; });
            g.fillStyle(0x000000, 0.2 * SD).fillPoints(pts.map(p => ({ x: p.x + 4, y: p.y + 4 })), true);
            g.fillStyle(0x9c8466, 1).fillPoints(pts, true);
            g.fillStyle(0xc2a982, 1).fillEllipse(x + ox - sz * 0.25, y + oy - sz * 0.3, sz * s * 1.1, sz * s * 0.7);
          }
        } else if (q.v < 0.8) {   // cajas y barriles del puesto
          poli(g, x + 3, y + 4, q.a, [[-7, -7], [7, -7], [7, 7], [-7, 7]], 0x000000, 0.2 * SD);
          poli(g, x, y, q.a, [[-7, -7], [7, -7], [7, 7], [-7, 7]], 0x6b6a3a, 1);
          poli(g, x, y, q.a, [[-7, -1], [7, -1], [7, 1], [-7, 1]], 0x4e4d2a, 1);
          for (const [ox, oy] of [[11, -4], [12, 6]]) { const bx = x + ox, by = y + oy; g.fillStyle(0x000000, 0.2 * SD).fillCircle(bx + 2, by + 3, 4.5); g.fillStyle(0x8a4a2a, 1).fillCircle(bx, by, 4.5); g.lineStyle(1, 0x5a2e18, 1).strokeCircle(bx, by, 3); }
        } else {   // restos de vehículo oxidado
          poli(g, x + 3, y + 4, q.a, [[-13, -7], [13, -7], [13, 7], [-13, 7]], 0x000000, 0.22 * SD);
          poli(g, x, y, q.a, [[-13, -7], [13, -7], [13, 7], [-13, 7]], 0x7a5a3a, 1);
          poli(g, x, y, q.a, [[-6, -5], [6, -5], [6, 5], [-6, 5]], 0x5a3f28, 1);
          for (const [ox, oy] of [[-9, -8], [9, -8], [-9, 8], [9, 8]]) { const c2 = Math.cos(q.a), s2 = Math.sin(q.a); g.fillStyle(0x2a2622, 1).fillCircle(x + ox * c2 - oy * s2, y + ox * s2 + oy * c2, 2.6); }
        }
      }
      g.restore();
    }
  }

  function dibujarFondo(g) {
    charcos = [];
    const r = azar(20261111 + mapaId.length * 97), T = TM;
    // Suelo con manchas claras y oscuras
    g.fillStyle(T.suelo, 1).fillRect(0, 0, W, H);
    for (let i = 0; i < 46; i++) {
      g.fillStyle(r() < 0.5 ? T.claro : T.oscuro, 0.10 + r() * 0.12)
        .fillEllipse(r() * W, r() * H, 50 + r() * 110, 22 + r() * 46);
    }
    // Selva: charcos y hojas grandes en el suelo
    if (T.hojas) {
      for (let i = 0; i < 9; i++) {
        const x = r() * W, y = r() * H, a = 14 + r() * 22;
        charcos.push({ x, y, a });
        g.fillStyle(0x2e4f3a, 0.55).fillEllipse(x, y, a * 1.6, a);
        g.fillStyle(0x5d8f86, 0.45).fillEllipse(x - 2, y - 2, a * 1.3, a * 0.7);
      }
      for (let i = 0; i < 70; i++) {
        const x = r() * W, y = r() * H, a = r() * Math.PI * 2, l = 7 + r() * 9;
        poli(g, x, y, a, [[0, 0], [l * 0.5, -l * 0.28], [l, 0], [l * 0.5, l * 0.28]], r() < 0.5 ? 0x3d6b2a : 0x6fa042, 0.75);
        g.lineStyle(0.8, 0x2a4a1c, 0.6).lineBetween(x, y, x + Math.cos(a) * l, y + Math.sin(a) * l);
      }
    }
    // Núcleo de TERMINUS: paneles de piso y pistas de circuito que brillan
    if (T.terminus) {
      g.lineStyle(1, 0x2c3650, 0.9);
      for (let x = 0; x <= W; x += C) g.lineBetween(x, 0, x, H);
      for (let y = 0; y <= H; y += C) g.lineBetween(0, y, W, y);
      for (let i = 0; i < 26; i++) {
        let c = Math.floor(r() * D.cols), f = Math.floor(r() * D.filas);
        if (CAMINO.has(c + ',' + f)) continue;
        let x = c * C + C / 2 + (r() - 0.5) * 20, y = f * C + C / 2 + (r() - 0.5) * 20;
        const col = r() < 0.8 ? 0x38d6e8 : 0xff4a5a;
        g.lineStyle(1.2, col, 0.35);
        for (let k = 0; k < 3; k++) {
          const hz = r() < 0.5, l = (r() < 0.5 ? -1 : 1) * (10 + r() * 22);
          const nx = hz ? x + l : x, ny = hz ? y : y + l;
          g.lineBetween(x, y, nx, ny); x = nx; y = ny;
        }
        g.fillStyle(col, 0.6).fillCircle(x, y, 1.8);
      }
    }
    // Ciudad: losas de edificios derrumbados (planas, para que las torres se puedan poner encima)
    if (T.ciudad) {
      const libre = (c, f) => c >= 0 && f >= 0 && c < D.cols && f < D.filas && !CAMINO.has(c + ',' + f);
      let puestos = 0;
      const ocup = new Set();
      for (let k = 0; k < 80 && puestos < 6; k++) {
        const c = Math.floor(r() * (D.cols - 1)), f = Math.floor(r() * (D.filas - 1)), w = 2 + (r() < 0.4 ? 1 : 0), h = 2;
        let ok = true;
        for (let i = 0; i < w && ok; i++) for (let j = 0; j < h && ok; j++) if (!libre(c + i, f + j)) ok = false;
        for (let i = -1; i <= w && ok; i++) for (let j = -1; j <= h && ok; j++) if (ocup.has((c + i) + ',' + (f + j))) ok = false;   // separadas entre sí
        if (!ok) continue;
        for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) ocup.add((c + i) + ',' + (f + j));
        puestos++;
        const x = c * C + 5, y = f * C + 5, ww = w * C - 10, hh = h * C - 10;
        g.fillStyle(COL.sombra, 0.18).fillRect(x + 3, y + 3, ww, hh);
        g.fillStyle(0xa29d92, 1).fillRect(x, y, ww, hh);
        // baldosas del piso
        g.lineStyle(0.6, 0x7d786e, 0.45);
        for (let gx = x + 9; gx < x + ww; gx += 9) g.lineBetween(gx, y, gx, y + hh);
        for (let gy = y + 9; gy < y + hh; gy += 9) g.lineBetween(x, gy, x + ww, gy);
        // muros rotos: tramos del contorno con huecos
        g.lineStyle(3, 0x5f5a52, 1);
        const lados = [[x, y, x + ww, y], [x + ww, y, x + ww, y + hh], [x + ww, y + hh, x, y + hh], [x, y + hh, x, y]];
        for (const [x1, y1, x2, y2] of lados) {
          let t0 = 0;
          while (t0 < 1) {
            const t1 = Math.min(1, t0 + 0.2 + r() * 0.45);
            if (r() < 0.7) g.lineBetween(x1 + (x2 - x1) * t0, y1 + (y2 - y1) * t0, x1 + (x2 - x1) * t1, y1 + (y2 - y1) * t1);
            t0 = t1 + 0.08 + r() * 0.12;
          }
        }
        // escombros en una esquina
        for (let q = 0; q < 6; q++) {
          const ex = x + (r() < 0.5 ? 6 : ww - 6) + (r() - 0.5) * 10, ey = y + (r() < 0.5 ? 6 : hh - 6) + (r() - 0.5) * 10, t = 2 + r() * 3;
          poli(g, ex, ey, r() * 6, [[-t, -t * 0.6], [t, -t * 0.8], [t * 0.8, t * 0.7], [-t * 0.9, t * 0.5]], r() < 0.5 ? T.roca : T.rocaLuz, 1);
        }
      }
    }
    // Ondas de duna o de nieve
    for (let i = 0; i < (T.ondas === false ? 0 : 34); i++) {
      const x = r() * W, y = r() * H, largo = 24 + r() * 46;
      g.lineStyle(1.2, T.oscuro, 0.35);
      g.beginPath(); g.moveTo(x, y);
      for (let k = 1; k <= 6; k++) g.lineTo(x + largo * k / 6, y + Math.sin(k * 1.1) * 2.2);
      g.strokePath();
      g.lineStyle(1, T.claro, 0.4);
      g.beginPath(); g.moveTo(x, y + 2);
      for (let k = 1; k <= 6; k++) g.lineTo(x + largo * k / 6, y + 2 + Math.sin(k * 1.1) * 2.2);
      g.strokePath();
    }
    // Grano
    for (let i = 0; i < 700; i++) {
      g.fillStyle(T.grano[r() < 0.5 ? 0 : 1], 0.16).fillRect(r() * W, r() * H, 1.2, 1.2);
    }

    // Camino con huellas de vehículos
    bandaCamino(g, ANCHO_CAMINO + 5, T.oscuro, 0.55);
    bandaCamino(g, ANCHO_CAMINO, T.rutaBorde, 1);
    bandaCamino(g, ANCHO_CAMINO - 3, T.ruta, 1);
    if (!T.ciudad && !T.terminus) {
      bandaCamino(g, 14, T.huella, 0.55);
      bandaCamino(g, 7, T.ruta, 1);
    }
    for (let ri = 0; ri < RUTAS.length; ri++) for (let d = 0; d < RUTAS[ri].largo; d += 3) {
      const p = posEn(d, ri);
      g.fillStyle(T.rutaGrano[r() < 0.5 ? 0 : 1], 0.25)
        .fillRect(p.x + (r() - 0.5) * (ANCHO_CAMINO - 4), p.y + (r() - 0.5) * (ANCHO_CAMINO - 4), 1.5, 1.5);
    }

    detallesCamino(g, r, T);

    // Ciudad: línea amarilla discontinua al centro de la calle y cruce marcado con franjas
    if (T.ciudad) {
      const cruces = celdasCruce().map(([c, f]) => ({ x: c * C + C / 2, y: f * C + C / 2 }));
      const cerca = (x, y, d) => cruces.some(q => Math.abs(q.x - x) < d && Math.abs(q.y - y) < d);
      for (const R of RUTAS) R.tramos.forEach((t, i) => {
        const ux = (t.b.x - t.a.x) / t.l, uy = (t.b.y - t.a.y) / t.l;
        const d0 = i === 0 ? 0 : ANCHO_CAMINO / 2 + 2, d1 = i === R.tramos.length - 1 ? t.l : t.l - ANCHO_CAMINO / 2 - 2;
        g.lineStyle(1.6, 0xe0b43a, 0.85);
        for (let d = d0; d + 6 <= d1; d += 11) {
          const x1 = t.a.x + ux * d, y1 = t.a.y + uy * d;
          if (cerca(x1, y1, ANCHO_CAMINO / 2 + 6)) continue;
          g.lineBetween(x1, y1, x1 + ux * 6, y1 + uy * 6);
        }
      });
      for (const q of cruces) {
        const m = ANCHO_CAMINO / 2;
        g.lineStyle(1.4, 0xe0b43a, 0.75).strokeRect(q.x - m + 2, q.y - m + 2, ANCHO_CAMINO - 4, ANCHO_CAMINO - 4);
        g.lineStyle(1.2, 0xe0b43a, 0.6);
        g.lineBetween(q.x - m + 2, q.y - m + 2, q.x + m - 2, q.y + m - 2);
        g.lineBetween(q.x + m - 2, q.y - m + 2, q.x - m + 2, q.y + m - 2);
        // pasos de cebra a la salida de cada brazo del cruce
        g.fillStyle(0xe8e4da, 0.7);
        for (let k = -2; k <= 2; k++) {
          g.fillRect(q.x + k * 4 - 1, q.y - m - 7, 2, 5); g.fillRect(q.x + k * 4 - 1, q.y + m + 2, 2, 5);
          g.fillRect(q.x - m - 7, q.y + k * 4 - 1, 5, 2); g.fillRect(q.x + m + 2, q.y + k * 4 - 1, 5, 2);
        }
      }
    }
    // Escombros en la zona sin construir alrededor del cruce (fuera de la calle)
    for (const q of crucesVetados()) {
      const R = MAPA.vetoCruce;
      g.lineStyle(1.6, 0xd9a92e, 0.7);
      for (let a = 0; a < Math.PI * 2; a += 0.35) g.lineBetween(q.x + Math.cos(a) * R, q.y + Math.sin(a) * R, q.x + Math.cos(a + 0.17) * R, q.y + Math.sin(a + 0.17) * R);
      for (let i = 0; i < 150; i++) {
        const a = r() * Math.PI * 2, d = ANCHO_CAMINO / 2 + 4 + r() * (R - ANCHO_CAMINO / 2 - 8);
        const x = q.x + Math.cos(a) * d, y = q.y + Math.sin(a) * d;
        if (TODOS.some(t => distSegmento(x, y, t.a.x, t.a.y, t.b.x, t.b.y) < ANCHO_CAMINO / 2 + 3)) continue;
        const s2 = 2.5 + r() * 5.5, tono = [0x6b6258, 0x857a6c, 0x4f4740, 0x9a8f80][Math.floor(r() * 4)];
        g.fillStyle(0x000000, 0.25).fillRect(x - s2 / 2 + 1, y - s2 / 2 + 1, s2, s2 * 0.8);
        g.fillStyle(tono, 0.95).fillRect(x - s2 / 2, y - s2 / 2, s2, s2 * 0.8);
      }
    }

    // Núcleo: flechas tenues sobre el camino que marcan el sentido hacia la base
    if (T.terminus) {
      g.lineStyle(1.6, 0x38d6e8, 0.45);
      for (const R of RUTAS) R.tramos.forEach((t, i) => {
        const ux = (t.b.x - t.a.x) / t.l, uy = (t.b.y - t.a.y) / t.l, px = -uy, py = ux;
        const d0 = i === 0 ? 8 : ANCHO_CAMINO / 2 + 4, d1 = t.l - ANCHO_CAMINO / 2 - 4;
        for (let d = d0; d <= d1; d += 20) {
          const x = t.a.x + ux * d, y = t.a.y + uy * d;
          g.lineBetween(x - ux * 4 + px * 5, y - uy * 4 + py * 5, x + ux * 2, y + uy * 2);
          g.lineBetween(x - ux * 4 - px * 5, y - uy * 4 - py * 5, x + ux * 2, y + uy * 2);
        }
      });
    }

    // Rocas y matorrales (o esquirlas de hielo) repartidos fuera del camino
    for (let c = 0; c < D.cols; c++) {
      for (let f = 0; f < D.filas; f++) {
        if (CAMINO.has(c + ',' + f)) continue;
        const v = r();
        if (v > 0.34) continue;
        const ex = r() < 0.5 ? 6 : C - 6, ey = r() < 0.5 ? 6 : C - 6;
        const x = c * C + ex, y = f * C + ey;
        if (T.terminus) {
          if (v < 0.07) {
            // gabinete de servidores con luces
            const cx = c * C + C / 2 + (r() - 0.5) * 10, cy = c % 2 ? f * C + C / 2 : f * C + C / 2 + (r() - 0.5) * 10;
            g.fillStyle(0x000000, 0.35).fillRect(cx - 7 + 2, cy - 10 + 2, 14, 20);
            g.fillStyle(0x2a3244, 1).fillRect(cx - 7, cy - 10, 14, 20);
            g.lineStyle(1, 0x46526c, 1).strokeRect(cx - 7, cy - 10, 14, 20);
            for (let k = 0; k < 4; k++) { g.fillStyle(0x10141e, 1).fillRect(cx - 5, cy - 8 + k * 4.5, 10, 3); g.fillStyle(r() < 0.75 ? 0x38d6e8 : 0xff4a5a, 0.9).fillRect(cx + 2, cy - 7.5 + k * 4.5, 2, 2); }
          } else if (v < 0.16) {
            // nodo: anillo con punto
            g.lineStyle(1.2, 0x38d6e8, 0.4).strokeCircle(x, y, 3.5);
            g.fillStyle(0x38d6e8, 0.55).fillCircle(x, y, 1.4);
          } else if (v < 0.24) {
            // rejilla de ventilación
            g.fillStyle(0x141924, 1).fillRect(x - 6, y - 4, 12, 8);
            g.lineStyle(0.8, 0x3a4660, 1);
            for (let k = -4; k <= 4; k += 2) g.lineBetween(x + k, y - 3, x + k, y + 3);
          }
          continue;
        }
        if (T.ciudad) {
          if (v < 0.09) {
            // auto quemado
            const hz = r() < 0.5, cw = hz ? 15 : 8, ch = hz ? 8 : 15, cx = c * C + C / 2 + (r() - 0.5) * 12, cy = f * C + C / 2 + (r() - 0.5) * 12;
            g.fillStyle(COL.sombra, 0.25).fillRoundedRect(cx - cw / 2 + 1.5, cy - ch / 2 + 2, cw, ch, 2);
            g.fillStyle(0x4a3f38, 1).fillRoundedRect(cx - cw / 2, cy - ch / 2, cw, ch, 2);
            g.fillStyle(0x7a4a2a, 0.9).fillRect(cx - cw / 2 + 2, cy - ch / 2 + 2, cw - 4, ch - 4);
            g.fillStyle(0x2a2522, 1).fillRect(hz ? cx - 2 : cx - cw / 2 + 2, hz ? cy - ch / 2 + 2 : cy - 2, hz ? 4 : cw - 4, hz ? ch - 4 : 4);
          } else if (v < 0.2) {
            const n = 2 + Math.floor(r() * 3);
            for (let k = 0; k < n; k++) {
              const rx = x + (r() - 0.5) * 9, ry = y + (r() - 0.5) * 9, t = 1.8 + r() * 2.6;
              g.fillStyle(COL.sombra, 0.2).fillEllipse(rx + 1.2, ry + 1.6, t * 2.2, t * 1.4);
              poli(g, rx, ry, r() * 6, [[-t, -t * 0.6], [t, -t * 0.8], [t * 0.8, t * 0.7], [-t * 0.9, t * 0.5]], r() < 0.5 ? T.roca : T.rocaLuz, 1);
            }
          } else if (v < 0.28) {
            // grieta en el pavimento
            g.lineStyle(1, 0x55514a, 0.7);
            let px = x, py = y;
            for (let k = 0; k < 4; k++) { const nx = px + (r() - 0.3) * 9, ny = py + (r() - 0.5) * 9; g.lineBetween(px, py, nx, ny); px = nx; py = ny; }
          } else {
            for (let k = 0; k < 5; k++) {
              const a = -Math.PI / 2 + (r() - 0.5) * 2, l = 2 + r() * 3.5;
              g.lineStyle(1.1, T.mata[r() < 0.5 ? 0 : 1], 0.9).lineBetween(x, y, x + Math.cos(a) * l, y + Math.sin(a) * l);
            }
          }
          continue;
        }
        if (v < 0.2) {
          const n = 1 + Math.floor(r() * 3);
          for (let k = 0; k < n; k++) {
            const rx = x + (r() - 0.5) * 8, ry = y + (r() - 0.5) * 8, t = 2.5 + r() * 3;
            g.fillStyle(COL.sombra, 0.22).fillEllipse(rx + 1.5, ry + 2, t * 2.4, t * 1.7);
            g.fillStyle(T.roca, 1).fillEllipse(rx, ry, t * 2.2, t * 1.6);
            g.fillStyle(T.rocaLuz, 1).fillEllipse(rx - t * 0.3, ry - t * 0.3, t * 1.1, t * 0.7);
          }
        } else {
          for (let k = 0; k < 7; k++) {
            const a = r() * Math.PI * 2, l = 2 + r() * 4;
            g.lineStyle(1.2, T.mata[r() < 0.5 ? 0 : 1], 0.9).lineBetween(x, y, x + Math.cos(a) * l, y + Math.sin(a) * l);
          }
        }
      }
    }

    // Ruta aérea: línea punteada tenue, solo en escenarios con enemigos voladores
    if (MAPA.oleadas.some(o => o.some(q => recto(D.enemigos[q.tipo])))) {
      const n = Math.floor(AIRE.l / 12);
      g.fillStyle(T.rutaBorde, 0.5);
      for (let i = 2; i < n - 1; i++) {
        const k = i / n;
        g.fillCircle(AIRE.a.x + (AIRE.b.x - AIRE.a.x) * k, AIRE.a.y + (AIRE.b.y - AIRE.a.y) * k, 1.3);
      }
    }

    // Entradas: barreras a ambos lados del camino, en el borde por donde entra cada ruta (izquierda o arriba)
    const fin = PUNTOS[PUNTOS.length - 1];
    for (const R of RUTAS) {
      const p0 = R.puntos[0], p1 = R.puntos[1], horiz = Math.abs(p1.x - p0.x) >= Math.abs(p1.y - p0.y);
      for (const lado of [-1, 1]) {
        if (horiz) {
          const by = p0.y + lado * (ANCHO_CAMINO / 2 + 5);
          g.fillStyle(COL.sombra, 0.25).fillRect(2, by - 1, 14, 5);
          for (let k = 0; k < 4; k++) g.fillStyle(k % 2 ? 0xf2f2f2 : 0xc0392b, 1).fillRect(k * 3.5, by - 3, 3.5, 5);
        } else {
          const bx = p0.x + lado * (ANCHO_CAMINO / 2 + 5);
          g.fillStyle(COL.sombra, 0.25).fillRect(bx - 1, 2, 5, 14);
          for (let k = 0; k < 4; k++) g.fillStyle(k % 2 ? 0xf2f2f2 : 0xc0392b, 1).fillRect(bx - 3, k * 3.5, 5, 3.5);
        }
      }
    }

    if (T3D.on && T3D.ok.base) return;   // la base es un modelo 3D (base3D)
    // Base al centro: búnker redondo sobre el final del camino
    if (baseCentral()) {
      const cx = fin.x, cy = fin.y, R = RADIO_BASE;
      g.fillStyle(COL.sombra, 0.3).fillCircle(cx + 3, cy + 4, R);
      g.fillStyle(0x9a9ea3, 1).fillCircle(cx, cy, R);
      g.lineStyle(1.5, 0x55595e, 1).strokeCircle(cx, cy, R);
      for (let k = 0; k < 16; k++) {
        const a0 = k / 16 * Math.PI * 2, a1 = (k + 1) / 16 * Math.PI * 2;
        g.lineStyle(4, k % 2 ? 0x222222 : 0xf1c40f, 1);
        g.beginPath(); g.arc(cx, cy, R - 4, a0, a1); g.strokePath();
      }
      g.fillStyle(0xb9bdc2, 1).fillCircle(cx, cy, R - 8);
      g.lineStyle(1, 0x6f7378, 1).strokeCircle(cx, cy, R - 8);
      g.fillStyle(0x1f6fc2, 1).fillCircle(cx, cy, 7);
      g.fillStyle(0x8fc8ff, 1).fillCircle(cx - 2, cy - 2, 3);
      return;
    }
    // Base: búnker de hormigón en el borde derecho
    // v0.31: búnker más grande, con muros laterales y antena
    const bx = W - 36, by = fin.y - 32;
    g.fillStyle(COL.sombra, 0.3).fillRoundedRect(bx + 3, by + 5, 34, 64, 4);
    g.fillStyle(0x7d8186, 1).fillRect(bx - 6, by - 4, 10, 8).fillRect(bx - 6, by + 60, 10, 8);   // muros de contención
    g.fillStyle(0x9a9ea3, 1).fillRoundedRect(bx, by, 34, 64, 4);
    g.lineStyle(1.8, 0x55595e, 1).strokeRoundedRect(bx, by, 34, 64, 4);
    g.fillStyle(0xb9bdc2, 1).fillRect(bx + 6, by + 6, 22, 52);
    g.lineStyle(1, 0x6f7378, 1).strokeRect(bx + 6, by + 6, 22, 52);
    for (let k = 0; k < 8; k++) g.fillStyle(k % 2 ? 0x222222 : 0xf1c40f, 1).fillRect(bx, by + 16 + k * 4, 5, 4);
    g.fillStyle(0x3c4046, 1).fillRect(bx + 10, by + 10, 14, 4).fillRect(bx + 10, by + 50, 14, 4);   // ventilaciones
    g.fillStyle(0x15324f, 1).fillCircle(bx + 17, by + 32, 8);
    g.fillStyle(0x1f6fc2, 1).fillCircle(bx + 17, by + 32, 6);
    g.fillStyle(0x8fc8ff, 1).fillCircle(bx + 15.5, by + 30.5, 2.4);
  }

  // Repinta el terreno del escenario actual y ubica los rótulos
  function pintarMapa() {
    TM = TEMAS[MAPA.tema] || TEMAS.desierto;
    // Franjas sobrantes alrededor del campo: color del terreno oscurecido, en vez de negro (v0.29)
    { const c = TM.oscuro, k = 0.55, r = ((c >> 16) & 255) * k | 0, gg = ((c >> 8) & 255) * k | 0, b = (c & 255) * k | 0;
      const m = $('mapa'); if (m) m.style.background = 'rgb(' + r + ',' + gg + ',' + b + ')'; }
    gFondo.clear();
    dibujarFondo(gFondo);
    celdasDecor = decorCeldas(); firmaDecor = ''; 
    const fin = PUNTOS[PUNTOS.length - 1];
    // Un rótulo "ENTRADA" por ruta: sobre el camino si entra por la izquierda, al lado si entra por arriba
    for (const o of txtEntradas) o.destroy();
    txtEntradas = RUTAS.map(R => {
      const p0 = R.puntos[0], p1 = R.puntos[1], horiz = Math.abs(p1.x - p0.x) >= Math.abs(p1.y - p0.y);
      const o = escena.add.text(0, 0, 'ENTRADA', { fontFamily: 'system-ui, sans-serif', fontSize: '8px', fontStyle: 'bold', color: TM.texto }).setResolution(resTxt());
      if (horiz) o.setPosition(4, p0.y - 30); else o.setPosition(p0.x + 20, 3);
      return o;
    });
    if (baseCentral()) txtBase.setOrigin(0.5, 1).setPosition(fin.x, fin.y - RADIO_BASE - 3).setColor(TM.texto);
    else txtBase.setOrigin(1, 0).setPosition(W - 3, fin.y - 46).setColor(TM.texto);
  }

  function circuloPunteado(g, x, y, r, color, alfa, ancho) {
    g.lineStyle(ancho, color, alfa);
    const n = Math.max(16, Math.round(r / 3));
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2, a1 = ((i + 0.55) / n) * Math.PI * 2;
      g.beginPath(); g.arc(x, y, r, a0, a1); g.strokePath();
    }
  }
  function marcarAlcance(g, x, y, r, tipo) {
    g.fillStyle(COL.alcance[tipo], 0.16).fillCircle(x, y, r);
    circuloPunteado(g, x, y, r, 0x3a2a10, 0.55, 3);
    circuloPunteado(g, x, y, r, 0xffffff, 0.95, 1.4);
  }
  function enlace(g, x1, y1, x2, y2, alfa) {
    g.lineStyle(5, 0x3a2a10, 0.45 * alfa).lineBetween(x1, y1, x2, y2);
    g.lineStyle(2.5, COL.oro, alfa).lineBetween(x1, y1, x2, y2);
  }

  // Medidor de carga del combo: círculo entre las dos torres que se va llenando
  // Medidores de combo. Los que caen a menos de 14 px entre sí (racimos de torres) se dibujan como uno solo:
  // muestra la carga del más avanzado y "×n" con cuántos combos agrupa. Cada combo sigue cargando por su cuenta.
  let txtMedidores = [];
  function medidoresCombo(g) {
    const grupos = [];
    for (const en of G.enlaces || []) {
      if (en.trio) continue;
      const mx = (en.a.x + en.b.x) / 2, my = (en.a.y + en.b.y) / 2;
      let gr = grupos.find(q => Math.hypot(q.x - mx, q.y - my) < 14);
      if (!gr) { gr = { x: mx, y: my, sx: 0, sy: 0, ens: [] }; grupos.push(gr); }
      gr.ens.push(en); gr.sx += mx; gr.sy += my;
    }
    let usados = 0;
    for (const gr of grupos) {
      const n = gr.ens.length, mx = gr.sx / n, my = gr.sy / n;
      const k = Math.min(1, Math.max(...gr.ens.map(en => en.carga)));
      const R = n > 1 ? 8 : 7, r = n > 1 ? 5.8 : 4.6;   // el medidor agrupado es un poco más grande
      g.fillStyle(0x2a1c08, 0.9).fillCircle(mx, my, R);
      g.lineStyle(1, 0x000000, 0.5).strokeCircle(mx, my, R);
      if (k > 0) {
        g.lineStyle(n > 1 ? 2.4 : 3.2, k >= 1 ? 0xffffff : COL.oro, 1);
        g.beginPath(); g.arc(mx, my, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k); g.strokePath();
      }
      for (const en of gr.ens) {
        const hace = G.t - en.tDisparo;
        if (hace >= 0.4) continue;
        const q = hace / 0.4;
        g.lineStyle(3, 0xffffff, 1 - q).strokeCircle(mx, my, 7 + 16 * q);
        g.lineStyle(6, 0xffffff, 0.8 * (1 - q)).lineBetween(en.a.x, en.a.y, en.b.x, en.b.y);
      }
      if (n > 1 && escena) {
        let o = txtMedidores[usados];
        if (!o) {
          o = escena.add.text(0, 0, '', { fontFamily: 'system-ui, sans-serif', fontSize: '6px', fontStyle: 'bold', color: '#ffffff' }).setOrigin(0.5).setResolution(resTxt(3)).setDepth(3);
          txtMedidores.push(o);
        }
        if (o.text !== '×' + n) o.setText('×' + n);
        o.setPosition(mx, my + 0.3).setVisible(true);   // el número va dentro del medidor
        usados++;
      }
    }
    for (let i = usados; i < txtMedidores.length; i++) txtMedidores[i].setVisible(false);
  }

  // Marca del trío: un triangulito magenta en la esquina de cada una de las tres torres (así no tapa a los
  // medidores de combo). Se rellena a medida que se mejoran las tres; blanco y latiendo = listas para fusionar.
  function marcasTrio(g, en) {
    const ts = en.torres, tope = ts.reduce((s, t) => s + maxMejoras(t.tipo), 0) || 1;
    const k = Math.min(1, ts.reduce((s, t) => s + t.nivel, 0) / tope), late = (Math.sin(G.t * 6) + 1) / 2;
    for (const t of ts) {
      const x = t.x - 11, y = t.y - 11;
      g.fillStyle(0x2a0f24, 0.9).fillTriangle(x, y - 5.5, x - 5, y + 3.5, x + 5, y + 3.5);
      if (k >= 1) g.fillStyle(0xffffff, 0.6 + 0.4 * late).fillTriangle(x, y - 4, x - 3.6, y + 2.5, x + 3.6, y + 2.5);
      else if (k > 0) {
        const h = 6.5 * k;   // se llena de abajo hacia arriba
        g.fillStyle(0xff7ad9, 1).fillTriangle(x - 3.6 * (h / 6.5), y + 2.5 - h, x - 3.6, y + 2.5, x + 3.6, y + 2.5);
        g.fillStyle(0xff7ad9, 1).fillTriangle(x - 3.6 * (h / 6.5), y + 2.5 - h, x + 3.6 * (h / 6.5), y + 2.5 - h, x + 3.6, y + 2.5);
      }
      g.lineStyle(1.2, k >= 1 ? 0xffffff : 0xff7ad9, 1).strokeTriangle(x, y - 5.5, x - 5, y + 3.5, x + 5, y + 3.5);
    }
  }
  function medidorTrio(g, en) {
    const ts = en.torres, mx = (ts[0].x + ts[1].x + ts[2].x) / 3, my = (ts[0].y + ts[1].y + ts[2].y) / 3;
    const tope = ts.reduce((s, t) => s + maxMejoras(t.tipo), 0) || 1;
    const k = Math.min(1, ts.reduce((s, t) => s + t.nivel, 0) / tope), hace = k >= 1 ? (G.t % 1.2) : 9;
    g.fillStyle(0x2a0f24, 0.92).fillCircle(mx, my, 9);
    g.lineStyle(1, 0x000000, 0.5).strokeCircle(mx, my, 9);
    g.fillStyle(k >= 1 ? 0xffffff : 0xff7ad9, 0.95).fillTriangle(mx, my - 4.2, mx - 3.8, my + 2.6, mx + 3.8, my + 2.6);
    if (k > 0) {
      g.lineStyle(3.2, k >= 1 ? 0xffffff : 0xff7ad9, 1);
      g.beginPath(); g.arc(mx, my, 6.6, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k); g.strokePath();
    }
    if (hace < 0.5) {
      const q = hace / 0.5;
      g.lineStyle(3, 0xff7ad9, 1 - q).strokeCircle(mx, my, 9 + 24 * q);
      g.lineStyle(5, 0xffffff, 0.7 * (1 - q));
      for (const t of ts) g.lineBetween(mx, my, t.x, t.y);
    }
  }

  // Torres combo: losa grande oscura con borde dorado y su torreta propia
  function dibujarTorreCombo(g, t, alfa) {
    const x = t.x, y = t.y, a = t.ang, cs = Math.cos(a), sn = Math.sin(a), late = (Math.sin(G.t * 5 + x) + 1) / 2;
    const recien = t.tFuego != null && G.t - t.tFuego < 0.1;
    g.fillStyle(COL.sombra, 0.3 * alfa).fillRoundedRect(x - 15, y - 14, 36, 36, 6);
    g.fillStyle(0x3d4048, alfa).fillRoundedRect(x - 18, y - 18, 36, 36, 6);
    g.lineStyle(2, COL.oro, alfa).strokeRoundedRect(x - 18, y - 18, 36, 36, 6);
    g.lineStyle(1, 0xff7ad9, 0.7 * alfa).strokeRoundedRect(x - 15.5, y - 15.5, 31, 31, 5);
    if (t.tipo === 'rotativo') {
      g.fillStyle(0x2b2e30, alfa).fillCircle(x, y, 11);
      g.fillStyle(0x6b7a3e, alfa).fillCircle(x, y, 9);
      const giro = G.t * (t.activa ? 30 : 2);
      for (let i = 0; i < 6; i++) {
        const o = Math.sin(giro + i * 1.047) * 3.6;
        poli(g, x, y, a, caja(4, o - 0.9, 15, 1.8), 0x1a1c1e, alfa);
      }
      poli(g, x, y, a, caja(16, -4.6, 3, 9.2), 0x2b2e30, alfa);
      g.fillStyle(0x39421f, alfa).fillCircle(x, y, 4.5);
      if (recien) g.fillStyle(0xfff3a0, 0.95).fillCircle(x + cs * 21, y + sn * 21, 3.4);
    } else if (t.tipo === 'glacial') {
      g.lineStyle(3, COL.crioAzul, alfa).strokeCircle(x, y, 12);
      g.fillStyle(0x3a3350, alfa).fillCircle(x, y, 10.5);
      poli(g, x, y, a, caja(5, -3.4, 13, 6.8), 0x26202f, alfa);
      poli(g, x, y, a, caja(16, -4.6, 3, 9.2), COL.crioLuz, alfa);
      g.fillStyle(0xeaf8fd, alfa).fillCircle(x, y, 5 + late);
      g.fillStyle(COL.plasmaLuz, alfa).fillCircle(x, y, 2.6);
    } else if (t.tipo === 'domo') {
      g.fillStyle(0x56646e, alfa).fillCircle(x, y, 12);
      g.lineStyle(1.5, 0x2b343b, alfa).strokeCircle(x, y, 12);
      for (let i = 0; i < 4; i++) {
        const an = a + i * Math.PI / 2 + Math.PI / 4, px = x + Math.cos(an) * 6.5, py = y + Math.sin(an) * 6.5;
        g.fillStyle(0x15191c, alfa).fillCircle(px, py, 2.8);
        g.fillStyle(0xc0392b, alfa).fillCircle(px, py, 1.5);
      }
      g.lineStyle(1.6, 0xb87333, alfa).strokeCircle(x, y, 3.5);
      g.fillStyle(0xdfe8ff, alfa).fillCircle(x, y, 1.8);
    } else if (t.tipo === 'nucleo') {
      g.lineStyle(2.5, COL.crioAzul, alfa).strokeCircle(x, y, 12.5);
      g.fillStyle(0xeaf8fd, alfa).fillCircle(x, y, 10.5);
      for (let i = 0; i < 6; i++) {
        const an = i * 1.047 + G.t * 0.6;
        g.lineStyle(2, COL.crioAzul, alfa).lineBetween(x + Math.cos(an) * 4, y + Math.sin(an) * 4, x + Math.cos(an) * 10, y + Math.sin(an) * 10);
      }
      g.fillStyle(COL.crioLuz, alfa).fillCircle(x, y, 4 + late);
      g.fillStyle(0xffffff, alfa).fillCircle(x - 1, y - 1, 1.6);
    } else if (t.tipo === 'artilleria') {
      g.fillStyle(0x3d474e, alfa).fillCircle(x, y, 12.5);
      poli(g, x, y, a, caja(-11, -11, 22, 22), COL.misil, alfa, COL.misilOsc, 1.3);
      for (let i = 0; i < 8; i++) {
        const fx = -6 + (i % 4) * 4.2, fy = i < 4 ? -4 : 4, px = x + fx * cs - fy * sn, py = y + fx * sn + fy * cs;
        g.fillStyle(0x15191c, alfa).fillCircle(px, py, 1.9);
        g.fillStyle(0xc0392b, alfa).fillCircle(px, py, 1);
      }
      if (recien) poli(g, x, y, a, [[-11, -7], [-19, 0], [-11, 7]], 0xffc24a, 0.9);
    } else if (t.tipo === 'tesla') {
      g.fillStyle(0x33373d, alfa).fillCircle(x, y, 12.5);
      for (const r of [11, 8.5, 6]) g.lineStyle(2, 0xb87333, alfa).strokeCircle(x, y, r);
      g.fillStyle(0xdfe8ff, alfa).fillCircle(x, y, 4);
      if (t.activa && late > 0.5) {
        for (let i = 0; i < 5; i++) {
          const an = G.t * 11 + i * 1.257;
          g.lineStyle(1.4, 0xfff07a, 0.9 * alfa).lineBetween(x, y, x + Math.cos(an) * 15, y + Math.sin(an) * 15);
        }
      }
    } else if (t.tipo === 'prismatico') {
      g.fillStyle(0x3b3236, alfa).fillCircle(x, y, 12);
      for (const h of [t.haz, ...(t.hacesExtra || [])]) if (h && t.activa) poli(g, x, y, h.ang, caja(4, -1.8, 13, 3.6), 0x22191c, alfa);
      if (!t.activa) for (let i = 0; i < 3; i++) poli(g, x, y, i * 2.094 - 1.571, caja(4, -1.8, 13, 3.6), 0x22191c, alfa);
      g.fillStyle(0x8a2f2f, alfa).fillTriangle(x, y - 7, x - 6.2, y + 4.5, x + 6.2, y + 4.5);
      g.fillStyle(0xff9a9a, alfa).fillTriangle(x, y - 3.5, x - 3, y + 2.3, x + 3, y + 2.3);
    } else if (t.tipo === 'minero') {
      g.fillStyle(0x6d6340, alfa).fillCircle(x, y, 12);
      g.lineStyle(1.4, 0x37311c, alfa).strokeCircle(x, y, 12);
      g.fillStyle(0x4a4329, alfa).fillRect(x - 6, y - 6, 12, 12);
      g.fillStyle(recien ? 0xffd23f : 0x2a2615, alfa).fillRect(x - 4.5, y - 1, 9, 2);
      for (let i = 0; i < 5; i++) {
        const an = i * 1.257 + 0.3, mx = x + Math.cos(an) * 9.5, my = y + Math.sin(an) * 9.5;
        g.fillStyle(0x2b2a20, alfa).fillCircle(mx, my, 2.3);
        g.fillStyle(0xc0392b, alfa).fillCircle(mx, my, 0.9);
      }
    } else if (t.tipo === 'criobomba') {
      g.fillStyle(0x3d474e, alfa).fillCircle(x, y, 12.5);
      g.lineStyle(2, COL.crioAzul, alfa).strokeCircle(x, y, 12.5);
      poli(g, x, y, a, caja(-9, -8, 18, 16), 0x6b8a99, alfa, COL.misilOsc, 1.2);
      for (const fy of [-4, 0, 4]) {
        const px = x + 4 * cs - fy * sn, py = y + 4 * sn + fy * cs;
        g.fillStyle(0x15191c, alfa).fillCircle(px, py, 2);
        g.fillStyle(COL.crioLuz, alfa).fillCircle(px, py, 1.1);
      }
    } else {
      // Reactor: núcleo que late, anillo de cobre y emisor
      g.lineStyle(2.4, 0xb87333, alfa).strokeCircle(x, y, 12);
      g.fillStyle(0x2a0f24, alfa).fillCircle(x, y, 10.5);
      poli(g, x, y, a, caja(4, -2.6, 15, 5.2), 0x22191c, alfa);
      g.fillStyle(0xff7ad9, (0.55 + 0.4 * late) * alfa).fillCircle(x, y, 7);
      g.fillStyle(0xffffff, alfa).fillCircle(x, y, 3 + late);
      g.fillStyle(0xff3b3b, alfa).fillCircle(x + cs * 18, y + sn * 18, 2.6);
    }
  }

  // v0.32 — Base de cada torre: forma (lados/círculo/cuadrado), colores de la losa y acento del tipo
  const BASE_TORRE = {
    ametralladora: { color: 0x8f927f, luz: 0xa9ac97, acento: 0x8c9b58 },
    crio:          { circulo: true, color: 0x8d9aa3, luz: 0xb4c6d0, acento: 0x7fd8ff },
    plasma:        { lados: 8, giro: Math.PI / 8, esc: 1.06, color: 0x8b879b, luz: 0xa8a3bb, acento: 0xb98bff },
    misiles:       { lados: 6, giro: 0, esc: 1.1, color: 0x8a9296, luz: 0xa6aeb2, acento: 0xff8a3a },
    minas:         { circulo: true, color: 0x8f8a6c, luz: 0xa9a382, acento: 0xd9b84a },
    laser:         { lados: 4, giro: 0, esc: 1.32, color: 0x8e8688, luz: 0xa89fa1, acento: 0xff4d4d },
    rayo:          { lados: 6, giro: Math.PI / 6, esc: 1.1, color: 0x8a8580, luz: 0xa49e98, acento: 0xd08a4a }
  };
  // v0.37 — Piezas que se suman a la torreta según la etapa de mejoras (1: ~30%, 2: ~60%, 3: máximo)
  function adornosTorre(g, t, x, y, etapa, alfa, capa) {
    if (!etapa) return;
    const a = t.ang || 0, cs = Math.cos(a), sn = Math.sin(a), tp = t.tipo;
    const rot = (px, py) => ({ x: x + px * cs - py * sn, y: y + px * sn + py * cs });
    if (capa === 'debajo') {
      if (tp === 'misiles' && etapa >= 2) {   // dos módulos laterales con dos tubos cada uno
        for (const sy of [-1, 1]) {
          poli(g, x, y, a, caja(-5, sy > 0 ? 8 : -12, 12, 4), COL.misil, alfa, COL.misilOsc, 1);
          for (const tx of [0, 5]) { const p = rot(tx, sy * 10); g.fillStyle(0x15191c, alfa).fillCircle(p.x, p.y, 1.6); g.fillStyle(0xc0392b, alfa).fillCircle(p.x, p.y, 0.8); }
        }
      }
      if (tp === 'crio' && etapa >= 2) for (let i = 0; i < 4; i++) { const an = i * Math.PI / 2; poli(g, x, y, an, caja(7, -1.6, 6, 3.2), 0x5f7f92, alfa, 0x2d4654, 0.8); poli(g, x, y, an, caja(12, -1, 2, 2), COL.hielo, alfa); }
      if (tp === 'ametralladora' || tp === undefined) {
        if (etapa >= 1) for (const sy of [-1, 1]) poli(g, x, y, a, caja(-6, sy > 0 ? 6.5 : -9.5, 10, 3), COL.olivaOsc, alfa);   // placas de blindaje
        if (etapa >= 3) { poli(g, x, y, a, caja(-10, -2.5, 4, 5), 0x6b5a2a, alfa); g.fillStyle(0xd9b84a, alfa); for (let k = 0; k < 3; k++) { const p = rot(-9 + k * 1.2, 3.5 + k * 1.2); g.fillRect(p.x - 0.8, p.y - 0.8, 1.6, 1.6); } }   // caja y cinta de munición
      }
      return;
    }
    // encima
    if (tp === 'ametralladora' && etapa >= 2) { const p = rot(-1, -5.5); g.fillStyle(0x15171a, alfa).fillCircle(p.x, p.y, 1.8); g.fillStyle(0x7fd8ff, alfa).fillCircle(p.x, p.y, 0.9); }   // mira
    if (tp === 'laser') {
      if (etapa >= 1) { g.lineStyle(1.1, 0x5a2a2a, alfa); for (const d of [5, 8, 11]) { const p1 = rot(d, -3.6), p2 = rot(d, 3.6); g.lineBetween(p1.x, p1.y, p2.x, p2.y); } }   // aletas de enfriamiento
      if (etapa >= 2) { const p = rot(16, 0); g.lineStyle(1.2, 0xff8a8a, 0.9 * alfa).strokeCircle(p.x, p.y, 3.6); }
      if (etapa >= 3) { const k = (Math.sin(G.t * 8 + x) + 1) / 2; g.fillStyle(0xff3b3b, (0.25 + 0.3 * k) * alfa).fillCircle(x, y, 5.5); }
    }
    if (tp === 'plasma') {
      if (etapa >= 2) { const an = G.t * 2.5 + x; g.lineStyle(1.2, COL.plasmaLuz, 0.7 * alfa).strokeEllipse(x, y, 22, 9 + 3 * Math.sin(an)); }
      if (etapa >= 3) for (let i = 0; i < 3; i++) { const an = G.t * 3 + i * 2.094; g.fillStyle(0xffffff, 0.9 * alfa).fillCircle(x + Math.cos(an) * 11, y + Math.sin(an) * 4.5, 1.2); }
    }
    if (tp === 'rayo') {
      if (etapa >= 1) g.lineStyle(1.4, 0x8a5a2a, alfa).strokeCircle(x, y, 10.8);
      if (etapa >= 2) for (let i = 0; i < 3; i++) { const an = i * 2.094 + 0.3, px = x + Math.cos(an) * 12, py = y + Math.sin(an) * 12; g.fillStyle(0x33373d, alfa).fillCircle(px, py, 2.6); g.fillStyle(0xb87333, alfa).fillCircle(px, py, 1.6); }
      if (etapa >= 3 && Math.sin(G.t * 11 + x) > 0.6) { const an = G.t * 9; g.lineStyle(1, 0xfff07a, 0.8 * alfa).lineBetween(x + Math.cos(an) * 5, y + Math.sin(an) * 5, x + Math.cos(an + 0.5) * 12, y + Math.sin(an + 0.5) * 12); }
    }
    if (tp === 'minas' && etapa >= 2) for (let i = 0; i < 2; i++) { const an = i * Math.PI + 1.55, mx = x + Math.cos(an) * 6.8, my = y + Math.sin(an) * 6.8; g.fillStyle(0x2b2a20, alfa).fillCircle(mx, my, 2.4); g.fillStyle(0xc0392b, alfa).fillCircle(mx, my, 0.9); }
    if (tp === 'minas' && etapa >= 3) { g.lineStyle(1, 0x2a2615, alfa).lineBetween(x + 4, y - 4, x + 9, y - 11); g.fillStyle(Math.sin(G.t * 4) > 0 ? 0xff3b3b : 0x5a1a1a, alfa).fillCircle(x + 9, y - 11, 1.4); }   // antena
    if (tp === 'misiles' && etapa >= 3) { const p = rot(-3, 0); g.fillStyle(0x15191c, alfa).fillRect(p.x - 1, p.y - 1, 2, 2); g.lineStyle(1, 0x15191c, alfa); const q = rot(-6, 0); g.lineBetween(p.x, p.y, q.x, q.y); g.fillStyle(0x5cff8a, alfa).fillCircle(q.x, q.y, 1.1); }   // radar
    if (tp === 'crio' && etapa >= 3) { const k = (Math.sin(G.t * 3 + x) + 1) / 2; g.lineStyle(1, 0xeaf8fd, (0.4 + 0.3 * k) * alfa); for (let i = 0; i < 6; i++) { const an = i * Math.PI / 3 + G.t * 0.5; g.lineBetween(x + Math.cos(an) * 9.5, y + Math.sin(an) * 9.5, x + Math.cos(an) * 12, y + Math.sin(an) * 12); } }
  }
  function dibujarTorre(g, t, alfa) {
    const dn = G.t - (t.tNace == null ? -9 : t.tNace);
    if (dn >= 0 && dn < 0.5 && alfa >= 1) { const q = dn / 0.5; g.lineStyle(2.5 * (1 - q), 0xffffff, 0.9 * (1 - q)).strokeCircle(t.x, t.y, 14 + 16 * q); }
    if (D.torres[t.tipo].combo && es3D(t)) {
      // Fusionada en 3D: aura en el suelo, chispas que orbitan por detrás y por delante, y estrellas al frente de la base
      const late = (Math.sin(G.t * 3 + t.x) + 1) / 2, x = t.x, y = t.y, h = T3D.g;
      g.fillStyle(0xff3fc0, (0.05 + 0.07 * late) * alfa).fillEllipse(x, y + 1, 54 + 3 * late, 45 + 2 * late);
      g.lineStyle(1.1, 0xff7ad9, (0.25 + 0.35 * late) * alfa).strokeEllipse(x, y + 1, 54 + 3 * late, 45 + 2 * late);
      sprite3D(t, etapaDe(t), alfa);
      for (let i = 0; i < 2; i++) {
        const an = G.t * 2.2 + i * Math.PI + x * 0.01, q = Math.sin(an) > 0 ? h : g, ox = x + Math.cos(an) * 28, oy = y + 1 + Math.sin(an) * 23;
        q.fillStyle(0xff7ad9, 0.35 * alfa).fillCircle(ox, oy, 3.2); q.fillStyle(0xffe0f5, 0.95 * alfa).fillCircle(ox, oy, 1.4);
      }
      const nf = (t.niv && t.niv.nivelFusion) || 0;
      for (let i = 0; i < nf; i++) {
        const sx = x - (nf - 1) * 4.5 + i * 9, sy = y + 16;
        const pts = Array.from({ length: 10 }, (_, k) => { const an = -Math.PI / 2 + k * Math.PI / 5, r = k % 2 ? 1.8 : 4.2; return { x: sx + Math.cos(an) * r, y: sy + Math.sin(an) * r }; });
        h.fillStyle(0xffd23f, alfa).fillPoints(pts, true); h.lineStyle(0.9, 0x5a3a00, alfa).strokePoints(pts, true);
      }
      return;
    }
    if (D.torres[t.tipo].combo) {
      // Torre combo: se dibuja al mismo tamaño que las demás (30 px) y se distingue por un aura magenta que late
      const late = (Math.sin(G.t * 3 + t.x) + 1) / 2;
      g.fillStyle(0xff7ad9, (0.10 + 0.12 * late) * alfa).fillCircle(t.x, t.y, 19 + 2 * late);
      g.lineStyle(1.2, 0xff7ad9, (0.35 + 0.35 * late) * alfa).strokeCircle(t.x, t.y, 19 + 2 * late);
      g.save();
      g.translateCanvas(t.x, t.y);
      g.scaleCanvas(30 / 36, 30 / 36);
      dibujarTorreCombo(g, Object.assign({}, t, { x: 0, y: 0 }), alfa);
      g.restore();
      // v0.32: dos chispas que orbitan y una estrella por cada nivel de fusión comprado
      for (let i = 0; i < 2; i++) {
        const an = G.t * 2.2 + i * Math.PI + t.x * 0.01, ox = t.x + Math.cos(an) * 20, oy = t.y + Math.sin(an) * 20;
        g.fillStyle(0xff7ad9, 0.35 * alfa).fillCircle(ox, oy, 3.2);
        g.fillStyle(0xffe0f5, 0.95 * alfa).fillCircle(ox, oy, 1.4);
      }
      const nf = (t.niv && t.niv.nivelFusion) || 0;
      for (let i = 0; i < nf; i++) {
        const sx = t.x - (nf - 1) * 4 + i * 8, sy = t.y - 19;
        const pts = Array.from({ length: 10 }, (_, k) => { const an = -Math.PI / 2 + k * Math.PI / 5, r = k % 2 ? 1.6 : 3.8; return { x: sx + Math.cos(an) * r, y: sy + Math.sin(an) * r }; });
        g.fillStyle(0xffd23f, alfa).fillPoints(pts, true);
        g.lineStyle(0.8, 0x5a3a00, alfa).strokePoints(pts, true);
      }
      return;
    }
    const x = t.x, y = t.y, crio = t.tipo === 'crio';
    // v0.32: base de forma propia por tipo, que crece y se adorna con las mejoras
    const max = maxMejoras(t.tipo) || 1, prog = Math.min(1, (t.nivel || 0) / max), etapa = prog >= 1 ? 3 : prog >= 0.6 ? 2 : prog >= 0.3 ? 1 : 0;
    const B = BASE_TORRE[t.tipo] || BASE_TORRE.ametralladora, R = 15 + etapa * 0.8;
    const forma = (r, dx, dy) => B.lados ? Array.from({ length: B.lados }, (_, i) => { const an = B.giro + i * Math.PI * 2 / B.lados; return { x: x + dx + Math.cos(an) * r, y: y + dy + Math.sin(an) * r }; }) : null;
    const losa = (r, dx, dy, col, a2, borde, gr) => {
      const pts = forma(r, dx, dy);
      if (pts) { g.fillStyle(col, a2).fillPoints(pts, true); if (borde != null) g.lineStyle(gr, borde, a2).strokePoints(pts, true); }
      else if (B.circulo) { g.fillStyle(col, a2).fillCircle(x + dx, y + dy, r); if (borde != null) g.lineStyle(gr, borde, a2).strokeCircle(x + dx, y + dy, r); }
      else { const h = r; g.fillStyle(col, a2).fillRoundedRect(x + dx - h, y + dy - h, h * 2, h * 2, 5); if (borde != null) g.lineStyle(gr, borde, a2).strokeRoundedRect(x + dx - h, y + dy - h, h * 2, h * 2, 5); }
    };
    const rL = B.lados ? R * B.esc : B.circulo ? R * 0.98 : R;
    const tres = es3D(t), gSuelo = g;
    if (tres) {
      if (t.tipo === 'crio' && t.activa) { const k = (Math.sin(G.t * 6) + 1) / 2; g.lineStyle(2, 0xbfeeff, 0.35 + 0.4 * k).strokeEllipse(x, y + 1, 42 + k * 5, 35 + k * 4); }
      sprite3D(t, etapa, alfa); g = T3D.g;
    } else {
    losa(rL, 2, 3, COL.sombra, 0.25 * alfa);
    losa(rL, 0, 0, B.color, alfa, COL.losaBorde, 1.5);
    losa(rL - 3.5, 0, 0, B.luz, 0.55 * alfa, null, 0);
    // Franja de color del tipo: aparece con la primera etapa y se ensancha
    if (etapa >= 1) { g.lineStyle(1 + etapa * 0.6, B.acento, 0.9 * alfa); const pts = forma(rL - 1.2, 0, 0); if (pts) g.strokePoints(pts, true); else if (B.circulo) g.strokeCircle(x, y, rL - 1.2); else g.strokeRoundedRect(x - rL + 1.2, y - rL + 1.2, (rL - 1.2) * 2, (rL - 1.2) * 2, 4); }
    // Pernos o placas en las esquinas
    g.fillStyle(etapa >= 2 ? B.acento : COL.losaBorde, alfa);
    for (let i = 0; i < 4; i++) { const an = Math.PI / 4 + i * Math.PI / 2, rr = rL * (B.circulo ? 0.78 : 0.82); g.fillCircle(x + Math.cos(an) * rr, y + Math.sin(an) * rr, etapa >= 2 ? 2 : 1.3); }

    // v0.37: la torreta crece un poco con cada etapa y suma piezas (adornosTorre)
    const escT = 1 + etapa * 0.07;
    g.save(); g.translateCanvas(x, y); g.scaleCanvas(escT, escT); g.translateCanvas(-x, -y);
    adornosTorre(g, t, x, y, etapa, alfa, 'debajo');
    if (t.tipo === 'plasma') {
      // Emisor de plasma: cañón corto y grueso con núcleo violeta que late
      const a = t.ang, late = (Math.sin(G.t * 5 + x) + 1) / 2;
      const recien = t.tFuego != null && G.t - t.tFuego < 0.12;
      g.fillStyle(COL.sombra, 0.3 * alfa).fillCircle(x + 1.5, y + 2.5, 10);
      g.fillStyle(0x3a3350, alfa).fillCircle(x, y, 10);
      g.lineStyle(1, COL.plasmaOsc, alfa).strokeCircle(x, y, 10);
      poli(g, x, y, a, caja(3, -3.4, 12, 6.8), 0x26202f, alfa);
      poli(g, x, y, a, caja(13, -4.4, 3, 8.8), COL.plasma, alfa);
      poli(g, x, y, a, [[-7, -4], [-3, -7.5], [4, -7.5], [8, -4], [8, 4], [4, 7.5], [-3, 7.5], [-7, 4]], COL.plasma, alfa, COL.plasmaOsc, 1.2);
      const cs = Math.cos(a), sn = Math.sin(a);
      g.fillStyle(COL.plasmaLuz, alfa).fillCircle(x, y, 3.4 + late * 0.8);
      g.fillStyle(0xffffff, 0.9 * alfa).fillCircle(x, y, 1.5);
      g.fillStyle(recien ? 0xffffff : COL.plasmaLuz, (recien ? 1 : 0.55 + 0.3 * late) * alfa).fillCircle(x + cs * 16.5, y + sn * 16.5, recien ? 4.5 : 2.4);
    } else if (t.tipo === 'misiles') {
      // Lanzador: caja giratoria con cuatro tubos
      const a = t.ang;
      const recien = t.tFuego != null && G.t - t.tFuego < 0.15;
      g.fillStyle(COL.sombra, 0.3 * alfa).fillCircle(x + 1.5, y + 2.5, 9.5);
      g.fillStyle(0x3d474e, alfa).fillCircle(x, y, 9.5);
      g.lineStyle(1, COL.misilOsc, alfa).strokeCircle(x, y, 9.5);
      poli(g, x, y, a, caja(-8, -7.5, 17, 15), COL.misil, alfa, COL.misilOsc, 1.2);
      poli(g, x, y, a, caja(-8, -1, 17, 2), COL.misilOsc, alfa);
      poli(g, x, y, a, caja(-8, -7.5, 3, 15), 0x3d474e, alfa);
      for (const [tx, ty] of [[4, -4.4], [4, 4.4], [-2, -4.4], [-2, 4.4]]) {
        const cs = Math.cos(a), sn = Math.sin(a), px = x + tx * cs - ty * sn, py = y + tx * sn + ty * cs;
        g.fillStyle(0x15191c, alfa).fillCircle(px, py, 2.5);
        g.fillStyle(0xc0392b, alfa).fillCircle(px, py, 1.3);
      }
      if (recien) poli(g, x, y, a, [[-9, -5], [-16, 0], [-9, 5]], 0xffc24a, 0.9);
    } else if (t.tipo === 'minas') {
      // Minadora: tambor con escotilla y minas listas alrededor
      const recien = t.tFuego != null && G.t - t.tFuego < 0.25;
      g.fillStyle(COL.sombra, 0.3 * alfa).fillCircle(x + 1.5, y + 2.5, 9.5);
      g.fillStyle(0x6d6340, alfa).fillCircle(x, y, 9.5);
      g.lineStyle(1.2, 0x37311c, alfa).strokeCircle(x, y, 9.5);
      g.fillStyle(0x4a4329, alfa).fillRect(x - 4.5, y - 4.5, 9, 9);
      g.lineStyle(1, 0x2a2615, alfa).strokeRect(x - 4.5, y - 4.5, 9, 9);
      g.fillStyle(recien ? 0xffd23f : 0x2a2615, alfa).fillRect(x - 3, y - 0.8, 6, 1.6);
      for (let i = 0; i < 3; i++) {
        const an = i * 2.094 + 0.5, mx = x + Math.cos(an) * 6.8, my = y + Math.sin(an) * 6.8;
        g.fillStyle(0x2b2a20, alfa).fillCircle(mx, my, 2.4);
        g.fillStyle(0xc0392b, alfa).fillCircle(mx, my, 0.9);
      }
    } else if (t.tipo === 'laser') {
      // Láser: torreta con cañón largo y lente roja
      const a = t.ang, cs = Math.cos(a), sn = Math.sin(a), on = !!(t.haz && t.activa);
      g.fillStyle(COL.sombra, 0.3 * alfa).fillCircle(x + 1.5, y + 2.5, 9.5);
      g.fillStyle(0x3b3236, alfa).fillCircle(x, y, 9.5);
      g.lineStyle(1, 0x1c1719, alfa).strokeCircle(x, y, 9.5);
      poli(g, x, y, a, caja(0, -2.2, 16, 4.4), 0x22191c, alfa);
      poli(g, x, y, a, caja(13, -3, 3, 6), 0x5a2a2a, alfa);
      poli(g, x, y, a, [[-6, -6], [4, -5], [6, 0], [4, 5], [-6, 6], [-8, 0]], 0x8a2f2f, alfa, 0x3a1414, 1.1);
      g.fillStyle(on ? 0xffffff : 0xff6b6b, alfa).fillCircle(x, y, on ? 3 : 2.4);
      g.fillStyle(on ? 0xff3b3b : 0xff8a8a, alfa).fillCircle(x + cs * 16, y + sn * 16, on ? 3.2 : 1.8);
    } else if (t.tipo === 'rayo') {
      // Bobina de Tesla: anillos de cobre y esfera que chisporrotea
      const late = (Math.sin(G.t * 7 + x) + 1) / 2, recien = t.tFuego != null && G.t - t.tFuego < 0.15;
      g.fillStyle(COL.sombra, 0.3 * alfa).fillCircle(x + 1.5, y + 2.5, 10);
      g.fillStyle(0x33373d, alfa).fillCircle(x, y, 10);
      g.lineStyle(2.2, 0xb87333, alfa).strokeCircle(x, y, 8);
      g.lineStyle(2, 0xd08a4a, alfa).strokeCircle(x, y, 5.6);
      g.fillStyle(0xdfe8ff, alfa).fillCircle(x, y, 3.6);
      g.fillStyle(0xffffff, alfa).fillCircle(x - 1, y - 1, 1.3);
      if (recien || (t.activa && late > 0.85)) {
        for (let i = 0; i < 4; i++) {
          const an = G.t * 13 + i * 1.57;
          g.lineStyle(1.3, 0xfff07a, 0.9 * alfa).lineBetween(x, y, x + Math.cos(an) * 11, y + Math.sin(an) * 11);
        }
      }
    } else if (!crio) {
      const a = t.ang, doble = t.s && t.s.doble;
      const disparando = t.tFuego != null && G.t - t.tFuego < 0.06;
      g.fillStyle(COL.sombra, 0.3 * alfa).fillCircle(x + 1.5, y + 2.5, 9.5);
      g.fillStyle(0x4a5530, alfa).fillCircle(x, y, 9.5);
      g.lineStyle(1, COL.olivaOsc, alfa).strokeCircle(x, y, 9.5);
      // Cañones
      if (doble) {
        poli(g, x, y, a, caja(3, -4.6, 13, 3), COL.acero, alfa);
        poli(g, x, y, a, caja(3, 1.6, 13, 3), COL.acero, alfa);
        poli(g, x, y, a, caja(15, -5.2, 2.5, 4.2), 0x15171a, alfa);
        poli(g, x, y, a, caja(15, 1, 2.5, 4.2), 0x15171a, alfa);
      } else {
        poli(g, x, y, a, caja(3, -1.7, 14, 3.4), COL.acero, alfa);
        poli(g, x, y, a, caja(16, -2.6, 2.5, 5.2), 0x15171a, alfa);
      }
      // Torreta
      poli(g, x, y, a, [[-7, -5], [-5, -7], [4, -7], [7, -4], [7, 4], [4, 7], [-5, 7], [-7, 5]], COL.oliva, alfa, COL.olivaOsc, 1.2);
      poli(g, x, y, a, caja(-6, -3, 3, 6), 0x55622f, alfa);
      const cs = Math.cos(a), sn = Math.sin(a);
      g.fillStyle(0x8c9b58, alfa).fillCircle(x - cs * 0.5, y - sn * 0.5, 2.6);
      g.lineStyle(1, COL.olivaOsc, alfa).strokeCircle(x - cs * 0.5, y - sn * 0.5, 2.6);
      if (disparando) {
        for (const oy of doble ? [-3.1, 3.1] : [0]) {
          poli(g, x, y, a, [[18, oy - 3], [27, oy], [18, oy + 3]], 0xfff3a0, 1);
          poli(g, x, y, a, [[18, oy - 1.5], [23, oy], [18, oy + 1.5]], 0xffffff, 1);
        }
      }
    } else {
      // Boquillas en diagonal y estanque criogénico al centro
      for (let i = 0; i < 4; i++) {
        const a = Math.PI / 4 + i * Math.PI / 2;
        poli(g, x, y, a, caja(6, -2.2, 7, 4.4), 0x5f7f92, alfa, 0x2d4654, 1);
        poli(g, x, y, a, caja(12, -1.4, 2.5, 2.8), COL.hielo, alfa);
      }
      g.fillStyle(COL.sombra, 0.3 * alfa).fillCircle(x + 1.5, y + 2.5, 9);
      g.fillStyle(0xeaf8fd, alfa).fillCircle(x, y, 8.5);
      g.lineStyle(2, COL.crioAzul, alfa).strokeCircle(x, y, 8.5);
      g.fillStyle(COL.crioLuz, alfa).fillCircle(x, y, 4.8);
      g.fillStyle(0xffffff, 0.9 * alfa).fillCircle(x - 2.6, y - 2.8, 1.7);
      if (t.activa) {
        const k = (Math.sin(G.t * 6) + 1) / 2;
        g.lineStyle(1.5, 0xffffff, 0.35 + 0.4 * k).strokeCircle(x, y, 11 + k * 2);
      }
    }
    adornosTorre(g, t, x, y, etapa, alfa, 'encima');
    g.restore();
    }
    // Marcas de mejora: un punto dorado por cada mejora comprada
    const n = t.nivel || 0;
    for (let i = 0; i < n; i++) {
      const px = x - (n - 1) * 1.5 + i * 3;
      g.fillStyle(0x3a2a10, alfa).fillRect(px - 1.5, y + 10, 3, 3.6);
      g.fillStyle(COL.oro, alfa).fillRect(px - 0.9, y + 10.6, 1.8, 2.4);
    }
    // Al máximo: borde dorado que brilla
    if (etapa === 3 && !t.berserk && !tres) {
      const k = (Math.sin(G.t * 2.5 + x) + 1) / 2;
      g.lineStyle(1.4, COL.oro, (0.5 + 0.4 * k) * alfa);
      const pts = forma(rL + 1.5, 0, 0); if (pts) g.strokePoints(pts, true); else if (B.circulo) g.strokeCircle(x, y, rL + 1.5); else g.strokeRoundedRect(x - rL - 1.5, y - rL - 1.5, (rL + 1.5) * 2, (rL + 1.5) * 2, 6);
    }
    // Berserk: marco rojo que late, medidor de carga alrededor y destello al disparar
    if (t.berserk) {
      const k = (Math.sin(G.t * 5) + 1) / 2, c = Math.min(1, t.bCarga || 0), hace = G.t - (t.tBerserk == null ? -9 : t.tBerserk);
      if (tres) {   // en 3D, un aro en el suelo que rodea la base y no tapa el modelo
        gSuelo.fillStyle(0xff4a2a, (0.16 + 0.12 * k) * alfa).fillEllipse(x, y + 1, 58, 48);
        gSuelo.lineStyle(2, 0xff4a2a, (0.5 + 0.45 * k) * alfa).strokeEllipse(x, y + 1, 56, 46);
        if (c > 0) {
          gSuelo.lineStyle(3, c >= 1 ? 0xffffff : 0xffa04a, alfa); let ax = x, ay = y - 22;
          for (let i = 1; i <= 32 * c; i++) { const an = -Math.PI / 2 + i / 32 * Math.PI * 2, bx = x + Math.cos(an) * 28, by = y + 1 + Math.sin(an) * 23; gSuelo.lineBetween(ax, ay, bx, by); ax = bx; ay = by; }
        }
      } else g.lineStyle(1.6, 0xff4a2a, (0.45 + 0.45 * k) * alfa).strokeRoundedRect(x - 16.5, y - 16.5, 33, 33, 6);
      if (c > 0 && !tres) {
        g.lineStyle(2.4, c >= 1 ? 0xffffff : 0xff7a3a, alfa);
        g.beginPath(); g.arc(x, y, 20, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * c); g.strokePath();
      }
      if (hace >= 0 && hace < 0.45) {
        const q = hace / 0.45;
        g.lineStyle(3, 0xff6a3a, 1 - q).strokeCircle(x, y, 18 + 22 * q);
      }
    }
  }

  // v0.30 — Lectura de enemigos: escala del dibujo y color de identidad por tipo (marca en el suelo)
  const ESC_ENEMIGO = { soldado: 1.35, corredor: 1.35, blindado: 1.3, dron: 1.3, infiltrador: 1.35, calefactor: 1.25, nodriza: 1.2, saboteador: 1.25, jefe: 1.15, jefeFinal: 1.2 };
  const RADIO_MARCA = { soldado: 8, corredor: 9, blindado: 12, dron: 10, infiltrador: 8, calefactor: 11, nodriza: 17, saboteador: 11, jefe: 20, jefeFinal: 20 };
  const COLOR_TIPO = { soldado: 0xff5a4a, corredor: 0xffd23f, blindado: 0xff8a2a, dron: 0x5fd0ff, infiltrador: 0xb47cff, calefactor: 0xff6a1a, nodriza: 0x8fe35a, saboteador: 0x4aa8ff, jefe: 0xff2a2a, jefeFinal: 0xffd23f };
  function dibujarEnemigo(g, e) {
    const x = e.x, y = e.y, blind = e.tipo === 'blindado', jefe = !!e.def.jefe;
    // Giro suave en las curvas (solo visual)
    const meta = recto(e.def) ? AIRE.ang : anguloEn(e.dist, e.ruta);
    if (e.va == null) e.va = meta;
    let dif = meta - e.va;
    while (dif > Math.PI) dif -= Math.PI * 2;
    while (dif < -Math.PI) dif += Math.PI * 2;
    e.va += dif * 0.25;
    const a = e.va;

    if (e.oculto) {
      // Infiltrador camuflado: apenas una distorsión en el aire
      const pul = 0.25 + 0.15 * Math.sin(G.t * 12 + e.dist);
      g.lineStyle(1.2, 0xcfe8ff, pul).strokeCircle(x, y, 7.5);
      g.lineStyle(1, 0xcfe8ff, pul * 0.7).strokeCircle(x + Math.sin(G.t * 9) * 1.5, y, 4.5);
      return;
    }
    if (e.tipo === 'infiltrador') {
      // Infiltrador: silueta delgada en cuña, morado oscuro, con visor cian y capa de camuflaje
      g.fillStyle(COL.sombra, 0.24).fillEllipse(x + 1.5, y + 2.5, 15, 10);
      poli(g, x, y, a, [[-7, -5.5], [2, -4], [8, 0], [2, 4], [-7, 5.5], [-5, 0]], 0x3b2d52, 1, 0x1b1426, 1.2);
      poli(g, x, y, a, [[-6, -3.5], [-1, -2.5], [-1, 2.5], [-6, 3.5]], 0x6b4f94, 0.9);
      poli(g, x, y, a, caja(3, -1.2, 4, 2.4), 0x5ff2ff, 1);
      const parp = (e.tEsp % (e.def.camuflaje.cada + e.def.camuflaje.dura)) > e.def.camuflaje.cada - 0.8;   // aviso: va a desaparecer
      if (parp) g.lineStyle(1, 0xcfe8ff, 0.6).strokeCircle(x, y, 9);
    } else if (e.tipo === 'calefactor') {
      // Calefactor: robot cuadrado con reactor naranjo que brilla y aletas de disipación
      poli(g, x + 2, y + 3, a, caja(-10, -9, 20, 18), COL.sombra, 0.26);
      poli(g, x, y, a, caja(-9, -9, 18, 18), 0x4a3a34, 1, 0x241a16, 1.2);
      for (const k of [-6, -2, 2, 6]) poli(g, x, y, a, caja(-11.5, k - 0.7, 3, 1.4), 0x7a5a48, 1);
      const brillo = 0.6 + 0.4 * Math.sin(G.t * 5 + e.dist * 0.1);
      const cs = Math.cos(a), sn = Math.sin(a);
      g.fillStyle(0xff7a1a, 0.25 * brillo).fillCircle(x, y, 12);
      g.fillStyle(0xff7a1a, 1).fillCircle(x, y, 5.2);
      g.fillStyle(0xffd27a, brillo).fillCircle(x - 1, y - 1, 2.4);
      g.fillStyle(0xff3b3b, 1).fillCircle(x + cs * 7, y + sn * 7, 1.5);
    } else if (e.tipo === 'nodriza') {
      // Nodriza: transporte largo de seis ruedas con tres compuertas que llevan rastreadores
      poli(g, x + 3, y + 4, a, caja(-17, -11, 34, 22), COL.sombra, 0.3);
      for (const k of [-11, 0, 11]) { poli(g, x, y, a, caja(k - 3, -12, 6, 4), 0x1c1a19, 1); poli(g, x, y, a, caja(k - 3, 8, 6, 4), 0x1c1a19, 1); }
      poli(g, x, y, a, [[-16, -9], [11, -9], [17, -4], [17, 4], [11, 9], [-16, 9]], 0x4b4f47, 1, 0x23251f, 1.4);
      for (const k of [-11, -4, 3]) {
        poli(g, x, y, a, caja(k, -6, 5.5, 12), 0x33362f, 1);
        poli(g, x, y, a, caja(k + 1.6, -1.2, 2.2, 2.4), 0xff9a3a, 0.9);
      }
      poli(g, x, y, a, caja(11, -2.5, 4, 5), 0xff3b3b, 1);
    } else if (e.tipo === 'saboteador') {
      // Saboteador EMP: chasis con antena parabólica y arcos eléctricos azules
      poli(g, x + 2, y + 3, a, caja(-10, -8, 20, 16), COL.sombra, 0.26);
      poli(g, x, y, a, [[-9, -7], [6, -7], [10, 0], [6, 7], [-9, 7]], 0x2c3440, 1, 0x141a22, 1.2);
      const cs = Math.cos(a), sn = Math.sin(a), ax = x - cs * 2, ay = y - sn * 2;
      g.fillStyle(0x8a949e, 1).fillCircle(ax, ay, 5.5);
      g.lineStyle(1, 0x2c3440, 1).strokeCircle(ax, ay, 5.5);
      g.fillStyle(0x4aa8ff, 1).fillCircle(ax, ay, 2);
      const carga = e.tEsp / e.def.emp.cada;   // se ilumina antes de cada pulso
      g.lineStyle(1.3, 0x7cc4ff, 0.3 + 0.7 * carga);
      for (let i = 0; i < 3; i++) {
        const ang = G.t * 8 + i * 2.1, r1 = 7, r2 = 11;
        g.lineBetween(ax + Math.cos(ang) * r1, ay + Math.sin(ang) * r1, ax + Math.cos(ang + 0.3) * r2, ay + Math.sin(ang + 0.3) * r2);
      }
    } else if (jefe) {
      // Tanque pesado: casco ancho negro con franjas rojas, borde dorado y cañón doble
      poli(g, x + 3, y + 4, a, caja(-19, -15, 38, 30), COL.sombra, 0.32);
      poli(g, x, y, a, caja(-18, -15.5, 36, 7), 0x1a1716, 1);
      poli(g, x, y, a, caja(-18, 8.5, 36, 7), 0x1a1716, 1);
      const paso = (e.dist * 0.5) % 5;
      for (let k = -17 + paso; k < 17; k += 5) {
        poli(g, x, y, a, caja(k, -15.5, 1.4, 7), 0x6a6460, 0.9);
        poli(g, x, y, a, caja(k, 8.5, 1.4, 7), 0x6a6460, 0.9);
      }
      poli(g, x, y, a, [[-17, -11], [11, -11], [19, -5], [19, 5], [11, 11], [-17, 11]], 0x2f2a28, 1, COL.oro, 1.6);
      const franja = e.tipo === 'jefeFinal' ? COL.oro : COL.rojo;   // el jefe final lleva franjas doradas
      poli(g, x, y, a, caja(-12, -11, 4, 22), franja, 1);
      poli(g, x, y, a, caja(-5, -11, 4, 22), franja, 1);
      poli(g, x, y, a, caja(-16, -5, 3, 10), 0x15171a, 1);
      poli(g, x, y, a, caja(5, -5.2, 17, 3.4), 0x121110, 1);
      poli(g, x, y, a, caja(5, 1.8, 17, 3.4), 0x121110, 1);
      poli(g, x, y, a, caja(20, -6, 3, 5), 0x000000, 1);
      poli(g, x, y, a, caja(20, 1, 3, 5), 0x000000, 1);
      const cs = Math.cos(a), sn = Math.sin(a);
      g.fillStyle(0x3a3634, 1).fillCircle(x + cs * 2, y + sn * 2, 8.5);
      g.lineStyle(1.6, COL.oro, 1).strokeCircle(x + cs * 2, y + sn * 2, 8.5);
      g.fillStyle(COL.rojo, 1).fillCircle(x + cs * 2, y + sn * 2, 3.6);
      g.fillStyle(0xff8a8a, 1).fillCircle(x + cs * 2 - 1, y + sn * 2 - 1.2, 1.3);
      // Antena de enlace con TERMINUS
      const ax = x - cs * 10 + sn * 7, ay = y - sn * 10 - cs * 7;
      g.lineStyle(1.4, 0x8a949e, 1).lineBetween(x - cs * 6 + sn * 5, y - sn * 6 - cs * 5, ax, ay);
      g.fillStyle(0xff3b3b, 0.6 + 0.4 * Math.sin(G.t * 6)).fillCircle(ax, ay, 1.8);
    } else if (blind) {
      poli(g, x + 2, y + 3, a, caja(-12, -9, 24, 18), COL.sombra, 0.28);
      poli(g, x, y, a, caja(-11, -9.5, 22, 4.5), COL.carbonOsc, 1);
      poli(g, x, y, a, caja(-11, 5, 22, 4.5), COL.carbonOsc, 1);
      const paso = (e.dist * 0.5) % 4;
      for (let k = -10 + paso; k < 10; k += 4) {
        poli(g, x, y, a, caja(k, -9.5, 1, 4.5), 0x6a6460, 0.9);
        poli(g, x, y, a, caja(k, 5, 1, 4.5), 0x6a6460, 0.9);
      }
      poli(g, x, y, a, [[-10, -6.5], [7, -6.5], [11.5, -3], [11.5, 3], [7, 6.5], [-10, 6.5]], COL.carbon, 1, COL.carbonOsc, 1.2);
      poli(g, x, y, a, caja(-5, -6.5, 3, 13), COL.rojo, 1);
      poli(g, x, y, a, caja(-9, -3.5, 2.5, 7), COL.carbonOsc, 1);
      poli(g, x, y, a, caja(2, -1.1, 9, 2.2), 0x1c1a19, 1);
      const cs = Math.cos(a), sn = Math.sin(a);
      g.fillStyle(0x3a3634, 1).fillCircle(x + cs * 1, y + sn * 1, 4.6);
      g.lineStyle(1, 0x1c1a19, 1).strokeCircle(x + cs * 1, y + sn * 1, 4.6);
      g.fillStyle(0xff3b3b, 1).fillCircle(x + cs * 2.4, y + sn * 2.4, 1.6);   // sensor de TERMINUS (sin tripulación)
    } else if (e.tipo === 'corredor') {
      // Rastreador: robot de cuatro patas, cuerpo en cuña y ojo sensor rojo
      poli(g, x + 1.5, y + 2.5, a, caja(-9, -5.5, 18, 11), COL.sombra, 0.26);
      const zanc = Math.sin(e.dist * 0.6) * 2.2;
      for (const [rx, ry, f] of [[-5, -4, 1], [4, -4, -1], [-5, 4, -1], [4, 4, 1]]) {
        const cs2 = Math.cos(a), sn2 = Math.sin(a), bx = x + rx * cs2 - ry * sn2, by = y + rx * sn2 + ry * cs2;
        const lx = rx + zanc * f, ly = ry + Math.sign(ry) * 3.5;
        g.lineStyle(1.6, 0x262b30, 1).lineBetween(bx, by, x + lx * cs2 - ly * sn2, y + lx * sn2 + ly * cs2);
      }
      poli(g, x, y, a, [[-8, -3.6], [3, -3.6], [9, -1.2], [9, 1.2], [3, 3.6], [-8, 3.6]], 0x5d6670, 1, 0x262b30, 1.1);
      poli(g, x, y, a, caja(-6, -1, 7, 2), 0xff3b3b, 0.85);
      const cs = Math.cos(a), sn = Math.sin(a);
      g.fillStyle(0x262b30, 1).fillCircle(x + cs * 5.5, y + sn * 5.5, 2.3);
      g.fillStyle(0xff3b3b, 1).fillCircle(x + cs * 6, y + sn * 6, 1.3);
    } else if (e.tipo === 'dron') {
      // Dron de cuatro rotores: la sombra queda lejos porque vuela
      g.fillStyle(COL.sombra, 0.2).fillEllipse(x + 8, y + 11, 18, 11);
      poli(g, x, y, a + Math.PI / 4, caja(-9.5, -1.3, 19, 2.6), 0x3a3634, 1);
      poli(g, x, y, a - Math.PI / 4, caja(-9.5, -1.3, 19, 2.6), 0x3a3634, 1);
      for (let i = 0; i < 4; i++) {
        const ar = a + Math.PI / 4 + i * Math.PI / 2, rx = x + Math.cos(ar) * 9.5, ry = y + Math.sin(ar) * 9.5;
        g.fillStyle(0xcfd6dc, 0.55).fillCircle(rx, ry, 4.8);
        g.lineStyle(1, 0x2a2625, 0.9).strokeCircle(rx, ry, 4.8);
        const ap = G.t * 40 + i;
        g.lineStyle(1.2, 0x2a2625, 0.8).lineBetween(rx - Math.cos(ap) * 4.2, ry - Math.sin(ap) * 4.2, rx + Math.cos(ap) * 4.2, ry + Math.sin(ap) * 4.2);
      }
      g.fillStyle(0x2a2625, 1).fillCircle(x, y, 4.6);
      g.lineStyle(1, 0x000000, 1).strokeCircle(x, y, 4.6);
      g.fillStyle(COL.rojo, 1).fillCircle(x, y, 2);
    } else {
      // Androide de TERMINUS: hombros de metal, núcleo de energía en la espalda, brazo-cañón y visor rojo
      const vaiven = Math.sin(e.dist * 0.45) * 0.9;
      const px = x - Math.sin(a) * vaiven, py = y + Math.cos(a) * vaiven;
      g.fillStyle(COL.sombra, 0.26).fillEllipse(px + 1.5, py + 2.5, 14, 11);
      poli(g, px, py, a, caja(-6.5, -2.6, 3, 5.2), 0x2b3036, 1);                     // batería
      poli(g, px, py, a, caja(-6, -1.2, 1.6, 2.4), 0xff3b3b, 0.9);                   // luz de la batería
      poli(g, px, py, a, [[-4, -6.8], [2.5, -6.8], [4.2, -4.5], [4.2, 4.5], [2.5, 6.8], [-4, 6.8], [-5, 0]], 0x5d6670, 1, 0x262b30, 1.1);
      poli(g, px, py, a, caja(1.5, 2.8, 10, 2.2), 0x262b30, 1);                      // brazo-cañón
      poli(g, px, py, a, caja(10.5, 3.1, 1.5, 1.6), 0xff3b3b, 1);
      const cs = Math.cos(a), sn = Math.sin(a), hx = px + cs * 0.8, hy = py + sn * 0.8;
      g.fillStyle(0x8a949e, 1).fillCircle(hx, hy, 3.7);
      g.lineStyle(1, 0x262b30, 1).strokeCircle(hx, hy, 3.7);
      poli(g, hx, hy, a, caja(1.2, -2.4, 2.2, 4.8), 0xff3b3b, 1);                    // visor
    }

    estadoEnemigo(g, e, 0);
  }
  // Congelado, aturdido y barra de vida (alt: cuánto sube la barra cuando el enemigo es un modelo 3D)
  function estadoEnemigo(g, e, alt) {
    const x = e.x, y = e.y, blind = e.tipo === 'blindado', jefe = !!e.def.jefe;
    const grande = e.tipo === 'nodriza', medio = e.tipo === 'calefactor' || e.tipo === 'saboteador';
    const rr = jefe ? 24 : grande ? 19 : blind || medio ? 14 : e.tipo === 'corredor' ? 12 : 10;
    if (e.congelado > 0) {
      g.fillStyle(COL.hielo, 0.6).fillCircle(x, y, rr);
      g.lineStyle(1.8, 0xffffff, 1).strokeCircle(x, y, rr);
    } else if (e.lento > 0) {
      g.fillStyle(COL.crioLuz, 0.22).fillCircle(x, y, rr);
      g.lineStyle(1.5, COL.crioAzul, 0.9).strokeCircle(x, y, rr);
    }
    if (e.aturdido > 0) {
      // Aturdido: chispas amarillas girando
      for (let i = 0; i < 3; i++) {
        const as = G.t * 9 + i * 2.1;
        g.fillStyle(COL.oro, 1).fillCircle(x + Math.cos(as) * rr, y + Math.sin(as) * rr * 0.7 - 2, 1.8);
      }
    }
    if (e.vida < e.vidaMax) {
      const k = Math.max(0, e.vida / e.vidaMax), w = jefe ? 40 : grande ? 30 : blind || medio ? 24 : 18, by = y - alt - (jefe ? 27 : grande ? 22 : blind || medio ? 19 : 15);
      g.fillStyle(0x1b1b1b, 0.8).fillRect(x - w / 2 - 1, by - 1, w + 2, 5);
      g.fillStyle(k > 0.5 ? 0x3ddc6a : k > 0.25 ? 0xffb020 : 0xff4a3a, 1).fillRect(x - w / 2, by, w * k, 3);
    }
  }

  // ── VFX (prueba visual, se activa con ?vfx en la dirección; ?vfx=bajo deja solo sombras y menos partículas) ──
  // Sombras suaves, partículas en impactos y explosiones, destello al recibir daño, una capa de luz aditiva con
  // brillo (bloom), viñeta y color propio de cada escenario. El brillo, la viñeta y el color solo existen con WebGL;
  // en modo compatible (canvas) quedan sombras, partículas y luz sin brillo. Si el teléfono baja de ~38 cuadros por
  // segundo durante 4 s, se apaga el brillo y se reducen las partículas solas.
  let vfx = null;
  // ===================== v0.38 — Relieve, sombras suaves, niebla, agua, borde de luz y tono ACES =====================
  // Todo es dibujo: no cambia ninguna regla. El ruido y la oclusión se calculan UNA vez por mapa y quedan en una imagen.
  // SOL: la luz viene siempre de arriba a la izquierda (así están pintadas las piezas); por mapa cambian largo y fuerza.
  const SOL = {
    desierto: { largo: 1.35, alfa: 0.42 }, ciudad: { largo: 1.0, alfa: 0.36 }, nieve: { largo: 1.6, alfa: 0.30 },
    selva: { largo: 0.9, alfa: 0.46 }, terminus: { largo: 0.35, alfa: 0.60 }
  };
  // Ruido por mapa: esc = tamaño de mancha (px), ex/ey = estiramiento, f = fuerza de las manchas, grano = textura fina
  const RUIDO = {
    desierto: { esc: 90, ex: 2.6, ey: 1, f: 0.50, grano: 0.10 }, ciudad: { esc: 80, ex: 1, ey: 1, f: 0.30, grano: 0.10 },
    nieve: { esc: 110, ex: 1.8, ey: 1, f: 0.42, grano: 0.05 }, selva: { esc: 65, ex: 1, ey: 1, f: 0.38, grano: 0.12 },
    terminus: { esc: 60, ex: 1, ey: 1, f: 0.42, grano: 0.08 }
  };
  const NIEBLA = {
    selva: { color: 0xdcebd8, bajo: 0.26, alto: 0.10 }, nieve: { color: 0xffffff, bajo: 0.34, alto: 0.14 },
    terminus: { color: 0x6fb8d8, bajo: 0.24, alto: 0.08 }
  };
  // Ruido de valor en una grilla que se repite cada "per" celdas (sirve para azulejos sin costura)
  function crearRuido(semilla, per) {
    const r = azar(semilla), t = new Float32Array(per * per);
    for (let i = 0; i < t.length; i++) t[i] = r();
    const una = (x, y, P) => {
      const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
      const a = ((x0 % P) + P) % P, b = (a + 1) % P, c = (((y0 % P) + P) % P) * per, d = ((((y0 + 1) % P) + P) % P) * per;
      const p = t[c + a], q = t[c + b], m = t[d + a], n = t[d + b];
      return p + (q - p) * u + (m - p) * v + (p - q - m + n) * u * v;
    };
    return (x, y, oct, P) => {   // suma de octavas, 0–1
      let s2 = 0, a = 0.5, tot = 0, f = 1;
      for (let o = 0; o < oct; o++) { s2 += a * una(x * f, y * f, Math.min(per, P * f)); tot += a; a *= 0.5; f *= 2; }
      return s2 / tot;
    };
  }
  function lienzo(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  function trazoCamino(x, ancho, dx, dy) {
    x.lineWidth = ancho; x.lineJoin = 'miter'; x.lineCap = 'square';
    for (const R of RUTAS) { x.beginPath(); R.puntos.forEach((p, i) => i ? x.lineTo(p.x + dx, p.y + dy) : x.moveTo(p.x + dx, p.y + dy)); x.stroke(); }
  }
  function pintarRelieve() {
    const v = vfx, sc = v.sc;
    if (v.relieveMapa === mapaId) return;
    v.relieveMapa = mapaId;
    const N = RUIDO[MAPA.tema] || RUIDO.desierto, ruido = crearRuido(4000 + mapaId.length * 53, 64), r = azar(99);
    const osc = [(TM.oscuro >> 16 & 255) * 0.45, (TM.oscuro >> 8 & 255) * 0.45, (TM.oscuro & 255) * 0.45];
    const cla = [TM.claro >> 16 & 255, TM.claro >> 8 & 255, TM.claro & 255].map(k => k + (255 - k) * 0.35);
    // 1) Manchas y grano del suelo
    const c1 = lienzo(W, H), x1 = c1.getContext('2d'), im = x1.createImageData(W, H), d = im.data;
    for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i += 4) {
      const n = (ruido(x / (N.esc * N.ex) + 3, y / (N.esc * N.ey) + 7, 4, 64) - 0.5) * 2;
      const k = Math.max(-1, Math.min(1, n * 1.5)) * N.f + (r() - 0.5) * N.grano * 2, c = k < 0 ? osc : cla;
      d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = Math.min(150, Math.abs(k) * 255);
    }
    x1.putImageData(im, 0, 0);
    x1.globalCompositeOperation = 'destination-out';
    x1.strokeStyle = 'rgba(0,0,0,0.5)'; trazoCamino(x1, ANCHO_CAMINO + 3, 0, 0);   // en el camino, a media fuerza
    x1.globalCompositeOperation = 'source-over';
    // 2) Oclusión: el suelo se oscurece suavemente junto al camino y alrededor de la base
    const c2 = lienzo(W, H), x2 = c2.getContext('2d');
    x2.strokeStyle = 'rgba(0,0,0,0.045)';
    for (let k = 1; k <= 6; k++) trazoCamino(x2, ANCHO_CAMINO + 4 + k * 3, 0, 0);
    x2.globalCompositeOperation = 'destination-out'; x2.strokeStyle = '#000'; trazoCamino(x2, ANCHO_CAMINO + 3, 0, 0);
    x1.drawImage(c2, 0, 0);
    // 3) Camino hundido: sombra interior del lado del sol (solo caminos de tierra, arena o nieve)
    if (!TM.ciudad && !TM.terminus) {
      const c3 = lienzo(W, H), x3 = c3.getContext('2d');
      x3.strokeStyle = 'rgba(0,0,0,0.30)'; trazoCamino(x3, ANCHO_CAMINO, 0, 0);
      x3.globalCompositeOperation = 'destination-out'; x3.strokeStyle = 'rgba(0,0,0,0.42)';
      for (let k = 1; k <= 6; k++) trazoCamino(x3, ANCHO_CAMINO, k * 1.1, k * 1.1);
      x3.strokeStyle = '#000'; trazoCamino(x3, ANCHO_CAMINO, 7, 7);
      x1.drawImage(c3, 0, 0);
    }
    // 4) Base: se limpia el ruido sobre ella y se le da sombra de contacto alrededor
    const fin = PUNTOS[PUNTOS.length - 1], cen = baseCentral();
    const formaBase = m => { x1.beginPath(); if (cen) x1.arc(fin.x, fin.y, RADIO_BASE + m, 0, Math.PI * 2); else x1.rect(W - 36 - m, fin.y - 32 - m, 40 + 2 * m, 64 + 2 * m); x1.fill(); };
    x1.fillStyle = 'rgba(0,0,0,0.06)'; for (let k = 1; k <= 6; k++) formaBase(k * 2);
    if (!(T3D.on && T3D.ok.base)) { x1.globalCompositeOperation = 'destination-out'; x1.fillStyle = '#000'; formaBase(0); }
    if (sc.textures.exists('vfx_relieve')) {
      const tx = sc.textures.get('vfx_relieve'), cx = tx.getContext();
      cx.globalCompositeOperation = 'source-over'; cx.clearRect(0, 0, W, H); cx.drawImage(c1, 0, 0); tx.refresh();
    } else { sc.textures.addCanvas('vfx_relieve', c1); v.relieve = sc.add.image(0, 0, 'vfx_relieve').setOrigin(0, 0).setDepth(0.1); }
  }
  // Texturas de sombra (difuminadas) y de niebla (azulejo sin costura)
  function relieveCrear(sc) {
    const c = lienzo(64, 64), x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(0.4, 'rgba(0,0,0,0.78)'); g.addColorStop(0.75, 'rgba(0,0,0,0.22)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g; x.fillRect(0, 0, 64, 64);
    sc.textures.addCanvas('vfx_sombraSuave', c);
    if (sc.sys.game.renderer.type === Phaser.WEBGL) {
      const n = 256, cn = lienzo(n, n), xn = cn.getContext('2d'), im = xn.createImageData(n, n), ru = crearRuido(777, 64);
      for (let y = 0, i = 0; y < n; y++) for (let q = 0; q < n; q++, i += 4) {
        const k = Math.max(0, Math.min(1, (ru(q / 64, y / 64, 5, 4) - 0.40) * 2.6));
        im.data[i] = im.data[i + 1] = im.data[i + 2] = 255; im.data[i + 3] = k * k * (3 - 2 * k) * 255;
      }
      xn.putImageData(im, 0, 0); sc.textures.addCanvas('vfx_niebla', cn);
    }
  }
  // Reserva de imágenes de sombra: se reutilizan cada cuadro en vez de crearlas
  function poolSombras(sc, prof) {
    const l = []; let n = 0;
    return {
      ini() { n = 0; },
      pon(x, y, w, h, alfa, ang) {
        const o = l[n] || (l[n] = sc.add.image(0, 0, 'vfx_sombraSuave').setDepth(prof)); n++;
        o.setVisible(true).setPosition(x, y).setScale(w / 64, h / 64).setAlpha(alfa).setRotation(ang || 0);
      },
      fin() { for (let i = n; i < l.length; i++) if (l[i].visible) l[i].setVisible(false); }
    };
  }
  function sombrasVivas() {
    const P = vfx.pool, sol = SOL[MAPA.tema] || SOL.desierto, q = Math.PI / 4;
    P.ini();
    for (const t of G.torres) {
      P.pon(t.x + 1, t.y + 1, 52, 52, sol.alfa * 0.95);                                              // contacto
      P.pon(t.x + 9 * sol.largo, t.y + 9 * sol.largo, 44 + 16 * sol.largo, 38, sol.alfa * 0.8, q);     // sombra del sol
    }
    for (const e of G.enemigos) {
      if (e.oculto) continue;
      const jefe = !!e.def.jefe, grande = e.tipo === 'blindado' || e.tipo === 'nodriza' || e.tipo === 'calefactor';
      const w = (jefe ? 40 : grande ? 24 : 16) * (ESC_ENEMIGO[e.tipo] || 1.3);
      if (e.def.aereo) P.pon(e.x + 13, e.y + 17, w * 1.5, w * 1.1, sol.alfa * 0.6);
      else P.pon(e.x + 4 * sol.largo, e.y + 4 * sol.largo, w * (1.35 + 0.3 * sol.largo), w * 1.25, sol.alfa * 0.95, q);
    }
    P.fin();
  }
  function sombrasDecor(lista) {
    const P = vfx && vfx.poolDecor; if (!P) return;
    const sol = SOL[MAPA.tema] || SOL.desierto, K = DECOR_ESC[MAPA.tema] || 1.4;
    P.ini();
    for (const q of lista) {
      const plano = (MAPA.tema === 'ciudad' && q.v >= 0.85) || (MAPA.tema === 'terminus' && q.v >= 0.55 && q.v < 0.8);   // cráter y cables: sin altura
      if (plano) continue;
      const x = q.x + q.dx, y = q.y + q.dy, w = 30 * K;
      P.pon(x + 1, y + 1, w * 1.05, w * 1.0, sol.alfa * 0.7);
      P.pon(x + 7 * sol.largo, y + 7 * sol.largo, w * (0.95 + 0.35 * sol.largo), w * 0.85, sol.alfa * 0.75, Math.PI / 4);
    }
    P.fin();
  }
  // Agua: red de luz que ondula en los charcos de la selva
  let charcos = [];
  function aguaViva() {
    const g = vfx.agua; g.clear();
    if (!charcos.length || vfx.factor < 1) return;
    const t = G.t;
    for (const c of charcos) {
      for (let k = 0; k < 3; k++) {
        const rr = 0.28 + k * 0.24; let ant = null;
        g.lineStyle(1.1, 0xd8fff4, 0.34 + 0.12 * Math.sin(t * 1.7 + k * 2 + c.x));
        for (let i = 0; i <= 18; i++) {
          const an = i / 18 * Math.PI * 2, o = rr + 0.09 * Math.sin(an * 3 + t * 1.3 + k * 1.9 + c.x) + 0.06 * Math.sin(an * 5 - t * 1.9 + c.y);
          const x = c.x - 2 + Math.cos(an) * o * c.a * 0.62, y = c.y - 2 + Math.sin(an) * o * c.a * 0.34;
          const ok = !CAMINO.has(Math.floor(x / C) + ',' + Math.floor(y / C)) && x > 0 && y > 0 && x < W && y < H;
          if (ok && ant) g.lineBetween(ant.x, ant.y, x, y);
          ant = ok ? { x, y } : null;
        }
      }
    }
  }
  // Niebla: dos capas que se deslizan a distinta velocidad; la densa va debajo de torres y enemigos para no taparlos
  function nieblaViva() {
    const v = vfx, cfg = NIEBLA[MAPA.tema], on = !!cfg && v.webgl && v.factor >= 1;
    if (!on) { if (v.niebla) for (const o of v.niebla) o.setVisible(false); return; }
    if (!v.niebla) v.niebla = [1.97, 2.87].map(p => v.sc.add.tileSprite(0, 0, W, H, 'vfx_niebla').setOrigin(0, 0).setDepth(p));
    const t = G.t;
    v.niebla.forEach((o, i) => {
      o.setVisible(true).setTint(cfg.color).setAlpha(i ? cfg.alto : cfg.bajo).setTileScale(i ? 2.6 : 1.7, i ? 1.8 : 1.2);
      o.tilePositionX = t * (i ? -5 : 3.2); o.tilePositionY = t * (i ? 1.1 : -0.8);
    });
  }
  // Borde de luz: la silueta del enemigo, en un color claro y corrida hacia el sol, se asoma por detrás del dibujo real
  let modoBorde = null, kSombra = 1;
  function envolverPincel(g) {
    const f0 = g.fillStyle, l0 = g.lineStyle;
    g.fillStyle = function (c, a) {
      if (a === undefined) a = 1;
      if (modoBorde !== null) return f0.call(g, modoBorde, a > 0.6 ? 0.8 : 0);
      return f0.call(g, c, c === COL.sombra && a < 0.4 ? a * kSombra : a);   // las sombras duras ceden a las suaves
    };
    g.lineStyle = function (w, c, a) { return modoBorde !== null ? l0.call(g, w, modoBorde, (a === undefined ? 1 : a) > 0.6 ? 0.8 : 0) : l0.call(g, w, c, a); };
  }
  const COLOR_BORDE = { desierto: 0xfff1c8, ciudad: 0xf4f1e6, nieve: 0xffffff, selva: 0xf2ffc4, terminus: 0x8fe9ff };
  function bordeLuz(g, e) {
    const s2 = Object.create(e);
    s2.vida = e.vidaMax; s2.congelado = 0; s2.lento = 0; s2.aturdido = 0; s2.x = e.x - 0.6; s2.y = e.y - 0.6;
    modoBorde = COLOR_BORDE[MAPA.tema] || 0xffffff;
    try { dibujarEnemigo(g, s2); } finally { modoBorde = null; }
  }
  // Tono ACES (curva de cine): comprime los brillos y da contraste. Exposición 0,68: los medios quedan igual y los blancos dejan de quemarse. Mezcla 55%
  let ClaseAces = null;
  function tonoAces(cam, on) {
    try {
      if (!ClaseAces) {
        ClaseAces = class TonoAces extends Phaser.Renderer.WebGL.Pipelines.PostFXPipeline {
          constructor(game) {
            super({ game, name: 'TonoAces', fragShader: [
              'precision mediump float;', 'uniform sampler2D uMainSampler;', 'varying vec2 outTexCoord;',
              'vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }',
              'void main() {',
              '  vec4 c = texture2D(uMainSampler, outTexCoord);',
              '  vec3 l = pow(c.rgb, vec3(2.2)) * 0.68;',
              '  vec3 t = pow(aces(l), vec3(1.0 / 2.2));',
              '  gl_FragColor = vec4(mix(c.rgb, t, 0.55), c.a);', '}'].join('\n') });
          }
        };
      }
      cam.removePostPipeline('TonoAces');
      if (on) {
        const pl = cam.scene.sys.game.renderer.pipelines;
        if (!pl.postPipelineClasses.has('TonoAces')) pl.addPostPipeline('TonoAces', ClaseAces);
        cam.setPostPipeline('TonoAces');
      }
    } catch (e) { /* sin tono */ }
  }

  function vfxCrear(sc) {
    const webgl = sc.sys.game.renderer.type === Phaser.WEBGL;
    const tg = sc.make.graphics({ add: false });
    for (let i = 8; i >= 1; i--) tg.fillStyle(0xffffff, 0.16).fillCircle(16, 16, i * 2);   // punto suave
    tg.generateTexture('vfx_punto', 32, 32); tg.clear();
    tg.fillStyle(0xffffff, 1).fillRect(0, 0, 6, 6); tg.generateTexture('vfx_cuadro', 6, 6); tg.clear();
    tg.fillStyle(0x7f93a6, 0.55).fillCircle(5, 5, 5); tg.fillStyle(0xffffff, 1).fillCircle(5, 5, 3.6); tg.generateTexture('vfx_copo', 10, 10); tg.clear();
    tg.fillStyle(0xffffff, 0.5).fillRect(0, 0, 14, 2); tg.fillStyle(0xffffff, 1).fillRect(3, 0, 8, 2); tg.generateTexture('vfx_linea', 14, 2);
    // Luz suave para la noche del Núcleo: degradado radial blanco (borra la oscuridad)
    { const c = document.createElement('canvas'); c.width = c.height = 128; const x2 = c.getContext('2d'); const gr = x2.createRadialGradient(64, 64, 0, 64, 64, 64);
      gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.45, 'rgba(255,255,255,0.75)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); x2.fillStyle = gr; x2.fillRect(0, 0, 128, 128);
      if (!sc.textures.exists('vfx_luzSuave')) sc.textures.addCanvas('vfx_luzSuave', c); }
    tg.destroy();
    const sombra = sc.add.graphics().setDepth(1.9);
    const luz = sc.add.graphics().setDepth(2.6).setBlendMode(Phaser.BlendModes.ADD);
    const mk = (tex, cfg, prof) => sc.add.particles(0, 0, tex, Object.assign({ emitting: false }, cfg)).setDepth(prof);
    const em = {
      humo: mk('vfx_punto', { speed: { min: 8, max: 34 }, lifespan: { min: 700, max: 1300 }, scale: { start: 0.35, end: 1.15 }, alpha: { start: 0.5, end: 0 }, tint: 0x2f2a27, maxParticles: 160 }, 2.55),
      polvo: mk('vfx_punto', { speed: { min: 10, max: 40 }, lifespan: { min: 300, max: 600 }, scale: { start: 0.22, end: 0.6 }, alpha: { start: 0.5, end: 0 }, tint: 0x9a8a70, maxParticles: 120 }, 2.55),
      escombro: mk('vfx_cuadro', { speed: { min: 50, max: 150 }, lifespan: { min: 350, max: 700 }, scale: { start: 0.9, end: 0.3 }, alpha: { start: 1, end: 0 }, rotate: { min: 0, max: 360 }, tint: [0x3a3632, 0x5a524a, 0x7a6f62], maxParticles: 160 }, 2.55),
      fuego: mk('vfx_punto', { speed: { min: 20, max: 110 }, lifespan: { min: 250, max: 550 }, scale: { start: 0.55, end: 0.05 }, alpha: { start: 1, end: 0 }, tint: [0xfff3a0, 0xffb13b, 0xff6a1a], blendMode: 'ADD', maxParticles: 220 }, 2.7),
      chispa: mk('vfx_punto', { speed: { min: 70, max: 200 }, lifespan: { min: 180, max: 380 }, scale: { start: 0.2, end: 0 }, alpha: { start: 1, end: 0 }, tint: [0xffffff, 0xffe27a], blendMode: 'ADD', maxParticles: 260 }, 2.7),
      hielo: mk('vfx_punto', { speed: { min: 40, max: 150 }, lifespan: { min: 300, max: 600 }, scale: { start: 0.28, end: 0 }, alpha: { start: 1, end: 0 }, tint: [0xffffff, 0xbfeeff, 0x7fd4f0], blendMode: 'ADD', maxParticles: 160 }, 2.7),
      violeta: mk('vfx_punto', { speed: { min: 50, max: 160 }, lifespan: { min: 200, max: 420 }, scale: { start: 0.26, end: 0 }, alpha: { start: 1, end: 0 }, tint: [0xffffff, 0xd2b6ff, 0xb98bff], blendMode: 'ADD', maxParticles: 160 }, 2.7),
      // Estelas: humo de misiles y rastro del plasma (se emiten partícula a partícula detrás de cada proyectil)
      estela: mk('vfx_punto', { speed: { min: 2, max: 10 }, lifespan: { min: 350, max: 600 }, scale: { start: 0.2, end: 0.55 }, alpha: { start: 0.45, end: 0 }, tint: 0xd8d4cc, maxParticles: 400 }, 2.5),
      rastro: mk('vfx_punto', { speed: { min: 0, max: 6 }, lifespan: { min: 180, max: 320 }, scale: { start: 0.3, end: 0 }, alpha: { start: 0.8, end: 0 }, tint: [0xd2b6ff, 0xb98bff], blendMode: 'ADD', maxParticles: 300 }, 2.6),
      // Humo negro que sube de los restos de tanques y drones caídos
      humoResto: mk('vfx_punto', { speedY: { min: -26, max: -12 }, speedX: { min: -6, max: 6 }, lifespan: { min: 900, max: 1500 }, scale: { start: 0.18, end: 0.7 }, alpha: { start: 0.4, end: 0 }, tint: 0x24211f, maxParticles: 260 }, 2.55)
    };
    const marcas = sc.add.graphics().setDepth(1.85);   // quemaduras, cráteres y restos sobre el suelo
    vfx = { sc, webgl, sombra, luz, marcas, em, bloom: null, color: null, factor: 1, lento: 0, tPrev: performance.now(),
      fogonazos: [], quemas: [], restos: [], caidas: [], pendientes: [], amb: [], tHumo: 0 };
    relieveCrear(sc);
    vfx.pool = poolSombras(sc, 1.89); vfx.poolDecor = poolSombras(sc, 1.87); vfx.agua = sc.add.graphics().setDepth(0.2);
    envolverPincel(gDin); if (T3D.gb) envolverPincel(T3D.gb);
    vfxPulsoCrear();
    vfxCalidad(VFX_BAJO);
  }
  // v0.34 — Noche en el Núcleo: una capa oscura sobre el suelo (debajo de torres y enemigos, que siguen legibles)
  // con "agujeros" de luz: el camino tenue (fijo) y, cada cuadro, torres, base, disparos, haces y explosiones.
  const NOCHE = { color: 0x03050c, alfa: 0.62, m: 12 };   // m: margen para que no quede un borde claro
  function vfxNocheConfig() {
    const v = vfx; if (!v) return;
    const activa = MAPA.tema === 'terminus';
    if (!activa) { if (v.noche) { v.noche.rt.setVisible(false); } return; }
    if (!v.noche) {
      const m = NOCHE.m, rt = v.sc.add.renderTexture(-m, -m, W + 2 * m, H + 2 * m).setOrigin(0, 0).setDepth(1.95);
      const fijo = v.sc.make.renderTexture({ x: 0, y: 0, width: W + 2 * m, height: H + 2 * m }, false).setOrigin(0, 0);
      const brocha = v.sc.make.image({ key: 'vfx_luzSuave', add: false }).setOrigin(0.5);
      v.noche = { rt, fijo, brocha };
    }
    const N = v.noche, b = N.brocha;
    N.rt.setVisible(true);
    N.fijo.clear(); N.fijo.fill(NOCHE.color, NOCHE.alfa);
    // Camino: franja tenue de luz cada 14 px a lo largo de cada ruta
    b.setAlpha(0.42).setScale(22 / 64);
    for (const R of RUTAS) {
      const P = R.puntos;
      for (let i = 0; i + 1 < P.length; i++) {
        const a = P[i], c = P[i + 1], L = Math.hypot(c.x - a.x, c.y - a.y), n = Math.max(1, Math.round(L / 14));
        for (let k = 0; k <= n; k++) { b.setPosition(NOCHE.m + a.x + (c.x - a.x) * k / n, NOCHE.m + a.y + (c.y - a.y) * k / n); N.fijo.erase(b); }
      }
    }
    b.setAlpha(1);
  }
  function vfxNoche() {
    const v = vfx, N = v && v.noche;
    if (!N || !N.rt.visible) return;
    const rt = N.rt, b = N.brocha, bajo = v.factor < 1;
    rt.clear(); rt.draw(N.fijo);
    const luz = (x, y, r, a) => { b.setPosition(x + NOCHE.m, y + NOCHE.m).setScale(r / 64).setAlpha(a); rt.erase(b); };
    const cb = centroBase(); luz(cb.x, cb.y, 70, 1);
    for (const q of celdasDecor) luz(q.x + q.dx, q.y + q.dy, 24, 0.45);   // las máquinas del Núcleo tienen luz propia
    for (const t of G.torres) luz(t.x, t.y, t.activa ? 46 : 34, t.activa ? 0.9 : 0.6);
    if (!bajo) {
      let n = 0;
      for (const p of G.proyectiles) { if (p.espera > 0 || n++ > 40) continue; luz(p.x, p.y, 26, 0.7); }
      for (const t of G.torres) {
        if (!t.haz || !t.activa) continue;
        for (const h of [t.haz, ...(t.hacesExtra || [])]) {
          const { x: ox, y: oy } = salidaHaz(t, h), L = Math.hypot(h.x2 - ox, h.y2 - oy), k = Math.max(1, Math.round(L / 22));
          for (let i = 0; i <= k; i++) luz(ox + (h.x2 - ox) * i / k, oy + (h.y2 - oy) * i / k, 30, 0.55);
        }
      }
    }
    for (const f of G.efectos) {
      if (f.k !== 'explosion') continue;
      const q = Math.min(1, f.t / (f.dur || 0.4));
      luz(f.x, f.y, 70 * zExplosion(f), 1 - q);
    }
    b.setAlpha(1);
  }
  // Aplica la calidad: en "alto" brillo de la capa de luz, viñeta y color de cámara (solo WebGL) y partículas completas
  function vfxCalidad(bajo) {
    const v = vfx;
    if (!v) return;
    const cam = v.sc.cameras.main;
    try { v.luz.postFX.clear(); cam.postFX.clear(); } catch (e) { /* nada */ }
    v.bloom = null; v.color = null; v.lento = 0;
    v.factor = bajo ? 0.5 : 1;
    if (v.webgl && !bajo) {
      try {
        v.bloom = v.luz.postFX.addBloom(0xffffff, 1, 1, 0.9, 1.05, 4);
        cam.postFX.addVignette(0.5, 0.5, 0.95, 0.3);
        v.color = cam.postFX.addColorMatrix();
      } catch (e) { v.bloom = null; v.color = null; }
    }
    if (v.webgl) tonoAces(cam, !bajo);
    vfxColor();
  }
  // Color de cada escenario (sutil): desierto cálido, ciudad gris, glaciar frío, selva verde, núcleo contrastado
  function vfxColor() {
    if (!vfx) return;
    vfxAmbiente();
    vfx.quemas = []; vfx.restos = []; vfx.caidas = []; vfx.pendientes = [];
    vfx.oscuro = MAPA.tema === 'terminus' || MAPA.tema === 'ciudad';   // suelo oscuro: halos más suaves
    pintarRelieve(); firmaDecor = '';
    vfxNocheConfig();
    vfxClimaCrear();
    if (!vfx.color) return;
    const c = vfx.color; c.reset();
    const tema = MAPA.tema || 'desierto';
    if (tema === 'ciudad') { c.saturate(-0.22); c.contrast(0.08, true); }
    else if (tema === 'nieve') { c.saturate(-0.08); c.hue(-6, true); c.brightness(1.04, true); }
    else if (tema === 'selva') { c.saturate(0.18); c.contrast(0.06, true); }
    else if (tema === 'terminus') { c.contrast(0.14); c.saturate(0.08, true); }
    else { c.saturate(0.14); c.contrast(0.06, true); }
  }
  const vfxN = n => Math.max(1, Math.round(n * (vfx ? vfx.factor : 1)));
  // Ambiente de cada escenario: arena, humo y brasas, nieve, luciérnagas y hojas, chispas de circuitos
  function vfxAmbiente() {
    const v = vfx, sc = v.sc;
    for (const a of v.amb) a.destroy();
    v.amb = [];
    const R = (x, y, w, h) => ({ type: 'random', source: new Phaser.Geom.Rectangle(x, y, w, h) });
    const add = (tex, cfg, prof) => { const e = sc.add.particles(0, 0, tex, cfg).setDepth(prof); v.amb.push(e); return e; };
    const f = v.factor, tema = MAPA.tema || 'desierto';
    if (tema === 'nieve') {
      add('vfx_copo', { emitZone: R(-30, -12, W + 40, 6), speedY: { min: 16, max: 36 }, speedX: { min: -14, max: 6 }, lifespan: 26000, scale: { min: 0.35, max: 0.8 }, alpha: { min: 0.6, max: 0.95 }, frequency: 80 / f, maxParticles: 340, advance: 24000 }, 2.85);
    } else if (tema === 'desierto') {
      add('vfx_linea', { emitZone: R(-24, 0, 12, H), speedX: { min: 90, max: 170 }, speedY: { min: -6, max: 6 }, lifespan: 5000, scale: { min: 0.6, max: 1.3 }, alpha: { start: 0.6, end: 0.1 }, tint: [0xfff4da, 0xffffff], frequency: 45 / f, maxParticles: 200, advance: 5000 }, 2.85);
      add('vfx_punto', { emitZone: R(-24, 0, 12, H), speedX: { min: 40, max: 80 }, speedY: { min: -10, max: 10 }, lifespan: 8000, scale: { start: 0.5, end: 1.4 }, alpha: { start: 0.18, end: 0 }, tint: 0xa8884f, frequency: 400 / f, maxParticles: 40 }, 2.85);
    } else if (tema === 'selva') {
      add('vfx_punto', { emitZone: R(0, 0, W, H), speed: { min: 3, max: 14 }, lifespan: { min: 2500, max: 4200 }, scale: { start: 0.14, end: 0.04 }, alpha: { start: 1, end: 0 }, tint: [0xd8ff6a, 0xfff27a], blendMode: 'ADD', frequency: 200 / f, maxParticles: 60, advance: 4000 }, 2.75);
      add('vfx_cuadro', { emitZone: R(0, -10, W, 6), speedY: { min: 10, max: 22 }, speedX: { min: -10, max: 10 }, rotate: { min: 0, max: 360 }, lifespan: 30000, scale: { min: 0.5, max: 0.9 }, alpha: 0.85, tint: [0x4f8a2e, 0x6fa83a, 0x9ac24a], frequency: 1100 / f, maxParticles: 40, advance: 28000 }, 2.85);
    } else if (tema === 'terminus') {
      add('vfx_punto', { emitZone: R(0, 0, W, H), speed: { min: 20, max: 60 }, lifespan: { min: 220, max: 480 }, scale: { start: 0.14, end: 0 }, alpha: { start: 1, end: 0 }, tint: [0x5ff2ff, 0xffffff, 0xff5a7a], blendMode: 'ADD', frequency: 110 / f, quantity: 2, maxParticles: 120 }, 2.75);
    } else if (tema === 'ciudad') {
      // Tres columnas de humo con brasas en celdas libres (las mismas en cada partida de este mapa)
      const libres = [];
      for (let c = 0; c < W / C; c++) for (let r = 0; r < H / C; r++) if (!CAMINO.has(c + ',' + r) && !CAMINO.has((c + 1) + ',' + r) && !CAMINO.has((c - 1) + ',' + r) && !CAMINO.has(c + ',' + (r + 1)) && !CAMINO.has(c + ',' + (r - 1))) libres.push([c, r]);
      for (let i = 0; i < 3 && libres.length; i++) {
        const [c, r] = libres[(i * 7919 + 13) % libres.length];
        const x = c * C + C / 2, y = r * C + C / 2;
        add('vfx_punto', { x, y, speedY: { min: -26, max: -14 }, speedX: { min: -4, max: 8 }, lifespan: { min: 2600, max: 3600 }, scale: { start: 0.45, end: 2 }, alpha: { start: 0.5, end: 0 }, tint: 0x2a2624, frequency: 170 / f, maxParticles: 80 }, 2.8);
        add('vfx_punto', { x, y, speedY: { min: -50, max: -26 }, speedX: { min: -10, max: 14 }, lifespan: { min: 1200, max: 2000 }, scale: { start: 0.1, end: 0 }, alpha: { start: 1, end: 0 }, tint: [0xffb13b, 0xff6a1a], blendMode: 'ADD', frequency: 380 / f, maxParticles: 20 }, 2.8);
      }
    }
  }
  // v0.37 — Clima por mapa: episodios que van y vienen con el tiempo de juego (solo visual).
  // selva: lluvia; desierto: tormenta de arena; nieve: ventisca; ciudad: ceniza constante.
  const CLIMA = {
    selva:    { periodo: 120, dura: 50, velo: 0x16283a, veloMax: 0.16 },
    desierto: { periodo: 160, dura: 28, velo: 0xd9b27a, veloMax: 0.24 },
    nieve:    { periodo: 140, dura: 32, velo: 0xffffff, veloMax: 0.22 }
  };
  function vfxClimaCrear() {
    const v = vfx, sc = v.sc;
    if (v.clima) { for (const e of v.clima.em) e.destroy(); if (v.clima.velo) v.clima.velo.destroy(); }
    v.clima = null;
    const tema = MAPA.tema, f = v.factor;
    const R = (x, y, w, h) => ({ type: 'random', source: new Phaser.Geom.Rectangle(x, y, w, h) });
    const add = (tex, cfg, prof) => { const e = sc.add.particles(0, 0, tex, cfg).setDepth(prof); e.emitting = false; return e; };
    if (tema === 'ciudad') {   // ceniza que cae siempre, suave
      const e = add('vfx_copo', { emitZone: R(-20, -10, W + 20, 6), speedY: { min: 10, max: 22 }, speedX: { min: 2, max: 12 }, lifespan: 40000, scale: { min: 0.2, max: 0.45 }, alpha: { min: 0.35, max: 0.6 }, tint: [0x6a6560, 0x8a847c, 0x3a3632], frequency: 260 / f, maxParticles: 120, advance: 30000 }, 2.85);
      e.emitting = true;
      v.amb.push(e);
      return;
    }
    const cfg = CLIMA[tema];
    if (!cfg) return;
    const em = [];
    if (tema === 'selva') {
      em.push(add('vfx_linea', { emitZone: R(-40, -20, W + 80, 10), speedY: { min: 430, max: 540 }, speedX: { min: -80, max: -60 }, rotate: 98, lifespan: 1700, scaleX: { min: 0.7, max: 1.1 }, scaleY: { min: 1.2, max: 1.6 }, alpha: { min: 0.55, max: 0.8 }, tint: 0xeaf4ff, frequency: 10, quantity: 3, maxParticles: Math.round(900 * f) }, 2.86));
      em.push(add('vfx_punto', { emitZone: R(0, 0, W, H), speed: 0, lifespan: 320, scale: { start: 0.04, end: 0.3 }, alpha: { start: 0.5, end: 0 }, tint: 0xdff0ff, frequency: 40, maxParticles: Math.round(60 * f) }, 2.0));
    } else if (tema === 'desierto') {
      em.push(add('vfx_linea', { emitZone: R(-30, 0, 14, H), speedX: { min: 260, max: 400 }, speedY: { min: -14, max: 14 }, lifespan: 2600, scaleX: { min: 1, max: 2 }, scaleY: { min: 1.3, max: 2 }, alpha: { start: 0.8, end: 0.2 }, tint: [0xfff0d0, 0xf0d8a8], frequency: 10, quantity: 3, maxParticles: Math.round(800 * f) }, 2.86));
      em.push(add('vfx_punto', { emitZone: R(-30, 0, 14, H), speedX: { min: 120, max: 200 }, speedY: { min: -20, max: 20 }, lifespan: 4500, scale: { start: 0.8, end: 2.6 }, alpha: { start: 0.22, end: 0 }, tint: 0xc8a060, frequency: 60, maxParticles: Math.round(90 * f) }, 2.86));
    } else if (tema === 'nieve') {
      em.push(add('vfx_copo', { emitZone: R(-30, -20, W * 0.6, H * 0.5), speedX: { min: 150, max: 240 }, speedY: { min: 50, max: 100 }, lifespan: 4500, scale: { min: 0.3, max: 0.75 }, alpha: { min: 0.6, max: 0.95 }, frequency: 9, maxParticles: Math.round(420 * f) }, 2.86));
    }
    const velo = sc.add.rectangle(W / 2, H / 2, W + 40, H + 40, cfg.velo).setDepth(2.88).setAlpha(0);
    v.clima = { cfg, em, velo, w: 0, base: em.map(e => e.frequency) };
  }
  // Intensidad 0–1 del episodio de clima según el tiempo de juego (con subida y bajada de 6 s)
  function vfxClima() {
    const v = vfx, c = v && v.clima;
    if (!c) return;
    const { periodo, dura } = c.cfg, t = (G.t + periodo * 0.55) % periodo, ini = periodo - dura;
    let w = t < ini ? 0 : Math.min(1, (t - ini) / 6, (periodo - t) / 6);
    if (G.fase !== 'jugando') w = 0;
    if (Math.abs(w - c.w) < 0.01 && (w === 0) === (c.w === 0)) return;
    c.w = w;
    c.velo.setAlpha(w * c.cfg.veloMax);
    c.em.forEach((e, i) => {
      const on = w > 0.05;
      if (on !== e.emitting) e.emitting = on;
      if (on) e.frequency = c.base[i] / Math.max(0.15, w) / v.factor;
    });
  }

  // Pulso rojo en los bordes y temblor al llegar un jefe (capa HTML sobre el mapa)
  function vfxPulsoCrear() {
    if ($('vfxPulso')) return;
    const st = document.createElement('style');
    st.textContent = '#vfxPulso{position:absolute;inset:0;pointer-events:none;z-index:4;opacity:0;box-shadow:inset 0 0 90px 26px rgba(220,30,30,.8);background:rgba(50,0,0,.22)}' +
      '#vfxPulso.on{animation:vfxPulso 1.7s ease-out}@keyframes vfxPulso{0%{opacity:0}12%{opacity:1}35%{opacity:.3}52%{opacity:.85}100%{opacity:0}}';
    document.head.appendChild(st);
    const par = $('mapa'), d = document.createElement('div');
    d.id = 'vfxPulso';
    if (getComputedStyle(par).position === 'static') par.style.position = 'relative';
    par.appendChild(d);
  }
  function vfxPulso(fuerte) {
    const d = $('vfxPulso');
    if (d) { d.classList.remove('on'); void d.offsetWidth; d.classList.add('on'); }
    vfx.sc.cameras.main.shake(fuerte ? 800 : 450, fuerte ? 0.006 : 0.0035);
  }
  // Retroceso: la torre que acaba de disparar se dibuja 1,8 px hacia atrás por 80 ms
  function vfxConRetro(t, dibuja) {
    const d = t.vRetro != null ? G.t - t.vRetro : 1;
    if (!(d >= 0 && d < 0.08)) return dibuja();
    const k = 1 - d / 0.08, ox = -Math.cos(t.ang || 0) * 1.8 * k, oy = -Math.sin(t.ang || 0) * 1.8 * k;
    t.x += ox; t.y += oy; dibuja(); t.x -= ox; t.y -= oy;
  }
  function vfxDisparo(x, y) {
    let mejor = null, dm = 24;
    for (const t of G.torres) { const d = Math.hypot(t.x - x, t.y - y); if (d < dm) { dm = d; mejor = t; } }
    if (mejor) mejor.vRetro = G.t;
  }
  // Tamaño visible de una explosión: crece menos que el radio real para no tapar la fila de enemigos (v0.29);
  // los jefes conservan su explosión grande
  function zExplosion(f) { const z = f.e || 1; return f.jefe ? z : Math.min(1.7, 0.55 + 0.45 * z); }
  function vfxExplosion(x, y, z) {
    const em = vfx.em;
    em.fuego.explode(vfxN(8 * z), x, y); em.humo.explode(vfxN(5 * z), x, y); em.escombro.explode(vfxN(5 * z), x, y);
    vfx.fogonazos.push({ x, y, t0: G.t, r: 9 * z, c: 0xffb13b });
    vfxQuema(x, y, 6 + 6 * z);
  }
  function vfxQuema(x, y, r, c) {
    vfx.quemas.push({ x, y, r, t0: G.t, c: c || 0x15110e });
    if (vfx.quemas.length > 140) vfx.quemas.shift();
  }
  // Marcas en el suelo y restos: se dibujan cada cuadro y se apagan solos
  function vfxMarcas() {
    const v = vfx, M = v.marcas;
    M.clear();
    v.quemas = v.quemas.filter(q => G.t >= q.t0 && G.t - q.t0 < 45);
    for (const q of v.quemas) {
      const a = 0.3 * Math.min(1, (45 - (G.t - q.t0)) / 10);
      M.fillStyle(q.c, a * 0.55).fillCircle(q.x, q.y, q.r);
      M.fillStyle(q.c, a).fillCircle(q.x, q.y, q.r * 0.55);
    }
    v.restos = v.restos.filter(r => G.t >= r.t0 && G.t - r.t0 < r.dura);
    for (const r of v.restos) {
      const edad = G.t - r.t0, a = Math.min(1, (r.dura - edad) / 3), cs = Math.cos(r.ang || 0), sn = Math.sin(r.ang || 0);
      const caja2 = (hx, hy, w, h) => [[hx, hy], [hx + w, hy], [hx + w, hy + h], [hx, hy + h]].map(([px, py]) => ({ x: r.x + px * cs - py * sn, y: r.y + px * sn + py * cs }));
      if (r.tipo === 'tanque' || r.tipo === 'jefe') {
        const s2 = r.tipo === 'jefe' ? 1.9 : 1;
        M.fillStyle(0x1d1b19, 0.85 * a).fillPoints(caja2(-9 * s2, -6 * s2, 18 * s2, 12 * s2), true);
        M.fillStyle(0x2c2926, 0.9 * a).fillCircle(r.x, r.y, 4.5 * s2);
        M.lineStyle(2.2 * s2, 0x2c2926, 0.9 * a).lineBetween(r.x, r.y, r.x + cs * 9 * s2 + sn * 3, r.y + sn * 9 * s2 - cs * 3);
        if (edad < 4 && Math.random() < 0.35 * v.factor) v.em.humoResto.emitParticleAt(r.x + (Math.random() - 0.5) * 8 * s2, r.y + (Math.random() - 0.5) * 6 * s2, 1);
        if (edad < 3) v.luz.fillStyle(0xff6a1a, 0.5 * (1 - edad / 3)).fillCircle(r.x + sn * 3, r.y - cs * 3, 2.5 * s2);
      } else if (r.tipo === 'dron') {
        M.fillStyle(0x24221f, 0.8 * a).fillCircle(r.x, r.y, 4);
        M.lineStyle(1.6, 0x24221f, 0.8 * a).lineBetween(r.x - 6, r.y - 5, r.x + 6, r.y + 5).lineBetween(r.x - 6, r.y + 5, r.x + 6, r.y - 5);
        if (edad < 2.5 && Math.random() < 0.25 * v.factor) v.em.humoResto.emitParticleAt(r.x, r.y, 1);
      }
    }
  }

  function vfxCuadro() {
    const v = vfx;
    if (!v) return;
    const S = v.sombra, L = v.luz;
    S.clear(); L.clear();
    vfxNoche();
    vfxClima();
    sombrasVivas(); aguaViva(); nieblaViva();
    // Partículas al ritmo del juego (quietas en pausa)
    const ts = G.pausa ? 0 : Math.min(G.vel || 1, 2);
    for (const k in v.em) v.em[k].timeScale = ts;
    for (const a of v.amb) a.timeScale = G.pausa ? 0 : 1;
    if (v.clima) for (const e of v.clima.em) e.timeScale = G.pausa ? 0 : 1;
    vfxMarcas();

    // Partículas según los efectos nuevos de este cuadro
    for (const f of G.efectos) {
      if (f._v) continue;
      f._v = 1;
      const em = v.em;
      if (f.k === 'explosion') {
        const z = zExplosion(f);
        if (f.muere === 'dron') {
          // El dron cae girando hacia su sombra, ardiendo, y estalla al tocar el suelo
          v.caidas.push({ x: f.x, y: f.y, ang: f.ang || 0, t0: G.t });
          em.fuego.explode(vfxN(4), f.x, f.y);
        } else {
          vfxExplosion(f.x, f.y, z);
          if (f.muere === 'blindado') v.restos.push({ x: f.x, y: f.y, ang: f.ang, tipo: 'tanque', t0: G.t, dura: 14 });
          if (f.jefe) {
            // Jefe: explosiones en cadena y casco quemado que queda humeando
            v.sc.cameras.main.shake(500, 0.005);
            for (let i = 1; i <= 4; i++) v.pendientes.push({ t: G.t + i * 0.22, x: f.x + (Math.random() - 0.5) * 34, y: f.y + (Math.random() - 0.5) * 26, z: 1.4 + Math.random() });
            v.restos.push({ x: f.x, y: f.y, ang: f.ang, tipo: 'jefe', t0: G.t, dura: 25 });
          }
        }
      }
      else if (f.k === 'polvo' && f.muere) { em.polvo.explode(vfxN(4), f.x, f.y); em.chispa.explode(vfxN(3), f.x, f.y); em.escombro.explode(vfxN(2), f.x, f.y); } else if (f.k === 'estallido') {
        (f.color === 0xb98bff ? em.violeta : em.chispa).explode(vfxN(6), f.x, f.y);
        if (f.r > 30) em.fuego.explode(vfxN(5), f.x, f.y);
      } else if (f.k === 'hielo') em.hielo.explode(vfxN(f.r > 60 ? 14 : 8), f.x, f.y);
      else if (f.k === 'polvo') em.polvo.explode(vfxN(4), f.x, f.y);
      else if (f.k === 'chispa') { em.chispa.explode(vfxN(3), f.x2, f.y2); vfxDisparo(f.x0 != null ? f.x0 : f.x1, f.y0 != null ? f.y0 : f.y1); }
      else if (f.k === 'rayo') em.chispa.explode(vfxN(4), f.x2, f.y2);
      else if (f.k === 'traza') {
        if (Math.random() < 0.45 * v.factor) em.chispa.explode(1, f.x2, f.y2);
        v.fogonazos.push({ x: f.x1, y: f.y1, t0: G.t, r: 4 });
        vfxDisparo(f.x0 != null ? f.x0 : f.x1, f.y0 != null ? f.y0 : f.y1);
      }
      else if (f.k === 'estallido' && f.color === 0xb98bff && f.r > 12) vfxQuema(f.x, f.y, 5, 0x1a1230);
    }
    for (const p of G.proyectiles) {
      if (p._v || p.espera > 0) continue;
      p._v = 1;
      const o3 = origen3D(p.x, p.y);
      v.fogonazos.push({ x: o3.x, y: o3.y, t0: G.t, r: p.k === 'plasma' ? 7 : 5, c: p.k === 'plasma' ? 0xb98bff : 0xffc46b });
      vfxDisparo(p.x, p.y);
    }
    // Estelas detrás de cada proyectil en vuelo (en calidad baja, un cuadro sí y otro no)
    v.par = !v.par;
    if (!G.pausa && (v.factor >= 1 || v.par)) for (const p of G.proyectiles) {
      if (p.espera > 0) continue;
      const a = p.ang || 0;
      if (p.k === 'plasma') v.em.rastro.emitParticleAt(p.x, p.y, 1);
      else v.em.estela.emitParticleAt(p.x - Math.cos(a) * 9, p.y - Math.sin(a) * 9, 1);
    }
    // Explosiones en cadena pendientes (jefes)
    v.pendientes = v.pendientes.filter(q => { if (G.t >= q.t) { vfxExplosion(q.x, q.y, q.z); return false; } return G.t >= q.t - 2; });
    // Drones cayendo: giran, se achican hacia su sombra y estallan al tocar el suelo
    v.caidas = v.caidas.filter(c => {
      const k = (G.t - c.t0) / 0.55;
      if (k < 0) return false;
      const x = c.x + 12 * k, y = c.y + 16 * k * k, giro = c.ang + k * 9, sc2 = 1 - 0.35 * k, cs = Math.cos(giro), sn = Math.sin(giro);
      if (k >= 1) {
        vfxExplosion(c.x + 12, c.y + 16, 0.8);
        v.restos.push({ x: c.x + 12, y: c.y + 16, ang: c.ang, tipo: 'dron', t0: G.t, dura: 9 });
        return false;
      }
      S.lineStyle(2.4 * sc2, 0x1d1b19, 0.95).lineBetween(x - cs * 7 * sc2, y - sn * 7 * sc2, x + cs * 7 * sc2, y + sn * 7 * sc2).lineBetween(x + sn * 7 * sc2, y - cs * 7 * sc2, x - sn * 7 * sc2, y + cs * 7 * sc2);
      if (!G.pausa) v.em.fuego.emitParticleAt(x, y, 1);
      return true;
    });
    // Llegada de un jefe: pulso rojo y temblor
    for (const e of G.enemigos) if (e.def.jefe && !e._vj) { e._vj = 1; if (G.fase === 'jugando') vfxPulso(e.tipo === 'jefeFinal'); }
    // Torres con vida: luz de estado que parpadea y arcos sueltos en las de electricidad
    for (const t of G.torres) {
      const on = !(t.apagada > 0), parp = Math.sin(G.t * 3 + t.x * 0.37 + t.y * 0.11) > 0.55;
      L.fillStyle(on ? 0x6dff8a : 0xff4a4a, parp ? 0.75 : 0.2).fillCircle(t.x + 11, t.y - 11, 1.4);
      if ((t.tipo === 'rayo' || t.tipo === 'tesla') && on && Math.sin(G.t * 2.3 + t.x * 0.13) > 0.93) {
        const a0 = G.t * 11 + t.y, tr = es3D(t), r1 = tr ? 5 : 12, r2 = tr ? 12 : 19, c0 = tr ? boca3D(t) : t;   // en 3D salen de la esfera
        L.lineStyle(1.3, 0x9fd8ff, 0.85).lineBetween(c0.x + Math.cos(a0) * r1, c0.y + Math.sin(a0) * r1, c0.x + Math.cos(a0 + 0.35) * r2, c0.y + Math.sin(a0 + 0.35) * r2)
          .lineBetween(c0.x + Math.cos(a0 + 0.35) * r2, c0.y + Math.sin(a0 + 0.35) * r2, c0.x + Math.cos(a0 + 0.6) * (r2 - 3), c0.y + Math.sin(a0 + 0.6) * (r2 - 3));
      }
      if (t.tipo === 'laser' && t.haz && t.activa) { const o = salidaHaz(t, { ang: t.ang || 0 }); L.fillStyle(0xff4d4d, 0.55 + 0.25 * Math.sin(G.t * 30)).fillCircle(o.x, o.y, 4); }
    }

    // Capa de luz (aditiva, con brillo): haces, proyectiles, descargas, explosiones, fogonazos y destellos de daño
    for (const t of G.torres) {
      if (!t.haz || !t.activa) continue;
      for (const h of [t.haz, ...(t.hacesExtra || [])]) {
        const { x: ox, y: oy } = salidaHaz(t, h);
        L.lineStyle(Math.min(h.ancho * 0.8, 8), h.furia ? 0xff9a3a : 0xff3b3b, vfx.oscuro ? 0.12 : 0.2).lineBetween(ox, oy, h.x2, h.y2);
        L.fillStyle(0xff6a5a, 0.45).fillCircle(h.x2, h.y2, 5 + h.ancho * 0.5);
      }
    }
    for (const p of G.proyectiles) {
      if (p.espera > 0) continue;
      if (p.k === 'plasma') L.fillStyle(0xb98bff, 0.5).fillCircle(p.x, p.y, 10);
      else { const a = p.ang || 0; L.fillStyle(0xffa62b, 0.55).fillCircle(p.x - Math.cos(a) * 8, p.y - Math.sin(a) * 8, 4.5); }
    }
    for (const f of G.efectos) {
      const k = f.t / f.dur;
      if (f.k === 'chispa' || f.k === 'rayo') L.lineStyle(7, f.color || 0x9fd8ff, 0.45 * (1 - k)).lineBetween(f.x1, f.y1, f.x2, f.y2);
      else if (f.k === 'estallido') L.fillStyle(f.color, 0.42 * (1 - k)).fillCircle(f.x, f.y, f.r * (0.5 + 0.6 * k));
      else if (f.k === 'explosion') { const z = zExplosion(f); L.fillStyle(0xff8a1f, 0.6 * (1 - k)).fillCircle(f.x, f.y, (7 + 13 * k) * z); }
      else if (f.k === 'traza') L.lineStyle(2.4, 0xfff3a0, 0.5 * (1 - k)).lineBetween(f.x1, f.y1, f.x2, f.y2);
      else if (f.k === 'hielo') L.fillStyle(0xbfeeff, 0.28 * (1 - k)).fillCircle(f.x, f.y, f.r * (0.35 + 0.65 * k));
      else if (f.k === 'pulso') L.lineStyle(5, f.color, 0.4 * (1 - k)).strokeCircle(f.x, f.y, f.r * (0.2 + 0.8 * k));
    }
    v.fogonazos = v.fogonazos.filter(q => G.t - q.t0 < 0.09);
    for (const q of v.fogonazos) L.fillStyle(q.c || 0xfff0b0, 0.8 * (1 - (G.t - q.t0) / 0.09)).fillCircle(q.x, q.y, q.r);
    for (const e of G.enemigos) {
      if (e.tGolpe == null || e.oculto) continue;
      const d = G.t - e.tGolpe;
      if (d < 0.1) L.fillStyle(0xffffff, 0.22 * (1 - d / 0.1)).fillCircle(e.x, e.y, e.def.jefe ? 15 : 7);
    }

    // Rendimiento: con menos de ~38 cuadros por segundo durante 4 s, se apaga el brillo y bajan las partículas
    const ahora = performance.now(), dt = (ahora - v.tPrev) / 1000; v.tPrev = ahora;
    const fps = v.sc.game.loop.actualFps;
    if (G.fase === 'jugando' && !G.pausa && fps < 38) v.lento += dt; else v.lento = Math.max(0, v.lento - dt);
    if (v.lento > 4 && (v.bloom || v.factor > 0.5)) {
      if (v.bloom) { try { v.luz.postFX.clear(); } catch (e) { /* nada */ } v.bloom = null; }
      v.factor = 0.5; v.lento = 0;   // también apaga niebla, agua y borde de luz
      if (v.webgl) tonoAces(v.sc.cameras.main, false);
      aviso('Efectos visuales reducidos para mantener la fluidez');
    }
  }

  // v0.31 — Base viva: luces que parpadean, daño visible según las vidas perdidas y destello rojo al recibir un golpe
  function centroBase() {
    const fin = PUNTOS[PUNTOS.length - 1];
    return baseCentral() ? { x: fin.x, y: fin.y, r: RADIO_BASE } : { x: W - 19, y: fin.y, r: 30 };
  }
  function dibujarBaseViva(g) {
    const b = centroBase(), k = G.vidas / Math.max(1, D.inicio.vidas), t = G.t;
    if (T3D.ok.base) b.y -= 8;   // sobre el techo del modelo
    // Balizas: verde con vida alta, ámbar a media, roja al final
    const cb = k > 0.6 ? 0x3ddc6a : k > 0.3 ? 0xffb020 : 0xff3b3b, parp = 0.45 + 0.55 * Math.max(0, Math.sin(t * (k > 0.3 ? 3 : 7)));
    const luces = baseCentral() ? [[-b.r * 0.7, -b.r * 0.7], [b.r * 0.7, b.r * 0.7]] : [[-8, -27], [-8, 27]];
    for (const [dx, dy] of luces) {
      g.fillStyle(cb, 0.25 * parp).fillCircle(b.x + dx, b.y + dy, 6);
      g.fillStyle(cb, parp).fillCircle(b.x + dx, b.y + dy, 2.4);
    }
    // Daño: grietas desde 75%, chispas desde 50%, fuego desde 25%
    if (k < 0.75) {
      g.lineStyle(1.3, 0x2a2a2a, 0.85);
      g.lineBetween(b.x - 6, b.y - 14, b.x - 2, b.y - 7).lineBetween(b.x - 2, b.y - 7, b.x - 7, b.y - 2);
      if (k < 0.5) g.lineBetween(b.x + 5, b.y + 9, b.x + 9, b.y + 15).lineBetween(b.x + 9, b.y + 15, b.x + 4, b.y + 19);
    }
    if (k < 0.5 && Math.sin(t * 13) > 0.85) {
      g.fillStyle(0xfff3a0, 1).fillCircle(b.x + 6 + Math.sin(t * 31) * 4, b.y + 12, 1.4);
      g.fillStyle(0xffd23f, 1).fillCircle(b.x + 3 + Math.cos(t * 23) * 5, b.y + 15, 1.1);
    }
    if (k < 0.25) {
      const f = 0.7 + 0.3 * Math.sin(t * 17);
      g.fillStyle(0xff6a1a, 0.55 * f).fillCircle(b.x - 5, b.y - 9, 5 * f);
      g.fillStyle(0xffd23f, 0.85 * f).fillCircle(b.x - 5, b.y - 9, 2.4 * f);
    }
    if (VFX && vfx && k < 0.75 && G.fase === 'jugando' && !G.pausa && Math.random() < (k < 0.25 ? 0.5 : k < 0.5 ? 0.25 : 0.1) * vfx.factor)
      vfx.em.humoResto.emitParticleAt(b.x - 5 + (Math.random() - 0.5) * 8, b.y - 9, 1);
    // Destello al recibir un golpe
    const dg = t - (G.tGolpeBase || -9);
    if (dg >= 0 && dg < 0.6) {
      const q = dg / 0.6;
      g.lineStyle(3 * (1 - q), 0xff3b3b, 0.9 * (1 - q)).strokeCircle(b.x, b.y, b.r + 4 + 22 * q);
      g.fillStyle(0xff3b3b, 0.25 * (1 - q)).fillCircle(b.x, b.y, b.r + 2);
    }
  }

  function dibujar() {
    let g = gDin;
    g.clear();
    if (T3D.gb) { T3D.gb.clear(); g = T3D.gb; T3D.le.forEach(o => o.setVisible(false)); T3D.ne = 0; base3D(); }
    if (T3D.listo) for (const f of G.efectos) {   // trazas y rayos parten de la boca del modelo
      if (f._b || (f.k !== 'traza' && f.k !== 'rayo' && f.k !== 'chispa')) continue;
      const o = origen3D(f.x1, f.y1); f._b = 1; f.x0 = f.x1; f.y0 = f.y1; f.x1 = o.x; f.y1 = o.y;
    }
    if (T3D.g) { T3D.g.clear(); for (let i = 0; i < T3D.l.length; i++) T3D.l[i].setVisible(false); T3D.n = 0; }
    if (VFX) vfxCuadro();
    if (G.fase !== 'menu') dibujarBaseViva(T3D.ok.base ? gDin : g);
    { const f = mapaId + ':' + G.torres.length + ':' + G.torres.reduce((a, t) => a + t.x * 3 + t.y * 7, 0); if (f !== firmaDecor) { firmaDecor = f; dibujarDecor(); } }

    // Zonas de frío activas
    for (const t of G.torres) {
      if (t.s && t.s.lento && t.activa) {
        g.fillStyle(COL.hielo, 0.22).fillCircle(t.x, t.y, t.s.alcance);
        g.lineStyle(1, 0xffffff, 0.5).strokeCircle(t.x, t.y, t.s.alcance);
      }
    }

    // Lugar elegido para construir: muestra alcance, combos que se activarían y la torre "fantasma"
    if (txtPrev && !(G.puntoSel && G.tipoSel)) txtPrev.setVisible(false);
    if (G.puntoSel && G.tipoSel) {
      const { x, y, ok } = G.puntoSel, def = D.torres[G.tipoSel];
      // Zona de combo de las torres cercanas que combinan con la que se va a construir
      for (const t of G.torres) {
        if (sinergiaDe(G.tipoSel, t.tipo).length && Math.hypot(t.x - x, t.y - y) < 130) {
          circuloPunteado(g, t.x, t.y, COLOC.distCombo, 0x3a2a10, 0.35, 2.5);
          circuloPunteado(g, t.x, t.y, COLOC.distCombo, COL.oro, 0.85, 1.2);
        }
      }
      marcarAlcance(g, x, y, def.alcance, G.tipoSel);
      let nomPrev = [];
      if (ok) {
        for (const t of G.torres) {
          if (t === G.moviendo) continue;
          if (contiguas({ x, y }, t) && sinergiaDe(G.tipoSel, t.tipo).length) {
            enlace(g, x, y, t.x, t.y, 0.9);
            for (const sg of sinergiaDe(G.tipoSel, t.tipo)) if (!nomPrev.includes(sg.nombre)) nomPrev.push(sg.nombre);
          }
        }
        g.lineStyle(2, 0xffffff, 0.9).strokeRoundedRect(x - 18, y - 18, 36, 36, 7);
      }
      dibujarTorre(g, { tipo: G.tipoSel, x, y, ang: -Math.PI / 2, nivel: 0 }, 0.7);
      if (txtPrev) {
        if (nomPrev.length) {
          txtPrev.setText('+ ' + nomPrev.join(' · '));
          const mw = txtPrev.width / 2 + 4;
          txtPrev.setPosition(Math.max(mw, Math.min(W - mw, x)), y < 40 ? y + 36 : y - 21).setOrigin(0.5, y < 40 ? 0 : 1).setVisible(true);
        } else txtPrev.setVisible(false);
      }
      if (!ok) {
        g.fillStyle(0xe5342a, 0.45).fillRoundedRect(x - 17, y - 17, 34, 34, 6);
        g.lineStyle(2.5, 0xffffff, 0.95).lineBetween(x - 8, y - 8, x + 8, y + 8).lineBetween(x + 8, y - 8, x - 8, y + 8);
      }
    }

    if (G.torreSel) marcarAlcance(g, G.torreSel.x, G.torreSel.y, G.torreSel.s.alcance, G.torreSel.tipo);
    for (const en of G.enlaces || []) if (!en.trio) enlace(g, en.a.x, en.a.y, en.b.x, en.b.y, 0.85);
    // Minas sembradas en el camino
    for (const m of G.minas || []) {
      g.fillStyle(0x000000, 0.25).fillCircle(m.x + 1, m.y + 1.5, 4.6);
      g.fillStyle(0x3b3a2c, 1).fillCircle(m.x, m.y, 4.3);
      g.lineStyle(1, 0x1c1b14, 1).strokeCircle(m.x, m.y, 4.3);
      g.fillStyle(0x6d6340, 1).fillCircle(m.x, m.y, 2.2);
      const parpadeo = Math.sin((G.t - m.t0) * 6) > 0.4;
      g.fillStyle(parpadeo ? 0xff4a3a : 0x7a2a22, 1).fillCircle(m.x, m.y, 1.1);
    }
    for (const t of G.torres) { if (VFX) vfxConRetro(t, () => dibujarTorre(g, t, 1)); else dibujarTorre(g, t, 1); }
    // Torres apagadas por un pulso EMP: velo gris y chispas azules
    for (const t of G.torres) {
      if (!(t.apagada > 0)) continue;
      const q = es3D(t) ? T3D.g : g;   // sobre el modelo 3D
      q.fillStyle(0x0a1020, 0.45).fillRoundedRect(t.x - 15, t.y - 15, 30, 30, 5);
      q.lineStyle(1.5, 0x4aa8ff, 0.9);
      for (let i = 0; i < 2; i++) {
        const a = G.t * 7 + i * Math.PI, r0 = 8, x0 = t.x + Math.cos(a) * r0, y0 = t.y + Math.sin(a) * r0;
        q.lineBetween(x0, y0, x0 + 4, y0 - 3); q.lineBetween(x0 + 4, y0 - 3, x0 + 2, y0 + 3); q.lineBetween(x0 + 2, y0 + 3, x0 + 7, y0);
      }
    }
    medidoresCombo(g);
    for (const en of G.enlaces || []) if (en.trio) marcasTrio(g, en);
    if (G.torreSel) {
      const t = G.torreSel;
      g.lineStyle(4, 0x3a2a10, 0.5).strokeRoundedRect(t.x - 18, t.y - 18, 36, 36, 7);
      g.lineStyle(2, 0xffffff, 1).strokeRoundedRect(t.x - 18, t.y - 18, 36, 36, 7);
    }

    const gB = g; g = gDin;   // desde aquí se dibuja encima de los enemigos 3D; las marcas de suelo siguen debajo
    for (const e of G.enemigos) {
      const e3 = enemigo3Dlisto(e);
      // v0.30: enemigos más grandes (solo el dibujo; el tamaño de impacto no cambia) y con marca de color por tipo
      const esc = ESC_ENEMIGO[e.tipo] || 1.3, rBase = RADIO_MARCA[e.tipo] || 10;
      if (!e.oculto) {
        const col = COLOR_TIPO[e.tipo] || 0xff5a4a, rm = rBase * esc;
        gB.fillStyle(col, e.def.aereo ? 0.10 : 0.16).fillEllipse(e.x, e.y + 1, rm * 2.1, rm * 1.7);
        gB.lineStyle(1.6, col, e.def.aereo ? 0.45 : 0.7).strokeEllipse(e.x, e.y + 1, rm * 2.1, rm * 1.7);
      }
      g.save(); g.translateCanvas(e.x, e.y); g.scaleCanvas(esc, esc); g.translateCanvas(-e.x, -e.y);
      if (e3) { enemigo3D(e); estadoEnemigo(g, e, T3D.uni[e.tipo].alt); } else {
      if (VFX && vfx) { if (vfx.factor >= 1 && !e.oculto && G.enemigos.length <= 70) bordeLuz(g, e); kSombra = 0; }
      dibujarEnemigo(g, e);
      kSombra = VFX ? 0.4 : 1;
      }
      g.restore();
      if (e.elite && !e.oculto) {
        const r = (e.def.jefe ? 20 : e.tipo === 'blindado' || e.tipo === 'nodriza' ? 13 : 10) * esc + 1.5 * Math.sin(G.t * 6 + e.dist * 0.05);
        const ga = e3 ? gB : g;
        ga.lineStyle(3.5, 0x2a1a05, 0.5).strokeCircle(e.x, e.y, r);
        ga.lineStyle(2, 0xffd23f, 0.95).strokeCircle(e.x, e.y, r);
        // Corona dorada sobre el élite
        const cy = e.y - r - 4 - (e3 ? T3D.uni[e.tipo].alt * esc : 0);
        g.fillStyle(0xffd23f, 1).fillPoints([{ x: e.x - 5, y: cy + 3 }, { x: e.x - 5, y: cy - 2 }, { x: e.x - 2.5, y: cy + 0.5 }, { x: e.x, y: cy - 3.5 }, { x: e.x + 2.5, y: cy + 0.5 }, { x: e.x + 5, y: cy - 2 }, { x: e.x + 5, y: cy + 3 }], true);
        g.lineStyle(1, 0x5a3a00, 1).strokePoints([{ x: e.x - 5, y: cy + 3 }, { x: e.x - 5, y: cy - 2 }, { x: e.x - 2.5, y: cy + 0.5 }, { x: e.x, y: cy - 3.5 }, { x: e.x + 2.5, y: cy + 0.5 }, { x: e.x + 5, y: cy - 2 }, { x: e.x + 5, y: cy + 3 }], true);
      }
    }

    // Haces de las torres láser
    for (const t of G.torres) {
      if (!t.haz || !t.activa) continue;
      const parpadeo = 0.85 + 0.15 * Math.sin(G.t * 40 + t.x);
      for (const h of [t.haz, ...(t.hacesExtra || [])]) {
        const { x: ox, y: oy } = salidaHaz(t, h);
        g.lineStyle(Math.min(h.ancho * 1.1, 12), h.furia ? 0xff9a3a : 0xff3b3b, 0.16 * parpadeo).lineBetween(ox, oy, h.x2, h.y2);
        g.lineStyle(Math.max(2, h.ancho * 0.55), h.furia ? 0xffb35a : 0xff4d4d, 0.65 * parpadeo).lineBetween(ox, oy, h.x2, h.y2);
        g.lineStyle(h.furia ? 2.4 : 1.4, 0xffffff, 0.9).lineBetween(ox, oy, h.x2, h.y2);
      }
    }

    // Proyectiles en vuelo
    for (const p of G.proyectiles) {
      if (p.espera > 0) continue;
      const a = p.ang || 0, cs = Math.cos(a), sn = Math.sin(a);
      if (p.k === 'plasma') {
        const r = p.critico ? 6 : 4;
        g.lineStyle(r, 0xb98bff, 0.35).lineBetween(p.x - cs * 12, p.y - sn * 12, p.x, p.y);
        g.fillStyle(0xb98bff, 0.6).fillCircle(p.x, p.y, r + 2);
        g.fillStyle(COL.plasmaLuz, 1).fillCircle(p.x, p.y, r);
        g.fillStyle(0xffffff, 1).fillCircle(p.x, p.y, r * 0.45);
      } else {
        g.lineStyle(3, 0xffffff, 0.35).lineBetween(p.x - cs * 16, p.y - sn * 16, p.x - cs * 6, p.y - sn * 6);
        poli(g, p.x, p.y, a, [[-9, -1.5], [-5, 0], [-9, 1.5]], 0xffa62b, 1);
        poli(g, p.x, p.y, a, caja(-5, -1.8, 8, 3.6), 0xe8ecef, 1, 0x3d474e, 0.8);
        poli(g, p.x, p.y, a, [[3, -1.8], [6.5, 0], [3, 1.8]], 0xc0392b, 1);
      }
    }

    for (const f of G.efectos) {
      const k = f.t / f.dur;
      if (f.k === 'traza') {
        g.lineStyle(f.h ? 3 : 2, f.h ? 0x9fe8ff : 0xfff3a0, 0.9 * (1 - k)).lineBetween(f.x1, f.y1, f.x2, f.y2);
        g.fillStyle(0xffffff, 1 - k).fillCircle(f.x2, f.y2, f.h ? 3.4 : 2.2);
      } else if (f.k === 'chispa') {
        // Descarga eléctrica en zigzag
        const dx = f.x2 - f.x1, dy = f.y2 - f.y1, L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
        const pts = [[f.x1, f.y1]];
        for (let i = 1; i < 5; i++) {
          const off = Math.sin(f.s + i * 2.7 + f.t * 30) * Math.min(7, L * 0.12);
          pts.push([f.x1 + dx * i / 5 + nx * off, f.y1 + dy * i / 5 + ny * off]);
        }
        pts.push([f.x2, f.y2]);
        for (let i = 0; i < pts.length - 1; i++) {
          g.lineStyle(4, f.color, 0.45 * (1 - k)).lineBetween(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
          g.lineStyle(1.4, 0xffffff, 1 - k).lineBetween(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
        }
        g.fillStyle(0xffffff, 0.9 * (1 - k)).fillCircle(f.x2, f.y2, 2.6);
      } else if (f.k === 'rayo') {
        g.lineStyle(3 + 9 * (1 - k), f.color, 0.6 * (1 - k)).lineBetween(f.x1, f.y1, f.x2, f.y2);
        g.lineStyle(1 + 3 * (1 - k), 0xffffff, 1 - k).lineBetween(f.x1, f.y1, f.x2, f.y2);
      } else if (f.k === 'hielo') {
        const r = f.r * (0.35 + 0.65 * k);
        g.fillStyle(0xe8fbff, 0.6 * (1 - k)).fillCircle(f.x, f.y, r);
        g.lineStyle(3, 0xffffff, 1 - k).strokeCircle(f.x, f.y, r);
        for (let i = 0; i < 8; i++) {
          const a = i * Math.PI / 4 + 0.3, cs = Math.cos(a), sn = Math.sin(a);
          g.lineStyle(2.2, COL.crioAzul, 1 - k).lineBetween(f.x + cs * r * 0.4, f.y + sn * r * 0.4, f.x + cs * r * 1.08, f.y + sn * r * 1.08);
        }
      } else if (f.k === 'pulso') {
        g.lineStyle(3, f.color, 0.85 * (1 - k)).strokeCircle(f.x, f.y, f.r * (0.2 + 0.8 * k));
        g.fillStyle(f.color, 0.12 * (1 - k)).fillCircle(f.x, f.y, f.r * (0.2 + 0.8 * k));
      } else if (f.k === 'anillo') {
        g.lineStyle(4, 0xffffff, 0.9 * (1 - k)).strokeCircle(f.x, f.y, f.r * (0.3 + 0.7 * k));
        g.lineStyle(2, COL.crioAzul, 1 - k).strokeCircle(f.x, f.y, f.r * (0.3 + 0.7 * k) - 3);
      } else if (f.k === 'estallido') {
        const r = f.r * (0.4 + 0.6 * k);
        g.fillStyle(f.color, 0.5 * (1 - k)).fillCircle(f.x, f.y, r);
        g.fillStyle(0xffffff, 0.7 * (1 - k)).fillCircle(f.x, f.y, r * 0.45);
        g.lineStyle(2.5, f.color, 1 - k).strokeCircle(f.x, f.y, r);
      } else if (f.k === 'polvo') {
        g.fillStyle(TM.polvo[0], 0.75 * (1 - k)).fillCircle(f.x, f.y, 4 + 9 * k);
        g.fillStyle(TM.polvo[1], 0.5 * (1 - k)).fillCircle(f.x + 3, f.y - 2, 3 + 6 * k);
      } else if (f.k === 'explosion') {
        const z = zExplosion(f);
        g.fillStyle(0x2a2625, 0.5 * (1 - k)).fillCircle(f.x, f.y, (8 + 14 * k) * z);
        g.fillStyle(0xff8a1f, 0.95 * (1 - k)).fillCircle(f.x, f.y, (5 + 11 * k) * z);
        g.fillStyle(0xfff3a0, 1 - k).fillCircle(f.x, f.y, (3 + 5 * k) * z);
      }
    }

    // Barra de vida del jefe: va en la página (no en el mapa) para que se vea aunque haya zoom
    const jefe = G.enemigos.find(e => e.def.jefe && e.vivo);
    mostrar($('barraJefe'), !!jefe);
    document.body.classList.toggle('conJefe', !!jefe);   // el aviso baja para no tapar la barra del jefe
    if (jefe) {
      poner($('barraJefeVida').style, 'width', Math.round(Math.max(0, jefe.vida / jefe.vidaMax) * 100) + '%');
      poner($('barraJefeNombre'), 'textContent', jefe.def.nombre.toUpperCase());
    }
  }

  // ── Zoom del mapa: pellizcar con dos dedos, rueda del mouse o botones + / −. Con zoom, un dedo arrastra el mapa ──
  const ZMAX = 2.5;
  let zoomMapa = 1;

  // LUPA (teléfono): mientras el dedo ubica o arrastra una torre, una segunda cámara muestra ampliado el
  // lugar elegido arriba del dedo (o al costado si no cabe), para ver lo que el dedo tapa.
  let lupaCam = null;
  function mostrarLupa(p) {
    if (!lupaCam || !G.puntoSel) return ocultarLupa();
    const cam = escena.cameras.main, lienzo = juego.canvas, r = lienzo.getBoundingClientRect();
    if (!r.width) return;
    const k = (W * ESC) / r.width;                    // px del juego por px de pantalla
    const tam = 124 * k, sep = 92 * k, ancho = W * ESC, alto = H * ESC;
    let cx = p.x, cy = p.y - sep - tam / 2;
    if (cy - tam / 2 < 0) {                           // sin espacio arriba: al costado del dedo
      cy = Math.max(tam / 2, Math.min(alto - tam / 2, p.y));
      cx = p.x + sep + tam / 2 <= ancho ? p.x + sep + tam / 2 : p.x - sep - tam / 2;
    }
    cx = Math.max(tam / 2, Math.min(ancho - tam / 2, cx));
    lupaCam.setViewport(Math.round(cx - tam / 2), Math.round(cy - tam / 2), Math.round(tam), Math.round(tam));
    lupaCam.setZoom(Math.max(cam.zoom * 1.8, ESC * 2));
    lupaCam.centerOn(G.puntoSel.x, G.puntoSel.y);
    lupaCam.setVisible(true);
    const mar = $('lupa');
    if (mar) {
      mar.style.left = (r.left + (cx - tam / 2) / k) + 'px'; mar.style.top = (r.top + (cy - tam / 2) / k) + 'px';
      mar.style.width = mar.style.height = (tam / k) + 'px';
      mar.classList.toggle('mal', !G.puntoSel.ok);
      mar.hidden = false;
    }
  }
  function ocultarLupa() {
    if (lupaCam) lupaCam.setVisible(false);
    const mar = $('lupa'); if (mar) mar.hidden = true;
  }
  const esDedo = p => !!(p && (p.wasTouch || (p.event && p.event.pointerType === 'touch')));
  // Cambia el zoom dejando fijo el punto del mapa que está bajo (sx, sy) en la pantalla del juego
  function fijarZoom(z, sx, sy) {
    if (!escena) return;
    const cam = escena.cameras.main, w = cam.width, h = cam.height;
    z = Math.max(1, Math.min(ZMAX, z));
    if (sx == null) { sx = w / 2; sy = h / 2; }
    const z0 = ESC * zoomMapa, z1 = ESC * z;
    const px = cam.scrollX + w / 2 + (sx - w / 2) / z0, py = cam.scrollY + h / 2 + (sy - h / 2) / z0;
    zoomMapa = z;
    cam.setZoom(z1);
    cam.setScroll(px - (sx - w / 2) / z1 - w / 2, py - (sy - h / 2) / z1 - h / 2);
    mostrar($('zoomMenos'), z > 1.01);
  }
  function zoomInicial() {
    if (!escena) return;
    zoomMapa = 1;
    const cam = escena.cameras.main;
    cam.setZoom(ESC);
    cam.centerOn(W / 2, H / 2);
    mostrar($('zoomMenos'), false);
  }

  const escenaJuego = {
    create() {
      escena = this;
      const cam = this.cameras.main;
      cam.setBounds(0, 0, W, H);
      cam.setZoom(ESC);
      cam.centerOn(W / 2, H / 2);
      this.input.addPointer(1);   // segundo dedo, para pellizcar
      gFondo = this.add.graphics();
      gDecor = this.add.graphics().setDepth(1.88);   // v0.36: árboles, rocas, autos… (se despejan al construir encima)
      const estilo = { fontFamily: 'system-ui, sans-serif', fontSize: '8px', fontStyle: 'bold', color: '#5a3d1a' };
      txtBase = this.add.text(0, 0, 'BASE', estilo).setOrigin(1, 0).setResolution(resTxt());
      pintarMapa();
      gDin = this.add.graphics().setDepth(2);
      if (T3D.on) {
        T3D.g = this.add.graphics().setDepth(2.2);
        T3D.gb = this.add.graphics().setDepth(1.975);   // marcas de suelo, bajo los enemigos
        cargar3D(['base', 'soldado', 'corredor', 'blindado', ...Object.keys(T3D.tipos).filter(k => !T3D.tipos[k].combo)]);
        this.load.once('complete', () => cargar3D(Object.keys(T3D.uni)));   // el resto de los enemigos, de fondo
      }
      if (VFX) vfxCrear(this);
      txtPrev = this.add.text(0, 0, '', { fontFamily: 'system-ui, sans-serif', fontSize: '10px', fontStyle: 'bold', color: '#ffd23f', stroke: '#2a1a05', strokeThickness: 3 })
        .setOrigin(0.5, 1).setDepth(3).setResolution(resTxt(2)).setVisible(false);
      lupaCam = this.cameras.add(0, 0, 10, 10).setVisible(false).setBackgroundColor('#0b0f14');
      this.input.mouse && this.input.mouse.disableContextMenu();
      // Toques: al construir o mover, tocar ubica la torre y arrastrar la acomoda (como siempre).
      // En otro caso, el toque se resuelve al soltar: si el dedo no se movió es un toque normal; si se movió
      // y hay zoom, arrastra el mapa. Dos dedos: pellizcar para acercar o alejar.
      let arrastre = false, toque = null, pinza = null;
      const p1 = () => this.input.pointer1, p2 = () => this.input.pointer2;
      const dosDedos = () => p1().isDown && p2().isDown;
      const umbral = 7 * ESC;
      this.input.on('pointerdown', p => {
        if (dosDedos()) {
          const a = p1(), b = p2();
          ocultarLupa();
          pinza = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, z: zoomMapa };
          toque = null; arrastre = false;
          return;
        }
        const pt = cam.getWorldPoint(p.x, p.y);
        if (G.tipoSel || G.moviendo) { arrastre = tocarMapa(pt.x, pt.y); toque = null; if (arrastre && esDedo(p)) mostrarLupa(p); return; }
        toque = { x: p.x, y: p.y, sx: cam.scrollX, sy: cam.scrollY, movio: false };
      });
      this.input.on('pointermove', p => {
        if (pinza) {
          if (!dosDedos()) return;
          const a = p1(), b = p2();
          fijarZoom(pinza.z * Math.hypot(a.x - b.x, a.y - b.y) / pinza.d, (a.x + b.x) / 2, (a.y + b.y) / 2);
          return;
        }
        if (arrastre) {
          if (!p.isDown || !G.tipoSel || G.fase !== 'jugando') return;
          const pt = cam.getWorldPoint(p.x, p.y);
          G.puntoSel = G.moviendo ? ajustarMover(pt.x, pt.y) : ajustar(pt.x, pt.y);
          if (esDedo(p)) mostrarLupa(p);
          return;
        }
        if (toque && p.isDown) {
          const dx = p.x - toque.x, dy = p.y - toque.y;
          if (!toque.movio && Math.hypot(dx, dy) > umbral) toque.movio = true;
          if (toque.movio && zoomMapa > 1) cam.setScroll(toque.sx - dx / cam.zoom, toque.sy - dy / cam.zoom);
        }
      });
      this.input.on('pointerup', p => {
        ocultarLupa();
        if (pinza) { if (!dosDedos()) pinza = null; toque = null; arrastre = false; return; }
        if (toque && !toque.movio) {
          const pt = cam.getWorldPoint(p.x, p.y);
          tocarMapa(pt.x, pt.y);
        }
        toque = null; arrastre = false;
      });
      // Rueda del mouse (PC): acerca o aleja donde está el puntero
      this.input.on('wheel', (p, objs, dx, dy) => fijarZoom(zoomMapa * (dy < 0 ? 1.2 : 1 / 1.2), p.x, p.y));
      listo = true;
      refrescarTodo();
    },
    update() {
      // Tiempo real entre cuadros (tope 200 ms), medido con el reloj y no con el de Phaser,
      // para que el juego avance a su velocidad aunque el teléfono dibuje lento
      const ahora = performance.now();
      const delta = Math.min(200, ahora - (tPrevio || ahora));
      tPrevio = ahora;
      if (G.fase === 'jugando' && !G.pausa) {
        G.est.seg += delta / 1000;
        let resto = delta / 1000 * G.vel;
        while (resto > 1e-6 && G.fase === 'jugando') {
          const paso = Math.min(resto, 1 / 30);
          avanzar(paso);
          resto -= paso;
        }
      }
      const dtReal = delta / 1000;
      for (const f of flotantes) {
        const dur = f.dur || 0.8;
        f.t += dtReal; f.o.y = f.y0 - (f.sube || 22) * f.t;
        f.o.setAlpha(Math.max(0, Math.min(1, (1 - f.t / dur) * 2.5)));
      }
      flotantes = flotantes.filter(f => { if (f.t >= (f.dur || 0.8)) { f.o.destroy(); return false; } return true; });
      dibujar();
      // Música según la situación y zumbido de los láser
      if (SON.activo()) {
        const hayJefe = G.enemigos.some(e => e.def.jefe && e.vivo);
        const titan = G.fase === 'jugando' && G.enemigos.some(e => e.tipo === 'jefeFinal' && e.vivo);
        SON.fijarIntensidad(G.fase !== 'jugando' ? 0 : G.pausa ? 1 : titan ? 4 : hayJefe ? 3 : (G.enemigos.length || G.generando) ? 2 : 1);
        // v0.35: alarma de la base con pocas vidas (más seguida al final)
        if (G.fase === 'jugando' && !G.pausa && G.vidas > 0) {
          const k = G.vidas / Math.max(1, D.inicio.vidas);
          if (k <= 0.25 && G.t - (G.tAlarma || -99) > (k <= 0.1 ? 1.2 : 2.4)) { G.tAlarma = G.t; SON.sfx('alarma', k <= 0.1 ? 1 : 0.7, centroBase().x); }
        }
        SON.laser(G.fase === 'jugando' && !G.pausa && G.torres.some(t => t.haz && t.activa));
      }
      tUI += delta;
      if (tUI >= 100) { tUI = 0; refrescarTodo(); }
    }
  };
  let listo = false, tUI = 0, tPrevio = 0;

  // ───────────────────────── 6. INTERFAZ HTML ─────────────────────────
  // Devuelve true si quedó una torre por ubicar (para permitir arrastrarla)
  function tocarMapa(x, y) {
    if (G.fase !== 'jugando') return false;
    let colocando = false;
    const t = torreEn(x, y);
    if (G.pausa) { G.torreSel = t || null; refrescarTodo(); return false; }
    if (G.moviendo) { G.puntoSel = ajustarMover(x, y); return true; }
    if (t) { G.torreSel = t; G.puntoSel = null; G.tipoSel = null; }
    else if (G.tipoSel) { G.puntoSel = ajustar(x, y); G.torreSel = null; colocando = true; }
    else { G.torreSel = null; G.puntoSel = null; }
    refrescarTodo();
    return colocando;
  }

  // Escribe en el DOM solo si el valor cambió (evita perder toques al redibujar)
  function poner(el, prop, v) { if (el[prop] !== v) el[prop] = v; }
  function mostrar(el, si) { poner(el, 'hidden', !si); }

  // v0.34.1: el fondo de cada ícono de torre base repite la forma y el color de su base en el mapa (BASE_TORRE)
  const ICONO = {
    ametralladora: '<svg viewBox="0 0 20 20" width="22" height="22"><rect x="2" y="2" width="16" height="16" rx="3" fill="#8f927f" stroke="#8c9b58" stroke-width="1.3"/><rect x="8.6" y="1" width="2.8" height="9" fill="#2b2e30"/><circle cx="10" cy="11" r="4.6" fill="#6b7a3e" stroke="#39421f"/><circle cx="10" cy="11" r="1.6" fill="#8c9b58"/></svg>',
    crio: '<svg viewBox="0 0 20 20" width="22" height="22"><circle cx="10" cy="10" r="8.4" fill="#8d9aa3" stroke="#7fd8ff" stroke-width="1.3"/><path d="M5 5l10 10M15 5L5 15" stroke="#5f7f92" stroke-width="2.6"/><circle cx="10" cy="10" r="4.6" fill="#eaf8fd" stroke="#2f86ad" stroke-width="1.4"/><circle cx="10" cy="10" r="2.2" fill="#7fd4f0"/></svg>',
    plasma: '<svg viewBox="0 0 20 20" width="22" height="22"><polygon points="17.44,13.08 13.08,17.44 6.92,17.44 2.56,13.08 2.56,6.92 6.92,2.56 13.08,2.56 17.44,6.92" fill="#8b879b" stroke="#b98bff" stroke-width="1.3" stroke-linejoin="round"/><rect x="8" y="1.5" width="4" height="8" fill="#26202f"/><circle cx="10" cy="11" r="5" fill="#6a4fb0" stroke="#2f2350"/><circle cx="10" cy="11" r="2.2" fill="#d2b6ff"/><circle cx="10" cy="2.6" r="1.6" fill="#d2b6ff"/></svg>',
    misiles: '<svg viewBox="0 0 20 20" width="22" height="22"><polygon points="18.36,10.00 14.18,17.24 5.82,17.24 1.64,10.00 5.82,2.76 14.18,2.76" fill="#8a9296" stroke="#ff8a3a" stroke-width="1.3" stroke-linejoin="round"/><rect x="5" y="5" width="10" height="11" rx="1" fill="#56646e" stroke="#2b343b"/><circle cx="7.8" cy="8" r="1.6" fill="#c0392b" stroke="#15191c"/><circle cx="12.2" cy="8" r="1.6" fill="#c0392b" stroke="#15191c"/><circle cx="7.8" cy="12.5" r="1.6" fill="#c0392b" stroke="#15191c"/><circle cx="12.2" cy="12.5" r="1.6" fill="#c0392b" stroke="#15191c"/></svg>',
    minas: '<svg viewBox="0 0 20 20" width="22" height="22"><circle cx="10" cy="10" r="8.4" fill="#8f8a6c" stroke="#d9b84a" stroke-width="1.3"/><circle cx="10" cy="10" r="5.2" fill="#6d6340" stroke="#37311c"/><rect x="7.6" y="7.6" width="4.8" height="4.8" fill="#4a4329"/><circle cx="4.8" cy="15" r="1.7" fill="#2b2a20"/><circle cx="15.2" cy="15" r="1.7" fill="#2b2a20"/><circle cx="4.8" cy="15" r=".7" fill="#e5342a"/><circle cx="15.2" cy="15" r=".7" fill="#e5342a"/></svg>',
    laser: '<svg viewBox="0 0 20 20" width="22" height="22"><polygon points="19.40,10.00 10.00,19.40 0.60,10.00 10.00,0.60" fill="#8e8688" stroke="#ff4d4d" stroke-width="1.3" stroke-linejoin="round"/><rect x="9" y="1" width="2" height="8" fill="#22191c"/><circle cx="10" cy="11.5" r="4.8" fill="#8a2f2f" stroke="#3a1414"/><circle cx="10" cy="11.5" r="1.8" fill="#ff6b6b"/><circle cx="10" cy="1.8" r="1.4" fill="#ff3b3b"/></svg>',
    rayo: '<svg viewBox="0 0 20 20" width="22" height="22"><polygon points="17.24,14.18 10.00,18.36 2.76,14.18 2.76,5.82 10.00,1.64 17.24,5.82" fill="#8a8580" stroke="#d08a4a" stroke-width="1.3" stroke-linejoin="round"/><circle cx="10" cy="10" r="5.6" fill="#33373d" stroke="#b87333" stroke-width="1.4"/><circle cx="10" cy="10" r="3.4" fill="none" stroke="#d08a4a" stroke-width="1.2"/><circle cx="10" cy="10" r="1.9" fill="#dfe8ff"/><path d="M14.5 3.5l-2 3h2l-2 3" stroke="#fff07a" stroke-width="1" fill="none"/></svg>',
    rotativo: '<svg viewBox="0 0 20 20" width="22" height="22"><rect x="1.5" y="1.5" width="17" height="17" rx="3" fill="#3d4048" stroke="#ffd23f" stroke-width="1.2"/><rect x="8" y="1" width="1.4" height="9" fill="#1a1c1e"/><rect x="10.6" y="1" width="1.4" height="9" fill="#1a1c1e"/><circle cx="10" cy="11.5" r="4.6" fill="#6b7a3e" stroke="#2b2e30"/><circle cx="10" cy="11.5" r="1.8" fill="#39421f"/></svg>',
    glacial: '<svg viewBox="0 0 20 20" width="22" height="22"><rect x="1.5" y="1.5" width="17" height="17" rx="3" fill="#3d4048" stroke="#ffd23f" stroke-width="1.2"/><circle cx="10" cy="11" r="5.6" fill="#3a3350" stroke="#2f86ad" stroke-width="1.4"/><rect x="8.4" y="1.5" width="3.2" height="6" fill="#26202f"/><circle cx="10" cy="11" r="2.4" fill="#eaf8fd"/><circle cx="10" cy="2.5" r="1.4" fill="#7fd4f0"/></svg>',
    domo: '<svg viewBox="0 0 20 20" width="22" height="22"><rect x="1.5" y="1.5" width="17" height="17" rx="3" fill="#3d4048" stroke="#ffd23f" stroke-width="1.2"/><circle cx="10" cy="10" r="6" fill="#56646e" stroke="#2b343b"/><circle cx="7.2" cy="7.2" r="1.4" fill="#c0392b"/><circle cx="12.8" cy="7.2" r="1.4" fill="#c0392b"/><circle cx="7.2" cy="12.8" r="1.4" fill="#c0392b"/><circle cx="12.8" cy="12.8" r="1.4" fill="#c0392b"/><circle cx="10" cy="10" r="1.6" fill="#dfe8ff" stroke="#b87333" stroke-width=".8"/></svg>',
    reactor: '<svg viewBox="0 0 20 20" width="22" height="22"><rect x="1.5" y="1.5" width="17" height="17" rx="3" fill="#3d4048" stroke="#ffd23f" stroke-width="1.2"/><circle cx="10" cy="11" r="5.6" fill="#2a0f24" stroke="#b87333" stroke-width="1.3"/><rect x="9" y="1.5" width="2" height="6" fill="#22191c"/><circle cx="10" cy="11" r="3.2" fill="#ff7ad9"/><circle cx="10" cy="11" r="1.4" fill="#fff"/><circle cx="10" cy="2.4" r="1.2" fill="#ff3b3b"/></svg>',
    nucleo: '<svg viewBox="0 0 20 20" width="22" height="22"><rect x="1.5" y="1.5" width="17" height="17" rx="3" fill="#3d4048" stroke="#ffd23f" stroke-width="1.2"/><circle cx="10" cy="10" r="6" fill="#eaf8fd" stroke="#2f86ad" stroke-width="1.4"/><path d="M10 5v10M5.7 7.5l8.6 5M5.7 12.5l8.6-5" stroke="#2f86ad" stroke-width="1.2"/><circle cx="10" cy="10" r="2" fill="#7fd4f0"/></svg>',
    artilleria: '<svg viewBox="0 0 20 20" width="22" height="22"><rect x="1.5" y="1.5" width="17" height="17" rx="3" fill="#3d4048" stroke="#ffd23f" stroke-width="1.2"/><rect x="4" y="5" width="12" height="10" rx="1" fill="#56646e" stroke="#2b343b"/><g fill="#c0392b"><circle cx="6.5" cy="8" r="1.1"/><circle cx="9" cy="8" r="1.1"/><circle cx="11.5" cy="8" r="1.1"/><circle cx="14" cy="8" r="1.1"/><circle cx="6.5" cy="12" r="1.1"/><circle cx="9" cy="12" r="1.1"/><circle cx="11.5" cy="12" r="1.1"/><circle cx="14" cy="12" r="1.1"/></g></svg>',
    tesla: '<svg viewBox="0 0 20 20" width="22" height="22"><rect x="1.5" y="1.5" width="17" height="17" rx="3" fill="#3d4048" stroke="#ffd23f" stroke-width="1.2"/><circle cx="10" cy="10" r="6.4" fill="#33373d" stroke="#b87333" stroke-width="1.2"/><circle cx="10" cy="10" r="4.4" fill="none" stroke="#b87333" stroke-width="1"/><circle cx="10" cy="10" r="2.2" fill="#dfe8ff"/><path d="M15 3l-2 3h2l-2 3M5 11l-2 3h2l-2 3" stroke="#fff07a" stroke-width=".9" fill="none"/></svg>',
    prismatico: '<svg viewBox="0 0 20 20" width="22" height="22"><rect x="1.5" y="1.5" width="17" height="17" rx="3" fill="#3d4048" stroke="#ffd23f" stroke-width="1.2"/><path d="M10 2.5v5M3.5 15l4-2.5M16.5 15l-4-2.5" stroke="#ff3b3b" stroke-width="1.4"/><path d="M10 6l-4.5 7.5h9z" fill="#8a2f2f"/><path d="M10 8.5l-2.2 3.6h4.4z" fill="#ff9a9a"/></svg>',
    minero: '<svg viewBox="0 0 20 20" width="22" height="22"><rect x="1.5" y="1.5" width="17" height="17" rx="3" fill="#3d4048" stroke="#ffd23f" stroke-width="1.2"/><circle cx="10" cy="10" r="5.4" fill="#6d6340" stroke="#37311c"/><rect x="7.5" y="7.5" width="5" height="5" fill="#4a4329"/><g fill="#2b2a20"><circle cx="4.5" cy="4.8" r="1.5"/><circle cx="15.5" cy="4.8" r="1.5"/><circle cx="4.5" cy="15.2" r="1.5"/><circle cx="15.5" cy="15.2" r="1.5"/></g></svg>',
    criobomba: '<svg viewBox="0 0 20 20" width="22" height="22"><rect x="1.5" y="1.5" width="17" height="17" rx="3" fill="#3d4048" stroke="#ffd23f" stroke-width="1.2"/><circle cx="10" cy="10" r="6.2" fill="#3d474e" stroke="#2f86ad" stroke-width="1.3"/><rect x="6" y="6.5" width="8" height="7" rx="1" fill="#6b8a99"/><g fill="#7fd4f0"><circle cx="12" cy="8" r="1"/><circle cx="12" cy="10" r="1"/><circle cx="12" cy="12" r="1"/></g></svg>',
    estrella: '<svg viewBox="0 0 20 20" width="22" height="22"><path d="M10 2l2.4 5 5.4.6-4 3.7 1.1 5.4L10 14l-4.9 2.7 1.1-5.4-4-3.7 5.4-.6z" fill="#ff7ad9" stroke="#5a0d48" stroke-width=".8"/></svg>',
    flecha: '<svg viewBox="0 0 20 20" width="22" height="22" fill="none" stroke="#9cc9f2" stroke-width="2"><path d="M12 4l-6 6 6 6"/></svg>',
    candado: '<svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="#4a6080" stroke-width="1.6"><rect x="5" y="9" width="10" height="8" rx="1.5"/><path d="M7 9V6.5a3 3 0 016 0V9"/></svg>'
  };
  if (T3D.on) {   // en 3D, los íconos son recortes de los mismos modelos (t3d/iconos.webp, 88 px cada uno)
    ['ametralladora', 'crio', 'plasma', 'misiles', 'minas', 'laser', 'rayo', 'rotativo', 'glacial', 'domo', 'reactor', 'nucleo', 'artilleria', 'tesla', 'prismatico', 'minero', 'criobomba'].forEach((k, i) => {
      ICONO[k] = '<svg viewBox="0 0 112 112" width="22" height="22"><svg x="12" y="4" width="88" height="88" viewBox="' + i * 88 + ' 0 88 88"><image href="t3d/iconos.webp" width="1496" height="88"/></svg></svg>';
    });
    const st = document.createElement('style'); st.textContent = '#torres .torre > svg[viewBox$="88 88"] { width: 30px; height: 30px; margin: -4px 0; }'; document.head.appendChild(st);
  }

  // Barra de torres: la fila normal termina en ★, que cambia a la fila de torres combo (y ← vuelve)
  let filaCombo = false;
  function armarBotonesTorre() {
    const cont = $('torres');
    cont.innerHTML = '';
    cont.classList.toggle('combo', filaCombo);
    for (const tipo in D.torres) {
      const def = D.torres[tipo];
      if (!!def.combo !== filaCombo) continue;
      const abierta = !def.combo || desbloqueada(tipo);
      const b = document.createElement('button');
      b.className = 'torre' + (abierta ? '' : ' bloq'); b.dataset.tipo = tipo;
      // Bloqueada: se ve igual (atenuada) y en lugar del precio muestra la receta con mini íconos
      const mini = x => ICONO[x].replace('width="22" height="22"', 'width="11" height="11"');
      b.innerHTML = ICONO[tipo] + '<span class="tn">' + def.corto + '</span><span class="tc">' + (abierta ? cr(def.costo) + 'cr' : '<span class="receta">' + def.receta.map(mini).join('') + '</span>') + '</span>';
      b.addEventListener('click', () => {
        if (G.fase !== 'jugando' || bloqueadoPausa()) return;
        if (G.moviendo) { G.moviendo = null; G.puntoSel = null; }
        if (!abierta) { aviso(def.nombre + ': pon ' + def.receta.map(x => D.torres[x].corto).join(' + ') + ' pegadas en triángulo, todas con sus mejoras al máximo, y fusiónalas. Después se compra directo.', true); return; }
        G.tipoSel = G.tipoSel === tipo && !G.puntoSel ? null : tipo;
        G.torreSel = null;
        refrescarTodo();
      });
      cont.appendChild(b);
    }
    const b = document.createElement('button');
    b.className = 'torre cambio';
    b.innerHTML = filaCombo ? ICONO.flecha + '<span class="tn">Volver</span><span class="tc">&nbsp;</span>' : ICONO.estrella + '<span class="tn">Fusión</span><span class="tc">★</span>';
    b.addEventListener('click', () => { filaCombo = !filaCombo; G.tipoSel = null; G.puntoSel = null; armarBotonesTorre(); refrescarTodo(); });
    cont.appendChild(b);
  }

  function textoStats(tipo, s) {
    if (tipo === 'rotativo') return 'Daño ' + s.dano + ' · cada ' + dec(s.cadencia) + ' s · a ' + s.objetivos + ' enemigos a la vez · alcance ' + s.alcance + ' · perforante';
    if (tipo === 'glacial') return 'Daño ' + s.dano + ' · cada ' + dec(s.cadencia) + ' s · onda ' + s.onda + ' que congela ' + dec(s.congelaImpacto) + ' s · aura que ralentiza ' + Math.round(s.lento * 100) + '% · alcance ' + s.alcance;
    if (tipo === 'domo') return 'Salva de ' + s.salva + ' misiles de ' + s.dano + ' en radio ' + s.radio + ' · cada ' + dec(s.cadencia) + ' s · ×' + s.multAire + ' a aéreos · rayo de ' + s.saltosImpacto + ' saltos al estallar · alcance ' + s.alcance;
    if (tipo === 'nucleo') return 'Aura que ralentiza ' + Math.round(s.lento * 100) + '% · congela ' + dec(s.congela) + ' s cada ' + s.cadaSeg + ' s · fragilidad +' + Math.round(s.fragil * 100) + '% · alcance ' + s.alcance + ' · sin daño';
    if (tipo === 'artilleria') return 'Salva de ' + s.salva + ' misiles de ' + s.dano + ' en radio ' + s.radio + ' · cada ' + dec(s.cadencia) + ' s · el primer misil aturde ' + dec(s.aturde) + ' s · alcance ' + s.alcance;
    if (tipo === 'tesla') return 'Daño ' + s.dano + ' · salta ' + s.saltos + ' veces (−' + Math.round((1 - s.caida) * 100) + '% por salto) · cada ' + dec(s.cadencia) + ' s · aturde · alcance ' + s.alcance;
    if (tipo === 'prismatico') return s.haces + ' haces de ' + s.danoSeg + ' por segundo · ancho ' + s.ancho + ' · largo ' + s.alcance + ' · perforante';
    if (tipo === 'minero') return 'Minas de ' + s.dano + ' en radio ' + s.radio + ' · una cada ' + dec(s.cadencia) + ' s · hasta ' + s.maxMinas + ' · aturden · alcance ' + s.alcance;
    if (tipo === 'criobomba') return 'Salva de ' + s.salva + ' bombas de ' + s.dano + ' en radio ' + s.radio + ' que congelan ' + dec(s.congelaImpacto) + ' s · deja ' + s.minasImpacto + ' minas de ' + s.danoMina + ' · cada ' + dec(s.cadencia) + ' s · alcance ' + s.alcance;
    if (tipo === 'reactor') return 'Haz de ' + s.danoSeg + ' por segundo · ancho ' + s.ancho + ' · largo ' + s.alcance + ' · perforante · arco de ' + s.arcoDano + ' a ' + s.arcoSaltos + ' enemigos cada ' + s.arcoCada + ' s';
    if (tipo === 'ametralladora') {
      return 'Daño ' + s.dano + ' · cada ' + dec(s.cadencia) + ' s · alcance ' + Math.round(s.alcance) + (s.perforante ? ' · perforante' : '');
    }
    if (tipo === 'plasma') {
      return 'Daño ' + s.dano + ' · cada ' + dec(s.cadencia) + ' s · alcance ' + Math.round(s.alcance) +
        (s.onda ? ' · onda ' + Math.round(s.onda) : '') + (s.critCada ? ' · crítico cada ' + s.critCada + ' tiros' : '');
    }
    if (tipo === 'minas') {
      return 'Mina de daño ' + s.dano + ' en radio ' + Math.round(s.radio) + ' · una cada ' + dec(s.cadencia) + ' s · hasta ' + Math.floor(s.maxMinas) + ' minas · alcance ' + Math.round(s.alcance) + (s.aturde ? ' · aturde' : '');
    }
    if (tipo === 'laser') {
      return 'Daño ' + dec(s.danoSeg) + ' por segundo a todo lo que está en el haz · ancho ' + Math.round(s.ancho) + ' · largo ' + Math.round(s.alcance) + (s.perforante ? ' · perforante' : '');
    }
    if (tipo === 'rayo') {
      return 'Daño ' + dec(s.dano) + ' · salta ' + Math.round(s.saltos) + ' veces (−' + Math.round((1 - s.caida) * 100) + '% por salto) · cada ' + dec(s.cadencia) + ' s · alcance ' + Math.round(s.alcance) + (s.aturde ? ' · electrocuta' : '');
    }
    if (tipo === 'misiles') {
      return 'Daño ' + s.dano + ' en radio ' + Math.round(s.radio) + ' · cada ' + dec(s.cadencia) + ' s · alcance ' + Math.round(s.alcance) +
        (s.salva > 1 ? ' · salva doble' : '') + (s.aturde ? ' · aturde' : '');
    }
    return 'Ralentiza ' + Math.round(s.lento * 100) + '% · alcance ' + s.alcance +
      (s.congela ? ' · congela ' + dec(s.congela) + ' s cada ' + s.cadaSeg + ' s' : '') +
      (s.fragil ? ' · fragilidad +' + Math.round(s.fragil * 100) + '%' : '');
  }

  // Cómo se muestra el valor de cada atributo en su botón
  const VER = {
    dano: s => String(s.dano),
    cadencia: s => dec(s.cadencia) + ' s',
    alcance: s => String(Math.round(s.alcance)),
    onda: s => s.onda ? String(Math.round(s.onda)) : 'no',
    radio: s => String(Math.round(s.radio)),
    frio: s => Math.round(s.lento * 100) + '%',
    congelacion: s => s.congela ? dec(s.congela) + ' s' : 'no',
    cantidad: s => String(Math.floor(s.maxMinas)),
    potencia: s => dec(s.danoSeg) + '/s',
    nivelFusion: s => s.dano != null ? 'daño ' + s.dano : s.danoSeg != null ? dec(s.danoSeg) + '/s' : s.fragil != null ? '+' + Math.round(s.fragil * 100) + '% daño' : '',
    haz: s => Math.round(s.ancho) + ' px',
    saltos: s => String(Math.round(s.saltos))
  };
  function ponerHtml(el, html) { if (el._h !== html) { el._h = html; el.innerHTML = html; } }

  // Botones de mejora por atributo de la torre seleccionada (reemplazan a la fila de torres)
  function refrescarAtributos(t) {
    const def = D.torres[t.tipo], ids = Object.keys(def.atributos), botones = $('atributos').children;
    for (let i = 0; i < botones.length; i++) {
      const b = botones[i], id = ids[i];
      if (!id) { mostrar(b, false); continue; }
      mostrar(b, true);
      b.dataset.id = id;
      const at = def.atributos[id], n = t.niv[id] || 0, sig = at.niveles[n], ver = VER[id] || (() => '');
      let puntos = '';
      for (let k = 0; k < at.niveles.length; k++) puntos += '<i class="' + (k < n ? 'on' : '') + '"></i>';
      const ahora = ver(t.s);
      let l2, l3;
      if (sig) {
        const nv = Object.assign({}, t.niv); nv[id] = n + 1;
        const luego = ver(statsTorre(t.tipo, nv, t.sin));
        l2 = luego !== ahora ? ahora + ' → ' + luego : ahora;
        l3 = sig.costo + 'cr' + (sig.nota ? ' · ' + sig.nota : '');
      } else { l2 = ahora; l3 = 'Máximo'; }
      ponerHtml(b, '<span class="an">' + at.nombre + '<span class="pp">' + puntos + '</span></span><span class="av">' + l2 + '</span><span class="ac">' + l3 + '</span>');
      poner(b, 'disabled', !sig || G.creditos < sig.costo);
      b.classList.toggle('max', !sig);
    }
  }

  function refrescarPanel() {
    const tit = $('infoTitulo'), det = $('infoDet'), sin = $('infoSin');
    const bC = $('btnConstruir'), bX = $('btnCancelar'), bP = $('btnPrioridad'), bV = $('btnVender'), bM = $('btnMejorar'), bMo = $('btnMover');
    let vC = false, vX = false, vP = false, vV = false, vM = false, vMo = false, tSin = '';

    if (G.torreSel) {
      const t = G.torreSel, def = D.torres[t.tipo];
      poner(tit, 'textContent', def.nombre + (def.combo ? ' · FUSIÓN · nivel ' + (t.niv.nivelFusion || 0) + '/' + maxMejoras(t.tipo) : t.berserk ? ' · BERSERK' : ' · mejoras ' + t.nivel + '/' + maxMejoras(t.tipo)));
      refrescarAtributos(t);
      poner(det, 'textContent', textoStats(t.tipo, t.s));
      const mios = {};
      for (const en of G.enlaces) {
        if (!en.torres.includes(t) || en.trio) continue;
        const nom = en.sg.nombre;
        const m0 = mios[nom] || (mios[nom] = { n: 0, carga: 0 });
        m0.n++; m0.carga = Math.max(m0.carga, Math.min(1, en.carga));
      }
      const nombres = Object.keys(mios);
      if (nombres.length) {
        tSin = 'Combo: ' + nombres.map(n => n + (mios[n].n > 1 ? ' ×' + mios[n].n : '') + ' ' + Math.floor(mios[n].carga * 100) + '%').join(' · ');
      } else {
        tSin = 'Sin combo: pégale cualquier otra torre para activar uno';
      }
      // Fusión: si la torre es parte de un trío, el botón muestra cuánto falta o permite fusionar
      const trios = G.enlaces.filter(en => en.trio && en.torres.includes(t));
      const enF = trios.find(listoFusion) || trios[0];
      if (enF) {
        const dF = D.torres[enF.sg.torre], falta = enF.torres.reduce((s2, u) => s2 + maxMejoras(u.tipo) - u.nivel, 0);
        vM = true;
        poner(bM, 'textContent', falta > 0 ? 'Fusión: faltan ' + falta + ' mejoras' : G.creditos >= dF.costo ? 'Fusionar ' + cr(dF.costo) + 'cr' : 'Fusión: faltan ' + cr(dF.costo - G.creditos) + 'cr');
        poner(bM, 'disabled', falta > 0 || G.creditos < dF.costo);
        tSin = 'Trío para ' + dF.nombre + ' (consume las tres torres) · ' + tSin;
      }
      if (def.combo) tSin = 'Torre de fusión: no forma combos. Se puede subir de nivel 3 veces (caro): cada nivel aumenta su daño.';
      if (def.berserk) tSin = (t.berserk ? 'Berserk: ' + def.berserk.nombre + ' ' + Math.floor(Math.min(1, t.bCarga) * 100) + '%' : 'Berserk: faltan ' + (maxMejoras(t.tipo) - t.nivel) + ' mejoras') + ' · ' + tSin;
      vV = true; vP = !!t.s.arma && t.s.arma !== 'mina' && t.s.arma !== 'laser';   // minas y láser no eligen objetivo
      vMo = true;
      poner(bMo, 'textContent', 'Mover ' + cr(precioMover(t)) + 'cr');
      poner(bMo, 'disabled', G.creditos < precioMover(t));
      poner(bP, 'textContent', 'Objetivo: ' + D.prioridades[t.prioridad]);
      poner(bV, 'textContent', 'Vender +' + valorVenta(t) + 'cr');
    } else if (G.moviendo) {
      const t = G.moviendo, def = D.torres[t.tipo], p = precioMover(t);
      poner(tit, 'textContent', 'Mover ' + def.nombre + ' · ' + cr(p) + 'cr');
      poner(det, 'textContent', 'Toca el nuevo lugar en el mapa (puedes arrastrarla). Mantiene sus mejoras; sus combos se recalculan según sus nuevas vecinas.');
      if (G.puntoSel) {
        const prev = G.puntoSel.ok ? sinergiasPrevistas(t.tipo, G.puntoSel.x, G.puntoSel.y) : [];
        tSin = !G.puntoSel.ok ? 'Aquí no cabe: muévela lejos del camino y de otras torres.' : prev.length ? 'Combos en el nuevo lugar: ' + prev.join(' · ') : 'Sin combos en el nuevo lugar.';
      }
      vC = !!G.puntoSel; vX = true;
      poner(bC, 'textContent', !G.puntoSel ? '' : !G.puntoSel.ok ? 'No cabe aquí' : 'Mover aquí');
      poner(bC, 'disabled', !G.puntoSel || !G.puntoSel.ok || G.creditos < p);
    } else if (G.tipoSel) {
      const def = D.torres[G.tipoSel];
      const s = statsDe(G.tipoSel, null);
      poner(tit, 'textContent', def.nombre + ' · ' + def.costo + 'cr');
      if (G.puntoSel) {
        poner(det, 'textContent', textoStats(G.tipoSel, s));
        const prev = G.puntoSel.ok ? sinergiasPrevistas(G.tipoSel, G.puntoSel.x, G.puntoSel.y) : [];
        tSin = !G.puntoSel.ok ? 'Aquí no cabe: muévela lejos del camino y de otras torres.' : prev.length ? 'Activa combo: ' + prev.join(' · ') : 'Sin combo aquí. Acércala a otra torre para activarlo.';
        vC = true; vX = true;
        poner(bC, 'textContent', !G.puntoSel.ok ? 'No cabe aquí' : G.creditos >= def.costo ? 'Construir ' + def.costo + 'cr' : 'Faltan ' + (def.costo - G.creditos) + 'cr');
        poner(bC, 'disabled', !G.puntoSel.ok || G.creditos < def.costo);
      } else {
        poner(det, 'textContent', def.desc);
        tSin = 'Toca el lugar del mapa donde la quieres. Puedes arrastrarla antes de construir.';
      }
    } else {
      poner(tit, 'textContent', G.oleada === 0 ? 'Prepara tu defensa' : 'Sin selección');
      // v0.33: sin selección, el panel muestra qué trae la próxima oleada
      const prox = G.oleada + 1;
      poner(det, 'textContent', (modo === 'infinito' || prox <= TOTAL_OLEADAS) && G.fase === 'jugando' ? 'Oleada ' + prox + ': ' + resumenOleada(prox) + '. Toca una torre para mejorarla o elige una arriba para construir.'
        : 'Elige una torre de arriba y toca el lugar donde la quieres. Toca una torre ya construida para mejorar sus atributos o venderla.');
    }
    const enPausa = G.pausa && G.fase === 'jugando';
    $('panel').classList.toggle('pausado', enPausa);
    if (enPausa) tSin = 'En pausa: puedes revisar tus torres, pero para construir, mejorar, mover o vender toca ▶ Continuar.';
    poner(sin, 'textContent', tSin);
    mostrar(bC, vC); mostrar(bX, vX); mostrar(bP, vP); mostrar(bV, vV); mostrar(bM, vM); mostrar(bMo, vMo);
    mostrar($('torres'), !G.torreSel); mostrar($('atributos'), !!G.torreSel);

    for (const b of document.querySelectorAll('#torres .torre[data-tipo]')) {
      const tipo = b.dataset.tipo;
      b.classList.toggle('sel', G.tipoSel === tipo);
      b.classList.toggle('caro', G.creditos < D.torres[tipo].costo);
    }
  }

  function refrescarHud() {
    poner($('hudCreditos'), 'textContent', cr(G.creditos));
    poner($('hudOleada'), 'textContent', 'Oleada ' + G.oleada + (modo === 'infinito' ? ' · ∞' : ' / ' + TOTAL_OLEADAS));
    poner($('hudVidas'), 'textContent', String(G.vidas));
    const b = $('btnOleada');
    let txt, on = true;
    if (G.fase !== 'jugando') { txt = '—'; on = false; }
    else if (G.oleada === 0) txt = '▶ Iniciar oleada 1';
    else if (G.oleada >= TOTAL_OLEADAS) { txt = 'Última oleada'; on = false; }
    else if (enJuego() >= D.oleada.maxEnJuego) { txt = 'Máximo: ' + D.oleada.maxEnJuego + ' oleadas en juego'; on = false; }
    else if (enJuego()) txt = '▶ Adelantar ' + (G.oleada + 1) + (oleadaConJefe(G.oleada + 1) ? ' (JEFE)' : '') + ' · ' + enJuego() + '/' + D.oleada.maxEnJuego + ' · +' + bonoAdelanto() + 'cr';
    else txt = '▶ Oleada ' + (G.oleada + 1) + (oleadaConJefe(G.oleada + 1) ? ' (JEFE)' : '') + ' en ' + Math.ceil(G.cuenta) + ' s · adelantar +' + bonoAdelanto() + 'cr';
    poner(b, 'textContent', txt);
    poner(b, 'disabled', !on);
    const urge = on && G.enCuenta && !enJuego() && G.oleada > 0 && G.cuenta <= 3;
    b.classList.toggle('urge', urge);
    if (urge && !G.pausa) { const s2 = Math.ceil(G.cuenta); if (s2 !== G.ultTic) { G.ultTic = s2; SON.sfx('mejorar', 0.35); } }
    poner($('btnVel'), 'textContent', '×' + G.vel);
    poner($('btnPausa'), 'textContent', G.pausa ? '▶' : 'II');
    $('btnPausa').classList.toggle('activo', G.pausa);
    const enPausa = G.pausa && G.fase === 'jugando';
    mostrar($('pausa'), enPausa);
    if (!enPausa) desarmarReinicio();
    $('btnVel').classList.toggle('activo', G.vel > 1);
  }

  function refrescarTodo() { if (!listo) return; refrescarHud(); refrescarPanel(); }

  // En pausa no se construye, mejora, vende, mueve ni fusiona: se suelta lo que se estaba ubicando
  function pausar() {
    if (G.fase !== 'jugando') return;
    G.pausa = true;
    if (G.moviendo) G.torreSel = G.moviendo;
    G.moviendo = null; G.tipoSel = null; G.puntoSel = null;
    ocultarLupa();
  }
  const bloqueadoPausa = () => {
    if (!(G.pausa && G.fase === 'jugando')) return false;
    aviso('En pausa no se puede construir ni mejorar. Toca ▶ Continuar.');
    return true;
  };

  let tAviso = 0;
  // Avisos cortos (1,8 s). Los importantes (presentación de un atacante especial) duran más, pueden ocupar
  // dos líneas, no los tapan los avisos cortos y, si llegan varios juntos, se muestran uno tras otro.
  let colaImp = [], impHasta = 0;
  function aviso(txt, importante) {
    const el = $('aviso');
    if (!el) return;
    const ahora = performance.now();
    if (importante) {
      if (ahora < impHasta) { colaImp.push(txt); return; }
      impHasta = ahora + 4500;
    } else if (ahora < impHasta) return;
    el.textContent = txt;
    el.classList.toggle('largo', !!importante);
    el.classList.add('ver');
    clearTimeout(tAviso);
    tAviso = setTimeout(() => {
      el.classList.remove('ver');
      if (importante && colaImp.length) setTimeout(() => { impHasta = 0; aviso(colaImp.shift(), true); }, 300);
    }, importante ? 4500 : 1800);
  }

  // Un escenario está abierto si no exige otro, si ya se completó el que exige, o si datos.js los abre todos
  let mapaElegido = null;
  const mapaAbierto = id => {
    const m = D.mapas[id];
    return !!m && (D.desbloquearTodo || PRUEBA || requisitos(m).every(r => !!G.guardado.completados[r]));
  };
  // "requiere" puede ser un escenario o una lista de escenarios
  const requisitos = m => !m.requiere ? [] : Array.isArray(m.requiere) ? m.requiere : [m.requiere];
  function pintarSelector() {
    const cont = $('veloMapas');
    cont.innerHTML = '';
    for (const id in D.mapas) {
      const m = D.mapas[id], abierto = mapaAbierto(id), hecho = !!G.guardado.completados[id];
      const b = document.createElement('button');
      b.className = 'mapaBtn' + (id === mapaElegido ? ' sel' : '');
      b.disabled = !abierto;
      const falta = requisitos(m).filter(r => !G.guardado.completados[r]);
      const estado = !abierto ? (requisitos(m).length > 1 ? 'Completa los otros ' + requisitos(m).length + ' escenarios' + (falta.length < requisitos(m).length ? ' (faltan ' + falta.length + ')' : '') : 'Completa ' + D.mapas[falta[0]].nombre)
        : hecho ? 'Completado · ' + (G.guardado.mejor[id] || 0) + ' vidas' : 'Sin completar';
      b.innerHTML = '<b>' + m.nombre + '</b><span>' + m.dificultad + (m.caminos ? ' · ' + m.caminos.length + ' entradas' : '') + (m.rasgo ? ' · ' + m.rasgo : '') + '</span><span' + (hecho && abierto ? ' class="ok"' : '') + '>' + estado + '</span>';
      b.addEventListener('click', () => { mapaElegido = id; pintarSelector(); pintarModos(); pintarLore(); });
      cont.appendChild(b);
    }
  }

  // Selector de modo: campaña (con final) o infinito (hasta perder)
  let modoElegido = 'campana';
  // Casillas del modo prueba
  function pintarPrueba() {
    const cont = $('veloPrueba');
    if (!cont) return;
    cont.hidden = false;
    $('prCreditos').value = AJ.creditos; $('prVida').value = AJ.vida; $('prPremio').value = AJ.premio;
  }
  function leerCasillasPrueba() {
    const num = (id, min, max, def) => { const v = Math.round(Number($(id).value)); return isFinite(v) && $(id).value !== '' ? Math.max(min, Math.min(max, v)) : def; };
    AJ.creditos = num('prCreditos', 0, 999999, 20000);
    AJ.vida = num('prVida', 10, 1000, 100);
    AJ.premio = num('prPremio', 0, 1000, 100);
    try { localStorage.setItem('td_prueba', JSON.stringify(AJ)); } catch (e) { /* nada */ }
  }

  // Botón de calidad gráfica en el menú (se agrega por código junto a Música y Efectos)
  function pintarGraficos() {
    if (!VFX) return;
    let b = $('veloGraficos');
    if (!b) {
      const cont = $('veloAudio');
      if (!cont) return;
      b = document.createElement('button');
      b.id = 'veloGraficos';
      cont.style.flexWrap = 'wrap'; cont.style.justifyContent = 'center';
      cont.appendChild(b);
      b.addEventListener('click', () => {
        VFX_BAJO = !VFX_BAJO;
        try { localStorage.setItem('td_graficos', VFX_BAJO ? 'bajo' : 'alto'); } catch (e) { /* nada */ }
        vfxCalidad(VFX_BAJO);
        pintarGraficos();
      });
    }
    b.textContent = 'Gráficos: ' + (VFX_BAJO ? 'bajo' : 'alto');
  }

  function pintarModos() {
    const cont = $('veloModos'), m = D.mapas[mapaElegido] || MAPA, rec = G.guardado.recordInfinito[mapaElegido] || 0;
    cont.innerHTML = '';
    const ops = [['campana', 'Campaña', (m.totalOleadas || m.oleadas.length) + ' oleadas y jefe final'],
                 ['infinito', 'Infinito', rec ? 'Sin final · récord: oleada ' + rec : 'Sin final · hasta que caiga la base']];
    for (const [id, nombre, texto] of ops) {
      const b = document.createElement('button');
      b.className = 'mapaBtn' + (id === modoElegido ? ' sel' : '');
      b.innerHTML = '<b>' + nombre + '</b><span>' + texto + '</span>';
      b.addEventListener('click', () => { modoElegido = id; pintarModos(); pintarLore(); });
      cont.appendChild(b);
    }
  }

  // ── Historia: introducción con texto que se escribe solo. Se ve la primera vez y desde el botón Historia ──
  let histI = 0, histTimer = null, histAl = null;
  function pintarHistoria() {
    const txt = D.historia[histI], el = $('historiaTexto');
    clearInterval(histTimer);
    el.textContent = '';
    let n = 0;
    histTimer = setInterval(() => {
      n += 2;
      el.textContent = txt.slice(0, n);
      if (n >= txt.length) clearInterval(histTimer);
    }, 30);
    $('historiaPuntos').innerHTML = D.historia.map((_, i) => '<i class="' + (i === histI ? 'on' : '') + '"></i>').join('');
    $('historiaSig').textContent = histI < D.historia.length - 1 ? 'Siguiente' : 'Defender la base';
    // El nombre del juego encabeza la primera pantalla de la historia
    mostrar($('historiaNombre'), histI === 0);
    $('historiaNombre').textContent = D.nombre;
  }
  function abrirHistoria(alTerminar) {
    histI = 0; histAl = alTerminar || null;
    $('historia').hidden = false;
    pintarHistoria();
  }
  function cerrarHistoria() {
    clearInterval(histTimer);
    $('historia').hidden = true;
    if (!G.guardado.historiaVista) { G.guardado.historiaVista = true; guardar(); }
    if (histAl) { const f = histAl; histAl = null; f(); }
  }
  // Preferencias de sonido: se guardan con el resto de los datos del jugador
  function guardarSonido() {
    G.guardado.sonido = { musica: SON.cfg.musica, efectos: SON.cfg.efectos, volMusica: SON.cfg.volMusica, volEfectos: SON.cfg.volEfectos };
    guardar();
    SON.aplicarCfg();
    pintarSonido();
  }
  function pintarSonido() {
    const algo = SON.cfg.musica || SON.cfg.efectos;
    poner($('btnSonido'), 'innerHTML', algo
      ? '<svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 8h3l4-3v10l-4-3H3z" fill="currentColor"/><path d="M13 7.5a3.5 3.5 0 010 5M15.2 5.3a6.5 6.5 0 010 9.4"/></svg>'
      : '<svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 8h3l4-3v10l-4-3H3z" fill="currentColor"/><path d="M13 8l4 4M17 8l-4 4"/></svg>');
    $('btnSonido').classList.toggle('activo', !algo);
    poner($('veloMusica'), 'textContent', 'Música: ' + (SON.cfg.musica ? 'sí' : 'no'));
    poner($('veloEfectos'), 'textContent', 'Efectos: ' + (SON.cfg.efectos ? 'sí' : 'no'));
    $('veloMusica').classList.toggle('off', !SON.cfg.musica);
    $('veloEfectos').classList.toggle('off', !SON.cfg.efectos);
    pintarVolumen();
  }
  // v0.35: deslizadores de volumen de música y efectos en el menú (se crean por código bajo los botones de audio)
  function pintarVolumen() {
    let caja = $('veloVolumen');
    if (!caja) {
      const audio = $('veloAudio');
      if (!audio) return;
      caja = document.createElement('div');
      caja.id = 'veloVolumen';
      caja.style.cssText = 'display:flex;flex-direction:column;gap:6px;width:100%;max-width:320px;margin:4px auto 0;font-size:13px;color:#9fb3cc';
      for (const [k, txt] of [['volMusica', 'Volumen música'], ['volEfectos', 'Volumen efectos']]) {
        const fila = document.createElement('label');
        fila.style.cssText = 'display:flex;align-items:center;gap:10px';
        fila.innerHTML = '<span style="flex:0 0 118px">' + txt + '</span><input type="range" min="0" max="100" step="5" style="flex:1;accent-color:#3ddc6a"><b style="flex:0 0 34px;text-align:right;font-weight:600"></b>';
        const inp = fila.querySelector('input');
        inp.dataset.k = k;
        inp.addEventListener('input', () => {
          SON.cfg[k] = inp.value / 100;
          if (k === 'volMusica' && inp.value > 0) SON.cfg.musica = true;
          if (k === 'volEfectos' && inp.value > 0) SON.cfg.efectos = true;
          SON.aplicarCfg();
          fila.querySelector('b').textContent = inp.value + '%';
        });
        inp.addEventListener('change', () => { if (k === 'volEfectos') SON.sfx('mejorar'); guardarSonido(); });
        caja.appendChild(fila);
      }
      audio.after(caja);
    }
    for (const inp of caja.querySelectorAll('input')) {
      const v = Math.round(SON.cfg[inp.dataset.k] * 100);
      if (document.activeElement !== inp) inp.value = v;
      inp.parentNode.querySelector('b').textContent = v + '%';
    }
  }

  // Línea de historia bajo los selectores: la del escenario elegido (o la del modo infinito)
  function pintarLore() {
    const m = D.mapas[mapaElegido] || MAPA;
    poner($('veloLore'), 'textContent', modoElegido === 'infinito' ? D.historiaInfinito : (m.lore ? m.lore.intro : ''));
  }

  function mostrarMenu() {
    if (actualizacionPendiente) { recargarActualizado(); return; }
    const g = G.guardado;
    $('veloTitulo').textContent = D.nombre;
    $('veloSub').textContent = PRUEBA ? 'MODO PRUEBA · elige un escenario' : 'Elige un escenario';
    if (PRUEBA) pintarPrueba();
    mapaElegido = mapaId; modoElegido = modo;
    pintarSelector(); pintarModos(); pintarLore(); pintarGraficos();
    $('veloDatos').innerHTML = g.partidas
      ? '<div><b>' + cr(g.bajasTotales) + '</b><span>enemigos eliminados</span></div><div><b>' + g.victorias + '</b><span>victorias</span></div><div><b>' + (g.victorias ? g.mejorVidas : '—') + '</b><span>mejor resultado (vidas)</span></div>'
      : '<p>Defiende la base. Ubica torres en cualquier lugar del campo y ponlas pegadas entre sí: cargan un combo, un ataque especial que se dispara solo.</p>';
    $('veloBoton').textContent = 'Jugar';
    const p = PRUEBA ? null : leerPartida();
    mostrar($('veloContinuar'), !!p);
    if (p) $('veloContinuar').textContent = '▶ Continuar: ' + D.mapas[p.mapa].nombre + (p.modo === 'infinito' ? ' (infinito)' : '') + ' · oleada ' + p.oleada;
    $('velo').hidden = false;
  }
  // Resumen de la partida: aparece al terminar, antes de volver a la pantalla de inicio
  function mostrarResumen() {
    const e = G.est, gano = G.fase === 'victoria';
    const min = Math.floor(e.seg / 60), seg = Math.floor(e.seg % 60);
    const invertido = e.gConstruir + e.gMejoras + e.gMover + e.gFusion;
    const enOleada = n => n ? 'oleada ' + n : 'no hubo';
    $('resTitulo').textContent = gano ? (e.titanEscapo ? 'Base defendida (el Titán escapó)' : 'Base defendida') : 'Base destruida';
    $('resTitulo').className = gano ? 'gano' : 'perdio';
    $('resSub').textContent = MAPA.nombre + ' · ' + (modo === 'infinito' ? 'modo infinito' : 'campaña') + ' · ' +
      (modo === 'infinito' ? 'llegaste a la oleada ' + G.oleada + (esRecord ? ' · ¡nuevo récord!' : '')
        : gano ? TOTAL_OLEADAS + ' de ' + TOTAL_OLEADAS + ' oleadas' : 'caíste en la oleada ' + G.oleada + ' de ' + TOTAL_OLEADAS);
    const dato = (v, t, sub) => '<div><b>' + v + '</b><span>' + t + (sub ? '<em>' + sub + '</em>' : '') + '</span></div>';
    $('resDatos').innerHTML =
      dato(e.limpias, 'oleadas superadas') +
      dato(min + ':' + String(seg).padStart(2, '0'), 'tiempo de juego', 'sin contar pausas') +
      dato(G.vidas, 'vidas restantes', e.vidasPerdidas + (e.vidasPerdidas === 1 ? ' perdida' : ' perdidas')) +
      dato(cr(G.bajas), 'enemigos eliminados', e.jefes ? e.jefes + ' jefe' + (e.jefes > 1 ? 's' : '') : '') +
      dato(cr(e.ganado), 'créditos ganados', e.gEne != null ? 'enemigos ' + cr(e.gEne || 0) + ' · oleadas ' + cr(e.gOle || 0) + ' · adelantos ' + cr(e.gAdel || 0) : '') +
      dato(cr(invertido), 'créditos invertidos', e.vendido ? cr(e.vendido) + ' recuperados al vender' : '') +
      dato(e.construidas, 'torres construidas', e.mejoras + ' mejoras') +
      dato(e.fusiones, 'fusiones', 'primera: ' + enOleada(e.primeraFusion)) +
      dato(e.berserks, 'ataques berserk', 'primer berserk: ' + enOleada(e.primerBerserk)) +
      dato(cr(e.combos), 'ataques combo', '') +
      dato(e.adelantos, 'oleadas adelantadas', 'máx. ' + Math.max(1, e.maxEnJuego) + ' en juego a la vez');
    // Daño por torre, de mayor a menor
    const total = Object.values(e.dano).reduce((a, b) => a + b, 0) || 1;
    const filas = Object.entries(e.dano).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
    $('resDano').innerHTML = filas.length ? filas.map(([k, v]) => {
      const p = v / total * 100;
      const nombre = k === 'combo' ? 'Ataques combo' : D.torres[k] ? D.torres[k].nombre : 'Otros';
      const ic = D.torres[k] && ICONO[k] ? ICONO[k] : '<span class="resSinIc">★</span>';
      return '<div class="resFila">' + ic + '<span class="resNom">' + nombre + '</span><span class="resBarra"><i style="width:' + p.toFixed(1) + '%"></i></span><span class="resPct">' + (p < 1 ? '<1' : Math.round(p)) + '%</span></div>';
    }).join('') : '<p class="resVacio">No hubo daño registrado.</p>';
    // Bajas por tipo de enemigo
    const bt = Object.entries(e.bajasTipo).sort((a, b) => b[1] - a[1]);
    $('resBajas').textContent = bt.map(([k, n]) => (D.enemigos[k] ? D.enemigos[k].nombre : k) + ' ' + cr(n)).join(' · ');
    mostrar($('resBajasTit'), bt.length > 0);
    // Se guarda como "última partida" (para revisar balance)
    G.guardado.ultima = { mapa: mapaId, modo, resultado: G.fase, oleada: G.oleada, vidas: G.vidas, bajas: G.bajas, est: e, fecha: Date.now() };
    guardar();
    $('resumen').scrollTop = 0;
    $('resumen').hidden = false;
  }

  function mostrarFinal() {
    mostrar($('veloContinuar'), false);
    const gano = G.fase === 'victoria';
    $('veloTitulo').textContent = gano ? (G.est && G.est.titanEscapo ? 'Base defendida (el Titán escapó)' : 'Base defendida') : 'Base destruida';
    $('veloSub').textContent = MAPA.nombre + ' · ' + (modo === 'infinito' ? 'modo infinito · llegaste a la oleada ' + G.oleada + (esRecord ? ' · ¡nuevo récord!' : ' · récord: ' + (G.guardado.recordInfinito[mapaId] || 0))
      : gano ? 'superaste las ' + TOTAL_OLEADAS + ' oleadas' : 'caíste en la oleada ' + G.oleada + ' de ' + TOTAL_OLEADAS);
    // Tras ganar, deja elegido el escenario que se acaba de abrir, si hay uno
    mapaElegido = mapaId; modoElegido = modo;
    if (gano) for (const id in D.mapas) if (requisitos(D.mapas[id]).includes(mapaId) && mapaAbierto(id) && !G.guardado.completados[id]) { mapaElegido = id; break; }
    pintarSelector(); pintarModos();
    // Línea de historia del resultado
    poner($('veloLore'), 'textContent', modo === 'infinito' ? D.historiaInfinito : gano ? (MAPA.lore ? MAPA.lore.victoria : '') : D.historiaDerrota);
    $('veloDatos').innerHTML = '<div><b>' + G.vidas + '</b><span>vidas restantes</span></div><div><b>' + G.bajas + '</b><span>enemigos eliminados</span></div><div><b>' + cr(G.guardado.bajasTotales) + '</b><span>eliminados en total</span></div>';
    $('veloBoton').textContent = mapaElegido === mapaId ? 'Jugar de nuevo' : 'Jugar';
    $('velo').hidden = false;
    refrescarTodo();
  }

  // ───────────────────────── MANUAL ─────────────────────────
  // Se arma con los valores de datos.js, así siempre coincide con el juego.
  const pct = x => Math.round(x * 100) + '%';
  const NOMBRE_DANO = { fisico: 'físico', energia: 'de energía', explosivo: 'explosivo' };
  let manualTab = 'jugar';

  function manualJugar() {
    const o = { esperaSeg: OL('esperaSeg'), bonoAdelantoPorSeg: OL('bonoAdelantoPorSeg'), bonoPorEnJuego: OL('bonoPorEnJuego'), maxEnJuego: OL('maxEnJuego') }, total = MAPA.totalOleadas || MAPA.oleadas.length, cada = MAPA.jefes ? 5 : D.generador.jefeCada;
    return '<h3>Objetivo</h3><p>Defiende la base. Empiezas con <b>' + D.inicio.vidas + ' vidas</b> y <b>' + D.inicio.creditos + ' créditos</b>. Cada enemigo que llega a la base te quita una vida; los jefes quitan varias. Si llegas a cero, pierdes.</p>' +
      '<h3>Construir</h3><ol><li>Toca una torre en el panel de abajo.</li><li>Toca el lugar del campo donde la quieres. Aparece en transparencia con su alcance.</li><li>Arrástrala para afinar la posición y toca <b>Construir</b>.</li></ol><p>No se puede construir sobre el camino, sobre la base ni encima de otra torre.</p>' +
      '<h3>Mejorar y vender</h3><p>Toca una torre ya construida. Cada torre tiene <b>tres atributos</b> que se mejoran por separado, con tres niveles cada uno. <b>Vender</b> devuelve el ' + pct(D.venta) + ' de todo lo que invertiste en ella.</p>' +
      '<h3>Modo berserk</h3><p>Cuando una torre tiene sus <b>tres atributos al máximo</b> entra en modo berserk: aparece un marco rojo y, mientras tenga enemigos a tiro, carga un ataque de mayor potencia que se dispara solo cada cierto tiempo. El ataque de cada torre está en la pestaña <b>Torres</b>.</p>' +
      '<h3>Mover torres</h3><p>Toca una torre y luego <b>Mover</b>: cuesta el ' + pct(D.mover.factor) + ' de lo invertido en ella (precio más mejoras). Conserva sus mejoras; sus combos se recalculan según sus nuevas vecinas.</p>' +
      '<h3>Objetivo de la torre</h3><p>En las torres que disparan puedes elegir a quién apuntan: <b>Primero</b> (el más avanzado), <b>Más fuerte</b> (el de más vida) o <b>Más rápido</b>.</p>' +
      '<h3>Oleadas y modos</h3><p><b>Campaña:</b> ' + total + ' oleadas, con un jefe cada ' + cada + ' y el jefe final en la última. <b>Infinito:</b> las oleadas no terminan y cada vez son más duras; el objetivo es llegar lo más lejos posible y superar tu récord. El modo se elige en la pantalla de inicio.</p><p>Al limpiar una oleada empieza una cuenta de ' + o.esperaSeg + ' segundos; si la adelantas, ganas ' + o.bonoAdelantoPorSeg + ' créditos por cada segundo que ahorres.</p><p><b>Adelantar con enemigos en el mapa:</b> puedes llamar la siguiente oleada aunque la actual siga en curso, hasta tener ' + o.maxEnJuego + ' oleadas en juego a la vez. Cada llamada da ' + o.bonoPorEnJuego + ' créditos por cada oleada que ya estaba en juego, y se cobran al limpiar la oleada que llamaste.</p>' +
      '<h3>Créditos</h3><p>Ganas créditos por cada enemigo eliminado y un bono al limpiar cada oleada, que crece con el número de oleada.</p>' +
      (MAPA.jefes || MAPA.elites || MAPA.vetoCruce ? '<h3>Sorpresas de este escenario</h3><p>' +
        (MAPA.vetoCruce ? 'Alrededor del cruce hay <b>escombros</b> (círculo amarillo): ahí no se puede construir. ' : '') +
        (MAPA.jefes ? 'Cada 5 oleadas llega un jefe: a mitad de cada decena un <b>Coloso menor</b> (' + pct(MAPA.jefes.subjefe) + ' de la vida; en la oleada 5, la mitad de eso) en la oleada 10 un Coloso y desde la 20 entre ' + MAPA.jefes.colosos[0] + ' y ' + MAPA.jefes.colosos[1] + ' Colosos; cuántos, varía en cada partida. ' : '') +
        (MAPA.elites && D.elite ? 'Desde la oleada ' + D.elite.desde + ', alrededor del ' + dec(MAPA.elites * 100) + '% de los enemigos sale <b>élite</b>: borde dorado y corona, ' + D.elite.vida + ' veces más vida y ' + D.elite.premio + ' veces el premio.' : '') + '</p>' : '') +
      '<h3>Combos</h3><p>Dos torres pegadas forman un combo desde el nivel 0: un bono permanente y un ataque especial que se dispara solo. Están todos en la pestaña <b>Combos</b>. Las <b>fusiones</b> (botón ★ Fusión) son otra cosa: tres torres al máximo en triángulo; ver pestaña <b>Fusión</b>.</p>' +
      '<h3>Cómo leer el campo</h3><p>El círculo de color bajo cada enemigo indica su tipo: rojo androide, amarillo rastreador, naranjo tanque, celeste dron (vuela), morado infiltrador, verde nodriza, azul saboteador. La base cambia sus balizas de verde a ámbar y rojo, y se agrieta, echa chispas y arde a medida que pierdes vidas. Las torres cambian de aspecto con las mejoras: franja de color, placas, piezas nuevas en la torreta y, al máximo, borde dorado. Árboles, rocas, autos y máquinas son solo decorado: puedes construir encima y desaparecen. El clima (lluvia en la selva, tormenta de arena en el desierto, ventisca en el glaciar) es solo visual. Sin nada seleccionado, el panel de abajo muestra qué trae la próxima oleada. En el Núcleo TERMINUS es de noche: el suelo queda a oscuras y lo iluminan tus torres y disparos.</p>' +
      '<h3>Zoom</h3><p>Pellizca el mapa con dos dedos (o usa la rueda del mouse, o los botones <b>+</b> y <b>−</b> a la derecha) para acercarte. Con zoom, arrastra un dedo para moverte por el mapa. Al construir o mover una torre, arrastrar acomoda la torre y no el mapa.</p>' +
      '<h3>Sonido</h3><p>El botón del parlante, en la barra de arriba, silencia o activa todo. En la pantalla de inicio puedes apagar por separado la <b>música</b> o los <b>efectos</b>. La música se intensifica durante el combate y cuando hay un jefe.</p>' +
      '<h3>Controles</h3><p>En pausa, <b>⌂ Inicio</b> vuelve a la pantalla de inicio; la partida queda guardada desde la última oleada limpiada y se retoma con <b>Continuar</b>. <b>×1 / ×2 / ×3</b> cambia la velocidad. <b>II</b> pausa: en pausa puedes revisar tus torres y leer el manual, pero no construir, mejorar, mover ni vender; aparece también el botón para reiniciar la partida.</p>';
  }

  function textoBerserk(tipo) {
    const def = D.torres[tipo], b = def.berserk;
    if (!b) return '';
    const que = tipo === 'crio' ? 'hace ' + b.dano + ' de daño y congela ' + dec(b.congela) + ' s a todos los enemigos de tierra dentro de su alcance'
      : def.arma === 'bala' ? 'ráfaga de ' + b.balas + ' disparos repartidos entre los enemigos a tiro, cada uno con daño ×' + dec(b.multDano)
      : def.arma === 'plasma' ? 'un disparo con daño ×' + dec(b.multDano) + ' y onda expansiva de ' + b.onda + ' px'
      : def.arma === 'mina' ? 'siembra ' + b.minas + ' minas de golpe con daño ×' + dec(b.multDano) + ', aunque pase de su máximo'
      : def.arma === 'laser' ? 'durante ' + b.seg + ' s el haz hace ' + dec(b.multDano) + ' veces el daño y es ' + dec(b.multAncho) + ' veces más ancho'
      : def.arma === 'rayo' ? 'descarga sobre todos los enemigos dentro de su alcance con daño ×' + dec(b.multDano) + ' y los aturde ' + dec(b.aturde) + ' s (jefes no)'
      : b.misiles + ' misiles a la vez repartidos entre los enemigos a tiro, con daño ×' + dec(b.multDano);
    return '<b>' + b.nombre + ':</b> ' + que + '. Cada ' + b.cargaSeg + ' s.';
  }

  function manualTorres() {
    let h = '<p class="mnota">Cada atributo se compra por separado. Se muestra el valor de cada nivel y su costo.</p>';
    for (const tipo in D.torres) {
      const def = D.torres[tipo];
      if (def.combo) continue;   // las torres combo están en la pestaña Fusión
      h += '<div class="mcard"><div class="mcab">' + ICONO[tipo] + '<div><b>' + def.nombre + '</b><span>' + def.costo + ' créditos</span></div></div>' +
        '<p>' + def.desc + '</p>' +
        '<p class="mdato">' + (def.arma ? 'Daño ' + NOMBRE_DANO[def.tipoDano] + ' · ataca ' + (def.antiaerea ? 'tierra y aire' : 'solo tierra') : 'No dispara · afecta solo a enemigos en tierra') + '</p>' +
        '<p class="mdato">Al construir: ' + textoStats(tipo, statsDe(tipo, null)) + '</p><table>';
      for (const id in def.atributos) {
        const at = def.atributos[id], ver = VER[id] || (() => '');
        h += '<tr><th>' + at.nombre + '</th>';
        at.niveles.forEach((nv, i) => {
          const niv = {}; niv[id] = i + 1;
          h += '<td><b>' + ver(statsDe(tipo, niv)) + '</b>' + (nv.nota ? '<i>' + nv.nota + '</i>' : '') + '<span>' + nv.costo + 'cr</span></td>';
        });
        h += '</tr>';
      }
      h += '</table>' + (def.berserk ? '<p class="mdato">Berserk (con las ' + maxMejoras(tipo) + ' mejoras) — ' + textoBerserk(tipo) + '</p>' : '') + '</div>';
    }
    return h;
  }

  function textoBono(sg) {
    if (!sg.para) return 'Sin bono permanente.';
    const quien = D.torres[sg.para].nombre;
    if (sg.danoALentos) return quien + ': +' + pct(sg.danoALentos - 1) + ' de daño a enemigos ralentizados o congelados.';
    if (sg.bono) {
      const b = sg.bono;
      if (b.stat === 'cadencia') return quien + ': dispara ' + pct(1 - b.mult) + ' más rápido.';
      const que = { alcance: 'de alcance', dano: 'de daño', radio: 'de radio de explosión', danoSeg: 'de daño del haz', ancho: 'de ancho del haz', maxMinas: 'de minas en el camino' }[b.stat] || 'de ' + b.stat;
      return quien + ': +' + pct(b.mult - 1) + ' ' + que + '.';
    }
    return 'Sin bono permanente.';
  }
  function textoAtaque(sg, trio) {
    const c = sg.combo, cuantas = trio ? 'las tres torres' : 'las dos torres';
    let t = c.tipo === 'area' ? 'La ' + D.torres[c.desde].nombre.toLowerCase() + ' lanza una carga que estalla en un radio de ' + c.radio + ' sobre su objetivo'
      : c.tipo === 'linea' ? (trio ? 'Las tres torres disparan' : 'Las dos torres disparan') + ' un rayo que atraviesa a todos los enemigos en su línea'
      : c.tipo === 'cadena' ? 'La torre de rayos lanza una descarga que salta ' + c.saltos + ' veces entre enemigos cercanos, sin perder fuerza'
      : c.tipo === 'minas' ? 'La minadora siembra ' + c.minas + ' minas extra (puede pasar de su máximo)'
      : 'Onda de radio ' + c.radio + ' alrededor de ' + cuantas + ' (solo enemigos en tierra)';
    t += ': ' + c.dano + ' de daño, más ' + c.danoPorMejora + ' por cada mejora de ' + cuantas + '.';
    if (c.congela) t += ' Congela ' + dec(c.congela) + ' s.';
    if (c.aturde) t += ' Aturde ' + dec(c.aturde) + ' s.';
    return t;
  }
  function manualCombos() {
    let h = '<h3>Cómo funcionan</h3><ul><li>Dos torres <b>pegadas</b> forman un combo <b>desde el nivel 0</b>, sin comprar mejoras (las mejoras solo lo hacen pegar más fuerte). No confundir con la <b>fusión</b>, que es otra cosa (pestaña Fusión). Al ubicar una torre, las vecinas con las que combina muestran un círculo dorado punteado: si la sueltas dentro, hay combo.</li>' +
      '<li>Entre las dos torres aparece un <b>círculo que se llena</b> mientras alguna tiene enemigos a tiro. Al llenarse, el ataque especial sale solo.</li>' +
      '<li>Además, una de las torres recibe un <b>bono permanente</b>.</li>' +
      '<li>Una torre con varias vecinas <b>reparte su carga</b>: con dos combos, cada uno tarda el doble.</li>' +
      '<li>El ataque especial ignora las resistencias del enemigo y pega más fuerte mientras más mejoras tengan las dos torres.</li>' +
      '<li>Los jefes no se congelan ni se aturden.</li></ul><h3>Los ' + D.sinergias.length + ' combos</h3>';
    for (const sg of D.sinergias) {
      const a = sg.entre[0], b = sg.entre[1];
      h += '<div class="mcard ' + (sg.combo.efecto || 'fuego') + '"><div class="mcab">' + ICONO[a] + '<em>+</em>' + ICONO[b] + '<div><b>' + sg.nombre + '</b><span>' + D.torres[a].nombre + ' + ' + D.torres[b].nombre + '</span></div></div>' +
        '<p><b>Bono:</b> ' + textoBono(sg) + '</p>' +
        '<p><b>Ataque especial</b> (carga en ' + sg.combo.cargaSeg + ' s): ' + textoAtaque(sg) + '</p></div>';
    }
    return h;
  }

  function manualTrios() {
    let h = '<h3>Torres de fusión</h3><ul><li>No confundir con los <b>combos</b>: un combo son dos torres pegadas y funciona desde el nivel 0. La fusión es otra cosa: tres torres <b>pegadas entre sí, en triángulo</b>, cuyos tipos sean la receta de una torre de fusión, forman un trío. Cada una muestra un <b>triangulito magenta</b> en su esquina, que se llena a medida que mejoras las tres; cuando late en blanco, ya se pueden fusionar.</li>' +
      '<li>Cuando las tres tienen <b>todas sus mejoras</b>, toca cualquiera de ellas: aparece el botón <b>Fusionar</b>.</li>' +
      '<li>La fusión <b>consume las tres torres</b> (no se devuelve nada) y además cuesta ' + dec(D.fusion.factorPrecio) + ' veces lo que valen las tres al máximo. La torre de fusión queda en el centro del triángulo.</li>' +
      '<li>La primera fusión de cada una la <b>desbloquea para siempre</b>: en las partidas siguientes se construye directo desde el botón <b>★ Fusión</b> de la barra de torres, al mismo precio.</li>' +
      '<li>Las torres de fusión no forman combos, pero se pueden <b>subir de nivel 3 veces</b>, con una inversión grande: cada nivel cuesta ' + D.fusion.niveles.factorCosto.map(f => Math.round(f * 100) + '%').join(', ') + ' del precio de la torre y deja su daño en ' + D.fusion.niveles.mult.map(m => Math.round(m * 100) + '%').join(', ') + ' del original.</li></ul><h3>Las ' + (D.fusiones || []).length + ' torres de fusión</h3>';
    for (const f of D.fusiones || []) {
      const def = D.torres[f.torre], abierta = desbloqueada(f.torre);
      h += '<div class="mcard combo"><div class="mcab">' + ICONO[f.torre] + '<div><b>' + def.nombre + '</b><span>' + (abierta ? 'Desbloqueada' : 'Bloqueada') + ' · ' + cr(def.costo) + ' créditos</span></div></div>' +
        '<p class="mdato">Receta: ' + f.entre.map(x => ICONO[x]).join(' ') + ' ' + f.entre.map(x => D.torres[x].nombre).join(' + ') + ', las tres con todas sus mejoras.</p>' +
        '<p>' + def.desc + '</p><p class="mdato">' + textoStats(f.torre, statsDe(f.torre, null)) + '</p>' + '</div>';
    }
    return h;
  }

  function manualEnemigos() {
    const esc = MAPA.escalaVida != null ? MAPA.escalaVida : D.oleada.escalaVida;
    const rf = D.oleada.refuerzo;
    let h = '<p class="mnota">La vida indicada es la de la oleada 1. En ' + MAPA.nombre + ' sube ' + pct(esc) + ' por cada oleada.' + (MAPA.vidaExtra ? ' Además, en este escenario todos los enemigos tienen ' + pct(MAPA.vidaExtra) + ' más de vida.' : '') + (rf ? ' Desde la oleada ' + rf.desde + ' todos tienen además un refuerzo de vida que parte en ' + pct(rf.extra) + ' y crece cada vez más rápido, hasta ' + pct(rf.extraEn) + ' en la oleada ' + rf.hasta + '.' : '') + ' En modo infinito, pasada la oleada ' + D.infinito.desde + ', suben otro ' + pct(D.infinito.extraPorOleada) + ' acumulado por oleada.</p>';
    for (const id in D.enemigos) {
      const e = D.enemigos[id], notas = [];
      if (e.aereo) notas.push('Vuela sobre el mismo camino que las tropas de tierra. Solo le disparan las torres que atacan aire y el frío no le afecta.');
      for (const k in e.resist) {
        if (e.resist[k] < 1) notas.push('Resiste el daño ' + NOMBRE_DANO[k] + ': recibe ' + pct(e.resist[k]) + '.');
        if (e.resist[k] > 1) notas.push('Débil al daño ' + NOMBRE_DANO[k] + ': recibe ' + pct(e.resist[k]) + '.');
      }
      if (e.resFrio != null && e.resFrio < 1 && !e.especial) notas.push('El frío lo frena solo ' + pct(e.resFrio) + ' de lo normal.');
      if (e.especial) {
        notas.unshift('<b>Especial:</b> ' + e.aviso + '.');
        const donde = Object.values(D.mapas).filter(m => (m.especiales || []).some(q => q.tipo === id)).map(m => m.nombre);
        notas.push('Aparece en: ' + donde.join(', ') + '.');
      }
      if (e.noCongela) notas.push(e.especial ? 'No se puede congelar ni frenar con frío.' : 'No se puede congelar ni aturdir.');
      h += '<div class="mcard"><div class="mcab"><div><b>' + e.nombre + '</b><span>Vida ' + cr(e.vida) + ' · velocidad ' + e.vel + ' · premio ' + e.premio + 'cr · ' + (id === 'jefeFinal' ? 'si llega a la base te deja con 1 vida' : 'quita ' + (e.vidas || 1) + (e.vidas > 1 ? ' vidas' : ' vida')) + '</span></div></div>' +
        (notas.length ? '<ul><li>' + notas.join('</li><li>') + '</li></ul>' : '<p>Sin resistencias ni debilidades.</p>') + '</div>';
    }
    return h;
  }

  function pintarManual() {
    const cuerpo = { jugar: manualJugar, torres: manualTorres, combos: manualCombos, trios: manualTrios, enemigos: manualEnemigos }[manualTab]();
    $('manualCuerpo').innerHTML = cuerpo;
    $('manualCuerpo').scrollTop = 0;
    for (const b of $('manualTabs').children) b.classList.toggle('sel', b.dataset.tab === manualTab);
  }
  function abrirManual(tab) {
    pausar();   // el juego queda en pausa mientras lees
    if (tab) manualTab = tab;
    pintarManual();
    $('manual').hidden = false;
    refrescarTodo();
  }

  let reinicioArmado = false, tReinicio = 0;
  // Volver a la pantalla de inicio desde la pausa (con confirmación de dos toques, como Reiniciar)
  let inicioArmado = false, tInicio = null;
  function desarmarInicio() {
    if (!inicioArmado) return;
    inicioArmado = false;
    clearTimeout(tInicio);
    $('btnInicio').textContent = '⌂ Inicio';
    $('btnInicio').classList.remove('confirmar');
  }
  function volverAlInicio() {
    // Si el campo está limpio se guarda tal cual; si no, "Continuar" retoma desde la última oleada limpiada
    if (G.oleada > 0 && enJuego() === 0) guardarPartida();
    G.fase = 'menu'; G.pausa = false;
    G.tipoSel = null; G.puntoSel = null; G.torreSel = null; G.moviendo = null;
    limpiarFlotantes();
    mostrarMenu();
    refrescarTodo();
  }

  function desarmarReinicio() {
    desarmarInicio();
    if (!reinicioArmado) return;
    reinicioArmado = false;
    clearTimeout(tReinicio);
    $('btnReiniciar').textContent = '↻ Reiniciar';
    $('btnReiniciar').classList.remove('confirmar');
  }

  function conectarBotones() {
    $('veloBoton').addEventListener('click', () => {
      if (PRUEBA) { leerCasillasPrueba(); pintarPrueba(); }
      $('velo').hidden = true;
      modo = modoElegido === 'infinito' ? 'infinito' : 'campana';
      if (mapaElegido && mapaElegido !== mapaId && mapaAbierto(mapaElegido)) cargarMapa(mapaElegido);
      fijarTotal();
      G.guardado.mapa = mapaId; G.guardado.modo = modo;
      nuevaPartida();
      if (PRUEBA) aviso('Modo prueba: ' + cr(AJ.creditos) + 'cr · vida ' + AJ.vida + '% · premio ' + AJ.premio + '% · no se guarda nada', true);
      vigilarLienzo();
    });
    $('btnOleada').addEventListener('click', () => { iniciarOleada(true); refrescarTodo(); });
    $('veloContinuar').addEventListener('click', () => {
      const p = leerPartida();
      if (!p) { mostrar($('veloContinuar'), false); return; }
      $('velo').hidden = true;
      continuarPartida(p);
      vigilarLienzo();
    });
    $('zoomMas').addEventListener('click', () => fijarZoom(zoomMapa * 1.4));
    $('zoomMenos').addEventListener('click', () => { if (zoomMapa / 1.4 < 1.05) zoomInicial(); else fijarZoom(zoomMapa / 1.4); });
    // Velocidad: ×1 → ×2 → ×3 → ×1
    $('btnVel').addEventListener('click', () => { G.vel = G.vel >= 3 ? 1 : G.vel + 1; refrescarTodo(); });
    $('btnManual').addEventListener('click', () => abrirManual());
    $('veloManual').addEventListener('click', () => abrirManual());
    $('veloHistoria').addEventListener('click', () => abrirHistoria());
    // Sonido: el audio arranca con el primer toque (regla de los navegadores)
    const arrancarAudio = () => { SON.iniciar(); };
    document.addEventListener('pointerdown', arrancarAudio, true);
    document.addEventListener('keydown', arrancarAudio, true);
    $('btnSonido').addEventListener('click', () => {
      const algo = SON.cfg.musica || SON.cfg.efectos;
      SON.cfg.musica = SON.cfg.efectos = !algo;
      guardarSonido();
    });
    $('veloMusica').addEventListener('click', () => { SON.cfg.musica = !SON.cfg.musica; guardarSonido(); });
    $('veloEfectos').addEventListener('click', () => { SON.cfg.efectos = !SON.cfg.efectos; guardarSonido(); });
    $('historiaSaltar').addEventListener('click', cerrarHistoria);
    $('historiaSig').addEventListener('click', () => {
      const el = $('historiaTexto'), txt = D.historia[histI];
      if (el.textContent.length < txt.length) { clearInterval(histTimer); el.textContent = txt; return; }   // primero completa la frase
      if (histI < D.historia.length - 1) { histI++; pintarHistoria(); } else cerrarHistoria();
    });
    $('manualCerrar').addEventListener('click', () => { $('manual').hidden = true; });
    $('resSeguir').addEventListener('click', () => { $('resumen').hidden = true; mostrarFinal(); });
    for (const b of $('manualTabs').children) b.addEventListener('click', () => { manualTab = b.dataset.tab; pintarManual(); });
    $('btnContinuar').addEventListener('click', () => { G.pausa = false; refrescarTodo(); });
    // Reiniciar pide un segundo toque para no perder la partida por error
    $('btnInicio').addEventListener('click', () => {
      if (G.fase !== 'jugando') return;
      if (!inicioArmado) {
        inicioArmado = true;
        $('btnInicio').textContent = '¿Salir? Toca otra vez';
        $('btnInicio').classList.add('confirmar');
        clearTimeout(tInicio);
        tInicio = setTimeout(desarmarInicio, 3500);
      } else {
        desarmarInicio();
        volverAlInicio();
      }
    });
    $('btnReiniciar').addEventListener('click', () => {
      if (G.fase !== 'jugando') return;
      if (!reinicioArmado) {
        reinicioArmado = true;
        $('btnReiniciar').textContent = '¿Seguro? Toca otra vez';
        $('btnReiniciar').classList.add('confirmar');
        clearTimeout(tReinicio);
        tReinicio = setTimeout(desarmarReinicio, 3500);
      } else {
        desarmarReinicio();
        nuevaPartida();
        aviso('Partida reiniciada');
      }
    });
    $('btnPausa').addEventListener('click', () => { if (G.fase === 'jugando') { if (G.pausa) G.pausa = false; else pausar(); refrescarTodo(); } });
    $('btnConstruir').addEventListener('click', () => {
      if (bloqueadoPausa()) return;
      if (G.moviendo) {
        const t = G.moviendo;
        if (G.puntoSel && moverTorre(t, G.puntoSel.x, G.puntoSel.y)) { G.moviendo = null; G.tipoSel = null; G.puntoSel = null; G.torreSel = t; }
        refrescarTodo();
        return;
      }
      if (!G.puntoSel || !G.tipoSel) return;
      if (construir(G.tipoSel, G.puntoSel.x, G.puntoSel.y)) G.puntoSel = null;
      refrescarTodo();
    });
    $('btnCancelar').addEventListener('click', () => {
      if (G.moviendo) G.torreSel = G.moviendo;
      G.moviendo = null; G.puntoSel = null; G.tipoSel = null; refrescarTodo();
    });
    $('btnMover').addEventListener('click', () => {
      if (bloqueadoPausa()) return;
      const t = G.torreSel;
      if (!t || G.creditos < precioMover(t)) return;
      G.moviendo = t; G.tipoSel = t.tipo; G.puntoSel = null; G.torreSel = null;
      refrescarTodo();
    });
    for (const b of $('atributos').children) {
      b.addEventListener('click', () => { if (bloqueadoPausa()) return; if (G.torreSel && b.dataset.id) mejorar(G.torreSel, b.dataset.id); refrescarTodo(); });
    }
    $('btnPrioridad').addEventListener('click', () => { if (G.torreSel) cambiarPrioridad(G.torreSel); refrescarTodo(); });
    $('btnVender').addEventListener('click', () => { if (bloqueadoPausa()) return; if (G.torreSel) vender(G.torreSel); refrescarTodo(); });
    // Botón de fusión (usa el botón btnMejorar, que no tenía otro uso)
    $('btnMejorar').addEventListener('click', () => {
      if (bloqueadoPausa()) return;
      const t = G.torreSel;
      if (!t) return;
      const trios = G.enlaces.filter(en => en.trio && en.torres.includes(t));
      const en = trios.find(listoFusion);
      if (en) fusionar(en);
      refrescarTodo();
    });
    // Si la app pasa a segundo plano, se pausa sola
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && G.fase === 'jugando') { pausar(); refrescarTodo(); }
      SON.suspender(document.hidden);
      if (!document.hidden) vigilarLienzo();
    });
  }

  // Arranque
  G.enlaces = [];
  document.title = D.nombre;
  $('veloCredito').textContent = 'Creado por ' + D.autor + ' · Versión ' + D.version;
  modo = G.guardado.modo === 'infinito' ? 'infinito' : 'campana';
  cargarMapa(mapaAbierto(G.guardado.mapa) ? G.guardado.mapa : Object.keys(D.mapas)[0]);
  if (G.guardado.sonido) { const gs = G.guardado.sonido; SON.cfg.musica = gs.musica !== false; SON.cfg.efectos = gs.efectos !== false;
    if (typeof gs.volMusica === 'number') SON.cfg.volMusica = gs.volMusica; if (typeof gs.volEfectos === 'number') SON.cfg.volEfectos = gs.volEfectos; }
  armarBotonesTorre();
  conectarBotones();
  pintarSonido();
  mostrarMenu();
  // Cada vez que se abre el juego, la historia antes del menú (se puede saltar). No se repite si la página
  // se recargó sola por una versión nueva.
  let saltarIntro = false;
  try { saltarIntro = sessionStorage.getItem('td_saltarIntro') === '1'; sessionStorage.removeItem('td_saltarIntro'); } catch (e) { /* nada */ }
  if (!saltarIntro) abrirHistoria();
  // Versión nueva del juego lista: recarga al tiro si no hay partida en pantalla; si la hay, al volver al menú
  var actualizacionPendiente = false;   // var: mostrarMenu puede leerla antes de esta línea
  function recargarActualizado() {
    try { sessionStorage.setItem('td_saltarIntro', '1'); } catch (e) { /* nada */ }
    location.reload();
  }
  window.alActualizarJuego = () => {
    const jugando = $('velo').hidden && G.fase === 'jugando' && G.oleada > 0;
    if (jugando) actualizacionPendiente = true; else recargarActualizado();
  };
  // Renderizado: WebGL si se puede; "modo compatible" (canvas 2D) si el teléfono pierde el contexto WebGL
  // o si se abre con ?canvas en la dirección. La elección queda guardada en el teléfono.
  let modoCanvas = /[?&]canvas/.test(location.search);
  try { modoCanvas = modoCanvas || localStorage.getItem('td_render') === 'canvas'; } catch (e) { /* nada */ }
  if (/[?&]webgl/.test(location.search)) { modoCanvas = false; try { localStorage.removeItem('td_render'); } catch (e) { /* nada */ } }
  const juego = new Phaser.Game({
    type: modoCanvas ? Phaser.CANVAS : Phaser.AUTO,
    parent: 'mapa',
    width: W * ESC, height: H * ESC,
    backgroundColor: '#d8b878',
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
    audio: { noAudio: true },
    banner: false,
    scene: escenaJuego
  });

  juego.events.once('ready', () => {
    const lienzo = juego.canvas;
    if (!lienzo || juego.renderer.type !== Phaser.WEBGL) return;
    lienzo.addEventListener('webglcontextlost', ev => {
      ev.preventDefault();
      try { localStorage.setItem('td_render', 'canvas'); } catch (e) { /* nada */ }
      if (window.mostrarErrorJuego) window.mostrarErrorJuego('El teléfono perdió el contexto gráfico (WebGL). Recargando en modo compatible…');
      setTimeout(() => location.reload(), 1500);
    });
  });

  // Vigilante del mapa: algunos teléfonos (S25 Ultra + Chrome) a veces dejan el mapa negro.
  // Tras "Jugar" o al volver a la app: reajusta el tamaño y revisa que el mapa se esté dibujando.
  // Si el contexto gráfico se perdió o el centro del mapa sale negro/vacío dos veces seguidas,
  // pasa a modo compatible (canvas) y recarga (queda la partida guardada al final de la última oleada).
  let tVigia = null;
  function cambiarACompatible(motivo) {
    try { localStorage.setItem('td_render', 'canvas'); localStorage.setItem('td_render_motivo', motivo); } catch (e) { /* nada */ }
    if (window.mostrarErrorJuego) window.mostrarErrorJuego('Mapa sin dibujar (' + motivo + '). Recargando en modo compatible…');
    setTimeout(() => location.reload(), 1500);
  }
  function vigilarLienzo() {
    clearTimeout(tVigia);
    tVigia = setTimeout(() => {
      try { juego.scale.refresh(); } catch (e) { /* nada */ }
      const r = juego.renderer;
      if (!r || r.type !== Phaser.WEBGL || document.hidden) return;
      if (r.gl && r.gl.isContextLost()) { cambiarACompatible('contexto perdido'); return; }
      let negros = 0;
      const probar = n => r.snapshotPixel(Math.round(W * ESC / 2), Math.round(H * ESC / 2), c => {
        const vacio = !c || c.a === 0 || (c.r + c.g + c.b) < 24;
        if (!vacio) return;
        if (++negros >= 2) cambiarACompatible('pantalla negra');
        else if (n < 2) setTimeout(() => probar(n + 1), 700);
      });
      probar(1);
    }, 600);
  }

  // Acceso para pruebas automáticas y para la consola del navegador
  window.TD = { SON, vfx: () => vfx, lupa: mostrarLupa, G, D, W, H, renderer: () => juego.renderer.type === Phaser.CANVAS ? 'canvas' : 'webgl', fijarZoom, cargarMapa, ponerModo: m => { modo = m; fijarTotal(); }, gruposDe, vigilarLienzo, multVida, construir, mejorar, mejoraSiguiente, vender, iniciarOleada, avanzar, nuevaPartida, torreEn, puedeConstruir, ajustar };
})();
