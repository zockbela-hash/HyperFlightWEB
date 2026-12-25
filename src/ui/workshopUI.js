// Interactive Blueprint Workshop UI matching the user's Page 2 schematic:
// Central modular Fighter-Jet blueprint with callout columns for all 10 part slots
// (`Stat A -> Stat A+` Red, `Stat B -> Stat B+` Blue) + Right-hand `Base Stat Liste` (Green).
// Works in both Singleplayer (from Pause Menu using collected sets) and VS Lobby (unlimited sets / host cap).

import {
  BASE_STAT_DEFS,
  PARTS_CATALOG,
  SLOT_META,
  evalStatDef,
} from '../core/rogueliteCatalog.js';

const LEFT_SLOTS = ['airvent', 'fuelTank', 'weapons', 'yawRudder', 'pitchRudder'];
const RIGHT_SLOTS = ['nose', 'cockpit', 'body', 'thruster', 'booster'];

export class WorkshopUI {
  constructor({ onUpgrade, onClose } = {}) {
    this.onUpgrade = onUpgrade;
    this.onClose = onClose;

    this.modal = document.getElementById('workshop-modal');
    this.leftCol = document.getElementById('ws-col-left');
    this.rightCol = document.getElementById('ws-col-right');
    this.baseCol = document.getElementById('ws-col-base');
    this.setsBar = document.getElementById('ws-sets-bar');
    this.capBadge = document.getElementById('ws-cap-badge');
    this.blueprintPins = document.getElementById('ws-blueprint-pins');
    this.closeBtn = document.getElementById('btn-workshop-close');

    this.isOpen = false;
    this.activeState = null;
    this.unlimited = false;
    this.maxCap = 0;

    this.closeBtn?.addEventListener('click', () => this.close());
  }

  open(rogueState, { unlimited = false, maxCap = 0 } = {}) {
    if (!this.modal || !rogueState) return;
    this.activeState = rogueState;
    this.unlimited = Boolean(unlimited);
    this.maxCap = Math.max(0, Number(maxCap) || 0);
    this.isOpen = true;
    this.modal.classList.remove('hidden');
    this.render();
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.modal?.classList.add('hidden');
    if (this.onClose) this.onClose();
  }

  render() {
    const rs = this.activeState;
    if (!rs) return;

    // Header Upgrade-Set Counters (Red / Blue / Green)
    if (this.setsBar) {
      const val = (c) => (this.unlimited ? '∞' : String(rs.sets[c] || 0));
      this.setsBar.innerHTML = `
        <div class="ws-set-chip red"><img src="./icons/set_red.png" alt="Rot" /><span>ROT: <b>${val('red')}</b></span></div>
        <div class="ws-set-chip blue"><img src="./icons/set_blue.png" alt="Blau" /><span>BLAU: <b>${val('blue')}</b></span></div>
        <div class="ws-set-chip green"><img src="./icons/set_green.png" alt="Grün" /><span>GRÜN: <b>${val('green')}</b></span></div>
      `;
    }
    if (this.capBadge) {
      this.capBadge.textContent = this.maxCap > 0
        ? `HOST-LIMIT: MAX STUFE ${this.maxCap}`
        : this.unlimited
          ? 'VS-WERKSTATT // UNENDLICH SETS'
          : 'EINZELSPIELER-WERKSTATT';
    }

    // Left & Right 5-slot callout columns (exact Page 2 ordering)
    if (this.leftCol) this.renderSlotColumn(this.leftCol, LEFT_SLOTS, rs);
    if (this.rightCol) this.renderSlotColumn(this.rightCol, RIGHT_SLOTS, rs);

    // Blueprint center pin indicators (lights up slots that have modules installed)
    if (this.blueprintPins) {
      const pins = [
        { slot: 'nose',        x: 50, y: 12 },
        { slot: 'cockpit',     x: 50, y: 26 },
        { slot: 'airvent',     x: 34, y: 36 },
        { slot: 'body',        x: 50, y: 47 },
        { slot: 'fuelTank',    x: 14, y: 50 },
        { slot: 'weapons',     x: 26, y: 53 },
        { slot: 'yawRudder',   x: 38, y: 71 },
        { slot: 'pitchRudder', x: 25, y: 75 },
        { slot: 'thruster',    x: 50, y: 75 },
        { slot: 'booster',     x: 50, y: 90 },
      ];
      this.blueprintPins.innerHTML = pins.map((pin) => {
        const pid = rs.loadout[pin.slot];
        const active = Boolean(pid);
        return `<span class="ws-bp-dot ${active ? 'installed' : ''}" style="left:${pin.x}%;top:${pin.y}%;" title="${SLOT_META[pin.slot].label}: ${pid ? PARTS_CATALOG[pid].name : 'Basis'}"></span>`;
      }).join('');
    }

    // Far-right Base Stat Liste (Green Upgrade Sets)
    if (this.baseCol) {
      this.baseCol.innerHTML = '';
      for (const def of BASE_STAT_DEFS) {
        const lvl = rs.baseUpgrades[def.key] || 0;
        const curVal = evalStatDef(def, lvl);
        const nextVal = evalStatDef(def, lvl + 1);
        const atHardCap = Math.abs(nextVal - curVal) < 1e-6;
        const atHostCap = this.maxCap > 0 && lvl >= this.maxCap;
        const canAfford = this.unlimited || (rs.sets.green || 0) > 0;
        const disabled = atHardCap || atHostCap || !canAfford;

        const row = document.createElement('button');
        row.type = 'button';
        row.className = `ws-stat-btn green ${disabled ? 'disabled' : ''}`;
        row.disabled = disabled;
        row.innerHTML = `
          <div class="ws-stat-name">${def.label} <span class="ws-lvl-tag">LV ${lvl}${this.maxCap > 0 ? '/' + this.maxCap : ''}</span></div>
          <div class="ws-stat-delta">
            <span class="ws-before">${def.format(curVal)}</span>
            <span class="ws-arrow">→</span>
            <span class="ws-after">${atHardCap ? 'MAX' : def.format(nextVal)}</span>
          </div>
        `;
        row.addEventListener('click', () => {
          if (rs.upgradeBaseStat(def.key, { unlimited: this.unlimited, maxCap: this.maxCap })) {
            this.render();
            this.onUpgrade?.({ kind: 'base', key: def.key });
          }
        });
        this.baseCol.appendChild(row);
      }
    }
  }

