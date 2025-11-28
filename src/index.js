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
    // グループに招待されたとき：簡単な案内だけ出す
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

// ========== Quick Reply 共通 ==========

function buildMainMenuQuickReply() {
  return {
    items: [
      {
        type: 'action',
        action: {
          type: 'postback',
          label: '参加',
          data: 'gm=join',
        },
      },
      {
        type: 'action',
        action: {
          type: 'postback',
          label: '参加者一覧',
          data: 'gm=players',
        },
      },
      {
        type: 'action',
        action: {
          type: 'postback',
          label: '部屋設定',
          data: 'gm=roomMenu',
        },
      },
      {
        type: 'action',
        action: {
          type: 'postback',
          label: 'ゲーム開始',
          data: 'gm=start',
        },
      },
      {
        type: 'action',
        action: {
          type: 'postback',
          label: 'デバッグプレイ',
          data: 'gm=debugPlay',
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

    // ゲーム開始前のメインメニュー表示トリガ
    if (text === '!start') {
      return sendMainMenu(
        groupId,
        'ゲームロビーを開始します。\n参加したい人は「参加」を押してください。'
      );
    }

    // 「メニュー」と言われたらメニューを再表示
    if (text === 'メニュー' || text.toLowerCase() === 'menu') {
      return sendMainMenu(groupId, 'メニューを表示します。');
    }

    // その他のテキストは人狼の会話として無視
    return null;
  }

  // 個チャは案内だけ
  if (source.type === 'user') {
    return replyText(
      replyToken,
      'このBotはグループで人狼ゲームを進行します。\n' +
        'グループにBotを招待して、「!start」と発言してください。'
    );
  }

  return null;
}

// ========== Postback Handler (ボタン押下) ==========

async function handlePostback(event) {
  const { replyToken, source, postback } = event;
  const data = parseQuery(postback.data || '');
  const gm = data.gm;
  if (!gm) return null;

  if (source.type !== 'group') {
    return replyWithMainMenu(replyToken, 'この操作はグループでのみ有効です。');
  }

  const groupId = source.groupId;
  const userId = source.userId;

  switch (gm) {
    case 'join':
      return handleJoin(groupId, userId, replyToken);
    case 'leave':
      return handleLeave(groupId, userId, replyToken);
    case 'players':
      return handlePlayers(groupId, replyToken);
    case 'roomMenu':
      return handleRoomMenu(groupId, replyToken);
    case 'roomPickRole':
      return handleRoomPickRole(groupId, data, replyToken);
    case 'roomSet':
      return handleRoomSet(groupId, data, replyToken);
    case 'start':
      return handleStart(groupId, replyToken);
    case 'status':
      return handleStatus(groupId, replyToken);
    case 'roleMe':
      return handleRoleMe(groupId, userId, replyToken);
    case 'nightMenu':
      return handleNightMenu(groupId, userId, replyToken);
    case 'nightSelect':
      return handleNightSelect(groupId, userId, data, replyToken);
    case 'voteMenu':
      return handleVoteMenu(groupId, userId, replyToken);
    case 'voteSelect':
      return handleVoteSelect(groupId, userId, data, replyToken);
    case 'reset':
      gameManager.resetGame(groupId);
      await replyWithMainMenu(
        replyToken,
        'ゲーム状態をリセットしました。再度参加から始めてください。'
      );
      return;
    case 'debugPlay':
      return replyWithMainMenu(
        replyToken,
        'デバッグプレイ（CPU埋め & 全情報表示）は別途実装予定です。\n' +
          '今は通常プレイのみ対応しています。'
      );
    default:
      return replyWithMainMenu(replyToken, '不明な操作です。');
  }
}

// ========== Game操作ハンドラ ==========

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
  return replyWithMainMenu(replyToken, '【現在の参加者・状況】\n' + message);
}

// 部屋設定メニュー（役職選択）
async function handleRoomMenu(groupId, replyToken) {
  const game = gameManager.getOrCreateGame(groupId);
  const summary = game.getRoomConfigSummary();

  const items = [];

  // ROLES: { villager, werewolf, seer, medium, hunter, madman, ... }
  for (const [roleId, roleDef] of Object.entries(ROLES)) {
    items.push({
      type: 'action',
      action: {
        type: 'postback',
        label: roleDef.name, // 日本語名想定
        data: buildQuery({ gm: 'roomPickRole', role: roleId }),
      },
    });
  }

  return client.replyMessage(replyToken, {
    type: 'text',
    text:
      '【部屋設定】\n' +
      summary +
      '\n\n人数を変更したい役職を選んでください。',
    quickReply: { items },
  });
}

// 部屋設定：役職を選んだ後、人数を選ぶ
async function handleRoomPickRole(groupId, data, replyToken) {
  const roleId = data.role;
  const roleDef = ROLES[roleId];
  if (!roleDef) {
    return replyWithMainMenu(replyToken, '不明な役職です。');
  }

  // とりあえず 0〜5人までを選べるようにする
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

// gm=roomSet&role=villager&count=3
async function handleRoomSet(groupId, data, replyToken) {
  const roleId = data.role;
  const count = parseInt(data.count || '0', 10);
  if (!ROLES[roleId]) {
    return replyWithMainMenu(replyToken, '不明な役職です。');
  }
  const { message, error } = gameManager.setRoleCount(groupId, roleId, count);
  if (error) return replyWithMainMenu(replyToken, error);

  const game = gameManager.getOrCreateGame(groupId);
  const summary = game.getRoomConfigSummary();

  return replyWithMainMenu(
    replyToken,
    message + '\n\n【現在の部屋設定】\n' + summary
  );
}

async function handleStart(groupId, replyToken) {
  const result = gameManager.start(groupId);
  if (result.error) {
    return replyWithMainMenu(replyToken, result.error);
  }

  // 役職DM（個チャ）。友だち追加してない人には届かない点だけ注意。
  for (const pm of result.privateMessages) {
    await safePush(pm.to, { type: 'text', text: pm.text });
  }

  // グループ通知（ゲーム開始＋1日目夜へ）
  await client.replyMessage(replyToken, {
    type: 'text',
    text: result.groupMessage,
    quickReply: {
      items: [
        {
          type: 'action',
          action: {
            type: 'postback',
            label: '夜の行動',
            data: 'gm=nightMenu',
          },
        },
      ],
    },
  });

  // 夜開始案内（DM）
  const game = result.game;
  await notifyNightStartDM(game);
}

async function handleStatus(groupId, replyToken) {
  const { message } = gameManager.status(groupId);
  return replyWithMainMenu(replyToken, message);
}

async function handleRoleMe(groupId, userId, replyToken) {
  const { error, message } = gameManager.getRoleDm(groupId, userId);
  if (error) return replyWithMainMenu(replyToken, error);
  return replyWithMainMenu(replyToken, message);
}

// 夜行動メニュー（Quick Reply, グループから押す）
async function handleNightMenu(groupId, userId, replyToken) {
  const { actions, player, alive, error } = gameManager.getNightActionOptions(
    groupId,
    userId
  );
  if (error) return replyWithMainMenu(replyToken, error);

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
            actionId: act.id,
          }),
        },
      });
    } else if (act.type === 'TARGET_OTHER_ALIVE') {
      for (const t of alive) {
        if (t.id === player.id) continue;
        items.push({
          type: 'action',
          action: {
            type: 'postback',
            label: `${act.label}:${t.displayName}`,
            data: buildQuery({
              gm: 'nightSelect',
              actionId: act.id,
              targetId: t.id,
            }),
          },
        });
      }
    }
  }

  if (items.length === 0) {
    return replyWithMainMenu(
      replyToken,
      'この役職には夜の行動がありません。'
    );
  }

  return client.replyMessage(replyToken, {
    type: 'text',
    text: '今夜の行動を選んでください。',
    quickReply: { items },
  });
}

