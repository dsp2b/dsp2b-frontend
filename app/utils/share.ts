/** 复制“标题 + 链接”，返回是否成功；浏览器不支持剪贴板接口或拒绝写入时改用旧方式 */
export async function copyShareText(title: string, url: string): Promise<boolean> {
  const text = `${title}\n${url}`;
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // 走下面的旧方式
  }
  try {
    const { default: copy } = await import("copy-to-clipboard");
    return Boolean(await copy(text));
  } catch {
    return false;
  }
}
