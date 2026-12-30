import { formatInvite } from "@slashit/core";

/**
 * What an invite link opens in a browser. It says nothing about the group, and looks the same for a code that does not
 * exist, so it cannot be used to try out codes. `code` has only the letters of a code in it.
 */
export const joinPage = (code: string) =>
  door({
    preview: "You are invited to a group on SlashIt",
    title: "Your group invite on SlashIt",
    heading: "You are invited to a group",
    text: "See who is in it and accept in the app.",
    button: "Open invite",
    link: `slashit://join?code=${code}`,
    more: `<p>If nothing opens, type this code in SlashIt:</p>\n<strong>${formatInvite(code)}</strong>`,
  });

/** What a link to pay back opens in a browser. What is owed, and to whom, is only shown in the app, to someone who is signed in. */
export const payPage = (code: string) =>
  door({
    preview: "A friend split a payment with you",
    title: "Your share on SlashIt",
    heading: "A friend split a payment with you",
    text: "See your share and repay it in the app.",
    button: "Open in SlashIt",
    link: `slashit://pay?code=${code}`,
    more: "",
  });

/** The way from a browser into the app. Only text from this file and checked codes go into it. */
function door({ preview, title, heading, text, button, link, more }: Record<"preview" | "title" | "heading" | "text" | "button" | "link" | "more", string>): Response {
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta property="og:title" content="${preview}">
<meta property="og:description" content="Split what you pay for with your friends.">
<title>${title}</title>
<style>
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #F9F7F1; color: #1E1410; font: 17px/1.5 system-ui, sans-serif; }
  main { width: min(100% - 48px, 380px); padding: 32px 0; }
  h1 { margin: 0 0 8px; font-size: 32px; line-height: 1.15; letter-spacing: -0.02em; }
  p { margin: 0; color: #6E625C; }
  strong { display: block; margin: 12px 0 28px; padding: 14px 0; border-radius: 26px; background: #FFFDF9; box-shadow: 0 8px 24px rgba(120, 60, 15, 0.09), 0 0 1px rgba(90, 40, 10, 0.3); text-align: center; font-size: 26px; letter-spacing: 0.04em; user-select: all; }
  a { display: block; margin: 28px 0; padding: 15px; border-radius: 28px; background: #E85500; color: #FFF; text-align: center; font-size: 18px; font-weight: 700; text-decoration: none; }
  a:focus-visible { outline: 3px solid #1E1410; outline-offset: 3px; }
</style>
</head>
<body>
<main>
<h1>${heading}</h1>
<p>${text}</p>
<a href="${link}">${button}</a>
${more}
<p>No SlashIt yet? Ask whoever sent you this for the app, then come back to this link.</p>
</main>
</body>
</html>`;
  return new Response(html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      "referrer-policy": "no-referrer",
      "x-content-type-options": "nosniff",
    },
  });
}
