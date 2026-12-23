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
    label: '全专题均衡全真卷',
    desc: '按全套专题卷均匀抽题，覆盖全局流程、远场主极大、菲涅耳缺级劈裂、变距与透镜调控、反相区偏移及全部图表考点',
  },
  {
    id: 'fresnel_aperture',
    label: '菲涅耳与光圈反演重心卷',
    desc: '按核心难点分布，将约三分之二题量集中在菲涅耳区缺级极大消失、光圈反演与光学标定实验设计',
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

interface OpticsKnowledgeNode {
  id: string;
  label: string;
  patterns: RegExp[];
  coreKeywords: string[];
}

const OPTICS_KNOWLEDGE_TAXONOMY: readonly OpticsKnowledgeNode[] = [
  {
    id: 'opt-fresnel-num',
    label: '菲涅尔数与远场近场判据',
    patterns: [
      /(菲涅尔数|F_a|F_d|双尺度|远场条件|夫琅禾费.*误差上界|拉格朗日余项|a\^2\/\(\\lambda D\)|光程.*泰勒展开)/i,
    ],
    coreKeywords: ['菲涅尔数', '夫琅禾费', '远场', '近场', '拉格朗日余项', '单缝'],
  },
  {
    id: 'opt-farfield-shift',
    label: '多缝远场主极大偏移与驻点方程',
    patterns: [
      /(主极大.*偏移|驻点方程|g_\\ell|g_k|\\Delta\\phi|向中央|向外侧|旁瓣.*不对称|tan x_m|N\\cot|余切|一阶偏移公式|三次修正)/i,
    ],
    coreKeywords: ['主极大', '偏移', '驻点方程', '旁瓣', '余切', '多缝'],
  },
  {
    id: 'opt-complex-pade',
    label: '复分支点、收敛半径与帕德逼近',
    patterns: [
      /(分支点|收敛半径|帕德|Froissart|Nuttall|Stahl|拉格朗日反演|拉普拉斯极限|开普勒|幂级数.*发散|虚假.*极点|y_\{\\mathrm\{br\}\}|复平面|解分支)/i,
    ],
    coreKeywords: ['分支点', '收敛半径', '帕德', '幂级数', '拉格朗日反演', '复平面'],
  },
  {
    id: 'opt-missing-split',
    label: '单缝零点缺级与较小极大消失',
    patterns: [
      /(缺级|劈裂|内侧.*极大|s_0\^4|8\s*q_2\^3|四次多项式|斯帕罗|Sparrow|临界宽度|较小极大.*消失|4\.899|一阶与二阶导数同时为零)/i,
    ],
    coreKeywords: ['缺级', '较小极大', '劈裂', '斯帕罗', '临界宽度', '四次多项式'],
  },
  {
    id: 'opt-fresnel-tau',
    label: '有限距离两缝中心错开与菲涅尔偏移',
    patterns: [
      /(\\tau|中心错开|球面波|光源到双缝中点的距离|会聚透镜|薄透镜|焦距|凹透镜|傅里叶焦面|改变距离|N\s*=\s*3|塔尔博特|冷中子|Zeilinger|Sanz|z_m\^2|菲涅尔衍射)/i,
    ],
    coreKeywords: ['中心错开', '球面波', '透镜', '焦距', '菲涅尔', '改变距离', '多缝', '冷中子'],
  },
  {
    id: 'opt-dark-fringe',
    label: '暗纹光强分解与退相干排查',
    patterns: [
      /(暗纹光强|三项表达式|150 条|两缝宽度不等|杂散.*背景|I_T|退相干|暗纹.*大于零|暗纹确定)/i,
    ],
    coreKeywords: ['暗纹', '杂散', '退相干', '三项表达式', '两缝宽度不等'],
  },
  {
    id: 'opt-aperture-conv',
    label: '光圈卷积核、滑动平均与对比度反相',
    patterns: [
      /(卷积核|h_\\varphi|h_w|h_0|H_\\varphi|H_0|示性函数|变分法基本引理|滑动平均|传递函数|对比度.*反相|明暗条纹互换|w\s*>\s*\\Delta x|点扩散|阶连续可微)/i,
    ],
    coreKeywords: ['卷积核', '滑动平均', '传递函数', '明暗条纹互换', '光圈', '点扩散'],
  },
  {
    id: 'opt-aperture-shift',
    label: '光圈较宽时亮暗纹反方向偏移与拟合',
    patterns: [
      /(相反方向偏移|亮纹.*暗纹.*中点|\\overline\{\\Delta\\phi|4\.09|全曲线拟合|整条曲线拟合|w_\{\\mathrm\{eff\}\}|纯余弦|零级漂移)/i,
    ],
    coreKeywords: ['亮纹', '暗纹', '中点', '整条曲线拟合', '相反方向偏移'],
  },
  {
    id: 'opt-variable-slit',
    label: '可变双缝与空间相干对比度衰减',
    patterns: [
      /(可变双缝|特征函数|M\(\\phi\)|对比度.*降至零|范西特|泽尼克|迈克尔逊可见度|复相干度|空间相干|对比度首次归零)/i,
    ],
    coreKeywords: ['可变双缝', '特征函数', '对比度', '相干度', '迈克尔逊', '范西特'],
  },
  {
    id: 'opt-fourier-analysis',
    label: '傅里叶变换、带限性与伯恩斯坦不等式',
    patterns: [
      /(傅里叶变换|伯恩斯坦|Bernstein|带限|三个支集|0\s*<\s*\\eta\s*<\s*0\.5|调制传递函数|MTF|有限区间取到|无限次可微)/i,
    ],
    coreKeywords: ['傅里叶变换', '伯恩斯坦', '带限', '支集', '调制传递函数'],
  },
  {
    id: 'opt-math-tools',
    label: '实分析与复分析证明不等式',
    patterns: [
      /(拉盖尔|Laguerre|柯西-施瓦茨|积分三角不等式|对数凹|微积分基本定理|四种数学工具|常用数学工具|\\mathrm\{e\}\^\{\\mathrm\{j\}u\}\s*-\s*1)/i,
    ],
    coreKeywords: ['拉盖尔', '柯西-施瓦茨', '对数凹', '不等式', '微积分基本定理'],
  },
  {
    id: 'opt-detector-noise',
    label: '探测器噪声方差、量化与电路响应',
    patterns: [
      /(光电二极管|噪声方差|16 位|模数转换|饱和上限|时间常数|\\tau_\{\\mathrm\{RC\}\}|扫速|高速扫描|波形拉宽|防饱和)/i,
    ],
    coreKeywords: ['光电二极管', '噪声方差', '模数转换', '时间常数', '扫速', '饱和'],
  },
  {
    id: 'opt-fitting-stats',
    label: '加权最小二乘、信息准则与统计检验',
    patterns: [
      /(最小二乘|Levenberg|Marquardt|AIC|BIC|交叉验证|留出|置换检验|逐步加入|残差.*差异|方差倒数加权|曲线拟合)/i,
    ],
    coreKeywords: ['最小二乘', 'AIC', 'BIC', '交叉验证', '置换检验', '残差'],
  },
  {
    id: 'opt-param-ident',
    label: '参数辨识、费雪信息与舒尔补正交约束',
    patterns: [
      /(剖面似然|费雪信息|舒尔补|正交约束|方差膨胀因子|模糊回归|高斯隶属度|残差项.*卷积前|R_0\s*>\s*0|联合估计|岭正则)/i,
    ],
    coreKeywords: ['剖面似然', '费雪信息', '舒尔补', '模糊回归', '方差膨胀因子', '高斯隶属度'],
  },
  {
    id: 'opt-uncertainty',
    label: '不确定度传播、蒙特卡洛与 En 判据',
    patterns: [
      /(不确定度|E_n|蒙特卡洛|单距离反推|来源分解|JCGM|GUM)/i,
    ],
    coreKeywords: ['不确定度', '蒙特卡洛', 'GUM', '来源分解'],
  },
  {
    id: 'opt-calibration-exp',
    label: '实验标定、刀口测宽与增补验证设计',
    patterns: [
      /(刀口|显微镜|波长.*刻度|铭牌|激光安全|变距离|实验机时|四项.*实验|标定.*实验|实验顺序)/i,
    ],
    coreKeywords: ['刀口', '显微镜', '标定', '实验设计', '变距离'],
  },
  {
    id: 'opt-global-flow',
    label: '全局流程、因果演变与模块衔接',
    patterns: [
      /(全局流程|最开始|下一步|随后变为|演变为|逻辑主线|研究路径|三项实验发现|引理链|先后顺序|状态转变|流程梳理)/i,
    ],
    coreKeywords: ['全局流程', '演变', '逻辑主线', '状态转变', '引理链', '先后顺序'],
  },
  {
    id: 'opt-appendix-lit',
    label: '文献对照、实验数据表与符号体系',
    patterns: [
      /(符号定义表|公式定义表|文献对照|40\s*个.*区间|n_\{\\mathrm\{obs\}\}|中灵敏度档|低灵敏度档|阶段性.*E_n|消融对比|PASCO\s*Capstone)/i,
    ],
    coreKeywords: ['符号定义表', '公式定义表', '文献对照', '40 个', '阶段性', '消融对比'],
  },
] as const;

const OPTICS_NODE_BY_ID: Record<string, OpticsKnowledgeNode> = Object.fromEntries(
  OPTICS_KNOWLEDGE_TAXONOMY.map((n) => [n.id, n]),
);

interface OpticsQuestionProfile {
  categories: string[];
  keywords: Set<string>;
  nonReportDocs: Set<string>;
  allDocs: Set<string>;
  figureIds: Set<string>;
  figureLabelById: Map<string, string>;
}

const opticsProfileCache = new Map<string, OpticsQuestionProfile>();

function classifyOpticsQuestion(q: StudyQuestion): OpticsQuestionProfile {
  const cached = opticsProfileCache.get(q.id);
  if (cached) return cached;

  const hay = [
    q.title,
    q.moduleTag,
    q.proofNode,
    q.flowStage ?? '',
    q.stemMarkdown,
    q.options.map((o) => o.text).join(' '),
    q.answerMarkdown.slice(0, 320),
    (q.figures ?? []).map((f) => `${f.label} ${f.caption}`).join(' '),
  ].join(' ');
  const hayLower = hay.toLowerCase();

  const scored: Array<{ id: string; sc: number }> = [];
  for (const node of OPTICS_KNOWLEDGE_TAXONOMY) {
    let sc = 0;
    for (const pat of node.patterns) {
      if (pat.test(hay)) sc += 6;
    }
    for (const kw of node.coreKeywords) {
      if (hayLower.includes(kw.toLowerCase())) sc += 2;
    }
    if (sc >= 6) scored.push({ id: node.id, sc });
  }
  scored.sort((a, b) => b.sc - a.sc);
  const topSc = scored[0]?.sc ?? 0;
  const categories = scored
    .filter((c, idx) => idx === 0 || (idx < 3 && c.sc >= Math.max(8, topSc - 4)))
    .map((c) => c.id);

  const keywords = new Set<string>();
  for (const node of OPTICS_KNOWLEDGE_TAXONOMY) {
    for (const kw of node.coreKeywords) {
      if (hayLower.includes(kw.toLowerCase())) keywords.add(kw.toLowerCase());
    }
  }

  const nonReportDocs = new Set<string>();
  const allDocs = new Set<string>();
  for (const a of q.provenance) {
    allDocs.add(a.docId);
    if (a.role !== '主报告原文') nonReportDocs.add(a.docId);
  }

  const figureIds = new Set<string>();
  const figureLabelById = new Map<string, string>();
  for (const fig of q.figures ?? []) {
    figureIds.add(fig.id);
    figureLabelById.set(fig.id, fig.label);
  }

  const profile: OpticsQuestionProfile = {
    categories,
    keywords,
    nonReportDocs,
    allDocs,
    figureIds,
    figureLabelById,
  };
  opticsProfileCache.set(q.id, profile);
  return profile;
}

export interface QuestionConnectionItem {
  question: StudyQuestion;
  relationTag: string;
  reasons: string[];
  score: number;
}

export function findRelatedOpticsQuestions(
  wrongQ: StudyQuestion,
  allQuestions: StudyQuestion[],
  excludedIds: Set<string>,
  maxRelated = 3,
): Array<{ question: StudyQuestion; reasons: string[]; score: number }> {
  const wp = classifyOpticsQuestion(wrongQ);
  const wrongCatSet = new Set(wp.categories);
  const wrongIsMcq = isOpticsMcq(wrongQ);
  const explicitRelSet = new Set(wrongQ.relatedIds ?? []);
  const scored: Array<{ question: StudyQuestion; reasons: string[]; score: number }> = [];

  for (const cand of allQuestions) {
    if (cand.id === wrongQ.id || excludedIds.has(cand.id)) continue;
    const cp = classifyOpticsQuestion(cand);
    let score = 0;
    const reasons: string[] = [];

    if (wrongQ.prevStepId === cand.id) {
      score += 85;
      reasons.push('前置推导环节');
    } else if (wrongQ.nextStepId === cand.id) {
      score += 85;
      reasons.push('后续推进环节');
    } else if (explicitRelSet.has(cand.id) || (cand.relatedIds ?? []).includes(wrongQ.id)) {
      score += 75;
      reasons.push('直接关联考点');
    }

    const sharedFigs: string[] = [];
    for (const fid of cp.figureIds) {
      if (wp.figureIds.has(fid)) {
        sharedFigs.push(cp.figureLabelById.get(fid) ?? fid);
      }
    }
    if (sharedFigs.length > 0) {
      score += 62;
      reasons.push(`同图表考点 · ${sharedFigs.slice(0, 2).join(' / ')}`);
    }

    const sharedCats = cp.categories.filter((id) => wrongCatSet.has(id));
    if (sharedCats.length > 0) {
      score += 40 * Math.min(2, sharedCats.length);
      const lbl = OPTICS_NODE_BY_ID[sharedCats[0]]?.label ?? sharedCats[0];
      reasons.push(`同知识点 · ${lbl}`);
    }
    if (cand.proofNode && wrongQ.proofNode && cand.proofNode === wrongQ.proofNode) {
      score += 36;
      reasons.push(`同证明节点 · ${cand.proofNode}`);
    }
    if (cand.moduleTag && wrongQ.moduleTag && cand.moduleTag === wrongQ.moduleTag) {
      score += 24;
      reasons.push(`同专题模块 · ${cand.moduleTag}`);
    }
    const sharedDoc = cand.provenance.find(
      (a) => a.role !== '主报告原文' && wp.nonReportDocs.has(a.docId),
    );
    if (sharedDoc) {
      score += 14;
      reasons.push(`同教材溯源 · ${sharedDoc.docTitle.slice(0, 14)}`);
    }
    const sharedKws: string[] = [];
    for (const kw of cp.keywords) {
      if (wp.keywords.has(kw)) sharedKws.push(kw);
    }
    if (sharedKws.length > 0) {
      score += Math.min(20, sharedKws.length * 5);
      if (reasons.length === 0) {
        reasons.push(`核心词关联 · ${sharedKws.slice(0, 2).join(' / ')}`);
      }
    }

    if (score >= 16) {
      const typeBonus = wrongIsMcq && isOpticsMcq(cand) ? 6 : 0;
      const crossPaperBonus = cand.paperId !== wrongQ.paperId ? 4 : 0;
      scored.push({
        question: cand,
        reasons: reasons.slice(0, 2),
        score: score + typeBonus + crossPaperBonus,
      });
    }
  }

  scored.sort(
    (a, b) =>
      b.score - a.score ||
      Math.abs(a.question.paperId - wrongQ.paperId) - Math.abs(b.question.paperId - wrongQ.paperId),
  );
  return scored.slice(0, maxRelated);
}

/**
 * Computes structured navigation links for the on-card "关联题目与前后流程" panel:
 * explicit previous/next workflow steps plus up to 4 tightly matched related questions.
 */
export function getQuestionConnections(
  currentQ: StudyQuestion,
  allQuestions: StudyQuestion[],
  maxRelated = 4,
): {
  prevStep: StudyQuestion | null;
  nextStep: StudyQuestion | null;
  related: QuestionConnectionItem[];
} {
  const byId = new Map(allQuestions.map((q) => [q.id, q]));
  const prevStep = currentQ.prevStepId ? (byId.get(currentQ.prevStepId) ?? null) : null;
  const nextStep = currentQ.nextStepId ? (byId.get(currentQ.nextStepId) ?? null) : null;

  const excluded = new Set<string>([currentQ.id]);
  if (prevStep) excluded.add(prevStep.id);
  if (nextStep) excluded.add(nextStep.id);

  const matches = findRelatedOpticsQuestions(currentQ, allQuestions, excluded, maxRelated);
  const related: QuestionConnectionItem[] = matches.map((m) => ({
    question: m.question,
    relationTag: m.reasons[0] ?? '关联考点',
    reasons: m.reasons,
    score: m.score,
  }));

  return { prevStep, nextStep, related };
}

/**
 * Removes unattempted retry copies of a mastered question from the reinforcement queue
 * so redoing a wrong question and getting it right immediately cleans stale retries.
 */
export function resolvePendingRetriesForQuestion(
  existingQueue: ReinforceEntry[],
  attemptMap: Record<string, ReinforceAttemptState>,
  masteredQuestionId: string,
): { changed: boolean; nextQueue: ReinforceEntry[] } {
  const nextQueue = existingQueue.filter((entry) => {
    if (entry.role !== 'retry' || entry.originId !== masteredQuestionId) return true;
    const st = attemptMap[entry.uid];
    // Keep already-attempted retries in history; remove unattempted pending duplicates
    return Boolean(st?.submitted || st?.rating);
  });
  return {
    changed: nextQueue.length !== existingQueue.length,
    nextQueue,
  };
}

/**
 * Automatically backfills missing cross-paper related questions for any already-cached
 * wrong-question retries that currently have 0 related entries in localStorage.
 */
export function backfillMissingRelatedReinforcement(opts: {
  allQuestions: StudyQuestion[];
  baseDeckIds: Set<string>;
  existingQueue: ReinforceEntry[];
  attemptMap: Record<string, ReinforceAttemptState>;
  seqStart: number;
}): {
  changed: boolean;
  nextQueue: ReinforceEntry[];
  nextSeq: number;
} {
  const { allQuestions, baseDeckIds, existingQueue, attemptMap } = opts;
  let seq = opts.seqStart;
  if (existingQueue.length === 0) {
    return { changed: false, nextQueue: existingQueue, nextSeq: seq };
  }

  const qById = new Map(allQuestions.map((q) => [q.id, q]));
  const originsWithRetry = new Set<string>();
  const originsWithRelated = new Set<string>();
  const usedIds = new Set<string>(baseDeckIds);
  for (const e of existingQueue) {
    usedIds.add(e.question.id);
    if (e.role === 'retry') originsWithRetry.add(e.originId);
    if (e.role === 'related') originsWithRelated.add(e.originId);
  }

  const missingOrigins = Array.from(originsWithRetry).filter((id) => !originsWithRelated.has(id));
  if (missingOrigins.length === 0) {
    return { changed: false, nextQueue: existingQueue, nextSeq: seq };
  }

  const locked: ReinforceEntry[] = [];
  const pending: ReinforceEntry[] = [];
  for (const e of existingQueue) {
    const st = attemptMap[e.uid];
    if (st?.submitted || st?.rating) locked.push(e);
    else pending.push(e);
  }

  const added: ReinforceEntry[] = [];
  for (const originId of missingOrigins) {
    const wrongQ = qById.get(originId);
    if (!wrongQ) continue;
    const matches = findRelatedOpticsQuestions(wrongQ, allQuestions, usedIds, 3);
    for (const rel of matches) {
      seq += 1;
      usedIds.add(rel.question.id);
      added.push({
        uid: `rf-rel-${wrongQ.id}-${rel.question.id}-${seq}`,
        role: 'related',
        originId: wrongQ.id,
        tag: rel.reasons[0] ?? wrongQ.moduleTag,
        reasons: rel.reasons,
        question: rel.question,
      });
    }
  }

  if (added.length === 0) {
    return { changed: false, nextQueue: existingQueue, nextSeq: seq };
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
  const interleaved = interleavePendingReinforce([...pending, ...added], prevKey, prevRun);
  return {
    changed: true,
    nextQueue: [...locked, ...interleaved],
    nextSeq: seq,
  };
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

    // Cap pending unattempted retries for the same question to prevent queue snowballing
    const pendingRetriesForQ = pending.filter(
      (e) => e.originId === wrongQ.id && e.role === 'retry',
    ).length;
    const targetNewRetries = allowRetrigger
      ? Math.max(0, Math.min(1, 2 - pendingRetriesForQ))
      : Math.max(0, 2 - pendingRetriesForQ);
    const repeatTotal = pendingRetriesForQ + targetNewRetries;
    const batch: ReinforceEntry[] = [];

    for (let repIdx = 1; repIdx <= targetNewRetries; repIdx += 1) {
      seq += 1;
      const shownIdx = pendingRetriesForQ + repIdx;
      batch.push({
        uid: `rf-retry-${wrongQ.id}-r${shownIdx}-${seq}`,
        role: 'retry',
        originId: wrongQ.id,
        repeatIndex: shownIdx,
        repeatTotal,
        tag: allowRetrigger
          ? `原题再刷 ${shownIdx}/${repeatTotal}`
          : `原题重刷 ${shownIdx}/${repeatTotal}`,
        reasons: [
          allowRetrigger
            ? `强化区再错巩固 · 来源 ${wrongQ.id} 第 ${shownIdx}/${repeatTotal} 遍`
            : `错题乱序重刷 · 来源 ${wrongQ.id} 第 ${shownIdx}/${repeatTotal} 遍`,
        ],
        question: wrongQ,
      });
      addedRepeats += 1;
    }

    const relLimit = allowRetrigger ? 1 : 3;
    const relatedMatches = findRelatedOpticsQuestions(wrongQ, allQuestions, usedRelatedIds, relLimit);
    for (const rel of relatedMatches) {
      seq += 1;
      usedRelatedIds.add(rel.question.id);
      batch.push({
        uid: `rf-rel-${wrongQ.id}-${rel.question.id}-${seq}`,
        role: 'related',
        originId: wrongQ.id,
        tag: rel.reasons[0] ?? wrongQ.moduleTag,
        reasons: [`针对 ${wrongQ.id} 推荐`, ...rel.reasons].slice(0, 2),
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
    '我正在系统学习双缝与多缝衍射中的远场主极大求解、菲涅耳区缺级劈裂与光圈反演专题，请逐行讲透下面这道题的推导前提、关键技巧、易错点以及对应的光学教材定理：',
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