  renderSlotColumn(container, slots, rs) {
    container.innerHTML = '';
    for (const slot of slots) {
      const partId = rs.loadout[slot];
      const part = partId ? PARTS_CATALOG[partId] : null;
      const card = document.createElement('div');
      card.className = `ws-slot-card ${part ? 'equipped' : 'empty'}`;

      const header = document.createElement('div');
      header.className = 'ws-slot-head';
      header.innerHTML = `
        <div class="ws-slot-icon-box">
          ${part ? `<img src="${part.icon}" alt="${part.name}" />` : '<span class="ws-empty-icon">—</span>'}
        </div>
        <div class="ws-slot-meta">
          <div class="ws-slot-label">${SLOT_META[slot].label}</div>
          <div class="ws-slot-partname">${part ? part.name : 'Basis-Bauteil'}</div>
        </div>
      `;
      card.appendChild(header);

      const statsWrap = document.createElement('div');
      statsWrap.className = 'ws-slot-stats';

      if (!part) {
        statsWrap.innerHTML = '<div class="ws-no-stats">Kein Roguelite-Modul verbaut</div>';
      } else if (!part.stats || part.stats.length === 0) {
        statsWrap.innerHTML = '<div class="ws-no-stats">Spezial-Effekt (keine Stat-Upgrades)</div>';
      } else {
        for (const def of part.stats) {
          const lvl = rs.partUpgrades[slot]?.[def.color] || 0;
          const curVal = evalStatDef(def, lvl);
          const nextVal = evalStatDef(def, lvl + 1);
          const atHardCap = Math.abs(nextVal - curVal) < 1e-6;
          const atHostCap = this.maxCap > 0 && lvl >= this.maxCap;
          const canAfford = this.unlimited || (rs.sets[def.color] || 0) > 0;
          const disabled = atHardCap || atHostCap || !canAfford;

          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = `ws-stat-btn ${def.color} ${disabled ? 'disabled' : ''}`;
          btn.disabled = disabled;
          btn.innerHTML = `
            <div class="ws-stat-name">${def.label} <span class="ws-lvl-tag">LV ${lvl}${this.maxCap > 0 ? '/' + this.maxCap : ''}</span></div>
            <div class="ws-stat-delta">
              <span class="ws-before">${def.format(curVal)}</span>
              <span class="ws-arrow">→</span>
              <span class="ws-after">${atHardCap ? 'MAX' : def.format(nextVal)}</span>
            </div>
          `;
          btn.addEventListener('click', () => {
            if (rs.upgradePartStat(slot, def.color, { unlimited: this.unlimited, maxCap: this.maxCap })) {
              this.render();
              this.onUpgrade?.({ kind: 'part', slot, color: def.color });
            }
          });
          statsWrap.appendChild(btn);
        }
      }

      card.appendChild(statsWrap);
      container.appendChild(card);
    }
  }
}