// 夜行動決定
async function handleNightSelect(groupId, userId, data, replyToken) {
  const { actionId, targetId } = data;
  const result = gameManager.setNightAction(
    groupId,
    userId,
    actionId,
    targetId || null
  );

  if (result.error) {
    return replyWithMainMenu(replyToken, result.error);
  }

  if (result.messagesToGroup) {
    const { messagesToGroup, messagesToUsers, finished, game } = result;

    await replyWithMainMenu(
      replyToken,
      '夜の行動を受け付けました。結果は夜明けに公開されます。'
    );

    for (const m of messagesToGroup) {
      await safePush(groupId, { type: 'text', text: m });
    }

    if (messagesToUsers) {
      for (const [uid, arr] of Object.entries(messagesToUsers)) {
        for (const t of arr) {
          await safePush(uid, { type: 'text', text: t });
        }
      }
    }

    if (!finished && game.phase === PHASES.DAY) {
      // 昼フェーズ開始 → 投票の案内をボタン付きで出す
      await client.pushMessage(groupId, {
        type: 'text',
        text: '【昼フェーズ】\n処刑したい相手に投票してください。',
        quickReply: {
          items: [
            {
              type: 'action',
              action: {
                type: 'postback',
                label: '投票する',
                data: 'gm=voteMenu',
              },
            },
          ],
        },
      });
    }
  } else {
    await replyWithMainMenu(replyToken, result.message);
  }
}

