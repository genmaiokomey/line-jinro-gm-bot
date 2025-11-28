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

  toggleReady(groupId, userId) {
    const game = this.getOrCreateGame(groupId);
    if (game.phase !== PHASES.LOBBY) {
      return { error: 'ゲーム進行中は準備状態を変更できません。' };
    }
    const p = game.toggleReady(userId);
    if (!p) return { error: '参加していません。' };
    return {
      message: `${p.displayName} は${p.isReady ? '準備OK' : '準備解除'}にしました。`,
      game,
    };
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

  start(groupId) {
    const game = this.getOrCreateGame(groupId);
    try {
      game.start();
    } catch (e) {
      return { error: e.message };
    }

    const privateMessages = [];
    for (const p of game.players.values()) {
      privateMessages.push({
        to: p.id,
        text: game.buildRoleMessage(p),
      });
    }
    const summary = `【ゲーム開始】\n${game.day}日目の夜になりました。\n` + game.getPublicStatus();
    return { game, groupMessage: summary, privateMessages };
  }

  status(groupId) {
    const game = this.getOrCreateGame(groupId);
    return { message: game.getPublicStatus(), game };
  }

  // 夜行動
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
    return { message: '夜の行動を受け付けました。他のプレイヤーの行動完了を待っています。', game };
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
    return { message: '投票を受け付けました。他のプレイヤーの投票を待っています。', game };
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