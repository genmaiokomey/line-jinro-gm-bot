// src/game/game.js
const { ROLES, DEFAULT_ROLE_COUNTS } = require('./roles');

const PHASES = {
  LOBBY: 'lobby',
  DAY: 'day',
  NIGHT: 'night',
  FINISHED: 'finished',
};

class Player {
  constructor(id, displayName) {
    this.id = id;
    this.displayName = displayName;
    this.roleId = null;
    this.alive = true;
  }
}

class Game {
  constructor(groupId) {
    this.groupId = groupId;
    this.phase = PHASES.LOBBY;
    this.day = 0;
    this.players = new Map(); // userId -> Player
    this.roleConfig = { ...DEFAULT_ROLE_COUNTS };
    this.roleAssigned = false;

    // 夜行動 / 昼投票
    this.nightActions = new Map(); // userId -> { actionId, targetId|null }
    this.protectionTonight = new Set(); // userId set
    this.votes = new Map(); // voterId -> targetId|null

    this.lastLynched = null; // { playerId, roleId } or null
    this.winners = null; // 'village' | 'werewolf'

    // 部屋設定（時間はエンジンでは使わず、あくまで設定値）
    this.settings = {
      daySeconds: 300,
      voteSeconds: 120,
      nightSeconds: 120,
      tiePolicy: 'no-lynch', // 'no-lynch' | 'random-lynch'
      seerFirstDayMode: 'random-white', // 'random-white' | 'none'
    };
  }

  // ========== SETTINGS ==========

  setTimePreset(preset) {
    // 本番では UI から preset を変える想定
    if (preset === 'short') {
      this.settings.daySeconds = 60;
      this.settings.voteSeconds = 60;
      this.settings.nightSeconds = 60;
    } else if (preset === 'long') {
      this.settings.daySeconds = 600;
      this.settings.voteSeconds = 300;
      this.settings.nightSeconds = 180;
    } else {
      // normal
      this.settings.daySeconds = 300;
      this.settings.voteSeconds = 120;
      this.settings.nightSeconds = 120;
    }
    this.settings.timePreset = preset;
  }

  setTiePolicy(policy) {
    if (policy === 'random-lynch') {
      this.settings.tiePolicy = 'random-lynch';
    } else {
      this.settings.tiePolicy = 'no-lynch';
    }
  }

  setSeerFirstDayMode(mode) {
    if (mode === 'none') {
      this.settings.seerFirstDayMode = 'none';
    } else {
      this.settings.seerFirstDayMode = 'random-white';
    }
  }

  getSettingsSummary() {
    const lines = [];
    lines.push('【現在の時間・ルール設定】');
    lines.push(
      `昼: ${this.settings.daySeconds}秒 / 投票: ${this.settings.voteSeconds}秒 / 夜: ${this.settings.nightSeconds}秒`
    );
    lines.push(
      `同票時: ${
        this.settings.tiePolicy === 'random-lynch'
          ? 'ランダムで1人処刑'
          : '誰も処刑しない'
      }`
    );
    lines.push(
      `占い師 初日: ${
        this.settings.seerFirstDayMode === 'random-white'
          ? 'ランダム白占いあり'
          : '占いなし'
      }`
    );
    return lines.join('\n');
  }

  // ========== LOBBY & ROOM SETUP ==========

  join(userId, name) {
    if (!this.players.has(userId)) {
      this.players.set(userId, new Player(userId, name));
    }
    return this.players.get(userId);
  }

  leave(userId) {
    const p = this.players.get(userId);
    if (!p) return null;
    this.players.delete(userId);
    return p;
  }

  setRoleCount(roleId, count) {
    if (!ROLES[roleId]) {
      throw new Error(`未知の役職: ${roleId}`);
    }
    if (count < 0) count = 0;
    this.roleConfig[roleId] = count;
  }

  getRoomConfigSummary() {
    const lines = ['【現在の部屋設定】'];
    Object.entries(this.roleConfig)
      .filter(([, c]) => c > 0)
      .forEach(([roleId, count]) => {
        const r = ROLES[roleId];
        lines.push(`${r.name}: ${count}人`);
      });
    const total = Object.values(this.roleConfig).reduce((a, b) => a + b, 0);
    lines.push(`合計: ${total}人想定 / 現在の参加者: ${this.players.size}人`);
    lines.push('');
    lines.push(this.getSettingsSummary());
    return lines.join('\n');
  }

