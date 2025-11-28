// debug/simulate.js
// コンソール上で人狼ゲームをデバッグプレイするスクリプト
// 実行: npm run debug

const readline = require('readline');
const { GameManager, PHASES } = require('../src/game/gameManager');
const { ROLES } = require('../src/game/roles');

function createInterface() {
  return readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
}

function ask(rl, question) {
  return new Promise((resolve) => rl.question(question, resolve));
}

async function main() {
  const rl = createInterface();
  const gameManager = new GameManager();
  const groupId = 'debug-group';
  const game = gameManager.getOrCreateGame(groupId);

  console.log('=== 人狼GM デバッグシミュレータ ===');

  // --- NPC人数 ---
  const npcStr = await ask(rl, 'NPCの人数を入力してください（例: 4）: ');
  let npcCount = parseInt(npcStr.trim(), 10);
  if (!Number.isFinite(npcCount) || npcCount < 1) npcCount = 4;

  const totalPlayers = 1 + npcCount;
  console.log(`プレイヤー数: あなた + NPC${npcCount}人 = 合計 ${totalPlayers}人`);

  // --- 時間プリセット ---
  console.log('\n[時間設定]');
  console.log('  1: 短め (昼60 / 投票60 / 夜60)');
  console.log('  2: 普通 (昼300 / 投票120 / 夜120)');
  console.log('  3: 長め (昼600 / 投票300 / 夜180)');
  const timeStr = await ask(rl, '番号を選んでください (Enterで2: 普通): ');
  let timePreset = 'normal';
  if (timeStr.trim() === '1') timePreset = 'short';
  if (timeStr.trim() === '3') timePreset = 'long';
  gameManager.setTimePreset(groupId, timePreset);

  // --- 同票時 ---
  console.log('\n[同票時の処理]');
  console.log('  1: 誰も処刑しない');
  console.log('  2: ランダムで1人処刑');
  const tieStr = await ask(rl, '番号を選んでください (Enterで1): ');
  let tieMode = 'no-lynch';
  if (tieStr.trim() === '2') tieMode = 'random-lynch';
  gameManager.setTiePolicy(groupId, tieMode);

  // --- 占い師 初日設定 ---
  console.log('\n[占い師の初日設定]');
  console.log('  1: 初日ランダム白占い');
  console.log('  2: 初日占いなし');
  const seerStr = await ask(rl, '番号を選んでください (Enterで1): ');
  let seerMode = 'random-white';
  if (seerStr.trim() === '2') seerMode = 'none';
  gameManager.setSeerFirstDayMode(groupId, seerMode);

  // --- プレイヤー登録 ---
  game.join('you', 'あなた');
  for (let i = 1; i <= npcCount; i++) {
    game.join(`npc${i}`, `NPC${i}`);
  }

  // --- 役職配分（簡易） ---
  const cfg = {
    werewolf: 1,
    seer: 1,
    medium: totalPlayers >= 4 ? 1 : 0,
    hunter: totalPlayers >= 5 ? 1 : 0,
    madman: totalPlayers >= 6 ? 1 : 0,
  };
  const assignedSpecial =
    cfg.werewolf + cfg.seer + cfg.medium + cfg.hunter + cfg.madman;
  const villagers = Math.max(0, totalPlayers - assignedSpecial);
  cfg.villager = villagers;

  for (const roleId of Object.keys(ROLES)) {
    const c = cfg[roleId] || 0;
    game.setRoleCount(roleId, c);
  }

  // --- ゲーム開始（GameManager経由：1日目昼スタート & 初日白占い適用） ---
  let startResult;
  try {
    startResult = gameManager.start(groupId);
  } catch (e) {
    console.error('ゲーム開始に失敗しました:', e.message);
    rl.close();
    return;
  }
  if (startResult.error) {
    console.error('ゲーム開始に失敗しました:', startResult.error);
    rl.close();
    return;
  }

  const gameStarted = startResult.game;

  console.log('\n=== ゲーム開始 ===');
  console.log(gameStarted.getRoomConfigSummary());

  console.log('\n--- 役職一覧（デバッグ用） ---');
  for (const p of gameStarted.players.values()) {
    const r = gameStarted.getRole(p);
    console.log(`${p.displayName}: ${r ? r.name : '未設定'}`);
  }

  console.log('\n--- 開始時DMメッセージ（役職・初日白占いなど） ---');
  for (const pm of startResult.privateMessages) {
    const p = gameStarted.getPlayer(pm.to);
    const name = p ? p.displayName : pm.to;
    console.log(`[DM -> ${name}] ${pm.text.replace(/\n/g, ' ')}`);
  }

  console.log('\n--- グループメッセージ ---');
  console.log(startResult.groupMessage);
  console.log('=================\n');

  // --- メインループ ---
  while (gameStarted.phase !== PHASES.FINISHED) {
    if (gameStarted.phase === PHASES.DAY) {
      console.log(
        `\n=== ${gameStarted.day}日目の昼 ===\n（本番ではここで議論 → 投票ボタン。デバッグでは即投票に進みます）`
      );

      const alive = gameStarted.getAlivePlayers();
      const votes = new Map();

      for (const voter of alive) {
        const candidates = alive.filter((p) => p.id !== voter.id);
        if (!candidates.length) continue;

        if (voter.id === 'you') {
          console.log('\nあなたの投票先を選んでください。');
          for (let i = 0; i < candidates.length; i++) {
            console.log(`  ${i}: ${candidates[i].displayName}`);
          }
          let idxStr = await ask(rl, '投票先番号: ');
          let idx = parseInt(idxStr.trim(), 10);
          if (
            !Number.isFinite(idx) ||
            idx < 0 ||
            idx >= candidates.length
          ) {
            idx = 0;
          }
          votes.set(voter.id, candidates[idx].id);
        } else {
          const target =
            candidates[Math.floor(Math.random() * candidates.length)];
          votes.set(voter.id, target.id);
          console.log(
            `NPC投票: ${voter.displayName} -> ${target.displayName}`
          );
        }
      }

      // Game に投票をセット
      for (const [vid, tid] of votes.entries()) {
        gameStarted.setVote(vid, tid);
      }

      console.log('\n--- 投票内容（デバッグ） ---');
      for (const [vid, tid] of votes.entries()) {
        const v = gameStarted.getPlayer(vid);
        const t = gameStarted.getPlayer(tid);
        console.log(
          `${v ? v.displayName : vid} -> ${t ? t.displayName : tid}`
        );
      }

      const voteResult = gameStarted.resolveVote();

      console.log('\n--- 投票結果（公開メッセージ） ---');
      for (const m of voteResult.messagesToGroup) {
        console.log(m);
      }

      console.log('\n--- 投票結果（個別メッセージ） ---');
      for (const [uid, arr] of Object.entries(
        voteResult.messagesToUsers
      )) {
        const p = gameStarted.getPlayer(uid);
        for (const t of arr) {
          console.log(
            `[${p ? p.displayName : uid}] <- ${t.replace(/\n/g, ' ')}`
          );
        }
      }

      console.log('\n--- 現在の状況 ---');
      console.log(gameStarted.getPublicStatus());
      console.log('=================\n');

      if (gameStarted.phase === PHASES.FINISHED) break;
      // ここで phase が NIGHT になっていれば、次ループで NIGHT ブロックへ

    } else if (gameStarted.phase === PHASES.NIGHT) {
      console.log(
        `\n=== ${gameStarted.day}日目の夜 ===\n（本番では夜の時間 + タイマー。デバッグでは即行動入力）`
      );

      // 夜行動入力
      for (const p of gameStarted.getAlivePlayers()) {
        const role = gameStarted.getRole(p);
        const actions = gameStarted.getAvailableNightActions(p);
        if (!role || !actions.length) continue; // 行動不要

        console.log(
          `\n[${p.displayName} / ${role.name}] の行動を決めます。`
        );

        if (p.id === 'you') {
          for (let i = 0; i < actions.length; i++) {
            console.log(`  ${i}: ${actions[i].label}`);
          }
          let idxStr = await ask(rl, '行動番号を選んでください: ');
          let idx = parseInt(idxStr.trim(), 10);
          if (
            !Number.isFinite(idx) ||
            idx < 0 ||
            idx >= actions.length
          ) {
            idx = 0; // 不正なら 0 番
          }
          const act = actions[idx];

          let targetId = null;
          if (act.type === 'TARGET_OTHER_ALIVE') {
            const alive = gameStarted
              .getAlivePlayers()
              .filter((x) => x.id !== p.id);
            for (let i = 0; i < alive.length; i++) {
              console.log(`  ${i}: ${alive[i].displayName}`);
            }
            let tStr = await ask(rl, '対象番号を選んでください: ');
            let tIdx = parseInt(tStr.trim(), 10);
            if (
              !Number.isFinite(tIdx) ||
              tIdx < 0 ||
              tIdx >= alive.length
            ) {
              console.log('不正な値なので最初のプレイヤーを選びます。');
              tIdx = 0;
            }
            targetId = alive[tIdx].id;
          }

          gameStarted.setNightAction(p.id, act.id, targetId);
        } else {
          const act =
            actions[Math.floor(Math.random() * actions.length)];
          let targetId = null;
          if (act.type === 'TARGET_OTHER_ALIVE') {
            const alive = gameStarted
              .getAlivePlayers()
              .filter((x) => x.id !== p.id);
            if (alive.length) {
              const t =
                alive[Math.floor(Math.random() * alive.length)];
              targetId = t.id;
            }
          }
          gameStarted.setNightAction(p.id, act.id, targetId);
          console.log(
            `  NPC行動: ${act.label}` +
              (targetId
                ? ` -> ${gameStarted.getPlayer(targetId).displayName}`
                : '')
          );
        }
      }

      // デバッグ用：夜行動一覧
      console.log('\n--- 今夜の行動一覧（デバッグ） ---');
      for (const [uid, info] of gameStarted.nightActions.entries()) {
        const p = gameStarted.getPlayer(uid);
        const role = gameStarted.getRole(p);
        const target = info.targetId
          ? gameStarted.getPlayer(info.targetId)
          : null;
        console.log(
          `${p.displayName} (${role ? role.name : '？'}): ${
            info.actionId
          }` + (target ? ` -> ${target.displayName}` : '')
        );
      }

      const nightResult = gameStarted.resolveNight();
      console.log('\n--- 夜の解決結果（公開メッセージ） ---');
      for (const m of nightResult.messagesToGroup) {
        console.log(m);
      }

      console.log('\n--- 夜の解決結果（個別メッセージ） ---');
      for (const [uid, arr] of Object.entries(
        nightResult.messagesToUsers
      )) {
        const p = gameStarted.getPlayer(uid);
        for (const t of arr) {
          console.log(
            `[${p ? p.displayName : uid}] <- ${t.replace(/\n/g, ' ')}`
          );
        }
      }

      console.log('\n--- 現在の状況 ---');
      console.log(gameStarted.getPublicStatus());
      console.log('=================\n');
    } else {
      // 念のため
      break;
    }
  }

  console.log('\n=== ゲーム終了 ===');
  console.log(gameStarted.buildWinnerMessage());
  console.log('\n最終状況:');
  console.log(gameStarted.getPublicStatus());

  rl.close();
}

main().catch((e) => {
  console.error(e);
});