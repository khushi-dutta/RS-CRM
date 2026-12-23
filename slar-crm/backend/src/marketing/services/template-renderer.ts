// Deterministic {{variable}} rendering. Template content is data: no expressions, paths or helpers.
export const variableNames = ['customerName','companyName','festivalName','eventName','discount','offerCode',
  'validUntil','contactNumber','website','bookingLink'] as const;
export type Variable = typeof variableNames[number];
export type Values = Partial<Record<Variable, string>>;
const urlVariables: readonly string[] = ['website','bookingLink'];
const placeholder = /(?<!\{)\{\{\s*([A-Za-z]+)\s*\}\}(?!\})/g;

export const escapeHtml = (value: string) => value.replace(/[&<>"'`]/g, c => '&#' + c.charCodeAt(0) + ';');
export function safeUrl(value: string) {
  if (value.length > 500 || !/^https:\/\/[^\s"'<>`\\{}\p{Cc}]+$/iu.test(value)) return false;
  try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password; } catch { return false; }
}
export function checkPlaceholders(source: string) {
  const names = [...source.matchAll(placeholder)].map(match => match[1]);
  const unknown = names.some(name => !(variableNames as readonly string[]).includes(name));
  const malformed = /\{\{|\}\}/.test(source.replace(placeholder, ''));
  return { names: [...new Set(names)] as Variable[], problem: malformed ? 'MALFORMED_VARIABLE' : unknown ? 'UNKNOWN_VARIABLE' : null };
}
export const linkTarget = (value: string) => {
  const name = /^\{\{\s*([A-Za-z]+)\s*\}\}$/.exec(value)?.[1];
  return name ? urlVariables.includes(name) : safeUrl(value);
};

// This accepts or rejects and never repairs. Every "<" must begin one of these exact tags,
// so scripts, handlers, styles, frames, images and comments have no accepted spelling.
const tag = /<(\/?)(p|h1|h2|h3|strong|em|u|ul|ol|li|blockquote|br|hr|a)(?: href="([^"]*)")?>/g;
export function checkHtml(source: string) {
  if (/</.test(source.replace(tag, ''))) return 'UNSAFE_HTML';
  const open: string[] = [];
  for (const [, close, name, href] of source.matchAll(tag)) {
    if (name === 'a' && !close ? href === undefined : href !== undefined) return 'UNSAFE_HTML';
    if (href !== undefined && !linkTarget(href)) return 'UNSAFE_URL';
    if (name === 'br' || name === 'hr') { if (close) return 'UNSAFE_HTML'; }
    else if (!close) open.push(name);
    else if (open.pop() !== name) return 'UNBALANCED_HTML';
  }
  return open.length ? 'UNBALANCED_HTML' : null;
}

const fill = (source: string, values: Values, missing: Set<Variable>, encode: (value: string) => string) =>
  source.replace(placeholder, (_match, name: Variable) => {
    const value = Object.prototype.hasOwnProperty.call(values, name) ? values[name]?.replace(/\p{Cc}+/gu, ' ').trim() : '';
    if (!value || (urlVariables.includes(name) && !safeUrl(value))) { missing.add(name); return encode('[' + name + ']'); }
    return encode(value);
  });
const decode = (value: string) => value.replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const plain = (html: string) => decode(html
  .replace(/<a href="([^"]*)">([\s\S]*?)<\/a>/g, '$2 ($1)').replace(/<li>/g, '- ')
  .replace(/<br>|<hr>|<\/(p|h1|h2|h3|li|blockquote|ul|ol)>/g, '\n').replace(tag, ''))
  .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

export type Renderable = { channel: 'EMAIL' | 'FACEBOOK' | 'INSTAGRAM'; subject: string | null; body: string;
  textBody: string | null; ctaText: string | null; ctaUrl: string | null; hashtags: string[] };

// Callers that deliver must refuse output while missing is not empty.
export function renderTemplate(template: Renderable, values: Values) {
  const missing = new Set<Variable>();
  const text = (source: string) => fill(source, values, missing, v => v);
  const { channel, subject, body, textBody, ctaText, ctaUrl, hashtags } = template;
  const result = { subject: null as string | null, html: null as string | null, text: null as string | null, caption: null as string | null };
  if (channel === 'EMAIL') {
    const link = ctaText && ctaUrl ? '\n<p><a href="' + (ctaUrl.startsWith('{') ? ctaUrl : escapeHtml(ctaUrl)) + '">' + escapeHtml(ctaText) + '</a></p>' : '';
    const html = fill(body + link, values, missing, escapeHtml);
    // An unresolved link placeholder is never left as a clickable address.
    result.html = html.replace(/<a href="\[[A-Za-z]+\]">/g, '<a href="https://example.invalid/">');
    result.subject = text(subject ?? '');
    result.text = text((textBody ?? plain(body)) + (ctaText && ctaUrl ? '\n\n' + ctaText + ': ' + ctaUrl : ''));
  } else {
    result.caption = [text(body), ctaText ? text(ctaText + (ctaUrl ? ': ' + ctaUrl : '')) : '', hashtags.join(' ')].filter(Boolean).join('\n\n');
  }
  return { ...result, missing: [...missing].sort() };
}
