// Pure Roguelite Progression, Level-Up Choices, Skip-Saving & Workshop State Manager.
// Zero DOM / Three.js imports — works in both Singleplayer and VS Multiplayer.

import {
  ALL_PART_IDS,
  BASE_STAT_DEFS,
  PARTS_CATALOG,
  SLOT_ORDER,
  UPGRADE_SETS,
  computeEffectiveStats,
  createEmptyBaseUpgrades,
  createEmptyLoadout,
  createEmptyPartUpgrades,
  getInstalledSecondaries,
} from '../core/rogueliteCatalog.js';

const SET_KEYS = ['red', 'blue', 'green'];

export class RogueliteState {
  constructor() {
    this.reset();
  }

  reset() {
    this.xp = 0;
    this.level = 0;            // Upgrades actually claimed/level index
    this.thresholdIndex = 1;   // Next XP level milestone (1 -> 100, 2 -> 200, 3 -> 300...)
    this.skippedLevels = 0;    // Saved level-ups from skipping (claimed together at next milestone!)
    this.pendingPicks = 0;     // Remaining picks during an open level-up modal
    this.currentChoices = [];  // Array of 3 choice cards while level-up modal is open
    this.levelUpOpen = false;

    this.loadout = createEmptyLoadout();
    this.partUpgrades = createEmptyPartUpgrades();
    this.baseUpgrades = createEmptyBaseUpgrades();
    this.sets = { red: 0, blue: 0, green: 0 };
    this.selectedSecondary = 'none';

    this.stats = computeEffectiveStats(this.loadout, this.partUpgrades, this.baseUpgrades);
  }

  recompute() {
    this.stats = computeEffectiveStats(this.loadout, this.partUpgrades, this.baseUpgrades);
    const validSecs = getInstalledSecondaries(this.loadout);
    if (!validSecs.includes(this.selectedSecondary)) {
      this.selectedSecondary = validSecs.length > 1 ? validSecs[1] : 'none';
    }
    return this.stats;
  }

  /** XP required to trigger the next Level-Up selection modal. */
  getNextThresholdXp() {
    const base = this.thresholdIndex * 100;
    return Math.max(25, Math.round(base * (this.stats.xpCostMult || 1.0)));
  }

  /** Adds collected XP (applies armoured-airvent -80% penalty if active) and opens Level-Up if reached. */
  addXp(rawAmount, { bypassPenalty = false } = {}) {
    const mult = bypassPenalty ? 1.0 : (this.stats.xpGainMult ?? 1.0);
    const gain = Math.max(0.5, rawAmount * mult);
    this.xp += gain;
    const triggered = this.checkLevelUp();
    return { gain, triggered };
  }

  /** Called on each new wave: applies armoured-airvent +30% compound interest on banked XP! */
  onWaveAdvance() {
    if (!this.stats.hasArmouredAirvent || this.xp <= 0) return { interest: 0, triggered: false };
    const interest = Math.round(this.xp * this.stats.waveXpInterest);
    if (interest <= 0) return { interest: 0, triggered: false };
    this.xp += interest;
    const triggered = this.checkLevelUp();
    return { interest, triggered };
  }

  checkLevelUp() {
    if (this.levelUpOpen) return false;
    const req = this.getNextThresholdXp();
    if (this.xp >= req) {
      this.pendingPicks = 1 + this.skippedLevels;
      this.skippedLevels = 0;
      this.levelUpOpen = true;
      this.currentChoices = this.rollChoices();
      return true;
    }
    return false;
  }

  /**
   * Rolls 3 distinct random upgrades.
   * Per spec: each roll picks a random part version; if the player ALREADY has ANY version
   * installed in that slot, that card is replaced by a random Upgrade Set (Red / Blue / Green)!
   */
  rollChoices() {
    const pool = [...ALL_PART_IDS];
    // Fisher-Yates partial shuffle for 3 distinct part IDs
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }

