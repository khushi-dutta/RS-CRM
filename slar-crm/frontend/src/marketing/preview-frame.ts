import DOMPurify from 'dompurify';

// Three independent barriers: sanitized markup without any attribute, a sandbox without scripts,
// and a policy that refuses every network request.
export const frame = (html: string) => `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<style>body{font:15px/1.5 system-ui,sans-serif;color:#1d1d1f;background:#fff;margin:16px;overflow-wrap:anywhere}a{color:#0062c4;text-decoration:underline}</style>` +
  DOMPurify.sanitize(html, { ALLOWED_TAGS: ['p','h1','h2','h3','strong','em','u','ul','ol','li','blockquote','br','hr','a'], ALLOWED_ATTR: [], ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false });