  // ========== GAME START ==========

  canStart() {
    if (this.phase !== PHASES.LOBBY) return false;
    const playerCount = this.players.size;
    if (playerCount < 3) return false;
    const totalRoles = Object.values(this.roleConfig).reduce((a, b) => a + b, 0);
    if (totalRoles !== playerCount) return false;
    return true;
  }

  start() {
    if (!this.canStart()) {
      throw new Error('ゲーム開始条件を満たしていません。');
    }
    // 役職シャッフル
    const roleList = [];
    Object.entries(this.roleConfig).forEach(([roleId, count]) => {
      for (let i = 0; i < count; i++) roleList.push(roleId);
    });
    shuffleArray(roleList);

    const playersArr = Array.from(this.players.values());
    shuffleArray(playersArr);

    playersArr.forEach((p, idx) => {
      p.roleId = roleList[idx];
      p.alive = true;
    });

    this.roleAssigned = true;
    // ★ 1日目の昼から開始
    this.phase = PHASES.DAY;
    this.day = 1;
    this.nightActions.clear();
    this.protectionTonight.clear();
    this.votes.clear();
    this.lastLynched = null;
    this.winners = null;
  }

  // ========== COMMON HELPERS ==========

  getAlivePlayers() {
    return Array.from(this.players.values()).filter((p) => p.alive);
  }

  getPlayer(userId) {
    return this.players.get(userId) || null;
  }

  getRole(player) {
    if (!player || !player.roleId) return null;
    return ROLES[player.roleId];
  }

  getAvailableNightActions(player) {
    const role = this.getRole(player);
    if (!role || !role.nightActions) return [];
    return role.nightActions;
  }

  // ========== NIGHT ==========

  setNightAction(userId, actionId, targetId = null) {
    if (this.phase !== PHASES.NIGHT) {
      throw new Error('夜の行動は夜のフェーズのみ可能です。');
    }
    const player = this.getPlayer(userId);
    if (!player || !player.alive) {
      throw new Error('プレイヤーが存在しないか、すでに死亡しています。');
    }
    const role = this.getRole(player);
    if (!role) throw new Error('役職情報がありません。');

    const action = (role.nightActions || []).find((a) => a.id === actionId);
    if (!action) {
      throw new Error('この役職には指定された夜行動はありません。');
    }

    if (action.type === 'TARGET_OTHER_ALIVE') {
      if (!targetId) throw new Error('対象が指定されていません。');
      const target = this.getPlayer(targetId);
      if (!target || !target.alive || target.id === player.id) {
        throw new Error('対象が不正です。');
      }
    }

    this.nightActions.set(userId, { actionId, targetId });
  }

  isNightComplete() {
    const alive = this.getAlivePlayers();
    for (const p of alive) {
      const role = this.getRole(p);
      if (!role) continue;
      const hasNightAction = (role.nightActions || []).length > 0;
      if (!hasNightAction) continue; // 能動行動なしの役はスキップ
      if (!this.nightActions.has(p.id)) {
        return false;
      }
    }
    return true;
  }

