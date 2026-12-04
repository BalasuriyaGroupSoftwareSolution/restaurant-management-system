export enum StorageFileType {
  IMAGE = 'image',
  DOCUMENT = 'document',
  ALL = 'all',
}

export const IMAGE_MIME_TO_EXTENSION: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/svg+xml': '.svg',
};

export const IMAGE_EXTENSIONS: readonly string[] = [
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.gif',
  '.svg',
];

export const DOCUMENT_MIME_TO_EXTENSION: Record<string, string> = {
  'application/pdf': '.pdf',
  'text/plain': '.txt',
  'text/csv': '.csv',
  'text/markdown': '.md',
  'application/msword': '.doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  'application/vnd.ms-excel': '.xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
};

export const DOCUMENT_EXTENSIONS: readonly string[] = [
  '.pdf',
  '.txt',
  '.csv',
  '.md',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.mp4',
  '.webm',
  '.mov',
];

export const ALL_MIME_TO_EXTENSION: Record<string, string> = {
  ...IMAGE_MIME_TO_EXTENSION,
  ...DOCUMENT_MIME_TO_EXTENSION,
};

export const ALL_EXTENSIONS: readonly string[] = [
  ...IMAGE_EXTENSIONS,
  ...DOCUMENT_EXTENSIONS,
];
