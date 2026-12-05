import React, { useEffect, useId, useRef } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useBodyScrollLock } from '../../utils/scrollLock';
import { ProductImage } from '../ui/ProductImage';

export interface ProductImageLightboxProps {
  isOpen: boolean;
  images: string[];
  activeIndex: number;
  productName: string;
  closeLabel: string;
  onSelectIndex: (index: number) => void;
  onClose: () => void;
}

/** Full-screen image viewer sized to the visible viewport. */
export const ProductImageLightbox: React.FC<ProductImageLightboxProps> = ({
  isOpen,
  images,
  activeIndex,
  productName,
  closeLabel,
  onSelectIndex,
  onClose,
}) => {
  const titleId = useId();
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const pointerStartXRef = useRef<number | null>(null);

  useBodyScrollLock(isOpen);

  const imageCount = images.length;
  const safeIndex = imageCount > 0
    ? Math.min(Math.max(activeIndex, 0), imageCount - 1)
    : 0;
  const currentSrc = images[safeIndex] || '';
  const hasMultipleImages = imageCount > 1;

  const handlePrev = () => {
    if (hasMultipleImages) {
      onSelectIndex(safeIndex === 0 ? imageCount - 1 : safeIndex - 1);
    }
  };

  const handleNext = () => {
    if (hasMultipleImages) {
      onSelectIndex(safeIndex === imageCount - 1 ? 0 : safeIndex + 1);
    }
  };

  useEffect(() => {
    if (!isOpen) return;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusFrame = window.requestAnimationFrame(() => closeButtonRef.current?.focus());

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      } else if (event.key === 'ArrowLeft' && hasMultipleImages) {
        event.preventDefault();
        onSelectIndex(safeIndex === 0 ? imageCount - 1 : safeIndex - 1);
      } else if (event.key === 'ArrowRight' && hasMultipleImages) {
        event.preventDefault();
        onSelectIndex(safeIndex === imageCount - 1 ? 0 : safeIndex + 1);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      window.removeEventListener('keydown', handleKeyDown);
      previousFocusRef.current?.focus();
      previousFocusRef.current = null;
    };
  }, [isOpen, onClose, onSelectIndex, safeIndex, imageCount, hasMultipleImages]);

  if (!isOpen || imageCount === 0) return null;

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!hasMultipleImages) return;
    if (event.target instanceof HTMLElement && event.target.closest('button')) return;
    pointerStartXRef.current = event.clientX;
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const startX = pointerStartXRef.current;
    pointerStartXRef.current = null;
    if (startX === null || !hasMultipleImages) return;
    const deltaX = event.clientX - startX;
    if (Math.abs(deltaX) < 40) return;
    if (deltaX < 0) handleNext();
    else handlePrev();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[100] flex h-[100dvh] max-h-[100dvh] w-full max-w-full flex-col overflow-hidden bg-gray-950/90 px-2 pt-[max(0.5rem,env(safe-area-inset-top))] pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur-sm sm:px-4 sm:py-4"
    >
      <div className="mx-auto flex w-full max-w-5xl shrink-0 items-center justify-between gap-2 pb-2 sm:pb-3">
        <h2 id={titleId} className="min-w-0 flex-1 truncate text-xs font-bold text-white sm:text-sm">
          {productName}
        </h2>
        <div className="flex shrink-0 items-center gap-2">
          <span className="rounded-full bg-white/15 px-2.5 py-1 text-xs font-bold text-white">
            {safeIndex + 1} / {imageCount}
          </span>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label={closeLabel}
            className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl border border-[#C89D54]/70 bg-[#0F3D2E] px-3 text-xs font-bold text-white transition-colors hover:bg-[#16533F] active:bg-[#09261C] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C89D54]"
          >
            <X className="h-4 w-4 shrink-0" />
            <span className="hidden sm:inline">{closeLabel}</span>
          </button>
        </div>
      </div>

      <div
        onClick={(event) => {
          if (event.target === event.currentTarget) onClose();
        }}
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => { pointerStartXRef.current = null; }}
        className="relative mx-auto flex min-h-0 min-w-0 w-full max-w-5xl flex-1 touch-pan-y items-center justify-center overflow-hidden rounded-2xl border border-white/15 bg-black/50 p-2 sm:p-4"
      >
        <ProductImage
          src={currentSrc}
          alt={`${productName} — ${safeIndex + 1}`}
          draggable={false}
          className="block h-auto max-h-full max-w-full min-h-0 min-w-0 w-auto select-none rounded-lg object-contain"
        />
      </div>

      <div className="mx-auto flex w-full max-w-5xl shrink-0 flex-col gap-2 pt-2 sm:pt-3">
        {hasMultipleImages && (
          <div
            role="tablist"
            aria-label="Mahsulot rasmlari"
            className="hidden [@media(min-height:560px)]:flex items-center justify-center gap-2 overflow-x-auto py-0.5"
          >
            {images.map((imageUrl, index) => {
              const isSelected = index === safeIndex;
              return (
                <button
                  key={`${imageUrl}-${index}`}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  aria-label={`${index + 1} / ${imageCount}`}
                  onClick={() => onSelectIndex(index)}
                  className={`h-12 w-12 flex-none overflow-hidden rounded-lg border-2 transition-all focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C89D54] ${isSelected ? 'border-[#C89D54] opacity-100' : 'border-white/20 opacity-60 hover:opacity-100'}`}
                >
                  <ProductImage
                    src={imageUrl}
                    alt={`${productName} — ${index + 1}`}
                    className="h-full w-full object-cover"
                  />
                </button>
              );
            })}
          </div>
        )}

        <div className="flex items-center justify-between gap-2">
          {hasMultipleImages ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handlePrev}
                aria-label="Oldingi rasm"
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-white/25 bg-white/10 px-3 text-white transition-colors hover:bg-white/20 active:bg-white/30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C89D54]"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={handleNext}
                aria-label="Keyingi rasm"
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-white/25 bg-white/10 px-3 text-white transition-colors hover:bg-white/20 active:bg-white/30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C89D54]"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
            </div>
          ) : <span />}

          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-white/25 bg-white/10 px-4 text-xs font-bold text-white transition-colors hover:bg-white/20 active:bg-white/30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C89D54] sm:text-sm"
          >
            {closeLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
