// Accounts: Better Auth on the gateway's Postgres, set as docs/specs/2026-10-02-kataki-online.md
// §2 says and why. G1 is email and password; later slices add to this one place.
import { randomUUID } from 'node:crypto'
import { passkey } from '@better-auth/passkey'
import { betterAuth } from 'better-auth'
import { APIError, createAuthMiddleware, getOAuthState, getSessionFromCtx, isAPIError } from 'better-auth/api'
import { getMigrations } from 'better-auth/db/migration'
import { genericOAuth, haveIBeenPwned, magicLink, twoFactor, username, type GenericOAuthConfig } from 'better-auth/plugins'
import type { Pool } from 'pg'

/** Sends one mail. False: it is known not to have gone. */
export type Send = (to: string, subject: string, text: string) => void | boolean | Promise<void | boolean>
export type AuthConfig = {
  pool: Pool
  origin: string // where the gateway is reached, e.g. https://app.kataki.example
  secret: string
  send: Send
  pwned?: boolean // refuse breached passwords (asks api.pwnedpasswords.com); tests turn it off
  social?: Social // the providers the owner has registered an app with; none by default
  others?: GenericOAuthConfig[] // any other OAuth service, by its endpoints (the tests' stand-in for GitHub)
}

// Sign in with another service (spec §2, G3). Apple is not here yet: it needs a signed client
// secret and a form-post callback.
export const PROVIDERS = ['google', 'github', 'discord'] as const
export type Provider = (typeof PROVIDERS)[number]
export type Social = Partial<Record<Provider, { clientId: string; clientSecret: string }>>

/** The providers whose keys are in the environment: GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET, and so on. */
export function socialFrom(env: Record<string, string | undefined>): Social {
  const found: Social = {}
  for (const p of PROVIDERS) {
    const clientId = env[`${p.toUpperCase()}_CLIENT_ID`]
    const clientSecret = env[`${p.toUpperCase()}_CLIENT_SECRET`]
    if (clientId && clientSecret) found[p] = { clientId, clientSecret }
  }
  return found
}

const DAY = 86_400

// A username (spec G6): lowercase letters, digits and underscores, 3 to 30, one per account
// whatever the capitals. No "@", so "email or username" is never ambiguous; and never a name
// that reads as us or as a page of the site.
const RESERVED = new Set(['admin', 'administrator', 'root', 'support', 'help', 'staff', 'mod', 'moderator', 'system', 'official', 'security',
  'kataki', 'katakirpai', 'team', 'api', 'app', 'auth', 'www', 'mail', 'billing', 'settings', 'account', 'home', 'stories', 'characters', 'world', 'you',
  'me', 'null', 'undefined', 'anonymous', 'everyone', 'here', 'google', 'github', 'discord', 'apple'])
export const usernameOk = (name: string): boolean => /^[a-z0-9_]{3,30}$/.test(name) && !RESERVED.has(name)

/** Refuse a passkey sign-in where the device did not verify its holder (a bare security key
 *  tapped by whoever has it): that is one step, and a passkey here stands for two. */
export function personChecked(userVerified: boolean): void {
  if (!userVerified) throw new APIError('UNAUTHORIZED', { code: 'PASSKEY_UNVERIFIED', message: 'This device did not confirm it was you.' })
}

type Owner = { email: string; backupEmail?: string | null; backupEmailVerified?: boolean | null }
/** Tell an account's owner something happened to it: at its email, and at its backup email
 *  once that is confirmed. The backup address only ever hears; it cannot sign in or reset. */
export function notify(send: Send, owner: Owner, subject: string, text: string): void {
  void send(owner.email, subject, text)
  if (owner.backupEmail && owner.backupEmailVerified) void send(owner.backupEmail, subject, `${text}\n\n(You get this because this address is the backup email of a Kataki account.)`)
}

/** Two-step sign-in (spec §2, G4): an authenticator app's code, with ten backup codes.
 *
 *  The library asks for the second step only after a password. A sign-in link or another
 *  service would walk straight past it, so its own hook is pointed at those routes too: the
 *  session they made is taken back, and the browser goes to the app's code screen instead. */
