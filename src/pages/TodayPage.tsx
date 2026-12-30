import { useMemo, useState } from 'react';
import { ArrowRight, CalendarClock, Check, Clock3, Languages, Play, RotateCcw, Target } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { formatDuration, formatFullDate, todayKey, useStoreView } from '../app/storeAdapter';
import { EmptyState, Metric, PageHeader, SectionHeader } from '../components/PagePrimitives';
import { learningRoute } from '../lib/interviews';
import { isSuccessfulAttempt } from '../lib/statistics';
import styles from './Pages.module.css';
import home from './TodayPage.module.css';

export function TodayPage() {
  const store = useStoreView();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const today = todayKey();
  const scope = store.settings.lastVocabularyDifficulty;
  const plan = store.dailyPlans.find((item) => item.date === today && (!scope || item.vocabularyDifficulty === scope))
    ?? store.dailyPlans.find((item) => item.date === today);
  const problems = useMemo(() => new Map(store.problems.map((item) => [item.id, item])), [store.problems]);
  const now = Date.now();
  const dueMistakes = store.mistakes
    .filter((m) => m.status !== 'mastered' && m.nextReviewAt <= now && problems.has(m.problemId))
    .sort((a, b) => a.nextReviewAt - b.nextReviewAt);
  const todayAttempts = useMemo(
    () => store.attempts.filter((item) => todayKey(new Date(item.endedAt ?? item.startedAt)) === today),
    [store.attempts, today],
  );
  const algorithmToday = new Set(todayAttempts.filter((a) => a.mode === 'code' && isSuccessfulAttempt('algorithm', a.result)).map((a) => a.problemId)).size;
  const interviewToday = new Set(todayAttempts.filter((a) => a.mode === 'interview' && a.result !== 'unfinished' && a.result !== 'aborted').map((a) => a.problemId)).size;
  const secondsToday = todayAttempts.reduce((sum, item) => sum + item.durationSeconds, 0);
  const tasks = (plan?.taskProblemIds ?? []).map((id) => problems.get(id)).filter((item) => item !== undefined);
  const completed = new Set(plan?.completedProblemIds);
  const done = tasks.filter((p) => completed.has(p.id)).length;
  const next = tasks.find((p) => !completed.has(p.id));
  const progress = tasks.length ? Math.round(done / tasks.length * 100) : 0;
  const targetVocabularyWords = plan?.targetVocabularyWords ?? store.settings.dailyTargetVocabularyWords ?? 10;
  const completedVocabularyWords = plan?.completedVocabularyWordIds.length ?? 0;
  const dueVocabularyWords = store.vocabularyProgress.filter((item) => (
    (item.scope ?? 'all') === (scope ?? plan?.vocabularyDifficulty ?? 'all')
    && item.state !== 'new' && item.dueAt <= now
  )).length;
  const taskRoute = (problem: typeof tasks[number]) => learningRoute(problem,
    dueMistakes.find((m) => m.problemId === problem.id && plan?.reviewMistakeIds.includes(m.id))?.id);
  const recent = todayAttempts.find((a) => problems.has(a.problemId));
  const lastProblem = recent && problems.get(recent.problemId);
  const generatePlan = async () => {
    if (!store.generateDailyPlan) return navigate('/plan');
    setError('');
    setBusy(true);
    try {
      await store.generateDailyPlan();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '生成失败，请重试。');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={home.today}>
      <PageHeader eyebrow={formatFullDate(new Date())} title="今日任务" actions={
        <>
          <button className="button" type="button" onClick={() => navigate('/plan')}><CalendarClock size={16} />调整计划</button>
          <button className="button" type="button" onClick={() => navigate('/vocabulary')}><Languages size={16} />刷词</button>
        </>
      } />
      {error && <div role="alert" className={`${styles.notice} ${styles.noticeDanger}`}>{error}</div>}

      <section className={home.focus} aria-label="学习进度">
        <div className={home.dial} role="progressbar" aria-label="任务单完成度" aria-valuenow={progress}>
          <svg viewBox="0 0 80 80" aria-hidden="true">
            <circle cx="40" cy="40" r="35" />
            <circle cx="40" cy="40" r="35" pathLength="100" strokeDasharray={`${progress} 100`} />
          </svg>
          <strong>{progress}%</strong>
        </div>
        <div className={home.focusText}>
          <span>{next ? `下一题 · ${next.kind === 'interview' ? '面试' : '算法'}` : tasks.length ? '任务单已完成' : '今日安排'}</span>
          <h2>{next?.title ?? (tasks.length ? '今天排入的题目都完成了' : '今天还没有题目')}</h2>
          <p>{tasks.length ? `已完成 ${done} / ${tasks.length} 题` : plan ? '可以去题库补充题目，或调整每日目标。' : '按照学习目标安排题目，优先复习到期错题。'}</p>
        </div>
        {next ? <button className="button buttonPrimary" onClick={() => navigate(taskRoute(next))}><Play size={16} />{done ? '继续学习' : '开始学习'}</button>
          : !plan ? <button className="button buttonPrimary" disabled={busy} onClick={generatePlan}><CalendarClock size={16} />{busy ? '正在安排…' : '生成今日任务'}</button>
          : <button className="button buttonPrimary" onClick={() => navigate(tasks.length ? '/vocabulary' : '/problems')}>{tasks.length ? '去刷词' : '打开题库'}<ArrowRight size={16} /></button>}
      </section>

      <div className={home.metrics}>
        <Metric label="算法完成" value={`${algorithmToday} 题`} detail={`目标 ${plan?.targetAlgorithmProblems ?? store.settings.dailyTargetProblems ?? 3} 题`} tone="accent" />
        <Metric label="面试练习" value={`${interviewToday} 题`} detail={`目标 ${plan?.targetInterviewQuestions ?? store.settings.dailyTargetInterviewQuestions ?? 2} 题`} tone="info" />
        <Metric label="今日新词" value={`${completedVocabularyWords}/${targetVocabularyWords}`} detail="不含到期复习" tone="accent" />
        <Metric label="到期单词" value={`${dueVocabularyWords} 个`} detail={dueVocabularyWords ? '优先复习' : '当前已清空'} tone={dueVocabularyWords ? 'danger' : 'default'} />
        <Metric label="专注时间" value={formatDuration(secondsToday)} detail={`目标 ${plan?.targetMinutes ?? store.settings.dailyTargetMinutes ?? 60} 分钟`} />
      </div>

      <div className={styles.twoColumn}>
        <section className={styles.section}>
          <SectionHeader title="今日任务单" meta={plan ? `${done}/${tasks.length}` : '尚未排程'} action={plan && <button className="button" disabled={busy} onClick={generatePlan}><RotateCcw size={15} />{busy ? '正在安排…' : '重新生成'}</button>} />
          {plan && tasks.length < plan.targetProblems && <p className={home.shortage}>目标 {plan.targetProblems} 题，当前排入 {tasks.length} 题。可补充题库后重新生成。</p>}
          {!tasks.length && <EmptyState compact title="从题库选题" message="也可以直接打开一道题开始练习。" action={<button className="button" onClick={() => navigate('/problems')}>去题库</button>} />}
          {tasks.map((problem, index) => (
            <div className={styles.row} key={problem.id} aria-current={problem.id === next?.id ? 'step' : undefined}>
              <div className={styles.rowMain}>
                <strong>{String(index + 1).padStart(2, '0')} · {problem.title}</strong>
                <p>{[problem.kind === 'interview' ? '面试' : '算法', ...problem.tags.slice(0, 3)].join(' · ')}</p>
              </div>
              <div className={styles.rowActions}>
                {completed.has(problem.id) ? <span className={`${styles.badge} ${styles.badgeAccent}`}><Check size={12} />已完成</span> : <button className="button" onClick={() => navigate(taskRoute(problem))}>进入题目<ArrowRight size={14} /></button>}
              </div>
            </div>
          ))}
        </section>
        <aside>
          <section className={styles.section}>
            <SectionHeader title="到期复习" meta={`${dueMistakes.length} 项`} action={dueMistakes.length > 4 && <button className="button" onClick={() => navigate('/review')}>查看全部</button>} />
            {dueMistakes.slice(0, 4).map((mistake) => {
              const problem = problems.get(mistake.problemId)!;
              return (
                <div className={styles.row} key={mistake.id}>
                  <div className={styles.rowMain}>
                    <strong>{problem.title}</strong>
                    <p>{mistake.nextChecklistItem || mistake.rootCause}</p>
                  </div>
                  <button className="iconButton" title="开始复习" aria-label={`复习 ${problem.title}`} onClick={() => navigate(learningRoute(problem, mistake.id))}><Target size={16} /></button>
                </div>
              );
            })}
            {!dueMistakes.length && <EmptyState compact title="没有到期复习" message="到期的错题会在这里显示。" />}
          </section>
          <button className={home.recent} onClick={() => navigate(lastProblem ? learningRoute(lastProblem) : '/platforms')}>
            <Clock3 size={17} />
            <span>{recent ? `最近练习 · ${formatDuration(recent.durationSeconds)}` : '开始练习'}<strong>{lastProblem?.title ?? '打开刷题平台'}</strong></span>
            <ArrowRight size={17} />
          </button>
        </aside>
      </div>
    </div>
  );
}
