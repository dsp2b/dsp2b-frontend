/**
 * 用作 ref：元素出现时滚到看得见的位置。
 * 表单顶部的保存错误用它，否则在底部点保存的人看不到出错原因。
 */
export function scrollIntoView(element: HTMLElement | null): void {
  element?.scrollIntoView({ block: "center" });
}
