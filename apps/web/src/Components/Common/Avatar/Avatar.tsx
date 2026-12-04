import { useState } from 'react';
import './Avatar.scss';

export interface AvatarProps {
  src?: string | null;
  firstName?: string;
  lastName?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_MAP = {
  sm: 32,
  md: 40,
  lg: 64,
  xl: 96,
};

const FONT_SIZE_MAP = {
  sm: '12px',
  md: '15px',
  lg: '24px',
  xl: '36px',
};

export const Avatar = ({
  src,
  firstName = '',
  lastName = '',
  size = 'md',
  className = '',
}: AvatarProps) => {
  const [imgError, setImgError] = useState(false);

  const dimension = SIZE_MAP[size] || SIZE_MAP.md;
  const fontSize = FONT_SIZE_MAP[size] || FONT_SIZE_MAP.md;

  const getInitials = () => {
    const first = firstName ? firstName.trim()[0] : '';
    const last = lastName ? lastName.trim()[0] : '';
    const initials = `${first}${last}`.toUpperCase();
    return initials || '?';
  };

  const getBackgroundColor = () => {
    const str = `${firstName} ${lastName}`;
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      hash = str.charCodeAt(i) + ((hash << 5) - hash);
    }
    const colors = [
      '#2563eb', // blue
      '#7c3aed', // purple
      '#059669', // emerald
      '#d97706', // amber
      '#dc2626', // red
      '#0891b2', // cyan
      '#4f46e5', // indigo
    ];
    const index = Math.abs(hash) % colors.length;
    return colors[index];
  };

  if (src && !imgError) {
    return (
      <img
        src={src}
        alt={`${firstName} ${lastName}`}
        onError={() => setImgError(true)}
        className={`avatar-img ${className}`}
        style={{
          width: `${dimension}px`,
          height: `${dimension}px`,
          borderRadius: '50%',
          objectFit: 'cover',
          display: 'inline-block',
          border: '1px solid #e2e8f0',
        }}
      />
    );
  }

  return (
    <div
      className={`avatar-fallback ${className}`}
      style={{
        width: `${dimension}px`,
        height: `${dimension}px`,
        borderRadius: '50%',
        backgroundColor: getBackgroundColor(),
        color: '#ffffff',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontWeight: 600,
        fontSize: fontSize,
        userSelect: 'none',
        flexShrink: 0,
      }}
      title={`${firstName} ${lastName}`}
    >
      {getInitials()}
    </div>
  );
};

export default Avatar;