function secondStep(origin: string) {
  // allowPasswordless: an account made through another service has no password to ask for; it
  // is asked for a recent sign-in instead (`hooks.before` in makeAuth)
  const plugin = twoFactor({ issuer: 'Kataki', allowPasswordless: true, backupCodeOptions: { amount: 10, storeBackupCodes: 'encrypted' } })
  const hook = plugin.hooks.after[0]
  const afterPassword = hook.matcher
  const ask = hook.handler
  const byRedirect = (path?: string) => path === '/magic-link/verify' || path === '/callback/:id'
  hook.matcher = (c) => afterPassword(c) || byRedirect(c.path)
  // ponytail: leans on the library's hook shape ({response, headers}); the version is pinned and
  // app.test.ts walks this path, so an upgrade that changes it fails there, not in production
  type Said = { response?: unknown; headers?: Headers } | undefined
  hook.handler = (async (ctx: { path?: string }) => {
    const said = await (ask as unknown as (c: unknown) => Promise<Said>)(ctx)
    if (said?.response === undefined || !byRedirect(ctx.path)) return said
    // those routes answer with a redirect, not JSON: the browser goes to the code screen,
    // with the cookie the library just set for the pending second step
    const headers = new Headers(said.headers)
    headers.set('location', `${origin}/app/?step=2`)
    return { response: new APIError('FOUND', undefined, headers), headers }
  }) as unknown as typeof ask
  return plugin
}

