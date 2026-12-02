import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import Cropper, { Area } from 'react-easy-crop';
import { Check, Maximize, RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react';
import { Button } from './Button';
import { getCroppedImageDataUrl } from '../../utils/cropImage';
import './ImageCropModal.css';

/** Abaixo de 1× a imagem pode ficar menor que a área de recorte (o resto vira fundo) */
const MIN_ZOOM = 0.3;
const MAX_ZOOM = 3;
const ZOOM_STEP = 0.1;

export interface ImageCropModalProps {
  isOpen: boolean;
  imageSrc: string | null;
  title?: string;
  /** Proporção do recorte (ex.: 16/5 para banner 1600×500) */
  aspect?: number;
  /** round = máscara circular (fotos de perfil); a imagem gerada continua quadrada */
  cropShape?: 'rect' | 'round';
  hint?: string;
  /** Largura máxima da imagem gerada, em pixels */
  outputMaxWidth?: number;
  onCancel: () => void;
  onConfirm: (croppedDataUrl: string) => void;
}

export const ImageCropModal: React.FC<ImageCropModalProps> = ({
  isOpen,
  imageSrc,
  title = 'Ajustar imagem',
  aspect = 16 / 5,
  cropShape = 'rect',
  hint = 'Arraste para posicionar e use o zoom para enquadrar a imagem como quiser. A área clara é o que será exibido.',
  outputMaxWidth,
  onCancel,
  onConfirm,
}) => {
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState<Area | null>(null);
  const [mediaSize, setMediaSize] = useState<{ width: number; height: number } | null>(null);
  const [cropSize, setCropSize] = useState<{ width: number; height: number } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen || !imageSrc) return;
    setCrop({ x: 0, y: 0 });
    setZoom(1);
    setCroppedAreaPixels(null);
    setMediaSize(null);
    setError('');
    setSaving(false);
  }, [isOpen, imageSrc]);

  const clampZoom = (value: number) =>
    Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(value * 100) / 100));

  /** Zoom em que a imagem inteira cabe dentro da área de recorte */
  const fitZoom =
    mediaSize && cropSize
      ? clampZoom(
          Math.min(cropSize.width / mediaSize.width, cropSize.height / mediaSize.height)
        )
      : null;

  const showWholeImage = () => {
    if (fitZoom === null) return;
    setZoom(fitZoom);
    setCrop({ x: 0, y: 0 });
  };

  const onCropComplete = useCallback((_area: Area, pixels: Area) => {
    setCroppedAreaPixels(pixels);
  }, []);

  const handleConfirm = async () => {
    if (!imageSrc || !croppedAreaPixels) return;
    setSaving(true);
    setError('');
    try {
      const dataUrl = await getCroppedImageDataUrl(imageSrc, croppedAreaPixels, {
        maxWidth: outputMaxWidth,
      });
      onConfirm(dataUrl);
    } catch {
      setError('Não foi possível cortar a imagem. Tente outra foto.');
    } finally {
      setSaving(false);
    }
  };

  if (!isOpen || !imageSrc) return null;

  return createPortal(
    <div className="sa-crop-modal" role="dialog" aria-modal="true" aria-labelledby="sa-crop-title">
      <div className="sa-crop-modal__panel">
        <div className="sa-crop-modal__header">
          <h3 id="sa-crop-title" className="sa-crop-modal__title font-display">
            {title}
          </h3>
          <button
            type="button"
            className="sa-crop-modal__close"
            onClick={onCancel}
            aria-label="Fechar"
          >
            <X className="w-5 h-5" aria-hidden />
          </button>
        </div>

        <p className="sa-crop-modal__hint">{hint}</p>

        <div className="sa-crop-modal__stage">
          <Cropper
            image={imageSrc}
            crop={crop}
            zoom={zoom}
            aspect={aspect}
            cropShape={cropShape}
            minZoom={MIN_ZOOM}
            maxZoom={MAX_ZOOM}
            restrictPosition={false}
            onCropChange={setCrop}
            onZoomChange={(value) => setZoom(clampZoom(value))}
            onCropComplete={onCropComplete}
            onMediaLoaded={(media) => setMediaSize({ width: media.width, height: media.height })}
            onCropSizeChange={setCropSize}
            showGrid
            objectFit="contain"
          />
        </div>

        <div className="sa-crop-modal__zoom">
          <button
            type="button"
            className="sa-crop-modal__zoom-btn"
            onClick={() => setZoom((z) => clampZoom(z - ZOOM_STEP))}
            disabled={zoom <= MIN_ZOOM}
            aria-label="Diminuir zoom"
          >
            <ZoomOut className="w-4 h-4" aria-hidden />
          </button>
          <label className="sr-only" htmlFor="sa-crop-zoom">
            Zoom
          </label>
          <input
            id="sa-crop-zoom"
            type="range"
            min={MIN_ZOOM}
            max={MAX_ZOOM}
            step={0.05}
            value={zoom}
            onChange={(e) => setZoom(clampZoom(Number(e.target.value)))}
            className="sa-crop-modal__range"
          />
          <button
            type="button"
            className="sa-crop-modal__zoom-btn"
            onClick={() => setZoom((z) => clampZoom(z + ZOOM_STEP))}
            disabled={zoom >= MAX_ZOOM}
            aria-label="Aumentar zoom"
          >
            <ZoomIn className="w-4 h-4" aria-hidden />
          </button>
          <span className="sa-crop-modal__zoom-val">{zoom.toFixed(2)}×</span>
        </div>

        <div className="sa-crop-modal__tools">
          <button
            type="button"
            className="sa-crop-modal__tool"
            onClick={showWholeImage}
            disabled={fitZoom === null}
          >
            <Maximize className="w-3.5 h-3.5" aria-hidden />
            Mostrar imagem inteira
          </button>
          <button
            type="button"
            className="sa-crop-modal__tool"
            onClick={() => {
              setZoom(1);
              setCrop({ x: 0, y: 0 });
            }}
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden />
            Redefinir
          </button>
        </div>

        {error && <p className="sa-crop-modal__error">{error}</p>}

        <div className="sa-crop-modal__actions">
          <Button variant="outline" size="md" onClick={onCancel} disabled={saving} className="rounded-lg">
            Cancelar
          </Button>
          <Button
            variant="primary"
            size="md"
            onClick={handleConfirm}
            disabled={saving || !croppedAreaPixels}
            leftIcon={<Check className="w-4 h-4" />}
            className="rounded-lg"
          >
            {saving ? 'Salvando…' : 'Aplicar corte'}
          </Button>
        </div>
      </div>
    </div>,
    document.body
  );
};
