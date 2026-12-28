import {
  PLAYER_MAX_HP,
  ULT_MAX_CHARGE,
  type DuelRoomState,
  type PlayerState,
} from "@spd/shared";

interface FighterDom {
  name: HTMLElement;
  tag: HTMLElement;
  pips: NodeListOf<Element>;
  hpFill: HTMLElement;
  hpLag: HTMLElement;
  hpText: HTMLElement;
}

export class Hud {
  private readonly hudTop = document.getElementById("hud-top")!;
  private readonly hudBottom = document.getElementById("hud-bottom")!;
  private readonly controlsHint = document.getElementById("controls-hint")!;
  private readonly statusPills = document.getElementById("status-pills")!;

  private readonly overlayJoin = document.getElementById("overlay-join")!;
  private readonly overlayWaiting = document.getElementById("overlay-waiting")!;
  private readonly overlayMatchOver = document.getElementById("overlay-match-over")!;
  private readonly banner = document.getElementById("banner")!;
  private readonly bannerSub = document.getElementById("banner-sub")!;
  private readonly bannerMain = document.getElementById("banner-main")!;

  private readonly roundLabel = document.getElementById("round-label")!;
  private readonly roundTimer = document.getElementById("round-timer")!;
  private readonly roomIdLabel = document.getElementById("room-id-label")!;

  private readonly pillSpeed = document.getElementById("pill-speed")!;
  private readonly pillKick = document.getElementById("pill-kick")!;
  private readonly pillStun = document.getElementById("pill-stun")!;

  private readonly slotPassive = document.getElementById("slot-passive")!;
  private readonly passiveState = document.getElementById("passive-state")!;
  private readonly comboDots = document.querySelectorAll("#combo-dots .dot");
  private readonly cdMelee = document.getElementById("cd-melee")!;
  private readonly slotDash = document.getElementById("slot-dash")!;
  private readonly dashLabel = document.getElementById("dash-label")!;
  private readonly cdDash = document.getElementById("cd-dash")!;
  private readonly cdParcel = document.getElementById("cd-parcel")!;
  private readonly slotUlt = document.getElementById("slot-ult")!;
  private readonly ultBarFill = document.getElementById("ult-bar-fill")!;
  private readonly ultText = document.getElementById("ult-text")!;

  private readonly matchResultTitle = document.getElementById("match-result-title")!;
  private readonly matchScoreline = document.getElementById("match-scoreline")!;
  private readonly matchRematchStatus = document.getElementById("match-rematch-status")!;
  public readonly rematchBtn = document.getElementById("rematch-btn") as HTMLButtonElement;

  public readonly joinBtn = document.getElementById("join-btn") as HTMLButtonElement;
  public readonly nameInput = document.getElementById("player-name-input") as HTMLInputElement;
  public readonly joinError = document.getElementById("join-error")!;
  public readonly serverUrlLabel = document.getElementById("server-url-label")!;

  private readonly p1: FighterDom;
  private readonly p2: FighterDom;

  constructor(serverUrl: string) {
    this.serverUrlLabel.textContent = `Server: ${serverUrl}`;
    this.p1 = {
      name: document.getElementById("p1-name")!,
      tag: document.getElementById("p1-tag")!,
      pips: document.querySelectorAll("#p1-pips .pip"),
      hpFill: document.getElementById("p1-hp-fill")!,
      hpLag: document.getElementById("p1-hp-lag")!,
      hpText: document.getElementById("p1-hp-text")!,
    };
    this.p2 = {
      name: document.getElementById("p2-name")!,
      tag: document.getElementById("p2-tag")!,
      pips: document.querySelectorAll("#p2-pips .pip"),
      hpFill: document.getElementById("p2-hp-fill")!,
      hpLag: document.getElementById("p2-hp-lag")!,
      hpText: document.getElementById("p2-hp-text")!,
    };
  }

  public showJoinError(message: string): void {
    this.joinError.textContent = message;
    this.joinError.classList.remove("hidden");
    this.joinBtn.disabled = false;
    this.joinBtn.textContent = "FIND DUEL";
  }