export function makeAuth({ pool, origin, secret, send, pwned = true, social = {}, others = [] }: AuthConfig) {
  return betterAuth({
    baseURL: origin,
    secret,
    database: pool,
    trustedOrigins: [origin],
    emailAndPassword: {
      enabled: true,
      // an unverified account gets no session and holds nothing; and sign-up answers the same
      // for a known address as for a new one
      requireEmailVerification: true,
      minPasswordLength: 12,
      maxPasswordLength: 128,
      revokeSessionsOnPasswordReset: true,
      resetPasswordTokenExpiresIn: 15 * 60,
      sendResetPassword: async ({ user, url }) => {
        void send(user.email, 'Reset your Kataki password', `Open this link to choose a new password:\n\n${url}\n\nIt works for 15 minutes. If you did not ask for this, ignore it: nothing has changed.`)
      },
      // every change to how an account is entered is told to its owner
      onPasswordReset: async ({ user }) => {
        notify(send, user, 'Your Kataki password was changed', `The password for your Kataki account was just changed, and every device was signed out.\n\nIf this was not you, reset it now at ${origin}/app/ and check who else can read this mailbox.`)
      },
      // sign-up answers a known address like a new one; this is how its owner hears of it
      onExistingUserSignUp: async ({ user }) => {
        void send(user.email, 'You already have a Kataki account', `Someone, maybe you, tried to make a Kataki account with this address. You already have one: sign in at ${origin}/app/, or reset your password there.\n\nIf it was not you, nothing has changed.`)
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      autoSignInAfterVerification: true,
      // not awaited by the library's caller either: the answer takes the same time whoever asks
      sendVerificationEmail: async ({ user, url }) => {
        void send(user.email, 'Confirm your email for Kataki', `Open this link to confirm this address for your Kataki account:\n\n${url}\n\nIt works for one hour. If you did not ask for this, ignore it.`)
      },
    },
    // 18 or older, said at sign-up and kept on the account with the time it was made
    // not "required": the library checks that before the hook below can fill it in from another service's sign-up
    user: {
      additionalFields: {
        adult: { type: 'boolean', required: false, input: true },
        deleteAt: { type: 'date', required: false, input: false }, // the day a leaving account goes (account.ts)
        backupEmail: { type: 'string', required: false, input: false }, // a second address that hears of changes (account.ts)
        backupEmailVerified: { type: 'boolean', required: false, input: false },
      },
      // a new address is asked for from a signed-in account, approved from the old address,
      // then confirmed from the new one: neither a stolen session nor a typo moves the account
      changeEmail: {
        enabled: true,
        sendChangeEmailConfirmation: async ({ user, newEmail, url }) => {
// the link acts, so it goes to the account's own address only; the backup email just hears
          void send(user.email, 'Approve changing your Kataki email', `Your Kataki account was asked to change its email to ${newEmail}.\n\nIf that was you, open this link to approve it:\n\n${url}\n\nIf it was not you, do not open it, and change your password at ${origin}/app/.`)
          const { backupEmail, backupEmailVerified } = user as Owner
          if (backupEmail && backupEmailVerified) void send(backupEmail, 'A change of your Kataki email was asked for', `Your Kataki account was asked to change its email to ${newEmail}. It changes only if the link sent to the account's current email is opened.\n\nIf this was not you, change your password at ${origin}/app/.\n\n(You get this because this address is the backup email of a Kataki account.)`)
        },
      },
    },
    hooks: {
      // Two-step sign-in is changed with the password, or, by an account that has none, from a
      // sign-in of the last ten minutes: never from a browser someone merely left open.
      before: createAuthMiddleware(async (ctx) => {
        if (!['/two-factor/enable', '/two-factor/disable', '/two-factor/generate-backup-codes'].includes(ctx.path) || ctx.body?.password) return
        const session = await getSessionFromCtx(ctx)
        if (session && Date.now() - new Date(session.session.createdAt).getTime() >= 600_000) throw new APIError('FORBIDDEN', { code: 'SESSION_NOT_FRESH', message: 'Sign in again to do this.' })
      }),
      // a changed password is told to the account's owner, as a reset is
      after: createAuthMiddleware(async (ctx) => {
        const who = ctx.context.session?.user
        if (!who || isAPIError(ctx.context.returned)) return
        if (ctx.path === '/change-password') notify(send, who, 'Your Kataki password was changed', `The password for your Kataki account was just changed.\n\nIf this was not you, reset it now at ${origin}/app/ and check who else can read this mailbox.`)
        if (ctx.path === '/two-factor/disable') notify(send, who, 'Two-step sign-in was turned off', `Two-step sign-in for your Kataki account was just turned off.\n\nIf this was not you, change your password at ${origin}/app/ and turn it back on.`)
      }),
    },
    databaseHooks: {
      user: {
        create: {
          // said on the sign-up form; with another service, said on our page before leaving
          // for theirs and carried through the redirect
          before: async (user) => {
            const said = user.adult === true || (await getOAuthState<{ adult?: boolean }>().catch(() => null))?.adult === true
            if (!said) throw new APIError('BAD_REQUEST', { code: 'ADULTS_ONLY', message: 'Kataki online is for people aged 18 or older.' })
            return { data: { ...user, adult: true } }
          },
        },
      },
    },
    // "Sign in with" never makes an account by itself: that is "Create account", where 18 or
    // older is said first
    socialProviders: Object.fromEntries(Object.entries(social).map(([name, keys]) => [name, { ...keys, disableImplicitSignUp: true }])),
    account: {
      accountLinking: {
        enabled: true,
        // a sign-in joins an existing account only when the service vouches for the address;
        // Discord's is never trusted for that (research §7)
        trustedProviders: ['google', 'github'],
        allowDifferentEmails: false,
      },
    },
    disabledPaths: ['/is-username-available'],
    session: { expiresIn: 30 * DAY, updateAge: DAY, freshAge: 600 },
    rateLimit: {
      storage: 'database', // on in production; shared by every gateway process
      // slowed, never locked: a lockout is something an attacker can do to someone else
      customRules: {
        '/sign-in/email': { window: 60, max: 5 },
        '/sign-in/username': { window: 60, max: 5 },
        '/sign-up/email': { window: 300, max: 5 },
        '/sign-in/magic-link': { window: 300, max: 3 },
        '/request-password-reset': { window: 300, max: 3 },
        '/send-verification-email': { window: 300, max: 3 },
      },
    },
    advanced: {
      // a user's id is their library id: lowercase, so it passes the engine's folder-name rule
      database: { generateId: () => randomUUID() },
    },
    plugins: [
      haveIBeenPwned({ enabled: pwned }),
      secondStep(origin),
      // checked after it is lowercased, so "Mira" is "mira" and can be had once; there is no
      // route to ask whether a name is taken (it would list who is here)
      username({ minUsernameLength: 3, maxUsernameLength: 30, displayUsername: false, usernameValidator: (name) => usernameOk(name.toLowerCase()), validationOrder: { username: 'post-normalization' } }),
      // A passkey (fingerprint, face or the device's PIN) signs in by itself, and an account
      // with two-step sign-in is not asked for a code after one: so the device must have
      // checked it is really the person. The library only prefers that; `personChecked` insists.
      passkey({
        rpID: new URL(origin).hostname, rpName: 'Kataki', origin,
        authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
        authentication: { afterVerification: async ({ verification }) => personChecked(verification.authenticationInfo.userVerified) },
      }),
      ...(others.length ? [genericOAuth({ config: others.map((o) => ({ ...o, disableImplicitSignUp: true })) })] : []),
      magicLink({
        expiresIn: 10 * 60,
        storeToken: 'hashed',
        disableSignUp: true, // an account is made on the sign-up form, where 18 or older is said
        // The mail links to the app's own page, whose button makes the request that uses the
        // token up: a mail scanner that opens the link burns nothing. Only an account gets one.
        sendMagicLink: async ({ email, token }, ctx) => {
          if (!(await ctx?.context.internalAdapter.findUserByEmail(email))) return
          void send(email, 'Your sign-in link for Kataki', `Open this link to sign in to Kataki:\n\n${origin}/app/?magic=${token}\n\nIt works once, for 10 minutes. If you did not ask for this, ignore it.`)
        },
      }),
    ],
  })
}

export type Auth = ReturnType<typeof makeAuth>

/** Create or bring up to date the tables Better Auth owns. */
export async function migrateAuth(auth: Auth): Promise<void> {
  await (await getMigrations(auth.options)).runMigrations()
}
