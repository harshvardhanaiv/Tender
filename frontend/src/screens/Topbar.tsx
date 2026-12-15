// The top bar's avatar initial and credit balance: the text, or a grey loading bar while the account is read.
// Draws exactly topbarValueHtml() in web/js/app/04-account-credits.js, which reads the account and sets the classes.

export function TopbarValue({ kind, text }: { kind: string; text: string | null }) {
  return text == null ? <span className={"topbar-skeleton topbar-skeleton--" + kind}></span> : <>{String(text)}</>;
}
