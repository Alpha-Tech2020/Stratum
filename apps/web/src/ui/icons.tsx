/**
 * Icons: Lucide (ISC licence), one stroke weight and size scale across the app. Components
 * import from here, never from lucide-react directly, so the set stays consistent.
 */
import {
  Activity, Anchor, BookOpen, ChartLine, ChevronDown, ChevronRight, CircleAlert, Clock, Crosshair, Expand, Globe, Info, Layers,
  LibraryBig, ListFilter, LoaderCircle, Moon, Pause, Play, Radar, ScanSearch, Search, Settings2, SkipBack, SkipForward, Sun,
  Telescope, Waypoints, X, type LucideProps,
} from "lucide-react";

const STROKE = 1.6;
const mk = (C: React.ComponentType<LucideProps>, size = 18) =>
  function Icon(p: LucideProps) {
    return <C size={size} strokeWidth={STROKE} aria-hidden {...p} />;
  };

export const IconLayers = mk(Layers);
export const IconChart = mk(ChartLine);
export const IconIntel = mk(Radar);
export const IconInvestigate = mk(ScanSearch);
export const IconCatalogue = mk(LibraryBig);
export const IconSources = mk(BookOpen);
export const IconSearch = mk(Search);
export const IconGlobe = mk(Globe);
export const IconDisplay = mk(Settings2);
export const IconClose = mk(X, 16);
export const IconFrame = mk(Crosshair, 15);
export const IconExtent = mk(Expand, 15);
export const IconPlay = mk(Play, 14);
export const IconPause = mk(Pause, 14);
export const IconPrev = mk(SkipBack, 14);
export const IconNext = mk(SkipForward, 14);
export const IconClock = mk(Clock, 14);
export const IconPort = mk(Anchor, 15);
export const IconRoute = mk(Waypoints, 15);
export const IconInfo = mk(Info, 14);
export const IconAlert = mk(CircleAlert, 14);
export const IconFilter = mk(ListFilter, 14);
export const IconActivity = mk(Activity, 14);
export const IconSun = mk(Sun, 15);
export const IconMoon = mk(Moon, 15);
export const IconTelescope = mk(Telescope, 15);
export const IconChevronDown = mk(ChevronDown, 14);

export function IconSpinner(p: LucideProps) {
  return <LoaderCircle size={14} strokeWidth={STROKE} aria-hidden className="spin" {...p} />;
}

export const IconChevron = ({ open }: { open: boolean }) => (
  <ChevronRight size={13} strokeWidth={STROKE} aria-hidden className={`chev ${open ? "open" : ""}`} />
);
