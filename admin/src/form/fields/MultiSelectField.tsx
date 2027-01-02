import { t, useLanguage } from "../../i18n";
import { MultiSelect } from "../../ui/MultiSelect";
import { useControlProps, useFieldValue, useRenderProbe } from "../Field";
import type { FieldProps } from "../registry";

interface Option {
  value: string;
  label: string;
}

/** Multi-select: a chip per chosen option; writes the chosen values in the declared order. */
export function MultiSelectField(props: FieldProps) {
  useRenderProbe(props.name, "MultiSelectField");
  const { value, setValue } = useFieldValue(props);
  const control = useControlProps(props);
  useLanguage();
  const options = ((props.field.options["options"] as readonly Option[] | undefined) ?? []).map(
    (option) => ({ value: option.value, label: option.label }),
  );
  return (
    <MultiSelect
      id={props.id}
      labelledBy={`${props.id}-label`}
      describedBy={control["aria-describedby"]}
      invalid={control["aria-invalid"] === true}
      required={control["aria-required"] === true}
      value={
        Array.isArray(value)
          ? (value as unknown[]).filter((item): item is string => typeof item === "string")
          : []
      }
      options={options}
      placeholder={
        control.disabled ? t("field.noValue") : t("field.select", { label: props.field.label })
      }
      onValueChange={setValue}
      onBlur={control.onBlur}
      disabled={control.disabled}
    />
  );
}
