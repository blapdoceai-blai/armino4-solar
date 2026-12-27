// Come-back email: the wording Billy approved on 2026-12-27, and the Resend request for one person.

export const SUBJECT = 'Your ARMINO4 Solar account is still open';
const SITE = 'https://armino4solar.com';

export const unsubscribeUrl = (id: string) => `${SITE}/unsubscribe?t=${id}`;

export const emailHtml = (id: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Your ARMINO4 Solar account is still open</title></head>
<body style="margin:0;background:#eef2f6;font-family:Arial,Helvetica,sans-serif;color:#1c2b3a;font-size:16px;line-height:1.5">
<div style="display:none;max-height:0;overflow:hidden">There is now a finished sample design to look at. Here is how to get back in.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:20px 10px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px"><tr><td style="padding:26px 24px">
<img src="https://armino4solar.com/icons/icon-192.png" width="56" height="56" alt="ARMINO4 Solar" style="display:block;border-radius:12px">
<h1 style="font-size:22px;line-height:1.3;margin:16px 0 10px">Your ARMINO4 Solar account is still open</h1>
<p style="margin:0 0 12px">Hi! You signed up for ARMINO4 Solar Edition, the app that turns an electric bill into a solar design and quote.</p>
<p style="margin:0 0 12px">We have since added two things that make it easier to start:</p>
<ul style="margin:0 0 16px;padding-left:22px"><li><strong>A finished sample client.</strong> See a complete design and quote without typing anything.</li><li><strong>A short how-to video.</strong> Your first design in 5 steps, in under 2 minutes.</li></ul>
<p style="margin:0 0 20px"><a href="https://armino4solar.com/signin" style="display:inline-block;background:#0b3a66;color:#ffffff;text-decoration:none;font-weight:bold;padding:13px 24px;border-radius:8px">Open ARMINO4 Solar</a></p>
<h2 style="font-size:17px;margin:0 0 6px">How to sign in</h2>
<p style="margin:0 0 16px">Go to <strong>armino4solar.com/signin</strong> in Chrome or Safari. Use this email address and the password you chose. Forgot the password? For now, <a href="https://armino4solar.com/signup" style="color:#0b5cad">create a new account</a> with another email. It is free.</p>
<h2 style="font-size:17px;margin:0 0 6px">Put the app icon on your phone</h2>
<p style="margin:0 0 6px"><strong>Android:</strong> open the link in Chrome, sign in, then tap <strong>Add the icon</strong>. If you do not see it, tap &#8942; and then <strong>Add to Home screen</strong>.</p>
<p style="margin:0 0 16px"><strong>iPhone:</strong> open the link in Safari, tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>, then <strong>Add</strong>. Open the new icon and sign in once more.</p>
<p style="margin:0 0 16px">Your free trial runs for 30 days from the day you signed up and includes 3 client quotes. No card needed.</p>
<p style="margin:0">Stuck? Tap <strong>Help</strong> inside the app and tell us what happened.</p>
<p style="margin:16px 0 0">The ARMINO4 Solar team</p>
</td></tr><tr><td style="padding:14px 24px 20px;border-top:1px solid #dde4eb;font-size:13px;color:#5a6b7b">You are getting this once because this address was used to create an account at armino4solar.com. If that was not you, please ignore this email. <a href="${unsubscribeUrl(id)}" style="color:#5a6b7b">Unsubscribe</a></td></tr></table>
</td></tr></table></body></html>`;

export const emailText = (id: string) => `Your ARMINO4 Solar account is still open

Hi! You signed up for ARMINO4 Solar Edition, the app that turns an electric bill into a solar design and quote.

We have since added two things that make it easier to start:
- A finished sample client. See a complete design and quote without typing anything.
- A short how-to video. Your first design in 5 steps, in under 2 minutes.

Open ARMINO4 Solar: ${SITE}/signin

HOW TO SIGN IN
Go to armino4solar.com/signin in Chrome or Safari. Use this email address and the password you chose. Forgot the password? For now, create a new account with another email: ${SITE}/signup. It is free.

PUT THE APP ICON ON YOUR PHONE
Android: open the link in Chrome, sign in, then tap Add the icon. If you do not see it, tap the three dots and then Add to Home screen.
iPhone: open the link in Safari, tap Share, then Add to Home Screen, then Add. Open the new icon and sign in once more.

Your free trial runs for 30 days from the day you signed up and includes 3 client quotes. No card needed.

Stuck? Tap Help inside the app and tell us what happened.

The ARMINO4 Solar team

You are getting this once because this address was used to create an account at armino4solar.com. If that was not you, please ignore this email.
Unsubscribe: ${unsubscribeUrl(id)}
`;

/** oneClick: address a mail app POSTs to when the reader taps its own Unsubscribe button. */
export function resendRequest(apiKey: string, from: string, to: string, id: string, oneClick: string): RequestInit {
  return {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': id },
    body: JSON.stringify({
      from,
      to: [to],
      subject: SUBJECT,
      html: emailHtml(id),
      text: emailText(id),
      headers: { 'List-Unsubscribe': `<${oneClick}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
    }),
  };
}

export function sameSecret(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let x = 0;
  for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return x === 0;
}