  resolveNight() {
    if (!this.isNightComplete()) {
      throw new Error('まだ全員の夜行動が終わっていません。');
    }

    const aliveBefore = this.getAlivePlayers();
    const messagesToGroup = [];
    const messagesToUsers = {}; // userId -> [msg]

    const attacks = [];
    this.protectionTonight.clear();

    // 1. 行動を効果ごとに処理
    for (const p of aliveBefore) {
      const role = this.getRole(p);
      if (!role) continue;
      const actionInfo = this.nightActions.get(p.id);
      if (!actionInfo) continue;
      const action = (role.nightActions || []).find(
        (a) => a.id === actionInfo.actionId
      );
      if (!action) continue;

      const target = actionInfo.targetId ? this.getPlayer(actionInfo.targetId) : null;
      switch (action.effect) {
        case 'ATTACK_KILL':
          if (target) attacks.push({ attacker: p, target });
          break;
        case 'SET_PROTECTION':
          if (target) this.protectionTonight.add(target.id);
          break;
        case 'CHECK_ALIGNMENT_WOLF': {
          if (!target) break;
          const tRole = this.getRole(target);
          const isWolf = tRole && tRole.id === 'werewolf'; // 狂人は「人狼ではない」
          const txt = `【占い結果】${target.displayName} の役職は ${
            isWolf ? '人狼でした。' : '人狼ではありませんでした。'
          }`;
          pushUser(messagesToUsers, p.id, txt);
          break;
        }
        case 'NONE':
        default:
          break;
      }
    }

    // 2. 襲撃処理（護衛チェック）
    const killedTonight = [];
    for (const atk of attacks) {
      const { target } = atk;
      if (this.protectionTonight.has(target.id)) {
        continue; // 護衛成功
      }
      if (!target.alive) continue;
      target.alive = false;
      killedTonight.push(target);
    }

    if (killedTonight.length === 0) {
      messagesToGroup.push(
        `【${this.day}日目の夜の結果】\n昨夜は死人はいませんでした。`
      );
    } else {
      const names = killedTonight.map((t) => t.displayName).join(' / ');
      messagesToGroup.push(
        `【${this.day}日目の夜の結果】\n${names} が襲撃されて死亡しました。`
      );
    }

    // 3. 霊能結果（処刑された人を夜に見る）
    if (this.lastLynched) {
      const lynchedPlayer = this.getPlayer(this.lastLynched.playerId);
      const lynchedRole = ROLES[this.lastLynched.roleId];
      const lynchedName = lynchedPlayer
        ? lynchedPlayer.displayName
        : '不明なプレイヤー';

      const aliveNow = this.getAlivePlayers();
      for (const p of aliveNow) {
        const role = this.getRole(p);
        if (!role || role.id !== 'medium') continue;

        const isWerewolfRole = lynchedRole && lynchedRole.id === 'werewolf'; // 狂人はNG
        const txt = `【霊能結果】あなたが見た処刑者 ${lynchedName} の役職は ${
          isWerewolfRole ? '人狼でした。' : '人狼ではありませんでした。'
        }`;
        pushUser(messagesToUsers, p.id, txt);
      }
    }

    // 夜のデータリセット
    this.nightActions.clear();
    this.protectionTonight.clear();

    // 勝敗チェック
    const winner = this.checkWinner();
    if (winner) {
      this.phase = PHASES.FINISHED;
      this.winners = winner;
      messagesToGroup.push(this.buildWinnerMessage());
    } else {
      // 夜明け → 日付を +1 して昼へ
      this.day++;
      this.phase = PHASES.DAY;
      this.votes.clear();
    }

    return { messagesToGroup, messagesToUsers, killedTonight };
  }

  // ========== DAY (VOTE) ==========

  setVote(voterId, targetId) {
    if (this.phase !== PHASES.DAY) {
      throw new Error('投票は昼のフェーズのみ可能です。');
    }
    const voter = this.getPlayer(voterId);
    if (!voter || !voter.alive) {
      throw new Error('投票者が存在しないか、すでに死亡しています。');
    }
    const target = this.getPlayer(targetId);
    if (!target || !target.alive) {
      throw new Error('投票先が不正です。');
    }
    this.votes.set(voterId, targetId);
  }

  isVoteComplete() {
    const alive = this.getAlivePlayers();
    const cnt = alive.length;
    let voted = 0;
    for (const p of alive) {
      if (this.votes.has(p.id)) voted++;
    }
    return voted === cnt;
  }

  resolveVote() {
    if (!this.isVoteComplete()) {
      throw new Error('まだ全員の投票が終わっていません。');
    }
    const tally = new Map(); // targetId -> count
    for (const [, targetId] of this.votes.entries()) {
      tally.set(targetId, (tally.get(targetId) || 0) + 1);
    }

    const messagesToGroup = [];
    const messagesToUsers = {};

    let maxCount = -1;
    let candidates = [];
    for (const [targetId, count] of tally.entries()) {
      if (count > maxCount) {
        maxCount = count;
        candidates = [targetId];
      } else if (count === maxCount) {
        candidates.push(targetId);
      }
    }

    let lynched = null;

    if (candidates.length !== 1) {
      // 同票
      if (this.settings.tiePolicy === 'random-lynch') {
        const chosenId =
          candidates[Math.floor(Math.random() * candidates.length)];
        lynched = this.getPlayer(chosenId);
        if (lynched && lynched.alive) {
          lynched.alive = false;
          messagesToGroup.push(
            `【${this.day}日目の投票結果】\n票が割れたため、ランダムで ${lynched.displayName} が処刑されました。`
          );
          this.lastLynched = { playerId: lynched.id, roleId: lynched.roleId };
        } else {
          messagesToGroup.push(
            `【${this.day}日目の投票結果】\n票が割れましたが、有効な処刑対象がいませんでした。`
          );
        }
      } else {
        // 誰も処刑しない
        messagesToGroup.push(
          `【${this.day}日目の投票結果】\n票が割れて処刑者は決まりませんでした。`
        );
        // lastLynched は更新しない
      }
    } else {
      const lynchedId = candidates[0];
      lynched = this.getPlayer(lynchedId);
      if (lynched && lynched.alive) {
        lynched.alive = false;
        messagesToGroup.push(
          `【${this.day}日目の投票結果】\n${lynched.displayName} が処刑により死亡しました。`
        );
        this.lastLynched = { playerId: lynched.id, roleId: lynched.roleId };
      } else {
        messagesToGroup.push(
          `【${this.day}日目の投票結果】\n処刑対象のプレイヤーが見つかりませんでした。`
        );
      }
    }

    // 勝敗判定
    const winner = this.checkWinner();
    if (winner) {
      this.phase = PHASES.FINISHED;
      this.winners = winner;
      messagesToGroup.push(this.buildWinnerMessage());
    } else {
      // 夜へ（同票で誰も処刑されなくても夜には進む）
      this.phase = PHASES.NIGHT;
      this.nightActions.clear();
    }

    return { messagesToGroup, messagesToUsers, lynched };
  }

