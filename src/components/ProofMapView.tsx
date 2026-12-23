import { ArrowUpRight, BookOpen, CheckCircle2, GitBranch } from 'lucide-react';
import type { DrawerTarget, PracticeState, StudyDataset } from '../types/study';
import { RichMathMarkdown } from './RichMathMarkdown';

interface ProofMapViewProps {
  dataset: StudyDataset;
  practice: PracticeState;
  onJumpQuestion: (qid: string) => void;
  onOpenDrawer: (target: DrawerTarget) => void;
}

export function ProofMapView({
  dataset,
  practice,
  onJumpQuestion,
  onOpenDrawer,
}: ProofMapViewProps) {
  const qById = Object.fromEntries(dataset.questions.map((q) => [q.id, q]));

  return (
    <div className="proofmap-layout">
      <section className="panel proofmap-hero">
        <div className="proofmap-hero__head">
          <GitBranch size={18} />
          <h1>光学衍射推导链与实验检验导览</h1>
        </div>
        <p className="proofmap-hero__desc">
          按远场主极大、菲涅尔缺级劈裂、光圈反演、系统辨识与光学标定实验的逻辑依赖逐层拆解。点击任意题目编号即可直接跳转至对应步骤刷题，点击页码按钮可直接打开参考原页。
        </p>
      </section>

      <div className="chain-list">
        {dataset.proofChains.map((chain) => {
          const allIds = chain.nodes.flatMap((n) => n.questionIds);
          const done = allIds.filter((id) => practice.doneKeys[id]).length;
          const pct = Math.round((done / Math.max(1, allIds.length)) * 100);
          const docId =
            chain.code === 'EXP' || chain.code === 'CTRL' ? 'report-supp-app' : 'report-main-78p';

          return (
            <section key={chain.id} className="panel panel--framed chain-card">
              <header className="chain-card__head">
                <div>
                  <div className="chain-card__badges">
                    <span className="chain-code mono">{chain.code}</span>
                    <span className="meta-chip mono">
                      已练 {done} / {allIds.length} 题 · {pct}%
                    </span>
                  </div>
                  <h2 className="chain-card__title">{chain.title}</h2>
                  <p className="chain-card__summary">{chain.summary}</p>
                </div>
              </header>

              <div className="chain-nodes">
                {chain.nodes.map((node, idx) => {
                  const nodeDone = node.questionIds.filter((id) => practice.doneKeys[id]).length;
                  return (
                    <div key={`${chain.id}-${idx}`} className="chain-node">
                      <div className="chain-node__top">
                        <span className="chain-node__step mono">STEP {String(idx + 1).padStart(2, '0')}</span>
                        <strong className="chain-node__label">{node.label}</strong>
                        <span className="chain-node__stat mono">
                          {nodeDone}/{node.questionIds.length}
                        </span>
                        <button
                          type="button"
                          className="btn btn--secondary btn--xs"
                          onClick={() =>
                            onOpenDrawer({
                              docId,
                              page: node.reportPage,
                              initialMode: 'full',
                              role: '主报告原文',
                              whyRelevant: `定位至 ${node.label}`,
                            })
                          }
                        >
                          <BookOpen size={12} />
                          <span>打开原文 p.{node.reportPage}</span>
                        </button>
                      </div>

                      <div className="chain-node__pills">
                        {node.questionIds.map((qid) => {
                          const q = qById[qid];
                          if (!q) return null;
                          const isDone = Boolean(practice.doneKeys[qid]);
                          return (
                            <button
                              key={qid}
                              type="button"
                              className={isDone ? 'q-pill q-pill--done' : 'q-pill'}
                              onClick={() => onJumpQuestion(qid)}
                              title={q.title}
                            >
                              {isDone && <CheckCircle2 size={12} />}
                              <span className="mono">{qid}</span>
                              <span className="q-pill__type">{q.type}</span>
                              <span className="q-pill__title">
                                <RichMathMarkdown content={q.title} inline />
                              </span>
                              <ArrowUpRight size={12} />
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
