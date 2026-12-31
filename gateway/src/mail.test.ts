import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { createServer, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { mailer, printed } from './mail.ts'

test('with no key, mail is printed', () => {
  assert.equal(mailer({}), printed)
})

test('a key without a sender is a setup mistake, said at start', () => {
  assert.throws(() => mailer({ RESEND_API_KEY: 're_x' }), /KATAKI_MAIL_FROM/)
})

test('with a key, one POST to Resend carries the mail', async () => {
  const sent: { url: string; init: RequestInit }[] = []
  const send = mailer({ RESEND_API_KEY: 're_x', KATAKI_MAIL_FROM: 'Kataki <hello@kataki.test>' }, (async (url: string, init: RequestInit) => {
    sent.push({ url, init })
    return new Response('{}', { status: 200 })
  }) as typeof fetch)
  await send('qais@example.com', 'Confirm your email', 'Open this link')
  assert.equal(sent.length, 1)
  assert.equal(sent[0].url, 'https://api.resend.com/emails')
  assert.equal((sent[0].init.headers as Record<string, string>).Authorization, 'Bearer re_x')
  assert.deepEqual(JSON.parse(String(sent[0].init.body)), { from: 'Kataki <hello@kataki.test>', to: ['qais@example.com'], subject: 'Confirm your email', text: 'Open this link' })
})

test('a mail that fails does not take the request down with it', async () => {
  const send = mailer({ RESEND_API_KEY: 're_x', KATAKI_MAIL_FROM: 'k@kataki.test' }, (async () => { throw new TypeError('network down') }) as typeof fetch)
  assert.equal(await send('qais@example.com', 'x', 'y'), false) // resolves: logged, not thrown
  const refused = mailer({ RESEND_API_KEY: 're_x', KATAKI_MAIL_FROM: 'k@kataki.test' }, (async () => new Response('', { status: 422 })) as typeof fetch)
  assert.equal(await refused('qais@example.com', 'x', 'y'), false)
})

test('our own mail server: signed, one person written to, and a refusal is known', async () => {
  let refuse = false
  const said: string[] = []
  const server = createServer((s) => {
    let data = false
    s.write('220 hi\r\n')
    s.on('data', (chunk) => {
      said.push(String(chunk))
      if (data) { if (String(chunk).endsWith('\r\n.\r\n') || said.join('').endsWith('\r\n.\r\n')) { data = false; s.write('250 queued\r\n') } return }
      const word = String(chunk).slice(0, 4)
      if (word === 'DATA') { data = true; s.write('354 go\r\n') } else if (word === 'QUIT') s.end('221 bye\r\n')
      else s.write(refuse && word === 'RCPT' ? '550 no\r\n' : '250 ok\r\n')
    })
    s.on('error', () => {})
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const key = join(mkdtempSync(join(tmpdir(), 'kataki-mail-')), 'dkim.pem')
  writeFileSync(key, generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs1', format: 'pem' }))
  const env = { KATAKI_SMTP: `127.0.0.1:${(server.address() as AddressInfo).port}`, KATAKI_MAIL_FROM: 'Kataki <hello@kataki.test>', KATAKI_MAIL_DOMAIN: 'kataki.test', KATAKI_SUPPORT_EMAIL: 'owner@example.com', KATAKI_DKIM_KEY: key }
  try {
    assert.throws(() => mailer({ ...env, KATAKI_MAIL_FROM: 'Kataki <hello@elsewhere.test>' }), /KATAKI_MAIL_DOMAIN/)
    const send = mailer(env)
    assert.equal(await send('qais@example.com', 'Confirm', 'Open this link'), true)
    const all = said.join('')
    assert.match(all, /MAIL FROM:<hello@kataki\.test>/)
    assert.equal(all.match(/RCPT TO/g)?.length, 1)
    assert.match(all, /DKIM-Signature: [^\n]*d=kataki\.test/)
    assert.match(all, /s=kataki;/)
    assert.match(all, /Reply-To: owner@example\.com/i)
    refuse = true
    assert.equal(await send('qais@example.com', 'Confirm', 'Open this link'), false)
  } finally {
    server.close()
  }
})
