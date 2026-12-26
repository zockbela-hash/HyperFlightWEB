// Cockpit-styled Roguelite Level-Up Selection Modal (3 random cards + Skip to save XP).
// Supports Mouse, Touch, Keyboard (1/2/3 + S/Esc), and Steam Deck Gamepad navigation.

import { SLOT_META } from '../core/rogueliteCatalog.js';

export class LevelUpUI {
  constructor({ onPick, onSkip } = {}) {
    this.onPick = onPick;
    this.onSkip = onSkip;

    this.modal = document.getElementById('levelup-modal');
    this.cardsHost = document.getElementById('levelup-cards');
    this.titleEl = document.getElementById('levelup-title');
    this.subEl = document.getElementById('levelup-sub');
    this.skipBtn = document.getElementById('btn-levelup-skip');
    this.isOpen = false;

    this.skipBtn?.addEventListener('click', () => {
      if (this.isOpen && this.onSkip) this.onSkip();
    });

    window.addEventListener('keydown', (e) => {
      if (!this.isOpen) return;
      if (e.code === 'Digit1') this.onPick?.(0);
      else if (e.code === 'Digit2') this.onPick?.(1);
      else if (e.code === 'Digit3') this.onPick?.(2);
    });
  }

  open(rogueState) {
    if (!this.modal || !rogueState?.levelUpOpen) return;
    this.isOpen = true;
    this.modal.classList.remove('hidden');
    this.render(rogueState);
  }

  close() {
    this.isOpen = false;
    this.modal?.classList.add('hidden');
  }

  render(rs) {
    if (!this.cardsHost) return;
    const picks = Math.max(1, rs.pendingPicks || 1);
    const nextReq = rs.getNextThresholdXp();
    if (this.titleEl) {
      this.titleEl.textContent = picks > 1
        ? `LEVEL-UP // ${picks} UPGRADES VERFÜGBAR`
        : `LEVEL-UP // SYSTEM-UPGRADE WÄHLEN`;
    }
    if (this.subEl) {
      this.subEl.textContent = rs.canSkip
        ? `AKTUELLE XP: ${Math.floor(rs.xp)} · NÄCHSTES LEVEL AB ${nextReq} XP · ÜBERSPRINGEN SPART XP FÜR SPÄTER`
        : `AKTUELLE XP: ${Math.floor(rs.xp)} · XP BEREITS EINGESETZT — WÄHLE DEIN UPGRADE`;
    }
    if (this.skipBtn) {
      this.skipBtn.disabled = !rs.canSkip;
      this.skipBtn.classList.toggle('hidden', !rs.canSkip);
    }

    this.cardsHost.innerHTML = '';
    rs.currentChoices.forEach((card, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `lu-card ${card.kind === 'set' ? `lu-set-${card.setColor}` : 'lu-part'}`;

      const slotLabel = card.kind === 'part'
        ? (SLOT_META[card.slot]?.label || card.slot).toUpperCase()
        : `DUPLIKAT-ERSATZ // ${card.subtitle}`;

      let statsHtml = '';
      if (card.kind === 'part') {
        if (card.stats && card.stats.length > 0) {
          statsHtml = card.stats.map((s) => (
            `<span class="lu-stat-pill ${s.color}">${s.color === 'red' ? 'ROT' : 'BLAU'}: ${s.label}</span>`
          )).join('');
        } else {
          statsHtml = '<span class="lu-stat-pill neutral">SPEZIAL-MODUL (KEINE STAT-UPGRADES)</span>';
        }
      } else {
        statsHtml = `<span class="lu-stat-pill ${card.setColor}">+1 ${card.name.toUpperCase()} FÜR DIE WERKSTATT</span>`;
      }

      btn.innerHTML = `
        <div class="lu-card-top">
          <span class="lu-slot-tag">${slotLabel}</span>
          <span class="lu-key-hint">[${idx + 1}]</span>
        </div>
        <div class="lu-icon-wrap">
          <img src="${card.icon}" alt="${card.name}" class="lu-icon" />
        </div>
        <div class="lu-name">${card.name}</div>
        <div class="lu-desc">${card.desc}</div>
        <div class="lu-stats">${statsHtml}</div>
      `;
      btn.addEventListener('click', () => {
        if (this.onPick) this.onPick(idx);
      });
      this.cardsHost.appendChild(btn);
    });
  }
}
