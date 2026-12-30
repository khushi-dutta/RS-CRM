import { useEffect, useRef } from 'react';
import Quill, { Delta } from 'quill';
import 'quill/dist/quill.snow.css';
import { sanitizeTemplateHtml } from './template-html';

type Props = { id?: string; value?: string; onChange?: (html: string) => void };

function snapshotHtml(root: HTMLElement) {
  const snapshot = root.cloneNode(true) as HTMLElement;
  snapshot.querySelectorAll('.ql-ui').forEach(element => element.remove());
  for (const list of snapshot.querySelectorAll('ol:has(> li[data-list])')) {
    let group: HTMLOListElement | HTMLUListElement | undefined;
    for (const item of Array.from(list.children)) {
      const tag = item.getAttribute('data-list') === 'bullet' ? 'ul' : 'ol';
      if (group?.tagName.toLowerCase() !== tag) {
        group = document.createElement(tag);
        list.before(group);
      }
      item.removeAttribute('data-list');
      group.append(item);
    }
    list.remove();
  }
  return sanitizeTemplateHtml(snapshot.innerHTML);
}

export function TemplateRichText({ id, value = '', onChange }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const instance = useRef<Quill | null>(null);
  const currentValue = useRef<string>();
  const notify = useRef(onChange);
  notify.current = onChange;

  useEffect(() => {
    const shell = host.current;
    if (!shell) return;
    const element = document.createElement('div');
    element.style.height = '200px';
    shell.appendChild(element);
    const editor = new Quill(element, {
      theme: 'snow',
      modules: { toolbar: [[{ header: [1, 2, false] }], ['bold', 'italic', 'underline', 'link'],
        [{ list: 'ordered' }, { list: 'bullet' }], ['clean']] },
    });
    instance.current = editor;
    currentValue.current = undefined;
    editor.root.setAttribute('role', 'textbox');
    editor.root.setAttribute('aria-label', 'Message Body');
    if (id) editor.root.id = id;

    const change = () => {
      const html = editor.getLength() === 1 ? '' : snapshotHtml(editor.root);
      currentValue.current = html;
      notify.current?.(html);
    };
    const paste = (event: ClipboardEvent) => {
      const transfer = event.clipboardData;
      if (!transfer) return;
      const html = transfer.getData('text/html');
      const text = transfer.getData('text/plain');
      if (!html && !text) return;
      event.preventDefault();
      const range = editor.getSelection(true);
      if (!range) return;
      const insert = editor.clipboard.convert({ html: sanitizeTemplateHtml(html), text }, editor.getFormat(range.index));
      editor.updateContents(new Delta().retain(range.index).delete(range.length).concat(insert), 'user');
      editor.setSelection(range.index + insert.length(), 0, 'silent');
    };
    const drop = (event: DragEvent) => {
      if (event.dataTransfer?.types.includes('text/html')) event.preventDefault();
    };
    editor.on('text-change', change);
    editor.root.addEventListener('paste', paste, true);
    editor.root.addEventListener('drop', drop, true);
    return () => {
      editor.off('text-change', change);
      editor.root.removeEventListener('paste', paste, true);
      editor.root.removeEventListener('drop', drop, true);
      instance.current = null;
      shell.replaceChildren();
    };
  }, [id]);

  useEffect(() => {
    const editor = instance.current;
    const sanitized = sanitizeTemplateHtml(value);
    if (!editor || sanitized === currentValue.current) return;
    currentValue.current = sanitized;
    editor.setContents(editor.clipboard.convert({ html: sanitized }), 'silent');
  }, [id, value]);

  return <div ref={host} className="mb-11" />;
}
