/**
 * ふたりのタスク → LINEグループ通知（Google Apps Script）
 *
 * 仕組み：
 *   ・タスクページが変更内容をこのスクリプトに送る（ルーム名が一致したものだけ受け付ける）
 *   ・30分ごとの自動実行で、たまった変更を1通にまとめてLINEグループへ送る
 *   ・グループで「更新」と送ると、たまっている変更をすぐ返信する（返信は無料枠を消費しない）
 *   ・無料プラン（月200通）を超えないよう、1か月の送信回数を自動で調整する
 *
 * 最初に「スクリプト プロパティ」に次の2つを登録してから setup を1回実行してください。
 *   LINE_TOKEN … LINE Developers で発行したチャネルアクセストークン（長期）
 *   ROOM       … タスクページの設定画面に表示される「ルーム」の文字列
 * 任意：PAGE_URL（通知の最後に付けるタスクページのURL）、MEMBERS（グループの人数・既定2）
 *
 * 予定の通知（タイムテーブルで「LINEで通知」を選んだ予定）：
 *   ・5分ごとの自動実行で、通知の時刻になった予定をLINEグループへ送る
 *   ・データベースの場所は、タスクページから最初の変更が届いたときに自動で覚える
 *   ・グループで「今日」「明日」と送ると、その日の予定とシフトを返信する（無料）
 * ※このファイルに差し替えたら、もう一度 setup を実行してください。
 */
const P = PropertiesService.getScriptProperties();
const FREE_PER_MONTH = 200;   // 無料プランの月間通数
const SAFETY = 10;            // 余裕を残す通数

function setup() {
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('sendDigest').timeBased().everyMinutes(30).create();
  ScriptApp.newTrigger('sendReminders').timeBased().everyMinutes(5).create();
  Logger.log('30分ごとのまとめ送信と、5分ごとの予定通知を設定しました');
}

function doPost(e) {
  const body = (e && e.postData && e.postData.contents) || '';
  let j = {};
  try { j = JSON.parse(body); } catch (_) { return out('bad'); }

  // LINEからのWebhook（グループ参加・メッセージ）
  if (Array.isArray(j.events)) {
    j.events.forEach(ev => {
      const src = ev.source || {};
      if (src.type === 'group' && src.groupId && (ev.type === 'join' || ev.type === 'message')) {
        if (P.getProperty('GROUP_ID') !== src.groupId && (ev.type === 'join' || !P.getProperty('GROUP_ID'))) {
          P.setProperty('GROUP_ID', src.groupId);
        }
      }
      if (ev.type === 'join') {
        reply(ev.replyToken, 'ふたりのタスクの通知を設定しました。\n変更があると、まとめてここにお知らせします。\n「更新」と送ると、たまっている変更をすぐお返しします。');
      }
      if (ev.type === 'message' && ev.message && ev.message.type === 'text' && /^(更新|変更|ログ)$/.test(ev.message.text.trim())) {
        reply(ev.replyToken, digest(true) || '新しい変更はありません。');
      }
      if (ev.type === 'message' && ev.message && ev.message.type === 'text' && /^(今日|明日|予定)$/.test(ev.message.text.trim())) {
        const w = ev.message.text.trim() === '明日' ? 1 : 0;
        reply(ev.replyToken, dayText(ymd(new Date(Date.now() + w * 864e5))));
      }
    });
    return out('ok');
  }

  // タスクページからの変更通知
  if (!j.room || j.room !== P.getProperty('ROOM')) return out('ng');
  const host = String(j.db || '').replace(/^https?:\/\//, '').replace(/\/+$/, '');
  if (/^[a-z0-9-]+(\.firebaseio\.com|\.[a-z0-9-]+\.firebasedatabase\.app)$/.test(host) && P.getProperty('DB_HOST') !== host) P.setProperty('DB_HOST', host);
  const text = String(j.text || '').slice(0, 300);
  if (j.test) {
    const ok = push('【ふたりのタスク】テスト送信です。通知はこのグループに届きます。\n' + text);
    if (ok) countSent();
    return out(ok ? 'sent' : 'fail');
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const q = JSON.parse(P.getProperty('QUEUE') || '[]');
    q.push({ t: text, ts: Date.now() });
    P.setProperty('QUEUE', JSON.stringify(q.slice(-120)));
  } finally { lock.releaseLock(); }
  return out('queued');
}

function digest(clear) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const q = JSON.parse(P.getProperty('QUEUE') || '[]');
    if (!q.length) return '';
    if (clear) P.setProperty('QUEUE', '[]');
    const lines = q.slice(-30).map(x => '・' + x.t);
    let s = '【ふたりのタスク】更新 ' + q.length + '件\n' + (q.length > 30 ? '（古い分は省略）\n' : '') + lines.join('\n');
    const url = P.getProperty('PAGE_URL');
    if (url) s += '\n' + url;
    return s.slice(0, 4900);
  } finally { lock.releaseLock(); }
}

