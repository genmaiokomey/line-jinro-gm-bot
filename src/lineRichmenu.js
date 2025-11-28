// src/lineRichmenu.js
require('dotenv').config();
const line = require('@line/bot-sdk');
const fs = require('fs');
const path = require('path');

const client = new line.Client({
  channelAccessToken: process.env.CHANNEL_ACCESS_TOKEN,
});

async function main() {
  const richmenu = {
    size: { width: 2500, height: 843 },
    selected: false, // デフォルトにはしない（ユーザーごとにリンクする）
    name: 'JinroGM Main',
    chatBarText: '人狼GMメニュー',
    areas: [
      // A: 参加
      {
        bounds: { x: 0, y: 0, width: 833, height: 421 },
        action: {
          type: 'postback',
          label: '参加',
          data: 'gm=join',
        },
      },
      // B: 準備OK
      {
        bounds: { x: 833, y: 0, width: 834, height: 421 },
        action: {
          type: 'postback',
          label: '準備OK',
          data: 'gm=ready',
        },
      },
      // C: ゲーム開始
      {
        bounds: { x: 1667, y: 0, width: 833, height: 421 },
        action: {
          type: 'postback',
          label: 'ゲーム開始',
          data: 'gm=start',
        },
      },
      // D: 部屋設定表示
      {
        bounds: { x: 0, y: 421, width: 833, height: 422 },
        action: {
          type: 'postback',
          label: '部屋設定',
          data: 'gm=roomShow',
        },
      },
      // E: 夜の行動
      {
        bounds: { x: 833, y: 421, width: 834, height: 422 },
        action: {
          type: 'postback',
          label: '夜の行動',
          data: 'gm=nightMenu',
        },
      },
      // F: 投票
      {
        bounds: { x: 1667, y: 421, width: 833, height: 422 },
        action: {
          type: 'postback',
          label: '投票',
          data: 'gm=voteMenu',
        },
      },
    ],
  };

  try {
    const richMenuId = await client.createRichMenu(richmenu);
    console.log('Created Messaging API rich menu:', richMenuId);

    const imgPath = path.join(__dirname, '..', 'richmenu.png');
    if (fs.existsSync(imgPath)) {
      await client.setRichMenuImage(
        richMenuId,
        fs.createReadStream(imgPath),
        'image/png'
      );
      console.log('Set rich menu image from richmenu.png');
    } else {
      console.log('richmenu.png が見つからなかったので画像は設定していません。');
    }

    console.log(
      '\n=== 重要 ===\n' +
        'この Rich Menu ID を .env の RICHMENU_ID に設定してください:\n' +
        `RICHMENU_ID=${richMenuId}\n`
    );
  } catch (e) {
    console.error('Failed to create rich menu:', e);
  }
}

main();