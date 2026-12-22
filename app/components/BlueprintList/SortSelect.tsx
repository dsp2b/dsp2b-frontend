import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import type { ListSort } from "~/utils/list-query";

export function SortSelectMenu({
  items,
  value,
  ariaLabel,
  defaultOpen,
  onValueChange,
}: {
  items: readonly { value: ListSort; label: string }[];
  value: ListSort;
  ariaLabel: string;
  defaultOpen?: boolean;
  onValueChange: (value: ListSort) => void;
}) {
  return (
    <Select
      items={items}
      value={value}
      defaultOpen={defaultOpen}
      onValueChange={(next) => {
        if (next) {
          onValueChange(next as ListSort);
        }
      }}
    >
      <SelectTrigger
        aria-label={ariaLabel}
        className="min-w-[132px] max-md:flex-1"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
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
