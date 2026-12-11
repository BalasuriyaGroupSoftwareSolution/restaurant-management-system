import { useEffect, useMemo, useRef, useState } from 'react';
import { ImagePlus, Trash2, UtensilsCrossed } from 'lucide-react';
import { API_URL } from '../../../constants';
import { photoUrl, samplePhotoBlob, shrinkPhoto, type SamplePhoto } from './menu-photo-api';

/** The small square in the item list: the photo, or the item's first letter. */
export function MenuThumb({ name, imagePath, onClick }: { name: string; imagePath?: string | null; onClick?: () => void }) {
  const url = photoUrl(imagePath);
  const [failed, setFailed] = useState(false);
  const inner = url && !failed ? <img src={url} alt="" onError={() => setFailed(true)} /> : name.slice(0, 1).toUpperCase();
  if (!onClick) return <span className="menu-thumb">{inner}</span>;
  return (
    <button type="button" className="menu-thumb is-button" title={url ? 'Change photo' : 'Add a photo'} aria-label={`Photo of ${name}`} onClick={onClick}>
      {inner}
    </button>
  );
}

/**
 * Choose, replace or remove a photo. `current` is the saved photo; the
 * picked file is only previewed until the parent saves it.
 */
export function PhotoPicker({
  current,
  picked,
  onPick,
  onRemove,
  busy,
}: {
  current: string | null;
  picked: Blob | null;
  onPick: (photo: Blob | null, error?: string) => void;
  onRemove?: () => void;
  busy?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const preview = useMemo(() => (picked ? URL.createObjectURL(picked) : null), [picked]);
  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);
  const shown = preview ?? photoUrl(current);

  const choose = async (file: File | undefined) => {
    if (!file) return;
    try {
      onPick(await shrinkPhoto(file));
    } catch (err) {
      onPick(null, err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="menu-photo">
      <div
        className="menu-photo-frame"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          void choose(e.dataTransfer.files[0]);
        }}
      >
        {shown ? (
          <img src={shown} alt="Item photo" />
        ) : (
          <div className="menu-photo-empty">
            <UtensilsCrossed size={28} />
            <span>No photo yet. The till shows a coloured tile.</span>
          </div>
        )}
      </div>
      <div className="menu-photo-actions">
        <input
          ref={input}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          hidden
          aria-label="Photo file"
          onChange={(e) => {
            void choose(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        <button type="button" className="btn btn-outline" disabled={busy} onClick={() => input.current?.click()}>
          <ImagePlus size={16} />
          {shown ? 'Replace photo' : 'Add photo'}
        </button>
        {(picked || (current && onRemove)) && (
          <button type="button" className="btn btn-outline danger" disabled={busy} onClick={() => (picked ? onPick(null) : onRemove?.())}>
            <Trash2 size={16} />
            {picked ? 'Undo' : 'Remove photo'}
          </button>
        )}
      </div>
      <p className="ui-sub">JPG, PNG or WebP. Square or landscape food photos look best. You can drop a file on the box.</p>
    </div>
  );
}

/**
 * The food photos that ship with DineFlow. Clicking one picks it like a
 * photo from the computer; it is saved when the item is saved.
 */
export function SamplePhotos({ samples, onPick }: { samples: SamplePhoto[]; onPick: (photo: Blob | null, error?: string) => void }) {
  const [chosen, setChosen] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  if (samples.length === 0) return null;
  const pick = async (s: SamplePhoto) => {
    try {
      onPick(await samplePhotoBlob(s));
      setChosen(s.file);
    } catch (e) {
      onPick(null, e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <>
      <div className="menu-row-head">
        <button type="button" className="menu-link-btn" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Hide sample photos' : 'No photo? Pick a sample photo'}
        </button>
      </div>
      {open && (
      <div className="menu-samples">
        {samples.map((s) => (
          <button key={s.file} type="button" className={`menu-sample${chosen === s.file ? ' is-on' : ''}`} onClick={() => void pick(s)} aria-label={`Use the ${s.label} photo`}>
            <img src={`${API_URL}${s.url}`} alt="" loading="lazy" />
            {s.label}
          </button>
        ))}
      </div>
      )}
    </>
  );
}
