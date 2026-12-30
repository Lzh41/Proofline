import type { Attempt, DailyPlan, Mistake, PlanOptions, Problem } from '../types';
import { createId } from './ids';
import { dateKey, calculateStatistics, isSuccessfulAttempt } from './statistics';

const DIFFICULTY_WEIGHT = { easy: 1, medium: 2, hard: 3, unknown: 1 } as const;

function normalizedTarget(value: number | undefined, fallback: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.floor(value!)) : fallback;
}

export function generatePlan(
  problems: Problem[],
  attempts: Attempt[],
  mistakes: Mistake[],
  options: PlanOptions = {},
): DailyPlan {
  const now = options.now ?? Date.now();
  const usesSplitTargets = options.targetAlgorithmProblems !== undefined || options.targetInterviewQuestions !== undefined;
  const targetAlgorithmProblems = usesSplitTargets
    ? normalizedTarget(options.targetAlgorithmProblems, 0)
    : normalizedTarget(options.targetProblems, 3);
  const targetInterviewQuestions = usesSplitTargets
    ? normalizedTarget(options.targetInterviewQuestions, 0)
    : 0;
  const targetProblems = targetAlgorithmProblems + targetInterviewQuestions;
  const problemsById = new Map(problems.map((problem) => [problem.id, problem]));
  const due = mistakes
    .filter((item) => item.status !== 'mastered' && item.nextReviewAt <= now)
    .sort((a, b) => {
      const aInterview = problemsById.get(a.problemId)?.kind === 'interview' ? 0 : 1;
      const bInterview = problemsById.get(b.problemId)?.kind === 'interview' ? 0 : 1;
      return aInterview - bInterview || a.nextReviewAt - b.nextReviewAt;
    });
  const taskProblemIds: string[] = [];
  const reviewMistakeIds: string[] = [];
  const selectedByKind = { algorithm: 0, interview: 0 };
  // Replanning must keep finished work inside its original quota.
  const targets = { algorithm: targetAlgorithmProblems, interview: targetInterviewQuestions };
  for (const id of new Set(options.completedProblemIds)) {
    const problem = problemsById.get(id);
    if (!problem || selectedByKind[problem.kind] >= targets[problem.kind]) continue;
    taskProblemIds.push(id);
    selectedByKind[problem.kind] += 1;
  }
  const completedProblemIds = [...taskProblemIds];
  due.forEach((item) => {
    const problem = problemsById.get(item.problemId);
    if (!problem || taskProblemIds.includes(item.problemId)) return;
    const kind = problem.kind === 'interview' ? 'interview' : 'algorithm';
    const target = kind === 'interview' ? targetInterviewQuestions : targetAlgorithmProblems;
    if (selectedByKind[kind] >= target) return;
    taskProblemIds.push(item.problemId);
    reviewMistakeIds.push(item.id);
    selectedByKind[kind] += 1;
  });

  const stats = calculateStatistics(problems, attempts, mistakes, now);
  const weakTagWeight = new Map(stats.weakTags.map((item) => [item.tag, item.score + item.failures * 0.1]));
  const solved = new Set(attempts.filter((item) => {
    const problem = problemsById.get(item.problemId);
    return problem ? isSuccessfulAttempt(problem.kind, item.result) : false;
  }).map((item) => item.problemId));
  const attemptedAt = new Map<string, number>();
  attempts.forEach((item) => attemptedAt.set(item.problemId, Math.max(attemptedAt.get(item.problemId) ?? 0, item.startedAt)));
  const focusTags = options.focusTags ?? stats.weakTags.slice(0, 3).map((item) => item.tag);
  const ratio = options.difficultyRatio;
  const validRatio = ratio && [ratio.easy, ratio.medium, ratio.hard].every((v) => Number.isInteger(v) && v >= 0)
    && ratio.easy + ratio.medium + ratio.hard === 100;
  const difficultyRatio = validRatio ? ratio : { easy: 30, medium: 50, hard: 20 };
  const candidates = problems
    .filter((item) => !taskProblemIds.includes(item.id))
    .map((problem) => ({
      problem,
      focused: problem.tags.some((tag) => focusTags.includes(tag)),
      score: (solved.has(problem.id) ? -2 : 2)
        + problem.tags.reduce((sum, tag) => sum + (weakTagWeight.get(tag) ?? 0), 0)
        + DIFFICULTY_WEIGHT[problem.difficulty] * 0.05
        - (attemptedAt.get(problem.id) ?? 0) / 1e15,
    }))
    .sort((a, b) => Number(b.focused) - Number(a.focused) || b.score - a.score || a.problem.createdAt - b.problem.createdAt);
  (['algorithm', 'interview'] as const).forEach((kind) => {
    const remaining = targets[kind] - selectedByKind[kind];
    if (!remaining) return;
    const pool = candidates.filter((item) => item.problem.kind === kind);
    if (!validRatio) {
      taskProblemIds.push(...pool.slice(0, remaining).map(({ problem }) => problem.id));
      return;
    }
    // Allocate new questions by largest remainder. A missing level gives its slots
    // back to the ranked pool, including problems of unknown difficulty.
    const quotas = (['easy', 'medium', 'hard'] as const).map((level) => {
      const wanted = remaining * difficultyRatio[level] / 100;
      return { level, slots: Math.floor(wanted), fraction: wanted % 1 };
    }).sort((a, b) => b.fraction - a.fraction);
    const extra = remaining - quotas.reduce((sum, q) => sum + q.slots, 0);
    quotas.slice(0, extra).forEach((q) => { q.slots += 1; });
    const chosen = new Set<string>();
    for (const { problem } of pool) {
      const quota = quotas.find((q) => q.level === problem.difficulty);
      if (quota && quota.slots > 0) {
        chosen.add(problem.id);
        quota.slots -= 1;
      }
    }
    for (const { problem } of pool) {
      if (chosen.size >= remaining) break;
      chosen.add(problem.id);
    }
    taskProblemIds.push(...chosen);
  });
  const timestamp = Date.now();
  return {
    id: createId('plan'),
    date: options.date ?? dateKey(now),
    targetMinutes: Math.max(5, Math.floor(options.targetMinutes ?? 60)),
    targetProblems,
    targetAlgorithmProblems,
    targetInterviewQuestions,
    targetVocabularyWords: normalizedTarget(options.targetVocabularyWords, 10),
    taskProblemIds,
    taskVocabularyWordIds: [],
    reviewMistakeIds,
    completedProblemIds,
    completedVocabularyWordIds: [],
    vocabularyPreviewedWordIds: [],
    vocabularyUnfamiliarWordIds: [],
    vocabularyExtraWordIds: [],
    focusTags,
    difficultyRatio,
    vocabularyDifficulty: 'all',
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}
