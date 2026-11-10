/** Credential-free values exchanged by one browser authorization attempt. */

import type { AuthorizationEntry, AuthorizationNotice, AuthorizationPrompt, AuthorizationStatus } from '@alakai-harness/alakai-authorization/types'

/** Registered sign-in methods and the presence of their stored credential. */
export interface AuthorizationView extends AuthorizationEntry {
  /** A credential record exists; this does not verify account access or token validity. */
  readonly configured: boolean
}

type WithoutSignal<T> = T extends object ? Omit<T, 'signal'> : never

/** A provider question with its process-local cancellation signal omitted. */
export type AuthorizationQuestion = WithoutSignal<AuthorizationPrompt>

/** Display-safe updates from the attempt owned by one Remote stream. */
export type AuthorizationUpdate =
  | { readonly kind: 'notice'; readonly notice: AuthorizationNotice }
  | { readonly kind: 'prompt'; readonly sequence: number; readonly question: AuthorizationQuestion }
  | { readonly kind: 'withdrawn'; readonly sequence: number }
  | { readonly kind: 'settled'; readonly status: AuthorizationStatus }
  | { readonly kind: 'failed'; readonly reason: 'busy' | 'unavailable' | 'failed' }

/** One answer on the same stream that delivered the matching question. */
export interface AuthorizationAnswer {
  /** Question ordinal; stale or unsolicited answers fail the attempt. */
  readonly sequence: number
  /** User input; never returned in an update or recorded in a Session. */
  readonly value: string
}
