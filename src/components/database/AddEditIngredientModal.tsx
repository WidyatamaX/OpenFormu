import { memo, useEffect, useId, useRef, useState } from "react";
import {
  FEED_CLASSES,
  feedClassToCategory,
  getFeedClassLabel,
  resolveFeedClass,
} from "../../data/feed-classes";
import { pickLang } from "../../i18n";
import { isCustomIngredient } from "../../storage/catalogSync";
import { useOptionalThemeContext } from "../../theme";
import type { AppLanguage, Basis, FeedClassCode, Ingredient } from "../../types";
import { convertNutrientValue, normalizeIngredientToBasis } from "../../utils/basis";
import { cn } from "../../utils/cn";
import {
  BASIC_NUTRIENT_IDS,
  generateCustomUserCopyName,
  generateCustomUserCopyNames,
  type BasicNutrientId,
} from "../../utils/ingredientCustomCopy";
import { isThousandGroupedNutrient, parseLocaleDecimal } from "../../utils/locale-number";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { SheetDialog } from "../ui/SheetDialog";
import { ThemedSelect } from "../ui/ThemedSelect";

export interface AddEditIngredientModalProps {
  readonly open: boolean;
  readonly language?: AppLanguage | undefined;
  readonly editingIngredient?: Ingredient | null | undefined;
  readonly existingIngredients?: readonly Ingredient[] | undefined;
  readonly onClose: () => void;
  readonly onSave: (ingredient: Ingredient) => void;
}

type BasicNutrientValues = Record<BasicNutrientId, string>;

const BASIC_NUTRIENT_META: Record<
  BasicNutrientId,
  { readonly labelId: string; readonly labelEn: string }
> = {
  cp: { labelId: "PK (%)", labelEn: "CP (%)" },
  me_poultry: { labelId: "EM (kcal/kg)", labelEn: "ME (kcal/kg)" },
  tdn: { labelId: "TDN (%)", labelEn: "TDN (%)" },
  ee: { labelId: "LK (%)", labelEn: "EE (%)" },
  cf: { labelId: "SK (%)", labelEn: "CF (%)" },
  ca: { labelId: "Ca (%)", labelEn: "Ca (%)" },
  p: { labelId: "P (%)", labelEn: "P (%)" },
};

function formatEditableNutrient(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "";
  return String(value);
}

interface ModalFormState {
  readonly name: string;
  readonly feedClass: FeedClassCode;
  readonly basis: Basis;
  readonly price: string;
  readonly dryMatter: string;
  readonly basicNutrients: BasicNutrientValues;
  readonly source: string;
}

function buildInitialFormState(editingIngredient?: Ingredient | null): ModalFormState {
  if (!editingIngredient) {
    return {
      name: "",
      feedClass: 4,
      basis: "as_fed",
      price: "4500",
      dryMatter: "88",
      basicNutrients: {
        cp: "10",
        me_poultry: "2800",
        tdn: "",
        ee: "",
        cf: "",
        ca: "0.1",
        p: "0.3",
      },
      source: "Input Lokal Pengguna / Lab",
    };
  }
  return {
    name: editingIngredient.name,
    feedClass: resolveFeedClass(editingIngredient),
    basis: editingIngredient.basis,
    price: String(editingIngredient.pricePerKg),
    dryMatter: String(editingIngredient.dryMatter),
    basicNutrients: {
      cp: formatEditableNutrient(editingIngredient.nutrients.cp),
      me_poultry: formatEditableNutrient(editingIngredient.nutrients.me_poultry),
      tdn: formatEditableNutrient(editingIngredient.nutrients.tdn),
      ee: formatEditableNutrient(editingIngredient.nutrients.ee),
      cf: formatEditableNutrient(editingIngredient.nutrients.cf),
      ca: formatEditableNutrient(editingIngredient.nutrients.ca),
      p: formatEditableNutrient(editingIngredient.nutrients.p),
    },
    source: "custom",
  };
}

export const AddEditIngredientModal = memo(function AddEditIngredientModal(
  props: AddEditIngredientModalProps,
) {
  if (!props.open) return null;
  return <AddEditIngredientModalBody {...props} />;
});

