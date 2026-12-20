import { useEffect, useState } from 'react';
import { getUserName, setUserName } from '../identity';

interface Props {
  /** First launch: explains why the name is needed and offers "Not now". */
  welcome?: boolean;
  onClose: () => void;
}

/**
 * Ask for the inspector's name. There is no login: the name is kept on this
 * device and sent with every sync, so changes and conflicts show who made them.
 */
export function NameDialog({ welcome, onClose }: Props) {
  const [value, setValue] = useState(getUserName());

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (!value.trim()) return;
    setUserName(value);
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form className="modal" role="dialog" aria-modal="true" aria-labelledby="name-dialog-title" onSubmit={save} onClick={(e) => e.stopPropagation()}>
        <h2 id="name-dialog-title">{welcome ? 'Welcome to Field Inspections' : 'Your name'}</h2>
        <p>
          {welcome
            ? 'Enter your name. It is saved on this device and added to every change you make, so colleagues can see who changed what. No account is needed.'
            : 'Shown on the changes you make from this device.'}
        </p>
        <label className="field">
          <span>Inspector name</span>
          <input autoFocus value={value} maxLength={100} onChange={(e) => setValue(e.target.value)} placeholder="e.g. Asha Rao" autoComplete="name" />
        </label>
        <div className="actions modal__actions">
          <button type="button" className="btn" onClick={onClose}>
            {welcome ? 'Not now' : 'Cancel'}
          </button>
          <button type="submit" className="btn btn--primary" disabled={!value.trim()}>
            {welcome ? 'Continue' : 'Save'}
          </button>
        </div>
      </form>
    </div>
  );
}
