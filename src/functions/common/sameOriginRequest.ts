/** Web APIの変更要求を、同じオリジンからのブラウザー通信に限定する。 */
export function isSameOriginRequest(request: Request) {
  const fetchSite = request.headers.get("sec-fetch-site");
  return request.headers.get("origin") === new URL(request.url).origin && (!fetchSite || fetchSite === "same-origin");
}
