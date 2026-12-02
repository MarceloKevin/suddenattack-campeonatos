import React from 'react';
import { AlertTriangle } from 'lucide-react';

interface FormFieldProps {
  id: string;
  label: React.ReactNode;
  required?: boolean;
  error?: string;
  className?: string;
  children: React.ReactNode;
}

/** Label + campo + mensagem de erro no padrão visual `sa-ct-*` */
export const FormField: React.FC<FormFieldProps> = ({
  id,
  label,
  required,
  error,
  className,
  children,
}) => (
  <div className={`sa-ct-field ${error ? 'has-error' : ''} ${className ?? ''}`}>
    <label className="sa-ct-label" htmlFor={id}>
      {label}
      {required && (
        <>
          <span className="sa-ct-required" aria-hidden>
            *
          </span>
          <span className="sr-only"> (obrigatório)</span>
        </>
      )}
    </label>
    {children}
    {error && (
      <p className="sa-ct-error" id={`${id}-error`}>
        <AlertTriangle aria-hidden />
        {error}
      </p>
    )}
  </div>
);

export const describedBy = (...ids: (string | false | undefined)[]) =>
  ids.filter(Boolean).join(' ') || undefined;
