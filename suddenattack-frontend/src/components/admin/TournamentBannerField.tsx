import React, { useRef, useState } from 'react';
import { AlertTriangle, ImagePlus, RefreshCw, Trash2 } from 'lucide-react';
import { ImageCropModal } from '../ui/ImageCropModal';
import { readImageFile } from '../profile/shared';

/** Usada no hero da página do torneio e nos cards da listagem */
export const TOURNAMENT_BANNER_ASPECT = 16 / 9;

const MAX_FILE_MB = 5;
const ACCEPTED_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

interface TournamentBannerFieldProps {
  id: string;
  value: string;
  onChange: (dataUrl: string) => void;
}

export const TournamentBannerField: React.FC<TournamentBannerFieldProps> = ({
  id,
  value,
  onChange,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [cropSrc, setCropSrc] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    if (!ACCEPTED_TYPES.includes(file.type)) {
      setError('Formato não suportado. Envie uma imagem PNG, JPG ou WEBP.');
      return;
    }
    if (file.size > MAX_FILE_MB * 1024 * 1024) {
      setError(`A imagem deve ter no máximo ${MAX_FILE_MB} MB.`);
      return;
    }
    try {
      setCropSrc(await readImageFile(file));
      setError('');
    } catch {
      setError('Não foi possível ler a imagem. Tente outro arquivo.');
    }
  };

  const openPicker = () => inputRef.current?.click();

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    void handleFile(e.dataTransfer.files?.[0]);
  };

  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;

  return (
    <div className={`sa-ct-field ${error ? 'has-error' : ''}`}>
      <label className="sa-ct-label" htmlFor={id}>
        Imagem do torneio
      </label>

      <input
        ref={inputRef}
        id={id}
        type="file"
        accept={ACCEPTED_TYPES.join(',')}
        className="sr-only"
        aria-describedby={[hintId, error && errorId].filter(Boolean).join(' ')}
        onChange={(e) => {
          void handleFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      {value ? (
        <div className="sa-ct-banner">
          <img src={value} alt="Pré-visualização da imagem do torneio" className="sa-ct-banner__img" />
          <div className="sa-ct-banner__actions">
            <button type="button" className="sa-ct-banner__btn" onClick={openPicker}>
              <RefreshCw aria-hidden />
              Trocar imagem
            </button>
            <button
              type="button"
              className="sa-ct-banner__btn sa-ct-banner__btn--danger"
              onClick={() => onChange('')}
            >
              <Trash2 aria-hidden />
              Remover
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          className={`sa-ct-dropzone ${dragging ? 'is-dragging' : ''}`}
          onClick={openPicker}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          aria-describedby={hintId}
        >
          <ImagePlus className="sa-ct-dropzone__icon" aria-hidden />
          <span className="sa-ct-dropzone__title">Clique para enviar ou arraste uma imagem</span>
          <span className="sa-ct-dropzone__hint">Opcional · usada no topo da página e nos cards</span>
        </button>
      )}

      <span className="sa-ct-counter" id={hintId}>
        PNG, JPG ou WEBP · até {MAX_FILE_MB} MB · proporção 16:9
      </span>

      {error && (
        <p className="sa-ct-error" id={errorId}>
          <AlertTriangle aria-hidden />
          {error}
        </p>
      )}

      <ImageCropModal
        isOpen={Boolean(cropSrc)}
        imageSrc={cropSrc}
        title="Ajustar imagem do torneio"
        aspect={TOURNAMENT_BANNER_ASPECT}
        onCancel={() => setCropSrc(null)}
        onConfirm={(cropped) => {
          onChange(cropped);
          setCropSrc(null);
        }}
      />
    </div>
  );
};
