/**
 * Routes whose cryptography runs in the browser.
 *
 * Audited against web/app, web/components, and web/lib: there is no fetch,
 * XMLHttpRequest, WebSocket, or sendBeacon on these paths. Keys use
 * crypto.getRandomValues. Hashes use @noble/hashes. Signatures and key
 * agreement use @noble/post-quantum and @noble/curves. The workbench
 * classifier and PSBT parser read only what was pasted. Tool 02 reads a
 * JSON file shipped with the page and does not fetch it. Tool 04 reads a
 * paste and a file the user loads from disk, and it writes an unsigned PSBT
 * in the browser. It does not fetch that file, and it does not broadcast.
 *
 * /envelope is excluded. That page describes CKKS and does not run it.
 * Loading the HTML document is a network request. This list is only the
 * crypto path.
 */
export const ZERO_NETWORK_ROUTES = ["/", "/exchange", "/sign", "/hash", "/messages", "/bitcoin", "/workbench"] as const;

export function isZeroNetworkPath(path: string): boolean {
  const clean = path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path;
  return ZERO_NETWORK_ROUTES.some((route) => (route === "/" ? clean === "/" : clean === route || clean.startsWith(`${route}/`)));
}
