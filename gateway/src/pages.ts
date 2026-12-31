// The website's own terms and privacy pages (/terms, /privacy). They say what this code does with
// people's data: a change to what is stored, sent or deleted changes them too, and then the
// version (KATAKI_TERMS_VERSION), so everyone is asked again.
import { GRACE_DAYS } from './account.ts'
import { KEPT } from './cloud.ts'

export type Facts = {
  version: string
  operator: string // who runs this website: KATAKI_OPERATOR
  contact: string // the address people write to: KATAKI_SUPPORT_EMAIL
  place: string // who hosts the server and where: KATAKI_HOSTING
  backupDays: number
  models: string[] // the model services in the catalogue
  social: string[] // the services an account can sign in with
  resend: boolean // mail goes through Resend, not our own server
  pwned: boolean // new passwords are checked against known leaks
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const list = (items: string[]) => `<ul>${items.map((i) => `<li>${i}</li>`).join('')}</ul>`
const and = (names: string[]) => names.map(esc).join(', ').replace(/, ([^,]*)$/, ' and $1')

type Section = [title: string, html: string]

function page(title: string, f: Facts, intro: string, sections: Section[]): string {
  const other = title === 'Terms' ? '<a href="/privacy">Privacy</a>' : '<a href="/terms">Terms</a>'
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title} · Kataki</title>
<style>
:root{color-scheme:light dark;--bg:#f4f7ff;--ink:#17204a;--soft:#4a5480;--line:#d5dcf2;--link:#2a52cf}
@media(prefers-color-scheme:dark){:root{--bg:#10183a;--ink:#e8edff;--soft:#a9b4dc;--line:#2b3767;--link:#86a6ff}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:17px/1.6 system-ui,sans-serif}
main{max-width:42rem;margin:0 auto;padding:3rem 1.25rem 5rem}
h1{font-size:2rem;line-height:1.2;margin:0 0 .25rem}h2{font-size:1.2rem;line-height:1.3;margin:2.25rem 0 .5rem}
p,ul{margin:0 0 1rem}ul{padding-inline-start:1.25rem}li{margin:.35rem 0}
.meta,nav{color:var(--soft);font-size:.95rem}nav{display:flex;gap:1.25rem;margin-bottom:2.5rem}
a{color:var(--link);text-underline-offset:.15em}a:focus-visible{outline:2px solid var(--link);outline-offset:3px;border-radius:2px}
footer{border-top:1px solid var(--line);margin-top:3rem;padding-top:1rem;overflow-wrap:anywhere}
</style></head>
<body><main><nav aria-label="Pages"><a href="/app/">Kataki</a>${other}</nav>
<h1>${title}</h1><p class="meta">Version ${esc(f.version)}</p>
<p>${intro}</p>
${sections.map(([h, html]) => `<h2>${h}</h2>${html}`).join('\n')}
<footer class="meta">${esc(f.operator)} · <a href="mailto:${esc(f.contact)}">${esc(f.contact)}</a></footer>
</main></body></html>`
}

const terms = (f: Facts) => page('Terms', f, `These are the rules for using this website. It is run by ${esc(f.operator)}, called “we” here. The desktop app runs on your own computer and is not covered by this page.`, [
  ['Who can use it', '<p>You must be 18 or older. Only one person may use an account.</p>'],
  ['Your account', '<p>Keep your password and backup codes to yourself. You are responsible for what is done with your account. Tell us if someone else gets into it.</p>'],
  ['What is not allowed', list([
    'Sexual content involving anyone under 18, in any form, including fiction, drawings and characters said to be older.',
    'Sexual content about a real person, or content made to harass or deceive someone.',
    'Anything illegal, or help with violence, self-harm, weapons or fraud.',
    'Passing off what a character writes as the words of a real person.',
    'Breaking into, overloading or copying the service, getting around its limits, or selling access to it.',
  ]) + '<p>We may remove content that breaks these rules and close the account. Sexual content involving children is reported to the authorities.</p>'],
  ['Your stories', '<p>What you write stays yours, and so does what the characters write back to you, as far as the law gives anyone rights to it. You allow us to store and process it only to run the service for you. Upload only what you have the right to use.</p>'],
  ['The characters are software', '<p>Replies are made by a language model. They can be wrong, upsetting or invented. Do not rely on them for medical, legal, financial or safety decisions. If you are in danger, contact your local emergency service.</p>'],
  ['Credit', '<p>Online models are paid for with credit. Each use shows its cost, and a cloud copy of a desktop library above the free limit also costs credit. Credit is not on sale at the moment. Credit we give you for free has no cash value and cannot be moved to another account. These terms will be updated before credit is sold.</p>'],
  ['Changes and outages', '<p>The service is new. Features can change, and it can be down. Backups are made, but keep your own copy of anything you cannot lose: Settings › Data has the export. If we close the service, we will tell you by email at least 30 days before, so you can take your library with you.</p>'],
  ['Leaving', `<p>You can delete your account in Settings › Account. It is removed ${GRACE_DAYS} days later, and you can change your mind until then. We may close an account that breaks these terms. Unless the law or someone’s safety prevents it, we tell you why and let you take your library first.</p>`],
  ['Responsibility', '<p>The service is provided as it is. As far as the law allows, we are not responsible for lost content, lost profit or indirect damage. Nothing here limits responsibility that the law does not let us limit, or the rights you have as a consumer where you live.</p>'],
  ['Changes to these terms', '<p>When these terms change, you are asked to accept the new version before you continue. If you do not accept it, you can still take your library and delete your account.</p>'],
  ['Questions', '<p>Write to the address below.</p>'],
])

const privacy = (f: Facts) => page('Privacy', f, `This page lists what this website keeps about you, who else receives it, and how to remove it. ${esc(f.operator)} runs the website and is responsible for this data. The desktop app keeps its library on your computer; only a cloud copy you choose to make is stored here.`, [
  ['What is kept', list([
    '<strong>Your account:</strong> name, username, email, backup email if you add one, a scrambled form of your password, passkeys, two-step sign-in, the date you joined, that you said you are 18 or older, and which version of the terms you accepted.',
    '<strong>Your library:</strong> stories, characters, memories, pictures and settings.',
    `<strong>Cloud copies:</strong> the last ${KEPT} copies of your desktop library, if you turn that on, and the names of the computers you linked.`,
    '<strong>Use and credit:</strong> for each model call, the model, the time, its size and its cost; and credit you received. Not the text.',
    '<strong>Sign-ins:</strong> the IP address, browser and time of each session, for as long as it lasts (up to 30 days after you last used it). IP addresses are also used to slow down password guessing.',
    '<strong>Feedback:</strong> what you write in the feedback window arrives as an email.',
  ])],
  ['What it is used for', '<p>To run the service you asked for, keep accounts safe, count what is spent, and answer you. It is not sold, not used for advertising, and we do not train models on it. There is no analytics or tracking.</p>'],
  ['Who can read your stories', '<p>Your library is stored on our server without a key that only you hold, so the person who runs it is technically able to open it. We do that only when you ask for help with it, to look into a break of the terms or a security problem, or when the law requires it.</p>'],
  ['Who else receives data', list([
    `<strong>Model services${f.models.length ? ` (${and(f.models)})` : ''}:</strong> to write a reply or make a picture, the text it needs is sent there: your message, recent parts of the story, the characters and their memories. A service can pass it to the company that runs the chosen model, which may be in another country. Your name and email are not added, but anything you wrote in the story is part of it. Their own privacy rules apply.`,
    `<strong>Hosting:</strong> the server is run on ${esc(f.place)}.`,
    ...(f.resend ? ['<strong>Resend:</strong> delivers our emails, so it receives your address and the text of each email.'] : ['<strong>Your email provider:</strong> receives the emails we send you. They are sent from our own server.']),
    ...(f.social.length ? [`<strong>${and(f.social.map((s) => ({ google: 'Google', github: 'GitHub', discord: 'Discord' })[s] ?? s))}:</strong> only if you choose to sign in with it. It learns that you use Kataki, and gives us your name, email and picture address.`] : []),
    ...(f.pwned ? ['<strong>Have I Been Pwned:</strong> when you choose a password, the first five characters of its scrambled form are sent to check it against known leaks. That does not reveal the password.'] : []),
  ]) + '<p>Data is also handed over when the law requires it.</p>'],
  ['Cookies', '<p>Only the cookies needed to sign you in and keep you signed in. Your browser also remembers a few choices, recent searches and a line you have not sent yet.</p>'],
  ['How long it is kept', list([
    'Your library and account: until you delete them.',
    `A deleted account: removed after ${GRACE_DAYS} days, with its library and cloud copies.`,
    `Backups: encrypted, on the same server. Something you delete is gone from them within ${f.backupDays + 1} days.`,
    'Records of credit and use: kept after the account is gone, under a number that no longer leads to your name or email.',
    'The mail server’s log, which lists the addresses emails went to: a small file that is overwritten as it fills.',
  ])],
  ['Your choices', '<p>In Settings you can change your details, download your library and your account data, and delete your account. Depending on where you live you can also ask for a copy, a correction or deletion, object to a use, or complain to your data protection authority. Write to the address below and we answer within 30 days.</p>'],
  ['Children', '<p>The website is for adults. If you believe someone under 18 has an account, tell us and we will remove it.</p>'],
  ['Changes', '<p>When this page changes, you are asked to read the new version before you continue.</p>'],
])

export const legalPages = (f: Facts): Record<string, string> => ({ '/terms': terms(f), '/privacy': privacy(f) })
