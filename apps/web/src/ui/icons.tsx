/**
 * Icons: Lucide (ISC licence), one stroke weight and size scale across the app. Components
 * import from here, never from lucide-react directly, so the set stays consistent.
 */
import {
  Activity, Anchor, BookOpen, ChartLine, ChevronDown, ChevronRight, CircleAlert, Clock, Crosshair, Expand, Globe, Info, Layers,
  LibraryBig, ListFilter, LoaderCircle, Moon, Pause, Play, Radar, ScanSearch, Search, Settings2, SkipBack, SkipForward, Sun,
  Telescope, Waypoints, X, Settings, Plus, Minus, LocateFixed, Navigation2, Maximize2, Minimize2, Database, Mountain,
  ImageIcon, Map as MapIcon, Swords, ShieldCheck, Newspaper, Network, Landmark, ChevronLeft, RotateCcw, Ellipsis, RefreshCw,
  Orbit, NotebookPen, type LucideProps,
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
export const IconResearch = mk(NotebookPen);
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
export const IconSettings = mk(Settings, 20);
export const IconPlus = mk(Plus, 18);
export const IconMinus = mk(Minus, 18);
export const IconRecentre = mk(LocateFixed, 18);
export const IconCompass = mk(Navigation2, 17);
export const IconImmersive = mk(Maximize2, 17);
export const IconExitImmersive = mk(Minimize2, 17);
export const IconDatabase = mk(Database, 20);
export const IconTerrain = mk(Mountain, 18);
export const IconImage = mk(ImageIcon, 18);
export const IconBoundaries = mk(MapIcon, 18);
export const IconConflict = mk(Swords, 18);
export const IconDocumented = mk(ShieldCheck, 18);
export const IconMedia = mk(Newspaper, 18);
export const IconNetwork = mk(Network, 18);
export const IconInstitution = mk(Landmark, 18);
export const IconBack = mk(ChevronLeft, 16);
export const IconLatest = mk(RotateCcw, 14);
export const IconMore = mk(Ellipsis, 18);
export const IconRefresh = mk(RefreshCw, 14);
export const IconOrbit = mk(Orbit, 17);
export const IconRailLayers = mk(Layers, 21);
export const IconRailSources = mk(BookOpen, 20);
export const IconCompare = mk(ChartLine, 20);
export const IconChevronRight = mk(ChevronRight, 14);

export function IconSpinner(p: LucideProps) {
  return <LoaderCircle size={14} strokeWidth={STROKE} aria-hidden className="spin" {...p} />;
}

export const IconChevron = ({ open }: { open: boolean }) => (
  <ChevronRight size={13} strokeWidth={STROKE} aria-hidden className={`chev ${open ? "open" : ""}`} />
);
