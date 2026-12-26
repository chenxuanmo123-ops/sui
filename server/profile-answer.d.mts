import type { PlanResponse } from '../src/ai'

export function profilePlan(question: string, dataset: {
  hash: string
  rowCount: number
  columns: { field: string; label?: string; missing: number }[]
}): PlanResponse | undefined
