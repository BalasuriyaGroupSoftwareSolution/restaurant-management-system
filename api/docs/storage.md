# Storage & Media Module

Location: `src/storage` and `src/media`.
Provides S3-compatible object storage integration using **Garage**, supporting direct file uploads via Multer-S3, TypeORM lifecycle hooks, and dual GitHub-style media architecture:
1. **Public Media (Avatar Model)**: Zero-overhead, unsigned public storage/CDN URLs with no S3 credentials leaked and no DB queries.
2. **Secure Documents (Private Attachments Model)**: `MediaAssetEntity` (extending `BaseEntity`) with strict database ownership verification (`ownerId === user.id`) before issuing 60s temporary 302 redirects or direct streams.

---

## 1. Structure

| Path | Purpose |
| :--- | :--- |
| `src/storage/storage.module.ts` | Core storage module exporting `StorageService`. |
| `src/storage/storage.service.ts` | Service wrapping AWS SDK v3 `S3Client`, handling public URLs, presigned URLs, streaming, and deletions. |
| `src/storage/interfaces/` | File type enums (`IMAGE`, `DOCUMENT`, `ALL`), MIME definitions, and `StorageDeliveryMode`. |
| `src/storage/interceptors/` | Multer-S3 upload interceptor factories (`SingleFile`, `MultiFile`, `MultipleNamedFiles`). |
| `src/media/media.module.ts` | Dedicated media delivery module importing `StorageModule`, `AuthModule`, and `TypeOrmModule.forFeature([MediaAssetEntity])`. |
| `src/media/entities/media-asset.entity.ts` | `MediaAssetEntity` extending `BaseEntity` tracking secure assets, storage keys, and user relations. |
| `src/media/media.service.ts` | Business logic for asset lookup, ownership authorization, and file delivery. |
| `src/media/media.controller.ts` | Clean, minimal controller exposing `@UseGuards(JwtCookieAuthGuard) @Get(':id')`. |
| `src/user-domain/user/subscriber/` | Entity subscribers resolving unsigned public CDN URLs for user profile pictures on load. |

---

## 2. Storage Engine: Garage

The backend uses **Garage** (`dxflrs/garage:v2.3.0`), a lightweight S3-compatible distributed object storage engine:
- **Single-Node Mode**: Local development container running with `--single-node --default-bucket`.
- **Region Validation**: Garage strictly enforces SigV4 region signatures; `garage.toml`'s `s3_region` must match `AWS_REGION` in `.env` (default: `us-east-1`).
- **Secret Minimum Length**: `AWS_SECRET_KEY` must be at least 16 characters.
- **Ports**:
  - `${DOCKER_GARAGE_PORT:-7030}:3900` (S3 API).
- **Log Tuning**: `RUST_LOG: 'garage=info,garage_api_common=warn'` suppresses verbose HTTP request dumps.

---

## 3. Configuration

| Variable | Description | Default / Example |
| :--- | :--- | :--- |
| `DOCKER_GARAGE_PORT` | Host port exposed for Garage S3 API | `7030` |
| `AWS_ACCESS_KEY` | S3 access key ID for Garage | `odysseus_garage_key` |
| `AWS_SECRET_KEY` | S3 secret key (min 16 characters for Garage) | `odysseus_garage_secret_min16chars` |
| `AWS_REGION` | S3 SigV4 region (must match garage.toml) | `us-east-1` |
| `AWS_BUCKET_NAME` | Default bucket name created by Garage | `odysseus-bucket` |
| `AWS_ENDPOINT` | HTTP URL for Garage S3 endpoint | `http://localhost:7030` |
| `AWS_FORCE_PATH_STYLE` | Enables path-style addressing (`/bucket/key`) | `true` |
| `STORAGE_DELIVERY_MODE` | Delivery mode for secure media: `redirect` or `stream` | `redirect` |

---

## 4. Media Delivery Architecture

### A. Avatars & Public User Media
- **URL**: Presigned URL generated via `StorageService.generateSignedUrl(key)`.
- **Privacy**: Keeps the S3 bucket 100% private with no public bucket policy needed.
- **Security**: AWS SigV4 signatures cannot be reversed to reveal secrets.
- Populated on `UserEntity.profilePicUrl` dynamically during `UserEntitySubscriber.afterLoad` and `UserService.update`.

### B. Secure Documents & Private Media (GitHub Attachment Model)
- **URL**: `GET /media/:id` (where `:id` is the `MediaAssetEntity.id`)
- **Controller**: Guarded by `JwtCookieAuthGuard`.
- **Authorization**: `MediaService.getSecureAsset(id, user)` validates ownership (`asset.userId === user.id`). If unauthorized, it returns an opaque `404 Not Found` (GitHub standard) to prevent resource enumeration.
- **Delivery**: Always issues an HTTP 302 Found redirect to a temporary (60s) S3 SigV4 presigned URL with `Cache-Control: private, no-cache, no-store, must-revalidate`.

### C. Complete Media API Endpoints
The `MediaController` provides full authenticated media management matching GitHub's attachment flow:

1. **Upload Asset (`POST /media/upload`)**:
   - Streams multipart file directly to S3 via `SingleFileStorageInterceptor('file', 'documents', StorageFileType.ALL)`.
   - Saves `MediaAssetEntity` record tied to authenticated user (`userId: user.id`).
   - Returns canonical clean URL:
     ```json
     {
       "id": "c1a2b3d4e5f6",
       "fileName": "document.pdf",
       "mimeType": "application/pdf",
       "fileSize": 10240,
       "url": "http://localhost:3000/media/c1a2b3d4e5f6",
       "createdAt": "2026-11-02T01:50:00.000Z"
     }
     ```

2. **List User Assets (`GET /media`)**:
   - Returns all media assets owned by the authenticated user with their canonical URLs.

3. **Deliver Asset (`GET /media/:id`)**:
   - Verifies session cookie and user ownership (`asset.userId === user.id`).
   - Issues HTTP 302 Found redirect to a 60-second S3 presigned URL.

4. **Delete Asset (`DELETE /media/:id`)**:
   - Validates ownership, deletes the physical S3 object, and removes the database record.

### 4. Automatic URL Resolution via TypeORM Lifecycle Subscribers
Entities with storage keys (e.g. `UserEntity.profilePicKey`) automatically have their read-only URL (`profilePicUrl`) populated upon loading via entity subscribers using presigned URLs.
