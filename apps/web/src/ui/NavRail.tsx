import { useStratum, type LeftPanel } from "../state/store";
import { IconDatabase, IconRailLayers, IconRailSources } from "./icons";

type Panel = Exclude<LeftPanel, null>;
interface Tool {
  id: Panel;
  label: string;
  hint: string;
  Icon: React.ComponentType;
  testId?: string;
}

/**
 * Tools available in every workspace. Workspaces are chosen in the top navigation; the rail
 * only opens tools, so no destination appears in both places (ADR-039).
 */
const TOOLS: Tool[] = [
  { id: "layers", label: "Layers", hint: "Map layers, opacity and status", Icon: IconRailLayers, testId: "rail-layers" },
  { id: "catalogue", label: "Catalogue", hint: "Indicators, datasets, coverage and methods", Icon: IconDatabase, testId: "rail-catalogue" },
  { id: "sources", label: "Sources and licences", hint: "Attribution, licences and verification", Icon: IconRailSources, testId: "rail-sources" },
];

/** Contextual tool rail: one continuous glass column; the open tool is lit. */
export function NavRail() {
  const leftPanel = useStratum((s) => s.leftPanel);
  const setLeftPanel = useStratum((s) => s.setLeftPanel);
  return (
    <nav className="rail glass" aria-label="Tools">
      {TOOLS.map((t) => (
        <button
          key={t.id}
          className={`rail-btn ${leftPanel === t.id ? "on" : ""}`}
          onClick={() => setLeftPanel(leftPanel === t.id ? null : t.id)}
          aria-label={t.label}
          aria-pressed={leftPanel === t.id}
          data-tip={`${t.label} — ${t.hint}`}
          data-testid={t.testId}
        >
          <t.Icon />
        </button>
      ))}
    </nav>
  );
}
