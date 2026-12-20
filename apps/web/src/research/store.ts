import { create } from "zustand";
import { newId, newProject, readProject, type ResearchProject } from "./project";

/**
 * Research projects, kept in this browser's localStorage (ADR-045): no account, no server.
 * Entries that cannot be read are set aside under a second key, never overwritten or lost.
 */
const KEY = "stratum.research.v1";
const ASIDE = "stratum.research.unreadable";

interface ResearchState {
  projects: ResearchProject[];
  activeId: string | null;
  /** Why the last change is not stored (storage full or blocked); null = everything is saved. */
  saveError: string | null;
  /** Stored entries that could not be read and were set aside. */
  unreadable: number;
  open(id: string | null): void;
  add(patch?: Partial<ResearchProject>): ResearchProject;
  update(id: string, patch: Partial<ResearchProject>): void;
  remove(id: string): void;
  /** Add a project from an exported file. Returns an error message, or null. */
  importJson(text: string): string | null;
}

export function loadProjects(storage: Pick<Storage, "getItem" | "setItem"> | undefined): { projects: ResearchProject[]; unreadable: number } {
  let raw: string | null = null;
  try {
    raw = storage?.getItem(KEY) ?? null;
  } catch {
    return { projects: [], unreadable: 0 }; // storage blocked: the first save reports it
  }
  if (!raw) return { projects: [], unreadable: 0 };
  let items: unknown;
  try {
    items = JSON.parse(raw);
  } catch {
    items = null;
  }
  const projects: ResearchProject[] = [];
  let unreadable = 0;
  for (const it of Array.isArray(items) ? items : [null]) {
    const r = readProject(it);
    if ("project" in r) projects.push(r.project);
    else unreadable++;
  }
  if (unreadable) {
    try {
      storage?.setItem(ASIDE, raw);
    } catch {
      /* nothing more can be done; the count is still reported */
    }
  }
  return { projects, unreadable };
}

const storage = (): Storage | undefined => {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
};

export const useResearch = create<ResearchState>((set, get) => {
  const save = (projects: ResearchProject[]) => {
    let saveError: string | null = null;
    try {
      const s = storage();
      if (!s) throw new Error("browser storage is blocked");
      s.setItem(KEY, JSON.stringify(projects));
    } catch (e) {
      saveError = `Not saved: ${(e as Error).message}. Export the project to keep it.`;
    }
    set({ projects, saveError });
  };
  return {
    ...loadProjects(storage()),
    activeId: null,
    saveError: null,
    open: (activeId) => set({ activeId }),
    add: (patch) => {
      const p = newProject(patch);
      save([p, ...get().projects]);
      set({ activeId: p.id });
      return p;
    },
    update: (id, patch) => save(get().projects.map((p) => (p.id === id ? { ...p, ...patch, updatedAt: new Date().toISOString() } : p))),
    remove: (id) => {
      save(get().projects.filter((p) => p.id !== id));
      if (get().activeId === id) set({ activeId: null });
    },
    importJson: (text) => {
      let raw: unknown;
      try {
        raw = JSON.parse(text);
      } catch {
        return "The file is not valid JSON.";
      }
      const r = readProject(raw);
      if ("error" in r) return r.error;
      // An imported copy never replaces a project that is already here.
      const taken = get().projects.some((p) => p.id === r.project.id);
      const p = taken ? { ...r.project, id: newId(), title: `${r.project.title} (imported)` } : r.project;
      save([p, ...get().projects]);
      set({ activeId: p.id });
      return null;
    },
  };
});

// Another tab changed the projects: follow it, so this tab's next save does not undo that work.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key === KEY) useResearch.setState(loadProjects(storage()));
  });
}
