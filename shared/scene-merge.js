/**
 * 场景合并：整场文本 / MCP 更新场景共用。
 * 规则：内容一致的锚点保留旧 id，锚点之间按位置配对（改字仍复用 id），只有真正新增的才生成新 id。
 */

const uid = (prefix) =>
  prefix + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3);

import { GAMEPLAY_BY_KEY } from './gameplay.js';

const SEP = '\u0001';

const lineKey = (line) =>
  [line.type, line.speaker, line.display, line.cue, line.text, line.src || ''].join(SEP);

const beatKey = (beat) => (beat.title || '').trim();



/** 最长公共子序列：找出内容完全一致的锚点，保证中间插删不会让后面的 id 全部漂移 */
function lcsPairs(a, b, key) {
  const n = a.length;
  const m = b.length;
  if (!n || !m) return [];
  // 极端长度下退化成位置对齐，避免大 O(n*m) 卡住
  if (n * m > 250000) return [];

  const ka = a.map(key);
  const kb = b.map(key);
  const width = m + 1;
  const dp = new Uint16Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      dp[i * width + j] =
        ka[i] === kb[j]
          ? dp[(i + 1) * width + j + 1] + 1
          : Math.max(dp[(i + 1) * width + j], dp[i * width + j + 1]);
    }
  }

  const pairs = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (ka[i] === kb[j]) {
      pairs.push([i, j]);
      i += 1;
      j += 1;
    } else if (dp[(i + 1) * width + j] >= dp[i * width + j + 1]) {
      i += 1;
    } else {
      j += 1;
    }
  }
  return pairs;
}

/**
 * 锚点之间按顺序一对一配对：
 * 同一位置只是改了文字，仍然复用旧 id —— 这样历史 diff 会显示「修改」而不是「删一条又加一条」
 */
function alignWithGaps(
  oldCount,
  newCount,
  anchors,
) {
  const pairs = [...anchors];
  const oldOnly = [];
  const newOnly = [];
  const points = [[-1, -1], ...anchors, [oldCount, newCount]];

  for (let k = 0; k < points.length - 1; k += 1) {
    const [o0, n0] = points[k];
    const [o1, n1] = points[k + 1];
    const oldGap = [];
    const newGap = [];
    for (let i = o0 + 1; i < o1; i += 1) oldGap.push(i);
    for (let j = n0 + 1; j < n1; j += 1) newGap.push(j);
    const common = Math.min(oldGap.length, newGap.length);
    for (let t = 0; t < common; t += 1) pairs.push([oldGap[t], newGap[t]]);
    for (let t = common; t < oldGap.length; t += 1) oldOnly.push(oldGap[t]);
    for (let t = common; t < newGap.length; t += 1) newOnly.push(newGap[t]);
  }

  pairs.sort((a, b) => a[1] - b[1]);
  return { pairs, oldOnly, newOnly };
}

/**
 * 把「整场文本」解析出来的新场景合并回旧场景：
 * - 场景 id 保留
 * - 分镜 / 行按内容锚点 + 位置配对复用 id，供历史 diff 与定位使用
 * - 没配上的分镜 / 行才生成新 id
 */
