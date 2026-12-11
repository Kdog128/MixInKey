/**
 * Log hygiene for provider errors: `errorText(err)` is an error's message
 * with credential-looking query parameters (`api_key`, `apikey`, `key`,
 * `token`, `access_token`, `client_secret`) and bearer tokens masked — a
 * fetch error such as "Failed to parse URL from https://…?api_key=…" would
 * otherwise print the key. Use it instead of logging the raw error object.
 *
 * Used by the provider clients (`lib/getsongbpm.ts`, `lib/lastfm-user.ts`,
 * `lib/deezer.ts`, …). Key exports: `redactSecrets`, `errorText`.
 */

const SECRET_PARAM = /([?&](?:api_key|apikey|key|token|access_token|client_secret)=)[^&\s"')]+/gi;
const BEARER = /(Bearer\s+)[A-Za-z0-9._~+/=-]+/g;

/** `text` with secret query values and bearer tokens replaced by •••. */
export function redactSecrets(text: string): string {
  return text.replace(SECRET_PARAM, "$1•••").replace(BEARER, "$1•••");
}

/** A loggable one-line description of `err` (its name when it's a timeout or abort), secrets masked. */
export function errorText(err: unknown): string {
  if (err instanceof Error) {
    const cause = err.cause instanceof Error ? ` (${err.cause.message})` : "";
    return redactSecrets(`${err.name === "Error" ? "" : `${err.name}: `}${err.message}${cause}`);
  }
  return redactSecrets(String(err));
}