  // ========== WIN CHECK ==========

  checkWinner() {
    const alive = this.getAlivePlayers();
    const wolves = alive.filter((p) => {
      const r = this.getRole(p);
      return r && r.alignment === 'werewolf';
    });
    const supports = alive.filter((p) => {
      const r = this.getRole(p);
      return r && r.alignment === 'werewolfSupport';
    });

    const wolfSide = wolves.length + supports.length;
    const others = alive.length - wolfSide;

    // 生存中の「人狼」が 0 → 村人陣営の勝利（狂人だけ残ってもダメ）
    if (wolves.length === 0) return 'village';

    // 人狼 + 狂人 >= その他 → 人狼側の勝利
    if (wolfSide >= others) return 'werewolf';

    return null;
  }

  buildWinnerMessage() {
    if (this.winners === 'village') {
      return '【ゲーム終了】\n村人陣営の勝利です！';
    }
    if (this.winners === 'werewolf') {
      return '【ゲーム終了】\n人狼陣営の勝利です！';
    }
    return '【ゲーム終了】';
  }

  // ========== STATUS ==========

  getPublicStatus() {
    const lines = [];
    lines.push(`【ゲーム状況】フェーズ: ${this.phase} / 日数: ${this.day}`);
    const alive = this.getAlivePlayers();
    const dead = Array.from(this.players.values()).filter((p) => !p.alive);
    lines.push(
      `生存者(${alive.length}): ` +
        (alive.length ? alive.map((p) => p.displayName).join(', ') : 'なし')
    );
    lines.push(
      `死亡者(${dead.length}): ` +
        (dead.length ? dead.map((p) => p.displayName).join(', ') : 'なし')
    );
    return lines.join('\n');
  }

  // ========== ROLE DM TEXT ==========

  buildRoleMessage(player) {
    const role = this.getRole(player);
    if (!role) return 'あなたの役職は未設定です。';
    let txt = `あなたの役職は「${role.name}」です。\n`;
    switch (role.id) {
      case 'villager':
        txt += '特別な能力はありません。議論と投票で人狼を見つけましょう。';
        break;
      case 'werewolf':
        txt += '人狼陣営です。夜に1人を襲撃して殺すことができます。';
        break;
      case 'seer':
        txt +=
          '村人陣営です。夜に1人を占い、その役職が人狼かどうかを知ることができます。';
        break;
      case 'medium':
        txt +=
          '村人陣営です。昼に処刑されたプレイヤーの役職が「人狼か・人狼ではないか」を、次の夜に知ることができます。';
        break;
      case 'hunter':
        txt += '村人陣営です。夜に1人を護衛し、人狼の襲撃から守ることができます。';
        break;
      case 'madman':
        txt +=
          '人狼側を勝たせることを目指す狂人です。襲撃はできませんが、カウントは人狼陣営側に入ります。';
        break;
      default:
        txt += '特殊能力は設定されていません。';
    }
    return txt;
  }
}

// ========== Helper ==========

function shuffleArray(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
}

function pushUser(map, userId, text) {
  if (!map[userId]) map[userId] = [];
  map[userId].push(text);
}

module.exports = {
  Game,
  PHASES,
};