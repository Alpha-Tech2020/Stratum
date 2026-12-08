import type { DataClass } from "../data/types";
import { DATA_CLASS_LABEL } from "../format";

export function DataClassTag({ value }: { value: DataClass }) {
  return (
    <span className={`dc-tag dc-${value}`} title={`Data class: ${DATA_CLASS_LABEL[value]}`}>
      {DATA_CLASS_LABEL[value]}
    </span>
  );
}
