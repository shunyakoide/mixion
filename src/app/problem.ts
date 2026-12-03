import { MediaError, type MediaErrorInfo } from '../lib/errors'

/**
 * What the stores keep about a failure, as data: a code and what its message
 * needs. The screen that shows it translates it (`describeProblem` in
 * `./describe`), so switching the language changes a message already shown.
 * An error that carries no code (from the browser, say) keeps its own text.
 */
export type Problem =
  | MediaErrorInfo
  | { code: 'cannotDecode'; codec: string | null }
  | { code: 'chooseImages' }
  | { code: 'badCorners'; cause: Problem }
  | { code: 'sampleLoadFailed'; status: number }
  | { code: 'loadVideoFirst' }
  | { code: 'message'; message: string }

/** Thrown by app code that fails with a `Problem` of its own, so the catch keeps the code. */
export class ProblemError extends Error {
  readonly problem: Problem

  constructor(problem: Problem) {
    super(problem.code)
    this.name = 'ProblemError'
    this.problem = problem
  }
}

/** The `Problem` for something thrown. */
export function problemOf(e: unknown): Problem {
  if (e instanceof ProblemError) return e.problem
  if (e instanceof MediaError) return e.info
  return { code: 'message', message: e instanceof Error ? e.message : String(e) }
}
