// src/game/roles.js

// 能力のトリガー・種類は抽象化してある。
// 新しい役職を追加するときは、ここに1ブロック足すイメージ。
// action.type + action.effect を engine が解釈する。

const ROLES = {
  villager: {
    id: 'villager',
    name: '市民',
    alignment: 'village',
    priority: 100, // 処理順のため
    nightActions: [
      {
        id: 'idle',
        label: 'なにもしない',
        type: 'NONE',        // 対象なし
        effect: 'NONE',      // 何もしない
      },
    ],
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
    nightActions: [
      {
        id: 'idle',
        label: 'なにもしない',
        type: 'NONE',
        effect: 'NONE',
      },
    ],
    triggers: {
      // 昼の処刑結果のあとに発動
      onLynchResolved: ['REVEAL_LYNCHED_ALIGNMENT_TO_SELF'],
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
    alignment: 'werewolfSupport',
    priority: 90,
    nightActions: [
      {
        id: 'idle',
        label: 'なにもしない',
        type: 'NONE',
        effect: 'NONE',
      },
    ],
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