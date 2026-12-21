import { cn } from "cn";

export function QqIcon({ className }: { className?: string }) {
  return (
    <svg
      className={cn("size-5 shrink-0 fill-current", className)}
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path d="M12 2.5c-3.6 0-5.7 2.7-5.7 6.2 0 .9.1 1.5.2 2-1.3 1.6-2.3 3.7-2.3 5.2 0 .8.3 1.2.7 1.2.5 0 1.1-.7 1.6-1.6.3 1.1.9 2.1 1.7 2.9-.8.3-1.4.8-1.4 1.4 0 1 1.7 1.7 3.5 1.7.7 0 1.3-.2 1.7-.5.4.3 1 .5 1.7.5 1.8 0 3.5-.7 3.5-1.7 0-.6-.6-1.1-1.4-1.4.8-.8 1.4-1.8 1.7-2.9.5.9 1.1 1.6 1.6 1.6.4 0 .7-.4.7-1.2 0-1.5-1-3.6-2.3-5.2.1-.5.2-1.1.2-2 0-3.5-2.1-6.2-5.7-6.2z" />
    </svg>
  );
}

export function DiscordIcon({ className }: { className?: string }) {
  return (
    <svg
      className={cn("size-5 shrink-0 fill-current", className)}
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path
        fillRule="evenodd"
        d="M19.3 5.3A17 17 0 0015.1 4l-.5 1a15.7 15.7 0 00-5.2 0l-.5-1a17 17 0 00-4.2 1.3C2 9.3 1.3 13.2 1.6 17a17 17 0 005.2 2.6l1.1-1.8-1.7-.8.4-.3a12.2 12.2 0 0010.8 0l.4.3-1.7.8 1.1 1.8a17 17 0 005.2-2.6c.4-4.4-.7-8.3-3.1-11.7zM8.5 14.7c-1 0-1.9-1-1.9-2.1s.8-2.1 1.9-2.1 1.9 1 1.9 2.1-.9 2.1-1.9 2.1zm7 0c-1 0-1.9-1-1.9-2.1s.8-2.1 1.9-2.1 1.9 1 1.9 2.1-.8 2.1-1.9 2.1z"
      />
    </svg>
  );
}
