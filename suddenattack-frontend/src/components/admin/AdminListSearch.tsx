import React from 'react';
import { Search } from 'lucide-react';

const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

/** true se algum dos campos contém o termo buscado (sem diferenciar acentos/maiúsculas) */
export const matchesQuery = (query: string, ...fields: (string | undefined)[]) => {
  const q = normalize(query);
  if (!q) return true;
  return fields.some((field) => field && normalize(field).includes(q));
};

interface AdminListSearchProps {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  label: string;
}

export const AdminListSearch: React.FC<AdminListSearchProps> = ({
  value,
  onChange,
  placeholder,
  label,
}) => (
  <div className="sa-admin-search">
    <Search className="sa-admin-search__icon" aria-hidden />
    <input
      className="sa-admin-search__input"
      type="search"
      placeholder={placeholder}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      aria-label={label}
    />
  </div>
);