// 30分ごとに実行：月の残り通数から1日あたりの上限を決めて、まとめて送る
function sendDigest() {
  if (!JSON.parse(P.getProperty('QUEUE') || '[]').length) return;
  const now = new Date();
  const hour = +Utilities.formatDate(now, 'Asia/Tokyo', 'H');
  if (hour < 8 || hour >= 23) return; // 夜中は送らない
  resetCounters(now);
  const members = +(P.getProperty('MEMBERS') || 2);
  const sent = +(P.getProperty('SENT') || 0);
  const remainPush = Math.floor((FREE_PER_MONTH - SAFETY - sent) / members);
  if (remainPush <= 0) return;
  const last = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const daysLeft = last - now.getDate() + 1;
  const perDay = Math.max(1, Math.floor(remainPush / daysLeft));
  if (+(P.getProperty('DAYSENT') || 0) >= perDay) return;
  const text = digest(false);
  if (text && push(text)) {
    digest(true);
    countSent();
  }
}

function resetCounters(now) {
  const m = Utilities.formatDate(now, 'Asia/Tokyo', 'yyyy-MM');
  const d = Utilities.formatDate(now, 'Asia/Tokyo', 'yyyy-MM-dd');
  if (P.getProperty('MONTH') !== m) { P.setProperty('MONTH', m); P.setProperty('SENT', '0'); }
  if (P.getProperty('DAY') !== d) { P.setProperty('DAY', d); P.setProperty('DAYSENT', '0'); }
}

function countSent() {
  resetCounters(new Date());
  const members = +(P.getProperty('MEMBERS') || 2);
  P.setProperty('SENT', String(+(P.getProperty('SENT') || 0) + members));
  P.setProperty('DAYSENT', String(+(P.getProperty('DAYSENT') || 0) + 1));
}

function push(text) {
  const to = P.getProperty('GROUP_ID');
  if (!to || !text) return false;
  const r = UrlFetchApp.fetch('https://api.line.me/v2/bot/message/push', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + P.getProperty('LINE_TOKEN') },
    payload: JSON.stringify({ to, messages: [{ type: 'text', text }] })
  });
  return r.getResponseCode() === 200;
}

function reply(token, text) {
  if (!token) return;
  UrlFetchApp.fetch('https://api.line.me/v2/bot/message/reply', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + P.getProperty('LINE_TOKEN') },
    payload: JSON.stringify({ replyToken: token, messages: [{ type: 'text', text }] })
  });
}

function out(s) { return ContentService.createTextOutput(s); }

// ===== 予定の通知 =====
function ymd(d) { return Utilities.formatDate(d, 'Asia/Tokyo', 'yyyy-MM-dd'); }
function at(date, hm) { return new Date(date + 'T' + hm + ':00+09:00'); }
const WD = ['日', '月', '火', '水', '木', '金', '土'];
function md(date) { const d = at(date, '12:00'); return (d.getUTCMonth() + 1) + '/' + d.getUTCDate() + '(' + WD[d.getUTCDay()] + ')'; }

