/**
 * What a person may attach: the files a model reads through Converse, each
 * within the size Converse accepts (RN-STO-003).
 */

import type { AttachmentKind } from '../store/data.js';

export interface AttachmentType {
  readonly kind: AttachmentKind;
  readonly format: string;
  readonly mediaType: string;
  readonly maxBytes: number;
}

const DOCUMENT_BYTES = 4_500_000;
const IMAGE_BYTES = 3_750_000;

const TYPES: Record<string, AttachmentType> = {
  pdf: { kind: 'document', format: 'pdf', mediaType: 'application/pdf', maxBytes: DOCUMENT_BYTES },
  csv: { kind: 'document', format: 'csv', mediaType: 'text/csv', maxBytes: DOCUMENT_BYTES },
  doc: { kind: 'document', format: 'doc', mediaType: 'application/msword', maxBytes: DOCUMENT_BYTES },
  docx: {
    kind: 'document',
    format: 'docx',
    mediaType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    maxBytes: DOCUMENT_BYTES,
  },
  xls: { kind: 'document', format: 'xls', mediaType: 'application/vnd.ms-excel', maxBytes: DOCUMENT_BYTES },
  xlsx: {
    kind: 'document',
    format: 'xlsx',
    mediaType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    maxBytes: DOCUMENT_BYTES,
  },
  html: { kind: 'document', format: 'html', mediaType: 'text/html', maxBytes: DOCUMENT_BYTES },
  txt: { kind: 'document', format: 'txt', mediaType: 'text/plain', maxBytes: DOCUMENT_BYTES },
  md: { kind: 'document', format: 'md', mediaType: 'text/markdown', maxBytes: DOCUMENT_BYTES },
  png: { kind: 'image', format: 'png', mediaType: 'image/png', maxBytes: IMAGE_BYTES },
  jpg: { kind: 'image', format: 'jpeg', mediaType: 'image/jpeg', maxBytes: IMAGE_BYTES },
  jpeg: { kind: 'image', format: 'jpeg', mediaType: 'image/jpeg', maxBytes: IMAGE_BYTES },
  gif: { kind: 'image', format: 'gif', mediaType: 'image/gif', maxBytes: IMAGE_BYTES },
  webp: { kind: 'image', format: 'webp', mediaType: 'image/webp', maxBytes: IMAGE_BYTES },
};

export const ACCEPTED_EXTENSIONS = Object.keys(TYPES);

export function attachmentTypeOf(name: string): AttachmentType | undefined {
  const extension = /\.([A-Za-z0-9]+)$/.exec(name)?.[1]?.toLowerCase();
  return extension ? TYPES[extension] : undefined;
}

/** The most attachments a conversation reads with its project's, which is what one Converse call takes. */
export const MAX_READ_ATTACHMENTS = 5;

/** How long an upload holds its room before it is given back, unfinished. */
export const UPLOAD_SECONDS = 900;
