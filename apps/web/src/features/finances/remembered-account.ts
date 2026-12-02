import type { Account } from '@pf/shared'

const ACCOUNT_KEY = 'libreta:finances:account'

/** The account last used in this browser, so the next entry offers it first. */
export function rememberedAccount() {
  try {
    return localStorage.getItem(ACCOUNT_KEY)
  } catch {
    return null
  }
}

export function rememberAccount(accountId: string) {
  try {
    localStorage.setItem(ACCOUNT_KEY, accountId)
  } catch {
    // Without storage the first account is offered next time.
  }
}

/** The remembered account if it is still open, else the first open one ('' without any). */
export function defaultAccountId(accounts: readonly Account[]) {
  const open = accounts.filter(({ archived }) => !archived)
  const remembered = rememberedAccount()
  return open.find(({ id }) => id === remembered)?.id ?? open[0]?.id ?? ''
}
