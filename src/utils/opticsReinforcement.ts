import type { PracticeState, SelfRating, StudyPaper, StudyQuestion } from '../types/study';
import type { SrsStateMap } from './srsStore';

export type Exam100Preset = 'balanced' | 'fresnel_aperture' | 'weak_unseen';

export interface Exam100Section {
  key: 'sec1' | 'sec2';
  title: string;
  scoreEach: number;
  count: number;
  startIdx: number;
  endIdx: number;
}

export interface StandardExam100Deck {
  id: number;
  preset: Exam100Preset;
  presetLabel: string;
  title: string;
  totalScore: number;
  sections: Exam100Section[];
  questionIds: string[];
}

export interface ReinforceEntry {
  uid: string;
  role: 'retry' | 'related';
  originId: string;
  repeatIndex?: number;
  repeatTotal?: number;
  tag: string;
  reasons: string[];
  question: StudyQuestion;
}

export interface ReinforceAttemptState {
  selected: string[];
  submitted: boolean;
  rating?: SelfRating;
  note?: string;
  showAns?: boolean;
}

export interface StoredReinforceEntry {
  uid: string;
  role: 'retry' | 'related';
  originId: string;
  repeatIndex?: number;
  repeatTotal?: number;
  tag: string;
  reasons: string[];
  questionId: string;
}

export interface StoredDeckReinforcement {
  cleared?: boolean;
  seq: number;
  entries: StoredReinforceEntry[];
  attempts: Record<string, ReinforceAttemptState>;
}

export type StoredReinforcementMap = Record<string, StoredDeckReinforcement>;

export const REINF_STORAGE_KEY = 'optics-study-reinf-v2';
export const SHUFFLE_STORAGE_KEY = 'optics-study-shuffle-v1';

export const EXAM_100_PRESET_META: Array<{
  id: Exam100Preset;
  label: string;
  desc: string;
}> = [
  {
    id: 'balanced',
    label: 'A1/A2/A3 均衡全真卷',
    desc: '按 9 套专题卷均匀抽题，完整覆盖远场主极大、菲涅耳缺级劈裂与有限孔径模糊学习',
  },
  {
    id: 'fresnel_aperture',
    label: 'A2 菲涅耳与 A3 光圈重心卷',
    desc: '按核心难点分布，将约三分之二题量集中在菲涅耳劈裂、有限光圈反演与待测实验诊断',
  },
  {
    id: 'weak_unseen',
    label: '错题与未刷优先冲刺',
    desc: '优先抽取错题本与尚未练习过的新题，集中查漏补缺',
  },
];

