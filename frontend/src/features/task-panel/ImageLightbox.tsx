import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, ZoomIn, ZoomOut } from 'lucide-react';

import { Button } from '@/design-system/primitives';

interface ImageLightboxProps {
  src: string | null;
  alt?: string;
  onClose: () => void;
}

export function ImageLightbox({ src, alt = 'Image preview', onClose }: ImageLightboxProps) {
  const [zoomed, setZoomed] = useState(false);

  useEffect(() => {
    if (!src) return;
    setZoomed(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [src, onClose]);

  if (!src || typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={alt}
      onClick={onClose}
      className="fixed inset-0 flex items-center justify-center p-6"
      style={{
        zIndex: 120,
        background: 'rgba(10, 12, 20, 0.78)',
        backdropFilter: 'blur(12px)',
        WebkitBackdropFilter: 'blur(12px)',
      }}
    >
      <div
        className="absolute top-4 right-4 flex items-center gap-2"
        onClick={(e) => e.stopPropagation()}
      >
        <Button
          variant="secondary"
          size="icon"
          aria-label={zoomed ? 'Zoom out' : 'Zoom in'}
          onClick={() => setZoomed((z) => !z)}
        >
          {zoomed ? <ZoomOut size={16} /> : <ZoomIn size={16} />}
        </Button>
        <Button variant="secondary" size="icon" aria-label="Close preview" onClick={onClose}>
          <X size={16} />
        </Button>
      </div>

      <img
        src={src}
        alt={alt}
        onClick={(e) => {
          e.stopPropagation();
          setZoomed((z) => !z);
        }}
        className="max-h-[88vh] max-w-[90vw] rounded-2xl object-contain transition-transform duration-200"
        style={{
          transform: zoomed ? 'scale(1.65)' : 'scale(1)',
          cursor: zoomed ? 'zoom-out' : 'zoom-in',
          boxShadow: '0 24px 64px rgba(0, 0, 0, 0.55)',
        }}
      />
    </div>,
    document.body,
  );
}
