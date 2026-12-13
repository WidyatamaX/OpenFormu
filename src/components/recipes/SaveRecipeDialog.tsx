import { memo, useEffect, useId, useRef, useState } from "react";
import { pickLang } from "../../i18n";
import type { AppLanguage, Recipe } from "../../types";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { SheetDialog } from "../ui/SheetDialog";

export interface SaveRecipeDialogProps {
  readonly open: boolean;
  readonly defaultName: string;
  readonly existingRecipes?: readonly Recipe[] | undefined;
  readonly language?: AppLanguage;
  readonly onClose: () => void;
  readonly onSave: (name: string, notes?: string) => void;
}

export const SaveRecipeDialog = memo(function SaveRecipeDialog(props: SaveRecipeDialogProps) {
  if (!props.open) return null;
  return <SaveRecipeDialogBody {...props} />;
});

function SaveRecipeDialogBody({
  open,
  defaultName,
  existingRecipes = [],
  language = "id",
  onClose,
  onSave,
}: SaveRecipeDialogProps) {
  const fieldId = useId();
  const [name, setName] = useState(defaultName);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const submittingRef = useRef(false);
  const [prevSync, setPrevSync] = useState({ open, defaultName });

  useEffect(() => {
    submittingRef.current = false;
  }, [open, defaultName]);

  if (prevSync.open !== open || prevSync.defaultName !== defaultName) {
    setPrevSync({ open, defaultName });
    setError(null);
    if (open) {
      setName(defaultName);
    }
  }

  const handleClose = () => {
    submittingRef.current = false;
    setError(null);
    onClose();
  };

  const handleConfirm = () => {
    if (submittingRef.current) return;
    const trimmed = name.trim() || defaultName.trim();
    if (!trimmed) {
      setError(pickLang(language, "Nama resep wajib diisi.", "Recipe name is required."));
      return;
    }
    const normalizedTarget = trimmed.toLowerCase();
    const isDuplicate = existingRecipes.some(
      (r) => r.name.trim().toLowerCase() === normalizedTarget,
    );
    if (isDuplicate) {
      setError(
        pickLang(
          language,
          `Resep dengan nama "${trimmed}" sudah ada. Gunakan nama lain.`,
          `A recipe named "${trimmed}" already exists. Please use a different name.`,
        ),
      );
      return;
    }
    submittingRef.current = true;
    setError(null);
    onSave(trimmed, notes.trim() || undefined);
    setNotes("");
    onClose();
  };

  return (
    <SheetDialog
      open={open}
      onClose={handleClose}
      title={pickLang(language, "Simpan Proyek Formulasi", "Save Formulation Project")}
      subtitle={pickLang(
        language,
        "Menyimpan bahan aktif, harga custom, batasan, dan hasil saat ini.",
        "Saves active ingredients, custom prices, constraints, and current result.",
      )}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={handleClose}>
            {pickLang(language, "Batal", "Cancel")}
          </Button>
          <Button variant="primary" onClick={handleConfirm}>
            {pickLang(language, "Simpan Proyek", "Save Project")}
          </Button>
        </div>
      }
    >
      <div className="space-y-3.5 text-xs">
        {error && (
          <p
            role="alert"
            className="rounded-lg border border-[var(--status-danger-border)] bg-[var(--status-danger-soft)] p-2.5 font-medium text-[var(--status-danger)]"
          >
            {error}
          </p>
        )}
        <div>
          <label
            htmlFor={`${fieldId}-name`}
            className="mb-1 block font-medium text-[var(--text-primary)]"
          >
            {pickLang(language, "Nama Resep", "Recipe Name")}
          </label>
          <Input
            id={`${fieldId}-name`}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (error) setError(null);
            }}
          />
        </div>
        <div>
          <label
            htmlFor={`${fieldId}-notes`}
            className="mb-1 block font-medium text-[var(--text-primary)]"
          >
            {pickLang(language, "Catatan Lapangan (Opsional)", "Field Notes (Optional)")}
          </label>
          <Input
            id={`${fieldId}-notes`}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={pickLang(
              language,
              "Mis. Harga jagung kiriman minggu ke-2…",
              "e.g. Week-2 corn shipment price…",
            )}
          />
        </div>
      </div>
    </SheetDialog>
  );
}