export function mergeSceneText(oldScene, nextScene) {
  const stats = {
    added: 0,
    removed: 0,
    changed: 0,
    kept: 0,
    beatsAdded: 0,
    beatsRemoved: 0,
  };
  const changes = [];
  const metaChanges = [];
  const gameplayKey = (gameplay) =>
    gameplay && GAMEPLAY_BY_KEY[gameplay.kind]
      ? [gameplay.kind, gameplay.title || '', ...Object.keys(gameplay.params || {}).sort().map((key) => `${key}=${gameplay.params[key]}`)].join('|')
      : '';
  const gameplayText = (gameplay) => {
    const type = gameplay && GAMEPLAY_BY_KEY[gameplay.kind];
    if (!type) return '—';
    return gameplay.title ? `${type.label} · ${gameplay.title}` : type.label;
  };
  const pushMeta = (label, from, to) => {
    if ((from || '') !== (to || '')) metaChanges.push({ label, from: from || '—', to: to || '—' });
  };

  pushMeta('场景标题', oldScene.title, nextScene.title);
  pushMeta('时间', oldScene.time, nextScene.time);
  pushMeta('地点', oldScene.location, nextScene.location);
  pushMeta('备注', oldScene.summary, nextScene.summary);

  const oldGameplay = oldScene.gameplay;
  const newGameplay = nextScene.gameplay;
  if (gameplayKey(oldGameplay) !== gameplayKey(newGameplay)) {
    const oldType = oldGameplay && GAMEPLAY_BY_KEY[oldGameplay.kind];
    const newType = newGameplay && GAMEPLAY_BY_KEY[newGameplay.kind];
    if (!oldType || !newType || oldGameplay.kind !== newGameplay.kind) {
      pushMeta('玩法', gameplayText(oldGameplay), gameplayText(newGameplay));
    } else {
      if ((oldGameplay.title || '') !== (newGameplay.title || '')) {
        metaChanges.push({
          label: '玩法标题',
          from: oldGameplay.title || '—',
          to: newGameplay.title || '—',
        });
      }
      for (const field of newType.fields) {
        const before = String(oldGameplay.params?.[field.key] || '').trim();
        const after = String(newGameplay.params?.[field.key] || '').trim();
        if (before !== after) {
          metaChanges.push({ label: `玩法·${field.label}`, from: before || '—', to: after || '—' });
        }
      }
    }
  }

  const oldCast = new Set(oldScene.cast || []);
  const newCast = new Set(nextScene.cast || []);
  const castIn = [...newCast].filter((name) => !oldCast.has(name));
  const castOut = [...oldCast].filter((name) => !newCast.has(name));
  if (castIn.length) pushMeta('出场人物增加', '', castIn.join('、'));
  if (castOut.length) pushMeta('出场人物移除', castOut.join('、'), '');

  const oldBeats = oldScene.beats || [];
  const nextBeats = nextScene.beats || [];

  const beatAnchors = lcsPairs(oldBeats, nextBeats, beatKey);
  const beatAlign = alignWithGaps(oldBeats.length, nextBeats.length, beatAnchors);
  const pairByNewBeat = new Map(beatAlign.pairs.map(([oldIndex, newIndex]) => [newIndex, oldIndex]));

  const beats = nextBeats.map((beat, beatIndex) => {
    const oldBeatIndex = pairByNewBeat.get(beatIndex);
    const beatTitle = beat.title || '未命名分镜';

    if (oldBeatIndex === undefined) {
      stats.beatsAdded += 1;
      for (const line of beat.lines || []) {
        stats.added += 1;
        changes.push({ kind: 'added', beat: beatTitle, text: line.text || line.cue || '' });
      }
      return {
        ...beat,
        id: uid('b'),
        lines: (beat.lines || []).map((line) => ({ ...line, id: uid('l') })),
      };
    }

    const oldBeat = oldBeats[oldBeatIndex];
    pushMeta('分镜名', oldBeat.title || '', beat.title || '');
    const oldLines = oldBeat.lines || [];
    const nextLines = beat.lines || [];
    const lineAnchors = lcsPairs(oldLines, nextLines, lineKey);
    const lineAlign = alignWithGaps(oldLines.length, nextLines.length, lineAnchors);
    const pairByNewLine = new Map(
      lineAlign.pairs.map(([oldIndex, newIndex]) => [newIndex, oldIndex]),
    );

    const lines = nextLines.map((line, lineIndex) => {
      const oldLineIndex = pairByNewLine.get(lineIndex);
      if (oldLineIndex === undefined) {
        stats.added += 1;
        changes.push({ kind: 'added', beat: beatTitle, text: line.text || line.cue || '' });
        return { ...line, id: uid('l') };
      }
      const oldLine = oldLines[oldLineIndex];
      const same = lineKey(oldLine) === lineKey(line);
      if (same) stats.kept += 1;
      else {
        stats.changed += 1;
        changes.push({
          kind: 'changed',
          beat: beatTitle,
          text: line.text || line.cue || '',
          prevText: oldLine.text || oldLine.cue || '',
        });
      }
      return { ...line, id: oldLine.id };
    });

    for (const oldIndex of lineAlign.oldOnly) {
      stats.removed += 1;
      const line = oldLines[oldIndex];
      changes.push({ kind: 'removed', beat: beatTitle, text: line.text || line.cue || '' });
    }

    return { ...beat, id: oldBeat.id, lines };
  });

  for (const oldIndex of beatAlign.oldOnly) {
    const beat = oldBeats[oldIndex];
    stats.beatsRemoved += 1;
    for (const line of beat.lines || []) {
      stats.removed += 1;
      changes.push({
        kind: 'removed',
        beat: beat.title || '未命名分镜',
        text: line.text || line.cue || '',
      });
    }
  }

  return {
    scene: { ...nextScene, id: oldScene.id, beats },
    stats,
    changes,
    metaChanges,
  };
}
