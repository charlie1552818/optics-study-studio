const SYNONYM_MAP: Record<string, string[]> = {
  a1: ['远场主极大', '跨瓣', '余切极点', '收敛半径', 'noh'],
  a2: ['菲涅耳', '菲涅尔', '缺级劈裂', '内侧劈裂', '存在条件', '判别式', '多缝'],
  a3: ['有限孔径', '光圈', '反相区', '不对称偏移', '模糊学习', 't-s'],
  菲涅尔: ['菲涅耳', 'fresnel', '缺级劈裂', '二次相位'],
  菲涅耳: ['菲涅尔', 'fresnel', '缺级劈裂', '二次相位'],
  fresnel: ['菲涅耳', '菲涅尔', '缺级劈裂'],
  夫琅禾费: ['远场', 'fraunhofer', '主极大'],
  fraunhofer: ['夫琅禾费', '远场'],
  sinc: ['辛克', '过零', '反相', '对比度'],
  辛克: ['sinc', '过零', '反相'],
  pade: ['帕德', '有理逼近', '余切', '渐近'],
  帕德: ['pade', '有理逼近', '余切'],
  noh: ['十二阶级数', '远场主极大', '跨瓣'],
  sanz: ['移位', '菲涅耳', '退相干'],
  bernstein: ['伯恩斯坦', '带限', '高阶导数'],
  伯恩斯坦: ['bernstein', '带限', '高阶导数'],
  laguerre: ['拉盖尔', '单峰', '零点间'],
  拉盖尔: ['laguerre', '单峰', '零点间'],
  schur: ['舒尔补', '分块矩阵', '岭回归', '正交投影'],
  舒尔补: ['schur', '分块矩阵', '岭回归'],
  gum: ['不确定度', 'jcgm', '误差传递', 'en'],
  jcgm: ['gum', '不确定度', '误差传递'],
  en: ['归一化误差', '不确定度', '相容'],
  刀口: ['knife', '边缘扩展', '光圈宽度', 'os-8441'],
  knife: ['刀口', '光圈宽度'],
  透镜: ['波前', '曲率', '发散', 'wp4', '方案甲'],
  波前: ['曲率', '透镜', '发散', '球面波'],
  曲率: ['波前', '透镜', '球面波'],
  多缝: ['次极大', 'n=3', 'n=4', 'n=5', 'l5'],
  可变双缝: ['楔形', '斜坡', '宽距比', '展宽'],
  楔形: ['可变双缝', '斜坡', '展宽'],
  反相: ['反相区', '峰谷倒置', '对比度过零'],
  光圈: ['孔径', '卷积', 'psf', 'os-8441'],
  psf: ['点扩散', '光圈', '卷积'],
  模糊: ['模糊学习', 't-s', '隶属度', '岭回归'],
  goodman: ['古德曼', '傅里叶光学', '卷积'],
  古德曼: ['goodman', '傅里叶光学'],
  born: ['光学原理', 'wolf', '衍射'],
  wolf: ['born', '光学原理'],
  steck: ['经典光学', '傍轴'],
  pasco: ['os-8441', 'os-8442', '狭缝盘', '扫描器'],
  crlb: ['克拉美罗', '费希尔', 'fisher'],
  fisher: ['费希尔', 'crlb', '信息'],
};

const SHORT_SHORTHAND_KEYS = new Set(['a1', 'a2', 'a3', 'en', '刀口', '透镜', '波前', '多缝', '反相', '光圈', '模糊']);

const PINYIN_INITIALS: Record<string, string[]> = {
  fne: ['菲涅耳', '菲涅尔'],
  flhf: ['夫琅禾费'],
  qjpl: ['缺级劈裂'],
  ycjd: ['远场主极大'],
  gqkd: ['光圈宽度'],
  mhxx: ['模糊学习'],
  bsdn: ['伯恩斯坦'],
  lge: ['拉盖尔'],
  seb: ['舒尔补'],
  bqdd: ['不确定度'],
  dk: ['刀口'],
  tj: ['透镜'],
  fxq: ['反相区'],
};

