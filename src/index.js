// src/index.js
require('dotenv').config();

const express = require('express');
const line = require('@line/bot-sdk');
const { GameManager, ROLES, PHASES } = require('./game/gameManager');

const config = {
  channelSecret: process.env.CHANNEL_SECRET,
  channelAccessToken: process.env.CHANNEL_ACCESS_TOKEN,
};

const client = new line.Client(config);
const app = express();
const gameManager = new GameManager();

// グループごとのタイマー管理
const groupTimers = new Map(); // groupId -> { day, vote, night }

function getTimers(groupId) {
  if (!groupTimers.has(groupId)) {
    groupTimers.set(groupId, { day: null, vote: null, night: null });
  }
  return groupTimers.get(groupId);
}

function clearAllTimers(groupId) {
  const t = getTimers(groupId);
  if (t.day) clearTimeout(t.day);
  if (t.vote) clearTimeout(t.vote);
  if (t.night) clearTimeout(t.night);
  t.day = t.vote = t.night = null;
}

// ========== Webhook ==========

app.post('/webhook', line.middleware(config), (req, res) => {
  Promise.all(req.body.events.map(handleEvent))
    .then(() => res.status(200).end())
    .catch((err) => {
      console.error('Webhook error:', err);
      res.status(500).end();
    });
});

// ========== Event Router ==========

async function handleEvent(event) {
  try {
    if (event.type === 'join' && event.source.type === 'group') {
      const groupId = event.source.groupId;
      await client.pushMessage(groupId, {
        type: 'text',
        text:
          '人狼GMです。このグループでゲーム進行をします。\n' +
          'ゲームを始めるには「!start」と発言してください。',
      });
      return;
    }

    if (event.type === 'postback') {
      return handlePostback(event);
    }

    if (event.type === 'message' && event.message.type === 'text') {
      return handleText(event);
    }

    return null;
  } catch (e) {
    console.error('handleEvent error:', e);
    return null;
  }
}

// ========== メインメニュー（ロビー用） ==========

function buildMainMenuQuickReply() {
  return {
    items: [
      {
        type: 'action',
        action: { type: 'postback', label: '参加', data: 'gm=join' },
      },
      {
        type: 'action',
        action: { type: 'postback', label: '参加者一覧', data: 'gm=players' },
      },
      {
        type: 'action',
        action: { type: 'postback', label: '部屋設定', data: 'gm=roomMenu' },
      },
      {
        type: 'action',
        action: { type: 'postback', label: 'ゲーム開始', data: 'gm=start' },
      },
      {
        type: 'action',
        action: {
          type: 'postback',
          label: 'デバッグプレイ',
          data: 'gm=debugPlay',
        },
      },
      {
        type: 'action',
        action: {
          type: 'postback',
          label: 'ゲームをリセット',
          data: 'gm=reset',
        },
      },
    ],
  };
}

function replyWithMainMenu(replyToken, text) {
  return client.replyMessage(replyToken, {
    type: 'text',
    text,
    quickReply: buildMainMenuQuickReply(),
  });
}

async function sendMainMenu(groupId, text = '操作を選択してください。') {
  return client.pushMessage(groupId, {
    type: 'text',
    text,
    quickReply: buildMainMenuQuickReply(),
  });
}

// ========== Text Handler ==========

async function handleText(event) {
  const { replyToken, source, message } = event;
  const text = (message.text || '').trim();

  if (source.type === 'group') {
    const groupId = source.groupId;

    if (text === '!start') {
      return sendMainMenu(
        groupId,
        'ゲームロビーを開始します。\n参加したい人は「参加」を押してください。'
      );
    }

    if (text === 'メニュー' || text.toLowerCase() === 'menu') {
      return sendMainMenu(groupId, 'メニューを表示します。');
    }

    // それ以外は会話として無視
    return null;
  }

  if (source.type === 'user') {
    return replyText(
      replyToken,
      'このBotはグループで人狼ゲームを進行します。\n' +
        'グループにBotを招待して、「!start」と発言してください。'
    );
  }

  return null;
}

// ========== Postback Handler ==========

