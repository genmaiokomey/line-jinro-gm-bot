// src/game/roles.js

// 能力のトリガー・種類は抽象化してある。
// 新しい役職を追加するときは、ここに1ブロック足すイメージ。
// action.type + action.effect を engine が解釈する。

const ROLES = {
  villager: {
    id: 'villager',
    name: '市民',
    alignment: 'village',
    priority: 100, // 処理順のため（拡張用）
    // 市民は夜に能動行動しない
    nightActions: [],
    triggers: {},
  },

  werewolf: {
    id: 'werewolf',
    name: '人狼',
    alignment: 'werewolf',
    priority: 10,
    nightActions: [
      {
        id: 'attack',
        label: '襲撃',
        type: 'TARGET_OTHER_ALIVE',
        effect: 'ATTACK_KILL',
      },
      {
        id: 'idle',
        label: 'なにもしない',
        type: 'NONE',
        effect: 'NONE',
      },
    ],
    triggers: {},
  },

  seer: {
    id: 'seer',
    name: '占い師',
    alignment: 'village',
    priority: 50,
    nightActions: [
      {
        id: 'divine',
        label: '占う',
        type: 'TARGET_OTHER_ALIVE',
        effect: 'CHECK_ALIGNMENT_WOLF',
      },
      {
        id: 'idle',
        label: 'なにもしない',
        type: 'NONE',
        effect: 'NONE',
      },
    ],
    triggers: {},
  },

  medium: {
    id: 'medium',
    name: '霊能者',
    alignment: 'village',
    priority: 60,
    // 霊能者は夜に能動行動しない（ボタン不要）
    nightActions: [],
    triggers: {
      // 実処理は engine 側で「夜に前日処刑者を自動で見る」形で実装
      // ここはメタ情報として残しておく
      onNight: ['REVEAL_LAST_LYNCHED_ROLE_TO_SELF'],
    },
  },

  hunter: {
    id: 'hunter',
    name: '狩人',
    alignment: 'village',
    priority: 40,
    nightActions: [
      {
        id: 'protect',
        label: '護衛',
        type: 'TARGET_OTHER_ALIVE',
        effect: 'SET_PROTECTION',
      },
      {
        id: 'idle',
        label: 'なにもしない',
        type: 'NONE',
        effect: 'NONE',
      },
    ],
    triggers: {},
  },

  madman: {
    id: 'madman',
    name: '狂人',
    alignment: 'werewolfSupport', // 人狼陣営カウントには入るが、人狼判定ではない
    priority: 90,
    // 狂人も能動的な夜行動なし
    nightActions: [],
    triggers: {},
  },
};

const DEFAULT_ROLE_COUNTS = {
  villager: 3,
  werewolf: 1,
  seer: 1,
  medium: 0,
  hunter: 0,
  madman: 0,
};

module.exports = {
  ROLES,
  DEFAULT_ROLE_COUNTS,
};