    const pickedSlots = new Set();
    const usedSetColors = new Set();
    const cards = [];
    for (const partId of pool) {
      if (cards.length >= 3) break;
      const part = PARTS_CATALOG[partId];
      if (!part) continue;
      // Avoid offering two different versions of the exact same empty slot in the same 3-card screen
      if (!this.loadout[part.slot] && pickedSlots.has(part.slot)) continue;
      pickedSlots.add(part.slot);

      if (this.loadout[part.slot] !== null) {
        // Player already has a part in this slot (even a different version) -> swap for distinct Upgrade Set!
        const availSets = SET_KEYS.filter((k) => !usedSetColors.has(k));
        const srcSets = availSets.length > 0 ? availSets : SET_KEYS;
        const setKey = srcSets[Math.floor(Math.random() * srcSets.length)];
        usedSetColors.add(setKey);
        const setMeta = UPGRADE_SETS[setKey];
        cards.push({
          kind: 'set',
          setColor: setKey,
          name: setMeta.name,
          subtitle: setMeta.short,
          desc: setMeta.desc,
          icon: setMeta.icon,
          replacedSlot: part.slot,
        });
      } else {
        cards.push({
          kind: 'part',
          partId: part.id,
          slot: part.slot,
          name: part.name,
          subtitle: part.slot,
          desc: part.desc,
          stats: part.stats,
          icon: part.icon,
        });
      }
    }
    return cards;
  }

  /** Whether skipping the current level-up modal is allowed (only before spending the batch milestone XP). */
  get canSkip() {
    return Boolean(this.levelUpOpen && !this._batchXpSpent);
  }

  /** Player selects card 0..2 from the Level-Up modal. */
  chooseCard(index) {
    if (!this.levelUpOpen) return null;
    const card = this.currentChoices[index];
    if (!card) return null;

    let spentXp = 0;
    // Spend the current milestone XP once per level-up claim batch (on first pick of the batch)
    const req = this.getNextThresholdXp();
    if (this.xp >= req && this.pendingPicks > 0) {
      // Only deduct when closing or on the final pick? Deducting once per milestone reached:
      // Actually if player skipped 1 level (XP kept at 100, milestone became 200), reaching 200 spends 200 -> 0 XP
      // and awards 2 picks. Deduct on the FIRST pick of this batch so XP visibly drops immediately!
      if (!this._batchXpSpent) {
        this.xp = Math.max(0, this.xp - req);
        this.thresholdIndex += 1;
        this._batchXpSpent = true;
        spentXp = req;
      }
    }

    if (card.kind === 'part') {
      this.loadout[card.slot] = card.partId;
    } else if (card.kind === 'set') {
      this.sets[card.setColor] = (this.sets[card.setColor] || 0) + 1;
    }

    this.level += 1;
    this.recompute();

    this.pendingPicks -= 1;
    if (this.pendingPicks > 0) {
      this.currentChoices = this.rollChoices();
    } else {
      this.levelUpOpen = false;
      this.currentChoices = [];
      this._batchXpSpent = false;
      // Check if banked XP is STILL high enough for another immediate level-up (e.g. huge boss drop)
      this.checkLevelUp();
    }

    return {
      card,
      spentXp,
      remainingPicks: this.pendingPicks,
      stillOpen: this.levelUpOpen,
      bigTankHeal: this.stats.hasBigTank,
    };
  }

  /**
   * Skips the current Level-Up screen to save XP (keeps all XP in the bank, e.g. for armoured-airvent +30% interest).
   * Player must survive until the NEXT level milestone, where they will receive ALL skipped picks + 1!
   */
  skipLevelUp() {
    if (!this.levelUpOpen || this._batchXpSpent) return false;
    this.skippedLevels += Math.max(1, this.pendingPicks);
    this.pendingPicks = 0;
    this.thresholdIndex += 1;
    // Always advance strictly past banked XP (e.g. after boss drops or dynamic-airvent cost reduction)
    // so a single tiny XP orb cannot immediately re-open the level-up screen!
    while (this.getNextThresholdXp() <= this.xp) {
      this.skippedLevels += 1;
      this.thresholdIndex += 1;
    }
    this.levelUpOpen = false;
    this.currentChoices = [];
    this._batchXpSpent = false;
    return true;
  }

  /** Cycles through installed non-automatic secondary weapons including neutral 'none'. */
  cycleSecondary() {
    const list = getInstalledSecondaries(this.loadout);
    if (list.length <= 1) {
      this.selectedSecondary = 'none';
      return 'none';
    }
    const idx = list.indexOf(this.selectedSecondary);
    this.selectedSecondary = list[(idx + 1) % list.length];
    return this.selectedSecondary;
  }

  /** Applies a Red or Blue Upgrade Set to a specific installed part slot in the Workshop. */
  upgradePartStat(slot, color, { unlimited = false, maxCap = 0 } = {}) {
    if (color !== 'red' && color !== 'blue') return false;
    const partId = this.loadout[slot];
    if (!partId) return false;
    const part = PARTS_CATALOG[partId];
    const statDef = part?.stats.find((s) => s.color === color);
    if (!statDef) return false;

    const curLvl = this.partUpgrades[slot]?.[color] || 0;
    if (maxCap > 0 && curLvl >= maxCap) return false;
    // Also stop if stat already hit its hard physical floor/ceiling (e.g., Stealth 50m or Super-HUD tier 3)
    const curVal = statDef.base + statDef.step * curLvl;
    if (statDef.min !== undefined && statDef.step < 0 && curVal <= statDef.min + 1e-6) return false;
    if (statDef.max !== undefined && statDef.step > 0 && curVal >= statDef.max - 1e-6) return false;

    if (!unlimited) {
      if ((this.sets[color] || 0) <= 0) return false;
      this.sets[color] -= 1;
    }
    this.partUpgrades[slot][color] = curLvl + 1;
    this.recompute();
    return true;
  }

  /** Applies a Green Upgrade Set to a Base Stat in the Workshop. */
  upgradeBaseStat(statKey, { unlimited = false, maxCap = 0 } = {}) {
    const def = BASE_STAT_DEFS.find((d) => d.key === statKey);
    if (!def) return false;
    const curLvl = this.baseUpgrades[statKey] || 0;
    if (maxCap > 0 && curLvl >= maxCap) return false;
    const curVal = def.base + def.step * curLvl;
    if (def.min !== undefined && def.step < 0 && curVal <= def.min + 1e-6) return false;
    if (def.max !== undefined && def.step > 0 && curVal >= def.max - 1e-6) return false;

    if (!unlimited) {
      if ((this.sets.green || 0) <= 0) return false;
      this.sets.green -= 1;
    }
    this.baseUpgrades[statKey] = curLvl + 1;
    this.recompute();
    return true;
  }

  /** Directly sets or removes a part in a slot (used by VS Lobby loadout editor). */
  setSlotPart(slot, partId) {
    if (!SLOT_ORDER.includes(slot)) return false;
    if (partId === null || partId === '') {
      this.loadout[slot] = null;
      this.partUpgrades[slot] = { red: 0, blue: 0 };
      this.recompute();
      return true;
    }
    const part = PARTS_CATALOG[partId];
    if (!part || part.slot !== slot) return false;
    if (this.loadout[slot] !== partId) {
      this.loadout[slot] = partId;
      this.partUpgrades[slot] = { red: 0, blue: 0 };
    }
    this.recompute();
    return true;
  }

  /** Clamps upgrades to a VS host cap if one was configured. */
  clampToCap(maxCap = 0) {
    if (maxCap <= 0) return;
    for (const slot of SLOT_ORDER) {
      this.partUpgrades[slot].red = Math.min(this.partUpgrades[slot].red || 0, maxCap);
      this.partUpgrades[slot].blue = Math.min(this.partUpgrades[slot].blue || 0, maxCap);
    }
    for (const def of BASE_STAT_DEFS) {
      this.baseUpgrades[def.key] = Math.min(this.baseUpgrades[def.key] || 0, maxCap);
    }
    this.recompute();
  }

  serializeLoadoutConfig() {
    return {
      loadout: { ...this.loadout },
      partUpgrades: JSON.parse(JSON.stringify(this.partUpgrades)),
      baseUpgrades: { ...this.baseUpgrades },
    };
  }

  applyLoadoutConfig(cfg, maxCap = 0) {
    if (!cfg) return;
    const nextLoadout = createEmptyLoadout();
    for (const slot of SLOT_ORDER) {
      const pid = cfg.loadout?.[slot];
      if (pid && PARTS_CATALOG[pid]?.slot === slot) {
        nextLoadout[slot] = pid;
      }
    }
    const nextPartUp = createEmptyPartUpgrades();
    for (const slot of SLOT_ORDER) {
      nextPartUp[slot].red = Math.max(0, Math.floor(Number(cfg.partUpgrades?.[slot]?.red) || 0));
      nextPartUp[slot].blue = Math.max(0, Math.floor(Number(cfg.partUpgrades?.[slot]?.blue) || 0));
    }
    const nextBaseUp = createEmptyBaseUpgrades();
    for (const def of BASE_STAT_DEFS) {
      nextBaseUp[def.key] = Math.max(0, Math.floor(Number(cfg.baseUpgrades?.[def.key]) || 0));
    }
    this.loadout = nextLoadout;
    this.partUpgrades = nextPartUp;
    this.baseUpgrades = nextBaseUp;
    if (maxCap > 0) this.clampToCap(maxCap);
    else this.recompute();
  }
}
