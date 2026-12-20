/*
 * RavenScope DSP — fresh implementation from spec.
 *
 * Pipeline: per-link Hampel despike -> EMA baseline detrend -> windowed RMS
 * motion energy -> weighted multi-link fusion with coherence -> hysteretic
 * state machine (EMPTY / STILL / MOTION / ACTIVE) -> robust z-score anomaly.
 *
 * Honest limits: commodity WiFi RSSI is coarse. This detects presence and
 * motion energy, including coarse motion through interior walls when a body
 * crosses the radio path. It cannot do breathing, heart rate, pose, imaging,
 * counting or identification — those need CSI hardware, not RSSI.
 */
(function (global) {
  'use strict';

  function median(a) {
    var clean = [];
    for (var i = 0; i < a.length; i++) {
      if (typeof a[i] === 'number' && isFinite(a[i])) clean.push(a[i]);
    }
    if (!clean.length) return 0;
    var s = clean.sort(function (x, y) { return x - y; });
    var m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  // Every number that leaves the DSP passes through here: one bad link or
  // one bad timestamp must never turn the whole dashboard into NaN.
  function fin(v, fallback) {
    return (typeof v === 'number' && isFinite(v)) ? v : fallback;
  }
  // Real RSSI lives roughly in -100..-10 dBm. Anything else is a sentinel
  // (-127 = no reading, 0, positive junk) and must not enter the pipeline.
  function validRssi(r) {
    return typeof r === 'number' && isFinite(r) && r >= -100 && r <= -10;
  }
  var MAX_LINK_ENERGY = 6;    // dB RMS cap per link
  var MAX_DETRENDED = 6;      // dB cap on a single detrended sample
  var GAP_RESET_MS = 20000;   // sample gap after which a step is not motion

  // Stable pseudo-bearing per BSSID so blips don't jump around the scope.
  // This is a display placement, NOT a measured direction; the sector
  // estimate only means anything relative across several APs.
  function bearingOf(bssid) {
    var h = 2166136261;
    for (var i = 0; i < bssid.length; i++) {
      h ^= bssid.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return ((h >>> 0) % 360) * Math.PI / 180;
  }

  function Link(bssid, ssid, freq, connected) {
    this.bssid = bssid;
    this.ssid = ssid || '(hidden)';
    this.freq = freq || 0;
    this.connected = !!connected;
    this.rssi = null;
    this.rawHist = [];      // last raw values, for despike
    this.hist = [];         // {t, v} despiked, for sparkline
    this.detrended = [];    // {t, d} for windowed RMS
    this.ema = null;        // slow baseline
    this.calibBase = null;  // frozen baseline from calibration
    this.energy = 0;
    this.lastSeen = 0;
    this.sampleCount = 0;
    this.lastGap = Infinity;  // ms between the two most recent samples
    this.bearing = connected ? -Math.PI / 2 : bearingOf(bssid);
  }

  Link.prototype.add = function (t, rssi, calibrating) {
    if (!validRssi(rssi) || typeof t !== 'number' || !isFinite(t)) return false;
    // A long silence then a different level is a step (AP moved, roam,
    // throttled scan finally landed), not a body wobbling the path.
    // Restart this link's baselines so the step reads as zero motion.
    var gap = this.sampleCount ? t - this.lastSeen : 0;
    this.lastGap = this.sampleCount ? gap : Infinity;
    if (this.sampleCount && (gap > GAP_RESET_MS || gap < 0)) {
      this.rawHist = [];
      this.detrended = [];
      this.ema = rssi;
      this.emaSlow = rssi;
      this.energy = 0;
    }
    this.sampleCount++;
    // Hampel despike: beacon jitter / roam glitches jump >7 dB in one step;
    // a body's multipath wobble does not.
    this.rawHist.push(rssi);
    if (this.rawHist.length > 7) this.rawHist.shift();
    var v = rssi;
    if (this.rawHist.length >= 5) {
      var med = median(this.rawHist);
      if (Math.abs(rssi - med) > 7) v = med;
    }
    this.rssi = v;
    this.lastSeen = t;
    this.hist.push({ t: t, v: v });
    if (this.hist.length > 240) this.hist.shift();

    if (this.ema === null) { this.ema = v; this.emaSlow = v; }
    var dt = this._lastT ? Math.max(1, t - this._lastT) : 250;
    this._lastT = t;
    // Fast baseline for detrending (a step change decays in seconds, so
    // someone arriving reads as brief motion, then still). Slow baseline
    // for the presence offset, compared against the frozen calibration
    // baseline so a person standing still is not absorbed into "quiet".
    var tauFast = calibrating ? 3000 : 8000;
    var d = clamp(fin(v - this.ema, 0), -MAX_DETRENDED, MAX_DETRENDED);
    this.ema += (1 - Math.exp(-dt / tauFast)) * d;
    this.emaSlow += (1 - Math.exp(-dt / 35000)) * (v - this.emaSlow);
    if (!isFinite(this.ema)) this.ema = v;
    if (!isFinite(this.emaSlow)) this.emaSlow = v;
    this.detrended.push({ t: t, d: d });
    while (this.detrended.length && t - this.detrended[0].t > 4000) {
      this.detrended.shift();
    }
    // Windowed RMS over the last 3 s.
    var sum = 0, n = 0;
    for (var i = this.detrended.length - 1; i >= 0; i--) {
      if (t - this.detrended[i].t > 3000) break;
      sum += this.detrended[i].d * this.detrended[i].d;
      n++;
    }
    this.energy = n ? Math.min(MAX_LINK_ENERGY, fin(Math.sqrt(sum / n), 0)) : 0;
    return true;
  };

  function RavenDSP() {
    this.links = {};            // bssid -> Link
    this.connectedBssid = null;
    this.state = 'CALIBRATING';
    this.stateSince = 0;
    this.candidate = null;
    this.candidateSince = 0;
    this.sensitivity = 1.0;
    this.calibrating = true;
    this.calibStart = null;
    this.calibSamples = [];
    this.noiseMedian = 0.12;
    this.noiseMad = 0.05;
    this.energy = 0;
    this.coherence = 0;
    this.confidence = 0;
    this.sector = { L: 0, C: 0, R: 0 };
    this.events = [];
    this.lastAnomalyAt = -1e9;
    this.anomalyUntil = 0;
  }

  RavenDSP.prototype.setSensitivity = function (x) {
    this.sensitivity = clamp(fin(x, 1.0), 0.4, 2.5);
  };

  RavenDSP.prototype.startCalibration = function (t) {
    this.calibrating = true;
    this.calibStart = t;
    this.calibSamples = [];
    this.state = 'CALIBRATING';
    this.events.push({ t: t, kind: 'info', msg: 'Calibration started — stay still or step out for 30 s' });
  };

  RavenDSP.prototype._link = function (bssid, ssid, freq, connected) {
    var l = this.links[bssid];
    if (!l) {
      l = new Link(bssid, ssid, freq, connected);
      this.links[bssid] = l;
    }
    if (ssid) l.ssid = ssid;
    if (freq) l.freq = freq;
    if (connected) { l.connected = true; l.bearing = -Math.PI / 2; }
    return l;
  };

  RavenDSP.prototype.addConnected = function (t, ssid, bssid, rssi, freq) {
    if (!bssid || !validRssi(rssi)) return;
    if (this.connectedBssid && this.connectedBssid !== bssid) {
      var old = this.links[this.connectedBssid];
      if (old) old.connected = false;
      this.events.push({ t: t, kind: 'info', msg: 'Connected AP changed to ' + (ssid || bssid) });
    }
    if (!this.connectedBssid) {
      this.events.push({ t: t, kind: 'info', msg: 'Connected to ' + (ssid || bssid) + ' at ' + rssi + ' dBm' });
    }
    this.connectedBssid = bssid;
    this._link(bssid, ssid, freq, true).add(t, rssi, this.calibrating);
  };

  RavenDSP.prototype.addScan = function (t, aps) {
    if (!aps || typeof aps.length !== 'number') return;
    for (var i = 0; i < aps.length; i++) {
      var ap = aps[i];
      if (!ap || !ap.bssid || ap.bssid === this.connectedBssid) continue;
      if (!validRssi(ap.rssi)) continue;   // sentinel readings never enter
      this._link(ap.bssid, ap.ssid, ap.freq, false).add(t, ap.rssi, this.calibrating);
    }
  };

  RavenDSP.prototype.thresholds = function () {
    var med = fin(this.noiseMedian, 0.12);
    var mad = Math.max(0.02, fin(this.noiseMad, 0.05));
    var noise = fin(med + 3 * 1.4826 * mad, 0.35);
    var s = clamp(fin(this.sensitivity, 1.0), 0.4, 2.5);
    return {
      noise: noise,
      still: Math.max(0.14, noise * 1.35) / s,
      motion: Math.max(0.38, noise * 2.2) / s,
      active: Math.max(0.75, noise * 3.6) / s
    };
  };

  RavenDSP.prototype.tick = function (t) {
    if (typeof t !== 'number' || !isFinite(t)) t = Date.now();
    if (this.calibStart === null) this.startCalibration(t);

    // ---- fusion across links -------------------------------------------
    var wSum = 0, eSum = 0, activeLinks = 0, agreeing = 0;
    var sector = { L: 0, C: 0, R: 0 };
    var th = this.thresholds();
    for (var bssid in this.links) {
      var l = this.links[bssid];
      // Age is clamped at 0: a timestamp from the wrong clock (page-load
      // time vs epoch) once made this hugely negative, exp() blew up to
      // Infinity, and Inf/Inf turned every readout into NaN.
      var age = Math.max(0, fin(t - l.lastSeen, 0));
      if (age > 180000) continue;                    // stale: ignore
      if (!l.sampleCount) continue;
      var e = clamp(fin(l.energy, 0), 0, MAX_LINK_ENERGY);
      var w;
      if (l.connected) {
        w = 4.0;
      } else {
        // Neighbor links only count when they have enough recent samples:
        // two scans minutes apart say nothing about motion, however big
        // the level step between them. Weight by freshness AND count.
        if (l.sampleCount < 3 || l.lastGap > GAP_RESET_MS) {
          e = 0;
        }
        w = 0.5 * Math.exp(-age / 90000) * Math.min(1, l.sampleCount / 6);
        e = e * Math.exp(-age / 60000);              // decays between scans
      }
      if (!isFinite(w) || !isFinite(e) || w < 0.02) continue;
      wSum += w;
      eSum += w * e * e;
      activeLinks++;
      if (e > th.still) agreeing++;
      // Sector: energy projected onto L/C/R by pseudo-bearing.
      var x = Math.cos(l.bearing);                   // -1 left .. +1 right
      sector.L += e * clamp(-x, 0, 1);
      sector.R += e * clamp(x, 0, 1);
      sector.C += e * (1 - Math.abs(x));
    }
    this.energy = (wSum > 0 && isFinite(eSum))
      ? Math.min(MAX_LINK_ENERGY, fin(Math.sqrt(eSum / wSum), 0)) : 0;
    // Coherence boost: several links wobbling together is a body, not noise.
    if (activeLinks >= 3 && agreeing >= 2) {
      this.energy = Math.min(MAX_LINK_ENERGY, this.energy * 1.15);
    }
    this.coherence = activeLinks ? fin(agreeing / activeLinks, 0) : 0;
    var sTot = sector.L + sector.C + sector.R;
    this.sector = (sTot > 0 && isFinite(sTot))
      ? { L: fin(sector.L / sTot, 0), C: fin(sector.C / sTot, 1),
          R: fin(sector.R / sTot, 0) }
      : { L: 0, C: 1, R: 0 };

    // ---- calibration -----------------------------------------------------
    var calibProgress = 1;
    if (this.calibrating) {
      calibProgress = clamp(fin((t - this.calibStart) / 30000, 0), 0, 1);
      if (t - this.calibStart > 3000 && isFinite(this.energy)) {
        this.calibSamples.push(this.energy);
      }
      if (calibProgress >= 1 && this.calibSamples.length > 20) {
        this.noiseMedian = fin(median(this.calibSamples), 0.12);
        var devs = this.calibSamples.map(function (v) {
          return Math.abs(v - this.noiseMedian);
        }.bind(this));
        this.noiseMad = Math.max(0.02, fin(median(devs), 0.05));
        for (var b2 in this.links) {
          var lk = this.links[b2];
          if (lk.emaSlow !== null && lk.emaSlow !== undefined) lk.calibBase = lk.emaSlow;
        }
        this.calibrating = false;
        this.state = 'EMPTY';
        this.stateSince = t;
        this.events.push({
          t: t, kind: 'ok',
          msg: 'Calibration done — quiet noise floor ' +
               this.thresholds().noise.toFixed(2) + ' dB RMS'
        });
      }
    }

    // ---- presence offset (someone here but still) ------------------------
    var offset = 0;
    var conn = this.connectedBssid ? this.links[this.connectedBssid] : null;
    if (conn && conn.calibBase !== null && conn.emaSlow !== null && conn.emaSlow !== undefined) {
      offset = clamp(fin(Math.abs(conn.emaSlow - conn.calibBase), 0), 0, 30);
    }
    this.offset = offset;

    // ---- state machine with hysteresis + dwell ---------------------------
    if (!this.calibrating) {
      var E = this.energy;
      var cur = this.state;
      var want;
      if (E >= th.active || (cur === 'ACTIVE' && E >= th.active * 0.7)) want = 'ACTIVE';
      else if (E >= th.motion || ((cur === 'MOTION' || cur === 'ACTIVE') && E >= th.motion * 0.7)) want = 'MOTION';
      else if (E >= th.still || offset >= 1.1 ||
               (cur === 'STILL' && (E >= th.still * 0.7 || offset >= 0.8))) want = 'STILL';
      else want = 'EMPTY';

      if (want !== cur) {
        if (this.candidate !== want) {
          this.candidate = want;
          this.candidateSince = t;
        } else if (t - this.candidateSince >= 1200) {
          this.state = want;
          this.stateSince = t;
          this.candidate = null;
          var sec = this.sector.L > this.sector.C && this.sector.L > this.sector.R ? 'LEFT'
                  : this.sector.R > this.sector.C ? 'RIGHT' : 'CENTER';
          this.events.push({
            t: t,
            kind: want === 'EMPTY' ? 'info' : 'alert',
            msg: want === 'EMPTY' ? 'Room EMPTY'
               : want === 'STILL' ? 'Presence — still'
               : want + ' detected — sector ' + sec
          });
        }
      } else {
        this.candidate = null;
      }

      // ---- anomaly: robust z-score on energy -----------------------------
      var z = fin((E - fin(this.noiseMedian, 0.12)) /
                  (1.4826 * Math.max(0.02, fin(this.noiseMad, 0.05)) + 0.05), 0);
      this.zScore = z;
      if (z > 10 && E > th.motion && t - this.lastAnomalyAt > 10000) {
        this.lastAnomalyAt = t;
        this.anomalyUntil = t + 4000;
        this.events.push({
          t: t, kind: 'anomaly',
          msg: 'Anomaly — sudden change (z=' + z.toFixed(1) + ')'
        });
      }
    }

    // ---- presence confidence ---------------------------------------------
    var ratio = fin(this.energy / Math.max(0.05, th.noise), 0);
    var conf = 1 - Math.exp(-Math.max(0, ratio - 1) / 2.2);
    if (offset >= 1.1) conf = Math.max(conf, 0.55);
    this.confidence = this.calibrating ? 0 : clamp(fin(conf, 0), 0, 0.99);

    var links = [];
    for (var b3 in this.links) {
      var l3 = this.links[b3];
      if (!l3.sampleCount) continue;
      if (Math.max(0, t - l3.lastSeen) > 300000) continue;
      links.push(l3);
    }
    links.sort(function (a, b) {
      if (a.connected !== b.connected) return a.connected ? -1 : 1;
      return (b.rssi || -999) - (a.rssi || -999);
    });

    var events = this.events;
    this.events = [];
    return {
      t: t,
      state: this.calibrating ? 'CALIBRATING' : this.state,
      calibrating: this.calibrating,
      calibProgress: calibProgress,
      energy: fin(this.energy, 0),
      noise: fin(th.noise, 0.35),
      thresholds: th,
      coherence: fin(this.coherence, 0),
      confidence: fin(this.confidence, 0),
      offset: fin(offset, 0),
      sector: this.sector,
      anomaly: t < this.anomalyUntil,
      zScore: fin(this.zScore, 0),
      links: links,
      events: events
    };
  };

  global.RavenDSP = RavenDSP;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { RavenDSP: RavenDSP, validRssi: validRssi };
  }
})(typeof window !== 'undefined' ? window : globalThis);
