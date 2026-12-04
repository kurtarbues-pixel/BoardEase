import React, { useEffect, useState } from 'react';

interface RoomPhotoProps {
  src: string;
  alt: string;
  className?: string;
}

/** Shows a neutral placeholder when a listing's saved photo is missing or unavailable. */
export const RoomPhoto: React.FC<RoomPhotoProps> = ({ src, alt, className }) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => setFailed(false), [src]);

  if (failed || !src) {
    return <div className={`room-photo-missing ${className || ''}`.trim()} role="img" aria-label={`${alt}: photo unavailable`}>Photo unavailable</div>;
  }

  return <img src={src} alt={alt} className={className} onError={() => setFailed(true)} />;
};
