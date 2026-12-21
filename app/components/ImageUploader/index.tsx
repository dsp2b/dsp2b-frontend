import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type DragEvent,
  type Ref,
} from "react";
import { useTranslation } from "react-i18next";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  GripVerticalIcon,
  ImageOffIcon,
  PlusIcon,
  TriangleAlertIcon,
  XIcon,
} from "lucide-react";
import { cn } from "cn";
import { Button } from "~/components/ui/button";
import {
  MAX_PICTURES,
  MAX_UPLOAD_BYTES,
  UPLOAD_RATE_LIMIT,
  checkFile,
  pictureUrl,
  sniffImage,
  type UploadRefusal,
  type UploadType,
} from "~/utils/upload-rules";
import { uploadPicture } from "./uploadPicture";

export type ImageUploaderProps = {
  // 已上传完成的图片 key，顺序就是展示顺序；没传完的不会出现在这里
  value: string[];
  onChange: (keys: string[]) => void;
  max?: number;
  type: UploadType;
  // 有图片正在上传时为 true，表单用它禁用提交按钮
  onBusyChange?: (busy: boolean) => void;
};

type PendingStatus = "checking" | "uploading" | "failed" | "invalid";

type PendingItem = {
  id: string;
  file: File;
  preview: string;
  status: PendingStatus;
  progress: number;
  // 失败或无效的原因；没有就是未知错误
  reason?: UploadRefusal;
};

type MoveDir = "left" | "right";

// 缩略图 3:2，桌面 156px 宽，与发布页画稿一致；手机上两张并排，各占一半
const TILE_WIDTH = "w-39 max-md:w-[calc(50%-5px)]";
const TILE = "aspect-[3/2]";
// 压在图片上的按钮和说明：两种主题下都用深色底配浅色字，图片是任意颜色的
const OVERLAY =
  "bg-[#0E1726]/90 text-[#DCE8F5] hover:bg-[#1B2A40] hover:text-[#DCE8F5]";

let seq = 0;