async function handlePostback(event) {
  const { replyToken, source, postback } = event;
  const data = parseQuery(postback.data || '');
  const gm = data.gm;
  if (!gm) return null;

  const groupGm = new Set([
    'join',
    'leave',
    'players',
    'roomMenu',
    'roomPickRole',
    'roomSet',
    'roomTimeMenu',
    'roomTimeSet',
    'roomTieMenu',
    'roomTieSet',
    'roomSeerFirstMenu',
    'roomSeerFirstSet',
    'start',
    'reset',
    'debugPlay',
  ]);

  const dmGm = new Set(['nightSelect', 'voteSelect', 'roleMe']);

  // グループで扱う操作
  if (groupGm.has(gm)) {
    if (source.type !== 'group') {
      return replyText(
        replyToken,
        'この操作はグループでのみ有効です。（ロビー・部屋設定など）'
      );
    }
    const groupId = source.groupId;

    switch (gm) {
      case 'join':
        return handleJoin(groupId, source.userId, replyToken);
      case 'leave':
        return handleLeave(groupId, source.userId, replyToken);
      case 'players':
        return handlePlayers(groupId, replyToken);
      case 'roomMenu':
        return handleRoomMenu(groupId, replyToken);
      case 'roomPickRole':
        return handleRoomPickRole(groupId, data, replyToken);
      case 'roomSet':
        return handleRoomSet(groupId, data, replyToken);
      case 'roomTimeMenu':
        return handleRoomTimeMenu(groupId, replyToken);
      case 'roomTimeSet':
        return handleRoomTimeSet(groupId, data, replyToken);
      case 'roomTieMenu':
        return handleRoomTieMenu(groupId, replyToken);
      case 'roomTieSet':
        return handleRoomTieSet(groupId, data, replyToken);
      case 'roomSeerFirstMenu':
        return handleRoomSeerFirstMenu(groupId, replyToken);
      case 'roomSeerFirstSet':
        return handleRoomSeerFirstSet(groupId, data, replyToken);
      case 'start':
        return handleStart(groupId, replyToken);
      case 'reset':
        gameManager.resetGame(groupId);
        clearAllTimers(groupId);
        return replyWithMainMenu(
          replyToken,
          'ゲーム状態をリセットしました。再度参加から始めてください。'
        );
      case 'debugPlay':
        return replyWithMainMenu(
          replyToken,
          'デバッグプレイ（CPU埋め & 全情報表示）はPC上のコンソール実行で行えます。\n' +
            'npm run debug を利用してください。'
        );
      default:
        return replyWithMainMenu(replyToken, '不明な操作です。');
    }
  }

  // DM で扱う操作
  if (dmGm.has(gm)) {
    if (source.type !== 'user') {
      return replyText(
        replyToken,
        '夜の行動・投票・役職確認はBotとの個人チャットから行ってください。'
      );
    }
    const userId = source.userId;
    const groupId = data.groupId;
    if (!groupId) {
      return replyText(
        replyToken,
        '内部エラー: groupId が特定できませんでした。'
      );
    }

    switch (gm) {
      case 'roleMe':
        return handleRoleMeDm(groupId, userId, replyToken);
      case 'nightSelect':
        return handleNightSelectDm(groupId, userId, data, replyToken);
      case 'voteSelect':
        return handleVoteSelectDm(groupId, userId, data, replyToken);
      default:
        return replyText(replyToken, '不明な操作です。');
    }
  }

  return replyText(replyToken, '不明な操作です。');
}

// ========== Game操作（ロビー & 部屋設定） ==========

async function handleJoin(groupId, userId, replyToken) {
  const profile = await client.getGroupMemberProfile(groupId, userId);
  const { message, error } = gameManager.join(
    groupId,
    userId,
    profile.displayName
  );
  if (error) return replyWithMainMenu(replyToken, error);
  return replyWithMainMenu(replyToken, message);
}

async function handleLeave(groupId, userId, replyToken) {
  const { message, error } = gameManager.leave(groupId, userId);
  if (error) return replyWithMainMenu(replyToken, error);
  return replyWithMainMenu(replyToken, message);
}

