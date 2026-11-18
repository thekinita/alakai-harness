/** Deployment settings for the header search. */
import z from '@deepseek-ai/schemastery'

/** Search timing and maximum displayed results per source. */
export interface Config {
  /** Delay after input before searching, in milliseconds. */
  debounceMs: number
  /** Maximum unique results shown from each source. */
  limit: number
}

/** Validated search settings. */
export const Config: z<Partial<Config>, Config> = z.object({
  debounceMs: z.natural().max(2_147_483_646).default(200),
  limit: z.natural().min(1).max(100).default(20),
})
