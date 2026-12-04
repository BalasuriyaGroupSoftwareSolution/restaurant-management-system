import { useState, useEffect, useRef, type FormEvent, type ChangeEvent } from 'react';
import { APIManager } from '../../../API/ApiManager';
import './MediaManager.scss';

export interface MediaItem {
  id: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  url: string;
  createdAt: string;
}

const MediaThumbnail = ({ item, icon }: { item: MediaItem; icon: string }) => {
  const [hasError, setHasError] = useState(false);

  if (item.mimeType.startsWith('image/') && !hasError) {
    return (
      <img
        src={item.url}
        alt={item.fileName}
        className="media-preview-thumb"
        onError={() => setHasError(true)}
      />
    );
  }

  return <span className="media-icon">{icon}</span>;
};

export const MediaManager = () => {
  const [mediaList, setMediaList] = useState<MediaItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [message, setMessage] = useState<{ text: string; type: 'success' | 'error' } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const fetchMedia = async () => {
    setLoading(true);
    try {
      const res = await APIManager.getMyMedia();
      if (res.ok) {
        const data = await res.json();
        setMediaList(Array.isArray(data) ? data : []);
      }
    } catch {
      setMessage({ text: 'Failed to load media assets.', type: 'error' });
    } finally {
      setLoading(false);
    }
  };

  // First load. `loading` starts as true, and state is only set once the
  // request settles, so the effect itself never sets state synchronously.
  useEffect(() => {
    let cancelled = false;
    APIManager.getMyMedia()
      .then(async (res) => {
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled) setMediaList(Array.isArray(data) ? data : []);
      })
      .catch(() => {
        if (!cancelled) setMessage({ text: 'Failed to load media assets.', type: 'error' });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    setMessage(null);
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 10 * 1024 * 1024) {
      setMessage({ text: 'File exceeds 10MB limit.', type: 'error' });
      return;
    }

    setSelectedFile(file);
  };

  const handleUpload = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      setMessage({ text: 'Please select a file to upload.', type: 'error' });
      return;
    }

    try {
      setUploading(true);
      setMessage(null);
      const res = await APIManager.uploadMedia(selectedFile);

      if (res.ok) {
        const asset: MediaItem = await res.json();
        setMessage({
          text: `File "${asset.fileName}" uploaded successfully! Canonical URL: ${asset.url}`,
          type: 'success',
        });
        setSelectedFile(null);
        if (fileInputRef.current) {
          fileInputRef.current.value = '';
        }
        await fetchMedia();
      } else {
        const err = await res.json().catch(() => ({}));
        setMessage({
          text: err.message || 'Upload failed. Ensure file format is supported.',
          type: 'error',
        });
      }
    } catch {
      setMessage({ text: 'Network error during upload.', type: 'error' });
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (id: string, fileName: string) => {
    if (!window.confirm(`Are you sure you want to delete "${fileName}"?`)) {
      return;
    }

    try {
      setMessage(null);
      const res = await APIManager.deleteMedia(id);
      if (res.ok) {
        setMessage({ text: `"${fileName}" deleted successfully.`, type: 'success' });
        await fetchMedia();
      } else {
        setMessage({ text: 'Failed to delete asset.', type: 'error' });
      }
    } catch {
      setMessage({ text: 'Network error deleting asset.', type: 'error' });
    }
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setMessage({ text: `Copied to clipboard: ${text}`, type: 'success' });
  };

  const formatBytes = (bytes: number) => {
    if (!bytes || bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
  };

  const getFileIcon = (mimeType: string) => {
    if (mimeType.startsWith('image/')) return '🖼️';
    if (mimeType === 'application/pdf') return '📄';
    if (mimeType.startsWith('video/')) return '🎬';
    if (mimeType.includes('text') || mimeType.includes('markdown')) return '📝';
    return '📁';
  };

  return (
    <div className="card">
      <div className="media-header">
        <h3 className="media-title">Media & Documents</h3>
        <button
          type="button"
          className="btn btn-outline media-refresh-btn"
          onClick={fetchMedia}
          disabled={loading}
        >
          {loading ? 'Refreshing...' : 'Refresh'}
        </button>
      </div>

      {message && (
        <div className={`alert alert-${message.type}`}>
          {message.text}
        </div>
      )}

      {/* Upload Form */}
      <form onSubmit={handleUpload} className="media-upload-zone">
        <input
          ref={fileInputRef}
          type="file"
          onChange={handleFileChange}
          className="media-file-input"
          disabled={uploading}
        />
        <button
          type="submit"
          className="btn btn-primary"
          disabled={uploading || !selectedFile}
        >
          {uploading ? 'Uploading to S3...' : 'Upload Document'}
        </button>
      </form>

      {/* Media Asset List */}
      <div className="media-list">
        {loading && mediaList.length === 0 ? (
          <div className="media-empty">Loading documents...</div>
        ) : mediaList.length === 0 ? (
          <div className="media-empty">No documents uploaded yet. Upload a file above to test the authenticated flow.</div>
        ) : (
          mediaList.map((item) => (
            <div key={item.id} className="media-item">
              <div className="media-item-info">
                <a
                  href={item.url}
                  target="_blank"
                  rel="noopener"
                  className="media-thumb-link"
                  title="Click to view file"
                >
                  <MediaThumbnail item={item} icon={getFileIcon(item.mimeType)} />
                </a>

                <div className="media-meta">
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener"
                    className="media-filename"
                    title="Click to view file"
                  >
                    {item.fileName}
                  </a>
                  <div className="media-submeta">
                    <span className="badge-secure">Protected</span>
                    <span>{formatBytes(item.fileSize)}</span>
                    <span>•</span>
                    <span
                      className="media-canonical-url"
                      title="Click to copy canonical URL"
                      onClick={() => copyToClipboard(item.url)}
                    >
                      /media/{item.id}
                    </span>
                    <span>•</span>
                    <span>{new Date(item.createdAt).toLocaleDateString()}</span>
                  </div>
                </div>
              </div>

              <div className="media-item-actions">
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => copyToClipboard(item.url)}
                  title="Copy Canonical URL"
                >
                  Copy Link
                </button>

                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={() => handleDelete(item.id, item.fileName)}
                  title="Delete Document"
                >
                  Delete
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

export default MediaManager;