// 参加者一覧
async function handlePlayers(groupId, replyToken) {
  const { message } = gameManager.status(groupId);
  return replyWithMainMenu(
    replyToken,
    '【現在の参加者・状況】\n' + message
  );
}

// 部屋設定メニュー
async function handleRoomMenu(groupId, replyToken) {
  const game = gameManager.getOrCreateGame(groupId);
  const summary = game.getRoomConfigSummary();

  const items = [];

  // 役職人数設定
  for (const [roleId, roleDef] of Object.entries(ROLES)) {
    items.push({
      type: 'action',
      action: {
        type: 'postback',
        label: roleDef.name,
        data: buildQuery({ gm: 'roomPickRole', role: roleId }),
      },
    });
  }

  // 時間設定
  items.push({
    type: 'action',
    action: {
      type: 'postback',
      label: '時間設定',
      data: 'gm=roomTimeMenu',
    },
  });

  // 同票設定
  items.push({
    type: 'action',
    action: {
      type: 'postback',
      label: '同票時の設定',
      data: 'gm=roomTieMenu',
    },
  });

  // 占い師初日設定
  items.push({
    type: 'action',
    action: {
      type: 'postback',
      label: '占い師初日設定',
      data: 'gm=roomSeerFirstMenu',
    },
  });

  return client.replyMessage(replyToken, {
    type: 'text',
    text:
      '【部屋設定】\n' +
      summary +
      '\n\n人数を変更したい役職、または各種設定を選んでください。',
    quickReply: { items },
  });
}

// 役職人数選択
async function handleRoomPickRole(groupId, data, replyToken) {
  const roleId = data.role;
  const roleDef = ROLES[roleId];
  if (!roleDef) {
    return replyWithMainMenu(replyToken, '不明な役職です。');
  }

  const maxCount = 5;
  const items = [];
  for (let n = 0; n <= maxCount; n++) {
    items.push({
      type: 'action',
      action: {
        type: 'postback',
        label: `${n}人`,
        data: buildQuery({ gm: 'roomSet', role: roleId, count: String(n) }),
      },
    });
  }

  return client.replyMessage(replyToken, {
    type: 'text',
    text: `【部屋設定】\n${roleDef.name} の人数を選んでください。`,
    quickReply: { items },
  });
}

async function handleRoomSet(groupId, data, replyToken) {
  const roleId = data.role;
  const count = parseInt(data.count || '0', 10);
  if (!ROLES[roleId]) {
    return replyWithMainMenu(replyToken, '不明な役職です。');
  }
  const { message, error } = gameManager.setRoleCount(groupId, roleId, count);
  if (error) return replyWithMainMenu(replyToken, error);
  return replyWithMainMenu(replyToken, message);
}

// 時間設定
async function handleRoomTimeMenu(groupId, replyToken) {
  const items = [
    {
      type: 'action',
      action: {
        type: 'postback',
        label: '短め(昼60/投60/夜60)',
        data: buildQuery({ gm: 'roomTimeSet', preset: 'short' }),
      },
    },
    {
      type: 'action',
      action: {
        type: 'postback',
        label: '普通(昼300/投120/夜120)',
        data: buildQuery({ gm: 'roomTimeSet', preset: 'normal' }),
      },
    },
    {
      type: 'action',
      action: {
        type: 'postback',
        label: '長め(昼600/投300/夜180)',
        data: buildQuery({ gm: 'roomTimeSet', preset: 'long' }),
      },
    },
  ];

  return client.replyMessage(replyToken, {
    type: 'text',
    text:
      '【時間設定】\n昼・投票・夜の制限時間のプリセットを選んでください。',
    quickReply: { items },
  });
}

async function handleRoomTimeSet(groupId, data, replyToken) {
  const preset = data.preset;
  const { message, error } = gameManager.setTimePreset(groupId, preset);
  if (error) return replyWithMainMenu(replyToken, error);
  return replyWithMainMenu(replyToken, message);
}

