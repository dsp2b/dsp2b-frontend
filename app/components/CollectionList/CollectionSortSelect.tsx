import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import type { CollectionListSort } from "~/services/collection.server";

export function CollectionSortSelectMenu({
  items,
  value,
  ariaLabel,
  defaultOpen,
  onValueChange,
}: {
  items: readonly { value: CollectionListSort; label: string }[];
  value: CollectionListSort;
  ariaLabel: string;
  defaultOpen?: boolean;
  onValueChange: (value: string | null) => void;
}) {
  return (
    <Select
      items={items}
      value={value}
      defaultOpen={defaultOpen}
      onValueChange={onValueChange}
    >
      <SelectTrigger
        aria-label={ariaLabel}
        className="min-w-[132px] max-md:flex-1"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="end">
        <SelectGroup>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}
