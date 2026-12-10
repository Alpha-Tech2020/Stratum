import { describe, expect, it } from "vitest";
import { useStratum } from "./store";

const s = () => useStratum.getState();

describe("workspace switcher state (ADR-039)", () => {
  it("names what the left panel shows", () => {
    s().setWorkspace("intel");
    expect(s()).toMatchObject({ workspace: "intel", leftPanel: "intel" });
    s().setLeftPanel("layers"); // a tool replaces the workspace panel
    expect(s()).toMatchObject({ workspace: "explore", leftPanel: "layers" });
    s().setLeftPanel("analysis");
    expect(s()).toMatchObject({ workspace: "analysis", leftPanel: "analysis" });
    s().setLeftPanel(null);
    expect(s()).toMatchObject({ workspace: "explore", leftPanel: null });
  });
  it("Explore puts a workspace panel away but keeps a tool panel open", () => {
    s().setWorkspace("investigate");
    s().setWorkspace("explore");
    expect(s().leftPanel).toBeNull();
    s().setLeftPanel("catalogue");
    s().setWorkspace("explore");
    expect(s().leftPanel).toBe("catalogue");
  });
  it("leaving immersive mode also stops rotation", () => {
    s().setImmersive(true);
    s().setAutoRotate(true);
    s().setImmersive(false);
    expect(s()).toMatchObject({ immersive: false, autoRotate: false });
  });
});