// 同票設定
async function handleRoomTieMenu(groupId, replyToken) {
  const items = [
    {
      type: 'action',
      action: {
        type: 'postback',
        label: '誰も処刑しない',
        data: buildQuery({ gm: 'roomTieSet', mode: 'no-lynch' }),
      },
    },
    {
      type: 'action',
      action: {
        type: 'postback',
        label: 'ランダムで1人処刑',
        data: buildQuery({ gm: 'roomTieSet', mode: 'random-lynch' }),
      },
    },
  ];

  return client.replyMessage(replyToken, {
    type: 'text',
    text: '【同票時の設定】\n同票になった場合の挙動を選んでください。',
    quickReply: { items },
  });
}

async function handleRoomTieSet(groupId, data, replyToken) {
  const mode = data.mode;
  const { message, error } = gameManager.setTiePolicy(groupId, mode);
  if (error) return replyWithMainMenu(replyToken, error);
  return replyWithMainMenu(replyToken, message);
}

// 占い師初日設定
async function handleRoomSeerFirstMenu(groupId, replyToken) {
  const items = [
    {
      type: 'action',
      action: {
        type: 'postback',
        label: '初日ランダム白占い',
        data: buildQuery({
          gm: 'roomSeerFirstSet',
          mode: 'random-white',
        }),
      },
    },
    {
      type: 'action',
      action: {
        type: 'postback',
        label: '初日占いなし',
        data: buildQuery({ gm: 'roomSeerFirstSet', mode: 'none' }),
      },
    },
  ];

  return client.replyMessage(replyToken, {
    type: 'text',
    text: '【占い師の初日設定】\n初日の扱いを選んでください。',
    quickReply: { items },
  });
}

async function handleRoomSeerFirstSet(groupId, data, replyToken) {
  const mode = data.mode;
  const { message, error } = gameManager.setSeerFirstDayMode(groupId, mode);
  if (error) return replyWithMainMenu(replyToken, error);
  return replyWithMainMenu(replyToken, message);
}

// ========== ゲーム開始 & フェーズ進行 ==========

async function handleStart(groupId, replyToken) {
  const result = gameManager.start(groupId);
  if (result.error) {
    return replyWithMainMenu(replyToken, result.error);
  }

  const { game } = result;

  // 役職DM＋人狼の仲間一覧＋初日白占い結果
  for (const pm of result.privateMessages) {
    let text = pm.text;
    const player = game.getPlayer(pm.to);
    if (player) {
      const role = game.getRole(player);
      if (role && role.id === 'werewolf') {
        const wolves = Array.from(game.players.values()).filter(
          (p) => p.roleId === 'werewolf'
        );
        const others = wolves.filter((w) => w.id !== player.id);
        if (others.length > 0) {
          text +=
            '\n\n他の人狼は: ' +
            others.map((w) => w.displayName).join(', ') +
            ' です。';
        } else {
          text += '\n\n今回の人狼はあなた1人です。';
        }
      }
    }
    await safePush(pm.to, { type: 'text', text });
  }

  // グループ：ゲーム開始＋1日目昼へ
  await client.replyMessage(replyToken, {
    type: 'text',
    text: result.groupMessage,
  });

  // 1日目 昼フェーズ開始（議論 → 投票へ）
  await startDayPhase(groupId, game);
}

async function startDayPhase(groupId, game) {
  const timers = getTimers(groupId);
  if (timers.day) clearTimeout(timers.day);

  await safePush(groupId, {
    type: 'text',
    text:
      `【${game.day}日目の昼】\n` +
      `議論時間を開始します。（制限時間: ${game.settings.dayTimeSec}秒）\n` +
      '時間終了後、自動的に投票フェーズに移行します。',
  });

  timers.day = setTimeout(
    () => onDayTimeout(groupId),
    game.settings.dayTimeSec * 1000
  );
}

