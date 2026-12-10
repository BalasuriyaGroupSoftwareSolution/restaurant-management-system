import {
  DeleteObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { MulterOptions } from '@nestjs/platform-express/multer/interfaces/multer-options.interface.js';
import multerS3 from 'multer-s3';
import { basename } from 'node:path';
import { createReadStream, statSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';
import { ENV_KEYS } from '../config/env.keys.js';
import {
  ALL_EXTENSIONS,
  ALL_MIME_TO_EXTENSION,
  DOCUMENT_EXTENSIONS,
  DOCUMENT_MIME_TO_EXTENSION,
  IMAGE_EXTENSIONS,
  IMAGE_MIME_TO_EXTENSION,
  StorageFileType,
} from './interfaces/storage-file-type.interface.js';
import { StorageDeliveryMode } from './interfaces/storage-delivery-mode.enum.js';

const EXT_TO_MIME: Record<string, string> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  webp: 'image/webp',
};

export interface FileStreamResult {
  stream: Readable;
  contentType: string;
  contentLength?: number;
  eTag?: string;
}
@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private readonly s3Client: S3Client;
  private readonly bucketName: string;
  private readonly forcePathStyle: boolean;
  private readonly endpoint: string;
  private readonly defaultDeliveryMode: StorageDeliveryMode;
  private readonly UPLOAD_BASE_DIR = 'uploads';

  constructor(private readonly configService: ConfigService) {
    this.bucketName = this.configService.getOrThrow<string>(ENV_KEYS.AWS_BUCKET_NAME);
    this.endpoint = this.configService.getOrThrow<string>(ENV_KEYS.AWS_ENDPOINT);
    this.forcePathStyle =
      this.configService.getOrThrow<string>(ENV_KEYS.AWS_FORCE_PATH_STYLE) === 'true';

    const configuredMode = this.configService.get<string>(ENV_KEYS.STORAGE_DELIVERY_MODE);
    this.defaultDeliveryMode =
      configuredMode === StorageDeliveryMode.STREAM
        ? StorageDeliveryMode.STREAM
        : StorageDeliveryMode.REDIRECT;

    this.s3Client = new S3Client({
      region: this.configService.getOrThrow<string>(ENV_KEYS.AWS_REGION),
      credentials: {
        accessKeyId: this.configService.getOrThrow<string>(ENV_KEYS.AWS_ACCESS_KEY),
        secretAccessKey: this.configService.getOrThrow<string>(ENV_KEYS.AWS_SECRET_KEY),
      },
      endpoint: this.endpoint,
      forcePathStyle: this.forcePathStyle,
    });
  }

  getDeliveryMode(): StorageDeliveryMode {
    return this.defaultDeliveryMode;
  }

  async deleteFile(key: string): Promise<void> {
    try {
      await this.s3Client.send(
        new DeleteObjectCommand({
          Bucket: this.bucketName,
          Key: key,
        }),
      );
    } catch (error) {
      this.logger.error(`Failed to delete object from storage: ${key}`, error);
    }
  }

  async deleteFileWithURL(url: string): Promise<void> {
    const key = this.getKeyFromUrl(url);
    await this.deleteFile(key);
  }

  getKeyFromUrl(url: string): string {
    const urlObj = new URL(url);

    if (this.forcePathStyle) {
      const pathParts = urlObj.pathname.split('/');
      // pathParts: ['', bucketName, ...keyParts]
      if (pathParts.length >= 3 && pathParts[1] === this.bucketName) {
        return pathParts.slice(2).join('/');
      }
      throw new BadRequestException('URL does not match expected path-style format');
    }

    return urlObj.pathname.replace(/^\/+/, '');
  }

  getMulterS3Options(
    dirName: string,
    fileType: StorageFileType = StorageFileType.ALL,
  ): MulterOptions {
    const allowedMimes =
      fileType === StorageFileType.IMAGE
        ? IMAGE_MIME_TO_EXTENSION
        : fileType === StorageFileType.DOCUMENT
          ? DOCUMENT_MIME_TO_EXTENSION
          : ALL_MIME_TO_EXTENSION;

    const allowedExtensions =
      fileType === StorageFileType.IMAGE
        ? IMAGE_EXTENSIONS
        : fileType === StorageFileType.DOCUMENT
          ? DOCUMENT_EXTENSIONS
          : ALL_EXTENSIONS;

    return {
      limits: {
        fileSize: 10 * 1024 * 1024, // 10MB limit
        files: 5,
      },
      storage: multerS3({
        s3: this.s3Client,
        bucket: this.bucketName,
        contentType: multerS3.AUTO_CONTENT_TYPE,
        key: (_req, file, cb) => {
          const ext = allowedMimes[file.mimetype] ?? '';
          const filename = this.createKey(dirName, `${randomUUID()}${ext}`);
          cb(null, filename);
        },
      }),
      fileFilter: (_req, file, cb) => {
        const lastDotIndex = file.originalname.lastIndexOf('.');
        if (lastDotIndex === -1) {
          return cb(new BadRequestException('File must have a valid extension'), false);
        }

        const ext = file.originalname.substring(lastDotIndex).toLowerCase();
        if (!allowedMimes[file.mimetype] || !allowedExtensions.includes(ext)) {
          const message =
            fileType === StorageFileType.ALL
              ? 'File type is not allowed'
              : `File type is not allowed. Expected ${fileType} file.`;
          return cb(new BadRequestException(message), false);
        }

        cb(null, true);
      },
    };
  }

  async generateSignedUrl(key: string, expiresIn: number = 86400): Promise<string> {
    const ext = key.split('.').pop()?.toLowerCase();
    const contentType = ext ? EXT_TO_MIME[ext] : undefined;

    const command = new GetObjectCommand({
      Bucket: this.bucketName,
      Key: key,
      ResponseContentDisposition: 'inline',
      ...(contentType && { ResponseContentType: contentType }),
    });

    return getSignedUrl(this.s3Client, command, { expiresIn });
  }

  async getFileStream(key: string): Promise<FileStreamResult> {
    try {
      const ext = key.split('.').pop()?.toLowerCase();
      const fallbackContentType = ext ? EXT_TO_MIME[ext] : 'application/octet-stream';

      const response = await this.s3Client.send(
        new GetObjectCommand({
          Bucket: this.bucketName,
          Key: key,
        }),
      );

      if (!response.Body) {
        throw new NotFoundException(`File not found or empty: ${key}`);
      }

      return {
        stream: response.Body as Readable,
        contentType: response.ContentType ?? fallbackContentType,
        contentLength: response.ContentLength,
        eTag: response.ETag,
      };
    } catch (error: unknown) {
      if (error instanceof NotFoundException) throw error;
      this.logger.error(`Failed to stream object from storage: ${key}`, error);
      throw new NotFoundException(`File not found: ${key}`);
    }
  }

  getFullUrl(key: string): string {
    if (this.forcePathStyle) {
      return `${this.endpoint}/${this.bucketName}/${key}`;
    }
    return `${this.endpoint}/${key}`;
  }

  async uploadLocalFileToStorage(
    filePath: string,
    savingLocation: string,
    fileType: StorageFileType = StorageFileType.ALL,
  ): Promise<string> {
    const fileStat = statSync(filePath);

    if (fileStat.size > 10 * 1024 * 1024) {
      throw new BadRequestException('File size exceeds the 10MB limit');
    }

    const allowedExtensions =
      fileType === StorageFileType.IMAGE
        ? IMAGE_EXTENSIONS
        : fileType === StorageFileType.DOCUMENT
          ? DOCUMENT_EXTENSIONS
          : ALL_EXTENSIONS;

    const lastDotIndex = filePath.lastIndexOf('.');
    const ext = lastDotIndex !== -1 ? filePath.substring(lastDotIndex).toLowerCase() : '';
    if (!allowedExtensions.includes(ext)) {
      throw new BadRequestException('File type is not allowed');
    }

    const key = this.createKey(savingLocation, basename(filePath));
    const fileStream = createReadStream(filePath);

    await this.s3Client.send(
      new PutObjectCommand({
        Bucket: this.bucketName,
        Key: key,
        Body: fileStream,
        ContentLength: fileStat.size,
      }),
    );

    return key;
  }

  async putObject(
    key: string,
    body: Buffer | Uint8Array | string | Readable,
    contentType: string,
    contentLength?: number,
  ): Promise<void> {
    await this.s3Client.send(
      new PutObjectCommand({
        Bucket: this.bucketName,
        Key: key,
        Body: body,
        ContentType: contentType,
        ...(contentLength !== undefined ? { ContentLength: contentLength } : {}),
      }),
    );
  }

  async listObjects(prefix: string): Promise<{ key: string; lastModified: Date | null; size: number }[]> {
    const items: { key: string; lastModified: Date | null; size: number }[] = [];
    let token: string | undefined;
    do {
      const res = await this.s3Client.send(
        new ListObjectsV2Command({
          Bucket: this.bucketName,
          Prefix: prefix,
          ContinuationToken: token,
        }),
      );
      for (const obj of res.Contents ?? []) {
        if (obj.Key) {
          items.push({
            key: obj.Key,
            lastModified: obj.LastModified ?? null,
            size: obj.Size ?? 0,
          });
        }
      }
      token = res.IsTruncated ? res.NextContinuationToken : undefined;
    } while (token);
    return items;
  }

  async generateDownloadUrl(key: string, filename: string, expiresIn = 300): Promise<string> {
    const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, '_');
    const command = new GetObjectCommand({
      Bucket: this.bucketName,
      Key: key,
      ResponseContentDisposition: `attachment; filename="${safeName}"`,
    });
    return getSignedUrl(this.s3Client, command, { expiresIn });
  }

  private createKey(savingDir: string, fileName: string): string {
    return `${this.UPLOAD_BASE_DIR}/${savingDir}/${fileName.replace(/\s+/g, '_')}`;
  }
}