export function ImageUploader({
  value,
  onChange,
  max = MAX_PICTURES,
  type,
  onBusyChange,
}: ImageUploaderProps) {
  const { t } = useTranslation("upload");
  const mb = MAX_UPLOAD_BYTES / (1024 * 1024);
  const instructionsId = useId();
  const [items, setItems] = useState<PendingItem[]>([]);
  const [dragging, setDragging] = useState(false);
  // 第 11 张之后留下的提示；有空位时不再显示
  const [notice, setNotice] = useState<"too_many" | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const moveButtons = useRef(new Map<string, HTMLButtonElement | null>());
  // 正在进行的上传，卸载时一起取消
  const [aborts] = useState(() => new Map<string, AbortController>());
  const mounted = useRef(true);
  // 并行上传时几份结果会前后到达，按放入顺序拼回 value，所以要记住最新的 value 和还没完成的项
  const valueRef = useRef(value);
  const itemsRef = useRef<PendingItem[]>([]);
  const queue = useRef<{ id: string; key?: string }[]>([]);
  const focusAfterMove = useRef<{ id: string; dir: MoveDir } | null>(null);
  const onBusyChangeRef = useRef(onBusyChange);
  // 提交后同步最新值；回调都在提交之后才触发
  useLayoutEffect(() => {
    valueRef.current = value;
    onBusyChangeRef.current = onBusyChange;
  });

  const updateItems = (next: PendingItem[]) => {
    itemsRef.current = next;
    setItems(next);
  };

  const patch = (id: string, changes: Partial<PendingItem>) => {
    updateItems(
      itemsRef.current.map((item) => (item.id === id ? { ...item, ...changes } : item))
    );
  };

  const leaveQueue = (id: string) => {
    const q = queue.current;
    const at = q.findIndex((entry) => entry.id === id);
    if (at !== -1) {
      q.splice(at, 1);
    }
  };

  const removeItem = (id: string) => {
    aborts.get(id)?.abort();
    aborts.delete(id);
    leaveQueue(id);
    updateItems(itemsRef.current.filter((it) => it.id !== id));
  };

  // 已完成的按放入顺序排在 value 最后；前面的还没传完时，后面的 key 先进 value，等前面完成后再排回去
  const finish = (id: string, key: string) => {
    const q = queue.current;
    const entry = q.find((e) => e.id === id);
    if (entry) {
      entry.key = key;
    }
    const settled = q.filter((e) => e.key).map((e) => e.key as string);
    const next = [
      ...valueRef.current.filter((k) => !settled.includes(k)),
      ...settled,
    ];
    valueRef.current = next;
    onChange(next);
    while (q.length && q[0].key) {
      q.shift();
    }
    removeItem(id);
  };

  const start = (item: PendingItem) => {
    const controller = new AbortController();
    aborts.set(item.id, controller);
    patch(item.id, { status: "uploading", progress: 0, reason: undefined });
    uploadPicture(type, item.file, (p) => patch(item.id, { progress: p }), controller.signal)
      .then((outcome) => {
        if (!mounted.current || !itemsRef.current.some((it) => it.id === item.id)) {
          return;
        }
        if ("key" in outcome) {
          finish(item.id, outcome.key);
          return;
        }
        if (outcome.refusal === "too_large" || outcome.refusal === "type_invalid") {
          // 服务端看了内容也不收，重试没有用
          leaveQueue(item.id);
          patch(item.id, { status: "invalid", reason: outcome.refusal });
          return;
        }
        leaveQueue(item.id);
        patch(item.id, {
          status: "failed",
          reason: outcome.refusal === "failed" ? undefined : outcome.refusal,
        });
      })
      .finally(() => aborts.delete(item.id));
  };

  // 先按文件名、大小和浏览器给的类型判断，再读开头 12 个字节确认真实格式；不合格的只标出来，不影响其他文件
  const check = async (item: PendingItem) => {
    const { file } = item;
    const pre = checkFile({ name: file.name, size: file.size, type: file.type });
    if (!pre.ok) {
      leaveQueue(item.id);
      patch(item.id, { status: "invalid", reason: pre.reason });
      return;
    }
    const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
    // 读文件头期间这张图可能已经被删掉
    if (!mounted.current || !itemsRef.current.some((it) => it.id === item.id)) {
      return;
    }
    if (!sniffImage(head)) {
      leaveQueue(item.id);
      patch(item.id, { status: "invalid", reason: "type_invalid" });
      return;
    }
    start(item);
  };

  const addFiles = (list: FileList | File[]) => {
    const files = Array.from(list);
    const room = max - valueRef.current.length - itemsRef.current.length;
    setNotice(files.length > room ? "too_many" : null);
    for (const file of files.slice(0, Math.max(0, room))) {
      const item: PendingItem = {
        id: `local-${++seq}`,
        file,
        preview: URL.createObjectURL(file),
        status: "checking",
        progress: 0,
      };
      queue.current.push({ id: item.id });
      updateItems([...itemsRef.current, item]);
      void check(item);
    }
  };

  const uploading = items.some((item) => item.status === "uploading");
  useEffect(() => {
    onBusyChangeRef.current?.(uploading);
  }, [uploading]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      aborts.forEach((controller) => controller.abort());
    };
  }, [aborts]);

  // 按钮排序后把焦点放回同一张图的那颗按钮上，连续按就能连续移动
  useEffect(() => {
    const target = focusAfterMove.current;
    if (!target) {
      return;
    }
    focusAfterMove.current = null;
    const el =
      moveButtons.current.get(`${target.id}:${target.dir}`) ??
      moveButtons.current.get(`${target.id}:${target.dir === "left" ? "right" : "left"}`);
    el?.focus();
  }, [value]);

  // 用户手动排序后，已完成但还留在队列里的图片不再按放入顺序排回末尾
  const reorder = (from: number, to: number) => {
    if (from === to || from < 0 || to < 0) {
      return;
    }
    queue.current = queue.current.filter((entry) => !entry.key);
    const next = arrayMove(valueRef.current, from, to);
    valueRef.current = next;
    onChange(next);
  };

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) {
      return;
    }
    reorder(
      valueRef.current.indexOf(String(active.id)),
      valueRef.current.indexOf(String(over.id))
    );
  };

  const onMove = (id: string, dir: MoveDir) => {
    const from = valueRef.current.indexOf(id);
    reorder(from, dir === "left" ? from - 1 : from + 1);
    focusAfterMove.current = { id, dir };
    // 父组件没有同步更新时不必再把焦点挪过去
    setTimeout(() => {
      focusAfterMove.current = null;
    }, 0);
  };

  const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer.types).includes("Files");

  const reasonText = (reason?: UploadRefusal) =>
    reason
      ? t(reason, { max, mb, count: UPLOAD_RATE_LIMIT.count, minutes: UPLOAD_RATE_LIMIT.windowSeconds / 60 })
      : t("failed");

  const position = (id: string | number) => valueRef.current.indexOf(String(id)) + 1;

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const full = value.length + items.length >= max;
  // 有空位了，“最多 N 张”的提示就不再成立
  const showNotice = notice === "too_many" && full;

  return (
    <div
      data-slot="image-uploader"
      className={cn(
        "flex flex-col gap-2 rounded-xl transition-shadow",
        dragging && "ring-2 ring-ring"
      )}
      onDragEnter={(e) => {
        if (hasFiles(e)) {
          e.preventDefault();
          setDragging(true);
        }
      }}
      onDragOver={(e) => {
        if (hasFiles(e)) {
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setDragging(false);
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        if (e.dataTransfer.files.length) {
          addFiles(e.dataTransfer.files);
        }
      }}
    >
      <p id={instructionsId} className="sr-only">
        {t("sort_instructions")}
      </p>
      <div role="group" aria-label={t("pictures")}>
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          accessibility={{
            announcements: {
              onDragStart: ({ active }) => t("picked_up", { index: position(active.id) }),
              onDragOver: ({ active, over }) =>
                over && active.id !== over.id
                  ? t("moved_to", { index: position(active.id), position: position(over.id) })
                  : "",
              onDragEnd: ({ active, over }) =>
                over && active.id !== over.id
                  ? t("dropped", { position: position(over.id) })
                  : "",
              onDragCancel: () => t("sort_cancelled"),
            },
          }}
          onDragEnd={onDragEnd}
        >
          <SortableContext items={value} strategy={rectSortingStrategy}>
            {/* items-start：带说明的那一格更高，其余格子不跟着拉伸 */}
            <div className="flex flex-wrap items-start gap-2.5">
              {value.map((key, index) => (
                <PictureTile
                  key={key}
                  id={key}
                  index={index}
                  total={value.length}
                  src={pictureUrl(key)}
                  isCover={index === 0}
                  instructionsId={instructionsId}
                  onRemove={() => {
                    const next = valueRef.current.filter((k) => k !== key);
                    valueRef.current = next;
                    onChange(next);
                  }}
                  onMove={onMove}
                  moveButtons={moveButtons}
                />
              ))}
              {items.map((item) => (
                <PendingTile
                  key={item.id}
                  item={item}
                  reason={reasonText(item.reason)}
                  onRetry={() => {
                    queue.current.push({ id: item.id });
                    start(item);
                  }}
                  onRemove={() => removeItem(item.id)}
                />
              ))}
              {!full && (
                <button
                  type="button"
                  data-slot="uploader-tile"
                  onClick={() => inputRef.current?.click()}
                  className={cn(
                    TILE,
                    TILE_WIDTH,
                    "flex flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed text-sm text-muted-foreground outline-none transition-colors hover:border-primary hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50",
                    dragging ? "border-primary bg-accent text-foreground" : "border-input"
                  )}
                >
                  <PlusIcon className="size-5" aria-hidden="true" />
                  {dragging ? t("drop") : t("add")}
                </button>
              )}
            </div>
          </SortableContext>
        </DndContext>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/gif"
        multiple
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
        onChange={(e) => {
          if (e.target.files?.length) {
            addFiles(e.target.files);
          }
          // 清空后再次选同一个文件也会触发 onChange
          e.target.value = "";
        }}
      />
      <p className="text-sm text-muted-foreground">{t("hint", { max, mb })}</p>
      {showNotice && (
        <p role="alert" className="flex items-center gap-1.5 text-sm text-destructive">
          <TriangleAlertIcon className="size-4 shrink-0" aria-hidden="true" />
          {t("too_many", { max })}
        </p>
      )}
    </div>
  );
}

