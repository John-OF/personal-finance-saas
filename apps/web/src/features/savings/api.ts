import type {
  Goal,
  GoalContribution,
  GoalContributionInput,
  GoalDetailResponse,
  GoalInput,
  GoalsResponse,
  GoalUpdate,
} from '@pf/shared'
import { api } from '../../lib/api'

/** Typed calls to /api/v1/goals (apps/api/src/modules/goals). */
export const savingsApi = {
  goals: () => api<GoalsResponse>('/goals'),
  goal: (goalId: string) => api<GoalDetailResponse>(`/goals/${goalId}`),
  createGoal: (input: GoalInput) => api<Goal>('/goals', { method: 'POST', body: input }),
  updateGoal: (goalId: string, update: GoalUpdate) =>
    api<Goal>(`/goals/${goalId}`, { method: 'PATCH', body: update }),
  deleteGoal: (goalId: string) => api<undefined>(`/goals/${goalId}`, { method: 'DELETE' }),
  createContribution: (goalId: string, input: GoalContributionInput) =>
    api<GoalContribution>(`/goals/${goalId}/contributions`, { method: 'POST', body: input }),
  updateContribution: (goalId: string, contributionId: string, input: GoalContributionInput) =>
    api<GoalContribution>(`/goals/${goalId}/contributions/${contributionId}`, {
      method: 'PUT',
      body: input,
    }),
  deleteContribution: (goalId: string, contributionId: string) =>
    api<undefined>(`/goals/${goalId}/contributions/${contributionId}`, { method: 'DELETE' }),
}
