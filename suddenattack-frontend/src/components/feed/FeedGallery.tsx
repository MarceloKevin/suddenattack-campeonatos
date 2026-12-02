import React, { useCallback, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { cn } from '../../utils/cn';

interface FeedGalleryProps {
  images: string[];
  onOpen: (index: number) => void;
}

export const FeedGallery: React.FC<FeedGalleryProps> = ({ images, onOpen }) => {
  const shown = images.slice(0, 4);
  return (
    <div className={cn('sa-feed-gallery', `sa-feed-gallery--${shown.length}`)}>
      {shown.map((src, index) => (
        <button
          key={`${index}-${src.slice(-16)}`}
          type="button"
          className="sa-feed-gallery__item"
          onClick={() => onOpen(index)}
          aria-label={`Abrir imagem ${index + 1} de ${images.length}`}
        >
          <img src={src} alt="" loading="lazy" />
        </button>
      ))}
    </div>
  );
};

interface FeedLightboxProps {
  images: string[];
  index: number;
  caption?: string;
  onChange: (index: number) => void;
  onClose: () => void;
}

export const FeedLightbox: React.FC<FeedLightboxProps> = ({
  images,
  index,
  caption,
  onChange,
  onClose,
}) => {
  const count = images.length;
  const go = useCallback(
    (delta: number) => onChange((index + delta + count) % count),
    [index, count, onChange]
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight' && count > 1) go(1);
      else if (e.key === 'ArrowLeft' && count > 1) go(-1);
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [go, onClose, count]);

  return createPortal(
    <div
      className="sa-feed-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label={`Imagem ${index + 1} de ${count}`}
      onClick={onClose}
    >
      <div className="sa-feed-lightbox__top" onClick={(e) => e.stopPropagation()}>
        <span className="sa-feed-lightbox__counter">
          {index + 1} / {count}
        </span>
        <button
          type="button"
          className="sa-feed-lightbox__btn"
          onClick={onClose}
          aria-label="Fechar"
          autoFocus
        >
          <X aria-hidden />
        </button>
      </div>

      <div className="sa-feed-lightbox__stage">
        {count > 1 && (
          <button
            type="button"
            className="sa-feed-lightbox__nav is-prev"
            onClick={(e) => {
              e.stopPropagation();
              go(-1);
            }}
            aria-label="Imagem anterior"
          >
            <ChevronLeft aria-hidden />
          </button>
        )}
        <img
          key={index}
          src={images[index]}
          alt={caption ? `Imagem ${index + 1}: ${caption}` : `Imagem ${index + 1}`}
          className="sa-feed-lightbox__img"
          onClick={(e) => e.stopPropagation()}
        />
        {count > 1 && (
          <button
            type="button"
            className="sa-feed-lightbox__nav is-next"
            onClick={(e) => {
              e.stopPropagation();
              go(1);
            }}
            aria-label="Próxima imagem"
          >
            <ChevronRight aria-hidden />
          </button>
        )}
      </div>

      {count > 1 && (
        <div className="sa-feed-lightbox__thumbs" onClick={(e) => e.stopPropagation()}>
          {images.map((src, i) => (
            <button
              key={`${i}-${src.slice(-16)}`}
              type="button"
              className={cn('sa-feed-lightbox__thumb', i === index && 'is-active')}
              onClick={() => onChange(i)}
              aria-label={`Ver imagem ${i + 1}`}
              aria-current={i === index ? 'true' : undefined}
            >
              <img src={src} alt="" />
            </button>
          ))}
        </div>
      )}
    </div>,
    document.body
  );
};
