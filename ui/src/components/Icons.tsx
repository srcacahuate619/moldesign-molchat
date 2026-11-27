import type { ReactNode } from "react";

function Icon({ children, size = 18 }: { children: ReactNode; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  );
}

/** Emblema «Anillo + Chispa» propio de MolChat (hexágono molecular + nodo activo). */
export function BotIcon({ size = 18 }: { size?: number }) {
  return (
    <Icon size={size}>
      <path d="M12 3 19.2 7.2v7.6M15.8 18.8 12 21l-7.2-4.2V7.2L12 3" />
      <circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none" />
      <path d="M18.5 15.5v4M16.5 17.5h4" strokeWidth="1.9" />
    </Icon>
  );
}
export function ChatIcon() {
  return (
    <Icon size={15}>
      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
    </Icon>
  );
}
export function PlansIcon() {
  return (
    <Icon size={15}>
      <rect x="4" y="4" width="16" height="16" rx="3" />
      <path d="M8 9h8M8 13h5M8 17h3" />
      <circle cx="16.5" cy="15.5" r="1.5" fill="currentColor" stroke="none" />
    </Icon>
  );
}
export function HistoryIcon() {
  return (
    <Icon size={15}>
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5M12 7v5l3 2" />
    </Icon>
  );
}
export function ShieldIcon() {
  return (
    <Icon size={15}>
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
      <path d="m9 12 2 2 4-4" />
    </Icon>
  );
}
export function PlusIcon() {
  return (
    <Icon size={15}>
      <path d="M12 5v14M5 12h14" />
    </Icon>
  );
}
export function SendIcon() {
  return (
    <Icon size={16}>
      <path d="m3 11 18-8-8 18-2-8-8-2ZM11 13 21 3" />
    </Icon>
  );
}
export function MicIcon() {
  return (
    <Icon size={16}>
      <rect x="9" y="3" width="6" height="12" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3m-4 0h8" />
    </Icon>
  );
}
export function ChevronIcon({ open = false }: { open?: boolean }) {
  return (
    <span
      style={{
        display: "inline-flex",
        transform: open ? "rotate(180deg)" : undefined,
        transition: "transform 150ms ease",
      }}
    >
      <Icon size={14}>
        <path d="m6 9 6 6 6-6" />
      </Icon>
    </span>
  );
}
export function CopyIcon() {
  return (
    <Icon size={13}>
      <rect x="9" y="9" width="13" height="13" rx="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </Icon>
  );
}
export function TrashIcon() {
  return (
    <Icon size={13}>
      <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" />
    </Icon>
  );
}
export function BookmarkIcon() {
  return (
    <Icon size={13}>
      <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
    </Icon>
  );
}
export function PlayIcon() {
  return (
    <Icon size={13}>
      <polygon points="6 4 20 12 6 20 6 4" fill="currentColor" stroke="none" />
    </Icon>
  );
}
export function ExternalIcon() {
  return (
    <Icon size={13}>
      <path d="M7 17 17 7M7 7h10v10" />
    </Icon>
  );
}
/** Marks of the plan's timeline, drawn like the rest so no step is a text glyph. */
export function StepPendingIcon() {
  return (
    <Icon size={15}>
      <circle cx="12" cy="12" r="7" />
    </Icon>
  );
}
export function StepRunningIcon() {
  return (
    <Icon size={15}>
      <circle cx="12" cy="12" r="7" />
      <path d="M12 5a7 7 0 0 1 0 14Z" fill="currentColor" />
    </Icon>
  );
}
export function StepDoneIcon() {
  return (
    <Icon size={15}>
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </Icon>
  );
}
export function StepFailedIcon() {
  return (
    <Icon size={15}>
      <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />
    </Icon>
  );
}
export function StepSkippedIcon() {
  return (
    <Icon size={15}>
      <path d="M7 12h10" />
    </Icon>
  );
}
export function StopIcon() {
  return (
    <Icon size={16}>
      <rect x="6" y="6" width="12" height="12" rx="2" />
    </Icon>
  );
}
