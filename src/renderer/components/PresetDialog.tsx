import { useEffect, useRef, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import type { TranslationKey } from '../i18n/translations';

interface PresetDialogProps {
  open: boolean;
  t: (key: TranslationKey) => string;
  onClose: () => void;
  onSave: (name: string, description: string) => Promise<void>;
}

export function PresetDialog({ open, t, onClose, onSave }: PresetDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setName('');
      setDescription('');
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await onSave(name.trim(), description.trim());
    onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      className="studio-dialog"
      style={{ width: 'min(420px, calc(100vw - 32px))' }}
      aria-labelledby="preset-dialog-title"
      onClose={onClose}
    >
      <div className="dialog-header">
        <h1 id="preset-dialog-title">{t('savePresetTitle')}</h1>
        <button
          type="button"
          className="btn btn-ghost btn-icon"
          aria-label={t('close')}
          onClick={onClose}
        >
          <X size={15} />
        </button>
      </div>

      <form onSubmit={(e) => void handleSubmit(e)}>
        <div className="dialog-body">
          <div className="field">
            <label htmlFor="preset-name-input">{t('presetNameLabel')}</label>
            <input
              id="preset-name-input"
              type="text"
              required
              autoFocus
              className="input"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="preset-desc-input">{t('presetDescLabel')}</label>
            <input
              id="preset-desc-input"
              type="text"
              className="input"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
        </div>

        <div className="dialog-footer">
          <button type="button" className="btn" onClick={onClose}>
            {t('cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={!name.trim()}>
            {t('save')}
          </button>
        </div>
      </form>
    </dialog>
  );
}
