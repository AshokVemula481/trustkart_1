import { useEffect, useState } from 'react';
import { Box, RotateCcw, X } from 'lucide-react';
import { formatINR, type Product } from '../types';

interface Model3DModalProps {
  open: boolean;
  onClose: () => void;
  product: Product;
}

/**
 * Interactive 3D & AR Product Viewer powered by Google <model-viewer>.
 * Uses free Khronos glTF-Sample-Assets .glb files and degrades gracefully
 * if the viewer is opened offline.
 */
export function Model3DModal({ open, onClose, product }: Model3DModalProps) {
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    setLoadError(false);
  }, [open, product.id]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open || !product.model_3d_url) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#181A17]/55 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Interactive 3D view of ${product.name}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-3xl bg-[#FAF8F3] border border-[#E5DEC9] rounded-xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#E5DEC9] bg-white flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-[#8C6826] font-medium">
              <Box className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Interactive 3D &amp; AR Inspection</span>
            </div>
            <h2 className="mt-0.5 font-serif text-lg sm:text-xl font-medium text-[#181A17] truncate">
              {product.name}
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close 3D viewer"
            onClick={onClose}
            className="p-2 text-[#575D54] hover:text-[#181A17] rounded-lg hover:bg-[#F3EFE6] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 3D Canvas Stage */}
        <div className="p-5 sm:p-6">
          <div className="relative rounded-xl border border-[#E5DEC9] bg-[#F3EFE6] overflow-hidden">
            {loadError ? (
              <div className="h-[380px] sm:h-[430px] flex flex-col items-center justify-center p-8 text-center space-y-3">
                <p className="font-serif text-lg text-[#181A17]">
                  3D model could not be fetched
                </p>
                <p className="text-xs text-[#575D54] max-w-md leading-relaxed">
                  The interactive .glb asset loads from Khronos glTF-Sample-Assets and needs an internet connection. You can still inspect the studio photos and full Trust Score audit.
                </p>
                <button
                  type="button"
                  onClick={() => setLoadError(false)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-[#FAF8F3] bg-[#1B4332] rounded-lg cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Retry 3D Load
                </button>
              </div>
            ) : (
              <model-viewer
                src={product.model_3d_url}
                poster={product.image_url}
                alt={`3D model of ${product.name}`}
                ar
                ar-modes="webxr scene-viewer quick-look"
                camera-controls
                auto-rotate
                touch-action="pan-y"
                shadow-intensity="1"
                exposure="1.0"
                className="w-full h-[380px] sm:h-[430px] block"
                onError={() => setLoadError(true)}
              />
            )}
          </div>

          <div className="mt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-[#575D54]">
            <p>
              Drag to orbit 360° · Scroll or pinch to zoom · Tap AR icon on Android/iOS to place in your room
            </p>
            <p className="font-mono tabular-nums font-medium text-[#181A17] whitespace-nowrap">
              {formatINR(product.price_inr)} · Trust {product.trust_score}/100
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
