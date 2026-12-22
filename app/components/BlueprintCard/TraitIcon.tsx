import { cn } from "cn";

export function TraitIcon({
  trait,
  className,
}: {
  trait: string;
  className?: string;
}) {
  const cls = cn("size-3.5 shrink-0 fill-current", className);
  switch (trait) {
    case "xianshu":
      return (
        <svg viewBox="0 0 24 24" className={cls} aria-hidden="true">
          <path d="M13.5 1L4 13.5h6L9 23l10-13h-6.5L13.5 1zm-1.2 3.6l-1 6.4h4.2l-4.6 6 1-6H7.6l4.7-6.4z" />
          <path d="M19.8 2.6l.6 1.8 1.8.6-1.8.6-.6 1.8-.6-1.8-1.8-.6 1.8-.6.6-1.8z" />
          <path d="M4 16l.5 1.5L6 18l-1.5.5L4 20l-.5-1.5L2 18l1.5-.5L4 16z" />
        </svg>
      );
    case "yita_yiwu":
      return (
        <svg viewBox="0 0 24 24" className={cls} aria-hidden="true">
          <path d="M6.5 1.5L11 5H2l4.5-3.5z" />
          <path d="M3 6h7v12H3V6zm2 2v8h3V8H5z" />
          <path d="M1 19h11v2.5H1V19z" />
          <path d="M17.5 9.5l5.5 3v6l-5.5 3-5.5-3v-6l5.5-3zm0 2.3l-3.3 1.8 3.3 1.8 3.3-1.8-3.3-1.8zm-3.8 3.3v3l3 1.6v-3l-3-1.6zm7.6 0l-3 1.6v3l3-1.6v-3z" />
        </svg>
      );
    case "heihe":
      return (
        <svg viewBox="0 0 24 24" className={cls} aria-hidden="true">
          <path d="M12 1.5L22 6.5v11L12 22.5 2 17.5v-11l10-5zm0 2.6L4.5 7.6 12 11.2l7.5-3.6L12 4.1zM4.3 9.5v7.3l6.7 3.3v-7.3L4.3 9.5zm15.4 0l-6.7 3.3v7.3l6.7-3.3V9.5z" />
          <path d="M6.8 13.4l1.8.9v1.8l-1.8-.9v-1.8z" />
          <path d="M14.6 12.8l3.4 1.7v3.4l-3.4 1.7-3.4-1.7v-3.4l3.4-1.7z" />
        </svg>
      );
    case "hundai":
      return (
        <svg viewBox="0 0 24 24" className={cls} aria-hidden="true">
          <path d="M5 7a2.8 2.8 0 100 5.6A2.8 2.8 0 005 7z" />
          <path d="M12 5.6l3 3.8-3 3.8-3-3.8 3-3.8z" />
          <path d="M16.6 7.2h4.8V12h-4.8V7.2z" />
          <path d="M2.5 14.5h19a1.5 1.5 0 010 3h-19a1.5 1.5 0 010-3z" />
          <path d="M4.5 19a1.4 1.4 0 100 2.8 1.4 1.4 0 000-2.8zm7.5 0a1.4 1.4 0 100 2.8 1.4 1.4 0 000-2.8zm7.5 0a1.4 1.4 0 100 2.8 1.4 1.4 0 000-2.8z" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 24 24" className={cls} aria-hidden="true">
          <path d="M2 3h8.6a2 2 0 011.4.6l9.4 9.4a2 2 0 010 2.8l-5.6 5.6a2 2 0 01-2.8 0l-9.4-9.4A2 2 0 013 10.6V3h-1zm2 2v5.6l9.4 9.4 5.6-5.6L9.6 5H4z" />
          <path d="M7.5 9.5a1.5 1.5 0 100-3 1.5 1.5 0 000 3z" />
        </svg>
      );
  }
}
