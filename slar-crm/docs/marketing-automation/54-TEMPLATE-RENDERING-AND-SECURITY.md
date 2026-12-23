# Template rendering and security

Code: backend/src/marketing/services/template-renderer.ts and the frame function in frontend/src/marketing/Templates.tsx.

## Saving

The backend has no HTML sanitizer package, and adding one needs approval. The server therefore does not clean HTML. It accepts a small fixed grammar and refuses everything else.

- Tags: p, h1, h2, h3, strong, em, u, ul, ol, li, blockquote, br, hr and a. They must be lower case and correctly nested.
- The only attribute is href on a, in double quotes. It must be a complete https address without credentials, or exactly {{website}} or {{bookingLink}}.
- Every other use of < is refused. Scripts, event handlers, styles, images, frames, forms, SVG and comments therefore have no accepted form.

Text that needs a literal < must use `&lt;`.

## Rendering

- Variables come from a fixed list. Values are read as own properties only. There are no expressions, paths, helpers or code evaluation.
- Each value is inserted once and never expanded again, so a value that contains {{website}} stays text.
- Values are HTML-escaped in HTML and unchanged in the subject, plain text and captions. Control characters, including line breaks, become spaces, which prevents subject header injection.
- Link variables must pass the same https check. An unsafe or absent value is reported as missing.

renderTemplate returns the missing variables. A sender must refuse output while that list is not empty.

## Preview

Three independent barriers protect the page:

1. The existing frontend DOMPurify package cleans the server's HTML again, with the same tags and no attributes. Links appear as text and cannot be opened.
2. The result is shown in an iframe with an empty sandbox, so scripts, forms and same-origin access are off.
3. A content policy inside the frame blocks every network request, so no tracking pixel or remote resource can load.

Captions, subjects, plain text and stored source are shown as text.

## Data protection

Preview items show a masked address and no phone, postal address, Aadhaar, consumer number, financial or document data. Audit entries contain only the action, record identifier and ownership. Validation errors name a field and reason but never repeat its value. Cached page data is keyed by user, scope and filters, and is dropped when its view closes.