function loadRoom() {
  const host = P.getProperty('DB_HOST'), room = P.getProperty('ROOM');
  if (!host || !room) return null;
  const r = UrlFetchApp.fetch('https://' + host + '/rooms/' + room + '.json', { muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) return null;
  const j = JSON.parse(r.getContentText() || 'null') || {};
  return { tasks: j.tasks || {}, meta: j.meta || {} };
}
function whoName(m, w) { return w === 'both' ? 'ふたり' : (m[w] || (w === 'a' ? '自分' : '相手')); }

// 5分ごとに実行：通知の時刻になった予定を送る（未送信の変更もいっしょに送って通数を節約）
function sendReminders() {
  const data = loadRoom();
  if (!data) return;
  const now = Date.now();
  const sentKeys = JSON.parse(P.getProperty('REMSENT') || '[]');
  const due = [];
  Object.keys(data.tasks).forEach(id => {
    const t = data.tasks[id];
    if (!t || t.t !== 'tt' || t.rem === undefined || t.rem === '' || !t.date || !t.start) return;
    const start = at(t.date, t.start).getTime();
    const fire = t.rem === 'd' ? at(t.date, '00:00').getTime() - 3 * 3600e3 : start - (+t.rem) * 60e3;
    const key = id + '|' + t.date + '|' + t.start + '|' + t.rem;
    // 通知時刻を過ぎてから20分以内のものだけ送る（設定前の古い予定は送らない）
    if (now >= fire && now < fire + 20 * 60e3 && sentKeys.indexOf(key) < 0) due.push({ t, key, start });
  });
  if (!due.length) return;
  resetCounters(new Date());
  const members = +(P.getProperty('MEMBERS') || 2);
  if (FREE_PER_MONTH - SAFETY - (+(P.getProperty('SENT') || 0)) < members) return; // 無料枠の残りがない
  due.sort((x, y) => x.start - y.start);
  const lines = due.map(x => {
    const t = x.t, mins = Math.round((x.start - now) / 60e3);
    const when = t.rem === 'd' ? '明日 ' : (mins > 0 ? (mins >= 60 ? Math.floor(mins / 60) + '時間' + (mins % 60 ? (mins % 60) + '分' : '') : mins + '分') + '後 ' : 'いまから ');
    return '・' + when + md(t.date) + ' ' + t.start + (t.end ? '-' + t.end : '') + ' ' + t.title + '（' + whoName(data.meta, t.who) + '）' + (t.note ? '\n　メモ：' + String(t.note).slice(0, 80) : '');
  });
  let text = '⏰【予定のお知らせ】\n' + lines.join('\n');
  const pend = digest(false);
  if (pend) text += '\n\n' + pend;
  if (push(text.slice(0, 4900))) {
    if (pend) digest(true);
    countSent();
    P.setProperty('REMSENT', JSON.stringify(sentKeys.concat(due.map(x => x.key)).slice(-200)));
  }
}

// 「今日」「明日」への返信用：その日のシフトと予定
function dayText(date) {
  const data = loadRoom();
  if (!data) return 'データを読み込めませんでした。タスクページで何か1つ変更してから、もう一度お試しください。';
  const m = data.meta, ts = data.tasks;
  let s = '【' + md(date) + 'の予定】';
  ['a', 'b'].forEach(w => {
    const sh = ts['sh_' + date + '_' + w];
    s += '\n' + whoName(m, w) + '：' + (sh ? sh.title + (sh.start ? ' ' + sh.start + '-' + (sh.end || '') : '') : 'シフト未入力');
  });
  const list = Object.keys(ts).map(k => ts[k]).filter(t => t && t.t === 'tt' && t.date === date).sort((x, y) => x.start.localeCompare(y.start));
  s += list.length ? '\n' + list.map(t => '・' + t.start + '-' + (t.end || '') + ' ' + t.title + '（' + whoName(m, t.who) + '）' + (t.rem !== undefined && t.rem !== '' ? ' 🔔' : '')).join('\n') : '\n予定はありません。';
  const tasks = Object.keys(ts).map(k => ts[k]).filter(t => t && !t.t && !t.done && t.due === date);
  if (tasks.length) s += '\n期限のタスク：' + tasks.map(t => t.title).slice(0, 10).join('、');
  return s.slice(0, 4900);
}