const FUZZY_ASCII_TERMS = [
  'fresnel',
  'fraunhofer',
  'sinc',
  'pade',
  'sanz',
  'bernstein',
  'laguerre',
  'schur',
  'goodman',
  'born',
  'wolf',
  'steck',
  'pasco',
  'jcgm',
  'crlb',
  'fisher',
  'knife',
  'tost',
  'rmse',
];

function editDistanceAtMostOne(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let diffs = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i += 1;
      j += 1;
    } else {
      diffs += 1;
      if (diffs > 1) return false;
      if (a.length > b.length) i += 1;
      else if (b.length > a.length) j += 1;
      else {
        i += 1;
        j += 1;
      }
    }
  }
  return diffs + (a.length - i) + (b.length - j) <= 1;
}

export interface ExpandedQuery {
  raw: string;
  terms: string[];
  expandedAliases: string[];
  isShortAlias: boolean;
  exactOnly: boolean;
  availableAliases: string[];
}

export function expandSearchQuery(
  rawQuery: string,
  options?: { exactOnly?: boolean },
): ExpandedQuery {
  const raw = rawQuery.trim().toLowerCase();
  const exactOnly = Boolean(options?.exactOnly);
  if (!raw) {
    return {
      raw: '',
      terms: [],
      expandedAliases: [],
      isShortAlias: false,
      exactOnly,
      availableAliases: [],
    };
  }

  const available = new Set<string>();
  const addAvailable = (val: string) => {
    const low = val.toLowerCase();
    if (low !== raw) available.add(val);
  };

  if (SYNONYM_MAP[raw]) SYNONYM_MAP[raw].forEach(addAvailable);
  if (PINYIN_INITIALS[raw]) PINYIN_INITIALS[raw].forEach(addAvailable);
  if (/^[a-z]{4,}$/.test(raw)) {
    for (const candidate of FUZZY_ASCII_TERMS) {
      if (candidate !== raw && editDistanceAtMostOne(raw, candidate)) {
        addAvailable(candidate);
        if (SYNONYM_MAP[candidate]) SYNONYM_MAP[candidate].forEach(addAvailable);
      }
    }
  }

  const availableAliases = Array.from(available);
  const isShortAlias = !exactOnly && SHORT_SHORTHAND_KEYS.has(raw) && availableAliases.length > 0;

  if (exactOnly) {
    return {
      raw,
      terms: [raw],
      expandedAliases: [],
      isShortAlias: false,
      exactOnly: true,
      availableAliases,
    };
  }

  const terms: string[] = [];
  if (isShortAlias) {
    availableAliases.forEach((a) => terms.push(a.toLowerCase()));
    terms.push(raw);
  } else {
    terms.push(raw);
    availableAliases.forEach((a) => terms.push(a.toLowerCase()));
  }

  return {
    raw,
    terms: Array.from(new Set(terms)),
    expandedAliases: availableAliases,
    isShortAlias,
    exactOnly: false,
    availableAliases,
  };
}

export function scoreSmartText(haystack: string, expanded: ExpandedQuery): number {
  if (expanded.terms.length === 0) return 3;
  const low = haystack.toLowerCase();

  if (expanded.exactOnly) {
    return low.includes(expanded.raw) ? 3 : 0;
  }

  if (expanded.raw && low.includes(expanded.raw)) return 3;
  for (let i = 0; i < expanded.expandedAliases.length; i += 1) {
    if (low.includes(expanded.expandedAliases[i].toLowerCase())) {
      return i === 0 ? 2 : 1;
    }
  }
  return 0;
}

export function matchesSmartText(haystack: string, expanded: ExpandedQuery): boolean {
  return scoreSmartText(haystack, expanded) > 0;
}