function AddEditIngredientModalBody({
  open,
  language = "id",
  editingIngredient = null,
  existingIngredients = [],
  onClose,
  onSave,
}: AddEditIngredientModalProps) {
  const isAntiSlop = useOptionalThemeContext()?.uiMode === "profesional";
  const fieldId = useId();
  const initial = buildInitialFormState(open ? editingIngredient : null);

  const [name, setName] = useState(initial.name);
  const [feedClass, setFeedClass] = useState<FeedClassCode>(initial.feedClass);
  const [basis, setBasis] = useState<Basis>(initial.basis);
  const [price, setPrice] = useState(initial.price);
  const [dryMatter, setDryMatter] = useState(initial.dryMatter);
  const [basicNutrients, setBasicNutrients] = useState<BasicNutrientValues>(initial.basicNutrients);
  const [source, setSource] = useState(initial.source);
  const [error, setError] = useState<string | null>(null);
  const submittingRef = useRef(false);

  const syncKey = open ? (editingIngredient ? `edit:${editingIngredient.id}` : "new") : "closed";
  const [prevSyncKey, setPrevSyncKey] = useState(syncKey);

  useEffect(() => {
    submittingRef.current = false;
  }, [syncKey]);

  if (prevSyncKey !== syncKey) {
    setPrevSyncKey(syncKey);
    if (!open) {
      setError(null);
    } else {
      const next = buildInitialFormState(editingIngredient);
      setName(next.name);
      setFeedClass(next.feedClass);
      setBasis(next.basis);
      setPrice(next.price);
      setDryMatter(next.dryMatter);
      setBasicNutrients(next.basicNutrients);
      setSource(next.source);
      setError(null);
    }
  }

  const isEditing = editingIngredient !== null;
  const isEditingCustom = isEditing && isCustomIngredient(editingIngredient);
  const isDuplicatingRoot = isEditing && !isEditingCustom;

  const previewCopyName = isDuplicatingRoot
    ? generateCustomUserCopyNames(
        editingIngredient.name,
        editingIngredient.nameEn,
        existingIngredients,
      ).name
    : null;

  const handleClose = () => {
    submittingRef.current = false;
    setError(null);
    onClose();
  };

  const handleNutrientChange = (id: BasicNutrientId, val: string) => {
    setBasicNutrients((prev) => ({ ...prev, [id]: val }));
  };

  const handleBasisChange = (nextBasis: Basis) => {
    if (nextBasis === basis) return;
    const parsedDm = parseLocaleDecimal(dryMatter);
    const effectiveDm =
      parsedDm !== null && parsedDm > 0 && parsedDm <= 100
        ? parsedDm
        : editingIngredient?.dryMatter &&
            editingIngredient.dryMatter > 0 &&
            editingIngredient.dryMatter <= 100
          ? editingIngredient.dryMatter
          : 88;
    setBasicNutrients((prev) => {
      const converted: BasicNutrientValues = { ...prev };
      for (const nutId of BASIC_NUTRIENT_IDS) {
        const rawVal = prev[nutId].trim();
        if (rawVal === "") continue;
        const parsedVal = parseLocaleDecimal(rawVal, {
          treatSingleThousandDot: isThousandGroupedNutrient(nutId),
        });
        if (parsedVal === null || !Number.isFinite(parsedVal) || parsedVal < 0) continue;
        const nextVal = convertNutrientValue(parsedVal, basis, nextBasis, effectiveDm);
        if (nextVal !== null && Number.isFinite(nextVal)) {
          converted[nutId] = String(nextVal === 0 ? 0 : Number(nextVal.toPrecision(6)));
        }
      }
      return converted;
    });
    setBasis(nextBasis);
  };

  const handleSubmit = () => {
    if (submittingRef.current) return;
    const trimmedName = name.trim();
    const parsedPrice = parseLocaleDecimal(price, { treatSingleThousandDot: true });
    const parsedDm = parseLocaleDecimal(dryMatter);

    if (!trimmedName) {
      setError(pickLang(language, "Nama bahan wajib diisi.", "Ingredient name is required."));
      return;
    }
    if (!isDuplicatingRoot) {
      const normalizedTarget = trimmedName.toLowerCase();
      const duplicateExists = existingIngredients.some((item) => {
        if (isEditingCustom && editingIngredient && item.id === editingIngredient.id) {
          return false;
        }
        return (
          item.name.trim().toLowerCase() === normalizedTarget ||
          (item.nameEn !== undefined && item.nameEn.trim().toLowerCase() === normalizedTarget)
        );
      });
      if (duplicateExists) {
        setError(
          pickLang(
            language,
            `Nama bahan "${trimmedName}" sudah ada di database. Gunakan nama lain.`,
            `Feed name "${trimmedName}" already exists in the database. Please use another name.`,
          ),
        );
        return;
      }
    }
    if (parsedPrice === null || parsedPrice < 0) {
      setError(pickLang(language, "Harga/kg harus angka >= 0.", "Price/kg must be a number >= 0."));
      return;
    }
    if (parsedDm === null || parsedDm <= 0 || parsedDm > 100) {
      setError(
        pickLang(
          language,
          "Bahan kering (BK%) harus antara > 0 dan 100.",
          "Dry matter (DM%) must be between > 0 and 100.",
        ),
      );
      return;
    }

    const editedBasicNutrients: Record<BasicNutrientId, number | null> = {
      cp: null,
      me_poultry: null,
      tdn: null,
      ee: null,
      cf: null,
      ca: null,
      p: null,
    };

    for (const nutId of BASIC_NUTRIENT_IDS) {
      const rawVal = basicNutrients[nutId].trim();
      if (rawVal === "") {
        editedBasicNutrients[nutId] = null;
      } else {
        const parsedVal = parseLocaleDecimal(rawVal, {
          treatSingleThousandDot: isThousandGroupedNutrient(nutId),
        });
        if (parsedVal === null || parsedVal < 0) {
          setError(
            pickLang(
              language,
              "Nilai nutrien dasar harus angka >= 0 atau dikosongkan.",
              "Basic nutrient values must be >= 0 or left blank.",
            ),
          );
          return;
        }
        editedBasicNutrients[nutId] = parsedVal;
      }
    }

    if (!isEditing && !source.trim()) {
      setError(
        pickLang(
          language,
          "Sumber/sitasi data bahan wajib dicantumkan.",
          "Data source/citation is required.",
        ),
      );
      return;
    }

    const normalizedEditingBase =
      editingIngredient && basis !== editingIngredient.basis
        ? normalizeIngredientToBasis({ ...editingIngredient, dryMatter: parsedDm }, basis)
        : editingIngredient;

    submittingRef.current = true;
    if (isDuplicatingRoot && editingIngredient && normalizedEditingBase) {
      const {
        priceOverride: _removedPriceOverride,
        nameEn: _removedNameEn,
        ...baseWithoutOverride
      } = normalizedEditingBase;
      void _removedPriceOverride;
      void _removedNameEn;

      const userRenamed = trimmedName !== editingIngredient.name.trim();
      let finalName: string;
      let finalNameEn: string | undefined;

      if (!userRenamed) {
        const copyNames = generateCustomUserCopyNames(
          editingIngredient.name,
          editingIngredient.nameEn,
          existingIngredients,
        );
        finalName = copyNames.name;
        finalNameEn = copyNames.nameEn;
      } else {
        const normalizedExisting = new Set(
          existingIngredients.flatMap((item) => [
            item.name.trim().toLowerCase(),
            ...(item.nameEn ? [item.nameEn.trim().toLowerCase()] : []),
          ]),
        );
        finalName = normalizedExisting.has(trimmedName.toLowerCase())
          ? generateCustomUserCopyName(trimmedName, existingIngredients)
          : trimmedName;
        finalNameEn = undefined;
      }

      const duplicatedIng: Ingredient = {
        ...baseWithoutOverride,
        id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: finalName,
        ...(finalNameEn ? { nameEn: finalNameEn } : {}),
        category: feedClassToCategory(feedClass),
        feedClass,
        pricePerKg: parsedPrice,
        dryMatter: parsedDm,
        basis,
        nutrients: {
          ...normalizedEditingBase.nutrients,
          ...editedBasicNutrients,
        },
        isCustom: true,
        source: "custom",
      };

      onSave(duplicatedIng);
      setError(null);
      onClose();
      return;
    }

    if (isEditingCustom && editingIngredient && normalizedEditingBase) {
      const {
        priceOverride: _removedPriceOverride,
        nameEn: _removedNameEn,
        ...baseWithoutOverride
      } = normalizedEditingBase;
      void _removedPriceOverride;
      void _removedNameEn;

      const userRenamed = trimmedName !== editingIngredient.name.trim();
      const preservedNameEn =
        !userRenamed && editingIngredient.nameEn ? editingIngredient.nameEn : undefined;

      const updatedCustom: Ingredient = {
        ...baseWithoutOverride,
        id: editingIngredient.id,
        name: trimmedName,
        ...(preservedNameEn ? { nameEn: preservedNameEn } : {}),
        category: feedClassToCategory(feedClass),
        feedClass,
        pricePerKg: parsedPrice,
        dryMatter: parsedDm,
        basis,
        nutrients: {
          ...normalizedEditingBase.nutrients,
          ...editedBasicNutrients,
        },
        isCustom: true,
        source: "custom",
      };

      onSave(updatedCustom);
      setError(null);
      onClose();
      return;
    }

    const newIng: Ingredient = {
      id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: trimmedName,
      category: feedClassToCategory(feedClass),
      feedClass,
      pricePerKg: parsedPrice,
      dryMatter: parsedDm,
      basis,
      isActive: true,
      inclusion: { min: 0, max: 100 },
      nutrients: editedBasicNutrients,
      isCustom: true,
      source: source.trim(),
    };

    onSave(newIng);
    setName("");
    setError(null);
    onClose();
  };

  const modalTitle = isDuplicatingRoot
    ? pickLang(language, "Edit & Gandakan Bahan Bawaan", "Edit & Duplicate Built-in Feed")
    : isEditingCustom
      ? pickLang(language, "Edit Bahan Custom", "Edit Custom Feed")
      : pickLang(language, "Tambah Bahan Pakan Baru", "Add New Feed Ingredient");

  const saveLabel = isDuplicatingRoot
    ? pickLang(language, "Simpan Salinan Custom", "Save Custom Copy")
    : isEditingCustom
      ? pickLang(language, "Simpan Perubahan", "Save Changes")
      : pickLang(language, "Simpan Bahan", "Save Feed");

  return (
    <SheetDialog
      open={open}
      onClose={handleClose}
      title={modalTitle}
      subtitle={pickLang(
        language,
        "Menampilkan 7 nutrien dasar utama. Kosongkan kolom nutrien bila belum memiliki hasil uji lab (disimpan sebagai N/A).",
        "Displays the 7 primary basic nutrients. Leave nutrient fields blank if lab data is unavailable (saved as N/A).",
      )}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={handleClose}>
            {pickLang(language, "Batal", "Cancel")}
          </Button>
          <Button variant="primary" onClick={handleSubmit}>
            {saveLabel}
          </Button>
        </div>
      }
    >
      <div className="space-y-3 text-xs">
        {isDuplicatingRoot && previewCopyName && (
          <div
            role="status"
            className={cn(
              "border border-[var(--status-warning-border)] bg-[var(--status-warning-soft)] p-3 font-medium text-[var(--text-primary)]",
              isAntiSlop ? "rounded-lg" : "rounded-2xl",
            )}
          >
            {pickLang(
              language,
              `Data bawaan katalog dilindungi dan tidak akan ditimpa. Menyimpan perubahan akan membuat salinan custom baru: "${previewCopyName}".`,
              `Built-in catalog data is protected and will not be overwritten. Saving will create a new custom copy: "${previewCopyName}".`,
            )}
          </div>
        )}

        {error && (
          <p
            role="alert"
            className={cn(
              "border border-[var(--status-danger-border)] bg-[var(--status-danger-soft)] p-3 font-medium text-[var(--status-danger)]",
              isAntiSlop ? "rounded-lg" : "glass-card glass-card-coral rounded-2xl",
            )}
          >
            {error}
          </p>
        )}

        <div>
          <label
            htmlFor={`${fieldId}-name`}
            className="mb-1 block font-medium text-[var(--text-primary)]"
          >
            {pickLang(language, "Nama Bahan", "Ingredient Name")}
          </label>
          <Input
            id={`${fieldId}-name`}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={pickLang(language, "Mis. Bungkil Kopra Lokal", "e.g. Local Copra Meal")}
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label
              htmlFor={`${fieldId}-class`}
              className="mb-1 block font-medium text-[var(--text-primary)]"
            >
              {pickLang(
                language,
                "Klasifikasi (8 Kelas Standar)",
                "Feed Class (8 Standard Classes)",
              )}
            </label>
            <ThemedSelect
              id={`${fieldId}-class`}
              ariaLabel={pickLang(
                language,
                "Klasifikasi (8 Kelas Standar)",
                "Feed Class (8 Standard Classes)",
              )}
              modalTitle={pickLang(language, "Pilih Klasifikasi Bahan Pakan", "Select Feed Class")}
              value={String(feedClass)}
              language={language}
              popoverMinWidthPx={260}
              onChange={(val) => setFeedClass(Number(val) as FeedClassCode)}
              options={FEED_CLASSES.map((fc) => ({
                value: String(fc.code),
                label: getFeedClassLabel(language, fc.code),
              }))}
            />
          </div>
          <div>
            <label
              htmlFor={`${fieldId}-basis`}
              className="mb-1 block font-medium text-[var(--text-primary)]"
            >
              {pickLang(language, "Basis Data Lab", "Lab Data Basis")}
            </label>
            <ThemedSelect
              id={`${fieldId}-basis`}
              ariaLabel={pickLang(language, "Basis Data Lab", "Lab Data Basis")}
              modalTitle={pickLang(language, "Pilih Basis Data Lab", "Select Lab Data Basis")}
              value={basis}
              language={language}
              popoverMinWidthPx={190}
              onChange={(val) => handleBasisChange(val as Basis)}
              options={[
                { value: "as_fed", label: "As-Fed" },
                {
                  value: "dry_matter",
                  label: pickLang(language, "Bahan Kering (BK)", "Dry Matter (DM)"),
                },
              ]}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label
              htmlFor={`${fieldId}-price`}
              className="mb-1 block font-medium text-[var(--text-primary)]"
            >
              {pickLang(language, "Harga / kg As-Fed (Rp)", "Price / kg As-Fed (IDR)")}
            </label>
            <Input
              id={`${fieldId}-price`}
              numeric
              value={price}
              onChange={(e) => setPrice(e.target.value)}
            />
          </div>
          <div>
            <label
              htmlFor={`${fieldId}-dm`}
              className="mb-1 block font-medium text-[var(--text-primary)]"
            >
              {pickLang(language, "Bahan Kering / BK (%)", "Dry Matter / DM (%)")}
            </label>
            <Input
              id={`${fieldId}-dm`}
              numeric
              value={dryMatter}
              onChange={(e) => setDryMatter(e.target.value)}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {BASIC_NUTRIENT_IDS.map((nutId) => {
            const meta = BASIC_NUTRIENT_META[nutId];
            return (
              <div key={nutId}>
                <label
                  htmlFor={`${fieldId}-${nutId}`}
                  className="mb-1 block font-medium text-[var(--text-primary)]"
                >
                  {pickLang(language, meta.labelId, meta.labelEn)}
                </label>
                <Input
                  id={`${fieldId}-${nutId}`}
                  numeric
                  value={basicNutrients[nutId]}
                  onChange={(e) => handleNutrientChange(nutId, e.target.value)}
                  placeholder="N/A"
                />
              </div>
            );
          })}
        </div>

        <div>
          <label
            htmlFor={`${fieldId}-source`}
            className="mb-1 block font-medium text-[var(--text-primary)]"
          >
            {pickLang(language, "Sumber Data / Referensi", "Data Source / Reference")}
          </label>
          <Input
            id={`${fieldId}-source`}
            value={source}
            disabled={isEditing}
            onChange={(e) => setSource(e.target.value)}
          />
        </div>
      </div>
    </SheetDialog>
  );
}
