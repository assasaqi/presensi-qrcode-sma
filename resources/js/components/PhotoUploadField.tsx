import { Trash, UploadSimple } from '@phosphor-icons/react';
import { ChangeEvent, useRef, useState } from 'react';
import { compressEntityPhoto } from '../services/imageCompression';

interface PhotoUploadFieldProps {
  id: string;
  label?: string;
  photoUrl: string;
  selectedFile: File | null;
  hasExistingPhoto?: boolean;
  removePhoto?: boolean;
  disabled?: boolean;
  error?: string;
  onUrlChange: (url: string) => void;
  onFileSelect: (file: File | null) => void;
  onRemoveChange?: (removed: boolean) => void;
}

export function PhotoUploadField({
  id,
  label = 'Foto',
  photoUrl,
  selectedFile,
  hasExistingPhoto = false,
  removePhoto = false,
  disabled = false,
  error,
  onUrlChange,
  onFileSelect,
  onRemoveChange,
}: PhotoUploadFieldProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [compressing, setCompressing] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.currentTarget.value = '';
    if (!file) return;

    setLocalError(null);
    setCompressing(true);
    try {
      const compressed = await compressEntityPhoto(file);
      onUrlChange('');
      onRemoveChange?.(false);
      onFileSelect(compressed);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Gagal memproses foto.');
    } finally {
      setCompressing(false);
    }
  };

  const handleClear = () => {
    setLocalError(null);
    onFileSelect(null);
    onUrlChange('');
    onRemoveChange?.(hasExistingPhoto);
  };

  const canClear = Boolean(selectedFile || photoUrl.trim() || (hasExistingPhoto && !removePhoto));
  const inputValue = selectedFile
    ? selectedFile.name
    : removePhoto
      ? ''
      : photoUrl;

  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="photo-upload-row">
        <input
          id={id}
          type="text"
          inputMode="url"
          className="control-input"
          placeholder="https://... atau pilih file foto"
          value={inputValue}
          readOnly={Boolean(selectedFile)}
          disabled={disabled || compressing}
          onChange={(e) => {
            setLocalError(null);
            onRemoveChange?.(false);
            onFileSelect(null);
            onUrlChange(e.target.value);
          }}
        />
        <input
          ref={inputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="visually-hidden"
          onChange={(e) => void handleFileChange(e)}
        />
        <button
          type="button"
          className="btn btn-sm"
          disabled={disabled || compressing}
          onClick={() => inputRef.current?.click()}
          title="Pilih berkas foto"
        >
          <UploadSimple size={16} className="icon-teal" aria-hidden="true" />
          <span>{compressing ? 'Memproses...' : 'Unggah'}</span>
        </button>
        {canClear && (
          <button
            type="button"
            className="btn btn-sm btn-icon-only"
            disabled={disabled || compressing}
            onClick={handleClear}
            aria-label="Hapus foto"
            title="Hapus foto"
          >
            <Trash size={15} className="icon-red" aria-hidden="true" />
          </button>
        )}
      </div>
      {(localError || error) && <span className="error-msg">{localError || error}</span>}
    </div>
  );
}
