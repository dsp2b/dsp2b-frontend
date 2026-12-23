import { useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { ChevronLeftIcon, ChevronRightIcon, XIcon } from "lucide-react";
import { cn } from "cn";
import { Button } from "~/components/ui/button";
import { Dialog, DialogClose, DialogOverlay, DialogTitle } from "~/components/ui/dialog";

export type ImageViewerProps = {
  // 图片地址，顺序就是切换顺序；上传得到的 key 用 pictureUrl() 转成地址
  images: readonly string[];
  // 打开时显示第几张，从 0 开始
  index: number;
  onClose: () => void;
};

// 看图时用深色底，两种主题下都一样，图片是任意颜色的
const DARK = "bg-[#0E1726] text-[#DCE8F5]";
const CONTROL =
  "bg-[#1B2A40]/90 text-[#DCE8F5] hover:bg-[#1B2A40] hover:text-[#DCE8F5]";

export function ImageViewer({ images, index, onClose }: ImageViewerProps) {
  const { t } = useTranslation("upload");
  const total = images.length;
  // 父组件只在打开期间渲染本组件；打开后父组件改了 index 就跳到那一张
  const [view, setView] = useState({ from: index, current: index });
  const current = total > 0 ? Math.min(Math.max(view.from === index ? view.current : index, 0), total - 1) : 0;
  const popupRef = useRef<HTMLDivElement | null>(null);

  if (total === 0) {
    return null;
  }

  // 到头后从另一头继续，按钮不会变成不可点
  const go = (step: number) => setView({ from: index, current: (current + step + total) % total });

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      go(e.key === "ArrowLeft" ? -1 : 1);
    }
  };

  const src = images[current];

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <DialogPrimitive.Portal>
        {/* 比普通对话框的遮罩更暗，注意力留在图片上 */}
        <DialogOverlay className="bg-black/80 supports-backdrop-filter:backdrop-blur-none" />
        <DialogPrimitive.Popup
          ref={popupRef}
          data-slot="image-viewer"
          // 焦点先放在弹层本身：方向键立刻可用，打开时也没有哪个按钮带着焦点环
          initialFocus={popupRef}
          onKeyDown={onKeyDown}
          className={cn(
            "fixed inset-x-2 inset-y-2 z-50 flex flex-col overflow-hidden rounded-xl outline-none duration-100 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0 sm:inset-8 lg:inset-12",
            DARK
          )}
        >
          <DialogTitle className="sr-only">{t("viewer_title")}</DialogTitle>
          <div className="flex h-12 shrink-0 items-center justify-between pe-1 ps-4 md:h-11">
            <p className="text-sm tabular-nums">
              <span aria-hidden="true">
                {current + 1} / {total}
              </span>
              <span role="status" className="sr-only">
                {t("viewer_counter", { index: current + 1, total })}
              </span>
            </p>
            <DialogClose
              aria-label={t("close")}
              render={<Button variant="ghost" size="icon-lg" className={cn("rounded-lg", CONTROL)} />}
            >
              <XIcon />
            </DialogClose>
          </div>
          <div className="relative flex min-h-0 flex-1 items-center justify-center">
            <img
              key={src}
              src={src}
              alt={t("viewer_alt", { index: current + 1 })}
              className="max-h-full max-w-full object-contain"
            />
            <Button
              variant="ghost"
              size="icon-lg"
              aria-label={t("previous")}
              className={cn("absolute left-2 rounded-lg", CONTROL)}
              onClick={() => go(-1)}
            >
              <ChevronLeftIcon />
            </Button>
            <Button
              variant="ghost"
              size="icon-lg"
              aria-label={t("next")}
              className={cn("absolute right-2 rounded-lg", CONTROL)}
              onClick={() => go(1)}
            >
              <ChevronRightIcon />
            </Button>
          </div>
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </Dialog>
  );
}

export default ImageViewer;