  public setConnecting(): void {
    this.joinError.classList.add("hidden");
    this.joinBtn.disabled = true;
    this.joinBtn.textContent = "CONNECTING…";
  }

  public showJoinScreen(): void {
    this.overlayJoin.classList.remove("hidden");
    this.overlayWaiting.classList.add("hidden");
    this.overlayMatchOver.classList.add("hidden");
    this.hudTop.classList.add("hidden");
    this.hudBottom.classList.add("hidden");
    this.controlsHint.classList.add("hidden");
    this.statusPills.classList.add("hidden");
    this.banner.classList.add("hidden");
    this.joinBtn.disabled = false;
    this.joinBtn.textContent = "FIND DUEL";
  }

  public update(state: DuelRoomState, localId: string, roomId: string): void {
    this.overlayJoin.classList.add("hidden");

    const phase = state.phase;
    const isWaiting = phase === "waiting";
    const isMatchOver = phase === "match_over";

    this.overlayWaiting.classList.toggle("hidden", !isWaiting);
    this.overlayMatchOver.classList.toggle("hidden", !isMatchOver);
    this.hudTop.classList.toggle("hidden", isWaiting);
    this.hudBottom.classList.toggle("hidden", isWaiting);
    this.controlsHint.classList.toggle("hidden", isWaiting || isMatchOver);
    this.statusPills.classList.toggle("hidden", isWaiting || isMatchOver);

    if (isWaiting) {
      this.roomIdLabel.textContent = `Room: ${roomId}`;
      this.banner.classList.add("hidden");
      return;
    }

    // Map players into P1 (slot 0) and P2 (slot 1)
    let p1Data: PlayerState | undefined;
    let p2Data: PlayerState | undefined;
    let localPlayer: PlayerState | undefined;

    for (const p of state.players.values()) {
      if (p.slot === 0) p1Data = p;
      else p2Data = p;
      if (p.id === localId) localPlayer = p;
    }

    this.updateFighterCard(this.p1, p1Data, localId);
    this.updateFighterCard(this.p2, p2Data, localId);

    this.roundLabel.textContent = `ROUND ${state.roundNumber}`;
    const secs = Math.max(0, Math.ceil(state.roundTimer));
    this.roundTimer.textContent = `${secs}`;
    this.roundTimer.classList.toggle("urgent", secs <= 10 && phase === "playing");

    // Center Banner (Countdown / Round Over)
    if (phase === "countdown") {
      this.banner.classList.remove("hidden");
      this.bannerSub.textContent = `ROUND ${state.roundNumber}`;
      const num = Math.ceil(state.phaseTimer);
      this.bannerMain.textContent = num > 0 ? `${num}` : "GO!";
    } else if (phase === "round_over") {
      this.banner.classList.remove("hidden");
      const winner = state.roundWinnerId ? state.players.get(state.roundWinnerId) : undefined;
      if (state.roundEndReason === "draw") {
        this.bannerSub.textContent = "TIME EXPIRED";
        this.bannerMain.textContent = "DRAW";
      } else {
        this.bannerSub.textContent =
          state.roundEndReason === "ring_out"
            ? "RING OUT!"
            : state.roundEndReason === "timeout"
              ? "TIME OVER"
              : "ROUND COMPLETE";
        this.bannerMain.textContent = winner
          ? winner.id === localId
            ? "ROUND WON"
            : `${winner.name.toUpperCase()} WINS`
          : "ROUND OVER";
      }
    } else {
      this.banner.classList.add("hidden");
    }

    // Match Over overlay
    if (isMatchOver) {
      const won = state.matchWinnerId === localId;
      this.matchResultTitle.textContent = won ? "VICTORY" : "DEFEAT";
      this.matchResultTitle.classList.toggle("win", won);
      this.matchResultTitle.classList.toggle("loss", !won);

      const s1 = p1Data?.roundsWon ?? 0;
      const s2 = p2Data?.roundsWon ?? 0;
      this.matchScoreline.textContent = `${s1} — ${s2}`;

      const readyCount = Array.from(state.players.values()).filter((p) => p.readyRematch).length;
      if (state.players.size < 2) {
        this.matchRematchStatus.textContent = "Opponent left the rooftop.";
        this.rematchBtn.textContent = "FIND NEW DUEL";
        this.rematchBtn.disabled = false;
      } else if (localPlayer?.readyRematch) {
        this.matchRematchStatus.textContent = `Waiting for rival… (${readyCount}/2 ready)`;
        this.rematchBtn.textContent = "READY ✓";
        this.rematchBtn.disabled = true;
      } else {
        this.matchRematchStatus.textContent =
          readyCount > 0 ? "Rival wants a rematch!" : "Ready for another rooftop run?";
        this.rematchBtn.textContent = "REMATCH";
        this.rematchBtn.disabled = false;
      }
    }

    if (localPlayer) {
      this.updateLocalAbilities(localPlayer);
    }
  }