export function loadShuffleEnabled(): boolean {
  try {
    const raw = window.localStorage.getItem(SHUFFLE_STORAGE_KEY);
    if (raw === '0' || raw === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

export function saveShuffleEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(SHUFFLE_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // ignore storage errors
  }
}

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function isOpticsMcq(q: StudyQuestion): boolean {
  return (q.type === '单选题' || q.type === '多选题') && q.options.length > 0;
}

function isExactMatch(selected: string[], answerKeys: string[]): boolean {
  if (!answerKeys.length || !selected.length) return false;
  return [...selected].sort().join('') === [...answerKeys].sort().join('');
}

function isWrongNow(q: StudyQuestion, st: PracticeState): boolean {
  if (st.selfRatings[q.id] === 'missed') return true;
  if (isOpticsMcq(q) && st.submittedKeys[q.id]) {
    const sel = st.selectedOptions[q.id] ?? [];
    if (sel.length > 0 && !isExactMatch(sel, q.answerKeys)) return true;
  }
  const latest = st.attemptHistory[q.id]?.[0];
  return Boolean(latest && (latest.isCorrect === false || latest.selfRating === 'missed'));
}

function isUnseen(q: StudyQuestion, st: PracticeState): boolean {
  return (
    !st.doneKeys[q.id] &&
    !st.submittedKeys[q.id] &&
    !st.selfRatings[q.id] &&
    (st.attemptHistory[q.id]?.length ?? 0) === 0
  );
}

function isFresnelOrAperture(q: StudyQuestion): boolean {
  return q.paperId >= 3;
}

function pickByPreset(
  pool: StudyQuestion[],
  count: number,
  preset: Exam100Preset,
  st: PracticeState,
  usedIds: Set<string>,
): StudyQuestion[] {
  const avail = pool.filter((q) => !usedIds.has(q.id));
  if (avail.length <= count) {
    const out = shuffle(avail);
    out.forEach((q) => usedIds.add(q.id));
    return out;
  }

  let picked: StudyQuestion[] = [];
  if (preset === 'fresnel_aperture') {
    const focusTarget = Math.round(count * 0.67);
    const focusPool = shuffle(avail.filter(isFresnelOrAperture));
    const otherPool = shuffle(avail.filter((q) => !isFresnelOrAperture(q)));
    picked = [...focusPool.slice(0, focusTarget), ...otherPool.slice(0, count - focusTarget)];
  } else if (preset === 'balanced') {
    const byPaper = new Map<number, StudyQuestion[]>();
    for (const q of shuffle(avail)) {
      const list = byPaper.get(q.paperId) ?? [];
      list.push(q);
      byPaper.set(q.paperId, list);
    }
    const keys = shuffle(Array.from(byPaper.keys()));
    let round = 0;
    while (picked.length < count && round < 20) {
      let added = false;
      for (const pid of keys) {
        const list = byPaper.get(pid)!;
        if (round < list.length && picked.length < count) {
          picked.push(list[round]);
          added = true;
        }
      }
      if (!added) break;
      round += 1;
    }
  } else {
    const wrongPool = shuffle(avail.filter((q) => isWrongNow(q, st)));
    const unseenPool = shuffle(avail.filter((q) => !isWrongNow(q, st) && isUnseen(q, st)));
    const restPool = shuffle(avail.filter((q) => !isWrongNow(q, st) && !isUnseen(q, st)));
    picked = [...wrongPool, ...unseenPool, ...restPool].slice(0, count);
  }

  if (picked.length < count) {
    const chosen = new Set(picked.map((q) => q.id));
    const fill = shuffle(avail.filter((q) => !chosen.has(q.id))).slice(0, count - picked.length);
    picked.push(...fill);
  }

  picked.forEach((q) => usedIds.add(q.id));
  return picked;
}

/**
 * Generates a 100-point standard optics exam paper:
 * 一、选择题 (20 × 2 = 40 分)
 * 二、推导与实验诊断题 (6 × 10 = 60 分)
 */
export function buildStandardExam100(
  allQuestions: StudyQuestion[],
  practiceState: PracticeState,
  preset: Exam100Preset,
  deckId: number,
): StandardExam100Deck {
  const used = new Set<string>();
  const mcqPool = allQuestions.filter((q) => isOpticsMcq(q));
  const openPool = allQuestions.filter((q) => !isOpticsMcq(q));

  const sec1Qs = pickByPreset(mcqPool, 20, preset, practiceState, used);
  const sec2Qs = pickByPreset(openPool, 6, preset, practiceState, used);
  const combined = [...sec1Qs, ...sec2Qs];
  const presetMeta = EXAM_100_PRESET_META.find((p) => p.id === preset) ?? EXAM_100_PRESET_META[0];

  const sections: Exam100Section[] = [
    {
      key: 'sec1',
      title: `一、选择题 · ${sec1Qs.length}×2分`,
      scoreEach: 2,
      count: sec1Qs.length,
      startIdx: 0,
      endIdx: sec1Qs.length - 1,
    },
    {
      key: 'sec2',
      title: `二、推导与诊断题 · ${sec2Qs.length}×10分`,
      scoreEach: 10,
      count: sec2Qs.length,
      startIdx: sec1Qs.length,
      endIdx: combined.length - 1,
    },
  ];

  const totalScore = sec1Qs.length * 2 + sec2Qs.length * 10;

  return {
    id: deckId,
    preset,
    presetLabel: presetMeta.label,
    title: `考场 100 分全真卷 · ${presetMeta.label}`,
    totalScore,
    sections,
    questionIds: combined.map((q) => q.id),
  };
}

export function loadStoredReinforcementMap(): StoredReinforcementMap {
  try {
    const raw = window.localStorage.getItem(REINF_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as StoredReinforcementMap;
  } catch {
    return {};
  }
}

export function saveStoredReinforcementMap(map: StoredReinforcementMap): void {
  try {
    window.localStorage.setItem(REINF_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export function serializeReinforceEntries(entries: ReinforceEntry[]): StoredReinforceEntry[] {
  return entries.map((e) => ({
    uid: e.uid,
    role: e.role,
    originId: e.originId,
    repeatIndex: e.repeatIndex,
    repeatTotal: e.repeatTotal,
    tag: e.tag,
    reasons: e.reasons,
    questionId: e.question.id,
  }));
}

export function hydrateReinforceEntries(
  stored: StoredReinforceEntry[],
  qById: Map<string, StudyQuestion>,
): ReinforceEntry[] {
  const out: ReinforceEntry[] = [];
  for (const item of stored) {
    const q = qById.get(item.questionId);
    if (!q) continue;
    out.push({
      uid: item.uid,
      role: item.role,
      originId: item.originId,
      repeatIndex: item.repeatIndex,
      repeatTotal: item.repeatTotal,
      tag: item.tag,
      reasons: Array.isArray(item.reasons) ? item.reasons : [],
      question: q,
    });
  }
  return out;
}

function findRelatedOpticsQuestions(
  wrongQ: StudyQuestion,
  allQuestions: StudyQuestion[],
  excludedIds: Set<string>,
  maxRelated = 4,
): Array<{ question: StudyQuestion; reasons: string[]; score: number }> {
  const wrongDocs = new Set(wrongQ.provenance.map((a) => a.docId));
  const scored: Array<{ question: StudyQuestion; reasons: string[]; score: number }> = [];

  for (const cand of allQuestions) {
    if (cand.id === wrongQ.id || excludedIds.has(cand.id)) continue;
    let score = 0;
    const reasons: string[] = [];

    if (cand.proofNode && wrongQ.proofNode && cand.proofNode === wrongQ.proofNode) {
      score += 5;
      reasons.push(`同证明节点 · ${cand.proofNode}`);
    }
    if (cand.moduleTag && wrongQ.moduleTag && cand.moduleTag === wrongQ.moduleTag) {
      score += 3;
      reasons.push(`同专题模块 · ${cand.moduleTag}`);
    }
    if (cand.paperId === wrongQ.paperId) {
      score += 2;
      if (reasons.length === 0) reasons.push(`同专题卷 · Paper ${cand.paperId}`);
    }
    const sharedDoc = cand.provenance.find((a) => a.role !== '主报告原文' && wrongDocs.has(a.docId));
    if (sharedDoc) {
      score += 2;
      reasons.push(`同教材溯源 · ${sharedDoc.docTitle.slice(0, 14)}`);
    }

    if (score >= 3) {
      scored.push({ question: cand, reasons: reasons.slice(0, 2), score });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.question.paperId - b.question.paperId);
  return scored.slice(0, maxRelated);
}

function interleavePendingReinforce(
  pending: ReinforceEntry[],
  prevTailKey?: string,
  prevTailRunLen = 0,
): ReinforceEntry[] {
  if (pending.length <= 1) return pending;

  interface Bucket {
    baseKey: string;
    isRetry: boolean;
    items: ReinforceEntry[];
    lastPlacedAt: number;
    priority: number;
  }

  const map = new Map<string, Bucket>();
  pending.forEach((entry, idx) => {
    const baseKey = entry.question.id;
    let b = map.get(baseKey);
    if (!b) {
      b = {
        baseKey,
        isRetry: entry.role === 'retry',
        items: [],
        lastPlacedAt: -1000,
        priority: idx,
      };
      map.set(baseKey, b);
    }
    b.items.push(entry);
    if (entry.role === 'retry') b.isRetry = true;
  });

  for (const b of map.values()) {
    if (b.items.length > 1) {
      b.items.sort((a, c) => (a.repeatIndex ?? 99) - (c.repeatIndex ?? 99));
    }
  }

  const buckets = Array.from(map.values());
  const total = pending.length;
  const out: ReinforceEntry[] = [];
  let lastKey = prevTailKey ?? '';
  let runLen = prevTailRunLen;

  for (let step = 0; step < total; step += 1) {
    const remaining = total - step;
    const nonEmpty = buckets.filter((b) => b.items.length > 0);
    if (nonEmpty.length === 0) break;

    const diffFromLast = nonEmpty.filter((b) => b.baseKey !== lastKey);
    const safeFromTriple = nonEmpty.filter((b) => !(b.baseKey === lastKey && runLen >= 2));
    const pool =
      diffFromLast.length > 0 ? diffFromLast : safeFromTriple.length > 0 ? safeFromTriple : nonEmpty;

    const dueRetries = pool.filter((b) => {
      if (!b.isRetry) return false;
      const k = b.items.length;
      if (k >= Math.ceil(remaining / 2)) return true;
      const idealGap = Math.max(2, Math.floor(remaining / (k + 1)));
      if (b.lastPlacedAt < 0) {
        const hasRelated = pool.some((x) => !x.isRetry);
        return !hasRelated || step >= Math.min(2, idealGap);
      }
      return step - b.lastPlacedAt >= idealGap;
    });

    let chosen: Bucket;
    if (dueRetries.length > 0) {
      dueRetries.sort((a, b) => b.items.length - a.items.length || a.lastPlacedAt - b.lastPlacedAt);
      chosen = dueRetries[0];
    } else {
      const relPool = pool.filter((b) => !b.isRetry);
      if (relPool.length > 0) {
        relPool.sort((a, b) => a.priority - b.priority);
        chosen = relPool[0];
      } else {
        pool.sort((a, b) => b.items.length - a.items.length || a.lastPlacedAt - b.lastPlacedAt);
        chosen = pool[0];
      }
    }

    const next = chosen.items.shift()!;
    chosen.lastPlacedAt = step;
    out.push(next);
    if (chosen.baseKey === lastKey) {
      runLen += 1;
    } else {
      lastKey = chosen.baseKey;
      runLen = 1;
    }
  }

  return out;
}

/**
 * Appends 3 interleaved original-question retries + up to 4 related same-proof-node /
 * same-module questions while pinning already-viewed or answered entries in place.
 */
export function appendReinforcementForMisses(opts: {
  missedList: StudyQuestion[];
  allQuestions: StudyQuestion[];
  baseDeckIds: Set<string>;
  existingQueue: ReinforceEntry[];
  attemptMap: Record<string, ReinforceAttemptState>;
  seqStart: number;
  pinnedQueueIndex?: number;
  allowRetrigger?: boolean;
}): {
  nextQueue: ReinforceEntry[];
  nextSeq: number;
  addedRepeats: number;
  addedRelated: number;
} {
  const {
    missedList,
    allQuestions,
    baseDeckIds,
    existingQueue,
    attemptMap,
    pinnedQueueIndex,
    allowRetrigger = false,
  } = opts;

  let seq = opts.seqStart;
  if (missedList.length === 0) {
    return { nextQueue: existingQueue, nextSeq: seq, addedRepeats: 0, addedRelated: 0 };
  }

  const frozenCount =
    pinnedQueueIndex !== undefined && pinnedQueueIndex >= 0
      ? Math.min(existingQueue.length, pinnedQueueIndex + 1)
      : 0;

  const frozenPrefix = existingQueue.slice(0, frozenCount);
  const lockedAfter: ReinforceEntry[] = [];
  const pending: ReinforceEntry[] = [];

  for (let i = frozenCount; i < existingQueue.length; i += 1) {
    const entry = existingQueue[i];
    const st = attemptMap[entry.uid];
    if (st?.submitted || st?.rating) {
      lockedAfter.push(entry);
    } else {
      pending.push(entry);
    }
  }
  const locked = [...frozenPrefix, ...lockedAfter];

  const usedRelatedIds = new Set<string>(baseDeckIds);
  for (const e of existingQueue) {
    usedRelatedIds.add(e.question.id);
  }

  const newItems: ReinforceEntry[] = [];
  let addedRepeats = 0;
  let addedRelated = 0;

  for (const wrongQ of missedList) {
    const alreadyTriggered = existingQueue.some(
      (e) => e.originId === wrongQ.id && e.role === 'retry',
    );
    if (alreadyTriggered && !allowRetrigger) continue;

    const repeatCount = allowRetrigger ? 2 : 3;
    const batch: ReinforceEntry[] = [];

    for (let repIdx = 1; repIdx <= repeatCount; repIdx += 1) {
      seq += 1;
      batch.push({
        uid: `rf-retry-${wrongQ.id}-r${repIdx}-${seq}`,
        role: 'retry',
        originId: wrongQ.id,
        repeatIndex: repIdx,
        repeatTotal: repeatCount,
        tag: allowRetrigger
          ? `原题再刷 ${repIdx}/${repeatCount}`
          : `原题重刷 ${repIdx}/${repeatCount}`,
        reasons: [
          allowRetrigger
            ? `强化区再错原题重练 · 第 ${repIdx}/${repeatCount} 遍`
            : `错题原题乱序重刷 · 第 ${repIdx}/${repeatCount} 遍`,
        ],
        question: wrongQ,
      });
      addedRepeats += 1;
    }

    const relatedMatches = findRelatedOpticsQuestions(wrongQ, allQuestions, usedRelatedIds, 4);
    for (const rel of relatedMatches) {
      seq += 1;
      usedRelatedIds.add(rel.question.id);
      batch.push({
        uid: `rf-rel-${wrongQ.id}-${rel.question.id}-${seq}`,
        role: 'related',
        originId: wrongQ.id,
        tag: rel.reasons[0] ?? wrongQ.moduleTag,
        reasons: rel.reasons,
        question: rel.question,
      });
      addedRelated += 1;
    }

    newItems.push(...batch);
  }

  if (newItems.length === 0) {
    return { nextQueue: existingQueue, nextSeq: seq, addedRepeats: 0, addedRelated: 0 };
  }

  let prevKey = '';
  let prevRun = 0;
  for (const it of locked) {
    if (it.question.id === prevKey) prevRun += 1;
    else {
      prevKey = it.question.id;
      prevRun = 1;
    }
  }

  const interleaved = interleavePendingReinforce([...pending, ...newItems], prevKey, prevRun);

  return {
    nextQueue: [...locked, ...interleaved],
    nextSeq: seq,
    addedRepeats,
    addedRelated,
  };
}

export function downloadTextFile(fileName: string, content: string, mime = 'text/markdown;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function buildWrongBookMarkdown(
  wrongQuestions: StudyQuestion[],
  practice: PracticeState,
  papers: StudyPaper[],
): string {
  const today = new Date().toISOString().slice(0, 10);
  const paperTitleMap = new Map(papers.map((p) => [p.id, `${p.code} · ${p.title}`]));
  const grouped = new Map<number, StudyQuestion[]>();
  for (const q of wrongQuestions) {
    const list = grouped.get(q.paperId) ?? [];
    list.push(q);
    grouped.set(q.paperId, list);
  }

  const lines: string[] = [
    `# 光学衍射证明与诊断错题本导出 · ${today}`,
    '',
    `> 共计 **${wrongQuestions.length}** 道待巩固错题 · 来源：光学刷题工作台`,
    '',
  ];

  for (const p of papers) {
    const qs = grouped.get(p.id);
    if (!qs || qs.length === 0) continue;
    lines.push(`## ${paperTitleMap.get(p.id) ?? `Paper ${p.id}`} · ${qs.length} 题`, '');
    qs.forEach((q, idx) => {
      const sel = practice.selectedOptions[q.id];
      const draft = (practice.selfDrafts[q.id] || practice.selfNotes[q.id] || '').trim();
      lines.push(`### ${idx + 1}. [${q.id}] ${q.title} · ${q.type}`, '');
      lines.push(q.stemMarkdown.trim(), '');
      if (q.options.length > 0) {
        q.options.forEach((o) => lines.push(`- **${o.key}.** ${o.text}`));
        lines.push('');
      }
      if (sel && sel.length > 0) {
        lines.push(`- **我的错选，原题序号**：\`${sel.join('')}\``);
      }
      if (draft) {
        lines.push(`- **我的推导草稿与笔记**：${draft}`);
      }
      if (q.answerKeys.length > 0) {
        lines.push(`- **参考答案**：\`${q.answerKeys.join('')}\``);
      }
      lines.push('', '**参考解析**', '', q.answerMarkdown.trim(), '');
      if (q.provenance.length > 0) {
        const loc = q.provenance.map((a) => `${a.role} ${a.docTitle} 第 ${a.page} 页`).join('；');
        lines.push(`> 溯源依据：${loc}`, '');
      }
      lines.push('---', '');
    });
  }

  return lines.join('\n');
}

export function buildNotesMarkdown(
  allQuestions: StudyQuestion[],
  practice: PracticeState,
  papers: StudyPaper[],
): string {
  const today = new Date().toISOString().slice(0, 10);
  const paperMap = new Map(papers.map((p) => [p.id, `${p.code} · ${p.title}`]));
  const noted = allQuestions.filter((q) => {
    const t = (practice.selfDrafts[q.id] || practice.selfNotes[q.id] || '').trim();
    return t.length > 0 || Boolean(practice.bookmarkedKeys[q.id]);
  });

  const lines: string[] = [
    `# 光学衍射刷题笔记与收藏汇总 · ${today}`,
    '',
    `> 共收录 **${noted.length}** 道含个人笔记或收藏标记的题目 · 来源：光学刷题工作台`,
    '',
  ];

  noted.forEach((q, idx) => {
    const note = (practice.selfDrafts[q.id] || practice.selfNotes[q.id] || '').trim();
    lines.push(
      `## ${idx + 1}. [${q.id}] ${q.title} · ${paperMap.get(q.paperId) ?? `Paper ${q.paperId}`}`,
      '',
    );
    lines.push(q.stemMarkdown.trim(), '');
    if (note) {
      lines.push('**我的笔记与推导草稿**', '', note, '');
    }
    if (q.provenance.length > 0) {
      const loc = q.provenance.map((a) => `${a.docTitle} P.${a.page}`).join('；');
      lines.push(`> 溯源位置：${loc}`, '');
    }
    lines.push('---', '');
  });

  return lines.join('\n');
}

export function buildStandardExam100Markdown(
  deck: StandardExam100Deck,
  questions: StudyQuestion[],
): string {
  const today = new Date().toISOString().slice(0, 10);
  const lines: string[] = [
    '# 光学衍射证明与实验诊断 · 考场 100 分全真模拟卷',
    '',
    `- **组卷策略**：${deck.presetLabel}`,
    `- **生成日期**：${today}`,
    `- **题量与满分**：共 ${questions.length} 题，满分 ${deck.totalScore} 分，建议限时 90 至 120 分钟作答`,
    '',
    '---',
    '',
  ];

  for (const sec of deck.sections) {
    lines.push(`## ${sec.title}`, '');
    const slice = questions.slice(sec.startIdx, sec.endIdx + 1);
    slice.forEach((q, idx) => {
      const globalNum = sec.startIdx + idx + 1;
      lines.push(`### 第 ${globalNum} 题 · ${sec.scoreEach} 分 · ${q.type} · ${q.id}`, '');
      lines.push(q.stemMarkdown.trim(), '');
      if (q.options.length > 0) {
        q.options.forEach((o) => lines.push(`- **${o.key}.** ${o.text}`));
        lines.push('');
      }
    });
  }

  lines.push('---', '', '# 附：参考答案与完整解析', '');
  questions.forEach((q, idx) => {
    lines.push(
      `### 第 ${idx + 1} 题解析 · ${q.id}${q.answerKeys.length ? ` · 参考答案 ${q.answerKeys.join('')}` : ''}`,
      '',
    );
    lines.push(q.answerMarkdown.trim(), '', '---', '');
  });

  return lines.join('\n');
}

export function buildAiTutorPrompt(
  q: StudyQuestion,
  practice: PracticeState,
  shuffledNote?: string,
): string {
  const parts: string[] = [
    '我正在系统学习双缝与多缝衍射报告的 A1 远场主极大、A2 菲涅耳区缺级劈裂与 A3 有限光圈反演专题，请逐行讲透下面这道题的推导前提、关键技巧、易错点以及对应的光学教材定理：',
    '',
    `题目信息：${q.id} · ${q.title} · ${q.type} · ${q.moduleTag} · ${q.proofNode}`,
    `题干：\n${q.stemMarkdown.trim()}`,
  ];
  if (q.options.length > 0) {
    parts.push('选项原题顺序：', ...q.options.map((o) => `${o.key}. ${o.text}`));
  }
  const sel = practice.selectedOptions[q.id];
  if (sel && sel.length > 0) {
    parts.push(`我的作答：选了 ${sel.join('')}${shuffledNote ? `，${shuffledNote}` : ''}`);
  }
  const draft = (practice.selfDrafts[q.id] || practice.selfNotes[q.id] || '').trim();
  if (draft) {
    parts.push(`我的推导草稿：${draft}`);
  }
  if (q.answerKeys.length > 0) {
    parts.push(`参考答案：${q.answerKeys.join('')}`);
  }
  if (q.provenance.length > 0) {
    parts.push(
      `溯源依据：${q.provenance.map((a) => `${a.role} ${a.docTitle} P.${a.page}`).join('；')}`,
    );
  }
  return parts.join('\n');
}

export interface UnifiedBackupPayloadV2 {
  schemaVersion: 2;
  exportedAt: string;
  app: 'optics-study-studio';
  practice: PracticeState;
  srsState: SrsStateMap;
  examDate: string;
  reinforcement: StoredReinforcementMap;
}

export function serializeUnifiedBackup(payload: Omit<UnifiedBackupPayloadV2, 'schemaVersion' | 'exportedAt' | 'app'>): string {
  const full: UnifiedBackupPayloadV2 = {
    schemaVersion: 2,
    exportedAt: new Date().toISOString(),
    app: 'optics-study-studio',
    ...payload,
  };
  return JSON.stringify(full, null, 2);
}

export function parseUnifiedBackup(rawText: string): {
  ok: boolean;
  message: string;
  practice?: Partial<PracticeState>;
  srsState?: SrsStateMap;
  examDate?: string;
  reinforcement?: StoredReinforcementMap;
} {
  try {
    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') {
      return { ok: false, message: '备份文件格式不正确，无法解析 JSON 对象' };
    }
    // v2 unified schema
    if (parsed.schemaVersion === 2 && parsed.practice && typeof parsed.practice === 'object') {
      return {
        ok: true,
        message: '已导入完整进度备份，含刷题记录、SRS 复习周期、倒计时与强化队列',
        practice: parsed.practice as Partial<PracticeState>,
        srsState:
          parsed.srsState && typeof parsed.srsState === 'object'
            ? (parsed.srsState as SrsStateMap)
            : undefined,
        examDate: typeof parsed.examDate === 'string' ? parsed.examDate : undefined,
        reinforcement:
          parsed.reinforcement && typeof parsed.reinforcement === 'object'
            ? (parsed.reinforcement as StoredReinforcementMap)
            : undefined,
      };
    }
    // v1 legacy practice-only schema
    if (parsed.doneKeys || parsed.selectedOptions || parsed.paperSubmissions) {
      return {
        ok: true,
        message: '已导入兼容版刷题进度备份',
        practice: parsed as Partial<PracticeState>,
      };
    }
    return { ok: false, message: '未识别到有效的光学刷题进度字段' };
  } catch {
    return { ok: false, message: 'JSON 解析失败，请确认导入的是正确的备份文件' };
  }
}