// 压在缩略图角落的按钮：手机上 44px，桌面 28px
function CornerButton({
  className,
  ref,
  ...props
}: React.ComponentProps<typeof Button> & { ref?: Ref<HTMLButtonElement> }) {
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      className={cn("max-md:size-11", OVERLAY, className)}
      {...props}
      ref={ref}
    />
  );
}

type PictureTileProps = {
  id: string;
  index: number;
  total: number;
  src: string;
  isCover: boolean;
  instructionsId: string;
  onRemove: () => void;
  onMove: (id: string, dir: MoveDir) => void;
  moveButtons: React.RefObject<Map<string, HTMLButtonElement | null>>;
};

function PictureTile({
  id,
  index,
  total,
  src,
  isCover,
  instructionsId,
  onRemove,
  onMove,
  moveButtons,
}: PictureTileProps) {
  const { t } = useTranslation("upload");
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id });
  const n = index + 1;
  const setMoveButton = (dir: MoveDir) => (el: HTMLButtonElement | null) => {
    if (el) {
      moveButtons.current.set(`${id}:${dir}`, el);
    } else {
      moveButtons.current.delete(`${id}:${dir}`);
    }
  };

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        "relative overflow-hidden rounded-lg bg-[#0E1726]",
        TILE_WIDTH,
        isDragging && "z-10 opacity-70"
      )}
    >
      <div
        data-slot="uploader-tile"
        className={cn(
          "relative overflow-hidden rounded-lg border-2 border-border bg-black",
          TILE,
          "w-full"
        )}
      >
        <img
          src={src}
          alt={t("picture", { index: n })}
          draggable={false}
          loading="lazy"
          decoding="async"
          className="block h-full w-full select-none object-cover"
        />
        {isCover && (
          <span className="absolute left-0 top-0 rounded-br-lg bg-[#0E1726]/90 px-2 text-xs leading-6 text-[#DCE8F5]">
            {t("cover")}
          </span>
        )}
        <CornerButton
          className="absolute right-0 top-0 rounded-none rounded-bl-lg"
          aria-label={t("remove")}
          onClick={onRemove}
        >
          <XIcon />
        </CornerButton>
      </div>
      {/* 桌面压在图片底边；手机上按钮有 44px 高，排在图片下面才不会盖住图 */}
      <div className="flex justify-between md:absolute md:inset-x-0.5 md:bottom-0.5">
        <CornerButton
          ref={setMoveButton("left")}
          className="rounded-none rounded-tr-lg"
          aria-label={t("move_left")}
          disabled={index === 0}
          onClick={() => onMove(id, "left")}
        >
          <ChevronLeftIcon />
        </CornerButton>
        {/* 拖动手柄同时也是键盘排序的入口：空格拿起，方向键移动，空格放下 */}
        <CornerButton
          {...attributes}
          {...listeners}
          aria-label={t("drag_handle", { index: n })}
          aria-roledescription={t("sortable")}
          aria-describedby={instructionsId}
          className="touch-none rounded-none rounded-t-lg"
        >
          <GripVerticalIcon />
        </CornerButton>
        <CornerButton
          ref={setMoveButton("right")}
          className="rounded-none rounded-tl-lg"
          aria-label={t("move_right")}
          disabled={index === total - 1}
          onClick={() => onMove(id, "right")}
        >
          <ChevronRightIcon />
        </CornerButton>
      </div>
    </div>
  );
}