async function startVotePhase(groupId, game) {
  const timers = getTimers(groupId);
  if (timers.vote) clearTimeout(timers.vote);

  await safePush(groupId, {
    type: 'text',
    text:
      `【${game.day}日目の投票フェーズ】\n` +
      `投票時間は ${game.settings.voteTimeSec}秒 です。\n` +
      '各自、Botとの個人チャットから投票してください。',
  });

  const alive = game.getAlivePlayers();
  for (const voter of alive) {
    const candidates = alive.filter((p) => p.id !== voter.id);
    if (!candidates.length) continue;

    const items = candidates.map((p) => ({
      type: 'action',
      action: {
        type: 'postback',
        label: p.displayName,
        data: buildQuery({
          gm: 'voteSelect',
          groupId,
          targetId: p.id,
        }),
      },
    }));

    const text =
      `【${game.day}日目の投票】\n` +
      `${voter.displayName} さんが処刑したい相手を選んでください。`;

    await safePush(voter.id, {
      type: 'text',
      text,
      quickReply: { items },
    });
  }

  timers.vote = setTimeout(
    () => onVoteTimeout(groupId),
    game.settings.voteTimeSec * 1000
  );
}

async function startNightPhase(groupId, game) {
  const timers = getTimers(groupId);
  if (timers.night) clearTimeout(timers.night);

  await safePush(groupId, {
    type: 'text',
    text:
      `【${game.day}日目の夜】\n` +
      `夜の行動時間を開始します。（制限時間: ${game.settings.nightTimeSec}秒）\n` +
      '夜の行動が必要な役職の人は、Botとの個人チャットから行動を選択してください。',
  });

  for (const p of game.getAlivePlayers()) {
    const { actions, alive, error } = gameManager.getNightActionOptions(
      groupId,
      p.id
    );
    if (error) {
      // 行動不要な役職は actions.length === 0 なので DM を送らない
      continue;
    }
    if (!actions || actions.length === 0) {
      continue; // 行動なし → DM すら送らない
    }

    const items = [];

    for (const act of actions) {
      if (act.type === 'NONE') {
        items.push({
          type: 'action',
          action: {
            type: 'postback',
            label: act.label,
            data: buildQuery({
              gm: 'nightSelect',
              groupId,
              actionId: act.id,
            }),
          },
        });
      } else if (act.type === 'TARGET_OTHER_ALIVE') {
        for (const t of alive) {
          if (t.id === p.id) continue;
          items.push({
            type: 'action',
            action: {
              type: 'postback',
              label: `${act.label}: ${t.displayName}`,
              data: buildQuery({
                gm: 'nightSelect',
                groupId,
                actionId: act.id,
                targetId: t.id,
              }),
            },
          });
        }
      }
    }

    const text =
      `【${game.day}日目の夜】\n` +
      `${p.displayName} さんの今夜の行動を選んでください。`;

    await safePush(p.id, {
      type: 'text',
      text,
      quickReply: items.length ? { items } : undefined,
    });
  }

  timers.night = setTimeout(
    () => onNightTimeout(groupId),
    game.settings.nightTimeSec * 1000
  );
}

// ========== タイムアウト処理 ==========

async function onDayTimeout(groupId) {
  const game = gameManager.getOrCreateGame(groupId);
  if (!game || game.phase !== PHASES.DAY) return;

  const timers = getTimers(groupId);
  if (timers.day) {
    clearTimeout(timers.day);
    timers.day = null;
  }

  await safePush(groupId, {
    type: 'text',
    text: '議論時間が終了しました。これから投票フェーズに移行します。',
  });

  await startVotePhase(groupId, game);
}

async function onVoteTimeout(groupId) {
  const { result, error } = safeCall(() =>
    gameManager.forceResolveVote(groupId)
  );
  if (error) {
    console.error('onVoteTimeout error:', error);
    return;
  }
  const { messagesToGroup, messagesToUsers, finished, game } = result;

  const timers = getTimers(groupId);
  if (timers.vote) {
    clearTimeout(timers.vote);
    timers.vote = null;
  }

  await applyResult(groupId, messagesToGroup, messagesToUsers);

  if (finished || !game || game.phase === PHASES.FINISHED) {
    clearAllTimers(groupId);
    return;
  }

  if (game.phase === PHASES.NIGHT) {
    await startNightPhase(groupId, game);
  }
}