  private updateFighterCard(dom: FighterDom, data: PlayerState | undefined, localId: string): void {
    const name = data?.name ?? "—";
    const hp = Math.max(0, Math.round(data?.hp ?? 0));
    const pct = Math.max(0, Math.min(100, (hp / PLAYER_MAX_HP) * 100));
    const wins = data?.roundsWon ?? 0;

    dom.name.textContent = name;
    dom.tag.classList.toggle("hidden", data?.id !== localId);
    dom.hpFill.style.width = `${pct}%`;
    dom.hpLag.style.width = `${pct}%`;
    dom.hpText.textContent = `${hp}`;
    dom.pips.forEach((pip, idx) => {
      pip.classList.toggle("won", idx < wins);
    });
  }

  private updateLocalAbilities(p: PlayerState): void {
    // Status Pills
    this.pillSpeed.classList.toggle("hidden", p.speedBuffTimer <= 0);
    this.pillKick.classList.toggle("hidden", !(p.wallKickWindow > 0 && p.wallKickCd <= 0));
    this.pillStun.classList.toggle("hidden", p.stunTimer <= 0);

    // Passive: Wall-Kick Reflex
    const kickActive = p.wallKickWindow > 0 && p.wallKickCd <= 0;
    const kickOnCd = p.wallKickCd > 0;
    this.slotPassive.classList.toggle("active", kickActive);
    this.slotPassive.classList.toggle("cooldown", kickOnCd);
    if (kickActive) {
      this.passiveState.textContent = `${p.wallKickWindow.toFixed(1)}s!`;
    } else if (kickOnCd) {
      this.passiveState.textContent = `${p.wallKickCd.toFixed(1)}s`;
    } else {
      this.passiveState.textContent = "READY";
    }

    // LMB: Strap Swing + 3-hit combo dots
    this.updateCooldownOverlay(this.cdMelee, p.meleeCd);
    this.comboDots.forEach((dot, idx) => {
      dot.classList.toggle("active", idx < p.comboCount);
    });

    // Space/Shift: Vault Dash (highlights during Wall-Kick Reflex!)
    this.slotDash.classList.toggle("ready-kick", kickActive);
    this.dashLabel.textContent = kickActive ? "WALL KICK!" : "VAULT DASH";
    this.updateCooldownOverlay(this.cdDash, kickActive ? 0 : p.dashCd);

    // E: Parcel Sling
    this.updateCooldownOverlay(this.cdParcel, p.parcelCd);

    // R: Rush-Hour Shortcut (Ult)
    const ultPct = Math.round(Math.min(100, (p.ultCharge / ULT_MAX_CHARGE) * 100));
    const ultReady = ultPct >= 100;
    this.ultBarFill.style.width = `${ultPct}%`;
    this.ultText.textContent = ultReady ? "READY — [R]" : `${ultPct}%`;
    this.slotUlt.classList.toggle("ready", ultReady);
  }

  private updateCooldownOverlay(el: HTMLElement, remaining: number): void {
    if (remaining > 0.05) {
      el.classList.remove("hidden");
      el.textContent = remaining >= 1 ? remaining.toFixed(1) : remaining.toFixed(2);
    } else {
      el.classList.add("hidden");
    }
  }
}