// 投票メニュー
async function handleVoteMenu(groupId, userId, replyToken) {
  const { alive, player, error } = gameManager.getVoteOptions(groupId, userId);
  if (error) return replyWithMainMenu(replyToken, error);

  const items = alive
    .filter((p) => p.id !== player.id)
    .map((p) => ({
      type: 'action',
      action: {
        type: 'postback',
        label: p.displayName,
        data: buildQuery({ gm: 'voteSelect', targetId: p.id }),
      },
    }));

  if (items.length === 0) {
    return replyWithMainMenu(
      replyToken,
      '投票可能な相手がいません。'
    );
  }

  return client.replyMessage(replyToken, {
    type: 'text',
    text: '処刑したい相手を選んでください。',
    quickReply: { items },
  });
}

// 投票決定
async function handleVoteSelect(groupId, userId, data, replyToken) {
  const { targetId } = data;
  const result = gameManager.setVote(groupId, userId, targetId);

  if (result.error) {
    return replyWithMainMenu(replyToken, result.error);
  }

  if (result.messagesToGroup) {
    const { messagesToGroup, messagesToUsers, finished, game } = result;

    await replyWithMainMenu(
      replyToken,
      '投票を受け付けました。全員の投票が終わると結果が公開されます。'
    );

    for (const m of messagesToGroup) {
      await safePush(groupId, { type: 'text', text: m });
    }

    if (messagesToUsers) {
      for (const [uid, arr] of Object.entries(messagesToUsers)) {
        for (const t of arr) {
          await safePush(uid, { type: 'text', text: t });
        }
      }
    }

    if (!finished && game.phase === PHASES.NIGHT) {
      await broadcastNightMenu(groupId, game);
    }
  } else {
    await replyWithMainMenu(replyToken, result.message);
  }
}

// 夜開始案内（グループにボタン＋DM案内）
async function broadcastNightMenu(groupId, game) {
  await client.pushMessage(groupId, {
    type: 'text',
    text: `【${game.day}日目の夜】\n夜の行動を行ってください。`,
    quickReply: {
      items: [
        {
          type: 'action',
          action: {
            type: 'postback',
            label: '夜の行動',
            data: 'gm=nightMenu',
          },
        },
      ],
    },
  });

  await notifyNightStartDM(game);
}

async function notifyNightStartDM(game) {
  for (const p of game.getAlivePlayers()) {
    await safePush(p.id, {
      type: 'text',
      text: `【${game.day}日目の夜】\nグループの「夜の行動」ボタンから行動を選択してください。`,
    });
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

const port = process.env.PORT || 3000;
app.listen(port, () => {
  console.log(`LINE Jinro GM bot listening on port ${port}`);
});