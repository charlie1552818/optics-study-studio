export type QuestionType = '单选题' | '多选题' | '推导步题' | '实验诊断题';

export type ProvenanceRole = '主报告原文' | '教材根基' | '讲义定理' | '项目文献';

export interface ProvenanceAnchor {
  docId: string;
  docTitle: string;
  docFullTitle: string;
  role: ProvenanceRole;
  page: number;
  totalPages: number;
  y0: number;
  y1: number;
  whyRelevant: string;
  quote: string;
}

export interface QuestionOption {
  key: string;
  text: string;
}

export interface QuestionFigure {
  id: string;
  src: string;
  label: string;
  caption: string;
  page: number;
  kind: 'figure' | 'table';
}

export interface StudyQuestion {
  id: string;
  paperId: number;
  num: number;
  type: QuestionType;
  title: string;
  moduleTag: string;
  proofNode: string;
  difficulty: '基础' | '进阶' | '困难';
  stemMarkdown: string;
  figures?: QuestionFigure[];
  options: QuestionOption[];
  answerKeys: string[];
  answerMarkdown: string;
  provenance: ProvenanceAnchor[];
  prevStepId?: string;
  nextStepId?: string;
  relatedIds?: string[];
  flowStage?: string;
}

export interface StudyPaper {
  id: number;
  code: string;
  track: string;
  title: string;
  subtitle: string;
  questionCount: number;
  mcqCount: number;
  openCount: number;
  questionIds: string[];
}

export interface ProofChainNode {
  label: string;
  reportPage: number;
  questionIds: string[];
}

export interface ProofChain {
  id: string;
  code: string;
  title: string;
  summary: string;
  nodes: ProofChainNode[];
}

export interface StudyDataset {
  summary: {
    sourceTitle: string;
    totalPapers: number;
    totalQuestions: number;
    typeCounts: Record<string, number>;
    totalProvenanceLinks: number;
    uniqueDocsCited: number;
  };
  papers: StudyPaper[];
  proofChains: ProofChain[];
  questions: StudyQuestion[];
}

export type SelfRating = 'mastered' | 'fuzzy' | 'missed';

export interface AttemptRecord {
  ts: number;
  round?: number;
  mode: 'instant' | 'exam';
  selected?: string[];
  isCorrect?: boolean;
  selfRating?: SelfRating;
}

export interface PaperSubmission {
  id: string;
  paperId: number;
  paperTitle: string;
  round?: number;
  ts: number;
  totalQuestions?: number;
  objectiveCorrect: number;
  objectiveTotal: number;
  openMastered: number;
  openRated: number;
  openTotal?: number;
  accuracyPct: number;
  wrongQuestionIds: string[];
}

export interface PracticeState {
  doneKeys: Record<string, boolean>;
  bookmarkedKeys: Record<string, boolean>;
  selectedOptions: Record<string, string[]>;
  submittedKeys: Record<string, boolean>;
  selfNotes: Record<string, string>;
  selfDrafts: Record<string, string>;
  selfRatings: Record<string, SelfRating>;
  srsNextDue: Record<string, number>;
  srsStreak: Record<string, number>;
  attemptHistory: Record<string, AttemptRecord[]>;
  paperRounds: Record<number, number>;
  paperSubmissions: PaperSubmission[];
  lastResume?: {
    paperId: number;
    paperTitle: string;
    questionIdx: number;
    updatedAt: number;
  };
}

export interface DrawerTarget {
  docId: string;
  page: number;
  y0?: number;
  y1?: number;
  initialMode: 'clip' | 'full';
  role?: ProvenanceRole;
  whyRelevant?: string;
  quote?: string;
}

export type AppView = 'mockbank' | 'proofmap' | 'library';
