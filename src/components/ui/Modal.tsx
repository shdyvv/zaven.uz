import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { useThemeLanguage } from '../../context/ThemeLanguageContext';
import { useBodyScrollLock } from '../../utils/scrollLock';

export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  maxWidth?: 'sm' | 'md' | 'lg' | 'xl' | '2xl';
  fillViewport?: boolean;
}

/**
 * Centered within the visible viewport. Long product forms can opt into
 * viewport-level scrolling so the action footer remains reachable at the end.
 * The underlying page stays locked while the modal is open.
 */
export const Modal: React.FC<ModalProps> = ({
  isOpen,
  onClose,
  title,
  children,
  footer,
  maxWidth = 'lg',
  fillViewport = false,
}) => {
  const { t } = useThemeLanguage();
  const [visualViewportBounds, setVisualViewportBounds] = React.useState<{
    height: number;
    offsetTop: number;
  } | null>(null);
  useBodyScrollLock(isOpen);

  useEffect(() => {
    if (!isOpen || !window.visualViewport) {
      setVisualViewportBounds(null);
      return;
    }

    const viewport = window.visualViewport;
    const updateViewportBounds = () => {
      setVisualViewportBounds({
        height: viewport.height,
        offsetTop: viewport.offsetTop,
      });
    };

    updateViewportBounds();
    viewport.addEventListener('resize', updateViewportBounds);
    viewport.addEventListener('scroll', updateViewportBounds);
    return () => {
      viewport.removeEventListener('resize', updateViewportBounds);
      viewport.removeEventListener('scroll', updateViewportBounds);
    };
  }, [isOpen]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };

    if (isOpen) window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const maxWidthClass = {
    sm: 'max-w-sm',
    md: 'max-w-md',
    lg: 'max-w-lg',
    xl: 'max-w-xl',
    '2xl': 'max-w-2xl',
  }[maxWidth];

  return (
    <div
      className={`fixed inset-0 z-[100] flex items-center px-3.5 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-6 ${fillViewport ? 'justify-start overflow-y-auto overscroll-contain scrollbar-thin' : 'justify-center overflow-hidden'}`}
      style={
        visualViewportBounds
          ? {
              top: `${visualViewportBounds.offsetTop}px`,
              bottom: 'auto',
              height: `${visualViewportBounds.height}px`,
            }
          : undefined
      }
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-title"
    >
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-gray-950/80 backdrop-blur-[2px] transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Dialog Box — Constrained to visible screen space with safe-area padding */}
      <div
        className={`zaven-modal-dialog relative flex w-full min-w-0 min-h-0 shrink-0 flex-col ${maxWidthClass} max-h-[calc(100vh-2rem)] overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-2xl dark:border-[#2F5246] dark:bg-[#12211C] z-10`}
        style={(() => {
          const viewportHeight = visualViewportBounds
            ? `calc(${visualViewportBounds.height}px - max(1rem, env(safe-area-inset-top, 0px)) - max(1rem, env(safe-area-inset-bottom, 0px)) - 1rem)`
            : 'calc(100dvh - 2rem)';
          return fillViewport
            ? { height: 'auto', maxHeight: 'none' }
            : { maxHeight: viewportHeight };
        })()}
      >
        {/* Sticky Header */}
        <div className="px-4 py-3 sm:px-5 sm:py-3.5 bg-gray-50 dark:bg-[#162923] border-b border-gray-200 dark:border-[#28453B] flex items-center justify-between gap-3 shrink-0">
          <h3
            id="modal-title"
            className="text-sm sm:text-base font-extrabold text-gray-900 dark:text-gray-100 truncate"
          >
            {title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg bg-white dark:bg-[#12211C] border border-gray-200 dark:border-[#2F5246] text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white flex items-center justify-center shrink-0 transition-colors"
            aria-label={t('product.close')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content Body */}
        <div data-zaven-scroll-area="true" className={`p-4 sm:p-5 min-w-0 ${fillViewport ? '' : 'overflow-y-auto overscroll-contain scrollbar-thin flex-1 min-h-0'}`}>
          {children}
        </div>

        {/* Sticky Action Footer Inside Modal Frame */}
        {footer && (
          <div className="relative z-20 px-4 py-3 sm:px-5 sm:py-3.5 bg-gray-50 dark:bg-[#162923] border-t border-gray-200 dark:border-[#28453B] flex items-center justify-end gap-2.5 shrink-0 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};
