import DOMPurify from 'dompurify';

export function sanitizeTemplateHtml(html: string) {
  return DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ['style', 'iframe', 'object', 'embed', 'form', 'audio', 'video'],
    FORBID_ATTR: ['srcset', 'style', 'ping'],
  });
}