async function onNightTimeout(groupId) {
  const { result, error } = safeCall(() =>
    gameManager.forceResolveNight(groupId)
  );
  if (error) {
    console.error('onNightTimeout error:', error);
    return;
  }
  const { messagesToGroup, messagesToUsers, finished, game } = result;

  const timers = getTimers(groupId);
  if (timers.night) {
    clearTimeout(timers.night);
    timers.night = null;
  }

  await applyResult(groupId, messagesToGroup, messagesToUsers);

  if (finished || !game || game.phase === PHASES.FINISHED) {
    clearAllTimers(groupId);
    return;
  }

  // 夜明け → 昼へ
  if (game.phase === PHASES.DAY) {
    await startDayPhase(groupId, game);
  }
}

// ========== DM系ハンドラ ==========

async function handleRoleMeDm(groupId, userId, replyToken) {
  const { error, message } = gameManager.getRoleDm(groupId, userId);
  if (error) return replyText(replyToken, error);
  return replyText(replyToken, message);
}

async function handleNightSelectDm(groupId, userId, data, replyToken) {
  const { actionId, targetId } = data;
  const result = gameManager.setNightAction(
    groupId,
    userId,
    actionId,
    targetId || null
  );

  if (result.error) {
    return replyText(replyToken, result.error);
  }

  const { messagesToGroup, messagesToUsers, finished, game } = result;

  await replyText(
    replyToken,
    '夜の行動を受け付けました。結果は夜明けに公開されます。'
  );

  if (messagesToGroup || messagesToUsers) {
    await applyResult(groupId, messagesToGroup, messagesToUsers);
  }

  if (!finished && game && game.phase === PHASES.DAY) {
    const timers = getTimers(groupId);
    if (timers.night) {
      clearTimeout(timers.night);
      timers.night = null;
    }
    await startDayPhase(groupId, game);
  }
}

async function handleVoteSelectDm(groupId, userId, data, replyToken) {
  const { targetId } = data;
  const result = gameManager.setVote(groupId, userId, targetId);

  if (result.error) {
    return replyText(replyToken, result.error);
  }

  const { messagesToGroup, messagesToUsers, finished, game } = result;

  await replyText(
    replyToken,
    '投票を受け付けました。全員の投票が終わるか、時間切れ後に結果が公開されます。'
  );

  if (messagesToGroup || messagesToUsers) {
    await applyResult(groupId, messagesToGroup, messagesToUsers);
  }

  if (!finished && game && game.phase === PHASES.NIGHT) {
    const timers = getTimers(groupId);
    if (timers.vote) {
      clearTimeout(timers.vote);
      timers.vote = null;
    }
    await startNightPhase(groupId, game);
  }
}

// ========== 共通結果処理 ==========

async function applyResult(groupId, messagesToGroup, messagesToUsers) {
  if (messagesToGroup) {
    for (const m of messagesToGroup) {
      await safePush(groupId, { type: 'text', text: m });
    }
  }
  if (messagesToUsers) {
    for (const [uid, arr] of Object.entries(messagesToUsers)) {
      for (const t of arr) {
        await safePush(uid, { type: 'text', text: t });
      }
    }
  }
}

// ========== Util ==========

function replyText(replyToken, text) {
  return client.replyMessage(replyToken, { type: 'text', text });
}

async function safePush(to, message) {
  try {
    await client.pushMessage(to, message);
  } catch (e) {
    console.error('pushMessage error', e.response?.data || e.message || e);
  }
}

function parseQuery(qs) {
  const obj = {};
  if (!qs) return obj;
  const parts = qs.split('&');
  for (const p of parts) {
    const [k, v] = p.split('=');
    if (!k) continue;
    obj[decodeURIComponent(k)] = v ? decodeURIComponent(v) : '';
  }
  return obj;
}

function buildQuery(obj) {
  return Object.entries(obj)
    .filter(([, v]) => v !== undefined && v !== null)
    .map(
      ([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`
    )
    .join('&');
}

function safeCall(fn) {
  try {
    const result = fn();
    return { result };
  } catch (e) {
    return { error: e };
  }
}

const port = process.env.PORT || 3000;
app.listen(port, () => {
  console.log(`LINE Jinro GM bot listening on port ${port}`);
});