type PendingTileProps = {
  item: PendingItem;
  reason: string;
  onRetry: () => void;
  onRemove: () => void;
};

function PendingTile({ item, reason, onRetry, onRemove }: PendingTileProps) {
  const { t } = useTranslation("upload");
  // 预览地址随这张图一起释放
  useEffect(() => () => URL.revokeObjectURL(item.preview), [item.preview]);
  const checking = item.status === "checking";
  const refused = item.status === "failed" || item.status === "invalid";

  return (
    <div
      className={cn("flex flex-col gap-1", TILE_WIDTH)}
      data-slot="uploader-tile"
      data-state={item.status}
    >
      <div className={cn("relative overflow-hidden rounded-lg border-2 border-border bg-black", TILE, "w-full")}>
        {item.status === "invalid" ? (
          // 内容不是图片，浏览器画不出预览，放一个占位
          <div className="absolute inset-0 flex items-center justify-center bg-muted text-muted-foreground">
            <ImageOffIcon className="size-6" aria-hidden="true" />
          </div>
        ) : (
          <img
            src={item.preview}
            alt=""
            className={cn("block h-full w-full object-cover", refused && "opacity-50")}
          />
        )}
        {(checking || item.status === "uploading") && (
          <>
            <span
              aria-hidden="true"
              className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded bg-[#0E1726]/85 px-2 py-1 text-xs text-[#DCE8F5]"
            >
              {checking ? t("uploading") : `${item.progress}%`}
            </span>
            <div
              role="progressbar"
              aria-label={t("uploading")}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={checking ? undefined : item.progress}
              aria-valuetext={checking ? undefined : `${item.progress}%`}
              className="absolute inset-x-0 bottom-0 h-1.5 bg-black/50"
            >
              {checking ? null : (
                <div className="h-full bg-primary" style={{ width: `${item.progress}%` }} />
              )}
            </div>
          </>
        )}
        <CornerButton
          className="absolute right-0 top-0 rounded-none rounded-bl-lg"
          aria-label={t("remove")}
          onClick={onRemove}
        >
          <XIcon />
        </CornerButton>
      </div>
      {/* 原因写在缩略图下面：104px 的格子里放不下两行字加一个按钮 */}
      {refused && (
        <div role="alert" className="flex flex-col gap-1">
          <p className="flex items-start gap-1 text-xs leading-snug text-destructive">
            <TriangleAlertIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            {reason}
          </p>
          {item.status === "failed" && (
            <Button variant="secondary" size="sm" className="w-full" onClick={onRetry}>
              {t("retry")}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

export default ImageUploader;
