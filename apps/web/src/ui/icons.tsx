const base = { width: 18, height: 18, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };

export const IconLayers = () => (
  <svg {...base}><path d="M12 3 3 8l9 5 9-5-9-5Z" /><path d="m3 13 9 5 9-5" /></svg>
);
export const IconSources = () => (
  <svg {...base}><path d="M6 3h9l3 3v15H6z" /><path d="M9 10h6M9 14h6M9 18h4" /></svg>
);
export const IconSearch = () => (
  <svg {...base}><circle cx="11" cy="11" r="6" /><path d="m20 20-4.5-4.5" /></svg>
);
export const IconGlobe = () => (
  <svg {...base}><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3Z" /></svg>
);
export const IconClose = () => (
  <svg {...base} width={14} height={14}><path d="M6 6l12 12M18 6 6 18" /></svg>
);
export const IconChevron = ({ open }: { open: boolean }) => (
  <svg {...base} width={12} height={12} style={{ transform: open ? "rotate(90deg)" : undefined, transition: "transform 120ms" }}>
    <path d="m9 6 6 6-6 6" />
  </svg>
);
export const IconChart = () => (
  <svg {...base}><path d="M4 20V4M4 20h16" /><path d="m7 15 4-5 3 3 5-6" /></svg>
);
export const IconCatalogue = () => (
  <svg {...base}><path d="M4 5h16M4 10h16M4 15h10M4 20h7" /><circle cx="18" cy="18" r="2.5" /><path d="m20 20 1.5 1.5" /></svg>
);
export const IconCompare = () => (
  <svg {...base}><path d="M5 20V9M10 20V4M15 20v-8M20 20V7" /></svg>
);
export const IconIntel = () => (
  <svg {...base}><path d="M4 6h10M4 12h16M4 18h12" /><circle cx="18" cy="6" r="2" /></svg>
);
export const IconInvestigate = () => (
  <svg {...base}><path d="M4 20h16" /><path d="M6 17v-5M10 17V8M14 17v-3" /><circle cx="17.5" cy="7.5" r="3" /><path d="m20 10 1.5 1.5" /></svg>
);
