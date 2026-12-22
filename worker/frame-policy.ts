/**
 * Who may show this site inside a frame: the site itself and the shell of the office screen, which runs on the
 * screen's own computer (http://127.0.0.1:8080, repo room310-display) and shows /tv2d in an iframe.
 *
 * A Content-Security-Policy with frame-ancestors only: X-Frame-Options cannot name a second site, and it would win in
 * browsers that know no frame-ancestors, so it is not sent. Static files get the same value from public/_headers
 * (tests/static-headers.test.ts keeps the two equal).
 */
export const FRAME_POLICY = "frame-ancestors 'self' http://127.0.0.1:8080 http://localhost:8080";
