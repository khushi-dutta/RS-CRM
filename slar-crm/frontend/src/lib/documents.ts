import { message } from 'antd';
import { api } from './api';

/** The server answers with an error text or with { code, message }. */
export const errorText = (err: any, fallback: string): string => {
  const data = err?.response?.data;
  const text = typeof data?.error === 'string' ? data.error : data?.error?.message || data?.message;
  if (typeof text === 'string' && text) return text;
  // No answer at all: the network is down or the server cannot be reached
  if (err?.isAxiosError && !err.response) return `${fallback.replace(/\.$/, '')}. Check your internet connection and try again.`;
  return fallback;
};

/** The server accepts these types only, up to 10 files of 10 MB at a time */
export const ACCEPTED_FILES = '.pdf,.jpg,.jpeg,.png,.webp,.doc,.docx';
const MAX_FILES = 10;
const MAX_SIZE = 10 * 1024 * 1024;

/** What is wrong with the chosen files, or null */
export function fileProblem(files: File[]): string | null {
  if (files.some((f) => f.size > MAX_SIZE)) return 'Files can be up to 10 MB each';
  if (files.length > MAX_FILES) return `Please choose up to ${MAX_FILES} files at a time`;
  return null;
}

export function uploadCustomerFiles(customerId: string, type: string, files: File[]) {
  const body = new FormData();
  body.append('customerId', customerId);
  body.append('type', type);
  files.forEach((file) => body.append('files', file));
  return api.post('/documents/upload', body, { headers: { 'Content-Type': 'multipart/form-data' } });
}

/** Opens the tab at once, because browsers block a tab that opens after a request has finished. */
export async function openDocument(id: string) {
  const tab = window.open('', '_blank');
  try {
    const { data } = await api.get(`/documents/${id}/download`);
    if (tab) {
      tab.opener = null;
      tab.location.href = data.url;
    } else {
      message.warning('Please allow pop-ups to open the document');
    }
  } catch (err) {
    tab?.close();
    message.error(errorText(err, 'The document could not be opened'));
  }
}

export function saveFile(content: Blob, name: string) {
  const url = URL.createObjectURL(content);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

/** Saves rows as a CSV file that Excel opens with the right characters. */
export function saveCsv(name: string, header: string[], rows: (string | number | null | undefined)[][]) {
  const cell = (value: string | number | null | undefined) => {
    const text = String(value ?? '');
    // Excel runs text that starts with these as a formula
    const safe = typeof value === 'string' && /^[=+\-@\t]/.test(text) ? `'${text}` : text;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  saveFile(new Blob(['﻿' + [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }), name);
}
