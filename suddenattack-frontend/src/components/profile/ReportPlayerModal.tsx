import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle2, Flag, Info } from 'lucide-react';
import { Modal } from '../ui/Modal';
import { PLAYER_REPORT_REASONS, PlayerReportReason, User } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { cn } from '../../utils/cn';

const DESCRIPTION_MAX = 500;

interface ReportPlayerModalProps {
  isOpen: boolean;
  player: User;
  onClose: () => void;
}

const isValidUrl = (value: string) => {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
};

const labelClass = 'block text-xs font-bold uppercase tracking-wider text-[#9298A5]';
const inputClass =
  'w-full bg-[#0E1016] border border-[#272B35] p-3 text-sm text-[#F5F5F5] placeholder-[#9298A5]/50 focus:border-[#E31B23] focus:outline-none focus:ring-1 focus:ring-[#E31B23]';

export const ReportPlayerModal: React.FC<ReportPlayerModalProps> = ({ isOpen, player, onClose }) => {
  const { reportPlayer } = useAuth();
  const [reason, setReason] = useState<PlayerReportReason | null>(null);
  const [description, setDescription] = useState('');
  const [evidenceUrl, setEvidenceUrl] = useState('');
  const [error, setError] = useState('');
  const [protocol, setProtocol] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setReason(null);
    setDescription('');
    setEvidenceUrl('');
    setError('');
    setProtocol(null);
  }, [isOpen, player.id]);

  const descriptionRequired = reason === 'other';
  const evidenceInvalid = evidenceUrl.trim() !== '' && !isValidUrl(evidenceUrl.trim());
  const canSubmit =
    Boolean(reason) && !evidenceInvalid && (!descriptionRequired || description.trim().length > 0);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason || !canSubmit) return;
    const result = reportPlayer(player.id, {
      reason,
      description,
      evidenceUrl: evidenceUrl.trim() || undefined,
    });
    if (!result.ok) {
      setError(result.message ?? 'Não foi possível enviar a denúncia.');
      return;
    }
    setProtocol(result.reportId ?? null);
  };

  return createPortal(
    <Modal isOpen={isOpen} onClose={onClose} title="DENUNCIAR JOGADOR">
      {protocol ? (
        <div className="space-y-5 text-center py-2" role="status">
          <CheckCircle2 className="w-12 h-12 mx-auto text-emerald-400" aria-hidden />
          <div className="space-y-2">
            <p className="text-base font-bold text-white uppercase tracking-wide">Denúncia enviada</p>
            <p className="text-sm text-[#B8BEC9] leading-relaxed">
              Obrigado! A staff vai analisar a denúncia contra{' '}
              <strong className="text-white">{player.nickname}</strong>.
            </p>
            <p className="text-[11px] font-mono uppercase tracking-wider text-[#8B93A7]">
              Protocolo: <span className="text-cyan-300">{protocol}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center justify-center h-10 px-6 text-xs font-extrabold uppercase tracking-wider border border-[#272B35] bg-[#0E1016] text-white hover:border-[#3a4250] transition-colors"
          >
            Fechar
          </button>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-5" noValidate>
          <div className="flex items-center gap-3 p-3 border border-[#272B35] bg-[#0E1016]">
            <img
              src={player.avatar}
              alt=""
              className="w-11 h-11 rounded-full object-cover ring-1 ring-[#2a2e38] shrink-0"
            />
            <div className="min-w-0">
              <p className="text-sm font-bold text-white truncate">{player.nickname}</p>
              <p className="text-[10px] font-mono uppercase tracking-wider text-[#8B93A7]">
                ID: {player.id}
              </p>
            </div>
          </div>

          <fieldset className="space-y-2">
            <legend className={cn(labelClass, 'mb-2')}>
              Motivo da denúncia <span className="text-[#E31B23]">*</span>
            </legend>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2" role="radiogroup">
              {PLAYER_REPORT_REASONS.map((option) => {
                const selected = reason === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => {
                      setReason(option.value);
                      setError('');
                    }}
                    className={cn(
                      'text-left p-3 border transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E31B23]/50',
                      selected
                        ? 'border-[#E31B23] bg-[#E31B23]/10'
                        : 'border-[#272B35] bg-[#0E1016] hover:border-[#3a4250]'
                    )}
                  >
                    <span
                      className={cn(
                        'block text-xs font-extrabold uppercase tracking-wider',
                        selected ? 'text-white' : 'text-[#D5D9E0]'
                      )}
                    >
                      {option.label}
                    </span>
                    <span className="block text-[11px] text-[#8B93A7] mt-0.5 leading-snug">
                      {option.description}
                    </span>
                  </button>
                );
              })}
            </div>
          </fieldset>

          <div className="space-y-1.5">
            <label htmlFor="report-description" className={labelClass}>
              Descreva o ocorrido{' '}
              {descriptionRequired ? (
                <span className="text-[#E31B23]">*</span>
              ) : (
                <span className="normal-case font-normal">(opcional)</span>
              )}
            </label>
            <textarea
              id="report-description"
              value={description}
              onChange={(e) => {
                setDescription(e.target.value);
                setError('');
              }}
              rows={4}
              maxLength={DESCRIPTION_MAX}
              placeholder="Ex: partida, data/horário e o que aconteceu..."
              className={cn(inputClass, 'resize-none')}
            />
            <span className="block text-right text-[10px] font-mono text-[#5e6878]">
              {description.length}/{DESCRIPTION_MAX}
            </span>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="report-evidence" className={labelClass}>
              Link da prova <span className="normal-case font-normal">(opcional)</span>
            </label>
            <input
              id="report-evidence"
              type="url"
              value={evidenceUrl}
              onChange={(e) => setEvidenceUrl(e.target.value)}
              placeholder="https://youtube.com/... ou print hospedado"
              aria-invalid={evidenceInvalid}
              className={cn(inputClass, evidenceInvalid && 'border-[#E31B23]')}
            />
            {evidenceInvalid && (
              <p className="text-[11px] text-[#ff5a6a]">Informe um link válido começando com http(s)://</p>
            )}
          </div>

          <div className="flex gap-2.5 p-3 border border-cyan-400/25 bg-cyan-400/5 text-[11px] text-[#B8BEC9] leading-relaxed">
            <Info className="w-4 h-4 text-cyan-300 shrink-0 mt-px" aria-hidden />
            <p>
              O jogador denunciado não verá quem enviou a denúncia. Denúncias falsas ou abusivas
              podem gerar punição para quem denunciou.
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="flex gap-2.5 p-3 border border-[#E31B23]/50 bg-[#E31B23]/10 text-xs text-[#ffb3ba]"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-px" aria-hidden />
              {error}
            </div>
          )}

          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center justify-center h-10 px-5 text-xs font-extrabold uppercase tracking-wider border border-[#272B35] bg-[#0E1016] text-white hover:border-[#3a4250] transition-colors"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className="inline-flex items-center justify-center gap-2 h-10 px-5 text-xs font-extrabold uppercase tracking-wider bg-[#ff163d] text-white hover:bg-[#e0102f] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Flag className="w-4 h-4" aria-hidden />
              Enviar denúncia
            </button>
          </div>
        </form>
      )}
    </Modal>,
    document.body
  );
};
