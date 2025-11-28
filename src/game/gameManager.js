// src/game/gameManager.js
const { Game, PHASES } = require('./game');
const { ROLES } = require('./roles');

class GameManager {
  constructor() {
    this.games = new Map(); // groupId -> Game
  }

  getOrCreateGame(groupId) {
    if (!this.games.has(groupId)) {
      this.games.set(groupId, new Game(groupId));
    }
    return this.games.get(groupId);
  }

  resetGame(groupId) {
    this.games.delete(groupId);
  }

  // ========== SETTINGS ==========

  setTimePreset(groupId, preset) {
    const game = this.getOrCreateGame(groupId);
    game.setTimePreset(preset);
    return { message: game.getSettingsSummary(), game };
  }

  setTiePolicy(groupId, policy) {
    const game = this.getOrCreateGame(groupId);
    game.setTiePolicy(policy);
    return { message: game.getSettingsSummary(), game };
  }

  setSeerFirstDayMode(groupId, mode) {
    const game = this.getOrCreateGame(groupId);
    game.setSeerFirstDayMode(mode);
    return { message: game.getSettingsSummary(), game };
  }

  // ========== LOBBY 操作 ==========

  join(groupId, userId, displayName) {
    const game = this.getOrCreateGame(groupId);
    if (game.phase !== PHASES.LOBBY) {
      return { error: 'ゲーム進行中は新規参加できません。' };
    }
    const p = game.join(userId, displayName);
    return { message: `${p.displayName} が参加しました。`, game };
  }

  leave(groupId, userId) {
    const game = this.getOrCreateGame(groupId);
    if (game.phase !== PHASES.LOBBY) {
      return { error: 'ゲーム進行中は退出できません。' };
    }
    const p = game.leave(userId);
    if (!p) return { error: '参加していません。' };
    return { message: `${p.displayName} が退出しました。`, game };
  }

  setRoleCount(groupId, roleId, count) {
    const game = this.getOrCreateGame(groupId);
    try {
      game.setRoleCount(roleId, count);
    } catch (e) {
      return { error: e.message };
    }
    return { message: game.getRoomConfigSummary(), game };
  }

  // ========== GAME START ==========

  start(groupId) {
    const game = this.getOrCreateGame(groupId);
    try {
      game.start();
    } catch (e) {
      return { error: e.message };
    }

    const playersArr = Array.from(game.players.values());
    const privateMessages = [];

    // 人狼一覧
    const wolves = playersArr.filter(
      (p) => game.getRole(p)?.id === 'werewolf'
    );

    // 各プレイヤーに役職DM（人狼には仲間も）
    for (const p of playersArr) {
      const baseText = game.buildRoleMessage(p);

      const role = game.getRole(p);
      let extra = '';
      if (role && role.id === 'werewolf') {
        const others = wolves.filter((w) => w.id !== p.id);
        if (others.length > 0) {
          extra +=
            '\n\n【人狼仲間】\n' +
            others.map((w) => w.displayName).join(', ');
        }
      }

      privateMessages.push({
        to: p.id,
        text: baseText + extra,
      });
    }

    // 占い師 初日ランダム白占い
    if (game.settings.seerFirstDayMode === 'random-white') {
      const seers = playersArr.filter(
        (p) => game.getRole(p)?.id === 'seer'
      );
      const nonWolves = playersArr.filter((p) => {
        const r = game.getRole(p);
        return r && r.id !== 'werewolf';
      });

      for (const seer of seers) {
        if (!nonWolves.length) break;
        const target =
          nonWolves[Math.floor(Math.random() * nonWolves.length)];
        const msg =
          `【初日の占い結果】\n` +
          `${target.displayName} の役職は人狼ではありませんでした。`;
        privateMessages.push({ to: seer.id, text: msg });
      }
    }

    const summary =
      `【ゲーム開始】\n${game.day}日目の昼になりました。\n` +
      game.getPublicStatus();

    return { game, groupMessage: summary, privateMessages };
  }

  status(groupId) {
    const game = this.getOrCreateGame(groupId);
    return { message: game.getPublicStatus(), game };
  }

  // ========== 夜行動 / 投票 ==========

  setNightAction(groupId, userId, actionId, targetId) {
    const game = this.getOrCreateGame(groupId);
    try {
      game.setNightAction(userId, actionId, targetId);
    } catch (e) {
      return { error: e.message };
    }

    if (game.isNightComplete()) {
      const result = game.resolveNight();
      return { ...result, finished: game.phase === PHASES.FINISHED, game };
    }
    return {
      message: '夜の行動を受け付けました。他のプレイヤーの行動完了を待っています。',
      game,
    };
  }

  setVote(groupId, voterId, targetId) {
    const game = this.getOrCreateGame(groupId);
    try {
      game.setVote(voterId, targetId);
    } catch (e) {
      return { error: e.message };
    }

    if (game.isVoteComplete()) {
      const result = game.resolveVote();
      return { ...result, finished: game.phase === PHASES.FINISHED, game };
    }
    return {
      message: '投票を受け付けました。他のプレイヤーの投票を待っています。',
      game,
    };
  }

  // 夜の行動一覧を返す（UI用）
  getNightActionOptions(groupId, userId) {
    const game = this.getOrCreateGame(groupId);
    const player = game.getPlayer(userId);
    if (!player) return { error: 'ゲームに参加していません。' };
    if (!player.alive) return { error: 'すでに死亡しています。観戦のみ可能です。' };
    if (game.phase !== PHASES.NIGHT) {
      return { error: '夜のフェーズではありません。' };
    }

    const actions = game.getAvailableNightActions(player);
    const alive = game.getAlivePlayers();
    return { actions, player, alive };
  }

  getVoteOptions(groupId, userId) {
    const game = this.getOrCreateGame(groupId);
    const player = game.getPlayer(userId);
    if (!player) return { error: 'ゲームに参加していません。' };
    if (!player.alive) return { error: 'すでに死亡しています。' };
    if (game.phase !== PHASES.DAY) {
      return { error: '昼のフェーズではありません。' };
    }
    const alive = game.getAlivePlayers();
    return { alive, player };
  }

  getRoleDm(groupId, userId) {
    const game = this.getOrCreateGame(groupId);
    const player = game.getPlayer(userId);
    if (!player) return { error: 'ゲームに参加していません。' };
    if (!player.roleId) return { error: 'まだゲームが開始されていません。' };
    return { message: game.buildRoleMessage(player) };
  }
}

module.exports = {
  GameManager,
  ROLES,
  PHASES,
};